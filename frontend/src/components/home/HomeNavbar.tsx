"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

const NAV_ITEMS = [
  { id: "hero-band", label: "Overview" },
  { id: "blind-spot", label: "Blind Spot" },
  { id: "three-loops", label: "Architecture" },
  { id: "journey", label: "Rescue Flow" },
  { id: "city-sandbox", label: "City Sandbox" },
  { id: "portal", label: "Access" },
];

const DARK_SECTION_IDS = ["hero-band", "three-loops", "city-sandbox", "site-footer"];

/**
 * Single unified floating navbar across the entire Home page, pixel-matched to /admin:
 * - Zero full-width white fog gradient that could bleed onto adjacent dark #030812 sections.
 * - Switches cleanly at the exact top boundary between dark (#030812) and light (#ffffff) bands
 *   using crisp frosted pill containers that keep links legible even mid-seam.
 */
export function HomeNavbar() {
  const [activeId, setActiveId] = useState("hero-band");
  const [onDarkSurface, setOnDarkSurface] = useState(true);

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);

    // Cache dark band document top/bottom offsets so scroll listener never forces layout reflow
    let darkRanges: Array<[number, number]> = [];
    const measureDarkRanges = () => {
      const scrollY = window.scrollY;
      darkRanges = DARK_SECTION_IDS.map((id) => {
        const el = document.getElementById(id);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return [r.top + scrollY, r.bottom + scrollY] as [number, number];
      }).filter((range): range is [number, number] => range !== null);
    };

    const checkSurface = () => {
      const probeDocY = window.scrollY + 36;
      const inDark = darkRanges.some(([top, bottom]) => top <= probeDocY && bottom > probeDocY);
      setOnDarkSurface((prev) => (prev === inDark ? prev : inDark));
    };

    const onRefresh = () => {
      measureDarkRanges();
      checkSurface();
    };

    onRefresh();
    const ro = new ResizeObserver(onRefresh);
    ro.observe(document.body);
    ScrollTrigger.addEventListener("refresh", onRefresh);
    window.addEventListener("scroll", checkSurface, { passive: true });
    window.addEventListener("resize", onRefresh, { passive: true });

    const triggers: ScrollTrigger[] = [];
    NAV_ITEMS.forEach((item) => {
      const el = document.getElementById(item.id);
      if (!el) return;
      triggers.push(
        ScrollTrigger.create({
          trigger: el,
          start: "top 45%",
          end: "bottom 45%",
          onEnter: () => setActiveId(item.id),
          onEnterBack: () => setActiveId(item.id),
        })
      );
    });

    return () => {
      ro.disconnect();
      ScrollTrigger.removeEventListener("refresh", onRefresh);
      window.removeEventListener("scroll", checkSurface);
      window.removeEventListener("resize", onRefresh);
      triggers.forEach((t) => t.kill());
    };
  }, []);

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-50">
      {/* Subtle dark edge scrim shown strictly on dark obsidian surfaces matching /admin */}
      {onDarkSurface && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-[#040d1d]/85 via-[#040d1d]/40 to-transparent"
        />
      )}

      <div className="relative z-10 w-full p-3.5">
        <header className="pointer-events-auto flex h-11 shrink-0 items-center justify-between px-2">
          {/* Left Group: FrostPulse + Inline Nav Links */}
          <div
            className={`flex items-center gap-6 rounded-full transition-colors duration-150 ${
              onDarkSurface
                ? ""
                : "bg-white/80 py-1 pr-2 pl-3 shadow-[0_6px_22px_rgba(6,18,36,0.06)] backdrop-blur-md"
            }`}
          >
            <Link
              href="/"
              className={`flex items-center gap-2.5 transition-colors duration-150 ${
                onDarkSurface ? "text-white/95 hover:text-white" : "text-[#061224] hover:text-sky-700"
              }`}
            >
              <svg
                className={`h-5 w-5 transition-colors duration-150 ${
                  onDarkSurface ? "text-sky-200" : "text-sky-600"
                }`}
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M5 18L11 4h2.5L7.5 18H5zm5.5 0L16.5 4H19l-6 14h-2.5z" />
              </svg>
              <span className="text-sm font-medium tracking-tight">FrostPulse</span>
            </Link>

            <nav className="hidden items-center gap-1 md:flex" aria-label="Primary sections">
              {NAV_ITEMS.map((item) => {
                const active = activeId === item.id;
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    className={`rounded-full px-3.5 py-1.5 text-[13px] font-normal transition-colors duration-150 ${
                      active
                        ? onDarkSurface
                          ? "bg-white/10 text-white backdrop-blur-md"
                          : "bg-[#061224] text-white"
                        : onDarkSurface
                          ? "text-white/70 hover:text-white"
                          : "text-slate-600 hover:text-[#061224]"
                    }`}
                  >
                    {item.label}
                  </a>
                );
              })}
            </nav>
          </div>

          {/* Right Group: Role Links Matching /admin Pills */}
          <div className="flex items-center gap-2.5">
            <Link
              href="/app"
              className={`hidden h-8 items-center gap-1.5 rounded-full px-3 text-xs font-normal backdrop-blur-md transition-colors duration-150 sm:flex ${
                onDarkSurface
                  ? "bg-white/[0.06] text-white/90 hover:bg-white/15"
                  : "bg-white/85 text-[#061224] shadow-[0_4px_14px_rgba(6,18,36,0.06)] hover:bg-white"
              }`}
            >
              Citizen PWA
            </Link>
            <Link
              href="/admin"
              className={`hidden h-8 items-center gap-1.5 rounded-full px-3 text-xs font-normal backdrop-blur-md transition-colors duration-150 sm:flex ${
                onDarkSurface
                  ? "bg-white/[0.06] text-white/90 hover:bg-white/15"
                  : "bg-white/85 text-[#061224] shadow-[0_4px_14px_rgba(6,18,36,0.06)] hover:bg-white"
              }`}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              Command Map
            </Link>
            <a
              href="#portal"
              className={`flex items-center gap-2 rounded-full py-1 pr-3 pl-1.5 text-xs font-normal backdrop-blur-md transition-colors duration-150 ${
                onDarkSurface
                  ? "bg-white/[0.06] text-white/90 hover:bg-white/15"
                  : "bg-white/85 text-[#061224] shadow-[0_4px_14px_rgba(6,18,36,0.06)] hover:bg-white"
              }`}
            >
              <span
                className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-medium ${
                  onDarkSurface ? "bg-sky-400/20 text-sky-200" : "bg-[#061224] text-white"
                }`}
              >
                GO
              </span>
              <span>Enter Platform</span>
            </a>
          </div>
        </header>
      </div>
    </div>
  );
}
