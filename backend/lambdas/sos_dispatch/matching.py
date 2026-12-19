from shared.geo import haversine_m, ring_bucket
from lambdas.weather_shield.forecast import ANCHORS


def nearest_zone(lat: float, lon: float) -> dict:
    """Return the Patna anchor zone closest to the given coordinates."""
    target_lat, target_lon = float(lat), float(lon)
    return min(
        ANCHORS,
        key=lambda zone: haversine_m(target_lat, target_lon, float(zone["lat"]), float(zone["lon"])),
    )


def estimate_eta_min(distance_m: int) -> int:
    """Estimate travel time in whole minutes (~120 m/min in dense winter fog)."""
    return max(1, round(distance_m / 120))


def rank_volunteers(
    lat: float,
    lon: float,
    volunteers: list[dict],
    *,
    exclude_user_id: str | None = None,
    only_available: bool = True,
    fog_warning: bool = False,
) -> list[dict]:
    """Return volunteers ranked by Haversine distance with ring buckets and ETAs."""
    target_lat, target_lon = float(lat), float(lon)
    ranked: list[dict] = []
    for vol in volunteers:
        if exclude_user_id and vol.get("userId") == exclude_user_id:
            continue
        if only_available and not vol.get("available", False):
            continue
        dist_m = haversine_m(target_lat, target_lon, float(vol["lat"]), float(vol["lon"]))
        entry = {
            "userId": vol["userId"],
            "name": vol["name"],
            "zoneId": vol.get("zoneId", ""),
            "skills": vol.get("skills") or ["Community Responder"],
            "distanceM": dist_m,
            "etaMin": estimate_eta_min(dist_m),
            "ringRadius": ring_bucket(dist_m),
            "available": bool(vol.get("available", False)),
            "lat": vol["lat"],
            "lon": vol["lon"],
        }
        if fog_warning:
            entry["fogRouteWarning"] = "Dense fog caution"
        ranked.append(entry)
    ranked.sort(key=lambda item: item["distanceM"])
    return ranked


def volunteers_in_ring(ranked_volunteers: list[dict], ring: str) -> list[dict]:
    """Filter ranked volunteers to a specific distance ring ('0-500m' or '500m-2km')."""
    return [vol for vol in ranked_volunteers if vol.get("ringRadius") == ring]


def rank_shelters(
    lat: float,
    lon: float,
    shelters: list[dict],
    *,
    only_open_with_beds: bool = False,
) -> list[dict]:
    """Return shelters sorted by Haversine distance with distanceM populated."""
    target_lat, target_lon = float(lat), float(lon)
    candidates = (
        [s for s in shelters if s.get("isOpen") and int(s.get("bedsOpen", 0)) > 0]
        if only_open_with_beds
        else list(shelters)
    )
    if only_open_with_beds and not candidates:
        candidates = [s for s in shelters if s.get("isOpen")] or list(shelters)
    ranked = [
        {**s, "distanceM": haversine_m(target_lat, target_lon, float(s["lat"]), float(s["lon"]))}
        for s in candidates
    ]
    ranked.sort(key=lambda item: item["distanceM"])
    return ranked
