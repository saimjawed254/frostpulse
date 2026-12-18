import json
import math
import os
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen


ANCHORS = json.loads(Path(__file__).with_name("anchors.json").read_text(encoding="utf-8"), parse_float=Decimal)
ANCHOR_COORDS = [(zone["lat"], zone["lon"]) for zone in ANCHORS]
GRID_COORDS = [(round(25.570 + row * 0.019, 4), round(85.075 + col * 0.041, 4))
               for row in range(5) for col in range(5)]
METRICS = ("lat", "lon", "tempC", "feelsLikeC", "deltaT6h", "visibilityM")


def rounded(value):
    return Decimal(str(round(value, 1)))


def stamp(instant):
    return instant.astimezone(timezone.utc).isoformat(timespec="seconds")


def risk_level(temp, delta, visibility):
    if temp <= 7 or delta <= -10:
        return "CRITICAL"
    if temp <= 11 or delta <= -6 or visibility <= 250:
        return "WATCH"
    return "NORMAL"


def number(value):
    if type(value) not in (int, float) or not math.isfinite(value):
        raise ValueError("missing weather measurement")
    return value


def sample(entry, coords, now):
    current = entry["current"]
    instant = datetime.fromtimestamp(number(current["time"]), tz=timezone.utc)
    if not now - timedelta(hours=2) <= instant <= now + timedelta(minutes=15):
        raise ValueError("weather observation outside freshness window")
    temp = number(current["temperature_2m"])
    feels = number(current["apparent_temperature"])
    visibility = round(number(current["visibility"]))
    if visibility < 0:
        raise ValueError("invalid visibility")
    hourly = entry["hourly"]
    history = dict(zip(hourly["time"], hourly["temperature_2m"], strict=True))

    def temperature_at(hours_ago):
        target = int(instant.timestamp()) - hours_ago * 3600
        lower = target - target % 3600
        previous = number(history[lower])
        if target == lower:
            return previous
        following = number(history[lower + 3600])
        return previous + (following - previous) * (target - lower) / 3600

    delta = temp - temperature_at(6)
    return {
        "lat": Decimal(str(coords[0])), "lon": Decimal(str(coords[1])),
        "tempC": rounded(temp), "feelsLikeC": rounded(feels), "deltaT6h": rounded(delta),
        "visibilityM": visibility, "fogWarning": visibility <= 200,
        "riskLevel": risk_level(rounded(temp), rounded(delta), visibility),
        "tempHistory6h": [rounded(temperature_at(hour)) for hour in range(5, 0, -1)] + [rounded(temp)],
        "updatedAt": stamp(instant),
    }


def fetch_weather(now):
    coords = ANCHOR_COORDS + GRID_COORDS
    query = urlencode({
        "latitude": ",".join(str(lat) for lat, _ in coords),
        "longitude": ",".join(str(lon) for _, lon in coords),
        "current": "temperature_2m,apparent_temperature,visibility",
        "hourly": "temperature_2m", "past_hours": 7, "forecast_hours": 1,
        "timezone": "GMT", "timeformat": "unixtime",
    })
    endpoint = os.environ.get("OPEN_METEO_URL", "https://api.open-meteo.com/v1/forecast")
    with urlopen(f"{endpoint}?{query}", timeout=10) as response:
        entries = json.load(response)
    if not isinstance(entries, list) or len(entries) != len(coords):
        raise ValueError("incomplete Open-Meteo grid")
    # Parse the full batch before the caller writes any values.
    return [sample(entry, point, now) for entry, point in zip(entries, coords, strict=True)]


def grid_point(sampled):
    return {field: sampled[field] for field in METRICS}
