# FrostPulse Live Multi-Role Simulation Ecosystem — Implementation Plan

**Yes, this is 100% possible — and most of the wiring is already in place.**  
Right now the codebase already has:
- Per-tab isolated auth tokens (`frostpulse_tab_id_token` / `sessionStorage` in [apiClient.ts](frontend/src/lib/apiClient.ts#L64-L65)) so multiple roles stay signed in side-by-side without overwriting each other.
- A shared client-side mock database (`localStorage` key `frostpulse_mock_db_v2`) and cross-tab event bus (`BroadcastChannel("frostpulse_mock_bus")` + `storage` fallback in [mockStore.ts](frontend/src/lib/mockStore.ts#L26-L114)).
- Realtime subscription + 3.5s fallback polling (`connectRealtime` in [wsClient.ts](frontend/src/lib/wsClient.ts#L7-L87)).

What is currently static is that **nothing ticks over time**: markers do not travel along roads, escalations only fire on manual clicks, and Section 05 in [HomePortalSection.tsx](frontend/src/components/home/HomePortalSection.tsx) only launches one role at a time rather than a choreographed multi-role live world.

---

## 1. Architecture Overview

```mermaid
flowchart LR
  subgraph Leader["Active Sim Leader Tab (1s Tick Lease)"]
    Clock["SimEngine Tick (1000ms)"] --> Weather["Thermal Plunge Drift"]
    Clock --> Scenarios["Auto-Scripted Triggers (T+3s Call, T+8s 2km Escalation)"]
    Clock --> Kinematics["Mover Kinematics (Vans / Responders along Polylines)"]
  end

  Leader -->|"writeDb() + broadcastMockEvent()"| Bus["BroadcastChannel: frostpulse_mock_bus + localStorage DB"]

  Bus --> Citizen["/app (Citizen: Ramesh)"]
  Bus --> Responder["/app (Responder: Aarav)"]
  Bus --> Ward["/admin (Ward N-04)"]
  Bus --> Camp["/admin (Shelter #01)"]
  Bus --> HQ["/admin (City HQ)"]
```

### Core Design Rules
1. **Single Leader Tick Election (Prevents Double-Speed Bugs):**  
   When 4–5 tabs (or `/sandbox` iframes) are open simultaneously, all tabs must NOT mutate `mockStore` concurrently. Use a `localStorage` lease (`frostpulse_sim_leader = { tabId, expiresAt }`) renewed every `1000ms`. Only the lease holder runs movement & escalation ticks, then broadcasts `ENTITY_TICK` / `INCIDENT_UPDATED` on `BroadcastChannel`.
2. **Presence-Aware Human-Priority Arbiter (Judge Actions Always Decide Outcome):**  
   Each open role view sends a lightweight `2s` presence heartbeat (`frostpulse_sim_presence` map of active roles: `citizen`, `volunteer`, `ward`, `camp`, `hq`):
   - **Multi-View / `2×2 /sandbox` Mode (Other human/judge panels are live):** Auto-bots **yield on decisions** so the judge's clicks steer every branch (`Decline` forces 2km escalation instead of bot auto-accept; manual Ward `Dispatch` picks which van/shelter moves; `Request HQ Backup` triggers HQ response; Camp decides arrival). Only **physical kinematics** (vehicles/responders rolling along streets once dispatched) and **background ambient events** run automatically.
   - **Single-Tab Mode (Missing counterparty role has no active heartbeat):** Lightweight fallback bots step in cleanly after natural reaction windows (`~3s` Ward acknowledgement for `UNHOUSED`, `~5s` neighbor responder pick-up on SOS unless judge cancels, `~3.5s` incoming call prompt when judge opens Responder alone) so single-tab exploration never hits a dead end. If the judge intervenes mid-wait (`End SOS`, `Decline`, `Escalate`, `Dispatch`), any pending bot timer for that incident is immediately cancelled.
3. **Zero Real-Device GPS Dependency:**  
   In `mock` / simulation mode, never call `navigator.geolocation` silently on load. All personas stay anchored strictly to their simulated NCT Delhi neighborhood coordinates (`zone_jahangirpuri` around `28.7295, 77.1642`, nearby street nodes for responders/vans) so testing works identically from Patna, Delhi, or any judge's laptop.
4. **Resilient Polyline Routing (No Broken External Dependency):**  
   Use a cached road-polyline helper (`getSimulatedRoute(from, to)`):
   - Try lightweight public OSRM walking/driving route (`https://router.project-osrm.org/route/v1/driving/...`) cached in `localStorage` by snapped coordinate key.
   - Always include an instant deterministic multi-waypoint street-grid fallback generator (L-turn / diagonal arterial waypoints in Delhi) so offline or rate-limited demos never fail to draw paths.

---

## 2. Data Model Additions (`frontend/src/types/frostpulse.ts` & `frontend/src/lib/mockStore.ts`)

Add live simulation tracking fields without breaking existing AWS Lambda contracts:

```ts
export interface ActiveRouteTrack {
  incidentId: string;
  actorId: string;               // responder or driver userId
  actorRole: "VOLUNTEER" | "RELIEF_DRIVER";
  leg: "TO_SHELTER" | "TO_VICTIM" | "TO_DROP_OFF";
  waypoints: [number, number][]; // [lon, lat][] along street polyline
  progress: number;              // 0.0 -> 1.0 covered ratio
  totalDistanceM: number;
  etaSeconds: number;
  startedAt: string;
}
```

### Store Extensions (`MockDatabase` in `mockStore.ts`)
- Add `activeRoutes: ActiveRouteTrack[]` and `simState: { running: boolean; speedMultiplier: 1 | 2; elapsedSec: number; scenarioPhase: string }`.
- Add helper functions:
  - `mockAdvanceSimulationTick(dtSec)` — advances every `ActiveRouteTrack.progress` (`progress += speedMps * dtSec / totalDistanceM`), updates `volunteer.lat/lon` dynamically along `waypoints`, auto-transitions status when waypoints complete (`DISPATCHED` -> `EN_ROUTE` at `progress > 0.08`, camp/arrived alerts at `progress >= 0.98`), and decrements `etaSeconds`.
  - `mockAcknowledgeUnhoused(incidentId, coordinatorId)` — logs `"Relief dispatched"` timeline event and emits `INCIDENT_UPDATED` so the Citizen reporter sees instant Ward confirmation.

---

## 3. Section 05 `"Launch All Synced Views"` & Multi-View Entry

Right now [HomePortalSection.tsx](frontend/src/components/home/HomePortalSection.tsx#L175-L205) lists 5 separate `Launch →` buttons.

### What to Build
1. **Add URL Auto-Login Parameter Support (`/app?demo=citizen`, `/app?demo=volunteer`, `/admin?demo=ward`, `/admin?demo=camp`, `/admin?demo=hq`):**
   - In `SessionGate.tsx` (or page entry when `DEMO_AUTH` is enabled): if `?demo=...` is present and matches a sandbox persona, auto-call `api.auth.judgeLogin(...)` for that tab's `sessionStorage` and boot directly into that workspace with simulation & presence heartbeats active.
2. **2×2 `/sandbox` Split-Screen Command Arena (`"Launch All Live Views →"`):**
   - Add a primary **"Launch All Live Views →"** action in Section 05 (`HomePortalSection.tsx`) routing straight to `/sandbox`.
   - **`/sandbox` Layout:** A full-viewport **2×2 synchronized interactive grid** of same-origin iframes topped by a sleek Scenario Toolbar (`Reset World`, `Trigger Cold Wave`, `Simulate Missed Check-In`, `Auto-Bots: Smart Yield / Always On`, `1x / 2x Speed`):
     - **Top-Left:** Citizen Mobile Frame (`/app?demo=citizen`)
     - **Top-Right:** Responder Mobile Frame (`/app?demo=volunteer`)
     - **Bottom-Left:** Ward N-04 Coordinator (`/admin?demo=ward`)
     - **Bottom-Right:** City HQ / Shelter Camp Switcher (`/admin?demo=hq` with quick toggle to `?demo=camp`)
   - Because all 4 iframes share the same origin, `BroadcastChannel("frostpulse_mock_bus")` synchronizes every click across all 4 panels in `< 150ms` with zero pop-up blockers, and every action the user takes in any quadrant immediately shapes the outcome in the other three.
3. **Individual Single-Tab Deep Links:** Keep each row's `Launch →` button opening `?demo=...` in single-tab mode so standalone exploration runs with presence-detected fallback bots active.

---

## 4. Role-by-Role Dynamic Simulation Choreography

### A. Neighbor Responder View (`/app?demo=volunteer`)
1. **Arrival Trigger (T + 3.5 seconds):**
   - If no active unanswered emergency call exists when a Responder opens `/app` in sim mode, `simEngine` automatically fires an authentic `VOICE_CALL_INCOMING` alert for an elderly citizen ~380m away in `zone_jahangirpuri` (with Web Speech triage + ringtone).
2. **Fixed Simulated Responder Location:**
   - Pin Responder Aarav at simulated coordinates (`[28.7324, 77.1610]`), shown with the responder badge + live 500m radius ring in [UserLiveMap.tsx](frontend/src/components/UserLiveMap.tsx).
3. **On `"Answer & Listen"` -> `"Accept"`:**
   - Computes/fetches street polyline from `[responder.lon, responder.lat]` -> `[incident.lon, incident.lat]` and writes `ActiveRouteTrack`.
   - **`UserLiveMap.tsx` Live Route Drawing:**
     - Renders **`fp-sim-route-covered`** (muted dashed line from start to current position) and **`fp-sim-route-remaining`** (glowing sky-emerald line from current position to seeker).
     - Auto-frames camera (`fitBounds`) smoothly around Responder + Seeker on accept, while keeping manual map pan/drag free afterward.
     - Animates Responder pin advancing along the polyline every tick (`~1.6 m/s` walking / `~7 m/s` e-scooter in sim), updating live HUD card (`"310m left · ~2 min ETA · 34% covered"`).
     - Upon arrival (`progress >= 0.98`), enables `"Route to Nearest Shelter"` or `"Mark Assisted & Resolved"`, updating all dashboards immediately.

---

### B. Citizen View (`/app?demo=citizen`)
1. **Sliding SOS -> Live Watch & Escalation:**
   - Swiping `SlideToSos` creates incident + starts a **live 500m -> 2km escalation countdown**:
     - If Responder view (another tab/iframe or automated sim bot when single-tab) accepts -> Citizen card flips to **"Aarav en route · 240m away (42% covered)"**, showing Aarav's animated marker approaching on `UserLiveMap.tsx` with the highlighted path!
     - If Citizen is testing solo (`no manual responder tab open` or after `T + 10s` with `"Auto-Bots"` on): an automated nearby neighbor bot answers, OR if declined/ignored at `T + 8s`, status escalates live to `ESCALATED_2KM` across notifications & map!
2. **Reporting Unhoused People (`Pin Spot` -> `UNHOUSED`):**
   - Immediately dispatches to Ward/HQ/Camp ONLY (never neighbor emergency feed).
   - **Ward Confirmation Loop:** Within `2.5s` (automated Ward bot if Ward tab isn't manually clicked first, or immediately when Ward coordinator clicks **Dispatch** in `/admin`):
     - Citizen receives live notification toast & drawer entry: `"Ward N-04 confirmed · Relief Van DL-1V-04 dispatched (2 blankets + shelter transfer)"` and can watch the van's route highlight progress on their map.

---

### C. Ward Coordinator View (`/admin?demo=ward`)
1. **Live Notification Stream & Incoming Queue:**
   - Receives `INCIDENT_CREATED` pings for both SOS calls and `UNHOUSED` spots inside `zone_jahangirpuri` (scoped strictly by existing `isInJurisdiction` rules).
2. **Releasing Drivers & Relief Teams with Highlighted Route Tracking:**
   - Clicking **Confirm & Dispatch** on a Van (`RELIEF_DRIVER`) or Volunteer creates a **two-stage `ActiveRouteTrack`**:
     - **Stage 1 (`TO_SHELTER` / pickup):** If shelter blankets are assigned, van travels `Van Base -> Camp #01` (or directly `Van -> Incident` with `targetShelterId` queued for drop-off).
     - **Stage 2 (`TO_VICTIM` -> `TO_DROP_OFF`):** Highlighted road polyline on [DelhiTacticalMap.tsx](frontend/src/components/DelhiTacticalMap.tsx) splits cleanly into:
       - **Covered Path (`fp-routes-covered`):** semi-transparent bright cyan/white solid trail showing distance already traveled.
       - **Remaining Path (`fp-routes-remaining`):** glowing animated dashed emerald/amber line showing path remaining to destination.
   - **Progress Telemetry in Warning Card & Services Log:** Shows live completion pill (`48% covered · 410m remaining · 2m ETA`) updating continuously as the low-poly van SVG moves smoothly across roads on the map.

---

### D. Night Shelter / Camp Desk View (`/admin?demo=camp`)
1. Receives live assignment notification (`targetShelterId`) the instant Ward or HQ routes a case to `shl_01`.
2. Watch incoming van/responder ETA shrink in the bottom-right Ops drawer (`Arriving in 1m 40s`).
3. Clicking `Start preparation` -> `Confirm handoff` -> `Confirm arrival` atomically decrements `bedsOpen` / `blanketsOpen` in `mockStore.ts` and syncs the updated bed counts straight to Citizen `"Shelters"` tiles (`"13 beds · 366m"`) and HQ overview.

---

### E. City HQ View (`/admin?demo=hq`)
1. **Cross-Ward Ambient Life:** Background patrol vans slowly cruise key arteries (`mockVolunteers` idle patrol ticks), keeping the city map alive even between emergencies.
2. **Live Weather Wave & Thermal Plunge:** Triggering a cold snap in HQ (or background microclimate oscillation every 20s in sim mode) updates `zones`, `tempHistory6h`, sub-zone quantile heatmap colors, and triggers live `ZONE_ALERT` notifications on Citizen HUD + temperature plunge bar (`-6.4°C`).
3. **Proactive Check-in Cascade:** Triggering `"Run Ward Check-In"` dispatches `CHECKIN_ALERT` voice prompt to Citizen view -> if `"Simulate No Answer"` or timeout hits `6s`, auto-escalates to `TRUSTED_CONTACT_NOTIFIED` -> `"Need Runner"` dispatches Ward runner live!
4. **Backup Request Handoff:** When Ward N-04 clicks `Request HQ Backup`, HQ receives an immediate pulsing escalation banner unlocking cross-ward responder dispatch (`usr_rohit` from adjacent ward) onto `DelhiTacticalMap.tsx`.

---

## 5. Step-by-Step Build Plan for Contributors

Split cleanly across 3 parallel workstreams:

| Track | Files to Create / Update | Key Deliverables |
|---|---|---|
| **1. Simulation Engine & Routing Core** | `frontend/src/types/frostpulse.ts`<br>`frontend/src/lib/simRoutes.ts` *(new)*<br>`frontend/src/lib/simEngine.ts` *(new)*<br>`frontend/src/lib/mockStore.ts` | • `ActiveRouteTrack` + `simState` + `presence` schema<br>• `getSimulatedRoute()` (OSRM + deterministic street fallback)<br>• Lease-locked 1s `SimEngine` (`advanceRoutes`, `T+3.5s` volunteer incoming call trigger, presence-aware bots, judge-priority cancellation)<br>• Export `mockAcknowledgeUnhoused` & route progress getters |
| **2. Live Map Path & Progress UI** | `frontend/src/components/DelhiTacticalMap.tsx`<br>`frontend/src/components/UserLiveMap.tsx`<br>`frontend/src/app/app/page.tsx`<br>`frontend/src/app/admin/page.tsx` | • Split GeoJSON route layers into `covered` vs `remaining` highlighted paths on both maps<br>• Smooth marker interpolation + `% covered` & live ETA badges in Responder HUD, Citizen SOS card, and Admin dispatch cards<br>• Ensure `UserLiveMap` draws Responder -> Seeker line on Call Accept & Shelter -> Driver -> Victim on Ward Dispatch |
| **3. Section 05 Launch All & Arena** | `frontend/src/components/home/HomePortalSection.tsx`<br>`frontend/src/app/sandbox/page.tsx` *(new)*<br>`frontend/src/components/SessionGate.tsx` | • Support `?demo=citizen\|volunteer\|ward\|camp\|hq` auto-login in `DEMO_AUTH` mode<br>• Add **"Launch All Live Views →"** button in Section 05 (`HomePortalSection.tsx`)<br>• Build 2×2 `/sandbox` split-screen command arena with Scenario Toolbar (`Reset Demo`, `Cold Wave`, `Sim Emergency`, `Auto-Bots`, `1x / 2x Speed`) |

---

## 6. Verification Checklist (Acceptance Criteria)
1. **Cross-Tab / 2×2 `/sandbox` Lockstep Sync:** Opening `/sandbox` (or multiple role tabs) reflects any click in `< 150ms` across all views via `BroadcastChannel`.
2. **Human-Priority Outcome Control:** In `/sandbox`, clicking `Decline` on Responder causes `2km` escalation rather than a bot auto-accepting; Ward dispatching a specific van steers that van along the map; Citizen clicking `End SOS` cancels pending timers cleanly.
3. **Responder Live Path Test:** Open Responder `/app?demo=volunteer` -> wait ~3.5s -> incoming call arrives -> tap `Accept` -> responder coordinates stay pinned in Delhi, live path renders from Responder -> Victim, marker moves smoothly along path, `% covered` increases to `100%`.
4. **Unhoused Ward Confirmation Test:** Citizen submits `Pin Spot` (`UNHOUSED`) -> does **not** ring Neighbor Responder -> arrives on Ward N-04 -> Ward dispatches Van -> Citizen receives `"Help is coming"` Ward confirmation + live van tracking; map draws highlighted Camp -> Incident route with covered/remaining split.
5. **Shelter Bed Sync Test:** Camp `#01` confirms arrival -> open bed count decrements identically across Citizen `Shelters` tile, Camp modal, and HQ map.
6. **Solo-User Resilience:** When testing only 1 view alone (e.g., Citizen without Ward tab open), lightweight fallback bots still respond so every single route feels alive end-to-end.
