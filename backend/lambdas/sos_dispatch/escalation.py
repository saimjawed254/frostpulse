import json
import logging
import os
from datetime import datetime, timezone
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from lambdas.auth.handler import ApiError
from lambdas.weather_shield.forecast import stamp
from shared.responses import DecimalEncoder

from .events import emit_event
from .matching import rank_volunteers, volunteers_in_ring
from .store import get_incident, get_zone_observation, list_volunteers, update_incident_fields

_SDK_CONFIG = Config(connect_timeout=2, read_timeout=4, retries={"total_max_attempts": 1})


@lru_cache
def _sfn_client():
    return boto3.client("stepfunctions", config=_SDK_CONFIG)


@lru_cache
def _lambda_client():
    return boto3.client("lambda", config=_SDK_CONFIG)


def prepare_incident_brief(incident_id: str, lang: str = "en") -> dict | None:
    """Ask AiTriageVoiceFunction (if configured) to synthesize a brief for responders."""
    fn_arn = os.environ.get("AI_TRIAGE_VOICE_FUNCTION_ARN", "").strip()
    if not fn_arn:
        return None
    try:
        resp = _lambda_client().invoke(
            FunctionName=fn_arn,
            InvocationType="RequestResponse",
            Payload=json.dumps({
                "action": "prepareIncident",
                "incidentId": incident_id,
                "lang": lang if lang in ("en", "hi") else "en",
            }).encode("utf-8"),
        )
        raw = resp.get("Payload")
        if not raw or resp.get("FunctionError"):
            return None
        parsed = json.loads(raw.read().decode("utf-8"))
        return parsed if isinstance(parsed, dict) else None
    except (BotoCoreError, ClientError, ValueError) as exc:
        logging.warning("AI triage voice prepare failed for %s: %s", incident_id, type(exc).__name__)
        return None


def start_escalation(
    incident: dict,
    *,
    demo_fast_mode: bool = False,
    now: datetime | None = None,
) -> dict:
    """Start sos_escalation_sm execution when configured, or return local metadata."""
    instant = now or datetime.now(timezone.utc)
    wait_sec = 8 if demo_fast_mode else 30
    sm_arn = os.environ.get("SOS_ESCALATION_SM_ARN", "").strip()
    stage = incident.get("status", "RINGING_500M")
    if not sm_arn:
        return {
            "executionArn": f"local:sos_escalation_sm:{incident['incidentId']}",
            "stage": stage,
            "escalateInSec": wait_sec,
        }

    exec_name = f"{incident['incidentId']}_{int(instant.timestamp())}"[:80]
    payload = {
        "incidentId": incident["incidentId"],
        "demoFastMode": bool(demo_fast_mode),
        "waitSeconds": wait_sec,
    }
    try:
        started = _sfn_client().start_execution(
            stateMachineArn=sm_arn,
            name=exec_name,
            input=json.dumps(payload, cls=DecimalEncoder),
        )
        return {
            "executionArn": started["executionArn"],
            "stage": stage,
            "escalateInSec": wait_sec,
        }
    except (BotoCoreError, ClientError) as exc:
        logging.warning("Failed to start Step Functions escalation: %s", type(exc).__name__)
        return {
            "executionArn": f"fallback:sos_escalation_sm:{incident['incidentId']}",
            "stage": stage,
            "escalateInSec": wait_sec,
        }


def match_responders_task(event: dict) -> dict:
    """Step Functions Task 1: find 0-500m and 500m-2km available responders."""
    incident_id = event["incidentId"]
    incident = get_incident(incident_id)
    zone = get_zone_observation(incident["zoneId"])
    ranked = rank_volunteers(
        incident["lat"],
        incident["lon"],
        list_volunteers(),
        exclude_user_id=incident.get("reporterId"),
        only_available=True,
        fog_warning=bool(zone.get("fogWarning")),
    )
    ring_500m = [v["userId"] for v in volunteers_in_ring(ranked, "0-500m")]
    ring_2km = [v["userId"] for v in volunteers_in_ring(ranked, "500m-2km")]

    if ring_500m and incident.get("status") == "RINGING_500M":
        brief = prepare_incident_brief(incident_id, "en")
        if brief and brief.get("audioUrl"):
            try:
                incident = update_incident_fields(
                    incident_id,
                    {"audioUrl": brief["audioUrl"]},
                    condition_expression="#st = :ringing",
                    extra_names={"#st": "status"},
                    extra_values={":ringing": "RINGING_500M"},
                )
            except ApiError:
                pass
        emit_event(
            "VOICE_CALL_INCOMING",
            incident,
            target_user_ids=ring_500m,
            zone_id=incident["zoneId"],
        )

    return {
        "incidentId": incident_id,
        "count500m": len(ring_500m),
        "responders500m": ring_500m,
        "responders2km": ring_2km,
        "waitSeconds": 8 if event.get("demoFastMode") else 30,
    }


def check_status_task(event: dict) -> dict:
    """Step Functions Task 2: read current DynamoDB incident status after Wait."""
    incident_id = event["incidentId"]
    incident = get_incident(incident_id)
    status = incident.get("status", "OPEN")
    return {
        "incidentId": incident_id,
        "status": status,
        "isAssigned": status in ("DISPATCHED", "EN_ROUTE", "RESOLVED"),
        "responders2km": event.get("responders2km", []),
    }


def escalate_2km_task(event: dict, now: datetime | None = None) -> dict:
    """Step Functions Task 3: promote unanswered SOS to ESCALATED_2KM."""
    instant = now or datetime.now(timezone.utc)
    incident_id = event["incidentId"]
    incident = get_incident(incident_id)
    current_status = incident.get("status")
    if current_status in ("DISPATCHED", "EN_ROUTE", "RESOLVED", "DECLINED"):
        return {"incidentId": incident_id, "status": current_status, "escalated": False}
    if current_status == "ESCALATED_2KM":
        return {"incidentId": incident_id, "status": "ESCALATED_2KM", "escalated": False}

    step_fn = dict(incident.get("stepFunction") or {})
    step_fn["stage"] = "ESCALATED_2KM"
    timeline = list(incident.get("timeline") or [])
    detail = (
        "0 volunteers within 500m — immediate 2km escalation"
        if event.get("count500m") == 0
        else "500m window elapsed unanswered — broadcast to 2km radius + HQ"
    )
    timeline.append({"at": stamp(instant), "event": "ESCALATED_2KM", "detail": detail})

    try:
        updated = update_incident_fields(
            incident_id,
            {"status": "ESCALATED_2KM", "stepFunction": step_fn, "timeline": timeline},
            condition_expression="#st IN (:open, :ringing)",
            extra_names={"#st": "status"},
            extra_values={":open": "OPEN", ":ringing": "RINGING_500M"},
        )
    except ApiError:
        latest = get_incident(incident_id)
        return {"incidentId": incident_id, "status": latest.get("status"), "escalated": False}

    emit_event(
        "ESCALATION_2KM",
        updated,
        target_user_ids=event.get("responders2km") or [],
        zone_id=updated["zoneId"],
        now=instant,
    )
    emit_event("INCIDENT_UPDATED", updated, zone_id=updated["zoneId"], now=instant)
    return {"incidentId": incident_id, "status": "ESCALATED_2KM", "escalated": True}


def task_handler(event: dict, context=None) -> dict:
    """Entrypoint invoked by AWS Step Functions sos_escalation_sm."""
    action = event.get("action")
    if action == "match_responders":
        return match_responders_task(event)
    if action == "check_status":
        return check_status_task(event)
    if action == "escalate_2km":
        return escalate_2km_task(event)
    raise ValueError(f"Unsupported Step Functions task action: {action}")
