# SOS Dispatch & Step Functions Escalation

This module powers reactive emergency SOS intake, Haversine responder matching, Step Functions radius escalation, strict `HQ` → `WARD` → `CAMP` subsidiarity dispatch, Patna shelter capacity lookup, and unhoused citizen outreach.

- **60-Second SOS Idempotency:** Repeated `POST /sos` calls from the same reporter within 60 seconds return the active incident with `deduplicated: true` instead of creating duplicates.
- **Step Functions Escalation (`sos_escalation_sm`):** `MatchResponders` checks available volunteers within `0–500m`. When responders are nearby, it emits `VOICE_CALL_INCOMING`, waits (`8s` when `demoFastMode=true`, `30s` otherwise), re-checks DynamoDB status, and promotes unanswered incidents to `ESCALATED_2KM`. When `0` responders are within `500m`, the incident starts at `ESCALATED_2KM`.
- **Subsidiarity Enforcement:**
  - Members can self-accept unassigned incidents (`volunteerMode`/`available` enabled) and transition `EN_ROUTE` / `RESOLVED` / `DECLINED`.
  - `WARD` coordinators dispatch and update incidents inside their own `scopeId` (`zoneId`) and can request HQ backup.
  - `HQ` admins can view all of Patna and dispatch **only** after `hqBackupRequested` is `true`.
  - `CAMP` desks exclusively update `campStatus` (`PREPARING` → `HANDED_OVER` → `ARRIVED`) for incidents assigned to their `targetShelterId`.
- **Shelters & Unhoused Outreach:** `FrostPulse_Shelters` seeds the canonical 34 Patna shelters on first read (`shelters.json` + zone offsets). `POST /reports/unhoused` matches the nearest open shelter with available beds (`campStatus = "NOTIFIED"`) and optionally issues a 5-minute S3 presigned `PUT` URL for photo uploads.
- **Realtime Integration Hook:** `events.py` queues `SOS_CREATED`, `VOICE_CALL_INCOMING`, `ESCALATION_2KM`, `CAMP_TASK_ASSIGNED`, and `INCIDENT_UPDATED` in polling mode today and invokes `WEBSOCKET_ALERTS_FUNCTION_ARN` asynchronously once `websocket_alerts` is deployed.

## HTTP routes

| Method and path | Access | Purpose |
|---|---|---|
| `GET /shelters` | Public (`?lat=&lon=` optional) | List shelters (sorted by `distanceM` when coords passed) |
| `GET /volunteers` | Admin (`HQ`, `WARD`, `CAMP`) | List responders scoped by jurisdiction |
| `GET /members` | Admin (`HQ`, `WARD`, `CAMP`) | List member map pins scoped by jurisdiction |
| `POST /sos` | Signed-in JWT | Create SOS (60s idempotency) and start escalation |
| `GET /incidents` | Signed-in JWT (`?status=ACTIVE\|ALL`) | List `SOS`, `UNHOUSED`, and `MED_CHECK` incidents |
| `GET /incidents/{id}/nearest` | Admin (`HQ`, `WARD`, `CAMP` in scope) | Rank available volunteers and shelters by distance |
| `PATCH /incidents/{id}/assign` | Volunteer (self), `WARD`, or `HQ` (with backup flag) | Assign responder + optional shelter and relief items |
| `PATCH /incidents/{id}/status` | Assigned responder, in-scope `WARD`, or `HQ` | Transition incident to `EN_ROUTE`, `RESOLVED`, or `DECLINED` |
| `PATCH /incidents/{id}/camp-status` | Assigned `CAMP` desk | Update `PREPARING`, `HANDED_OVER`, or `ARRIVED` |
| `POST /incidents/{id}/request-backup` | In-scope `WARD` or `CAMP` | Set `hqBackupRequested = true` for cross-ward dispatch |
| `POST /reports/unhoused` | Signed-in JWT | Pin unhoused outreach and match nearest open shelter |

## Module layout

- `shelters.json` & `store.py`: Shelter seed catalog and DynamoDB helpers for `FrostPulse_Shelters`, `FrostPulse_Incidents`, `FrostPulse_Users`, and `FrostPulse_Zones`.
- `matching.py`: Nearest-zone lookup, volunteer distance ranking (`0-500m`, `500m-2km`, `>2km`), and shelter ranking.
- `events.py`: `WsEnvelope` builder and optional async fanout hook for `websocket_alerts`.
- `escalation.py`: `StartExecution` wrapper and Step Functions task handlers (`match_responders`, `check_status`, `escalate_2km`).
- `handler.py`: HTTP API v2 router and authorization enforcement.
- `test_sos.py`: Local unit tests using in-memory DynamoDB and S3 doubles.

## Local checks

```powershell
python -m pip install --target .venv/validation boto3 cfn-lint
$env:PYTHONPATH = ".venv/validation;backend"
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

1. Validate and deploy the root stack (`sam validate --lint -t infra/template.yaml`, `sam build -t infra/template.yaml`, `sam deploy --guided`). Confirm `FrostPulse_Shelters` and `SosEscalationStateMachineArn` are created cleanly.
2. In `frontend/.env.local`, set `NEXT_PUBLIC_API_URL` to `HttpApiUrl`, `NEXT_PUBLIC_USE_MOCK=false`, `NEXT_PUBLIC_ENABLE_JUDGE_DEMO=false`, and `NEXT_PUBLIC_ENABLE_SOS_DISPATCH=true` (alongside `NEXT_PUBLIC_ENABLE_WEATHER` / `NEXT_PUBLIC_ENABLE_AI_VOICE` if testing those modules).
3. Verify `GET /shelters` returns the 34 seeded Patna shelters and sorts by `distanceM` when `?lat=&lon=` are supplied.
4. Trigger `POST /sos` from a member account, verify 60-second deduplication on a repeat tap, and confirm `SosEscalationStateMachine` transitions unanswered incidents to `ESCALATED_2KM` after the wait window.
5. Verify `HQ` receives `403 FORBIDDEN` when attempting to dispatch a local incident before `WARD` calls `POST /incidents/{id}/request-backup`, and succeeds afterward.
6. Confirm a `CAMP` account can update `campStatus` only on incidents assigned to its `scopeId`, and `POST /reports/unhoused` returns `nearestShelter` (and `photoUploadUrl` when `hasPhoto: true`).
