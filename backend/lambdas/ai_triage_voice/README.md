# AI Triage & Voice

This module helps people communicate about an incident. The Lambda reads an existing incident, extracts a bounded set of report topics, and asks Amazon Nova on Bedrock to organize them. Lambda accepts only a complete permutation of the supplied topic codes. It renders the resulting brief using fixed English or Hindi wording and prompts the reader to confirm details with the reporter. Free-text notes, names, contact details, precise locations, and profile medical instructions stay out of the Bedrock and Polly requests. The module leaves clinical scores, treatment, and dispatch to human review and existing workflows.

Amazon Polly synthesizes these constrained scripts using the neural Kajal voice in Indian English or Hindi. Private S3 caches the MP3 by script, language, and voice settings with a seven-day lifecycle expiration rule. Each authorized request receives a fresh five-minute signed URL. When Bedrock is unavailable or produces unusable output, Lambda renders the original topics in template order. When audio is unavailable, the API still returns the text and the frontend can use browser speech.

## API and workflow

| Method and path | Access |
|---|---|
| `POST /incidents/{id}/brief` | Reporter, assigned responder, HQ, WARD in the incident zone, or CAMP assigned to the incident. |
| `POST /checkins/{id}/voice` | Owner of a pending, unexpired Weather Shield check-in. |

Both routes require a Cognito ID token and accept `{"lang":"en"}` or `{"lang":"hi"}`. The response includes `text`, `language`, `topics`, `source` (`bedrock` or `template`), `audioUrl`, and `expiresIn` in seconds. A text-only result has null audio fields. Check-in scripts come from fixed templates and use Polly without calling Bedrock.

After persisting an incident, the future SOS workflow can invoke the `AiTriageVoiceFunctionArn` output directly using an IAM role allowed to invoke that function:

```json
{"action":"prepareIncident","incidentId":"inc_example","lang":"en"}
```

The result uses the same shape as the HTTP response. Deliver audio URLs only through the authorized responder workflow because a signed URL is a bearer link until it expires. Issue a fresh brief request when a permitted user needs a new URL. SOS creation, state-machine sequencing, and responder fanout remain separate modules. Existing Incident and ClinicalTriage fields are unchanged.

## Local checks

```powershell
python -m pip install --target .venv/validation boto3 cfn-lint
$env:PYTHONPATH = ".venv/validation;backend"
python -B -m unittest discover -s backend/lambdas/ai_triage_voice -v
python -B -m unittest discover -s backend/lambdas/auth -v
python -B -m unittest discover -s backend/lambdas/weather_shield -v
python -m compileall -q backend
python -c "from cfnlint.runner import main; main()" infra/template.yaml
Set-Location frontend
npm ci
npx tsc --noEmit --incremental false
npm run build
```

## AWS verification after deployment approval

1. Use a stack region that supports both the selected in-region Nova model and neural Kajal. The template defaults to Nova Micro. Confirm model availability and organizational permissions in the approved account before deploying. The Lambda receives `TRIAGE_MODEL_ID`, `BRIEF_AUDIO_BUCKET`, `USERS_TABLE`, `INCIDENTS_TABLE`, and `USER_POOL_CLIENT_ID` from SAM. The audio bucket is retained on deletion and lifecycle-expired.
2. Validate and build the existing root stack. After deployment approval, deploy, then set `NEXT_PUBLIC_ENABLE_AI_VOICE=true` with the live API URL and mock mode off. Also enable Weather Shield if testing its member Listen control. Rebuild the frontend. The UI continues to use English.
3. With synthetic test data, create a pending Weather Shield check-in and request English and Hindi voice as its owner. Check playback and verify another member gets HTTP 404. Repeat playback and verify the existing S3 object is reused with a fresh signed URL. Try the object without a signature and after the link expires.
4. With authorization to seed synthetic data in the test stack, create an SOS record with known report topics. Request its brief as an allowed requester, as an unrelated member, and through the IAM invoke envelope. Confirm supported topics appear, user identifiers and medical notes are absent from the brief, and existing incident fields are unchanged.
5. Verify that a model or audio dependency failure still leaves readable text. Confirm that a Weather Shield check-in can be completed if audio is unavailable. Retest login and weather reads in the same stack.
