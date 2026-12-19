# Weather Shield

The EventBridge rule invokes a Python 3.12 Lambda every 15 minutes. It fetches a batch of 35 Open-Meteo model estimates for the existing Patna grid. The ten anchor zones retain their existing IDs, and the map uses the same 25 supplemental points and ward polygons. The backend compares current temperature with the interpolated observation six hours earlier. The map keeps its existing ward-level interpolation.

- **Critical** applies at or below 7°C or a six-hour change at or below −10°C. **Watch** applies at or below 11°C, a change at or below −6°C, or visibility at or below 250 m. The fog flag applies at or below 200 m.
- Invalid or incomplete upstream batches fail before writing observations. Delayed readings cannot overwrite newer observations. The API reports `WEATHER_PENDING` before the first successful poll and `AWS_OPEN_METEO_STALE` after 45 minutes without a current zone observation. The last valid readings remain available.
- Critical cold triggers wellness check-ins for onboarded members aged 65 or older in the affected zone. Staff can manually trigger the same check-ins within their jurisdiction. Check-in creation is idempotent per resident, zone, and Patna calendar day. Critical and fog advisories are deduplicated per zone, severity, and six-hour interval. The member app picks them up through polling.
- Members can answer their own check-ins. A runner request writes an `OPEN` `MED_CHECK` incident and updates the check-in in one DynamoDB transaction. A repeated answer returns the existing result. Incident dispatch and the command-center incident feed depend on the SOS module.
- HQ can run and reset a cold-snap overlay when enabled for an isolated test stack. Live polling continues beneath it. Reset clears overlays and retains the check-in and incident history. Simulated check-ins have their own deduplication keys and can write test runner incidents.

The [Open-Meteo forecast API](https://open-meteo.com/en/docs) supplies modeled conditions. The estimates support the app's risk display and should be distinguished from measurements taken at a specific address.

## HTTP routes

| Method and path | Access | Response |
|---|---|---|
| `GET /zones` | Public | `{ zones, gridPoints, source }` |
| `GET /checkins?zoneId=...` | Members see their own check-ins. HQ sees all. WARD sees its own zone. | `{ checkins }` |
| `POST /checkins/trigger` | HQ or in-scope WARD | `{ triggeredCount, checkins }` |
| `POST /checkins/{id}/respond` | Member who owns the check-in | `{ checkinId, status, createdIncidentId? }` |
| `GET /broadcasts` | Signed-in clients. HQ sees all. Members see city and their zone. | `{ broadcasts }` |
| `POST /broadcasts/alert` | HQ or in-scope WARD | `{ alert }` |
| `POST /simulate/cold-snap` | HQ with simulator enabled | `{ zone, triggeredCheckins }` |
| `POST /simulate/reset` | HQ with simulator enabled | `{ reset, timestamp }` |

DynamoDB stores weather observations in `FrostPulse_Zones` and reuses the Authentication module's `FrostPulse_Users` role index. The shared `FrostPulse_Incidents` table stores check-ins and advisories with a two-day TTL, plus dispatchable runner incidents with no weather TTL. At prototype volumes, weather queries paginate and filter the shared table. Review this access pattern and capacity before growing the incident dataset or client count. Bedrock, Polly, WebSockets, SMS, and email notification fanout belong to later modules.

## Local checks

From the repository root, use the dependencies installed for the Authentication module or install them into an ignored workspace directory:

```powershell
python -m pip install --target .venv/validation boto3 cfn-lint
$env:PYTHONPATH = ".venv/validation;backend"
python -B -m unittest discover -s backend/lambdas/weather_shield -v
python -B -m unittest discover -s backend/lambdas/auth -v
python -m compileall -q backend
python -c "from cfnlint.runner import main; main()" infra/template.yaml
Set-Location frontend
npm ci
npx tsc --noEmit --incremental false
npm run build
```

## AWS verification after approval

1. Use the existing root SAM stack. Confirm whether the named `FrostPulse_Zones` or `FrostPulse_Incidents` tables already exist and reconcile ownership before creating the change set. The template retains them on stack deletion or replacement. Keep `EnableWeatherSimulator=false` for shared environments with real residents.
2. Validate and build with `sam validate --lint -t infra/template.yaml` and `sam build -t infra/template.yaml`. After deployment approval, deploy the existing stack. The template supplies the table names, public Open-Meteo URL, Cognito client ID, and simulator setting to the appropriate Lambda functions.
3. Confirm the EventBridge rule and wait for a poll, or invoke the poller once in the approved test stack. Verify that `GET /zones` returns ten zones and 35 points. Compare values and timestamps to Open-Meteo, check stale behavior, and verify the existing Authentication endpoints still respond.
4. Set the frontend's `NEXT_PUBLIC_API_URL` to the stack output and enable `NEXT_PUBLIC_ENABLE_WEATHER=true` with `NEXT_PUBLIC_USE_MOCK=false`. Keep `NEXT_PUBLIC_ENABLE_JUDGE_DEMO=false`, leave the WebSocket URL empty for this module, and rebuild the frontend. The weather flag defaults off so an Auth-only stack can still serve the frontend.
5. Use synthetic test accounts. Set up an HQ account and an onboarded member aged 65 or older in a supported zone. Check manual issuance, duplicate prevention, member-only visibility, `OK`, and a separate runner request. Verify one `MED_CHECK` record in DynamoDB and an idempotent repeated response. To exercise ward access, configure a test admin profile with `adminTier=WARD` and a valid `scopeId`.
6. Verify that city and scoped advisories appear through polling and that a WARD admin cannot publish citywide or into another zone. In an isolated stack, enable the simulator, trigger it as HQ, and reset it. Confirm that the live observation remained intact and that members and WARD admins cannot invoke the simulator.
