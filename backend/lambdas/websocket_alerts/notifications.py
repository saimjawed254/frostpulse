import logging
import os
import re
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from lambdas.auth.handler import get_profile

_EMAIL_RE = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+")
_SDK_CONFIG = Config(connect_timeout=2, read_timeout=4, retries={"total_max_attempts": 1})


@lru_cache
def _sns_client():
    return boto3.client("sns", config=_SDK_CONFIG)


@lru_cache
def _ses_client():
    return boto3.client("ses", config=_SDK_CONFIG)


def _valid_emails(candidates: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for raw in candidates:
        email = (raw or "").strip().lower()
        if email and _EMAIL_RE.fullmatch(email) and email not in seen:
            seen.add(email)
            result.append(email)
        if len(result) >= 20:
            break
    return result


def _escalation_recipients(incident: dict) -> list[str]:
    candidates = [
        item.strip()
        for item in os.environ.get("ALERT_ESCALATION_EMAILS", "").split(",")
        if item.strip()
    ]
    reporter_id = incident.get("reporterId")
    if reporter_id and os.environ.get("USERS_TABLE"):
        try:
            reporter = get_profile(reporter_id)
            if reporter:
                for contact in reporter.get("trustedContacts") or []:
                    if isinstance(contact, dict) and contact.get("email"):
                        candidates.append(contact["email"])
        except (BotoCoreError, ClientError) as exc:
            logging.warning("Reporter lookup for SES contacts failed: %s", type(exc).__name__)
    return _valid_emails(candidates)


def _format_escalation_message(incident: dict) -> tuple[str, str]:
    zone_name = incident.get("zoneName") or incident.get("zoneId") or "Patna"
    reporter = incident.get("reporterName") or "Resident"
    notes = incident.get("notes") or "Emergency SOS escalated to 2km radius"
    lat = incident.get("lat", "")
    lon = incident.get("lon", "")
    inc_id = incident.get("incidentId", "")
    subject = f"FrostPulse 2km SOS Escalation - {zone_name}"
    body = (
        f"FrostPulse Emergency Escalation (2km Radius)\n"
        f"Incident: {inc_id}\n"
        f"Zone: {zone_name}\n"
        f"Reporter: {reporter}\n"
        f"Details: {notes}\n"
        f"Coordinates: {lat}, {lon}\n"
        f"Status: {incident.get('status', 'ESCALATED_2KM')}\n"
    )
    return subject, body


def notify_2km_escalation(incident: dict) -> dict:
    """Publish SNS topic and SES email notifications when an SOS reaches ESCALATED_2KM."""
    subject, body = _format_escalation_message(incident)
    sns_published = False
    emails_sent = 0

    topic_arn = os.environ.get("ALERT_SNS_TOPIC_ARN", "").strip()
    if topic_arn:
        try:
            _sns_client().publish(
                TopicArn=topic_arn,
                Subject=subject[:100],
                Message=body,
            )
            sns_published = True
        except (BotoCoreError, ClientError) as exc:
            logging.warning("SNS escalation publish failed: %s", type(exc).__name__)

    sender = os.environ.get("ALERT_SES_SENDER", "").strip()
    recipients = _escalation_recipients(incident) if sender else []
    if sender and recipients:
        try:
            _ses_client().send_email(
                Source=sender,
                Destination={"ToAddresses": recipients},
                Message={
                    "Subject": {"Data": subject, "Charset": "UTF-8"},
                    "Body": {"Text": {"Data": body, "Charset": "UTF-8"}},
                },
            )
            emails_sent = len(recipients)
        except (BotoCoreError, ClientError) as exc:
            logging.warning("SES escalation email failed: %s", type(exc).__name__)

    return {"snsPublished": sns_published, "emailsSent": emails_sent}
