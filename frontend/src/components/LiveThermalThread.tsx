"use client";

import { isInJurisdiction, type Shelter, type UserProfile, type Zone } from "@/types/frostpulse";

interface LiveThermalThreadProps {
  zones: Zone[];
  shelters: Shelter[];
  adminUser: UserProfile;
  onFocusZone: (zone: Zone) => void;
  onTriggerCheckin: (zoneId: string) => void;
}

/**
 * Centered Radial-Arc Thermal Dendrogram
 * - Regions ordered coldest -> mildest by current temperature (tempC ascending)
 * - Relative-cold gradient: Ice-White/Frost-Blue pulses & animated snowflakes on coldest places,
 *   transitioning toward Warm Gold on milder sectors.
 */
export default function LiveThermalThread({
  zones,
  shelters,
  adminUser,
  onFocusZone,
  onTriggerCheckin,
}: LiveThermalThreadProps) {
  // Ordered strictly coldest -> warmest by actual region temperature
  const sorted = [...zones].sort((a, b) => a.tempC - b.tempC);
  const count = sorted.length;

  const temps = sorted.map((z) => z.tempC);
  const minT = temps.length ? Math.min(...temps) : 6;
  const maxT = temps.length ? Math.max(...temps) : 16;
  const tempSpan = Math.max(0.4, maxT - minT);

  const width = 336;
  const height = 266;
  const originX = 44;
  const originY = height / 2;

  const arcCenterX = 4;
  const arcCenterY = height / 2;
  const arcRadiusX = 166;
  const arcRadiusY = 122;

  return (
    <div
      style={{
        background:
          "radial-gradient(circle at 16% 50%, rgba(186, 230, 253, 0.12), transparent 46%), radial-gradient(circle at 55% 50%, rgba(56, 189, 248, 0.08), transparent 62%)",
      }}
      className="relative h-full min-h-[190px] w-full overflow-hidden rounded-xl"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        className="h-full w-full"
      >
        <defs>
          <radialGradient id="fpFrostCoreOrb" cx="42%" cy="38%" r="60%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
            <stop offset="42%" stopColor="#e0f2fe" stopOpacity="0.94" />
            <stop offset="76%" stopColor="#0284c7" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#08182d" stopOpacity="0" />
          </radialGradient>

          <radialGradient id="fpFrostNebula" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(224, 242, 254, 0.28)" />
            <stop offset="50%" stopColor="rgba(56, 189, 248, 0.14)" />
            <stop offset="100%" stopColor="rgba(2, 6, 23, 0)" />
          </radialGradient>

          <linearGradient id="fpSilkIce" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(255, 255, 255, 0.55)" />
            <stop offset="50%" stopColor="rgba(186, 230, 253, 0.85)" />
            <stop offset="100%" stopColor="rgba(56, 189, 248, 0.98)" />
          </linearGradient>

          <linearGradient id="fpSilkFrostMid" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(255, 255, 255, 0.38)" />
            <stop offset="55%" stopColor="rgba(125, 211, 252, 0.55)" />
            <stop offset="100%" stopColor="rgba(253, 230, 138, 0.72)" />
          </linearGradient>

          <linearGradient id="fpSilkMildGold" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(255, 255, 255, 0.32)" />
            <stop offset="55%" stopColor="rgba(254, 240, 138, 0.58)" />
            <stop offset="100%" stopColor="rgba(245, 158, 11, 0.85)" />
          </linearGradient>
        </defs>

        <circle cx={originX} cy={originY} r={40} fill="url(#fpFrostNebula)" className="fp-orb-breathe" />

        <circle
          cx={originX}
          cy={originY}
          r={25}
          fill="none"
          stroke="rgba(186, 230, 253, 0.24)"
          strokeWidth="0.7"
          strokeDasharray="1.5 4.5"
          className="fp-corona-spin"
        />
        <circle
          cx={originX}
          cy={originY}
          r={16}
          fill="rgba(255, 255, 255, 0.05)"
          stroke="rgba(224, 242, 254, 0.32)"
          strokeWidth="0.8"
        />

        {/* Delicate ice-blue arch guide */}
        <path
          d={`M ${arcCenterX + arcRadiusX * Math.cos(-1.08)} ${arcCenterY + arcRadiusY * Math.sin(-1.08)} A ${arcRadiusX} ${arcRadiusY} 0 0 1 ${arcCenterX + arcRadiusX * Math.cos(1.08)} ${arcCenterY + arcRadiusY * Math.sin(1.08)}`}
          fill="none"
          stroke="rgba(186, 230, 253, 0.14)"
          strokeWidth="0.8"
        />

        {sorted.map((z, idx) => {
          const t = count > 1 ? idx / (count - 1) : 0.5;
          const angle = -1.06 + t * 2.12;
          const nodeX = arcCenterX + arcRadiusX * Math.cos(angle);
          const nodeY = arcCenterY + arcRadiusY * Math.sin(angle);

          const startY = originY + Math.sin(angle) * 6.5;
          const startX = originX + 9 + Math.cos(angle) * 2.5;
          const cp1x = startX + (nodeX - startX) * 0.44;
          const cp1y = startY + Math.sin(angle) * 16;
          const cp2x = startX + (nodeX - startX) * 0.56;
          const cp2y = nodeY - Math.sin(angle) * 7;
          const pathD = `M ${startX.toFixed(1)} ${startY.toFixed(1)} C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${nodeX.toFixed(1)} ${nodeY.toFixed(1)}`;

          const inScope =
            adminUser.adminTier === "CAMP"
              ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === z.zoneId)
              : isInJurisdiction({ zoneId: z.zoneId }, adminUser);

          // Relative coldness 0.0 (coldest) -> 1.0 (warmest)
          const relWarm = Math.max(0, Math.min(1, (z.tempC - minT) / tempSpan));
          const isExtremeCold = relWarm <= 0.3 || z.tempC <= 7.5 || z.riskLevel === "CRITICAL";
          const isModerateCold = !isExtremeCold && relWarm <= 0.62;

          const falloff = inScope ? 1 - Math.abs(t - 0.5) * 0.16 : 0.22;

          const strokeUrl = isExtremeCold
            ? "url(#fpSilkIce)"
            : isModerateCold
              ? "url(#fpSilkFrostMid)"
              : "url(#fpSilkMildGold)";
          const auraColor = isExtremeCold
            ? "rgba(186, 230, 253, 0.24)"
            : isModerateCold
              ? "rgba(125, 211, 252, 0.14)"
              : "rgba(245, 158, 11, 0.12)";
          const pearlCore = isExtremeCold ? "#f0f9ff" : isModerateCold ? "#7dd3fc" : "#fbbf24";
          const pulseValues = isExtremeCold
            ? "#ffffff;#e0f2fe;#38bdf8"
            : isModerateCold
              ? "#ffffff;#bae6fd;#93c5fd"
              : "#ffffff;#fef08a;#f59e0b";
          const sparkDur = isExtremeCold ? "2.1s" : isModerateCold ? "3.0s" : "3.9s";
          const sparkDelay = `${(idx * 0.35).toFixed(2)}s`;

          return (
            <g
              key={z.zoneId}
              style={{ opacity: falloff }}
              className="group cursor-pointer transition-all duration-700 ease-out"
              onClick={() => inScope && onFocusZone(z)}
            >
              <path d={pathD} fill="none" stroke={auraColor} strokeWidth={isExtremeCold ? 4 : 2.6} />
              <path d={pathD} fill="none" stroke={strokeUrl} strokeWidth={isExtremeCold ? 1.4 : 0.95} />

              {inScope && (
                <path
                  d={pathD}
                  fill="none"
                  stroke={isExtremeCold ? "#e0f2fe" : "#fef08a"}
                  strokeWidth={1.05}
                  strokeOpacity={0.45}
                  className="fp-thread-flow"
                  style={{ animationDelay: sparkDelay }}
                />
              )}

              {/* Moving pulse scaled by relative cold: White->Ice Blue on extreme cold, White->Gold on milder */}
              {inScope && (
                <circle r={isExtremeCold ? 2.1 : 1.65} opacity="0.96">
                  <animateMotion
                    dur={sparkDur}
                    begin={sparkDelay}
                    repeatCount="indefinite"
                    path={pathD}
                  />
                  <animate
                    attributeName="fill"
                    values={pulseValues}
                    keyTimes="0;0.55;1"
                    dur={sparkDur}
                    begin={sparkDelay}
                    repeatCount="indefinite"
                  />
                </circle>
              )}

              {/* Animated Snowflake Crystal on severely cold regions */}
              {isExtremeCold && inScope ? (
                <g transform={`translate(${nodeX}, ${nodeY})`}>
                  <circle r={7} fill="rgba(224, 242, 254, 0.22)" />
                  <g className="fp-snow-drift" style={{ animationDelay: sparkDelay }}>
                    <path
                      d="M0 -4.5 V4.5 M-3.9 -2.2 L3.9 2.2 M-3.9 2.2 L3.9 -2.2"
                      stroke="#f0f9ff"
                      strokeWidth="1.15"
                      strokeLinecap="round"
                    />
                  </g>
                </g>
              ) : (
                <>
                  <circle cx={nodeX} cy={nodeY} r={5} fill={auraColor} />
                  <circle cx={nodeX} cy={nodeY} r={2.3} fill={pearlCore} />
                </>
              )}

              <text
                x={nodeX + 10}
                y={nodeY + 3}
                className="fill-white/90 text-[10px] font-normal transition group-hover:fill-sky-100"
              >
                {z.name.split(" ")[0]}
                <tspan
                  dx="6"
                  fill={isExtremeCold ? "#e0f2fe" : isModerateCold ? "#7dd3fc" : "#fde68a"}
                  fontWeight={isExtremeCold ? "500" : "300"}
                >
                  {z.tempC}°C
                </tspan>
                <tspan dx="5" fill="rgba(255,255,255,0.48)" fontWeight="300">
                  {z.deltaT6h}°
                </tspan>
              </text>

              <rect
                x={nodeX - 6}
                y={nodeY - 9}
                width={175}
                height={18}
                fill="transparent"
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (inScope && adminUser.adminTier !== "CAMP") onTriggerCheckin(z.zoneId);
                }}
              >
                <title>
                  {`${z.wardCode} ${z.name} · ${z.tempC}°C (${z.deltaT6h}°C 6h) · Click to fly map`}
                </title>
              </rect>
            </g>
          );
        })}

        <circle cx={originX} cy={originY} r={11.5} fill="url(#fpFrostCoreOrb)" />
        <circle cx={originX} cy={originY} r={4.2} fill="#ffffff" />
        <text
          x={originX}
          y={originY + 36}
          textAnchor="middle"
          className="fill-sky-100/70 text-[8.5px] font-light tracking-widest"
        >
          COLD °C
        </text>
      </svg>
    </div>
  );
}
