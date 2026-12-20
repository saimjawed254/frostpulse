"use client";

import { attachOfflineMapOnStyleError, createInteractiveMap, MAP_STYLE_URL, mapPixelRatio } from "@/lib/mapStyle";
import { routeFeatures, type ActiveRouteTrack } from "@/lib/simRoutes";
import { useEffect, useRef, useState, type MutableRefObject } from "react";
import maplibregl from "maplibre-gl";
import {
  lowPolyClinicSvg,
  lowPolyShelterSvg,
  lowPolySosGemSvg,
  lowPolyUnhousedSvg,
  lowPolyVanSvg,
  lowPolyVolunteerSvg,
} from "@/lib/lowPolyMarkers";
import type { WeatherGridPoint } from "@/lib/weatherApi";
import {
  isInJurisdiction,
  type Incident,
  type MapMemberPin,
  type MapVolunteer,
  type Shelter,
  type UserProfile,
  type Zone,
} from "@/types/frostpulse";

export interface MapActions {
  zoomIn: () => void;
  zoomOut: () => void;
  reset: () => void;
}

interface HoverTip {
  tag: string;
  title: string;
  meta: string;
  bgGradient: string;
  glowShadow: string;
  x: number;
  y: number;
}

interface PatnaTacticalMapProps {
  adminUser: UserProfile;
  zones: Zone[];
  weatherGrid: WeatherGridPoint[];
  shelters: Shelter[];
  volunteers: MapVolunteer[];
  members: MapMemberPin[];
  incidents: Incident[];
  demoRoutes?: ActiveRouteTrack[];
  selectedIncidentId: string | null;
  focusCoords?: { lat: number; lon: number; zoom: number } | null;
  showHeatmap?: boolean;
  mapActionsRef?: MutableRefObject<MapActions | null>;
  onSelectIncident: (inc: Incident) => void;
  onSelectZone: (zone: Zone) => void;
}

interface GeoFeatureCollection {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    properties: Record<string, unknown>;
    geometry: unknown;
  }>;
}

// Microclimate Ganga floodplain & open-belt offset + IDW from 35 live Open-Meteo grid points
function interpolateSubWardThermal(
  lat: number,
  lon: number,
  points: WeatherGridPoint[],
  zones: Zone[]
): { tempC: number; deltaT6h: number } {
  const src = points.length
    ? points
    : zones.map((z) => ({
      lat: z.lat,
      lon: z.lon,
      tempC: z.tempC,
      feelsLikeC: z.feelsLikeC,
      deltaT6h: z.deltaT6h,
      visibilityM: z.visibilityM,
    }));
  if (!src.length) return { tempC: 13.5, deltaT6h: -3.5 };

  let wSum = 0;
  let tSum = 0;
  let dSum = 0;
  for (const p of src) {
    const d2 = (lat - p.lat) ** 2 + (lon - p.lon) ** 2;
    if (d2 < 1e-8) return { tempC: p.tempC, deltaT6h: p.deltaT6h };
    const w = 1 / Math.pow(d2, 1.5);
    wSum += w;
    tSum += w * p.tempC;
    dSum += w * p.deltaT6h;
  }

  const distGanga = Math.abs(lat - 25.625);
  const riverCooling = distGanga < 0.025 ? -0.45 : 0;
  const urbanCoreWarming =
    Math.hypot(lat - 25.610, lon - 85.145) < 0.045 ? 0.35 : 0;

  return {
    tempC: Number((tSum / wSum + riverCooling + urbanCoreWarming).toFixed(2)),
    deltaT6h: Number((dSum / wSum).toFixed(2)),
  };
}

// Translucent Glacial Blue -> Soft Ice-White Quantile Priority Heatmap (balanced opacity so roads stay razor-sharp)
function priorityHeatStyle(
  priorityPct: number,
  tempC: number,
  deltaT6h: number
): { color: string; opacity: number } {
  if (tempC <= 7.5 || deltaT6h <= -10.0 || priorityPct >= 0.86) {
    return { color: "#bae6fd", opacity: 0.35 }; // Top 14% Extreme Cold -> Translucent Glacial Ice
  }
  if (priorityPct >= 0.65) {
    return { color: "#38bdf8", opacity: 0.27 }; // 65-86th pct Severe Chill -> Frost Cyan
  }
  if (priorityPct >= 0.4) {
    return { color: "#0284c7", opacity: 0.2 }; // 40-65th pct Cool Watch -> Cobalt Blue
  }
  return { color: "#0f2947", opacity: 0.12 }; // Mildest baseline -> recedes cleanly into Blueprint Navy
}

function freeStagePadding(container: HTMLDivElement | null) {
  const w = container?.clientWidth ?? 1280;
  const h = container?.clientHeight ?? 800;
  if (w < 1024) {
    return { top: 72, bottom: Math.round(h * 0.24), left: 20, right: 20 };
  }
  return {
    top: 86,
    bottom: Math.round(Math.min(280, h * 0.34)),
    left: Math.round(Math.min(350, w * 0.25)),
    right: Math.round(Math.min(370, w * 0.27)),
  };
}

export default function PatnaTacticalMap({
  adminUser,
  zones,
  weatherGrid,
  shelters,
  volunteers,
  members,
  incidents,
  demoRoutes,
  selectedIncidentId,
  focusCoords,
  showHeatmap = true,
  mapActionsRef,
  onSelectIncident,
  onSelectZone,
}: PatnaTacticalMapProps) {
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const hoverCardRef = useRef<HTMLDivElement | null>(null);
  const hoverPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const baseGeoRef = useRef<{
    zones: GeoFeatureCollection;
    subZones: GeoFeatureCollection;
  } | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<number>(11.75);
  const [hoverTip, setHoverTip] = useState<HoverTip | null>(null);

  const detailTier = zoomLevel >= 13.0 ? 3 : zoomLevel >= 11.4 ? 2 : 1;
  const showMemberPins = zoomLevel >= 11.4;

  // Blueprint Blue Style: Deep navy base + ice-white/blue highways + dense blue street mesh & buildings
  const applyBlueprintBlueStyle = (map: maplibregl.Map, tier: number) => {
    const style = map.getStyle();
    if (!style?.layers) return;

    for (const layer of style.layers) {
      if (layer.id.startsWith("fp-")) continue;
      const id = layer.id;

      try {
        if (
          id.includes("shield") ||
          id.includes("highway-name") ||
          id.includes("poi") ||
          id.includes("aeroway") ||
          id.includes("rail")
        ) {
          map.setLayoutProperty(id, "visibility", "none");
          continue;
        }

        // Subtle deep-navy casing behind roads so bright arterials separate cleanly over frosted cold zones
        if (id.includes("casing") && layer.type === "line") {
          map.setLayoutProperty(id, "visibility", "visible");
          map.setPaintProperty(id, "line-color", "#040d1d");
          map.setPaintProperty(id, "line-opacity", 0.72);
          continue;
        }

        if (layer.type === "background") {
          map.setPaintProperty(id, "background-color", "#0f2947");
        } else if (id.includes("water") && layer.type === "fill") {
          map.setPaintProperty(id, "fill-color", "#08182d");
        } else if (id.includes("water") && layer.type === "line") {
          map.setPaintProperty(id, "line-color", "#3b82f6");
          map.setPaintProperty(id, "line-opacity", 0.45);
        } else if (
          layer.type === "fill" &&
          (id.includes("land") || id.includes("park") || id.includes("building")) &&
          !((layer.paint as Record<string, unknown> | undefined)?.["fill-pattern"])
        ) {
          map.setPaintProperty(id, "fill-color", id.includes("building") ? "#1b4470" : "#123052");
          map.setPaintProperty(id, "fill-opacity", id.includes("building") ? 0.65 : 0.45);
        } else if (
          layer.type === "line" &&
          (id.includes("road") || id.includes("bridge") || id.includes("tunnel"))
        ) {
          if (id.includes("motorway") || id.includes("trunk")) {
            map.setPaintProperty(id, "line-color", "#e0f2fe");
            map.setPaintProperty(id, "line-opacity", 0.92);
            map.setPaintProperty(id, "line-width", [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              1.05,
              13,
              1.9,
              16,
              3.0,
            ]);
          } else if (id.includes("primary")) {
            map.setPaintProperty(id, "line-color", "#bae6fd");
            map.setPaintProperty(id, "line-opacity", 0.8);
            map.setPaintProperty(id, "line-width", [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              0.75,
              13,
              1.35,
              16,
              2.2,
            ]);
          } else if (id.includes("secondary") || id.includes("tertiary")) {
            map.setPaintProperty(id, "line-color", "#2563eb");
            map.setPaintProperty(id, "line-opacity", 0.78);
            map.setPaintProperty(id, "line-width", [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              0.65,
              13,
              1.1,
              16,
              1.8,
            ]);
          } else {
            map.setPaintProperty(id, "line-color", "#1d4ed8");
            map.setPaintProperty(id, "line-opacity", 0.65);
            map.setPaintProperty(id, "line-width", [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              0.42,
              13,
              0.75,
              16,
              1.25,
            ]);
          }
        } else if (layer.type === "symbol") {
          const hasText = Boolean((layer.layout as Record<string, unknown> | undefined)?.["text-field"]);
          if (hasText) {
            map.setPaintProperty(id, "text-color", "#e2e8f0");
            map.setPaintProperty(id, "text-halo-color", "#040d1d");
            map.setPaintProperty(id, "text-opacity", tier >= 3 ? 0.72 : 0.48);
          }
        }
      } catch {
        // Ignore incompatible layers safely
      }
    }
  };

  useEffect(() => {
    if (mapUnavailable || !containerRef.current || mapRef.current) return;

    const map = createInteractiveMap({
      container: containerRef.current,
      style: MAP_STYLE_URL,
      center: [85.138, 25.596],
      zoom: 11.75,
      minZoom: 9.8,
      maxZoom: 17.5,
      pitch: 0,
      bearing: 0,
      pixelRatio: mapPixelRatio(),
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: false,
    });
    if (!map) {
      setMapUnavailable(true);
      return;
    }

    const canvas = map.getCanvas();
    const handleContextLost = () => setMapUnavailable(true);
    canvas.addEventListener("webglcontextlost", handleContextLost);

    if (mapActionsRef) {
      mapActionsRef.current = {
        zoomIn: () => map.easeTo({ zoom: Math.min(17.5, map.getZoom() + 0.85), duration: 250 }),
        zoomOut: () => map.easeTo({ zoom: Math.max(9.8, map.getZoom() - 0.85), duration: 250 }),
        reset: () =>
          map.flyTo({
            center: [85.138, 25.596],
            zoom: 11.75,
            padding: freeStagePadding(containerRef.current),
            duration: 600,
          }),
      };
    }

    map.on("zoomend", () => {
      const z = Number(map.getZoom().toFixed(2));
      setZoomLevel((prev) => {
        const prevTier = prev >= 13.0 ? 3 : prev >= 11.4 ? 2 : 1;
        const nextTier = z >= 13.0 ? 3 : z >= 11.4 ? 2 : 1;
        const prevPins = prev >= 11.4;
        const nextPins = z >= 11.4;
        return prevTier === nextTier && prevPins === nextPins ? prev : z;
      });
    });

    attachOfflineMapOnStyleError(map);
    map.on("load", async () => {
      const [boundaryRes, maskRes, zonesRes, subZonesRes] = await Promise.all([
        fetch("/geo/patna_boundary.geojson"),
        fetch("/geo/patna_outside_mask.geojson"),
        fetch("/geo/patna_zones.geojson"),
        fetch("/geo/patna_subzones.geojson"),
      ]);
      const boundaryGeo = (await boundaryRes.json()) as GeoFeatureCollection;
      const maskGeo = (await maskRes.json()) as GeoFeatureCollection;
      const zonesGeo = (await zonesRes.json()) as GeoFeatureCollection;
      const subZonesGeo = (await subZonesRes.json()) as GeoFeatureCollection;

      if (mapRef.current !== map) return;

      baseGeoRef.current = { zones: zonesGeo, subZones: subZonesGeo };

      map.addSource("fp-outside-mask", { type: "geojson", data: maskGeo as never });
      map.addSource("fp-boundary", { type: "geojson", data: boundaryGeo as never });
      map.addSource("fp-zones", { type: "geojson", data: zonesGeo as never });
      map.addSource("fp-subzones", { type: "geojson", data: subZonesGeo as never });
      map.addSource("fp-routes", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      const firstRoadLayer = map
        .getStyle()
        ?.layers?.find((l) => l.type === "line" && l.id.includes("road"))?.id;

      // Thermal IDW microclimate layer positioned cleanly beneath Blueprint roads
      map.addLayer(
        {
          id: "fp-subzones-heat",
          type: "fill",
          source: "fp-subzones",
          paint: {
            "fill-color": ["coalesce", ["get", "heatColor"], "#0f3460"],
            "fill-opacity": ["coalesce", ["get", "heatOpacity"], 0.36],
          },
        },
        firstRoadLayer
      );

      map.addLayer({
        id: "fp-subzones-line",
        type: "line",
        source: "fp-subzones",
        paint: {
          "line-color": ["coalesce", ["get", "lineColor"], "#38bdf8"],
          "line-width": 0.45,
          "line-opacity": ["coalesce", ["get", "lineOpacity"], 0.16],
        },
      });

      map.addLayer({
        id: "fp-zones-hit",
        type: "fill",
        source: "fp-zones",
        paint: { "fill-color": "#000000", "fill-opacity": 0.01 },
      });

      map.addLayer({
        id: "fp-zones-line",
        type: "line",
        source: "fp-zones",
        paint: {
          "line-color": ["coalesce", ["get", "lineColor"], "#60a5fa"],
          "line-width": ["coalesce", ["get", "lineWidth"], 1.3],
          "line-dasharray": [3, 2],
          "line-opacity": ["coalesce", ["get", "lineOpacity"], 0.58],
        },
      });

      // Gray out outside Patna cleanly
      map.addLayer({
        id: "fp-outside-fill",
        type: "fill",
        source: "fp-outside-mask",
        paint: { "fill-color": "#070b12", "fill-opacity": 0.84 },
      });

      map.addLayer({
        id: "fp-boundary-outline",
        type: "line",
        source: "fp-boundary",
        paint: {
          "line-color": "#bae6fd",
          "line-width": 1.6,
          "line-opacity": 0.72,
        },
      });

      map.addLayer({
        id: "fp-routes-line",
        type: "line",
        source: "fp-routes",
        paint: {
          "line-color": ["coalesce", ["get", "color"], "#22c55e"],
          "line-width": 3.2,
          "line-opacity": 0.95,
        },
      });

      map.addLayer({
        id: "fp-zones-label",
        type: "symbol",
        source: "fp-zones",
        layout: {
          "text-field": ["coalesce", ["get", "label"], ["get", "name"]],
          "text-size": 10.5,
          "text-letter-spacing": 0.08,
          "text-allow-overlap": false,
        },
        paint: {
          "text-color": ["coalesce", ["get", "labelColor"], "#e0f2fe"],
          "text-halo-color": "#030c18",
          "text-halo-width": 1.6,
        },
      });

      map.on("click", "fp-zones-hit", (ev) => {
        const props = ev.features?.[0]?.properties;
        if (!props || !props.inScope) return;
        const found = zones.find((z) => z.zoneId === props.zoneId);
        if (found) {
          onSelectZone(found);
          map.flyTo({ center: [found.lon, found.lat], zoom: 12.6, duration: 700 });
        }
      });

      applyBlueprintBlueStyle(map, 1);
      setMapReady(true);
    });

    mapRef.current = map;
    return () => {
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
      if (mapActionsRef) mapActionsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapUnavailable]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusCoords) return;
    map.flyTo({
      center: [focusCoords.lon, focusCoords.lat],
      zoom: focusCoords.zoom,
      padding: freeStagePadding(containerRef.current),
      duration: 700,
    });
  }, [focusCoords]);

  // Lightweight label opacity adjustment only when crossing detailTier thresholds
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const style = map.getStyle();
    if (!style?.layers) return;
    const targetOpacity = detailTier >= 3 ? 0.72 : 0.48;
    for (const layer of style.layers) {
      if (layer.id.startsWith("fp-") || layer.type !== "symbol") continue;
      if ((layer.layout as Record<string, unknown> | undefined)?.["text-field"]) {
        try {
          map.setPaintProperty(layer.id, "text-opacity", targetOpacity);
        } catch {
          // Ignore unsupported symbol layers
        }
      }
    }
  }, [mapReady, detailTier]);

  // Thermal grid + ward boundary GeoJSON (only runs on weather/jurisdiction/heatmap/tier changes)
  useEffect(() => {
    const map = mapRef.current;
    const baseGeo = baseGeoRef.current;
    if (!map || !mapReady || !baseGeo) return;

    const zoneMap = new Map(zones.map((z) => [z.zoneId, z]));

    const sortedZonesByCold = [...zones].sort((a, b) => a.tempC - b.tempC);
    const coldTopIds = new Set(
      sortedZonesByCold
        .slice(0, Math.max(2, Math.ceil(sortedZonesByCold.length * 0.3)))
        .map((z) => z.zoneId)
    );

    const enrichedZones: GeoFeatureCollection = {
      type: "FeatureCollection",
      features: baseGeo.zones.features.map((feat) => {
        const zoneId = String(feat.properties.zoneId);
        const z = zoneMap.get(zoneId);
        const inScope =
          adminUser.adminTier === "CAMP"
            ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === zoneId)
            : isInJurisdiction({ zoneId }, adminUser);
        const isFreezeZone = Boolean(
          z && (z.riskLevel === "CRITICAL" || coldTopIds.has(zoneId) || z.tempC <= 7.5)
        );
        return {
          ...feat,
          properties: {
            ...feat.properties,
            inScope,
            lineColor: !inScope ? "#1e293b" : isFreezeZone ? "#e0f2fe" : "#60a5fa",
            lineWidth: inScope ? (isFreezeZone ? 1.85 : 1.2) : 0.8,
            lineOpacity: inScope ? (isFreezeZone ? 0.78 : 0.55) : 0.16,
            label: z
              ? `${z.name.split(" ")[0].toUpperCase()} · ${z.tempC}°C`
              : String(feat.properties.name),
            labelColor: !inScope ? "#334155" : isFreezeZone ? "#f0f9ff" : "#bae6fd",
          },
        };
      }),
    };

    // Interpolate all project sectors first, then rank via Quantile Priority Score (55% steep ΔT6h + 45% chill)
    const rawSubZones = baseGeo.subZones.features.map((feat) => {
      const zoneId = String(feat.properties.zoneId);
      const cLat = Number(feat.properties.centerLat ?? 25.61);
      const cLon = Number(feat.properties.centerLon ?? 85.145);
      const inScope =
        adminUser.adminTier === "CAMP"
          ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === zoneId)
          : isInJurisdiction({ zoneId }, adminUser);
      const interp = interpolateSubWardThermal(cLat, cLon, weatherGrid, zones);
      return { feat, inScope, interp };
    });

    const inScopeSamples = rawSubZones.filter((item) => item.inScope);
    const totalSamples = Math.max(1, inScopeSamples.length);
    const sortedByTemp = [...inScopeSamples].sort((a, b) => a.interp.tempC - b.interp.tempC);
    const sortedByDrop = [...inScopeSamples].sort((a, b) => a.interp.deltaT6h - b.interp.deltaT6h);
    const tempRankMap = new Map(sortedByTemp.map((item, idx) => [item.feat, 1 - idx / totalSamples]));
    const dropRankMap = new Map(sortedByDrop.map((item, idx) => [item.feat, 1 - idx / totalSamples]));

    const rawPriorityList = inScopeSamples
      .map((item) => ({
        feat: item.feat,
        score:
          0.55 * (dropRankMap.get(item.feat) ?? 0.5) +
          0.45 * (tempRankMap.get(item.feat) ?? 0.5),
      }))
      .sort((a, b) => a.score - b.score);
    const quantileMap = new Map(
      rawPriorityList.map((item, idx) => [item.feat, idx / Math.max(1, rawPriorityList.length - 1)])
    );

    const enrichedSubZones: GeoFeatureCollection = {
      type: "FeatureCollection",
      features: rawSubZones.map(({ feat, inScope, interp }) => {
        const pct = quantileMap.get(feat) ?? 0.5;
        const heat = priorityHeatStyle(pct, interp.tempC, interp.deltaT6h);
        return {
          ...feat,
          properties: {
            ...feat.properties,
            heatColor: !inScope ? "#090d14" : showHeatmap ? heat.color : "#0f2947",
            heatOpacity: !inScope ? 0.72 : showHeatmap ? heat.opacity : 0.08,
            lineColor: inScope ? "#38bdf8" : "#1e293b",
            lineOpacity: detailTier >= 2 ? (inScope ? 0.24 : 0.06) : inScope ? 0.1 : 0.03,
          },
        };
      }),
    };

    (map.getSource("fp-zones") as maplibregl.GeoJSONSource)?.setData(enrichedZones as never);
    (map.getSource("fp-subzones") as maplibregl.GeoJSONSource)?.setData(enrichedSubZones as never);
  }, [adminUser, zones, weatherGrid, shelters, mapReady, detailTier, showHeatmap]);

  // Active dispatch route lines (lightweight, decoupled from weather IDW math)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    if (demoRoutes) {
      (map.getSource("fp-routes") as maplibregl.GeoJSONSource)?.setData({
        type: "FeatureCollection",
        features: routeFeatures(demoRoutes).map((feature) => ({
          ...feature, properties: { color: feature.properties.covered ? "#93c5fd" : "#4ade80" },
        })),
      });
      return;
    }
    const dispatchLines: GeoFeatureCollection = {
      type: "FeatureCollection",
      features: incidents
        .filter((inc) => inc.assignedVolunteer || inc.targetShelterId)
        .flatMap((inc) => {
          const inScope = isInJurisdiction(
            { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
            adminUser
          );
          if (!inScope) return [];
          const lines: GeoFeatureCollection["features"] = [];
          const vol = inc.assignedVolunteer
            ? volunteers.find((v) => v.userId === inc.assignedVolunteer?.userId)
            : null;
          const shl = inc.targetShelterId
            ? shelters.find((s) => s.shelterId === inc.targetShelterId)
            : null;
          if (vol && shl) {
            lines.push({
              type: "Feature",
              properties: { color: "#fbbf24" },
              geometry: { type: "LineString", coordinates: [[shl.lon, shl.lat], [vol.lon, vol.lat]] },
            });
          }
          if (vol) {
            lines.push({
              type: "Feature",
              properties: { color: inc.incidentId === selectedIncidentId ? "#ef4444" : "#22c55e" },
              geometry: { type: "LineString", coordinates: [[vol.lon, vol.lat], [inc.lon, inc.lat]] },
            });
          }
          return lines;
        }),
    };

    (map.getSource("fp-routes") as maplibregl.GeoJSONSource)?.setData(dispatchLines as never);
  }, [adminUser, incidents, volunteers, shelters, selectedIncidentId, mapReady, demoRoutes]);

  // Tactical DOM markers (rebuilt only on entity/selection/threshold changes, never every smooth zoom step)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const addMarker = (lon: number, lat: number, el: HTMLElement) => {
      const m = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([lon, lat]).addTo(map);
      markersRef.current.push(m);
    };

    const showHover = (ev: MouseEvent, tip: Omit<HoverTip, "x" | "y">) => {
      hoverPosRef.current = { x: ev.clientX, y: ev.clientY };
      setHoverTip({ ...tip, x: ev.clientX, y: ev.clientY });
    };

    // Shelters & Clinics
    for (const s of shelters) {
      const inScope = isInJurisdiction({ zoneId: s.zoneId, shelterId: s.shelterId }, adminUser);
      const isClinic = s.type === "CLINIC";
      const el = document.createElement("div");
      el.style.pointerEvents = inScope ? "auto" : "none";
      el.style.opacity = inScope ? "1" : "0.14";
      el.onmouseenter = (ev) =>
        inScope &&
        showHover(ev, {
          tag: isClinic ? "24×7 Clinic" : "Night Shelter",
          title: s.name,
          meta: `${s.bedsOpen}/${s.bedsTotal} beds · ${s.blanketsOpen} blankets`,
          bgGradient: isClinic
            ? "linear-gradient(135deg, rgba(226, 232, 240, 0.34), rgba(30, 41, 59, 0.92))"
            : "linear-gradient(135deg, rgba(6, 78, 59, 0.86), rgba(6, 24, 20, 0.92))",
          glowShadow: isClinic
            ? "0 10px 26px rgba(248, 250, 252, 0.22)"
            : "0 10px 26px rgba(16, 185, 129, 0.28)",
        });
      el.onmouseleave = () => setHoverTip(null);
      el.innerHTML = isClinic ? lowPolyClinicSvg(inScope) : lowPolyShelterSvg(inScope);
      addMarker(s.lon, s.lat, el);
    }

    // Citizens / Seniors (at zoom >= 11.4)
    if (showMemberPins) {
      for (const m of members) {
        const inScope = isInJurisdiction({ zoneId: m.zoneId }, adminUser);
        const el = document.createElement("div");
        el.style.pointerEvents = inScope ? "auto" : "none";
        el.style.opacity = inScope ? "0.75" : "0.08";
        el.onmouseenter = (ev) =>
          inScope &&
          showHover(ev, {
            tag: "Resident",
            title: `${m.name} (${m.age}y)`,
            meta: m.riskTag,
            bgGradient: "linear-gradient(135deg, rgba(30, 41, 59, 0.84), rgba(10, 16, 28, 0.90))",
            glowShadow: "0 10px 26px rgba(2, 8, 18, 0.55)",
          });
        el.onmouseleave = () => setHoverTip(null);
        el.innerHTML = `<div class="h-1.5 w-1.5 rounded-full ${inScope ? "bg-sky-300" : "bg-slate-800"}"></div>`;
        addMarker(m.lon, m.lat, el);
      }
    }

    // Relief Drivers & Volunteers
    for (const v of volunteers) {
      const inScope = isInJurisdiction({ zoneId: v.zoneId }, adminUser);
      const isDriver = v.unitRole === "RELIEF_DRIVER";
      const assignedInc = incidents.find(
        (inc) =>
          inc.status !== "RESOLVED" &&
          inc.status !== "DECLINED" &&
          (inc.incidentId === v.activeIncidentId || inc.assignedVolunteer?.userId === v.userId)
      );
      const isEnRoute = Boolean(assignedInc);
      const statusLabel = assignedInc
        ? `En Route → ${assignedInc.reporterName}`
        : v.activeIncidentId
          ? "Dispatched"
          : v.available
            ? "Standby"
            : "Busy";
      const el = document.createElement("div");
      el.className = isEnRoute && inScope ? "cursor-pointer" : "";
      el.style.pointerEvents = inScope ? "auto" : "none";
      el.style.opacity = inScope ? "1" : "0.14";
      if (isEnRoute && inScope && assignedInc) {
        el.onclick = (ev) => {
          ev.stopPropagation();
          onSelectIncident(assignedInc);
        };
      }
      el.onmouseenter = (ev) =>
        inScope &&
        showHover(ev, {
          tag: isEnRoute ? "En Route to Victim" : isDriver ? "Relief Driver" : "Volunteer",
          title: v.name,
          meta: `${statusLabel}${v.vehicle ? ` · ${v.vehicle}` : ""}`,
          bgGradient: isEnRoute
            ? "linear-gradient(135deg, rgba(6, 95, 70, 0.92), rgba(6, 24, 32, 0.94))"
            : isDriver
              ? "linear-gradient(135deg, rgba(154, 52, 18, 0.86), rgba(30, 14, 8, 0.92))"
              : "linear-gradient(135deg, rgba(134, 25, 143, 0.86), rgba(28, 8, 32, 0.92))",
          glowShadow: isEnRoute
            ? "0 10px 26px rgba(52, 211, 153, 0.36)"
            : isDriver
              ? "0 10px 26px rgba(249, 115, 22, 0.28)"
              : "0 10px 26px rgba(217, 70, 239, 0.28)",
        });
      el.onmouseleave = () => setHoverTip(null);

      const iconHtml = isDriver ? lowPolyVanSvg(inScope, !v.available || isEnRoute) : lowPolyVolunteerSvg(inScope);
      if (isEnRoute && inScope && assignedInc) {
        const wrapper = document.createElement("div");
        wrapper.className = "relative flex flex-col items-center";

        const beacon = document.createElement("div");
        beacon.className = "relative flex items-center justify-center";
        beacon.innerHTML = `<span class="absolute h-9 w-9 animate-ping rounded-full bg-emerald-400/50"></span><span class="absolute h-7 w-7 rounded-full border border-emerald-300/80 bg-emerald-500/20"></span><span class="relative">${iconHtml}</span>`;

        const pill = document.createElement("div");
        pill.className =
          "mt-1 flex items-center gap-1 whitespace-nowrap rounded-full border border-emerald-400/45 bg-[#061824]/92 px-2 py-0.5 text-[9.5px] font-medium text-emerald-100 shadow-[0_6px_16px_rgba(2,8,18,0.65)] backdrop-blur-sm";
        const dot = document.createElement("span");
        dot.className = "h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400";
        const text = document.createElement("span");
        const volShort = v.name.split(" ")[0];
        const victimShort = assignedInc.reporterName.split(" (")[0];
        text.textContent = `${volShort} → ${victimShort}`;
        pill.append(dot, text);

        wrapper.append(beacon, pill);
        el.appendChild(wrapper);
      } else {
        el.innerHTML = iconHtml;
      }
      addMarker(v.lon, v.lat, el);
    }

    // Active Incidents (Tier-1 SOS pings crimson; Tier-2 Unhoused outreach stays steady amber without alarm ping)
    for (const inc of incidents) {
      const inScope = isInJurisdiction(
        { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
        adminUser
      );
      const isSelected = inc.incidentId === selectedIncidentId;
      const isUnhoused = inc.type === "UNHOUSED";
      const el = document.createElement("div");
      el.className = inScope ? "cursor-pointer" : "pointer-events-none";
      el.style.opacity = inScope ? "1" : "0.18";
      el.onclick = (e) => {
        e.stopPropagation();
        if (inScope) onSelectIncident(inc);
      };
      el.onmouseenter = (ev) =>
        inScope &&
        showHover(ev, {
          tag: isUnhoused ? "Outreach Notice" : inc.type,
          title: `${inc.reporterName} · ${inc.zoneName}`,
          meta: isUnhoused
            ? `Shelter/Blanket · ${inc.status}`
            : `${inc.status} · Sev ${inc.triage.severityScore}/10`,
          bgGradient: isUnhoused
            ? "linear-gradient(135deg, rgba(133, 77, 14, 0.86), rgba(26, 18, 6, 0.92))"
            : "linear-gradient(135deg, rgba(127, 29, 29, 0.86), rgba(24, 10, 18, 0.90))",
          glowShadow: isUnhoused
            ? "0 10px 26px rgba(234, 179, 8, 0.28)"
            : "0 10px 26px rgba(239, 68, 68, 0.30)",
        });
      el.onmouseleave = () => setHoverTip(null);

      if (isUnhoused) {
        // Calm Tier-2 3D Amber Diamond outreach pin (no frantic siren ring)
        el.innerHTML = `
          <div class="relative flex items-center justify-center">
            ${isSelected ? `<span class="fp-reticle-spin absolute h-7 w-7 rounded-full border border-dashed border-amber-200/80"></span>` : ""}
            ${lowPolyUnhousedSvg(inScope)}
          </div>
        `;
      } else {
        el.innerHTML = `
          <div class="relative flex items-center justify-center">
            ${inScope && inc.status !== "RESOLVED" ? `<span class="absolute h-10 w-10 animate-ping rounded-full bg-[#ff3b30]/55"></span><span class="absolute h-7 w-7 rounded-full border border-red-400/75 bg-red-500/20"></span>` : ""}
            ${isSelected ? `<span class="fp-reticle-spin absolute h-11 w-11 rounded-full border border-dashed border-white/85"></span>` : ""}
            <span class="relative">${lowPolySosGemSvg(inScope)}</span>
          </div>
        `;
      }
      addMarker(inc.lon, inc.lat, el);
    }
  }, [
    adminUser,
    shelters,
    volunteers,
    members,
    incidents,
    selectedIncidentId,
    mapReady,
    showMemberPins,
    onSelectIncident,
  ]);

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-[#08182d]"
      onMouseMove={(ev) => {
        if (!hoverTip || !hoverCardRef.current) return;
        hoverPosRef.current = { x: ev.clientX, y: ev.clientY };
        const left = ev.clientX > window.innerWidth - 220 ? ev.clientX - 205 : ev.clientX + 14;
        const top = ev.clientY > window.innerHeight - 75 ? ev.clientY - 56 : ev.clientY + 12;
        hoverCardRef.current.style.transform = `translate3d(${left}px, ${top}px, 0)`;
      }}
    >
      {mapUnavailable ? (
        <div role="status" className="grid h-full place-content-center p-5 text-center text-sm text-slate-300">
          Interactive map unavailable. The command controls are still available.
        </div>
      ) : <div ref={containerRef} className="h-full w-full" />}

      {/* Slim gradient-morphism cursor-anchored hover card updated via GPU transform (0 React renders per move) */}
      {hoverTip && typeof window !== "undefined" && (
        <div
          ref={hoverCardRef}
          style={{
            transform: `translate3d(${
              hoverTip.x > window.innerWidth - 220 ? hoverTip.x - 205 : hoverTip.x + 14
            }px, ${
              hoverTip.y > window.innerHeight - 75 ? hoverTip.y - 56 : hoverTip.y + 12
            }px, 0)`,
            background: hoverTip.bgGradient,
            boxShadow: hoverTip.glowShadow,
          }}
          className="pointer-events-none fixed top-0 left-0 z-40 max-w-[196px] rounded-xl px-2.5 py-1.5 backdrop-blur-md will-change-transform"
        >
          <div className="flex items-center justify-between gap-2 text-[9.5px] font-medium text-white/70">
            <span className="truncate uppercase tracking-wider">{hoverTip.tag}</span>
          </div>
          <p className="truncate text-[11.5px] font-medium text-white">{hoverTip.title}</p>
          <p className="truncate text-[10px] font-light text-white/75">{hoverTip.meta}</p>
        </div>
      )}
    </div>
  );
}
