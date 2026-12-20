import json
import os
import unittest
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import MagicMock, patch

from lambdas.sos_dispatch import escalation, events, handler, matching, store

NOW = datetime(2026, 12, 18, 1, 30, tzinfo=timezone.utc)
ZONE_ID = "zone_kankarbagh"
OTHER_ZONE_ID = "zone_bankipur"

USERS = {
    "usr_ramesh": {
        "userId": "usr_ramesh",
        "name": "Ramesh Verma",
        "email": "ramesh@example.com",
        "role": "member",
        "volunteerMode": False,
        "available": False,
        "onboardingComplete": True,
        "isJudgeDemo": False,
        "zoneId": ZONE_ID,
        "lat": Decimal("25.59293"),
        "lon": Decimal("85.16727"),
        "age": 74,
        "conditions": ["HYPERTENSION", "LIVING_ALONE"],
        "medicalInstructions": "Takes Amlodipine 5mg daily",
        "skills": [],
    },
    "usr_aarav": {
        "userId": "usr_aarav",
        "name": "Aarav Sharma",
        "email": "aarav@example.com",
        "role": "member",
        "volunteerMode": True,
        "available": True,
        "onboardingComplete": True,
        "isJudgeDemo": False,
        "zoneId": ZONE_ID,
        "lat": Decimal("25.59443"),
        "lon": Decimal("85.16887"),
        "age": 29,
        "conditions": [],
        "skills": ["First Aid"],
    },
    "usr_rohit": {
        "userId": "usr_rohit",
        "name": "Rohit Mehta",
        "email": "rohit@example.com",
        "role": "member",
        "volunteerMode": True,
        "available": True,
        "onboardingComplete": True,
        "isJudgeDemo": False,
        "zoneId": OTHER_ZONE_ID,
        "lat": Decimal("25.6135"),
        "lon": Decimal("85.1433"),
        "age": 33,
        "conditions": [],
        "skills": ["Blanket Van"],
    },
    "adm_hq": {
        "userId": "adm_hq",
        "name": "Nisha HQ",
        "email": "hq@example.com",
        "role": "admin",
        "adminTier": "HQ",
        "scopeId": None,
    },
    "adm_ward": {
        "userId": "adm_ward",
        "name": "Ward Officer",
        "email": "ward@example.com",
        "role": "admin",
        "adminTier": "WARD",
        "scopeId": ZONE_ID,
    },
    "adm_camp": {
        "userId": "adm_camp",
        "name": "Camp Desk",
        "email": "camp@example.com",
        "role": "admin",
        "adminTier": "CAMP",
        "scopeId": "shl_01",
    },
    "adm_other_camp": {
        "userId": "adm_other_camp",
        "name": "Other Camp",
        "email": "camp2@example.com",
        "role": "admin",
        "adminTier": "CAMP",
        "scopeId": "shl_03",
    },
}


class MemoryTable:
    def __init__(self, key_name: str, initial: dict | None = None):
        self.key_name = key_name
        self.rows: dict[str, dict] = {k: dict(v) for k, v in (initial or {}).items()}

    def get_item(self, Key: dict, ConsistentRead: bool = False):
        item = self.rows.get(Key[self.key_name])
        return {"Item": dict(item)} if item else {}

    def put_item(self, Item: dict, ConditionExpression: str | None = None):
        key = Item[self.key_name]
        if ConditionExpression and f"attribute_not_exists({self.key_name})" in ConditionExpression:
            if key in self.rows:
                from botocore.exceptions import ClientError
                raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
        self.rows[key] = dict(Item)
        return {}

    def scan(self, **kwargs):
        items_list = [dict(v) for v in self.rows.values()]
        limit = kwargs.get("Limit")
        if limit is not None:
            items_list = items_list[:limit]
        return {"Items": items_list}

    def query(self, **kwargs):
        # Lightweight query double supporting role-index and status-index filters in tests.
        index_name = kwargs.get("IndexName")
        items_list = [dict(v) for v in self.rows.values()]
        if index_name == "role-index":
            items_list = [r for r in items_list if r.get("role") == "member" and r.get("onboardingComplete")]
        elif index_name == "status-index":
            # Extract target status from KeyConditionExpression value
            expr = kwargs.get("KeyConditionExpression")
            target_status = expr._values[1] if hasattr(expr, "_values") else None
            if target_status:
                items_list = [r for r in items_list if r.get("status") == target_status]
        return {"Items": items_list}

    def update_item(self, **kwargs):
        key = kwargs["Key"][self.key_name]
        if key not in self.rows:
            from botocore.exceptions import ClientError
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        row = dict(self.rows[key])
        names = kwargs.get("ExpressionAttributeNames") or {}
        values = kwargs.get("ExpressionAttributeValues") or {}
        cond = kwargs.get("ConditionExpression") or ""
        if "#st IN" in cond and row.get("status") not in values.values():
            from botocore.exceptions import ClientError
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        if "#st = :ringing" in cond and row.get("status") != values.get(":ringing"):
            from botocore.exceptions import ClientError
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        if "campStatus = :previous" in cond and (
            row.get("campStatus") != values.get(":previous") or row.get("status") != values.get(":observedStatus")
        ):
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        if "targetShelterId = :camp" in cond and row.get("targetShelterId") != values.get(":camp"):
            from botocore.exceptions import ClientError
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")

        # Apply simple SET k = v assignments
        expr = kwargs["UpdateExpression"].removeprefix("SET ").strip()
        for part in expr.split(", "):
            lhs, rhs = [s.strip() for s in part.split("=", 1)]
            attr_name = names.get(lhs, lhs)
            row[attr_name] = values[rhs]
        self.rows[key] = row
        return {"Attributes": dict(row)}


class FakeTables:
    def __init__(self):
        self.users = MemoryTable("userId", USERS)
        self.shelters = MemoryTable("shelterId")
        self.zones = MemoryTable("zoneId", {
            ZONE_ID: {"zoneId": ZONE_ID, "tempC": Decimal("6.4"), "fogWarning": True},
            OTHER_ZONE_ID: {"zoneId": OTHER_ZONE_ID, "tempC": Decimal("7.5"), "fogWarning": False},
        })
        self.incidents = MemoryTable("incidentId", {
            "INCIDENT#chk_abc": {"incidentId": "INCIDENT#chk_abc", "userId": "usr_ramesh", "checkinStatus": "PENDING"},
            "inc_med_123": {
                "incidentId": "inc_med_123",
                "type": "MED_CHECK",
                "status": "OPEN",
                "reporterId": "usr_ramesh",
                "reporterName": "Ramesh Verma",
                "zoneId": ZONE_ID,
                "zoneName": "Kankarbagh",
                "lat": Decimal("25.59293"),
                "lon": Decimal("85.16727"),
                "notes": "Need BP medicine",
                "campStatus": "NONE",
                "hqBackupRequested": False,
                "timeline": [],
                "createdAt": "2026-12-18T01:00:00+00:00",
            },
        })

    def __call__(self, name: str):
        mapping = {
            "USERS_TABLE": self.users,
            "SHELTERS_TABLE": self.shelters,
            "ZONES_TABLE": self.zones,
            "INCIDENTS_TABLE": self.incidents,
        }
        return mapping[name]


def _api_event(route_key: str, *, user_id: str | None = None, body: dict | None = None,
               query: dict | None = None, path_params: dict | None = None) -> dict:
    ev = {
        "routeKey": route_key,
        "queryStringParameters": query or {},
        "pathParameters": path_params or {},
        "body": json.dumps(body) if body is not None else "{}",
    }
    if user_id:
        ev["requestContext"] = {
            "authorizer": {
                "jwt": {
                    "claims": {
                        "token_use": "id",
                        "aud": "client-123",
                        "email_verified": "true",
                        "sub": user_id,
                    }
                }
            }
        }
    return ev


class SosDispatchTest(unittest.TestCase):
    def setUp(self):
        self.db = FakeTables()
        self.emitted: list[tuple[str, dict]] = []
        self.env = patch.dict(os.environ, {
            "USER_POOL_CLIENT_ID": "client-123",
            "USERS_TABLE": "FrostPulse_Users",
            "SHELTERS_TABLE": "FrostPulse_Shelters",
            "ZONES_TABLE": "FrostPulse_Zones",
            "INCIDENTS_TABLE": "FrostPulse_Incidents",
            "UNHOUSED_PHOTOS_BUCKET": "unhoused-bucket",
        }, clear=False)
        self.env.start()
        self.addCleanup(self.env.stop)

        self.p_table = patch.object(store, "table", side_effect=self.db)
        self.p_get_profile = patch.object(handler, "get_profile", side_effect=lambda uid: self.db.users.get_item(Key={"userId": uid}).get("Item"))
        self.p_auth_profile = patch("lambdas.auth.handler.get_profile", side_effect=lambda uid: self.db.users.get_item(Key={"userId": uid}).get("Item"))
        self.p_emit_h = patch.object(handler, "emit_event", side_effect=lambda et, p, **kw: self.emitted.append((et, p)))
        self.p_emit_e = patch.object(escalation, "emit_event", side_effect=lambda et, p, **kw: self.emitted.append((et, p)))
        for p in (self.p_table, self.p_get_profile, self.p_auth_profile, self.p_emit_h, self.p_emit_e):
            p.start()
            self.addCleanup(p.stop)

    def _call(self, event: dict, now: datetime = NOW) -> tuple[int, dict]:
        class _FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                return now if tz is None else now.astimezone(tz)

        with patch.object(handler, "datetime", _FixedDateTime):
            res = handler.handler(event, None)
        return res["statusCode"], json.loads(res["body"])

    def test_public_shelters_seeds_and_sorts_by_distance(self):
        status, body = self._call(_api_event("GET /shelters", query={"lat": "25.59543", "lon": "85.16907"}))
        self.assertEqual(status, 200)
        self.assertEqual(len(body["shelters"]), 34)
        self.assertEqual(body["shelters"][0]["shelterId"], "shl_01")
        self.assertIn("distanceM", body["shelters"][0])

        bad_status, _ = self._call(_api_event("GET /shelters", query={"lat": "25.59543"}))
        self.assertEqual(bad_status, 400)

    def test_sos_creation_deduplication_and_immediate_2km_when_no_nearby_volunteers(self):
        payload = {"lat": 25.59293, "lon": 85.16727, "lang": "en", "symptomNotes": "Chest tightness", "demoFastMode": True}
        status, body = self._call(_api_event("POST /sos", user_id="usr_ramesh", body=payload))
        self.assertEqual(status, 201)
        self.assertFalse(body["deduplicated"])
        inc = body["incident"]
        self.assertEqual(inc["status"], "RINGING_500M")
        self.assertEqual(inc["zoneId"], ZONE_ID)
        self.assertEqual([e[0] for e in self.emitted], ["SOS_CREATED", "VOICE_CALL_INCOMING"])

        # Repeat within 60 seconds -> deduplicated
        status2, body2 = self._call(_api_event("POST /sos", user_id="usr_ramesh", body=payload), now=NOW + timedelta(seconds=20))
        self.assertEqual(status2, 200)
        self.assertTrue(body2["deduplicated"])
        self.assertEqual(body2["incident"]["incidentId"], inc["incidentId"])

        # Remote zone with 0 responders in 500m -> immediate ESCALATED_2KM
        self.emitted.clear()
        far_payload = {"lat": 25.6085, "lon": 85.084, "lang": "en", "symptomNotes": "Severe shivering"}
        status3, body3 = self._call(_api_event("POST /sos", user_id="usr_ramesh", body=far_payload), now=NOW + timedelta(seconds=90))
        self.assertEqual(status3, 201)
        self.assertEqual(body3["incident"]["status"], "ESCALATED_2KM")
        self.assertEqual([e[0] for e in self.emitted], ["SOS_CREATED", "ESCALATION_2KM"])

    def test_subsidiarity_rules_for_ward_hq_camp_and_volunteer(self):
        # Create an SOS in Kankarbagh
        _, created = self._call(_api_event("POST /sos", user_id="usr_ramesh", body={
            "lat": 25.59293, "lon": 85.16727, "symptomNotes": "Fall",
        }))
        inc_id = created["incident"]["incidentId"]

        # HQ blocked from assigning without hqBackupRequested
        st_hq, _ = self._call(_api_event("PATCH /incidents/{id}/assign", user_id="adm_hq",
                                         path_params={"id": inc_id}, body={"volunteerId": "usr_aarav"}))
        self.assertEqual(st_hq, 403)

        # Volunteer cannot assign someone else
        st_mem, _ = self._call(_api_event("PATCH /incidents/{id}/assign", user_id="usr_ramesh",
                                          path_params={"id": inc_id}, body={"volunteerId": "usr_aarav"}))
        self.assertEqual(st_mem, 403)

        # Ward requests HQ backup, then HQ can dispatch with camp shelter
        st_req, req_body = self._call(_api_event("POST /incidents/{id}/request-backup", user_id="adm_ward",
                                                 path_params={"id": inc_id}, body={"reason": "Need cross-ward van"}))
        self.assertEqual(st_req, 200)
        self.assertTrue(req_body["incident"]["hqBackupRequested"])

        st_disp, disp_body = self._call(_api_event("PATCH /incidents/{id}/assign", user_id="adm_hq",
                                                   path_params={"id": inc_id},
                                                   body={"volunteerId": "usr_aarav", "targetShelterId": "shl_01", "reliefItems": ["2 Blankets"]}))
        self.assertEqual(st_disp, 200)
        self.assertEqual(disp_body["incident"]["status"], "DISPATCHED")
        self.assertEqual(disp_body["incident"]["campStatus"], "NOTIFIED")
        self.assertFalse(self.db.users.rows["usr_aarav"]["available"])

        # Wrong camp blocked; assigned camp allowed
        st_bad_camp, _ = self._call(_api_event("PATCH /incidents/{id}/camp-status", user_id="adm_other_camp",
                                               path_params={"id": inc_id}, body={"campStatus": "PREPARING"}))
        self.assertEqual(st_bad_camp, 403)
        for camp_status, expected_status in (
            ("HANDED_OVER", 409),
            ("PREPARING", 200),
            ("PREPARING", 409),
        ):
            result, _ = self._call(_api_event("PATCH /incidents/{id}/camp-status", user_id="adm_camp",
                                              path_params={"id": inc_id}, body={"campStatus": camp_status}))
            self.assertEqual(result, expected_status)
        st_camp, camp_body = self._call(_api_event("PATCH /incidents/{id}/camp-status", user_id="adm_camp",
                                                   path_params={"id": inc_id}, body={"campStatus": "HANDED_OVER"}))
        self.assertEqual(st_camp, 200)
        self.assertEqual(camp_body["incident"]["campStatus"], "HANDED_OVER")

        # Volunteer resolves -> becomes available again
        st_res, res_body = self._call(_api_event("PATCH /incidents/{id}/status", user_id="usr_aarav",
                                                 path_params={"id": inc_id}, body={"status": "RESOLVED"}))
        self.assertEqual(st_res, 200)
        self.assertEqual(res_body["incident"]["status"], "RESOLVED")
        self.assertTrue(self.db.users.rows["usr_aarav"]["available"])

    def test_command_center_rosters_fail_closed_outside_admin_jurisdiction(self):
        for route, key in (("GET /members", "members"), ("GET /volunteers", "volunteers")):
            with self.subTest(route=route):
                code, response = self._call(_api_event(route, user_id="adm_ward"))
                self.assertEqual(code, 200)
                self.assertTrue(response[key])
                self.assertTrue(all(item["zoneId"] == ZONE_ID for item in response[key]))
                for account, query in (
                    ("adm_camp", {}),
                    ("usr_aarav", {}),
                    ("adm_ward", {"zoneId": OTHER_ZONE_ID}),
                ):
                    code, _ = self._call(_api_event(route, user_id=account, query=query))
                    self.assertEqual(code, 403)

    def test_command_center_blocks_cross_ward_dispatch_and_hq_resolution_without_backup(self):
        _, response = self._call(_api_event("POST /sos", user_id="usr_ramesh", body={
            "lat": 25.59293, "lon": 85.16727, "symptomNotes": "Fall",
        }))
        path = {"id": response["incident"]["incidentId"]}

        code, matches = self._call(_api_event("GET /incidents/{id}/nearest", user_id="adm_ward", path_params=path))
        self.assertEqual(code, 200)
        self.assertEqual([item["userId"] for item in matches["volunteers"]], ["usr_aarav"])
        self.assertTrue(all(item["zoneId"] == ZONE_ID for item in matches["shelters"]))

        code, _ = self._call(_api_event("PATCH /incidents/{id}/assign", user_id="adm_ward", path_params=path,
                                        body={"volunteerId": "usr_rohit"}))
        self.assertEqual(code, 403)
        code, _ = self._call(_api_event("PATCH /incidents/{id}/status", user_id="adm_hq", path_params=path,
                                        body={"status": "RESOLVED"}))
        self.assertEqual(code, 403)

    def test_only_sos_reporter_can_update_open_incident_details(self):
        _, created = self._call(_api_event("POST /sos", user_id="usr_ramesh", body={
            "lat": 25.59293, "lon": 85.16727, "symptomNotes": "Fall",
        }))
        path = {"id": created["incident"]["incidentId"]}
        route = "PATCH /incidents/{id}/details"
        body = {"symptomNotes": "Can someone meet me at the south entrance?"}
        code, _ = self._call(_api_event(route, user_id="usr_aarav", path_params=path, body=body))
        self.assertEqual(code, 403)
        code, response = self._call(_api_event(route, user_id="usr_ramesh", path_params=path, body=body))
        self.assertEqual(code, 200)
        self.assertEqual(response["incident"]["notes"], body["symptomNotes"])
        self.assertEqual(response["incident"]["timeline"][-1]["event"], "DETAIL_UPDATED")
        self._call(_api_event("PATCH /incidents/{id}/status", user_id="usr_ramesh",
                              path_params=path, body={"status": "RESOLVED"}))
        code, _ = self._call(_api_event(route, user_id="usr_ramesh", path_params=path, body=body))
        self.assertEqual(code, 409)

    def test_incidents_feed_includes_med_check_and_excludes_weather_records(self):
        st, body = self._call(_api_event("GET /incidents", user_id="adm_hq", query={"status": "ACTIVE"}))
        self.assertEqual(st, 200)
        ids = [i["incidentId"] for i in body["incidents"]]
        self.assertIn("inc_med_123", ids)
        self.assertNotIn("INCIDENT#chk_abc", ids)

    def test_unhoused_report_matches_nearest_open_shelter_and_presigns_photo(self):
        s3_mock = MagicMock()
        s3_mock.generate_presigned_url.return_value = "https://s3.example/put-photo"
        with patch.object(handler, "_s3_client", return_value=s3_mock):
            st, body = self._call(_api_event("POST /reports/unhoused", user_id="usr_aarav", body={
                "lat": 25.59543, "lon": 85.16907, "peopleCount": 2,
                "needsBlanket": True, "needsMedical": False, "notes": "Near metro pillar", "hasPhoto": True,
            }))
        self.assertEqual(st, 201)
        self.assertEqual(body["nearestShelter"]["shelterId"], "shl_01")
        self.assertEqual(body["incident"]["campStatus"], "NOTIFIED")
        self.assertEqual(body["photoUploadUrl"], "https://s3.example/put-photo")

    def test_step_functions_escalation_tasks(self):
        _, created = self._call(_api_event("POST /sos", user_id="usr_ramesh", body={
            "lat": 25.59293, "lon": 85.16727, "symptomNotes": "Breathing trouble", "demoFastMode": True,
        }))
        inc_id = created["incident"]["incidentId"]

        matched = escalation.task_handler({"action": "match_responders", "incidentId": inc_id, "demoFastMode": True})
        self.assertEqual(matched["count500m"], 1)
        self.assertEqual(matched["waitSeconds"], 8)

        checked = escalation.task_handler({"action": "check_status", "incidentId": inc_id, "responders2km": []})
        self.assertFalse(checked["isAssigned"])

        escalated = escalation.task_handler({
            "action": "escalate_2km", "incidentId": inc_id, "count500m": 1, "responders2km": ["usr_rohit"],
        })
        self.assertTrue(escalated["escalated"])
        self.assertEqual(self.db.incidents.rows[inc_id]["status"], "ESCALATED_2KM")

        # Calling escalate_2km on an already-dispatched incident does not overwrite it
        self.db.incidents.rows["inc_med_123"]["status"] = "DISPATCHED"
        noop = escalation.task_handler({"action": "escalate_2km", "incidentId": "inc_med_123"})
        self.assertFalse(noop["escalated"])

    def test_assigned_responder_can_request_backup_while_unassigned_member_is_blocked(self):
        _, created = self._call(_api_event("POST /sos", user_id="usr_ramesh", body={
            "lat": 25.59293, "lon": 85.16727, "symptomNotes": "Severe chest pain",
        }))
        inc_id = created["incident"]["incidentId"]

        st_accept, _ = self._call(_api_event("PATCH /incidents/{id}/assign", user_id="usr_aarav",
                                             path_params={"id": inc_id}, body={"volunteerId": "usr_aarav"}))
        self.assertEqual(st_accept, 200)

        # Reporter or random non-assigned member cannot escalate backup via this route
        st_other, _ = self._call(_api_event("POST /incidents/{id}/request-backup", user_id="usr_ramesh",
                                            path_params={"id": inc_id}, body={"reason": "Need help"}))
        self.assertEqual(st_other, 403)

        # Assigned responder can request serious backup
        st_req, req_body = self._call(_api_event("POST /incidents/{id}/request-backup", user_id="usr_aarav",
                                                 path_params={"id": inc_id},
                                                 body={"reason": "Need ambulance / severe condition"}))
        self.assertEqual(st_req, 200)
        self.assertTrue(req_body["incident"]["hqBackupRequested"])
        self.assertEqual(req_body["incident"]["timeline"][-1]["event"], "HQ_BACKUP_REQUESTED")
        self.assertIn("Aarav Sharma", req_body["incident"]["timeline"][-1]["detail"])


if __name__ == "__main__":
    unittest.main()
