"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { ProThreadsCanvas } from "./ProThreadsCanvas";

// Chart budget rates (hero/landing.js)
const RATES = [30, 60, 90, 120, 144, 165, 240];
const SPAN = 10;
const RATE = 30;
const COUNT = SPAN * RATE;

function chartPaths(values: number[], hi: number) {
  const step = 300 / (COUNT - 1);
  const offset = (COUNT - values.length) * step;
  const y = (v: number) => (116 - (Math.min(hi, v) / hi) * 112).toFixed(1);
  const line = values.map((v, i) => `${i ? "L" : "M"}${(offset + i * step).toFixed(1)} ${y(v)}`).join("");
  return { line, area: values.length ? `${line}L300 120L${offset.toFixed(1)} 120Z` : "" };
}

export function ProThreadsPerspective() {
  const figureRef = useRef<HTMLParagraphElement | null>(null);
  const budgetRef = useRef<SVGPathElement | null>(null);
  const areaRef = useRef<SVGPathElement | null>(null);
  const lineRef = useRef<SVGPathElement | null>(null);

  // Live 10-second Frame time SVG sparkline (hero/landing.js)
  useEffect(() => {
    const frames: number[] = [];
    let last: number | null = null;
    let since = 0;
    let pending: number[] = [];
    let shown = 0;
    let rafId = 0;

    const tickChart = (now: number) => {
      rafId = requestAnimationFrame(tickChart);
      if (last !== null) pending.push(now - last);
      last = now;
      if (now - since < 1000 / RATE) return;
      since = now;

      if (pending.length) {
        const mean = pending.reduce((a, b) => a + b, 0) / pending.length;
        const prev = frames.length ? frames[frames.length - 1] : mean;
        frames.push(prev + (mean - prev) * 0.25);
      }
      pending = [];
      if (frames.length > COUNT) frames.shift();
      if (!frames.length) return;

      const recentSlice = frames.slice(-RATE);
      const measured = 1000 / Math.min(...recentSlice);
      const budget = 1000 / RATES.reduce((a, b) => (Math.abs(b - measured) < Math.abs(a - measured) ? b : a));
      const sorted = [...frames].sort((a, b) => a - b);
      const hi = Math.max(budget * 2, sorted[Math.floor(sorted.length * 0.95)]) * 1.15;

      if (performance.now() - shown > 500 && figureRef.current) {
        figureRef.current.textContent = `${(recentSlice.reduce((a, b) => a + b, 0) / recentSlice.length).toFixed(1)} ms`;
        shown = performance.now();
      }

      const f = chartPaths(frames, hi);
      lineRef.current?.setAttribute("d", f.line);
      areaRef.current?.setAttribute("d", f.area);
      budgetRef.current?.setAttribute("d", `M0 ${(116 - (budget / hi) * 112).toFixed(1)}H300`);
    };

    rafId = requestAnimationFrame(tickChart);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <main className="pt-root">
      <ProThreadsCanvas className="pt-canvas" allowSpacePause />

      <div className="pt-landing" data-layout="left">
        <header className="pt-nav">
          <Link className="pt-brand" href="/threads">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {[3, 7, 11, 15, 19].map((x, i) => (
                <path key={x} d={`M${x} ${3 + (i % 2) * 2}v${16 - (i % 2) * 4}`} />
              ))}
            </svg>
            <span>PRO Threads</span>
          </Link>

          <nav className="pt-links" aria-label="Sections">
            <a href="#scenes" onClick={(e) => e.preventDefault()}>Scenes</a>
            <a href="#palettes" onClick={(e) => e.preventDefault()}>Palettes</a>
            <a
              href="https://github.com/kubai087/pro-threads"
              target="_blank"
              rel="noreferrer"
            >
              Docs
            </a>
          </nav>

          <div className="pt-actions">
            <Link className="pt-button" href="/">
              Get started
            </Link>
          </div>
        </header>

        <div className="pt-main">
          <section className="pt-copy">
            <h1>
              <span>Light,</span>
              <span>Woven Live</span>
            </h1>

            <div className="pt-foot">
              <p className="pt-body">Threads of light, drawn live in the browser.</p>
              <div className="pt-ctas">
                <Link className="pt-button" href="/admin">
                  Explore scenes<span aria-hidden="true">→</span>
                </Link>
                <a
                  className="pt-button pt-ghost"
                  href="https://github.com/kubai087/pro-threads"
                  target="_blank"
                  rel="noreferrer"
                >
                  View source
                </a>
              </div>
            </div>
          </section>

          <aside className="pt-card" aria-label="Live Frame Time Telemetry">
            <h2>Frame time</h2>
            <p ref={figureRef} className="pt-figure">
              –
            </p>
            <svg className="pt-chart" viewBox="0 0 300 120" preserveAspectRatio="none">
              <defs>
                <linearGradient id="pt-landing-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" style={{ stopColor: "#ffffff", stopOpacity: 0.22 }} />
                  <stop offset="1" style={{ stopColor: "#ffffff", stopOpacity: 0 }} />
                </linearGradient>
              </defs>
              <path ref={budgetRef} className="pt-budget" />
              <path ref={areaRef} className="pt-area" />
              <path ref={lineRef} className="pt-line" />
            </svg>
          </aside>
        </div>
      </div>
    </main>
  );
}
