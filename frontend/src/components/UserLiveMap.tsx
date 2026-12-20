"use client";

import { attachOfflineMapOnStyleError, createInteractiveMap, MAP_STYLE_URL, mapPixelRatio } from "@/lib/mapStyle";
import { routeFeatures, routePosition, type ActiveRouteTrack } from "@/lib/simRoutes";
import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import {
  lowPolyClinicSvg,
  lowPolyShelterSvg,
  lowPolySosGemSvg,
  lowPolyUnhousedSvg,
} from "@/lib/lowPolyMarkers";
import type { Incident, Shelter } from "@/types/frostpulse";

interface UserLiveMapProps {
  lat: number;
  lon: number;
  shelters: Shelter[];
  incidents: Incident[];
  demoRoutes?: ActiveRouteTrack[];
  onSelectIncident?: (inc: Incident) => void;
  focusPoint?: { lat: number; lon: number } | null;
  fullBleed?: boolean;
}

function buildRadiusRingGeoJson(lat: number, lon: number, radiusM = 500) {
  const pts: [number, number][] = [];
  const steps = 64;
  const dLat = radiusM / 111320;
  const dLon = radiusM / (111320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push([lon + Math.cos(a) * dLon, lat + Math.sin(a) * dLat]);
  }
  return {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        properties: {},
        geometry: {
          type: "Polygon" as const,
          coordinates: [pts],
        },
      },
    ],
  };
}

export default function UserLiveMap({
  lat,
  lon,
  shelters,
  incidents,
  demoRoutes,
  onSelectIncident,
  focusPoint,
  fullBleed = false,
}: UserLiveMapProps) {
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const framedRoute = useRef<string | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const onSelectIncidentRef = useRef(onSelectIncident);
  onSelectIncidentRef.current = onSelectIncident;

  const prevCameraRef = useRef<{
    lat: number;
    lon: number;
    focusLat: number | null;
    focusLon: number | null;
  } | null>(null);

  useEffect(() => {
    if (mapUnavailable || !containerRef.current || mapRef.current) return;
    const map = createInteractiveMap({
      container: containerRef.current,
      style: MAP_STYLE_URL,
      center: [lon, lat],
      zoom: 13.8,
      pitch: 24,
      bearing: 0,
      pixelRatio: mapPixelRatio(),
      dragPan: true,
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

    attachOfflineMapOnStyleError(map);
    map.on("load", () => {
      for (const layer of map.getStyle()?.layers || []) {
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
              map.setPaintProperty(id, "line-opacity", 0.9);
              map.setPaintProperty(id, "line-width", [
                "interpolate",
                ["linear"],
                ["zoom"],
                10,
                1.05,
                13,
                1.8,
                16,
                2.8,
              ]);
            } else if (id.includes("primary")) {
              map.setPaintProperty(id, "line-color", "#bae6fd");
              map.setPaintProperty(id, "line-opacity", 0.78);
              map.setPaintProperty(id, "line-width", [
                "interpolate",
                ["linear"],
                ["zoom"],
                10,
                0.75,
                13,
                1.3,
                16,
                2.1,
              ]);
            } else if (id.includes("secondary") || id.includes("tertiary")) {
              map.setPaintProperty(id, "line-color", "#2563eb");
              map.setPaintProperty(id, "line-opacity", 0.75);
              map.setPaintProperty(id, "line-width", [
                "interpolate",
                ["linear"],
                ["zoom"],
                10,
                0.65,
                13,
                1.05,
                16,
                1.7,
              ]);
            } else {
              map.setPaintProperty(id, "line-color", "#1d4ed8");
              map.setPaintProperty(id, "line-opacity", 0.6);
              map.setPaintProperty(id, "line-width", [
                "interpolate",
                ["linear"],
                ["zoom"],
                10,
                0.42,
                13,
                0.75,
                16,
                1.2,
              ]);
            }
          } else if (layer.type === "symbol") {
            map.setPaintProperty(id, "text-color", "#7dd3fc");
            map.setPaintProperty(id, "text-halo-color", "#081426");
            map.setPaintProperty(id, "text-halo-width", 1.2);
          }
        } catch {
          // ignore unsupported paint properties
        }
      }

      map.addSource("fp-user-radius", {
        type: "geojson",
        data: buildRadiusRingGeoJson(lat, lon, 500),
      });
      map.addLayer({
        id: "fp-user-radius-fill",
        type: "fill",
        source: "fp-user-radius",
        paint: {
          "fill-color": "#38bdf8",
          "fill-opacity": 0.055,
        },
      });
      map.addLayer({
        id: "fp-user-radius-line",
        type: "line",
        source: "fp-user-radius",
        paint: {
          "line-color": "#7dd3fc",
          "line-width": 1,
          "line-opacity": 0.28,
          "line-dasharray": [3, 3],
        },
      });
      map.resize();
    });

    map.dragPan.enable();
    map.scrollZoom.enable();
    map.touchZoomRotate.enable();
    map.touchZoomRotate.disableRotation();
    mapRef.current = map;
    prevCameraRef.current = {
      lat,
      lon,
      focusLat: focusPoint?.lat ?? null,
      focusLon: focusPoint?.lon ?? null,
    };

    const ro = new ResizeObserver(() => {
      map.resize();
    });
    ro.observe(containerRef.current);

    return () => {
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      ro.disconnect();
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapUnavailable]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !demoRoutes) return;
    const update = () => {
      let source = map.getSource("fp-sim-routes") as maplibregl.GeoJSONSource | undefined;
      const data: GeoJSON.FeatureCollection = {
        type: "FeatureCollection",
        features: [
          ...routeFeatures(demoRoutes),
          ...demoRoutes.map((route): GeoJSON.Feature<GeoJSON.Point> => ({
            type: "Feature", properties: {},
            geometry: { type: "Point", coordinates: routePosition(route.waypoints, route.progress).point },
          })),
        ],
      };
      if (source) source.setData(data);
      else {
        map.addSource("fp-sim-routes", { type: "geojson", data });
        map.addLayer({
          id: "fp-sim-route-line", source: "fp-sim-routes", type: "line",
          filter: ["==", ["geometry-type"], "LineString"],
          paint: { "line-color": ["case", ["get", "covered"], "#93c5fd", "#34d399"], "line-width": 4 },
        });
        map.addLayer({
          id: "fp-sim-route-responder", source: "fp-sim-routes", type: "circle",
          filter: ["==", ["geometry-type"], "Point"],
          paint: { "circle-radius": 7, "circle-color": "#34d399", "circle-stroke-color": "#062e24", "circle-stroke-width": 2 },
        });
      }
      const route = demoRoutes[0];
      if (route && route.incidentId !== framedRoute.current) {
        framedRoute.current = route.incidentId;
        const bounds = new maplibregl.LngLatBounds(route.waypoints[0], route.waypoints[0]);
        for (const point of route.waypoints) bounds.extend(point);
        map.fitBounds(bounds, { padding: 45, maxZoom: 16, duration: 750 });
      }
    };
    if (map.isStyleLoaded() || map.getSource("fp-sim-routes")) update();
    else map.once("load", update);
    return () => { map.off("load", update); };
  }, [demoRoutes]);

  // Pan camera ONLY when user coordinates or explicit focusPoint actually change — NEVER on 3.5s data polls
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const src = map.getSource("fp-user-radius") as maplibregl.GeoJSONSource | undefined;
    src?.setData(buildRadiusRingGeoJson(lat, lon, 500));

    const fLat = focusPoint?.lat ?? null;
    const fLon = focusPoint?.lon ?? null;
    const prev = prevCameraRef.current;
    const moved =
      !prev ||
      Math.abs(prev.lat - lat) > 1e-6 ||
      Math.abs(prev.lon - lon) > 1e-6 ||
      prev.focusLat !== fLat ||
      prev.focusLon !== fLon;

    if (moved) {
      prevCameraRef.current = { lat, lon, focusLat: fLat, focusLon: fLon };
      const targetLat = fLat ?? lat;
      const targetLon = fLon ?? lon;
      map.easeTo({
        center: [targetLon, targetLat],
        offset: fullBleed ? [0, -35] : [0, 0],
        duration: 500,
      });
    }
  }, [lat, lon, focusPoint, fullBleed]);

  // Render markers cleanly without yanking the user's current panned camera position
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    // 1. Live User Position Beacon (Crisp Frost Cyan Ring)
    const meEl = document.createElement("div");
    meEl.innerHTML = `
      <div class="relative flex items-center justify-center">
        <span class="absolute h-8 w-8 animate-ping rounded-full bg-sky-400/35"></span>
        <span class="h-3.5 w-3.5 rounded-full border-2 border-white bg-sky-400 shadow-[0_0_14px_rgba(56,189,248,0.85)]"></span>
      </div>
    `;
    markersRef.current.push(
      new maplibregl.Marker({ element: meEl, anchor: "center" }).setLngLat([lon, lat]).addTo(map)
    );

    // 2. Nearby Night Shelters & 24x7 Clinics (3D Low-Poly SVG Icons matched to /admin)
    for (const s of shelters.slice(0, 8)) {
      const el = document.createElement("a");
      el.href = `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`;
      el.target = "_blank";
      el.rel = "noreferrer";
      el.title = `${s.name} (${s.bedsOpen} beds open)`;
      el.innerHTML = s.type === "CLINIC" ? lowPolyClinicSvg(true) : lowPolyShelterSvg(true);
      markersRef.current.push(
        new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([s.lon, s.lat]).addTo(map)
      );
    }

    // 3. Active Emergency SOS Pins for Peer Responders (Unhoused pins excluded for end users)
    for (const inc of incidents) {
      if (inc.type === "UNHOUSED") continue;
      const el = document.createElement("button");
      el.type = "button";
      el.title = `[${inc.type}] ${inc.reporterName}`;
      el.innerHTML = `
        <div class="relative flex items-center justify-center cursor-pointer">
          <span class="absolute h-9 w-9 animate-ping rounded-full bg-red-500/45"></span>
          <span class="relative">${lowPolySosGemSvg(true)}</span>
        </div>
      `;
      el.onclick = () => onSelectIncidentRef.current?.(inc);
      markersRef.current.push(
        new maplibregl.Marker({ element: el, anchor: "center" })
          .setLngLat([inc.lon, inc.lat])
          .addTo(map)
      );
    }

    void lowPolyUnhousedSvg;
  }, [lat, lon, shelters, incidents]);

  return (
    <div className={fullBleed
      ? "relative h-full w-full bg-[#0f2947]"
      : "relative h-56 w-full overflow-hidden rounded-2xl bg-[#0f2947]"}>
      {mapUnavailable ? (
        <div role="status" className="grid h-full place-content-center p-5 text-center text-sm text-slate-200">
          Interactive map unavailable. SOS and shelter controls are still available.
        </div>
      ) : <div ref={containerRef} className="h-full w-full" />}
    </div>
  );
}
