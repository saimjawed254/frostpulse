"use client";

import { Minimize2 } from "lucide-react";

interface ZoomableCardProps {
  title: string;
  cornerClass: string; // e.g. "top-3 left-3"
  width?: number;      // full-size logical width in px
  height?: number;     // full-size logical height in px
  miniScale?: number;  // zoomed-out scale in corner
  isExpanded: boolean;
  onExpand: () => void;
  onCollapse: () => void;
  notificationText?: string | null; // animated event drop-in banner
  accentColor?: "amber" | "red" | "slate";
  children: React.ReactNode;
}

export default function ZoomableCard({
  title,
  cornerClass,
  width = 760,
  height = 490,
  miniScale = 0.34,
  isExpanded,
  onExpand,
  onCollapse,
  notificationText,
  accentColor = "amber",
  children,
}: ZoomableCardProps) {
  const miniW = Math.round(width * miniScale);
  const miniH = Math.round(height * miniScale);

  const borderCls =
    accentColor === "red"
      ? "border-red-500/45"
      : accentColor === "slate"
      ? "border-stone-500/40"
      : "border-amber-500/35";

  return (
    <>
      {isExpanded && (
        <div
          onClick={onCollapse}
          className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm transition-opacity"
        />
      )}

      {/* Placeholder slot in corner when collapsed (or hidden behind backdrop when expanded) */}
      <div
        className={`fixed ${cornerClass} ${isExpanded ? "z-50" : "z-20"}`}
        style={
          isExpanded
            ? {
                left: "50%",
                top: "50%",
                right: "auto",
                bottom: "auto",
                width: `${width}px`,
                height: `${height}px`,
                maxWidth: "94vw",
                maxHeight: "88vh",
                transform: "translate(-50%, -50%)",
                transition: "all 280ms cubic-bezier(0.22, 1, 0.36, 1)",
              }
            : {
                width: `${miniW}px`,
                height: `${miniH}px`,
                transition: "all 280ms cubic-bezier(0.22, 1, 0.36, 1)",
              }
        }
      >
        <div
          onClick={!isExpanded ? onExpand : undefined}
          className={`relative overflow-hidden rounded-2xl border ${borderCls} bg-[#0b0a0c]/88 shadow-2xl backdrop-blur-xl ${
            !isExpanded ? "cursor-pointer hover:border-amber-400/75" : ""
          }`}
          style={{
            width: `${width}px`,
            height: `${height}px`,
            transform: isExpanded ? "scale(1)" : `scale(${miniScale})`,
            transformOrigin: "top left",
            transition: "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        >
          {/* Notification drop-in inside the card (visible in both zoomed-out & zoomed-in states) */}
          {notificationText && (
            <div className="animate-bounce pointer-events-none absolute left-1/2 top-2 z-30 -translate-x-1/2 rounded-full border border-red-400 bg-red-600/95 px-4 py-1 font-mono text-xs font-bold text-white shadow-lg">
              {notificationText}
            </div>
          )}

          {/* Header Bar */}
          <div className="flex items-center justify-between border-b border-stone-800/90 bg-black/45 px-5 py-3">
            <div className="flex items-center gap-2.5">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  accentColor === "red" ? "bg-red-500" : "bg-amber-400"
                }`}
              />
              <span className="font-mono text-sm font-bold tracking-wider text-stone-100">
                {title}
              </span>
            </div>
            {isExpanded ? (
              <button
                type="button"
                onClick={onCollapse}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-3 py-1 font-mono text-xs text-stone-200 hover:border-amber-400"
              >
                <Minimize2 className="h-3.5 w-3.5" /> Minimize
              </button>
            ) : (
              <span className="font-mono text-xs text-amber-300">CLICK TO ZOOM</span>
            )}
          </div>

          {/* Identical Internal Content — never changes structure, only scales */}
          <div
            className={`h-[calc(100%-52px)] w-full overflow-y-auto p-5 ${
              !isExpanded ? "pointer-events-none select-none" : "fp-scroll"
            }`}
          >
            {children}
          </div>
        </div>
      </div>
    </>
  );
}
