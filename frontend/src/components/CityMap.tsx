"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import {
  isInJurisdiction,
  type Incident,
  type MapVolunteer,
  type Shelter,
  type UserProfile,
  type Zone,
} from "@/types/frostpulse";

interface CityMapProps {
  adminUser: UserProfile;
  zones: Zone[];
  shelters: Shelter[];
  volunteers: MapVolunteer[];
  incidents: Incident[];
  selectedIncidentId: string | null;
  onSelectIncident: (inc: Incident) => void;
  onSelectZone: (zone: Zone) => void;
  onSelectShelter: (shelter: Shelter) => void;
}

const ZONE_COLOR: Record<Zone["riskLevel"], string> = {
  CRITICAL: "#ef4444",
  WATCH: "#f59e0b",
  NORMAL: "#10b981",
};

export default function CityMap({
  adminUser,
  zones,
  shelters,
  volunteers,
  incidents,
  selectedIncidentId,
  onSelectIncident,
  onSelectZone,
  onSelectShelter,
}: CityMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [28.67, 77.21],
      zoom: 12,
      zoomControl: true,
    });
    L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
      attribution: "&copy; OpenStreetMap &copy; CARTO",
      maxZoom: 19,
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const group = layerRef.current;
    if (!group) return;
    group.clearLayers();

    // 1. Mohalla Zones (grayed-out & non-interactive outside jurisdiction)
    for (const z of zones) {
      const inScope =
        adminUser.adminTier === "CAMP"
          ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === z.zoneId)
          : isInJurisdiction({ zoneId: z.zoneId }, adminUser);

      const baseColor = inScope ? ZONE_COLOR[z.riskLevel] : "#64748b";
      const poly = L.polygon(z.polygonCoords, {
        color: baseColor,
        weight: inScope ? 2 : 1,
        opacity: inScope ? 0.85 : 0.25,
        fillColor: baseColor,
        fillOpacity: inScope ? 0.18 : 0.06,
        interactive: inScope,
      });

      if (inScope) {
        poly.bindTooltip(
          `${z.name} (${z.wardCode}) • ${z.tempC}°C (ΔT ${z.deltaT6h}°C) • Fog ${z.visibilityM}m`,
          { sticky: true }
        );
        poly.on("click", () => onSelectZone(z));
      }
      poly.addTo(group);
    }

    // 2. Shelters, Camps & 24x7 Clinics
    for (const s of shelters) {
      const inScope = isInJurisdiction({ zoneId: s.zoneId, shelterId: s.shelterId }, adminUser);
      const color = !inScope
        ? "#475569"
        : s.type === "CLINIC"
        ? "#38bdf8"
        : s.type === "RELIEF_CAMP"
        ? "#a855f7"
        : "#6366f1";

      const marker = L.circleMarker([s.lat, s.lon], {
        radius: inScope ? 7 : 5,
        color: inScope ? "#e2e8f0" : "#475569",
        weight: 1.5,
        fillColor: color,
        fillOpacity: inScope ? 0.9 : 0.25,
        opacity: inScope ? 1 : 0.28,
        interactive: inScope,
      });

      if (inScope) {
        marker.bindTooltip(`${s.name} • Beds: ${s.bedsOpen}/${s.bedsTotal}`);
        marker.on("click", () => onSelectShelter(s));
      }
      marker.addTo(group);
    }

    // 3. Volunteers (On-duty green / busy slate)
    for (const v of volunteers) {
      const inScope =
        adminUser.adminTier === "CAMP"
          ? false
          : isInJurisdiction({ zoneId: v.zoneId }, adminUser);
      const marker = L.circleMarker([v.lat, v.lon], {
        radius: inScope ? 6 : 4,
        color: "#0f172a",
        weight: 1.5,
        fillColor: inScope ? (v.available ? "#22c55e" : "#94a3b8") : "#475569",
        fillOpacity: inScope ? 0.95 : 0.25,
        opacity: inScope ? 1 : 0.25,
        interactive: inScope,
      });
      if (inScope) {
        marker.bindTooltip(`${v.name} (${v.available ? "Ready" : "Busy"})`);
      }
      marker.addTo(group);
    }

    // 4. Active Incidents (Pulsing beacons; outside jurisdiction still visible but dimmed & unclickable)
    for (const inc of incidents) {
      const inScope = isInJurisdiction(
        { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
        adminUser
      );
      const isSelected = inc.incidentId === selectedIncidentId;
      const color = !inScope
        ? "#64748b"
        : inc.type === "SOS"
        ? "#ef4444"
        : inc.type === "UNHOUSED"
        ? "#06b6d4"
        : "#f59e0b";

      const beacon = L.circleMarker([inc.lat, inc.lon], {
        radius: isSelected ? 13 : inScope ? 10 : 7,
        color: isSelected ? "#ffffff" : color,
        weight: isSelected ? 3 : 2,
        fillColor: color,
        fillOpacity: inScope ? 0.88 : 0.25,
        opacity: inScope ? 1 : 0.3,
        interactive: inScope,
      });

      if (inScope) {
        beacon.bindTooltip(`[${inc.type}] ${inc.reporterName} • Severity ${inc.triage.severityScore}/10`);
        beacon.on("click", () => onSelectIncident(inc));
      }
      beacon.addTo(group);
    }
  }, [adminUser, zones, shelters, volunteers, incidents, selectedIncidentId, onSelectIncident, onSelectZone, onSelectShelter]);

  return <div ref={containerRef} className="h-full w-full rounded-xl border border-slate-800" />;
}
