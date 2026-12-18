"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import gsap from "gsap";

export interface CurtainFlowStage {
  step: string;
  time: string;
  title: string;
  summary: string;
  actionLabel: string;
  href: string;
}

interface CurtainFlowListProps {
  stages: CurtainFlowStage[];
  backdropSrc?: string;
}

/**
 * Fixed-Backdrop Curtain Row Reveal matching the stacked interactive service reveal pattern:
 * - One continuous stationary dark visual layer sits beneath all rows.
 * - Solid white row curtains retract directionally via GSAP clip-path on pointer entry
 *   and ease back on exit, letting sweeping cursor motion open slit windows across rows.
 */
export function CurtainFlowList({
  stages,
  backdropSrc = "/images/hero-command-dashboard.jpg",
}: CurtainFlowListProps) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const coverRefs = useRef<Array<HTMLDivElement | null>>([]);
  const lastOpenClipRef = useRef<Record<number, string>>({});

  const openCurtain = (idx: number, clientY?: number, target?: HTMLElement) => {
    setActiveIdx(idx);
    const cover = coverRefs.current[idx];
    if (!cover) return;

    let openClip = "inset(100% 0% 0% 0%)";
    if (typeof clientY === "number" && target) {
      const rect = target.getBoundingClientRect();
      const enteredFromTop = clientY - rect.top < rect.height * 0.5;
      openClip = enteredFromTop ? "inset(100% 0% 0% 0%)" : "inset(0% 0% 100% 0%)";
    }
    lastOpenClipRef.current[idx] = openClip;

    gsap.killTweensOf(cover);
    gsap.to(cover, {
      clipPath: openClip,
      duration: 0.42,
      ease: "power3.out",
      overwrite: "auto",
    });
  };

  const closeCurtain = (idx: number, clientY?: number, target?: HTMLElement) => {
    setActiveIdx((prev) => (prev === idx ? null : prev));
    const cover = coverRefs.current[idx];
    if (!cover) return;

    let exitEdgeClip = lastOpenClipRef.current[idx] ?? "inset(0% 0% 100% 0%)";
    if (typeof clientY === "number" && target) {
      const rect = target.getBoundingClientRect();
      const exitedTowardBottom = clientY - rect.top >= rect.height * 0.5;
      exitEdgeClip = exitedTowardBottom ? "inset(100% 0% 0% 0%)" : "inset(0% 0% 100% 0%)";
    }

    gsap.killTweensOf(cover);
    gsap.fromTo(
      cover,
      { clipPath: exitEdgeClip },
      {
        clipPath: "inset(0% 0% 0% 0%)",
        duration: 0.52,
        ease: "power3.out",
        overwrite: "auto",
      }
    );
  };

  return (
    <div className="relative w-full overflow-hidden border-t border-b border-slate-300 bg-[#050d1a]">
      {/* Shared Continuous Dark Backdrop Layer visible through any open horizontal slit */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
        <img
          src={backdropSrc}
          alt=""
          className="h-full w-full object-cover object-center brightness-[0.38] contrast-[1.12] saturate-[1.08]"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(90deg, rgba(3, 8, 18, 0.72) 0%, rgba(3, 8, 18, 0.36) 50%, rgba(3, 8, 18, 0.72) 100%)",
          }}
        />
      </div>

      {/* Stacked Edge-to-Edge Hairline Rows */}
      <div className="relative z-10 divide-y divide-slate-300/75">
        {stages.map((stage, idx) => {
          const isActive = activeIdx === idx;
          return (
            <Link
              key={stage.step}
              href={stage.href}
              onPointerEnter={(e) => openCurtain(idx, e.clientY, e.currentTarget)}
              onPointerLeave={(e) => closeCurtain(idx, e.clientY, e.currentTarget)}
              onFocus={() => openCurtain(idx)}
              onBlur={() => closeCurtain(idx)}
              className="group relative flex min-h-[112px] items-center justify-between gap-6 px-6 py-6 outline-none sm:min-h-[128px] sm:px-10 lg:px-14"
            >
              {/* Solid White Curtain Cover Animated via Clip-Path */}
              <div
                ref={(el) => {
                  coverRefs.current[idx] = el;
                }}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-0 bg-white"
                style={{ clipPath: "inset(0% 0% 0% 0%)" }}
              />

              {/* Left: Stage Metadata + Bold Display Heading */}
              <div className="relative z-10 flex min-w-0 flex-1 items-baseline gap-5">
                <span
                  className={`hidden font-mono text-[11px] tabular-nums transition-colors duration-200 sm:inline ${
                    isActive ? "text-sky-300" : "text-slate-400"
                  }`}
                >
                  {stage.step} · {stage.time}
                </span>
                <h3
                  className={`fp-heading-font text-[clamp(22px,2.5vw,38px)] leading-none font-medium tracking-[-0.02em] uppercase transition-colors duration-200 ${
                    isActive ? "text-white" : "text-[#061224]"
                  }`}
                >
                  {stage.title}
                </h3>
              </div>

              {/* Right: Scannable 1-Line Summary + Reveal Action Label */}
              <div className="relative z-10 flex max-w-sm shrink-0 flex-col items-end gap-2 text-right">
                <p
                  className={`text-xs leading-snug transition-colors duration-200 sm:text-[13px] ${
                    isActive ? "text-slate-200" : "text-slate-600"
                  }`}
                >
                  {stage.summary}
                </p>
                <span
                  className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-medium tracking-wider uppercase transition-all duration-300 ${
                    isActive
                      ? "translate-y-0 text-white opacity-100"
                      : "translate-y-1.5 text-[#061224] opacity-0"
                  }`}
                >
                  <span>{stage.actionLabel}</span>
                  <span aria-hidden="true">→</span>
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
