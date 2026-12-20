"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SlicedSectionHeader } from "./SlicedSectionHeader";

interface ScrollSlowScanStatementProps {
  sectionLabel: string;
  imageSrc: string;
  imageAlt: string;
  captionTitle: string;
  captionText: string;
  ctaHref?: string;
  ctaLabel?: string;
}

const ROW_HEIGHT = 8; // px per slow-scan TV strip
const RATIO = 16 / 10;
const EXPOSURE = 1.2;
const CONTRAST = 1.05;

const greyCache = new Map<string, Promise<string>>();

/** Draws the overexposed monochrome scan layer once per image matching slowScan.js greyOf(). */
function getOverexposedGreyUrl(src: string): Promise<string> {
  const cached = greyCache.get(src);
  if (cached) return cached;

  const promise = new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth || 800;
        canvas.height = img.naturalHeight || 500;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.drawImage(img, 0, 0);
        const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = frame.data;
        for (let i = 0; i < d.length; i += 4) {
          const light = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
          const v = Math.max(0, Math.min(255, ((light * EXPOSURE - 0.5) * CONTRAST + 0.5) * 255));
          d[i] = d[i + 1] = d[i + 2] = v;
        }
        ctx.putImageData(frame, 0, 0);
        canvas.toBlob((blob) => {
          resolve(blob ? URL.createObjectURL(blob) : src);
        });
      } catch {
        resolve(src);
      }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });

  greyCache.set(src, promise);
  return promise;
}

/**
 * Sticky Single-Stop Codrops 02 Slow Scan (`place: 'beside'`) on #030812 Obsidian Ground:
 * - Locks sticky into viewport center inside a 145vh runway (start: "top top" -> end: "bottom bottom").
 * - The Slow Scan TV image reveal runs strictly AFTER the section locks sticky into focus.
 */
export function ScrollSlowScanStatement({
  sectionLabel,
  imageSrc,
  imageAlt,
  captionTitle,
  captionText,
  ctaHref = "/admin",
  ctaLabel = "Open Interactive Command Map",
}: ScrollSlowScanStatementProps) {
  const runwayRef = useRef<HTMLDivElement | null>(null);
  const stageColRef = useRef<HTMLDivElement | null>(null);
  const scanBoxRef = useRef<HTMLDivElement | null>(null);
  const captionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const runway = runwayRef.current;
    const stageCol = stageColRef.current;
    const scanBox = scanBoxRef.current;
    const caption = captionRef.current;
    if (!runway || !stageCol || !scanBox) return;

    gsap.registerPlugin(ScrollTrigger);

    let lastBuiltWidth = 0;
    let mm: gsap.MatchMedia | null = null;
    let destroyed = false;

    const buildAndBind = async () => {
      if (destroyed) return;
      const boxWidth = Math.max(260, Math.round(stageCol.clientWidth || 480));
      if (boxWidth === lastBuiltWidth) return;
      lastBuiltWidth = boxWidth;

      const greyUrl = await getOverexposedGreyUrl(imageSrc);
      if (destroyed) return;

      mm?.revert();
      mm = gsap.matchMedia();

      mm.add(
        {
          motion: "(prefers-reduced-motion: no-preference)",
          reduced: "(prefers-reduced-motion: reduce)",
        },
        (context) => {
          const isReduced = Boolean(context.conditions?.reduced);
          const count = Math.max(12, Math.round(boxWidth / RATIO / ROW_HEIGHT));
          const boxHeight = count * ROW_HEIGHT;

          scanBox.style.height = `${boxHeight}px`;
          scanBox.replaceChildren();

          const rows: HTMLDivElement[] = [];
          const colours: HTMLDivElement[] = [];
          for (let i = 0; i < count; i++) {
            const row = document.createElement("div");
            row.style.cssText = `position:absolute;left:0;width:100%;top:${i * ROW_HEIGHT}px;height:${ROW_HEIGHT}px;overflow:hidden;will-change:transform,opacity;`;

            const greyLayer = document.createElement("div");
            greyLayer.style.cssText = `position:absolute;left:0;width:100%;top:${-i * ROW_HEIGHT}px;height:${boxHeight}px;background:url("${greyUrl}") center / cover no-repeat;`;

            const colLayer = document.createElement("div");
            colLayer.style.cssText = `position:absolute;left:0;width:100%;top:${-i * ROW_HEIGHT}px;height:${boxHeight}px;background:url("${imageSrc}") center / cover no-repeat;`;

            row.append(greyLayer, colLayer);
            scanBox.append(row);
            rows.push(row);
            colours.push(colLayer);
          }

          if (isReduced) {
            gsap.set(rows, { autoAlpha: 1, x: 0 });
            gsap.set(colours, { opacity: 1 });
            if (caption) gsap.set(caption, { opacity: 1, y: 0 });
            return;
          }

          // Hidden / waiting before Section 04 locks sticky into top edge of viewport
          const offsets = rows.map((_, i) => (((i * 37) % 13) - 6) * 14);
          gsap.set(rows, { autoAlpha: 0, x: (i) => offsets[i] });
          gsap.set(colours, { opacity: 0 });
          if (caption) gsap.set(caption, { opacity: 0, y: 8 });

          // Scans in strictly AFTER sticking in focus (start: "top top" -> end: "bottom bottom")
          const tl = gsap.timeline({
            scrollTrigger: {
              trigger: runway,
              start: "top top",
              end: "bottom bottom",
              scrub: 0.35,
              invalidateOnRefresh: true,
            },
          });

          const scanWindow = 0.72;
          const each = scanWindow / count;
          tl.to(rows, { autoAlpha: 1, duration: 0.08, stagger: each * 0.7 }, 0.02)
            .to(
              rows,
              {
                x: (i) => -offsets[i] * 0.2,
                duration: 0.18,
                ease: "power1.out",
                stagger: each * 0.7,
              },
              0.05
            )
            .to(
              rows,
              {
                x: 0,
                duration: 0.3,
                ease: "power2.out",
                stagger: each * 0.7,
              },
              0.2
            )
            .to(
              colours,
              {
                opacity: 1,
                duration: 0.36,
                ease: "power1.inOut",
                stagger: each * 0.7,
              },
              0.18
            );

          if (caption) {
            tl.to(caption, { opacity: 1, y: 0, duration: 0.2, ease: "power2.out" }, 0.68);
          }

          ScrollTrigger.refresh();
        }
      );
    };

    const ro = new ResizeObserver(() => {
      buildAndBind();
    });
    ro.observe(stageCol);
    buildAndBind();

    return () => {
      destroyed = true;
      ro.disconnect();
      mm?.revert();
    };
  }, [imageSrc]);

  return (
    <div ref={runwayRef} className="relative min-h-[145vh]">
      <div className="sticky top-0 flex min-h-[100svh] items-center py-20">
        <div className="mx-auto grid w-full max-w-7xl items-center gap-12 px-6 sm:px-10 lg:grid-cols-12 lg:gap-14">
          {/* Left Column: Clean Single Statement */}
          <div className="space-y-6 lg:col-span-6">
            <SlicedSectionHeader label={sectionLabel} theme="dark" />

            <p className="font-editorial text-[clamp(22px,2.2vw,34px)] leading-[1.3] font-normal tracking-[-0.02em] text-white/90">
              Built for any city and demonstrated live across Patna—combining{" "}
              <span className="text-sky-300">35-point thermal monitoring</span>,{" "}
              <span className="text-sky-300">live relief van routing</span>, and{" "}
              <span className="text-sky-300">real-time shelter bed inventory</span> on one MapLibre command
              canvas.
            </p>

            <div className="pt-2">
              <Link
                href={ctaHref}
                className="inline-flex items-center gap-2 font-mono text-xs font-medium tracking-wider text-white uppercase transition hover:text-sky-300"
              >
                <span>{ctaLabel}</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>

          {/* Right Column (`place: 'beside'`): Single Focused Sticky-Triggered Slow Scan Image */}
          <div ref={stageColRef} className="flex flex-col justify-center lg:col-span-6">
            <div
              ref={scanBoxRef}
              aria-label={imageAlt}
              className="relative w-full overflow-hidden rounded-sm bg-white/5"
            />

            <div ref={captionRef} className="mt-5 border-l-2 border-sky-400 pl-3.5">
              <p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-sky-300 uppercase">
                {captionTitle}
              </p>
              <p className="mt-1 text-sm leading-snug text-slate-300">{captionText}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
