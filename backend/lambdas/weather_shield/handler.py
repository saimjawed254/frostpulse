import logging
import os
import re
from collections import Counter
from datetime import datetime, timezone
from decimal import Decimal
from time import monotonic

from boto3.dynamodb.conditions import Attr
from botocore.exceptions import ClientError

from lambdas.auth.handler import ApiError, invalid, parse_body, session_profile, string
from shared.realtime import emit_realtime_event
from shared.responses import json_response

from .forecast import stamp
from .store import CATALOG, GRID_KEY, items, observation_grid, simulation_overlay, table, zone_view
from .wellness import ADVISORY_PREFIX, advisory, checkins, issue_checkins, public_record, records, respond


_weather_cache = None


def known_zone(zone_id):
    if not isinstance(zone_id, str) or zone_id not in CATALOG:
        raise ApiError(404, "ZONE_NOT_FOUND", "Zone not found.")
    return zone_id


def zone_record(zone_id):
    row = table("ZONES_TABLE").get_item(Key={"zoneId": zone_id}, ConsistentRead=True).get("Item")
    if not row or "tempHistory6h" not in row:
        raise ApiError(409, "WEATHER_PENDING", "Weather data will be available after the first poll.")
    return row


def weather(now):
    global _weather_cache
    if _weather_cache and monotonic() - _weather_cache[0] < 15:
        return _weather_cache[1]
    rows = {row["zoneId"]: row for row in items(table("ZONES_TABLE").scan)}
    zone_rows = [rows[key] for key in CATALOG if key in rows and "tempHistory6h" in rows[key]]
    counts = Counter(row["zoneId"] for row in checkins(now, Attr("checkinStatus").eq("PENDING"))) if zone_rows else {}
    zones = [zone_view(row, counts.get(row["zoneId"], 0)) for row in zone_rows]
    grid = rows.get(GRID_KEY, {}).get("gridPoints", [])
    point_data = observation_grid(zones, grid)
    source = "AWS_OPEN_METEO" if zones else "WEATHER_PENDING"
    if zones:
        oldest = min(datetime.fromisoformat(row["updatedAt"]) for row in zone_rows)
        if (now - oldest).total_seconds() > 2700:
            source = "AWS_OPEN_METEO_STALE"
    result = {"zones": zones, "gridPoints": point_data, "source": source}
    _weather_cache = (monotonic(), result)
    return result


def authorize_admin(profile, *tiers):
    if profile["role"] != "admin" or profile.get("adminTier") not in tiers:
        raise ApiError(403, "FORBIDDEN", "Your account cannot perform this action.")
    return profile["adminTier"]


def scoped_zone(profile, zone_id):
    tier = authorize_admin(profile, "HQ", "WARD")
    if tier == "WARD" and (not zone_id or zone_id != profile.get("scopeId")):
        raise ApiError(403, "FORBIDDEN", "Zone is outside your jurisdiction.")
    return tier


def list_checkins(profile, zone_id, now):
    if zone_id is not None:
        known_zone(zone_id)
    filters = []
    if profile["role"] == "member":
        filters.append(Attr("userId").eq(profile["userId"]))
    else:
        tier = authorize_admin(profile, "HQ", "WARD")
        if tier == "WARD":
            zone_id = zone_id or profile.get("scopeId")
            scoped_zone(profile, zone_id)
    if zone_id:
        filters.append(Attr("zoneId").eq(zone_id))
    result = sorted((public_record(row) for row in checkins(now, *filters)),
                    key=lambda row: row["createdAt"], reverse=True)
    return {"checkins": result[:100]}


def trigger_checkins(profile, data, now):
    zone_id = known_zone(data.get("zoneId"))
    scoped_zone(profile, zone_id)
    zone = zone_view(zone_record(zone_id))
    issued = issue_checkins({zone_id: zone}, now)
    return {"triggeredCount": len(issued), "checkins": issued}


def respond_to_checkin(profile, checkin_id, data, now):
    if profile["role"] != "member":
        raise ApiError(403, "FORBIDDEN", "Only the member receiving the check-in can respond.")
    if not re.fullmatch(r"chk_[0-9a-f]{32}", checkin_id):
        raise ApiError(404, "CHECKIN_NOT_FOUND", "Check-in not found.")
    status = data.get("response")
    if status not in ("OK", "NEED_RUNNER"):
        raise invalid("response")
    need = string(data, "needType", 160).strip() if data.get("needType") is not None else ""
    return respond(profile, checkin_id, status, need, CATALOG, now)


def recent_advisories(profile, now):
    if profile["role"] == "admin" and profile.get("adminTier") == "HQ":
        filters = []
    else:
        zone = profile.get("scopeId") if profile.get("adminTier") == "WARD" else profile.get("zoneId")
        filters = [Attr("zoneId").eq(None) | Attr("zoneId").eq(zone)]
    alerts = sorted((public_record(row) for row in records(ADVISORY_PREFIX, now, *filters)),
                    key=lambda row: row["createdAt"], reverse=True)
    return {"broadcasts": alerts[:15]}


def send_advisory(profile, data, now):
    zone_id = data.get("zoneId")
    tier = scoped_zone(profile, zone_id)
    if zone_id is not None:
        known_zone(zone_id)
    message = string(data, "message", 280).strip()
    severity = data.get("severity")
    if not message or severity not in ("INFO", "WARNING", "CRITICAL"):
        raise invalid("advisory")
    return {"alert": advisory(now, tier, zone_id, message, severity)}


def authorize_simulator(profile):
    authorize_admin(profile, "HQ")
    if os.environ.get("WEATHER_SIMULATOR_ENABLED") != "true":
        raise ApiError(403, "SIMULATOR_DISABLED", "The simulator is disabled for this environment.")


def bounded_number(data, field, lower, upper):
    value = data.get(field)
    if type(value) not in (int, Decimal) or not lower <= value <= upper:
        raise invalid(field)
    return value


def simulate(profile, data, now):
    global _weather_cache
    authorize_simulator(profile)
    zone_id = known_zone(data.get("zoneId"))
    temp = bounded_number(data, "newTempC", -50, 60)
    drop = abs(bounded_number(data, "tempDropC", -60, 60))
    visibility = bounded_number(data, "visibilityM", 0, 100000)
    trigger = data.get("triggerSeniorCheckins")
    if not isinstance(trigger, bool):
        raise invalid("triggerSeniorCheckins")
    live = zone_record(zone_id)
    overlay = simulation_overlay(live, temp, drop, round(visibility), stamp(now))
    row = table("ZONES_TABLE").update_item(
        Key={"zoneId": zone_id}, UpdateExpression="SET simulation = :overlay",
        ExpressionAttributeValues={":overlay": overlay}, ReturnValues="ALL_NEW",
    )["Attributes"]
    _weather_cache = None
    view = zone_view(row)
    issued = issue_checkins({zone_id: view}, now, simulated=True) if trigger else []
    pending = sum(1 for _ in checkins(now, Attr("checkinStatus").eq("PENDING") & Attr("zoneId").eq(zone_id)))
    final_view = zone_view(row, pending)
    emit_realtime_event("ZONE_ALERT", final_view, zone_id=zone_id, now=now)
    return {"zone": final_view, "triggeredCheckins": issued}


def reset(profile, now):
    global _weather_cache
    authorize_simulator(profile)
    for zone_id in CATALOG:
        try:
            table("ZONES_TABLE").update_item(
                Key={"zoneId": zone_id}, UpdateExpression="REMOVE simulation",
                ConditionExpression="attribute_exists(simulation)",
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] != "ConditionalCheckFailedException":
                raise
    _weather_cache = None
    return {"reset": True, "timestamp": stamp(now)}


def dispatch(event, now):
    route = event.get("routeKey")
    if route == "GET /zones":
        return weather(now)
    profile = session_profile(event)
    if route == "GET /checkins":
        return list_checkins(profile, (event.get("queryStringParameters") or {}).get("zoneId"), now)
    if route == "GET /broadcasts":
        return recent_advisories(profile, now)
    if route == "POST /simulate/reset":
        return reset(profile, now)
    data = parse_body(event)
    if route == "POST /checkins/trigger":
        return trigger_checkins(profile, data, now)
    if route == "POST /checkins/{id}/respond":
        return respond_to_checkin(profile, (event.get("pathParameters") or {}).get("id", ""), data, now)
    if route == "POST /broadcasts/alert":
        return send_advisory(profile, data, now)
    if route == "POST /simulate/cold-snap":
        return simulate(profile, data, now)
    raise ApiError(404, "NOT_FOUND", "Route not found.")


def handler(event, context):
    try:
        status, body = 200, dispatch(event, datetime.now(timezone.utc))
    except ApiError as exc:
        status, body = exc.status, {"code": exc.code, "message": exc.message}
    except ClientError as exc:
        logging.warning("Weather dependency failed: %s %s", event.get("routeKey"), exc.response["Error"]["Code"])
        status, body = 503, {"code": "UNAVAILABLE", "message": "Weather service temporarily unavailable."}
    response = json_response(status, body)
    response["headers"] = {"Content-Type": "application/json", "Cache-Control": "no-store"}
    return response
