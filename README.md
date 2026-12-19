# FrostPulse

**Hyperlocal AWS-Powered Cold-Wave Shield & Sub-Minute Emergency Rescue Platform**

FrostPulse protects vulnerable seniors and unhoused citizens during sudden winter temperature drops ($\Delta T \ge 10^\circ\text{C}$) and dense fog through three connected loops:
1. **Proactive Cold-Snap Shield:** Automated 15-minute Open-Meteo telemetry across Patna coverage zones triggering senior wellness check-ins.
2. **Unified Peer-Rescue & Tiered SOS Escalation:** One interconnected mobile interface where anyone can trigger an emergency SOS or receive forceful incoming AI-triaged calls for neighbors near them (`Amazon Bedrock` + `Amazon Polly` + `AWS Step Functions`).
3. **Hierarchical Command Center:** Full-viewport 2D grayscale Patna coverage map with dampened thermal heatmap, illustrative coverage sectors, zoomable corner telemetry cards, and strict `HQ -> WARD -> CAMP` authority separation.

## Quickstart (Frontend Prototype)
Set `NEXT_PUBLIC_USE_MOCK=true` and `NEXT_PUBLIC_ENABLE_JUDGE_DEMO=true` in `frontend/.env.local` to enable the mock Judge personas, then run:
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:3000` in multiple browser tabs to test `HQ`, `Ward Officer`, `Camp Desk`, and multiple unified mobile members simultaneously (synced in real time via `BroadcastChannel`).

## Patna judge simulation

Open the frontend and choose **Launch all synced views** at the role portal, or visit `/sandbox`.
The citizen, responder, ward, and HQ or shelter panels share simulated data in the same browser.
Use the toolbar to trigger an SOS, a cold wave, or a missed senior check-in. Smart yield lets
the judge control open roles, with simulated responders filling in for absent roles. Scope switching,
the clock, shelter inventory, route progress, and text-to-speech work with simulated Patna locations.

The 10 operational anchors and 25 grid points are project coverage, not official municipal wards.
The project map uses the [Patna Municipal Corporation's published city reference](https://pmc.bihar.gov.in/introduction.aspx).
Sample shelters and simulated ETAs are illustrative. [OSRM](https://project-osrm.org/docs/v5.24.0/api/) receives demo coordinates for optional road geometry. The simulation draws a local fallback route when OSRM is unavailable. Real phone-to-phone alerts use the
authenticated live backend and secure frontend origin. If a stack already contains Delhi data,
review how its profiles, admin scopes, and facilities will be migrated before deploying this catalog.

## Live Authentication

See the [authentication setup and test guide](./backend/lambdas/auth/README.md) for local checks, frontend configuration, and AWS deployment steps.

## Weather Shield

See the [Weather Shield setup and test guide](./backend/lambdas/weather_shield/README.md) for the 15-minute weather poller, wellness check-ins, advisories, and the opt-in simulator.

## Architecture & API Specification
See [ARCHITECTURE.md](./ARCHITECTURE.md) for the complete system architecture, user/admin flows, DynamoDB schema, AWS Step Functions workflow, and full REST + WebSocket API contract.

## AI Triage & Voice

See the [communication brief setup and test guide](./backend/lambdas/ai_triage_voice/README.md) for Bedrock, Polly, private S3 audio, and future SOS integration.
