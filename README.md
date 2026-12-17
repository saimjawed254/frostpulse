# FrostPulse

**Hyperlocal AWS-Powered Cold-Wave Shield & Sub-Minute Emergency Rescue Platform**

FrostPulse protects vulnerable seniors and unhoused citizens during sudden winter temperature drops ($\Delta T \ge 10^\circ\text{C}$) and dense fog through three connected loops:
1. **Proactive Cold-Snap Shield:** Automated 15-minute Open-Meteo telemetry across Delhi zones/wards triggering senior wellness check-ins.
2. **Unified Peer-Rescue & Tiered SOS Escalation:** One interconnected mobile interface where anyone can trigger an emergency SOS or receive forceful incoming AI-triaged calls for neighbors near them (`Amazon Bedrock` + `Amazon Polly` + `AWS Step Functions`).
3. **Hierarchical Command Center:** Full-viewport 2D grayscale Delhi GIS map with dampened thermal heatmap, contiguous real Delhi Municipal Ward boundaries, zoomable corner telemetry cards, and strict `HQ -> WARD -> CAMP` authority separation.

## Quickstart (Frontend Prototype)
Set `NEXT_PUBLIC_USE_MOCK=true` and `NEXT_PUBLIC_ENABLE_JUDGE_DEMO=true` in `frontend/.env.local` to enable the mock Judge personas, then run:
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:3000` in multiple browser tabs to test `HQ`, `Ward Officer`, `Camp Desk`, and multiple unified mobile members simultaneously (synced in real time via `BroadcastChannel`).

## Live Authentication

See the [authentication setup and test guide](./backend/lambdas/auth/README.md) for local checks, frontend configuration, and AWS deployment steps.

## Weather Shield

See the [Weather Shield setup and test guide](./backend/lambdas/weather_shield/README.md) for the 15-minute weather poller, wellness check-ins, advisories, and the opt-in simulator.

## Architecture & API Specification
See [ARCHITECTURE.md](./ARCHITECTURE.md) for the complete system architecture, user/admin flows, DynamoDB schema, AWS Step Functions workflow, and full REST + WebSocket API contract.

## AI Triage & Voice

See the [communication brief setup and test guide](./backend/lambdas/ai_triage_voice/README.md) for Bedrock, Polly, private S3 audio, and future SOS integration.
