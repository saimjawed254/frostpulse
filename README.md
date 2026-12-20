# FrostPulse

**City-Wide Cold-Wave Emergency Network, Peer Rescue & Shelter Dispatch on AWS**

FrostPulse helps any city protect vulnerable residents, outdoor workers, and unhoused individuals during dangerous winter cold snaps and dense fog. It unifies four operational layers on one real-time serverless AWS backend:
- **Unified Resident & Responder App (`/app`)** for instant SOS alerts, wellness check-ins, unhoused outreach reporting, and peer-to-peer emergency response.
- **City HQ Command Center (`/admin`)** for city-wide thermal monitoring, responder orchestration, and backup escalations.
- **Ward Operations (`WARD`)** for neighborhood incident triage, pharmacy/blanket runner dispatch, and relief van routing.
- **Night Shelters, Relief Camps & Clinics (`CAMP`)** for live bed/blanket inventory, unhoused street outreach handoffs, and medical clinic transfers.

> *Designed for any municipality — ships with a complete **Patna** reference deployment (`10` coverage zones, `35` weather grid points, `34` shelters/clinics, and organic municipal GeoJSON boundaries) for live demonstration.*

---

## Core Capabilities

### 1. Proactive Cold-Snap Weather Shield & Senior Wellness Checks
- Polls hyperlocal **Open-Meteo** weather and visibility feeds every 15 minutes via **Amazon EventBridge**.
- Detects rapid multi-hour cooling and dense fog across neighborhood zones and automatically triggers bilingual **senior wellness check-ins** (`OK` / `NEED_RUNNER`), escalating unanswered checks to trusted contacts and ward teams.

### 2. Unified Resident & Responder SOS + Amazon Bedrock Voice Triage (`/app`)
- **Mobile-first Unified Resident & Responder PWA** with an elastic **Slide-to-SOS** trigger, post-SOS symptom updates, bystander unhoused reporting, and interactive shelter navigation.
- **Amazon Bedrock** (`amazon.nova-micro-v1:0`) scores emergency severity, recommends dispatch type (`MEDICAL_CLINIC`, `BLANKET_SHELTER_TRANSFER`, `PHARMACY_RUNNER`), and builds a responder checklist.
- **Amazon Polly** (`Kajal`) generates bilingual English/Hindi spoken triage briefs stored privately in **Amazon S3** (presigned playback URLs).
- **AWS Step Functions** coordinates timed radius escalation: rings verified responders nearby first, widens to extended range if unanswered, and sends **SNS/SES** alerts.

### 3. Hierarchical Command Center, Wards, Shelters & Relief Dispatch (`/admin`)
- Full-screen **MapLibre GL** tactical command map displaying municipal boundaries, thermal heatmap overlays, active SOS beacons, unhoused pins, relief vans, community responders, and shelters/clinics.
- Strict server-side **`HQ` → `WARD` → `CAMP`** access scoping:
  - **City HQ (`HQ`)**: Full municipal visibility, backup coordination, cold-snap simulator, and city-wide emergency broadcasts.
  - **Ward Officers (`WARD`)**: Assign local volunteers, relief van drivers, blankets, and medical kits within their ward boundary.
  - **Shelter & Relief Camps (`CAMP`)**: Manage live bed/blanket capacity and progress street-outreach transfers (`NOTIFIED → PREPARING → HANDED_OVER → ARRIVED`) with client-side animated **OSRM** / street-grid vehicle tracking.

---

## AWS Serverless Architecture & Frontend Stack

| Layer | Technologies & AWS Services |
| :--- | :--- |
| **Frontend** | **Next.js 15**, **React 19**, **TypeScript**, **Tailwind CSS v4**, **MapLibre GL 5**, **GSAP**, **Lenis**, WebGL shaders, GeoJSON |
| **Auth & Authority** | **Amazon Cognito** (User Pool, JWT verification, role claims `member` / `admin`, invite-code admin signup), strict `HQ` / `WARD` / `CAMP` jurisdiction enforcement |
| **Compute & APIs** | **8 AWS Lambda** functions (Python 3.12 via **AWS SAM**): `AuthFunction`, `WeatherPollerFunction`, `WeatherApiFunction`, `AiTriageVoiceFunction`, `SosDispatchFunction`, `SosEscalationTaskFunction`, `WebsocketAlertsFunction`, `HealthFunction` |
| **Real-Time & Alerts** | **Amazon API Gateway** (HTTP API v2 + WebSocket API), **Amazon SNS**, **Amazon SES** |
| **Data & Media** | **Amazon DynamoDB** (`FrostPulse_Zones`, `FrostPulse_Shelters`, `FrostPulse_Users`, `FrostPulse_Incidents`, `FrostPulse_Connections`), **Amazon S3** (private voice briefs & outreach photos) |
| **AI & Orchestration** | **Amazon Bedrock** (`Nova Micro`), **Amazon Polly** (`Kajal`), **AWS Step Functions**, **Amazon EventBridge** |
| **Cost Guardrails** | Free-Tier provisioned DynamoDB (`18 RCU / 17 WCU`), 7-day **CloudWatch Logs** retention, API rate throttling, `$0.90/mo` **AWS Budgets** alert, client-side route interpolation |

---

## Repository Structure

```text
├── frontend/                   # Next.js App Router UI (/, /app, /app/onboarding, /admin, /sandbox)
│   ├── public/geo/             # Municipal boundary, outside mask, zone & subzone GeoJSON (Patna reference city)
│   └── src/
│       ├── app/                # Landing experience, Mobile App (/app), Command Center (/admin), 2x2 Sandbox
│       ├── components/         # PatnaTacticalMap, UserLiveMap, SlideToSos, ThermalDropTree, portals
│       └── lib/                # apiClient, wsClient, simEngine, simRoutes, mockStore, mockData
├── backend/
│   ├── lambdas/                # auth, weather_shield, sos_dispatch, ai_triage_voice, websocket_alerts + unit tests
│   └── shared/                 # Geo math, WebSocket broadcaster, standardized JSON error/response helpers
├── infra/template.yaml         # Complete AWS SAM IaC template (Cognito, APIs, 8 Lambdas, DDB, S3, Step Functions, Budget)
├── scripts/
│   ├── deploy-aws.ps1          # Build, deploy SAM stack, trigger initial weather poll & write frontend/.env.local
│   ├── seed_live_dynamodb.py   # Seed reference responders, relief vans, high-risk seniors & baseline incidents (--reset)
│   └── verify-live-aws.ps1     # Smoke test deployed API Gateway, weather zones, shelters & auth boundary
├── ARCHITECTURE.md             # Full API contract, DynamoDB schema & escalation sequence diagrams
├── AWS_DEPLOY_GUIDE.md         # Live AWS & Amplify static deployment instructions
└── LIVE_SIMULATION_PLAN.md     # Synced 2x2 multi-role sandbox & time-paced simulation specification
```

---

## Quick Start

### Option A: Zero-AWS Local Simulation Sandbox
Test the full ecosystem locally (Resident SOS, Community Responder, Ward Officer dispatch, Shelter Camp desk, animated relief van routes, and time-paced emergencies synced across tabs via `BroadcastChannel`):

```bash
cd frontend
cp .env.example .env.local
# Ensure NEXT_PUBLIC_USE_MOCK=true and NEXT_PUBLIC_ENABLE_JUDGE_DEMO=true
npm install
npm run dev
```

Open `http://localhost:3000/sandbox` for the 2×2 synchronized view, or visit `/`, `/app`, and `/admin`.

### Option B: Live AWS Serverless Deployment (`us-east-1`)

1. **Deploy the AWS SAM backend** (`Cognito`, `HTTP + WebSocket APIs`, `DynamoDB`, `Bedrock`, `Polly`, `Step Functions`):
   ```powershell
   .\scripts\deploy-aws.ps1 `
     -StackName frostpulse-dev `
     -Region us-east-1 `
     -FrontendOrigin "http://localhost:3000" `
     -BillingAlertEmail "you@example.com" `
     -AdminInviteCode "<your-secret-invite-code>" `
     -EnableWeatherSimulator "true" `
     -WriteFrontendEnv
   ```
2. **Seed reference responders, relief drivers, seniors, and baseline incidents into DynamoDB**:
   ```powershell
   python scripts/seed_live_dynamodb.py --region us-east-1 --reset
   ```
3. **Verify live APIs and start the frontend**:
   ```powershell
   .\scripts\verify-live-aws.ps1
   cd frontend; npm install; npm run dev
   ```

Inside HQ Command (`/admin`), open **Simulate → Run Live Sequence** to trigger time-paced live AWS events (cold-snap plunge → unhoused outreach report → escalated SOS → city-wide broadcast) without continuous background loops.

---

## Verification & Testing

- **Backend unit tests** (`53` tests across all 5 Lambda modules):
  ```bash
  cd backend
  python -B -m unittest lambdas/auth/test_handler.py lambdas/sos_dispatch/test_sos.py lambdas/weather_shield/test_weather.py lambdas/ai_triage_voice/test_voice.py lambdas/websocket_alerts/test_ws.py
  ```
- **Frontend typecheck & build**:
  ```bash
  cd frontend
  npx tsc --noEmit
  npm run build
  ```
- **Infrastructure lint & SAM validation**:
  ```bash
  cfn-lint infra/template.yaml
  sam validate --lint --template infra/template.yaml
  ```

---

## Documentation
- **[ARCHITECTURE.md](./ARCHITECTURE.md)** — REST/WebSocket contract, Step Functions definition, and DynamoDB key schema.
- **[AWS_DEPLOY_GUIDE.md](./AWS_DEPLOY_GUIDE.md)** — Live AWS CLI + SAM + Amplify hosting setup with Free-Tier budget controls.
- **[LIVE_SIMULATION_PLAN.md](./LIVE_SIMULATION_PLAN.md)** — Multi-role simulation choreography and staggered timeline rules.
