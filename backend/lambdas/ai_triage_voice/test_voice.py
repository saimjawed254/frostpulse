import io
import json
import os
import unittest
from unittest.mock import ANY, MagicMock, patch

import boto3
from botocore.exceptions import ClientError
from botocore.stub import Stubber

from lambdas.ai_triage_voice import audio, brief, handler as api


MODEL = "amazon.nova-micro-v1:0"
BUCKET = "test-briefs"
ID = "inc_test"
CHECKIN = "chk_" + "a" * 32
MEMBER = {"userId": "reporter", "role": "member"}
OTHER = {"userId": "other", "role": "member"}
INCIDENT = {
    "incidentId": ID, "reporterId": "reporter", "type": "SOS",
    "notes": "Chest Tightness — shivering. Med Note: breathing trouble; private record 123.",
    "zoneId": "zone_one", "targetShelterId": "camp_one", "assignedVolunteer": {"userId": "runner"},
}


def aws(service):
    return boto3.client(service, region_name="us-east-1",
                        aws_access_key_id="testing", aws_secret_access_key="testing")


class BriefTest(unittest.TestCase):
    def setUp(self):
        brief.organize_topics.cache_clear()
        self.addCleanup(brief.organize_topics.cache_clear)
        env = patch.dict(os.environ, {"TRIAGE_MODEL_ID": MODEL})
        env.start()
        self.addCleanup(env.stop)

    def test_model_gets_only_allowlisted_report_topics(self):
        client = aws("bedrock-runtime")
        topics = ("CHEST_TIGHTNESS", "SHIVERING")
        expected = {
            "modelId": MODEL, "system": ANY,
            "messages": [{"role": "user", "content": [{"text": json.dumps({"topics": topics})}]}],
            "inferenceConfig": {"maxTokens": 128, "temperature": 0},
        }
        output = {
            "output": {"message": {"role": "assistant", "content": [
                {"text": '{"topics":["SHIVERING","CHEST_TIGHTNESS"]}'},
            ]}},
            "stopReason": "end_turn", "usage": {"inputTokens": 40, "outputTokens": 13, "totalTokens": 53},
            "metrics": {"latencyMs": 99},
        }
        with Stubber(client) as stub, patch.object(brief, "bedrock", return_value=client):
            stub.add_response("converse", output, expected)
            value = brief.incident_brief(INCIDENT, "en")
            self.assertEqual(brief.incident_brief(INCIDENT, "hi")["topics"], value["topics"])
            stub.assert_no_pending_responses()
        self.assertEqual(value["source"], "bedrock")
        self.assertEqual(value["topics"], ["SHIVERING", "CHEST_TIGHTNESS"])
        self.assertIn("The report mentions shivering, chest tightness.", value["text"])
        self.assertNotIn("private record", value["text"])
        self.assertNotIn("severityScore", value)

    def test_invalid_bedrock_content_falls_back_to_constrained_template(self):
        bedrock = MagicMock()
        invalid_outputs = [
            ('{"topics":["SHIVERING","SHIVERING"]}', "end_turn"),
            ('{"topics":["BREATHING_TROUBLE","SHIVERING"]}', "end_turn"),
            ('{"topics":["SHIVERING","CHEST_TIGHTNESS"],"advice":"unsafe"}', "end_turn"),
            ('{"topics":["SHIVERING","CHEST_TIGHTNESS"]}', "max_tokens"),
            ("not JSON", "end_turn"),
        ]
        with patch.object(brief, "bedrock", return_value=bedrock):
            for raw, stop in invalid_outputs:
                with self.subTest(raw=raw, stop=stop):
                    bedrock.converse.return_value = {
                        "output": {"message": {"content": [{"text": raw}]}}, "stopReason": stop,
                    }
                    value = brief.incident_brief(INCIDENT, "en")
                    self.assertEqual(value["source"], "template")
                    self.assertEqual(value["topics"], ["CHEST_TIGHTNESS", "SHIVERING"])
                    self.assertNotIn("unsafe", value["text"])

    def test_bedrock_service_failure_and_no_topic_fallback(self):
        client = aws("bedrock-runtime")
        with Stubber(client) as stub, patch.object(brief, "bedrock", return_value=client) as bedrock:
            self.assertEqual(brief.incident_brief({**INCIDENT, "notes": "General emergency"}, "en")["topics"], [])
            self.assertEqual(brief.incident_brief({**INCIDENT, "type": "MED_CHECK"}, "hi")["source"], "template")
            bedrock.assert_not_called()
            stub.add_client_error("converse", "ThrottlingException", http_status_code=429)
            self.assertEqual(brief.incident_brief(INCIDENT, "en")["source"], "template")
            stub.assert_no_pending_responses()


class AudioTest(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, {"BRIEF_AUDIO_BUCKET": BUCKET})
        env.start()
        self.addCleanup(env.stop)
        self.client = aws("s3")
        self.polly = aws("polly")
        self.text = brief.checkin_brief("hi")["text"]
        self.key = audio.audio_key(self.text, "hi")

    def test_cache_miss_uses_neural_polly_private_object_and_short_signed_link(self):
        stream = io.BytesIO(b"test mp3 bytes")
        with Stubber(self.client) as cache, Stubber(self.polly) as speech, patch.object(
            audio, "s3", return_value=self.client
        ), patch.object(audio, "polly", return_value=self.polly):
            cache.add_response("list_objects_v2", {"Contents": []},
                               {"Bucket": BUCKET, "Prefix": self.key, "MaxKeys": 1})
            speech.add_response("synthesize_speech", {"AudioStream": stream, "ContentType": "audio/mpeg"}, {
                "Engine": "neural", "VoiceId": "Kajal", "LanguageCode": "hi-IN",
                "OutputFormat": "mp3", "TextType": "text", "Text": self.text,
            })
            cache.add_response("put_object", {}, {
                "Bucket": BUCKET, "Key": self.key, "Body": b"test mp3 bytes", "IfNoneMatch": "*",
                "ContentType": "audio/mpeg", "CacheControl": "private, max-age=300",
            })
            with patch.object(self.client, "generate_presigned_url", return_value="https://example.invalid/audio") as sign:
                response = audio.attach_audio(brief.checkin_brief("hi"))
                sign.assert_called_once_with("get_object", Params={"Bucket": BUCKET, "Key": self.key}, ExpiresIn=300)
            cache.assert_no_pending_responses()
            speech.assert_no_pending_responses()
        self.assertEqual(response["audioUrl"], "https://example.invalid/audio")
        self.assertEqual(response["expiresIn"], 300)
        self.assertTrue(stream.closed)

    def test_cache_hit_skips_polly_and_separates_languages(self):
        self.assertNotEqual(self.key, audio.audio_key(self.text, "en"))
        with Stubber(self.client) as cache, patch.object(audio, "s3", return_value=self.client), patch.object(
            audio, "polly"
        ) as polly, patch.object(self.client, "generate_presigned_url", return_value="signed"):
            cache.add_response("list_objects_v2", {"Contents": [{"Key": self.key}]},
                               {"Bucket": BUCKET, "Prefix": self.key, "MaxKeys": 1})
            self.assertEqual(audio.audio_url(self.text, "hi"), "signed")
            polly.assert_not_called()
            cache.assert_no_pending_responses()

    def test_concurrent_cache_write_reuses_winner(self):
        s3 = MagicMock()
        s3.list_objects_v2.return_value = {}
        s3.put_object.side_effect = ClientError(
            {"ResponseMetadata": {"HTTPStatusCode": 412}, "Error": {"Code": "PreconditionFailed"}}, "PutObject"
        )
        s3.generate_presigned_url.return_value = "existing"
        polly = MagicMock()
        polly.synthesize_speech.return_value = {"AudioStream": io.BytesIO(b"audio")}
        with patch.object(audio, "s3", return_value=s3), patch.object(audio, "polly", return_value=polly):
            self.assertEqual(audio.audio_url(self.text, "hi"), "existing")

    def test_failed_polly_or_s3_keeps_text_available(self):
        with patch.object(audio, "audio_url", side_effect=ValueError):
            result = audio.attach_audio(brief.checkin_brief("en"))
        self.assertIsNone(result["audioUrl"])
        self.assertIsNone(result["expiresIn"])
        self.assertIn("wellness check-in", result["text"])


class ApiTest(unittest.TestCase):
    def setUp(self):
        self.db = MagicMock()
        self.db.get_item.return_value = {"Item": INCIDENT}
        for patcher in (
            patch.object(api, "incidents", return_value=self.db),
            patch.dict(os.environ, {"USER_POOL_CLIENT_ID": "client"}),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        patcher = patch.object(api, "attach_audio", side_effect=lambda item: {**item, "audioUrl": None})
        self.audio = patcher.start()
        self.addCleanup(patcher.stop)

    def call(self, route, profile=None, lang="en", record=None):
        event = {"routeKey": route, "body": json.dumps({"lang": lang}),
                 "pathParameters": {"id": record or ID}}
        if profile is None:
            result = api.handler(event, None)
        else:
            with patch.object(api, "session_profile", return_value=profile):
                result = api.handler(event, None)
        self.assertEqual(result["headers"]["Cache-Control"], "no-store")
        return result["statusCode"], json.loads(result["body"])

    def test_http_requires_gateway_claims_and_valid_language(self):
        for path in ("POST /incidents/{id}/brief", "POST /checkins/{id}/voice"):
            with self.subTest(route=path):
                self.assertEqual(self.call(path)[0], 401)
                self.assertEqual(self.call(path, MEMBER, "de")[0], 400)
        self.db.get_item.assert_not_called()
        self.audio.assert_not_called()

    def test_incident_visibility_role_matrix(self):
        forms = [
            (MEMBER, True), (OTHER, False), ({**OTHER, "userId": "runner"}, True),
            ({"role": "admin", "adminTier": "HQ"}, True),
            ({"role": "admin", "adminTier": "WARD", "scopeId": "zone_one"}, True),
            ({"role": "admin", "adminTier": "WARD", "scopeId": "zone_two"}, False),
            ({"role": "admin", "adminTier": "CAMP", "scopeId": "camp_one"}, True),
            ({"role": "admin", "adminTier": "CAMP", "scopeId": "camp_two"}, False),
            ({"role": "admin", "adminTier": "WARD", "scopeId": None}, False),
        ]
        with patch.object(brief, "organize_topics", side_effect=lambda topics: topics):
            for profile, allowed in forms:
                with self.subTest(profile=profile):
                    before = self.audio.call_count
                    status, body = self.call("POST /incidents/{id}/brief", profile)
                    self.assertEqual(status, 200 if allowed else 404)
                    self.assertEqual(self.audio.call_count, before + int(allowed))
                    if allowed:
                        self.assertIn("text", body)
                        self.assertNotIn("reporterId", body)
        self.db.update_item.assert_not_called()

    def test_weather_checkin_owner_pending_and_expiry_checked(self):
        active = {"weatherExpiresAt": 4000000000, "userId": MEMBER["userId"], "checkinStatus": "PENDING"}
        route = "POST /checkins/{id}/voice"
        self.db.get_item.return_value = {"Item": active}
        status, body = self.call(route, MEMBER, "hi", CHECKIN)
        self.assertEqual((status, body["language"]), (200, "hi"))
        self.db.get_item.assert_called_once_with(
            Key={"incidentId": "INCIDENT#" + CHECKIN}, ConsistentRead=True,
        )
        self.assertEqual(self.call(route, OTHER, record=CHECKIN)[0], 404)
        for overrides in ({"weatherExpiresAt": 1}, {"checkinStatus": "OK"}):
            with self.subTest(overrides=overrides):
                self.db.get_item.return_value = {"Item": {**active, **overrides}}
                self.assertEqual(self.call(route, MEMBER, record=CHECKIN)[0], 404)
        self.audio.assert_called_once()

    def test_internal_envelope_can_prepare_persisted_incident(self):
        with patch.object(brief, "organize_topics", side_effect=lambda topics: topics):
            body = api.handler({"action": "prepareIncident", "incidentId": ID, "lang": "hi"}, None)
        self.assertEqual(body["language"], "hi")
        self.assertEqual(body["source"], "bedrock")
        wrapped = api.handler({"requestContext": {}, "action": "prepareIncident", "incidentId": ID}, None)
        self.assertEqual(wrapped["statusCode"], 404)
        self.assertEqual(self.call("POST /incidents/{id}/brief", MEMBER, record="INCIDENT#chk_hidden")[0], 404)


if __name__ == "__main__":
    unittest.main()
