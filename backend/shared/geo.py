import math


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> int:
    """Return great-circle distance in whole meters between two WGS84 coordinates."""
    r = 6_371_000.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a)))


def ring_bucket(distance_m: int) -> str:
    if distance_m <= 500:
        return "0-500m"
    if distance_m <= 2000:
        return "500m-2km"
    return ">2km"
