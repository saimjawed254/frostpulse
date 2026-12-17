import json
import logging
import os
from datetime import datetime, timezone
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from shared.responses import DecimalEncoder

_SDK_CONFIG = Config(connect_timeout=2, read_timeout=3, retries={"total_max_attempts": 1})


@lru_cache
def _lambda_client():
    return boto3.client("lambda", config=_SDK_CONFIG)


def emit_realtime_event(
    event_type: str,
    payload: dict,
    *,
    target_user_ids: list[str] | None = None,
    zone_id: str | None = None,
    now: datetime | None = None,
) -> dict | None:
    """Best-effort async broadcast to WebsocketAlertsFunction when configured."""
    fn_arn = os.environ.get("WEBSOCKET_ALERTS_FUNCTION_ARN", "").strip()
    if not fn_arn:
        return None
    instant = now or datetime.now(timezone.utc)
    envelope = {
        "event": event_type,
        "payload": payload,
        "timestamp": instant.astimezone(timezone.utc).isoformat(timespec="seconds"),
    }
    body = {
        "action": "broadcast",
        "envelope": envelope,
        "targetUserIds": target_user_ids or [],
        "zoneId": zone_id,
    }
    try:
        _lambda_client().invoke(
            FunctionName=fn_arn,
            InvocationType="Event",
            Payload=json.dumps(body, cls=DecimalEncoder).encode("utf-8"),
        )
    except (BotoCoreError, ClientError) as exc:
        logging.warning("Realtime broadcast failed for %s: %s", event_type, type(exc).__name__)
    return envelope
