import json
import logging
import os
import re
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError


SDK_CONFIG = Config(connect_timeout=2, read_timeout=4, retries={"total_max_attempts": 1})
TOPIC_PATTERNS = {
    "CHEST_TIGHTNESS": re.compile(r"\bchest tightness\b", re.I),
    "BREATHING_TROUBLE": re.compile(r"\b(?:breathing trouble|trouble breathing|difficulty breathing)\b", re.I),
    "ACCIDENT_OR_FALL": re.compile(r"\b(?:accident|fall|fell)\b", re.I),
    "SHIVERING": re.compile(r"\bshivering\b", re.I),
}
TOPIC_LABELS = {
    "en": {
        "CHEST_TIGHTNESS": "chest tightness", "BREATHING_TROUBLE": "breathing difficulty",
        "ACCIDENT_OR_FALL": "an accident or fall", "SHIVERING": "shivering",
    },
    "hi": {
        "CHEST_TIGHTNESS": "सीने में जकड़न", "BREATHING_TROUBLE": "साँस लेने में कठिनाई",
        "ACCIDENT_OR_FALL": "दुर्घटना या गिरना", "SHIVERING": "कँपकँपी",
    },
}


@lru_cache
def bedrock():
    return boto3.client("bedrock-runtime", config=SDK_CONFIG)


def report_topics(notes):
    if not isinstance(notes, str):
        return ()
    # Medical profile notes are separate from the reporter's submitted SOS text.
    report = re.split(r"\bmed(?:ical)? (?:note|instructions?)\s*:", notes[:2000], maxsplit=1, flags=re.I)[0]
    return tuple(topic for topic, pattern in TOPIC_PATTERNS.items() if pattern.search(report))


@lru_cache(maxsize=16)
def organize_topics(topics):
    result = bedrock().converse(
        modelId=os.environ["TRIAGE_MODEL_ID"],
        system=[{"text": (
            "Organize report mentions into a short handoff. Group related concepts for readability, "
            "without assessing urgency. Return only a JSON object with the key topics, containing "
            "each supplied code exactly once. Use only the supplied codes."
        )}],
        messages=[{"role": "user", "content": [{"text": json.dumps({"topics": topics})}]}],
        inferenceConfig={"maxTokens": 128, "temperature": 0},
    )
    if result.get("stopReason") != "end_turn":
        raise ValueError("incomplete topic summary")
    content = result["output"]["message"]["content"]
    if len(content) != 1 or not isinstance(content[0].get("text"), str):
        raise ValueError("unexpected Bedrock response")
    parsed = json.loads(content[0]["text"])
    if not isinstance(parsed, dict) or parsed.keys() != {"topics"}:
        raise ValueError("unexpected topic schema")
    ordered = parsed["topics"]
    if (not isinstance(ordered, list) or len(ordered) != len(topics)
            or any(not isinstance(topic, str) for topic in ordered) or set(ordered) != set(topics)):
        raise ValueError("ungrounded topic summary")
    return tuple(ordered)


def incident_brief(incident, lang):
    topics = report_topics(incident.get("notes")) if incident["type"] == "SOS" else ()
    source = "template"
    if topics:
        try:
            topics = organize_topics(topics)
            source = "bedrock"
        except (BotoCoreError, ClientError, ValueError, KeyError, TypeError) as exc:
            logging.warning("Bedrock brief unavailable: %s", type(exc).__name__)

    kind = incident["type"]
    if lang == "hi":
        text = {
            "SOS": "आपात सहायता का अनुरोध मिला है।",
            "MED_CHECK": "कुशलक्षेम जाँच के दौरान सहायता का अनुरोध मिला है।",
            "UNHOUSED": "राहत सहायता का अनुरोध मिला है।",
        }[kind]
        if topics:
            text += " रिपोर्ट में इन बातों का उल्लेख है: " + ", ".join(TOPIC_LABELS[lang][t] for t in topics) + "।"
        text += " कृपया रिपोर्ट करने वाले व्यक्ति से विवरण की पुष्टि करें।"
    else:
        text = {
            "SOS": "An emergency assistance request was received.",
            "MED_CHECK": "A resident requested assistance during a wellness check.",
            "UNHOUSED": "A relief assistance request was received.",
        }[kind]
        if topics:
            text += " The report mentions " + ", ".join(TOPIC_LABELS[lang][t] for t in topics) + "."
        text += " Confirm the details with the reporter."
    return {"text": text, "language": lang, "topics": list(topics), "source": source}


def checkin_brief(lang):
    text = {
        "en": "This is your winter wellness check-in. Please confirm you are safe or request help in the app.",
        "hi": "यह सर्दियों में आपकी कुशलक्षेम की जाँच है। कृपया ऐप में बताएँ कि आप सुरक्षित हैं या सहायता चाहते हैं।",
    }
    return {"text": text[lang], "language": lang, "topics": [], "source": "template"}
