"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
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

const RISK_HEAT_COLOR: Record<Zone["riskLevel"], string> = {
  CRITICAL: "#dc2626",
  WATCH: "#d97706",
  NORMAL: "#64748b",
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
  const [zoomLevel, setZoomLevel] = useState<number>(10.7);
  const [hoverInfo, setHoverInfo] = useState<string | null>(null);

  // Natural zoom controls road/pin density only (never controls user authority/tier)
  const detailTier = zoomLevel >= 13.0 ? 3 : zoomLevel >= 11.4 ? 2 : 1;

  const applyGrayscaleBase = (map: maplibregl.Map, tier: number) => {
    const style = map.getStyle();
    if (!style?.layers) return;
    for (const layer of style.layers) {
      if (layer.id.startsWith("fp-")) continue;
      try {
        if (layer.type === "background") {
          map.setPaintProperty(layer.id, "background-color", "#0b0c0e");
        } else if (layer.id.includes("water") && layer.type === "fill") {
          map.setPaintProperty(layer.id, "fill-color", "#14171c");
        } else if (
          layer.type === "line" &&
          (layer.id.includes("road") || layer.id.includes("highway") || layer.id.includes("street"))
        ) {
          const isMajor =
            layer.id.includes("motorway") ||
            layer.id.includes("trunk") ||
            layer.id.includes("primary") ||
            layer.id.includes("highway");
          map.setPaintProperty(layer.id, "line-color", isMajor ? "#525866" : "#272b33");
          map.setPaintProperty(
            layer.id,
            "line-opacity",
            isMajor ? (tier >= 2 ? 0.72 : 0.42) : tier >= 2 ? 0.45 : 0.18
          );
        } else if (layer.type === "symbol") {
          map.setPaintProperty(layer.id, "text-opacity", tier >= 3 ? 0.65 : tier === 2 ? 0.32 : 0.12);
        }
      } catch {
        // Ignore layers without matching properties
      }
    }
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
      center: [77.14, 28.65],
      zoom: 10.7,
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

      map.addSource("fp-zones", { type: "geojson", data: zonesRes });
      map.addSource("fp-subzones", { type: "geojson", data: subZonesRes });
      map.addSource("fp-outside-mask", { type: "geojson", data: maskRes });
      map.addSource("fp-delhi-boundary", { type: "geojson", data: boundaryRes });
      map.addSource("fp-routes", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addSource("fp-heatmap-pts", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "fp-zones-fill",
        type: "fill",
        source: "fp-zones",
        paint: {
          "fill-color": ["coalesce", ["get", "color"], "#64748b"],
          "fill-opacity": ["coalesce", ["get", "fillOpacity"], 0.14],
        },
      });

      map.addLayer({
        id: "fp-thermal-heatmap",
        type: "heatmap",
        source: "fp-heatmap-pts",
        paint: {
          "heatmap-weight": ["coalesce", ["get", "weight"], 0.5],
          "heatmap-intensity": 0.82,
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 10, 62, 13, 110],
          "heatmap-opacity": 0.34,
          "heatmap-color": [
            "interpolate",
            ["linear"],
            ["heatmap-density"],
            0,
            "rgba(0,0,0,0)",
            0.3,
            "rgba(148, 163, 184, 0.25)",
            0.6,
            "rgba(217, 119, 6, 0.45)",
            1,
            "rgba(220, 38, 38, 0.65)",
          ],
        },
      });

      map.addLayer({
        id: "fp-subzones-line",
        type: "line",
        source: "fp-subzones",
        paint: {
          "line-color": ["coalesce", ["get", "lineColor"], "#71717a"],
          "line-width": 0.7,
          "line-opacity": ["coalesce", ["get", "lineOpacity"], 0],
        },
      });

      map.addLayer({
        id: "fp-zones-line",
        type: "line",
        source: "fp-zones",
        paint: {
          "line-color": ["coalesce", ["get", "lineColor"], "#71717a"],
          "line-width": 1.2,
          "line-opacity": ["coalesce", ["get", "lineOpacity"], 0.55],
        },
      });

      map.addLayer({
        id: "fp-routes-line",
        type: "line",
        source: "fp-routes",
        paint: {
          "line-color": ["coalesce", ["get", "color"], "#ef4444"],
          "line-width": 2.6,
          "line-dasharray": [2, 1.4],
          "line-opacity": 0.9,
        },
      });

      map.addLayer({
        id: "fp-outside-mask-fill",
        type: "fill",
        source: "fp-outside-mask",
        paint: {
          "fill-color": "#050608",
          "fill-opacity": 0.9,
        },
      });

      map.addLayer({
        id: "fp-delhi-border",
        type: "line",
        source: "fp-delhi-boundary",
        paint: {
          "line-color": "#a1a1aa",
          "line-width": 1.8,
          "line-opacity": 0.85,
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
          "text-color": ["coalesce", ["get", "labelColor"], "#d4d4d8"],
          "text-halo-color": "#09090b",
          "text-halo-width": 1.6,
        },
      });

      map.on("click", "fp-zones-fill", (ev) => {
        const props = ev.features?.[0]?.properties;
        if (!props || !props.inScope) return;
        const found = zones.find((z) => z.zoneId === props.zoneId);
        if (found) {
          onSelectZone(found);
          map.flyTo({ center: [found.lon, found.lat], zoom: 12.4, duration: 750 });
        }
      });

      applyGrayscaleBase(map, 1);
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

    applyGrayscaleBase(map, detailTier);

    const zoneMap = new Map(zones.map((z) => [z.zoneId, z]));

    const enrichedZones: GeoFeatureCollection = {
      type: "FeatureCollection",
      features: baseGeo.zones.features.map((feat) => {
        const zoneId = String(feat.properties.zoneId);
        const z = zoneMap.get(zoneId);
        const inScope =
          adminUser.adminTier === "CAMP"
            ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === zoneId)
            : isInJurisdiction({ zoneId }, adminUser);
        const color = inScope && z ? RISK_HEAT_COLOR[z.riskLevel] : "#27272a";
        return {
          ...feat,
          properties: {
            ...feat.properties,
            inScope,
            color,
            fillOpacity: inScope ? (z?.riskLevel === "CRITICAL" ? 0.2 : 0.1) : 0.05,
            lineColor: inScope ? "#71717a" : "#27272a",
            lineOpacity: inScope ? 0.65 : 0.15,
            label: z ? `${z.name.toUpperCase()} · ${z.tempC}°C` : String(feat.properties.name),
            labelColor: inScope ? "#e4e4e7" : "#3f3f46",
          },
        };
      }),
    };

    const enrichedSubZones: GeoFeatureCollection = {
      type: "FeatureCollection",
      features:
        detailTier >= 2
          ? baseGeo.subZones.features.map((feat) => {
              const zoneId = String(feat.properties.zoneId);
              const inScope =
                adminUser.adminTier === "CAMP"
                  ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === zoneId)
                  : isInJurisdiction({ zoneId }, adminUser);
              return {
                ...feat,
                properties: {
                  ...feat.properties,
                  lineColor: inScope ? "#71717a" : "#27272a",
                  lineOpacity: inScope ? 0.38 : 0.08,
                },
              };
            })
          : [],
    };

    // Only emit heatmap weights for in-jurisdiction zones so outside-jurisdiction remains grayed out
    const heatPoints: GeoFeatureCollection = {
      type: "FeatureCollection",
      features: zones
        .filter((z) =>
          adminUser.adminTier === "CAMP"
            ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === z.zoneId)
            : isInJurisdiction({ zoneId: z.zoneId }, adminUser)
        )
        .map((z) => ({
          type: "Feature",
          properties: {
            weight: z.riskLevel === "CRITICAL" ? 1 : z.riskLevel === "WATCH" ? 0.65 : 0.25,
          },
          geometry: { type: "Point", coordinates: [z.lon, z.lat] },
        })),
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
                    properties: { color: "#f59e0b" },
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
    (map.getSource("fp-heatmap-pts") as maplibregl.GeoJSONSource)?.setData(heatPoints as never);
    (map.getSource("fp-routes") as maplibregl.GeoJSONSource)?.setData(routeFeatures as never);

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const addMarker = (lon: number, lat: number, el: HTMLElement) => {
      const m = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([lon, lat]).addTo(map);
      markersRef.current.push(m);
    };

    // Camps & Shelters (outside jurisdiction strictly grayed out & non-interactive)
    for (const s of shelters) {
      const inScope = isInJurisdiction({ zoneId: s.zoneId, shelterId: s.shelterId }, adminUser);
      const el = document.createElement("div");
      el.style.pointerEvents = inScope ? "auto" : "none";
      el.style.opacity = inScope ? "1" : "0.18";
      el.onmouseenter = () =>
        inScope && setHoverInfo(`CAMP // ${s.name} · ${s.bedsOpen}/${s.bedsTotal} Beds Open`);
      el.onmouseleave = () => setHoverInfo(null);
      const border = !inScope ? "#3f3f46" : s.type === "CLINIC" ? "#ef4444" : "#f59e0b";
      el.innerHTML = `
        <div class="flex items-center gap-1">
          <div style="border-color:${border}" class="flex h-5 w-5 items-center justify-center rounded border bg-[#0d0c0e]/95 font-mono text-[9px] font-bold text-stone-100">
            ${s.type === "CLINIC" ? "H+" : s.type === "RELIEF_CAMP" ? "C" : "S"}
          </div>
          ${
            detailTier >= 3 && inScope
              ? `<span class="rounded bg-black/85 px-1 font-mono text-[8.5px] text-amber-200">${s.bedsOpen}B</span>`
              : ""
          }
        </div>
      `;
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
      el.style.opacity = inScope ? "1" : "0.16";
      el.onmouseenter = () =>
        inScope && setHoverInfo(`RESPONDER // ${v.name} · ${v.vehicle || v.skills.join(", ")}`);
      el.onmouseleave = () => setHoverInfo(null);
      if (isDriver) {
        el.innerHTML = `
          <div class="rounded border ${
            inScope ? "border-amber-400/80 text-amber-200" : "border-zinc-700 text-zinc-600"
          } bg-[#140e08]/95 px-1.5 py-0.5 font-mono text-[9px] font-bold">
            ▲ ${detailTier >= 3 && inScope ? v.name.split(" ")[0] : "DRV"}
          </div>
        `;
      } else {
        el.innerHTML = `<div class="h-2.5 w-2.5 rotate-45 border ${
          inScope
            ? v.available
              ? "border-amber-200 bg-amber-400"
              : "border-stone-500 bg-stone-600"
            : "border-zinc-700 bg-zinc-800"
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
        el.style.opacity = inScope ? "0.95" : "0.16";
        el.onmouseenter = () => inScope && setHoverInfo(`MEMBER // ${m.name} (${m.age}) · ${m.riskTag}`);
        el.onmouseleave = () => setHoverInfo(null);
        el.innerHTML = `<div class="h-2.5 w-2.5 rounded-full border border-black ${
          !inScope ? "bg-zinc-700" : m.checkinStatus === "OK" ? "bg-stone-400" : "bg-amber-400"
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
      const color = !inScope ? "#3f3f46" : inc.type === "SOS" ? "#ef4444" : "#f59e0b";

      const el = document.createElement("button");
      el.type = "button";
      el.style.pointerEvents = inScope ? "auto" : "none";
      el.style.opacity = inScope ? "1" : "0.2";
      el.onmouseenter = () =>
        inScope &&
        setHoverInfo(
          `[${inc.type}] ${inc.reporterName} · ${inc.zoneName} · SEV ${inc.triage.severityScore}/10 (${inc.status})`
        );
      el.onmouseleave = () => setHoverInfo(null);
      el.className = "relative flex items-center justify-center";
      el.innerHTML = `
        <div style="border-color:${color}" class="${
          inScope ? "fp-reticle-spin" : ""
        } flex h-8 w-8 items-center justify-center rounded-full border border-dashed ${
          isSelected ? "scale-125" : ""
        }">
          <div style="background:${color}" class="h-3 w-3 rounded-full shadow-[0_0_12px_${color}]"></div>
        </div>
        ${
          detailTier >= 2 && inScope
            ? `<span style="border-color:${color};color:${color}" class="absolute -top-4 whitespace-nowrap rounded border bg-[#09090b]/95 px-1 font-mono text-[8.5px] font-bold">${inc.type} · ${inc.triage.severityScore}/10</span>`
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
    shelters,
    volunteers,
    members,
    incidents,
    selectedIncidentId,
    onSelectIncident,
  ]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#08090b]">
      <div ref={containerRef} className="h-full w-full" />

      {/* Top-Center Authority Level Switcher (HQ -> Ward -> Camp Desk) + Hover Tooltip */}
      <div className="fixed left-1/2 top-3 z-20 flex -translate-x-1/2 flex-col items-center gap-1.5">
        <div className="flex items-center gap-2 rounded-full border border-amber-500/35 bg-[#0b0a0c]/88 px-3.5 py-1.5 font-mono text-[10.5px] backdrop-blur-md">
          <span className="font-bold text-amber-300">AUTHORITY LEVEL:</span>
          <select
            aria-label="Authority Jurisdiction Level"
            value={`${adminUser.adminTier || "HQ"}:${adminUser.scopeId || ""}`}
            onChange={(e) => {
              const [tier, id] = e.target.value.split(":");
              onSwitchScope(tier as AdminTier, id || null);
            }}
            className="bg-transparent font-bold text-white focus:outline-none"
          >
            <option value="HQ:" className="bg-zinc-900">
              HQ // ALL DELHI (OVERSIGHT & WARNINGS)
            </option>
            <option value="WARD:zone_jahangirpuri" className="bg-zinc-900">
              WARD // JAHANGIRPURI (DISPATCH)
            </option>
            <option value="WARD:zone_kashmere_gate" className="bg-zinc-900">
              WARD // KASHMERE GATE (DISPATCH)
            </option>
            <option value="CAMP:shl_01" className="bg-zinc-900">
              CAMP DESK // RAIN BASERA #14 (HANDOFF)
            </option>
          </select>
        </div>

        {hoverInfo && (
          <div className="pointer-events-none rounded-lg border border-amber-500/40 bg-black/90 px-3 py-1 font-mono text-[11px] text-amber-200 shadow-lg">
            {hoverInfo}
          </div>
        )}
      </div>

      {/* Bottom-Center Unobtrusive Map Legend */}
      <div className="pointer-events-none fixed bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-4 rounded-full border border-stone-800/90 bg-black/75 px-4 py-1 font-mono text-[9.5px] text-stone-400 backdrop-blur-md">
        <span className="text-red-400">◎ SOS / ALERT</span>
        <span className="text-amber-300">▲ RELIEF DRIVER</span>
        <span className="text-amber-200">◆ VOLUNTEER</span>
        <span className="text-stone-300">● MEMBER</span>
        <span className="text-amber-400">S/C/H+ CAMP</span>
      </div>
    </div>
  );
}
