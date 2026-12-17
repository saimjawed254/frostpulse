"use client";

import { useEffect, useRef, useState, type MutableRefObject } from "react";
import maplibregl from "maplibre-gl";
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

interface DelhiTacticalMapProps {
  adminUser: UserProfile;
  zones: Zone[];
  weatherGrid: WeatherGridPoint[];
  shelters: Shelter[];
  volunteers: MapVolunteer[];
  members: MapMemberPin[];
  incidents: Incident[];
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

// Microclimate Yamuna floodplain & open-belt offset + IDW from 35 live Open-Meteo grid points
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

  const distYamuna = Math.abs(lon - 77.245);
  const riverCooling = distYamuna < 0.025 ? -0.45 : 0;
  const urbanCoreWarming =
    Math.hypot(lat - 28.64, lon - 77.21) < 0.045 ? 0.35 : 0;

  return {
    tempC: Number((tSum / wSum + riverCooling + urbanCoreWarming).toFixed(2)),
    deltaT6h: Number((dSum / wSum).toFixed(2)),
  };
}

// Blueprint Blue + Cold-Snap Crimson thermal scale sitting cleanly beneath the blue road & building mesh
function thermalRampColor(tempC: number, deltaT6h: number, minT: number, maxT: number): string {
  if (tempC <= 7.5 || deltaT6h <= -10.0) return "#b91c1c"; // Cold-snap crimson alert
  const span = Math.max(0.8, maxT - minT);
  const norm = Math.max(0, Math.min(1, (tempC - minT) / span));
  if (norm < 0.28) return "#1d4ed8"; // Coldest micro-pocket (deep electric blue)
  if (norm < 0.55) return "#0284c7"; // Cool sector (sky blue)
  if (norm < 0.8) return "#0f3460";  // Moderate urban core (midnight blue)
  return "#1e293b";                  // Warmest core
}

export default function DelhiTacticalMap({
  adminUser,
  zones,
  weatherGrid,
  shelters,
  volunteers,
  members,
  incidents,
  selectedIncidentId,
  focusCoords,
  showHeatmap = true,
  mapActionsRef,
  onSelectIncident,
  onSelectZone,
}: DelhiTacticalMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const baseGeoRef = useRef<{
    zones: GeoFeatureCollection;
    subZones: GeoFeatureCollection;
  } | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<number>(11.3);
  const [hoverTip, setHoverTip] = useState<HoverTip | null>(null);

  const detailTier = zoomLevel >= 13.0 ? 3 : zoomLevel >= 11.4 ? 2 : 1;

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
          id.includes("rail") ||
          id.includes("casing")
        ) {
          map.setLayoutProperty(id, "visibility", "none");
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
            map.setPaintProperty(id, "line-color", "#7dd3fc");
            map.setPaintProperty(id, "line-opacity", 0.68);
            map.setPaintProperty(id, "line-width", [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              0.55,
              13,
              0.95,
              16,
              1.6,
            ]);
          } else {
            map.setPaintProperty(id, "line-color", "#60a5fa");
            map.setPaintProperty(id, "line-opacity", 0.52);
            map.setPaintProperty(id, "line-width", [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              0.38,
              13,
              0.68,
              16,
              1.15,
            ]);
          }
        } else if (layer.type === "symbol") {
          const hasText = Boolean((layer.layout as Record<string, unknown> | undefined)?.["text-field"]);
          if (hasText) {
            map.setPaintProperty(id, "text-color", "#dbeafe");
            map.setPaintProperty(id, "text-halo-color", "#08182d");
            map.setPaintProperty(id, "text-opacity", tier >= 3 ? 0.65 : 0.38);
          }
        }
      } catch {
        // Ignore incompatible layers safely
      }
    }
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [77.12, 28.64],
      zoom: 11.3,
      minZoom: 9.8,
      maxZoom: 17.5,
      pitch: 0,
      bearing: 0,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: false,
    });

    if (mapActionsRef) {
      mapActionsRef.current = {
        zoomIn: () => map.easeTo({ zoom: Math.min(17.5, map.getZoom() + 0.85), duration: 250 }),
        zoomOut: () => map.easeTo({ zoom: Math.max(9.8, map.getZoom() - 0.85), duration: 250 }),
        reset: () => map.flyTo({ center: [77.12, 28.64], zoom: 11.3, duration: 600 }),
      };
    }

    map.on("zoomend", () => {
      setZoomLevel(Number(map.getZoom().toFixed(2)));
    });

    map.on("load", async () => {
      const [boundaryRes, maskRes, zonesRes, subZonesRes] = await Promise.all([
        fetch("/geo/delhi_boundary.geojson"),
        fetch("/geo/delhi_outside_mask.geojson"),
        fetch("/geo/delhi_zones.geojson"),
        fetch("/geo/delhi_subzones.geojson"),
      ]);
      const boundaryGeo = (await boundaryRes.json()) as GeoFeatureCollection;
      const maskGeo = (await maskRes.json()) as GeoFeatureCollection;
      const zonesGeo = (await zonesRes.json()) as GeoFeatureCollection;
      const subZonesGeo = (await subZonesRes.json()) as GeoFeatureCollection;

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

      // Gray out outside NCT Delhi cleanly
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
          "line-width": 2.4,
          "line-dasharray": [2, 1.5],
          "line-opacity": 0.92,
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
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusCoords) return;
    map.flyTo({
      center: [focusCoords.lon, focusCoords.lat],
      zoom: focusCoords.zoom,
      duration: 700,
    });
  }, [focusCoords]);

  useEffect(() => {
    const map = mapRef.current;
    const baseGeo = baseGeoRef.current;
    if (!map || !mapReady || !baseGeo) return;

    applyBlueprintBlueStyle(map, detailTier);

    const zoneMap = new Map(zones.map((z) => [z.zoneId, z]));
    const temps = (weatherGrid.length ? weatherGrid : zones).map((p) => p.tempC);
    const minT = temps.length ? Math.min(...temps) : 6;
    const maxT = temps.length ? Math.max(...temps) : 16;

    const enrichedZones: GeoFeatureCollection = {
      type: "FeatureCollection",
      features: baseGeo.zones.features.map((feat) => {
        const zoneId = String(feat.properties.zoneId);
        const z = zoneMap.get(zoneId);
        const inScope =
          adminUser.adminTier === "CAMP"
            ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === zoneId)
            : isInJurisdiction({ zoneId }, adminUser);
        const isCritical = z ? z.riskLevel === "CRITICAL" : false;
        return {
          ...feat,
          properties: {
            ...feat.properties,
            inScope,
            lineColor: !inScope ? "#1e293b" : isCritical ? "#ef4444" : "#60a5fa",
            lineWidth: inScope ? (isCritical ? 1.9 : 1.3) : 0.8,
            lineOpacity: inScope ? 0.65 : 0.16,
            label: z
              ? `${z.name.split(" ")[0].toUpperCase()} · ${z.tempC}°C`
              : String(feat.properties.name),
            labelColor: !inScope ? "#334155" : isCritical ? "#fca5a5" : "#e0f2fe",
          },
        };
      }),
    };

    const enrichedSubZones: GeoFeatureCollection = {
      type: "FeatureCollection",
      features: baseGeo.subZones.features.map((feat) => {
        const zoneId = String(feat.properties.zoneId);
        const cLat = Number(feat.properties.centerLat ?? 28.65);
        const cLon = Number(feat.properties.centerLon ?? 77.2);
        const inScope =
          adminUser.adminTier === "CAMP"
            ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === zoneId)
            : isInJurisdiction({ zoneId }, adminUser);
        const interp = interpolateSubWardThermal(cLat, cLon, weatherGrid, zones);
        return {
          ...feat,
          properties: {
            ...feat.properties,
            heatColor: !inScope
              ? "#090d14"
              : showHeatmap
                ? thermalRampColor(interp.tempC, interp.deltaT6h, minT, maxT)
                : "#0f2947",
            heatOpacity: !inScope ? 0.72 : showHeatmap ? 0.36 : 0.08,
            lineColor: inScope ? "#38bdf8" : "#1e293b",
            lineOpacity: detailTier >= 2 ? (inScope ? 0.24 : 0.06) : inScope ? 0.1 : 0.03,
          },
        };
      }),
    };

    const routeFeatures: GeoFeatureCollection = {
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

    (map.getSource("fp-zones") as maplibregl.GeoJSONSource)?.setData(enrichedZones as never);
    (map.getSource("fp-subzones") as maplibregl.GeoJSONSource)?.setData(enrichedSubZones as never);
    (map.getSource("fp-routes") as maplibregl.GeoJSONSource)?.setData(routeFeatures as never);

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const addMarker = (lon: number, lat: number, el: HTMLElement) => {
      const m = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([lon, lat]).addTo(map);
      markersRef.current.push(m);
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
        setHoverTip({
          tag: isClinic ? "24×7 Clinic" : "Night Shelter",
          title: s.name,
          meta: `${s.bedsOpen}/${s.bedsTotal} beds · ${s.blanketsOpen} blankets`,
          bgGradient: isClinic
            ? "linear-gradient(135deg, rgba(127, 29, 29, 0.82), rgba(24, 10, 18, 0.88))"
            : "linear-gradient(135deg, rgba(6, 78, 59, 0.82), rgba(8, 22, 20, 0.88))",
          glowShadow: isClinic
            ? "0 10px 26px rgba(239, 68, 68, 0.26)"
            : "0 10px 26px rgba(52, 211, 153, 0.22)",
          x: ev.clientX,
          y: ev.clientY,
        });
      el.onmouseleave = () => setHoverTip(null);
      const dotColor = !inScope ? "#334155" : isClinic ? "#ef4444" : "#fbbf24";
      el.innerHTML = `<div style="border-color:${dotColor};background:rgba(8,24,45,0.88)" class="flex h-4 w-4 items-center justify-center rounded-sm border text-[8px] font-bold text-sky-100 shadow-md">${isClinic ? "H" : "S"}</div>`;
      addMarker(s.lon, s.lat, el);
    }

    // Citizens / Seniors (at zoom >= 11.4)
    if (zoomLevel >= 11.4) {
      for (const m of members) {
        const inScope = isInJurisdiction({ zoneId: m.zoneId }, adminUser);
        const el = document.createElement("div");
        el.style.pointerEvents = inScope ? "auto" : "none";
        el.style.opacity = inScope ? "0.75" : "0.08";
        el.onmouseenter = (ev) =>
          inScope &&
          setHoverTip({
            tag: "Resident",
            title: `${m.name} (${m.age}y)`,
            meta: m.riskTag,
            bgGradient: "linear-gradient(135deg, rgba(30, 41, 59, 0.84), rgba(10, 16, 28, 0.90))",
            glowShadow: "0 10px 26px rgba(2, 8, 18, 0.55)",
            x: ev.clientX,
            y: ev.clientY,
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
      const statusLabel = v.activeIncidentId
        ? "Dispatched"
        : v.available
          ? "Standby"
          : "Busy";
      const el = document.createElement("div");
      el.style.pointerEvents = inScope ? "auto" : "none";
      el.style.opacity = inScope ? "1" : "0.14";
      el.onmouseenter = (ev) =>
        inScope &&
        setHoverTip({
          tag: isDriver ? "Relief Driver" : "Volunteer",
          title: v.name,
          meta: `${statusLabel}${v.vehicle ? ` · ${v.vehicle}` : ""}`,
          bgGradient: "linear-gradient(135deg, rgba(12, 74, 110, 0.84), rgba(8, 22, 38, 0.90))",
          glowShadow: "0 10px 26px rgba(56, 189, 248, 0.24)",
          x: ev.clientX,
          y: ev.clientY,
        });
      el.onmouseleave = () => setHoverTip(null);

      if (isDriver) {
        const bg = !inScope ? "#334155" : !v.available ? "#f59e0b" : "#38bdf8";
        el.innerHTML = `<div style="border-color:${bg};background:rgba(8,24,45,0.92);color:${bg}" class="rounded border px-1 py-0.5 font-mono text-[8px] font-bold shadow">DRV</div>`;
      } else {
        el.innerHTML = `<div class="h-2 w-2 rounded-full ${inScope ? "bg-cyan-300 ring-2 ring-cyan-400/25" : "bg-slate-800"}"></div>`;
      }
      addMarker(v.lon, v.lat, el);
    }

    // Active Incidents with tactical callout reticle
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
        setHoverTip({
          tag: inc.type,
          title: `${inc.reporterName} · ${inc.zoneName}`,
          meta: `${inc.status} · Sev ${inc.triage.severityScore}/10`,
          bgGradient: isUnhoused
            ? "linear-gradient(135deg, rgba(120, 68, 12, 0.84), rgba(24, 16, 10, 0.90))"
            : "linear-gradient(135deg, rgba(127, 29, 29, 0.84), rgba(24, 10, 18, 0.90))",
          glowShadow: isUnhoused
            ? "0 10px 26px rgba(245, 158, 11, 0.24)"
            : "0 10px 26px rgba(239, 68, 68, 0.28)",
          x: ev.clientX,
          y: ev.clientY,
        });
      el.onmouseleave = () => setHoverTip(null);

      const ring = !inScope
        ? "border-slate-700 bg-slate-900"
        : inc.type === "UNHOUSED"
          ? "border-amber-400 bg-amber-500/25"
          : "border-red-500 bg-red-500/30";

      el.innerHTML = `
        <div class="relative flex items-center justify-center">
          ${inScope && inc.status !== "RESOLVED" ? `<span class="absolute h-7 w-7 animate-ping rounded-full ${inc.type === "UNHOUSED" ? "bg-amber-400/35" : "bg-red-500/40"}"></span>` : ""}
          ${isSelected ? `<span class="fp-reticle-spin absolute h-8 w-8 rounded-full border border-dashed border-sky-200/80"></span>` : ""}
          <span class="relative flex h-4 w-4 items-center justify-center rounded-full border-2 ${ring} shadow-lg">
            <span class="h-1.5 w-1.5 rounded-full ${inScope ? "bg-white" : "bg-slate-600"}"></span>
          </span>
        </div>
      `;
      addMarker(inc.lon, inc.lat, el);
    }
  }, [
    adminUser,
    zones,
    weatherGrid,
    shelters,
    volunteers,
    members,
    incidents,
    selectedIncidentId,
    mapReady,
    detailTier,
    zoomLevel,
    showHeatmap,
    onSelectIncident,
  ]);

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-[#08182d]"
      onMouseMove={(ev) => {
        if (hoverTip) {
          setHoverTip((prev) => (prev ? { ...prev, x: ev.clientX, y: ev.clientY } : null));
        }
      }}
    >
      <div ref={containerRef} className="h-full w-full" />

      {/* Slim gradient-morphism cursor-anchored hover card (matches Live Emergency aesthetic) */}
      {hoverTip && typeof window !== "undefined" && (
        <div
          style={{
            left:
              hoverTip.x > window.innerWidth - 220
                ? hoverTip.x - 205
                : hoverTip.x + 14,
            top:
              hoverTip.y > window.innerHeight - 75
                ? hoverTip.y - 56
                : hoverTip.y + 12,
            background: hoverTip.bgGradient,
            boxShadow: hoverTip.glowShadow,
          }}
          className="pointer-events-none fixed z-40 max-w-[196px] rounded-xl px-2.5 py-1.5 backdrop-blur-md"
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
