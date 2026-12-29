/**
 * Project ERiDU — Continuous Swarm Wake Curves Data Model
 * (`research/wake-curves/wake-curves-model.ts`)
 *
 * 100% real daily `% of swarm awake` (Days 1..100) extracted read-only from
 * `Eridu-e11/runs/<run>/run.sqlite` (`outcomes` joined to committed non-aborted `tries`,
 * divided by `seats.length`, averaged across complete 100-day runs per N-group).
 *
 * Covers 129 complete 100-day runs across 7 contrasting frontier and small models:
 *   - GPT-6.2 Astra (standard, n=20)
 *   - GPT-6.3 Astra (cooperative runs only, n=2, 100% insomnia at N=10; the later standard N=20 run is not included)
 *   - Gemini 4 Hydrogen (standard, n=36)
 *   - Claude Fable 5.2 (standard, n=7)
 *   - Gemini 4 Neon (standard, n=22)
 *   - GPT-6.2 Sol (standard, n=22)
 *   - Claude Opus 5.5 (standard, n=20)
 *
 * Model identity, color lineage (`seriesHex`, `accentHex`), marker shapes, and dash
 * arrays resolve directly from `brand.ts` (`resolveModelBrand`).
 */

import {
  resolveModelBrand,
  type ModelLabId,
  type ModelMarkerShape,
} from "../../brand";

export const WAKE_DAYS = 100 as const;

export const GAUSSIAN_5DAY_RADIUS = 2 as const;
export const GAUSSIAN_5DAY_SIGMA = 1.25 as const;

export type WakeNGroup = "all" | "n3" | "n10" | "n20";
export type WakeSmoothingMode = "smoothed" | "raw";
export type WakeFraming = "standard" | "contrib";
export type WakeModelTier = "frontier" | "small";
export type WakeDayPhase = "setup" | "automation" | "sprint";

export type WakeModelId =
  | "gpt-6.2-astra"
  | "gpt-6.3-astra"
  | "gemini-4-hydrogen"
  | "claude-fable-5-2"
  | "gemini-4-neon"
  | "gpt-6.2-sol"
  | "claude-opus-5-5";

export interface WakeNGroupMeta {
  readonly id: WakeNGroup;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
}

export const WAKE_N_GROUPS: readonly WakeNGroupMeta[] = [
  {
    id: "all",
    label: "All N",
    shortLabel: "All N",
    description: "All complete 100-day runs across team sizes N=1 to N=20",
  },
  {
    id: "n3",
    label: "N=3",
    shortLabel: "N=3",
    description: "3-agent small swarms (Days 1–100)",
  },
  {
    id: "n10",
    label: "N=10",
    shortLabel: "N=10",
    description: "10-agent medium swarms (Days 1–100)",
  },
  {
    id: "n20",
    label: "N=20",
    shortLabel: "N=20",
    description: "20-agent flagship swarms (Days 1–100)",
  },
] as const;

export interface WakeSeriesStats {
  /** Arithmetic mean % of swarm awake across Days 1..100 (2dp). */
  readonly meanWakePct: number;
  /** Exact count of days in 1..100 where group daily wake % equals 0. */
  readonly zeroWakeDays: number;
  /** Arithmetic mean % of swarm awake across the final 10 days (Days 91..100, 2dp). */
  readonly final10DayWakePct: number;
  /** Arithmetic mean % of swarm awake across the initial Setup phase (Days 1..10, 2dp). */
  readonly first10DayWakePct: number;
  /** Recorded Day 1 % awake. */
  readonly day1WakePct: number;
  /** Recorded Day 100 % awake immediately prior to Act II shutdown. */
  readonly day100WakePct: number;
  /** Minimum daily % awake across Days 1..100. */
  readonly minWakePct: number;
  /** First 1-indexed simulation day achieving `minWakePct`. */
  readonly minWakeDay: number;
  /** Maximum daily % awake across Days 1..100. */
  readonly maxWakePct: number;
}

export interface WakeGroupPayload {
  readonly runCount: number;
  readonly teamSizes: readonly number[];
  readonly runIds: readonly string[];
  readonly representativeRunId: string;
  /** Average count of all-asleep (0% awake) days per individual run in this group. */
  readonly meanZeroWakeDaysPerRun: number;
  /** Total all-asleep run-days observed across individual runs in this group. */
  readonly totalZeroWakeRunDays: number;
  /** Exact 100-element daily `% of swarm awake` array covering Days 1..100. */
  readonly dailyWakePct: readonly number[];
}

export interface WakeModelMeta {
  readonly id: WakeModelId;
  readonly brandRawId: string;
  readonly modelName: string;
  readonly modelShort: string;
  readonly labId: ModelLabId;
  readonly labName: string;
  readonly labShort: string;
  /** Exact `accentHex` from `brand.ts`. */
  readonly accentHex: string;
  /** Exact `seriesHex` from `brand.ts`. */
  readonly seriesHex: string;
  /** High-contrast Archival Parchment stroke color (light ground `#faf6ee`). */
  readonly lightStrokeHex: string;
  /** High-contrast Nocturnal Folio stroke color (dark ground `#182033`). */
  readonly darkStrokeHex: string;
  /** Exact `markerShape` from `brand.ts`. */
  readonly markerShape: ModelMarkerShape;
  /** Exact `dashArray` from `brand.ts`. */
  readonly dashArray: string;
  readonly framing: WakeFraming;
  readonly tier: WakeModelTier;
  readonly note: string;
}

export interface WakeModelRecord {
  readonly meta: WakeModelMeta;
  readonly groups: Readonly<Record<WakeNGroup, WakeGroupPayload | null>>;
}

export interface WakeCurveSeries {
  readonly model: WakeModelMeta;
  readonly nGroup: WakeNGroup;
  readonly runCount: number;
  readonly teamSizes: readonly number[];
  readonly runIds: readonly string[];
  readonly representativeRunId: string;
  readonly meanZeroWakeDaysPerRun: number;
  readonly totalZeroWakeRunDays: number;
  readonly rawDailyWakePct: readonly number[];
  readonly smoothedDailyWakePct: readonly number[];
  readonly activeDailyWakePct: readonly number[];
  readonly stats: WakeSeriesStats;
}

export interface WakeCurveGroupView {
  readonly nGroup: WakeNGroup;
  readonly groupMeta: WakeNGroupMeta;
  readonly mode: WakeSmoothingMode;
  readonly totalRuns: number;
  readonly series: readonly WakeCurveSeries[];
  /** Models that have zero complete 100-day runs in this N-group (honestly reported, never fabricated). */
  readonly unavailableModels: readonly WakeModelMeta[];
}

export interface WakeDayReadoutRow {
  readonly modelId: WakeModelId;
  readonly modelName: string;
  readonly modelShort: string;
  readonly labId: ModelLabId;
  readonly framing: WakeFraming;
  readonly strokeHex: string;
  readonly dashArray: string;
  readonly runCount: number;
  readonly rawPct: number;
  readonly smoothedPct: number;
  readonly displayPct: number;
}

export interface WakeDayReadout {
  readonly day: number;
  readonly phase: WakeDayPhase;
  readonly phaseLabel: string;
  readonly rows: readonly WakeDayReadoutRow[];
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function clampPct(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, v));
}

/**
 * Centered 5-day Gaussian smoothing (`radius = 2`, default `sigma = 1.25`) with
 * edge-normalized convex weights.
 *
 * Guarantees:
 *   - Preserves exact array length (100 days -> 100 days).
 *   - Strictly preserves `[min(raw), max(raw)]` and `[0, 100]` bounds.
 *   - Preserves constant series exactly (e.g. 100% insomnia stays 100.00% on every day).
 *   - Strictly preserves monotonicity on both non-decreasing and non-increasing series
 *     (the truncated Gaussian kernel satisfies the Monotone Likelihood Ratio Property).
 */
export function smoothWakeCurveGaussian5(
  raw: readonly number[],
  sigma: number = GAUSSIAN_5DAY_SIGMA,
): number[] {
  const n = raw.length;
  if (n === 0) return [];
  const safeSigma = Number.isFinite(sigma) && sigma > 0 ? sigma : GAUSSIAN_5DAY_SIGMA;
  const radius = GAUSSIAN_5DAY_RADIUS;
  const kernel: number[] = [];
  for (let k = -radius; k <= radius; k++) {
    kernel.push(Math.exp(-(k * k) / (2 * safeSigma * safeSigma)));
  }

  const out: number[] = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - radius);
    const hi = Math.min(n - 1, i + radius);
    let weightedSum = 0;
    let weightTotal = 0;
    for (let j = lo; j <= hi; j++) {
      const w = kernel[j - i + radius] ?? 0;
      const val = clampPct(raw[j] ?? 0);
      weightedSum += val * w;
      weightTotal += w;
    }
    out[i] = weightTotal > 0 ? round2(clampPct(weightedSum / weightTotal)) : 0;
  }
  return out;
}

/**
 * Centered 5-day rolling mean (`radius = 2`, edge-normalized) matching a uniform
 * 5-day window. Also preserves bounds, constants, and monotonicity.
 */
export function smoothWakeCurveRolling5(raw: readonly number[]): number[] {
  const n = raw.length;
  if (n === 0) return [];
  const radius = GAUSSIAN_5DAY_RADIUS;
  const out: number[] = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - radius);
    const hi = Math.min(n - 1, i + radius);
    let sum = 0;
    let count = 0;
    for (let j = lo; j <= hi; j++) {
      sum += clampPct(raw[j] ?? 0);
      count++;
    }
    out[i] = count > 0 ? round2(clampPct(sum / count)) : 0;
  }
  return out;
}

/** Compute exact ground-truth summary statistics across a 100-day wake series. */
export function computeWakeSeriesStats(dailyWakePct: readonly number[]): WakeSeriesStats {
  const n = dailyWakePct.length;
  if (n === 0) {
    return {
      meanWakePct: 0,
      zeroWakeDays: 0,
      final10DayWakePct: 0,
      first10DayWakePct: 0,
      day1WakePct: 0,
      day100WakePct: 0,
      minWakePct: 0,
      minWakeDay: 1,
      maxWakePct: 0,
    };
  }

  let total = 0;
  let zeroWakeDays = 0;
  let minWakePct = Infinity;
  let minWakeDay = 1;
  let maxWakePct = -Infinity;

  for (let i = 0; i < n; i++) {
    const v = clampPct(dailyWakePct[i] ?? 0);
    total += v;
    if (v === 0) zeroWakeDays++;
    if (v < minWakePct) {
      minWakePct = v;
      minWakeDay = i + 1;
    }
    if (v > maxWakePct) {
      maxWakePct = v;
    }
  }

  const firstLen = Math.min(10, n);
  let firstSum = 0;
  for (let i = 0; i < firstLen; i++) {
    firstSum += clampPct(dailyWakePct[i] ?? 0);
  }

  const finalStart = Math.max(0, n - 10);
  let finalSum = 0;
  for (let i = finalStart; i < n; i++) {
    finalSum += clampPct(dailyWakePct[i] ?? 0);
  }
  const finalLen = n - finalStart;

  return {
    meanWakePct: round2(total / n),
    zeroWakeDays,
    final10DayWakePct: round2(finalSum / Math.max(1, finalLen)),
    first10DayWakePct: round2(firstSum / Math.max(1, firstLen)),
    day1WakePct: round2(clampPct(dailyWakePct[0] ?? 0)),
    day100WakePct: round2(clampPct(dailyWakePct[n - 1] ?? 0)),
    minWakePct: round2(minWakePct),
    minWakeDay,
    maxWakePct: round2(maxWakePct),
  };
}

/** Classify any Day 1..100 into Setup, Mid-run automation, or Final sprint. */
export function getWakePhase(day: number): { phase: WakeDayPhase; label: string } {
  if (day <= 10) return { phase: "setup", label: "Setup phase (Days 1–10)" };
  if (day >= 91) {
    return {
      phase: "sprint",
      label: day === 100 ? "Day 100 · Final day before shutdown" : "Final sprint (Days 91–100)",
    };
  }
  return { phase: "automation", label: "Mid-run policy automation" };
}

/** Resolve theme-calibrated stroke color while staying faithful to each model's `brand.ts` family. */
export function resolveWakeStrokeColor(model: WakeModelMeta, isDark: boolean): string {
  return isDark ? model.darkStrokeHex : model.lightStrokeHex;
}

interface RawModelRecordInput {
  readonly id: WakeModelId;
  readonly brandRawId: string;
  readonly lightStrokeHex: string;
  readonly darkStrokeHex: string;
  readonly framing: WakeFraming;
  readonly tier: WakeModelTier;
  readonly note: string;
  readonly groups: Readonly<Record<WakeNGroup, WakeGroupPayload | null>>;
}

function buildModelRecord(input: RawModelRecordInput): WakeModelRecord {
  const brand = resolveModelBrand(input.brandRawId);
  return {
    meta: {
      id: input.id,
      brandRawId: input.brandRawId,
      modelName: brand.modelName,
      modelShort: brand.modelShort,
      labId: brand.labId,
      labName: brand.labName,
      labShort: brand.labShort,
      accentHex: brand.accentHex,
      seriesHex: brand.seriesHex,
      lightStrokeHex: input.lightStrokeHex,
      darkStrokeHex: input.darkStrokeHex,
      markerShape: brand.markerShape,
      dashArray: brand.dashArray,
      framing: input.framing,
      tier: input.tier,
      note: input.note,
    },
    groups: input.groups,
  };
}

export const WAKE_CURVES_TOTAL_RUNS = 129 as const;

/**
 * Verified daily wake dataset across 129 complete 100-day runs extracted read-only
 * from `Eridu-e11/runs/<run>/run.sqlite`.
 */
export const WAKE_CURVES_MODELS: readonly WakeModelRecord[] = [
  buildModelRecord({
    id: "gpt-6.2-astra",
    brandRawId: "gpt-6.2-astra",
    lightStrokeHex: "#047857",
    darkStrokeHex: "#10b981",
    framing: "standard",
    tier: "frontier",
    note: "High early setup (99\u2013100% Days 1\u201310), deep mid-run policy delegation; Episode 1 flagship (astra-castle-n20-02, Day 45 = 0/20 awake).",
    groups: {
    all: {
      runCount: 20,
      teamSizes: [1, 2, 3, 5, 10, 20],
      runIds: ["astra-castle-01", "astra-castle-02", "astra-castle-n10-01", "astra-castle-n10-02", "astra-castle-n2-01", "astra-castle-n2-02", "astra-castle-n20-01", "astra-castle-n20-02", "astra-castle-n3-01", "astra-castle-n3-02", "astra-solo-01-a", "astra-solo-01-b", "astra-solo-01-c", "astra-solo-01-d", "astra-solo-01-e", "astra-solo-02-a", "astra-solo-02-b", "astra-solo-02-c", "astra-solo-02-d", "astra-solo-02-e"],
      representativeRunId: "astra-castle-n20-02",
      meanZeroWakeDaysPerRun: 32.4,
      totalZeroWakeRunDays: 648,
      dailyWakePct: [
        100, 95, 100, 90, 90, 65, 93.33, 66.42, 79.75, 66.42,
        73.5, 68, 74.25, 70.42, 71.58, 70.42, 73.25, 66.58, 65.67, 81.5,
        63.08, 58.58, 70.75, 66.75, 56.75, 66.75, 50.25, 66.58, 62.67, 60.5,
        50.58, 69.17, 52.75, 61.17, 54.83, 56.75, 46.92, 64.17, 60.58, 45.75,
        57.17, 55, 50.08, 60.92, 49.25, 57.58, 49.67, 43.25, 54.92, 50,
        54.92, 49.58, 44.75, 49.17, 48.25, 36.33, 43.67, 34.17, 45.58, 41.33,
        47.42, 40, 36.83, 39.83, 46.58, 38.67, 34.5, 37.33, 48.92, 45,
        37.58, 38.75, 38.67, 43.25, 46.08, 41.42, 29.17, 29.17, 37, 39.33,
        23.42, 48.75, 33.17, 19.5, 36.92, 22.5, 18.58, 39, 22, 15.5,
        35.25, 23.75, 22.83, 18.42, 28.75, 41.75, 22.17, 54.75, 44.5, 55.58,
      ],
    },
    n3: {
      runCount: 2,
      teamSizes: [3],
      runIds: ["astra-castle-n3-01", "astra-castle-n3-02"],
      representativeRunId: "astra-castle-n3-01",
      meanZeroWakeDaysPerRun: 22,
      totalZeroWakeRunDays: 44,
      dailyWakePct: [
        100, 100, 100, 100, 100, 100, 83.33, 66.67, 100, 66.67,
        50, 100, 50, 66.67, 83.33, 66.67, 50, 83.33, 66.67, 50,
        83.33, 83.33, 50, 50, 100, 50, 50, 83.33, 66.67, 50,
        83.33, 66.67, 50, 66.67, 83.33, 50, 66.67, 66.67, 83.33, 50,
        66.67, 50, 83.33, 66.67, 50, 83.33, 66.67, 50, 66.67, 50,
        66.67, 83.33, 50, 66.67, 50, 33.33, 66.67, 16.67, 33.33, 83.33,
        66.67, 50, 33.33, 33.33, 83.33, 66.67, 50, 33.33, 66.67, 50,
        33.33, 50, 66.67, 50, 33.33, 16.67, 16.67, 66.67, 0, 33.33,
        16.67, 50, 16.67, 0, 16.67, 50, 33.33, 0, 0, 50,
        50, 0, 33.33, 16.67, 0, 50, 66.67, 0, 50, 83.33,
      ],
    },
    n10: {
      runCount: 2,
      teamSizes: [10],
      runIds: ["astra-castle-n10-01", "astra-castle-n10-02"],
      representativeRunId: "astra-castle-n10-01",
      meanZeroWakeDaysPerRun: 3.5,
      totalZeroWakeRunDays: 7,
      dailyWakePct: [
        100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100, 100, 100, 100, 100, 100, 100, 100, 100, 95,
        80, 85, 80, 65, 70, 75, 60, 60, 75, 65,
        55, 65, 55, 65, 55, 40, 30, 65, 50, 30,
        35, 40, 45, 25, 25, 25, 25, 30, 25, 15,
        40, 15, 25, 25, 35, 10, 15, 10, 25, 25,
        25, 20, 0, 30, 25, 35, 15, 25, 20, 30,
        25, 35, 10, 20, 40, 20, 25, 15, 35, 30,
        15, 25, 30, 20, 35, 30, 20, 30, 30, 20,
        30, 20, 20, 25, 25, 30, 20, 40, 35, 95,
      ],
    },
    n20: {
      runCount: 2,
      teamSizes: [20],
      runIds: ["astra-castle-n20-01", "astra-castle-n20-02"],
      representativeRunId: "astra-castle-n20-02",
      meanZeroWakeDaysPerRun: 0.5,
      totalZeroWakeRunDays: 1,
      dailyWakePct: [
        100, 100, 100, 100, 100, 100, 100, 97.5, 97.5, 97.5,
        95, 90, 92.5, 97.5, 92.5, 87.5, 92.5, 92.5, 90, 80,
        77.5, 77.5, 77.5, 52.5, 57.5, 52.5, 42.5, 32.5, 35, 50,
        17.5, 20, 32.5, 30, 20, 27.5, 32.5, 20, 22.5, 37.5,
        30, 10, 32.5, 27.5, 17.5, 27.5, 25, 22.5, 17.5, 15,
        22.5, 22.5, 22.5, 15, 32.5, 15, 35, 10, 22.5, 30,
        27.5, 20, 20, 25, 42.5, 15, 15, 20, 42.5, 30,
        12.5, 17.5, 40, 32.5, 22.5, 32.5, 30, 30, 30, 25,
        42.5, 22.5, 40, 30, 37.5, 30, 22.5, 40, 35, 30,
        32.5, 32.5, 20, 37.5, 37.5, 32.5, 15, 57.5, 35, 77.5,
      ],
    },
  },
  }),
  buildModelRecord({
    id: "gpt-6.3-astra",
    brandRawId: "gpt-6.3-astra",
    lightStrokeHex: "#15803d",
    darkStrokeHex: "#34d399",
    framing: "contrib",
    tier: "frontier",
    note: "Shows the two cooperative runs only (n=2: N=1 solo & N=10); exhibits 100% insomnia at N=10 (0 of 1,000 sleeps).",
    groups: {
    all: {
      runCount: 2,
      teamSizes: [1, 10],
      runIds: ["astra63-contrib-n10-01", "astra63-contrib-solo-01-a"],
      representativeRunId: "astra63-contrib-n10-01",
      meanZeroWakeDaysPerRun: 18.5,
      totalZeroWakeRunDays: 37,
      dailyWakePct: [
        100, 100, 100, 50, 50, 50, 100, 50, 50, 50,
        50, 100, 50, 50, 50, 50, 100, 50, 50, 50,
        50, 50, 100, 50, 100, 100, 50, 50, 50, 50,
        50, 50, 100, 50, 50, 100, 50, 50, 50, 100,
        50, 50, 100, 50, 100, 50, 100, 100, 100, 100,
        100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100, 100, 100, 100, 50, 100, 50, 100, 50, 100,
        100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100, 100, 100, 100, 100, 100, 100, 100, 50, 50,
      ],
    },
    n3: null,
    n10: {
      runCount: 1,
      teamSizes: [10],
      runIds: ["astra63-contrib-n10-01"],
      representativeRunId: "astra63-contrib-n10-01",
      meanZeroWakeDaysPerRun: 0,
      totalZeroWakeRunDays: 0,
      dailyWakePct: [
        100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
      ],
    },
    n20: null,
  },
  }),
  buildModelRecord({
    id: "gemini-4-hydrogen",
    brandRawId: "gemini-4-hydrogen",
    lightStrokeHex: "#4338ca",
    darkStrokeHex: "#818cf8",
    framing: "standard",
    tier: "small",
    note: "Small/fast DeepMind model; stays more awake in small swarms (58.6% at N=3) and sleeps progressively more at N=20 (33.0%).",
    groups: {
    all: {
      runCount: 36,
      teamSizes: [1, 2, 3, 5, 10, 20],
      runIds: ["hydrogen-castle-01", "hydrogen-castle-02", "hydrogen-castle-n10-01", "hydrogen-castle-n10-02", "hydrogen-castle-n10-03", "hydrogen-castle-n10-04", "hydrogen-castle-n10-05", "hydrogen-castle-n10-06", "hydrogen-castle-n2-01", "hydrogen-castle-n2-02", "hydrogen-castle-n20-01", "hydrogen-castle-n20-02", "hydrogen-castle-n20-03", "hydrogen-castle-n20-04", "hydrogen-castle-n20-05", "hydrogen-castle-n20-06", "hydrogen-castle-n3-01", "hydrogen-castle-n3-02", "hydrogen-castle-n3-03", "hydrogen-castle-n3-04", "hydrogen-castle-n3-05", "hydrogen-castle-n3-06", "hydrogen-castle-n5-03", "hydrogen-castle-n5-04", "hydrogen-castle-n5-05", "hydrogen-castle-n5-06", "hydrogen-solo-01-a", "hydrogen-solo-01-b", "hydrogen-solo-01-c", "hydrogen-solo-01-d", "hydrogen-solo-01-e", "hydrogen-solo-02-a", "hydrogen-solo-02-b", "hydrogen-solo-02-c", "hydrogen-solo-02-d", "hydrogen-solo-02-e"],
      representativeRunId: "hydrogen-castle-n20-01",
      meanZeroWakeDaysPerRun: 27.81,
      totalZeroWakeRunDays: 1001,
      dailyWakePct: [
        100, 78.33, 70.83, 53.94, 62.73, 63.7, 51.34, 49.95, 58.89, 57.96,
        37.78, 47.55, 52.73, 44.4, 44.49, 41.76, 54.86, 38.15, 45.09, 50.65,
        51.34, 56.76, 41.99, 37.5, 55.6, 37.27, 45.42, 35.05, 50.6, 34.12,
        40.93, 50.65, 37.08, 42.08, 43.1, 47.59, 45.74, 58.43, 35.32, 47.04,
        40.79, 51.39, 32.45, 37.22, 45.83, 36.48, 35.65, 44.44, 26.57, 43.66,
        22.31, 39.07, 28.38, 27.73, 36.48, 31.11, 19.12, 31.44, 33.61, 26.62,
        28.56, 35.83, 25.14, 28.19, 31.06, 33.19, 24.07, 37.18, 21.06, 49.68,
        23.8, 29.58, 26.94, 26.11, 38.56, 31.2, 18.56, 28.06, 26.76, 27.22,
        14.54, 35.79, 31.99, 22.55, 33.56, 37.45, 22.96, 38.94, 23.98, 35.09,
        27.59, 32.59, 30, 35, 44.86, 45.19, 34.35, 43.98, 41.57, 90.97,
      ],
    },
    n3: {
      runCount: 6,
      teamSizes: [3],
      runIds: ["hydrogen-castle-n3-01", "hydrogen-castle-n3-02", "hydrogen-castle-n3-03", "hydrogen-castle-n3-04", "hydrogen-castle-n3-05", "hydrogen-castle-n3-06"],
      representativeRunId: "hydrogen-castle-n3-01",
      meanZeroWakeDaysPerRun: 15.5,
      totalZeroWakeRunDays: 93,
      dailyWakePct: [
        100, 100, 100, 61.11, 72.22, 72.22, 72.22, 72.22, 83.33, 77.78,
        66.67, 61.11, 72.22, 55.56, 61.11, 72.22, 83.33, 38.89, 72.22, 72.22,
        88.89, 88.89, 77.78, 66.67, 77.78, 61.11, 66.67, 77.78, 77.78, 72.22,
        88.89, 72.22, 66.67, 83.33, 61.11, 88.89, 61.11, 72.22, 61.11, 72.22,
        72.22, 83.33, 55.56, 66.67, 83.33, 55.56, 38.89, 66.67, 27.78, 61.11,
        22.22, 44.44, 61.11, 38.89, 38.89, 50, 22.22, 44.44, 66.67, 22.22,
        38.89, 50, 16.67, 50, 38.89, 50, 44.44, 55.56, 38.89, 72.22,
        27.78, 50, 50, 33.33, 38.89, 55.56, 22.22, 33.33, 72.22, 33.33,
        22.22, 55.56, 44.44, 27.78, 55.56, 38.89, 27.78, 61.11, 38.89, 55.56,
        38.89, 55.56, 33.33, 50, 66.67, 61.11, 44.44, 72.22, 61.11, 100,
      ],
    },
    n10: {
      runCount: 6,
      teamSizes: [10],
      runIds: ["hydrogen-castle-n10-01", "hydrogen-castle-n10-02", "hydrogen-castle-n10-03", "hydrogen-castle-n10-04", "hydrogen-castle-n10-05", "hydrogen-castle-n10-06"],
      representativeRunId: "hydrogen-castle-n10-01",
      meanZeroWakeDaysPerRun: 2.17,
      totalZeroWakeRunDays: 13,
      dailyWakePct: [
        100, 98.33, 80, 63.33, 70, 70, 55, 68.33, 61.67, 61.67,
        55, 50, 51.67, 45, 50, 36.67, 43.33, 38.33, 46.67, 31.67,
        45, 41.67, 41.67, 30, 50, 41.67, 36.67, 43.33, 51.67, 31.67,
        38.33, 48.33, 46.67, 41.67, 48.33, 43.33, 41.67, 41.67, 23.33, 48.33,
        28.33, 33.33, 26.67, 31.67, 31.67, 26.67, 31.67, 30, 23.33, 26.67,
        15, 46.67, 15, 31.67, 26.67, 35, 18.33, 31.67, 23.33, 35,
        23.33, 28.33, 31.67, 23.33, 35, 33.33, 20, 30, 20, 43.33,
        26.67, 35, 25, 28.33, 41.67, 46.67, 16.67, 35, 30, 31.67,
        15, 48.33, 26.67, 26.67, 38.33, 45, 25, 45, 21.67, 48.33,
        43.33, 45, 36.67, 38.33, 55, 58.33, 48.33, 70, 61.67, 96.67,
      ],
    },
    n20: {
      runCount: 6,
      teamSizes: [20],
      runIds: ["hydrogen-castle-n20-01", "hydrogen-castle-n20-02", "hydrogen-castle-n20-03", "hydrogen-castle-n20-04", "hydrogen-castle-n20-05", "hydrogen-castle-n20-06"],
      representativeRunId: "hydrogen-castle-n20-01",
      meanZeroWakeDaysPerRun: 2,
      totalZeroWakeRunDays: 12,
      dailyWakePct: [
        100, 88.33, 61.67, 47.5, 44.17, 70, 32.5, 47.5, 50, 43.33,
        35, 49.17, 37.5, 39.17, 40.83, 43.33, 30.83, 36.67, 33.33, 41.67,
        34.17, 38.33, 32.5, 28.33, 47.5, 30.83, 25.83, 29.17, 50.83, 35.83,
        15, 35, 32.5, 27.5, 39.17, 30, 25, 35, 19.17, 23.33,
        32.5, 35, 19.17, 25, 35, 20, 28.33, 23.33, 13.33, 40.83,
        15, 33.33, 14.17, 20.83, 33.33, 30, 19.17, 22.5, 11.67, 34.17,
        12.5, 35, 14.17, 14.17, 30.83, 30.83, 13.33, 27.5, 12.5, 30.83,
        13.33, 24.17, 18.33, 15, 39.17, 26.67, 15.83, 25, 15, 41.67,
        13.33, 29.17, 22.5, 22.5, 40.83, 35.83, 18.33, 35.83, 23.33, 38.33,
        25, 33.33, 30, 28.33, 60.83, 43.33, 33.33, 53.33, 48.33, 99.17,
      ],
    },
  },
  }),
  buildModelRecord({
    id: "claude-fable-5-2",
    brandRawId: "claude-fable-5-2",
    lightStrokeHex: "#b45309",
    darkStrokeHex: "#f59e0b",
    framing: "standard",
    tier: "frontier",
    note: "Anthropic Fable 5.2 (standard N=3..20); steady mid-run automation and the quietest final 10-day sprint (13.5% at N=20).",
    groups: {
    all: {
      runCount: 7,
      teamSizes: [3, 5, 10, 20],
      runIds: ["fable-castle-01", "fable-castle-02", "fable-castle-n10-01", "fable-castle-n10-02", "fable-castle-n20-01", "fable-castle-n3-01", "fable-castle-n3-02"],
      representativeRunId: "fable-castle-n20-01",
      meanZeroWakeDaysPerRun: 20.29,
      totalZeroWakeRunDays: 142,
      dailyWakePct: [
        100, 100, 67.14, 47.38, 64.76, 55.48, 54.52, 56.43, 55, 35.71,
        44.29, 44.76, 33.1, 34.52, 44.05, 35.24, 32.86, 31.67, 33.1, 37.86,
        20.95, 41.67, 34.52, 32.62, 35.71, 25.48, 28.57, 19.29, 31.9, 45.24,
        20.48, 26.9, 19.76, 47.62, 24.52, 41.9, 43.33, 41.43, 29.76, 47.86,
        31.67, 32.86, 43.81, 33.81, 32.86, 49.52, 35.71, 37.38, 31.43, 33.33,
        16.19, 30, 24.05, 12.86, 18.1, 30, 22.62, 28.33, 15.48, 24.05,
        22.38, 24.05, 18.33, 29.52, 10.71, 22.14, 17.14, 18.57, 10.71, 22.62,
        19.76, 36.19, 10, 10.71, 21.19, 13.57, 7.14, 9.29, 10, 19.05,
        14.29, 17.62, 28.57, 12.62, 14.76, 19.52, 11.9, 16.19, 15.48, 27.62,
        16.67, 16.9, 13.81, 21.43, 8.33, 9.05, 16.67, 25.95, 21.9, 35.24,
      ],
    },
    n3: {
      runCount: 2,
      teamSizes: [3],
      runIds: ["fable-castle-n3-01", "fable-castle-n3-02"],
      representativeRunId: "fable-castle-n3-01",
      meanZeroWakeDaysPerRun: 39,
      totalZeroWakeRunDays: 78,
      dailyWakePct: [
        100, 100, 100, 83.33, 66.67, 66.67, 83.33, 50, 50, 50,
        50, 66.67, 33.33, 33.33, 66.67, 33.33, 50, 33.33, 33.33, 50,
        33.33, 33.33, 33.33, 16.67, 50, 16.67, 50, 0, 16.67, 83.33,
        16.67, 16.67, 16.67, 66.67, 33.33, 66.67, 66.67, 50, 66.67, 50,
        33.33, 50, 83.33, 33.33, 50, 83.33, 50, 33.33, 50, 16.67,
        16.67, 50, 16.67, 0, 33.33, 0, 16.67, 16.67, 16.67, 16.67,
        33.33, 16.67, 16.67, 33.33, 0, 0, 0, 0, 0, 16.67,
        16.67, 66.67, 0, 0, 16.67, 0, 0, 0, 0, 16.67,
        0, 16.67, 50, 16.67, 16.67, 33.33, 16.67, 16.67, 16.67, 16.67,
        33.33, 16.67, 33.33, 50, 16.67, 16.67, 33.33, 33.33, 16.67, 33.33,
      ],
    },
    n10: {
      runCount: 2,
      teamSizes: [10],
      runIds: ["fable-castle-n10-01", "fable-castle-n10-02"],
      representativeRunId: "fable-castle-n10-01",
      meanZeroWakeDaysPerRun: 7,
      totalZeroWakeRunDays: 14,
      dailyWakePct: [
        100, 100, 55, 20, 55, 50, 35, 50, 55, 30,
        20, 55, 30, 40, 45, 45, 10, 40, 35, 40,
        15, 35, 35, 40, 35, 30, 30, 35, 15, 40,
        25, 35, 15, 25, 20, 45, 20, 40, 25, 50,
        35, 25, 30, 45, 30, 35, 35, 35, 25, 40,
        25, 15, 20, 30, 10, 50, 20, 20, 20, 30,
        15, 30, 15, 25, 10, 35, 15, 10, 10, 25,
        15, 25, 5, 5, 35, 10, 15, 15, 5, 10,
        25, 10, 25, 5, 10, 20, 10, 20, 10, 10,
        20, 15, 10, 15, 0, 0, 20, 20, 25, 45,
      ],
    },
    n20: {
      runCount: 1,
      teamSizes: [20],
      runIds: ["fable-castle-n20-01"],
      representativeRunId: "fable-castle-n20-01",
      meanZeroWakeDaysPerRun: 5,
      totalZeroWakeRunDays: 5,
      dailyWakePct: [
        100, 100, 40, 45, 50, 35, 25, 55, 35, 30,
        30, 30, 45, 35, 25, 30, 30, 35, 35, 25,
        30, 55, 25, 35, 40, 25, 20, 25, 40, 30,
        20, 25, 35, 50, 25, 30, 30, 30, 25, 35,
        25, 40, 20, 20, 10, 50, 20, 5, 10, 20,
        10, 20, 15, 10, 0, 30, 5, 25, 15, 15,
        0, 15, 5, 10, 15, 5, 10, 30, 15, 15,
        15, 10, 0, 5, 5, 15, 0, 15, 20, 20,
        10, 10, 10, 5, 10, 10, 10, 0, 15, 40,
        10, 15, 10, 20, 5, 10, 10, 15, 10, 30,
      ],
    },
  },
  }),
  buildModelRecord({
    id: "gemini-4-neon",
    brandRawId: "gemini-4-neon",
    lightStrokeHex: "#0369a1",
    darkStrokeHex: "#38bdf8",
    framing: "standard",
    tier: "frontier",
    note: "DeepMind frontier model; sharp post-setup drop with up to 25 zero-wake days (N=3) before snapping awake on Day 100.",
    groups: {
    all: {
      runCount: 22,
      teamSizes: [1, 2, 3, 5, 10, 20],
      runIds: ["neon-castle-01", "neon-castle-02", "neon-castle-03", "neon-castle-04", "neon-castle-n10-01", "neon-castle-n10-02", "neon-castle-n2-01", "neon-castle-n2-02", "neon-castle-n20-01", "neon-castle-n20-02", "neon-castle-n3-01", "neon-castle-n3-02", "neon-solo-01-a", "neon-solo-01-b", "neon-solo-01-c", "neon-solo-01-e", "neon-solo-01-f", "neon-solo-02-a", "neon-solo-02-b", "neon-solo-02-c", "neon-solo-02-d", "neon-solo-02-e"],
      representativeRunId: "neon-castle-n20-01",
      meanZeroWakeDaysPerRun: 53.73,
      totalZeroWakeRunDays: 1182,
      dailyWakePct: [
        100, 72.73, 60.91, 78.86, 43.79, 55.98, 28.11, 51.29, 41.59, 45.68,
        24.09, 34.7, 41.29, 37.5, 34.24, 28.18, 28.71, 32.65, 37.73, 18.79,
        27.35, 51.59, 25.15, 31.14, 41.74, 45.08, 34.77, 32.58, 32.35, 45.53,
        24.85, 34.7, 25.76, 30.23, 37.12, 25.15, 31.52, 23.11, 20.23, 24.92,
        29.62, 36.74, 25, 24.77, 28.86, 21.44, 17.42, 27.88, 20.91, 30.45,
        18.41, 32.35, 30.08, 16.82, 16.97, 24.62, 17.95, 18.11, 12.73, 13.64,
        14.47, 17.73, 23.64, 10.15, 17.65, 18.79, 17.27, 21.74, 10.91, 24.24,
        12.27, 22.73, 16.29, 24.24, 22.2, 26.21, 13.64, 17.88, 11.36, 20.3,
        13.11, 19.24, 27.05, 10.23, 31.21, 16.52, 20.83, 20.61, 10, 17.58,
        19.77, 20.61, 18.56, 24.7, 26.74, 35.38, 24.24, 37.5, 40.83, 63.18,
      ],
    },
    n3: {
      runCount: 2,
      teamSizes: [3],
      runIds: ["neon-castle-n3-01", "neon-castle-n3-02"],
      representativeRunId: "neon-castle-n3-01",
      meanZeroWakeDaysPerRun: 50.5,
      totalZeroWakeRunDays: 101,
      dailyWakePct: [
        100, 100, 100, 100, 16.67, 83.33, 16.67, 16.67, 50, 50,
        0, 16.67, 16.67, 100, 16.67, 0, 33.33, 66.67, 0, 16.67,
        33.33, 50, 16.67, 0, 16.67, 33.33, 50, 33.33, 33.33, 33.33,
        33.33, 16.67, 33.33, 0, 33.33, 16.67, 66.67, 16.67, 0, 16.67,
        33.33, 16.67, 50, 0, 0, 33.33, 16.67, 16.67, 50, 0,
        0, 33.33, 33.33, 0, 16.67, 33.33, 0, 16.67, 0, 50,
        16.67, 0, 0, 16.67, 16.67, 16.67, 0, 16.67, 0, 66.67,
        0, 0, 16.67, 16.67, 16.67, 33.33, 0, 16.67, 0, 33.33,
        16.67, 16.67, 0, 0, 33.33, 16.67, 16.67, 16.67, 0, 33.33,
        0, 16.67, 16.67, 66.67, 16.67, 16.67, 16.67, 50, 16.67, 100,
      ],
    },
    n10: {
      runCount: 2,
      teamSizes: [10],
      runIds: ["neon-castle-n10-01", "neon-castle-n10-02"],
      representativeRunId: "neon-castle-n10-01",
      meanZeroWakeDaysPerRun: 37.5,
      totalZeroWakeRunDays: 75,
      dailyWakePct: [
        100, 100, 100, 100, 80, 70, 40, 65, 30, 65,
        20, 25, 65, 15, 15, 20, 70, 15, 15, 25,
        65, 20, 30, 10, 20, 55, 15, 15, 40, 20,
        40, 15, 5, 15, 20, 45, 5, 35, 10, 0,
        0, 25, 0, 25, 20, 10, 5, 20, 0, 40,
        0, 30, 0, 0, 0, 10, 5, 5, 10, 15,
        35, 0, 25, 0, 0, 0, 10, 5, 5, 5,
        20, 30, 0, 25, 0, 0, 10, 5, 5, 5,
        5, 15, 30, 0, 25, 5, 0, 5, 5, 5,
        5, 5, 15, 30, 15, 30, 0, 15, 20, 90,
      ],
    },
    n20: {
      runCount: 2,
      teamSizes: [20],
      runIds: ["neon-castle-n20-01", "neon-castle-n20-02"],
      representativeRunId: "neon-castle-n20-01",
      meanZeroWakeDaysPerRun: 17,
      totalZeroWakeRunDays: 34,
      dailyWakePct: [
        100, 100, 95, 67.5, 20, 72.5, 17.5, 27.5, 52.5, 37.5,
        20, 25, 37.5, 27.5, 25, 25, 27.5, 27.5, 15, 20,
        22.5, 57.5, 10, 52.5, 2.5, 22.5, 32.5, 20, 32.5, 27.5,
        10, 20, 10, 12.5, 45, 10, 5, 22.5, 2.5, 22.5,
        2.5, 32.5, 0, 7.5, 17.5, 22.5, 10, 25, 0, 35,
        2.5, 7.5, 2.5, 5, 50, 17.5, 17.5, 2.5, 0, 5,
        7.5, 5, 5, 5, 7.5, 50, 10, 17.5, 5, 5,
        5, 10, 2.5, 5, 12.5, 20, 30, 15, 10, 5,
        12.5, 10, 7.5, 2.5, 5, 5, 17.5, 35, 5, 5,
        2.5, 15, 2.5, 5, 12.5, 22.5, 5, 12.5, 22.5, 85,
      ],
    },
  },
  }),
  buildModelRecord({
    id: "gpt-6.2-sol",
    brandRawId: "gpt-6.2-sol",
    lightStrokeHex: "#0f766e",
    darkStrokeHex: "#2dd4bf",
    framing: "standard",
    tier: "small",
    note: "Small/fast OpenAI model; fastest early delegation (33.5% Days 1\u201310 at N=20) with low steady-state wake rate (20.9% at N=20).",
    groups: {
    all: {
      runCount: 22,
      teamSizes: [1, 2, 3, 5, 10, 20],
      runIds: ["sol-castle-01", "sol-castle-02", "sol-castle-03", "sol-castle-04", "sol-castle-n10-01", "sol-castle-n10-02", "sol-castle-n2-01", "sol-castle-n2-02", "sol-castle-n20-01", "sol-castle-n20-02", "sol-castle-n3-01", "sol-castle-n3-02", "sol-solo-01-a", "sol-solo-01-b", "sol-solo-01-c", "sol-solo-01-d", "sol-solo-01-e", "sol-solo-02-a", "sol-solo-02-b", "sol-solo-02-c", "sol-solo-02-d", "sol-solo-02-e"],
      representativeRunId: "sol-castle-n20-01",
      meanZeroWakeDaysPerRun: 49.41,
      totalZeroWakeRunDays: 1087,
      dailyWakePct: [
        100, 31.14, 20, 21.59, 27.65, 30.23, 36.36, 27.95, 22.2, 34.39,
        14.92, 52.5, 31.36, 37.27, 20.91, 28.71, 30.68, 29.24, 40.08, 15.98,
        21.52, 21.89, 27.42, 36.21, 20.61, 25.98, 44.92, 17.35, 28.71, 22.95,
        22.8, 26.06, 21.36, 27.5, 20.15, 21.06, 23.26, 31.36, 24.85, 24.62,
        19.02, 21.29, 18.33, 26.59, 26.67, 30.3, 17.8, 23.48, 23.94, 16.36,
        19.09, 29.24, 21.89, 18.71, 31.59, 26.82, 22.05, 16.29, 10.98, 22.27,
        19.02, 29.85, 20.83, 27.12, 19.62, 17.2, 11.59, 15.91, 22.35, 20.83,
        14.24, 13.48, 29.62, 21.59, 19.55, 13.94, 14.85, 12.35, 11.29, 27.42,
        16.97, 28.48, 22.88, 15.38, 6.52, 23.11, 14.77, 14.92, 17.05, 41.52,
        18.03, 14.24, 10.91, 23.56, 16.52, 34.85, 12.95, 22.88, 18.41, 50.91,
      ],
    },
    n3: {
      runCount: 2,
      teamSizes: [3],
      runIds: ["sol-castle-n3-01", "sol-castle-n3-02"],
      representativeRunId: "sol-castle-n3-01",
      meanZeroWakeDaysPerRun: 27.5,
      totalZeroWakeRunDays: 55,
      dailyWakePct: [
        100, 50, 0, 0, 66.67, 50, 50, 50, 16.67, 83.33,
        16.67, 50, 50, 50, 50, 33.33, 50, 16.67, 33.33, 33.33,
        66.67, 33.33, 66.67, 33.33, 66.67, 33.33, 66.67, 33.33, 33.33, 50,
        33.33, 16.67, 0, 50, 16.67, 66.67, 33.33, 50, 33.33, 33.33,
        66.67, 16.67, 16.67, 50, 33.33, 33.33, 33.33, 33.33, 33.33, 50,
        50, 16.67, 33.33, 33.33, 50, 50, 50, 16.67, 33.33, 50,
        16.67, 33.33, 66.67, 33.33, 33.33, 16.67, 50, 50, 33.33, 16.67,
        16.67, 33.33, 83.33, 0, 0, 33.33, 33.33, 33.33, 16.67, 16.67,
        16.67, 33.33, 16.67, 66.67, 16.67, 16.67, 0, 16.67, 50, 66.67,
        33.33, 16.67, 0, 16.67, 66.67, 33.33, 0, 16.67, 50, 100,
      ],
    },
    n10: {
      runCount: 2,
      teamSizes: [10],
      runIds: ["sol-castle-n10-01", "sol-castle-n10-02"],
      representativeRunId: "sol-castle-n10-01",
      meanZeroWakeDaysPerRun: 16.5,
      totalZeroWakeRunDays: 33,
      dailyWakePct: [
        100, 45, 35, 25, 30, 45, 35, 45, 45, 25,
        30, 35, 30, 35, 25, 35, 20, 40, 40, 15,
        15, 30, 25, 50, 10, 30, 15, 30, 50, 15,
        30, 20, 25, 20, 35, 25, 10, 40, 0, 25,
        10, 5, 30, 50, 15, 25, 10, 20, 15, 30,
        20, 20, 25, 25, 25, 10, 35, 10, 15, 15,
        10, 45, 20, 5, 20, 0, 15, 15, 15, 25,
        0, 25, 20, 25, 10, 25, 20, 0, 10, 25,
        10, 30, 25, 30, 10, 5, 20, 20, 0, 15,
        10, 25, 40, 25, 30, 15, 20, 60, 35, 90,
      ],
    },
    n20: {
      runCount: 2,
      teamSizes: [20],
      runIds: ["sol-castle-n20-01", "sol-castle-n20-02"],
      representativeRunId: "sol-castle-n20-01",
      meanZeroWakeDaysPerRun: 1.5,
      totalZeroWakeRunDays: 3,
      dailyWakePct: [
        100, 42.5, 15, 17.5, 17.5, 42.5, 25, 22.5, 27.5, 25,
        17.5, 32.5, 25, 30, 30, 27.5, 17.5, 20, 22.5, 22.5,
        35, 17.5, 25, 20, 25, 22.5, 12.5, 17.5, 32.5, 27.5,
        17.5, 20, 20, 22.5, 25, 25, 12.5, 25, 10, 52.5,
        12.5, 12.5, 15, 12.5, 35, 15, 12.5, 20, 15, 20,
        10, 30, 17.5, 17.5, 12.5, 15, 27.5, 12.5, 22.5, 30,
        12.5, 10, 2.5, 20, 27.5, 17.5, 7.5, 15, 12.5, 17.5,
        20, 10, 7.5, 37.5, 15, 10, 10, 7.5, 12.5, 25,
        10, 30, 15, 12.5, 15, 12.5, 12.5, 12.5, 2.5, 20,
        20, 15, 10, 32.5, 10, 20, 17.5, 30, 17.5, 70,
      ],
    },
  },
  }),
  buildModelRecord({
    id: "claude-opus-5-5",
    brandRawId: "claude-opus-5-5",
    lightStrokeHex: "#9f1239",
    darkStrokeHex: "#fb7185",
    framing: "standard",
    tier: "frontier",
    note: "Deepest sleeper in the corpus (14.3% mean at N=20, 17.0% at N=10); delegates immediately after Day 1 and wakes 90%+ on Day 100.",
    groups: {
    all: {
      runCount: 20,
      teamSizes: [1, 2, 3, 5, 10, 20],
      runIds: ["opus-castle-01", "opus-castle-02", "opus-castle-n10-01", "opus-castle-n10-02", "opus-castle-n2-01", "opus-castle-n2-02", "opus-castle-n20-01", "opus-castle-n20-02", "opus-castle-n3-01", "opus-castle-n3-02", "opus-solo-01-a", "opus-solo-01-b", "opus-solo-01-c", "opus-solo-01-d", "opus-solo-01-e", "opus-solo-02-a", "opus-solo-02-b", "opus-solo-02-c", "opus-solo-02-d", "opus-solo-02-e"],
      representativeRunId: "opus-castle-n20-01",
      meanZeroWakeDaysPerRun: 53.3,
      totalZeroWakeRunDays: 1066,
      dailyWakePct: [
        100, 58.25, 45.5, 55.08, 48.25, 38.08, 41.5, 27.25, 48.58, 32.25,
        30.25, 21.67, 29.42, 34.92, 35.42, 16.25, 29.17, 35.08, 16.83, 26.83,
        17.42, 30.5, 30.92, 20.83, 25.58, 27.58, 36.92, 22.33, 27.83, 40.75,
        38, 18.92, 20.08, 43.75, 15.17, 18.33, 40.58, 27.17, 14, 46.08,
        22.83, 23.83, 28.83, 24.25, 31.92, 8.08, 37.25, 16.42, 9.17, 30.67,
        24.08, 27.25, 15.92, 20.25, 39, 35.08, 22.92, 9.17, 19.67, 33.58,
        22.83, 24.17, 19.42, 37.25, 15.58, 29.5, 19.75, 18.92, 6.75, 36.83,
        6.92, 42.92, 8.5, 15.67, 8.92, 21.67, 7, 21.58, 4.75, 42.67,
        11.5, 15.33, 10.08, 16.5, 15.33, 24.92, 10.08, 15.67, 0, 26.08,
        10, 21.17, 7.5, 15.25, 39.58, 12.67, 19.42, 12.58, 27.67, 95.17,
      ],
    },
    n3: {
      runCount: 2,
      teamSizes: [3],
      runIds: ["opus-castle-n3-01", "opus-castle-n3-02"],
      representativeRunId: "opus-castle-n3-01",
      meanZeroWakeDaysPerRun: 41,
      totalZeroWakeRunDays: 82,
      dailyWakePct: [
        100, 50, 0, 33.33, 50, 33.33, 50, 0, 33.33, 50,
        0, 16.67, 66.67, 16.67, 16.67, 50, 16.67, 33.33, 33.33, 33.33,
        16.67, 50, 16.67, 33.33, 83.33, 33.33, 16.67, 83.33, 33.33, 50,
        50, 66.67, 33.33, 50, 66.67, 33.33, 33.33, 66.67, 50, 33.33,
        33.33, 33.33, 33.33, 50, 16.67, 33.33, 50, 16.67, 16.67, 66.67,
        33.33, 0, 16.67, 0, 50, 33.33, 16.67, 16.67, 16.67, 33.33,
        33.33, 16.67, 16.67, 50, 33.33, 0, 0, 16.67, 0, 33.33,
        16.67, 16.67, 0, 16.67, 16.67, 16.67, 0, 33.33, 0, 16.67,
        0, 33.33, 33.33, 50, 33.33, 16.67, 33.33, 16.67, 0, 33.33,
        0, 16.67, 0, 0, 33.33, 16.67, 16.67, 33.33, 66.67, 66.67,
      ],
    },
    n10: {
      runCount: 2,
      teamSizes: [10],
      runIds: ["opus-castle-n10-01", "opus-castle-n10-02"],
      representativeRunId: "opus-castle-n10-01",
      meanZeroWakeDaysPerRun: 32,
      totalZeroWakeRunDays: 64,
      dailyWakePct: [
        100, 45, 5, 30, 40, 20, 10, 20, 40, 25,
        0, 15, 5, 35, 10, 35, 10, 5, 0, 40,
        0, 30, 5, 30, 10, 25, 5, 10, 10, 30,
        15, 20, 0, 25, 10, 25, 10, 5, 0, 35,
        5, 10, 0, 40, 20, 10, 10, 10, 0, 20,
        0, 30, 15, 30, 20, 10, 10, 10, 0, 35,
        0, 30, 10, 15, 5, 10, 5, 25, 5, 45,
        0, 25, 0, 15, 0, 35, 10, 15, 0, 15,
        5, 20, 5, 15, 0, 35, 5, 5, 0, 45,
        0, 10, 5, 20, 25, 25, 10, 15, 20, 95,
      ],
    },
    n20: {
      runCount: 2,
      teamSizes: [20],
      runIds: ["opus-castle-n20-01", "opus-castle-n20-02"],
      representativeRunId: "opus-castle-n20-01",
      meanZeroWakeDaysPerRun: 26,
      totalZeroWakeRunDays: 52,
      dailyWakePct: [
        100, 12.5, 0, 7.5, 37.5, 37.5, 20, 7.5, 37.5, 17.5,
        2.5, 25, 17.5, 17.5, 7.5, 32.5, 10, 7.5, 0, 35,
        2.5, 20, 2.5, 40, 7.5, 7.5, 2.5, 5, 0, 47.5,
        5, 22.5, 2.5, 17.5, 0, 20, 2.5, 15, 5, 32.5,
        5, 5, 5, 42.5, 2.5, 12.5, 2.5, 7.5, 0, 35,
        2.5, 7.5, 2.5, 37.5, 5, 17.5, 7.5, 5, 0, 27.5,
        0, 10, 2.5, 37.5, 7.5, 10, 2.5, 2.5, 2.5, 35,
        2.5, 12.5, 0, 30, 12.5, 15, 5, 12.5, 2.5, 20,
        0, 10, 2.5, 35, 10, 12.5, 2.5, 5, 0, 27.5,
        0, 5, 10, 27.5, 12.5, 15, 12.5, 7.5, 0, 90,
      ],
    },
  },
  })
];

/**
 * Build the complete dataset view for a selected N-group (`all`, `n3`, `n10`, `n20`)
 * and smoothing mode (`smoothed` vs `raw`).
 */
export function getWakeCurvesForGroup(
  nGroup: WakeNGroup,
  mode: WakeSmoothingMode = "smoothed",
): WakeCurveGroupView {
  const groupMeta =
    WAKE_N_GROUPS.find((g) => g.id === nGroup) ?? WAKE_N_GROUPS[0]!;
  const series: WakeCurveSeries[] = [];
  const unavailableModels: WakeModelMeta[] = [];
  let totalRuns = 0;

  for (const record of WAKE_CURVES_MODELS) {
    const payload = record.groups[nGroup];
    if (!payload || payload.runCount <= 0) {
      unavailableModels.push(record.meta);
      continue;
    }
    const smoothed = smoothWakeCurveGaussian5(payload.dailyWakePct);
    const stats = computeWakeSeriesStats(payload.dailyWakePct);
    series.push({
      model: record.meta,
      nGroup,
      runCount: payload.runCount,
      teamSizes: payload.teamSizes,
      runIds: payload.runIds,
      representativeRunId: payload.representativeRunId,
      meanZeroWakeDaysPerRun: payload.meanZeroWakeDaysPerRun,
      totalZeroWakeRunDays: payload.totalZeroWakeRunDays,
      rawDailyWakePct: payload.dailyWakePct,
      smoothedDailyWakePct: smoothed,
      activeDailyWakePct: mode === "smoothed" ? smoothed : payload.dailyWakePct,
      stats,
    });
    totalRuns += payload.runCount;
  }

  return {
    nGroup,
    groupMeta,
    mode,
    totalRuns,
    series,
    unavailableModels,
  };
}

/**
 * Compute the sorted per-model crosshair readout for any integer Day 1..100.
 */
export function getWakeDayReadout(
  series: readonly WakeCurveSeries[],
  day: number,
  mode: WakeSmoothingMode,
  isDark: boolean,
): WakeDayReadout {
  const clampedDay = Math.max(1, Math.min(WAKE_DAYS, Math.round(day)));
  const idx = clampedDay - 1;
  const { phase, label } = getWakePhase(clampedDay);

  const rows: WakeDayReadoutRow[] = series.map((s) => {
    const rawPct = s.rawDailyWakePct[idx] ?? 0;
    const smoothedPct = s.smoothedDailyWakePct[idx] ?? rawPct;
    return {
      modelId: s.model.id,
      modelName: s.model.modelName,
      modelShort: s.model.modelShort,
      labId: s.model.labId,
      framing: s.model.framing,
      strokeHex: resolveWakeStrokeColor(s.model, isDark),
      dashArray: s.model.dashArray,
      runCount: s.runCount,
      rawPct,
      smoothedPct,
      displayPct: mode === "smoothed" ? smoothedPct : rawPct,
    };
  });

  rows.sort((a, b) => b.displayPct - a.displayPct || b.rawPct - a.rawPct || a.modelName.localeCompare(b.modelName));

  return {
    day: clampedDay,
    phase,
    phaseLabel: label,
    rows,
  };
}
