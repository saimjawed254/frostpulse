# WebSocket Alerts & 2km Escalation Notifications

This module handles persistent WebSocket connections (`wss://.../prod`), targeted realtime fanout across all eight `WsEventType` events, stale socket cleanup (`410 GoneException`), and Amazon SNS + Amazon SES alerts when an incident escalates to `ESCALATED_2KM`.

- **Verified Connection Profiles:** `$connect` requires `userId` and looks up the user's current `role`, `adminTier`, `scopeId`, and `zoneId` from `FrostPulse_Users` after validating a required Cognito `accessToken` against the verified user before saving the socket to `FrostPulse_Connections` with a 24-hour `expiresAt` TTL.
- **Targeted Fanout (`fanout.py`):**
  - `VOICE_CALL_INCOMING`: pushed only to targeted `0–500m` responders (never echoed to the reporter).
  - `CAMP_TASK_ASSIGNED`: pushed to `HQ`, matching `WARD`, assigned `CAMP` (`targetShelterId`), and assigned volunteer.
  - `SOS_CREATED` / `INCIDENT_UPDATED`: pushed to `HQ`, matching `WARD`, matching `CAMP`, involved users, and nearby zone members for active unassigned incidents.
  - `ESCALATION_2KM`: pushed to `HQ`, matching `WARD`, `500m–2km` responders, and zone members (excluding the reporter).
  - `ZONE_ALERT` / `CHECKIN_ALERT` / `BROADCAST_ALERT`: scoped by jurisdiction, target user, or citywide broadcast (`zoneId = null`).
- **2km Escalation Notifications (`notifications.py`):** Publishes to `ALERT_SNS_TOPIC_ARN` and sends SES emails from `ALERT_SES_SENDER` to `ALERT_ESCALATION_EMAILS` plus valid `trustedContacts` email addresses on the reporter's profile. No Indian `+91` SMS is used.
- **Automatic Stale Cleanup:** Any `410 GoneException` from `apigatewaymanagementapi` deletes the dead `connectionId` from `FrostPulse_Connections`.

## Routes & Invocation

| Trigger | Purpose |
|---|---|
| `$connect` | Validate `userId` against `FrostPulse_Users` and store connection |
| `$disconnect` | Remove `connectionId` from `FrostPulse_Connections` |
| `$default` | Respond to `{"action":"ping"}` heartbeat with `{"event":"PONG"}` |
| Async Lambda invoke (`action: "broadcast"`) | Push `WsEnvelope` via WebSocket and trigger SNS/SES on `ESCALATION_2KM` |

## Module layout

- `store.py`: DynamoDB helpers for `FrostPulse_Connections` (`save_connection`, `delete_connection`, `list_connections`).
- `fanout.py`: Recipient authorization (`should_deliver`) and `post_to_connection` fanout with `410` cleanup.
- `notifications.py`: SNS topic publishing and SES email delivery for `ESCALATION_2KM`.
- `handler.py`: Unified API Gateway WebSocket + async broadcast handler.
- `test_ws.py`: Local unit tests using in-memory connection doubles and mocked Management API / SNS / SES clients.

## Local checks

```powershell
python -m pip install --target .venv/validation boto3 cfn-lint
$env:PYTHONPATH = ".venv/validation;backend"
python -B -m unittest discover -s backend/lambdas/websocket_alerts -v
python -B -m unittest discover -s backend/lambdas/sos_dispatch -v
python -B -m unittest discover -s backend/lambdas/auth -v
python -B -m unittest discover -s backend/lambdas/weather_shield -v
python -B -m unittest discover -s backend/lambdas/ai_triage_voice -v
python -B -m compileall -q backend
python -c "from cfnlint.runner import main; main()" infra/template.yaml
Set-Location frontend
npm ci
npx tsc --noEmit --incremental false
npm run build
```

## AWS verification after deployment approval

1. Validate and deploy the root stack (`sam validate --lint -t infra/template.yaml`, `sam build -t infra/template.yaml`, `sam deploy --guided`). Optionally supply `AlertSesSender` (verified in Amazon SES) and `AlertEscalationEmails`.
2. Copy the `WebSocketUrl` (`wss://.../prod`) stack output into `frontend/.env.local` as `NEXT_PUBLIC_WS_URL`, alongside `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_USE_MOCK=false`, `NEXT_PUBLIC_ENABLE_JUDGE_DEMO=false`, `NEXT_PUBLIC_ENABLE_SOS_DISPATCH=true`, `NEXT_PUBLIC_ENABLE_WEATHER=true`, and `NEXT_PUBLIC_ENABLE_AI_VOICE=true`. Rebuild/restart the frontend.
3. Open `/app` as two members in the same zone and `/admin` as HQ. Confirm `FrostPulse_Connections` records the connections and disconnects cleanly when a tab closes.
4. Trigger `POST /sos` and verify `VOICE_CALL_INCOMING` rings the nearby responder immediately without waiting for the 3.5-second poll, and `SOS_CREATED` updates the Admin map.
5. Allow the `8s`/`30s` wait window to elapse unanswered and verify `ESCALATION_2KM` broadcasts over WebSocket, publishes to `EscalationAlertsTopic`, and sends SES escalation emails when configured.
