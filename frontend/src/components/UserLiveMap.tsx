"use client";

import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import type { Incident, Shelter } from "@/types/frostpulse";

interface UserLiveMapProps {
  lat: number;
  lon: number;
  shelters: Shelter[];
  incidents: Incident[];
  onSelectIncident?: (inc: Incident) => void;
}

export default function UserLiveMap({
  lat,
  lon,
  shelters,
  incidents,
  onSelectIncident,
}: UserLiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [lon, lat],
      zoom: 13.6,
      pitch: 0,
      bearing: 0,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    map.on("load", () => {
      for (const layer of map.getStyle()?.layers || []) {
        try {
          if (
            layer.id.includes("shield") ||
            layer.id.includes("highway-name") ||
            layer.id.includes("poi") ||
            layer.id.includes("casing")
          ) {
            map.setLayoutProperty(layer.id, "visibility", "none");
          } else if (layer.type === "background") {
            map.setPaintProperty(layer.id, "background-color", "#0f2947");
          } else if (layer.id.includes("water") && layer.type === "fill") {
            map.setPaintProperty(layer.id, "fill-color", "#08182d");
          } else if (layer.type === "fill" && layer.id.includes("building")) {
            map.setPaintProperty(layer.id, "fill-color", "#1b4470");
            map.setPaintProperty(layer.id, "fill-opacity", 0.6);
          } else if (layer.type === "line" && (layer.id.includes("road") || layer.id.includes("bridge"))) {
            const major = layer.id.includes("motorway") || layer.id.includes("trunk") || layer.id.includes("primary");
            map.setPaintProperty(layer.id, "line-color", major ? "#dbeafe" : "#60a5fa");
            map.setPaintProperty(layer.id, "line-opacity", major ? 0.85 : 0.45);
          }
        } catch {
          // ignore
        }
      }
    });
    map.touchZoomRotate.disableRotation();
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
    if (!map) return;
    map.easeTo({ center: [lon, lat], duration: 500 });

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    // 1. User live pin
    const meEl = document.createElement("div");
    meEl.innerHTML = `
      <div class="relative flex items-center justify-center">
        <span class="absolute h-7 w-7 animate-ping rounded-full bg-cyan-400/35"></span>
        <span class="h-3.5 w-3.5 rounded-full border-2 border-white bg-cyan-400 shadow"></span>
      </div>
    `;
    markersRef.current.push(
      new maplibregl.Marker({ element: meEl, anchor: "center" }).setLngLat([lon, lat]).addTo(map)
    );

    // 2. Nearby Shelters & Clinics
    for (const s of shelters.slice(0, 8)) {
      const el = document.createElement("a");
      el.href = `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`;
      el.target = "_blank";
      el.rel = "noreferrer";
      el.title = `${s.name} (${s.bedsOpen} beds open)`;
      const color = s.type === "CLINIC" ? "#ef4444" : "#f59e0b";
      el.innerHTML = `
        <div style="border-color:${color}" class="flex h-5 w-5 items-center justify-center rounded border bg-[#0d0a08]/95 font-mono text-[9px] font-bold text-amber-100">
          ${s.type === "CLINIC" ? "H+" : "S"}
        </div>
      `;
      markersRef.current.push(
        new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([s.lon, s.lat]).addTo(map)
      );
    }

    // 3. Active Unattended Requests / Incidents Near You
    for (const inc of incidents) {
      const el = document.createElement("button");
      el.type = "button";
      el.title = `[${inc.type}] ${inc.reporterName}`;
      const color = inc.type === "SOS" ? "#ef4444" : "#fb923c";
      el.innerHTML = `
        <div style="border-color:${color};background:${color}" class="h-3.5 w-3.5 rounded-full border-2 border-white shadow"></div>
      `;
      if (onSelectIncident) el.onclick = () => onSelectIncident(inc);
      markersRef.current.push(
        new maplibregl.Marker({ element: el, anchor: "center" })
          .setLngLat([inc.lon, inc.lat])
          .addTo(map)
      );
    }
  }, [lat, lon, shelters, incidents, onSelectIncident]);

  return (
    <div className="relative h-52 w-full overflow-hidden rounded-2xl border border-stone-800 bg-[#070607]">
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute left-2.5 top-2.5 rounded-md border border-stone-700/80 bg-black/75 px-2 py-0.5 font-mono text-[9.5px] text-stone-200">
        LIVE NEIGHBORHOOD MAP · YOU (BLUE) · SHELTERS (S/H+) · ALERTS (RED)
      </div>
    </div>
  );
}
