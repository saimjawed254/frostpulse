"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { SlicedSectionHeader } from "./SlicedSectionHeader";

export interface EntryBeat {
  id: string;
  triggerText: string;
  description: string;
}

interface ScrollEntryStatementProps {
  label: string;
  beats: [EntryBeat, EntryBeat, EntryBeat];
  theme?: "light" | "dark";
}

/**
 * Sticky In-Place Scrollytelling Entry Reveal (Codrops 05 Entry Upgrade):
 * - Locks cleanly in center viewport inside a 185vh runway (start: "top top" -> end: "bottom bottom").
 * - Supports high-contrast #030812 dark theme or pure #ffffff light theme.
 */
export function ScrollEntryStatement({ label, beats, theme = "light" }: ScrollEntryStatementProps) {
  const isDark = theme === "dark";
  const runwayRef = useRef<HTMLDivElement | null>(null);
  const blockRef = useRef<HTMLDivElement | null>(null);
  const statementRef = useRef<HTMLParagraphElement | null>(null);
  const labelRef = useRef<HTMLDivElement | null>(null);
  const triggerRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const cardTitleRefs = useRef<Array<HTMLParagraphElement | null>>([]);
  const cardTextRefs = useRef<Array<HTMLParagraphElement | null>>([]);

  useEffect(() => {
    const runway = runwayRef.current;
    const block = blockRef.current;
    const statement = statementRef.current;
    const topLabel = labelRef.current;
    if (!runway || !block || !statement || !topLabel) return;

    gsap.registerPlugin(ScrollTrigger, SplitText);

    let cancelled = false;
    let mm: gsap.MatchMedia | null = null;

    const init = () => {
      if (cancelled) return;
      mm = gsap.matchMedia();

      mm.add(
        {
          motion: "(prefers-reduced-motion: no-preference)",
          reduced: "(prefers-reduced-motion: reduce)",
        },
        (context) => {
          const isReduced = Boolean(context.conditions?.reduced);
          const cards = cardRefs.current.filter(Boolean) as HTMLDivElement[];
          const triggers = triggerRefs.current.filter(Boolean) as HTMLSpanElement[];
          const titles = cardTitleRefs.current.filter(Boolean) as HTMLParagraphElement[];
          const texts = cardTextRefs.current.filter(Boolean) as HTMLParagraphElement[];

          if (isReduced) {
            gsap.set([statement, topLabel], { opacity: 1, filter: "blur(0px)" });
            gsap.set(cards, { autoAlpha: 0 });
            return;
          }

          const splits: SplitText[] = [];
          const blockWidth = block.offsetWidth || 720;

          const cardData = beats.map((_, i) => {
            const card = cards[i];
            const trig = triggers[i];
            const title = titles[i];
            const text = texts[i];
            if (!card || !trig || !title || !text) return null;

            card.style.maxWidth = `${blockWidth}px`;
            gsap.set(card, { left: 0, autoAlpha: 0 });

            const trigSplit = SplitText.create(trig, { type: "words", aria: "none" });
            const titleSplit = SplitText.create(title, { type: "words" });
            const textSplit = SplitText.create(text, {
              type: "lines",
              mask: "lines",
              reduceWhiteSpace: false,
            });
            splits.push(trigSplit, titleSplit, textSplit);

            const cardHeight = card.offsetHeight || 130;
            const stmtTop = statement.offsetTop || 0;
            const stmtHeight = statement.offsetHeight || 200;
            const centeredTop = Math.max(stmtTop, stmtTop + (stmtHeight - cardHeight) * 0.5);
            gsap.set(card, { top: centeredTop });

            gsap.set(titleSplit.words, { x: 0, y: 0 });
            const count = Math.min(trigSplit.words.length, titleSplit.words.length);
            const deltas = titleSplit.words.slice(0, count).map((w, wi) => {
              const twRect = trigSplit.words[wi].getBoundingClientRect();
              const wRect = w.getBoundingClientRect();
              return {
                x: twRect.left - wRect.left,
                y: twRect.top - wRect.top,
              };
            });

            gsap.set(titleSplit.words, {
              x: (wi) => deltas[wi]?.x ?? 0,
              y: (wi) => deltas[wi]?.y ?? 0,
              opacity: 0.1,
              filter: "blur(7px)",
            });
            gsap.set(textSplit.lines, { yPercent: 115 });

            return {
              card,
              trig,
              titleWords: titleSplit.words,
              lines: textSplit.lines,
              deltas,
            };
          });

          gsap.set([statement, topLabel], { opacity: 1, filter: "blur(0px)" });

          const tl = gsap.timeline({
            scrollTrigger: {
              trigger: runway,
              start: "top top",
              end: "bottom bottom",
              scrub: 0.35,
              invalidateOnRefresh: true,
            },
          });

          // Brief opening hold while whole sentence stays crisp, then step through beats 0 -> 1 -> 2
          const leadIn = 0.08;
          const total = 0.84;
          const slice = total / beats.length;

          cardData.forEach((d, idx) => {
            if (!d) return;
            const start = leadIn + idx * slice;
            const wordStagger = Math.min(0.012, (slice * 0.12) / Math.max(1, d.titleWords.length));
            const exit = start + slice * 0.72;

            // Codrops 05 Entry exact bokeh depth: background fades to 10% + 7px blur so lifted text owns focus cleanly
            tl.to([statement, topLabel], { opacity: 0.1, filter: "blur(7px)", duration: slice * 0.16, ease: "power2.out" }, start)
              .set(d.card, { autoAlpha: 1 }, start)
              .set(d.trig, { opacity: 0 }, start)
              .to(
                d.titleWords,
                {
                  x: 0,
                  y: 0,
                  opacity: 1,
                  filter: "blur(0px)",
                  duration: slice * 0.28,
                  stagger: wordStagger,
                  ease: "expo.out",
                },
                start
              )
              .to(
                d.lines,
                {
                  yPercent: 0,
                  duration: slice * 0.24,
                  stagger: slice * 0.03,
                  ease: "expo.out",
                },
                start + slice * 0.08
              )
              .to(d.lines, { yPercent: 115, duration: slice * 0.16, ease: "power3.inOut" }, exit)
              .to(
                d.titleWords,
                {
                  x: (wi) => d.deltas[wi]?.x ?? 0,
                  y: (wi) => d.deltas[wi]?.y ?? 0,
                  opacity: 0.1,
                  filter: "blur(7px)",
                  duration: slice * 0.18,
                  ease: "power3.inOut",
                },
                exit
              )
              .set(d.trig, { opacity: 1 }, exit + slice * 0.18)
              .set(d.card, { autoAlpha: 0 }, exit + slice * 0.19);
          });

          tl.to([statement, topLabel], { opacity: 1, filter: "blur(0px)", duration: 0.08, ease: "power2.out" }, 0.92);

          ScrollTrigger.refresh();

          return () => {
            splits.forEach((s) => s.revert());
          };
        }
      );
    };

    if (document.fonts?.ready) {
      document.fonts.ready.then(init);
    } else {
      init();
    }

    return () => {
      cancelled = true;
      mm?.revert();
    };
  }, [beats]);

  return (
    <div ref={runwayRef} className="relative min-h-[185vh]">
      <div className="sticky top-0 flex min-h-[100svh] items-center py-20">
        <div className="mx-auto w-full max-w-7xl px-6 sm:px-10">
          <div ref={blockRef} className="relative max-w-4xl">
            <div ref={labelRef} className="mb-6 max-w-xl">
              <SlicedSectionHeader label={label} theme={isDark ? "dark" : "light"} />
            </div>

            <p
              ref={statementRef}
              className={`font-editorial text-[clamp(23px,2.45vw,38px)] leading-[1.24] font-normal tracking-[-0.025em] ${
                isDark ? "text-[#e6ebf2]" : "text-[#061224]"
              }`}
            >
              FrostPulse replaces fragmented helplines with one{" "}
              <span
                ref={(el) => {
                  triggerRefs.current[0] = el;
                }}
                className={`inline-block whitespace-nowrap ${isDark ? "text-sky-300" : "text-sky-700"}`}
              >
                {beats[0].triggerText}
              </span>{" "}
              before cold hits, connects neighbors through{" "}
              <span
                ref={(el) => {
                  triggerRefs.current[1] = el;
                }}
                className={`inline-block whitespace-nowrap ${isDark ? "text-sky-300" : "text-sky-700"}`}
              >
                {beats[1].triggerText}
              </span>{" "}
              within 500 meters, and organizes{" "}
              <span
                ref={(el) => {
                  triggerRefs.current[2] = el;
                }}
                className={`inline-block whitespace-nowrap ${isDark ? "text-sky-300" : "text-sky-700"}`}
              >
                {beats[2].triggerText}
              </span>{" "}
              for night shelters and city coordinators.
            </p>

            {/* Lifted Entry Overlays matching Codrops 05 geometry */}
            {beats.map((b, idx) => (
              <div
                key={b.id}
                ref={(el) => {
                  cardRefs.current[idx] = el;
                }}
                aria-hidden="true"
                className="pointer-events-none invisible absolute top-0 left-0 z-20 w-max max-w-full"
              >
                <p
                  ref={(el) => {
                    cardTitleRefs.current[idx] = el;
                  }}
                  className={`font-editorial mb-3 text-[clamp(23px,2.45vw,38px)] leading-[1.24] font-medium tracking-[-0.025em] ${
                    isDark ? "text-white" : "text-[#061224]"
                  }`}
                >
                  {b.triggerText}
                </p>
                <p
                  ref={(el) => {
                    cardTextRefs.current[idx] = el;
                  }}
                  className={`max-w-xl text-[17px] leading-[1.55] sm:text-[19px] ${
                    isDark ? "text-slate-300" : "text-[#1e293b]"
                  }`}
                >
                  {b.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
