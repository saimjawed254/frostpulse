import os
from decimal import Decimal
from functools import lru_cache

import boto3
from boto3.dynamodb.types import TypeSerializer
from botocore.exceptions import ClientError

from .forecast import ANCHORS, grid_point, rounded, risk_level


GRID_KEY = "WEATHER#GRID#PATNA"
CATALOG = {entry["zoneId"]: entry for entry in ANCHORS}


@lru_cache
def table(variable):
    return boto3.resource("dynamodb").Table(os.environ[variable])


@lru_cache
def transaction_client():
    return boto3.client("dynamodb")


def transact(*operations):
    transaction_client().transact_write_items(TransactItems=list(operations))


def attributes(item):
    serializer = TypeSerializer()
    return {key: serializer.serialize(value) for key, value in item.items()}


def items(operation, **params):
    while True:
        result = operation(**params)
        yield from result["Items"]
        if not result.get("LastEvaluatedKey"):
            return
        params["ExclusiveStartKey"] = result["LastEvaluatedKey"]


def conditional_put(destination, key, item):
    try:
        destination.put_item(Item=item, ConditionExpression=f"attribute_not_exists({key})")
        return True
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        return False


def persist_observation(zone_id, observation):
    # Keep a separate simulation overlay and refuse delayed observations.
    zones = table("ZONES_TABLE")
    values = {f":v{i}": value for i, value in enumerate(observation.values())}
    fields = {f"#n{i}": key for i, key in enumerate(observation)}
    updates = ", ".join(f"#n{i} = :v{i}" for i in range(len(observation)))
    values[":observed"] = observation["updatedAt"]
    try:
        zones.update_item(
            Key={"zoneId": zone_id}, UpdateExpression="SET " + updates,
            ConditionExpression="attribute_not_exists(updatedAt) OR updatedAt <= :observed",
            ExpressionAttributeNames=fields, ExpressionAttributeValues=values,
        )
        return True
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        return False


def zone_view(row, pending=0):
    saved = CATALOG[row["zoneId"]]
    lat, lon = Decimal(str(saved["lat"])), Decimal(str(saved["lon"]))
    d_lat, d_lon = Decimal("0.013"), Decimal("0.016")
    overlay = row.get("simulation")
    observation = {
        key: value for key, value in row.items() if key not in ("simulation", "zoneId")
    }
    if overlay:
        observation.update(overlay)
    return {
        **saved, **observation, "lat": lat, "lon": lon,
        "polygonCoords": [
            [lat + d_lat, lon - d_lon], [lat + d_lat, lon + d_lon],
            [lat - d_lat, lon + d_lon], [lat - d_lat, lon - d_lon],
        ],
        "isSimulated": bool(overlay), "activeIncidentCount": row.get("activeIncidentCount", 0),
        "pendingCheckinCount": pending,
    }


def observation_grid(zones, grid):
    return [*(grid_point(zone) for zone in zones), *grid]


def simulation_overlay(zone, temp, drop, visibility, now):
    temp = rounded(temp)
    delta = -rounded(drop)
    return {
        "tempC": temp, "feelsLikeC": rounded(temp - Decimal("2.6")), "deltaT6h": delta,
        "visibilityM": visibility, "fogWarning": visibility <= 200,
        "riskLevel": risk_level(temp, delta, visibility),
        "tempHistory6h": [*zone["tempHistory6h"][-5:], temp], "updatedAt": now,
    }
