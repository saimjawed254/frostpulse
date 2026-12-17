# FrostPulse — System Architecture, API Specification & Execution Blueprint

> **Event:** AWS Winter Hacks (December 17–20)  
> **Tagline:** Hyperlocal AWS-powered winter emergency and cold-wave response platform that proactively protects vulnerable seniors before sudden temperature plunges hit and coordinates sub-minute, radius-based rescue during live emergencies.  
> **Team:** **Saim** (Frontend & Command Center UI) · **Varun** (Data Layer, Weather Shield, Bedrock AI & Polly Voice) · **Yash** (Auth, API Gateway, Step Functions & Geo-Dispatch)  
> **Infrastructure Policy:** Cloud-native serverless AWS within a strict **\$1.00 budget guard** (Always Free services + minimal pay-as-you-go/credits, zero VPC/NAT Gateways).

---

## 1. Introduction, Problem Statement & Scope Decisions

### What FrostPulse Does
Every winter across North India, sudden afternoon-to-night temperature drops ($\Delta T \ge 10^\circ\text{C}$), localized cold pockets, and dense fog (`visibility <= 200m`) drive sharp spikes in winter strokes, heart attacks, blood-pressure crises, and hypothermia deaths. City-wide weather forecasts report a single city average—missing micro-zone cold waves—while elderly residents living alone and unhoused citizens lack a fast, low-friction way to locate open night shelters (`Rain Baseras`) or summon immediate help within walking distance.

**FrostPulse** bridges this gap with a **preventive + reactive civic rescue platform** running on serverless AWS:
* **Before emergencies happen:** Monitors mohalla/ward-level temperature deltas and fog visibility every 15 minutes, triggering automated Hindi/English voice & app check-ins for registered high-risk seniors to ensure medication adherence and warm shelter readiness.
* **During live emergencies:** Turns a single red SOS tap into an **Amazon Bedrock** clinical triage decision, an **Amazon Polly** Hindi/English voice call routed via **AWS Step Functions** to registered volunteers within `0–500m`, and an automated `500m–2km` community + NGO broadcast if unanswered—while giving dispatchers a live dark-mode GIS Command Center.

### Target Beneficiaries & Operators
* **Elderly & High-Risk Citizens:** Seniors living alone managing chronic cardiovascular, blood-pressure, or mobility conditions who need proactive check-ins and 1-tap SOS access.
* **Unhoused Individuals:** Assisted via bystanders and outreach volunteers who can pin exact locations, flag blanket/medical needs, and locate open night shelters with live bed availability.
* **Community Volunteers:** Nearby residents who toggle on responder duty to act as sub-minute first responders or pharmacy/blanket runners.
* **NGO & Municipal Relief Teams:** Dispatch coordinators monitoring city wards, dense fog corridors, shelter inventory, and active incidents from a central command dashboard.

### System Roles & Unified Mobile Model
FrostPulse runs as **one mobile-first Next.js Progressive Web App (PWA)** backed by **Amazon Cognito** with two role groups:

1. **`admin` — NGO & Municipal Command Center (Desktop Web):**
   * Monitors ward-level cold-wave heatmaps, dense fog route warnings, night shelter capacity, senior check-in alerts, and live SOS incidents.
   * Assigns nearest responders and tracks rescue lifecycle (`DISPATCHED -> EN_ROUTE -> RESOLVED`).
2. **`member` — Unified Mobile Citizen & Volunteer Responder (Mobile PWA):**
   * Every mobile user holds one unified account with a live **`Responder Duty: ON / OFF`** switch.
   * **Duty OFF (Citizen / Senior / Bystander mode):** One-tap Red SOS panic button, bilingual Hindi/English audio reassurance, nearby night shelters & 24x7 medical clinics map, senior medication check-in responses, and unhoused person pin-drop reporting.
   * **Duty ON (Active Community Volunteer mode):** Receives hyperlocal `0–500m` in-app AI voice call alerts and `500m–2km` broadcast alerts, listens to the Hindi/English clinical triage brief, views first-aid checklists and fog warnings, accepts dispatches, and opens 1-tap Google Maps navigation to the incident and nearest shelter.
   * **Self-Dispatch Protection:** When a member triggers an SOS, the dispatch engine automatically excludes their own `userId` from volunteer matching.

For live judging without sign-up friction, **Amazon Cognito** stays active behind a **Judge Quick-Switch Bar** that signs into three pre-seeded demo sessions:
* **NGO Admin** (`admin@frostpulse.in` — `admin`)
* **Senior Citizen — Duty OFF** (`ramesh.senior@frostpulse.in` — `member`)
* **Volunteer Paramedic — Duty ON** (`aarav.vol@frostpulse.in` — `member`)

### Key Architecture & Scope Decisions

| Area | Decision | Engineering Rationale |
| :--- | :--- | :--- |
| **App Format** | Mobile-First Next.js PWA on AWS Amplify | Single codebase serves desktop Command Center and mobile Citizen/Volunteer views over HTTPS with browser GPS and zero APK install. |
| **Voice Alerts** | Bedrock + Polly (`Kajal`) + In-App WebSocket Call | Delivers conversational Hindi/English triage right inside the PWA like a WhatsApp call at \$0—avoiding India TRAI DLT SMS blocks and Twilio trial/DND failures. |
| **Geo-Matching** | Cloud Haversine Radius (`0–500m` / `500m–2km`) | Works universally across any browser/phone without Bluetooth mesh background OS kills or prior peer pairing. |
| **Compute & Orchestration** | Lambda (`arm64`, No VPC) + Step Functions | Instant scaling inside Always Free limits with a live visual AWS execution graph and zero NAT Gateway charges. |
| **Routing & Transport** | Dispatch Queue + Google Maps Deep Links | Avoids closed ride-hailing APIs while giving responders 1-tap turn-by-turn navigation with fog-visibility warnings. |
| **Domain Focus** | Urban Cold-Wave Rescue + Light Fog Risk Badges | Keeps the product cohesive by folding fog visibility directly into dispatch safety instead of diluting scope with unrelated agricultural features. |

---

## 2. Core System Loops

### Loop 1: Proactive Cold-Snap Shield (Preventive)
1. **Mohalla Weather Grid:** An EventBridge rule polls the Open-Meteo API every 15 minutes across 10 real Delhi/North-India coordinates in a single batched HTTP call, collecting `temperature_2m`, `apparent_temperature` (wind chill), and `visibility` (fog in meters).
2. **Temperature-Delta & Fog Trigger:** Flags `WATCH` or `CRITICAL` status when temperature drops $\le 7^\circ\text{C}$, $\Delta T_{6h} \le -10^\circ\text{C}$, or fog visibility drops $\le 200\text{m}$.
3. **Automated Senior Check-Ins:** Generates localized Hindi/English voice & notification check-ins reminding high-risk seniors to take BP/heart medication and stay indoors. Seniors can tap **I'm OK** or **Need Pharmacy/Blanket Runner** (which creates an active dispatch incident on the Command Center map).
4. **Live Cold-Snap Simulator:** A control panel lets coordinators inject a real `-11°C` overnight drop and dense fog into any ward on demand, running the actual AWS weather, Bedrock, Polly, and WebSocket pipeline during demos.

### Loop 2: 1-Tap SOS & Tiered Radius Escalation (Reactive)
1. **Accessible SOS Trigger:** High-contrast Red SOS button with a 3-second accidental-tap cancel guard, offline GPS fallback chips (for simulated ward locations), and automatic 60-second duplicate-tap idempotency.
2. **Bedrock Structured Clinical Triage:** `Amazon Bedrock` (`Nova Micro` / `Nova Lite`) evaluates the patient's age, chronic conditions, symptoms, weather delta, and fog visibility, returning typed JSON: `severityScore (1–10)`, `dispatchType`, `rationale`, a 3-step `checklist`, and `hindiVoiceScript` / `englishVoiceScript`.
3. **In-App WhatsApp-Style AI Voice Call (`0–500m`):** `Amazon Polly` (`Kajal`, `hi-IN` Neural) synthesizes the triage script into an S3-cached MP3. AWS Step Functions locates volunteers within `500m` via Haversine distance and pushes a `VOICE_CALL_INCOMING` event over API Gateway WebSockets. Nearby volunteers' PWAs ring with a full-screen incoming call UI that plays the AI voice briefing on accept—delivering reliable, zero-cost, DLT-free voice alerting without third-party telecom failures.
4. **Tiered `500m–2km` Escalation:** If no `0–500m` volunteer accepts within the wait window (`30s` production / `8s` demo fast mode)—or immediately if `0` volunteers exist inside `500m`—Step Functions escalates to all available volunteers within `2km` via WebSocket, Web Push notifications, and Amazon SNS/SES verified email alerts.

### Loop 3: NGO & Municipal Command Center (Dispatch & Oversight)
1. **Live Mohalla Heatmap:** Dark-mode GIS map (Leaflet + CartoDB Dark Matter tiles) displaying color-coded temperature zones, 6-hour $\Delta T$ sparklines, fog-visibility route badges, shelter/clinic pins with real-time bed/blanket counts, and pulsing SOS beacons.
2. **Nearest Responder Dispatch:** Clicking any incident fetches Haversine-ranked available volunteers and open shelters/clinics within `2km` for 1-click assignment.
3. **Live Orchestration Visibility:** Incident cards display live Step Functions escalation progress (`0–500m Ringing -> 2km Escalation -> Dispatched -> En Route -> Resolved`).
4. **Bystander Unhoused Reporting:** Anyone can pin an unhoused person's location, specify headcount and blanket/medical needs, optionally upload a photo directly to S3 via a presigned `PUT` URL, and receive the nearest open night shelter recommendation.

---

## 3. Cloud-Native AWS Architecture

```text
+-----------------------------------------------------------------------------+
|                    FRONTEND: Next.js PWA (frontend/)                        |
|        Developed locally on localhost:3000 -> Deployed via AWS Amplify      |
|   [Admin Command Center]   [Unified Mobile App: Citizen & Volunteer Views]  |
+------------------------------------+----------------------------------------+
                                     |
             +-----------------------+-----------------------+
             | HTTPS (Cognito JWT)                           | WSS (Live Push)
             v                                               v
+---------------------------+                 +-------------------------------+
| API Gateway HTTP API v2   |                 | API Gateway WebSocket API     |
+-------------+-------------+                 +---------------+---------------+
              |                                               |
    +---------+--------------------+                          |
    |                              |                          |
    v                              v                          v
[Weather, AI & Shelter Stack]  [SOS & Dispatch Stack]     [Realtime Alert Stack]
- EventBridge (15-min rule)    - POST /sos                - $connect / $disconnect
- Open-Meteo Batched Poller    - 60s Idempotency Check    - DynamoDB Connections
- Cold-Snap Simulator          - Step Functions (Std):    - Fanout + 410 Cleanup
- Senior Check-Ins               1. Haversine 0-500m      - SNS Topic + SES Email
- Unhoused Pin + S3 Presign      2. Wait (8s / 30s)       - Web Push (VAPID)
- Bedrock (Nova Micro/Lite)      3. Choice: Accepted?
- Polly (Kajal) -> S3 Cache      4. 2km Broadcast
```

### AWS Services & Strict Cost Guardrails (\$1.00 Limit)

| Service | Configuration | Cost Control Rule |
| :--- | :--- | :--- |
| **AWS Lambda** | Python 3.12, `arm64`, 256–512 MB, **NO VPC** | Always Free (1M req / 400k GB-s/mo). **Never attach a VPC** (avoids ~\$32/mo NAT Gateway). |
| **Amazon DynamoDB** | **Provisioned Mode**: 5 tables $\times$ (5 RCU / 5 WCU) = 25 total | Always Free (25 GB + 25 RCU + 25 WCU). Never use On-Demand billing. |
| **AWS Step Functions** | Standard Workflow (`sos_escalation_sm`) | Always Free (4,000 transitions/mo). Uses `Wait` states, never polling loops. |
| **Amazon Cognito** | 1 User Pool (`admin` & `member` groups) | Always Free (10,000 MAUs/mo). |
| **Amazon EventBridge** | 1 scheduled rule (`rate(15 minutes)`) | Always Free. |
| **Amazon API Gateway** | **HTTP API v2** + **WebSocket API** | HTTP API v2 avoids higher REST API costs; demo volume stays in pennies. |
| **Amazon Bedrock** | `Amazon Nova Micro` / `Nova Lite` (`max_tokens: 250`) | Structured JSON output + deterministic template fallback on throttling. |
| **Amazon Polly** | `Kajal` (`hi-IN` Neural) or `Aditi` (`hi-IN` Standard) | Cache `.mp3` files in S3 keyed by `sha256(script)` to avoid repeat synthesis. |
| **Amazon S3** | 1 private bucket (CORS enabled, presigned URLs) | Stores cached Polly MP3s and bystander photos (< 50 MB). Clean up after judging. |
| **Amazon SNS + SES** | 1 SNS Topic + SES Sandbox (3–4 verified emails) | Demo email broadcasts only (no Indian `+91` SMS, which requires DLT KYC). |
| **AWS Amplify** | Connected to `main` (`frontend/` monorepo root) | Provides automatic `https://` hosting required for browser GPS and PWA. |

---

## 4. Local Development & AWS Hosting Workflow

* **No Console Copy-Pasting:** All backend code (Python Lambdas, Step Functions ASL, DynamoDB tables, API Gateways) and frontend code (Next.js) are written locally inside this repository.
* **Frontend Workflow (Saim):** Build and test the entire Next.js app locally on `http://localhost:3000` (`npm run dev`). Push to GitHub `main`—**AWS Amplify** automatically builds and publishes updates to your live `https://*.amplifyapp.com` URL.
* **Backend Workflow (Varun & Yash):** Deploy all AWS resources from the terminal using **AWS CLI + AWS SAM CLI** (`sam build && sam deploy`).
* **One-Time AWS Console Setup (~10 Minutes on Day 1):**
  1. Create a **\$1.00 AWS Budget** alert in Billing.
  2. Verify target region (`us-east-1` recommended for full Bedrock + Polly support) and confirm `Nova Micro` / `Nova Lite` model access.
  3. Verify 3–4 team email addresses in **Amazon SES** Sandbox.
  4. Link the GitHub repo's `frontend/` folder to **AWS Amplify** and place the generated Cognito/API/WebSocket endpoints into `frontend/.env.local` and Amplify environment variables.

---

## 5. Repository Structure & Team Ownership

Strict directory boundaries eliminate Git merge conflicts across all three teammates:

```text
frostpulse/
├── FROSTPULSE_PLAN.md                 # Authoritative system & API specification
├── .gitignore
├── contracts/
│   ├── types.ts                       # Shared TypeScript interfaces (locked Day 1)
│   └── schema-examples.json           # Reference JSON payloads for backend testing
├── infra/                             # VARUN & YASH
│   ├── template.yaml                  # Root SAM template
│   └── stacks/
│       ├── core-data.yaml             # 5 DynamoDB tables, S3 bucket, Cognito
│       ├── weather-ai.yaml            # EventBridge, Weather, Checkins, Bedrock/Polly (Varun)
│       └── sos-realtime.yaml          # HTTP API, WebSocket API, Step Functions, SOS (Yash)
├── backend/
│   ├── shared/                        # Shared ddb.py, cors.py, geo.py, auth.py
│   ├── scripts/seed.py                # Seeds 10 Delhi wards, 15 shelters, 20 members
│   ├── test-ui/index.html             # Standalone test harness for Varun/Yash API testing
│   └── lambdas/
│       ├── weather_shield/            # VARUN: weather poller, simulator, checkins, unhoused
│       ├── ai_triage_voice/           # VARUN: Bedrock triage JSON + Polly Kajal MP3 -> S3
│       ├── sos_dispatch/              # YASH: SOS, Step Functions tasks, nearest, assign/status
│       └── websocket_alerts/          # YASH: $connect/$disconnect, WS fanout, SNS/SES alerts
└── frontend/                          # SAIM ONLY (Next.js App Router + Tailwind + Leaflet)
    ├── src/lib/mockData.ts            # Mirrors Section 7 JSON contracts 1:1
    ├── src/lib/apiClient.ts           # Switches per-endpoint between mockData and live API
    ├── src/lib/wsClient.ts            # WebSocket listener + 4s polling fallback
    └── src/app/
        ├── page.tsx                   # Landing / Role Switcher entry
        ├── admin/page.tsx             # NGO & Municipal Command Center
        └── app/page.tsx               # Unified Citizen & On-Duty Volunteer Mobile PWA
```

**Collaboration Rules:**
* Branches: `feat/saim-*`, `feat/varun-*`, `feat/yash-*`. Merge cleanly to `main`.
* **Saim** exclusively owns `frontend/`. **Varun and Yash** never modify files in `frontend/`; any ad-hoc Citizen/Volunteer endpoint testing before `/app` is wired uses `backend/test-ui/index.html`.
* **Mock-to-Live Contract:** Saim develops against `frontend/src/lib/mockData.ts` using `NEXT_PUBLIC_USE_MOCK=true` and switches each endpoint to live API Gateway URLs in `apiClient.ts` as Varun and Yash ship them.

---

## 6. DynamoDB Database Schema (Total = 25 RCU / 25 WCU Provisioned)

| Table | Primary Key & GSI | Provisioned | Attributes |
| :--- | :--- | :--- | :--- |
| **`FrostPulse_Zones`** | `PK: zoneId` | `5 RCU / 5 WCU` | `name`, `wardCode`, `lat`, `lon`, `radiusM`, `polygonCoords`, `tempC`, `feelsLikeC`, `deltaT6h`, `visibilityM`, `fogWarning`, `riskLevel`, `isSimulated`, `tempHistory6h`, `updatedAt` |
| **`FrostPulse_Users`** | `PK: userId`<br>GSI: `role-index` (`role`)<br>TTL: `expiresAt` | `5 RCU / 5 WCU` | `role` (`admin\|member`), `adminTier` (`HQ\|WARD\|CAMP`), `scopeId`, `volunteerMode` (`bool`), `available` (`bool`), `onboardingComplete` (`bool`), `isJudgeDemo` (`bool`), `name`, `age`, `lang` (`hi\|en`), `email`, `phone`, `zoneId`, `lat`, `lon`, `skills`, `conditions` |
| **`FrostPulse_Shelters`** | `PK: shelterId` | `5 RCU / 5 WCU` | `zoneId`, `name`, `type` (`SHELTER\|CLINIC\|RELIEF_CAMP`), `managedByOrg`, `lat`, `lon`, `address`, `bedsTotal`, `bedsOpen`, `blanketsOpen`, `isOpen`, `hasMedicalAid` |
| **`FrostPulse_Incidents`** | `PK: incidentId`<br>GSI: `status-index` (`status`) | `5 RCU / 5 WCU` | `type` (`SOS\|UNHOUSED\|MED_CHECK`), `status` (`OPEN\|RINGING_500M\|ESCALATED_2KM\|DISPATCHED\|EN_ROUTE\|RESOLVED`), `reporterId`, `reporterName`, `zoneId`, `zoneName`, `lat`, `lon`, `notes`, `triage`, `audioUrl`, `photoUrl`, `stepFunction`, `assignedVolunteer`, `targetShelterId`, `targetShelterName`, `reliefItems`, `campStatus`, `hqBackupRequested`, `timeline`, `createdAt` |
| **`FrostPulse_Connections`** | `PK: connectionId`<br>TTL: `expiresAt` | `5 RCU / 5 WCU` | `userId`, `role`, `volunteerMode`, `lat`, `lon` |

---

## 7. Complete Backend API & WebSocket Specification

**Base URL:** `https://<http-api-id>.execute-api.<region>.amazonaws.com`  
**WebSocket URL:** `wss://<ws-api-id>.execute-api.<region>.amazonaws.com/prod`  
**Standard Headers:** `Content-Type: application/json`, `Authorization: Bearer <cognito-id-token>` (required on mutation/admin routes; `GET /health`, `GET /zones`, `GET /shelters` allow public read).  
**CORS:** HTTP API v2 and S3 bucket allow `http://localhost:3000` and `https://*.amplifyapp.com` (`GET, POST, PATCH, PUT, OPTIONS`).

### 7.0 Entry, Authentication & Onboarding (Owner: Yash)
See [docs/01_AUTH_AND_ENTRY_FLOW.md](./docs/01_AUTH_AND_ENTRY_FLOW.md) for the complete locked specification covering `POST /auth/signup`, `POST /auth/login`, `POST /auth/judge-login` (ephemeral concurrent-safe demo sessions), `POST /auth/refresh`, `GET /users/me`, `PUT /users/me/profile`, and `PATCH /users/me/duty`.

### 7.0B Admin Command Center, Hierarchy & Camp Handoff (Owners: Yash & Varun)
See [docs/02_ADMIN_COMMAND_CENTER.md](./docs/02_ADMIN_COMMAND_CENTER.md) for the scoped 3-tier Admin specification (`HQ` $\rightarrow$ `WARD` $\rightarrow$ `CAMP`), grayed-out city map jurisdiction rules, `GET /volunteers`, `PATCH /incidents/{id}/camp-status`, and `POST /incidents/{id}/request-backup`.

### 7.1 Health, Zones & Cold-Snap Simulator (Owner: Varun)

#### 1) `GET /health`
```json
{ "status": "ok", "region": "us-east-1", "timestamp": "2026-12-17T14:00:00Z" }
```

#### 2) `GET /zones`
Returns all 10 real Delhi/North-India cold-pocket zones with live/simulated telemetry and 6-hour history.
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
*Threshold Rules:* `CRITICAL` if `tempC <= 7` or `deltaT6h <= -10`; `WATCH` if `tempC <= 11` or `deltaT6h <= -6` or `visibilityM <= 250`; otherwise `NORMAL`. `fogWarning` is `visibilityM <= 200`.

#### 3) `POST /simulate/cold-snap`
Applies a weather override to a zone, triggers Bedrock + Polly check-ins for registered seniors in that zone, and broadcasts `ZONE_ALERT` and `CHECKIN_ALERT` over WebSocket.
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
      "englishScript": "Hello Ramesh ji, temperature in Jahangirpuri dropped 11 degrees. Please take your BP medication on time.",
      "audioUrl": "https://s3.../chk_901.mp3",
      "createdAt": "2026-12-17T14:05:00Z"
    }
  ]
}
```

#### 4) `POST /simulate/reset`
Clears simulated overrides, archives/clears demo test incidents, and restores baseline seeded shelter counts.
```json
{ "reset": true, "timestamp": "2026-12-17T14:20:00Z" }
```

### 7.2 Shelters & Relief Camps (Owner: Varun)

#### 5) `GET /shelters?lat=28.73&lon=77.16`
Returns shelters and 24x7 medical clinics; includes Haversine `distanceM` when `lat` & `lon` are supplied.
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

### 7.3 Senior Medication Check-Ins (Owner: Varun)

#### 6) `GET /checkins?zoneId=...` & `POST /checkins/{checkinId}/respond`
```json
// POST /checkins/{checkinId}/respond Request
{ "response": "NEED_RUNNER", "needType": "BP_MEDS_AND_BLANKET" } // or { "response": "OK" }

// Response (200 OK)
{
  "checkinId": "chk_901",
  "status": "NEED_RUNNER",
  "createdIncidentId": "inc_772"
}
```

### 7.4 Unhoused Bystander Pin-Drop (Owner: Varun)

#### 7) `POST /reports/unhoused`
Creates an `UNHOUSED` incident, runs Bedrock triage, optionally issues a presigned S3 `PUT` URL for photo upload, and returns the nearest open shelter.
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
  "incident": { "...Incident object with type: UNHOUSED..." },
  "photoUploadUrl": "https://s3.../presigned-put-url",
  "nearestShelter": { "...nearest Shelter with bedsOpen > 0..." }
}
```

### 7.5 SOS, Triage & Dispatch (Owner: Yash + Varun AI Helper)

#### 8) `POST /sos`
Unified SOS endpoint with 60-second per-user deduplication. Runs Bedrock clinical triage + Polly `Kajal` synthesis, writes DynamoDB, starts Step Functions `sos_escalation_sm`, and broadcasts `SOS_CREATED` + `VOICE_CALL_INCOMING`.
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

// Response (201 Created, or 200 OK if deduplicated within 60s)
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
      "rationale": "Sudden -11.4C drop + age 74 + chest tightness indicates acute winter cardiac risk.",
      "checklist": [
        "Keep patient warm indoors; avoid walking in dense fog",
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

#### 9) `GET /incidents?status=ACTIVE`
Returns active incidents (`OPEN`, `RINGING_500M`, `ESCALATED_2KM`, `DISPATCHED`, `EN_ROUTE`) or `?status=ALL`, sorted newest-first.
```json
{ "incidents": [ { "...Incident object..." } ] }
```

#### 10) `GET /incidents/{incidentId}/nearest`
Returns Haversine-ranked available volunteers (`volunteerMode = true`, `available = true`, `userId != reporterId`) within `2km` and nearest open shelters/clinics.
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
  "shelters": [ { "...nearest Shelter / Clinic objects..." } ]
}
```

#### 11) `PATCH /incidents/{incidentId}/assign`
```json
// Request
{ "volunteerId": "usr_aarav", "targetShelterId": "shl_clinic_02" }

// Response (200 OK)
{ "incident": { "...updated Incident with status: DISPATCHED..." } }
```

#### 12) `PATCH /incidents/{incidentId}/status`
```json
// Request
{ "status": "EN_ROUTE", "actorId": "usr_aarav", "note": "Picked up blanket kit, 2 mins away" }

// Response (200 OK)
{ "incident": { "...updated Incident..." } }
```
*Allowed statuses:* `DISPATCHED`, `EN_ROUTE`, `RESOLVED`, `DECLINED`.

### 7.6 Unified Member Duty & Location (Owner: Yash)

#### 13) `PATCH /users/me/duty`
```json
// Request
{ "userId": "usr_aarav", "volunteerMode": true, "available": true, "lat": 28.7310, "lon": 77.1658 }

// Response (200 OK)
{ "userId": "usr_aarav", "volunteerMode": true, "available": true }
```

### 7.7 WebSocket Protocol (Owner: Yash)
* **Connect:** `wss://<ws-api-id>.execute-api.<region>.amazonaws.com/prod?userId=usr_aarav&role=member`
* **Server -> Client Envelope:**
  ```json
  {
    "event": "VOICE_CALL_INCOMING",
    "payload": { "...Incident or Zone object..." },
    "timestamp": "2026-12-17T14:10:01Z"
  }
  ```
* **Event Types:** `ZONE_ALERT`, `CHECKIN_ALERT`, `SOS_CREATED`, `VOICE_CALL_INCOMING`, `ESCALATION_2KM`, `INCIDENT_UPDATED`.
* **Reliability:** Backend removes `410 GoneException` stale connections automatically; Frontend falls back to 4-second polling if WebSocket disconnects.

---

## 8. AWS Step Functions State Machine (`sos_escalation_sm`)

```text
[1. MatchVolunteers (0-500m & 500m-2km, exclude reporterId)]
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
    |           <status in (DISPATCHED, EN_ROUTE, RESOLVED)?>
    |             |-- YES --> [End: Assigned]
    |             +-- NO  --> [5. Escalate2KmBroadcast]
    |
    +-- NO  --> [5. Escalate2KmBroadcast (Immediate — 0 responder coverage gap)]
                       |
                       v
                [Set status=ESCALATED_2KM + WS ESCALATION_2KM + SNS/SES Email]
                       |
                       v
                    [End]
```

---

## 9. 4-Day Execution Roadmap (December 17–20)

### Day 1 — December 17 (Foundation, Contracts & Core Stack)
* **Together (Hour 1):** Set **\$1.00 AWS Budget**, confirm region (`us-east-1`), enable Bedrock (`Nova Micro` / `Nova Lite`) & verify SES test emails; lock `contracts/types.ts` & `contracts/schema-examples.json`.
* **Saim:** Scaffold Next.js App Router + Tailwind + Leaflet in `frontend/`, link GitHub `main` to **AWS Amplify**, build `mockData.ts`, `apiClient.ts`, `wsClient.ts`, Judge Quick-Switch Bar, and start the **Admin Command Center** UI.
* **Varun:** Deploy `core-data.yaml` (5 Provisioned DynamoDB tables, S3 with CORS) via SAM; write & run `seed.py` (10 Delhi wards, 15 shelters/clinics, 20 unified members); implement `GET /zones`, `GET /shelters`, and test Bedrock + Polly (`Kajal`) -> S3 MP3.
* **Yash:** Deploy Cognito User Pool (`admin` & `member` groups + 3 Judge Demo accounts), HTTP API v2 (CORS), WebSocket API (`$connect`, `$disconnect`), `POST /sos` (60s idempotency), `GET /incidents`, and `PATCH /users/me/duty`.

### Day 2 — December 18 (Complete UI + Live AWS Pipelines)
* **Saim:** Complete **Admin Command Center** (Leaflet dark mohalla heatmap, $\Delta T$ 6h sparklines, fog badges, pulsing SOS beacons, Step Functions escalation tracker, Uber-style nearest dispatch drawer, Cold-Snap Simulator panel) and build the **Unified Mobile PWA (`/app`)** (Red SOS with 3s cancel + Hindi audio, Responder Duty toggle, WhatsApp-style Incoming AI Call overlay, Shelters list, HI/EN toggle). Begin switching endpoints from mock to live as APIs go up.
* **Varun:** Deploy EventBridge (15-min) + Open-Meteo `weather_shield` Lambda; implement `POST /simulate/cold-snap`, `POST /simulate/reset`, `GET /checkins`, `POST /checkins/{id}/respond`, and expose live Bedrock structured triage + Polly S3 MP3 generator. Test via `backend/test-ui/index.html`.
* **Yash:** Implement Haversine `0–500m` / `500m–2km` matcher, `GET /incidents/{id}/nearest`, **AWS Step Functions (`sos_escalation_sm`)** wired to WebSocket `VOICE_CALL_INCOMING` + `Wait` + `ESCALATION_2KM` + SNS/SES Email, and `PATCH /incidents/{id}/assign` & `status`.

### Day 3 — December 19 (Full Live Integration & Polish)
* **Saim:** Wire live WebSockets (with 4s polling fallback), Unhoused Pin-Drop + S3 photo upload, Senior Check-In flow, Simulator controls, and Cognito Judge Switcher; test responsiveness and audio playback on a physical smartphone over HTTPS.
* **Varun:** Implement `POST /reports/unhoused`, verify deterministic Bedrock fallback if throttled, and verify `POST /simulate/reset` cleanly resets demo state.
* **Yash:** Harden Step Functions error handling, WebSocket `410 Gone` cleanup, Cognito JWT protection, and run full end-to-end API/WebSocket smoke tests with Saim.

### Day 4 — December 20 (Freeze, AWS Proof & Submission)
* **1:00 PM Code Freeze:** Full rehearsal across two laptops and a mobile phone on the live Amplify HTTPS URL.
* **Afternoon:** Capture AWS Console walkthrough recordings (green Step Functions graph, DynamoDB incident record, CloudWatch Bedrock/Polly logs, EventBridge rule) and record the **< 3-minute Demo Video**.
* **Evening:** Finalize `README.md` with architecture diagram and live Amplify URL, and submit before deadline.

---

## 10. 3-Minute Judge Demo Runbook

1. **Proactive Cold-Snap Shield (0:00–0:50):** Open the Command Center heatmap on Amplify (`https://...`), trigger the **Cold-Snap Simulator (`-11.4°C` + `90m` dense fog)** on Jahangirpuri -> show live $\Delta T$ sparkline turning `CRITICAL` and senior check-in firing with Hindi Polly audio.
2. **1-Tap SOS & In-App AI Voice Call (0:50–1:50):** Switch to Mobile PWA (Senior Citizen, Duty OFF) and press **Red SOS** -> show flashing beacon + Bedrock clinical severity `9/10` + checklist on Admin map -> hold up Volunteer phone (Duty ON) ringing with the **WhatsApp-style Incoming Call** playing the **Polly Hindi triage brief** -> show 8s Step Functions escalation to `2km` broadcast, then accept/assign nearest responder with fog warning.
3. **Unhoused Bystander Reporting (1:50–2:20):** Pin an unhoused person needing blankets -> show nearest open Rain Basera shelter recommendation and updated Admin map.
4. **Live AWS Architecture Proof (2:20–2:55):** Cut to AWS Console showing the green **AWS Step Functions** execution graph, live **DynamoDB** incident entry, **CloudWatch** Bedrock/Polly logs, and **AWS Amplify** URL.
