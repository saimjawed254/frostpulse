"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import type { WeatherGridPoint } from "@/lib/weatherApi";
import {
  isInJurisdiction,
  type AdminTier,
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
  onSwitchScope: (tier: AdminTier, scopeId: string | null) => void;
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

  // Subtle Yamuna River corridor & open north-west cooling microclimate adjustment
  const distYamuna = Math.abs(lon - 77.245);
  const riverCooling = distYamuna < 0.025 ? -0.45 : 0;
  const urbanCoreWarming =
    Math.hypot(lat - 28.64, lon - 77.21) < 0.045 ? 0.35 : 0;

  return {
    tempC: Number((tSum / wSum + riverCooling + urbanCoreWarming).toFixed(2)),
    deltaT6h: Number((dSum / wSum).toFixed(2)),
  };
}

// Smooth relative + absolute thermal color scale sitting cleanly beneath the golden/blue road mesh
function thermalRampColor(tempC: number, deltaT6h: number, minT: number, maxT: number): string {
  if (tempC <= 7.5 || deltaT6h <= -10.0) return "#b91c1c"; // Cold-snap crimson alert
  const span = Math.max(0.8, maxT - minT);
  const norm = Math.max(0, Math.min(1, (tempC - minT) / span)); // 0 = coldest pocket in city, 1 = warmest
  if (norm < 0.28) return "#1d4ed8"; // Coldest micro-pocket (deep electric blue)
  if (norm < 0.55) return "#0284c7"; // Cool sector (sky blue)
  if (norm < 0.8) return "#0f3460";  // Moderate urban core (midnight blue)
  return "#1e293b";                  // Warmest core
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
  onSwitchScope,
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
  const [zoomLevel, setZoomLevel] = useState<number>(10.8);
  const [hoverInfo, setHoverInfo] = useState<string | null>(null);

  const detailTier = zoomLevel >= 13.0 ? 3 : zoomLevel >= 11.4 ? 2 : 1;

  // Saint Petersburg Blueprint Style: Deep navy base + ice-white/blue highways + dense blue street mesh & buildings (zero gold roads, zero white shields)
  const applyFuturisticRoadStyle = (map: maplibregl.Map, tier: number) => {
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
        } else if (layer.type === "fill" && (id.includes("land") || id.includes("park") || id.includes("building"))) {
          map.setPaintProperty(id, "fill-color", id.includes("building") ? "#1b4470" : "#123052");
          map.setPaintProperty(id, "fill-opacity", id.includes("building") ? 0.65 : 0.45);
        } else if (layer.type === "line" && (id.includes("road") || id.includes("bridge") || id.includes("tunnel"))) {
          if (id.includes("motorway") || id.includes("trunk")) {
            // Expressways & Ring Roads -> Crisp ice-white-blue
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
            // Primary roads -> Pale sky-blue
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
          map.setPaintProperty(id, "text-color", "#dbeafe");
          map.setPaintProperty(id, "text-halo-color", "#08182d");
          map.setPaintProperty(id, "text-opacity", tier >= 3 ? 0.65 : 0.38);
        }
      } catch {
        // Ignore layers without matching paint properties
      }
    }
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [77.15, 28.65],
      zoom: 10.8,
      minZoom: 9.8,
      maxZoom: 16.5,
      pitch: 0,
      bearing: 0,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxBounds: [
        [76.68, 28.32],
        [77.62, 28.96],
      ],
    });

    map.touchZoomRotate.disableRotation();

    map.on("zoom", () => {
      setZoomLevel(Number(map.getZoom().toFixed(2)));
    });

    map.on("load", async () => {
      const [maskRes, boundaryRes, zonesRes, subZonesRes] = await Promise.all([
        fetch("/geo/delhi_outside_mask.geojson").then((r) => r.json()),
        fetch("/geo/delhi_boundary.geojson").then((r) => r.json()),
        fetch("/geo/delhi_zones.geojson").then((r) => r.json()),
        fetch("/geo/delhi_subzones.geojson").then((r) => r.json()),
      ]);

      baseGeoRef.current = { zones: zonesRes, subZones: subZonesRes };

      // Find the first road layer so our thermal heatmap sits CLEANLY UNDERNEATH the golden & blue street grid!
      const styleLayers = map.getStyle()?.layers || [];
      const firstRoadLayerId = styleLayers.find(
        (l) => l.id.includes("road_") || l.id.includes("tunnel_")
      )?.id;

      map.addSource("fp-subzones", { type: "geojson", data: subZonesRes });
      map.addSource("fp-zones", { type: "geojson", data: zonesRes });
      map.addSource("fp-outside-mask", { type: "geojson", data: maskRes });
      map.addSource("fp-delhi-boundary", { type: "geojson", data: boundaryRes });
      map.addSource("fp-routes", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      // 1. Real 290-Ward High-Res Thermal Heatmap (placed BELOW roads so streets shine over it!)
      map.addLayer(
        {
          id: "fp-subzones-fill",
          type: "fill",
          source: "fp-subzones",
          paint: {
            "fill-color": ["coalesce", ["get", "heatColor"], "#0f3460"],
            "fill-opacity": ["coalesce", ["get", "heatOpacity"], 0.34],
          },
        },
        firstRoadLayerId
      );

      map.addLayer(
        {
          id: "fp-subzones-line",
          type: "line",
          source: "fp-subzones",
          paint: {
            "line-color": ["coalesce", ["get", "lineColor"], "#38bdf8"],
            "line-width": 0.5,
            "line-opacity": ["coalesce", ["get", "lineOpacity"], 0.14],
          },
        },
        firstRoadLayerId
      );

      // 2. Zone Perimeter Borders (above roads, crisp)
      map.addLayer({
        id: "fp-zones-line",
        type: "line",
        source: "fp-zones",
        paint: {
          "line-color": ["coalesce", ["get", "lineColor"], "#38bdf8"],
          "line-width": 1.15,
          "line-opacity": ["coalesce", ["get", "lineOpacity"], 0.45],
        },
      });

      map.addLayer({
        id: "fp-zones-hit",
        type: "fill",
        source: "fp-zones",
        paint: { "fill-color": "#000000", "fill-opacity": 0 },
      });

      // 3. Active Driver & Rescue Routes
      map.addLayer({
        id: "fp-routes-line",
        type: "line",
        source: "fp-routes",
        paint: {
          "line-color": ["coalesce", ["get", "color"], "#ef4444"],
          "line-width": 2.6,
          "line-dasharray": [2, 1.4],
          "line-opacity": 0.95,
        },
      });

      // Clean solid midnight ocean outside NCT Delhi
      map.addLayer({
        id: "fp-outside-mask-fill",
        type: "fill",
        source: "fp-outside-mask",
        paint: {
          "fill-color": "#061120",
          "fill-opacity": 0.96,
        },
      });

      // 5. NCT Delhi Crisp Luminous Border
      map.addLayer({
        id: "fp-delhi-border",
        type: "line",
        source: "fp-delhi-boundary",
        paint: {
          "line-color": "#60a5fa",
          "line-width": 1.8,
          "line-opacity": 0.85,
        },
      });

      // 6. Clean Spaced Zone Telemetry Labels
      map.addLayer({
        id: "fp-zone-labels",
        type: "symbol",
        source: "fp-zones",
        layout: {
          "text-field": ["coalesce", ["get", "label"], ["get", "name"]],
          "text-size": 10,
          "text-letter-spacing": 0.08,
          "text-font": ["Noto Sans Bold"],
          "text-allow-overlap": true,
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
          map.flyTo({ center: [found.lon, found.lat], zoom: 12.4, duration: 750 });
        }
      });

      applyFuturisticRoadStyle(map, 1);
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
      duration: 750,
    });
  }, [focusCoords]);

  useEffect(() => {
    const map = mapRef.current;
    const baseGeo = baseGeoRef.current;
    if (!map || !mapReady || !baseGeo) return;

    applyFuturisticRoadStyle(map, detailTier);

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
        return {
          ...feat,
          properties: {
            ...feat.properties,
            inScope,
            lineColor: inScope ? "#60a5fa" : "#1e293b",
            lineOpacity: inScope ? 0.52 : 0.14,
            label: z ? `${z.name.toUpperCase()} · ${z.tempC}°C` : String(feat.properties.name),
            labelColor: inScope ? "#e0f2fe" : "#334155",
          },
        };
      }),
    };

    // High-resolution 290-ward IDW thermal layer from 35 live Open-Meteo grid stations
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
            heatColor: inScope
              ? thermalRampColor(interp.tempC, interp.deltaT6h, minT, maxT)
              : "#090d14",
            heatOpacity: inScope ? 0.36 : 0.65,
            lineColor: inScope ? "#38bdf8" : "#1e293b",
            lineOpacity: detailTier >= 2 ? (inScope ? 0.24 : 0.06) : inScope ? 0.08 : 0.03,
          },
        };
      }),
    };

    const routeFeatures: GeoFeatureCollection = {
      type: "FeatureCollection",
      features:
        detailTier >= 2
          ? incidents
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
                  properties: { color: "#ef4444" },
                  geometry: { type: "LineString", coordinates: [[vol.lon, vol.lat], [inc.lon, inc.lat]] },
                });
              }
              return lines;
            })
          : [],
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

    // Camps & Shelters
    for (const s of shelters) {
      const inScope = isInJurisdiction({ zoneId: s.zoneId, shelterId: s.shelterId }, adminUser);
      const el = document.createElement("div");
      el.style.pointerEvents = inScope ? "auto" : "none";
      el.style.opacity = inScope ? "1" : "0.16";
      el.onmouseenter = () =>
        inScope && setHoverInfo(`CAMP // ${s.name} · ${s.bedsOpen}/${s.bedsTotal} Beds Open`);
      el.onmouseleave = () => setHoverInfo(null);
      const border = !inScope ? "#334155" : s.type === "CLINIC" ? "#ef4444" : "#fbbf24";
      el.innerHTML = `<div style="border-color:${border};background:rgba(8,24,45,0.85)" class="h-2.5 w-2.5 rotate-45 border"></div>`;
      addMarker(s.lon, s.lat, el);
    }

    // Active Relief Drivers & Volunteers
    for (const v of volunteers) {
      const isDriver = v.unitRole === "RELIEF_DRIVER";
      if (!isDriver && detailTier < 2) continue;

      const inScope =
        adminUser.adminTier === "CAMP" ? false : isInJurisdiction({ zoneId: v.zoneId }, adminUser);
      const el = document.createElement("div");
      el.style.pointerEvents = inScope ? "auto" : "none";
      el.style.opacity = inScope ? "1" : "0.14";
      el.onmouseenter = () =>
        inScope && setHoverInfo(`RESPONDER // ${v.name} · ${v.vehicle || v.skills.join(", ")}`);
      el.onmouseleave = () => setHoverInfo(null);
      if (isDriver) {
        el.innerHTML = `<div class="h-0 w-0 border-x-[4px] border-b-[8px] border-x-transparent ${
          inScope ? "border-b-amber-300" : "border-b-slate-600"
        }"></div>`;
      } else {
        el.innerHTML = `<div class="h-1.5 w-1.5 rounded-full ${
          inScope ? (v.available ? "bg-sky-300" : "bg-slate-500") : "bg-slate-700"
        }"></div>`;
      }
      addMarker(v.lon, v.lat, el);
    }

    // Street-zoom Member pins
    if (detailTier >= 3) {
      for (const m of members) {
        const inScope =
          adminUser.adminTier === "CAMP" ? false : isInJurisdiction({ zoneId: m.zoneId }, adminUser);
        const el = document.createElement("div");
        el.style.pointerEvents = inScope ? "auto" : "none";
        el.style.opacity = inScope ? "0.95" : "0.14";
        el.onmouseenter = () => inScope && setHoverInfo(`MEMBER // ${m.name} (${m.age}) · ${m.riskTag}`);
        el.onmouseleave = () => setHoverInfo(null);
        el.innerHTML = `<div class="h-2.5 w-2.5 rounded-full border border-[#030c18] ${!inScope ? "bg-slate-700" : m.checkinStatus === "OK" ? "bg-sky-300" : "bg-amber-400"
          }"></div>`;
        addMarker(m.lon, m.lat, el);
      }
    }

    // Flashing Emergency Requests
    for (const inc of incidents) {
      const inScope = isInJurisdiction(
        { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
        adminUser
      );
      const isSelected = inc.incidentId === selectedIncidentId;
      const color = !inScope ? "#475569" : inc.type === "SOS" ? "#ef4444" : "#fbbf24";

      const el = document.createElement("button");
      el.type = "button";
      el.style.pointerEvents = inScope ? "auto" : "none";
      el.style.opacity = inScope ? "1" : "0.18";
      el.onmouseenter = () =>
        inScope &&
        setHoverInfo(
          `[${inc.type}] ${inc.reporterName} · ${inc.zoneName} · SEV ${inc.triage.severityScore}/10 (${inc.status})`
        );
      el.onmouseleave = () => setHoverInfo(null);
      el.className = "relative flex items-center justify-center";
      el.innerHTML = `
        <div style="border-color:${color}" class="${inScope ? "fp-reticle-spin" : ""
        } flex h-8 w-8 items-center justify-center rounded-full border border-dashed ${isSelected ? "scale-125" : ""
        }">
          <div style="background:${color}" class="h-3 w-3 rounded-full shadow-[0_0_12px_${color}]"></div>
        </div>
        ${detailTier >= 2 && inScope
          ? `<span style="border-color:${color};color:${color}" class="absolute -top-4 whitespace-nowrap rounded border bg-[#04101f]/95 px-1 font-mono text-[8.5px] font-bold">${inc.type} · ${inc.triage.severityScore}/10</span>`
          : ""
        }
      `;
      if (inScope) el.onclick = () => onSelectIncident(inc);
      addMarker(inc.lon, inc.lat, el);
    }
  }, [
    mapReady,
    detailTier,
    adminUser,
    zones,
    weatherGrid,
    shelters,
    volunteers,
    members,
    incidents,
    selectedIncidentId,
    onSelectIncident,
  ]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#051122]">
      <div ref={containerRef} className="h-full w-full" />

      {/* Top-Center Authority Level Switcher + Live Weather Source Pill + Hover Tooltip */}
      <div className="fixed left-1/2 top-3 z-20 flex -translate-x-1/2 flex-col items-center gap-1.5">
        <div className="flex items-center gap-2.5 rounded-full border border-sky-400/30 bg-[#041020]/85 px-4 py-1.5 font-mono text-[10.5px] backdrop-blur-md">
          <span className="font-bold text-amber-300">AUTHORITY:</span>
          <select
            aria-label="Authority Jurisdiction Level"
            value={`${adminUser.adminTier || "HQ"}:${adminUser.scopeId || ""}`}
            onChange={(e) => {
              const [tier, id] = e.target.value.split(":");
              onSwitchScope(tier as AdminTier, id || null);
            }}
            className="bg-transparent font-bold text-white focus:outline-none"
          >
            <option value="HQ:" className="bg-slate-900">
              HQ // ALL DELHI (OVERSIGHT & WARNINGS)
            </option>
            <option value="WARD:zone_jahangirpuri" className="bg-slate-900">
              WARD // JAHANGIRPURI (DISPATCH)
            </option>
            <option value="WARD:zone_kashmere_gate" className="bg-slate-900">
              WARD // KASHMERE GATE (DISPATCH)
            </option>
            <option value="CAMP:shl_01" className="bg-slate-900">
              CAMP DESK // RAIN BASERA #14 (HANDOFF)
            </option>
          </select>
          <span className="border-l border-sky-400/25 pl-2 text-[9.5px] text-sky-300">
            {weatherSource === "OPEN_METEO_LIVE" ? "LIVE OPEN-METEO (35 PTS)" : "LOCAL CACHE"}
          </span>
        </div>

        {hoverInfo && (
          <div className="pointer-events-none rounded-lg border border-sky-400/40 bg-[#041020]/95 px-3 py-1 font-mono text-[11px] text-sky-100 shadow-lg">
            {hoverInfo}
          </div>
        )}
      </div>

      {/* Bottom-Center Clean Legend */}
      <div className="pointer-events-none fixed bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-4 rounded-full border border-sky-400/20 bg-[#041020]/85 px-4 py-1 font-mono text-[9.5px] text-sky-200/80 backdrop-blur-md">
        <span className="text-red-400">◎ SOS</span>
        <span className="text-amber-300">▲ DRIVER</span>
        <span className="text-sky-300">● VOL / MEM</span>
        <span className="text-amber-200">◆ CAMP / CLINIC</span>
      </div>
    </div>
  );
}
