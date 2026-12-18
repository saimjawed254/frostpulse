"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { SlicedSectionHeader } from "./SlicedSectionHeader";

export interface BackdropBeat {
  id: string;
  term: string;
  figure: string;
  label: string;
  caption: string;
}

export interface BackdropSentence {
  prefix: string;
  between01: string;
  between12: string;
  suffix: string;
}

interface ScrollBackdropStatementProps {
  sectionLabel: string;
  beats: [BackdropBeat, BackdropBeat, BackdropBeat] | BackdropBeat[];
  sentence?: BackdropSentence;
}

const DEFAULT_SENTENCE: BackdropSentence = {
  prefix: "City forecasts report one mild average, missing",
  between01: "and",
  between12: "where",
  suffix: "face sudden medical crisis alone.",
};

function formatInlineConnector(text: string) {
  const needsSpace = !/^[.,;:!?—]/.test(text);
  return `${needsSpace ? " " : ""}${text} `;
}

/**
 * Sticky In-Place Scrollytelling Reveal (Effect 01 Upgrade):
 * - Locks cleanly into center viewport inside a 185vh CSS sticky runway (no GSAP pin-spacer shifting).
 * - Beat 1 rests visible on arrival so it feels naturally present before scrolling starts.
 * - While locked centered (start: "top top" -> end: "bottom bottom"), scrolling steps crisply across
 *   Beats 01 -> 02 -> 03, spotlighting the inline term on the left and commanding focus on the right
 *   with a large foreground metric, cobalt hairline rule, and clean masked insight copy.
 */
export function ScrollBackdropStatement({
  sectionLabel,
  beats,
  sentence = DEFAULT_SENTENCE,
}: ScrollBackdropStatementProps) {
  const runwayRef = useRef<HTMLDivElement | null>(null);
  const termRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const panelRefs = useRef<Array<HTMLDivElement | null>>([]);
  const pipRefs = useRef<Array<HTMLSpanElement | null>>([]);

  useEffect(() => {
    const runway = runwayRef.current;
    if (!runway) return;

    gsap.registerPlugin(ScrollTrigger, SplitText);

    const mm = gsap.matchMedia();
    mm.add(
      {
        motion: "(prefers-reduced-motion: no-preference)",
        reduced: "(prefers-reduced-motion: reduce)",
      },
      (context) => {
        const isReduced = Boolean(context.conditions?.reduced);
        const terms = termRefs.current.filter(Boolean) as HTMLSpanElement[];
        const panels = panelRefs.current.filter(Boolean) as HTMLDivElement[];
        const pips = pipRefs.current.filter(Boolean) as HTMLSpanElement[];

        if (isReduced) {
          terms.forEach((t, i) => gsap.set(t, { "--lit": i === 0 ? 1 : 0.36 }));
          panels.forEach((p, i) => gsap.set(p, { autoAlpha: i === 0 ? 1 : 0, y: 0 }));
          pips.forEach((p, i) => gsap.set(p, { scaleX: i === 0 ? 1 : 0.35, opacity: i === 0 ? 1 : 0.25 }));
          return;
        }

        const splits: SplitText[] = [];
        const panelParts = panels.map((panel, i) => {
          const figEl = panel.querySelector(".bd-spot-figure");
          const ruleEl = panel.querySelector(".bd-spot-rule");
          const labelEl = panel.querySelector(".bd-spot-label");
          const textEl = panel.querySelector(".bd-spot-text");
          const split = textEl
            ? SplitText.create(textEl, { type: "lines", mask: "lines", reduceWhiteSpace: false })
            : null;
          if (split) splits.push(split);

          const isFirst = i === 0;
          gsap.set(panel, { autoAlpha: isFirst ? 1 : 0 });
          if (figEl) gsap.set(figEl, { yPercent: isFirst ? 0 : 28, opacity: isFirst ? 1 : 0 });
          if (ruleEl) gsap.set(ruleEl, { scaleX: isFirst ? 1 : 0 });
          if (labelEl) gsap.set(labelEl, { opacity: isFirst ? 1 : 0, y: isFirst ? 0 : 8 });
          if (split) gsap.set(split.lines, { yPercent: isFirst ? 0 : 110 });

          return { panel, figEl, ruleEl, labelEl, lines: split?.lines ?? [] };
        });

        // Beat 1 rests lit cleanly on load ("always there") before scroll locks and advances
        terms.forEach((t, i) => gsap.set(t, { "--lit": i === 0 ? 1 : 0 }));
        pips.forEach((p, i) => gsap.set(p, { scaleX: i === 0 ? 1 : 0.35, opacity: i === 0 ? 1 : 0.25 }));

        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: runway,
            start: "top top",
            end: "bottom bottom",
            scrub: 0.35,
            invalidateOnRefresh: true,
          },
        });

        // Hold Beat 1 briefly when locking in center, then cleanly transition 0 -> 1 -> 2 across 0..1
        const transitions = Math.max(1, beats.length - 1);
        const startHold = 0.14;
        const stepSpan = (0.92 - startHold) / transitions;

        for (let i = 0; i < transitions; i++) {
          const tOut = startHold + i * stepSpan;
          const tIn = tOut + stepSpan * 0.36;

          const curTerm = terms[i];
          const nextTerm = terms[i + 1];
          const curPip = pips[i];
          const nextPip = pips[i + 1];
          const cur = panelParts[i];
          const nxt = panelParts[i + 1];

          // Dim outgoing term + shrink pip + slide/mask out outgoing right panel
          if (curTerm) tl.to(curTerm, { "--lit": 0, duration: stepSpan * 0.28, ease: "power2.inOut" }, tOut);
          if (curPip) tl.to(curPip, { scaleX: 0.35, opacity: 0.25, duration: stepSpan * 0.28 }, tOut);
          if (cur) {
            if (cur.figEl) tl.to(cur.figEl, { yPercent: -24, opacity: 0, duration: stepSpan * 0.28, ease: "power2.in" }, tOut);
            if (cur.ruleEl) tl.to(cur.ruleEl, { scaleX: 0, duration: stepSpan * 0.22, ease: "power2.in" }, tOut);
            if (cur.labelEl) tl.to(cur.labelEl, { opacity: 0, y: -6, duration: stepSpan * 0.22 }, tOut);
            if (cur.lines.length) tl.to(cur.lines, { yPercent: -110, duration: stepSpan * 0.24, ease: "power2.in" }, tOut);
            tl.set(cur.panel, { autoAlpha: 0 }, tIn);
          }

          // Light incoming term + expand pip + rise incoming focal panel cleanly in-place
          if (nextTerm) tl.to(nextTerm, { "--lit": 1, duration: stepSpan * 0.32, ease: "power2.out" }, tIn);
          if (nextPip) tl.to(nextPip, { scaleX: 1, opacity: 1, duration: stepSpan * 0.32 }, tIn);
          if (nxt) {
            tl.set(nxt.panel, { autoAlpha: 1 }, tIn);
            if (nxt.labelEl) tl.to(nxt.labelEl, { opacity: 1, y: 0, duration: stepSpan * 0.28, ease: "power2.out" }, tIn);
            if (nxt.figEl) tl.to(nxt.figEl, { yPercent: 0, opacity: 1, duration: stepSpan * 0.38, ease: "expo.out" }, tIn);
            if (nxt.ruleEl) tl.to(nxt.ruleEl, { scaleX: 1, duration: stepSpan * 0.36, ease: "expo.out" }, tIn + stepSpan * 0.04);
            if (nxt.lines.length) {
              tl.to(nxt.lines, { yPercent: 0, duration: stepSpan * 0.38, stagger: stepSpan * 0.04, ease: "expo.out" }, tIn + stepSpan * 0.05);
            }
          }
        }

        return () => {
          splits.forEach((s) => s.revert());
        };
      }
    );

    const onFonts = () => ScrollTrigger.refresh();
    if (document.fonts?.ready) {
      document.fonts.ready.then(onFonts);
    }

    return () => mm.revert();
  }, [beats]);

  return (
    <div ref={runwayRef} className="relative min-h-[185vh]">
      <div className="sticky top-0 flex min-h-[100svh] items-center py-20">
        <div className="mx-auto grid w-full max-w-7xl items-center gap-12 px-6 sm:px-10 lg:grid-cols-12 lg:gap-16">
          {/* Left Column: Anchor Narrative Statement + Active Progress Pips */}
          <div className="space-y-6 lg:col-span-6">
            <SlicedSectionHeader
              label={sectionLabel}
              theme="light"
              rightSlot={
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  {beats.map((b, idx) => (
                    <span
                      key={b.id}
                      ref={(el) => {
                        pipRefs.current[idx] = el;
                      }}
                      className="block h-[2px] w-6 origin-left rounded-full bg-[#061224]"
                    />
                  ))}
                </div>
              }
            />

            <p className="font-editorial text-[clamp(22px,2.2vw,34px)] leading-[1.3] font-normal tracking-[-0.02em] text-[#061224]/35">
              {sentence.prefix}{" "}
              <span
                ref={(el) => {
                  termRefs.current[0] = el;
                }}
                className="underline decoration-2 underline-offset-[6px]"
                style={{
                  color: "color-mix(in srgb, #061224 calc(var(--lit, 0) * 100%), rgb(6 18 36 / 35%))",
                  textDecorationColor: "color-mix(in srgb, #0284c7 calc(var(--lit, 0) * 100%), rgb(148 163 184 / 35%))",
                }}
              >
                {beats[0].term}
              </span>
              {formatInlineConnector(sentence.between01)}
              <span
                ref={(el) => {
                  termRefs.current[1] = el;
                }}
                className="underline decoration-2 underline-offset-[6px]"
                style={{
                  color: "color-mix(in srgb, #061224 calc(var(--lit, 0) * 100%), rgb(6 18 36 / 35%))",
                  textDecorationColor: "color-mix(in srgb, #0284c7 calc(var(--lit, 0) * 100%), rgb(148 163 184 / 35%))",
                }}
              >
                {beats[1].term}
              </span>
              {formatInlineConnector(sentence.between12)}
              <span
                ref={(el) => {
                  termRefs.current[2] = el;
                }}
                className="underline decoration-2 underline-offset-[6px]"
                style={{
                  color: "color-mix(in srgb, #061224 calc(var(--lit, 0) * 100%), rgb(6 18 36 / 35%))",
                  textDecorationColor: "color-mix(in srgb, #0284c7 calc(var(--lit, 0) * 100%), rgb(148 163 184 / 35%))",
                }}
              >
                {beats[2].term}
              </span>
              {formatInlineConnector(sentence.suffix).trimEnd()}
            </p>
          </div>

          {/* Right Column: Commandingly Focused In-Place Spotlight Stage (Zero Overlapping Watermarks) */}
          <div className="relative min-h-[250px] lg:col-span-6 lg:pl-8">
            {beats.map((b, idx) => (
              <div
                key={b.id}
                ref={(el) => {
                  panelRefs.current[idx] = el;
                }}
                className="flex flex-col justify-center lg:absolute lg:inset-0 lg:pl-8"
              >
                <p className="bd-spot-label font-mono text-[11px] font-semibold tracking-[0.16em] text-sky-700 uppercase">
                  0{idx + 1} · {b.label}
                </p>

                <div className="mt-3 overflow-hidden">
                  <p className="bd-spot-figure fp-heading-font text-[clamp(56px,6.4vw,92px)] leading-[0.96] font-light tracking-[-0.04em] text-[#061224] tabular-nums">
                    {b.figure}
                  </p>
                </div>

                <div className="bd-spot-rule mt-5 h-[1.5px] w-full origin-left bg-gradient-to-r from-sky-600 via-sky-400/60 to-transparent" />

                <p className="bd-spot-text mt-5 max-w-lg text-[17px] leading-[1.5] font-normal text-slate-700 sm:text-[20px]">
                  {b.caption}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
