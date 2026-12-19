import io
import json
import unittest
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlsplit

from botocore.exceptions import ClientError

from lambdas.weather_shield import forecast, handler, poller, store, wellness


NOW = datetime(2026, 12, 17, 4, 15, tzinfo=timezone.utc)
ZONE = forecast.ANCHORS[0]
ZONE_ID = ZONE["zoneId"]
MEMBER = {"role": "member", "userId": "member-1", "name": "Test Member",
          "zoneId": ZONE_ID, "lat": Decimal("25.59333"), "lon": Decimal("85.16667")}
HQ = {"role": "admin", "adminTier": "HQ", "userId": "hq"}
WARD = {"role": "admin", "adminTier": "WARD", "userId": "ward", "scopeId": ZONE_ID}


def fixture():
    hour = int(NOW.timestamp()) // 3600 * 3600
    return {
        "current": {"time": int(NOW.timestamp()), "temperature_2m": 5.5,
                    "apparent_temperature": 4.2, "visibility": 180},
        "hourly": {"time": [hour - 3600 * offset for offset in range(7, -1, -1)],
                   "temperature_2m": [18, 17, 15, 13, 11, 9, 7, 6]},
    }


def observation():
    return {**ZONE, **forecast.sample(fixture(), forecast.ANCHOR_COORDS[0], NOW)}


class ForecastTest(unittest.TestCase):
    def test_current_conditions_and_true_six_hour_delta(self):
        value = observation()
        self.assertEqual(value["tempC"], Decimal("5.5"))
        self.assertEqual(value["deltaT6h"], Decimal("-11.0"))
        self.assertEqual(value["tempHistory6h"], [
            Decimal("14.5"), Decimal("12.5"), Decimal("10.5"),
            Decimal("8.5"), Decimal("6.8"), Decimal("5.5"),
        ])
        self.assertTrue(value["fogWarning"])
        self.assertEqual(value["riskLevel"], "CRITICAL")

    def test_risk_thresholds(self):
        for data, expected in (
            ((7, 0, 900), "CRITICAL"), ((17, -10, 900), "CRITICAL"),
            ((11, 0, 900), "WATCH"), ((15, 0, 200), "WATCH"),
            ((16, -6, 900), "WATCH"), ((16, -3, 900), "NORMAL"),
        ):
            with self.subTest(data=data):
                self.assertEqual(forecast.risk_level(*data), expected)

    def test_one_batched_request_preserves_existing_grid(self):
        response = io.BytesIO(json.dumps([fixture()] * 35).encode())
        with patch.object(forecast, "urlopen", return_value=response) as request:
            points = forecast.fetch_weather(NOW)
        query = parse_qs(urlsplit(request.call_args.args[0]).query)
        self.assertEqual(len(query["latitude"][0].split(",")), 35)
        self.assertEqual(query["timeformat"], ["unixtime"])
        self.assertEqual(points[0]["lat"], ZONE["lat"])
        self.assertEqual(points[-1]["lon"], Decimal(str(forecast.GRID_COORDS[-1][1])))

    def test_missing_stale_or_incomplete_data_fails_before_persistence(self):
        invalid_sample = fixture()
        invalid_sample["current"]["time"] -= 10800
        with self.assertRaises(ValueError):
            forecast.sample(invalid_sample, (0, 0), NOW)
        invalid_sample = fixture()
        invalid_sample["hourly"]["temperature_2m"][1] = None
        with self.assertRaises(ValueError):
            forecast.sample(invalid_sample, (0, 0), NOW)
        with patch.object(forecast, "urlopen", return_value=io.BytesIO(b"[]")):
            with self.assertRaises(ValueError):
                forecast.fetch_weather(NOW)
        with patch.object(poller, "fetch_weather", side_effect=ValueError), patch.object(
            poller, "persist_observation"
        ) as persist:
            with self.assertRaises(ValueError):
                poller.handler({}, None)
            persist.assert_not_called()

    def test_poller_stores_anchors_grid_and_triggers_critical_zone_only(self):
        hot = {**observation(), "riskLevel": "NORMAL"}
        samples = [observation(), *([hot] * 34)]
        with patch.object(poller, "fetch_weather", return_value=samples), patch.object(
            poller, "persist_observation", return_value=True
        ) as persist, patch.object(poller, "risk_advisory"), patch.object(
            poller, "issue_checkins", return_value=[{}]
        ) as checkins:
            self.assertEqual(poller.handler({}, None),
                             {"sampled": 35, "criticalZones": 1, "checkinsCreated": 1})
        self.assertEqual(persist.call_count, 11)
        grid_key, grid = persist.call_args.args
        self.assertEqual(grid_key, store.GRID_KEY)
        self.assertEqual(len(grid["gridPoints"]), 25)
        self.assertEqual(set(checkins.call_args.args[0]), {ZONE_ID})

    def test_delayed_observation_cannot_overwrite_live_or_simulated_fields(self):
        db = MagicMock()
        db.update_item.side_effect = ClientError(
            {"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        with patch.object(store, "table", return_value=db):
            self.assertFalse(store.persist_observation(ZONE_ID, observation()))
        args = db.update_item.call_args.kwargs
        self.assertIn("updatedAt <= :observed", args["ConditionExpression"])
        self.assertNotIn("simulation", args["ExpressionAttributeNames"].values())


class WellnessTest(unittest.TestCase):
    def test_idempotent_senior_checkins_and_simulation_namespace(self):
        ids = set()

        def insert(table, key, row):
            identity = row[key]
            if identity in ids:
                return False
            ids.add(identity)
            return True

        with patch.object(wellness, "table"), patch.object(
            wellness, "senior_members", side_effect=lambda: iter([MEMBER, {**MEMBER, "zoneId": "elsewhere"}])
        ), patch.object(wellness, "conditional_put", side_effect=insert):
            first = wellness.issue_checkins({ZONE_ID: ZONE}, NOW)
            duplicate = wellness.issue_checkins({ZONE_ID: ZONE}, NOW)
            simulation = wellness.issue_checkins({ZONE_ID: ZONE}, NOW, simulated=True)
        self.assertEqual(len(first), 1)
        self.assertEqual(duplicate, [])
        self.assertNotEqual(first[0]["checkinId"], simulation[0]["checkinId"])
        self.assertNotIn("incidentId", first[0])

    def test_automatic_advisories_are_deterministic_and_fog_is_warning(self):
        fog = {**observation(), "riskLevel": "WATCH"}
        with patch.object(wellness, "advisory") as publish:
            wellness.risk_advisory(fog, NOW)
            wellness.risk_advisory(fog, NOW)
            wellness.risk_advisory({**fog, "fogWarning": False}, NOW)
        self.assertEqual(publish.call_count, 2)
        self.assertEqual(publish.call_args_list[0], publish.call_args_list[1])
        self.assertEqual(publish.call_args.args[-1], "WARNING")

    def test_runner_request_atomically_creates_one_incident(self):
        checkin_id = "chk_" + "a" * 32
        row = {**MEMBER, "checkinId": checkin_id, "checkinStatus": "PENDING",
               "weatherExpiresAt": int(NOW.timestamp()) + 3600}
        db = MagicMock()
        db.name = "incidents"
        db.get_item.return_value = {"Item": row}
        with patch.object(wellness, "table", return_value=db), patch.object(wellness, "transact") as transact:
            first = wellness.respond(MEMBER, checkin_id, "NEED_RUNNER", "Blanket", store.CATALOG, NOW)
            put, update = transact.call_args.args
            self.assertEqual(put["Put"]["Item"]["type"], {"S": "MED_CHECK"})
            self.assertEqual(put["Put"]["Item"]["incidentId"]["S"], first["createdIncidentId"])
            self.assertIn("userId = :owner", update["Update"]["ConditionExpression"])
            db.get_item.return_value = {"Item": {**row, **first, "checkinStatus": first["status"]}}
            self.assertEqual(wellness.respond(MEMBER, checkin_id, "NEED_RUNNER", "", store.CATALOG, NOW), first)
            transact.assert_called_once()

    def test_checkin_owner_and_conflicting_responses(self):
        db = MagicMock()
        db.get_item.return_value = {"Item": {
            **MEMBER, "checkinStatus": "OK", "weatherExpiresAt": int(NOW.timestamp()) + 3600,
        }}
        with patch.object(wellness, "table", return_value=db), patch.object(wellness, "transact") as transact:
            with self.assertRaises(handler.ApiError) as forbidden:
                wellness.respond({**MEMBER, "userId": "other"}, "chk_" + "a" * 32,
                                 "OK", "", store.CATALOG, NOW)
            with self.assertRaises(handler.ApiError) as conflict:
                wellness.respond(MEMBER, "chk_" + "a" * 32, "NEED_RUNNER", "", store.CATALOG, NOW)
        self.assertEqual(forbidden.exception.status, 404)
        self.assertEqual(conflict.exception.status, 409)
        transact.assert_not_called()


class ApiTest(unittest.TestCase):
    def setUp(self):
        patcher = patch.object(handler, "_weather_cache", None)
        patcher.start()
        self.addCleanup(patcher.stop)

    def request(self, route, data=None, profile=None, query=None):
        event = {"routeKey": route, "body": json.dumps(data or {}), "queryStringParameters": query}
        if profile is None:
            return handler.handler(event, None)
        with patch.object(handler, "session_profile", return_value=profile):
            return handler.handler(event, None)

    def test_public_weather_shape_and_protected_routes_require_claims(self):
        db = MagicMock()
        db.scan.return_value = {"Items": []}
        with patch.object(handler, "table", return_value=db), patch.dict(
            "os.environ", {"USER_POOL_CLIENT_ID": "client"}
        ):
            expected = {"zones": [], "gridPoints": [], "source": "WEATHER_PENDING"}
            self.assertEqual(json.loads(self.request("GET /zones")["body"]), expected)
            for route in ("GET /checkins", "POST /checkins/trigger", "POST /checkins/{id}/respond",
                          "POST /simulate/cold-snap", "POST /simulate/reset",
                          "GET /broadcasts", "POST /broadcasts/alert"):
                with self.subTest(route=route):
                    self.assertEqual(self.request(route)["statusCode"], 401)

    def test_pending_counts_grid_shape_and_stale_status(self):
        db = MagicMock()
        db.scan.return_value = {"Items": [observation(), {
            "zoneId": store.GRID_KEY, "gridPoints": [forecast.grid_point(observation())] * 25,
        }]}
        with patch.object(handler, "table", return_value=db), patch.object(
            handler, "checkins", return_value=[{"zoneId": ZONE_ID}]
        ):
            data = handler.weather(NOW)
        self.assertEqual(data["zones"][0]["pendingCheckinCount"], 1)
        self.assertEqual(len(data["zones"][0]["polygonCoords"]), 4)
        self.assertEqual(len(data["gridPoints"]), 26)
        self.assertEqual(data["source"], "AWS_OPEN_METEO")
        with patch.object(handler, "_weather_cache", None), patch.object(
            handler, "table", return_value=db
        ), patch.object(handler, "checkins", return_value=[]):
            self.assertEqual(handler.weather(NOW + timedelta(hours=1))["source"], "AWS_OPEN_METEO_STALE")

    def test_member_checkin_query_is_scoped_to_subject(self):
        with patch.object(handler, "checkins", return_value=[]) as read:
            response = self.request("GET /checkins", profile=MEMBER)
        self.assertEqual(json.loads(response["body"]), {"checkins": []})
        self.assertEqual(read.call_args.args[1], handler.Attr("userId").eq(MEMBER["userId"]))

    def test_ward_scope_and_advisory_sender_role_use_profile(self):
        invalid_zone = forecast.ANCHORS[1]["zoneId"]
        self.assertEqual(self.request("POST /checkins/trigger", {"zoneId": invalid_zone}, WARD)["statusCode"], 403)
        event = {"senderTier": "HQ", "zoneId": ZONE_ID, "message": "Cold weather", "severity": "INFO"}
        with patch.object(handler, "advisory", return_value={"alertId": "brd_test"}) as publish:
            response = self.request("POST /broadcasts/alert", event, WARD)
            self.assertEqual(json.loads(response["body"]), {"alert": {"alertId": "brd_test"}})
            self.assertEqual(publish.call_args.args[1], "WARD")
            self.assertEqual(self.request("POST /broadcasts/alert", {**event, "zoneId": None}, WARD)["statusCode"], 403)
            self.assertEqual(self.request("POST /broadcasts/alert", event, MEMBER)["statusCode"], 403)

    def test_simulation_requires_opt_in_and_hq_then_resets_only_overlay(self):
        payload = {"zoneId": ZONE_ID, "tempDropC": -11.4, "newTempC": 3.1,
                   "visibilityM": 120, "triggerSeniorCheckins": False}
        with patch.dict("os.environ", {"WEATHER_SIMULATOR_ENABLED": "false"}):
            self.assertEqual(self.request("POST /simulate/cold-snap", payload, HQ)["statusCode"], 403)
        live = observation()
        db = MagicMock()
        db.update_item.return_value = {"Attributes": {
            **live, "simulation": store.simulation_overlay(live, Decimal("3.1"), Decimal("11.4"), 120,
                                                           forecast.stamp(NOW)),
        }}
        with patch.dict("os.environ", {"WEATHER_SIMULATOR_ENABLED": "true"}), patch.object(
            handler, "zone_record", return_value=live
        ), patch.object(handler, "table", return_value=db), patch.object(handler, "checkins", return_value=[]):
            self.assertEqual(self.request("POST /simulate/cold-snap", payload, WARD)["statusCode"], 403)
            result = json.loads(self.request("POST /simulate/cold-snap", payload, HQ)["body"])
            self.assertTrue(result["zone"]["isSimulated"])
            self.assertEqual(result["zone"]["tempC"], 3.1)
            self.assertEqual(db.update_item.call_args.kwargs["UpdateExpression"], "SET simulation = :overlay")
            self.assertTrue(json.loads(self.request("POST /simulate/reset", {}, HQ)["body"])["reset"])
            self.assertEqual(db.update_item.call_args.kwargs["UpdateExpression"], "REMOVE simulation")


if __name__ == "__main__":
    unittest.main()
