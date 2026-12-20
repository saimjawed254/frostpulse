# FrostPulse

**Real-Time Cold-Wave Rescue, AI Voice Triage & Shelter Dispatch on AWS**

> **Live Web App:** **https://frostpulse.d22akj97jrbxia.amplifyapp.com**  
> **App Routes:** `/app` *(Unified Resident & Responder PWA)* · `/admin` *(HQ / Ward / Camp Command)* · `/sandbox` *(1×3 Synced Sandbox)*

Sudden evening cold plunges and dense winter fog trigger acute medical emergencies among older adults living alone and unhoused people—often long before ambulances can navigate low-visibility streets. **FrostPulse** turns nearby community members, ward coordinators, and night shelters into one coordinated response network in seconds.

Designed for any municipality, FrostPulse ships pre-loaded with **Patna** as its live demonstration city—featuring real municipal boundaries, 10 neighborhood weather zones, 35 observation grid points, 34 night shelters/relief camps/clinics, and 74 seeded responders and high-risk seniors.

---

## End-to-End Architecture & Rescue Loop

```mermaid
flowchart LR
    W["Open-Meteo + EventBridge (15 min)"] -->|"Cold plunge / dense fog"| CHK["Proactive Senior Check-In"]
    CHK -->|"No response / Need runner"| WARD["Ward & HQ Command (/admin)"]
    SOS["Slide-to-SOS or Unhoused Pin (/app)"] --> AI["Amazon Bedrock (Nova Micro) + Polly Kajal + S3"]
    AI -->|"Severity, checklist & EN/HI brief"| SF["AWS Step Functions Escalation"]
    SF -->|"0–500 m WebSocket ring"| RESP["Community Responders (/app)"]
    SF -->|"Unanswered -> 2 km + SNS/SES"| WARD
    WARD -->|"Assign van / reserve beds"| CAMP["Night Shelters & Clinics (CAMP)"]
    RESP -->|"Live route tracking"| SOS
```

### How Help Moves in Four Steps

| Stage | What Happens | Under the Hood on AWS |
| :--- | :--- | :--- |
| **1. Cold & Fog Detection** | Every 15 minutes, FrostPulse monitors neighborhood temperature drops and fog visibility. High-risk residents automatically receive a check-in (`Safe` or `Need Meds / Blanket`). | `EventBridge` → `WeatherPollerFunction` → `DynamoDB` + `WebSocket` push |
| **2. Emergency Triage** | A resident slides **Emergency SOS** (with optional post-SOS symptom updates) or a bystander drops an **Unhoused Outreach Pin** for blankets and shelter. | `SosDispatchFunction` → **Amazon Bedrock** (`nova-micro-v1:0`) + **Amazon Polly** (`Kajal`) → private **S3** audio URL |
| **3. Peer Escalation** | Available responders within **500 m** get a live incoming call card on `/app`, hear the bilingual spoken brief, and tap **Accept** to navigate immediately. | **AWS Step Functions** state machine (`500 m` → `2 km` radius expansion + **SNS / SES** alerts) |
| **4. Shelter & Relief Handoff** | Ward Officers and HQ dispatch relief vans and reserve open beds/blankets. Shelter desks progress `Preparing → Handed Over → Arrived` while maps animate vehicle progress. | Server-scoped **Cognito** `HQ` / `WARD` / `CAMP` APIs + client-side `OSRM` / street-grid animation |

---

## Portals & Authority Separation

Every role operates inside one shared state model with strict server-side Cognito JWT authorization:

| Role / Tier | Route | Operational Scope |
| :--- | :--- | :--- |
| **Resident & Responder** | `/app` | Unified mobile-first PWA: Slide-to-SOS, post-SOS symptom context, senior check-in responses, nearest shelter lookup, unhoused outreach pinning, and opt-in Responder Mode with turn-by-turn rescue routing. |
| **City HQ** | `/admin` (`HQ`) | Full municipal thermal & fog heatmap, priority emergency queue, cross-ward backup dispatch, city-wide advisories, and a **Time-Paced Live Scenario Runner** (`Cold Snap → Outreach Pin → Escalated SOS → Broadcast`). |
| **Ward Officer** | `/admin` (`WARD`) | Strictly scoped to a single ward: assigns local community responders, relief van drivers, blankets, and medical kits. |
| **Shelter / Relief Camp** | `/admin` (`CAMP`) | Strictly scoped to a facility: tracks bed/blanket capacity and progresses incoming unhoused handoffs (`NOTIFIED → PREPARING → HANDED_OVER → ARRIVED`). |

---

## Engineering Highlights & Under-$1/Month AWS Guardrails

Built to stay genuinely production-safe and Free-Tier compliant without cutting architectural corners:

- **Zero-VPC Serverless Footprint:** Cognito, API Gateway HTTP v2 & WebSocket, 8 ARM64 Python 3.12 Lambdas, Step Functions, EventBridge, S3, Bedrock, and Polly—zero NAT Gateways, zero idle EC2/RDS charges.
- **Free-Tier Provisioned Storage & Budgets:** All 5 DynamoDB tables + 2 GSIs run on **`18 RCU / 17 WCU`** (inside the `25/25` Always-Free allowance), 7-day CloudWatch log retention, HTTP (`10 req/s`) / WS (`5 req/s`) throttling, S3 7-day lifecycle expiry, and an **`$0.90/mo` AWS Budgets alert** (`$0.00` actual spend).
- **Zero-Write Vehicle Telemetry:** Live responder/driver routes interpolate client-side along street polylines (`simRoutes.ts`), consuming zero DynamoDB writes per movement tick.
- **Non-Destructive Idempotent Seeding:** `seed_live_dynamodb.py` uses DynamoDB conditional expressions (`attribute_not_exists(key) OR isSeedDemo = true`) so re-seeding never overwrites signed-up Cognito accounts.
- **Privacy & Security Isolation:** Unhoused outreach pins never leak to random peer responders (routed strictly to Admin/Shelter desks), presigned S3 URLs keep Polly voice audio private, and `API Gateway` enforces strict CORS allowlists.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js 15 (Static Export on **AWS Amplify Hosting**), React 19, TypeScript, Tailwind CSS v4, MapLibre GL 5, GSAP, Lenis, WebGL shaders, OpenStreetMap GeoJSON |
| **Backend & Auth** | AWS SAM, 8 Python 3.12 Lambdas, Amazon Cognito (JWT + admin invite code verification), HTTP API v2 & WebSocket API |
| **AI & Messaging** | Amazon Bedrock (`amazon.nova-micro-v1:0`), Amazon Polly (`Kajal`), AWS Step Functions, Amazon EventBridge, Amazon SNS & SES |
| **Data & Maps** | Amazon DynamoDB, Amazon S3, Open-Meteo hyperlocal weather grid, OSRM demo road geometry |

---

## Quick Start

### Option A: Test the Live Deployed App (Zero Setup)
The live frontend on AWS Amplify connects straight to the `us-east-1` AWS backend:
- **Landing & Live System:** https://frostpulse.d22akj97jrbxia.amplifyapp.com
- **Resident & Responder App:** https://frostpulse.d22akj97jrbxia.amplifyapp.com/app
- **Command Center (`HQ` / `WARD` / `CAMP`):** https://frostpulse.d22akj97jrbxia.amplifyapp.com/admin

### Option B: Run the 1×3 Synced Local Sandbox (No AWS Account Needed)
Test **City Command (`HQ` / `Ward` / `Shelter`)**, **Resident SOS**, and **Community Responder** side-by-side in one row with staggered live incidents and `BroadcastChannel` sync:

```bash
cd frontend
cp .env.example .env.local
# Keep NEXT_PUBLIC_USE_MOCK=true and NEXT_PUBLIC_ENABLE_JUDGE_DEMO=true
npm install
npm run dev
```

Open `http://localhost:3000/sandbox` for the 1×3 view, or open `/app` and `/admin` in separate tabs.

### Option C: Deploy Your Own AWS Stack (`us-east-1`)

```powershell
# 1. Build & deploy Cognito, APIs, 8 Lambdas, DynamoDB, Step Functions, S3 & Budget
.\scripts\deploy-aws.ps1 `
  -StackName frostpulse-dev `
  -Region us-east-1 `
  -FrontendOrigin "http://localhost:3000" `
  -BillingAlertEmail "you@example.com" `
  -AdminInviteCode "<your-secret-invite-code>" `
  -EnableWeatherSimulator "true" `
  -WriteFrontendEnv

# 2. Seed Patna responders, vans, high-risk seniors & baseline incidents
python scripts/seed_live_dynamodb.py --region us-east-1 --reset

# 3. Smoke-test live AWS endpoints and launch frontend
.\scripts\verify-live-aws.ps1
cd frontend; npm install; npm run dev
```

Inside HQ Command (`/admin`), open **Simulate → Run Live Sequence** to step through a 23-second time-paced live AWS sequence (cold plunge → outreach pin → Step Functions SOS → critical broadcast).

---

## Repository Structure

```text
├── frontend/                   # Next.js 15 App Router UI (/, /app, /app/onboarding, /admin, /sandbox)
│   ├── public/geo/             # Municipal boundary, outside mask, Voronoi zones & subzones GeoJSON
│   └── src/                    # Components, MapLibre tactical maps, simEngine, simRoutes, apiClient, wsClient
├── backend/
│   ├── lambdas/                # auth, weather_shield, sos_dispatch, ai_triage_voice, websocket_alerts + unit tests
│   └── shared/                 # Haversine/geo helpers, WebSocket emitter, JSON response builders
├── infra/template.yaml         # Complete AWS SAM IaC template with Free-Tier budget & log guardrails
├── scripts/                    # deploy-aws.ps1, seed_live_dynamodb.py, test_seed_live_dynamodb.py, verify-live-aws.ps1
├── ARCHITECTURE.md             # Full API contract, DynamoDB key schema & escalation sequence diagrams
├── AWS_DEPLOY_GUIDE.md         # Zero-domain AWS & Amplify static hosting instructions
└── LIVE_SIMULATION_PLAN.md     # Multi-role simulation choreography & staggered timeline spec
```

---

## Verification & Automated Tests

```bash
# 3 DynamoDB seed-safety tests + 53 backend Lambda unit tests
python -B -m unittest scripts/test_seed_live_dynamodb.py
cd backend
python -B -m unittest lambdas/auth/test_handler.py lambdas/sos_dispatch/test_sos.py lambdas/weather_shield/test_weather.py lambdas/ai_triage_voice/test_voice.py lambdas/websocket_alerts/test_ws.py

# Frontend TypeScript, ESLint & static export
cd ../frontend
npx tsc --noEmit
npm run lint
npm run build

# AWS CloudFormation & SAM lint
cfn-lint ../infra/template.yaml
sam validate --lint --template ../infra/template.yaml
```

---

## Further Documentation
- **[ARCHITECTURE.md](./ARCHITECTURE.md)** — REST/WebSocket endpoints, DynamoDB key schema, and Step Functions state machine
- **[AWS_DEPLOY_GUIDE.md](./AWS_DEPLOY_GUIDE.md)** — Zero-domain AWS & Amplify static deployment guide
- **[LIVE_SIMULATION_PLAN.md](./LIVE_SIMULATION_PLAN.md)** — Multi-role 2×2 sandbox choreography and staggered incident timeline
