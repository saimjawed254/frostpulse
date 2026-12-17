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
 * Centered Compact Radial-Arc Dendrogram
 * Light pulses transition smoothly from pure white (#ffffff) at the origin sphere
 * through champagne (#fef08a) to rich gold (#f59e0b) at the region endpoints.
 */
export default function LiveThermalThread({
  zones,
  shelters,
  adminUser,
  onFocusZone,
  onTriggerCheckin,
}: LiveThermalThreadProps) {
  const sorted = [...zones].sort((a, b) => a.deltaT6h - b.deltaT6h);
  const count = sorted.length;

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
          "radial-gradient(circle at 16% 50%, rgba(251, 191, 36, 0.11), transparent 46%), radial-gradient(circle at 55% 50%, rgba(56, 189, 248, 0.07), transparent 62%)",
      }}
      className="relative h-full min-h-[190px] w-full overflow-hidden rounded-xl"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        className="h-full w-full"
      >
        <defs>
          <radialGradient id="fpGoldCoreOrb" cx="42%" cy="38%" r="60%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
            <stop offset="40%" stopColor="#fef08a" stopOpacity="0.92" />
            <stop offset="75%" stopColor="#d97706" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#08182d" stopOpacity="0" />
          </radialGradient>

          <radialGradient id="fpOrbNebula" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(251, 191, 36, 0.30)" />
            <stop offset="50%" stopColor="rgba(56, 189, 248, 0.12)" />
            <stop offset="100%" stopColor="rgba(2, 6, 23, 0)" />
          </radialGradient>

          <linearGradient id="fpSilkGold" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(255, 255, 255, 0.42)" />
            <stop offset="52%" stopColor="rgba(254, 240, 138, 0.65)" />
            <stop offset="100%" stopColor="rgba(245, 158, 11, 0.95)" />
          </linearGradient>

          <linearGradient id="fpSilkCrit" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(255, 255, 255, 0.48)" />
            <stop offset="50%" stopColor="rgba(251, 191, 36, 0.78)" />
            <stop offset="100%" stopColor="rgba(239, 68, 68, 0.98)" />
          </linearGradient>

          <linearGradient id="fpSilkCool" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(255, 255, 255, 0.28)" />
            <stop offset="55%" stopColor="rgba(253, 230, 138, 0.42)" />
            <stop offset="100%" stopColor="rgba(245, 158, 11, 0.72)" />
          </linearGradient>
        </defs>

        {/* Volumetric nebula halo around Origin */}
        <circle cx={originX} cy={originY} r={40} fill="url(#fpOrbNebula)" className="fp-orb-breathe" />

        {/* Rotating coronal ring */}
        <circle
          cx={originX}
          cy={originY}
          r={25}
          fill="none"
          stroke="rgba(253, 230, 138, 0.2)"
          strokeWidth="0.7"
          strokeDasharray="1.5 4.5"
          className="fp-corona-spin"
        />
        <circle
          cx={originX}
          cy={originY}
          r={16}
          fill="rgba(255, 255, 255, 0.04)"
          stroke="rgba(253, 230, 138, 0.28)"
          strokeWidth="0.8"
        />

        {/* Delicate golden arch guide */}
        <path
          d={`M ${arcCenterX + arcRadiusX * Math.cos(-1.08)} ${arcCenterY + arcRadiusY * Math.sin(-1.08)} A ${arcRadiusX} ${arcRadiusY} 0 0 1 ${arcCenterX + arcRadiusX * Math.cos(1.08)} ${arcCenterY + arcRadiusY * Math.sin(1.08)}`}
          fill="none"
          stroke="rgba(245, 158, 11, 0.12)"
          strokeWidth="0.8"
        />

        {/* Organic multi-strand S-tendril filaments */}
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

          const falloff = inScope ? 1 - Math.abs(t - 0.5) * 0.16 : 0.22;
          const isCritical = z.riskLevel === "CRITICAL" || z.deltaT6h <= -10;
          const isWatch = z.deltaT6h <= -5.5;

          const strokeUrl = isCritical
            ? "url(#fpSilkCrit)"
            : isWatch
              ? "url(#fpSilkGold)"
              : "url(#fpSilkCool)";
          const auraColor = isCritical
            ? "rgba(239, 68, 68, 0.22)"
            : "rgba(245, 158, 11, 0.14)";
          const pearlCore = isCritical ? "#ef4444" : "#f59e0b";
          const sparkDur = isCritical ? "2.1s" : isWatch ? "3.0s" : "4.0s";
          const sparkDelay = `${(idx * 0.35).toFixed(2)}s`;

          return (
            <g
              key={z.zoneId}
              style={{ opacity: falloff }}
              className="group cursor-pointer transition-all duration-700 ease-out"
              onClick={() => inScope && onFocusZone(z)}
            >
              <path d={pathD} fill="none" stroke={auraColor} strokeWidth={isCritical ? 4 : 2.8} />
              <path d={pathD} fill="none" stroke={strokeUrl} strokeWidth={isCritical ? 1.4 : 0.95} />

              {inScope && (
                <path
                  d={pathD}
                  fill="none"
                  stroke="#fef08a"
                  strokeWidth={1.05}
                  strokeOpacity={0.45}
                  className="fp-thread-flow"
                  style={{ animationDelay: sparkDelay }}
                />
              )}

              {/* Moving energy pulse transitioning gradually from white (#ffffff) -> champagne -> gold (#f59e0b) */}
              {inScope && (
                <circle r={isCritical ? 2.1 : 1.65} opacity="0.95">
                  <animateMotion
                    dur={sparkDur}
                    begin={sparkDelay}
                    repeatCount="indefinite"
                    path={pathD}
                  />
                  <animate
                    attributeName="fill"
                    values={isCritical ? "#ffffff;#fde68a;#ef4444" : "#ffffff;#fef08a;#f59e0b"}
                    keyTimes="0;0.55;1"
                    dur={sparkDur}
                    begin={sparkDelay}
                    repeatCount="indefinite"
                  />
                </circle>
              )}

              {/* Multi-ring golden pearl endpoint on the arch */}
              <circle cx={nodeX} cy={nodeY} r={isCritical ? 7 : 5} fill={auraColor} />
              <circle cx={nodeX} cy={nodeY} r={isCritical ? 3 : 2.3} fill={pearlCore} />

              <text
                x={nodeX + 10}
                y={nodeY + 3}
                className="fill-white/90 text-[10px] font-normal transition group-hover:fill-amber-100"
              >
                {z.name.split(" ")[0]}
                <tspan
                  dx="6"
                  fill={isCritical ? "#fca5a5" : "#fde68a"}
                  fontWeight="300"
                >
                  {z.deltaT6h}°
                </tspan>
                <tspan dx="5" fill="rgba(255,255,255,0.48)" fontWeight="300">
                  {z.tempC}°C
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

        {/* Origin Glowing Sphere */}
        <circle cx={originX} cy={originY} r={11.5} fill="url(#fpGoldCoreOrb)" />
        <circle cx={originX} cy={originY} r={4.2} fill="#ffffff" />
        <text
          x={originX}
          y={originY + 36}
          textAnchor="middle"
          className="fill-amber-100/65 text-[8px] font-light tracking-widest"
        >
          DELHI ΔT
        </text>
      </svg>
    </div>
  );
}
