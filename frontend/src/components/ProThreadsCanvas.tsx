"use client";

import { useEffect, useRef, useState } from "react";

// XDR Blue palette (kubai087/pro-threads palettes.js)
const XDR_BLUE = {
  shadow: "#1a1d24",
  steel: "#475e7a",
  silver: "#a3b8d1",
  highlight: "#e6ebf2",
  glow: "#ffad66",
  background: "#000000",
  fibreCool: "#38a3eb",
  warmLight: "#fff2ad",
  warmMid: "#f5ba29",
  warmDeep: "#db3317",
};

// Perspective scene configuration (kubai087/pro-threads hero.js)
const PERSPECTIVE_SCENE = {
  eye: [0, 1.25, 3.1] as [number, number, number],
  target: [0, 1.25, 0] as [number, number, number],
  fov: 100,
  light: [-0.35, 0.6, 0.9] as [number, number, number],
  sheen: 0.18,
  fall: [1, 4.4, 0.28] as [number, number, number],
  pool: [6.38, 0.22, 0.42, 4.5] as [number, number, number, number],
  fog: [7, 16] as [number, number],
  grade: [1.2, 1.4] as [number, number],
  threads: 4,
  glow: 1.35,
  gain: 1,
};

const DEFAULTS = {
  speed: 1,
  zoom: 1,
  threads: 1,
  sheen: 0.8,
  gain: 1.4,
  warm: 0.7,
  sparkle: 1,
  glow: 0.7,
  threshold: 0.62,
  contrast: 1,
  saturation: 1,
  parallax: true,
  fps: 60,
};

type Vec3 = [number, number, number];

const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale3 = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot3 = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm3 = (a: Vec3): Vec3 => scale3(a, 1 / (Math.hypot(...a) || 1));

function buildPerspectiveMesh() {
  const height = 6.5;
  const r = 0.55;
  const run = 6.5;
  const pts: Vec3[] = [];
  for (let i = 0; i <= 260; i++) pts.push([0, height - (height - r) * (i / 260), 0]);
  for (let i = 1; i <= 90; i++) {
    const a = (Math.PI / 2) * (i / 90);
    pts.push([0, r - r * Math.sin(a), r - r * Math.cos(a)]);
  }
  for (let i = 1; i <= 260; i++) {
    const z = run * (i / 260);
    pts.push([0, 0, r + z]);
  }

  const n = pts.length;
  const w = 4.4;
  const axis: Vec3 = [1, 0, 0];
  const at = (i: number) => pts[Math.max(0, Math.min(n - 1, i))];
  const T = pts.map((_, i) => norm3(sub3(at(i + 1), at(i - 1))));
  const B = T.map((t) => norm3(sub3(axis, scale3(t, dot3(t, axis)))));

  const S: Vec3[][] = [];
  for (let i = 0; i < n; i++) {
    const row: Vec3[] = [];
    for (let j = 0; j < 7; j++) {
      row.push(add3(pts[i], scale3(B[i], w * (-1 + (2 * j) / 6))));
    }
    S.push(row);
  }

  const nu = S.length;
  const nv = S[0].length;
  const mid = Math.floor(nv / 2);
  const us = [0];
  for (let i = 1; i < nu; i++) {
    us.push(us[i - 1] + Math.hypot(...sub3(S[i][mid], S[i - 1][mid])));
  }

  const data = new Float32Array(nu * nv * 11);
  let k = 0;
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const p = S[i][j];
      const t = norm3(sub3(S[Math.min(nu - 1, i + 1)][j], S[Math.max(0, i - 1)][j]));
      const across = norm3(sub3(S[i][Math.min(nv - 1, j + 1)], S[i][Math.max(0, j - 1)]));
      const normal = norm3(cross3(t, across));
      data.set([...p, us[i], -1 + 2 * (j / (nv - 1)), ...normal, ...t], k);
      k += 11;
    }
  }

  const index: number[] = [];
  for (let i = 0; i < nu - 1; i++) {
    for (let j = 0; j < nv - 1; j++) {
      const a = i * nv + j;
      const b = a + nv;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }

  return { data, index: new Uint32Array(index), count: index.length };
}

const COMMON = `
  uniform vec3 uRamp[5];
  uniform vec3 uFibreCool;
  uniform vec3 uFibreWarm[3];
  uniform float uGain;
  uniform float uWarm;
  uniform float uSparkle;
  uniform float uTime;
  uniform float uFibreTime;

  float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(float x) {
    float i = floor(x);
    float f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(hash(i), hash(i + 1.0), f);
  }
  float vnf(float x, float dx) { return mix(vn(x), 0.5, smoothstep(0.3, 1.0, dx)); }

  float vn2p(vec2 p, float period) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float y0 = period > 0.0 ? mod(i.y, period) : i.y;
    float y1 = period > 0.0 ? mod(i.y + 1.0, period) : i.y + 1.0;
    return mix(mix(hash2(vec2(i.x, y0)), hash2(vec2(i.x + 1.0, y0)), f.x),
               mix(hash2(vec2(i.x, y1)), hash2(vec2(i.x + 1.0, y1)), f.x), f.y);
  }

  vec3 ramp(float v) {
    v = max(v, 0.0);
    if (v > 0.7) v = 0.7 + 0.3 * (1.0 - exp(-(v - 0.7) / 0.3));
    if (v < 0.25) return mix(uRamp[0], uRamp[1], v / 0.25);
    if (v < 0.5) return mix(uRamp[1], uRamp[2], (v - 0.25) / 0.25);
    if (v < 0.75) return mix(uRamp[2], uRamp[3], (v - 0.5) / 0.25);
    return mix(uRamp[3], uRamp[4], (v - 0.75) / 0.25);
  }

  vec3 warmth(float s) {
    s = clamp(s, 0.0, 1.0);
    if (s < 0.18) return mix(vec3(0.98, 0.98, 0.95), uFibreWarm[0], s / 0.18);
    if (s < 0.5) return mix(uFibreWarm[0], uFibreWarm[1], (s - 0.18) / 0.32);
    if (s < 0.85) return mix(uFibreWarm[1], uFibreWarm[2], (s - 0.5) / 0.35);
    return mix(uFibreWarm[2], uFibreWarm[2] * 0.66, (s - 0.85) / 0.15);
  }

  float strand(float at) {
    float id = floor(at);
    float h0 = hash(id * 1.37 + 3.1);
    float h1 = hash((id + 1.0) * 1.37 + 3.1);
    return mix(h0 * h0, h1 * h1, smoothstep(0.62, 1.0, fract(at)));
  }

  float threads(float t, float dt) {
    float sum = 0.0;
    for (int i = 0; i < 4; i++) sum += strand(t + dt * (float(i) - 1.5) / 4.0);
    float thread = mix(sum * 0.25, 1.0 / 3.0, smoothstep(1.5, 5.0, dt));
    float fine = vnf(t * 0.33 + 13.0, dt * 0.33);
    return 0.26 + 0.3 * thread + 0.16 * fine + 0.2 * vnf(t * 0.12 + 7.0, dt * 0.12) + 0.2 * vnf(t * 0.05 + 29.0, dt * 0.05);
  }

  vec3 fibre(vec3 col, float t, float dt, float along) {
    float fade = 1.0 - smoothstep(2.0, 3.0, dt);
    if (fade <= 0.0) return col;
    float w = max(dt, 0.3);
    float t0 = t - 0.5 * w;
    float t1 = t + 0.5 * w;
    vec3 sum = vec3(0.0);
    float cover = 0.0;
    for (int i = 0; i < 5; i++) {
      float id = floor(t0) + float(i);
      if (id > t1) break;
      float turn = uFibreTime * 0.06 + hash(id * 0.37);
      float pick = hash(id * 1.91 + floor(turn) * 7.3);
      if (pick > 0.012 * uSparkle) continue;
      float share = max(0.0, min(t1, id + 0.8) - max(t0, id + 0.2)) / w * fade;
      float s = fract(along * 0.08 - uFibreTime * 0.05 + hash(id));
      float lit = sin(3.14159 * fract(turn)) * smoothstep(0.0, 0.15, s) * smoothstep(1.0, 0.85, s);
      vec3 c = s < 0.35 ? mix(mix(uFibreCool, vec3(1.0), 0.6), uFibreCool, s / 0.35)
                        : mix(vec3(0.98, 0.98, 0.95), warmth((s - 0.35) / 0.65), mix(0.55, 1.0, uWarm));
      sum += c * share * lit;
      cover += share * lit;
    }
    return col * (1.0 - min(cover, 1.0)) + sum;
  }
`;

const RIBBON_VERT = `#version 300 es
  in vec3 aPos;
  in vec2 aUv;
  in vec3 aNormal;
  in vec3 aTangent;
  uniform mat4 uProj;
  uniform mat4 uView;
  uniform mat4 uModel;
  out vec2 vUv;
  centroid out vec2 vUvAt;
  out vec3 vNormal;
  out vec3 vTangent;
  out vec3 vWorld;
  void main() {
    vec4 world = uModel * vec4(aPos, 1.0);
    vWorld = world.xyz;
    vNormal = mat3(uModel) * aNormal;
    vTangent = mat3(uModel) * aTangent;
    vUv = aUv;
    vUvAt = aUv;
    gl_Position = uProj * uView * world;
  }`;

const RIBBON_FRAG = `#version 300 es
  precision highp float;
  ${COMMON}
  uniform float uThreads;
  uniform float uSheen;
  uniform vec3 uEye;
  uniform vec3 uLight;
  uniform vec3 uBg;
  uniform vec2 uFog;
  uniform float uLoop;
  uniform float uWrap;
  uniform vec3 uFall;
  uniform vec4 uPool;
  uniform float uFlip;
  in vec2 vUv;
  centroid in vec2 vUvAt;
  in vec3 vNormal;
  in vec3 vTangent;
  in vec3 vWorld;
  out vec4 outColor;

  float bandsAt(float t, float along, float dt, float dAlong) {
    float k = 2.2;
    if (uLoop > 0.0) k = max(1.0, floor(uLoop * k + 0.5)) / uLoop;
    float dir = vn(t * 0.07 + 21.0) > 0.5 ? 1.0 : -1.0;
    float pace = mix(0.3, 1.0, vn(t * 0.11 + 5.0));
    float b = vn2p(vec2(t * 0.5, along * k - uTime * pace * dir), uLoop > 0.0 ? floor(uLoop * k + 0.5) : 0.0);
    return mix(b, 0.5, smoothstep(0.3, 1.0, max(dt * 0.5, dAlong * k)));
  }

  vec3 strandColour(float t, float dt, float along, float dAlong, float lit, float sheen, float rim) {
    float s = threads(t, dt);
    float bands = bandsAt(t, along, dt, dAlong);
    float w = 0.9;
    if (uLoop > 0.0) w = 6.28318 * max(1.0, floor(uLoop * w / 6.28318 + 0.5)) / uLoop;
    float swell = 0.75 + 0.25 * sin(along * w - uTime * 0.7 + vn(t * 0.02) * 6.0);

    float reach = uFall.y * mix(0.7, 1.3, vnf(t * 0.9 + 17.0, dt * 0.9));
    float fall = mix(1.0, uFall.z + (1.0 - uFall.z) * exp(-pow(along / reach, 1.3)), uFall.x);
    float light = lit * (0.7 + 0.6 * bands) * swell * fall;
    float past = along - uPool.x;
    float run = smoothstep(-0.4, 0.4, past) * exp(-max(past, 0.0) / uPool.w);
    light += (uPool.y * exp(-pow(past / 0.35, 2.0)) + uPool.z * run) * (0.85 + 0.3 * bands);
    float v = (s * light + sheen * uSheen * (0.5 + s) + rim * 0.8) * uGain;
    return fibre(ramp(v), t, dt, uLoop > 0.0 ? along * floor(uLoop * 0.08 + 0.5) / (uLoop * 0.08) : along);
  }

  void main() {
    float t = (vUvAt.y * 0.5 + 0.5) * uThreads;
    float dt = max(fwidth(vUv.y * 0.5 * uThreads), 1e-4);
    float along = vUvAt.x;
    float dAlong = fwidth(vUv.x);

    vec3 T = normalize(vTangent);
    vec3 N = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 V = normalize(uEye - vWorld);
    vec3 L = normalize(uLight);
    vec3 H = normalize(L + V);
    float diffuse = sqrt(max(0.0, 1.0 - pow(dot(T, L), 2.0)));
    float sheen = pow(sqrt(max(0.0, 1.0 - pow(dot(T, H), 2.0))), 60.0);
    float facing = 0.55 + 0.45 * abs(dot(N, V));
    float lit = (0.25 + 0.75 * diffuse) * facing;

    float edge = (1.0 - abs(vUvAt.y)) / max(fwidth(vUv.y), 1e-5);
    float rim = uWrap > 0.5 ? 0.0 : exp(-edge / 2.2);

    vec3 col = strandColour(t, dt, along, dAlong, lit, sheen, rim);
    if (uWrap > 0.5) {
      float join = smoothstep(uThreads * 0.86, uThreads, t);
      if (join > 0.0) col = mix(col, strandColour(t - uThreads, dt, along, dAlong, lit, sheen, rim), join);
    }
    if (uFlip > 0.5) {
      float join = smoothstep(uLoop - 0.8, uLoop, along);
      if (join > 0.0) col = mix(col, strandColour(uThreads - t, dt, along, dAlong, lit, sheen, rim), join);
    }

    float fog = smoothstep(uFog.x, uFog.y, distance(uEye, vWorld));
    outColor = vec4(mix(col, uBg, fog), 1.0);
  }`;

const QUAD_VERT = `#version 300 es
  in vec2 aPos;
  out vec2 vUv;
  void main() {
    vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
    gl_Position = vec4(aPos, 0.0, 1.0);
  }`;

const BACKDROP_FRAG = `#version 300 es
  precision highp float;
  uniform vec3 uBg;
  uniform vec3 uTint;
  uniform float uAspect;
  in vec2 vUv;
  out vec4 outColor;
  void main() {
    vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
    outColor = vec4(uBg + uTint * 0.06 * exp(-dot(p, p) * 5.0), 1.0);
  }`;

const BRIGHT_FRAG = `#version 300 es
  precision highp float;
  uniform sampler2D uSrc;
  uniform vec2 uTexel;
  uniform float uThreshold;
  in vec2 vUv;
  out vec4 outColor;
  void main() {
    vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
    vec3 c = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      vec2 o = (vec2(i % 2, i / 2) - 0.5) * uTexel;
      c += texture(uSrc, uv + o).rgb;
    }
    c *= 0.25;
    float lum = dot(c, vec3(0.299, 0.587, 0.114));
    outColor = vec4(c * smoothstep(uThreshold, uThreshold + 0.25, lum), 1.0);
  }`;

const BLUR_FRAG = `#version 300 es
  precision highp float;
  uniform sampler2D uSrc;
  uniform vec2 uStep;
  in vec2 vUv;
  out vec4 outColor;
  void main() {
    vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
    const float w[5] = float[5](0.227, 0.194, 0.122, 0.054, 0.016);
    vec3 c = texture(uSrc, uv).rgb * w[0];
    for (int i = 1; i < 5; i++) {
      c += texture(uSrc, uv + uStep * float(i)).rgb * w[i];
      c += texture(uSrc, uv - uStep * float(i)).rgb * w[i];
    }
    outColor = vec4(c, 1.0);
  }`;

const COMPOSITE_FRAG = `#version 300 es
  precision highp float;
  uniform sampler2D uScene;
  uniform sampler2D uNear;
  uniform sampler2D uWide;
  uniform float uGlow;
  uniform vec2 uGrade;
  uniform vec2 uMeshSize;
  uniform vec2 uLensMouse;
  uniform float uLensRadius;
  uniform float uLensEnabled;
  in vec2 vUv;
  out vec4 outColor;

  // Exact port of tomoyukinakata/mouse-following-square-lens-effect (ccLens.glsl + frag.glsl)
  float getCCLensScale(float distortion, float radius2) {
    if (distortion >= 0.0) {
      return 1.0 + distortion * radius2;
    }
    return 1.0 / (1.0 - distortion * radius2);
  }

  vec2 getCCLensUv(vec2 uv, vec2 resolution, float distortion) {
    vec2 centeredUv = uv - 0.5;
    vec2 aspectScale = vec2(resolution.x / resolution.y, 1.0);
    vec2 centeredPosition = centeredUv * aspectScale;
    float radius2 = dot(centeredPosition, centeredPosition);
    float lensScale = getCCLensScale(distortion, radius2);
    vec2 distortedPosition = centeredPosition * lensScale;
    vec2 distortedCenteredUv = distortedPosition / aspectScale;
    vec2 distortedUv = distortedCenteredUv + 0.5;
    vec2 distortionOffset = distortedUv - uv;
    return uv - distortionOffset;
  }

  vec3 sampleGrade(vec2 pUv) {
    vec2 q = clamp(pUv, 0.0, 1.0);
    vec3 c = texture(uScene, q).rgb + (texture(uNear, q).rgb * 0.9 + texture(uWide, q).rgb * 1.4) * uGlow;
    vec3 over = max(c - 0.8, 0.0);
    c = min(c - over + over / (1.0 + over * 2.5), 1.0);
    const float pivot = 0.3;
    vec3 low = pivot * pow(max(c, 0.0) / pivot, vec3(uGrade.x));
    vec3 high = 1.0 - (1.0 - pivot) * pow(max(1.0 - c, 0.0) / (1.0 - pivot), vec3(uGrade.x));
    c = mix(low, high, step(pivot, c));
    float grey = dot(c, vec3(0.299, 0.587, 0.114));
    return clamp(mix(vec3(grey), c, uGrade.y), 0.0, 1.0);
  }

  void main() {
    vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
    vec3 outsideColor = sampleGrade(uv);

    if (uLensEnabled < 0.5) {
      outColor = vec4(outsideColor, 1.0);
      return;
    }

    vec2 uvSquare = uv * 2.0 - 1.0;
    uvSquare -= uLensMouse;
    vec2 squareAspectScale = vec2(
      min(uMeshSize.y / max(uMeshSize.x, 1.0), 1.0),
      min(uMeshSize.x / max(uMeshSize.y, 1.0), 1.0)
    );
    uvSquare /= squareAspectScale;

    float circleRadius = uLensRadius;
    float dist = length(uvSquare);
    float circleMask = 1.0 - smoothstep(circleRadius - 0.003, circleRadius + 0.003, dist);

    if (circleMask <= 0.001) {
      outColor = vec4(outsideColor, 1.0);
      return;
    }

    vec2 circleUv = uvSquare / (circleRadius * 2.0) + 0.5;
    vec2 distortedCircleUv = getCCLensUv(circleUv, vec2(1.0), 1.5);
    vec2 circleLensOffset = distortedCircleUv - circleUv;
    vec2 viewportLensOffset = circleLensOffset * circleRadius * squareAspectScale;

    vec2 lensUv = uv + viewportLensOffset;
    vec2 rgbShiftDirection = (circleUv - 0.5) * 2.0;

    float r = sampleGrade(lensUv + rgbShiftDirection * 0.01).r;
    float g = sampleGrade(lensUv).g;
    float b = sampleGrade(lensUv + rgbShiftDirection * -0.01).b;

    vec3 insideColor = clamp(vec3(r, g, b) * 1.10 + vec3(0.012, 0.024, 0.046), 0.0, 1.0);
    outColor = vec4(mix(outsideColor, insideColor, circleMask), 1.0);
  }`;

const rgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];

const perspectiveMatrix = (fov: number, aspect: number, near: number, far: number) => {
  const f = 1 / Math.tan((fov * Math.PI) / 360);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) / (near - far), -1,
    0, 0, (2 * far * near) / (near - far), 0,
  ]);
};

const lookAtMatrix = (eye: Vec3, target: Vec3, up: Vec3) => {
  const z = norm3(sub3(eye, target));
  const x = norm3(cross3(up, z));
  const y = cross3(z, x);
  const d = (a: Vec3) => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]);
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    d(x), d(y), d(z), 1,
  ]);
};

const IDENTITY_MAT4 = new Float32Array([
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
]);

interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
}

interface Targets {
  w: number;
  h: number;
  msFbo: WebGLFramebuffer;
  msColor: WebGLRenderbuffer;
  msDepth: WebGLRenderbuffer;
  scene: Target;
  n1: Target;
  n2: Target;
  w1: Target;
  w2: Target;
}

interface ProThreadsCanvasProps {
  className?: string;
  allowSpacePause?: boolean;
  backgroundHex?: string;
  enableSquareLens?: boolean;
  preserveBuffer?: boolean;
}

/**
 * Reusable WebGL 2 Perspective + XDR Blue light-thread renderer.
 */
export function ProThreadsCanvas({
  className = "block h-full w-full",
  allowSpacePause = false,
  backgroundHex = XDR_BLUE.background,
  enableSquareLens = false,
  preserveBuffer = false,
}: ProThreadsCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let paused = calm;
    let quality = (window.devicePixelRatio || 1) >= 2 ? 0.75 : 1;

    const onContextLost = (e: Event) => e.preventDefault();
    const onContextRestored = () => window.location.reload();
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    const gl = canvas.getContext("webgl2", {
      antialias: false,
      preserveDrawingBuffer: enableSquareLens || preserveBuffer,
    });
    if (!gl) {
      setFallback(true);
      return () => {
        canvas.removeEventListener("webglcontextlost", onContextLost);
        canvas.removeEventListener("webglcontextrestored", onContextRestored);
      };
    }

    type ProgramBundle = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
    const programs: WebGLProgram[] = [];

    const compileProgram = (vert: string, frag: string): ProgramBundle | null => {
      const p = gl.createProgram();
      if (!p) return null;
      const shaders: WebGLShader[] = [];
      for (const [type, src] of [
        [gl.VERTEX_SHADER, vert],
        [gl.FRAGMENT_SHADER, frag],
      ] as const) {
        const s = gl.createShader(type);
        if (!s) return null;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          setFallback(true);
          return null;
        }
        gl.attachShader(p, s);
        shaders.push(s);
      }
      gl.bindAttribLocation(p, 0, "aPos");
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        setFallback(true);
        return null;
      }
      shaders.forEach((s) => gl.deleteShader(s));
      programs.push(p);

      const u: Record<string, WebGLUniformLocation | null> = {};
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const info = gl.getActiveUniform(p, i);
        if (!info) continue;
        const name = info.name.replace(/\[0\]$/, "");
        u[name] = gl.getUniformLocation(p, name);
      }
      return { p, u };
    };

    const ribbonProg = compileProgram(RIBBON_VERT, RIBBON_FRAG);
    const backdropProg = compileProgram(QUAD_VERT, BACKDROP_FRAG);
    const brightProg = compileProgram(QUAD_VERT, BRIGHT_FRAG);
    const blurProg = compileProgram(QUAD_VERT, BLUR_FRAG);
    const compositeProg = compileProgram(QUAD_VERT, COMPOSITE_FRAG);

    if (!ribbonProg || !backdropProg || !brightProg || !blurProg || !compositeProg) {
      setFallback(true);
      return;
    }

    const quadVao = gl.createVertexArray();
    const quadBuf = gl.createBuffer();
    gl.bindVertexArray(quadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const meshData = buildPerspectiveMesh();
    const meshVao = gl.createVertexArray();
    const meshVbo = gl.createBuffer();
    const meshIbo = gl.createBuffer();
    gl.bindVertexArray(meshVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, meshVbo);
    gl.bufferData(gl.ARRAY_BUFFER, meshData.data, gl.STATIC_DRAW);
    (
      [
        ["aPos", 3, 0],
        ["aUv", 2, 3],
        ["aNormal", 3, 5],
        ["aTangent", 3, 8],
      ] as const
    ).forEach(([attr, size, offset]) => {
      const at = gl.getAttribLocation(ribbonProg.p, attr);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 11 * 4, offset * 4);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, meshIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, meshData.index, gl.STATIC_DRAW);

    let targets: Targets | null = null;
    const makeTarget = (w: number, h: number): Target => {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fbo, w, h };
    };

    const freeTargets = () => {
      if (!targets) return;
      for (const t of [targets.scene, targets.n1, targets.n2, targets.w1, targets.w2]) {
        gl.deleteTexture(t.tex);
        gl.deleteFramebuffer(t.fbo);
      }
      gl.deleteFramebuffer(targets.msFbo);
      gl.deleteRenderbuffer(targets.msColor);
      gl.deleteRenderbuffer(targets.msDepth);
      targets = null;
    };

    const makeTargets = (w: number, h: number) => {
      if (targets && targets.w === w && targets.h === h) return;
      freeTargets();
      const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
      const msFbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, msFbo);
      const msColor = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, msColor);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, msColor);
      const msDepth = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, msDepth);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, msDepth);
      const size = (k: number): [number, number] => [Math.max(1, Math.round(w / k)), Math.max(1, Math.round(h / k))];
      targets = {
        w,
        h,
        msFbo,
        msColor,
        msDepth,
        scene: makeTarget(w, h),
        n1: makeTarget(...size(4)),
        n2: makeTarget(...size(4)),
        w1: makeTarget(...size(8)),
        w2: makeTarget(...size(8)),
      };
    };

    const pass = (
      prog: ProgramBundle,
      to: Target | null,
      inputs: Record<string, Target>,
      set?: (u: Record<string, WebGLUniformLocation | null>) => void
    ) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fbo : null);
      gl.viewport(0, 0, to ? to.w : canvas.width, to ? to.h : canvas.height);
      gl.useProgram(prog.p);
      Object.entries(inputs).forEach(([name, t], i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, t.tex);
        gl.uniform1i(prog.u[name], i);
      });
      set?.(prog.u);
      gl.bindVertexArray(quadVao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    const shadow = rgb(XDR_BLUE.shadow);
    const rampVec = new Float32Array([
      ...shadow.map((c) => c * 0.16),
      ...shadow,
      ...rgb(XDR_BLUE.steel),
      ...rgb(XDR_BLUE.silver),
      ...rgb(XDR_BLUE.highlight),
    ]);
    const steelVec = new Float32Array(rgb(XDR_BLUE.steel));
    const bgVec = new Float32Array(rgb(backgroundHex));
    const coolVec = new Float32Array(rgb(XDR_BLUE.fibreCool));
    const warmVec = new Float32Array([
      ...rgb(XDR_BLUE.warmLight),
      ...rgb(XDR_BLUE.warmMid),
      ...rgb(XDR_BLUE.warmDeep),
    ]);

    let clock = 0;
    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const lensMouse = { x: 0, y: 0, tx: 0, ty: 0, radius: 0.17 };

    const draw = () => {
      if (gl.isContextLost()) return;
      makeTargets(canvas.width, canvas.height);
      if (!targets) return;

      const { w, h } = targets;
      const aspect = w / h;

      gl.bindFramebuffer(gl.FRAMEBUFFER, targets.msFbo);
      gl.viewport(0, 0, w, h);
      gl.bindVertexArray(quadVao);
      gl.disable(gl.DEPTH_TEST);

      const offset = sub3(PERSPECTIVE_SCENE.eye, PERSPECTIVE_SCENE.target).map((c) => c * DEFAULTS.zoom) as Vec3;
      const nudge: Vec3 = DEFAULTS.parallax ? [pointer.x * 0.22, -pointer.y * 0.15, 0] : [0, 0, 0];
      const eye: Vec3 = [
        PERSPECTIVE_SCENE.target[0] + offset[0] + nudge[0],
        PERSPECTIVE_SCENE.target[1] + offset[1] + nudge[1],
        PERSPECTIVE_SCENE.target[2] + offset[2] + nudge[2],
      ];
      const view = lookAtMatrix(eye, PERSPECTIVE_SCENE.target, [0, 1, 0]);
      const proj = perspectiveMatrix(PERSPECTIVE_SCENE.fov, aspect, 0.05, 40);

      gl.useProgram(backdropProg.p);
      gl.uniform3fv(backdropProg.u.uBg, bgVec);
      gl.uniform3fv(backdropProg.u.uTint, steelVec);
      gl.uniform1f(backdropProg.u.uAspect, aspect);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.enable(gl.DEPTH_TEST);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(ribbonProg.p);
      const u = ribbonProg.u;
      gl.uniform3fv(u.uRamp, rampVec);
      gl.uniform3fv(u.uFibreCool, coolVec);
      gl.uniform3fv(u.uFibreWarm, warmVec);
      gl.uniform1f(u.uGain, DEFAULTS.gain * PERSPECTIVE_SCENE.gain);
      gl.uniform1f(u.uWarm, DEFAULTS.warm);
      gl.uniform1f(u.uSparkle, DEFAULTS.sparkle);
      gl.uniform1f(u.uTime, clock);
      gl.uniform1f(u.uFibreTime, clock);
      gl.uniformMatrix4fv(u.uProj, false, proj);
      gl.uniformMatrix4fv(u.uView, false, view);
      gl.uniformMatrix4fv(u.uModel, false, IDENTITY_MAT4);
      gl.uniform3fv(u.uEye, eye);
      gl.uniform3fv(u.uLight, PERSPECTIVE_SCENE.light);
      gl.uniform3fv(u.uBg, bgVec);
      gl.uniform2fv(u.uFog, PERSPECTIVE_SCENE.fog);
      gl.uniform1f(u.uThreads, 260 * PERSPECTIVE_SCENE.threads * DEFAULTS.threads);
      gl.uniform1f(u.uSheen, DEFAULTS.sheen * PERSPECTIVE_SCENE.sheen);
      gl.uniform3fv(u.uFall, PERSPECTIVE_SCENE.fall);
      gl.uniform4fv(u.uPool, PERSPECTIVE_SCENE.pool);
      gl.uniform1f(u.uFlip, 0);
      gl.uniform1f(u.uLoop, 0);
      gl.uniform1f(u.uWrap, 0);

      gl.bindVertexArray(meshVao);
      gl.drawElements(gl.TRIANGLES, meshData.count, gl.UNSIGNED_INT, 0);
      gl.disable(gl.DEPTH_TEST);

      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, targets.msFbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, targets.scene.fbo);
      gl.blitFramebuffer(0, 0, targets.w, targets.h, 0, 0, targets.w, targets.h, gl.COLOR_BUFFER_BIT, gl.LINEAR);

      const { scene, n1, n2, w1, w2 } = targets;
      pass(brightProg, n1, { uSrc: scene }, (bu) => {
        gl.uniform2f(bu.uTexel, 2 / scene.w, 2 / scene.h);
        gl.uniform1f(bu.uThreshold, DEFAULTS.threshold);
      });
      pass(blurProg, n2, { uSrc: n1 }, (bu) => gl.uniform2f(bu.uStep, 1.5 / n1.w, 0));
      pass(blurProg, n1, { uSrc: n2 }, (bu) => gl.uniform2f(bu.uStep, 0, 1.5 / n1.h));
      pass(brightProg, w1, { uSrc: n1 }, (bu) => {
        gl.uniform2f(bu.uTexel, 1 / n1.w, 1 / n1.h);
        gl.uniform1f(bu.uThreshold, 0);
      });
      pass(blurProg, w2, { uSrc: w1 }, (bu) => gl.uniform2f(bu.uStep, 2 / w1.w, 0));
      pass(blurProg, w1, { uSrc: w2 }, (bu) => gl.uniform2f(bu.uStep, 0, 2 / w1.h));
      pass(compositeProg, null, { uScene: scene, uNear: n1, uWide: w1 }, (cu) => {
        gl.uniform1f(cu.uGlow, DEFAULTS.glow * PERSPECTIVE_SCENE.glow);
        gl.uniform2f(cu.uGrade, PERSPECTIVE_SCENE.grade[0] * DEFAULTS.contrast, PERSPECTIVE_SCENE.grade[1] * DEFAULTS.saturation);
        gl.uniform2f(cu.uMeshSize, w, h);
        gl.uniform2f(cu.uLensMouse, lensMouse.x, lensMouse.y);
        gl.uniform1f(cu.uLensRadius, lensMouse.radius);
        gl.uniform1f(cu.uLensEnabled, enableSquareLens ? 1 : 0);
      });
    };

    let dirty = true;
    const resize = () => {
      const box = canvas.getBoundingClientRect();
      const density = Math.min(1.5, window.devicePixelRatio || 1) * quality;
      canvas.width = Math.max(1, Math.round(box.width * density));
      canvas.height = Math.max(1, Math.round(box.height * density));
      dirty = true;
    };

    let visible = true;
    let rafId: number | null = null;
    let last: number | null = null;

    const scheduleFrame = () => {
      if (rafId === null && visible && !document.hidden) {
        last = null;
        rafId = requestAnimationFrame(frame);
      }
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (visible) {
          scheduleFrame();
        } else if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
      },
      { rootMargin: "120px 0px" }
    );
    io.observe(canvas);

    let display = 1000 / 60;
    let tick: number | null = null;
    let due = 0;
    let drawn: number | null = null;
    let slow = 0;

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();
    draw();

    const onPointerMove = (e: PointerEvent) => {
      if (!visible) return;
      pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
      if (enableSquareLens) {
        const box = canvas.getBoundingClientRect();
        lensMouse.tx = ((e.clientX - box.left) / Math.max(1, box.width)) * 2 - 1;
        lensMouse.ty = -((e.clientY - box.top) / Math.max(1, box.height)) * 2 + 1;
      }
      scheduleFrame();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!allowSpacePause || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === " ") {
        paused = !paused;
        dirty = true;
        scheduleFrame();
        e.preventDefault();
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (visible) {
        scheduleFrame();
      }
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    if (allowSpacePause) window.addEventListener("keydown", onKeyDown);

    const frame = (now: number) => {
      rafId = null;
      if (!visible || document.hidden) return;

      const dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!paused) clock += dt * DEFAULTS.speed;

      const px = pointer.x;
      const py = pointer.y;
      const plx = lensMouse.x;
      const ply = lensMouse.y;
      const plr = lensMouse.radius;
      pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 3);
      pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 3);
      if (enableSquareLens) {
        lensMouse.x += (lensMouse.tx - lensMouse.x) * 0.1;
        lensMouse.y += (lensMouse.ty - lensMouse.y) * 0.1;
        const speedLag = Math.hypot(lensMouse.tx - lensMouse.x, lensMouse.ty - lensMouse.y);
        const targetRadius = 0.17 + Math.min(0.14, speedLag * 0.28);
        lensMouse.radius += (targetRadius - lensMouse.radius) * 0.12;
      }

      if (tick !== null) {
        const gap = now - tick;
        display = gap < display ? gap : display + (gap - display) * 0.002;
      }
      tick = now;

      const moving =
        !paused ||
        dirty ||
        Math.abs(pointer.x - px) + Math.abs(pointer.y - py) > 1e-5 ||
        (enableSquareLens &&
          (Math.abs(lensMouse.x - plx) + Math.abs(lensMouse.y - ply) > 1e-5 ||
            Math.abs(lensMouse.radius - plr) > 1e-4));

      if (moving && now >= due - display / 2) {
        draw();
        dirty = false;

        const interval = 1000 / DEFAULTS.fps;
        due = due < now - interval ? now + interval : due + interval;
        const gap = drawn === null ? 0 : now - drawn;
        drawn = now;
        if (gap > 0 && gap <= 1000) {
          slow = gap > Math.max(interval, display) * 1.6 ? slow + 1 : Math.max(0, slow - 1);
          if (slow >= 45 && !paused && quality > 0.5) {
            slow = 0;
            quality = Math.max(0.5, Math.round((quality - 0.1) * 100) / 100);
            resize();
          }
        }
      }

      if (moving || !paused) {
        rafId = requestAnimationFrame(frame);
      }
    };

    scheduleFrame();

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (allowSpacePause) window.removeEventListener("keydown", onKeyDown);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      freeTargets();
      gl.deleteVertexArray(quadVao);
      gl.deleteBuffer(quadBuf);
      gl.deleteVertexArray(meshVao);
      gl.deleteBuffer(meshVbo);
      gl.deleteBuffer(meshIbo);
      programs.forEach((p) => gl.deleteProgram(p));
    };
  }, [allowSpacePause, backgroundHex, enableSquareLens, preserveBuffer]);

  if (fallback) {
    return (
      <div
        className={className}
        style={{
          background: "radial-gradient(ellipse 70% 55% at 50% 55%, #1c2636, #050608 70%)",
        }}
      />
    );
  }

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
