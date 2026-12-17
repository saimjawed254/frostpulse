from datetime import datetime, timezone

from shared.realtime import emit_realtime_event

from .forecast import ANCHORS, fetch_weather, grid_point
from .store import GRID_KEY, persist_observation
from .wellness import issue_checkins, risk_advisory


def handler(event, context):
    now = datetime.now(timezone.utc)
    samples = fetch_weather(now)
    critical = {}
    for anchor, sample in zip(ANCHORS, samples[:len(ANCHORS)], strict=True):
        zone_id = anchor["zoneId"]
        if not persist_observation(zone_id, {**sample, "name": anchor["name"],
                                   "wardCode": anchor["wardCode"], "radiusM": anchor["radiusM"]}):
            continue
        zone = {**anchor, **sample}
        risk_advisory(zone, now)
        if sample["riskLevel"] == "CRITICAL" or sample["fogWarning"]:
            emit_realtime_event("ZONE_ALERT", zone, zone_id=zone_id, now=now)
        if sample["riskLevel"] == "CRITICAL":
            critical[zone_id] = zone

    grid = samples[len(ANCHORS):]
    persist_observation(GRID_KEY, {
        "gridPoints": [grid_point(point) for point in grid],
        "updatedAt": min(point["updatedAt"] for point in grid),
    })
    issued = issue_checkins(critical, now)
    return {"sampled": len(samples), "criticalZones": len(critical), "checkinsCreated": len(issued)}
