import json
import os
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import ClientError

from lambdas.auth.handler import ApiError
from lambdas.weather_shield.forecast import ANCHORS
from lambdas.weather_shield.store import CATALOG, conditional_put, items, table

DISPATCHABLE_TYPES = ("SOS", "UNHOUSED", "MED_CHECK")
ACTIVE_STATUSES = ("OPEN", "RINGING_500M", "ESCALATED_2KM", "DISPATCHED", "EN_ROUTE")
TERMINAL_STATUSES = ("RESOLVED", "DECLINED")

_FLAGSHIP_SHELTERS = json.loads(
    Path(__file__).with_name("shelters.json").read_text(encoding="utf-8"),
    parse_float=Decimal,
)
_EXTRA_SHELTER_OFFSETS = (
    (Decimal("0.012"), Decimal("-0.011"), "SHELTER", "Demo Relief Network Night Shelter"),
    (Decimal("-0.013"), Decimal("0.014"), "RELIEF_CAMP", "Winter Relief Tent"),
    (Decimal("0.006"), Decimal("0.018"), "CLINIC", "24x7 Polyclinic"),
)


def default_shelters() -> list[dict]:
    """Build the canonical 34 Patna shelters matching the frontend catalog."""
    shelters = [dict(row) for row in _FLAGSHIP_SHELTERS]
    for zi, zone in enumerate(ANCHORS):
        for si, (d_lat, d_lon, s_type, label) in enumerate(_EXTRA_SHELTER_OFFSETS):
            org = (
                "Demo Health Desk"
                if s_type == "CLINIC"
                else "Demo Relief Desk"
                if s_type == "RELIEF_CAMP"
                else "Demo Relief Network Patna"
            )
            shelters.append({
                "shelterId": f"shl_auto_{zi}_{si}",
                "zoneId": zone["zoneId"],
                "name": f"{zone['name']} {label} #{zi + 1}{si + 1}",
                "type": s_type,
                "managedByOrg": org,
                "lat": (zone["lat"] + d_lat).quantize(Decimal("0.00001")),
                "lon": (zone["lon"] + d_lon).quantize(Decimal("0.00001")),
                "address": f"{zone['wardCode']} Sector, {zone['name']}",
                "bedsTotal": 45,
                "bedsOpen": 8 + ((zi * 5 + si * 3) % 24),
                "blanketsOpen": 20 + ((zi * 7 + si * 6) % 45),
                "isOpen": True,
                "hasMedicalAid": s_type == "CLINIC",
            })
    return shelters


def ensure_shelters_seeded() -> list[dict]:
    """Seed canonical shelters into FrostPulse_Shelters when empty."""
    destination = table("SHELTERS_TABLE")
    seeded = default_shelters()
    for shelter in seeded:
        conditional_put(destination, "shelterId", shelter)
    return seeded


def list_shelters() -> list[dict]:
    """Return all shelters from DynamoDB, seeding defaults on first read."""
    rows = list(items(table("SHELTERS_TABLE").scan))
    if not rows:
        rows = ensure_shelters_seeded()
    return rows


def get_shelter(shelter_id: str) -> dict | None:
    """Fetch a single shelter by ID with consistent read."""
    if not shelter_id:
        return None
    row = table("SHELTERS_TABLE").get_item(
        Key={"shelterId": shelter_id}, ConsistentRead=True
    ).get("Item")
    if row is None and not list(items(table("SHELTERS_TABLE").scan, Limit=1)):
        ensure_shelters_seeded()
        row = table("SHELTERS_TABLE").get_item(
            Key={"shelterId": shelter_id}, ConsistentRead=True
        ).get("Item")
    return row


def get_zone_observation(zone_id: str) -> dict:
    """Return the latest zone weather record merged with static anchor metadata."""
    anchor = CATALOG.get(zone_id)
    if not anchor:
        raise ApiError(404, "ZONE_NOT_FOUND", "Zone not found.")
    row = table("ZONES_TABLE").get_item(Key={"zoneId": zone_id}, ConsistentRead=True).get("Item") or {}
    overlay = row.get("simulation") or {}
    merged = {**anchor, **{k: v for k, v in row.items() if k not in ("simulation", "zoneId")}, **overlay}
    return merged


def get_incident(incident_id: str) -> dict:
    """Fetch a dispatchable incident by ID or raise 404."""
    row = table("INCIDENTS_TABLE").get_item(
        Key={"incidentId": incident_id}, ConsistentRead=True
    ).get("Item")
    if not row or row.get("type") not in DISPATCHABLE_TYPES:
        raise ApiError(404, "INCIDENT_NOT_FOUND", "Incident not found.")
    return row


def list_incidents(status_filter: str = "ACTIVE") -> list[dict]:
    """List ACTIVE or ALL dispatchable incidents sorted newest first."""
    incidents_table = table("INCIDENTS_TABLE")
    rows: list[dict] = []
    if status_filter == "ACTIVE":
        for status in ACTIVE_STATUSES:
            rows.extend(items(
                incidents_table.query,
                IndexName="status-index",
                KeyConditionExpression=Key("status").eq(status),
            ))
    else:
        rows.extend(items(
            incidents_table.scan,
            FilterExpression=Attr("type").is_in(list(DISPATCHABLE_TYPES)),
        ))
    rows.sort(key=lambda r: r.get("createdAt", ""), reverse=True)
    return rows


def find_recent_sos(reporter_id: str, now: datetime, window_sec: int = 60) -> dict | None:
    """Return an active non-resolved SOS by reporter_id created within window_sec."""
    incidents_table = table("INCIDENTS_TABLE")
    cutoff = now.timestamp() - window_sec
    candidates: list[dict] = []
    for status in ACTIVE_STATUSES:
        candidates.extend(items(
            incidents_table.query,
            IndexName="status-index",
            KeyConditionExpression=Key("status").eq(status),
            FilterExpression=Attr("reporterId").eq(reporter_id) & Attr("type").eq("SOS"),
        ))
    candidates.sort(key=lambda r: r.get("createdAt", ""), reverse=True)
    for row in candidates:
        if row.get("type") != "SOS" or row.get("reporterId") != reporter_id:
            continue
        created = row.get("createdAt")
        if not created:
            continue
        try:
            ts = datetime.fromisoformat(created.replace("Z", "+00:00")).astimezone(timezone.utc).timestamp()
        except ValueError:
            continue
        if ts >= cutoff:
            return row
    return None


def put_incident(incident: dict) -> dict:
    """Persist a new dispatchable incident cleanly."""
    if not conditional_put(table("INCIDENTS_TABLE"), "incidentId", incident):
        raise ApiError(409, "INCIDENT_EXISTS", "Incident already exists.")
    return incident


def update_incident_fields(
    incident_id: str,
    updates: dict,
    *,
    condition_expression: str | None = None,
    extra_names: dict | None = None,
    extra_values: dict | None = None,
) -> dict:
    """Conditionally update attributes on an existing incident and return ALL_NEW."""
    names = {f"#k{i}": k for i, k in enumerate(updates)}
    values = {f":v{i}": v for i, v in enumerate(updates.values())}
    if extra_names:
        names.update(extra_names)
    if extra_values:
        values.update(extra_values)
    params = {
        "Key": {"incidentId": incident_id},
        "UpdateExpression": "SET " + ", ".join(f"#k{i} = :v{i}" for i in range(len(updates))),
        "ExpressionAttributeNames": names,
        "ExpressionAttributeValues": values,
        "ReturnValues": "ALL_NEW",
    }
    if condition_expression:
        params["ConditionExpression"] = condition_expression
    try:
        return table("INCIDENTS_TABLE").update_item(**params)["Attributes"]
    except ClientError as exc:
        if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
            raise ApiError(409, "INVALID_TRANSITION", "Incident state changed before update.") from None
        raise


def list_members_raw() -> list[dict]:
    """Query onboarded non-demo member records from FrostPulse_Users."""
    return list(items(
        table("USERS_TABLE").query,
        IndexName="role-index",
        KeyConditionExpression=Key("role").eq("member"),
        FilterExpression=(
            Attr("onboardingComplete").eq(True)
            & (Attr("isJudgeDemo").not_exists() | Attr("isJudgeDemo").eq(False))
        ),
    ))


def to_map_volunteer(user: dict) -> dict:
    """Convert a UserProfile DynamoDB record into a MapVolunteer summary."""
    skills = user.get("skills") or ["Community Responder"]
    is_driver = any("van" in s.lower() or "driver" in s.lower() for s in skills) or bool(user.get("vehicle"))
    result = {
        "userId": user["userId"],
        "name": user["name"],
        "unitRole": "RELIEF_DRIVER" if is_driver else "VOLUNTEER",
        "zoneId": user.get("zoneId", ""),
        "lat": user["lat"],
        "lon": user["lon"],
        "available": bool(user.get("available", False)),
        "skills": skills,
        "activeIncidentId": user.get("activeIncidentId"),
    }
    if user.get("vehicle"):
        result["vehicle"] = user["vehicle"]
    return result


def list_volunteers(zone_id: str | None = None) -> list[dict]:
    """Return volunteers (optionally filtered by zoneId)."""
    vols = []
    for user in list_members_raw():
        if not user.get("volunteerMode") and not user.get("available"):
            continue
        if zone_id and user.get("zoneId") != zone_id:
            continue
        vols.append(to_map_volunteer(user))
    return vols


def list_member_pins(zone_id: str | None = None) -> list[dict]:
    """Return registered member map pins (optionally filtered by zoneId)."""
    pins = []
    for user in list_members_raw():
        if zone_id and user.get("zoneId") != zone_id:
            continue
        conditions = user.get("conditions") or []
        pins.append({
            "userId": user["userId"],
            "name": user["name"],
            "zoneId": user.get("zoneId", ""),
            "lat": user["lat"],
            "lon": user["lon"],
            "age": user.get("age", 0),
            "riskTag": " · ".join(conditions) if conditions else "REGISTERED",
            "checkinStatus": user.get("latestCheckinStatus", "OK"),
        })
    return pins


def set_volunteer_duty(user_id: str, *, available: bool, active_incident_id: str | None) -> None:
    """Update a responder's availability and activeIncidentId when assigned or resolved."""
    if not os.environ.get("USERS_TABLE"):
        return
    try:
        table("USERS_TABLE").update_item(
            Key={"userId": user_id},
            UpdateExpression="SET available = :avail, activeIncidentId = :inc",
            ConditionExpression="attribute_exists(userId)",
            ExpressionAttributeValues={":avail": available, ":inc": active_incident_id},
        )
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
