# FrostPulse — System Architecture, User Flows & API Specification

> **Platform:** Hyperlocal AWS-powered winter cold-wave protection, proactive health check-in, and sub-minute peer-and-institutional emergency response platform.  
> **Interface Standard:** English-only Progressive Web App (`Next.js` on AWS Amplify) backed by a serverless, zero-VPC AWS architecture (`Lambda`, `Step Functions`, `API Gateway`, `DynamoDB`, `Bedrock`, `Polly`, `Cognito`, `S3`, `EventBridge`, `SNS/SES`).

---

## 1. Project Overview & Core Purpose

Sudden afternoon-to-night temperature drops ($\Delta T \ge 10^\circ\text{C}$), localized winter cold pockets, and dense fog (`visibility <= 200m`) drive acute surges in winter strokes, cardiac arrests, severe blood-pressure spikes, and hypothermia among elderly residents living alone and unhoused citizens.

FrostPulse connects **residents**, **community responders**, **relief camps/clinics**, **ward coordinators**, and **city headquarters** inside one synchronized platform across three operational loops:

1. **Proactive Cold-Snap Shield (Preventive):**
   * Polls Open-Meteo (`9–11 km` ECMWF/GFS grid normalized to 10 Patna Zones and 290 Municipal Wards) every 15 minutes via `EventBridge`.
   * Detects sharp temperature plunges ($\Delta T_{6h} \le -10^\circ\text{C}$), sub-`7°C` thresholds, and dense fog (`<= 200m`), triggering automated English voice/app check-ins for registered high-risk seniors.
2. **Unified Peer-Rescue & Tiered SOS Escalation (Reactive):**
   * Every mobile member operates on one unified interface—anyone can summon emergency help and anyone nearby can respond to a neighbor in trouble.
   * The SOS workflow can request an **Amazon Bedrock** communication brief with **Amazon Polly** voice synthesis. **AWS Step Functions** owns radius escalation (`0–500m` incoming call popup $\rightarrow$ `8s` demo / `30s` prod wait $\rightarrow$ wider `2km` community + NGO broadcast). The brief organizes reported topics for people reviewing the incident. It does not produce clinical assessments or determine dispatch.
3. **Hierarchical Command Center with Strict Subsidiarity (Oversight & Dispatch):**
   * Full-viewport 2D grayscale Patna GIS map overlaid with a dampened thermal heatmap, contiguous Patna project coverage sectors, relief drivers, volunteers, registered members, shelters, and flashing incident reticles.
   * Enforces strict non-overlapping command duties across **`HQ` $\rightarrow$ `WARD` $\rightarrow$ `CAMP`**.

---

## 2. Cloud-Native AWS Architecture

```text
+-----------------------------------------------------------------------------+
|                    FRONTEND: Next.js PWA (frontend/)                        |
|      Built against apiClient.ts adapter -> Deployed via AWS Amplify (HTTPS) |
|   [/] Entry & Auth   [/app/onboarding] Setup   [/app] Unified Member PWA    |
|   [/admin] Full-Map Command Center (4 Zoomable Scale Cards + Map Layers)    |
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
[Weather & Shield Stack]       [SOS & Dispatch Stack]     [Realtime & Alerts]
- EventBridge (15-min rule)    - POST /sos (60s idemp.)   - $connect / $disconnect
- Open-Meteo Batched Poller    - Step Functions (Std):    - DynamoDB Connections
- Cold-Snap Simulator            1. Haversine 0-500m      - WS Fanout + 410 Clean
- Check-Ins & Unhoused Pin       2. Wait (8s / 30s)       - Broadcast Advisories
- Bedrock (Nova Micro/Lite)      3. Choice: Assigned?     - SNS Topic + SES Email
- Polly -> S3 Presigned MP3      4. Escalate 2km
```

### Infrastructure & Cost Guardrails (\$1.00 Budget Safe)
* **AWS Lambda (`Python 3.12`, `arm64`, No VPC):** Never attach Lambdas to a custom VPC (avoids NAT Gateway charges); default Lambda networking reaches DynamoDB, S3, Bedrock, Polly, and Open-Meteo over HTTPS at zero VPC cost.
* **Amazon DynamoDB (Provisioned Mode):** Total across all tables stays $\le 25$ RCU / $25$ WCU (`Always Free` cap).
* **AWS Step Functions (Standard Workflow):** Uses `Wait` states (no polling loops) to stay inside the `4,000` monthly free state transitions.
* **Amazon Polly + S3 Caching:** Synthesized MP3 briefs are cached in private S3 using a SHA-256 hash of the script and voice settings. Authorized clients receive five-minute presigned URLs.
* **Amazon SNS / SES:** Used for verified email escalations and push fanout (no Indian `+91` SMS, avoiding TRAI DLT corporate registration blocks).

---

## 3. UI-to-Backend Decoupling Strategy (`apiClient.ts`)

All UI screens (`/`, `/app`, `/app/onboarding`, `/admin`) are **100% isolated from raw backend transport details**:
1. **Single Canonical Type Contract (`frontend/src/types/frostpulse.ts` & `contracts/types.ts`):** Every UI component consumes strict TypeScript interfaces (`UserProfile`, `Zone`, `Shelter`, `Incident`, `CheckIn`, `BroadcastAlert`, etc.).
2. **Per-Domain Adapter & Switchboard (`frontend/src/lib/apiClient.ts`):**
   * Exposes clean domain methods (`api.auth.*`, `api.zones.*`, `api.shelters.*`, `api.volunteers.*`, `api.members.*`, `api.incidents.*`, `api.checkins.*`, `api.reports.*`, `api.broadcasts.*`, `api.simulator.*`).
   * Each domain has an independent `LIVE_ENDPOINTS` flag. When connecting a real AWS endpoint, flip that single flag to `true`.
   * If a backend Lambda returns slightly renamed fields, normalize it in one line inside `apiClient.ts`—UI components never break or require edits.
3. **Cross-Tab Mock Engine (`frontend/src/lib/mockStore.ts` + `wsClient.ts`):**
   * Uses `sessionStorage` for per-tab user sessions and `localStorage` + `BroadcastChannel` for instant real-time synchronization across multiple open browser tabs until live API Gateway + WebSocket URLs are wired.

---

## 4. User & Admin Flows

### 4.1 Entry & Authentication (`/`)
* **Real Login / Sign-Up (`Cognito`):**
  * Required: `email`, `password` (and `name` on sign-up). Optional: `phone`.
  * Public sign-up creates a `member` account. Creating an `admin` account requires a valid `adminAccessCode` validated server-side.
  * Routing after auth:
    * `role === "admin"` $\rightarrow$ `/admin`
    * `role === "member" && !onboardingComplete` $\rightarrow$ `/app/onboarding`
    * `role === "member" && onboardingComplete` $\rightarrow$ `/app`
* **Judge Quick-Bypass:** An explicitly enabled frontend demo uses independent mock personas and synthetic data. The live API has no Judge login route. The original Cognito/DynamoDB Judge session design remains deferred.

### 4.2 New Member Onboarding (`/app/onboarding`)
* Shown once after first member sign-up (~15 seconds):
  * Selects residential Ward / GPS coordinates, optional Age, optional Health Conditions (`HYPERTENSION`, `HEART_DISEASE`, `ASTHMA_COPD`, `DIABETES`, `MOBILITY_IMPAIRED`, `LIVING_ALONE`), and joins the peer-rescue network (`PUT /users/me/profile`).

### 4.3 Unified Member App (`/app` — Single Interconnected Interface)
There is **no separate Citizen vs. Volunteer mode toggle**. Every member is part of one interconnected peer-safety network:
1. **Top Header & Broadcast Strip:**
   * **`Sync Location`:** Calls browser geolocation (`navigator.geolocation` with Patna fallback) and updates `PATCH /users/me/duty` so live coordinates stay fresh.
   * **Weather Telemetry & Broadcast Strip:** Shows live Ward temperature, $\Delta T$, fog visibility, and incoming 1–2 line advisories (`BROADCAST_ALERT` / `ZONE_ALERT` / `CHECKIN_ALERT`).
   * **`Settings` Modal (`⚙`):** Edit Name, Age, Phone, Health Conditions, **`Important Medical Instructions`**, **`Trusted Emergency Contacts`** (add/remove), and a toggle to pause incoming peer alerts when unavailable. The communication service sends only allowlisted report topics to Bedrock and reads a fixed-format brief through Polly.
2. **Proactive Check-In Banner:**
   * Appears when a cold-snap check-in is pending for the user's ward; supports voice playback and 1-tap **`I'm Safe`** or **`Need Meds / Blanket`** (which dispatches an incident to the Command Center).
3. **Emergency SOS:**
   * Defaults strictly to **`General Emergency`** (optional symptom chips—*Chest Tightness*, *Breathing Trouble*, *Accident / Fall*, *Severe Shivering*—remain unselected unless tapped).
   * 3-second cancel countdown $\rightarrow$ calls `POST /sos` $\rightarrow$ alerts responders near you $\rightarrow$ displays live rescue tracker.
4. **Live Neighborhood Map & Actions:**
   * Embedded 2D MapLibre map showing user location, nearby open Shelters/24x7 Clinics (`S` / `H+` clickable for Google Maps directions), and active nearby requests.
   * **`Unhoused Person in Need`:** Pin-drop modal (headcount, blanket/medical needs, notes, optional photo upload via S3 presigned `PUT`) returning the nearest open shelter match.
   * **`Active Unattended Requests & Recent Calls Near You`:** Lists nearby requests so any member can tap `Respond` directly.
5. **Forceful Top-Half Incoming Call Popup (Peer Rescue):**
   * Fires automatically when someone within `500m` (or escalated `2km`) triggers SOS. The responder can choose **`Answer & Listen`** for the communication brief before **`Accept & Help`** (`PATCH /incidents/{id}/assign`) or **`Decline`**. Incident guidance and dispatch decisions remain separate from the brief.
   * Accepted responses open the **Active Response Card** (`Map`, `On the Way`, `Resolved` + Camp Order pickup details).

### 4.4 Admin Command Center (`/admin` — Full-Viewport Map + Zoomable Cards)

#### Visual & Map Architecture
* **Full-Screen Grayscale Map + Dampened Heatmap:** Displays the entire Patna boundary (`patna_boundary.geojson`), grays out everything outside Patna (`patna_outside_mask.geojson`), divides the city seamlessly with **zero gaps** into **10 Zones** (`patna_zones.geojson`) and **illustrative project coverage sectors** (`patna_subzones.geojson`), and overlays a dampened thermal heatmap.
* **4 Corner Mini-Cards (`ZoomableCard`):** Rendered at full resolution and scaled down (`0.33x`) in the four corners so >75% of the center map stays open; clicking any card smoothly scales it up (`1x`) with identical internal content and animated event drop-in notifications:
  1. **Top-Left — Ward Thermal Drop Tree:** Curved Bezier tree-root sorted strictly from sharpest temperature drop (`-11.4°C`) at the top to mildest at the bottom.
  2. **Bottom-Left — Active & Recent Requests:** Full request queue + Bedrock triage + dispatch controls + timeline.
  3. **Top-Right — City Stats, Advisories & Simulator:** Live KPI counters + dot-matrix thermal curve + Advisory broadcaster + Cold-Snap Simulator (`HQ` only).
  4. **Bottom-Right — Camps & Drivers:** Camp relief orders + Relief Drivers & Volunteer roster.

#### Strict Non-Overlapping Authority Hierarchy (`HQ` $\rightarrow$ `WARD` $\rightarrow$ `CAMP`)
* **Jurisdiction Gray-Out:** Everything outside a `WARD` or `CAMP` admin's jurisdiction is always grayed out and non-clickable on the map and inside cards.
* **Non-Overlapping Duties (Subsidiarity):** Higher tiers can zoom in and **view everything** below them, **but cannot perform lower-tier duties in their place**:
  * **`HQ` Admin:** Views all of Patna; **issues City/Ward Advisories** (`POST /broadcasts/alert`); runs **Cold-Snap Simulator**; dispatches **only** cross-ward backups when `hqBackupRequested === true`. Cannot hijack normal Ward dispatches or Camp handoffs.
  * **`WARD` Coordinator (`zoneId`):** Assigns local volunteers/drivers & issues Camp Relief Orders inside their `zoneId`; triggers Ward Senior Check-Ins; issues Ward Advisories; requests **HQ Backup** (`POST /incidents/{id}/request-backup`). Cannot perform Camp supply handoffs.
  * **`CAMP` Desk (`facilityId`):** Exclusively confirms physical supply preparation & handoff (`PREPARING` $\rightarrow$ `HANDED_OVER` $\rightarrow$ `ARRIVED` via `PATCH /incidents/{id}/camp-status`).

---

## 5. DynamoDB Schema (Provisioned: Total = 25 RCU / 25 WCU)

| Table | Keys & Indexes | Capacity | Key Attributes |
| :--- | :--- | :--- | :--- |
| **`FrostPulse_Zones`** | `PK: zoneId` | `5 RCU / 5 WCU` | `name`, `wardCode`, `lat`, `lon`, `tempC`, `feelsLikeC`, `deltaT6h`, `visibilityM`, `fogWarning`, `riskLevel`, `isSimulated`, `tempHistory6h`, `updatedAt` |
| **`FrostPulse_Users`** | `PK: userId`<br>GSI: `role-index` (`role`)<br>TTL: `expiresAt` | `5 RCU / 5 WCU` | `email`, `phone`, `name`, `role` (`admin\|member`), `adminTier` (`HQ\|WARD\|CAMP`), `scopeId`, `volunteerMode`, `available`, `onboardingComplete`, `isJudgeDemo`, `lang`, `zoneId`, `lat`, `lon`, `age`, `conditions`, `medicalInstructions`, `trustedContacts`, `skills` |
| **`FrostPulse_Shelters`** | `PK: shelterId` | `5 RCU / 5 WCU` | `zoneId`, `name`, `type` (`SHELTER\|CLINIC\|RELIEF_CAMP`), `managedByOrg`, `lat`, `lon`, `address`, `bedsTotal`, `bedsOpen`, `blanketsOpen`, `isOpen`, `hasMedicalAid` |
| **`FrostPulse_Incidents`** | `PK: incidentId`<br>GSI: `status-index` (`status`) | `5 RCU / 5 WCU` | `type` (`SOS\|UNHOUSED\|MED_CHECK`), `status`, `reporterId`, `reporterName`, `zoneId`, `zoneName`, `lat`, `lon`, `notes`, `triage`, `audioUrl`, `photoUrl`, `stepFunction`, `assignedVolunteer`, `targetShelterId`, `targetShelterName`, `reliefItems`, `campStatus`, `hqBackupRequested`, `timeline`, `createdAt` |
| **`FrostPulse_Connections`** | `PK: connectionId`<br>TTL: `expiresAt` | `5 RCU / 5 WCU` | `userId`, `role`, `adminTier`, `scopeId`, `lat`, `lon` |

Weather Shield stores the ten zone observations and the supplemental map grid in `FrostPulse_Zones`. The grid item uses `zoneId = WEATHER#GRID#PATNA`. A simulator overlay lives alongside a zone's real observation and reset removes the overlay. Check-ins and advisories use `INCIDENT#chk_...` and `BROADCAST#brd_...` keys in `FrostPulse_Incidents` with the `weatherExpiresAt` TTL attribute. Only dispatchable incidents populate the `status-index`, including the `MED_CHECK` records created on runner requests.

---

## 6. Complete Backend API Contract (Derived from Working Prototype)

**HTTP Base URL:** `https://<http-api-id>.execute-api.<region>.amazonaws.com`  
**WebSocket URL:** `wss://<ws-api-id>.execute-api.<region>.amazonaws.com/prod`  
**Protected Routes Header:** `Authorization: Bearer <cognito-id-token>`

### 6.1 Authentication & User Profile

| Method & Path | Auth | Request Body | Response (`200` / `201`) |
| :--- | :--- | :--- | :--- |
| `POST /auth/signup` | Public | `{ name, email, phone?, password, accountType: "member"\|"admin", adminAccessCode? }` | `201 { email, verificationRequired: true }` |
| `POST /auth/login` | Public | `{ email, password }` | `{ tokens, user: UserProfile, nextRoute }` |
| `POST /auth/verify` | Public | `{ email, code }` | `{ verified: true }` |
| `POST /auth/resend-verification` | Public | `{ email }` | `{ sent: true }` |
| `POST /auth/refresh` | Public | `{ refreshToken, userId }` | `{ idToken, accessToken, expiresIn }` |
| `POST /auth/logout` | Refresh token | `{ refreshToken }` | `{ signedOut: true }` |
| `GET /users/me` | JWT | — | `{ user: UserProfile, nextRoute }` |
| `PUT /users/me/profile` | Member JWT | `{ name?, phone?, age?, zoneId?, lat?, lon?, conditions?, medicalInstructions?, trustedContacts?, available?, volunteerMode?, lang? }` | `{ user: UserProfile, nextRoute: "/app" }` |
| `PATCH /users/me/duty` | Member JWT | `{ volunteerMode, available, lat, lon }` | `{ ...updated UserProfile fields }` |

### 6.2 Zones, Weather, Check-Ins & Simulator

| Method & Path | Auth | Request Body / Query | Response (`200`) |
| :--- | :--- | :--- | :--- |
| `GET /health` | Public | — | `{ status: "ok", region, timestamp }` |
| `GET /zones` | Public | — | `{ zones: Zone[], gridPoints?, source? }` |
| `GET /checkins` | JWT | `?zoneId=...` | `{ checkins: CheckIn[] }` |
| `POST /checkins/trigger` | JWT (`HQ`/`WARD`) | `{ zoneId }` | `{ triggeredCount, checkins: CheckIn[] }` |
| `POST /checkins/{id}/respond` | JWT | `{ response: "OK"\|"NEED_RUNNER", needType? }` | `{ checkinId, status, createdIncidentId? }` |
| `POST /simulate/cold-snap` | JWT (`HQ`) | `{ zoneId, tempDropC, newTempC, visibilityM, triggerSeniorCheckins }` | `{ zone: Zone, triggeredCheckins: CheckIn[] }` |
| `POST /simulate/reset` | JWT (`HQ`) | — | `{ reset: true, timestamp }` |

The Weather Shield implementation publishes in-app alerts through `GET /broadcasts` and `GET /checkins`. WebSocket notification fanout belongs to the realtime module. See the [Weather Shield guide](./backend/lambdas/weather_shield/README.md) for thresholds, schedule, deployment prerequisites, and smoke tests.

### 6.3 Shelters, Volunteers, Members & Unhoused Reports

| Method & Path | Auth | Request Body / Query | Response (`200` / `201`) |
| :--- | :--- | :--- | :--- |
| `GET /shelters` | Public | `?lat=&lon=` (optional) | `{ shelters: Shelter[] }` (sorted with `distanceM` when coords passed) |
| `GET /volunteers` | JWT (`admin`) | `?zoneId=` (optional) | `{ volunteers: MapVolunteer[] }` |
| `GET /members` | JWT (`admin`) | `?zoneId=` (optional) | `{ members: MapMemberPin[] }` |
| `POST /reports/unhoused` | JWT | `{ reporterId, reporterName, lat, lon, peopleCount, needsBlanket, needsMedical, notes, hasPhoto? }` | `{ incident: Incident, nearestShelter: Shelter, photoUploadUrl? }` |

### 6.4 SOS, Step Functions Escalation, Dispatch & Advisories

| Method & Path | Auth | Request Body / Query | Response (`200` / `201`) |
| :--- | :--- | :--- | :--- |
| `POST /sos` | JWT | `{ userId, reporterName?, lat, lon, lang: "en", symptomNotes, demoFastMode? }` | `{ deduplicated: boolean, incident: Incident }` |
| `GET /incidents` | JWT | `?status=ACTIVE\|ALL` | `{ incidents: Incident[] }` |
| `GET /incidents/{id}/nearest` | JWT (`admin`) | — | `{ volunteers: NearestVolunteer[], shelters: Shelter[] }` |
| `PATCH /incidents/{id}/assign` | JWT | `{ volunteerId, targetShelterId?, reliefItems? }` *(Allows volunteer self-accept, `WARD` inside own zone, or `HQ` if `hqBackupRequested`)* | `{ incident: Incident }` |
| `PATCH /incidents/{id}/details` | JWT (SOS reporter) | `{ symptomNotes }` | `{ incident: Incident }` |
| `PATCH /incidents/{id}/status` | JWT | `{ status: "EN_ROUTE"\|"RESOLVED"\|"DECLINED", actorId, note? }` | `{ incident: Incident }` |
| `PATCH /incidents/{id}/camp-status` | JWT (`CAMP`) | `{ campStatus: "PREPARING"\|"HANDED_OVER"\|"ARRIVED", note? }` | `{ incident: Incident }` |
| `POST /incidents/{id}/request-backup` | JWT (`WARD`/`CAMP`) | `{ reason }` | `{ incident: Incident }` (`hqBackupRequested: true`) |
| `GET /broadcasts` | JWT | — | `{ broadcasts: BroadcastAlert[] }` |
| `POST /broadcasts/alert` | JWT (`HQ`/`WARD`) | `{ senderTier, zoneId: string\|null, message, severity }` | `{ alert: BroadcastAlert }` |

### 6.5 Communication briefs and voice

Both endpoints return `{ text, language, topics, source, audioUrl, expiresIn }`. The optional `lang` request field accepts `en` (default) or `hi`. The UI uses English.

| Method & Path | Auth |
| :--- | :--- |
| `POST /incidents/{id}/brief` | Cognito JWT. Incident reporter, assigned volunteer, HQ, in-scope WARD, or the assigned CAMP. |
| `POST /checkins/{id}/voice` | Cognito JWT. Owner of the pending, unexpired check-in. |

The [AI Triage & Voice guide](./backend/lambdas/ai_triage_voice/README.md) covers the direct Lambda invocation for SOS workflows, fallback behavior, and how to verify the AWS integrations.

### 6.6 WebSocket Events (`WSS /prod?userId=...&role=...`)

Every server push uses the envelope `{ "event": "<WsEventType>", "payload": <object>, "timestamp": "<ISO8601>" }`:
* `ZONE_ALERT` (`Zone`) — triggered by Open-Meteo poller or Cold-Snap Simulator.
* `CHECKIN_ALERT` (`CheckIn`) — sent to target zone members.
* `SOS_CREATED` (`Incident`) — pushes flashing beacon to Admin map & member nearby list.
* `VOICE_CALL_INCOMING` (`Incident`) — triggers forceful top-half incoming AI call popup on nearby `available` members (`0–500m`, excluding `reporterId`).
* `ESCALATION_2KM` (`Incident`) — fired by Step Functions when `Wait` expires unanswered (or immediately if 0 responders in `500m`).
* `CAMP_TASK_ASSIGNED` (`Incident`) — notifies the assigned `CAMP` desk (`targetShelterId`).
* `BROADCAST_ALERT` (`BroadcastAlert`) — pushes HQ/Ward advisory to `/app` top broadcast strip.
* `INCIDENT_UPDATED` (`Incident`) — syncs assignment, `EN_ROUTE`/`RESOLVED`, camp handoff, and backup flags across all tabs/clients.

---

## 7. AWS Step Functions State Machine (`sos_escalation_sm`)

```text
[1. MatchResponders (0-500m & 500m-2km, excluding reporterId)]
        |
        v
  <0-500m available count > 0?>
    |-- YES --> [2. Push VOICE_CALL_INCOMING (Polly MP3 + Bedrock brief)]
    |                  |
    |                  v
    |           [3. Wait (demoFastMode ? 8s : 30s)]
    |                  |
    |                  v
    |           [4. Read Incident Status from DynamoDB]
    |                  |
    |           <status in (DISPATCHED, EN_ROUTE, RESOLVED)?>
    |             |-- YES --> [End: Assigned]
    |             +-- NO  --> [5. Escalate2KmBroadcast]
    |
    +-- NO  --> [5. Escalate2KmBroadcast (Immediate)]
                       |
                       v
                [Set status = ESCALATED_2KM -> WS ESCALATION_2KM + SNS/SES Email]
                       |
                       v
                    [End]
```

---

## 8. Repository Layout & Backend Integration Checklist

```text
frostpulse/
├── ARCHITECTURE.md                  # Single authoritative specification
├── README.md                        # Repository landing page
├── contracts/
│   ├── types.ts                     # Canonical TypeScript interfaces
│   └── schema-examples.json         # Reference payloads for endpoint verification
├── infra/                           # AWS SAM root + nested stacks
├── backend/
│   ├── shared/                      # geo.py, responses.py
│   ├── test-ui/index.html           # Standalone curl/fetch test harness
│   └── lambdas/                     # weather_shield, ai_triage_voice, sos_dispatch, websocket_alerts
└── frontend/                        # Next.js PWA (live mock prototype + apiClient adapter)
    ├── public/geo/                  # Real Patna boundary, outside mask, 10 zones, 290 wards
    └── src/
        ├── types/frostpulse.ts      # Mirrors contracts/types.ts
        ├── lib/apiClient.ts         # Single adapter & LIVE_ENDPOINTS switchboard
        ├── lib/mockStore.ts         # Cross-tab mock engine (replaced endpoint-by-endpoint)
        ├── lib/wsClient.ts          # WebSocket + BroadcastChannel + 3.5s polling fallback
        └── app/                     # /, /app, /app/onboarding, /admin
```

### Connecting Backend to Frontend Without Disruption
1. Deploy Cognito, DynamoDB (5 tables at `5 RCU / 5 WCU`), S3, HTTP API v2, and WebSocket API via `infra/template.yaml` (`sam build && sam deploy`).
2. Populate `frontend/.env.local` (and AWS Amplify env vars) with `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`, and `NEXT_PUBLIC_USE_MOCK=false`.
3. Flip entries in `LIVE_ENDPOINTS` inside `frontend/src/lib/apiClient.ts` from `false` to `true` as each Lambda endpoint passes `GET`/`POST` contract verification—leaving remaining endpoints running smoothly on mock data until ready.
