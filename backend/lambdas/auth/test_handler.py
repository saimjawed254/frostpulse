import json
import os
import unittest
from unittest.mock import MagicMock, patch

import boto3
from botocore.exceptions import ClientError
from botocore.stub import Stubber

from lambdas.auth import handler as auth


SUB = "12345678-1234-1234-1234-123456789012"
EMAIL = "member@example.com"
CLIENT = "exampleclientid"
CLIENT_SECRET = "fakeClientSecretForUnitTests"
PASSWORD = "Frost!2026"
SIGNUP = {"name": "Test Member", "email": EMAIL, "password": PASSWORD, "accountType": "member"}


class AuthTest(unittest.TestCase):
    def setUp(self):
        self.client = boto3.client("cognito-idp", region_name="us-east-1",
                                   aws_access_key_id="testing", aws_secret_access_key="testing")
        self.stub = Stubber(self.client)
        self.stub.activate()
        self.addCleanup(self.stub.deactivate)
        self.table = MagicMock()
        self.table.get_item.return_value = {}
        for target, value in (
            ("cognito", self.client), ("users", self.table), ("client_secret", CLIENT_SECRET),
        ):
            patcher = patch.object(auth, target, return_value=value)
            patcher.start()
            self.addCleanup(patcher.stop)
        env = patch.dict(os.environ, {"USER_POOL_CLIENT_ID": CLIENT, "ADMIN_INVITE_CODE": ""})
        env.start()
        self.addCleanup(env.stop)
        self.addCleanup(self.stub.assert_no_pending_responses)

    def call(self, route, data=None, claims=None):
        event = {"routeKey": route, "body": json.dumps(data)}
        if claims is not None:
            event["requestContext"] = {"authorizer": {"jwt": {"claims": claims}}}
        result = auth.handler(event, None)
        self.assertEqual(result["headers"]["Cache-Control"], "no-store")
        return result["statusCode"], json.loads(result["body"])

    def claims(self, **changes):
        return {"sub": SUB, "aud": CLIENT, "email_verified": "true", "token_use": "id", **changes}

    def signup_parameters(self, role="member"):
        return {
            "ClientId": CLIENT, "SecretHash": auth.secret_hash(EMAIL),
            "Username": EMAIL, "Password": PASSWORD, "UserAttributes": [
                {"Name": "email", "Value": EMAIL}, {"Name": "name", "Value": "Test Member"},
                {"Name": "custom:account_role", "Value": role},
            ],
        }

    def login_parameters(self):
        return {
            "ClientId": CLIENT, "AuthFlow": "USER_PASSWORD_AUTH", "AuthParameters": {
                "USERNAME": EMAIL, "PASSWORD": PASSWORD, "SECRET_HASH": auth.secret_hash(EMAIL),
            },
        }

    def stub_authentication(self, expected, *, sub=SUB):
        self.stub.add_response("initiate_auth", {"AuthenticationResult": {
            "IdToken": "issued-id", "AccessToken": "issued-access", "ExpiresIn": 600,
            "RefreshToken": "issued-refresh",
        }}, expected)
        self.stub.add_response("get_user", {"Username": sub, "UserAttributes": [
            {"Name": "sub", "Value": sub}, {"Name": "email", "Value": EMAIL},
            {"Name": "email_verified", "Value": "true"}, {"Name": "name", "Value": "Test Member"},
        ]}, {"AccessToken": "issued-access"})

    def test_signup_creates_pending_profile(self):
        self.stub.add_response("sign_up", {"UserConfirmed": False, "UserSub": SUB},
                               self.signup_parameters())
        self.assertEqual(self.call("POST /auth/signup", SIGNUP),
                         (201, {"email": EMAIL, "verificationRequired": True}))
        args = self.table.put_item.call_args.kwargs
        self.assertEqual(args["ConditionExpression"], "attribute_not_exists(userId)")
        self.assertEqual(args["Item"]["userId"], SUB)
        self.assertEqual(args["Item"]["role"], "member")
        self.assertNotIn("password", args["Item"])

    def test_duplicate_signup(self):
        self.stub.add_client_error("sign_up", "UsernameExistsException",
                                   expected_params=self.signup_parameters())
        self.assertEqual(self.call("POST /auth/signup", SIGNUP)[0], 409)
        self.table.put_item.assert_not_called()

    def test_invalid_signup_fields(self):
        for changes in ({"email": "invalid"}, {"password": "weak"}, {"password": "longbutlowercase"},
                        {"phone": "123"}, {"accountType": "judge"}, {"name": " "}):
            with self.subTest(changes=changes):
                self.assertEqual(self.call("POST /auth/signup", {**SIGNUP, **changes})[0], 400)

    def test_admin_invite_validated_server_side(self):
        data = {**SIGNUP, "accountType": "admin", "adminAccessCode": "expected"}
        self.assertEqual(self.call("POST /auth/signup", data)[0], 403)
        with patch.dict(os.environ, {"ADMIN_INVITE_CODE": "expected"}):
            self.assertEqual(self.call("POST /auth/signup", {**data, "adminAccessCode": "wrong"})[0], 403)
            self.stub.add_response("sign_up", {"UserConfirmed": False, "UserSub": SUB},
                                   self.signup_parameters("admin"))
            self.assertEqual(self.call("POST /auth/signup", data)[0], 201)
        self.assertEqual(self.table.put_item.call_args.kwargs["Item"]["adminTier"], "HQ")

    def test_verify_and_resend(self):
        params = {"ClientId": CLIENT, "Username": EMAIL, "SecretHash": auth.secret_hash(EMAIL)}
        self.stub.add_response("resend_confirmation_code", {}, params)
        self.stub.add_client_error("confirm_sign_up", "ExpiredCodeException",
                                   expected_params={**params, "ConfirmationCode": "123456"})
        self.stub.add_response("confirm_sign_up", {}, {**params, "ConfirmationCode": "654321"})
        self.assertEqual(self.call("POST /auth/resend-verification", {"email": EMAIL}), (200, {"sent": True}))
        self.assertEqual(self.call("POST /auth/verify", {"email": EMAIL, "code": "123456"})[1]["code"],
                         "EXPIRED_CODE")
        self.assertEqual(self.call("POST /auth/verify", {"email": EMAIL, "code": "654321"}),
                         (200, {"verified": True}))

    def test_login_retrieves_profile_and_preserves_contract(self):
        profile = {"userId": SUB, "role": "member", "onboardingComplete": True, "name": "Updated"}
        self.table.get_item.return_value = {"Item": profile}
        self.stub_authentication(self.login_parameters())
        self.assertEqual(self.call("POST /auth/login", SIGNUP), (200, {
            "tokens": {"idToken": "issued-id", "accessToken": "issued-access",
                       "refreshToken": "issued-refresh", "expiresIn": 600},
            "user": profile, "nextRoute": "/app",
        }))
        self.table.get_item.assert_called_once_with(Key={"userId": SUB}, ConsistentRead=True)
        self.table.put_item.assert_not_called()

    def test_login_recovers_missing_profile(self):
        self.stub_authentication(self.login_parameters())
        status, body = self.call("POST /auth/login", SIGNUP)
        self.assertEqual((status, body["nextRoute"]), (200, "/app/onboarding"))
        self.table.put_item.assert_called_once()

    def test_login_handles_conditional_profile_race(self):
        self.stub_authentication(self.login_parameters())
        profile = {"userId": SUB, "role": "member", "onboardingComplete": True}
        self.table.get_item.side_effect = [{}, {"Item": profile}]
        self.table.put_item.side_effect = ClientError(
            {"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
        self.assertEqual(self.call("POST /auth/login", SIGNUP)[1]["user"], profile)

    def test_invalid_password_and_unverified_email(self):
        for code, status in (("NotAuthorizedException", 401), ("UserNotConfirmedException", 403)):
            self.stub.add_client_error("initiate_auth", code, expected_params=self.login_parameters())
            self.assertEqual(self.call("POST /auth/login", SIGNUP)[0], status)

    def test_refresh_uses_sub_and_checks_owner(self):
        params = {"ClientId": CLIENT, "AuthFlow": "REFRESH_TOKEN_AUTH", "AuthParameters": {
            "REFRESH_TOKEN": "refresh", "SECRET_HASH": auth.secret_hash(SUB),
        }}
        data = {"userId": SUB, "refreshToken": "refresh"}
        self.stub_authentication(params, sub="00000000-0000-0000-0000-000000000000")
        self.assertEqual(self.call("POST /auth/refresh", data)[0], 401)
        self.stub_authentication(params)
        self.assertEqual(self.call("POST /auth/refresh", data), (200, {
            "idToken": "issued-id", "accessToken": "issued-access", "expiresIn": 600,
        }))

    def test_logout_revokes_refresh(self):
        self.stub.add_response("revoke_token", {}, {
            "ClientId": CLIENT, "ClientSecret": CLIENT_SECRET, "Token": "refresh",
        })
        self.assertEqual(self.call("POST /auth/logout", {"refreshToken": "refresh"}),
                         (200, {"signedOut": True}))

    def test_protected_route_requires_gateway_id_claims(self):
        for claims in (None, {}, self.claims(token_use="access"), self.claims(aud="other"),
                       self.claims(email_verified="false")):
            with self.subTest(claims=claims):
                self.assertEqual(self.call("GET /users/me", claims=claims)[0], 401)
        self.table.get_item.assert_not_called()

    def test_roles_and_member_update_allowlist(self):
        member = {"userId": SUB, "role": "member", "onboardingComplete": False}
        self.table.get_item.return_value = {"Item": member}
        self.assertEqual(self.call("GET /users/me", claims=self.claims()),
                         (200, {"user": member, "nextRoute": "/app/onboarding"}))
        for field in ("role", "adminTier", "scopeId", "userId", "isJudgeDemo"):
            self.assertEqual(self.call("PUT /users/me/profile", {field: "admin"}, self.claims())[0], 400)
        self.table.update_item.assert_not_called()
        updated = {**member, "zoneId": "zone_example", "onboardingComplete": True}
        self.table.update_item.return_value = {"Attributes": updated}
        self.assertEqual(self.call("PUT /users/me/profile", {"zoneId": "zone_example"}, self.claims()),
                         (200, {"user": updated, "nextRoute": "/app"}))
        admin = {**member, "role": "admin", "adminTier": "HQ"}
        self.table.get_item.return_value = {"Item": admin}
        self.assertEqual(self.call("GET /users/me", claims=self.claims())[1]["nextRoute"], "/admin")
        self.assertEqual(self.call("PUT /users/me/profile", {"name": "changed"}, self.claims())[0], 403)

    def test_duty_updates_validate_coordinates(self):
        self.table.get_item.return_value = {"Item": {"userId": SUB, "role": "member"}}
        payload = {"available": True, "volunteerMode": True, "lat": 28.6, "lon": 77.2}
        self.assertEqual(self.call("PATCH /users/me/duty", {**payload, "lat": 91}, self.claims())[0], 400)
        updated = {"userId": SUB, "role": "member", **payload}
        self.table.update_item.return_value = {"Attributes": updated}
        self.assertEqual(self.call("PATCH /users/me/duty", payload, self.claims()), (200, updated))

    def test_judge_route_unavailable_in_aws(self):
        self.assertEqual(self.call("POST /auth/judge-login", {"persona": "admin"})[0], 404)


if __name__ == "__main__":
    unittest.main()
