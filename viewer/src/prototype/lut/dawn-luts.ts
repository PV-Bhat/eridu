/**
 * Project ERiDU — Procedural 32×32×32 Cinematic Dawn 3D LUTs (Sprint 7 v12.2.0 / v12.3.2)
 *
 * Generates `1024 × 32` RGBA `Uint8Array` horizontal strip textures (`131,072` bytes each)
 * directly compatible with Three.js `DataTexture` (`LinearFilter`, `ClampToEdgeWrapping`)
 * and the always-bound 3D LUT slot in `materials.ts` / `living-city.ts`:
 *   - `identity_32`: exact linear identity reference
 *   - `dawn_archival_film`: warm limestone mids, crisp lapis sea, soft Kodachrome highlight rolloff
 *   - `golden_harbor_cinema`: amber sea glint, cool blue-violet shadow lift, subtle terracotta warmth
 *   - `synthwave_dawn`: deep pre-dawn indigo shadows (`#121826`), glowing Dawn Orange (`#f08a45`)
 *     highlights, strictly zero neon magenta
 *
 * Strip layout (standard WebGL 2D-strip 3D LUT):
 *   x = bIdx * 32 + rIdx  (0..1023)
 *   y = gIdx              (0..31)
 *   offset = (y * 1024 + x) * 4
 */

import { ClampToEdgeWrapping, DataTexture, LinearFilter, RGBAFormat, UnsignedByteType } from "three";

export const LUT_SIZE = 32;
export const LUT_STRIP_WIDTH = LUT_SIZE * LUT_SIZE; // 1024
export const LUT_STRIP_HEIGHT = LUT_SIZE; // 32
export const LUT_BYTE_LENGTH = LUT_STRIP_WIDTH * LUT_STRIP_HEIGHT * 4; // 131,072

export type DawnLutId =
  | "identity_32"
  | "dawn_archival_film"
  | "golden_harbor_cinema"
  | "synthwave_dawn";

export interface DawnLutMeta {
  id: DawnLutId;
  label: string;
  description: string;
  shadowHex: string;
  highlightHex: string;
}

export const DAWN_LUT_IDS: readonly DawnLutId[] = [
  "identity_32",
  "dawn_archival_film",
  "golden_harbor_cinema",
  "synthwave_dawn",
] as const;

export const DAWN_LUT_META: Readonly<Record<DawnLutId, DawnLutMeta>> = {
  identity_32: {
    id: "identity_32",
    label: "Neutral identity",
    description: "Exact 1:1 linear pass-through reference LUT.",
    shadowHex: "#000000",
    highlightHex: "#ffffff",
  },
  dawn_archival_film: {
    id: "dawn_archival_film",
    label: "Dawn archival film",
    description: "Warm limestone midtones, crisp lapis sea blues, and soft Kodachrome highlight rolloff.",
    shadowHex: "#233048",
    highlightHex: "#faf3e6",
  },
  golden_harbor_cinema: {
    id: "golden_harbor_cinema",
    label: "Golden harbor cinema",
    description: "Amber sea glint highlights, cool blue-violet shadow lift, and subtle terracotta warmth.",
    shadowHex: "#2a3552",
    highlightHex: "#ffe0b3",
  },
  synthwave_dawn: {
    id: "synthwave_dawn",
    label: "Synthwave dawn",
    description: "Luminous pre-dawn indigo shadows (#1b2747) rising into warm Dawn Orange (#f08a45) highlights with zero neon magenta.",
    shadowHex: "#1b2747",
    highlightHex: "#f08a45",
  },
};

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Rec. 709 relative luminance. */
export function rec709Luma(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Smooth monotonic filmic S-curve with gentle highlight shoulder rolloff. */
function monotonicFilmicCurve(x: number, toeLift: number, contrast: number, shoulderSoftness: number): number {
  const u = clamp01(x);
  // Subtle S-curve anchored smoothly across [0, 1] with strictly positive slope
  const s = u + contrast * u * (1 - u) * (u - 0.45);
  // Soft highlight compression (Kodachrome-like shoulder) that stays strictly increasing
  const shoulder = s - shoulderSoftness * Math.pow(Math.max(0, s - 0.55), 2.1);
  // Toe lift compressing only the very bottom softly into [toeLift, 1]
  return clamp01(toeLift + (1 - toeLift) * clamp01(shoulder));
}

/** Blend color saturation while keeping luminance strictly anchored. */
function adjustSaturation(
  r: number,
  g: number,
  b: number,
  satScale: number,
): [number, number, number] {
  const l = rec709Luma(r, g, b);
  return [
    clamp01(l + (r - l) * satScale),
    clamp01(l + (g - l) * satScale),
    clamp01(l + (b - l) * satScale),
  ];
}

/** Evaluate one color triplet `(r, g, b)` in `[0, 1]^3` for a given Dawn LUT look. */
export function evaluateDawnLutColor(
  id: DawnLutId,
  rIn: number,
  gIn: number,
  bIn: number,
): [number, number, number] {
  const r0 = clamp01(rIn);
  const g0 = clamp01(gIn);
  const b0 = clamp01(bIn);

  if (id === "identity_32") {
    return [r0, g0, b0];
  }

  const l0 = rec709Luma(r0, g0, b0);

  // Smooth tonal zone weights
  const wShadow = Math.pow(1 - smoothstep(0.0, 0.52, l0), 1.6);
  const wMid = 4 * l0 * (1 - l0);
  const wHigh = Math.pow(smoothstep(0.32, 0.96, l0), 1.35) * (1 - 0.35 * smoothstep(0.92, 1.0, l0));

  if (id === "dawn_archival_film") {
    // Soft Kodachrome rolloff with luminous toe lift & gentle contrast
    const lTarget = monotonicFilmicCurve(l0, 0.020, 0.15, 0.08);
    const scale = l0 > 1e-5 ? lTarget / l0 : 1;
    let r = clamp01(r0 * scale);
    let g = clamp01(g0 * scale);
    let b = clamp01(b0 * scale);

    // Warm limestone midtones (#f5efe3 feel), gentle golden-hour highlight warmth & cool slate-blue archival shadow split-tone (B5)
    r += wMid * 0.025 + wHigh * 0.018 - wShadow * 0.011;
    g += wMid * 0.012 + wHigh * 0.008 - wShadow * 0.003;
    b += wShadow * 0.024 - wMid * 0.012 - wHigh * 0.016;

    // Crisp lapis sea preservation: boost clarity slightly when blue dominates over red
    const blueDominance = clamp01((b0 - Math.max(r0, g0 * 0.94)) * 2.2);
    b += blueDominance * 0.036;
    g += blueDominance * 0.010;
    r -= blueDominance * 0.014;

    return adjustSaturation(r, g, b, 1.04);
  }

  if (id === "golden_harbor_cinema") {
    // Rich cinema curve with luminous slate-blue shadow lift (#2a3552) and amber sea glint highlights
    const lTarget = monotonicFilmicCurve(l0, 0.028, 0.20, 0.10);
    const scale = l0 > 1e-5 ? lTarget / l0 : 1;
    let r = clamp01(r0 * scale);
    let g = clamp01(g0 * scale);
    let b = clamp01(b0 * scale);

    // Cool slate-blue shadow lift -> warm amber glint in highlights (B5 golden-hour split-tone)
    r += -wShadow * 0.010 + wMid * 0.022 + wHigh * 0.048;
    g += -wShadow * 0.004 + wMid * 0.009 + wHigh * 0.020;
    b += wShadow * 0.040 - wMid * 0.016 - wHigh * 0.040;

    // Subtle terracotta warmth on warm red/orange facades
    const warmTerracotta = clamp01((r0 - b0) * 1.4) * wMid;
    r += warmTerracotta * 0.028;
    g += warmTerracotta * 0.008;
    b -= warmTerracotta * 0.012;

    return adjustSaturation(r, g, b, 1.07);
  }

  // "synthwave_dawn": luminous pre-dawn indigo shadows (#1b2747) -> glowing Dawn Orange (#f08a45) highlights
  // Strictly ZERO neon magenta (green stays balanced between red and blue, never dipped into pink/purple!).
  const lTarget = monotonicFilmicCurve(l0, 0.036, 0.20, 0.09);
  const scale = l0 > 1e-5 ? lTarget / l0 : 1;
  let r = clamp01(r0 * scale);
  let g = clamp01(g0 * scale);
  let b = clamp01(b0 * scale);

  // Pre-dawn indigo shadow tint (#121826: blue > green > red) + Dawn Orange highlight glow (#f08a45: red > green > blue)
  r += -wShadow * 0.014 + wMid * 0.026 + wHigh * 0.064;
  g += wShadow * 0.004 + wMid * 0.010 + wHigh * 0.014;
  b += wShadow * 0.046 - wMid * 0.014 - wHigh * 0.056;

  // Anti-magenta guard: whenever both R and B exceed G significantly, gently pull B toward G
  // so dusk/dawn transitions stay warm amber-into-indigo, never neon magenta.
  const magentaExcess = Math.max(0, Math.min(r, b) - g - 0.06);
  if (magentaExcess > 0) {
    b -= magentaExcess * 0.55;
    g += magentaExcess * 0.25;
  }

  return adjustSaturation(r, g, b, 1.06);
}

const stripCache = new Map<DawnLutId, Uint8Array>();

/**
 * Generate (or return cached copy of) a `1024 × 32` RGBA `Uint8Array` 3D LUT strip (`131,072` bytes).
 */
export function generateDawnLutStrip(id: DawnLutId, useCache = true): Uint8Array {
  if (useCache) {
    const hit = stripCache.get(id);
    if (hit) return hit;
  }

  const data = new Uint8Array(LUT_BYTE_LENGTH);
  const maxIdx = LUT_SIZE - 1;

  for (let bIdx = 0; bIdx < LUT_SIZE; bIdx++) {
    const b = bIdx / maxIdx;
    const sliceOffsetX = bIdx * LUT_SIZE;
    for (let gIdx = 0; gIdx < LUT_SIZE; gIdx++) {
      const g = gIdx / maxIdx;
      const rowOffset = gIdx * LUT_STRIP_WIDTH;
      for (let rIdx = 0; rIdx < LUT_SIZE; rIdx++) {
        const r = rIdx / maxIdx;
        const [outR, outG, outB] = evaluateDawnLutColor(id, r, g, b);
        const px = (rowOffset + sliceOffsetX + rIdx) * 4;
        data[px] = Math.round(clamp01(outR) * 255);
        data[px + 1] = Math.round(clamp01(outG) * 255);
        data[px + 2] = Math.round(clamp01(outB) * 255);
        data[px + 3] = 255;
      }
    }
  }

  if (useCache) {
    stripCache.set(id, data);
  }
  return data;
}

/**
 * Pure CPU trilinear 3D LUT sampler reading directly from a `1024 × 32` RGBA `Uint8Array` strip.
 * Matches GPU `texture2D` trilinear strip sampling for deterministic testing & offline verification.
 */
export function sampleLut3D(
  data: Uint8Array,
  rIn: number,
  gIn: number,
  bIn: number,
  size = LUT_SIZE,
): [number, number, number] {
  const maxIdx = size - 1;
  const stripWidth = size * size;
  const rf = clamp01(rIn) * maxIdx;
  const gf = clamp01(gIn) * maxIdx;
  const bf = clamp01(bIn) * maxIdx;

  const r0 = Math.floor(rf);
  const g0 = Math.floor(gf);
  const b0 = Math.floor(bf);
  const r1 = Math.min(maxIdx, r0 + 1);
  const g1 = Math.min(maxIdx, g0 + 1);
  const b1 = Math.min(maxIdx, b0 + 1);

  const tr = rf - r0;
  const tg = gf - g0;
  const tb = bf - b0;

  const read = (ri: number, gi: number, bi: number, ch: number): number => {
    const offset = (gi * stripWidth + bi * size + ri) * 4 + ch;
    return (data[offset] ?? 0) / 255;
  };

  const interpChannel = (ch: number): number => {
    const c000 = read(r0, g0, b0, ch);
    const c100 = read(r1, g0, b0, ch);
    const c010 = read(r0, g1, b0, ch);
    const c110 = read(r1, g1, b0, ch);
    const c001 = read(r0, g0, b1, ch);
    const c101 = read(r1, g0, b1, ch);
    const c011 = read(r0, g1, b1, ch);
    const c111 = read(r1, g1, b1, ch);

    const c00 = lerp(c000, c100, tr);
    const c10 = lerp(c010, c110, tr);
    const c01 = lerp(c001, c101, tr);
    const c11 = lerp(c011, c111, tr);

    const c0 = lerp(c00, c10, tg);
    const c1 = lerp(c01, c11, tg);
    return lerp(c0, c1, tb);
  };

  return [interpChannel(0), interpChannel(1), interpChannel(2)];
}

/**
 * Create a Three.js `DataTexture` (`1024 × 32` RGBA strip) ready for the always-bound 3D LUT uniform slot.
 */
export function createDawnLutDataTexture(id: DawnLutId): DataTexture {
  const bytes = generateDawnLutStrip(id);
  const tex = new DataTexture(bytes, LUT_STRIP_WIDTH, LUT_STRIP_HEIGHT, RGBAFormat, UnsignedByteType);
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}
