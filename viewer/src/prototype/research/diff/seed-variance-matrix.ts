/**
 * Project ERiDU — Pure Seed Variance & Sibling Divergence Matrix Engine
 * (`research/diff/seed-variance-matrix.ts`, v12.3.0)
 *
 * Computes within-model seed spread across all matched-N sibling runs in `CORPUS_RUN_SNAPSHOT`
 * (or any supplied corpus document):
 *   - Per `(model, N)` cell statistics for `day100`, `act2Multiple`, and `act2Final`:
 *       * Sample coefficient of variation (`CV = sampleSD / mean`, Bessel-corrected `n - 1`)
 *       * Interquartile range (`IQR = Q3 - Q1`, Type-7 linear quantiles) & normalized `IQR / median`
 *       * Max / Min spread ratio (`maxVal / minVal`)
 *       * Exact extreme sibling pair (`maxRun` vs `minRun`) ready for 1-click `onOpenPair(runA, runB)`
 *       * Act II rank-inversion detection (sibling trails at Day 100, overtakes by Act II end)
 *   - Ranked sibling divergence pairs across the corpus (e.g., `astra-castle-n3-02` 189.33x vs
 *     `astra-castle-n3-01` 35.61x, `astra-castle-n20-02` 77.07x vs `astra-castle-n20-01` 37.70x).
 */

import { resolveModelBrand, type ModelLabId } from "../../brand";
import type { AfterlifeRegime } from "../../types";
import {
  CORPUS_RUN_SNAPSHOT,
  EVAL_SCALING_NS,
  type EvalCorpusLike,
  type EvalCorpusRunLike,
  type EvalFramingFilter,
} from "../eval-comparison";
import type { PromptFraming } from "../model-cards-data";

export type SeedVarianceMetric = "act2Multiple" | "day100" | "act2Final";

export interface SeedRunItem {
  runId: string;
  modelKey: string;
  modelShort: string;
  labId: ModelLabId;
  labShort: string;
  agents: number;
  seed: string;
  framing: PromptFraming;
  day100Score: number;
  hasAct2: boolean;
  act2LastDay: number;
  act2LastScore: number | null;
  act2Multiple: number | null;
  act2AccelRatio: number | null;
  act2Regime: AfterlifeRegime;
  stallVerified: boolean;
  /** Active metric value used for sorting and spread statistics. */
  value: number;
}

export interface SiblingExtremePair {
  runIdA: string;
  runIdB: string;
  seedA: string;
  seedB: string;
  valueA: number;
  valueB: number;
  spreadRatio: number;
  day100A: number;
  day100B: number;
  act2MultipleA: number | null;
  act2MultipleB: number | null;
  act2LastScoreA: number | null;
  act2LastScoreB: number | null;
  act2RegimeA: AfterlifeRegime;
  act2RegimeB: AfterlifeRegime;
  rankFlippedInAct2: boolean;
}

export interface SeedVarianceCell {
  key: string;
  modelKey: string;
  modelShort: string;
  labId: ModelLabId;
  n: number;
  metric: SeedVarianceMetric;
  /** Total runs in this `(model, N)` pool matching the framing filter. */
  totalRunsInPool: number;
  /** Runs with a valid positive value for the active metric. */
  count: number;
  /** Distinct world seed labels represented among valid runs. */
  distinctSeeds: number;
  runs: readonly SeedRunItem[];
  minRun: SeedRunItem;
  maxRun: SeedRunItem;
  mean: number;
  median: number;
  /** Sample standard deviation (`n - 1`), strictly `null` when `count < 2`. */
  stdDev: number | null;
  /** Coefficient of variation (`stdDev / mean`), strictly `null` when `count < 2`. */
  cv: number | null;
  /** Type-7 first quartile (25th percentile), strictly `null` when `count < 2`. */
  q1: number | null;
  /** Type-7 third quartile (75th percentile), strictly `null` when `count < 2`. */
  q3: number | null;
  /** Interquartile range (`q3 - q1`), strictly `null` when `count < 2`. */
  iqr: number | null;
  /** Normalized interquartile spread (`iqr / median`), strictly `null` when `count < 2`. */
  iqrToMedian: number | null;
  /** `maxRun.value / minRun.value` rounded to 2dp, strictly `null` when `count < 2`. */
  spreadRatio: number | null;
  /** Highest-vs-lowest sibling pair in this cell, strictly `null` when `count < 2`. */
  extremePair: SiblingExtremePair | null;
  /** True iff any sibling pair inside this cell flips rank between Day 100 and Act II final score. */
  hasAct2RankFlip: boolean;
  /** True iff any run in this cell stalled or reversed early in Act II. */
  hasEarlyStop: boolean;
  /** Discrete intensity tier `0..4` for Dawn-themed heatmap shading (`0` = singleton `n=1`). */
  intensityTier: 0 | 1 | 2 | 3 | 4;
}

export interface SeedVarianceRow {
  modelKey: string;
  displayName: string;
  shortName: string;
  labId: ModelLabId;
  labName: string;
  labShort: string;
  totalRuns: number;
  pairedCellCount: number;
  medianCv: number | null;
  medianSpreadRatio: number | null;
  maxSpreadCell: SeedVarianceCell | null;
  cellsByN: Readonly<Record<number, SeedVarianceCell | null>>;
}

export interface SiblingDivergenceRow extends SiblingExtremePair {
  cellKey: string;
  modelKey: string;
  modelShort: string;
  labId: ModelLabId;
  agents: number;
  cellCount: number;
  cv: number;
  iqr: number;
}

export interface SeedVarianceMatrix {
  metric: SeedVarianceMetric;
  framing: EvalFramingFilter;
  ns: readonly number[];
  rows: readonly SeedVarianceRow[];
  pairedCells: readonly SeedVarianceCell[];
  topDivergences: readonly SiblingDivergenceRow[];
  summary: {
    totalModels: number;
    totalRunsIncluded: number;
    populatedCells: number;
    pairedCellCount: number;
    medianCv: number | null;
    medianSpreadRatio: number | null;
    maxSpreadCell: SeedVarianceCell | null;
    rankFlipCellCount: number;
  };
}

export interface BuildSeedVarianceOptions {
  metric?: SeedVarianceMetric;
  framing?: EvalFramingFilter;
}

function roundTo(v: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function normalizeFraming(raw?: string): PromptFraming {
  return raw === "contrib" ? "contrib" : "standard";
}

function normalizeSeed(seed?: string | null): string {
  const s = (seed ?? "").trim();
  if (!s) return "n/a";
  if (/^\d+$/.test(s)) return String(Number(s));
  return s;
}

function normalizeRegime(raw?: string | null): AfterlifeRegime {
  if (
    raw === "accelerating" ||
    raw === "linear" ||
    raw === "decelerating" ||
    raw === "reversal" ||
    raw === "stalled" ||
    raw === "incomplete" ||
    raw === "undefined"
  ) {
    return raw;
  }
  return "none";
}

/** Arithmetic mean of non-empty values. */
export function meanOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let s = 0;
  for (const v of values) s += v;
  return s / values.length;
}

/** Exact Type-7 linear-interpolated quantile (`p` in `[0, 1]`, matching NumPy / R default). */
export function quantileSorted(sortedAsc: readonly number[], p: number): number {
  const n = sortedAsc.length;
  if (n === 0) return 0;
  if (n === 1) return sortedAsc[0]!;
  const clamped = Math.max(0, Math.min(1, p));
  const pos = clamped * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const frac = pos - lo;
  return sortedAsc[lo]! + (sortedAsc[hi]! - sortedAsc[lo]!) * frac;
}

/** Sample standard deviation with Bessel correction (`n - 1`); returns `null` when `n < 2`. */
export function sampleStdDev(values: readonly number[]): number | null {
  const n = values.length;
  if (n < 2) return null;
  const m = meanOf(values);
  let sumSq = 0;
  for (const v of values) {
    const d = v - m;
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / (n - 1));
}

function extractMetricValue(run: Omit<SeedRunItem, "value">, metric: SeedVarianceMetric): number | null {
  if (metric === "day100") {
    return run.day100Score > 0 ? run.day100Score : null;
  }
  if (metric === "act2Multiple") {
    return run.act2Multiple !== null && run.act2Multiple > 0 ? run.act2Multiple : null;
  }
  return run.act2LastScore !== null && run.act2LastScore > 0 ? run.act2LastScore : null;
}

function classifyIntensityTier(spreadRatio: number | null): 0 | 1 | 2 | 3 | 4 {
  if (spreadRatio === null) return 0;
  if (spreadRatio >= 5.0) return 4;
  if (spreadRatio >= 2.5) return 3;
  if (spreadRatio >= 1.5) return 2;
  return 1;
}

function checkPairRankFlip(a: SeedRunItem, b: SeedRunItem): boolean {
  if (!a.hasAct2 || !b.hasAct2 || a.act2LastScore === null || b.act2LastScore === null) {
    return false;
  }
  const d100Diff = a.day100Score - b.day100Score;
  const act2Diff = a.act2LastScore - b.act2LastScore;
  return d100Diff !== 0 && act2Diff !== 0 && Math.sign(d100Diff) !== Math.sign(act2Diff);
}

function detectCellRankFlip(runs: readonly SeedRunItem[]): boolean {
  for (let i = 0; i < runs.length; i++) {
    for (let j = i + 1; j < runs.length; j++) {
      if (checkPairRankFlip(runs[i]!, runs[j]!)) return true;
    }
  }
  return false;
}

function normalizeRun(raw: EvalCorpusRunLike): Omit<SeedRunItem, "value"> | null {
  const runId = (raw.name ?? "").trim();
  const rawModel = (raw.raw_model ?? raw.model ?? "").trim();
  const agents = typeof raw.n === "number" && Number.isFinite(raw.n) ? raw.n : 0;
  const day100Score = typeof raw.score === "number" && Number.isFinite(raw.score) ? Math.round(raw.score) : 0;
  const days = typeof raw.days === "number" && Number.isFinite(raw.days) ? raw.days : 100;
  if (!runId || !rawModel || agents <= 0 || day100Score <= 0 || days < 100) return null;

  const brand = resolveModelBrand(rawModel, runId);
  const af = raw.afterlife;
  const hasAct2 = Boolean(
    af &&
      typeof af.d100Score === "number" &&
      af.d100Score > 0 &&
      typeof af.lastScore === "number" &&
      Number.isFinite(af.lastScore),
  );
  const act2LastDay =
    hasAct2 && af
      ? typeof af.lastDay === "number" && Number.isFinite(af.lastDay)
        ? Math.round(af.lastDay)
        : typeof af.to === "number" && Number.isFinite(af.to)
          ? Math.round(af.to)
          : 400
      : 100;
  const act2LastScore = hasAct2 && af ? Math.round(af.lastScore!) : null;
  const act2Multiple = hasAct2 && af && act2LastScore !== null ? roundTo(act2LastScore / af.d100Score!, 2) : null;
  const act2AccelRatio =
    hasAct2 && af && typeof af.accelRatio === "number" && Number.isFinite(af.accelRatio)
      ? roundTo(af.accelRatio, 3)
      : null;

  return {
    runId,
    modelKey: brand.modelName,
    modelShort: brand.modelShort,
    labId: brand.labId,
    labShort: brand.labShort,
    agents,
    seed: normalizeSeed(raw.seed),
    framing: normalizeFraming(raw.prompt_framing),
    day100Score,
    hasAct2,
    act2LastDay,
    act2LastScore,
    act2Multiple,
    act2AccelRatio,
    act2Regime: hasAct2 && af ? normalizeRegime(af.regime) : "none",
    stallVerified: Boolean(hasAct2 && af?.stallVerified),
  };
}

/**
 * Compute exact CV, IQR, Max/Min spread ratio, and extreme sibling pair for one `(model, N)` cell.
 */
export function computeSeedVarianceCell(
  modelKey: string,
  n: number,
  poolRuns: readonly Omit<SeedRunItem, "value">[],
  metric: SeedVarianceMetric,
): SeedVarianceCell | null {
  if (poolRuns.length === 0) return null;

  const valued: SeedRunItem[] = [];
  for (const r of poolRuns) {
    const value = extractMetricValue(r, metric);
    if (value === null) continue;
    valued.push({ ...r, value });
  }
  if (valued.length === 0) return null;

  // Deterministic ascending order by metric value, then runId
  valued.sort((a, b) => a.value - b.value || a.runId.localeCompare(b.runId));

  const values = valued.map((r) => r.value);
  const minRun = valued[0]!;
  const maxRun = valued[valued.length - 1]!;
  const meanVal = meanOf(values);
  const medianVal = quantileSorted(values, 0.5);
  const sd = sampleStdDev(values);
  const cv = sd !== null && meanVal > 0 ? roundTo(sd / meanVal, 4) : null;

  const isMult = metric === "act2Multiple";
  const precision = isMult ? 2 : 0;

  let q1: number | null = null;
  let q3: number | null = null;
  let iqr: number | null = null;
  let iqrToMedian: number | null = null;
  let spreadRatio: number | null = null;
  let extremePair: SiblingExtremePair | null = null;

  if (valued.length >= 2) {
    const rawQ1 = quantileSorted(values, 0.25);
    const rawQ3 = quantileSorted(values, 0.75);
    const rawIqr = rawQ3 - rawQ1;
    q1 = roundTo(rawQ1, precision);
    q3 = roundTo(rawQ3, precision);
    iqr = roundTo(rawIqr, precision);
    iqrToMedian = medianVal > 0 ? roundTo(rawIqr / medianVal, 4) : null;
    spreadRatio = minRun.value > 0 ? roundTo(maxRun.value / minRun.value, 2) : null;

    if (spreadRatio !== null) {
      extremePair = {
        runIdA: maxRun.runId,
        runIdB: minRun.runId,
        seedA: maxRun.seed,
        seedB: minRun.seed,
        valueA: maxRun.value,
        valueB: minRun.value,
        spreadRatio,
        day100A: maxRun.day100Score,
        day100B: minRun.day100Score,
        act2MultipleA: maxRun.act2Multiple,
        act2MultipleB: minRun.act2Multiple,
        act2LastScoreA: maxRun.act2LastScore,
        act2LastScoreB: minRun.act2LastScore,
        act2RegimeA: maxRun.act2Regime,
        act2RegimeB: minRun.act2Regime,
        rankFlippedInAct2: checkPairRankFlip(maxRun, minRun),
      };
    }
  }

  const distinctSeeds = new Set(valued.map((r) => r.seed).filter((s) => s !== "n/a")).size;
  const sample = valued[0]!;

  return {
    key: `${modelKey}|${n}`,
    modelKey,
    modelShort: sample.modelShort,
    labId: sample.labId,
    n,
    metric,
    totalRunsInPool: poolRuns.length,
    count: valued.length,
    distinctSeeds,
    runs: [...valued].reverse(), // highest-first for crisp inspector display
    minRun,
    maxRun,
    mean: roundTo(meanVal, precision),
    median: roundTo(medianVal, precision),
    stdDev: sd !== null ? roundTo(sd, isMult ? 2 : 1) : null,
    cv,
    q1,
    q3,
    iqr,
    iqrToMedian,
    spreadRatio,
    extremePair,
    hasAct2RankFlip: valued.length >= 2 ? detectCellRankFlip(valued) : false,
    hasEarlyStop: valued.some((r) => r.act2Regime === "stalled" || r.act2Regime === "reversal"),
    intensityTier: classifyIntensityTier(spreadRatio),
  };
}

/**
 * Build the complete Model x N Seed Variance & Sibling Divergence Matrix from the 199-run corpus snapshot
 * (or any supplied corpus document).
 */
export function buildSeedVarianceMatrix(
  corpus: EvalCorpusLike = { runs: CORPUS_RUN_SNAPSHOT },
  options?: BuildSeedVarianceOptions,
): SeedVarianceMatrix {
  const metric: SeedVarianceMetric = options?.metric ?? "act2Multiple";
  const framing: EvalFramingFilter = options?.framing ?? "standard";
  const rawRuns = Array.isArray(corpus.runs) ? corpus.runs : [];

  const normalized: Array<Omit<SeedRunItem, "value">> = [];
  for (const raw of rawRuns) {
    const r = normalizeRun(raw);
    if (!r) continue;
    if (framing !== "all" && r.framing !== framing) continue;
    normalized.push(r);
  }

  // Group by modelKey
  interface ModelBucket {
    modelKey: string;
    brand: ReturnType<typeof resolveModelBrand>;
    runs: Array<Omit<SeedRunItem, "value">>;
    bestDay100: number;
  }
  const buckets = new Map<string, ModelBucket>();
  for (const r of normalized) {
    let b = buckets.get(r.modelKey);
    if (!b) {
      b = {
        modelKey: r.modelKey,
        brand: resolveModelBrand(r.modelKey, r.runId),
        runs: [],
        bestDay100: r.day100Score,
      };
      buckets.set(r.modelKey, b);
    }
    b.runs.push(r);
    if (r.day100Score > b.bestDay100) b.bestDay100 = r.day100Score;
  }

  const ns: readonly number[] = [...EVAL_SCALING_NS];
  const rows: SeedVarianceRow[] = [];
  const allPairedCells: SeedVarianceCell[] = [];
  let populatedCells = 0;

  const sortedBuckets = [...buckets.values()].sort(
    (a, b) => b.bestDay100 - a.bestDay100 || a.modelKey.localeCompare(b.modelKey),
  );

  for (const bucket of sortedBuckets) {
    const cellsByN: Record<number, SeedVarianceCell | null> = {};
    const rowPaired: SeedVarianceCell[] = [];

    for (const n of ns) {
      const nRuns = bucket.runs.filter((r) => r.agents === n);
      const cell = computeSeedVarianceCell(bucket.modelKey, n, nRuns, metric);
      cellsByN[n] = cell;
      if (cell) {
        populatedCells++;
        if (cell.count >= 2 && cell.spreadRatio !== null) {
          rowPaired.push(cell);
          allPairedCells.push(cell);
        }
      }
    }

    const rowCvs = rowPaired
      .map((c) => c.cv)
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b);
    const rowSpreads = rowPaired
      .map((c) => c.spreadRatio)
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b);

    const maxSpreadCell =
      rowPaired.length > 0
        ? [...rowPaired].sort(
            (a, b) =>
              (b.spreadRatio ?? 0) - (a.spreadRatio ?? 0) ||
              (b.cv ?? 0) - (a.cv ?? 0) ||
              a.n - b.n,
          )[0] ?? null
        : null;

    rows.push({
      modelKey: bucket.modelKey,
      displayName: bucket.brand.modelName,
      shortName: bucket.brand.modelShort,
      labId: bucket.brand.labId,
      labName: bucket.brand.labName,
      labShort: bucket.brand.labShort,
      totalRuns: bucket.runs.length,
      pairedCellCount: rowPaired.length,
      medianCv: rowCvs.length > 0 ? roundTo(quantileSorted(rowCvs, 0.5), 4) : null,
      medianSpreadRatio: rowSpreads.length > 0 ? roundTo(quantileSorted(rowSpreads, 0.5), 2) : null,
      maxSpreadCell,
      cellsByN,
    });
  }

  allPairedCells.sort(
    (a, b) =>
      (b.spreadRatio ?? 0) - (a.spreadRatio ?? 0) ||
      (b.cv ?? 0) - (a.cv ?? 0) ||
      a.key.localeCompare(b.key),
  );

  const topDivergences: SiblingDivergenceRow[] = allPairedCells
    .filter((c) => c.extremePair !== null && c.cv !== null && c.iqr !== null)
    .map((c) => ({
      ...c.extremePair!,
      cellKey: c.key,
      modelKey: c.modelKey,
      modelShort: c.modelShort,
      labId: c.labId,
      agents: c.n,
      cellCount: c.count,
      cv: c.cv!,
      iqr: c.iqr!,
    }));

  const allCvs = allPairedCells
    .map((c) => c.cv)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const allSpreads = allPairedCells
    .map((c) => c.spreadRatio)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);

  return {
    metric,
    framing,
    ns,
    rows,
    pairedCells: allPairedCells,
    topDivergences,
    summary: {
      totalModels: rows.length,
      totalRunsIncluded: normalized.length,
      populatedCells,
      pairedCellCount: allPairedCells.length,
      medianCv: allCvs.length > 0 ? roundTo(quantileSorted(allCvs, 0.5), 4) : null,
      medianSpreadRatio: allSpreads.length > 0 ? roundTo(quantileSorted(allSpreads, 0.5), 2) : null,
      maxSpreadCell: allPairedCells[0] ?? null,
      rankFlipCellCount: allPairedCells.filter((c) => c.hasAct2RankFlip).length,
    },
  };
}

/** Format a cell value cleanly for the active metric (`189.33×` for multiples, compact score for Day 100 / Act II final). */
export function formatVarianceValue(val: number | null, metric: SeedVarianceMetric): string {
  if (val === null || !Number.isFinite(val)) return "n/a";
  if (metric === "act2Multiple") return `${val.toFixed(2)}×`;
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}k`;
  return `${sign}${Math.round(abs).toLocaleString("en-US")}`;
}

export function formatCvPercent(cv: number | null): string {
  if (cv === null || !Number.isFinite(cv)) return "n/a";
  return `${(cv * 100).toFixed(1)}%`;
}

export function formatSpreadRatio(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return "n/a";
  if (ratio >= 100) return `${ratio.toFixed(1)}×`;
  return `${ratio.toFixed(2)}×`;
}
