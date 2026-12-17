import json
import logging
import os
from datetime import datetime

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from shared.responses import DecimalEncoder

from .store import delete_connection, list_connections

ALL_WS_EVENTS = (
    "ZONE_ALERT",
    "CHECKIN_ALERT",
    "SOS_CREATED",
    "VOICE_CALL_INCOMING",
    "ESCALATION_2KM",
    "CAMP_TASK_ASSIGNED",
    "BROADCAST_ALERT",
    "INCIDENT_UPDATED",
)

_SDK_CONFIG = Config(connect_timeout=2, read_timeout=3, retries={"total_max_attempts": 1})


def management_client(endpoint_url: str):
    """Create an API Gateway Management API client for the active WebSocket stage."""
    return boto3.client("apigatewaymanagementapi", endpoint_url=endpoint_url, config=_SDK_CONFIG)


def _admin_matches(conn: dict, *, zone_id: str | None = None, shelter_id: str | None = None) -> bool:
    tier = conn.get("adminTier")
    scope = conn.get("scopeId")
    if tier == "HQ":
        return True
    if tier == "WARD":
        return zone_id is None or scope == zone_id
    if tier == "CAMP":
        return bool(shelter_id and scope == shelter_id)
    return False


def should_deliver(
    conn: dict,
    event_type: str,
    payload: dict,
    *,
    target_user_ids: set[str] | None = None,
    zone_id: str | None = None,
) -> bool:
    """Return True when a connected client should receive this realtime event."""
    role = conn.get("role")
    user_id = conn.get("userId")
    conn_zone = conn.get("zoneId")
    targets = target_user_ids or set()
    eff_zone = zone_id if zone_id is not None else payload.get("zoneId")
    shelter_id = payload.get("targetShelterId")
    reporter_id = payload.get("reporterId")
    assigned_id = (payload.get("assignedVolunteer") or {}).get("userId")

    if event_type == "VOICE_CALL_INCOMING":
        return role == "member" and bool(user_id) and user_id != reporter_id and user_id in targets

    if event_type == "CAMP_TASK_ASSIGNED":
        if role == "admin":
            return _admin_matches(conn, zone_id=eff_zone, shelter_id=shelter_id)
        return bool(user_id) and (user_id == assigned_id or user_id in targets)

    if event_type in ("SOS_CREATED", "INCIDENT_UPDATED"):
        if role == "admin":
            return _admin_matches(conn, zone_id=eff_zone, shelter_id=shelter_id)
        if user_id and (user_id == reporter_id or user_id == assigned_id or user_id in targets):
            return True
        return (
            payload.get("status") in ("OPEN", "RINGING_500M", "ESCALATED_2KM")
            and bool(eff_zone)
            and conn_zone == eff_zone
        )

    if event_type == "ESCALATION_2KM":
        if role == "admin":
            return _admin_matches(conn, zone_id=eff_zone)
        if not user_id or user_id == reporter_id:
            return False
        return user_id in targets or (bool(eff_zone) and conn_zone == eff_zone)

    if event_type == "ZONE_ALERT":
        if role == "admin":
            return _admin_matches(conn, zone_id=eff_zone)
        return eff_zone is None or conn_zone == eff_zone

    if event_type == "CHECKIN_ALERT":
        if role == "admin":
            return _admin_matches(conn, zone_id=eff_zone)
        target_member = payload.get("userId")
        if target_member:
            return user_id == target_member
        return eff_zone is None or conn_zone == eff_zone

    if event_type == "BROADCAST_ALERT":
        if role == "admin":
            return _admin_matches(conn, zone_id=eff_zone)
        return eff_zone is None or conn_zone == eff_zone

    return False


def _is_gone_error(exc: ClientError) -> bool:
    code = exc.response.get("Error", {}).get("Code")
    status = exc.response.get("ResponseMetadata", {}).get("HTTPStatusCode")
    return code == "GoneException" or status == 410


def push_envelope(
    envelope: dict,
    *,
    target_user_ids: list[str] | None = None,
    zone_id: str | None = None,
    callback_url: str | None = None,
    now: datetime | None = None,
) -> dict:
    """Broadcast a WsEnvelope to matching active WebSocket connections and prune 410 Gone."""
    event_type = envelope.get("event", "")
    if event_type not in ALL_WS_EVENTS:
        raise ValueError(f"Unsupported WebSocket event: {event_type}")

    endpoint = (callback_url or os.environ.get("WEBSOCKET_CALLBACK_URL", "")).strip()
    if not endpoint:
        logging.info("Skipping WebSocket push (WEBSOCKET_CALLBACK_URL unset): %s", event_type)
        return {"matched": 0, "sent": 0, "cleaned": 0, "failed": 0}

    payload = envelope.get("payload") or {}
    targets = set(target_user_ids or [])
    connections = list_connections(now)
    recipients = [
        conn
        for conn in connections
        if should_deliver(conn, event_type, payload, target_user_ids=targets, zone_id=zone_id)
    ]
    if not recipients:
        return {"matched": 0, "sent": 0, "cleaned": 0, "failed": 0}

    client = management_client(endpoint)
    raw_bytes = json.dumps(envelope, cls=DecimalEncoder).encode("utf-8")
    sent = cleaned = failed = 0

    for conn in recipients:
        conn_id = conn["connectionId"]
        try:
            client.post_to_connection(ConnectionId=conn_id, Data=raw_bytes)
            sent += 1
        except ClientError as exc:
            if _is_gone_error(exc):
                delete_connection(conn_id)
                cleaned += 1
            else:
                failed += 1
                logging.warning("WebSocket post failed for %s: %s", conn_id, exc.response.get("Error", {}).get("Code"))
        except BotoCoreError as exc:
            failed += 1
            logging.warning("WebSocket post error for %s: %s", conn_id, type(exc).__name__)

    return {"matched": len(recipients), "sent": sent, "cleaned": cleaned, "failed": failed}
