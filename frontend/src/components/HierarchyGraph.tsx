"use client";

import { useMemo, useState } from "react";
import {
  isInJurisdiction,
  type Incident,
  type MapMemberPin,
  type MapVolunteer,
  type Shelter,
  type UserProfile,
  type Zone,
} from "@/types/frostpulse";

interface HierarchyGraphProps {
  adminUser: UserProfile;
  zones: Zone[];
  shelters: Shelter[];
  volunteers: MapVolunteer[];
  members: MapMemberPin[];
  incidents: Incident[];
  selectedIncidentId: string | null;
  onSelectIncident: (inc: Incident) => void;
  onSelectZone: (zone: Zone) => void;
}

interface LeafNode {
  id: string;
  kind: "INCIDENT" | "CAMP" | "DRIVER" | "VOLUNTEER" | "MEMBER";
  title: string;
  subtitle: string;
  statusColor: string;
  pipCount: number; // 1..4
  inScope: boolean;
  incident?: Incident;
}

const RISK_COLOR: Record<Zone["riskLevel"], string> = {
  CRITICAL: "#ef4444",
  WATCH: "#f59e0b",
  NORMAL: "#d97706",
};

export default function HierarchyGraph({
  adminUser,
  zones,
  shelters,
  volunteers,
  members,
  incidents,
  selectedIncidentId,
  onSelectIncident,
  onSelectZone,
}: HierarchyGraphProps) {
  const defaultZoneId =
    adminUser.adminTier === "WARD" && adminUser.scopeId
      ? adminUser.scopeId
      : zones.find((z) => z.riskLevel === "CRITICAL")?.zoneId || zones[0]?.zoneId || "zone_jahangirpuri";

  const [focusedZoneId, setFocusedZoneId] = useState<string>(defaultZoneId);

  const activeZone = useMemo(
    () => zones.find((z) => z.zoneId === focusedZoneId) || zones[0],
    [zones, focusedZoneId]
  );

  // Build fan-out leaf nodes for the focused Ward (Camps, Drivers, Volunteers, Members, Incidents)
  const leaves: LeafNode[] = useMemo(() => {
    if (!activeZone) return [];
    const list: LeafNode[] = [];

    for (const inc of incidents.filter((i) => i.zoneId === activeZone.zoneId)) {
      list.push({
        id: inc.incidentId,
        kind: "INCIDENT",
        title: `${inc.type} · ${inc.reporterName}`,
        subtitle: `SEV ${inc.triage.severityScore}/10 · ${inc.status}`,
        statusColor: inc.type === "SOS" ? "#ef4444" : "#f59e0b",
        pipCount: Math.max(1, Math.min(4, Math.ceil(inc.triage.severityScore / 2.5))),
        inScope: isInJurisdiction(
          { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
          adminUser
        ),
        incident: inc,
      });
    }

    for (const s of shelters.filter((sh) => sh.zoneId === activeZone.zoneId)) {
      list.push({
        id: s.shelterId,
        kind: "CAMP",
        title: s.name,
        subtitle: `${s.type} · ${s.bedsOpen}/${s.bedsTotal} BEDS · ${s.blanketsOpen} BLANKETS`,
        statusColor: "#fbbf24",
        pipCount: s.bedsOpen > 15 ? 4 : s.bedsOpen > 8 ? 3 : 2,
        inScope: isInJurisdiction({ zoneId: s.zoneId, shelterId: s.shelterId }, adminUser),
      });
    }

    for (const v of volunteers.filter((vl) => vl.zoneId === activeZone.zoneId)) {
      const isDriver = v.unitRole === "RELIEF_DRIVER";
      list.push({
        id: v.userId,
        kind: isDriver ? "DRIVER" : "VOLUNTEER",
        title: v.name,
        subtitle: isDriver ? v.vehicle || "RELIEF DRIVER" : v.skills.join(" · "),
        statusColor: v.available ? "#f59e0b" : "#78716c",
        pipCount: v.available ? 4 : 1,
        inScope:
          adminUser.adminTier === "CAMP" ? false : isInJurisdiction({ zoneId: v.zoneId }, adminUser),
      });
    }

    for (const m of members.filter((mb) => mb.zoneId === activeZone.zoneId)) {
      list.push({
        id: m.userId,
        kind: "MEMBER",
        title: `${m.name} (${m.age})`,
        subtitle: `${m.riskTag} · CHECK-IN ${m.checkinStatus}`,
        statusColor: m.checkinStatus === "OK" ? "#a8a29e" : "#ef4444",
        pipCount: m.checkinStatus === "OK" ? 1 : 3,
        inScope:
          adminUser.adminTier === "CAMP" ? false : isInJurisdiction({ zoneId: m.zoneId }, adminUser),
      });
    }

    return list.slice(0, 12);
  }, [activeZone, incidents, shelters, volunteers, members, adminUser]);

  // Coordinates in SVG 1200 x 720 canvas
  const hqX = 155;
  const hqY = 360;
  const zoneX = 430;
  const leafX = 835;

  const zonePositions = useMemo(() => {
    const startY = 95;
    const step = zones.length > 1 ? 530 / (zones.length - 1) : 0;
    return zones.map((z, idx) => ({
      zone: z,
      y: startY + idx * step,
      inScope:
        adminUser.adminTier === "CAMP"
          ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === z.zoneId)
          : isInJurisdiction({ zoneId: z.zoneId }, adminUser),
    }));
  }, [zones, shelters, adminUser]);

  const activeZoneY =
    zonePositions.find((zp) => zp.zone.zoneId === activeZone?.zoneId)?.y ?? 360;

  const leafPositions = useMemo(() => {
    const count = Math.max(1, leaves.length);
    const totalHeight = Math.min(540, Math.max(180, (count - 1) * 48));
    const startY = 360 - totalHeight / 2;
    const step = count > 1 ? totalHeight / (count - 1) : 0;
    return leaves.map((leaf, idx) => ({
      leaf,
      y: startY + idx * step,
    }));
  }, [leaves]);

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      style={{
        background:
          "radial-gradient(circle at 22% 50%, rgba(180, 83, 9, 0.16), transparent 44%), radial-gradient(circle at 68% 45%, rgba(153, 27, 27, 0.14), transparent 48%), #060507",
      }}
    >
      <svg
        viewBox="0 0 1200 720"
        className="h-full w-full select-none"
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <radialGradient id="hqRingGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ef4444" stopOpacity="0.42" />
            <stop offset="55%" stopColor="#f59e0b" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#060507" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="goldCurve" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#ef4444" stopOpacity="0.7" />
          </linearGradient>
        </defs>

        {/* HQ -> 10 Wards Bezier Links */}
        {zonePositions.map(({ zone, y, inScope }) => {
          const isSelected = zone.zoneId === activeZone?.zoneId;
          const d = `M ${hqX + 68} ${hqY} C ${hqX + 165} ${hqY}, ${zoneX - 140} ${y}, ${zoneX - 10} ${y}`;
          return (
            <path
              key={zone.zoneId}
              d={d}
              fill="none"
              stroke={!inScope ? "#292524" : isSelected ? "#fbbf24" : "#78350f"}
              strokeWidth={isSelected ? 2.2 : 1.1}
              strokeOpacity={!inScope ? 0.35 : isSelected ? 0.95 : 0.55}
            />
          );
        })}

        {/* Active Ward -> Fan-Out Leaf Bezier Links */}
        {leafPositions.map(({ leaf, y }) => {
          const d = `M ${zoneX + 185} ${activeZoneY} C ${zoneX + 310} ${activeZoneY}, ${
            leafX - 135
          } ${y}, ${leafX - 12} ${y}`;
          return (
            <g key={leaf.id}>
              <path
                d={d}
                fill="none"
                stroke={!leaf.inScope ? "#292524" : leaf.kind === "INCIDENT" ? "#ef4444" : "url(#goldCurve)"}
                strokeWidth={leaf.kind === "INCIDENT" ? 1.8 : 1.25}
                strokeOpacity={!leaf.inScope ? 0.25 : 0.85}
              />
              <circle
                cx={leafX - 12}
                cy={y}
                r={3}
                fill={!leaf.inScope ? "#44403c" : leaf.statusColor}
              />
            </g>
          );
        })}

        {/* Left Anchor Node: Delhi City HQ */}
        <g>
          <circle cx={hqX} cy={hqY} r={108} fill="url(#hqRingGlow)" />
          <circle
            cx={hqX}
            cy={hqY}
            r={74}
            fill="rgba(14, 10, 10, 0.85)"
            stroke="rgba(245, 158, 11, 0.45)"
            strokeWidth={1.2}
          />
          <circle
            cx={hqX}
            cy={hqY}
            r={62}
            fill="none"
            stroke="rgba(239, 68, 68, 0.45)"
            strokeDasharray="4 4"
            strokeWidth={1}
          />
          <text
            x={hqX}
            y={hqY - 12}
            textAnchor="middle"
            className="fill-amber-300 font-mono text-[10px] font-bold tracking-widest"
          >
            NCT DELHI HQ
          </text>
          <text
            x={hqX}
            y={hqY + 8}
            textAnchor="middle"
            className="fill-white text-[14px] font-bold"
          >
            FROSTPULSE
          </text>
          <text
            x={hqX}
            y={hqY + 26}
            textAnchor="middle"
            className="fill-red-400 font-mono text-[10px]"
          >
            {incidents.length} ACTIVE ALERTS
          </text>
        </g>

        {/* Middle Tier: 10 Contiguous Delhi Wards */}
        {zonePositions.map(({ zone, y, inScope }) => {
          const isSelected = zone.zoneId === activeZone?.zoneId;
          const color = inScope ? RISK_COLOR[zone.riskLevel] : "#44403c";
          return (
            <g
              key={zone.zoneId}
              onClick={() => {
                if (!inScope) return;
                setFocusedZoneId(zone.zoneId);
                onSelectZone(zone);
              }}
              style={{ cursor: inScope ? "pointer" : "not-allowed", opacity: inScope ? 1 : 0.28 }}
            >
              <rect
                x={zoneX - 10}
                y={y - 20}
                width={195}
                height={40}
                rx={8}
                fill={isSelected ? "rgba(38, 24, 12, 0.92)" : "rgba(14, 11, 10, 0.8)"}
                stroke={isSelected ? "#fbbf24" : color}
                strokeWidth={isSelected ? 1.8 : 0.9}
              />
              <text
                x={zoneX + 6}
                y={y - 3}
                className="fill-stone-100 font-mono text-[11px] font-semibold"
              >
                {zone.wardCode} · {zone.name}
              </text>
              <text
                x={zoneX + 6}
                y={y + 12}
                className="fill-stone-400 font-mono text-[9.5px]"
              >
                {zone.tempC}°C · ΔT {zone.deltaT6h}°C · FOG {zone.visibilityM}m
              </text>
            </g>
          );
        })}

        {/* Right Tier: Fan-Out Leaf Nodes (Camps, Drivers, Volunteers, Members, SOS) */}
        {leafPositions.map(({ leaf, y }) => {
          const isSelected = leaf.incident?.incidentId === selectedIncidentId;
          return (
            <g
              key={leaf.id}
              onClick={() => {
                if (leaf.inScope && leaf.incident) onSelectIncident(leaf.incident);
              }}
              style={{
                cursor: leaf.inScope && leaf.incident ? "pointer" : "default",
                opacity: leaf.inScope ? 1 : 0.25,
              }}
            >
              <rect
                x={leafX}
                y={y - 18}
                width={290}
                height={36}
                rx={7}
                fill={isSelected ? "rgba(69, 16, 16, 0.85)" : "rgba(16, 13, 12, 0.82)"}
                stroke={isSelected ? "#ef4444" : "rgba(245, 158, 11, 0.26)"}
                strokeWidth={isSelected ? 1.5 : 0.85}
              />
              <text
                x={leafX + 12}
                y={y - 2}
                className="fill-stone-100 font-mono text-[10.5px] font-semibold"
              >
                [{leaf.kind}] {leaf.title.slice(0, 28)}
              </text>
              <text
                x={leafX + 12}
                y={y + 11}
                className="fill-stone-400 font-mono text-[9px]"
              >
                {leaf.subtitle.slice(0, 38)}
              </text>
              {/* Status Pips matching Image 2's micro segment bars */}
              {[0, 1, 2, 3].map((p) => (
                <rect
                  key={p}
                  x={leafX + 250 + p * 8}
                  y={y - 4}
                  width={5}
                  height={8}
                  rx={1}
                  fill={p < leaf.pipCount ? leaf.statusColor : "#292524"}
                />
              ))}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
