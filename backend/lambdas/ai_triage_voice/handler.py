import logging
import os
import re
import time
from functools import lru_cache

import boto3
from botocore.exceptions import BotoCoreError, ClientError

from lambdas.auth.handler import ApiError, invalid, parse_body, session_profile
from shared.responses import json_response

from .audio import attach_audio
from .brief import SDK_CONFIG, checkin_brief, incident_brief


@lru_cache
def incidents():
    return boto3.resource("dynamodb", config=SDK_CONFIG).Table(os.environ["INCIDENTS_TABLE"])


def language(data):
    value = data.get("lang", "en")
    if value not in ("en", "hi"):
        raise invalid("lang")
    return value


def get_incident(incident_id):
    if not isinstance(incident_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", incident_id):
        raise ApiError(404, "INCIDENT_NOT_FOUND", "Incident not found.")
    row = incidents().get_item(Key={"incidentId": incident_id}, ConsistentRead=True).get("Item")
    if not row or row.get("type") not in ("SOS", "MED_CHECK", "UNHOUSED"):
        raise ApiError(404, "INCIDENT_NOT_FOUND", "Incident not found.")
    return row


def can_read_incident(profile, incident):
    if profile["role"] == "member":
        assigned = incident.get("assignedVolunteer") or {}
        return profile["userId"] in (incident.get("reporterId"), assigned.get("userId"))
    if profile["role"] == "admin":
        tier = profile.get("adminTier")
        scope = profile.get("scopeId")
        return tier == "HQ" or bool(scope and (
            (tier == "WARD" and scope == incident.get("zoneId"))
            or (tier == "CAMP" and scope == incident.get("targetShelterId"))
        ))
    return False


def checkin_voice(profile, checkin_id, lang):
    if (profile["role"] != "member" or not isinstance(checkin_id, str)
            or not re.fullmatch(r"chk_[0-9a-f]{32}", checkin_id)):
        raise ApiError(404, "CHECKIN_NOT_FOUND", "Check-in not found.")
    row = incidents().get_item(
        Key={"incidentId": "INCIDENT#" + checkin_id}, ConsistentRead=True,
    ).get("Item")
    if (not row or row.get("userId") != profile["userId"] or row.get("checkinStatus") != "PENDING"
            or row.get("weatherExpiresAt", 0) <= int(time.time())):
        raise ApiError(404, "CHECKIN_NOT_FOUND", "Check-in not found.")
    return attach_audio(checkin_brief(lang))


def handler(event, context):
    route = event.get("routeKey")
    # The SOS workflow invokes Lambda directly under IAM. An HTTP request always has a routeKey.
    if route is None and event.get("action") == "prepareIncident" and "requestContext" not in event:
        lang = language(event)
        return attach_audio(incident_brief(get_incident(event.get("incidentId")), lang))
    try:
        if route not in ("POST /incidents/{id}/brief", "POST /checkins/{id}/voice"):
            raise ApiError(404, "NOT_FOUND", "Route not found.")
        profile = session_profile(event)
        lang = language(parse_body(event))
        record_id = (event.get("pathParameters") or {}).get("id")
        if route == "POST /incidents/{id}/brief":
            incident = get_incident(record_id)
            if not can_read_incident(profile, incident):
                raise ApiError(404, "INCIDENT_NOT_FOUND", "Incident not found.")
            body = attach_audio(incident_brief(incident, lang))
        else:
            body = checkin_voice(profile, record_id, lang)
        status = 200
    except ApiError as exc:
        status, body = exc.status, {"code": exc.code, "message": exc.message}
    except (ClientError, BotoCoreError) as exc:
        logging.warning("Brief record lookup unavailable: %s", type(exc).__name__)
        status, body = 503, {"code": "UNAVAILABLE", "message": "Brief temporarily unavailable."}
    response = json_response(status, body)
    response["headers"] = {"Content-Type": "application/json", "Cache-Control": "no-store"}
    return response
