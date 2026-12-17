"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { Crosshair, Layers, SlidersHorizontal } from "lucide-react";
import {
  isInJurisdiction,
  type Incident,
  type MapMemberPin,
  type MapVolunteer,
  type Shelter,
  type SubZone,
  type UserProfile,
  type Zone,
} from "@/types/frostpulse";

export type HudTheme = "CYBER_CYAN" | "CRIMSON_ALERT" | "STEALTH_SLATE";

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
  { bg: string; water: string; majorRoad: string; minorRoad: string; label: string }
> = {
  CYBER_CYAN: {
    bg: "#030712",
    water: "#07263b",
    majorRoad: "#0ea5e9",
    minorRoad: "#0f2942",
    label: "NERV Cyber Cyan",
  },
  CRIMSON_ALERT: {
    bg: "#09030a",
    water: "#1f0915",
    majorRoad: "#f43f5e",
    minorRoad: "#2b1021",
    label: "Evangelion Crimson",
  },
  STEALTH_SLATE: {
    bg: "#090d16",
    water: "#0f172a",
    majorRoad: "#64748b",
    minorRoad: "#1e293b",
    label: "Tactical Slate",
  },
};

const RISK_HEX: Record<Zone["riskLevel"], string> = {
  CRITICAL: "#ef4444",
  WATCH: "#f59e0b",
  NORMAL: "#10b981",
};

function toGeoJsonCoords(ring: [number, number][]): [number, number][] {
  const pts = ring.map(([lat, lon]) => [lon, lat] as [number, number]);
  if (pts.length > 0) pts.push(pts[0]);
  return pts;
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
  const [mapReady, setMapReady] = useState(false);

  const [theme, setTheme] = useState<HudTheme>("CYBER_CYAN");
  const [pitch3d, setPitch3d] = useState(42);
  const [editorOpen, setEditorOpen] = useState(true);
  const [cursorCoord, setCursorCoord] = useState({ lat: 28.67, lon: 77.21 });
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

  // Apply editable anime vector styling onto Carto Dark Matter GL style
  const applyVectorTheme = (map: maplibregl.Map, t: HudTheme) => {
    const cfg = THEME_CONFIG[t];
    const style = map.getStyle();
    if (!style?.layers) return;
    for (const layer of style.layers) {
      try {
        if (layer.type === "background") {
          map.setPaintProperty(layer.id, "background-color", cfg.bg);
        } else if (layer.id.includes("water") && layer.type === "fill") {
          map.setPaintProperty(layer.id, "fill-color", cfg.water);
        } else if (layer.type === "line" && (layer.id.includes("road") || layer.id.includes("highway") || layer.id.includes("street"))) {
          const isMajor =
            layer.id.includes("motorway") ||
            layer.id.includes("trunk") ||
            layer.id.includes("primary") ||
            layer.id.includes("highway");
          map.setPaintProperty(layer.id, "line-color", isMajor ? cfg.majorRoad : cfg.minorRoad);
          map.setPaintProperty(layer.id, "line-opacity", isMajor ? 0.58 : 0.4);
        }
      } catch {
        // Skip unsupported paint properties per layer
      }
    }
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
      center: [77.21, 28.67],
      zoom: 11.4,
      pitch: pitch3d,
      bearing: -10,
      maxBounds: [
        [76.8, 28.38],
        [77.55, 28.9],
      ],
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-left");

    map.on("mousemove", (e) => {
      setCursorCoord({
        lat: Number(e.lngLat.lat.toFixed(4)),
        lon: Number(e.lngLat.lng.toFixed(4)),
      });
    });

    map.on("load", () => {
      applyVectorTheme(map, theme);

      map.addSource("fp-zones", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addSource("fp-subzones", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "fp-zones-fill",
        type: "fill",
        source: "fp-zones",
        paint: {
          "fill-color": ["get", "color"],
          "fill-opacity": ["get", "fillOpacity"],
        },
      });
      map.addLayer({
        id: "fp-zones-line",
        type: "line",
        source: "fp-zones",
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["get", "lineWidth"],
          "line-opacity": ["get", "lineOpacity"],
        },
      });

      map.addLayer({
        id: "fp-subzones-fill",
        type: "fill",
        source: "fp-subzones",
        paint: {
          "fill-color": ["get", "color"],
          "fill-opacity": ["get", "fillOpacity"],
        },
      });
      map.addLayer({
        id: "fp-subzones-line",
        type: "line",
        source: "fp-subzones",
        paint: {
          "line-color": ["get", "color"],
          "line-width": 1,
          "line-dasharray": [3, 3],
          "line-opacity": ["get", "lineOpacity"],
        },
      });

      map.addLayer({
        id: "fp-zone-labels",
        type: "symbol",
        source: "fp-zones",
        layout: {
          "text-field": ["get", "label"],
          "text-size": 11,
          "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          "text-allow-overlap": true,
        },
        paint: {
          "text-color": ["get", "labelColor"],
          "text-halo-color": "#020617",
          "text-halo-width": 1.5,
        },
      });

      map.on("click", "fp-zones-fill", (ev) => {
        const feat = ev.features?.[0];
        if (!feat || !feat.properties?.inScope) return;
        const found = zones.find((z) => z.zoneId === feat.properties?.zoneId);
        if (found) onSelectZone(found);
      });

      map.on("mousemove", "fp-zones-fill", (ev) => {
        const inScope = ev.features?.[0]?.properties?.inScope;
        map.getCanvas().style.cursor = inScope ? "pointer" : "";
      });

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

  // Live theme + 3D pitch updates
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    applyVectorTheme(map, theme);
  }, [theme, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ pitch: pitch3d, duration: 450 });
  }, [pitch3d]);

  // Update Zones, Sub-Zones & Tactical Entity HUD Markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const zoneFeatures = layers.zones
      ? zones.map((z) => {
          const inScope =
            adminUser.adminTier === "CAMP"
              ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === z.zoneId)
              : isInJurisdiction({ zoneId: z.zoneId }, adminUser);
          const color = inScope ? RISK_HEX[z.riskLevel] : "#475569";
          return {
            type: "Feature" as const,
            properties: {
              zoneId: z.zoneId,
              inScope,
              color,
              fillOpacity: inScope ? 0.14 : 0.04,
              lineWidth: inScope ? 2 : 1,
              lineOpacity: inScope ? 0.9 : 0.22,
              label: `${z.wardCode} ${z.name.toUpperCase()} · ${z.tempC}°C`,
              labelColor: inScope ? "#e2e8f0" : "#64748b",
            },
            geometry: {
              type: "Polygon" as const,
              coordinates: [toGeoJsonCoords(z.polygonCoords)],
            },
          };
        })
      : [];

    const subZoneFeatures = layers.subZones
      ? zones.flatMap((z) => {
          const inScope =
            adminUser.adminTier === "CAMP"
              ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === z.zoneId)
              : isInJurisdiction({ zoneId: z.zoneId }, adminUser);
          return (z.subZones || []).map((sz: SubZone) => ({
            type: "Feature" as const,
            properties: {
              subZoneId: sz.subZoneId,
              inScope,
              color: inScope ? RISK_HEX[sz.riskLevel] : "#475569",
              fillOpacity: inScope ? 0.07 : 0.02,
              lineOpacity: inScope ? 0.5 : 0.15,
            },
            geometry: {
              type: "Polygon" as const,
              coordinates: [toGeoJsonCoords(sz.polygonCoords)],
            },
          }));
        })
      : [];

    (map.getSource("fp-zones") as maplibregl.GeoJSONSource)?.setData({
      type: "FeatureCollection",
      features: zoneFeatures,
    });
    (map.getSource("fp-subzones") as maplibregl.GeoJSONSource)?.setData({
      type: "FeatureCollection",
      features: subZoneFeatures,
    });

    // Clear and rebuild HUD markers
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const addMarker = (lon: number, lat: number, el: HTMLElement) => {
      const m = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([lon, lat]).addTo(map);
      markersRef.current.push(m);
    };

    // 1. Admins / Camps / Shelters / Clinics (Purple/Indigo Hex Badges)
    if (layers.admins) {
      for (const s of shelters) {
        const inScope = isInJurisdiction({ zoneId: s.zoneId, shelterId: s.shelterId }, adminUser);
        const el = document.createElement("button");
        el.type = "button";
        el.title = `${s.name} (${s.bedsOpen}/${s.bedsTotal} beds)`;
        el.style.pointerEvents = inScope ? "auto" : "none";
        el.style.opacity = inScope ? "1" : "0.26";
        el.className = "group relative flex items-center justify-center";
        const badgeColor =
          s.type === "CLINIC" ? "#38bdf8" : s.type === "RELIEF_CAMP" ? "#c084fc" : "#818cf8";
        el.innerHTML = `
          <div style="border-color:${badgeColor};background:rgba(9,13,28,0.9)" class="flex h-6 w-6 items-center justify-center rounded-md border text-[9px] font-bold text-white shadow-md">
            ${s.type === "CLINIC" ? "H+" : s.type === "RELIEF_CAMP" ? "C" : "S"}
          </div>
          <span class="pointer-events-none absolute -bottom-4 whitespace-nowrap rounded bg-slate-950/90 px-1 text-[8px] font-mono text-slate-300 opacity-0 group-hover:opacity-100">
            ${s.shelterId.toUpperCase()} · ${s.bedsOpen}B
          </span>
        `;
        if (inScope) el.onclick = () => onSelectShelter(s);
        addMarker(s.lon, s.lat, el);
      }
    }

    // 2. Relief Drivers & Volunteers
    for (const v of volunteers) {
      const isDriver = v.unitRole === "RELIEF_DRIVER";
      if (isDriver && !layers.drivers) continue;
      if (!isDriver && !layers.volunteers) continue;

      const inScope =
        adminUser.adminTier === "CAMP" ? false : isInJurisdiction({ zoneId: v.zoneId }, adminUser);
      const el = document.createElement("div");
      el.style.pointerEvents = inScope ? "auto" : "none";
      el.style.opacity = inScope ? "1" : "0.24";
      el.title = `${v.name} · ${v.vehicle || v.skills.join(", ")}`;
      if (isDriver) {
        el.innerHTML = `
          <div class="flex items-center gap-1 rounded border border-cyan-400/70 bg-cyan-950/90 px-1.5 py-0.5 text-[9px] font-mono font-bold text-cyan-200 shadow-[0_0_10px_rgba(34,211,238,0.45)]">
            ▲ DRV
          </div>
        `;
      } else {
        el.innerHTML = `
          <div class="h-3.5 w-3.5 rotate-45 border border-emerald-300 ${
            v.available ? "bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.75)]" : "bg-slate-600"
          }"></div>
        `;
      }
      addMarker(v.lon, v.lat, el);
    }

    // 3. Members (High-Risk Citizens)
    if (layers.members) {
      for (const m of members) {
        const inScope =
          adminUser.adminTier === "CAMP" ? false : isInJurisdiction({ zoneId: m.zoneId }, adminUser);
        const el = document.createElement("div");
        el.style.pointerEvents = inScope ? "auto" : "none";
        el.style.opacity = inScope ? "0.95" : "0.22";
        el.title = `${m.name} (${m.age}) · ${m.riskTag}`;
        const ringColor = m.checkinStatus === "OK" ? "bg-slate-400" : "bg-amber-400";
        el.innerHTML = `<div class="h-2.5 w-2.5 rounded-full border border-slate-950 ${ringColor}"></div>`;
        addMarker(m.lon, m.lat, el);
      }
    }

    // 4. Live SOS / Unhoused / Med-Check Reticles
    if (layers.incidents) {
      for (const inc of incidents) {
        const inScope = isInJurisdiction(
          { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
          adminUser
        );
        const isSelected = inc.incidentId === selectedIncidentId;
        const color =
          !inScope
            ? "#64748b"
            : inc.type === "SOS"
            ? "#ef4444"
            : inc.type === "UNHOUSED"
            ? "#06b6d4"
            : "#f59e0b";

        const el = document.createElement("button");
        el.type = "button";
        el.style.pointerEvents = inScope ? "auto" : "none";
        el.style.opacity = inScope ? "1" : "0.28";
        el.title = `[${inc.type}] ${inc.reporterName} (Severity ${inc.triage.severityScore}/10)`;
        el.className = "relative flex items-center justify-center";
        el.innerHTML = `
          <div style="border-color:${color}" class="${
            inScope ? "fp-reticle-spin" : ""
          } flex h-9 w-9 items-center justify-center rounded-full border border-dashed ${
            isSelected ? "scale-125" : ""
          }">
            <div style="background:${color}" class="h-3 w-3 rounded-full shadow-[0_0_14px_${color}]"></div>
          </div>
          <span style="border-color:${color};color:${color}" class="absolute -top-4 whitespace-nowrap rounded border bg-slate-950/95 px-1 text-[9px] font-mono font-bold">
            ${inc.type} ${inc.triage.severityScore}/10
          </span>
        `;
        if (inScope) el.onclick = () => onSelectIncident(inc);
        addMarker(inc.lon, inc.lat, el);
      }
    }
  }, [
    mapReady,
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
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-cyan-500/30 bg-[#030712]">
      <div ref={containerRef} className="h-full w-full" />

      {/* Tactical Anime HUD Grid & Scanlines */}
      {layers.gridOverlay && (
        <div className="fp-tactical-grid fp-scanlines pointer-events-none absolute inset-0 z-10" />
      )}

      {/* Corner HUD Brackets + Coordinates */}
      <div className="pointer-events-none absolute left-3 top-3 z-20 rounded border border-cyan-500/40 bg-slate-950/85 px-2.5 py-1 font-mono text-[10px] text-cyan-300">
        <span className="inline-flex items-center gap-1.5">
          <Crosshair className="h-3 w-3 text-cyan-400" />
          NCT DELHI GRID · {cursorCoord.lat}°N {cursorCoord.lon}°E
        </span>
      </div>

      {/* Interactive Map Interface Customizer */}
      <div className="absolute right-3 top-3 z-20 flex flex-col items-end gap-2">
        <button
          onClick={() => setEditorOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-slate-950/90 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-cyan-300 hover:bg-slate-900"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" /> HUD Editor
        </button>

        {editorOpen && (
          <div className="w-60 rounded-xl border border-cyan-500/30 bg-slate-950/95 p-3 font-mono text-[11px] shadow-2xl backdrop-blur">
            <div className="mb-2 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-cyan-400">
              <span className="inline-flex items-center gap-1">
                <Layers className="h-3 w-3" /> Interface Theme
              </span>
              <button
                onClick={() => setPitch3d((p) => (p === 0 ? 42 : 0))}
                className="rounded border border-cyan-500/40 px-1.5 py-0.5 text-[9px] text-cyan-200"
              >
                {pitch3d === 0 ? "2D Flat" : "3D 42°"}
              </button>
            </div>

            <div className="mb-3 grid grid-cols-3 gap-1">
              {(Object.keys(THEME_CONFIG) as HudTheme[]).map((t) => (
                <button
                  key={t}
                  onClick={() => setTheme(t)}
                  className={`rounded border px-1.5 py-1 text-[9px] ${
                    theme === t
                      ? "border-cyan-400 bg-cyan-500/20 text-white"
                      : "border-slate-800 text-slate-400"
                  }`}
                >
                  {t.split("_")[0]}
                </button>
              ))}
            </div>

            <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Active Layers
            </div>
            <div className="grid grid-cols-2 gap-1 text-[10px]">
              {(
                [
                  ["zones", "Zones (10)"],
                  ["subZones", "Sub-Zones (40)"],
                  ["drivers", "▲ Drivers"],
                  ["volunteers", "◆ Volunteers"],
                  ["members", "● Members"],
                  ["admins", "⬡ Camps/Admin"],
                  ["incidents", "◎ SOS Locks"],
                  ["gridOverlay", "HUD Grid"],
                ] as [keyof LayerVisibility, string][]
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => toggleLayer(k)}
                  className={`rounded border px-2 py-1 text-left ${
                    layers[k]
                      ? "border-cyan-500/40 bg-cyan-950/50 text-cyan-200"
                      : "border-slate-800 bg-slate-900/50 text-slate-500"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
