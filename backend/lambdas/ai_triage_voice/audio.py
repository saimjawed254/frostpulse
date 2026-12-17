import hashlib
import logging
import os
from contextlib import closing
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from .brief import SDK_CONFIG


VOICE = "Kajal"
ENGINE = "neural"
URL_LIFETIME = 300
MAX_AUDIO_BYTES = 512 * 1024
LOCALES = {"en": "en-IN", "hi": "hi-IN"}


@lru_cache
def polly():
    return boto3.client("polly", config=SDK_CONFIG)


@lru_cache
def s3():
    return boto3.client("s3", config=SDK_CONFIG.merge(Config(signature_version="s3v4")))


def audio_key(text, lang):
    identity = f"{VOICE}:{ENGINE}:{LOCALES[lang]}:mp3:{text}"
    return f"voice/{hashlib.sha256(identity.encode()).hexdigest()}.mp3"


def audio_url(text, lang):
    bucket = os.environ["BRIEF_AUDIO_BUCKET"]
    locale = LOCALES[lang]
    key = audio_key(text, lang)
    client = s3()
    params = {"Bucket": bucket, "Key": key}
    hit = client.list_objects_v2(Bucket=bucket, Prefix=key, MaxKeys=1)
    if not any(item["Key"] == key for item in hit.get("Contents", [])):
        result = polly().synthesize_speech(
            Engine=ENGINE, VoiceId=VOICE, LanguageCode=locale, OutputFormat="mp3",
            TextType="text", Text=text,
        )
        with closing(result["AudioStream"]) as stream:
            data = stream.read(MAX_AUDIO_BYTES + 1)
        if not data or len(data) > MAX_AUDIO_BYTES:
            raise ValueError("invalid Polly audio size")
        try:
            client.put_object(
                **params, Body=data, ContentType="audio/mpeg", CacheControl="private, max-age=300",
                IfNoneMatch="*",
            )
        except ClientError as exc:
            if exc.response.get("ResponseMetadata", {}).get("HTTPStatusCode") != 412:
                raise
    return client.generate_presigned_url("get_object", Params=params, ExpiresIn=URL_LIFETIME)


def attach_audio(brief):
    try:
        url = audio_url(brief["text"], brief["language"])
    except (BotoCoreError, ClientError, ValueError) as exc:
        logging.warning("Brief audio unavailable: %s", type(exc).__name__)
        url = None
    return {**brief, "audioUrl": url, "expiresIn": URL_LIFETIME if url else None}
