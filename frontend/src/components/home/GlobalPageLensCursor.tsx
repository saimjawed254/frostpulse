"use client";

import { useEffect, useRef, useState } from "react";

const BASE_SIZE = 192; // Generous transparent outer padding prevents any Chromium backdrop edge clipping
const POINTER_EASE = 0.14;

/**
 * Generates a 256x256 organic asymmetric kinetic lens map:
 * - Red (X) & Green (Y) encode radial refraction peaking inside the irregular multi-lobed core
 *   and tapering smoothly to neutral (128, 128) well before the outer margin.
 * - Blue stores the organic feathered alpha mask (255 in core -> smooth 0 before r = 0.86),
 *   so SVG <feComposite operator="in"> erases 100% of the rectangular DOM perimeter cleanly.
 */
function buildKineticDistortionMapUrl(size = 256): string {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  if (!ctx) return "";

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const half = size / 2;

  for (let py = 0; py < size; py++) {
    const dy = (py + 0.5 - half) / half;
    for (let px = 0; px < size; px++) {
      const dx = (px + 0.5 - half) / half;
      const theta = Math.atan2(dy, dx);

      // Irregular multi-harmonic organic boundary so shape reads as fluid turbulence, not circle/square
      const lobeFactor =
        1 +
        0.15 * Math.sin(theta * 3.0 + 0.4) +
        0.10 * Math.cos(theta * 5.0 - 0.9) +
        0.07 * Math.sin(theta * 2.0 + 1.7);

      const rawR = Math.hypot(dx, dy);
      const r = rawR * lobeFactor;
      const idx = (py * size + px) * 4;

      if (rawR < 1e-4) {
        data[idx] = 128;
        data[idx + 1] = 128;
        data[idx + 2] = 255; // Solid core center
        data[idx + 3] = 255;
        continue;
      }

      // Hard outer safety cutoff well inside DOM bounds so edge clamps are strictly alpha = 0
      if (r >= 0.74 || rawR >= 0.92) {
        data[idx] = 128;
        data[idx + 1] = 128;
        data[idx + 2] = 0; // Mask alpha = 0
        data[idx + 3] = 255;
        continue;
      }

      const normR = Math.min(1, r / 0.74);
      const maskSmooth = Math.pow(Math.max(0, 1 - normR * normR), 1.6);
      const edgeFade = Math.min(1, Math.max(0, (0.92 - rawR) / 0.14));
      const finalMask = maskSmooth * edgeFade;
      const env = Math.pow(1 - normR, 1.75);
      const bend = Math.sin(normR * Math.PI) * env * 0.5;

      const vx = -(dx / rawR) * bend;
      const vy = -(dy / rawR) * bend;

      data[idx] = Math.max(0, Math.min(255, Math.round(127.5 + vx * 255)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(127.5 + vy * 255)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(finalMask * 255)));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}

/**
 * Full-page Organic Kinetic Lens Distortion Cursor:
 * - Zero visible square edges, shadows, particles, or smoke dye.
 * - Distorts & chromatically splits real live HTML text, photos, Hero WebGL threads, and Curtain slits
 *   inside a morphing organic kinetic blob that stretches and rotates with cursor velocity.
 */
export function GlobalPageLensCursor() {
  const lensRef = useRef<HTMLDivElement | null>(null);
  const feImgRef = useRef<SVGFEImageElement | null>(null);
  const rDispRef = useRef<SVGFEDisplacementMapElement | null>(null);
  const gDispRef = useRef<SVGFEDisplacementMapElement | null>(null);
  const bDispRef = useRef<SVGFEDisplacementMapElement | null>(null);
  const softMaskRef = useRef<SVGFEColorMatrixElement | null>(null);
  const [mapUrl, setMapUrl] = useState("");
  const [useSvgBackdrop, setUseSvgBackdrop] = useState(false);

  useEffect(() => {
    const isFine = window.matchMedia("(pointer: fine)").matches;
    const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!isFine || isReduced) return;

    const ua = navigator.userAgent;
    const isChromium = /Chrome|Chromium|Edg/i.test(ua) && !/OPR/i.test(ua);
    setUseSvgBackdrop(isChromium);
    setMapUrl(buildKineticDistortionMapUrl(256));

    const lens = lensRef.current;
    if (!lens) return;

    const target = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 };
    const curr = { x: target.x, y: target.y, vx: 0, vy: 0, angle: 0, stretch: 1, scale: 1 };

    let insideWindow = false;
    let lastMoveTime = 0;
    let lastClientX = -9999;
    let lastClientY = -9999;
    let opacity = 0;
    let lastQuantOpacity = -1;
    let hoverInteractive = false;
    let lastTarget: EventTarget | null = null;
    let rafId: number | null = null;

    const wakeLoop = () => {
      if (rafId === null) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const movedDist = Math.hypot(e.clientX - lastClientX, e.clientY - lastClientY);
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      target.x = e.clientX;
      target.y = e.clientY;

      if (!insideWindow) {
        curr.x = target.x;
        curr.y = target.y;
        insideWindow = true;
      }

      // Only wake lens on real pointer coordinate movement (ignore zero-delta browser synthetic moves)
      if (movedDist >= 0.75) {
        lastMoveTime = performance.now();
        wakeLoop();
      }
      if (e.target !== lastTarget) {
        lastTarget = e.target;
        const el = e.target as HTMLElement | null;
        hoverInteractive = Boolean(el?.closest("a, button, input, select, textarea, [role='button']"));
      }
    };

    const onPointerLeave = () => {
      insideWindow = false;
      lastMoveTime = 0;
      lastTarget = null;
    };

    const tick = () => {
      rafId = null;
      const now = performance.now();
      const prevX = curr.x;
      const prevY = curr.y;
      curr.x += (target.x - curr.x) * POINTER_EASE;
      curr.y += (target.y - curr.y) * POINTER_EASE;

      const dx = curr.x - prevX;
      const dy = curr.y - prevY;
      curr.vx += (dx - curr.vx) * 0.25;
      curr.vy += (dy - curr.vy) * 0.25;

      const speed = Math.hypot(curr.vx, curr.vy);
      const isActivelyMoving = insideWindow && (now - lastMoveTime < 75 || speed > 0.65);

      // Movement-aware strength: ramps smoothly while moving and quickly collapses to true 0 at rest
      const targetOpacity = isActivelyMoving ? Math.min(1, 0.35 + speed * 0.14) : 0;
      opacity += (targetOpacity - opacity) * (isActivelyMoving ? 0.24 : 0.26);
      if (!isActivelyMoving && opacity <= 0.015) {
        opacity = 0;
      }

      if (speed > 0.35) {
        const nextAngle = Math.atan2(curr.vy, curr.vx);
        let diff = nextAngle - curr.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        curr.angle += diff * 0.22;
      }

      const targetStretch = 1 + Math.min(speed * 0.055, 0.9);
      curr.stretch += (targetStretch - curr.stretch) * 0.16;
      const targetScale = hoverInteractive ? 0.78 : 0.85 + Math.min(speed * 0.024, 0.45);
      curr.scale += (targetScale - curr.scale) * 0.14;

      const sx = curr.stretch * curr.scale;
      const sy = (1 / Math.sqrt(curr.stretch)) * curr.scale;
      const half = BASE_SIZE * 0.5;

      // Only mutate SVG filter attributes when quantized opacity changes (avoids Chromium filter reparses at rest)
      const quantOpacity = Math.round(opacity * 50);
      if (quantOpacity !== lastQuantOpacity) {
        lastQuantOpacity = quantOpacity;
        rDispRef.current?.setAttribute("scale", (38 * opacity).toFixed(2));
        gDispRef.current?.setAttribute("scale", (18 * opacity).toFixed(2));
        bDispRef.current?.setAttribute("scale", (-2 * opacity).toFixed(2));
        softMaskRef.current?.setAttribute(
          "values",
          `0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 ${opacity.toFixed(3)} 0 0`
        );
      }

      if (opacity > 0.015) {
        lens.style.visibility = "visible";
        lens.style.opacity = opacity.toFixed(3);
        lens.style.transform = `translate3d(${(curr.x - half).toFixed(1)}px, ${(curr.y - half).toFixed(
          1
        )}px, 0) rotate(${curr.angle.toFixed(4)}rad) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
        rafId = requestAnimationFrame(tick);
      } else {
        lens.style.opacity = "0";
        lens.style.visibility = "hidden";
        // Pause loop cleanly at rest until next pointer movement
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.documentElement.addEventListener("mouseleave", onPointerLeave);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener("mouseleave", onPointerLeave);
    };
  }, []);

  return (
    <>
      {mapUrl && (
        <svg className="pointer-events-none fixed h-0 w-0" aria-hidden="true">
          <defs>
            <filter
              id="fp-page-lens"
              x="0%"
              y="0%"
              width="100%"
              height="100%"
              filterUnits="objectBoundingBox"
              primitiveUnits="userSpaceOnUse"
              colorInterpolationFilters="sRGB"
            >
              <feImage
                ref={feImgRef}
                href={mapUrl}
                x="0"
                y="0"
                width={BASE_SIZE}
                height={BASE_SIZE}
                preserveAspectRatio="none"
                result="dispMap"
              />
              {/* Chromatic RGB displacement */}
              <feColorMatrix
                in="SourceGraphic"
                type="matrix"
                values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
                result="rChan"
              />
              <feDisplacementMap
                ref={rDispRef}
                in="rChan"
                in2="dispMap"
                scale="0"
                xChannelSelector="R"
                yChannelSelector="G"
                result="rDisp"
              />
              <feColorMatrix
                in="SourceGraphic"
                type="matrix"
                values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
                result="gChan"
              />
              <feDisplacementMap
                ref={gDispRef}
                in="gChan"
                in2="dispMap"
                scale="0"
                xChannelSelector="R"
                yChannelSelector="G"
                result="gDisp"
              />
              <feColorMatrix
                in="SourceGraphic"
                type="matrix"
                values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
                result="bChan"
              />
              <feDisplacementMap
                ref={bDispRef}
                in="bChan"
                in2="dispMap"
                scale="0"
                xChannelSelector="R"
                yChannelSelector="G"
                result="bDisp"
              />
              <feComposite in="rDisp" in2="gDisp" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="rg" />
              <feComposite in="rg" in2="bDisp" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="rgbFull" />

              {/* Amplify bright prism colors cleanly without changing neutral white or darkening text */}
              <feColorMatrix in="rgbFull" type="saturate" values="2.1" result="rgbVivid" />

              {/* Extract organic asymmetric feathered mask from Blue channel and clip out 100% of DOM square perimeter */}
              <feColorMatrix
                ref={softMaskRef}
                in="dispMap"
                type="matrix"
                values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0 0"
                result="softMask"
              />
              <feComposite in="rgbVivid" in2="softMask" operator="in" />
            </filter>
          </defs>
        </svg>
      )}

      <div
        ref={lensRef}
        aria-hidden="true"
        className="invisible pointer-events-none fixed top-0 left-0 z-40 h-[192px] w-[192px] opacity-0 will-change-transform"
        style={{
          backdropFilter:
            useSvgBackdrop && mapUrl ? "url(#fp-page-lens)" : "saturate(1.22)",
          WebkitBackdropFilter:
            useSvgBackdrop && mapUrl ? "url(#fp-page-lens)" : "saturate(1.22)",
        }}
      />
    </>
  );
}
