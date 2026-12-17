# FrostPulse — Detailed Architecture, API Specification & Execution Plan

> **Event:** AWS Winter Hacks (Dec 17–20)  
> **Team:** **Saim** (Admin UI, Unified Mobile UI & Mock-to-Live Wiring) | **Varun** (AWS Data, Weather Shield, Bedrock/Polly AI & Unhoused/Check-In APIs) | **Yash** (Cognito Auth, API Gateway HTTP/WebSocket, Step Functions & Geo-Dispatch APIs)  
> **Budget Rule:** Strict **\$1 AWS Budget limit** (2-year-old AWS account using Always Free tiers + minimal PAYG / credits if unlocked). **Zero VPC / NAT Gateways.**

---

## 1. Key Architectural Decisions

### A. Merge `Citizen` and `Volunteer` into One Unified Mobile Role (`member`)
Yes—merge **User (Citizen)** and **Volunteer** into a single mobile account role (`member`).
* **Why:** A community volunteer can also experience a medical emergency, report an unhoused person, or check nearby night shelters; keeping one mobile app with a **"Responder Duty: ON / OFF"** switch eliminates duplicate login/screens and simplifies Cognito + DynamoDB.
* **Cognito Groups (Only 2):**
  1. `admin` — NGO / Municipal Command Center operators.
  2. `member` — Unified Citizen & Volunteer PWA users.
* **Safety Rule:** When matching volunteers within `0–500m` / `500m–2km` for an SOS, backend filters `role = "member" AND volunteerMode = true AND available = true AND userId != sos.reporterId` so a volunteer cannot be dispatched to their own SOS.
* **Judge Demo Switcher (Frontend Top Bar):** 1-click switch between 3 pre-seeded Cognito sessions:
  1. **NGO Admin** (`admin@frostpulse.in` -> `admin`)
  2. **Senior Citizen — Duty OFF** (`ramesh.senior@frostpulse.in` -> `member`, `volunteerMode: false`)
  3. **Volunteer Paramedic — Duty ON** (`aarav.vol@frostpulse.in` -> `member`, `volunteerMode: true`)

### B. Conflict-Free Division Between Saim, Varun, and Yash
* **Saim owns `frontend/` exclusively:** Saim builds the Admin Command Center first using `contracts/mockData.ts`, then builds the polished Unified Citizen/Volunteer PWA inside `frontend/`.
* **Varun & Yash own `backend/` and `infra/` exclusively:** While Saim builds the Admin Command Center, if Varun/Yash want a quick test screen to test Citizen/Volunteer SOS flows, they put a simple static test page inside `backend/test-ui/index.html`—**never inside `frontend/`**. Zero Git merge conflicts.
* **API Contract Lock:** All JSON shapes in Section 4 are fixed today. Saim codes `frontend/src/lib/mockData.ts` to these exact schemas; Varun & Yash return these exact JSON schemas from Lambda.

---

## 2. Repository Structure & File Ownership

```text
AWS Winter Hacks/
├── FROSTPULSE_PLAN.md                 # Master plan & locked API spec
├── contracts/
│   ├── types.ts                       # Shared TypeScript interfaces (Saim creates Day 1)
│   └── schema-examples.json           # Sample payloads for Varun & Yash curl tests
├── infra/                             # Varun + Yash ONLY
│   ├── template.yaml                  # Root AWS SAM template
│   └── stacks/
│       ├── core-data.yaml             # 5 DynamoDB tables (<=25 RCU/WCU), S3, Cognito
│       ├── weather-ai.yaml            # EventBridge, Weather, Checkins, Bedrock/Polly (Varun)
│       └── sos-realtime.yaml          # HTTP API, WebSocket API, Step Functions, SOS (Yash)
├── backend/
│   ├── shared/                        # Locked Day 1: ddb.py, cors.py, geo.py, auth.py
│   ├── scripts/seed.py                # Seeds 10 Delhi mohallas, 15 shelters, 20 members
│   ├── test-ui/index.html             # Optional quick HTML harness for Varun/Yash testing
│   └── lambdas/
│       ├── weather_shield/            # VARUN ONLY (weather poller, simulator, checkins, unhoused)
│       ├── ai_triage_voice/           # VARUN ONLY (Bedrock Nova Micro/Lite + Polly Kajal -> S3)
│       ├── sos_dispatch/              # YASH ONLY (SOS, Step Functions tasks, nearest, assign/status)
│       └── websocket_alerts/          # YASH ONLY ($connect, $disconnect, fanout, SNS/SES 2km alert)
└── frontend/                          # SAIM ONLY (Next.js App Router + Tailwind + Leaflet)
    ├── src/lib/mockData.ts            # Exact 1:1 mock responses matching Section 4
    ├── src/lib/apiClient.ts           # Per-endpoint switch: mock vs. live API Gateway URL
    ├── src/lib/wsClient.ts            # WebSocket client + 4s polling fallback
    └── src/app/                       # /admin (Command Center), /app (Unified Member PWA)
```

**Git Rules:**
* Branches: `feat/saim-*`, `feat/varun-*`, `feat/yash-*`. Merge to `main` via fast pull/rebase; Amplify deploys `frontend/` from `main`.
* Never edit another person's folder. Any schema change requires updating `contracts/types.ts` first and notifying the team.

---

## 3. AWS Infrastructure & Cost Guardrails (Strict \$1 Limit)

| AWS Service | Configuration | Cost Rule |
| :--- | :--- | :--- |
| **AWS Lambda** | Python 3.12, `arm64`, 256–512 MB, **NO VPC** | Always Free (1M req / 400k GB-s). **Never attach a VPC** (avoids \$32/mo NAT Gateway). |
| **Amazon DynamoDB** | **Provisioned Mode**: 5 tables $\times$ (5 RCU / 5 WCU) = 25 total | Always Free (25 GB + 25 RCU + 25 WCU). Never use On-Demand. |
| **AWS Step Functions** | Standard Workflow (`sos_escalation_sm`) | Always Free (4,000 transitions/mo). Use `Wait` states, no loops. |
| **Amazon Cognito** | 1 User Pool, groups `admin` & `member` | Always Free (10,000 MAUs/mo). |
| **Amazon EventBridge** | 1 scheduled rule (`rate(15 minutes)`) | Always Free. |
| **Amazon API Gateway** | **HTTP API v2** (CORS `*` or Amplify + `localhost:3000`) + **WebSocket API** | Much cheaper than REST API; tiny demo traffic = pennies. |
| **Amazon Bedrock** | `Amazon Nova Micro` or `Nova Lite`, `max_tokens: 250` | Cache responses + deterministic JSON fallback on error. |
| **Amazon Polly** | `Kajal` (`hi-IN` Neural) or `Aditi` (`hi-IN` Standard) | Cache `.mp3` in S3 by `sha256(script)` so repeated scripts cost \$0. |
| **Amazon S3** | 1 private bucket with presigned `GET` (MP3) & `PUT` (photos), CORS enabled | Clean up bucket after judging. |
| **Amazon SNS + SES** | 1 SNS Topic + SES Sandbox (3–4 verified team emails) | Demo emails only; no `+91` SMS (blocked by India DLT). |
| **AWS Amplify** | Connected to `main` (`frontend/` monorepo root) | Auto-provides HTTPS for browser GPS + PWA. |

---

## 4. Complete Backend API Contract (For Saim's Frontend & Varun/Yash's Lambdas)

**Base URL:** `https://<http-api-id>.execute-api.<region>.amazonaws.com`  
**WebSocket URL:** `wss://<ws-api-id>.execute-api.<region>.amazonaws.com/prod`  
**Headers:**
* `Content-Type: application/json`
* `Authorization: Bearer <cognito-id-token>` (on protected routes; `/health`, `/zones`, `/shelters` can be public `GET` for fast initial load).

### 4.1 Weather & Cold-Snap Simulator (Owner: Varun)

#### 1) `GET /zones`
Returns all 10 real Delhi/North-India mohallas with live/simulated weather and 6-hour sparkline history.
```json
{
  "zones": [
    {
      "zoneId": "zone_jahangirpuri",
      "name": "Jahangirpuri",
      "wardCode": "N-04",
      "lat": 28.7299,
      "lon": 77.1636,
      "radiusM": 1800,
      "tempC": 6.4,
      "feelsLikeC": 3.8,
      "deltaT6h": -11.4,
      "visibilityM": 95,
      "fogWarning": true,
      "riskLevel": "CRITICAL",
      "isSimulated": true,
      "tempHistory6h": [17.8, 15.2, 12.9, 10.1, 8.0, 6.4],
      "activeIncidentCount": 2,
      "pendingCheckinCount": 1,
      "updatedAt": "2026-12-17T14:00:00Z"
    }
  ]
}
```
*Rules:* `riskLevel` is `"CRITICAL"` if `tempC <= 7` or `deltaT6h <= -10`, `"WATCH"` if `tempC <= 11` or `deltaT6h <= -6` or `visibilityM <= 250`, else `"NORMAL"`. `fogWarning` is `visibilityM <= 200`.

#### 2) `POST /simulate/cold-snap`
Forces an immediate weather plunge on a zone, runs Bedrock triage/check-ins, and pushes `ZONE_ALERT` + `CHECKIN_ALERT` over WebSocket.
```json
// Request
{
  "zoneId": "zone_jahangirpuri",
  "tempDropC": 11.4,
  "newTempC": 6.4,
  "visibilityM": 90,
  "triggerSeniorCheckins": true
}

// Response (200 OK)
{
  "zone": { "...updated Zone object..." },
  "triggeredCheckins": [
    {
      "checkinId": "chk_901",
      "userId": "usr_ramesh",
      "userName": "Ramesh Verma (74)",
      "zoneId": "zone_jahangirpuri",
      "status": "PENDING",
      "hindiScript": "नमस्ते रमेश जी, जहांगीरपुरी में तापमान अचानक 11 डिग्री गिरा है। कृपया अपनी बीपी की दवा समय पर लें।",
      "audioUrl": "https://s3.../chk_901.mp3",
      "createdAt": "2026-12-17T14:05:00Z"
    }
  ]
}
```

#### 3) `POST /simulate/reset`
Resets all simulated zone overrides, resolves/clears demo test incidents, and restores seed bed counts.
```json
// Response (200 OK)
{ "reset": true, "timestamp": "2026-12-17T14:20:00Z" }
```

### 4.2 Shelters & Relief Camps (Owner: Varun)

#### 4) `GET /shelters?lat=28.73&lon=77.16`
Returns shelters & 24x7 medical clinics; includes `distanceM` when `lat`/`lon` query params are provided.
```json
{
  "shelters": [
    {
      "shelterId": "shl_01",
      "name": "DUSIB Rain Basera #14 (Jahangirpuri)",
      "type": "SHELTER",
      "lat": 28.7321,
      "lon": 77.1665,
      "address": "Block C, GT Karnal Rd, Jahangirpuri",
      "bedsTotal": 40,
      "bedsOpen": 14,
      "blanketsOpen": 28,
      "isOpen": true,
      "hasMedicalAid": false,
      "distanceM": 370
    }
  ]
}
```

### 4.3 Proactive Senior Check-Ins (Owner: Varun)

#### 5) `GET /checkins?zoneId=...` & `POST /checkins/{checkinId}/respond`
```json
// POST /checkins/{checkinId}/respond Request
{ "response": "NEED_RUNNER", "needType": "BP_MEDS_AND_BLANKET" } // or { "response": "OK" }

// Response (200 OK)
{
  "checkinId": "chk_901",
  "status": "NEED_RUNNER",
  "createdIncidentId": "inc_772" // created automatically if NEED_RUNNER
}
```

### 4.4 SOS, Clinical Triage & Dispatch (Owner: Yash + Varun AI helper)

#### 6) `POST /sos`
Unified Citizen/Volunteer SOS trigger. Runs 60s idempotency check, invokes Bedrock `Nova Micro/Lite` structured triage + Polly `Kajal` (`hi-IN`) MP3, starts AWS Step Functions (`sos_escalation_sm`), and pushes `SOS_CREATED` + `VOICE_CALL_INCOMING` over WebSocket.
```json
// Request
{
  "userId": "usr_ramesh",
  "lat": 28.7295,
  "lon": 77.1642,
  "lang": "hi",
  "symptomNotes": "Chest tightness and severe shivering",
  "demoFastMode": true
}

// Response (201 Created — or 200 OK if deduplicated within 60s)
{
  "deduplicated": false,
  "incident": {
    "incidentId": "inc_501",
    "type": "SOS",
    "status": "RINGING_500M",
    "reporterId": "usr_ramesh",
    "reporterName": "Ramesh Verma (74)",
    "zoneId": "zone_jahangirpuri",
    "zoneName": "Jahangirpuri",
    "lat": 28.7295,
    "lon": 77.1642,
    "notes": "Chest tightness and severe shivering",
    "triage": {
      "severityScore": 9,
      "confidence": 0.94,
      "dispatchType": "MEDICAL_CLINIC",
      "rationale": "Sudden -11.4C plunge + age 74 + chest tightness indicates acute winter cardiac risk.",
      "checklist": [
        "Keep patient warm indoors; do not walk them in fog",
        "Check BP / pulse and loosen tight clothing",
        "Prepare immediate transfer to Babu Jagjivan Ram 24x7 Clinic"
      ],
      "hindiVoiceScript": "आपातकालीन अलर्ट! जहांगीरपुरी में 240 मीटर दूर 74 वर्षीय रमेश वर्मा को सीने में दर्द और ठंड की समस्या है। क्या आप सहायता के लिए जा सकते हैं?",
      "englishVoiceScript": "Emergency alert! 240 meters away in Jahangirpuri, 74-year-old Ramesh Verma reports chest tightness. Can you respond?"
    },
    "audioUrl": "https://s3.../inc_501_hi.mp3",
    "stepFunction": {
      "executionArn": "arn:aws:states:us-east-1:...:execution:sos_escalation_sm:inc_501",
      "stage": "RINGING_500M",
      "escalateInSec": 8
    },
    "assignedVolunteer": null,
    "timeline": [
      { "at": "2026-12-17T14:10:00Z", "event": "SOS_TRIGGERED", "detail": "Bedrock severity 9/10" },
      { "at": "2026-12-17T14:10:01Z", "event": "RINGING_500M", "detail": "Calling 2 volunteers within 500m" }
    ],
    "createdAt": "2026-12-17T14:10:00Z"
  }
}
```

#### 7) `GET /incidents?status=ACTIVE`
Returns active (`OPEN`, `RINGING_500M`, `ESCALATED_2KM`, `DISPATCHED`, `EN_ROUTE`) or all incidents (`?status=ALL`), sorted newest first.
```json
{ "incidents": [ { "...Incident object..." } ] }
```

#### 8) `GET /incidents/{incidentId}/nearest`
Used by Admin Command Center for Uber-style 1-click dispatch.
```json
{
  "incidentId": "inc_501",
  "volunteers": [
    {
      "userId": "usr_aarav",
      "name": "Aarav Sharma",
      "skills": ["First Aid", "Two-Wheeler"],
      "distanceM": 240,
      "etaMin": 2,
      "ringRadius": "0-500m",
      "available": true,
      "lat": 28.7310,
      "lon": 77.1658,
      "fogRouteWarning": "Dense fog (95m) — ride slowly"
    }
  ],
  "shelters": [
    { "...nearest Shelter / 24x7 Clinic objects with distanceM..." }
  ]
}
```

#### 9) `PATCH /incidents/{incidentId}/assign`
Admin assigns a volunteer (or volunteer self-accepts via `PATCH /status`). Sets `status = "DISPATCHED"`, updates Step Functions state/DynamoDB, and pushes `INCIDENT_UPDATED`.
```json
// Request
{ "volunteerId": "usr_aarav", "targetShelterId": "shl_clinic_02" }

// Response (200 OK)
{ "incident": { "...updated Incident with status: DISPATCHED..." } }
```

#### 10) `PATCH /incidents/{incidentId}/status`
Volunteer or Admin updates progression (`DISPATCHED` -> `EN_ROUTE` -> `RESOLVED`, or `DECLINED` by a volunteer).
```json
// Request
{ "status": "EN_ROUTE", "actorId": "usr_aarav", "note": "Picked up blanket kit, 2 mins away" }

// Response (200 OK)
{ "incident": { "...updated Incident..." } }
```

### 4.5 Unhoused Person Pin-Drop (Owner: Varun)

#### 11) `POST /reports/unhoused`
Creates an `UNHOUSED` incident, runs Bedrock triage, optionally returns a presigned S3 `PUT` URL for photo upload, and recommends the nearest open shelter with available beds/blankets.
```json
// Request
{
  "reporterId": "usr_aarav",
  "lat": 28.7281,
  "lon": 77.1619,
  "peopleCount": 2,
  "needsBlanket": true,
  "needsMedical": false,
  "notes": "Two elderly men near bus stop without blankets",
  "hasPhoto": true
}

// Response (201 Created)
{
  "incident": { "...Incident with type: UNHOUSED..." },
  "photoUploadUrl": "https://s3.../presigned-put-url",
  "nearestShelter": { "...Shelter object with bedsOpen > 0..." }
}
```

### 4.6 Unified Member Duty & Location (Owner: Yash)

#### 12) `PATCH /users/me/duty`
Allows any mobile user (`member`) to toggle **Responder Duty ON/OFF** and share GPS coordinates.
```json
// Request
{ "userId": "usr_aarav", "volunteerMode": true, "available": true, "lat": 28.7310, "lon": 77.1658 }

// Response (200 OK)
{ "userId": "usr_aarav", "volunteerMode": true, "available": true }
```

### 4.7 WebSocket Protocol (Owner: Yash)
* **Connect:** `wss://<ws-api-id>/prod?userId=usr_aarav&role=member` (stores `connectionId`, `userId`, `role`, `expiresAt` TTL = +2h in `FrostPulse_Connections`).
* **Server -> Client Event Envelope:**
  ```json
  {
    "event": "VOICE_CALL_INCOMING", // | SOS_CREATED | INCIDENT_UPDATED | ZONE_ALERT | ESCALATION_2KM | CHECKIN_ALERT
    "payload": { "...Incident or Zone object..." },
    "timestamp": "2026-12-17T14:10:01Z"
  }
  ```
* **Auto-Cleanup:** Any `410 GoneException` deletes the stale `connectionId` from `FrostPulse_Connections`.

---

## 5. Step Functions State Machine (`sos_escalation_sm`)

```text
[1. MatchVolunteers (0-500m & 500m-2km)]
        |
        v
  <0-500m count > 0?>
    |-- YES --> [2a. Ring500mVolunteers (WS VOICE_CALL_INCOMING + Polly audioUrl)]
    |                  |
    |                  v
    |           [3. Wait (demoFastMode ? 8s : 30s)]
    |                  |
    |                  v
    |           [4. CheckIncidentStatus (DynamoDB)]
    |                  |
    |           <status == DISPATCHED/EN_ROUTE/RESOLVED?>
    |             |-- YES --> [End: Assigned]
    |             +-- NO  --> [5. Escalate2KmBroadcast]
    |
    +-- NO  --> [5. Escalate2KmBroadcast (Immediate — 0 responder coverage gap)]
                       |
                       v
                [Update status=ESCALATED_2KM + WS ESCALATION_2KM + SNS/SES Email]
                       |
                       v
                    [End]
```

---

## 6. 4-Day Execution Plan (Saim, Varun, Yash)

### Day 1 (Dec 17 — Today)
* **Hour 1 (All 3 Together):**
  * Set **\$1 AWS Budget** alert, confirm region (`us-east-1` recommended for Bedrock `Nova Micro/Lite` + Polly `Kajal`), verify 3–4 team emails in SES.
  * Initialize Git repo and commit `contracts/types.ts` + `contracts/schema-examples.json`.
* **Saim:**
  * Scaffold Next.js App Router + Tailwind + Leaflet inside `frontend/`, push to `main`, and link GitHub repo to **AWS Amplify** so the HTTPS URL is live tonight.
  * Build `frontend/src/lib/mockData.ts` (10 real Delhi wards, 15 shelters/clinics, 20 unified members, sample incidents/check-ins) + `apiClient.ts` + `wsClient.ts` + top **Judge Mode Switcher**.
  * Start building the **Admin Command Center** layout (KPI bar, Leaflet dark mohalla map, incident feed).
* **Varun:**
  * Deploy `infra/stacks/core-data.yaml` via SAM (5 DynamoDB tables at `5 RCU / 5 WCU` each, S3 bucket with CORS).
  * Write & run `backend/scripts/seed.py` with realistic Delhi coordinates and personas.
  * Implement `GET /zones`, `GET /shelters`, and test **Bedrock (`Nova Micro/Lite`) + Polly (`Kajal`) -> S3 MP3** script.
* **Yash:**
  * Deploy Cognito (`admin` & `member` groups + 3 pre-seeded Judge Demo users), HTTP API v2 (with CORS), and WebSocket API (`$connect`, `$disconnect`).
  * Implement `POST /sos` (initial save + 60s idempotency), `GET /incidents`, and `PATCH /users/me/duty`.

### Day 2 (Dec 18)
* **Saim:**
  * Finish **Admin Command Center** against `mockData.ts`: mohalla heat polygons, $\Delta T$ 6h sparklines, fog-visibility badges, pulsing SOS beacons, Step Functions escalation progress bar, Uber-style nearest responder drawer, and **Cold-Snap Simulator** modal.
  * Build the **Unified Mobile PWA (`/app`)**: Giant Red SOS (3s cancel countdown + auto Hindi reassurance), **Responder Duty ON/OFF** toggle, **WhatsApp-Style Incoming Call Overlay** (ringtone + Polly MP3 playback + 1-tap Accept/En Route/Resolved + Google Maps deep link), Nearby Shelters, and EN/HI toggle.
  * Flip `GET /zones`, `GET /shelters`, `POST /sos`, `GET /incidents` from mock to live APIs as Varun/Yash finish them.
* **Varun:**
  * Deploy EventBridge (15-min) + batched Open-Meteo `weather_shield` Lambda ($\Delta T \ge 10^\circ\text{C}$ & fog visibility).
  * Build `POST /simulate/cold-snap`, `POST /simulate/reset`, `GET /checkins`, `POST /checkins/{id}/respond`, and expose live Bedrock structured JSON triage + Polly S3 audio function.
  * Use `backend/test-ui/index.html` if needed to test Citizen/Check-in calls without touching `frontend/`.
* **Yash:**
  * Build Haversine matcher + `GET /incidents/{id}/nearest`.
  * Deploy **AWS Step Functions (`sos_escalation_sm`)** wired to `POST /sos`, WebSocket `VOICE_CALL_INCOMING`, `Wait (8s/30s)`, and 2 km `ESCALATION_2KM` + SNS/SES email broadcast.
  * Build `PATCH /incidents/{id}/assign` and `PATCH /incidents/{id}/status`.

### Day 3 (Dec 19)
* **Saim:**
  * Connect **WebSockets** (`SOS_CREATED`, `VOICE_CALL_INCOMING`, `ZONE_ALERT`, `ESCALATION_2KM`, `INCIDENT_UPDATED`) with 4s silent polling fallback.
  * Wire **Report Unhoused** pin-drop + S3 photo upload, **Senior Check-in** modal, **Cold-Snap Simulator**, and **Cognito Judge Switcher** to live AWS.
  * Run full visual & mobile phone polish pass on the live Amplify HTTPS URL.
* **Varun:**
  * Implement `POST /reports/unhoused` (S3 presigned `PUT` + shelter bed update) and verify deterministic fallback when Bedrock throttles.
  * Verify `POST /simulate/reset` cleanly restores demo state in < 2 seconds.
* **Yash:**
  * Harden Step Functions error handling, WebSocket `410 Gone` cleanup, Cognito JWT enforcement, and run end-to-end API + WebSocket integration tests with Saim.

### Day 4 (Dec 20)
* **1:00 PM Code Freeze:** Full rehearsal on 2 laptops + 1 phone using the live Amplify URL.
* **Afternoon:** Capture AWS Console proof (green Step Functions execution graph, DynamoDB live items, CloudWatch Bedrock/Polly logs, EventBridge rule) and record the **< 3-minute demo video**.
* **Evening:** Finalize `README.md` with architecture diagram and submit early.
