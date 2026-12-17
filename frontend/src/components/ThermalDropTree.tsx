"use client";

import { useState } from "react";
import DotMatrixChart from "@/components/DotMatrixChart";
import { isInJurisdiction, type Shelter, type UserProfile, type Zone } from "@/types/frostpulse";

interface ThermalDropTreeProps {
  zones: Zone[];
  shelters: Shelter[];
  adminUser: UserProfile;
  onFocusZone: (zone: Zone) => void;
  onTriggerCheckin: (zoneId: string) => void;
}

/**
 * Full-Size Organic Curved Radial-Arc Dendrogram + Microclimate Inspector
 * Golden-amber + deep sapphire volumetric glow, S-curve silk filaments,
 * rotating waveform corona around Origin Sphere, and moving light packets.
 */
export default function ThermalDropTree({
  zones,
  shelters,
  adminUser,
  onFocusZone,
  onTriggerCheckin,
}: ThermalDropTreeProps) {
  const [filterMode, setFilterMode] = useState<"ALL" | "CRITICAL" | "FOG">("ALL");
  // Ordered coldest temperature -> mildest
  const sortedAll = [...zones].sort((a, b) => a.tempC - b.tempC);
  const allTemps = sortedAll.map((z) => z.tempC);
  const minAllT = allTemps.length ? Math.min(...allTemps) : 6;
  const maxAllT = allTemps.length ? Math.max(...allTemps) : 16;
  const spanAllT = Math.max(0.4, maxAllT - minAllT);

  const displayedZones =
    filterMode === "CRITICAL"
      ? sortedAll.filter((z) => z.riskLevel === "CRITICAL" || z.deltaT6h <= -5.5)
      : filterMode === "FOG"
        ? sortedAll.filter((z) => z.visibilityM <= 1500)
        : sortedAll;

  const list = displayedZones.length ? displayedZones : sortedAll;
  const [selectedZoneId, setSelectedZoneId] = useState<string>(sortedAll[0]?.zoneId ?? "");
  const activeZone = list.find((z) => z.zoneId === selectedZoneId) ?? list[0] ?? null;

  const svgW = 640;
  const svgH = 446;
  const originX = 78;
  const originY = svgH / 2;
  const hubX = 216;
  const hubY = svgH / 2;

  const arcCenterX = 114;
  const arcCenterY = svgH / 2;
  const arcRx = 318;
  const arcRy = 198;

  const criticalCount = sortedAll.filter((z) => z.riskLevel === "CRITICAL").length;
  const fogCount = sortedAll.filter((z) => z.visibilityM <= 1500).length;
  const activeShelters = activeZone
    ? shelters.filter((s) => s.zoneId === activeZone.zoneId)
    : [];
  const activeBedsOpen = activeShelters.reduce((sum, s) => sum + s.bedsOpen, 0);

  // Build organic spiked waveform ring around the Origin Orb matching reference image
  const wavePoints: string[] = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const r = 29 + Math.sin(i * 3) * 3.5 + Math.cos(i * 7) * 2.2;
    wavePoints.push(`${(originX + r * Math.cos(a)).toFixed(1)},${(originY + r * Math.sin(a)).toFixed(1)}`);
  }

  return (
    <div className="grid grid-cols-12 items-stretch gap-5">
      {/* LEFT & CENTER: Volumetric Atmosphere + Origin Orb + Gold-Tinted Silk Dendrogram */}
      <div
        style={{
          background:
            "radial-gradient(circle at 14% 50%, rgba(251, 191, 36, 0.12), transparent 42%), radial-gradient(circle at 46% 50%, rgba(56, 189, 248, 0.08), transparent 55%), linear-gradient(135deg, rgba(4, 13, 28, 0.92), rgba(7, 20, 42, 0.88))",
        }}
        className="relative col-span-12 min-h-[446px] overflow-hidden rounded-2xl lg:col-span-8"
      >
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          preserveAspectRatio="xMidYMid meet"
          className="h-full w-full"
        >
          <defs>
            <radialGradient id="fpHeroGoldOrb" cx="38%" cy="35%" r="65%">
              <stop offset="0%" stopColor="#fffbeb" stopOpacity="1" />
              <stop offset="35%" stopColor="#fde68a" stopOpacity="0.95" />
              <stop offset="72%" stopColor="#b45309" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#08182d" stopOpacity="0" />
            </radialGradient>

            <radialGradient id="fpHeroAura" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(251, 191, 36, 0.28)" />
              <stop offset="48%" stopColor="rgba(139, 92, 246, 0.14)" />
              <stop offset="100%" stopColor="rgba(2, 6, 23, 0)" />
            </radialGradient>

            <linearGradient id="fpBranchGold" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="rgba(253, 230, 138, 0.22)" />
              <stop offset="50%" stopColor="rgba(251, 191, 36, 0.72)" />
              <stop offset="100%" stopColor="rgba(254, 249, 195, 0.95)" />
            </linearGradient>

            <linearGradient id="fpBranchCrit" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="rgba(253, 230, 138, 0.28)" />
              <stop offset="55%" stopColor="rgba(248, 113, 113, 0.85)" />
              <stop offset="100%" stopColor="rgba(254, 202, 202, 0.98)" />
            </linearGradient>
          </defs>

          {/* Deep volumetric aura behind Origin Sphere */}
          <circle cx={originX} cy={originY} r={88} fill="url(#fpHeroAura)" className="fp-orb-breathe" />
          <circle
            cx={originX}
            cy={originY}
            r={62}
            fill="rgba(251, 191, 36, 0.03)"
            stroke="rgba(253, 230, 138, 0.16)"
            strokeDasharray="2 4"
            className="fp-corona-spin"
          />

          {/* Spiked organic corona ring (like the reference core orb) */}
          <polygon
            points={wavePoints.join(" ")}
            fill="none"
            stroke="rgba(253, 230, 138, 0.38)"
            strokeWidth="0.9"
            className="fp-corona-spin"
          />

          {/* Curved trunk filaments from Origin to Middle Filter Hubs */}
          {[
            { y: hubY - 76, active: filterMode === "CRITICAL" },
            { y: hubY, active: filterMode === "ALL" },
            { y: hubY + 76, active: filterMode === "FOG" },
          ].map((branch, i) => {
            const d = `M ${originX + 24} ${originY} C ${originX + 76} ${originY}, ${hubX - 78} ${branch.y}, ${hubX - 50} ${branch.y}`;
            return (
              <g key={i}>
                <path
                  d={d}
                  fill="none"
                  stroke={branch.active ? "rgba(251, 191, 36, 0.2)" : "transparent"}
                  strokeWidth={5}
                />
                <path
                  d={d}
                  fill="none"
                  stroke={branch.active ? "url(#fpBranchGold)" : "rgba(148, 197, 255, 0.22)"}
                  strokeWidth={branch.active ? 1.7 : 0.9}
                />
              </g>
            );
          })}

          {/* Origin Core Sphere */}
          <circle cx={originX} cy={originY} r={19} fill="url(#fpHeroGoldOrb)" />
          <circle cx={originX} cy={originY} r={7.5} fill="#fffbeb" />
          <text x={originX} y={originY - 43} textAnchor="middle" className="fill-amber-100/90 text-[10px] font-medium">
            NCT Delhi Grid
          </text>
          <text x={originX} y={originY + 50} textAnchor="middle" className="fill-white/50 text-[9px] font-light">
            Live Thermal Root
          </text>

          {/* Subtle golden arc curve behind leaf pearls */}
          <path
            d={`M ${arcCenterX + arcRx * Math.cos(-1.02)} ${arcCenterY + arcRy * Math.sin(-1.02)} A ${arcRx} ${arcRy} 0 0 1 ${arcCenterX + arcRx * Math.cos(1.02)} ${arcCenterY + arcRy * Math.sin(1.02)}`}
            fill="none"
            stroke="rgba(253, 230, 138, 0.1)"
            strokeWidth="1"
          />

          {/* Sweeping Organic Curved Filaments & Light Beads to Regions */}
          {list.map((z, idx) => {
            const t = list.length > 1 ? idx / (list.length - 1) : 0.5;
            const angle = -1.02 + t * 2.04;
            const nodeX = arcCenterX + arcRx * Math.cos(angle);
            const nodeY = arcCenterY + arcRy * Math.sin(angle);

            const baseStartY =
              filterMode === "CRITICAL"
                ? hubY - 76
                : filterMode === "FOG"
                  ? hubY + 76
                  : hubY;
            const startY = baseStartY + Math.sin(angle) * 10;
            const startX = hubX + 48;

            const cp1x = startX + (nodeX - startX) * 0.42;
            const cp1y = startY + Math.sin(angle) * 26;
            const cp2x = startX + (nodeX - startX) * 0.58;
            const cp2y = nodeY - Math.sin(angle) * 12;
            const pathD = `M ${startX.toFixed(1)} ${startY.toFixed(1)} C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${nodeX.toFixed(1)} ${nodeY.toFixed(1)}`;

            const isSelected = activeZone?.zoneId === z.zoneId;
            const inScope =
              adminUser.adminTier === "CAMP"
                ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === z.zoneId)
                : isInJurisdiction({ zoneId: z.zoneId }, adminUser);

            const isExtremeCold =
              (z.tempC - minAllT) / spanAllT <= 0.3 ||
              z.riskLevel === "CRITICAL" ||
              z.tempC <= 7.5;
            const isWatch = !isExtremeCold && (z.tempC - minAllT) / spanAllT <= 0.62;
            const strokeRef = isExtremeCold
              ? "#bae6fd"
              : isSelected || isWatch
                ? "url(#fpBranchGold)"
                : "rgba(226, 212, 178, 0.34)";
            const auraStroke = isExtremeCold
              ? "rgba(186, 230, 253, 0.28)"
              : isSelected || isWatch
                ? "rgba(251, 191, 36, 0.18)"
                : "rgba(148, 197, 255, 0.06)";
            const pearlColor = isExtremeCold ? "#f0f9ff" : isSelected || isWatch ? "#fef08a" : "#e2e8f0";
            const pulseValues = isExtremeCold
              ? "#ffffff;#e0f2fe;#38bdf8"
              : isWatch
                ? "#ffffff;#bae6fd;#93c5fd"
                : "#ffffff;#fef08a;#f59e0b";
            const falloff = inScope ? 1 - Math.abs(t - 0.5) * 0.22 : 0.22;
            const pulseDur = isExtremeCold ? "2.2s" : isSelected ? "2.6s" : "3.9s";
            const pulseDelay = `${(idx * 0.34).toFixed(2)}s`;

            return (
              <g
                key={z.zoneId}
                style={{ opacity: falloff }}
                className="group cursor-pointer transition-all duration-700 ease-out"
                onClick={() => inScope && setSelectedZoneId(z.zoneId)}
              >
                <path d={pathD} fill="none" stroke={auraStroke} strokeWidth={isSelected || isExtremeCold ? 4.5 : 2.5} />
                <path d={pathD} fill="none" stroke={strokeRef} strokeWidth={isSelected ? 1.8 : isExtremeCold ? 1.4 : 0.95} />

                {/* Animated shimmering filament & glowing energy bead */}
                {inScope && (
                  <>
                    <path
                      d={pathD}
                      fill="none"
                      stroke={pearlColor}
                      strokeOpacity={isSelected ? 0.75 : 0.42}
                      strokeWidth={isSelected ? 1.4 : 1}
                      className="fp-thread-flow"
                      style={{ animationDelay: pulseDelay }}
                    />
                    <circle r={isSelected || isExtremeCold ? 2.4 : 1.75} opacity="0.95">
                      <animateMotion
                        dur={pulseDur}
                        begin={pulseDelay}
                        repeatCount="indefinite"
                        path={pathD}
                      />
                      <animate
                        attributeName="fill"
                        values={pulseValues}
                        keyTimes="0;0.55;1"
                        dur={pulseDur}
                        begin={pulseDelay}
                        repeatCount="indefinite"
                      />
                    </circle>
                  </>
                )}

                {isExtremeCold && inScope ? (
                  <g transform={`translate(${nodeX}, ${nodeY})`}>
                    <circle r={8} fill="rgba(224, 242, 254, 0.22)" />
                    <g className="fp-snow-drift" style={{ animationDelay: pulseDelay }}>
                      <path
                        d="M0 -5 V5 M-4.3 -2.5 L4.3 2.5 M-4.3 2.5 L4.3 -2.5"
                        stroke="#f0f9ff"
                        strokeWidth="1.25"
                        strokeLinecap="round"
                      />
                    </g>
                  </g>
                ) : (
                  <>
                    <circle cx={nodeX} cy={nodeY} r={isSelected ? 9 : 6} fill={auraStroke} />
                    <circle cx={nodeX} cy={nodeY} r={isSelected ? 4.2 : 2.8} fill={pearlColor} />
                  </>
                )}

                <text
                  x={nodeX + 13}
                  y={nodeY - 2}
                  className={`text-[11px] transition ${
                    isSelected ? "fill-amber-100 font-medium" : "fill-white/85 font-normal group-hover:fill-amber-100"
                  }`}
                >
                  {z.wardCode} · {z.name}
                </text>
                <text
                  x={nodeX + 13}
                  y={nodeY + 11}
                  className="fill-white/50 text-[9.5px] font-light"
                >
                  ΔT {z.deltaT6h}°C · {z.tempC}°C · Vis {z.visibilityM}m
                </text>
              </g>
            );
          })}
        </svg>

        {/* Three Middle Interactive Layer Nodes (with subtle champagne-gold glow when active) */}
        <div className="pointer-events-none absolute inset-y-0 left-[162px] flex flex-col justify-center gap-7">
          {(
            [
              { id: "CRITICAL", count: criticalCount, label: "Critical Plunge" },
              { id: "ALL", count: sortedAll.length, label: "All Delhi Wards" },
              { id: "FOG", count: fogCount, label: "Low Fog Alert" },
            ] as const
          ).map((hub) => {
            const active = filterMode === hub.id;
            return (
              <button
                key={hub.id}
                type="button"
                onClick={() => setFilterMode(hub.id)}
                style={
                  active
                    ? {
                        background:
                          "linear-gradient(135deg, rgba(251, 191, 36, 0.22), rgba(24, 20, 12, 0.72))",
                        boxShadow: "0 0 28px rgba(251, 191, 36, 0.22)",
                      }
                    : undefined
                }
                className={`pointer-events-auto flex w-[112px] flex-col rounded-xl px-3 py-2 text-left transition ${
                  active ? "text-amber-50 backdrop-blur-md" : "fp-subcard text-white/70 hover:bg-white/10"
                }`}
              >
                <span className="text-sm font-light">{hub.count}</span>
                <span className="text-[10px] font-light text-white/60">{hub.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* RIGHT INSPECTOR PANEL (Golden-tinted Microclimate Analysis) */}
      <div
        style={{
          background:
            "linear-gradient(160deg, rgba(251, 191, 36, 0.08) 0%, rgba(16, 28, 48, 0.75) 55%)",
        }}
        className="col-span-12 flex flex-col justify-between rounded-2xl p-4 backdrop-blur-md lg:col-span-4"
      >
        {activeZone ? (
          <>
            <div>
              <div className="flex items-center justify-between text-xs font-light text-white/60">
                <span>Microclimate Sector</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    activeZone.riskLevel === "CRITICAL"
                      ? "bg-red-500/25 text-red-200"
                      : activeZone.riskLevel === "WATCH"
                        ? "bg-amber-400/20 text-amber-200"
                        : "bg-emerald-500/20 text-emerald-200"
                  }`}
                >
                  {activeZone.riskLevel}
                </span>
              </div>

              <h4 className="mt-2 text-lg font-light text-white">
                {activeZone.wardCode} · {activeZone.name}
              </h4>
              <p className="mt-1 text-xs font-light text-white/55">
                Live IDW station · {activeZone.isSimulated ? "Simulated Cold-Snap" : "Open-Meteo Grid"}
              </p>

              {/* 6h Thermal Drop Dot Matrix Panel */}
              <div className="mt-4 rounded-xl bg-white/[0.045] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-light text-white/60">6-Hour ΔT Curve</span>
                  <span className="text-xl font-light text-amber-200">{activeZone.deltaT6h}°C</span>
                </div>
                <div className="mt-2.5 flex justify-center">
                  <DotMatrixChart
                    values={activeZone.tempHistory6h}
                    accent={activeZone.riskLevel === "CRITICAL" ? "red" : "gold"}
                  />
                </div>
              </div>

              {/* 2x2 Key Telemetry Metrics */}
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-white/[0.045] p-2.5">
                  <p className="text-base font-light text-white">{activeZone.tempC}°C</p>
                  <p className="text-[10px] font-light text-white/50">
                    Feels {activeZone.feelsLikeC}°C
                  </p>
                </div>
                <div className="rounded-xl bg-white/[0.045] p-2.5">
                  <p className="text-base font-light text-white">{activeZone.visibilityM}m</p>
                  <p className="text-[10px] font-light text-white/50">Fog Visibility</p>
                </div>
                <div className="rounded-xl bg-white/[0.045] p-2.5">
                  <p className="text-base font-light text-white">{activeBedsOpen}</p>
                  <p className="text-[10px] font-light text-white/50">
                    Beds Open ({activeShelters.length} camps)
                  </p>
                </div>
                <div className="rounded-xl bg-white/[0.045] p-2.5">
                  <p className="text-base font-light text-white">{activeZone.activeIncidentCount}</p>
                  <p className="text-[10px] font-light text-white/50">Active SOS</p>
                </div>
              </div>
            </div>

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => onFocusZone(activeZone)}
                className="flex-1 rounded-xl bg-white/10 py-2 text-xs font-normal text-white hover:bg-white/20"
              >
                Locate on Map
              </button>
              {adminUser.adminTier !== "CAMP" && (
                <button
                  type="button"
                  onClick={() => onTriggerCheckin(activeZone.zoneId)}
                  className="flex-1 rounded-xl bg-amber-400/25 py-2 text-xs font-normal text-amber-100 hover:bg-amber-400/35"
                >
                  Send Voice Outreach
                </button>
              )}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
