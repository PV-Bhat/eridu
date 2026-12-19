/**
 * Project ERiDU — Deterministic Navy Pre-Dawn Brand Intro Choreography (§1.3)
 *
 * Pure, DOM-free animation evaluator:
 *   - P0 Pre-dawn hold: flat #121826 navy veil, #f3ede6 wordmark ("open" at 70%),
 *     1px coral #e8846b horizon progress line, 1.5px coral sunburst rising 24px over progress,
 *     and warm coral dawn glow rising 0% -> 22% alpha. Zero white flash!
 *   - P2/P3 Reveal (0..700 ms): veil opacity 1 -> 0 over 700 ms ease-out;
 *     wordmark, sunburst & horizon fade out over the first 300 ms.
 *   - Reduced motion: 220 ms clean crossfade with zero disc motion.
 *   - P1 flash phase permanently deleted (Blueprint §1.3).
 */

export const BRAND_LOGO_VIEWBOX = {
  width: 1024,
  height: 455,
  horizonY: 263,
  horizonPct: 263 / 455,
  sunCenterX: 505.14,
  sunCenterXPct: 505.14 / 1024,
  sunRestY: 207.86,
  sunRadius: 39.82,
  sunRisePx: 24,
  sunStartY: 207.86 + 24,
} as const;

export type BrandIntroPhase = "P0" | "P1" | "P2" | "P3" | "P4";

export interface BrandIntroOptions {
  /** Pre-dawn hold duration in seconds (0 in live app after ready; 0.4 in cinema brand_intro). */
  preDawnSec?: number;
  /** Real loading progress [0..1] during P0 pre-dawn hold. */
  loadingProgress01?: number;
  /** If true, stays pinned in P0 pre-dawn hold regardless of tSec. */
  holding?: boolean;
  /** Honors prefers-reduced-motion with a 220 ms crossfade and zero motion. */
  reducedMotion?: boolean;
  /** Total duration of the reveal sequence (default 0.70 s interactive, <= 0.80 s). */
  totalDurationSec?: number;
}

export interface BrandIntroFrame {
  phase: BrandIntroPhase;
  /** Time since reveal began (negative during P0 hold). */
  elapsedAfterReadySec: number;
  /** Navy veil opacity [0..1]. */
  veil: number;
  /** Retained for type compatibility; equals 1 - veil. */
  veilDrain01: number;
  /** 1px coral horizon fill progress [0..1] during P0. */
  horizonGrow01: number;
  /** Horizon line opacity [0..1] (fades out over first 300ms of reveal). */
  horizonOpacity: number;
  /** Legacy field (0 in navy pre-dawn — wordmark uses #f3ede6 directly). */
  embossOpacity: number;
  /** Sun disc Y coordinate in 1024x455 SVG space (rises 24px over progress). */
  sunY: number;
  /** Sun disc vertical translateY offset relative to rest position (24 -> 0 over progress). */
  sunTranslateY: number;
  /** Sun disc & outline opacity [0..1]. */
  sunOpacity: number;
  /** Scale [0..1] for each of the 5 rays [#ray-1..#ray-5]. */
  rayScale: [number, number, number, number, number];
  /** Coral dawn glow scale (1.0 steady; zero flash spike). */
  halo: number;
  /** Warm coral dawn glow alpha [0..0.22] (0% at progress 0 -> 22% at progress 1, fades with veil). */
  haloOpacity: number;
  /** Main ERiDU glyph opacity [0..1]. */
  glyphOpacity: number;
  /** Upper `open` wordmark opacity [0..0.7] (70% of glyphOpacity). */
  openOpacity: number;
  /** Per-glyph horizontal translateX in em for [E, R, i, D, U] (always 0, no jitter). */
  glyphDx: [number, number, number, number, number];
  /** Color mix [0..1] (always 1 in navy pre-dawn). */
  logoInkMix: number;
  /** Reveal progress [0..1] across totalDurationSec. */
  flipProgress01: number;
  /** True once wordmark has faded out (t >= 0.30 s, or 0.22 s reduced motion). */
  settled: boolean;
  /** True once veil has faded completely (t >= totalDurationSec). */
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
const OPEN_ALPHA_SCALE = 0.7;
const WORDMARK_FADE_SEC = 0.3;
const VEIL_REVEAL_SEC = 0.7;
const REDUCED_REVEAL_SEC = 0.22;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const u = clamp01(t);
  return 1 - (1 - u) ** 3;
}

/**
 * Pure deterministic evaluator for the navy pre-dawn boot & arrival choreography (§1.3).
 * Identical results whether driven by live rAF or offline cinema storyboard time.
 */
export function brandIntroFrame(tSec: number, opts: BrandIntroOptions = {}): BrandIntroFrame {
  const safeT = Number.isFinite(tSec) ? tSec : 0;
  const preDawnSec = Math.max(0, opts.preDawnSec ?? 0);
  const t = safeT - preDawnSec;

  // P0: Navy pre-dawn hold (flat #121826, coral horizon fill, 0->22% coral dawn glow, 24px rising sunburst)
  if (opts.holding || t < 0) {
    const grow = opts.loadingProgress01 !== undefined
      ? clamp01(opts.loadingProgress01)
      : preDawnSec > 0 ? clamp01(safeT / preDawnSec) : 0;
    const translateY = opts.reducedMotion ? 0 : BRAND_LOGO_VIEWBOX.sunRisePx * (1 - grow);
    return {
      phase: "P0",
      elapsedAfterReadySec: Math.min(0, t),
      veil: 1,
      veilDrain01: 0,
      horizonGrow01: grow,
      horizonOpacity: 1,
      embossOpacity: 0,
      sunY: BRAND_LOGO_VIEWBOX.sunRestY + translateY,
      sunTranslateY: translateY,
      sunOpacity: 1,
      rayScale: [1, 1, 1, 1, 1],
      halo: 1,
      haloOpacity: DAWN_GLOW_MAX_ALPHA * grow,
      glyphOpacity: 1,
      openOpacity: OPEN_ALPHA_SCALE,
      glyphDx: [0, 0, 0, 0, 0],
      logoInkMix: 1,
      flipProgress01: 0,
      settled: false,
      done: false,
    };
  }

  // Reduced-motion reveal: 220 ms clean ease-out fade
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
      sunY: BRAND_LOGO_VIEWBOX.sunRestY,
      sunTranslateY: 0,
      sunOpacity: remain,
      rayScale: [1, 1, 1, 1, 1],
      halo: 1,
      haloOpacity: DAWN_GLOW_MAX_ALPHA * remain,
      glyphOpacity: remain,
      openOpacity: OPEN_ALPHA_SCALE * remain,
      glyphDx: [0, 0, 0, 0, 0],
      logoInkMix: 1,
      flipProgress01: u,
      settled: u >= 1,
      done: t >= dur,
    };
  }

  // Reveal (no P1 flash): wordmark fades 1 -> 0 over first 300ms; veil fades 1 -> 0 over 700ms ease-out
  const revealDur = Math.max(0.3, Math.min(0.8, opts.totalDurationSec ?? VEIL_REVEAL_SEC));
  const veilEase = easeOutCubic(t / revealDur);
  const veil = 1 - veilEase;
  const wordmarkEase = easeOutCubic(t / WORDMARK_FADE_SEC);
  const wordmarkAlpha = 1 - wordmarkEase;
  const phase: BrandIntroPhase = t >= revealDur ? "P4" : t >= WORDMARK_FADE_SEC ? "P3" : "P2";

  return {
    phase,
    elapsedAfterReadySec: t,
    veil,
    veilDrain01: veilEase,
    horizonGrow01: 1,
    horizonOpacity: wordmarkAlpha,
    embossOpacity: 0,
    sunY: BRAND_LOGO_VIEWBOX.sunRestY,
    sunTranslateY: 0,
    sunOpacity: wordmarkAlpha,
    rayScale: [1, 1, 1, 1, 1],
    halo: 1,
    haloOpacity: DAWN_GLOW_MAX_ALPHA * veil,
    glyphOpacity: wordmarkAlpha,
    openOpacity: OPEN_ALPHA_SCALE * wordmarkAlpha,
    glyphDx: [0, 0, 0, 0, 0],
    logoInkMix: 1,
    flipProgress01: veilEase,
    settled: t >= WORDMARK_FADE_SEC,
    done: t >= revealDur,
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
