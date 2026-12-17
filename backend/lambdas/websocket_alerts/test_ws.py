import json
import os
import unittest
from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import MagicMock, patch

from botocore.exceptions import ClientError

from lambdas.websocket_alerts import fanout, handler, notifications, store

NOW = datetime(2026, 12, 18, 2, 30, tzinfo=timezone.utc)
ZONE_ID = "zone_jahangirpuri"
OTHER_ZONE = "zone_kashmere_gate"

USERS = {
    "usr_ramesh": {
        "userId": "usr_ramesh",
        "name": "Ramesh Verma",
        "role": "member",
        "zoneId": ZONE_ID,
        "lat": Decimal("28.7295"),
        "lon": Decimal("77.1642"),
        "trustedContacts": [
            {"contactId": "tc_1", "name": "Vikash", "relation": "Son", "phone": "+919811004455", "email": "vikash@example.com"},
        ],
    },
    "usr_aarav": {
        "userId": "usr_aarav",
        "name": "Aarav Sharma",
        "role": "member",
        "zoneId": ZONE_ID,
        "lat": Decimal("28.7310"),
        "lon": Decimal("77.1658"),
    },
    "usr_rohit": {
        "userId": "usr_rohit",
        "name": "Rohit Mehta",
        "role": "member",
        "zoneId": OTHER_ZONE,
        "lat": Decimal("28.6669"),
        "lon": Decimal("77.2265"),
    },
    "adm_hq": {"userId": "adm_hq", "name": "HQ", "role": "admin", "adminTier": "HQ", "scopeId": None, "zoneId": ""},
    "adm_ward": {"userId": "adm_ward", "name": "Ward", "role": "admin", "adminTier": "WARD", "scopeId": ZONE_ID, "zoneId": ZONE_ID},
    "adm_camp": {"userId": "adm_camp", "name": "Camp 1", "role": "admin", "adminTier": "CAMP", "scopeId": "shl_01", "zoneId": ZONE_ID},
    "adm_camp_2": {"userId": "adm_camp_2", "name": "Camp 2", "role": "admin", "adminTier": "CAMP", "scopeId": "shl_03", "zoneId": OTHER_ZONE},
}


class MemoryConnectionsTable:
    def __init__(self):
        self.rows: dict[str, dict] = {}

    def put_item(self, Item: dict):
        self.rows[Item["connectionId"]] = dict(Item)
        return {}

    def delete_item(self, Key: dict):
        self.rows.pop(Key["connectionId"], None)
        return {}

    def scan(self, **kwargs):
        return {"Items": [dict(v) for v in self.rows.values()]}


class WebsocketAlertsTest(unittest.TestCase):
    def setUp(self):
        self.conns = MemoryConnectionsTable()
        self.env = patch.dict(os.environ, {
            "CONNECTIONS_TABLE": "FrostPulse_Connections",
            "USERS_TABLE": "FrostPulse_Users",
            "WEBSOCKET_CALLBACK_URL": "https://ws.example.com/prod",
            "ALERT_SNS_TOPIC_ARN": "arn:aws:sns:us-east-1:123456789012:frostpulse-alerts",
            "ALERT_SES_SENDER": "alerts@frostpulse.example",
            "ALERT_ESCALATION_EMAILS": "hq-ops@frostpulse.example",
        }, clear=False)
        self.env.start()
        self.addCleanup(self.env.stop)

        self.p_table = patch.object(store, "table", return_value=self.conns)
        self.p_profile_h = patch.object(handler, "get_profile", side_effect=lambda uid: USERS.get(uid))
        self.p_profile_n = patch.object(notifications, "get_profile", side_effect=lambda uid: USERS.get(uid))
        for p in (self.p_table, self.p_profile_h, self.p_profile_n):
            p.start()
            self.addCleanup(p.stop)

    def _connect(self, conn_id: str, user_id: str, query_extra: dict | None = None):
        query = {"userId": user_id, **(query_extra or {})}
        return handler.handler({
            "requestContext": {"routeKey": "$connect", "connectionId": conn_id},
            "queryStringParameters": query,
        })

    def test_connect_disconnect_ping_and_token_validation(self):
        bad_missing = handler.handler({"requestContext": {"routeKey": "$connect", "connectionId": "c0"}, "queryStringParameters": {}})
        self.assertEqual(bad_missing["statusCode"], 401)

        bad_unknown = self._connect("c0", "unknown_user")
        self.assertEqual(bad_unknown["statusCode"], 403)

        # Spoofed role=admin in query is ignored; profile comes from FrostPulse_Users
        ok = self._connect("c1", "usr_aarav", {"role": "admin"})
        self.assertEqual(ok["statusCode"], 200)
        self.assertEqual(self.conns.rows["c1"]["role"], "member")
        self.assertEqual(self.conns.rows["c1"]["zoneId"], ZONE_ID)

        # Optional accessToken validation
        cog = MagicMock()
        cog.get_user.return_value = {"UserAttributes": [{"Name": "sub", "Value": "other_sub"}, {"Name": "email_verified", "Value": "true"}]}
        with patch.object(handler, "cognito", return_value=cog):
            bad_tok = self._connect("c2", "usr_aarav", {"accessToken": "tok"})
        self.assertEqual(bad_tok["statusCode"], 401)

        ping = handler.handler({"requestContext": {"routeKey": "$default", "connectionId": "c1"}, "body": json.dumps({"action": "ping"})})
        self.assertEqual(json.loads(ping["body"]), {"event": "PONG"})

        disc = handler.handler({"requestContext": {"routeKey": "$disconnect", "connectionId": "c1"}})
        self.assertEqual(disc["statusCode"], 200)
        self.assertNotIn("c1", self.conns.rows)

    def test_targeted_fanout_and_410_cleanup(self):
        for cid, uid in (
            ("c_ramesh", "usr_ramesh"),
            ("c_aarav", "usr_aarav"),
            ("c_rohit", "usr_rohit"),
            ("c_hq", "adm_hq"),
            ("c_ward", "adm_ward"),
            ("c_camp1", "adm_camp"),
            ("c_camp2", "adm_camp_2"),
        ):
            self.assertEqual(self._connect(cid, uid)["statusCode"], 200)

        # Simulate stale socket on c_rohit when pushed
        delivered_to: list[str] = []
        mgmt = MagicMock()

        def fake_post(ConnectionId: str, Data: bytes):
            if ConnectionId == "c_rohit":
                raise ClientError(
                    {"Error": {"Code": "GoneException"}, "ResponseMetadata": {"HTTPStatusCode": 410}},
                    "PostToConnection",
                )
            delivered_to.append(ConnectionId)

        mgmt.post_to_connection.side_effect = fake_post

        with patch.object(fanout, "management_client", return_value=mgmt):
            # 1) VOICE_CALL_INCOMING -> only targeted responder c_aarav (never reporter c_ramesh)
            res_voice = handler.handler({
                "action": "broadcast",
                "envelope": {
                    "event": "VOICE_CALL_INCOMING",
                    "payload": {"incidentId": "inc_1", "reporterId": "usr_ramesh", "zoneId": ZONE_ID},
                    "timestamp": "2026-12-18T02:30:00+00:00",
                },
                "targetUserIds": ["usr_ramesh", "usr_aarav"],
                "zoneId": ZONE_ID,
            })
            self.assertEqual(delivered_to, ["c_aarav"])
            self.assertEqual(res_voice["websocket"]["sent"], 1)

            # 2) CAMP_TASK_ASSIGNED -> HQ, WARD, assigned CAMP1, assigned volunteer; excludes CAMP2
            delivered_to.clear()
            handler.handler({
                "action": "broadcast",
                "envelope": {
                    "event": "CAMP_TASK_ASSIGNED",
                    "payload": {
                        "incidentId": "inc_1",
                        "zoneId": ZONE_ID,
                        "targetShelterId": "shl_01",
                        "assignedVolunteer": {"userId": "usr_aarav"},
                    },
                    "timestamp": "2026-12-18T02:30:00+00:00",
                },
                "zoneId": ZONE_ID,
            })
            self.assertEqual(set(delivered_to), {"c_hq", "c_ward", "c_camp1", "c_aarav"})

            # 3) ESCALATION_2KM -> SNS + SES + 2km responder (c_rohit returns 410 and gets cleaned)
            delivered_to.clear()
            sns = MagicMock()
            ses = MagicMock()
            with patch.object(notifications, "_sns_client", return_value=sns), \
                 patch.object(notifications, "_ses_client", return_value=ses):
                res_esc = handler.handler({
                    "action": "broadcast",
                    "envelope": {
                        "event": "ESCALATION_2KM",
                        "payload": {
                            "incidentId": "inc_1",
                            "reporterId": "usr_ramesh",
                            "reporterName": "Ramesh Verma",
                            "zoneId": ZONE_ID,
                            "zoneName": "Jahangirpuri",
                            "notes": "Chest tightness",
                            "lat": Decimal("28.7295"),
                            "lon": Decimal("77.1642"),
                        },
                        "timestamp": "2026-12-18T02:30:00+00:00",
                    },
                    "targetUserIds": ["usr_rohit"],
                    "zoneId": ZONE_ID,
                })

            self.assertEqual(res_esc["websocket"]["cleaned"], 1)
            self.assertNotIn("c_rohit", self.conns.rows)
            self.assertNotIn("c_ramesh", delivered_to)
            self.assertTrue(res_esc["notifications"]["snsPublished"])
            self.assertEqual(res_esc["notifications"]["emailsSent"], 2)
            sns.publish.assert_called_once()
            ses_args = ses.send_email.call_args.kwargs
            self.assertEqual(set(ses_args["Destination"]["ToAddresses"]), {"hq-ops@frostpulse.example", "vikash@example.com"})

            # 4) CHECKIN_ALERT -> only targeted member + HQ + WARD
            delivered_to.clear()
            handler.handler({
                "action": "broadcast",
                "envelope": {
                    "event": "CHECKIN_ALERT",
                    "payload": {"checkinId": "chk_1", "userId": "usr_ramesh", "zoneId": ZONE_ID},
                    "timestamp": "2026-12-18T02:30:00+00:00",
                },
                "zoneId": ZONE_ID,
            })
            self.assertEqual(set(delivered_to), {"c_ramesh", "c_hq", "c_ward"})

            # 5) Citywide BROADCAST_ALERT -> all active members + HQ + WARD
            delivered_to.clear()
            handler.handler({
                "action": "broadcast",
                "envelope": {
                    "event": "BROADCAST_ALERT",
                    "payload": {"alertId": "brd_1", "zoneId": None, "message": "Cold wave", "severity": "CRITICAL"},
                    "timestamp": "2026-12-18T02:30:00+00:00",
                },
                "zoneId": None,
            })
            self.assertEqual(set(delivered_to), {"c_ramesh", "c_aarav", "c_hq", "c_ward"})

    def test_notifications_fail_softly_when_sns_or_ses_errors(self):
        sns = MagicMock()
        sns.publish.side_effect = ClientError({"Error": {"Code": "AuthorizationError"}}, "Publish")
        ses = MagicMock()
        ses.send_email.side_effect = ClientError({"Error": {"Code": "MessageRejected"}}, "SendEmail")
        with patch.object(notifications, "_sns_client", return_value=sns), \
             patch.object(notifications, "_ses_client", return_value=ses):
            stats = notifications.notify_2km_escalation({"incidentId": "inc_x", "zoneName": "Jahangirpuri"})
        self.assertEqual(stats, {"snsPublished": False, "emailsSent": 0})


if __name__ == "__main__":
    unittest.main()
