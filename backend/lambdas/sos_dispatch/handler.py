import logging
import os
import re
from datetime import datetime, timezone
from decimal import Decimal
from functools import lru_cache
from uuid import uuid4

import boto3
from botocore.exceptions import BotoCoreError, ClientError

from lambdas.auth.handler import ApiError, get_profile, invalid, parse_body, session_profile, string
from lambdas.weather_shield.forecast import stamp
from lambdas.weather_shield.store import CATALOG
from shared.geo import haversine_m
from shared.responses import json_response

from .escalation import prepare_incident_brief, start_escalation
from .events import emit_event
from .matching import nearest_zone, rank_shelters, rank_volunteers, volunteers_in_ring
from .store import (
    ACTIVE_STATUSES,
    find_recent_sos,
    get_incident,
    get_shelter,
    get_zone_observation,
    list_incidents,
    list_member_pins,
    list_shelters,
    list_volunteers,
    put_incident,
    set_volunteer_duty,
    update_incident_fields,
)

_ID_RE = re.compile(r"[A-Za-z0-9_-]{1,100}")


@lru_cache
def _s3_client():
    return boto3.client("s3")


def _valid_id(value, error_code="INCIDENT_NOT_FOUND", message="Incident not found."):
    if not isinstance(value, str) or not _ID_RE.fullmatch(value):
        raise ApiError(404, error_code, message)
    return value


def _coord(value, field, bound):
    if type(value) not in (int, Decimal):
        raise invalid(field)
    dec = Decimal(value) if isinstance(value, int) else value
    if not -bound <= dec <= bound:
        raise invalid(field)
    return dec


def _parse_query_coord(query: dict, key: str, bound: int) -> float:
    try:
        val = float(query[key])
    except (KeyError, TypeError, ValueError):
        raise invalid(key) from None
    if not -bound <= val <= bound:
        raise invalid(key)
    return val


def _authorize_admin(profile: dict, *tiers: str) -> str:
    if profile.get("role") != "admin" or profile.get("adminTier") not in tiers:
        raise ApiError(403, "FORBIDDEN", "Your account cannot perform this action.")
    return profile["adminTier"]


def _in_admin_scope(profile: dict, incident: dict) -> bool:
    tier = profile.get("adminTier")
    scope = profile.get("scopeId")
    if tier == "HQ":
        return True
    if tier == "WARD":
        return bool(scope and incident.get("zoneId") == scope)
    if tier == "CAMP":
        return bool(scope and incident.get("targetShelterId") == scope)
    return False


def _admin_zone_scope(profile: dict, requested_zone: str | None) -> str | None:
    tier = _authorize_admin(profile, "HQ", "WARD", "CAMP")
    if requested_zone is not None and requested_zone not in CATALOG:
        raise ApiError(404, "ZONE_NOT_FOUND", "Zone not found.")
    if tier == "HQ":
        return requested_zone
    if tier == "CAMP":
        raise ApiError(403, "FORBIDDEN", "Camp desks do not have access to ward rosters.")
    scope = profile.get("scopeId")
    if scope not in CATALOG or (requested_zone and requested_zone != scope):
        raise ApiError(403, "FORBIDDEN", "Zone is outside your jurisdiction.")
    return scope


def _handle_get_shelters(query: dict) -> tuple[int, dict]:
    shelters = list_shelters()
    has_lat = "lat" in query and query["lat"] != ""
    has_lon = "lon" in query and query["lon"] != ""
    if has_lat != has_lon:
        raise invalid("coordinates")
    if has_lat and has_lon:
        lat = _parse_query_coord(query, "lat", 90)
        lon = _parse_query_coord(query, "lon", 180)
        shelters = rank_shelters(lat, lon, shelters)
    return 200, {"shelters": shelters}


def _handle_get_volunteers(profile: dict, query: dict) -> tuple[int, dict]:
    zone_id = _admin_zone_scope(profile, query.get("zoneId"))
    return 200, {"volunteers": list_volunteers(zone_id)}


def _handle_get_members(profile: dict, query: dict) -> tuple[int, dict]:
    zone_id = _admin_zone_scope(profile, query.get("zoneId"))
    return 200, {"members": list_member_pins(zone_id)}


def _handle_create_sos(profile: dict, data: dict, now: datetime) -> tuple[int, dict]:
    lat = _coord(data.get("lat"), "lat", 90)
    lon = _coord(data.get("lon"), "lon", 180)
    lang = data.get("lang", "en")
    if lang not in ("en", "hi"):
        raise invalid("lang")
    notes_raw = data.get("symptomNotes", "")
    if not isinstance(notes_raw, str) or len(notes_raw) > 2000:
        raise invalid("symptomNotes")
    symptom_notes = notes_raw.strip()
    demo_fast = data.get("demoFastMode", False)
    if not isinstance(demo_fast, bool):
        raise invalid("demoFastMode")

    reporter_name = profile["name"]
    if data.get("reporterName") is not None:
        custom_name = string(data, "reporterName", 100).strip()
        if custom_name:
            reporter_name = custom_name

    existing = find_recent_sos(profile["userId"], now, window_sec=60)
    if existing:
        return 200, {"deduplicated": True, "incident": existing}

    zone = nearest_zone(float(lat), float(lon))
    zone_obs = get_zone_observation(zone["zoneId"])
    ranked = rank_volunteers(
        float(lat),
        float(lon),
        list_volunteers(),
        exclude_user_id=profile["userId"],
        only_available=True,
        fog_warning=bool(zone_obs.get("fogWarning")),
    )
    ring_500m = volunteers_in_ring(ranked, "0-500m")
    ring_2km = volunteers_in_ring(ranked, "500m-2km")
    immediate_2km = len(ring_500m) == 0

    med_note = (profile.get("medicalInstructions") or "").strip()
    full_notes = symptom_notes or "Emergency SOS triggered"
    if med_note:
        full_notes = f"{full_notes} Medical Note: {med_note}"

    incident_id = "inc_" + uuid4().hex[:12]
    created_at = stamp(now)
    initial_status = "ESCALATED_2KM" if immediate_2km else "RINGING_500M"
    checklist = [
        "Keep person warm and safe; avoid walking in dense fog",
        "Check responsiveness, breathing, and vital signs",
        f"Follow medical note: {med_note}" if med_note else "Coordinate transfer to nearest 24x7 clinic if needed",
    ]
    timeline = [
        {"at": created_at, "event": "SOS_TRIGGERED", "detail": "SOS alert received"},
        (
            {"at": created_at, "event": "ESCALATED_2KM", "detail": "0 volunteers within 500m — immediate 2km escalation"}
            if immediate_2km
            else {"at": created_at, "event": "RINGING_500M", "detail": f"Ringing {len(ring_500m)} volunteer(s) within 500m"}
        ),
    ]

    incident = {
        "incidentId": incident_id,
        "type": "SOS",
        "status": initial_status,
        "reporterId": profile["userId"],
        "reporterName": reporter_name,
        "zoneId": zone["zoneId"],
        "zoneName": zone["name"],
        "lat": lat,
        "lon": lon,
        "notes": full_notes,
        "triage": {
            "severityScore": 9,
            "confidence": Decimal("0.94"),
            "dispatchType": "MEDICAL_CLINIC",
            "rationale": f"{zone['name']}: {symptom_notes or 'Emergency SOS'}",
            "checklist": checklist,
            "hindiVoiceScript": f"{zone['name']} में {reporter_name} को तत्काल सहायता की आवश्यकता है।",
            "englishVoiceScript": f"Emergency alert! Near you in {zone['name']}, {reporter_name} triggered an SOS.",
        },
        "audioUrl": None,
        "photoUrl": None,
        "stepFunction": {
            "executionArn": f"pending:sos_escalation_sm:{incident_id}",
            "stage": initial_status,
            "escalateInSec": 8 if demo_fast else 30,
        },
        "assignedVolunteer": None,
        "targetShelterId": None,
        "targetShelterName": None,
        "reliefItems": [],
        "campStatus": "NONE",
        "hqBackupRequested": False,
        "timeline": timeline,
        "createdAt": created_at,
    }

    put_incident(incident)

    brief = prepare_incident_brief(incident_id, lang)
    step_fn = start_escalation(incident, demo_fast_mode=demo_fast, now=now)
    updates = {"stepFunction": step_fn}
    if brief and brief.get("audioUrl"):
        updates["audioUrl"] = brief["audioUrl"]
    incident = update_incident_fields(incident_id, updates)

    emit_event("SOS_CREATED", incident, zone_id=zone["zoneId"], now=now)
    if not os.environ.get("SOS_ESCALATION_SM_ARN", "").strip():
        if immediate_2km:
            emit_event(
                "ESCALATION_2KM",
                incident,
                target_user_ids=[v["userId"] for v in ring_2km],
                zone_id=zone["zoneId"],
                now=now,
            )
        else:
            emit_event(
                "VOICE_CALL_INCOMING",
                incident,
                target_user_ids=[v["userId"] for v in ring_500m],
                zone_id=zone["zoneId"],
                now=now,
            )

    return 201, {"deduplicated": False, "incident": incident}


def _handle_list_incidents(profile: dict, query: dict) -> tuple[int, dict]:
    status_filter = (query.get("status") or "ACTIVE").upper()
    if status_filter not in ("ACTIVE", "ALL"):
        raise invalid("status")
    rows = list_incidents(status_filter)

    if profile.get("role") == "admin":
        filtered = [inc for inc in rows if _in_admin_scope(profile, inc)]
        return 200, {"incidents": filtered}

    user_id = profile["userId"]
    user_lat = float(profile.get("lat", 25.5941))
    user_lon = float(profile.get("lon", 85.1376))
    user_zone = profile.get("zoneId")
    visible = []
    for inc in rows:
        assigned = (inc.get("assignedVolunteer") or {}).get("userId")
        if inc.get("reporterId") == user_id or assigned == user_id:
            visible.append(inc)
            continue
        # Tier-2 Unhoused outreach reports route to Admin/Shelter desks only, not neighbor members
        if inc.get("type") == "UNHOUSED":
            continue
        if inc.get("status") in ("OPEN", "RINGING_500M", "ESCALATED_2KM"):
            if inc.get("zoneId") == user_zone or haversine_m(user_lat, user_lon, float(inc["lat"]), float(inc["lon"])) <= 2000:
                visible.append(inc)
    return 200, {"incidents": visible}


def _handle_nearest_for_incident(profile: dict, incident_id: str) -> tuple[int, dict]:
    _authorize_admin(profile, "HQ", "WARD", "CAMP")
    incident = get_incident(_valid_id(incident_id))
    if not _in_admin_scope(profile, incident):
        raise ApiError(403, "FORBIDDEN", "Incident is outside your jurisdiction.")
    tier = profile["adminTier"]
    if tier == "CAMP":
        shelter = get_shelter(profile["scopeId"])
        return 200, {"volunteers": [], "shelters": [shelter] if shelter else []}
    zone = get_zone_observation(incident["zoneId"])
    ward_scope = profile.get("scopeId") if tier == "WARD" else None
    volunteers = rank_volunteers(
        float(incident["lat"]),
        float(incident["lon"]),
        list_volunteers(ward_scope),
        exclude_user_id=incident.get("reporterId"),
        only_available=True,
        fog_warning=bool(zone.get("fogWarning")),
    )
    shelters = [item for item in list_shelters() if not ward_scope or item["zoneId"] == ward_scope]
    return 200, {
        "volunteers": volunteers,
        "shelters": rank_shelters(float(incident["lat"]), float(incident["lon"]), shelters),
    }


def _handle_assign_incident(profile: dict, incident_id: str, data: dict, now: datetime) -> tuple[int, dict]:
    incident = get_incident(_valid_id(incident_id))
    if incident.get("status") in ("RESOLVED", "DECLINED"):
        raise ApiError(409, "INVALID_TRANSITION", "Closed incidents cannot be reassigned.")

    volunteer_id = string(data, "volunteerId", 128).strip()
    if not volunteer_id:
        raise invalid("volunteerId")

    target_shelter_id = data.get("targetShelterId")
    if target_shelter_id is not None:
        if not isinstance(target_shelter_id, str) or not target_shelter_id.strip():
            raise invalid("targetShelterId")
        target_shelter_id = target_shelter_id.strip()

    relief_items = data.get("reliefItems")
    if relief_items is not None:
        if (
            not isinstance(relief_items, list)
            or len(relief_items) > 20
            or any(not isinstance(item, str) or not item.strip() or len(item) > 120 for item in relief_items)
        ):
            raise invalid("reliefItems")
        relief_items = [item.strip() for item in relief_items]

    role = profile.get("role")
    if role == "member":
        if volunteer_id != profile["userId"]:
            raise ApiError(403, "FORBIDDEN", "Members can only accept incidents for themselves.")
        if not (profile.get("volunteerMode") or profile.get("available")):
            raise ApiError(403, "FORBIDDEN", "Enable responder availability before accepting an incident.")
        if incident.get("status") not in ("OPEN", "RINGING_500M", "ESCALATED_2KM"):
            raise ApiError(409, "ALREADY_ASSIGNED", "Another responder already accepted this incident.")
    elif role == "admin":
        tier = _authorize_admin(profile, "HQ", "WARD")
        if tier == "WARD" and not _in_admin_scope(profile, incident):
            raise ApiError(403, "FORBIDDEN", "Incident is outside your ward jurisdiction.")
        if tier == "HQ" and not incident.get("hqBackupRequested"):
            raise ApiError(403, "FORBIDDEN", "HQ dispatch requires a Ward or Camp backup request.")
    else:
        raise ApiError(403, "FORBIDDEN", "Your account cannot perform this action.")

    volunteer = profile if volunteer_id == profile["userId"] else get_profile(volunteer_id)
    if not volunteer or volunteer.get("role") != "member":
        raise ApiError(404, "VOLUNTEER_NOT_FOUND", "Responder not found.")

    ward_dispatch = role == "admin" and profile.get("adminTier") == "WARD"
    if ward_dispatch and volunteer.get("zoneId") != profile["scopeId"]:
        raise ApiError(403, "FORBIDDEN", "Responder is outside your ward jurisdiction.")

    dist_m = haversine_m(
        float(incident["lat"]),
        float(incident["lon"]),
        float(volunteer.get("lat", incident["lat"])),
        float(volunteer.get("lon", incident["lon"])),
    )
    eta_min = max(1, round(dist_m / 120))

    shelter = None
    if target_shelter_id:
        shelter = get_shelter(target_shelter_id)
        if not shelter:
            raise ApiError(404, "SHELTER_NOT_FOUND", "Target shelter not found.")
        if ward_dispatch and shelter.get("zoneId") != profile["scopeId"]:
            raise ApiError(403, "FORBIDDEN", "Target shelter is outside your ward jurisdiction.")

    step_fn = dict(incident.get("stepFunction") or {})
    if step_fn:
        step_fn["stage"] = "DISPATCHED"

    timeline = list(incident.get("timeline") or [])
    detail = f"Assigned {volunteer['name']}" + (f" + {shelter['name']}" if shelter else "")
    timeline.append({"at": stamp(now), "event": "DISPATCHED", "detail": detail})

    updates = {
        "status": "DISPATCHED",
        "assignedVolunteer": {
            "userId": volunteer["userId"],
            "name": volunteer["name"],
            "distanceM": dist_m,
            "etaMin": eta_min,
        },
        "timeline": timeline,
    }
    if step_fn:
        updates["stepFunction"] = step_fn
    if shelter:
        updates["targetShelterId"] = shelter["shelterId"]
        updates["targetShelterName"] = shelter["name"]
        updates["campStatus"] = "NOTIFIED"
    if relief_items is not None:
        updates["reliefItems"] = relief_items

    allowed_prev = (
        ("#st IN (:open, :ringing, :esc)", {":open": "OPEN", ":ringing": "RINGING_500M", ":esc": "ESCALATED_2KM"})
        if role == "member"
        else ("#st IN (:open, :ringing, :esc, :disp, :enr)", {
            ":open": "OPEN", ":ringing": "RINGING_500M", ":esc": "ESCALATED_2KM",
            ":disp": "DISPATCHED", ":enr": "EN_ROUTE",
        })
    )
    updated = update_incident_fields(
        incident["incidentId"],
        updates,
        condition_expression=allowed_prev[0],
        extra_names={"#st": "status"},
        extra_values=allowed_prev[1],
    )
    set_volunteer_duty(volunteer["userId"], available=False, active_incident_id=incident["incidentId"])

    emit_event("INCIDENT_UPDATED", updated, zone_id=updated["zoneId"], now=now)
    if shelter:
        emit_event("CAMP_TASK_ASSIGNED", updated, zone_id=updated["zoneId"], now=now)
    return 200, {"incident": updated}


def _handle_update_details(profile: dict, incident_id: str, data: dict, now: datetime) -> tuple[int, dict]:
    incident = get_incident(_valid_id(incident_id))
    if incident.get("type") != "SOS" or incident.get("reporterId") != profile["userId"]:
        raise ApiError(403, "FORBIDDEN", "Only the SOS reporter can update these details.")
    if incident["status"] in ("RESOLVED", "DECLINED"):
        raise ApiError(409, "INVALID_TRANSITION", "This SOS has already ended.")
    notes = string(data, "symptomNotes", 2000).strip()
    if not notes:
        raise invalid("symptomNotes")

    previous = incident.get("timeline") or []
    updated = update_incident_fields(
        incident_id,
        {"notes": notes, "timeline": [*previous, {
            "at": stamp(now), "event": "DETAIL_UPDATED", "detail": "Reporter added incident details",
        }]},
        condition_expression="#st = :observed AND #timeline = :previous",
        extra_names={"#st": "status", "#timeline": "timeline"},
        extra_values={":observed": incident["status"], ":previous": previous},
    )
    emit_event("INCIDENT_UPDATED", updated, zone_id=updated["zoneId"], now=now)
    return 200, {"incident": updated}


def _handle_update_status(profile: dict, incident_id: str, data: dict, now: datetime) -> tuple[int, dict]:
    incident = get_incident(_valid_id(incident_id))
    new_status = data.get("status")
    if new_status not in ("EN_ROUTE", "RESOLVED", "DECLINED"):
        raise invalid("status")

    note = ""
    if data.get("note") is not None:
        note = string(data, "note", 500, 0).strip()

    assigned_vol = incident.get("assignedVolunteer") or {}
    assigned_id = assigned_vol.get("userId")
    reporter_id = incident.get("reporterId")
    role = profile.get("role")

    if role == "member":
        is_reporter_resolving = reporter_id == profile["userId"] and new_status == "RESOLVED"
        if assigned_id != profile["userId"] and not is_reporter_resolving:
            raise ApiError(403, "FORBIDDEN", "Only the assigned responder or reporter can resolve this incident.")
    elif role == "admin":
        tier = _authorize_admin(profile, "HQ", "WARD")
        if tier == "WARD" and not _in_admin_scope(profile, incident):
            raise ApiError(403, "FORBIDDEN", "Incident is outside your ward jurisdiction.")
        if tier == "HQ" and not incident.get("hqBackupRequested"):
            raise ApiError(403, "FORBIDDEN", "HQ status updates require an active backup request.")
    else:
        raise ApiError(403, "FORBIDDEN", "Your account cannot perform this action.")

    if incident.get("status") in ("RESOLVED", "DECLINED"):
        raise ApiError(409, "INVALID_TRANSITION", "Incident is already closed.")

    timeline = list(incident.get("timeline") or [])
    timeline.append({"at": stamp(now), "event": new_status, "detail": note or new_status})
    updated = update_incident_fields(
        incident["incidentId"],
        {"status": new_status, "timeline": timeline},
        condition_expression="#st IN (:open, :ringing, :esc, :disp, :enr)",
        extra_names={"#st": "status"},
        extra_values={
            ":open": "OPEN", ":ringing": "RINGING_500M", ":esc": "ESCALATED_2KM",
            ":disp": "DISPATCHED", ":enr": "EN_ROUTE",
        },
    )
    if new_status in ("RESOLVED", "DECLINED") and assigned_id:
        set_volunteer_duty(assigned_id, available=True, active_incident_id=None)

    emit_event("INCIDENT_UPDATED", updated, zone_id=updated["zoneId"], now=now)
    return 200, {"incident": updated}


def _handle_camp_status(profile: dict, incident_id: str, data: dict, now: datetime) -> tuple[int, dict]:
    _authorize_admin(profile, "CAMP")
    incident = get_incident(_valid_id(incident_id))
    if not profile.get("scopeId") or incident.get("targetShelterId") != profile.get("scopeId"):
        raise ApiError(403, "FORBIDDEN", "Incident is not assigned to your relief camp.")

    camp_status = data.get("campStatus")
    previous_state = {"PREPARING": "NOTIFIED", "HANDED_OVER": "PREPARING", "ARRIVED": "HANDED_OVER"}
    if not isinstance(camp_status, str) or camp_status not in previous_state:
        raise invalid("campStatus")
    if incident.get("status") in ("RESOLVED", "DECLINED") or incident.get("campStatus") != previous_state[camp_status]:
        raise ApiError(409, "INVALID_TRANSITION", "Handoffs must progress in order on an open incident.")
    note = ""
    if data.get("note") is not None:
        note = string(data, "note", 500, 0).strip()

    timeline = list(incident.get("timeline") or [])
    timeline.append({
        "at": stamp(now),
        "event": f"CAMP_{camp_status}",
        "detail": note or f"Camp status updated to {camp_status}",
    })
    updated = update_incident_fields(
        incident["incidentId"],
        {"campStatus": camp_status, "timeline": timeline},
        condition_expression="targetShelterId = :camp AND campStatus = :previous AND #st = :observedStatus",
        extra_names={"#st": "status"},
        extra_values={
            ":camp": profile["scopeId"],
            ":previous": previous_state[camp_status],
            ":observedStatus": incident["status"],
        },
    )
    emit_event("INCIDENT_UPDATED", updated, zone_id=updated["zoneId"], now=now)
    return 200, {"incident": updated}


def _handle_request_backup(profile: dict, incident_id: str, data: dict, now: datetime) -> tuple[int, dict]:
    incident = get_incident(_valid_id(incident_id))
    if incident.get("status") in ("RESOLVED", "DECLINED"):
        raise ApiError(409, "INVALID_TRANSITION", "Closed incidents cannot request backup.")

    role = profile.get("role")
    if role == "admin":
        _authorize_admin(profile, "WARD", "CAMP")
        if not _in_admin_scope(profile, incident):
            raise ApiError(403, "FORBIDDEN", "Incident is outside your jurisdiction.")
    elif role == "member":
        assigned_id = (incident.get("assignedVolunteer") or {}).get("userId")
        if assigned_id != profile["userId"]:
            raise ApiError(403, "FORBIDDEN", "Only the assigned responder can request scene backup.")
    else:
        raise ApiError(403, "FORBIDDEN", "Your account cannot perform this action.")

    reason = string(data, "reason", 500).strip()
    if not reason:
        raise invalid("reason")

    detail = reason if role == "admin" else f"Responder {profile['name']}: {reason}"
    timeline = list(incident.get("timeline") or [])
    timeline.append({"at": stamp(now), "event": "HQ_BACKUP_REQUESTED", "detail": detail})
    updated = update_incident_fields(
        incident["incidentId"],
        {"hqBackupRequested": True, "timeline": timeline},
    )
    emit_event("INCIDENT_UPDATED", updated, zone_id=updated["zoneId"], now=now)
    return 200, {"incident": updated}


def _handle_report_unhoused(profile: dict, data: dict, now: datetime) -> tuple[int, dict]:
    lat = _coord(data.get("lat"), "lat", 90)
    lon = _coord(data.get("lon"), "lon", 180)
    people_count = data.get("peopleCount")
    if type(people_count) is not int or not 1 <= people_count <= 50:
        raise invalid("peopleCount")
    needs_blanket = data.get("needsBlanket")
    needs_medical = data.get("needsMedical")
    if not isinstance(needs_blanket, bool) or not isinstance(needs_medical, bool):
        raise invalid("needsBlanket/needsMedical")
    notes_raw = data.get("notes", "")
    if not isinstance(notes_raw, str) or len(notes_raw) > 2000:
        raise invalid("notes")
    notes_clean = notes_raw.strip()
    has_photo = data.get("hasPhoto", False)
    if not isinstance(has_photo, bool):
        raise invalid("hasPhoto")

    reporter_name = profile["name"]
    if data.get("reporterName") is not None:
        custom_name = string(data, "reporterName", 100).strip()
        if custom_name:
            reporter_name = custom_name

    zone = nearest_zone(float(lat), float(lon))
    zone_obs = get_zone_observation(zone["zoneId"])
    shelters = rank_shelters(float(lat), float(lon), list_shelters(), only_open_with_beds=True)
    if not shelters:
        raise ApiError(503, "NO_SHELTERS_AVAILABLE", "No shelters available.")
    nearest_shelter = shelters[0]

    incident_id = "inc_" + uuid4().hex[:12]
    created_at = stamp(now)

    photo_url = None
    photo_upload_url = None
    bucket = os.environ.get("UNHOUSED_PHOTOS_BUCKET", "").strip()
    if has_photo and bucket:
        key = f"unhoused/{incident_id}.jpg"
        try:
            photo_upload_url = _s3_client().generate_presigned_url(
                "put_object",
                Params={"Bucket": bucket, "Key": key, "ContentType": "image/jpeg"},
                ExpiresIn=300,
            )
            photo_url = f"s3://{bucket}/{key}"
        except (BotoCoreError, ClientError) as exc:
            logging.warning("Presigned photo upload URL failed: %s", type(exc).__name__)

    summary_parts = [notes_clean or "Bystander outreach pin"]
    if needs_blanket:
        summary_parts.append("Blankets needed")
    if needs_medical:
        summary_parts.append("Medical aid")
    summary_notes = " · ".join(summary_parts)

    person_label = f"{people_count} person" + ("s" if people_count > 1 else "")
    temp_display = zone_obs.get("tempC", "cold")
    vis_display = zone_obs.get("visibilityM", 200)
    incident = {
        "incidentId": incident_id,
        "type": "UNHOUSED",
        "status": "OPEN",
        "reporterId": profile["userId"],
        "reporterName": f"Unhoused ({person_label})",
        "zoneId": zone["zoneId"],
        "zoneName": zone["name"],
        "lat": lat,
        "lon": lon,
        "notes": summary_notes,
        "photoUrl": photo_url,
        "triage": {
            "severityScore": 8 if needs_medical else 7,
            "confidence": Decimal("0.91"),
            "dispatchType": "MEDICAL_CLINIC" if needs_medical else "BLANKET_SHELTER_TRANSFER",
            "rationale": f"{people_count} unhoused individual(s) exposed to {temp_display}°C & {vis_display}m visibility.",
            "checklist": [
                f"Deliver {people_count} thermal blanket(s)",
                f"Offer warm transfer to {nearest_shelter['name']} ({nearest_shelter['bedsOpen']} beds open)",
            ],
            "hindiVoiceScript": f"{zone['name']} में {people_count} बेघर व्यक्तियों को कंबल और आश्रय की आवश्यकता है।",
            "englishVoiceScript": f"{people_count} unhoused individual(s) in {zone['name']} need blankets and shelter transfer.",
        },
        "assignedVolunteer": None,
        "targetShelterId": nearest_shelter["shelterId"],
        "targetShelterName": nearest_shelter["name"],
        "reliefItems": [f"{people_count} Thermal Blankets"] if needs_blanket else [],
        "campStatus": "NOTIFIED",
        "hqBackupRequested": False,
        "timeline": [{"at": created_at, "event": "UNHOUSED_PINNED", "detail": f"Reported by {reporter_name}"}],
        "createdAt": created_at,
    }

    put_incident(incident)
    emit_event("SOS_CREATED", incident, zone_id=zone["zoneId"], now=now)
    emit_event("CAMP_TASK_ASSIGNED", incident, zone_id=zone["zoneId"], now=now)

    response = {"incident": incident, "nearestShelter": nearest_shelter}
    if photo_upload_url:
        response["photoUploadUrl"] = photo_upload_url
    return 201, response


def dispatch(event: dict, now: datetime) -> tuple[int, dict]:
    route = event.get("routeKey")
    query = event.get("queryStringParameters") or {}
    path_params = event.get("pathParameters") or {}

    if route == "GET /shelters":
        return _handle_get_shelters(query)

    profile = session_profile(event)
    if route == "GET /volunteers":
        return _handle_get_volunteers(profile, query)
    if route == "GET /members":
        return _handle_get_members(profile, query)
    if route == "GET /incidents":
        return _handle_list_incidents(profile, query)
    if route == "GET /incidents/{id}/nearest":
        return _handle_nearest_for_incident(profile, path_params.get("id", ""))

    data = parse_body(event)
    if route == "POST /sos":
        return _handle_create_sos(profile, data, now)
    if route == "PATCH /incidents/{id}/assign":
        return _handle_assign_incident(profile, path_params.get("id", ""), data, now)
    if route == "PATCH /incidents/{id}/details":
        return _handle_update_details(profile, path_params.get("id", ""), data, now)
    if route == "PATCH /incidents/{id}/status":
        return _handle_update_status(profile, path_params.get("id", ""), data, now)
    if route == "PATCH /incidents/{id}/camp-status":
        return _handle_camp_status(profile, path_params.get("id", ""), data, now)
    if route == "POST /incidents/{id}/request-backup":
        return _handle_request_backup(profile, path_params.get("id", ""), data, now)
    if route == "POST /reports/unhoused":
        return _handle_report_unhoused(profile, data, now)

    raise ApiError(404, "NOT_FOUND", "Route not found.")


def handler(event: dict, context=None) -> dict:
    """AWS Lambda entrypoint for SOS, dispatch, shelters, and outreach routes."""
    try:
        status, body = dispatch(event, datetime.now(timezone.utc))
    except ApiError as exc:
        status, body = exc.status, {"code": exc.code, "message": exc.message}
    except ClientError as exc:
        logging.warning("SOS dispatch dependency failed: %s %s", event.get("routeKey"), exc.response["Error"]["Code"])
        status, body = 503, {"code": "UNAVAILABLE", "message": "Dispatch service temporarily unavailable."}
    response = json_response(status, body)
    response["headers"] = {"Content-Type": "application/json", "Cache-Control": "no-store"}
    return response
