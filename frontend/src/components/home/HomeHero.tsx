"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ProThreadsCanvas } from "@/components/ProThreadsCanvas";

/**
 * Full-viewport (100svh) WebGL 2 Perspective + XDR Blue Hero:
 * - Wide edge margins matching /admin
 * - Centered frosted navbar capsule + Enter Platform CTA
 * - Centered architectural hero statement ("Cold drops before notice. Help shouldn't wait.")
 * - Bottom-left copy & dual CTAs raised to align with the horizontal midline of the 3 bottom-right abstract .fp-glass cards
 */
export function HomeHero({ demoAuth }: { demoAuth: boolean }) {
  const headlineRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const headline = headlineRef.current;
    if (!headline) return;

    gsap.registerPlugin(ScrollTrigger);
    const mm = gsap.matchMedia();

    mm.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.to(headline, {
        y: -28,
        opacity: 0.35,
        ease: "none",
        scrollTrigger: {
          trigger: "#hero-band",
          start: "top top",
          end: "bottom top",
          scrub: 0.65,
        },
      });
    });

    return () => mm.revert();
  }, []);

  return (
    <section
      id="hero-band"
      className="relative isolate flex min-h-[100svh] flex-col justify-between overflow-hidden bg-[#030812] text-white"
    >
      {/* Full-bleed WebGL 2 Perspective + XDR Blue Threads */}
      <div className="pointer-events-none absolute inset-0 -z-20">
        <ProThreadsCanvas className="block h-full w-full" backgroundHex="#030812" preserveBuffer />
      </div>

      {/* Subtle left counterweight scrim keeping raised editorial copy sharp without fading cards */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(46% 48% at 15% 74%, rgba(3, 8, 18, 0.80) 0%, rgba(3, 8, 18, 0.36) 58%, transparent 100%)",
        }}
      />

      {/* Top Navbar spacer matching fixed HomeNavbar height */}
      <div className="h-[72px] shrink-0" aria-hidden="true" />

      {/* Center Stage: Staggered 3-Line Editorial Lockup (Left -> Center Pill -> Right) */}
      <div
        ref={headlineRef}
        className="relative z-10 my-auto flex w-full flex-col px-6 py-2 sm:px-10 lg:px-14"
      >
        <h1
          className="fp-heading-font flex w-full flex-col text-[clamp(32px,6.2vw,96px)] leading-[1.06] font-normal tracking-[-0.03em]"
          style={{ filter: "drop-shadow(0 10px 34px rgba(3, 8, 18, 0.85))" }}
        >
          {/* Line 1: Shifted Left */}
          <span className="flex flex-wrap items-center justify-start gap-x-[0.26em] self-start text-left sm:flex-nowrap">
            <span className="text-[#c5def6]">Cold drops</span>
            <span className="bg-gradient-to-b from-white via-[#eef6ff] to-[#b9d9f8] bg-clip-text text-transparent">
              before
            </span>
          </span>

          {/* Line 2: Centered with skewed floor-perspective FrostPulse showcase pill */}
          <span className="flex flex-wrap items-center justify-center gap-x-[0.26em] self-center text-center sm:flex-nowrap">
            <span className="bg-gradient-to-b from-white via-[#eef6ff] to-[#b9d9f8] bg-clip-text text-transparent">
              notice.
            </span>
            <Link
              href="/admin"
              title="Open FrostPulse Command Center"
              className="group relative inline-flex h-[0.90em] w-[1.68em] translate-y-[0.03em] items-center justify-center overflow-hidden rounded-[0.22em] bg-[#061224] shadow-[0_14px_34px_rgba(3,12,28,0.75)] ring-1 ring-sky-200/25 transition duration-300 hover:scale-[1.06] hover:ring-sky-200/50"
            >
              <img
                src="/images/hero-isometric-grid.jpg"
                alt="FrostPulse Command Center tiled isometric interface showcase"
                className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
              />
            </Link>
            <span className="bg-gradient-to-b from-white via-[#eef6ff] to-[#b9d9f8] bg-clip-text text-transparent">
              Help
            </span>
          </span>

          {/* Line 3: Shifted Right */}
          <span className="self-end bg-gradient-to-b from-white via-[#eef6ff] to-[#b9d9f8] bg-clip-text text-right text-transparent">
            shouldn&apos;t wait.
          </span>
        </h1>
      </div>

      {/* Bottom Composition — Fits inside viewport height; Left CTAs aligned along the middle line of the 3 right cards */}
      <div className="relative z-20 w-full px-6 pb-5 sm:px-10 sm:pb-6 lg:px-14">
        <div className="grid grid-cols-1 items-end gap-6 lg:grid-cols-12 lg:gap-8">
          {/* Bottom Left Column: Editorial copy raised into the left negative-space pocket; CTAs anchored at card midline */}
          <div className="lg:col-span-4 lg:pb-[64px]">
            <div className="mb-7 border-l border-[#a3b8d1]/25 pl-4 lg:mb-16">
              <p className="max-w-[39ch] text-[14px] leading-[1.65] font-normal tracking-[-0.005em] text-[#c7d7ea]/85 sm:text-[15px]">
                FrostPulse tracks neighborhood cold and fog, checks in on seniors, and alerts responders
                <span className="font-medium text-white"> within 500 m</span> when someone sends an SOS.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                href={demoAuth ? "/sandbox" : "#portal"}
                className="inline-flex h-11 items-center gap-2.5 rounded-full py-1 pr-1.5 pl-4 text-xs font-medium tracking-wide text-[#e6ebf2] backdrop-blur-md transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-200"
                style={{
                  background:
                    "linear-gradient(135deg, rgba(71, 94, 122, 0.88) 0%, rgba(46, 98, 152, 0.90) 54%, rgba(56, 163, 235, 0.74) 100%)",
                  boxShadow:
                    "inset 0 1px 0 rgba(230, 235, 242, 0.28), 0 10px 26px -4px rgba(56, 163, 235, 0.28)",
                }}
              >
                <span>{demoAuth ? "Launch Judge Demo" : "Enter FrostPulse"}</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#e6ebf2] text-[13px] font-semibold text-[#182942]">
                  ›
                </span>
              </Link>
              <Link
                href="/admin"
                className="inline-flex h-10 items-center rounded-full bg-[#a3b8d1]/[0.14] px-5 text-xs font-normal tracking-wide text-[#e6ebf2] backdrop-blur-md transition hover:bg-[#a3b8d1]/[0.24]"
                style={{
                  boxShadow: "inset 0 1px 0 rgba(230, 235, 242, 0.16)",
                }}
              >
                Command Map
              </Link>
            </div>
            {demoAuth && <p className="mt-2 text-xs font-medium text-sky-100">Patna simulation · No account needed</p>}
          </div>

          {/* Bottom Right Column: Responder Pill + 3 Abstract Borderless .fp-glass Cards (100% live backdrop-filter) */}
          <div className="flex flex-col items-stretch gap-3 lg:col-span-8 lg:items-end">
            {/* Floating Responder Cluster: Circles outside & seamlessly merged into the slim text pill */}
            <div className="flex items-center self-start lg:self-end">
              <div className="flex items-center">
                <div className="relative z-10 flex -space-x-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#1a3a66] text-[10px] font-medium text-sky-100 ring-2 ring-[#040d1d] shadow-[0_6px_16px_rgba(2,8,18,0.45)]">
                    RV
                  </span>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#3f1d2e] text-[10px] font-medium text-rose-100 ring-2 ring-[#040d1d] shadow-[0_6px_16px_rgba(2,8,18,0.45)]">
                    KJ
                  </span>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#153e38] text-[10px] font-medium text-emerald-100 ring-2 ring-[#040d1d] shadow-[0_6px_16px_rgba(2,8,18,0.45)]">
                    AS
                  </span>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#3a2c14] text-[10px] font-medium text-amber-100 ring-2 ring-[#040d1d] shadow-[0_6px_16px_rgba(2,8,18,0.45)]">
                    NS
                  </span>
                </div>
                <div className="fp-glass -ml-4 flex h-7 items-center gap-1.5 rounded-full pr-4 pl-6 text-[11px] font-normal text-[#c7d7ea]">
                  <span>Patna Live Grid</span>
                  <span className="font-medium text-[#e6ebf2]">74 Units</span>
                </div>
              </div>
            </div>

            {/* 3 Sculpted Asymmetric Frosted Glass Cards (pure CSS radii keep native backdrop-filter lush) */}
            <div className="grid w-full grid-cols-1 items-end gap-4 sm:grid-cols-12">
              {/* Card 1: Asymmetric Swept Frosted Card with Mini Thermal Thread Preview */}
              <a
                href="#blind-spot"
                className="fp-glass group relative flex min-h-[158px] flex-col justify-between overflow-hidden rounded-[22px] rounded-tr-[54px] p-4 transition duration-300 hover:-translate-y-0.5 sm:col-span-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="fp-subcard inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-normal text-sky-100">
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-300" />
                    6h Thermal Grid
                  </span>
                  <span className="fp-subcard mr-1 flex h-7 w-7 items-center justify-center rounded-full text-xs text-white/80 transition group-hover:bg-white/20 group-hover:text-white">
                    ↗
                  </span>
                </div>

                {/* Live Mini Thermal Drop Thread Motif matching /admin */}
                <div className="my-2 flex items-center gap-3">
                  <svg className="h-11 w-20 shrink-0" viewBox="0 0 88 44" fill="none" aria-hidden="true">
                    <defs>
                      <radialGradient id="fpMiniOrb" cx="50%" cy="50%" r="50%">
                        <stop offset="0%" stopColor="#ffffff" />
                        <stop offset="55%" stopColor="#7dd3fc" stopOpacity="0.8" />
                        <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
                      </radialGradient>
                    </defs>
                    <circle cx="14" cy="22" r="10" fill="url(#fpMiniOrb)" />
                    <circle cx="14" cy="22" r="3.5" fill="#e0f2fe" />
                    <path d="M18 22 C40 22, 46 8, 80 8" stroke="rgba(186,230,253,0.72)" strokeWidth="1.2" />
                    <path d="M18 22 C42 22, 52 22, 80 22" stroke="rgba(125,211,252,0.55)" strokeWidth="1.1" />
                    <path d="M18 22 C40 22, 46 36, 80 36" stroke="rgba(251,191,36,0.52)" strokeWidth="1.1" />
                    <circle cx="80" cy="8" r="2.2" fill="#e0f2fe" />
                    <circle cx="80" cy="22" r="2" fill="#7dd3fc" />
                    <circle cx="80" cy="36" r="2" fill="#fbbf24" />
                  </svg>
                  <p className="text-[13px] leading-snug font-normal text-white/95">
                    Monitors 35 city grid points for sudden cold drops and dense fog.
                  </p>
                </div>

                <div className="flex items-center justify-between text-[11px] text-white/60">
                  <span>EventBridge 15m Poll</span>
                  <span className="font-mono text-sky-200/85">35 GRID PTS</span>
                </div>
              </a>

              {/* Card 2: Taller Asymmetric Crown Card (Lighter Ice-Midnight Frosted Luminance Step) */}
              <a
                href="#three-loops"
                className="group relative flex min-h-[190px] flex-col justify-between overflow-hidden rounded-[22px] rounded-tl-[54px] p-4 transition duration-300 hover:-translate-y-0.5 sm:col-span-4"
                style={{
                  background:
                    "linear-gradient(155deg, rgba(168, 212, 255, 0.22) 0%, rgba(28, 58, 102, 0.48) 55%, rgba(12, 28, 56, 0.58) 100%)",
                  backdropFilter: "blur(22px) saturate(145%)",
                  WebkitBackdropFilter: "blur(22px) saturate(145%)",
                  boxShadow: "0 20px 46px rgba(2, 8, 18, 0.44)",
                }}
              >
                <div className="flex items-center justify-between gap-2 pl-2">
                  <span className="fp-subcard inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-normal text-white/90">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />
                    Voice Triage
                  </span>
                  <span className="fp-subcard flex h-7 w-7 items-center justify-center rounded-full text-xs text-white/85 transition group-hover:bg-white/25 group-hover:text-white">
                    ↗
                  </span>
                </div>

                <div className="space-y-1.5 pt-2">
                  <p className="fp-heading-font text-[18px] leading-tight font-medium text-white">
                    AI Voice Triage
                  </p>
                  <p className="text-[12px] leading-relaxed font-normal text-white/80">
                    Bedrock scores urgency while Polly briefs nearby responders in English and Hindi.
                  </p>
                </div>

                <div className="fp-subcard flex items-center justify-between rounded-xl px-3 py-2 text-[11px]">
                  <span className="text-white/75">Bedrock + Polly</span>
                  <span className="font-mono text-sky-200">EN / HI BRIEF</span>
                </div>
              </a>

              {/* Card 3: Asymmetric Sculpted Metric Glass Card */}
              <a
                href="#city-sandbox"
                className="fp-glass group relative flex min-h-[158px] flex-col justify-between overflow-hidden rounded-[22px] rounded-bl-[54px] p-4 transition duration-300 hover:-translate-y-0.5 sm:col-span-4"
              >
                <div className="flex items-start justify-between">
                  <div className="fp-heading-font text-[44px] leading-none font-light tracking-tight text-white">
                    500<span className="text-[26px] font-light text-sky-200/85">m</span>
                  </div>
                  <span className="fp-subcard flex h-7 w-7 items-center justify-center rounded-full text-xs text-white/80 transition group-hover:bg-white/20 group-hover:text-white">
                    ↗
                  </span>
                </div>

                <div className="space-y-2 pt-2">
                  <p className="text-[12px] leading-relaxed font-normal text-white/80">
                    Step Functions rings verified responders within 500 m, expanding to 2 km if unanswered.
                  </p>
                  <div className="fp-subcard flex items-center justify-between rounded-xl px-3 py-1.5 text-[10px] text-white/70">
                    <span>Step Functions Escalation</span>
                    <span className="font-mono text-sky-200">500m → 2km</span>
                  </div>
                </div>
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
