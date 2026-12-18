"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";

interface InkSeamBridgeProps {
  /** CSS hex matching the section directly ABOVE this seam */
  topColor: string;
  /** CSS hex matching the section directly BELOW this seam */
  bottomColor: string;
  /** Optional CSS selector for an upper <canvas> so Hero threads carry straight into the ink bleed */
  topSourceSelector?: string;
  /** Hex color pooled along the feathered watercolor frontier rim */
  rimColor?: string;
  /** Intensity of rim darkening/tinting along the ragged capillary frontier (0..1) */
  rimStrength?: number;
  /** Pixels extending up into the upper section */
  above?: number;
  /** Pixels extending down into the lower section */
  below?: number;
  /** Unique noise spatial offset so every seam boundary draws its own distinct ink pattern */
  seedOffset?: number;
}

const VERTEX_SHADER = `#version 300 es
in vec2 aPos;
uniform vec2 uSize;
out vec2 vPx;
void main() {
  vec2 p = aPos * 0.5 + 0.5;
  vPx = vec2(p.x, 1.0 - p.y) * uSize;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

// Codrops SeamTransitions — Transition 01 (Ink Bleed) without horizontal shelf artifacts
const FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec2 uSize;
uniform float uEdge;
uniform float uTravel;
uniform float uProgress;
uniform float uVelocity;
uniform float uSeed;
uniform vec3 uTopColor;
uniform vec3 uBottomColor;
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform float uUseTex;
uniform sampler2D uTopTex;

in vec2 vPx;
out vec4 outColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v / 0.97;
}

vec3 sampleTop(vec2 px, float d) {
  if (uUseTex < 0.5) return uTopColor;
  float x = clamp(px.x / max(uSize.x, 1.0), 0.002, 0.998);
  // Mirror just above the Hero bottom edge downward cleanly into the ink bleed
  float mirrorY = clamp(0.996 - max(d, 0.0) / max(uSize.y * 2.2, 1.0), 0.72, 0.997);
  return texture(uTopTex, vec2(x, mirrorY)).rgb;
}

void main() {
  if (uProgress <= 0.001) {
    outColor = vec4(0.0);
    return;
  }

  vec2 px = vPx;
  float d = px.y - uEdge;
  float down = max(uSize.y - uEdge - 10.0, 1.0);
  float up = max(uEdge - 8.0, 1.0);

  vec2 q = (px + vec2(uSeed * 190.0, uSeed * 70.0) + uTravel * vec2(0.08, 0.47)) / 300.0;
  vec2 w = vec2(fbm(q), fbm(q + vec2(5.2, 1.3)));
  float lobes = fbm(q * 1.2 + 2.2 * w);
  float fray = fbm((px + vec2(uSeed * 43.0, 0.0)) / 24.0 + 3.0 * w);
  float runs = pow(fbm(vec2((px.x + uSeed * 110.0) / 26.0, (px.y - uTravel * 0.16) / 140.0)), 3.0);
  float g = (lobes - 0.42) * 2.8 + (fray - 0.5) * 0.35 + runs * 0.9;

  float spread = smoothstep(0.0, 0.35, uProgress) + min(abs(uVelocity) / 3000.0, 0.35);
  float reach = g > 0.0
    ? down * tanh(g * spread * 0.85)
    : -up * tanh(-g * spread * 0.48);

  float s = d - reach;
  float soft = max((1.0 + min(abs(uVelocity) * 0.004, 8.0)) * smoothstep(0.0, 0.03, uProgress), 0.001);
  float h = 1.0 - smoothstep(-soft, soft, s);

  // Continuous watercolor rim centered along the organic s == 0 curve (NO step(0, d) horizontal cut)
  float rim = smoothstep(-14.0, -1.0, s) * (1.0 - smoothstep(-1.0, 2.5, s)) * smoothstep(0.0, 0.05, uProgress);

  vec3 topCol = sampleTop(px, d);
  vec3 seamCol = mix(uBottomColor, topCol, h);
  seamCol = mix(seamCol, uRimColor, clamp(rim * uRimStrength, 0.0, 1.0));

  if (uUseTex < 0.5) {
    // Solid sections above & below match edge pixels 100%, so alpha=1 across the strip leaves ZERO horizontal shelf line
    outColor = vec4(seamCol, 1.0);
    return;
  }

  // Texture-backed Hero seam: transparent above uEdge where Hero threads remain untouched, seamless below uEdge
  float page = step(px.y, uEdge);
  float a = max(abs(h - page), rim * (1.0 - page) * 0.85);
  if (abs(d) < 1.0) {
    a = 1.0 - h * page;
  }
  outColor = vec4(seamCol * a, a);
}`;

function parseHexToVec3(hex: string): [number, number, number] {
  const clean = hex.trim().replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return [1, 1, 1];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

/**
 * Persistent WebGL 2 Scroll Seam Transition (Codrops SeamTransitions Demo 01: Ink Bleed).
 * Keeps its context persistent across forward/reverse scroll, avoids horizontal rim clipping lines,
 * and can sample a live upper WebGL <canvas> so Hero light threads spill naturally into white sections.
 */
export function InkSeamBridge({
  topColor,
  bottomColor,
  topSourceSelector,
  rimColor = "#1a4b8c",
  rimStrength = 0.55,
  above = 42,
  below = 96,
  seedOffset = 0,
}: InkSeamBridgeProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const gl = canvas.getContext("webgl2", {
      premultipliedAlpha: true,
      alpha: true,
      antialias: false,
    });
    if (!gl) return;

    const compileShader = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };

    const vs = compileShader(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return;
    }

    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, "aPos");
    if (aPos >= 0) {
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    }

    let topTex: WebGLTexture | null = null;
    if (topSourceSelector) {
      topTex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, topTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    gl.useProgram(program);
    gl.disable(gl.DEPTH_TEST);

    const loc = {
      uSize: gl.getUniformLocation(program, "uSize"),
      uEdge: gl.getUniformLocation(program, "uEdge"),
      uTravel: gl.getUniformLocation(program, "uTravel"),
      uProgress: gl.getUniformLocation(program, "uProgress"),
      uVelocity: gl.getUniformLocation(program, "uVelocity"),
      uSeed: gl.getUniformLocation(program, "uSeed"),
      uTopColor: gl.getUniformLocation(program, "uTopColor"),
      uBottomColor: gl.getUniformLocation(program, "uBottomColor"),
      uRimColor: gl.getUniformLocation(program, "uRimColor"),
      uRimStrength: gl.getUniformLocation(program, "uRimStrength"),
      uUseTex: gl.getUniformLocation(program, "uUseTex"),
      uTopTex: gl.getUniformLocation(program, "uTopTex"),
    };

    const topVec = parseHexToVec3(topColor);
    const bottomVec = parseHexToVec3(bottomColor);
    const rimVec = parseHexToVec3(rimColor);

    let size: [number, number] = [0, 0];
    const resize = () => {
      const width = host.clientWidth || window.innerWidth;
      const height = above + below;
      const dpr = Math.min(1.25, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      size = [width, height];
    };
    resize();

    let travel = 0;
    let progress = 0;
    let velocity = 0;
    let lastScrollY = window.scrollY;
    let lastTime = gsap.ticker.time;
    let lastRenderedTravel = NaN;
    let lastRenderedVelocity = NaN;
    let lastTexUpload = 0;
    let nearViewport = true;
    let srcCanvasCache: HTMLCanvasElement | null = null;

    const renderFrame = (timeSec: number) => {
      if (gl.isContextLost()) return;
      let hasLiveTex = Boolean(srcCanvasCache);
      if (topSourceSelector && topTex) {
        if (!srcCanvasCache || !srcCanvasCache.isConnected) {
          srcCanvasCache = document.querySelector<HTMLCanvasElement>(topSourceSelector);
        }
        const nowMs = timeSec * 1000;
        if (srcCanvasCache && srcCanvasCache.width > 0 && srcCanvasCache.height > 0) {
          hasLiveTex = true;
          if (nowMs - lastTexUpload >= 32) {
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, topTex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvasCache);
            lastTexUpload = nowMs;
          }
        }
      }

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      if (loc.uSize) gl.uniform2fv(loc.uSize, size);
      if (loc.uEdge) gl.uniform1f(loc.uEdge, above);
      if (loc.uTravel) gl.uniform1f(loc.uTravel, travel);
      if (loc.uProgress) gl.uniform1f(loc.uProgress, progress);
      if (loc.uVelocity) gl.uniform1f(loc.uVelocity, velocity);
      if (loc.uSeed) gl.uniform1f(loc.uSeed, seedOffset);
      if (loc.uTopColor) gl.uniform3fv(loc.uTopColor, topVec);
      if (loc.uBottomColor) gl.uniform3fv(loc.uBottomColor, bottomVec);
      if (loc.uRimColor) gl.uniform3fv(loc.uRimColor, rimVec);
      if (loc.uRimStrength) gl.uniform1f(loc.uRimStrength, rimStrength);
      if (loc.uUseTex) gl.uniform1f(loc.uUseTex, hasLiveTex ? 1 : 0);
      if (loc.uTopTex) gl.uniform1i(loc.uTopTex, 0);

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const onTick = (time: number) => {
      // Skip layout reads & WebGL passes completely when seam is far offscreen
      if (!nearViewport && !Number.isNaN(lastRenderedTravel)) {
        lastScrollY = window.scrollY;
        lastTime = time;
        return;
      }

      const dt = Math.max(time - lastTime, 1 / 120);
      const scrollY = window.scrollY;
      const instantSpeed = (scrollY - lastScrollY) / dt;
      lastScrollY = scrollY;
      lastTime = time;

      velocity += (instantSpeed - velocity) * 0.3;
      if (Math.abs(velocity) < 2) velocity = 0;

      const rect = host.getBoundingClientRect();
      const vh = window.innerHeight || 1;
      travel = vh - rect.top;
      progress = Math.max(0, Math.min(1, travel / vh));

      const inView = rect.top - above < vh && rect.top + below > 0;
      if (!inView && !Number.isNaN(lastRenderedTravel)) return;
      // Keep animated Hero canvas texture fresh (throttled ~30fps) whenever Seam 01 is visible
      const liveTexRefresh =
        Boolean(topSourceSelector) && inView && progress > 0.001 && time * 1000 - lastTexUpload >= 32;
      if (!liveTexRefresh && travel === lastRenderedTravel && velocity === lastRenderedVelocity) return;

      lastRenderedTravel = travel;
      lastRenderedVelocity = velocity;
      renderFrame(time);
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        nearViewport = entry.isIntersecting;
        if (nearViewport) {
          lastRenderedTravel = NaN;
          onTick(gsap.ticker.time);
        }
      },
      { rootMargin: "240px 0px" }
    );
    io.observe(host);

    const onResize = () => {
      resize();
      lastRenderedTravel = NaN;
      onTick(gsap.ticker.time);
    };

    const ro = new ResizeObserver(onResize);
    ro.observe(host);
    window.addEventListener("resize", onResize, { passive: true });
    gsap.ticker.add(onTick);
    onTick(gsap.ticker.time);

    return () => {
      gsap.ticker.remove(onTick);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("resize", onResize);
      if (topTex) gl.deleteTexture(topTex);
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
      gl.deleteProgram(program);
    };
  }, [above, below, bottomColor, rimColor, rimStrength, seedOffset, topColor, topSourceSelector]);

  return (
    <div ref={hostRef} className="pointer-events-none relative z-30 h-0 w-full select-none" aria-hidden="true">
      <div
        className="pointer-events-none absolute right-0 left-0 overflow-hidden"
        style={{
          top: `-${above}px`,
          height: `${above + below}px`,
        }}
      >
        <canvas ref={canvasRef} className="block h-full w-full" />
      </div>
    </div>
  );
}
