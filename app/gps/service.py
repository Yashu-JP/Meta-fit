from __future__ import annotations

import math
from typing import Iterable

MAX_ROUTE_POINTS = 5000


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    radius_km = 6371.0088
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * radius_km * math.asin(min(1.0, math.sqrt(a)))


def clean_route(points: Iterable[dict]) -> list[dict]:
    """Validate, thin and normalise GPS points before persistence."""
    cleaned: list[dict] = []
    for point in points or []:
        if not isinstance(point, dict):
            continue
        try:
            lat = float(point.get("lat"))
            lng = float(point.get("lng"))
        except (TypeError, ValueError):
            continue
        if not (-90 <= lat <= 90 and -180 <= lng <= 180):
            continue
        entry = {"lat": round(lat, 6), "lng": round(lng, 6)}
        if point.get("t") is not None:
            try:
                entry["t"] = int(point["t"])
            except (TypeError, ValueError):
                pass
        if cleaned and cleaned[-1]["lat"] == entry["lat"] and cleaned[-1]["lng"] == entry["lng"]:
            continue
        cleaned.append(entry)
        if len(cleaned) >= MAX_ROUTE_POINTS:
            break
    return cleaned


def route_distance_km(points: list[dict]) -> float:
    total = 0.0
    for previous, current in zip(points, points[1:]):
        total += haversine_km(previous["lat"], previous["lng"], current["lat"], current["lng"])
    return round(total, 3)
