# FrostPulse — Module 02: Admin Command Center, Hierarchy & Dispatch Specification

> **Scope:** `/admin` Command Center across 3 scoped tiers (**HQ** $\rightarrow$ **Ward** $\rightarrow$ **Camp/Shelter Desk**), interactive jurisdiction map behavior, camp handoff workflow, and Cold-Snap Simulator.  
> **Owners:** **Saim** (Command Center UI, Map Jurisdiction Layer & Mock Client) · **Yash** (Incident, Nearest-Responder, Assign, Backup & Camp-Status APIs) · **Varun** (Zones/Open-Meteo, Shelters, Check-Ins & Simulator APIs)  
> **Status:** **Living Spec v1.0** (Will be updated as `/admin` UI evolves)

---

## 1. Three-Tier Admin Hierarchy & Jurisdiction Rules

Every `admin` user in `Cognito` (`group: "admin"`) carries two scope fields on their `FrostPulse_Users` profile:
* `adminTier`: `"HQ"` | `"WARD"` | `"CAMP"`
* `scopeId`: `null` (`HQ`) · `"zone_jahangirpuri"` (`WARD`) · `"shl_01"` (`CAMP`)

*(Note: Shelter/Camp capacities `bedsTotal`, `bedsOpen`, and `blanketsOpen` are static seeded values—no live inventory CRUD is required for MVP.)*

### Jurisdiction Map Behavior (City-Wide Awareness, Scoped Control)
All three Admin tiers render the **same full-city interactive map** (zoom in/out, pan across Delhi):
* **Inside Jurisdiction:** Full color, crisp contrast, hover tooltips, clickable pins/polygons, and active dispatch/action buttons.
* **Outside Jurisdiction (`WARD` or `CAMP` users):** All wards, shelters, volunteers, and incidents outside their jurisdiction remain **visible on the map for situational awareness**, but are rendered **grayed-out / dimmed** (`opacity: 0.32`, grayscale filter, `pointer-events: none`)—**cannot be hovered, clicked, or dispatched**.
* **HQ Preview Switcher:** An `HQ` admin can switch their live viewport between `City HQ (All)` $\rightarrow$ `Ward View (zoneId)` $\rightarrow$ `Camp Desk View (facilityId)` to inspect or demonstrate any tier without logging out.

```ts
// Shared frontend jurisdiction helper
export function isInJurisdiction(
  target: { zoneId?: string; shelterId?: string; targetShelterId?: string },
  admin: UserProfile
): boolean {
  if (admin.adminTier === "HQ") return true;
  if (admin.adminTier === "WARD") return target.zoneId === admin.scopeId;
  if (admin.adminTier === "CAMP") {
    return (
      target.shelterId === admin.scopeId ||
      target.targetShelterId === admin.scopeId
    );
  }
  return false;
}
```

---

## 2. Capability Matrix by Admin Tier (Strict Subsidiarity)

Higher levels can zoom in and **view everything** happening at lower levels, **but cannot perform lower-level duties in their place** (they observe, issue city/ward advisories, and step in only when cross-ward backup is requested):

| Capability | `HQ` Admin (`scopeId: null`) | `WARD` Coordinator (`scopeId: zoneId`) | `CAMP` Desk (`scopeId: shelterId`) |
| :--- | :--- | :--- | :--- |
| **View City Map & Live Activity** | Full city visible & zoomable | Outside `zoneId` grayed & unclickable | Outside `facilityId` grayed & unclickable |
| **Assign Volunteers & Relief Drivers** | **Cross-ward backup only** (when `hqBackupRequested == true`); otherwise Read-Only oversight | **Yes** — assigns volunteers & drivers inside their `zoneId` | View-only inbound volunteer ETA |
| **Issue Camp Relief Orders** | Only on `hqBackupRequested` backup dispatches | **Yes** — shelters/camps inside their `zoneId` | Receives orders (`targetShelterId == scopeId`) |
| **Confirm Camp Preparation / Handoff** | View-only status (`campStatus`) | View-only status (`campStatus`) | **Yes (Exclusive)** — `PREPARING` $\rightarrow$ `HANDED_OVER` / `ARRIVED` |
| **Issue Advisories / Warnings** | **Yes** — City-wide or Ward-targeted (`POST /broadcasts/alert`) | **Yes** — Ward-targeted warnings | No |
| **Request HQ Cross-Ward Backup** | Receives & resolves backup requests | **Yes** — unlocks HQ cross-ward dispatch | **Yes** — escalates gate overload |
| **Trigger Senior Check-Ins** | Any ward | Only their `zoneId` | No |
| **Cold-Snap & SOS Simulator** | **Yes** (Trigger + Reset) | No | No |

---

## 3. Camp Relief & Transfer Handoff Lifecycle

When HQ or a Ward Coordinator assigns an incident with a `targetShelterId` (e.g., *"2 Blankets from Rain Basera #14"* or *"Transfer senior to Babu Jagjivan Ram 24x7 Clinic"*):

```text
HQ / Ward Assigns Incident + targetShelterId + reliefItems
       |
       +---> WebSocket [INCIDENT_UPDATED] -----> Volunteer App (/app)
       |
       +---> WebSocket [CAMP_TASK_ASSIGNED] ---> Camp Desk (/admin scoped to facilityId)
                                                        |
                                            Camp Staff clicks status:
                                            [PREPARING] -> [HANDED_OVER / ARRIVED]
                                                        |
                                            PATCH /incidents/{id}/camp-status
                                                        |
                                            WebSocket [INCIDENT_UPDATED] -> HQ Map + Volunteer
```

---

## 4. Updated `UserProfile` & `Incident` Extensions for Admin Hierarchy

### `UserProfile` Admin Fields
```ts
export type AdminTier = "HQ" | "WARD" | "CAMP";

// Added to UserProfile when role === "admin":
adminTier?: AdminTier; // "HQ" | "WARD" | "CAMP"
scopeId?: string | null; // null for HQ, zoneId for WARD, shelterId for CAMP
```

### `Incident` Admin & Camp Fields
```ts
export type CampStatus = "NONE" | "NOTIFIED" | "PREPARING" | "HANDED_OVER" | "ARRIVED";

// Included on every Incident object:
targetShelterId?: string | null;
targetShelterName?: string | null;
reliefItems?: string[];        // e.g. ["2 Thermal Blankets", "BP Med Kit"]
campStatus: CampStatus;        // default "NONE"
hqBackupRequested: boolean;    // true when Ward/Camp escalates to HQ
```

### Ephemeral Judge Admin Personas (`POST /auth/judge-login`)
* `"admin"` (defaults to `adminTier: "HQ"`, `scopeId: null`)
* Optional `adminTier` + `scopeId` fields on `POST /auth/judge-login` so judges/devs can also jump directly into a scoped Ward or Camp Desk session:
  ```json
  { "persona": "admin", "adminTier": "CAMP", "scopeId": "shl_01" }
  ```

---

## 5. Complete Admin API Specification

**Auth Header on all `/admin`-protected routes:** `Authorization: Bearer <idToken>` (`claims["cognito:groups"]` must include `"admin"`).

### 5.1 Map Telemetry & Shelters (Owner: Varun)

#### 1) `GET /zones`
Returns all 10 Delhi/North-India wards (always returns all 10 so lower tiers can render grayed-out city context).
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
      "polygonCoords": [
        [28.742, 77.151], [28.742, 77.176], [28.718, 77.176], [28.718, 77.151]
      ],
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
      "updatedAt": "2026-12-17T16:40:00Z"
    }
  ]
}
```

#### 2) `GET /shelters`
Returns all 15 static-seeded shelters, relief camps, and 24x7 clinics (each linked to its parent `zoneId`).
```json
{
  "shelters": [
    {
      "shelterId": "shl_01",
      "zoneId": "zone_jahangirpuri",
      "name": "DUSIB Rain Basera #14 (Jahangirpuri)",
      "type": "SHELTER",
      "managedByOrg": "DUSIB Delhi",
      "lat": 28.7321,
      "lon": 77.1665,
      "address": "Block C, GT Karnal Rd, Jahangirpuri",
      "bedsTotal": 40,
      "bedsOpen": 14,
      "blanketsOpen": 28,
      "isOpen": true,
      "hasMedicalAid": false
    }
  ]
}
```

---

### 5.2 Incidents, Volunteers & Hierarchical Dispatch (Owner: Yash)

#### 3) `GET /incidents?status=ACTIVE&zoneId=&facilityId=`
Returns incidents sorted by `severityScore` (desc) then `createdAt` (desc).
* `HQ` calls without filters to receive all city incidents.
* `WARD` / `CAMP` still receive city incidents for dimmed map visualization, plus a `scopedIds` or client-side `isInJurisdiction()` check; server-side mutations strictly enforce jurisdiction.

#### 4) `GET /volunteers?zoneId=`
Returns all on-duty & standby volunteers (`role = "member" AND volunteerMode = true`) for plotting live green responder pins on the map.
```json
{
  "volunteers": [
    {
      "userId": "usr_aarav",
      "name": "Aarav Sharma",
      "zoneId": "zone_jahangirpuri",
      "lat": 28.7310,
      "lon": 77.1658,
      "available": true,
      "skills": ["First Aid", "Two-Wheeler"],
      "activeIncidentId": null
    }
  ]
}
```

#### 5) `GET /incidents/{incidentId}/nearest`
Returns Haversine-ranked available volunteers (within `2km`, or `5km` if `HQ` requests cross-ward) and nearest open shelters/clinics.
```json
{
  "incidentId": "inc_501",
  "volunteers": [
    {
      "userId": "usr_aarav",
      "name": "Aarav Sharma",
      "zoneId": "zone_jahangirpuri",
      "skills": ["First Aid", "Two-Wheeler"],
      "distanceM": 240,
      "etaMin": 2,
      "ringRadius": "0-500m",
      "available": true,
      "lat": 28.7310,
      "lon": 77.1658,
      "fogRouteWarning": "Dense fog (95m) — two-wheeler caution"
    }
  ],
  "shelters": [
    {
      "shelterId": "shl_clinic_02",
      "zoneId": "zone_jahangirpuri",
      "name": "Babu Jagjivan Ram 24x7 Clinic",
      "type": "CLINIC",
      "distanceM": 610,
      "bedsOpen": 6,
      "blanketsOpen": 12,
      "isOpen": true,
      "hasMedicalAid": true
    }
  ]
}
```

#### 6) `PATCH /incidents/{incidentId}/assign`
**Allowed Tiers:** `HQ` (any incident/volunteer) · `WARD` (only if `incident.zoneId == admin.scopeId`).  
Can be called **at any time**, including while Step Functions is in `RINGING_500M` (automatically stops further auto-escalation because Step Functions checks status = `DISPATCHED`).
```json
// Request
{
  "volunteerId": "usr_aarav",
  "targetShelterId": "shl_01",
  "reliefItems": ["2 Thermal Blankets", "BP Med Kit"]
}

// Response (200 OK)
{
  "incident": {
    "...updated Incident...",
    "status": "DISPATCHED",
    "targetShelterId": "shl_01",
    "targetShelterName": "DUSIB Rain Basera #14 (Jahangirpuri)",
    "reliefItems": ["2 Thermal Blankets", "BP Med Kit"],
    "campStatus": "NOTIFIED"
  }
}
```
*Side Effects:* Pushes `INCIDENT_UPDATED` to all admins & assigned volunteer, and pushes `CAMP_TASK_ASSIGNED` to the Camp Desk for `targetShelterId`.

#### 7) `PATCH /incidents/{incidentId}/camp-status`
**Allowed Tiers:** `CAMP` (`admin.scopeId == incident.targetShelterId`) or `HQ`.
```json
// Request
{
  "campStatus": "HANDED_OVER", // "PREPARING" | "HANDED_OVER" | "ARRIVED"
  "note": "2 blankets + medical kit handed to Aarav"
}

// Response (200 OK)
{
  "incident": { "...updated Incident with campStatus & new timeline entry..." }
}
```

#### 8) `POST /incidents/{incidentId}/request-backup`
**Allowed Tiers:** `WARD` or `CAMP` (flags `hqBackupRequested: true` on HQ's queue when local resources are exhausted).
```json
// Request
{ "reason": "Zero available volunteers inside Jahangirpuri; need Rohini backup" }

// Response (200 OK)
{ "incident": { "...updated Incident with hqBackupRequested: true..." } }
```

---

### 5.3 Proactive Check-Ins & Cold-Snap Simulator (Owner: Varun)

#### 9) `POST /checkins/trigger`
**Allowed Tiers:** `HQ` (any `zoneId`) · `WARD` (only their `scopeId`).
```json
// Request
{ "zoneId": "zone_jahangirpuri" }

// Response (200 OK)
{ "triggeredCount": 3, "checkins": [ { "...CheckIn objects..." } ] }
```

#### 10) `POST /simulate/cold-snap`
**Allowed Tiers:** `HQ` only (`403` for `WARD`/`CAMP`).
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
{ "zone": { "...updated Zone..." }, "triggeredCheckins": [ "..." ] }
```

#### 11) `POST /simulate/reset`
**Allowed Tiers:** `HQ` only (`403` for `WARD`/`CAMP`).
```json
// Response (200 OK)
{ "reset": true, "timestamp": "2026-12-17T16:50:00Z" }
```

---

## 6. Real-Time WebSocket Events Consumed by `/admin`

| Event | Trigger | UI Action in `/admin` |
| :--- | :--- | :--- |
| `ZONE_ALERT` | Open-Meteo poller or `POST /simulate/cold-snap` | Updates ward temperature, $\Delta T$ sparkline, fog badge & polygon color live |
| `CHECKIN_ALERT` | Proactive senior check-in triggered or answered `NEED_RUNNER` | Updates pending check-ins count or adds Med/Blanket Runner incident |
| `SOS_CREATED` | `POST /sos` or `POST /reports/unhoused` | Drops pulsing beacon on map & inserts incident at top of queue |
| `ESCALATION_2KM` | Step Functions moves `RINGING_500M` $\rightarrow$ `ESCALATED_2KM` | Updates incident escalation bar & highlights urgency badge |
| `CAMP_TASK_ASSIGNED` | `PATCH /incidents/{id}/assign` with `targetShelterId` | Pops real-time relief/intake card onto the scoped Camp Desk (`shl_01`) |
| `INCIDENT_UPDATED` | Assign, Volunteer status (`EN_ROUTE`/`RESOLVED`), Camp handoff, or HQ Backup request | Updates map pin, timeline, and active drawer state in real time |

---

## 7. Server-Side Authorization Guards (For Yash & Varun)
1. Extract `groups = claims.get("cognito:groups", [])`; reject with `403` if `"admin"` not present.
2. Fetch caller's `FrostPulse_Users` item by `claims["sub"]` to read `adminTier` (`HQ | WARD | CAMP`) and `scopeId`.
3. Enforce:
   * `POST /simulate/*`: `adminTier == "HQ"`.
   * `PATCH /incidents/{id}/assign`: `adminTier == "HQ"` OR (`adminTier == "WARD"` and `incident.zoneId == scopeId` and `volunteer.zoneId == scopeId`).
   * `PATCH /incidents/{id}/camp-status`: `adminTier == "HQ"` OR (`adminTier == "CAMP"` and `incident.targetShelterId == scopeId`).
   * `POST /checkins/trigger`: `adminTier == "HQ"` OR (`adminTier == "WARD"` and `req.zoneId == scopeId`).
