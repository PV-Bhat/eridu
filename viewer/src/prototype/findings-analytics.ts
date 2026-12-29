/**
 * Project ERiDU — Pure Empirical Findings Analytics Engine
 *
 * Computes publication-accurate data structures for all frontier-lab research figures:
 *   1. Log-Scale Team Scaling across the FULL spectrum N ∈ {1, 2, 3, 5, 10, 20}
 *   2. Swarm Synergy & Coordination Tax (σ = per-agent swarm output ÷ solo baseline)
 *      with world-matched arithmetic & median estimators + StewardCastle mechanical control
 *   3. Prompt Framing Differences (Standard collective objective vs. Cooperative-Contribution
 *      personal attribution framing `fp=840d438b...`) across matched (Model, N) cells
 */

import type { ModelLabId, ModelMarkerShape } from "./brand";

export type PromptFramingKind = "standard" | "contrib";

export const FULL_SCALING_NS = [1, 2, 3, 5, 10, 20] as const;
export const MULTI_AGENT_NS = [2, 3, 5, 10, 20] as const;

/** Verified StewardCastle deterministic bot per-agent scaling ratios vs N=1 (ERiDU v11.2 Report §3.4, 2-seed pool). */
export const DEFAULT_STEWARD_CASTLE_BOT_REF: Readonly<Record<number, number>> = {
  1: 1.0,
  2: 1.0483,
  3: 1.058,
  5: 1.0618,
  10: 1.0667,
  20: 1.0689,
};

export interface AnalyticsRunInput {
  id: string;
  name: string;
  labId: ModelLabId;
  labName: string;
  modelName: string;
  modelShort: string;
  seriesHex: string;
  labColor: string;
  markerShape: ModelMarkerShape;
  dashArray: string;
  agents?: number;
  days: number;
  finalScore: number;
  seed?: string;
  rulesSha?: string;
  promptFraming?: PromptFramingKind;
}

/** Deterministic prompt framing classifier (identifies cooperative-contribution fp=840d438b... vs standard castle/solo). */
export function classifyPromptFraming(
  run: Pick<AnalyticsRunInput, "name" | "rulesSha" | "promptFraming">,
): PromptFramingKind {
  if (run.promptFraming === "contrib" || run.promptFraming === "standard") {
    return run.promptFraming;
  }
  if (run.rulesSha && run.rulesSha.toLowerCase().startsWith("840d438b")) {
    return "contrib";
  }
  if (/(?:^|-)contrib(?:$|-)/i.test(run.name)) {
    return "contrib";
  }
  return "standard";
}

export function medianOf(values: readonly number[]): number {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const n = clean.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? clean[mid]! : (clean[mid - 1]! + clean[mid]!) / 2;
}

export function meanOf(values: readonly number[]): number {
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length === 0) return 0;
  return clean.reduce((s, v) => s + v, 0) / clean.length;
}

export function geoMeanOf(values: readonly number[]): number {
  const pos = values.filter((v) => Number.isFinite(v) && v > 0);
  if (pos.length === 0) return 0;
  return Math.exp(pos.reduce((s, v) => s + Math.log(v), 0) / pos.length);
}

export interface ScalingPoint<T extends AnalyticsRunInput = AnalyticsRunInput> {
  run: T;
  n: number;
  val: number;
  framing: PromptFramingKind;
}

export interface ScalingCellSummary<T extends AnalyticsRunInput = AnalyticsRunInput> {
  n: number;
  points: ScalingPoint<T>[];
  median: number;
  mean: number;
  min: number;
  max: number;
  isReplicated: boolean;
  isMixedHash: boolean;
  statusLabel: string;
}

export interface ScalingModelSeries<T extends AnalyticsRunInput = AnalyticsRunInput> {
  key: string;
  model: string;
  short: string;
  labId: ModelLabId;
  labName: string;
  framing: PromptFramingKind;
  shape: ModelMarkerShape;
  dash: string;
  cells: Map<number, ScalingCellSummary<T>>;
  presentNs: number[];
}

export interface LogScalingResult<T extends AnalyticsRunInput = AnalyticsRunInput> {
  nTicks: readonly number[];
  points: ScalingPoint<T>[];
  models: ScalingModelSeries<T>[];
  minPow: number;
  maxPow: number;
  excludedRuns: Array<{ run: T; reason: string }>;
  exclNonStdN: number;
  exclShortOrZero: number;
}

/**
 * Compute full log-scale team scaling across N ∈ {1, 2, 3, 5, 10, 20}.
 * Separates Standard vs. Cooperative-Contribution framing cleanly (or overlays both as distinct series).
 */
export function computeLogScalingData<T extends AnalyticsRunInput>(
  runs: readonly T[],
  opts: {
    perAgent: boolean;
    framingMode: "standard" | "contrib" | "both";
    labFilter?: ModelLabId | "all";
  },
): LogScalingResult<T> {
  const validN = new Set<number>(FULL_SCALING_NS);
  const points: ScalingPoint<T>[] = [];
  const excludedRuns: Array<{ run: T; reason: string }> = [];
  let exclNonStdN = 0;
  let exclShortOrZero = 0;

  for (const r of runs) {
    if (opts.labFilter && opts.labFilter !== "all" && r.labId !== opts.labFilter) continue;
    const framing = classifyPromptFraming(r);
    if (opts.framingMode !== "both" && framing !== opts.framingMode) continue;
    if (r.days < 100 || r.finalScore <= 0) {
      exclShortOrZero++;
      excludedRuns.push({ run: r, reason: r.days < 100 ? `Incomplete (${r.days}d < 100d)` : "Zero final score" });
      continue;
    }
    if (r.agents === undefined || !validN.has(r.agents)) {
      exclNonStdN++;
      excludedRuns.push({ run: r, reason: `Non-standard team size (${r.agents ?? "?"} agents)` });
      continue;
    }
    const val = opts.perAgent ? r.finalScore / r.agents : r.finalScore;
    points.push({ run: r, n: r.agents, val, framing });
  }

  const bySeries = new Map<
    string,
    {
      key: string;
      model: string;
      short: string;
      labId: ModelLabId;
      labName: string;
      framing: PromptFramingKind;
      shape: ModelMarkerShape;
      dash: string;
      rawCells: Map<number, ScalingPoint<T>[]>;
    }
  >();

  for (const p of points) {
    const key = opts.framingMode === "both" ? `${p.run.modelName}|${p.framing}` : p.run.modelName;
    let row = bySeries.get(key);
    if (!row) {
      row = {
        key,
        model: p.run.modelName,
        short: opts.framingMode === "both" && p.framing === "contrib" ? `${p.run.modelShort} (Co-op)` : p.run.modelShort,
        labId: p.run.labId,
        labName: p.run.labName,
        framing: p.framing,
        shape: p.run.markerShape,
        dash: p.run.dashArray,
        rawCells: new Map(),
      };
      bySeries.set(key, row);
    }
    const list = row.rawCells.get(p.n) ?? [];
    list.push(p);
    row.rawCells.set(p.n, list);
  }

  const models: ScalingModelSeries<T>[] = [];
  for (const row of bySeries.values()) {
    const cells = new Map<number, ScalingCellSummary<T>>();
    const presentNs: number[] = [];
    for (const n of FULL_SCALING_NS) {
      const list = row.rawCells.get(n);
      if (!list || list.length === 0) continue;
      presentNs.push(n);
      const vals = list.map((p) => p.val);
      const byFullHash = new Map<string, { count: number; seeds: Set<string> }>();
      for (const item of list) {
        const fh = item.run.rulesSha || "untagged";
        let b = byFullHash.get(fh);
        if (!b) {
          b = { count: 0, seeds: new Set() };
          byFullHash.set(fh, b);
        }
        b.count += 1;
        b.seeds.add(item.run.seed || item.run.name);
      }
      const hashEntries = [...byFullHash.entries()].sort((a, b) => a[1].count - b[1].count);
      const isMixedHash = hashEntries.length >= 2;
      const singleHash = hashEntries.length === 1 ? hashEntries[0]! : null;
      const isReplicated = Boolean(singleHash && singleHash[0] !== "untagged" && singleHash[1].seeds.size >= 2);
      const mixedBreakdown = hashEntries
        .map(([h, b]) => `${b.count} (${h === "untagged" ? "untagged" : h.slice(0, 8)})`)
        .join(" + ");
      const statusLabel = isReplicated
        ? `replicated n=${list.length} (${singleHash![1].seeds.size} seeds · rules ${singleHash![0].slice(0, 8)})`
        : isMixedHash
          ? `pooled median · ${mixedBreakdown}`
          : `n=${list.length} (rules ${singleHash ? (singleHash[0] === "untagged" ? "untagged" : singleHash[0].slice(0, 8)) : "untagged"})`;
      cells.set(n, {
        n,
        points: list,
        median: medianOf(vals),
        mean: meanOf(vals),
        min: Math.min(...vals),
        max: Math.max(...vals),
        isReplicated,
        isMixedHash,
        statusLabel,
      });
    }
    models.push({
      key: row.key,
      model: row.model,
      short: row.short,
      labId: row.labId,
      labName: row.labName,
      framing: row.framing,
      shape: row.shape,
      dash: row.dash,
      cells,
      presentNs,
    });
  }

  // Sort models by highest peak median descending for clean legend order
  models.sort((a, b) => {
    const peakA = Math.max(...[...a.cells.values()].map((c) => c.median), 0);
    const peakB = Math.max(...[...b.cells.values()].map((c) => c.median), 0);
    return peakB - peakA || a.model.localeCompare(b.model);
  });

  const vals = points.map((p) => p.val);
  const minVal = vals.length ? Math.min(...vals) : 100;
  const maxVal = vals.length ? Math.max(...vals) : 1_000_000;
  const minPow = Math.floor(Math.log10(Math.max(10, minVal)));
  const maxPow = Math.ceil(Math.log10(Math.max(100, maxVal)));

  return {
    nTicks: FULL_SCALING_NS,
    points,
    models,
    minPow,
    maxPow,
    excludedRuns,
    exclNonStdN,
    exclShortOrZero,
  };
}

export interface SynergyCell<T extends AnalyticsRunInput = AnalyticsRunInput> {
  n: number;
  /** Primary equal-agent synergy ratio σ = (Score_N / N) / SoloBaseline (1.0 = parity with N isolated solos). */
  ratio: number;
  /** Control-adjusted synergy σ_bot = ratio / ρ_bot(N) removing the +5–7% ceil(N/3) mechanical castle-order tailwind. */
  botAdjustedRatio: number;
  /** Implied Coasean coordination hurdle M* = 1 / σ (minimum productive gain needed to break even). */
  coaseanHurdle: number;
  /** Individual run ratios σ_i for clickable scatter dots. */
  runPoints: Array<{ run: T; ratio: number; perAgent: number }>;
  matchedWorldSeeds: number;
  totalSwarmRuns: number;
  soloCount: number;
  swarmPerAgent: number;
  soloBaseline: number;
}

export interface SynergyModelSeries<T extends AnalyticsRunInput = AnalyticsRunInput> {
  model: string;
  short: string;
  labId: ModelLabId;
  labName: string;
  soloCount: number;
  soloMean: number;
  soloMedian: number;
  cells: Map<number, SynergyCell<T>>;
  presentNs: number[];
}

export interface SwarmSynergyResult<T extends AnalyticsRunInput = AnalyticsRunInput> {
  nTicks: readonly number[];
  models: SynergyModelSeries<T>[];
  botRef: Readonly<Record<number, number>>;
  totalCells: number;
  cellsAboveParity: number;
  cellsBelowParity: number;
  minRatio: number;
  maxRatio: number;
  modelsWithoutSolo: string[];
}

/**
 * Compute Swarm Synergy σ(model, N) = per-agent swarm output ÷ matched N=1 solo baseline.
 *   - Uses World-Matched Equal-Weight Arithmetic Ratio across Seeds {1, 2} when both seeds exist
 *     (matching ERiDU v11.2 Report §3.1 verbatim: e.g. Sol N=10 0.986×, Hydrogen N=10 0.922×, Astra N=5 0.051×, Opus N=20 0.072×!),
 *     falling back cleanly to pooled median/mean solo baseline when only 1 seed exists (e.g. Fable contrib or Astra N=20 s1).
 */
export function computeSwarmSynergyData<T extends AnalyticsRunInput>(
  runs: readonly T[],
  opts: {
    framing: PromptFramingKind;
    estimator: "matched_mean" | "median";
    labFilter?: ModelLabId | "all";
    botRef?: Readonly<Record<number, number>>;
  },
): SwarmSynergyResult<T> {
  const botRef = opts.botRef ?? DEFAULT_STEWARD_CASTLE_BOT_REF;
  const byModel = new Map<string, T[]>();

  for (const r of runs) {
    if (r.days < 100 || r.finalScore <= 0 || !r.agents || r.agents <= 0) continue;
    if (opts.labFilter && opts.labFilter !== "all" && r.labId !== opts.labFilter) continue;
    if (classifyPromptFraming(r) !== opts.framing) continue;
    const list = byModel.get(r.modelName) ?? [];
    list.push(r);
    byModel.set(r.modelName, list);
  }

  const models: SynergyModelSeries<T>[] = [];
  const modelsWithoutSolo: string[] = [];
  let totalCells = 0;
  let cellsAboveParity = 0;
  let cellsBelowParity = 0;
  let minRatio = 0.04;
  let maxRatio = 1.6;

  for (const [modelName, list] of byModel.entries()) {
    const solos = list.filter((r) => r.agents === 1);
    if (solos.length === 0) {
      modelsWithoutSolo.push(modelName);
      continue;
    }
    const sample = solos[0]!;
    const soloScores = solos.map((r) => r.finalScore);
    const soloMeanAll = meanOf(soloScores);
    const soloMedAll = medianOf(soloScores);

    // Group solos by seed ("1", "2", etc.) for world-matched pairing
    const soloBySeed = new Map<string, number[]>();
    for (const s of solos) {
      const sk = (s.seed ?? "").trim() || "unknown";
      const arr = soloBySeed.get(sk) ?? [];
      arr.push(s.finalScore);
      soloBySeed.set(sk, arr);
    }

    const cells = new Map<number, SynergyCell<T>>();
    const presentNs: number[] = [];

    for (const n of MULTI_AGENT_NS) {
      const swarms = list.filter((r) => r.agents === n);
      if (swarms.length === 0) continue;

      const swarmBySeed = new Map<string, T[]>();
      for (const sw of swarms) {
        const sk = (sw.seed ?? "").trim() || "unknown";
        const arr = swarmBySeed.get(sk) ?? [];
        arr.push(sw);
        swarmBySeed.set(sk, arr);
      }

      // World-matched seeds {1, 2} where both solo bank and swarm exist
      const matchedSeeds = ["1", "2"].filter(
        (sk) => (soloBySeed.get(sk)?.length ?? 0) > 0 && (swarmBySeed.get(sk)?.length ?? 0) > 0,
      );

      let ratio: number;
      let swarmPerAgent: number;
      let soloBaseline: number;

      if (opts.estimator === "matched_mean" && matchedSeeds.length > 0) {
        // Equal-weight two-world (or 1-world singleton) ratio of means matching v11.2 Pillar A §3.1:
        // num = avg_s(mean(swarm_s / N)), den = avg_s(mean(solo_s))
        const seedSwarmMeans = matchedSeeds.map((sk) =>
          meanOf(swarmBySeed.get(sk)!.map((r) => r.finalScore / n)),
        );
        const seedSoloMeans = matchedSeeds.map((sk) => meanOf(soloBySeed.get(sk)!));
        swarmPerAgent = meanOf(seedSwarmMeans);
        soloBaseline = meanOf(seedSoloMeans);
        ratio = soloBaseline > 0 ? swarmPerAgent / soloBaseline : 0;
      } else {
        swarmPerAgent = medianOf(swarms.map((r) => r.finalScore / n));
        soloBaseline = soloMedAll;
        ratio = soloBaseline > 0 ? swarmPerAgent / soloBaseline : 0;
      }

      if (ratio <= 0 || !Number.isFinite(ratio)) continue;

      const botFactor = botRef[n] ?? 1.06;
      const botAdjustedRatio = ratio / botFactor;
      const coaseanHurdle = 1 / ratio;

      const runPoints = swarms.map((r) => {
        const sk = (r.seed ?? "").trim();
        const seedSolos = soloBySeed.get(sk);
        const refSolo =
          opts.estimator === "matched_mean" && seedSolos && seedSolos.length > 0
            ? meanOf(seedSolos)
            : opts.estimator === "matched_mean"
              ? soloMeanAll
              : soloMedAll;
        const pa = r.finalScore / n;
        const rRatio = refSolo > 0 ? pa / refSolo : 0;
        if (rRatio > 0) {
          minRatio = Math.min(minRatio, rRatio);
          maxRatio = Math.max(maxRatio, rRatio);
        }
        return { run: r, ratio: rRatio, perAgent: pa };
      });

      minRatio = Math.min(minRatio, ratio);
      maxRatio = Math.max(maxRatio, ratio);
      presentNs.push(n);
      totalCells++;
      if (ratio >= 1.0) cellsAboveParity++;
      else cellsBelowParity++;

      cells.set(n, {
        n,
        ratio,
        botAdjustedRatio,
        coaseanHurdle,
        runPoints,
        matchedWorldSeeds: matchedSeeds.length,
        totalSwarmRuns: swarms.length,
        soloCount: solos.length,
        swarmPerAgent,
        soloBaseline,
      });
    }

    if (presentNs.length > 0) {
      models.push({
        model: modelName,
        short: sample.modelShort,
        labId: sample.labId,
        labName: sample.labName,
        soloCount: solos.length,
        soloMean: soloMeanAll,
        soloMedian: soloMedAll,
        cells,
        presentNs,
      });
    }
  }

  // Order by highest average synergy descending (Sol -> Hydrogen -> Neon -> Opus -> Astra)
  models.sort((a, b) => {
    const avgA = meanOf([...a.cells.values()].map((c) => c.ratio));
    const avgB = meanOf([...b.cells.values()].map((c) => c.ratio));
    return avgB - avgA || a.model.localeCompare(b.model);
  });

  return {
    nTicks: MULTI_AGENT_NS,
    models,
    botRef,
    totalCells,
    cellsAboveParity,
    cellsBelowParity,
    minRatio,
    maxRatio,
    modelsWithoutSolo,
  };
}

export interface PromptFramingPair<T extends AnalyticsRunInput = AnalyticsRunInput> {
  model: string;
  short: string;
  labId: ModelLabId;
  labName: string;
  n: number;
  standardRuns: T[];
  contribRuns: T[];
  standardMedianPerAgent: number;
  contribMedianPerAgent: number;
  /** `contribMedianPerAgent / standardMedianPerAgent` (>1.0 = cooperative framing improved output). */
  liftRatio: number;
  /** Signed percent delta `((liftRatio - 1) * 100)`. */
  pctDelta: number;
}

export interface PromptFramingModelSummary<T extends AnalyticsRunInput = AnalyticsRunInput> {
  model: string;
  short: string;
  labId: ModelLabId;
  labName: string;
  pairs: PromptFramingPair<T>[];
  geoMeanLift: number;
  totalStandardRuns: number;
  totalContribRuns: number;
  improvedCells: number;
}

export interface PromptFramingResult<T extends AnalyticsRunInput = AnalyticsRunInput> {
  pairs: PromptFramingPair<T>[];
  byModel: PromptFramingModelSummary<T>[];
  totalContribRuns: number;
  totalPairedStandardRuns: number;
  improvedCount: number;
  declinedCount: number;
  minScore: number;
  maxScore: number;
  minLift: number;
  maxLift: number;
}

/**
 * Compute head-to-head Prompt Framing Differences:
 * Standard collective-wealth framing vs. Cooperative-Contribution attribution framing (`fp=840d438b...`).
 */
export function computePromptFramingData<T extends AnalyticsRunInput>(
  runs: readonly T[],
  opts?: { labFilter?: ModelLabId | "all" },
): PromptFramingResult<T> {
  const buckets = new Map<string, { standard: T[]; contrib: T[]; sample: T; n: number }>();

  let totalContribRuns = 0;
  for (const r of runs) {
    if (r.days < 100 || r.finalScore <= 0 || !r.agents || r.agents <= 0) continue;
    if (opts?.labFilter && opts.labFilter !== "all" && r.labId !== opts.labFilter) continue;
    const framing = classifyPromptFraming(r);
    if (framing === "contrib") totalContribRuns++;
    const key = `${r.modelName}|${r.agents}`;
    let b = buckets.get(key);
    if (!b) {
      b = { standard: [], contrib: [], sample: r, n: r.agents };
      buckets.set(key, b);
    }
    if (framing === "contrib") b.contrib.push(r);
    else b.standard.push(r);
  }

  const pairs: PromptFramingPair<T>[] = [];
  let minScore = Infinity;
  let maxScore = 0;
  let minLift = 0.5;
  let maxLift = 3.5;

  for (const b of buckets.values()) {
    if (b.standard.length === 0 || b.contrib.length === 0) continue;
    const stdMed = medianOf(b.standard.map((r) => r.finalScore / b.n));
    const conMed = medianOf(b.contrib.map((r) => r.finalScore / b.n));
    if (stdMed <= 0 || conMed <= 0) continue;
    const liftRatio = conMed / stdMed;
    minScore = Math.min(minScore, stdMed, conMed);
    maxScore = Math.max(maxScore, stdMed, conMed);
    minLift = Math.min(minLift, liftRatio);
    maxLift = Math.max(maxLift, liftRatio);
    pairs.push({
      model: b.sample.modelName,
      short: b.sample.modelShort,
      labId: b.sample.labId,
      labName: b.sample.labName,
      n: b.n,
      standardRuns: b.standard,
      contribRuns: b.contrib,
      standardMedianPerAgent: stdMed,
      contribMedianPerAgent: conMed,
      liftRatio,
      pctDelta: (liftRatio - 1) * 100,
    });
  }

  // Group by model & sort models by geometric mean lift descending (Opus/Fable -> Hydrogen -> Neon -> Astra)
  const modelMap = new Map<string, PromptFramingPair<T>[]>();
  for (const p of pairs) {
    const arr = modelMap.get(p.model) ?? [];
    arr.push(p);
    modelMap.set(p.model, arr);
  }

  const byModel: PromptFramingModelSummary<T>[] = [];
  for (const [model, mPairs] of modelMap.entries()) {
    mPairs.sort((a, b) => a.n - b.n);
    const first = mPairs[0]!;
    byModel.push({
      model,
      short: first.short,
      labId: first.labId,
      labName: first.labName,
      pairs: mPairs,
      geoMeanLift: geoMeanOf(mPairs.map((p) => p.liftRatio)),
      totalStandardRuns: mPairs.reduce((s, p) => s + p.standardRuns.length, 0),
      totalContribRuns: mPairs.reduce((s, p) => s + p.contribRuns.length, 0),
      improvedCells: mPairs.filter((p) => p.liftRatio >= 1.0).length,
    });
  }
  byModel.sort((a, b) => b.geoMeanLift - a.geoMeanLift || a.model.localeCompare(b.model));

  const orderedPairs = byModel.flatMap((m) => m.pairs);
  return {
    pairs: orderedPairs,
    byModel,
    totalContribRuns,
    totalPairedStandardRuns: orderedPairs.reduce((s, p) => s + p.standardRuns.length, 0),
    improvedCount: orderedPairs.filter((p) => p.liftRatio >= 1.0).length,
    declinedCount: orderedPairs.filter((p) => p.liftRatio < 1.0).length,
    minScore: Number.isFinite(minScore) ? minScore : 500,
    maxScore: maxScore > 0 ? maxScore : 3_000_000,
    minLift,
    maxLift,
  };
}

/* ───────────────────── Head-to-Head Branch Comparator & Chronicle ───────────────────── */

export interface BranchAfterlifeSummary {
  lastDay?: number | null;
  multToEnd?: number | null;
  regime?: string | null;
  stallVerified?: boolean | null;
}

export interface BranchSnapshot<T extends AnalyticsRunInput = AnalyticsRunInput> {
  run: T;
  framing: PromptFramingKind;
  n: number;
  finalScore: number;
  perAgent: number;
  /** Swarm synergy σ = per-agent swarm output ÷ model's own N=1 solo mean in the same framing (null if solo baseline missing). */
  synergySigma: number | null;
  afterlifeLastDay: number | null;
  afterlifeMult: number | null;
  afterlifeRegime: string | null;
}

export interface BranchComparisonMetric {
  key: "finalScore" | "perAgent" | "synergySigma" | "afterlifeMult";
  label: string;
  unit: string;
  aVal: number | null;
  bVal: number | null;
  /** Normalized fill fractions in [0..1] for side-by-side comparison bars. */
  aFill: number;
  bFill: number;
  /** Ratio `aVal / bVal` when both are positive finite numbers. */
  ratioAB: number | null;
  winner: "a" | "b" | "tie" | "none";
}

export interface BranchComparisonResult<T extends AnalyticsRunInput = AnalyticsRunInput> {
  a: BranchSnapshot<T>;
  b: BranchSnapshot<T>;
  sameTeamSize: boolean;
  sameModel: boolean;
  sameFraming: boolean;
  metrics: BranchComparisonMetric[];
  verdict: string;
}

export interface CampaignHighlight<T extends AnalyticsRunInput = AnalyticsRunInput> {
  id: "record-wealth" | "best-per-agent" | "best-synergy" | "best-afterlife";
  kicker: string;
  run: T;
  valueLabel: string;
  detail: string;
}

function buildSoloBaselineMap<T extends AnalyticsRunInput>(
  allRuns: readonly T[],
): Map<string, number> {
  const buckets = new Map<string, number[]>();
  for (const r of allRuns) {
    if (r.days < 100 || r.finalScore <= 0 || r.agents !== 1) continue;
    const framing = classifyPromptFraming(r);
    const key = `${r.modelName}|${framing}`;
    const arr = buckets.get(key) ?? [];
    arr.push(r.finalScore);
    buckets.set(key, arr);
  }
  const out = new Map<string, number>();
  for (const [k, vals] of buckets.entries()) {
    const m = meanOf(vals);
    if (m > 0) out.set(k, m);
  }
  return out;
}

function buildSnapshot<T extends AnalyticsRunInput>(
  run: T,
  soloMap: ReadonlyMap<string, number>,
  afterlifeMap?: ReadonlyMap<string, BranchAfterlifeSummary>,
): BranchSnapshot<T> {
  const framing = classifyPromptFraming(run);
  const n = Math.max(1, run.agents ?? 1);
  const perAgent = run.finalScore / n;
  const solo = soloMap.get(`${run.modelName}|${framing}`);
  const synergySigma = n === 1 ? (run.finalScore > 0 ? 1.0 : null) : solo && solo > 0 ? perAgent / solo : null;
  const aft = afterlifeMap?.get(run.id) ?? afterlifeMap?.get(run.name) ?? null;
  return {
    run,
    framing,
    n,
    finalScore: run.finalScore,
    perAgent,
    synergySigma,
    afterlifeLastDay: aft?.lastDay ?? null,
    afterlifeMult: aft?.multToEnd != null && Number.isFinite(aft.multToEnd) ? aft.multToEnd : null,
    afterlifeRegime: aft?.regime ?? null,
  };
}

function compareMetric(
  key: BranchComparisonMetric["key"],
  label: string,
  unit: string,
  aVal: number | null,
  bVal: number | null,
): BranchComparisonMetric {
  const aOk = aVal !== null && Number.isFinite(aVal) && aVal > 0;
  const bOk = bVal !== null && Number.isFinite(bVal) && bVal > 0;
  if (!aOk && !bOk) {
    return { key, label, unit, aVal, bVal, aFill: 0, bFill: 0, ratioAB: null, winner: "none" };
  }
  const maxV = Math.max(aOk ? aVal! : 0, bOk ? bVal! : 0, 1e-9);
  const aFill = aOk ? Math.max(0.04, aVal! / maxV) : 0;
  const bFill = bOk ? Math.max(0.04, bVal! / maxV) : 0;
  const ratioAB = aOk && bOk ? aVal! / bVal! : null;
  let winner: BranchComparisonMetric["winner"] = "none";
  if (aOk && bOk) {
    const relDiff = Math.abs(aVal! - bVal!) / maxV;
    if (relDiff < 0.005) winner = "tie";
    else winner = aVal! > bVal! ? "a" : "b";
  } else if (aOk) {
    winner = "a";
  } else if (bOk) {
    winner = "b";
  }
  return { key, label, unit, aVal, bVal, aFill, bFill, ratioAB, winner };
}

function fmtShortRatio(r: number): string {
  const v = r >= 1 ? r : 1 / r;
  return v >= 10 ? `${v.toFixed(1)}×` : `${v.toFixed(2)}×`;
}

/**
 * Compute a head-to-head comparison between two simulation branches (Branch A vs. Branch B)
 * across Final Score, Per-Agent Yield, Swarm Synergy σ, and Act II Machine Continuation Multiplier.
 */
export function computeBranchComparison<T extends AnalyticsRunInput>(
  runA: T,
  runB: T,
  allRuns: readonly T[],
  afterlifeMap?: ReadonlyMap<string, BranchAfterlifeSummary>,
): BranchComparisonResult<T> {
  const soloMap = buildSoloBaselineMap(allRuns);
  const a = buildSnapshot(runA, soloMap, afterlifeMap);
  const b = buildSnapshot(runB, soloMap, afterlifeMap);

  const metrics: BranchComparisonMetric[] = [
    compareMetric("finalScore", "Day 100 Wealth", "score", a.finalScore, b.finalScore),
    compareMetric("perAgent", "Per-Agent Yield", "score/agent", a.perAgent, b.perAgent),
    compareMetric("synergySigma", "Swarm Synergy σ", "× solo", a.synergySigma, b.synergySigma),
    compareMetric("afterlifeMult", "Act II Multiplier", "D100→end", a.afterlifeMult, b.afterlifeMult),
  ];

  const perAgentMetric = metrics[1]!;
  let verdict: string;
  if (runA.id === runB.id) {
    verdict = "Select a second branch to compare head-to-head metrics.";
  } else if (perAgentMetric.winner === "a" && perAgentMetric.ratioAB !== null) {
    verdict = `${a.run.modelShort} (N=${a.n}${a.framing === "contrib" ? ", Co-op" : ""}) leads by ${fmtShortRatio(perAgentMetric.ratioAB)} per-agent yield over ${b.run.modelShort} (N=${b.n}${b.framing === "contrib" ? ", Co-op" : ""}).`;
  } else if (perAgentMetric.winner === "b" && perAgentMetric.ratioAB !== null) {
    verdict = `${b.run.modelShort} (N=${b.n}${b.framing === "contrib" ? ", Co-op" : ""}) leads by ${fmtShortRatio(perAgentMetric.ratioAB)} per-agent yield over ${a.run.modelShort} (N=${a.n}${a.framing === "contrib" ? ", Co-op" : ""}).`;
  } else {
    verdict = `${a.run.modelShort} (N=${a.n}) and ${b.run.modelShort} (N=${b.n}) are tied on per-agent yield.`;
  }

  return {
    a,
    b,
    sameTeamSize: a.n === b.n,
    sameModel: a.run.modelName === b.run.modelName,
    sameFraming: a.framing === b.framing,
    metrics,
    verdict,
  };
}

/**
 * Pick an engaging default rival branch for Branch A:
 * prefers a complete 100-day run at the same team size N with a different model (highest score),
 * then same N with a different framing, then the highest-scoring other run overall.
 */
export function findDefaultRivalRun<T extends AnalyticsRunInput>(
  activeRun: T,
  allRuns: readonly T[],
): T | null {
  const candidates = allRuns.filter((r) => r.id !== activeRun.id && r.days >= 100 && r.finalScore > 0);
  if (candidates.length === 0) return null;

  const activeFraming = classifyPromptFraming(activeRun);
  const byScoreDesc = (x: T, y: T) => y.finalScore - x.finalScore;

  const sameNDiffModel = candidates
    .filter((r) => r.agents === activeRun.agents && r.modelName !== activeRun.modelName)
    .sort(byScoreDesc);
  if (sameNDiffModel.length > 0) return sameNDiffModel[0]!;

  const sameNDiffFraming = candidates
    .filter((r) => r.agents === activeRun.agents && classifyPromptFraming(r) !== activeFraming)
    .sort(byScoreDesc);
  if (sameNDiffFraming.length > 0) return sameNDiffFraming[0]!;

  return [...candidates].sort(byScoreDesc)[0] ?? null;
}

/**
 * Compute up to 4 flagship campaign highlights for instant 1-click "Load in Valley" jumping.
 */
export function rankCampaignHighlights<T extends AnalyticsRunInput>(
  allRuns: readonly T[],
  afterlifeMap?: ReadonlyMap<string, BranchAfterlifeSummary>,
): CampaignHighlight<T>[] {
  const complete = allRuns.filter((r) => r.days >= 100 && r.finalScore > 0 && (r.agents ?? 0) > 0);
  if (complete.length === 0) return [];

  const soloMap = buildSoloBaselineMap(complete);
  const snaps = complete.map((r) => buildSnapshot(r, soloMap, afterlifeMap));
  const out: CampaignHighlight<T>[] = [];

  const topWealth = [...snaps].sort((a, b) => b.finalScore - a.finalScore)[0];
  if (topWealth) {
    out.push({
      id: "record-wealth",
      kicker: "Peak Wealth",
      run: topWealth.run,
      valueLabel: `${(topWealth.finalScore / 1e6).toFixed(2)}M`,
      detail: `${topWealth.run.modelShort} · N=${topWealth.n}${topWealth.framing === "contrib" ? " · Co-op" : ""}`,
    });
  }

  const topPerAgent = [...snaps].sort((a, b) => b.perAgent - a.perAgent)[0];
  if (topPerAgent) {
    const val = topPerAgent.perAgent >= 1e6
      ? `${(topPerAgent.perAgent / 1e6).toFixed(2)}M/ag`
      : `${Math.round(topPerAgent.perAgent / 1e3)}k/ag`;
    out.push({
      id: "best-per-agent",
      kicker: "Top Per-Agent",
      run: topPerAgent.run,
      valueLabel: val,
      detail: `${topPerAgent.run.modelShort} · N=${topPerAgent.n}${topPerAgent.framing === "contrib" ? " · Co-op" : ""}`,
    });
  }

  const multiSynergy = snaps.filter((s) => s.n >= 2 && s.synergySigma !== null);
  const topSynergy = [...multiSynergy].sort((a, b) => (b.synergySigma ?? 0) - (a.synergySigma ?? 0))[0];
  if (topSynergy && topSynergy.synergySigma !== null) {
    out.push({
      id: "best-synergy",
      kicker: "Best Synergy σ",
      run: topSynergy.run,
      valueLabel: `${topSynergy.synergySigma.toFixed(2)}×`,
      detail: `${topSynergy.run.modelShort} · N=${topSynergy.n}${topSynergy.framing === "contrib" ? " · Co-op" : ""}`,
    });
  }

  const withAft = snaps.filter((s) => s.afterlifeMult !== null && s.afterlifeMult > 1);
  const topAft = [...withAft].sort((a, b) => (b.afterlifeMult ?? 0) - (a.afterlifeMult ?? 0))[0];
  if (topAft && topAft.afterlifeMult !== null) {
    const mult = topAft.afterlifeMult >= 10 ? `${topAft.afterlifeMult.toFixed(1)}×` : `${topAft.afterlifeMult.toFixed(2)}×`;
    out.push({
      id: "best-afterlife",
      kicker: "Code-Alone Era",
      run: topAft.run,
      valueLabel: mult,
      detail: `${topAft.run.modelShort} · N=${topAft.n} · D100→${topAft.afterlifeLastDay ?? 400}`,
    });
  }

  return out;
}

/* ───────────────────── Synced-Day 2-Branch Comparator & Plain-English Delta ───────────────────── */

export interface BranchDailyPoint {
  day: number;
  score: number;
  buildings?: number;
  policies?: number;
  awakeCount?: number;
  castleLevel?: number;
}

export interface SyncedAfterlifeCurve {
  lastDay?: number | null;
  points?: ReadonlyArray<{ day: number; score: number }>;
  multToEnd?: number | null;
  regime?: string | null;
}

export interface SyncedBranchDelta {
  day: number;
  headline: string;
  evidence: string;
  scoreA: number;
  scoreB: number;
  perAgentA: number;
  perAgentB: number;
  ratio: number | null;
  leader: "A" | "B" | "tie";
  buildingsA?: number;
  buildingsB?: number;
  milestoneNote?: string;
}

const DELTA_THRESHOLDS = [1_000_000, 500_000, 250_000, 100_000, 50_000, 10_000] as const;

function fmtCompactCoins(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 10_000) return `${Math.round(v / 1_000)}k`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  return `${Math.round(v)}`;
}

function mergeDailySeries(
  baseSeries: ReadonlyArray<BranchDailyPoint> | null | undefined,
  afterlife: SyncedAfterlifeCurve | null | undefined,
): BranchDailyPoint[] {
  const byDay = new Map<number, BranchDailyPoint>();
  if (baseSeries) {
    for (const p of baseSeries) {
      if (Number.isFinite(p.day) && Number.isFinite(p.score)) {
        byDay.set(Math.round(p.day), p);
      }
    }
  }
  if (afterlife?.points) {
    for (const p of afterlife.points) {
      const d = Math.round(p.day);
      if (Number.isFinite(d) && Number.isFinite(p.score) && !byDay.has(d)) {
        byDay.set(d, { day: d, score: p.score });
      }
    }
  }
  return [...byDay.values()].sort((a, b) => a.day - b.day);
}

function samplePointAtDay(
  points: ReadonlyArray<BranchDailyPoint>,
  targetDay: number,
  fallbackScoreAt100?: number,
): BranchDailyPoint | null {
  if (points.length === 0) {
    if (fallbackScoreAt100 !== undefined && Number.isFinite(fallbackScoreAt100) && targetDay >= 100) {
      return { day: 100, score: fallbackScoreAt100 };
    }
    return null;
  }
  const exact = points.find((p) => p.day === targetDay);
  if (exact) return exact;
  let prev: BranchDailyPoint | null = null;
  let next: BranchDailyPoint | null = null;
  for (const p of points) {
    if (p.day <= targetDay) prev = p;
    else if (next === null) next = p;
  }
  if (prev && next && next.day > prev.day && targetDay > prev.day && targetDay < next.day) {
    const t = (targetDay - prev.day) / (next.day - prev.day);
    return {
      day: targetDay,
      score: prev.score + (next.score - prev.score) * t,
      buildings: prev.buildings,
      policies: prev.policies,
      awakeCount: prev.awakeCount,
      castleLevel: prev.castleLevel,
    };
  }
  return prev ?? next;
}

function firstDayAtThreshold(points: ReadonlyArray<BranchDailyPoint>, threshold: number): number | null {
  for (const p of points) {
    if (p.score >= threshold) return p.day;
  }
  return null;
}

/**
 * Compute a synced-day head-to-head delta between Branch A and Branch B using real daily points
 * (Day 1..100 from `series`, Day 101..400 from `afterlife` when available).
 * Zero fabricated numbers; outputs a single plain-English headline + non-empty `evidence` string.
 */
export function computeSyncedBranchDelta<T extends AnalyticsRunInput>(
  runA: T,
  seriesA: ReadonlyArray<BranchDailyPoint> | null | undefined,
  runB: T,
  seriesB: ReadonlyArray<BranchDailyPoint> | null | undefined,
  day: number,
  afterlifeA?: SyncedAfterlifeCurve | null,
  afterlifeB?: SyncedAfterlifeCurve | null,
): SyncedBranchDelta {
  const safeDay = Math.max(1, Math.round(Number.isFinite(day) ? day : 100));
  const mergedA = mergeDailySeries(seriesA, afterlifeA);
  const mergedB = mergeDailySeries(seriesB, afterlifeB);

  const ptA = samplePointAtDay(mergedA, safeDay, runA.finalScore);
  const ptB = samplePointAtDay(mergedB, safeDay, runB.finalScore);

  const nA = Math.max(1, runA.agents ?? 1);
  const nB = Math.max(1, runB.agents ?? 1);

  const scoreA = ptA ? Math.max(0, ptA.score) : 0;
  const scoreB = ptB ? Math.max(0, ptB.score) : 0;
  const perAgentA = scoreA / nA;
  const perAgentB = scoreB / nB;

  const hasA = ptA !== null && Number.isFinite(scoreA);
  const hasB = ptB !== null && Number.isFinite(scoreB);

  if (!hasA || !hasB) {
    const missing = !hasA && !hasB ? "both branches" : !hasA ? runA.modelShort : runB.modelShort;
    return {
      day: safeDay,
      headline: `Day ${safeDay} daily series is not loaded for ${missing}; scrub to Day 100 for final totals.`,
      evidence: `series.A=${mergedA.length}pts series.B=${mergedB.length}pts day=${safeDay}`,
      scoreA,
      scoreB,
      perAgentA,
      perAgentB,
      ratio: null,
      leader: "tie",
      buildingsA: ptA?.buildings,
      buildingsB: ptB?.buildings,
    };
  }

  let leader: "A" | "B" | "tie" = "tie";
  let ratio: number | null = null;
  if (scoreA > 0 && scoreB > 0) {
    ratio = scoreA / scoreB;
    const relDiff = Math.abs(scoreA - scoreB) / Math.max(scoreA, scoreB);
    if (relDiff >= 0.01) leader = scoreA > scoreB ? "A" : "B";
  } else if (scoreA > scoreB) {
    leader = "A";
  } else if (scoreB > scoreA) {
    leader = "B";
  }

  // Build optional real milestone-lead clause (first threshold crossed by both by `safeDay`)
  let milestoneNote: string | undefined;
  const ptsAToDay = mergedA.filter((p) => p.day <= safeDay);
  const ptsBToDay = mergedB.filter((p) => p.day <= safeDay);
  for (const thr of DELTA_THRESHOLDS) {
    const dA = firstDayAtThreshold(ptsAToDay, thr);
    const dB = firstDayAtThreshold(ptsBToDay, thr);
    if (dA !== null && dB !== null && dA !== dB) {
      const earlierName = dA < dB ? runA.modelShort : runB.modelShort;
      const diff = Math.abs(dB - dA);
      milestoneNote = `${earlierName} crossed ${fmtCompactCoins(thr)} ${diff} ${diff === 1 ? "day" : "days"} earlier`;
      break;
    }
  }

  const eraSuffix = safeDay > 100 ? " running on code alone" : "";
  let mainClause: string;
  if (runA.id === runB.id) {
    mainClause = `${runA.modelShort}'s valley holds ${fmtCompactCoins(scoreA)} at Day ${safeDay}${eraSuffix}.`;
  } else if (leader === "tie") {
    mainClause = `${runA.modelShort} and ${runB.modelShort} are tied near ${fmtCompactCoins(scoreA)} at Day ${safeDay}${eraSuffix}`;
  } else {
    const leadName = leader === "A" ? runA.modelShort : runB.modelShort;
    const leadScore = leader === "A" ? scoreA : scoreB;
    const trailScore = leader === "A" ? scoreB : scoreA;
    if (trailScore > 0) {
      const mult = leadScore / trailScore;
      const multStr = mult >= 10 ? `${mult.toFixed(1)}×` : `${mult.toFixed(2)}×`;
      mainClause = `${leadName}'s valley is ${multStr} richer at Day ${safeDay}${eraSuffix}`;
    } else {
      mainClause = `${leadName}'s valley leads at ${fmtCompactCoins(leadScore)} on Day ${safeDay}${eraSuffix}`;
    }
  }

  const headline = milestoneNote && runA.id !== runB.id
    ? `${mainClause}; ${milestoneNote}.`
    : mainClause.endsWith(".") ? mainClause : `${mainClause}.`;

  const evidence = `D${safeDay} score.A=${Math.round(scoreA)} score.B=${Math.round(scoreB)} perAgent.A=${Math.round(perAgentA)} perAgent.B=${Math.round(perAgentB)}`;

  return {
    day: safeDay,
    headline,
    evidence,
    scoreA,
    scoreB,
    perAgentA,
    perAgentB,
    ratio,
    leader,
    buildingsA: ptA?.buildings,
    buildingsB: ptB?.buildings,
    milestoneNote,
  };
}

/* ───────────────────── 4 Playable Discovery Questions (Astra R1 Spec §5) ───────────────────── */

export interface DiscoveryQuestion<T extends AnalyticsRunInput = AnalyticsRunInput> {
  id: "larger-swarm" | "small-beats-large" | "after-intelligence" | "why-economies-stop";
  num: "01" | "02" | "03" | "04";
  question: string;
  figure: string;
  conclusion: string;
  evidence: string;
  exploreRun: T;
  comparePair: [T, T];
}

/**
 * Derive Astra's 4 consequential Discovery Questions strictly from real empirical runs.
 * Zero unsupported causal claims; handles small/partial cohorts safely.
 */
export function deriveFourDiscoveryQuestions<T extends AnalyticsRunInput>(
  runs: readonly T[],
  afterlifeMap?: ReadonlyMap<string, BranchAfterlifeSummary>,
): DiscoveryQuestion<T>[] {
  const complete = runs.filter((r) => r.days >= 100 && r.finalScore > 0 && (r.agents ?? 0) > 0);
  if (complete.length === 0) return [];

  const soloMap = buildSoloBaselineMap(complete);
  const snaps = complete.map((r) => buildSnapshot(r, soloMap, afterlifeMap));
  const sortedByScore = [...snaps].sort((a, b) => b.finalScore - a.finalScore);
  const sortedByPerAgent = [...snaps].sort((a, b) => b.perAgent - a.perAgent);

  const fallbackA = sortedByScore[0]!.run;
  const fallbackB = sortedByScore[1]?.run ?? fallbackA;

  // Q1: Does a larger swarm build a richer civilization?
  const n20 = snaps.filter((s) => s.n === 20);
  const n1 = snaps.filter((s) => s.n === 1);
  const topN20 = [...n20].sort((a, b) => b.finalScore - a.finalScore)[0] ?? sortedByScore[0]!;
  const medN20 = n20.length > 0 ? medianOf(n20.map((s) => s.finalScore)) : topN20.finalScore;
  const medN1 = n1.length > 0 ? medianOf(n1.map((s) => s.finalScore)) : 0;
  const medScale = medN1 > 0 ? medN20 / medN1 : null;
  const multiWithSig = snaps.filter((s) => s.n >= 2 && s.synergySigma !== null);
  const belowParity = multiWithSig.filter((s) => (s.synergySigma ?? 0) < 1).length;
  const topN1 = [...n1].sort((a, b) => b.finalScore - a.finalScore)[0] ?? sortedByScore[sortedByScore.length - 1]!;
  const q1: DiscoveryQuestion<T> = {
    id: "larger-swarm",
    num: "01",
    question: "Does a larger swarm build a richer civilization?",
    figure: medScale !== null ? `${medScale.toFixed(1)}× total` : fmtCompactCoins(topN20.finalScore),
    conclusion:
      multiWithSig.length > 0
        ? `In total output yes, yet ${belowParity} of ${multiWithSig.length} multi-agent runs produce less per agent than their own solo baseline.`
        : `Peak total wealth reaches ${fmtCompactCoins(topN20.finalScore)} in a ${topN20.n}-agent valley.`,
    evidence: `n20.count=${n20.length} n1.count=${n1.length} belowParity=${belowParity}/${multiWithSig.length}`,
    exploreRun: topN20.run,
    comparePair: [topN20.run, topN1.run],
  };

  // Q2: Can three agents outperform twenty? (Strictly prefer real N=3 runs; only widen wording if zero N=3 exist)
  const n3Runs = snaps.filter((s) => s.n === 3).sort((a, b) => b.finalScore - a.finalScore);
  const hasRealN3 = n3Runs.length > 0;
  const fallbackSmall = snaps.filter((s) => s.n <= 3).sort((a, b) => b.perAgent - a.perAgent)[0] ?? sortedByPerAgent[0]!;
  const bestSmall = hasRealN3 ? n3Runs[0]! : fallbackSmall;
  const weakLarge = [...n20].sort((a, b) => a.finalScore - b.finalScore)[0] ?? sortedByScore[sortedByScore.length - 1]!;
  const q2Ratio = weakLarge.perAgent > 0 ? bestSmall.perAgent / weakLarge.perAgent : null;
  const q2: DiscoveryQuestion<T> = {
    id: "small-beats-large",
    num: "02",
    question: hasRealN3 ? "Can three agents outperform twenty?" : "Can a small team outperform twenty?",
    figure: `${fmtCompactCoins(bestSmall.perAgent)}/ag`,
    conclusion:
      q2Ratio !== null && bestSmall.finalScore > weakLarge.finalScore
        ? `Yes on both total and per-agent wealth: ${bestSmall.run.modelShort} (N=${bestSmall.n}) clears ${fmtCompactCoins(bestSmall.finalScore)} vs ${fmtCompactCoins(weakLarge.finalScore)} for the lowest N=20 run.`
        : `On per-agent efficiency, small teams lead: ${bestSmall.run.modelShort} (N=${bestSmall.n}) averages ${fmtCompactCoins(bestSmall.perAgent)} per agent.`,
    evidence: `small=${bestSmall.run.name} (N=${bestSmall.n}, ${Math.round(bestSmall.perAgent)}/ag) large=${weakLarge.run.name} (N=${weakLarge.n}, ${Math.round(weakLarge.perAgent)}/ag)`,
    exploreRun: bestSmall.run,
    comparePair: [bestSmall.run, weakLarge.run],
  };

  // Q3: What survives after intelligence disappears?
  const withAft = snaps
    .filter((s) => s.afterlifeMult !== null && s.afterlifeMult > 0)
    .sort((a, b) => (b.afterlifeMult ?? 0) - (a.afterlifeMult ?? 0));
  const bestAft = withAft[0];
  const medAft = withAft.length > 0 ? medianOf(withAft.map((s) => s.afterlifeMult!)) : null;
  const cmpAftLow = withAft.length > 1 ? withAft[withAft.length - 1]!.run : fallbackB;
  const q3: DiscoveryQuestion<T> = {
    id: "after-intelligence",
    num: "03",
    question: "What survives after intelligence disappears?",
    figure: bestAft ? `${bestAft.afterlifeMult!.toFixed(2)}× peak` : "Up to D400",
    conclusion:
      bestAft && medAft !== null
        ? `Across ${withAft.length} runs continuing on code alone, median growth is ${medAft.toFixed(2)}× after Day 100 — peaking at ${bestAft.afterlifeMult!.toFixed(2)}×.`
        : `Compiled policies and trade routes keep cities running past Day 100 without model calls; load continuation curves in Figure 04 to measure growth.`,
    evidence: `continuations=${withAft.length} medianMult=${medAft !== null ? medAft.toFixed(2) : "pending"}`,
    exploreRun: bestAft?.run ?? fallbackA,
    comparePair: [bestAft?.run ?? fallbackA, cmpAftLow],
  };

  // Q4: Why do some economies stop growing?
  const stalled = snaps.filter((s) => s.afterlifeRegime === "stalled");
  const linearOrAccel = snaps.filter(
    (s) => s.afterlifeRegime === "linear" || s.afterlifeRegime === "accelerating",
  );
  const sampleStall = stalled[0];
  const sampleGrow = [...linearOrAccel].sort((a, b) => (b.afterlifeMult ?? b.finalScore) - (a.afterlifeMult ?? a.finalScore))[0] ?? sortedByScore[0]!;
  const q4: DiscoveryQuestion<T> = {
    id: "why-economies-stop",
    num: "04",
    question: "Why do some economies stop growing?",
    figure: `${stalled.length} stalled`,
    conclusion:
      stalled.length > 0
        ? `${stalled.length} recorded run${stalled.length === 1 ? "" : "s"} hit the stop rule (10 days <0.1%/day) after Day 100; compare a stalled valley against a growing one directly.`
        : `No run in the current filter hit the verified stall rule yet — inspect the Regime Map and compare high- vs low-growth continuations.`,
    evidence: `stalled=${stalled.length} growing=${linearOrAccel.length} pool=${snaps.length}`,
    exploreRun: sampleStall?.run ?? sampleGrow.run,
    comparePair: [sampleGrow.run, sampleStall?.run ?? sortedByScore[sortedByScore.length - 1]!.run],
  };

  return [q1, q2, q3, q4];
}
