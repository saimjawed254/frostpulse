import type { Zone, ZoneRiskLevel } from "@/types/frostpulse";

export interface WeatherGridPoint {
  lat: number;
  lon: number;
  tempC: number;
  feelsLikeC: number;
  deltaT6h: number;
  visibilityM: number;
}

const CACHE_KEY = "frostpulse_openmeteo_grid_v1";
const CACHE_TTL_MS = 5 * 60 * 1000;

// 5x5 dense spatial grid spanning NCT Delhi (~4.5km spacing) + 10 Zone anchors = 35 real Open-Meteo points
const DELHI_GRID_COORDS: [number, number][] = [];
for (let r = 0; r < 5; r++) {
  for (let c = 0; c < 5; c++) {
    DELHI_GRID_COORDS.push([
      Number((28.48 + r * 0.085).toFixed(4)),
      Number((76.94 + c * 0.095).toFixed(4)),
    ]);
  }
}

interface OpenMeteoEntry {
  latitude: number;
  longitude: number;
  current?: {
    temperature_2m?: number;
    apparent_temperature?: number;
    visibility?: number;
  };
  hourly?: {
    temperature_2m?: number[];
  };
}

function computeRisk(tempC: number, deltaT6h: number, visibilityM: number): ZoneRiskLevel {
  if (tempC <= 7.0 || deltaT6h <= -10.0) return "CRITICAL";
  if (tempC <= 11.0 || deltaT6h <= -6.0 || visibilityM <= 250) return "WATCH";
  return "NORMAL";
}

export async function fetchLiveDelhiWeather(zones: Zone[]): Promise<{
  zones: Zone[];
  gridPoints: WeatherGridPoint[];
  source: "OPEN_METEO_LIVE" | "MOCK_FALLBACK";
}> {
  if (typeof window === "undefined") {
    return {
      zones,
      gridPoints: zones.map((z) => ({
        lat: z.lat,
        lon: z.lon,
        tempC: z.tempC,
        feelsLikeC: z.feelsLikeC,
        deltaT6h: z.deltaT6h,
        visibilityM: z.visibilityM,
      })),
      source: "MOCK_FALLBACK",
    };
  }

  // Check 5-minute cache first
  const cachedRaw = localStorage.getItem(CACHE_KEY);
  let rawEntries: OpenMeteoEntry[] | null = null;
  if (cachedRaw) {
    try {
      const parsed = JSON.parse(cachedRaw) as { fetchedAt: number; entries: OpenMeteoEntry[] };
      if (Date.now() - parsed.fetchedAt < CACHE_TTL_MS && Array.isArray(parsed.entries)) {
        rawEntries = parsed.entries;
      }
    } catch {
      // ignore corrupted cache
    }
  }

  if (!rawEntries) {
    try {
      const allCoords: [number, number][] = [
        ...zones.map((z) => [z.lat, z.lon] as [number, number]),
        ...DELHI_GRID_COORDS,
      ];
      const lats = allCoords.map(([la]) => la).join(",");
      const lons = allCoords.map(([, lo]) => lo).join(",");
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,apparent_temperature,visibility&hourly=temperature_2m&past_hours=6&forecast_hours=1&timezone=auto`;
      const res = await fetch(url);
      if (res.ok) {
        const json = await res.json();
        rawEntries = Array.isArray(json) ? (json as OpenMeteoEntry[]) : [json as OpenMeteoEntry];
        localStorage.setItem(CACHE_KEY, JSON.stringify({ fetchedAt: Date.now(), entries: rawEntries }));
      }
    } catch {
      // fallback silently to existing zone state
    }
  }

  if (!rawEntries || rawEntries.length < zones.length) {
    return {
      zones,
      gridPoints: zones.map((z) => ({
        lat: z.lat,
        lon: z.lon,
        tempC: z.tempC,
        feelsLikeC: z.feelsLikeC,
        deltaT6h: z.deltaT6h,
        visibilityM: z.visibilityM,
      })),
      source: "MOCK_FALLBACK",
    };
  }

  const nowIso = new Date().toISOString();
  const updatedZones: Zone[] = zones.map((z, idx) => {
    // Preserve Cold-Snap Simulator overrides when isSimulated is active
    if (z.isSimulated) return z;

    const entry = rawEntries![idx];
    const tempC = Number((entry?.current?.temperature_2m ?? z.tempC).toFixed(1));
    const feelsLikeC = Number((entry?.current?.apparent_temperature ?? z.feelsLikeC).toFixed(1));
    const visibilityM = Math.round(entry?.current?.visibility ?? z.visibilityM);
    const hourly = entry?.hourly?.temperature_2m?.filter((v) => typeof v === "number") ?? [];
    const history6h = hourly.length >= 6 ? hourly.slice(-6).map((v) => Number(v.toFixed(1))) : z.tempHistory6h;
    const peakOrStart = history6h.length ? Math.max(...history6h.slice(0, 4), history6h[0]) : tempC;
    const deltaT6h = Number((tempC - peakOrStart).toFixed(1));

    return {
      ...z,
      tempC,
      feelsLikeC,
      deltaT6h,
      visibilityM,
      fogWarning: visibilityM <= 200,
      riskLevel: computeRisk(tempC, deltaT6h, visibilityM),
      tempHistory6h: history6h,
      updatedAt: nowIso,
    };
  });

  const gridPoints: WeatherGridPoint[] = rawEntries.map((entry, idx) => {
    const coord =
      idx < updatedZones.length
        ? ([updatedZones[idx].lat, updatedZones[idx].lon] as [number, number])
        : DELHI_GRID_COORDS[idx - updatedZones.length] || [entry.latitude, entry.longitude];

    // If a Zone is actively simulated (Cold-Snap Demo), inject that override into its anchor point
    if (idx < updatedZones.length && updatedZones[idx].isSimulated) {
      const z = updatedZones[idx];
      return {
        lat: z.lat,
        lon: z.lon,
        tempC: z.tempC,
        feelsLikeC: z.feelsLikeC,
        deltaT6h: z.deltaT6h,
        visibilityM: z.visibilityM,
      };
    }

    const tempC = Number((entry?.current?.temperature_2m ?? 12).toFixed(1));
    const feelsLikeC = Number((entry?.current?.apparent_temperature ?? tempC - 1).toFixed(1));
    const visibilityM = Math.round(entry?.current?.visibility ?? 4000);
    const hourly = entry?.hourly?.temperature_2m?.filter((v) => typeof v === "number") ?? [];
    const refTemp = hourly.length ? Math.max(...hourly.slice(0, 4), hourly[0]) : tempC;
    return {
      lat: coord[0],
      lon: coord[1],
      tempC,
      feelsLikeC,
      deltaT6h: Number((tempC - refTemp).toFixed(1)),
      visibilityM,
    };
  });

  return { zones: updatedZones, gridPoints, source: "OPEN_METEO_LIVE" };
}
