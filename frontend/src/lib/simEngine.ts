import { DEMO_CAMP, DEMO_ZONE, type DemoRole } from "@/lib/demoRoles";
import { MOCK_VOLUNTEERS, makeMockJudgeUser } from "@/lib/mockData";
import {
  broadcastMockEvent, haversineM, mockAssignIncident, mockCreateSos, mockEscalateIncident,
  mockNotifyTrustedContact, readDb, writeDb,
} from "@/lib/mockStore";
import { routePosition } from "@/lib/simRoutes";

const LEASE = "frostpulse_patna_demo_leader";
const PRESENCE = "frostpulse_patna_demo_panel:";

interface Presence {
  role: DemoRole | null;
  expiresAt: number;
}

function presentRoles(now: number): Set<DemoRole> {
  const roles = new Set<DemoRole>();
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(PRESENCE)) continue;
    const presence = JSON.parse(localStorage.getItem(key) || "null") as Presence | null;
    if (!presence || presence.expiresAt <= now) localStorage.removeItem(key);
    else if (presence.role) roles.add(presence.role);
  }
  return roles;
}

function advanceWorld() {
  const world = readDb();
  const now = Date.now();
  const roles = presentRoles(now);
  const { simState } = world;
  let changed = false;
  for (const route of world.activeRoutes) {
    if (route.progress >= 1) continue;
    const incident = world.incidents.find((item) => item.incidentId === route.incidentId);
    if (!incident) continue;
    const duration = Math.max(8, Math.ceil(route.totalDistanceM / 16));
    route.progress = Math.min(1, route.progress + simState.speed / duration);
    route.etaSeconds = Math.ceil((1 - route.progress) * duration / simState.speed);
    const actor = world.volunteers.find((person) => person.userId === route.actorId);
    const { point } = routePosition(route.waypoints, route.progress);
    if (actor) [actor.lon, actor.lat] = point;
    if (incident.status === "DISPATCHED" && route.progress >= 0.08) {
      incident.status = "EN_ROUTE";
      incident.timeline.push({ at: new Date(now).toISOString(), event: "EN_ROUTE", detail: "Responder on the move" });
    }
    if (route.progress === 1) {
      incident.timeline.push({ at: new Date(now).toISOString(), event: "ARRIVED", detail: "Responder arrived at the destination" });
    }
    changed = true;
  }
  const age = (stamp: string) => (now - Date.parse(stamp)) * simState.speed;
  const fresh = (stamp: string) => Date.parse(stamp) >= simState.startedAt;
  const lastAmbientAt = simState.lastAmbientAt ?? simState.startedAt;
  if (now - lastAmbientAt >= 20000 / simState.speed) {
    simState.lastAmbientAt = now;
    const cycle = Math.floor((now - simState.startedAt) / 20000);
    for (const zone of world.zones) {
      if (zone.isSimulated) continue;
      const delta = cycle % 2 === 0 ? 0.2 : -0.2;
      zone.tempC = Math.round((zone.tempC + delta) * 10) / 10;
      zone.tempHistory6h = [...zone.tempHistory6h.slice(1), zone.tempC];
    }
    for (const actor of world.volunteers) {
      if (actor.unitRole !== "RELIEF_DRIVER" || !actor.available || actor.activeIncidentId) continue;
      const base = MOCK_VOLUNTEERS.find((person) => person.userId === actor.userId);
      if (!base) continue;
      actor.lat = base.lat + Math.sin(cycle * 0.4) * 0.001;
      actor.lon = base.lon + Math.cos(cycle * 0.4) * 0.001;
    }
    changed = true;
  }
  const offerStandalone = roles.has("volunteer") && !roles.has("citizen") &&
    !simState.responderPrompted && now - simState.startedAt >= 3500;
  const hasDemoSos = world.incidents.some((item) => item.type === "SOS" && fresh(item.createdAt));
  if (offerStandalone) {
    simState.responderPrompted = true;
    changed = true;
  }
  if (changed) {
    writeDb(world);
    broadcastMockEvent("SIM_TICK", {});
  }
  if (offerStandalone && !hasDemoSos) {
    const citizen = makeMockJudgeUser("citizen");
    mockCreateSos({
      userId: citizen.userId, reporterName: citizen.name, lat: citizen.lat, lon: citizen.lon,
      lang: "en", symptomNotes: "Severe shivering during a cold snap", demoFastMode: true,
    });
  }

  for (const incident of world.incidents) {
    if (!fresh(incident.createdAt) || incident.assignedVolunteer) continue;
    const ageMs = age(incident.createdAt);
    if (incident.status === "RINGING_500M" && ageMs >= (incident.stepFunction?.escalateInSec ?? 8) * 1000) {
      mockEscalateIncident(incident.incidentId, "500 m window elapsed. Searching within 2 km.");
      continue;
    }
    const volunteerNeeded = incident.type === "SOS" &&
      (incident.status === "RINGING_500M" || incident.status === "ESCALATED_2KM") &&
      (simState.bots === "always" ? ageMs >= 10000 : !roles.has("volunteer") && ageMs >= 5000);
    const driverNeeded = incident.type === "UNHOUSED" && incident.status === "OPEN" &&
      (simState.bots === "always" ? ageMs >= 10000 : !roles.has("ward") && ageMs >= 3000);
    if (!volunteerNeeded && !driverNeeded) continue;
    const available = readDb().volunteers.filter((person) => {
      if (!person.available) return false;
      return driverNeeded ? person.zoneId === incident.zoneId && person.unitRole === "RELIEF_DRIVER" :
        haversineM(person.lat, person.lon, incident.lat, incident.lon) <= (incident.status === "RINGING_500M" ? 500 : 2000);
    });
    const responder = available[0];
    if (responder) mockAssignIncident(incident.incidentId, {
      volunteerId: responder.userId,
      targetShelterId: driverNeeded ? incident.targetShelterId ?? DEMO_CAMP : undefined,
      reliefItems: incident.reliefItems,
    });
  }
  for (const checkin of world.checkins) {
    if (checkin.zoneId === DEMO_ZONE && fresh(checkin.createdAt) && age(checkin.createdAt) >= 6000) {
      mockNotifyTrustedContact(checkin.checkinId);
    }
  }
}

export function startDemoParticipant(role: DemoRole | null) {
  const id = crypto.randomUUID();
  const key = PRESENCE + id;
  const tick = () => {
    const now = Date.now();
    localStorage.setItem(key, JSON.stringify({ role, expiresAt: now + 4500 }));
    const run = () => {
      const current = JSON.parse(localStorage.getItem(LEASE) || "null") as { id: string; expiresAt: number } | null;
      if (current && current.id !== id && current.expiresAt > Date.now()) return;
      localStorage.setItem(LEASE, JSON.stringify({ id, expiresAt: Date.now() + 1800 }));
      advanceWorld();
    };
    if (navigator.locks) void navigator.locks.request(LEASE, { ifAvailable: true }, (lock) => { if (lock) run(); });
    else run();
  };
  tick();
  const interval = window.setInterval(tick, 1000);
  return () => {
    window.clearInterval(interval);
    localStorage.removeItem(key);
  };
}
