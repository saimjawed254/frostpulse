"use client";

import DotMatrixChart from "@/components/DotMatrixChart";
import { isInJurisdiction, type Shelter, type UserProfile, type Zone } from "@/types/frostpulse";

interface ThermalDropTreeProps {
  zones: Zone[];
  shelters: Shelter[];
  adminUser: UserProfile;
  onFocusZone: (zone: Zone) => void;
  onTriggerCheckin: (zoneId: string) => void;
}

export default function ThermalDropTree({
  zones,
  shelters,
  adminUser,
  onFocusZone,
  onTriggerCheckin,
}: ThermalDropTreeProps) {
  // Highest drop in temperature (most negative deltaT6h) at the TOP
  const sorted = [...zones].sort((a, b) => a.deltaT6h - b.deltaT6h);

  const rootX = 72;
  const rootY = 205;
  const nodeX = 235;
  const startY = 24;
  const stepY = sorted.length > 1 ? 360 / (sorted.length - 1) : 0;

  return (
    <div className="relative h-full w-full">
      <div className="relative h-[410px] w-[710px]">
        <svg viewBox="0 0 710 410" className="absolute inset-0 h-full w-full">
          {sorted.map((z, idx) => {
            const y = startY + idx * stepY;
            const inScope =
              adminUser.adminTier === "CAMP"
                ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === z.zoneId)
                : isInJurisdiction({ zoneId: z.zoneId }, adminUser);
            const color = !inScope
              ? "#27272a"
              : z.riskLevel === "CRITICAL"
              ? "#ef4444"
              : z.riskLevel === "WATCH"
              ? "#f59e0b"
              : "#71717a";
            const d = `M ${rootX + 44} ${rootY} C ${rootX + 110} ${rootY}, ${nodeX - 70} ${y}, ${nodeX} ${y}`;
            return (
              <g key={z.zoneId}>
                <path
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth={z.riskLevel === "CRITICAL" ? 1.9 : 1.1}
                  strokeOpacity={inScope ? 0.85 : 0.25}
                />
                <circle cx={nodeX} cy={y} r={3} fill={color} />
              </g>
            );
          })}

          {/* Root Node */}
          <circle
            cx={rootX}
            cy={rootY}
            r={44}
            fill="rgba(220, 38, 38, 0.14)"
            stroke="rgba(245, 158, 11, 0.6)"
            strokeWidth={1.3}
          />
          <text
            x={rootX}
            y={rootY - 5}
            textAnchor="middle"
            className="fill-amber-300 font-mono text-[9.5px] font-bold"
          >
            THERMAL
          </text>
          <text
            x={rootX}
            y={rootY + 9}
            textAnchor="middle"
            className="fill-white font-mono text-[10px] font-bold"
          >
            DROP ROOT
          </text>
        </svg>

        {/* Sorted Ward Leaves (HTML overlay aligned cleanly to Bezier endpoints) */}
        <div className="absolute left-[242px] right-0 top-[6px] flex flex-col justify-between gap-1">
          {sorted.map((z, idx) => {
            const inScope =
              adminUser.adminTier === "CAMP"
                ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === z.zoneId)
                : isInJurisdiction({ zoneId: z.zoneId }, adminUser);
            return (
              <div
                key={z.zoneId}
                className={`flex h-[35px] items-center justify-between rounded-lg border px-3 font-mono text-[11px] ${
                  !inScope
                    ? "border-stone-800/50 bg-black/25 opacity-30"
                    : z.riskLevel === "CRITICAL"
                    ? "border-red-500/45 bg-red-950/35"
                    : z.riskLevel === "WATCH"
                    ? "border-amber-500/35 bg-amber-950/25"
                    : "border-stone-800 bg-black/40"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-5 text-[10px] text-stone-400">#{idx + 1}</span>
                  <span className="w-32 truncate font-semibold text-white">
                    {z.wardCode} · {z.name}
                  </span>
                  <span
                    className={`w-16 font-bold ${
                      z.deltaT6h <= -10 ? "text-red-400" : "text-amber-300"
                    }`}
                  >
                    {z.deltaT6h}°C
                  </span>
                  <span className="w-12 text-stone-300">{z.tempC}°C</span>
                  <span className="w-16 text-[10px] text-stone-400">Fog {z.visibilityM}m</span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="scale-75 origin-right">
                    <DotMatrixChart
                      values={z.tempHistory6h}
                      accent={z.riskLevel === "CRITICAL" ? "red" : "gold"}
                    />
                  </div>
                  {inScope && (
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => onFocusZone(z)}
                        className="rounded border border-stone-700 px-1.5 py-0.5 text-[9.5px] text-stone-200 hover:border-amber-400"
                      >
                        Map
                      </button>
                      {(adminUser.adminTier === "HQ" || adminUser.adminTier === "WARD") && (
                        <button
                          type="button"
                          onClick={() => onTriggerCheckin(z.zoneId)}
                          className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] text-amber-200"
                        >
                          Check-In
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
