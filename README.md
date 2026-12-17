# FrostPulse

**Hyperlocal AWS-Powered Cold-Wave Shield & Sub-Minute Emergency Rescue Platform**  
*Built for AWS Winter Hacks (December 17–20)*

---

## The Problem
City-wide weather forecasts miss localized cold pockets and sharp afternoon-to-night temperature drops ($\Delta T \ge 10^\circ\text{C}$) that trigger winter strokes, cardiac events, and severe blood-pressure spikes. Meanwhile, elderly residents living alone and unhoused citizens in dense winter fog lack a fast, low-friction way to find open night shelters (`Rain Baseras`) or summon immediate help nearby.

## What FrostPulse Does (One PWA, Three Connected Loops)
1. **Proactive Cold-Snap Shield:** Polls hyperlocal mohalla-level temperature, wind chill, and fog visibility every 15 minutes via EventBridge + Open-Meteo. When a sharp temperature plunge hits, Amazon Bedrock & Polly trigger Hindi/English senior medication check-ins and surface unanswered alerts on the Command Center map.
2. **1-Tap SOS & Tiered Radius Escalation:** A single SOS tap runs structured clinical triage via Amazon Bedrock (`Nova Micro/Lite`), synthesizes a Hindi/English voice brief with Amazon Polly (`Kajal`), and uses AWS Step Functions to ring volunteers within `0–500m` inside the PWA—automatically escalating to a `500m–2km` broadcast if unanswered.
3. **NGO & Municipal Command Center:** A dark-mode GIS dispatch dashboard showing ward temperature sparklines, dense fog route warnings, live shelter bed/blanket availability, bystander unhoused pin-drops, and nearest-responder 1-click dispatch.

## AWS Serverless Architecture
* **Frontend:** Next.js PWA + Tailwind CSS + Leaflet (CartoDB Dark Matter) on **AWS Amplify**
* **Auth:** **Amazon Cognito** (`admin` & unified `member` groups + Judge Quick-Switch presets)
* **APIs & Real-Time:** **Amazon API Gateway** (HTTP API v2 + WebSocket API)
* **Orchestration & Scheduling:** **AWS Step Functions** (Standard) + **Amazon EventBridge**
* **Compute:** **AWS Lambda** (Python 3.12, `arm64`, No-VPC)
* **AI & Speech:** **Amazon Bedrock** (`Nova Micro` / `Nova Lite`) + **Amazon Polly** (`Kajal`)
* **Data & Alerts:** **Amazon DynamoDB** (Provisioned $\le 25$ RCU/WCU), **Amazon S3**, **Amazon SNS + SES**

## Team
* **Saim** — Frontend, Command Center & Unified Mobile PWA (`frontend/`)
* **Varun** — Data Layer, Weather Shield, Bedrock AI & Polly Voice (`backend/lambdas/weather_shield`, `ai_triage_voice`)
* **Yash** — Cognito Auth, API Gateway, Step Functions & Geo-Dispatch (`backend/lambdas/sos_dispatch`, `websocket_alerts`)

## Documentation
See [FROSTPULSE_PLAN.md](./FROSTPULSE_PLAN.md) for the complete system specification, DynamoDB schema, locked 13-endpoint REST + WebSocket API contract, Step Functions state machine, and 4-day execution roadmap.
