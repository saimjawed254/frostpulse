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

export type HudTheme = "GOLD_CRIMSON" | "CRIMSON_OPS" | "OBSIDIAN";

interface LayerVisibility {
  zones: boolean;
  subZones: boolean;
  routes: boolean;
  admins: boolean;
  drivers: boolean;
  volunteers: boolean;
  members: boolean;
  incidents: boolean;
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
  GOLD_CRIMSON: {
    bg: "#070607",
    water: "#190a0c",
    majorRoad: "#d97706",
    minorRoad: "#291c0d",
    border: "#f59e0b",
    label: "GOLD/RED",
  },
  CRIMSON_OPS: {
    bg: "#090406",
    water: "#1f080e",
    majorRoad: "#dc2626",
    minorRoad: "#2a1116",
    border: "#ef4444",
    label: "CRIMSON",
  },
  OBSIDIAN: {
    bg: "#070709",
    water: "#131318",
    majorRoad: "#78716c",
    minorRoad: "#1f1d1b",
    border: "#a8a29e",
    label: "OBSIDIAN",
  },
};

const RISK_HEX: Record<Zone["riskLevel"], string> = {
  CRITICAL: "#ef4444",
  WATCH: "#f59e0b",
  NORMAL: "#a16207",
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
  const [theme, setTheme] = useState<HudTheme>("GOLD_CRIMSON");
  const [cursorCoord, setCursorCoord] = useState({ lat: 28.65, lon: 77.18 });
  const [hoveredWard, setHoveredWard] = useState<string | null>(null);
  const [layers, setLayers] = useState<LayerVisibility>({
    zones: true,
    subZones: true,
    routes: true,
    admins: true,
    drivers: true,
    volunteers: true,
    members: true,
    incidents: true,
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
          map.setPaintProperty(layer.id, "line-opacity", isMajor ? 0.52 : 0.34);
        } else if (layer.type === "symbol") {
          map.setPaintProperty(layer.id, "text-opacity", 0.4);
        }
      } catch {
        // Ignore layers without matching properties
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
      map.addSource("fp-routes", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "fp-zones-fill",
        type: "fill",
        source: "fp-zones",
        paint: {
          "fill-color": ["coalesce", ["get", "color"], "#d97706"],
          "fill-opacity": ["coalesce", ["get", "fillOpacity"], 0.14],
        },
      });

      map.addLayer({
        id: "fp-subzones-fill",
        type: "fill",
        source: "fp-subzones",
        paint: {
          "fill-color": ["coalesce", ["get", "color"], "#f59e0b"],
          "fill-opacity": ["coalesce", ["get", "fillOpacity"], 0.04],
        },
      });
      map.addLayer({
        id: "fp-subzones-line",
        type: "line",
        source: "fp-subzones",
        paint: {
          "line-color": ["coalesce", ["get", "lineColor"], "#f59e0b"],
          "line-width": 0.65,
          "line-opacity": ["coalesce", ["get", "lineOpacity"], 0.28],
        },
      });

      map.addLayer({
        id: "fp-zones-line",
        type: "line",
        source: "fp-zones",
        paint: {
          "line-color": ["coalesce", ["get", "color"], "#f59e0b"],
          "line-width": ["coalesce", ["get", "lineWidth"], 1.7],
          "line-opacity": ["coalesce", ["get", "lineOpacity"], 0.85],
        },
      });

      // Gold & Crimson Dispatch Vector Routes (Camp -> Volunteer/Driver -> Incident)
      map.addLayer({
        id: "fp-routes-line",
        type: "line",
        source: "fp-routes",
        paint: {
          "line-color": ["coalesce", ["get", "color"], "#ef4444"],
          "line-width": 2.4,
          "line-dasharray": [2, 1.5],
          "line-opacity": 0.92,
        },
      });

      map.addLayer({
        id: "fp-outside-mask-fill",
        type: "fill",
        source: "fp-outside-mask",
        paint: {
          "fill-color": "#040305",
          "fill-opacity": 0.88,
        },
      });

      map.addLayer({
        id: "fp-delhi-border",
        type: "line",
        source: "fp-delhi-boundary",
        paint: {
          "line-color": THEME_CONFIG[theme].border,
          "line-width": 2,
          "line-opacity": 0.9,
        },
      });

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
          "text-color": ["coalesce", ["get", "labelColor"], "#fef3c7"],
          "text-halo-color": "#070607",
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
            const color = inScope && z ? RISK_HEX[z.riskLevel] : "#3f3a36";
            return {
              ...feat,
              properties: {
                ...feat.properties,
                inScope,
                color,
                fillOpacity: inScope ? 0.16 : 0.05,
                lineWidth: inScope ? 1.8 : 0.9,
                lineOpacity: inScope ? 0.9 : 0.24,
                label: z
                  ? `${z.wardCode} ${z.name.toUpperCase()}\n${z.tempC}°C · ΔT ${z.deltaT6h}°C`
                  : String(feat.properties.name),
                labelColor: inScope ? "#fef3c7" : "#57534e",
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
            const color = inScope && z ? RISK_HEX[z.riskLevel] : "#3f3a36";
            return {
              ...feat,
              properties: {
                ...feat.properties,
                inScope,
                color,
                fillOpacity: inScope ? 0.05 : 0.015,
                lineColor: inScope ? THEME_CONFIG[theme].border : "#3f3a36",
                lineOpacity: inScope ? 0.3 : 0.12,
              },
            };
          })
        : [],
    };

    // Active Gold & Red Dispatch Routes
    const routeFeatures: GeoFeatureCollection = {
      type: "FeatureCollection",
      features: layers.routes
        ? incidents
            .filter((inc) => inc.assignedVolunteer || inc.targetShelterId)
            .flatMap((inc) => {
              const inScope = isInJurisdiction(
                { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
                adminUser
              );
              if (!inScope) return [];
              const items: GeoFeatureCollection["features"] = [];
              const vol = inc.assignedVolunteer
                ? volunteers.find((v) => v.userId === inc.assignedVolunteer?.userId)
                : null;
              const shl = inc.targetShelterId
                ? shelters.find((s) => s.shelterId === inc.targetShelterId)
                : null;

              if (vol && shl) {
                items.push({
                  type: "Feature",
                  properties: { color: "#f59e0b" },
                  geometry: {
                    type: "LineString",
                    coordinates: [
                      [shl.lon, shl.lat],
                      [vol.lon, vol.lat],
                    ],
                  },
                });
              }
              if (vol) {
                items.push({
                  type: "Feature",
                  properties: { color: "#ef4444" },
                  geometry: {
                    type: "LineString",
                    coordinates: [
                      [vol.lon, vol.lat],
                      [inc.lon, inc.lat],
                    ],
                  },
                });
              }
              return items;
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

    // Camps / Shelters / Clinics (Gold & Warm Crimson Admin Nodes)
    if (layers.admins) {
      for (const s of shelters) {
        const inScope = isInJurisdiction({ zoneId: s.zoneId, shelterId: s.shelterId }, adminUser);
        const el = document.createElement("button");
        el.type = "button";
        el.title = `${s.name} · Beds ${s.bedsOpen}/${s.bedsTotal}`;
        el.style.pointerEvents = inScope ? "auto" : "none";
        el.style.opacity = inScope ? "1" : "0.22";
        const border =
          s.type === "CLINIC" ? "#ef4444" : s.type === "RELIEF_CAMP" ? "#fbbf24" : "#d97706";
        el.innerHTML = `
          <div style="border-color:${border};background:rgba(12,9,8,0.9)" class="flex h-5 w-5 items-center justify-center rounded border font-mono text-[9px] font-bold text-amber-100">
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
          <div class="rounded border border-amber-400/80 bg-[#140d07]/95 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-200 shadow-[0_0_10px_rgba(245,158,11,0.35)]">
            ▲ DRV
          </div>
        `;
      } else {
        el.innerHTML = `
          <div class="h-3 w-3 rotate-45 border border-amber-200 ${
            v.available ? "bg-amber-500" : "bg-stone-600"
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
        const dotColor = m.checkinStatus === "OK" ? "bg-stone-400" : "bg-amber-400";
        el.innerHTML = `<div class="h-2.5 w-2.5 rounded-full border border-black ${dotColor}"></div>`;
        addMarker(m.lon, m.lat, el);
      }
    }

    // Live Incidents + Image-1 Style Floating Angled Dispatch Callout
    if (layers.incidents) {
      for (const inc of incidents) {
        const inScope = isInJurisdiction(
          { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
          adminUser
        );
        const isSelected = inc.incidentId === selectedIncidentId;
        const color = !inScope
          ? "#57534e"
          : inc.type === "SOS"
          ? "#ef4444"
          : inc.type === "UNHOUSED"
          ? "#f59e0b"
          : "#fb923c";

        const el = document.createElement("button");
        el.type = "button";
        el.style.pointerEvents = inScope ? "auto" : "none";
        el.style.opacity = inScope ? "1" : "0.24";
        el.title = `[${inc.type}] ${inc.reporterName} · SEV ${inc.triage.severityScore}/10`;
        el.className = "relative flex items-center justify-center";

        const dispatchCallout =
          inScope && inc.assignedVolunteer
            ? `<div class="pointer-events-none absolute bottom-9 left-5 w-44 rounded border border-amber-400/50 bg-[#0b0808]/90 px-2.5 py-1.5 text-left shadow-xl backdrop-blur-md">
                 <div class="font-mono text-[8.5px] font-bold tracking-wider text-amber-300">DISPATCH IN PROGRESS</div>
                 <div class="font-mono text-[11px] font-bold text-white">${inc.assignedVolunteer.etaMin ?? 2} MIN ETA · ${inc.incidentId.toUpperCase()}</div>
                 <div class="truncate font-mono text-[8.5px] text-stone-400">${inc.assignedVolunteer.name}</div>
               </div>`
            : "";

        el.innerHTML = `
          ${dispatchCallout}
          <div style="border-color:${color}" class="${
            inScope ? "fp-reticle-spin" : ""
          } flex h-8 w-8 items-center justify-center rounded-full border border-dashed ${
            isSelected ? "scale-125" : ""
          }">
            <div style="background:${color}" class="h-2.5 w-2.5 rounded-full"></div>
          </div>
          <span style="border-color:${color};color:${color}" class="absolute -top-4 whitespace-nowrap rounded border bg-[#070607]/95 px-1 font-mono text-[8.5px] font-bold">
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
    <div className="relative h-full w-full overflow-hidden bg-[#060507]">
      <div ref={containerRef} className="h-full w-full" />

      {/* Bottom Floating Frosted-Glass Telemetry & Layer Control Strip */}
      <div className="fp-glass fixed bottom-3 left-1/2 z-30 flex -translate-x-1/2 flex-wrap items-center gap-3 rounded-xl px-3.5 py-2 font-mono text-[10px]">
        <div className="flex items-center gap-2 border-r border-amber-500/20 pr-3 text-amber-300">
          <span>{cursorCoord.lat}°N</span>
          <span>{cursorCoord.lon}°E</span>
          {hoveredWard && (
            <span className="hidden border-l border-amber-500/20 pl-2 text-red-300 md:inline">
              {hoveredWard}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              ["zones", "ZONES"],
              ["subZones", "WARDS(290)"],
              ["routes", "ROUTES"],
              ["drivers", "▲ DRV"],
              ["volunteers", "◆ VOL"],
              ["members", "● MEM"],
              ["admins", "⬡ CAMPS"],
              ["incidents", "◎ SOS"],
            ] as [keyof LayerVisibility, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => toggleLayer(k)}
              className={`rounded border px-1.5 py-0.5 text-[9.5px] transition ${
                layers[k]
                  ? "border-amber-400/50 bg-amber-500/15 text-amber-200"
                  : "border-stone-800 bg-transparent text-stone-500 hover:text-stone-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 border-l border-amber-500/20 pl-3">
          {(Object.keys(THEME_CONFIG) as HudTheme[]).map((t) => (
            <button
              key={t}
              onClick={() => setTheme(t)}
              className={`rounded border px-1.5 py-0.5 text-[9.5px] ${
                theme === t
                  ? "border-red-500/60 bg-red-500/20 text-red-200"
                  : "border-stone-800 text-stone-500 hover:text-stone-300"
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
