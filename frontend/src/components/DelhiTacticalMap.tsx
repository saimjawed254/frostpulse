"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import {
  isInJurisdiction,
  type Incident,
  type MapMemberPin,
  type MapVolunteer,
  type Shelter,
  type UserProfile,
  type Zone,
} from "@/types/frostpulse";

export type HudTheme = "CYBER_CYAN" | "AMBER_GRID" | "MONOCHROME";

interface LayerVisibility {
  zones: boolean;
  subZones: boolean;
  admins: boolean;
  drivers: boolean;
  volunteers: boolean;
  members: boolean;
  incidents: boolean;
  gridOverlay: boolean;
}

interface DelhiTacticalMapProps {
  adminUser: UserProfile;
  zones: Zone[];
  shelters: Shelter[];
  volunteers: MapVolunteer[];
  members: MapMemberPin[];
  incidents: Incident[];
  selectedIncidentId: string | null;
  onSelectIncident: (inc: Incident) => void;
  onSelectZone: (zone: Zone) => void;
  onSelectShelter: (shelter: Shelter) => void;
}

const THEME_CONFIG: Record<
  HudTheme,
  { bg: string; water: string; majorRoad: string; minorRoad: string; border: string; label: string }
> = {
  CYBER_CYAN: {
    bg: "#02060f",
    water: "#062134",
    majorRoad: "#0ea5e9",
    minorRoad: "#0c233a",
    border: "#38bdf8",
    label: "CYBER",
  },
  AMBER_GRID: {
    bg: "#070503",
    water: "#1a1308",
    majorRoad: "#f59e0b",
    minorRoad: "#291d0c",
    border: "#fbbf24",
    label: "AMBER",
  },
  MONOCHROME: {
    bg: "#06080d",
    water: "#0e131d",
    majorRoad: "#64748b",
    minorRoad: "#1a2232",
    border: "#94a3b8",
    label: "MONO",
  },
};

const RISK_HEX: Record<Zone["riskLevel"], string> = {
  CRITICAL: "#ef4444",
  WATCH: "#f59e0b",
  NORMAL: "#10b981",
};

interface GeoFeatureCollection {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    properties: Record<string, unknown>;
    geometry: unknown;
  }>;
}

export default function DelhiTacticalMap({
  adminUser,
  zones,
  shelters,
  volunteers,
  members,
  incidents,
  selectedIncidentId,
  onSelectIncident,
  onSelectZone,
  onSelectShelter,
}: DelhiTacticalMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const baseGeoRef = useRef<{
    zones: GeoFeatureCollection;
    subZones: GeoFeatureCollection;
  } | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [theme, setTheme] = useState<HudTheme>("CYBER_CYAN");
  const [cursorCoord, setCursorCoord] = useState({ lat: 28.65, lon: 77.18 });
  const [hoveredWard, setHoveredWard] = useState<string | null>(null);
  const [layers, setLayers] = useState<LayerVisibility>({
    zones: true,
    subZones: true,
    admins: true,
    drivers: true,
    volunteers: true,
    members: true,
    incidents: true,
    gridOverlay: true,
  });

  const applyVectorTheme = (map: maplibregl.Map, t: HudTheme) => {
    const cfg = THEME_CONFIG[t];
    const style = map.getStyle();
    if (!style?.layers) return;
    for (const layer of style.layers) {
      if (layer.id.startsWith("fp-")) continue;
      try {
        if (layer.type === "background") {
          map.setPaintProperty(layer.id, "background-color", cfg.bg);
        } else if (layer.id.includes("water") && layer.type === "fill") {
          map.setPaintProperty(layer.id, "fill-color", cfg.water);
        } else if (
          layer.type === "line" &&
          (layer.id.includes("road") || layer.id.includes("highway") || layer.id.includes("street"))
        ) {
          const isMajor =
            layer.id.includes("motorway") ||
            layer.id.includes("trunk") ||
            layer.id.includes("primary") ||
            layer.id.includes("highway");
          map.setPaintProperty(layer.id, "line-color", isMajor ? cfg.majorRoad : cfg.minorRoad);
          map.setPaintProperty(layer.id, "line-opacity", isMajor ? 0.55 : 0.35);
        } else if (layer.type === "symbol") {
          map.setPaintProperty(layer.id, "text-opacity", 0.45);
        }
      } catch {
        // Ignore layers without matching paint properties
      }
    }
    if (map.getLayer("fp-delhi-border")) {
      map.setPaintProperty("fp-delhi-border", "line-color", cfg.border);
    }
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
      center: [77.14, 28.65],
      zoom: 10.65,
      minZoom: 9.6,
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

    map.on("mousemove", (e) => {
      setCursorCoord({
        lat: Number(e.lngLat.lat.toFixed(4)),
        lon: Number(e.lngLat.lng.toFixed(4)),
      });
    });

    map.on("load", async () => {
      const [maskRes, boundaryRes, zonesRes, subZonesRes] = await Promise.all([
        fetch("/geo/delhi_outside_mask.geojson").then((r) => r.json()),
        fetch("/geo/delhi_boundary.geojson").then((r) => r.json()),
        fetch("/geo/delhi_zones.geojson").then((r) => r.json()),
        fetch("/geo/delhi_subzones.geojson").then((r) => r.json()),
      ]);

      baseGeoRef.current = { zones: zonesRes, subZones: subZonesRes };

      map.addSource("fp-zones", { type: "geojson", data: zonesRes });
      map.addSource("fp-subzones", { type: "geojson", data: subZonesRes });
      map.addSource("fp-outside-mask", { type: "geojson", data: maskRes });
      map.addSource("fp-delhi-boundary", { type: "geojson", data: boundaryRes });

      // 1. Contiguous 10 Delhi Zones (zero gaps)
      map.addLayer({
        id: "fp-zones-fill",
        type: "fill",
        source: "fp-zones",
        paint: {
          "fill-color": ["coalesce", ["get", "color"], "#10b981"],
          "fill-opacity": ["coalesce", ["get", "fillOpacity"], 0.14],
        },
      });

      // 2. Contiguous 290 Real Delhi Municipal Wards (Sub-Zones)
      map.addLayer({
        id: "fp-subzones-fill",
        type: "fill",
        source: "fp-subzones",
        paint: {
          "fill-color": ["coalesce", ["get", "color"], "#38bdf8"],
          "fill-opacity": ["coalesce", ["get", "fillOpacity"], 0.04],
        },
      });
      map.addLayer({
        id: "fp-subzones-line",
        type: "line",
        source: "fp-subzones",
        paint: {
          "line-color": ["coalesce", ["get", "lineColor"], "#38bdf8"],
          "line-width": 0.65,
          "line-opacity": ["coalesce", ["get", "lineOpacity"], 0.35],
        },
      });

      // 3. Zone Outer Borders
      map.addLayer({
        id: "fp-zones-line",
        type: "line",
        source: "fp-zones",
        paint: {
          "line-color": ["coalesce", ["get", "color"], "#38bdf8"],
          "line-width": ["coalesce", ["get", "lineWidth"], 1.8],
          "line-opacity": ["coalesce", ["get", "lineOpacity"], 0.85],
        },
      });

      // 4. Gray-out everything outside NCT Delhi
      map.addLayer({
        id: "fp-outside-mask-fill",
        type: "fill",
        source: "fp-outside-mask",
        paint: {
          "fill-color": "#02050c",
          "fill-opacity": 0.86,
        },
      });

      // 5. Crisp NCT Delhi Outer Perimeter
      map.addLayer({
        id: "fp-delhi-border",
        type: "line",
        source: "fp-delhi-boundary",
        paint: {
          "line-color": THEME_CONFIG[theme].border,
          "line-width": 2.2,
          "line-opacity": 0.9,
        },
      });

      // 6. Zone Telemetry Labels
      map.addLayer({
        id: "fp-zone-labels",
        type: "symbol",
        source: "fp-zones",
        layout: {
          "text-field": ["coalesce", ["get", "label"], ["get", "name"]],
          "text-size": 10.5,
          "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          "text-allow-overlap": true,
        },
        paint: {
          "text-color": ["coalesce", ["get", "labelColor"], "#e2e8f0"],
          "text-halo-color": "#02060f",
          "text-halo-width": 1.6,
        },
      });

      map.on("mousemove", "fp-subzones-fill", (ev) => {
        const props = ev.features?.[0]?.properties;
        if (!props || !props.inScope) {
          setHoveredWard(null);
          map.getCanvas().style.cursor = "";
          return;
        }
        map.getCanvas().style.cursor = "pointer";
        setHoveredWard(`${props.wardCode} · WARD ${props.wardNo} · ${props.wardName}`);
      });

      map.on("mouseleave", "fp-subzones-fill", () => {
        setHoveredWard(null);
        map.getCanvas().style.cursor = "";
      });

      map.on("click", "fp-zones-fill", (ev) => {
        const props = ev.features?.[0]?.properties;
        if (!props || !props.inScope) return;
        const found = zones.find((z) => z.zoneId === props.zoneId);
        if (found) onSelectZone(found);
      });

      applyVectorTheme(map, theme);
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
    if (!map || !mapReady) return;
    applyVectorTheme(map, theme);
  }, [theme, mapReady]);

  // Synchronize live Zone thermal state, Sub-Zones, Jurisdiction Gray-Out & Entity Markers
  useEffect(() => {
    const map = mapRef.current;
    const baseGeo = baseGeoRef.current;
    if (!map || !mapReady || !baseGeo) return;

    const zoneMap = new Map(zones.map((z) => [z.zoneId, z]));

    const enrichedZones: GeoFeatureCollection = {
      type: "FeatureCollection",
      features: layers.zones
        ? baseGeo.zones.features.map((feat) => {
            const zoneId = String(feat.properties.zoneId);
            const z = zoneMap.get(zoneId);
            const inScope =
              adminUser.adminTier === "CAMP"
                ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === zoneId)
                : isInJurisdiction({ zoneId }, adminUser);
            const color = inScope && z ? RISK_HEX[z.riskLevel] : "#334155";
            return {
              ...feat,
              properties: {
                ...feat.properties,
                inScope,
                color,
                fillOpacity: inScope ? 0.16 : 0.06,
                lineWidth: inScope ? 1.8 : 0.9,
                lineOpacity: inScope ? 0.9 : 0.25,
                label: z
                  ? `${z.wardCode} ${z.name.toUpperCase()}\n${z.tempC}°C · ΔT ${z.deltaT6h}°C`
                  : String(feat.properties.name),
                labelColor: inScope ? "#f1f5f9" : "#475569",
              },
            };
          })
        : [],
    };

    const enrichedSubZones: GeoFeatureCollection = {
      type: "FeatureCollection",
      features: layers.subZones
        ? baseGeo.subZones.features.map((feat) => {
            const zoneId = String(feat.properties.zoneId);
            const z = zoneMap.get(zoneId);
            const inScope =
              adminUser.adminTier === "CAMP"
                ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === zoneId)
                : isInJurisdiction({ zoneId }, adminUser);
            const color = inScope && z ? RISK_HEX[z.riskLevel] : "#334155";
            return {
              ...feat,
              properties: {
                ...feat.properties,
                inScope,
                color,
                fillOpacity: inScope ? 0.05 : 0.02,
                lineColor: inScope ? THEME_CONFIG[theme].border : "#334155",
                lineOpacity: inScope ? 0.34 : 0.12,
              },
            };
          })
        : [],
    };

    (map.getSource("fp-zones") as maplibregl.GeoJSONSource)?.setData(enrichedZones as never);
    (map.getSource("fp-subzones") as maplibregl.GeoJSONSource)?.setData(enrichedSubZones as never);

    // Rebuild floating entity markers above the map layers
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const addMarker = (lon: number, lat: number, el: HTMLElement) => {
      const m = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([lon, lat]).addTo(map);
      markersRef.current.push(m);
    };

    // HQ / Camps / Shelters / Clinics
    if (layers.admins) {
      for (const s of shelters) {
        const inScope = isInJurisdiction({ zoneId: s.zoneId, shelterId: s.shelterId }, adminUser);
        const el = document.createElement("button");
        el.type = "button";
        el.title = `${s.name} · Beds ${s.bedsOpen}/${s.bedsTotal}`;
        el.style.pointerEvents = inScope ? "auto" : "none";
        el.style.opacity = inScope ? "1" : "0.22";
        el.className = "group relative flex items-center justify-center";
        const color =
          s.type === "CLINIC" ? "#38bdf8" : s.type === "RELIEF_CAMP" ? "#a855f7" : "#818cf8";
        el.innerHTML = `
          <div style="border-color:${color};background:rgba(2,6,15,0.88)" class="flex h-5 w-5 items-center justify-center border font-mono text-[9px] font-bold text-slate-100">
            ${s.type === "CLINIC" ? "H+" : s.type === "RELIEF_CAMP" ? "C" : "S"}
          </div>
        `;
        if (inScope) el.onclick = () => onSelectShelter(s);
        addMarker(s.lon, s.lat, el);
      }
    }

    // Relief Drivers & Volunteers
    for (const v of volunteers) {
      const isDriver = v.unitRole === "RELIEF_DRIVER";
      if (isDriver && !layers.drivers) continue;
      if (!isDriver && !layers.volunteers) continue;

      const inScope =
        adminUser.adminTier === "CAMP" ? false : isInJurisdiction({ zoneId: v.zoneId }, adminUser);
      const el = document.createElement("div");
      el.style.pointerEvents = inScope ? "auto" : "none";
      el.style.opacity = inScope ? "1" : "0.2";
      el.title = `${v.name} · ${v.vehicle || v.skills.join(", ")}`;
      if (isDriver) {
        el.innerHTML = `
          <div class="border border-cyan-400/80 bg-[#020a14]/90 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-tight text-cyan-300">
            ▲ DRV
          </div>
        `;
      } else {
        el.innerHTML = `
          <div class="h-3 w-3 rotate-45 border border-emerald-200 ${
            v.available ? "bg-emerald-500" : "bg-slate-600"
          }"></div>
        `;
      }
      addMarker(v.lon, v.lat, el);
    }

    // High-Risk Members
    if (layers.members) {
      for (const m of members) {
        const inScope =
          adminUser.adminTier === "CAMP" ? false : isInJurisdiction({ zoneId: m.zoneId }, adminUser);
        const el = document.createElement("div");
        el.style.pointerEvents = inScope ? "auto" : "none";
        el.style.opacity = inScope ? "0.95" : "0.2";
        el.title = `${m.name} (${m.age}) · ${m.riskTag}`;
        const dotColor = m.checkinStatus === "OK" ? "bg-slate-400" : "bg-amber-400";
        el.innerHTML = `<div class="h-2.5 w-2.5 rounded-full border border-[#02050c] ${dotColor}"></div>`;
        addMarker(m.lon, m.lat, el);
      }
    }

    // Live Incidents (Target Reticles)
    if (layers.incidents) {
      for (const inc of incidents) {
        const inScope = isInJurisdiction(
          { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
          adminUser
        );
        const isSelected = inc.incidentId === selectedIncidentId;
        const color = !inScope
          ? "#475569"
          : inc.type === "SOS"
          ? "#ef4444"
          : inc.type === "UNHOUSED"
          ? "#06b6d4"
          : "#f59e0b";

        const el = document.createElement("button");
        el.type = "button";
        el.style.pointerEvents = inScope ? "auto" : "none";
        el.style.opacity = inScope ? "1" : "0.25";
        el.title = `[${inc.type}] ${inc.reporterName} · Severity ${inc.triage.severityScore}/10`;
        el.className = "relative flex items-center justify-center";
        el.innerHTML = `
          <div style="border-color:${color}" class="${
            inScope ? "fp-reticle-spin" : ""
          } flex h-8 w-8 items-center justify-center rounded-full border border-dashed ${
            isSelected ? "scale-125" : ""
          }">
            <div style="background:${color}" class="h-2.5 w-2.5 rounded-full"></div>
          </div>
          <span style="border-color:${color};color:${color}" class="absolute -top-4 whitespace-nowrap border bg-[#02050c]/95 px-1 font-mono text-[8.5px] font-bold">
            ${inc.type} ${inc.triage.severityScore}/10
          </span>
        `;
        if (inScope) el.onclick = () => onSelectIncident(inc);
        addMarker(inc.lon, inc.lat, el);
      }
    }
  }, [
    mapReady,
    theme,
    adminUser,
    zones,
    shelters,
    volunteers,
    members,
    incidents,
    layers,
    selectedIncidentId,
    onSelectIncident,
    onSelectShelter,
  ]);

  const toggleLayer = (key: keyof LayerVisibility) =>
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#02050c]">
      <div ref={containerRef} className="h-full w-full" />

      {layers.gridOverlay && (
        <div className="fp-tactical-grid pointer-events-none fixed inset-0 z-10" />
      )}

      {/* Bottom Floating Frosted-Glass Telemetry & Layer Control Strip */}
      <div className="fp-glass fp-hud-corners fixed bottom-3 left-1/2 z-30 flex -translate-x-1/2 flex-wrap items-center gap-3 px-3.5 py-2 font-mono text-[10px]">
        <div className="flex items-center gap-2 border-r border-slate-700/70 pr-3 text-cyan-300">
          <span>{cursorCoord.lat}°N</span>
          <span>{cursorCoord.lon}°E</span>
          {hoveredWard && (
            <span className="hidden border-l border-slate-700 pl-2 text-amber-300 md:inline">
              {hoveredWard}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              ["zones", "ZONES"],
              ["subZones", "WARDS(290)"],
              ["drivers", "▲ DRIVERS"],
              ["volunteers", "◆ VOL"],
              ["members", "● MEM"],
              ["admins", "⬡ CAMPS"],
              ["incidents", "◎ SOS"],
              ["gridOverlay", "GRID"],
            ] as [keyof LayerVisibility, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => toggleLayer(k)}
              className={`border px-1.5 py-0.5 text-[9.5px] transition ${
                layers[k]
                  ? "border-cyan-400/50 bg-cyan-500/15 text-cyan-200"
                  : "border-slate-800 bg-transparent text-slate-500 hover:text-slate-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 border-l border-slate-700/70 pl-3">
          {(Object.keys(THEME_CONFIG) as HudTheme[]).map((t) => (
            <button
              key={t}
              onClick={() => setTheme(t)}
              className={`border px-1.5 py-0.5 text-[9.5px] ${
                theme === t
                  ? "border-amber-400/60 bg-amber-500/15 text-amber-300"
                  : "border-slate-800 text-slate-500 hover:text-slate-300"
              }`}
            >
              {THEME_CONFIG[t].label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
