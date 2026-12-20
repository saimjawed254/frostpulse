import json
import logging
import os

from botocore.exceptions import BotoCoreError, ClientError

from lambdas.auth.handler import cognito, get_profile

from .fanout import push_envelope
from .notifications import notify_2km_escalation
from .store import delete_connection, save_connection


def _ws_response(status_code: int, body: str | dict = "") -> dict:
    payload = body if isinstance(body, str) else json.dumps(body)
    return {"statusCode": status_code, "body": payload}


def _verify_access_token(user_id: str, access_token: str) -> bool:
    """Verify the required Cognito access token matches user_id."""
    try:
        user = cognito().get_user(AccessToken=access_token)
        attrs = {item["Name"]: item["Value"] for item in user.get("UserAttributes", [])}
        return attrs.get("sub") == user_id and attrs.get("email_verified") == "true"
    except (BotoCoreError, ClientError) as exc:
        logging.warning("WebSocket token validation failed: %s", type(exc).__name__)
        return False


def _handle_connect(event: dict) -> dict:
    ctx = event.get("requestContext") or {}
    conn_id = ctx.get("connectionId")
    if not conn_id:
        return _ws_response(400, "Missing connectionId")

    query = event.get("queryStringParameters") or {}
    user_id = (query.get("userId") or "").strip()
    if not user_id:
        return _ws_response(401, "Missing userId")

    access_token = (query.get("accessToken") or "").strip()
    if not access_token or not _verify_access_token(user_id, access_token):
        return _ws_response(401, "Invalid session")

    profile = get_profile(user_id)
    if not profile:
        return _ws_response(403, "Unknown user")

    save_connection(conn_id, profile)
    return _ws_response(200, "Connected")


def _handle_disconnect(event: dict) -> dict:
    conn_id = (event.get("requestContext") or {}).get("connectionId")
    if conn_id:
        delete_connection(conn_id)
    return _ws_response(200, "Disconnected")


def _handle_default(event: dict) -> dict:
    raw_body = event.get("body") or "{}"
    try:
        data = json.loads(raw_body)
    except ValueError:
        data = {}
    if isinstance(data, dict) and data.get("action") == "ping":
        return _ws_response(200, {"event": "PONG"})
    return _ws_response(200, "OK")


def _handle_broadcast(event: dict) -> dict:
    envelope = event.get("envelope")
    if not isinstance(envelope, dict) or not envelope.get("event"):
        raise ValueError("Missing envelope")

    ws_stats = push_envelope(
        envelope,
        target_user_ids=event.get("targetUserIds"),
        zone_id=event.get("zoneId"),
        callback_url=os.environ.get("WEBSOCKET_CALLBACK_URL"),
    )
    notify_stats = {"snsPublished": False, "emailsSent": 0}
    if envelope.get("event") == "ESCALATION_2KM":
        notify_stats = notify_2km_escalation(envelope.get("payload") or {})

    return {"ok": True, "websocket": ws_stats, "notifications": notify_stats}


def handler(event: dict, context=None) -> dict:
    """Handle API Gateway WebSocket lifecycle routes and async broadcast fanout."""
    route = (event.get("requestContext") or {}).get("routeKey")
    if route == "$connect":
        return _handle_connect(event)
    if route == "$disconnect":
        return _handle_disconnect(event)
    if route == "$default":
        return _handle_default(event)
    if event.get("action") == "broadcast":
        return _handle_broadcast(event)
    return _ws_response(404, "Route not found")
