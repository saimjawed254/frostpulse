"use client";

import { useEffect, useRef, useState } from "react";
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

interface DelhiTacticalMapProps {
  adminUser: UserProfile;
  zones: Zone[];
  weatherGrid: WeatherGridPoint[];
  weatherSource: string;
  shelters: Shelter[];
  volunteers: MapVolunteer[];
  members: MapMemberPin[];
  incidents: Incident[];
  selectedIncidentId: string | null;
  focusCoords?: { lat: number; lon: number; zoom: number } | null;
  showHeatmap?: boolean;
  onToggleHeatmap?: () => void;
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

// Restrained dark geospatial thermal tint so monochrome roads stay crystal-clear
function thermalRampColor(tempC: number, deltaT6h: number, minT: number, maxT: number): string {
  if (tempC <= 7.5 || deltaT6h <= -10.0) return "#991b1b"; // Cold-snap crimson alert
  const span = Math.max(0.8, maxT - minT);
  const norm = Math.max(0, Math.min(1, (tempC - minT) / span));
  if (norm < 0.28) return "#0e7490"; // Coldest micro-pocket (deep glacial teal)
  if (norm < 0.55) return "#1e3a5f"; // Cool sector
  if (norm < 0.8) return "#16202e";  // Moderate core
  return "#14181f";                  // Warmest core
}

export default function DelhiTacticalMap({
  adminUser,
  zones,
  weatherGrid,
  weatherSource,
  shelters,
  volunteers,
  members,
  incidents,
  selectedIncidentId,
  focusCoords,
  showHeatmap = true,
  onToggleHeatmap,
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
  const [zoomLevel, setZoomLevel] = useState<number>(11.2);
  const [hoverInfo, setHoverInfo] = useState<string | null>(null);

  const selectedInc = incidents.find((i) => i.incidentId === selectedIncidentId) ?? null;

  // Safe monochrome dark C2 tuning (zero invalid property calls that trigger console warnings)
  const applyMonochromeOpsStyle = (map: maplibregl.Map) => {
    const style = map.getStyle();
    if (!style?.layers) return;

    for (const layer of style.layers) {
      if (layer.id.startsWith("fp-")) continue;
      const id = layer.id;

      try {
        if (id.includes("poi") || id.includes("aeroway")) {
          map.setLayoutProperty(id, "visibility", "none");
          continue;
        }
        if (layer.type === "background") {
          map.setPaintProperty(id, "background-color", "#0b0d10");
        } else if (id.includes("water") && layer.type === "fill") {
          map.setPaintProperty(id, "fill-color", "#07090c");
        } else if (layer.type === "line" && (id.includes("road") || id.includes("highway") || id.includes("bridge") || id.includes("tunnel"))) {
          const isMajor = id.includes("motorway") || id.includes("trunk") || id.includes("primary");
          map.setPaintProperty(id, "line-color", isMajor ? "#475569" : "#262c36");
        } else if (layer.type === "symbol") {
          const hasText = Boolean((layer.layout as Record<string, unknown> | undefined)?.["text-field"]);
          if (hasText) {
            map.setPaintProperty(id, "text-color", "#71717a");
            map.setPaintProperty(id, "text-halo-color", "#0b0d10");
          }
        }
      } catch {
        // Skip incompatible layers silently
      }
    }
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
      center: [77.2, 28.645],
      zoom: 11.2,
      minZoom: 9.8,
      maxZoom: 17.5,
      pitch: 0,
      bearing: 0,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: false,
    });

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

      // Microclimate thermal pockets beneath roads
      map.addLayer({
        id: "fp-subzones-heat",
        type: "fill",
        source: "fp-subzones",
        paint: {
          "fill-color": ["coalesce", ["get", "heatColor"], "#16202e"],
          "fill-opacity": ["coalesce", ["get", "heatOpacity"], 0.34],
        },
      });

      map.addLayer({
        id: "fp-subzones-line",
        type: "line",
        source: "fp-subzones",
        paint: {
          "line-color": ["coalesce", ["get", "lineColor"], "#3f3f46"],
          "line-width": 0.45,
          "line-opacity": ["coalesce", ["get", "lineOpacity"], 0.14],
        },
      });

      map.addLayer({
        id: "fp-zones-hit",
        type: "fill",
        source: "fp-zones",
        paint: { "fill-color": "#000000", "fill-opacity": 0.01 },
      });

      // Dotted C2 operational zone boundaries
      map.addLayer({
        id: "fp-zones-line",
        type: "line",
        source: "fp-zones",
        paint: {
          "line-color": ["coalesce", ["get", "lineColor"], "#a1a1aa"],
          "line-width": ["coalesce", ["get", "lineWidth"], 1.3],
          "line-dasharray": [3, 2],
          "line-opacity": ["coalesce", ["get", "lineOpacity"], 0.65],
        },
      });

      // Gray out outside NCT Delhi cleanly
      map.addLayer({
        id: "fp-outside-fill",
        type: "fill",
        source: "fp-outside-mask",
        paint: { "fill-color": "#090b0e", "fill-opacity": 0.84 },
      });

      // Clean outer perimeter hairline
      map.addLayer({
        id: "fp-boundary-outline",
        type: "line",
        source: "fp-boundary",
        paint: {
          "line-color": "#d4d4d8",
          "line-width": 1.6,
          "line-dasharray": [2, 2],
          "line-opacity": 0.65,
        },
      });

      // Dispatch & Relief supply vectors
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

      // Clean monospace zone callouts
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
          "text-color": ["coalesce", ["get", "labelColor"], "#d4d4d8"],
          "text-halo-color": "#090b0e",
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

      applyMonochromeOpsStyle(map);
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
            lineColor: !inScope ? "#27272a" : isCritical ? "#ef4444" : "#a1a1aa",
            lineWidth: inScope ? (isCritical ? 1.8 : 1.2) : 0.8,
            lineOpacity: inScope ? 0.72 : 0.16,
            label: z ? `${z.name.toUpperCase()} · ${z.tempC}°C` : String(feat.properties.name),
            labelColor: !inScope ? "#3f3f46" : isCritical ? "#fca5a5" : "#e4e4e7",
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
              ? "#090b0e"
              : showHeatmap
                ? thermalRampColor(interp.tempC, interp.deltaT6h, minT, maxT)
                : "#12151a",
            heatOpacity: !inScope ? 0.82 : showHeatmap ? 0.34 : 0.06,
            lineColor: inScope ? "#3f3f46" : "#18181b",
            lineOpacity: inScope ? (zoomLevel >= 12 ? 0.28 : 0.12) : 0.04,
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
              properties: { color: "#f59e0b" },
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
      const el = document.createElement("div");
      el.style.pointerEvents = inScope ? "auto" : "none";
      el.style.opacity = inScope ? "1" : "0.14";
      el.onmouseenter = () =>
        inScope && setHoverInfo(`CAMP // ${s.name} · ${s.bedsOpen}/${s.bedsTotal} Beds Open`);
      el.onmouseleave = () => setHoverInfo(null);
      const dotColor = !inScope ? "#3f3f46" : s.type === "CLINIC" ? "#f43f5e" : "#10b981";
      el.innerHTML = `<div style="border-color:${dotColor};background:#0b0d10" class="flex h-4 w-4 items-center justify-center rounded-sm border text-[8px] font-bold text-zinc-200 shadow-md">${s.type === "CLINIC" ? "H" : "S"}</div>`;
      addMarker(s.lon, s.lat, el);
    }

    // Citizens / Seniors (at zoom >= 11.4)
    if (zoomLevel >= 11.4) {
      for (const m of members) {
        const inScope = isInJurisdiction({ zoneId: m.zoneId }, adminUser);
        const el = document.createElement("div");
        el.style.pointerEvents = inScope ? "auto" : "none";
        el.style.opacity = inScope ? "0.7" : "0.08";
        el.onmouseenter = () =>
          inScope && setHoverInfo(`CITIZEN // ${m.name} (${m.age}y · ${m.riskTag})`);
        el.onmouseleave = () => setHoverInfo(null);
        el.innerHTML = `<div class="h-1.5 w-1.5 rounded-full ${inScope ? "bg-zinc-400" : "bg-zinc-800"}"></div>`;
        addMarker(m.lon, m.lat, el);
      }
    }

    // Relief Drivers & Volunteers
    for (const v of volunteers) {
      const inScope = isInJurisdiction({ zoneId: v.zoneId }, adminUser);
      const isDriver = v.unitRole === "RELIEF_DRIVER";
      const statusLabel = v.activeIncidentId
        ? "DISPATCHED"
        : v.available
          ? "STANDBY"
          : "BUSY";
      const el = document.createElement("div");
      el.style.pointerEvents = inScope ? "auto" : "none";
      el.style.opacity = inScope ? "1" : "0.14";
      el.onmouseenter = () =>
        inScope && setHoverInfo(`${isDriver ? "DRIVER" : "VOLUNTEER"} // ${v.name} · ${statusLabel}`);
      el.onmouseleave = () => setHoverInfo(null);

      if (isDriver) {
        const bg = !inScope ? "#27272a" : !v.available ? "#f59e0b" : "#22c55e";
        el.innerHTML = `<div style="border-color:${bg};background:#0b0d10;color:${bg}" class="rounded border px-1 py-0.5 font-mono text-[8px] font-bold shadow">DRV</div>`;
      } else {
        el.innerHTML = `<div class="h-2 w-2 rounded-full ${inScope ? "bg-cyan-400 ring-2 ring-cyan-400/20" : "bg-zinc-800"}"></div>`;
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
      const el = document.createElement("div");
      el.className = inScope ? "cursor-pointer" : "pointer-events-none";
      el.style.opacity = inScope ? "1" : "0.18";
      el.onclick = (e) => {
        e.stopPropagation();
        if (inScope) onSelectIncident(inc);
      };
      el.onmouseenter = () =>
        inScope && setHoverInfo(`${inc.type} // ${inc.reporterName} (${inc.zoneName}) · ${inc.status}`);
      el.onmouseleave = () => setHoverInfo(null);

      const ring = !inScope
        ? "border-zinc-700 bg-zinc-900"
        : inc.type === "UNHOUSED"
          ? "border-amber-400 bg-amber-500/20"
          : "border-red-500 bg-red-500/25";

      el.innerHTML = `
        <div class="relative flex items-center justify-center">
          ${inScope && inc.status !== "RESOLVED" ? `<span class="absolute h-7 w-7 animate-ping rounded-full ${inc.type === "UNHOUSED" ? "bg-amber-400/30" : "bg-red-500/35"}"></span>` : ""}
          ${isSelected ? `<span class="fp-reticle-spin absolute h-8 w-8 rounded-full border border-dashed border-white/70"></span>` : ""}
          <span class="relative flex h-4 w-4 items-center justify-center rounded-full border-2 ${ring} shadow-lg">
            <span class="h-1.5 w-1.5 rounded-full ${inScope ? "bg-white" : "bg-zinc-600"}"></span>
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
    zoomLevel,
    showHeatmap,
    onSelectIncident,
  ]);

  const handleZoom = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ zoom: Math.max(9.8, Math.min(17.5, map.getZoom() + delta)), duration: 250 });
  };

  const handleResetView = () => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({ center: [77.2, 28.645], zoom: 11.2, duration: 600 });
  };

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl bg-[#0b0d10]">
      <div ref={containerRef} className="h-full w-full" />

      {/* Top-Left Telemetry Overlay inside Map Frame */}
      <div className="pointer-events-none absolute top-3 left-3 z-10 flex flex-wrap items-center gap-2">
        <span className="pointer-events-auto inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#111419]/90 px-2.5 py-1 font-mono text-[10px] text-zinc-300 backdrop-blur">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          NCT DELHI GRID · {weatherSource.toUpperCase()}
        </span>
        {onToggleHeatmap && (
          <button
            type="button"
            onClick={onToggleHeatmap}
            className={`pointer-events-auto rounded-md border px-2.5 py-1 font-mono text-[10px] uppercase transition ${
              showHeatmap
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-white/10 bg-[#111419]/90 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Thermal Overlay: {showHeatmap ? "ON" : "OFF"}
          </button>
        )}
      </div>

      {/* Top-Right Map Zoom Controls (Image 2 & 3 style) */}
      <div className="absolute top-3 right-3 z-10 flex flex-col gap-1">
        <button
          type="button"
          onClick={() => handleZoom(0.9)}
          title="Zoom In"
          className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-[#111419]/90 font-mono text-sm text-zinc-200 hover:bg-white/10"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => handleZoom(-0.9)}
          title="Zoom Out"
          className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-[#111419]/90 font-mono text-sm text-zinc-200 hover:bg-white/10"
        >
          −
        </button>
        <button
          type="button"
          onClick={handleResetView}
          title="Reset NCT Delhi View"
          className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-[#111419]/90 font-mono text-[9px] text-zinc-300 hover:bg-white/10"
        >
          FIT
        </button>
      </div>

      {/* Selected Incident Floating Map Callout (Image 3 style) */}
      {selectedInc && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[270px] rounded-lg border border-red-500/35 bg-[#12151a]/95 px-3 py-2 shadow-xl backdrop-blur">
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-[10px] font-semibold text-red-400">
              {selectedInc.type} · {selectedInc.status}
            </span>
            <span className="font-mono text-[10px] text-zinc-500">
              z={zoomLevel.toFixed(1)}
            </span>
          </div>
          <p className="mt-0.5 text-xs font-medium text-zinc-100">
            {selectedInc.reporterName}
          </p>
          <p className="truncate text-[11px] text-zinc-400">
            {selectedInc.zoneName} · {selectedInc.assignedVolunteer ? `Assigned: ${selectedInc.assignedVolunteer.name}` : "Awaiting Dispatch"}
          </p>
        </div>
      )}

      {/* Hover Tooltip & Subtle Dark Attribution */}
      <div className="pointer-events-none absolute right-3 bottom-3 z-10 flex items-center gap-2">
        {hoverInfo && (
          <div className="rounded-md border border-white/10 bg-[#111419]/95 px-2.5 py-1 font-mono text-[10px] text-zinc-200 shadow-lg">
            {hoverInfo}
          </div>
        )}
        <span className="rounded bg-[#0b0d10]/80 px-2 py-0.5 font-mono text-[9px] text-zinc-500">
          CARTO Dark · OpenStreetMap
        </span>
      </div>
    </div>
  );
}
