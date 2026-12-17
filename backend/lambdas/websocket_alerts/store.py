from datetime import datetime, timezone

from lambdas.weather_shield.forecast import stamp
from lambdas.weather_shield.store import items, table

CONNECTION_TTL_SECONDS = 24 * 3600


def save_connection(connection_id: str, profile: dict, now: datetime | None = None) -> dict:
    """Persist an authenticated WebSocket connection in FrostPulse_Connections."""
    instant = now or datetime.now(timezone.utc)
    item = {
        "connectionId": connection_id,
        "userId": profile["userId"],
        "role": profile["role"],
        "adminTier": profile.get("adminTier"),
        "scopeId": profile.get("scopeId"),
        "zoneId": profile.get("zoneId", ""),
        "connectedAt": stamp(instant),
        "expiresAt": int(instant.timestamp()) + CONNECTION_TTL_SECONDS,
    }
    if profile.get("lat") is not None:
        item["lat"] = profile["lat"]
    if profile.get("lon") is not None:
        item["lon"] = profile["lon"]
    table("CONNECTIONS_TABLE").put_item(Item=item)
    return item


def delete_connection(connection_id: str) -> None:
    """Delete a disconnected or stale (410 Gone) WebSocket connection."""
    if not connection_id:
        return
    table("CONNECTIONS_TABLE").delete_item(Key={"connectionId": connection_id})


def list_connections(now: datetime | None = None) -> list[dict]:
    """Return active non-expired connections from FrostPulse_Connections."""
    cutoff = int((now or datetime.now(timezone.utc)).timestamp())
    return [
        row
        for row in items(table("CONNECTIONS_TABLE").scan)
        if int(row.get("expiresAt", 0)) > cutoff
    ]
