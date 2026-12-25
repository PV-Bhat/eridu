/**
 * Project ERiDU v12 · Deterministic Rising-Sun Civilization Loading Choreography (Sprint 6 §2 to §3)
 *
 * Pure, DOM-free animation evaluator:
 *   - P0 Pre-dawn / Loading hold (Beat 1):
 *       * Filled rising sun disc clipped by the horizon (y = 263), exposure e(p) = 0.08 + 0.78 * p
 *         (8% sliver at 0% -> 86% at 100%, never whole while loading).
 *       * translateY = (1.192 - e) * 79.64u (88.56u -> 26.44u during load; +26.44u to 0 in reveal).
 *       * 5 filled rays scale out progressively after half-rise:
 *           ray 3: 0.35 -> 0.60, rays 2 & 4: 0.50 -> 0.75, rays 1 & 5: 0.65 -> 0.90.
 *       * Horizontal dawn band: opacity p^1.4, scaleY 0.6 -> 1.0.
 *       * 4 skyline lit tiers sweeping outward at p >= 0.18, 0.38, 0.58, 0.78 (each full by +0.20).
 *       * Harbour lighthouse lantern catches at p >= 0.92.
 *   - Beat 2 Reveal (0 -> 950 ms, plus 250 -> 1650 ms first-light wash):
 *       * 0..250 ms: peak hold (sun at 86%, dawn band full, lantern lit, veil = 1).
 *       * 250..550 ms: lockup, sun & status fade in lockstep (sun holds steady at 86% exposure while dissolving).
 *       * 250..950 ms: sky & skyline fade 1 -> 0 ease-out (700 ms monotonic).
 *       * 250..1650 ms: thin warm "first light" wash (rgba(255,190,130,.16), soft-light) fades out.
 *   - Reduced motion: static sun (no sun transform changes), 220 ms clean crossfade.
 *   - P1 flash phase remains permanently deleted.
 */

export const PROJECT_ERIDU_VERSION = `v${typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "12.9.0"}`;

const VERSION_GLYPH_CELL_W = 20;
const VERSION_DOT_CELL_W = 12;

function versionGlyphSvg(ch: string, cx: number, idx: number): string {
  const id = `ver-${idx}-${ch === "." ? "dot" : ch}`;
  switch (ch) {
    case "v":
    case "V":
      return `<path id="${id}" d="M${(cx - 7).toFixed(1)} 449L${cx.toFixed(1)} 467L${(cx + 7).toFixed(1)} 449" />`;
    case ".":
      return `<circle id="${id}" cx="${cx.toFixed(1)}" cy="466" r="1.9" fill="#f3ede6" stroke="none" />`;
    case "0":
      return `<ellipse id="${id}" cx="${cx.toFixed(1)}" cy="454.5" rx="8" ry="12.5" />`;
    case "1":
      return `<path id="${id}" d="M${(cx - 5).toFixed(1)} 447L${(cx + 1).toFixed(1)} 442V467" />`;
    case "2":
      return `<path id="${id}" d="M${(cx - 7).toFixed(1)} 448A8 7.5 0 1 1 ${(cx + 7).toFixed(1)} 453L${(cx - 7).toFixed(1)} 467H${(cx + 8).toFixed(1)}" />`;
    case "3":
      return `<path id="${id}" d="M${(cx - 7).toFixed(1)} 445.5C${(cx - 4).toFixed(1)} 441.5 ${(cx + 7).toFixed(1)} 441.5 ${(cx + 7).toFixed(1)} 448C${(cx + 7).toFixed(1)} 452 ${(cx + 3).toFixed(1)} 454 ${(cx - 1).toFixed(1)} 454.5C${(cx + 4).toFixed(1)} 455 ${(cx + 8).toFixed(1)} 457.5 ${(cx + 8).toFixed(1)} 461.5C${(cx + 8).toFixed(1)} 467 ${(cx - 4).toFixed(1)} 468.5 ${(cx - 8).toFixed(1)} 464" />`;
    case "4":
      return `<path id="${id}" d="M${(cx + 5).toFixed(1)} 467V442L${(cx - 8).toFixed(1)} 459H${(cx + 8).toFixed(1)}" />`;
    case "5":
      return `<path id="${id}" d="M${(cx + 7).toFixed(1)} 442H${(cx - 6).toFixed(1)}L${(cx - 7).toFixed(1)} 453.5C${(cx - 3).toFixed(1)} 451 ${(cx + 8).toFixed(1)} 452 ${(cx + 8).toFixed(1)} 459.5C${(cx + 8).toFixed(1)} 466 ${(cx - 3).toFixed(1)} 468.5 ${(cx - 8).toFixed(1)} 464.5" />`;
    case "6":
      return `<path id="${id}" d="M${(cx + 6).toFixed(1)} 444C${(cx + 1).toFixed(1)} 440 ${(cx - 8).toFixed(1)} 444 ${(cx - 8).toFixed(1)} 456C${(cx - 8).toFixed(1)} 464 ${(cx - 3).toFixed(1)} 467 ${(cx + 1).toFixed(1)} 467C${(cx + 6).toFixed(1)} 467 ${(cx + 8).toFixed(1)} 463 ${(cx + 8).toFixed(1)} 459C${(cx + 8).toFixed(1)} 454 ${(cx + 4).toFixed(1)} 451.5 ${(cx - 1).toFixed(1)} 451.5C${(cx - 5).toFixed(1)} 451.5 ${(cx - 8).toFixed(1)} 454 ${(cx - 8).toFixed(1)} 458" />`;
    case "7":
      return `<path id="${id}" d="M${(cx - 8).toFixed(1)} 442H${(cx + 8).toFixed(1)}L${(cx - 2).toFixed(1)} 467" />`;
    case "8":
      return `<path id="${id}" d="M${cx.toFixed(1)} 454C${(cx - 6).toFixed(1)} 454 ${(cx - 7).toFixed(1)} 442 ${cx.toFixed(1)} 442C${(cx + 7).toFixed(1)} 442 ${(cx + 6).toFixed(1)} 454 ${cx.toFixed(1)} 454C${(cx - 7.5).toFixed(1)} 454 ${(cx - 8.5).toFixed(1)} 467 ${cx.toFixed(1)} 467C${(cx + 8.5).toFixed(1)} 467 ${(cx + 7.5).toFixed(1)} 454 ${cx.toFixed(1)} 454Z" />`;
    case "9":
      return `<path id="${id}" d="M${(cx - 6).toFixed(1)} 465C${(cx - 1).toFixed(1)} 469 ${(cx + 8).toFixed(1)} 465 ${(cx + 8).toFixed(1)} 453C${(cx + 8).toFixed(1)} 445 ${(cx + 3).toFixed(1)} 442 ${(cx - 1).toFixed(1)} 442C${(cx - 6).toFixed(1)} 442 ${(cx - 8).toFixed(1)} 446 ${(cx - 8).toFixed(1)} 450C${(cx - 8).toFixed(1)} 455 ${(cx - 4).toFixed(1)} 457.5 ${(cx + 1).toFixed(1)} 457.5C${(cx + 5).toFixed(1)} 457.5 ${(cx + 8).toFixed(1)} 455 ${(cx + 8).toFixed(1)} 451" />`;
    default:
      return "";
  }
}

/**
 * Build-time stroke-glyph version stamp renderer (Sprint 7 §6).
 * Generates inline SVG `<g id="version-stamp">` from `package.json` so `v12.9.0` paints at `0ms`.
 */
export function renderVersionStampSvg(versionRaw: string): string {
  const clean = versionRaw.trim().replace(/^v/i, "");
  const full = `v${clean}`;
  const major = `v${clean.split(".")[0] || "12"}`;
  const chars = [...full].filter((c) => /[v0-9.]/i.test(c));
  const widths = chars.map((c) => (c === "." ? VERSION_DOT_CELL_W : VERSION_GLYPH_CELL_W));
  const totalW = widths.reduce((a, b) => a + b, 0);
  let cursor = 505.14 - totalW / 2;
  const shapes: string[] = [];
  for (let i = 0; i < chars.length; i++) {
    const w = widths[i]!;
    const cx = cursor + w / 2;
    const svg = versionGlyphSvg(chars[i]!, cx, i);
    if (svg) shapes.push(`              ${svg}`);
    cursor += w;
  }
  return [
    `<g id="version-stamp" data-version="${major}" data-full-version="${full}" fill="none" stroke="#f3ede6" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">`,
    ...shapes,
    `            </g>`,
  ].join("\n");
}

export const SUN_MIN_EXPOSURE = 0.08;
export const SUN_PEAK_EXPOSURE = 0.86;
export const SUN_HORIZON_EXPOSURE_OFFSET = 1.192;
/** Exposure target at end of Beat 2 reveal (0.86 keeps sun steady while fading, preventing upward drift). */
export const SUN_REVEAL_TARGET_EXPOSURE = SUN_PEAK_EXPOSURE;
export const SUN_DIAMETER = 79.64; // 2 * 39.82

export const SKYLINE_TIER_THRESHOLDS = [0.18, 0.38, 0.58, 0.78] as const;
export const SKYLINE_TIER_RAMP = 0.2;
export const LIGHTHOUSE_LANTERN_THRESHOLD = 0.92;

export const PEAK_HOLD_SEC = 0.9;
export const PEAK_HOLD_REPEAT_SEC = 0.35;
export const MIN_FIRST_SUNRISE_MS = 2200;
export const MIN_REPEAT_SUNRISE_MS = 2200;
export const WORDMARK_FADE_SEC = 0.3;
export const VEIL_REVEAL_SEC = 0.7;
export const FIRST_LIGHT_WASH_SEC = 1.4;
export const REDUCED_REVEAL_SEC = 0.22;

export const BRAND_LOGO_VIEWBOX = {
  minY: -22,
  width: 1024,
  height: 496,
  horizonY: 263,
  horizonOffsetY: 285, // horizonY - minY
  horizonPct: 285 / 496,
  sunCenterX: 505.14,
  sunCenterXPct: 505.14 / 1024,
  sunRestY: 207.86,
  sunRadius: 39.82,
  sunDiameter: SUN_DIAMETER,
  sunRisePx: (SUN_PEAK_EXPOSURE - SUN_MIN_EXPOSURE) * SUN_DIAMETER,
  sunStartY: 207.86 + (SUN_HORIZON_EXPOSURE_OFFSET - SUN_MIN_EXPOSURE) * SUN_DIAMETER,
  sunPeakY: 207.86 + (SUN_HORIZON_EXPOSURE_OFFSET - SUN_PEAK_EXPOSURE) * SUN_DIAMETER,
} as const;

export type BrandIntroPhase = "P0" | "P1" | "P2" | "P3" | "P4";

export interface BrandIntroOptions {
  /** Pre-dawn hold duration in seconds (0 in live app after ready; 0.4 in cinema brand_intro). */
  preDawnSec?: number;
  /** Real loading progress [0..1] during P0 pre-dawn hold. */
  loadingProgress01?: number;
  /** If true, stays pinned in P0 pre-dawn hold regardless of tSec. */
  holding?: boolean;
  /** Honors prefers-reduced-motion with a 220 ms crossfade and zero sun motion. */
  reducedMotion?: boolean;
  /** Peak hold duration in seconds before veil begins dissolving (default 0.25 s; 0 under reduced motion). */
  peakHoldSec?: number;
  /** Veil dissolve duration in seconds after peak hold (default 0.70 s). */
  veilDurationSec?: number;
  /** Legacy total duration override (if supplied without veilDurationSec, sets veilDurationSec). */
  totalDurationSec?: number;
}

export interface BrandIntroFrame {
  phase: BrandIntroPhase;
  /** Time since reveal began (negative during P0 hold). */
  elapsedAfterReadySec: number;
  /** Sky & skyline veil opacity [0..1]. */
  veil: number;
  /** Retained for type compatibility; equals 1 - veil. */
  veilDrain01: number;
  /** Lit horizon hairline scaleX [0..1] during P0. */
  horizonGrow01: number;
  /** Horizon line opacity [0..1] (fades out with lockup after peak hold). */
  horizonOpacity: number;
  /** Legacy field (0 in pre-dawn · wordmark uses #f3ede6 directly). */
  embossOpacity: number;
  /** Visible fraction of the sun disc diameter above the horizon (0.08..0.86 during loading). */
  sunExposure: number;
  /** Sun disc Y coordinate in logo SVG space. */
  sunY: number;
  /** Sun disc vertical translateY offset relative to canonical rest position (88.56 -> 26.44 during load -> 0 at reveal). */
  sunTranslateY: number;
  /** Sun disc & rays opacity [0..1]. */
  sunOpacity: number;
  /** Scale [0..1] for each of the 5 rays [#ray-1..#ray-5]. */
  rayScale: [number, number, number, number, number];
  /** Dawn band opacity [0..1] (p^1.4 during load, fades with veil in reveal). */
  dawnBandOpacity: number;
  /** Dawn band vertical scale [0.6..1.0]. */
  dawnBandScaleY: number;
  /** Lit skyline tier opacities [tier1, tier2, tier3, tier4] sweeping outward from the sun. */
  skylineTierOpacity: [number, number, number, number];
  /** Harbour lighthouse lantern glow opacity [0..1] (catches at p >= 0.92). */
  lanternOpacity: number;
  /** Warm first-light wash multiplier [0..1] (250..1650 ms of reveal over live city). */
  firstLightWashOpacity: number;
  /** Legacy corona scale (1.0 steady; zero flash spike). */
  halo: number;
  /** Legacy dawn glow alpha [0..0.22] (bounded <= 0.22 for cinema compatibility, zero flash). */
  haloOpacity: number;
  /** Main ERiDU glyph opacity [0..1]. */
  glyphOpacity: number;
  /** Upper `project` wordmark opacity [0..0.7] (70% of glyphOpacity). */
  openOpacity: number;
  /** Per-glyph horizontal translateX in em for [E, R, i, D, U] (always 0, no jitter). */
  glyphDx: [number, number, number, number, number];
  /** Color mix [0..1] (always 1 in pre-dawn). */
  logoInkMix: number;
  /** Reveal progress [0..1] across the veil dissolve window. */
  flipProgress01: number;
  /** True once lockup has faded out (after peakHold + 300ms, or 220ms reduced motion). */
  settled: boolean;
  /** True once veil has faded completely (after peakHold + veilDuration, or 220ms reduced motion). */
  done: boolean;
}

export interface BrandOutroFrame {
  /** Lockup opacity [0..1]. */
  opacity: number;
  /** Subtle no-blur scrim opacity [0..1]. */
  scrimOpacity: number;
  /** Subtle scale settle (0.97 -> 1.0). */
  scale: number;
  /** Sun ray scale [0.92..1.0]. */
  rayScale: [number, number, number, number, number];
}

const DAWN_GLOW_MAX_ALPHA = 0.22;
const PROJECT_ALPHA_SCALE = 0.7;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const u = clamp01(t);
  return 1 - (1 - u) ** 3;
}

/** Sun disc exposed fraction above the horizon during loading: 0.08 at p=0 -> 0.86 at p=1. */
export function sunExposureForProgress(progress01: number): number {
  const p = clamp01(progress01);
  return SUN_MIN_EXPOSURE + (SUN_PEAK_EXPOSURE - SUN_MIN_EXPOSURE) * p;
}

/** Logo-unit translateY offset for a given disc exposure fraction. */
export function sunTranslateYForExposure(exposure: number): number {
  return (SUN_HORIZON_EXPOSURE_OFFSET - exposure) * SUN_DIAMETER;
}

/** Progressive ray scale [ray1..ray5] after half-rise: center first, then inner, then outer. */
export function rayScalesForProgress(progress01: number): [number, number, number, number, number] {
  const p = clamp01(progress01);
  const center = clamp01((p - 0.35) / 0.25);
  const inner = clamp01((p - 0.50) / 0.25);
  const outer = clamp01((p - 0.65) / 0.25);
  return [outer, inner, center, inner, outer];
}

/** Four skyline lit tiers sweeping outward from the sun (0 below threshold, 1 by threshold + 0.20). */
export function skylineTierOpacities(progress01: number): [number, number, number, number] {
  const p = clamp01(progress01);
  return [
    clamp01((p - SKYLINE_TIER_THRESHOLDS[0]) / SKYLINE_TIER_RAMP),
    clamp01((p - SKYLINE_TIER_THRESHOLDS[1]) / SKYLINE_TIER_RAMP),
    clamp01((p - SKYLINE_TIER_THRESHOLDS[2]) / SKYLINE_TIER_RAMP),
    clamp01((p - SKYLINE_TIER_THRESHOLDS[3]) / SKYLINE_TIER_RAMP),
  ];
}

/** Harbour lighthouse lantern catches last at p >= 0.92. */
export function lighthouseLanternOpacity(progress01: number): number {
  const p = clamp01(progress01);
  return clamp01((p - LIGHTHOUSE_LANTERN_THRESHOLD) / (1 - LIGHTHOUSE_LANTERN_THRESHOLD));
}

/** Horizontal dawn band opacity (p^1.4) and scaleY (0.6 -> 1.0). */
export function dawnBandForProgress(progress01: number): { opacity: number; scaleY: number } {
  const p = clamp01(progress01);
  return {
    opacity: p <= 0 ? 0 : Math.pow(p, 1.4),
    scaleY: 0.6 + 0.4 * p,
  };
}

/**
 * Pure deterministic evaluator for the Project ERiDU v12 rising-sun boot & arrival choreography (§3).
 * Identical results whether driven by live CSS/rAF or offline cinema storyboard time.
 */
export function brandIntroFrame(tSec: number, opts: BrandIntroOptions = {}): BrandIntroFrame {
  const safeT = Number.isFinite(tSec) ? tSec : 0;
  const preDawnSec = Math.max(0, opts.preDawnSec ?? 0);
  const t = safeT - preDawnSec;

  // Beat 1 (P0): Pre-dawn / loading hold
  if (opts.holding || t < 0) {
    const grow = opts.loadingProgress01 !== undefined
      ? clamp01(opts.loadingProgress01)
      : preDawnSec > 0 ? clamp01(safeT / preDawnSec) : 0;
    const exposure = opts.reducedMotion ? SUN_PEAK_EXPOSURE : sunExposureForProgress(grow);
    const translateY = opts.reducedMotion ? 0 : sunTranslateYForExposure(exposure);
    const rays: [number, number, number, number, number] = opts.reducedMotion
      ? [1, 1, 1, 1, 1]
      : rayScalesForProgress(grow);
    const dawn = dawnBandForProgress(opts.reducedMotion ? 1 : grow);
    const tiers: [number, number, number, number] = opts.reducedMotion
      ? [1, 1, 1, 1]
      : skylineTierOpacities(grow);
    const lantern = opts.reducedMotion ? 1 : lighthouseLanternOpacity(grow);

    return {
      phase: "P0",
      elapsedAfterReadySec: Math.min(0, t),
      veil: 1,
      veilDrain01: 0,
      horizonGrow01: grow,
      horizonOpacity: 1,
      embossOpacity: 0,
      sunExposure: exposure,
      sunY: BRAND_LOGO_VIEWBOX.sunRestY + translateY,
      sunTranslateY: translateY,
      sunOpacity: 1,
      rayScale: rays,
      dawnBandOpacity: dawn.opacity,
      dawnBandScaleY: dawn.scaleY,
      skylineTierOpacity: tiers,
      lanternOpacity: lantern,
      firstLightWashOpacity: 0,
      halo: 1,
      haloOpacity: DAWN_GLOW_MAX_ALPHA * dawn.opacity,
      glyphOpacity: 1,
      openOpacity: PROJECT_ALPHA_SCALE,
      glyphDx: [0, 0, 0, 0, 0],
      logoInkMix: 1,
      flipProgress01: 0,
      settled: false,
      done: false,
    };
  }

  // Reduced-motion reveal: static sun (no sun transform changes), 220 ms clean ease-out fade
  if (opts.reducedMotion) {
    const dur = Math.max(0.1, Math.min(REDUCED_REVEAL_SEC, opts.totalDurationSec ?? REDUCED_REVEAL_SEC));
    const u = easeOutCubic(t / dur);
    const remain = 1 - u;
    return {
      phase: u < 1 ? "P3" : "P4",
      elapsedAfterReadySec: t,
      veil: remain,
      veilDrain01: u,
      horizonGrow01: 1,
      horizonOpacity: remain,
      embossOpacity: 0,
      sunExposure: SUN_PEAK_EXPOSURE,
      sunY: BRAND_LOGO_VIEWBOX.sunRestY,
      sunTranslateY: 0,
      sunOpacity: remain,
      rayScale: [1, 1, 1, 1, 1],
      dawnBandOpacity: remain,
      dawnBandScaleY: 1,
      skylineTierOpacity: [1, 1, 1, 1],
      lanternOpacity: 1,
      firstLightWashOpacity: 0,
      halo: 1,
      haloOpacity: DAWN_GLOW_MAX_ALPHA * remain,
      glyphOpacity: remain,
      openOpacity: PROJECT_ALPHA_SCALE * remain,
      glyphDx: [0, 0, 0, 0, 0],
      logoInkMix: 1,
      flipProgress01: u,
      settled: u >= 1,
      done: t >= dur,
    };
  }

  // Beat 2 Reveal:
  //   0 .. peakHoldSec (250ms): Peak hold at 86% exposure, dawn band full, lantern lit
  //   peakHoldSec .. +300ms (250..550ms): Lockup & status fade; sun finishes rise to canonical rest
  //   peakHoldSec .. +700ms (250..950ms): Sky & skyline fade 1 -> 0 ease-out
  //   peakHoldSec .. +1400ms (250..1650ms): Thin warm first-light wash fades over live city
  const peakHold = Math.max(0, opts.peakHoldSec ?? PEAK_HOLD_SEC);
  const veilDur = Math.max(0.3, Math.min(1.0, opts.veilDurationSec ?? opts.totalDurationSec ?? VEIL_REVEAL_SEC));
  const afterHold = Math.max(0, t - peakHold);

  if (t < peakHold) {
    const peakTranslateY = sunTranslateYForExposure(SUN_PEAK_EXPOSURE);
    return {
      phase: "P2",
      elapsedAfterReadySec: t,
      veil: 1,
      veilDrain01: 0,
      horizonGrow01: 1,
      horizonOpacity: 1,
      embossOpacity: 0,
      sunExposure: SUN_PEAK_EXPOSURE,
      sunY: BRAND_LOGO_VIEWBOX.sunRestY + peakTranslateY,
      sunTranslateY: peakTranslateY,
      sunOpacity: 1,
      rayScale: [1, 1, 1, 1, 1],
      dawnBandOpacity: 1,
      dawnBandScaleY: 1,
      skylineTierOpacity: [1, 1, 1, 1],
      lanternOpacity: 1,
      firstLightWashOpacity: 0,
      halo: 1,
      haloOpacity: DAWN_GLOW_MAX_ALPHA,
      glyphOpacity: 1,
      openOpacity: PROJECT_ALPHA_SCALE,
      glyphDx: [0, 0, 0, 0, 0],
      logoInkMix: 1,
      flipProgress01: 0,
      settled: false,
      done: false,
    };
  }

  const veilEase = easeOutCubic(afterHold / veilDur);
  const veil = 1 - veilEase;
  const wordmarkEase = easeOutCubic(afterHold / WORDMARK_FADE_SEC);
  const wordmarkAlpha = 1 - wordmarkEase;
  const sunExposure = SUN_PEAK_EXPOSURE + (SUN_REVEAL_TARGET_EXPOSURE - SUN_PEAK_EXPOSURE) * wordmarkEase;
  const sunTranslateY = sunTranslateYForExposure(sunExposure);
  const firstLightWashOpacity = 1 - easeOutCubic(afterHold / FIRST_LIGHT_WASH_SEC);
  const phase: BrandIntroPhase = afterHold >= veilDur ? "P4" : afterHold >= WORDMARK_FADE_SEC ? "P3" : "P2";

  return {
    phase,
    elapsedAfterReadySec: t,
    veil,
    veilDrain01: veilEase,
    horizonGrow01: 1,
    horizonOpacity: wordmarkAlpha,
    embossOpacity: 0,
    sunExposure,
    sunY: BRAND_LOGO_VIEWBOX.sunRestY + sunTranslateY,
    sunTranslateY,
    sunOpacity: wordmarkAlpha,
    rayScale: [1, 1, 1, 1, 1],
    dawnBandOpacity: veil,
    dawnBandScaleY: 1,
    skylineTierOpacity: [1, 1, 1, 1],
    lanternOpacity: 1,
    firstLightWashOpacity,
    halo: 1,
    haloOpacity: DAWN_GLOW_MAX_ALPHA * veil,
    glyphOpacity: wordmarkAlpha,
    openOpacity: PROJECT_ALPHA_SCALE * wordmarkAlpha,
    glyphDx: [0, 0, 0, 0, 0],
    logoInkMix: 1,
    flipProgress01: veilEase,
    settled: afterHold >= WORDMARK_FADE_SEC,
    done: afterHold >= veilDur,
  };
}

/**
 * Pure deterministic evaluator for `brand_outro` shots (2.5s lockup over final skyline).
 */
export function brandOutroFrame(localSec: number, durationSec = 2.5): BrandOutroFrame {
  const safeDur = Math.max(0.5, Number.isFinite(durationSec) ? durationSec : 2.5);
  const t = Math.max(0, Math.min(safeDur, Number.isFinite(localSec) ? localSec : 0));
  const fadeIn = easeOutCubic(t / 0.55);
  const scale = 0.97 + 0.03 * fadeIn;
  const r = 0.92 + 0.08 * fadeIn;
  return {
    opacity: fadeIn,
    scrimOpacity: fadeIn,
    scale,
    rayScale: [r, r, 1, r, r],
  };
}
