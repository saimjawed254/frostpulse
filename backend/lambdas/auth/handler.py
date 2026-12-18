import base64
import hashlib
import hmac
import json
import logging
import os
import re
from datetime import datetime, timezone
from decimal import Decimal
from functools import lru_cache

import boto3
from botocore.exceptions import ClientError

from shared.responses import json_response


class ApiError(Exception):
    def __init__(self, status, code, message):
        self.status = status
        self.code = code
        self.message = message


@lru_cache
def cognito():
    return boto3.client("cognito-idp")


@lru_cache
def users():
    return boto3.resource("dynamodb").Table(os.environ["USERS_TABLE"])


@lru_cache
def client_secret():
    response = cognito().describe_user_pool_client(
        UserPoolId=os.environ["USER_POOL_ID"], ClientId=os.environ["USER_POOL_CLIENT_ID"]
    )
    return response["UserPoolClient"]["ClientSecret"]


def secret_hash(username):
    message = (username + os.environ["USER_POOL_CLIENT_ID"]).encode()
    digest = hmac.digest(client_secret().encode(), message, hashlib.sha256)
    return base64.b64encode(digest).decode()


def invalid(field):
    return ApiError(400, "INVALID_REQUEST", f"Invalid {field}.")


def string(data, field, maximum, minimum=1):
    value = data.get(field)
    if not isinstance(value, str) or not minimum <= len(value) <= maximum:
        raise invalid(field)
    return value


def email_address(data):
    value = string(data, "email", 254).strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
        raise invalid("email")
    return value


def timestamp():
    return datetime.now(timezone.utc).isoformat()


def get_profile(sub):
    return users().get_item(Key={"userId": sub}, ConsistentRead=True).get("Item")


def ensure_profile(attributes):
    sub = attributes["sub"]
    profile = get_profile(sub)
    if profile is not None:
        return profile
    admin = attributes.get("custom:account_role") == "admin"
    now = timestamp()
    profile = {
        "userId": sub, "name": attributes["name"], "email": attributes["email"],
        "role": "admin" if admin else "member", "volunteerMode": False,
        "available": False, "onboardingComplete": admin, "isJudgeDemo": False,
        "lang": "en", "zoneId": "", "lat": Decimal("25.5941"), "lon": Decimal("85.1376"),
        "conditions": [], "skills": [], "createdAt": now, "updatedAt": now,
    }
    if admin:
        profile.update(adminTier="HQ", scopeId=None)
    if attributes.get("phone_number"):
        profile["phone"] = attributes["phone_number"]
    try:
        users().put_item(Item=profile, ConditionExpression="attribute_not_exists(userId)")
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        profile = get_profile(sub)
    return profile


def next_route(profile):
    if profile["role"] == "admin":
        return "/admin"
    return "/app" if profile["onboardingComplete"] else "/app/onboarding"


def signup(data):
    email = email_address(data)
    name = string(data, "name", 100).strip()
    if not name:
        raise invalid("name")
    password = string(data, "password", 128, 8)
    for pattern in (r"[a-z]", r"[A-Z]", r"[0-9]", r"[^\w\s]|_"):
        if not re.search(pattern, password):
            raise ApiError(400, "WEAK_PASSWORD",
                           "Use at least 8 characters with uppercase, lowercase, a number and a symbol.")
    role = data.get("accountType")
    if role not in ("member", "admin"):
        raise invalid("accountType")
    if role == "admin":
        supplied = data.get("adminAccessCode")
        expected = os.environ.get("ADMIN_INVITE_CODE", "")
        if not expected or not isinstance(supplied, str) or not hmac.compare_digest(
            supplied.encode(), expected.encode()
        ):
            raise ApiError(403, "INVALID_INVITATION", "Invalid admin invitation.")
    attributes = {"email": email, "name": name, "custom:account_role": role}
    if data.get("phone") is not None:
        phone = string(data, "phone", 16).strip()
        if not re.fullmatch(r"\+[1-9][0-9]{6,14}", phone):
            raise invalid("phone number")
        attributes["phone_number"] = phone
    response = cognito().sign_up(
        ClientId=os.environ["USER_POOL_CLIENT_ID"], SecretHash=secret_hash(email),
        Username=email, Password=password,
        UserAttributes=[{"Name": key, "Value": value} for key, value in attributes.items()],
    )
    ensure_profile({**attributes, "sub": response["UserSub"]})
    return 201, {"email": email, "verificationRequired": True}


def verify(data):
    email = email_address(data)
    code = string(data, "code", 6, 6)
    if not re.fullmatch(r"[0-9]{6}", code):
        raise invalid("verification code")
    cognito().confirm_sign_up(
        ClientId=os.environ["USER_POOL_CLIENT_ID"], Username=email,
        SecretHash=secret_hash(email), ConfirmationCode=code,
    )
    return 200, {"verified": True}


def resend(data):
    email = email_address(data)
    cognito().resend_confirmation_code(
        ClientId=os.environ["USER_POOL_CLIENT_ID"], Username=email, SecretHash=secret_hash(email)
    )
    return 200, {"sent": True}


def authenticate(flow, parameters):
    result = cognito().initiate_auth(
        ClientId=os.environ["USER_POOL_CLIENT_ID"], AuthFlow=flow, AuthParameters=parameters
    ).get("AuthenticationResult")
    if not result:
        raise ApiError(401, "AUTH_CHALLENGE", "Sign-in requires an unsupported authentication challenge.")
    return result


def token_response(result):
    return {
        "idToken": result["IdToken"], "accessToken": result["AccessToken"],
        "expiresIn": result["ExpiresIn"],
    }


def token_user(result):
    user = cognito().get_user(AccessToken=result["AccessToken"])
    return {item["Name"]: item["Value"] for item in user["UserAttributes"]}


def login(data):
    email = email_address(data)
    result = authenticate("USER_PASSWORD_AUTH", {
        "USERNAME": email, "PASSWORD": string(data, "password", 128),
        "SECRET_HASH": secret_hash(email),
    })
    attributes = token_user(result)
    if attributes.get("email_verified") != "true":
        raise ApiError(403, "EMAIL_UNVERIFIED", "Verify your email before signing in.")
    profile = ensure_profile(attributes)
    tokens = {**token_response(result), "refreshToken": result["RefreshToken"]}
    return 200, {"tokens": tokens, "user": profile, "nextRoute": next_route(profile)}


def refresh(data):
    sub = string(data, "userId", 128)
    result = authenticate("REFRESH_TOKEN_AUTH", {
        "REFRESH_TOKEN": string(data, "refreshToken", 8192), "SECRET_HASH": secret_hash(sub),
    })
    attributes = token_user(result)
    if attributes["sub"] != sub or attributes.get("email_verified") != "true":
        raise ApiError(401, "INVALID_SESSION", "Sign in again.")
    return 200, token_response(result)


def logout(data):
    cognito().revoke_token(
        ClientId=os.environ["USER_POOL_CLIENT_ID"], ClientSecret=client_secret(),
        Token=string(data, "refreshToken", 8192),
    )
    return 200, {"signedOut": True}


def session_profile(event):
    # API Gateway validates signature, issuer, audience and expiry before Lambda runs.
    claims = event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}).get("claims", {})
    if (claims.get("token_use") != "id" or claims.get("aud") != os.environ["USER_POOL_CLIENT_ID"]
            or claims.get("email_verified") != "true" or not claims.get("sub")):
        raise ApiError(401, "INVALID_SESSION", "Sign in again.")
    profile = get_profile(claims["sub"])
    if not profile:
        raise ApiError(401, "INVALID_SESSION", "Sign in again.")
    return profile


def member_updates(data, *, duty):
    allowed = {"available", "volunteerMode", "lat", "lon"}
    if not duty:
        allowed |= {"name", "phone", "age", "zoneId", "lang", "conditions",
                    "medicalInstructions", "trustedContacts"}
    if not data or data.keys() - allowed or (duty and data.keys() != allowed):
        raise invalid("profile fields")
    changes = {}
    for key, value in data.items():
        if key in ("volunteerMode", "available"):
            if not isinstance(value, bool):
                raise invalid(key)
        elif key in ("lat", "lon"):
            bounds = 90 if key == "lat" else 180
            if type(value) not in (int, Decimal) or not -bounds <= value <= bounds:
                raise invalid(key)
        elif key == "age":
            if type(value) is not int or not 0 <= value <= 130:
                raise invalid(key)
        elif key == "lang":
            if value != "en":
                raise invalid(key)
        elif key == "conditions":
            conditions = ("HYPERTENSION", "HEART_DISEASE", "ASTHMA_COPD", "DIABETES",
                          "MOBILITY_IMPAIRED", "LIVING_ALONE")
            if not isinstance(value, list) or len(value) > len(conditions) or any(
                item not in conditions for item in value
            ):
                raise invalid(key)
        elif key == "trustedContacts":
            if not isinstance(value, list) or len(value) > 10:
                raise invalid(key)
            for contact in value:
                fields = {"contactId", "name", "relation", "phone"}
                if not isinstance(contact, dict) or not fields <= contact.keys() <= fields | {"email"}:
                    raise invalid(key)
                for field in contact:
                    string(contact, field, 254, 0)
        else:
            limit = 2000 if key == "medicalInstructions" else 100
            value = string(data, key, limit, 0 if key in ("phone", "medicalInstructions") else 1).strip()
            if (key in ("name", "zoneId") and not value) or (
                key == "phone" and value and not re.fullmatch(r"\+[1-9][0-9]{6,14}", value)
            ):
                raise invalid(key)
        changes[key] = value
    if not duty and changes.get("zoneId"):
        changes["onboardingComplete"] = True
    return changes


def update_member(profile, data, *, duty):
    if profile["role"] != "member":
        raise ApiError(403, "FORBIDDEN", "This action requires a member account.")
    changes = member_updates(data, duty=duty)
    if not duty and not (profile["onboardingComplete"] or changes.get("onboardingComplete")):
        raise invalid("zoneId")
    changes["updatedAt"] = timestamp()
    names = {f"#k{i}": key for i, key in enumerate(changes)}
    values = {f":v{i}": value for i, value in enumerate(changes.values())}
    values[":member"] = "member"
    result = users().update_item(
        Key={"userId": profile["userId"]},
        UpdateExpression="SET " + ", ".join(f"#k{i} = :v{i}" for i in range(len(changes))),
        ConditionExpression="#role = :member",
        ExpressionAttributeNames={**names, "#role": "role"},
        ExpressionAttributeValues=values, ReturnValues="ALL_NEW",
    )["Attributes"]
    return 200, result if duty else {"user": result, "nextRoute": "/app"}


PUBLIC_ROUTES = {
    "POST /auth/signup": signup, "POST /auth/login": login, "POST /auth/verify": verify,
    "POST /auth/resend-verification": resend, "POST /auth/refresh": refresh,
    "POST /auth/logout": logout,
}
AWS_ERRORS = {
    "UsernameExistsException": (409, "ACCOUNT_EXISTS", "Account already registered. Sign in or verify your email."),
    "UserNotConfirmedException": (403, "EMAIL_UNVERIFIED", "Verify your email before signing in."),
    "UserNotFoundException": (401, "INVALID_CREDENTIALS", "Invalid credentials."),
    "NotAuthorizedException": (401, "INVALID_CREDENTIALS", "Invalid credentials or session."),
    "InvalidPasswordException": (400, "WEAK_PASSWORD", "Password does not meet the requirements."),
    "InvalidParameterException": (400, "INVALID_REQUEST", "Invalid request."),
    "CodeMismatchException": (400, "INVALID_CODE", "Incorrect verification code."),
    "ExpiredCodeException": (400, "EXPIRED_CODE", "Request a new verification code."),
    "TooManyRequestsException": (429, "RATE_LIMIT", "Try again later."),
    "LimitExceededException": (429, "RATE_LIMIT", "Try again later."),
    "TooManyFailedAttemptsException": (429, "RATE_LIMIT", "Try again later."),
    "ProvisionedThroughputExceededException": (503, "RETRY_LATER", "Try again shortly."),
    "ConditionalCheckFailedException": (403, "FORBIDDEN", "This action is unavailable for your account."),
}


def parse_body(event):
    body = event.get("body") or "{}"
    if len(body) > 32768:
        raise ApiError(413, "BODY_TOO_LARGE", "Request is too large.")
    try:
        if event.get("isBase64Encoded"):
            body = base64.b64decode(body, validate=True)
        data = json.loads(body, parse_float=Decimal, parse_constant=lambda _: None)
    except ValueError:
        raise invalid("JSON body") from None
    if not isinstance(data, dict):
        raise invalid("JSON body")
    return data


def handler(event, context):
    route = event.get("routeKey")
    try:
        if route in PUBLIC_ROUTES:
            status, body = PUBLIC_ROUTES[route](parse_body(event))
        elif route == "GET /users/me":
            profile = session_profile(event)
            status, body = 200, {"user": profile, "nextRoute": next_route(profile)}
        elif route in ("PUT /users/me/profile", "PATCH /users/me/duty"):
            status, body = update_member(session_profile(event), parse_body(event),
                                         duty=route == "PATCH /users/me/duty")
        else:
            raise ApiError(404, "NOT_FOUND", "Route not found.")
    except ApiError as exc:
        status, body = exc.status, {"code": exc.code, "message": exc.message}
    except ClientError as exc:
        aws_code = exc.response["Error"]["Code"]
        status, code, message = AWS_ERRORS.get(aws_code, (503, "UNAVAILABLE", "Service temporarily unavailable."))
        if status >= 500:
            logging.warning("Authentication dependency failed: %s %s", route, aws_code)
        body = {"code": code, "message": message}
    except Exception as exc:
        logging.error("Authentication request failed: %s %s", route, type(exc).__name__)
        status, body = 500, {"code": "INTERNAL_ERROR", "message": "Unable to complete request."}
    response = json_response(status, body)
    response["headers"] = {"Content-Type": "application/json", "Cache-Control": "no-store"}
    return response
