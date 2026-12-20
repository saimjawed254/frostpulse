import { getSimulatedRoadRoute, gridRoute, type ActiveRouteTrack, type RoutePoint } from "@/lib/simRoutes";
import {
  MOCK_CHECKINS,
  MOCK_INCIDENTS,
  MOCK_MEMBERS,
  MOCK_SHELTERS,
  MOCK_VOLUNTEERS,
  MOCK_ZONES,
} from "@/lib/mockData";
import type {
  AdminTier,
  BroadcastAlert,
  CampStatus,
  CheckIn,
  Incident,
  IncidentStatus,
  MapMemberPin,
  MapVolunteer,
  NearestVolunteer,
  Shelter,
  UserProfile,
  WsEnvelope,
  WsEventType,
  Zone,
} from "@/types/frostpulse";

const DB_KEY = "frostpulse_patna_demo_v1";
const CHANNEL_NAME = "frostpulse_mock_bus";

export interface MockDatabase {
  activeRoutes: ActiveRouteTrack[];
  simState: { startedAt: number; speed: 1 | 2; bots: "smart" | "always"; responderPrompted: boolean; lastAmbientAt?: number; stage?: number };
  notifiedContacts: string[];
  zones: Zone[];
  shelters: Shelter[];
  volunteers: MapVolunteer[];
  members: MapMemberPin[];
  incidents: Incident[];
  checkins: CheckIn[];
  broadcasts: BroadcastAlert[];
  users: Record<string, UserProfile>;
}

function initialDb(): MockDatabase {
  const startedAt = Date.now();
  const baseline = new Date(startedAt - 2 * 60 * 60 * 1000).toISOString();
  const shiftBaseline = MOCK_INCIDENTS.find((item) => item.incidentId === "inc_504") ?? MOCK_INCIDENTS[0];
  return {
    activeRoutes: [],
    simState: { startedAt, speed: 1, bots: "smart", responderPrompted: false, stage: 0 },
    notifiedContacts: [],
    zones: structuredClone(MOCK_ZONES).map((z) => ({
      ...z,
      activeIncidentCount: 0,
      pendingCheckinCount: 0,
    })),
    shelters: structuredClone(MOCK_SHELTERS),
    volunteers: structuredClone(MOCK_VOLUNTEERS),
    members: structuredClone(MOCK_MEMBERS),
    incidents: shiftBaseline
      ? [{ ...structuredClone(shiftBaseline), status: "RESOLVED", createdAt: baseline }]
      : [],
    checkins: structuredClone(MOCK_CHECKINS).map((item) => ({ ...item, status: "OK", createdAt: baseline })),
    broadcasts: [],
    users: {},
  };
}

export function readDb(): MockDatabase {
  if (typeof window === "undefined") return initialDb();
  const raw = localStorage.getItem(DB_KEY);
  if (!raw) {
    const db = initialDb();
    localStorage.setItem(DB_KEY, JSON.stringify(db));
    return db;
  }
  try {
    const db = JSON.parse(raw) as MockDatabase;
    return db.simState && Array.isArray(db.activeRoutes) ? db : initialDb();
  } catch {
    const db = initialDb();
    localStorage.setItem(DB_KEY, JSON.stringify(db));
    return db;
  }
}

export function writeDb(db: MockDatabase) {
  if (typeof window === "undefined") return;
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}

export function broadcastMockEvent<T>(event: WsEventType, payload: T) {
  if (typeof window === "undefined") return;
  const envelope: WsEnvelope<T> = {
    event,
    payload,
    timestamp: new Date().toISOString(),
  };
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage(envelope);
      ch.close();
    }
    window.dispatchEvent(new CustomEvent("frostpulse_mock_local", { detail: envelope }));
  } catch {
    // ignore
  }
}

export function subscribeMockBus(onEvent: (msg: WsEnvelope) => void): () => void {
  if (typeof window === "undefined") return () => {};
  let ch: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    ch = new BroadcastChannel(CHANNEL_NAME);
    ch.onmessage = (ev) => {
      if (ev.data?.event) onEvent(ev.data as WsEnvelope);
    };
  }
  const onLocal = (ev: Event) => {
    const detail = (ev as CustomEvent<WsEnvelope>).detail;
    if (detail?.event) onEvent(detail);
  };
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === DB_KEY) {
      onEvent({
        event: "INCIDENT_UPDATED",
        payload: { synced: true },
        timestamp: new Date().toISOString(),
      });
    }
  };
  window.addEventListener("frostpulse_mock_local", onLocal);
  window.addEventListener("storage", onStorage);
  return () => {
    ch?.close();
    window.removeEventListener("frostpulse_mock_local", onLocal);
    window.removeEventListener("storage", onStorage);
  };
}

export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function findNearestZone(zones: Zone[], lat: number, lon: number): Zone {
  return zones.reduce((best, z) =>
    haversineM(lat, lon, z.lat, z.lon) < haversineM(lat, lon, best.lat, best.lon) ? z : best
  );
}

export function getNearestForIncident(incidentId: string): {
  volunteers: NearestVolunteer[];
  shelters: Shelter[];
} {
  const db = readDb();
  const inc = db.incidents.find((i) => i.incidentId === incidentId) || db.incidents[0];
  if (!inc) return { volunteers: [], shelters: [] };

  const volunteers: NearestVolunteer[] = db.volunteers
    .filter((v) => v.userId !== inc.reporterId && v.available)
    .map((v) => {
      const distanceM = haversineM(inc.lat, inc.lon, v.lat, v.lon);
      return {
        ...v,
        distanceM,
        etaMin: Math.max(1, Math.round(distanceM / 120)),
        ringRadius: (distanceM <= 500 ? "0-500m" : distanceM <= 2000 ? "500m-2km" : ">2km") as
          | "0-500m"
          | "500m-2km"
          | ">2km",
        fogRouteWarning: "Dense fog caution",
      };
    })
    .sort((a, b) => a.distanceM - b.distanceM);

  const shelters = db.shelters
    .map((s) => ({ ...s, distanceM: haversineM(inc.lat, inc.lon, s.lat, s.lon) }))
    .sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0));

  return { volunteers, shelters };
}

export function mockCreateSos(payload: {
  userId: string;
  reporterName: string;
  lat: number;
  lon: number;
  lang: "hi" | "en";
  symptomNotes: string;
  demoFastMode?: boolean;
}): { deduplicated: boolean; incident: Incident } {
  const db = readDb();
  const nowMs = Date.now();
  const reporterProfile = db.users[payload.userId];
  const medInfo = reporterProfile?.medicalInstructions
    ? ` Medical Note: ${reporterProfile.medicalInstructions}`
    : "";

  // 60-second SOS idempotency guard
  const existing = db.incidents.find(
    (inc) =>
      inc.type === "SOS" &&
      inc.reporterId === payload.userId &&
      inc.status !== "RESOLVED" &&
      nowMs - new Date(inc.createdAt).getTime() < 60_000
  );
  if (existing) {
    return { deduplicated: true, incident: existing };
  }

  const zone = findNearestZone(db.zones, payload.lat, payload.lon);
  const nearby500 = db.volunteers.filter(
    (v) => v.userId !== payload.userId && v.available && haversineM(payload.lat, payload.lon, v.lat, v.lon) <= 500
  );
  const immediate2km = nearby500.length === 0;
  const nowIso = new Date().toISOString();
  const id = `inc_${Math.random().toString(16).slice(2, 6)}`;

  const incident: Incident = {
    incidentId: id,
    type: "SOS",
    status: immediate2km ? "ESCALATED_2KM" : "RINGING_500M",
    reporterId: payload.userId,
    reporterName: payload.reporterName,
    zoneId: zone.zoneId,
    zoneName: zone.name,
    lat: payload.lat,
    lon: payload.lon,
    notes: `${payload.symptomNotes || "Emergency SOS triggered"}${medInfo}`,
    triage: {
      severityScore: 9,
      confidence: 0.94,
      dispatchType: "MEDICAL_CLINIC",
      rationale: `${zone.name} (${zone.tempC}°C, ΔT ${zone.deltaT6h}°C, fog ${zone.visibilityM}m): ${
        payload.symptomNotes || "Emergency SOS"
      }.${medInfo}`,
      checklist: [
        "Keep person warm and safe; avoid walking in dense fog",
        "Check responsiveness, breathing, and vital signs",
        ...(reporterProfile?.medicalInstructions
          ? [`Follow medical note: ${reporterProfile.medicalInstructions}`]
          : ["Coordinate transfer to nearest 24x7 clinic if needed"]),
      ],
      hindiVoiceScript: `Emergency alert in ${zone.name}: ${payload.reporterName} needs urgent assistance.`,
      englishVoiceScript: `Emergency alert! Near you in ${zone.name}, ${payload.reporterName} triggered an SOS (${
        payload.symptomNotes || "Emergency"
      }).${medInfo} Can you help?`,
    },
    audioUrl: null,
    photoUrl: null,
    stepFunction: {
      executionArn: `arn:aws:states:us-east-1:000000000000:execution:sos_escalation_sm:${id}`,
      stage: immediate2km ? "ESCALATED_2KM" : "RINGING_500M",
      escalateInSec: payload.demoFastMode ? 8 : 30,
    },
    assignedVolunteer: null,
    targetShelterId: null,
    targetShelterName: null,
    reliefItems: [],
    campStatus: "NONE",
    hqBackupRequested: false,
    timeline: [
      { at: nowIso, event: "SOS_TRIGGERED", detail: "Bedrock clinical triage severity 9/10" },
      immediate2km
        ? { at: nowIso, event: "ESCALATED_2KM", detail: "0 volunteers within 500m — immediate 2km escalation" }
        : { at: nowIso, event: "RINGING_500M", detail: `Ringing ${nearby500.length} volunteer(s) within 500m` },
    ],
    createdAt: nowIso,
  };

  db.incidents = [incident, ...db.incidents];
  db.zones = db.zones.map((z) =>
    z.zoneId === zone.zoneId ? { ...z, activeIncidentCount: z.activeIncidentCount + 1 } : z
  );
  writeDb(db);

  broadcastMockEvent("SOS_CREATED", incident);
  broadcastMockEvent(immediate2km ? "ESCALATION_2KM" : "VOICE_CALL_INCOMING", incident);

  return { deduplicated: false, incident };
}

export function mockAssignIncident(
  incidentId: string,
  payload: { volunteerId: string; targetShelterId?: string | null; reliefItems?: string[] },
  allowDemoRoadLookup = false
): Incident {
  const db = readDb();
  const vol = db.volunteers.find((v) => v.userId === payload.volunteerId);
  const shl = db.shelters.find((s) => s.shelterId === payload.targetShelterId);
  let updated: Incident | null = null;

  db.incidents = db.incidents.map((inc) => {
    if (inc.incidentId !== incidentId) return inc;
    const dist = vol ? haversineM(inc.lat, inc.lon, vol.lat, vol.lon) : 240;
    updated = {
      ...inc,
      status: "DISPATCHED",
      stepFunction: inc.stepFunction ? { ...inc.stepFunction, stage: "DISPATCHED" } : null,
      assignedVolunteer: {
        userId: payload.volunteerId,
        name: vol?.name || payload.volunteerId,
        distanceM: dist,
        etaMin: Math.max(1, Math.round(dist / 120)),
      },
      targetShelterId: shl?.shelterId ?? inc.targetShelterId,
      targetShelterName: shl?.name ?? inc.targetShelterName,
      reliefItems: payload.reliefItems ?? inc.reliefItems,
      campStatus: shl ? "NOTIFIED" : inc.campStatus,
      timeline: [
        ...inc.timeline,
        {
          at: new Date().toISOString(),
          event: "DISPATCHED",
          detail: `Assigned ${vol?.name ?? payload.volunteerId}${shl ? ` + ${shl.name}` : ""}`,
        },
      ],
    };
    return updated;
  });

  const assigned = updated as Incident | null;
  if (vol && assigned) {
    const startsAt: RoutePoint = [vol.lon, vol.lat];
    const target: RoutePoint = [assigned.lon, assigned.lat];
    const camp: RoutePoint | undefined = shl && [shl.lon, shl.lat];
    const stops = assigned.type === "UNHOUSED" && camp
      ? [startsAt, camp, target, camp]
      : [startsAt, target];
    const waypoints = gridRoute(stops);
    const totalDistanceM = Math.max(1, waypoints.slice(1).reduce((total, point, index) =>
      total + haversineM(waypoints[index][1], waypoints[index][0], point[1], point[0]), 0));
    db.activeRoutes = db.activeRoutes.filter((item) => item.incidentId !== incidentId && item.actorId !== vol.userId);
    const track: ActiveRouteTrack = {
      incidentId, actorId: vol.userId, waypoints, totalDistanceM, progress: 0,
      etaSeconds: Math.max(8, Math.ceil(totalDistanceM / 16)), startedAt: Date.now(),
    };
    db.activeRoutes.push(track);
    if (allowDemoRoadLookup && typeof window !== "undefined") {
      void getSimulatedRoadRoute(stops).then((road) => {
        if (!road) return;
        const current = readDb();
        const pending = current.activeRoutes.find((item) => item.incidentId === incidentId &&
          item.actorId === vol.userId && item.startedAt === track.startedAt && item.progress === 0);
        if (!pending) return;
        Object.assign(pending, road, { etaSeconds: Math.max(8, Math.ceil(road.totalDistanceM / 16)) });
        writeDb(current);
        broadcastMockEvent("SIM_TICK", {});
      });
    }
    db.volunteers = db.volunteers.map((v) =>
      v.userId === vol.userId ? { ...v, available: false, activeIncidentId: incidentId } : v
    );
  }
  writeDb(db);
  if (updated) {
    broadcastMockEvent("INCIDENT_UPDATED", updated);
    if (shl) broadcastMockEvent("CAMP_TASK_ASSIGNED", updated);
  }
  return updated!;
}

export function mockUpdateIncidentStatus(
  incidentId: string,
  payload: { status: IncidentStatus; actorId: string; note?: string }
): Incident {
  const db = readDb();
  let updated: Incident | null = null;

  db.incidents = db.incidents.map((inc) => {
    if (inc.incidentId !== incidentId) return inc;
    updated = {
      ...inc,
      status: payload.status,
      timeline: [
        ...inc.timeline,
        {
          at: new Date().toISOString(),
          event: payload.status,
          detail: payload.note || payload.status,
        },
      ],
    };
    return updated;
  });

  if (payload.status === "RESOLVED" || payload.status === "DECLINED") {
    db.activeRoutes = db.activeRoutes.filter((route) => route.incidentId !== incidentId);
    db.volunteers = db.volunteers.map((v) =>
      v.activeIncidentId === incidentId ? { ...v, available: true, activeIncidentId: null } : v
    );
  }
  writeDb(db);
  if (updated) broadcastMockEvent("INCIDENT_UPDATED", updated);
  return updated!;
}

export function mockUpdateIncidentDetails(
  incidentId: string,
  payload: { symptomNotes: string; actorId: string }
): Incident | null {
  const db = readDb();
  let updated: Incident | null = null;
  db.incidents = db.incidents.map((inc) => {
    if (inc.incidentId !== incidentId) return inc;
    const trimmed = payload.symptomNotes.trim();
    updated = {
      ...inc,
      notes: trimmed || inc.notes,
      triage: {
        ...inc.triage,
        englishVoiceScript: trimmed
          ? `Emergency alert in ${inc.zoneName}: ${inc.reporterName} updated symptoms — ${trimmed}.`
          : inc.triage.englishVoiceScript,
      },
      timeline: [
        ...inc.timeline,
        {
          at: new Date().toISOString(),
          event: "DETAIL_UPDATED",
          detail: trimmed || "Symptom context added",
        },
      ],
    };
    return updated;
  });
  writeDb(db);
  if (updated) broadcastMockEvent("INCIDENT_UPDATED", updated);
  return updated;
}

export function mockUpdateCampStatus(
  incidentId: string,
  payload: { campStatus: CampStatus; note?: string }
): Incident {
  const db = readDb();
  let updated: Incident | null = null;
  db.incidents = db.incidents.map((inc) => {
    if (inc.incidentId !== incidentId) return inc;
    const next: Partial<Record<CampStatus, CampStatus>> = {
      NOTIFIED: "PREPARING", PREPARING: "HANDED_OVER", HANDED_OVER: "ARRIVED",
    };
    if (next[inc.campStatus] !== payload.campStatus || inc.status === "RESOLVED" || inc.status === "DECLINED") {
      throw new Error("This shelter handoff step is no longer available.");
    }
    if (payload.campStatus === "ARRIVED") {
      const people = Math.max(1, Number(inc.reporterName.match(/Unhoused \((\d+)/)?.[1] ?? 1));
      const blankets = inc.reliefItems?.reduce((count, item) =>
        count + (item.match(/blanket/i) ? Number(item.match(/^\d+/)?.[0] ?? 1) : 0), 0) ?? 0;
      db.shelters = db.shelters.map((shelter) => shelter.shelterId !== inc.targetShelterId ? shelter : {
        ...shelter,
        bedsOpen: Math.max(0, shelter.bedsOpen - people),
        blanketsOpen: Math.max(0, shelter.blanketsOpen - blankets),
      });
    }
    updated = {
      ...inc,
      campStatus: payload.campStatus,
      timeline: [
        ...inc.timeline,
        {
          at: new Date().toISOString(),
          event: `CAMP_${payload.campStatus}`,
          detail: payload.note || `Camp status updated to ${payload.campStatus}`,
        },
      ],
    };
    return updated;
  });
  writeDb(db);
  if (updated) broadcastMockEvent("INCIDENT_UPDATED", updated);
  return updated!;
}

export function mockTriggerColdSnap(payload: {
  zoneId: string;
  tempDropC: number;
  newTempC: number;
  visibilityM: number;
  triggerSeniorCheckins: boolean;
}): { zone: Zone; triggeredCheckins: CheckIn[] } {
  const db = readDb();
  db.zones = db.zones.map((z) =>
    z.zoneId !== payload.zoneId
      ? z
      : {
          ...z,
          tempC: payload.newTempC,
          feelsLikeC: Number((payload.newTempC - 2.6).toFixed(1)),
          deltaT6h: -Math.abs(payload.tempDropC),
          visibilityM: payload.visibilityM,
          fogWarning: payload.visibilityM <= 200,
          riskLevel: "CRITICAL",
          isSimulated: true,
          tempHistory6h: [...z.tempHistory6h.slice(1), payload.newTempC],
          pendingCheckinCount: z.pendingCheckinCount + (payload.triggerSeniorCheckins ? 1 : 0),
          updatedAt: new Date().toISOString(),
        }
  );
  const zone = db.zones.find((z) => z.zoneId === payload.zoneId)!;
  const triggered: CheckIn[] = [];
  if (payload.triggerSeniorCheckins) {
    const chk: CheckIn = {
      checkinId: `chk_${Math.random().toString(16).slice(2, 6)}`,
      userId: "usr_ramesh",
      userName: "Ramesh Verma (74)",
      zoneId: zone.zoneId,
      status: "PENDING",
      hindiScript: `नमस्ते रमेश जी, ${zone.name} में तापमान अचानक ${payload.tempDropC} डिग्री गिरा है। कृपया अपनी बीपी की दवा समय पर लें और घर के अंदर रहें।`,
      englishScript: `Cold-snap alert in ${zone.name}: temperature dropped ${payload.tempDropC}°C. Please take your BP medication and stay indoors.`,
      audioUrl: null,
      createdAt: new Date().toISOString(),
    };
    db.checkins = [chk, ...db.checkins];
    triggered.push(chk);
    broadcastMockEvent("CHECKIN_ALERT", chk);
  }
  writeDb(db);
  broadcastMockEvent("ZONE_ALERT", zone);
  return { zone, triggeredCheckins: triggered };
}

export function mockTriggerZoneCheckin(zoneId: string): CheckIn[] {
  const db = readDb();
  const zone = db.zones.find((z) => z.zoneId === zoneId) || db.zones[0];
  const chk: CheckIn = {
    checkinId: `chk_${Math.random().toString(16).slice(2, 6)}`,
    userId: "usr_ramesh",
    userName: "Ramesh Verma (74)",
    zoneId: zone.zoneId,
    status: "PENDING",
    hindiScript: `नमस्ते रमेश जी, ${zone.name} में शीतलहर की चेतावनी है (${zone.tempC}°C)। कृपया अपनी दवा समय पर लें और सुरक्षित रहें।`,
    englishScript: `Cold-wave check-in for ${zone.name} (${zone.tempC}°C). Please confirm you are safe and have taken medication.`,
    audioUrl: null,
    createdAt: new Date().toISOString(),
  };
  db.checkins = [chk, ...db.checkins];
  db.zones = db.zones.map((z) =>
    z.zoneId === zone.zoneId ? { ...z, pendingCheckinCount: z.pendingCheckinCount + 1 } : z
  );
  writeDb(db);
  broadcastMockEvent("CHECKIN_ALERT", chk);
  broadcastMockEvent("ZONE_ALERT", zone);
  return [chk];
}

export function mockRespondCheckin(
  checkinId: string,
  payload: { response: "OK" | "NEED_RUNNER"; needType?: string }
): { checkinId: string; status: "OK" | "NEED_RUNNER"; createdIncidentId?: string } {
  const db = readDb();
  let createdIncidentId: string | undefined;
  const targetChk = db.checkins.find((c) => c.checkinId === checkinId);

  if (!targetChk || targetChk.status !== "PENDING") throw new Error("This check-in has already ended.");
  if (payload.response === "NEED_RUNNER") {
    const zone = db.zones.find((z) => z.zoneId === targetChk.zoneId) || db.zones[0];
    createdIncidentId = `inc_${Math.random().toString(16).slice(2, 6)}`;
    const newInc: Incident = {
      incidentId: createdIncidentId,
      type: "MED_CHECK",
      status: "OPEN",
      reporterId: targetChk.userId,
      reporterName: targetChk.userName,
      zoneId: zone.zoneId,
      zoneName: zone.name,
      lat: zone.lat + 0.001,
      lon: zone.lon + 0.001,
      notes: payload.needType || "Requested BP meds & thermal blanket runner",
      triage: {
        severityScore: 7,
        confidence: 0.9,
        dispatchType: "PHARMACY_RUNNER",
        rationale: `Senior requested ${payload.needType || "medicine/blanket runner"} during cold-snap check-in.`,
        checklist: [
          "Collect BP medication / blanket kit from nearest camp",
          "Verify senior hydration and room warmth",
        ],
        hindiVoiceScript: `${zone.name} में ${targetChk.userName} को दवा और कंबल की आवश्यकता है।`,
        englishVoiceScript: `${targetChk.userName} in ${zone.name} requested a pharmacy/blanket runner.`,
      },
      campStatus: "NONE",
      hqBackupRequested: false,
      timeline: [
        { at: new Date().toISOString(), event: "RUNNER_REQUESTED", detail: payload.needType || "Meds & blanket" },
      ],
      createdAt: new Date().toISOString(),
    };
    db.incidents = [newInc, ...db.incidents];
  }

  db.checkins = db.checkins.map((c) =>
    c.checkinId === checkinId ? { ...c, status: payload.response, createdIncidentId } : c
  );
  writeDb(db);
  const incident = db.incidents.find((item) => item.incidentId === createdIncidentId);
  if (incident) broadcastMockEvent("SOS_CREATED", incident);
  else broadcastMockEvent("SIM_TICK", {});
  return { checkinId, status: payload.response, createdIncidentId };
}

export function mockReportUnhoused(payload: {
  reporterId: string;
  reporterName: string;
  lat: number;
  lon: number;
  peopleCount: number;
  needsBlanket: boolean;
  needsMedical: boolean;
  notes: string;
  photoPreviewUrl?: string | null;
}): { incident: Incident; nearestShelter: Shelter } {
  const db = readDb();
  const zone = findNearestZone(db.zones, payload.lat, payload.lon);
  const sheltersSorted = db.shelters
    .filter((s) => s.isOpen && s.bedsOpen > 0)
    .map((s) => ({ ...s, distanceM: haversineM(payload.lat, payload.lon, s.lat, s.lon) }))
    .sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0));
  const nearestShelter = sheltersSorted[0] || db.shelters[0];
  const id = `inc_${Math.random().toString(16).slice(2, 6)}`;
  const nowIso = new Date().toISOString();

  const inc: Incident = {
    incidentId: id,
    type: "UNHOUSED",
    status: "OPEN",
    reporterId: payload.reporterId,
    reporterName: `Unhoused (${payload.peopleCount} person${payload.peopleCount > 1 ? "s" : ""})`,
    zoneId: zone.zoneId,
    zoneName: zone.name,
    lat: payload.lat,
    lon: payload.lon,
    notes: `${payload.notes || "Bystander outreach pin"} · ${
      payload.needsBlanket ? "Blankets needed" : ""
    } ${payload.needsMedical ? "· Medical aid" : ""}`,
    photoUrl: payload.photoPreviewUrl || null,
    triage: {
      severityScore: payload.needsMedical ? 8 : 7,
      confidence: 0.91,
      dispatchType: payload.needsMedical ? "MEDICAL_CLINIC" : "BLANKET_SHELTER_TRANSFER",
      rationale: `${payload.peopleCount} unhoused individual(s) exposed to ${zone.tempC}°C cold & ${zone.visibilityM}m fog.`,
      checklist: [
        `Deliver ${payload.peopleCount} thermal blanket(s)`,
        `Offer warm transfer to ${nearestShelter.name} (${nearestShelter.bedsOpen} beds open)`,
      ],
      hindiVoiceScript: `${zone.name} में ${payload.peopleCount} बेघर व्यक्तियों को कंबल और आश्रय की आवश्यकता है।`,
      englishVoiceScript: `${payload.peopleCount} unhoused individuals in ${zone.name} need blankets/shelter.`,
    },
    targetShelterId: nearestShelter.shelterId,
    targetShelterName: nearestShelter.name,
    reliefItems: payload.needsBlanket ? [`${payload.peopleCount} Thermal Blankets`] : [],
    campStatus: "NONE",
    hqBackupRequested: false,
    timeline: [
      { at: nowIso, event: "UNHOUSED_PINNED", detail: `Reported by ${payload.reporterName}` },
    ],
    createdAt: nowIso,
  };

  db.incidents = [inc, ...db.incidents];
  writeDb(db);
  broadcastMockEvent("SOS_CREATED", inc);
  return { incident: inc, nearestShelter };
}

export function mockSendBroadcast(payload: {
  senderTier: AdminTier;
  zoneId: string | null;
  message: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
}): BroadcastAlert {
  const db = readDb();
  const alert: BroadcastAlert = {
    alertId: `brd_${Math.random().toString(16).slice(2, 6)}`,
    senderTier: payload.senderTier,
    zoneId: payload.zoneId,
    message: payload.message,
    severity: payload.severity,
    createdAt: new Date().toISOString(),
  };
  db.broadcasts = [alert, ...(db.broadcasts || [])].slice(0, 15);
  writeDb(db);
  broadcastMockEvent("BROADCAST_ALERT", alert);
  return alert;
}

export function mockEscalateIncident(incidentId: string, reason: string) {
  const db = readDb();
  const incident = db.incidents.find((item) => item.incidentId === incidentId);
  if (!incident || incident.status !== "RINGING_500M") return;
  incident.status = "ESCALATED_2KM";
  if (incident.stepFunction) incident.stepFunction.stage = "ESCALATED_2KM";
  incident.timeline.push({ at: new Date().toISOString(), event: "ESCALATED_2KM", detail: reason });
  writeDb(db);
  broadcastMockEvent("ESCALATION_2KM", incident);
}

export function mockNotifyTrustedContact(checkinId: string) {
  const db = readDb();
  const checkin = db.checkins.find((item) => item.checkinId === checkinId);
  if (!checkin || checkin.status !== "PENDING" || db.notifiedContacts.includes(checkinId)) return;
  db.notifiedContacts.push(checkinId);
  writeDb(db);
  broadcastMockEvent("TRUSTED_CONTACT_NOTIFIED", checkin);
}

export function mockResetDb() {
  const db = initialDb();
  writeDb(db);
  broadcastMockEvent("INCIDENT_UPDATED", { reset: true });
}
