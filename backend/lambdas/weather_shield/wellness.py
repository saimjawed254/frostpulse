import hashlib
from datetime import timedelta
from uuid import uuid4

from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import ClientError

from lambdas.auth.handler import ApiError
from shared.realtime import emit_realtime_event

from .forecast import stamp
from .store import attributes, conditional_put, items, table, transact


CHECKIN_PREFIX = "INCIDENT#"
ADVISORY_PREFIX = "BROADCAST#"
IST = timedelta(hours=5, minutes=30)


def records(prefix, now, *filters):
    condition = Attr("incidentId").begins_with(prefix) & Attr("weatherExpiresAt").gt(int(now.timestamp()))
    for item_filter in filters:
        condition &= item_filter
    return items(table("INCIDENTS_TABLE").scan, FilterExpression=condition)


def checkins(now, *filters):
    return records(CHECKIN_PREFIX + "chk_", now, *filters)


def public_record(row):
    public = {key: value for key, value in row.items()
              if key not in ("incidentId", "weatherExpiresAt", "simulation", "checkinStatus")}
    if "checkinStatus" in row:
        public["status"] = row["checkinStatus"]
    return public


def senior_members():
    return items(
        table("USERS_TABLE").query,
        IndexName="role-index", KeyConditionExpression=Key("role").eq("member"),
        FilterExpression=(Attr("age").gte(65) & Attr("onboardingComplete").eq(True)
                          & (Attr("isJudgeDemo").not_exists() | Attr("isJudgeDemo").eq(False))),
        ProjectionExpression="userId, #name, zoneId",
        ExpressionAttributeNames={"#name": "name"},
    )


def issue_checkins(zones, now, *, simulated=False):
    if not zones:
        return []
    issued = []
    destination = table("INCIDENTS_TABLE")
    day = (now + IST).date().isoformat()
    for member in senior_members():
        zone = zones.get(member.get("zoneId"))
        if zone is None:
            continue
        scope = "simulation" if simulated else "weather"
        key = f"{scope}:{day}:{zone['zoneId']}:{member['userId']}"
        checkin_id = "chk_" + hashlib.sha256(key.encode()).hexdigest()[:32]
        script = f"Winter wellness check-in for {zone['name']}. Please confirm you are safe or request help."
        row = {
            "incidentId": CHECKIN_PREFIX + checkin_id, "checkinId": checkin_id,
            "userId": member["userId"], "userName": member["name"], "zoneId": zone["zoneId"],
            "checkinStatus": "PENDING", "englishScript": script, "hindiScript": "", "audioUrl": None,
            "simulation": simulated, "createdAt": stamp(now),
            "weatherExpiresAt": int((now + timedelta(days=2)).timestamp()),
        }
        if conditional_put(destination, "incidentId", row):
            record = public_record(row)
            issued.append(record)
            emit_realtime_event("CHECKIN_ALERT", record, target_user_ids=[member["userId"]], zone_id=zone["zoneId"], now=now)
    return issued


def advisory(now, tier, zone_id, message, severity, *, alert_id=None):
    alert_id = alert_id or "brd_" + uuid4().hex
    row = {
        "incidentId": ADVISORY_PREFIX + alert_id, "alertId": alert_id,
        "senderTier": tier, "zoneId": zone_id, "message": message, "severity": severity,
        "createdAt": stamp(now), "weatherExpiresAt": int((now + timedelta(days=2)).timestamp()),
    }
    record = public_record(row)
    if conditional_put(table("INCIDENTS_TABLE"), "incidentId", row):
        emit_realtime_event("BROADCAST_ALERT", record, zone_id=zone_id, now=now)
    return record


def risk_advisory(zone, now):
    if zone["riskLevel"] != "CRITICAL" and not zone["fogWarning"]:
        return
    period = int(now.timestamp()) // (6 * 3600)
    severe = zone["riskLevel"] == "CRITICAL"
    severity = "CRITICAL" if severe else "WARNING"
    message = f"{zone['name']}: {zone['tempC']}°C, six-hour change {zone['deltaT6h']}°C."
    if zone["fogWarning"]:
        message += f" Low visibility ({zone['visibilityM']} m)."
    digest = hashlib.sha256(f"{zone['zoneId']}:{severity}:{period}".encode()).hexdigest()[:32]
    advisory(now, "HQ", zone["zoneId"], message, severity, alert_id="brd_" + digest)


def runner_incident(row, owner, zone, need, now):
    detail = need or "Requested cold-weather supplies"
    script = f"A resident in {zone['name']} requested a wellness runner."
    return {
        "incidentId": "inc_med_" + row["checkinId"].removeprefix("chk_"),
        "type": "MED_CHECK", "status": "OPEN",
        "reporterId": owner["userId"], "reporterName": owner["name"],
        "zoneId": zone["zoneId"], "zoneName": zone["name"],
        "lat": owner["lat"] if owner.get("zoneId") == zone["zoneId"] else zone["lat"],
        "lon": owner["lon"] if owner.get("zoneId") == zone["zoneId"] else zone["lon"],
        "notes": detail, "campStatus": "NONE", "hqBackupRequested": False,
        "triage": {
            "severityScore": 0, "confidence": 0, "dispatchType": "PHARMACY_RUNNER",
            "rationale": "Wellness supply request awaiting review.",
            "checklist": [], "hindiVoiceScript": "", "englishVoiceScript": script,
        },
        "timeline": [{"at": stamp(now), "event": "RUNNER_REQUESTED", "detail": detail}],
        "createdAt": stamp(now),
    }


def respond(owner, checkin_id, status, need, zone_catalog, now):
    destination = table("INCIDENTS_TABLE")
    key = {"incidentId": CHECKIN_PREFIX + checkin_id}

    def read_owned():
        row = destination.get_item(Key=key, ConsistentRead=True).get("Item")
        if (not row or row.get("userId") != owner["userId"]
                or row["weatherExpiresAt"] <= int(now.timestamp())):
            raise ApiError(404, "CHECKIN_NOT_FOUND", "Check-in not found.")
        return row

    def existing(row):
        if row["checkinStatus"] != status:
            raise ApiError(409, "ALREADY_RESPONDED", "This check-in already has a response.")
        result = {"checkinId": checkin_id, "status": status}
        if row.get("createdIncidentId"):
            result["createdIncidentId"] = row["createdIncidentId"]
        return result

    row = read_owned()
    if row["checkinStatus"] != "PENDING":
        return existing(row)

    result = {"checkinId": checkin_id, "status": status}
    values = {":status": status, ":pending": "PENDING", ":owner": owner["userId"]}
    update = "SET #status = :status"
    operations = []
    created_incident = None
    if status == "NEED_RUNNER":
        incident = runner_incident(row, owner, zone_catalog[row["zoneId"]], need, now)
        created_incident = incident
        result["createdIncidentId"] = values[":incident"] = incident["incidentId"]
        update += ", createdIncidentId = :incident"
        operations.append({"Put": {
            "TableName": destination.name, "Item": attributes(incident),
            "ConditionExpression": "attribute_not_exists(incidentId)",
        }})
    operations.append({"Update": {
        "TableName": destination.name, "Key": attributes(key), "UpdateExpression": update,
        "ConditionExpression": "#status = :pending AND userId = :owner",
        "ExpressionAttributeNames": {"#status": "checkinStatus"},
        "ExpressionAttributeValues": attributes(values),
    }})
    try:
        transact(*operations)
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "TransactionCanceledException":
            raise
        latest = read_owned()
        if latest["checkinStatus"] == "PENDING":
            raise
        return existing(latest)
    if created_incident is not None:
        emit_realtime_event("SOS_CREATED", created_incident, zone_id=row["zoneId"], now=now)
    return result
