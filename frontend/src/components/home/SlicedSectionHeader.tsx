"use client";

import type { ReactNode } from "react";

interface SlicedSectionHeaderProps {
  /** Formatted as "01 · Section Title" or just "01" */
  label: string;
  theme?: "light" | "dark";
  /** Optional slot aligned cleanly on the right above the horizontal slice rule (e.g. progress pips) */
  rightSlot?: ReactNode;
  className?: string;
}

function splitSectionLabel(label: string): { number: string; title: string } {
  const match = label.match(/^\s*(\d{2})\s*[·/|-]?\s*(.*)$/);
  if (!match) {
    return { number: "00", title: label.trim() };
  }
  return {
    number: match[1],
    title: match[2].trim(),
  };
}

/**
 * Editorial Sliced Numeral Header:
 * Giant display numeral clipped cleanly (~22%) onto a razor-thin architectural hairline rule
 * with a left crosshair axis and clean subtitle tucked underneath.
 */
export function SlicedSectionHeader({
  label,
  theme = "light",
  rightSlot,
  className = "",
}: SlicedSectionHeaderProps) {
  const { number, title } = splitSectionLabel(label);
  const isDark = theme === "dark";

  const numeralTone = isDark ? "text-white" : "text-[#061224]";
  const lineTone = isDark ? "bg-white/25" : "bg-[#061224]/20";
  const dotTone = isDark ? "bg-sky-300" : "bg-sky-600";
  const titleTone = isDark ? "text-white/75" : "text-[#061224]/70";

  return (
    <div className={`relative pl-3.5 sm:pl-4 ${className}`}>
      {/* Left Architectural Crosshair Axis with Top Terminal Dot */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-1 bottom-0.5 left-0 w-px ${lineTone}`}
      >
        <span
          className={`absolute -top-[2px] -left-[1.5px] block h-1 w-1 rounded-full ${dotTone}`}
        />
      </span>

      {/* Sliced Display Numeral Row resting directly on the Horizontal Rule */}
      <div className="relative flex items-end justify-between gap-4">
        <div className="overflow-hidden pt-1 select-none" aria-label={`Section ${number}`}>
          <span
            className={`fp-heading-font block translate-y-[22%] text-[clamp(52px,5.4vw,76px)] leading-[0.82] font-bold tracking-[-0.04em] lining-nums tabular-nums ${numeralTone}`}
          >
            {number}
          </span>
        </div>

        {rightSlot ? <div className="pb-2.5">{rightSlot}</div> : null}

        {/* Horizontal Slice Hairline intersecting Left Vertical Axis */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute right-0 bottom-0 -left-5 h-px ${lineTone}`}
        />
      </div>

      {/* Clean Editorial Subtitle directly below the Slice Line */}
      {title ? (
        <p
          className={`mt-2.5 text-[12px] leading-snug font-medium tracking-[0.06em] uppercase sm:text-[13px] ${titleTone}`}
        >
          {title}
        </p>
      ) : null}
    </div>
  );
}
