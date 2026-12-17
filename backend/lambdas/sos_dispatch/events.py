import json
import logging
import os
from datetime import datetime, timezone
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from shared.responses import DecimalEncoder

DISPATCH_EVENTS = (
    "SOS_CREATED",
    "VOICE_CALL_INCOMING",
    "ESCALATION_2KM",
    "CAMP_TASK_ASSIGNED",
    "INCIDENT_UPDATED",
)

_SDK_CONFIG = Config(connect_timeout=2, read_timeout=3, retries={"total_max_attempts": 1})


@lru_cache
def _lambda_client():
    return boto3.client("lambda", config=_SDK_CONFIG)


def build_envelope(event_type: str, payload: dict, now: datetime | None = None) -> dict:
    """Create a WsEnvelope dictionary matching contracts/types.ts."""
    instant = now or datetime.now(timezone.utc)
    return {
        "event": event_type,
        "payload": payload,
        "timestamp": instant.astimezone(timezone.utc).isoformat(timespec="seconds"),
    }


def emit_event(
    event_type: str,
    payload: dict,
    *,
    target_user_ids: list[str] | None = None,
    zone_id: str | None = None,
    now: datetime | None = None,
) -> dict:
    """Publish a realtime dispatch event when websocket_alerts is configured.

    Falls back to a structured log entry so SOS dispatch operates cleanly
    over HTTP + polling before websocket_alerts is deployed.
    """
    if event_type not in DISPATCH_EVENTS:
        raise ValueError(f"Unsupported dispatch event: {event_type}")
    envelope = build_envelope(event_type, payload, now=now)
    fanout_fn = os.environ.get("WEBSOCKET_ALERTS_FUNCTION_ARN", "").strip()
    if not fanout_fn:
        logging.info("Dispatch event queued (polling mode): %s", event_type)
        return envelope

    body = {
        "action": "broadcast",
        "envelope": envelope,
        "targetUserIds": target_user_ids or [],
        "zoneId": zone_id,
    }
    try:
        _lambda_client().invoke(
            FunctionName=fanout_fn,
            InvocationType="Event",
            Payload=json.dumps(body, cls=DecimalEncoder).encode("utf-8"),
        )
    except (BotoCoreError, ClientError) as exc:
        logging.warning("Realtime fanout invoke failed for %s: %s", event_type, type(exc).__name__)
    return envelope
