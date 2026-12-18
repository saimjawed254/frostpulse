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
