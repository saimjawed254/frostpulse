export type RoutePoint = [lon: number, lat: number];

export interface ActiveRouteTrack {
  incidentId: string;
  actorId: string;
  waypoints: RoutePoint[];
  progress: number;
  totalDistanceM: number;
  etaSeconds: number;
  startedAt: number;
}

type LineFeature = {
  type: "Feature";
  geometry: { type: "LineString"; coordinates: RoutePoint[] };
  properties: { covered: boolean };
};

export function routePosition(points: RoutePoint[], progress: number) {
  const lengths = points.slice(1).map(([x, y], i) =>
    Math.hypot((x - points[i][0]) * 0.9, y - points[i][1]));
  let remaining = lengths.reduce((sum, n) => sum + n, 0) * progress;
  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i] || i === lengths.length - 1) {
      const t = lengths[i] ? Math.min(1, remaining / lengths[i]) : 1;
      const [x, y] = points[i];
      return { index: i, point: [x + (points[i + 1][0] - x) * t, y + (points[i + 1][1] - y) * t] as RoutePoint };
    }
    remaining -= lengths[i];
  }
  return { index: 0, point: points[0] };
}

export function routeFeatures(routes: ActiveRouteTrack[]): LineFeature[] {
  return routes.flatMap(({ waypoints, progress }) => {
    const { index, point } = routePosition(waypoints, progress);
    return [
      { covered: true, coordinates: [...waypoints.slice(0, index + 1), point] },
      { covered: false, coordinates: [point, ...waypoints.slice(index + 1)] },
    ].map(({ covered, coordinates }) => ({
      type: "Feature", properties: { covered }, geometry: { type: "LineString", coordinates },
    }));
  });
}

export function gridRoute(stops: RoutePoint[]): RoutePoint[] {
  return stops.flatMap(([x, y], i) => {
    if (i === 0) return [[x, y] as RoutePoint];
    const [previousX, previousY] = stops[i - 1];
    const junction = (previousX + x) / 2;
    return [[junction, previousY], [junction, y], [x, y]] as RoutePoint[];
  });
}

export function routeProgressLabel(route: ActiveRouteTrack) {
  if (route.progress >= 1) return "Arrived";
  const remaining = Math.round(route.totalDistanceM * (1 - route.progress));
  return `${Math.round(route.progress * 100)}% · ${remaining} m left · ${route.etaSeconds}s ETA`;
}

function approxDistanceM(points: RoutePoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const [lon1, lat1] = points[i - 1];
    const [lon2, lat2] = points[i];
    total += Math.hypot((lon2 - lon1) * 100500, (lat2 - lat1) * 111320);
  }
  return Math.max(120, Math.round(total));
}

export interface RouteIncidentLike {
  incidentId: string;
  type: string;
  status: string;
  lat: number;
  lon: number;
  assignedVolunteer?: { userId: string } | null;
  targetShelterId?: string | null;
  timeline?: Array<{ at: string; event: string }>;
}

export interface RouteCoordItem {
  lat: number;
  lon: number;
}

export function syncLiveRouteTracks(
  previous: ActiveRouteTrack[],
  incidents: RouteIncidentLike[],
  volunteers: Array<RouteCoordItem & { userId: string }>,
  shelters: Array<RouteCoordItem & { shelterId: string }>,
  onRoadUpgrade?: (incidentId: string, actorId: string, waypoints: RoutePoint[], totalDistanceM: number) => void
): ActiveRouteTrack[] {
  const prevMap = new Map(previous.map((item) => [`${item.incidentId}:${item.actorId}`, item]));
  const now = Date.now();
  const next: ActiveRouteTrack[] = [];

  for (const inc of incidents) {
    if ((inc.status !== "DISPATCHED" && inc.status !== "EN_ROUTE") || !inc.assignedVolunteer?.userId) continue;
    const actorId = inc.assignedVolunteer.userId;
    const existing = prevMap.get(`${inc.incidentId}:${actorId}`);
    if (existing) {
      next.push(existing);
      continue;
    }
    const vol = volunteers.find((v) => v.userId === actorId);
    const start: RoutePoint = vol ? [vol.lon, vol.lat] : [inc.lon - 0.004, inc.lat - 0.003];
    const target: RoutePoint = [inc.lon, inc.lat];
    const shelter = inc.targetShelterId ? shelters.find((s) => s.shelterId === inc.targetShelterId) : undefined;
    const stops: RoutePoint[] =
      inc.type === "UNHOUSED" && shelter
        ? [start, [shelter.lon, shelter.lat], target, [shelter.lon, shelter.lat]]
        : [start, target];
    const waypoints = gridRoute(stops);
    const totalDistanceM = approxDistanceM(waypoints);
    const durationSec = Math.max(18, Math.ceil(totalDistanceM / 14));
    const dispatchEntry = inc.timeline?.find((entry) => entry.event === "DISPATCHED");
    const elapsedSec = dispatchEntry ? Math.max(0, (now - Date.parse(dispatchEntry.at)) / 1000) : 0;
    const initialProgress = elapsedSec > 0 && elapsedSec < 120 ? Math.min(0.82, Math.max(0.08, elapsedSec / durationSec)) : 0.08;
    const track: ActiveRouteTrack = {
      incidentId: inc.incidentId,
      actorId,
      waypoints,
      progress: initialProgress,
      totalDistanceM,
      etaSeconds: Math.max(1, Math.ceil((1 - initialProgress) * durationSec)),
      startedAt: now - initialProgress * durationSec * 1000,
    };
    next.push(track);
    if (typeof window !== "undefined" && onRoadUpgrade) {
      void getSimulatedRoadRoute(stops).then((road) => {
        if (road) onRoadUpgrade(inc.incidentId, actorId, road.waypoints, road.totalDistanceM);
      });
    }
  }
  return next;
}

export function advanceLiveRouteTracks(tracks: ActiveRouteTrack[], nowMs = Date.now()): ActiveRouteTrack[] {
  let changed = false;
  const next = tracks.map((track) => {
    if (track.progress >= 1) return track;
    const durationSec = Math.max(18, Math.ceil(track.totalDistanceM / 14));
    const progress = Math.min(1, Math.max(0, (nowMs - track.startedAt) / (durationSec * 1000)));
    const etaSeconds = progress >= 1 ? 0 : Math.max(1, Math.ceil((1 - progress) * durationSec));
    if (Math.abs(progress - track.progress) < 0.002 && etaSeconds === track.etaSeconds) return track;
    changed = true;
    return { ...track, progress, etaSeconds };
  });
  return changed ? next : tracks;
}


interface RoadRoute { waypoints: RoutePoint[]; totalDistanceM: number }

export async function getSimulatedRoadRoute(stops: RoutePoint[]): Promise<RoadRoute | undefined> {
  const coordinates = stops.map((point) => point.map((value) => value.toFixed(4)).join(",")).join(";");
  const key = "frostpulse_patna_demo_road:" + coordinates;
  try {
    const cached = localStorage.getItem(key);
    if (cached) return JSON.parse(cached) as RoadRoute;
    const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${coordinates}?geometries=geojson&overview=simplified`, {
      signal: AbortSignal.timeout(1400),
    });
    if (!response.ok) return;
    const result = await response.json();
    const route = result.routes?.[0];
    const points: unknown = route?.geometry?.coordinates;
    if (!Array.isArray(points) || points.length < 2 || points.length > 1200 ||
      !points.every((point) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite)) ||
      !Number.isFinite(route?.distance) || route.distance <= 0) return;
    const data = { waypoints: points as RoutePoint[], totalDistanceM: route.distance };
    localStorage.setItem(key, JSON.stringify(data));
    return data;
  } catch {
    // The caller already has an offline route when routing or cache storage fails.
  }
}
