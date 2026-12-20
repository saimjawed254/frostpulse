"use client";

import { useEffect, useId, useRef, useState } from "react";
import gsap from "gsap";
import { AlertOctagon, ChevronRight } from "lucide-react";

interface SlideToSosProps {
  label?: string;
  activeSosStatus?: string | null;
  disabled?: boolean;
  onTrigger: () => void;
}

const THUMB_SIZE = 48;
const TRACK_PADDING = 5;
const TRIGGER_THRESHOLD = 0.84;

/**
 * iPhone "Slide to Power Off" style SOS trigger:
 * - Viscous damping near the start/end + elastic spring snapback prevents pocket mis-triggers.
 * - Crosses 84% drag travel to lock cleanly and dispatch immediate 500m emergency SOS.
 */
export function SlideToSos({
  label = "slide for emergency sos",
  activeSosStatus,
  disabled = false,
  onTrigger,
}: SlideToSosProps) {
  const confirmRef = useRef<HTMLDialogElement>(null);
  const dialogId = useId();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLDivElement | null>(null);

  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const maxTravelRef = useRef(220);
  const progressRef = useRef(0);
  const [triggered, setTriggered] = useState(false);

  useEffect(() => {
    if (!activeSosStatus) {
      setTriggered(false);
      progressRef.current = 0;
      if (thumbRef.current && fillRef.current && textRef.current) {
        gsap.set(thumbRef.current, { x: 0, scale: 1 });
        gsap.set(fillRef.current, { scaleX: 0 });
        gsap.set(textRef.current, { opacity: 1 });
      }
    }
  }, [activeSosStatus, disabled]);

  const measureMaxTravel = () => {
    const w = trackRef.current?.clientWidth ?? 300;
    maxTravelRef.current = Math.max(120, w - THUMB_SIZE - TRACK_PADDING * 2);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (triggered || disabled || activeSosStatus) return;
    measureMaxTravel();
    draggingRef.current = true;
    startXRef.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
    gsap.killTweensOf([thumbRef.current, fillRef.current, textRef.current]);
    if (thumbRef.current) {
      gsap.to(thumbRef.current, { scale: 0.96, duration: 0.14, ease: "power2.out" });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || triggered || disabled) return;
    const rawDelta = Math.max(0, e.clientX - startXRef.current);
    const maxT = maxTravelRef.current;

    // Slight heavy damped feel matching physical slide resistance
    const rawRatio = rawDelta / maxT;
    const weightedRatio =
      rawRatio <= 1 ? Math.pow(rawRatio, 1.06) : 1 + Math.tanh((rawRatio - 1) * 2) * 0.03;
    const clampedX = Math.min(maxT + 4, Math.max(0, weightedRatio * maxT));
    const pct = Math.min(1, clampedX / maxT);
    progressRef.current = pct;

    if (thumbRef.current) gsap.set(thumbRef.current, { x: clampedX });
    if (fillRef.current) gsap.set(fillRef.current, { scaleX: pct });
    if (textRef.current) gsap.set(textRef.current, { opacity: Math.max(0.08, 1 - pct * 1.45) });
  };

  const finishDrag = (cancelled = false) => {
    if (!draggingRef.current || triggered || disabled) return;
    draggingRef.current = false;
    const maxT = maxTravelRef.current;
    const pct = progressRef.current;

    if (!cancelled && pct >= TRIGGER_THRESHOLD) {
      setTriggered(true);
      if (thumbRef.current) {
        gsap.to(thumbRef.current, {
          x: maxT,
          scale: 1,
          duration: 0.24,
          ease: "power3.out",
        });
      }
      if (fillRef.current) {
        gsap.to(fillRef.current, { scaleX: 1, duration: 0.24, ease: "power3.out" });
      }
      if (textRef.current) {
        gsap.to(textRef.current, { opacity: 0, duration: 0.16 });
      }
      onTrigger();
    } else {
      progressRef.current = 0;
      if (thumbRef.current) {
        gsap.to(thumbRef.current, {
          x: 0,
          scale: 1,
          duration: 0.56,
          ease: "elastic.out(1, 0.58)",
        });
      }
      if (fillRef.current) {
        gsap.to(fillRef.current, {
          scaleX: 0,
          duration: 0.42,
          ease: "power3.out",
        });
      }
      if (textRef.current) {
        gsap.to(textRef.current, { opacity: 1, duration: 0.28, ease: "power2.out" });
      }
    }
  };

  return (
    <div>
      <div
        ref={trackRef}
        role="slider"
        aria-label="Slide to trigger Emergency SOS"
        aria-disabled={disabled || Boolean(activeSosStatus)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progressRef.current * 100)}
        className="fp-glass-dock relative flex h-[58px] w-full touch-none items-center overflow-hidden rounded-full p-[5px] shadow-[0_14px_34px_rgba(2,8,18,0.55)]"
      >
        {/* Progressive Crimson Heat Tension Fill rising cleanly as thumb drags */}
        <div
          ref={fillRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 origin-left scale-x-0 rounded-full bg-gradient-to-r from-red-900/55 via-red-600/65 to-red-500/80"
        />

        {/* Classic iOS Shimmer Prompt Cue */}
        <div
          ref={textRef}
          className="pointer-events-none absolute inset-0 flex items-center justify-center pl-9 text-[13px] font-normal tracking-wide select-none"
        >
          <span className="fp-sos-shimmer inline-flex items-center gap-1">
            {disabled ? "Sending SOS…" : triggered ? "SOS Dispatched" : label}
            {!triggered && <ChevronRight className="h-3.5 w-3.5 opacity-60" />}
          </span>
        </div>

        {/* Heavy Draggable Handle */}
        <div
          ref={thumbRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={() => finishDrag(false)}
          onPointerCancel={() => finishDrag(true)}
          className="relative z-10 flex h-12 w-12 shrink-0 cursor-grab items-center justify-center rounded-full bg-gradient-to-br from-red-500 via-red-600 to-rose-800 text-white shadow-[0_6px_20px_rgba(239,68,68,0.55)] active:cursor-grabbing"
        >
          <AlertOctagon className="h-5 w-5" />
        </div>
      </div>
      <div className="mt-1 flex justify-center">
        <button type="button" aria-haspopup="dialog" disabled={disabled || triggered || Boolean(activeSosStatus)}
          onClick={() => confirmRef.current?.showModal()}
          className="rounded-full bg-slate-950/90 px-3 py-1.5 text-xs font-medium text-white underline decoration-slate-400 underline-offset-2 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200 disabled:opacity-50">
          Send SOS without sliding
        </button>
      </div>
      <dialog ref={confirmRef} aria-labelledby={dialogId} aria-describedby={dialogId + "-description"}
        className="m-auto w-[calc(100%-2rem)] max-w-[22rem] rounded-2xl border border-slate-600 bg-[#101d2e] p-5 text-white shadow-2xl backdrop:bg-slate-950/80">
        <h2 id={dialogId} className="text-base font-semibold">Send emergency SOS?</h2>
        <p id={dialogId + "-description"} className="mt-1 text-sm text-slate-200">
          This sends your location with an SOS alert to nearby responders.
        </p>
        <form method="dialog" className="mt-4 flex flex-wrap justify-end gap-2">
          <button autoFocus className="min-h-11 rounded-lg border border-slate-500 px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200">
            Cancel
          </button>
          <button type="button" className="min-h-11 rounded-lg bg-red-700 px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200"
            onClick={() => {
              confirmRef.current?.close();
              if (!disabled && !activeSosStatus) onTrigger();
            }}>
            Confirm SOS
          </button>
        </form>
      </dialog>
    </div>
  );
}
