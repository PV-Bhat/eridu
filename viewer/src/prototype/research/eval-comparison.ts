/**
 * Project ERiDU — Pure Side-by-Side Model Evaluation Comparison Engine (`research/eval-comparison.ts`, v12.3.0)
 *
 * Compares any 2 of the 9 frontier models across N ∈ {1, 2, 3, 5, 10, 20} and
 * matched `(N, seed, framing)` pairs directly from `eridu-all-runs-corpus.json`:
 *   - Scaling efficiency curve (median/mean score, per-agent output, retention vs N=1 solo)
 *   - Awake fraction (when supplied on enriched runs; honestly `null` when not recorded)
 *   - Recorded compute surplus per agent (`compute_surplus / N`)
 *   - Act II autonomous continuation multiplier & regime mix
 *   - Matched-seed head-to-head win rate & geometric mean score ratio
 */

import { resolveModelBrand, type ModelLabId } from "../brand";
import type { CorpusRunInputLike, ModelRegimeMix, PromptFraming } from "./model-cards-data";

export const EVAL_SCALING_NS = [1, 2, 3, 5, 10, 20] as const;

export type EvalFramingFilter = "standard" | "contrib" | "all";

export interface EvalCorpusRunLike extends CorpusRunInputLike {
  /** Accumulated unused compute credits recorded on the run manifest/corpus. */
  compute_surplus?: number | null;
  /** Optional awake fraction [0..1] when enriched from observer logs (null/absent in summary corpus). */
  awake_fraction?: number | null;
  /** Optional total awake agent-days across Days 1..days when enriched from observer logs. */
  awake_agent_days?: number | null;
  afterlife?: (NonNullable<CorpusRunInputLike["afterlife"]> & {
    accelRatio?: number | null;
    stallVerified?: boolean;
  }) | null;
}

export interface EvalCorpusLike {
  runs?: ReadonlyArray<EvalCorpusRunLike>;
}

export interface EvalRunRef {
  runId: string;
  score: number;
  perAgent: number;
  agents: number;
  seed: string;
  framing: PromptFraming;
}

export interface EvalScalingPoint {
  n: number;
  count: number;
  medianScore: number;
  meanScore: number;
  medianPerAgent: number;
  meanPerAgent: number;
  /** Per-agent output at N divided by matched N=1 solo baseline (`1.0` at N=1; `null` if no solo baseline). */
  retentionRatio: number | null;
  bestRun: EvalRunRef;
  medianRun: EvalRunRef;
}

export interface EvalModelProfile {
  modelKey: string;
  rawModelId: string;
  labId: ModelLabId;
  labName: string;
  labShort: string;
  displayName: string;
  shortName: string;
  runCount: number;
  standardCount: number;
  contribCount: number;
  bestRun: EvalRunRef | null;
  medianRun: EvalRunRef | null;
  medianScore: number | null;
  medianPerAgent: number | null;
  scalingCurve: readonly EvalScalingPoint[];
  n20Retention: { ratio: number; n: number; matchedN: number; soloCount: number } | null;
  /** Strictly `null` unless `awake_fraction` or `awake_agent_days` is present on input runs. */
  awakeFraction: { mean: number; median: number; n: number } | null;
  /** Recorded unused compute credits per agent (`compute_surplus / N`), grounded across all 199 runs. */
  computeSurplusPerAgent: { median: number; mean: number; n: number } | null;
  act2: {
    count: number;
    medianMultiple: number | null;
    peakMultiple: number | null;
    peakRunId: string | null;
    regimes: ModelRegimeMix;
    acceleratingShare: number | null;
  };
}

export interface MatchedSeedCell {
  n: number;
  seed: string;
  framing: PromptFraming;
  countA: number;
  countB: number;
  scoreA: number;
  scoreB: number;
  perAgentA: number;
  perAgentB: number;
  /** `scoreA / scoreB` (>1 means Model A leads on this matched cell). */
  ratio: number;
  winner: "A" | "B" | "tie";
  runIdA: string;
  runIdB: string;
}

export interface MatchedSeedSummary {
  matchedCells: number;
  winsA: number;
  winsB: number;
  ties: number;
  winRateA: number | null;
  winRateB: number | null;
  /** Geometric mean of `scoreA / scoreB` across all matched `(N, seed, framing)` cells. */
  geoMeanRatio: number | null;
  cells: readonly MatchedSeedCell[];
}

export interface ModelEvalDeltas {
  bestScoreRatio: number | null;
  medianPerAgentRatio: number | null;
  n20RetentionDiff: number | null;
  awakeFractionDiff: number | null;
  computeSurplusDiff: number | null;
  act2MedianMultipleRatio: number | null;
  act2PeakMultipleRatio: number | null;
}

export interface ModelEvalComparison {
  framing: EvalFramingFilter;
  modelA: EvalModelProfile;
  modelB: EvalModelProfile;
  sharedNs: readonly number[];
  matchedSeeds: MatchedSeedSummary;
  deltas: ModelEvalDeltas;
}

export interface CompareModelsOptions {
  framing?: EvalFramingFilter;
}

type CompactAfterlifeTuple = readonly [
  d100Score: number,
  lastScore: number,
  lastDay: number,
  regime: string,
  accelRatio: number | null,
  stallVerified: 0 | 1,
];
type CompactRunTuple = readonly [
  name: string,
  rawModel: string,
  n: number,
  seed: string,
  days: number,
  score: number,
  computeSurplus: number | null,
  framingCode: "s" | "c",
  afterlife: CompactAfterlifeTuple | null,
];

function roundTo(v: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function meanOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function geoMeanOf(values: readonly number[]): number | null {
  const pos = values.filter((v) => Number.isFinite(v) && v > 0);
  if (pos.length === 0) return null;
  let sumLog = 0;
  for (const v of pos) sumLog += Math.log(v);
  return Math.exp(sumLog / pos.length);
}

function normalizeFraming(raw?: string): PromptFraming {
  return raw === "contrib" ? "contrib" : "standard";
}

function normalizeSeed(seed?: string | null): string {
  const s = (seed ?? "").trim();
  if (!s) return "unknown";
  if (/^\d+$/.test(s)) return String(Number(s));
  return s;
}

interface NormalizedRun {
  runId: string;
  modelKey: string;
  rawModelId: string;
  brand: ReturnType<typeof resolveModelBrand>;
  agents: number;
  seed: string;
  days: number;
  score: number;
  perAgent: number;
  framing: PromptFraming;
  computeSurplus: number | null;
  awakeFraction: number | null;
  afterlife: {
    d100Score: number;
    lastScore: number;
    lastDay: number;
    multiple: number;
    regime: string;
  } | null;
}

function toRunRef(r: NormalizedRun): EvalRunRef {
  return {
    runId: r.runId,
    score: r.score,
    perAgent: Math.round(r.perAgent),
    agents: r.agents,
    seed: r.seed,
    framing: r.framing,
  };
}

function pickBestRun(runs: readonly NormalizedRun[]): NormalizedRun | null {
  if (runs.length === 0) return null;
  return [...runs].sort((a, b) => b.score - a.score || a.runId.localeCompare(b.runId))[0] ?? null;
}

function pickMedianRun(runs: readonly NormalizedRun[]): NormalizedRun | null {
  if (runs.length === 0) return null;
  const sorted = [...runs].sort((a, b) => a.score - b.score || a.runId.localeCompare(b.runId));
  const med = medianOf(sorted.map((r) => r.score));
  let best = sorted[0]!;
  let bestDist = Math.abs(best.score - med);
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]!;
    const d = Math.abs(cur.score - med);
    if (d < bestDist || (d === bestDist && cur.score > best.score)) {
      best = cur;
      bestDist = d;
    }
  }
  return best;
}

function normalizeCorpusRuns(corpus: EvalCorpusLike): NormalizedRun[] {
  const rawRuns = Array.isArray(corpus.runs) ? corpus.runs : [];
  const out: NormalizedRun[] = [];
  for (const r of rawRuns) {
    const rawCandidate = (r.raw_model ?? r.model ?? "").trim();
    if (!rawCandidate) continue;
    const brand = resolveModelBrand(rawCandidate, r.name);
    const agents = typeof r.n === "number" && Number.isFinite(r.n) && r.n > 0 ? r.n : 0;
    const days = typeof r.days === "number" && Number.isFinite(r.days) && r.days > 0 ? r.days : 0;
    const score = typeof r.score === "number" && Number.isFinite(r.score) ? r.score : 0;
    const framing = normalizeFraming(r.prompt_framing);
    const runId = (r.name ?? "").trim();
    if (!runId || agents <= 0) continue;

    let awakeFraction: number | null = null;
    if (typeof r.awake_fraction === "number" && Number.isFinite(r.awake_fraction)) {
      awakeFraction = Math.max(0, Math.min(1, r.awake_fraction));
    } else if (
      typeof r.awake_agent_days === "number" &&
      Number.isFinite(r.awake_agent_days) &&
      agents > 0 &&
      days > 0
    ) {
      awakeFraction = Math.max(0, Math.min(1, r.awake_agent_days / (agents * days)));
    }

    const computeSurplus =
      typeof r.compute_surplus === "number" && Number.isFinite(r.compute_surplus)
        ? r.compute_surplus
        : null;

    let afterlife: NormalizedRun["afterlife"] = null;
    const af = r.afterlife;
    if (
      af &&
      typeof af.d100Score === "number" &&
      af.d100Score > 0 &&
      typeof af.lastScore === "number" &&
      Number.isFinite(af.lastScore)
    ) {
      afterlife = {
        d100Score: af.d100Score,
        lastScore: af.lastScore,
        lastDay: typeof af.lastDay === "number" ? af.lastDay : typeof af.to === "number" ? af.to : 400,
        multiple: af.lastScore / af.d100Score,
        regime: af.regime ?? "unknown",
      };
    }

    out.push({
      runId,
      modelKey: brand.modelName,
      rawModelId: brand.rawModelId,
      brand,
      agents,
      seed: normalizeSeed(r.seed),
      days,
      score,
      perAgent: score / agents,
      framing,
      computeSurplus,
      awakeFraction,
      afterlife,
    });
  }
  return out;
}

function buildModelProfile(
  allModelRuns: readonly NormalizedRun[],
  filteredRuns: readonly NormalizedRun[],
): EvalModelProfile {
  const sample = (filteredRuns[0] ?? allModelRuns[0])!;
  let standardCount = 0;
  let contribCount = 0;
  for (const r of filteredRuns) {
    if (r.framing === "contrib") contribCount++;
    else standardCount++;
  }

  const complete = filteredRuns.filter((r) => r.days >= 100 && r.score > 0);

  // Solo baseline for retention curve (within the filtered framing pool; matched seeds 1 & 2)
  const solos = complete.filter((r) => r.agents === 1);
  const soloBySeed = new Map<string, number[]>();
  for (const s of solos) {
    const arr = soloBySeed.get(s.seed) ?? [];
    arr.push(s.score);
    soloBySeed.set(s.seed, arr);
  }

  const scalingCurve: EvalScalingPoint[] = [];
  let n20Retention: EvalModelProfile["n20Retention"] = null;

  for (const n of EVAL_SCALING_NS) {
    const group = complete.filter((r) => r.agents === n);
    if (group.length === 0) continue;

    const scores = group.map((r) => r.score);
    const perAgents = group.map((r) => r.perAgent);
    const best = pickBestRun(group)!;
    const med = pickMedianRun(group)!;

    let retentionRatio: number | null = null;
    let matchedN = 0;
    if (solos.length > 0) {
      if (n === 1) {
        retentionRatio = 1;
        matchedN = group.length;
      } else {
        const groupBySeed = new Map<string, number[]>();
        for (const r of group) {
          const arr = groupBySeed.get(r.seed) ?? [];
          arr.push(r.perAgent);
          groupBySeed.set(r.seed, arr);
        }
        const matchedSeeds = ["1", "2"].filter(
          (sk) => (soloBySeed.get(sk)?.length ?? 0) > 0 && (groupBySeed.get(sk)?.length ?? 0) > 0,
        );
        let swarmPerAgent: number;
        let soloBaseline: number;
        if (matchedSeeds.length > 0) {
          swarmPerAgent = meanOf(matchedSeeds.map((sk) => meanOf(groupBySeed.get(sk)!)));
          soloBaseline = meanOf(matchedSeeds.map((sk) => meanOf(soloBySeed.get(sk)!)));
          matchedN = matchedSeeds.reduce((acc, sk) => acc + (groupBySeed.get(sk)?.length ?? 0), 0);
        } else {
          swarmPerAgent = medianOf(perAgents);
          soloBaseline = medianOf(solos.map((s) => s.score));
          matchedN = group.length;
        }
        if (soloBaseline > 0 && Number.isFinite(swarmPerAgent / soloBaseline)) {
          retentionRatio = roundTo(swarmPerAgent / soloBaseline, 4);
        }
      }
    }

    if (n === 20 && retentionRatio !== null) {
      n20Retention = {
        ratio: retentionRatio,
        n: group.length,
        matchedN,
        soloCount: solos.length,
      };
    }

    scalingCurve.push({
      n,
      count: group.length,
      medianScore: Math.round(medianOf(scores)),
      meanScore: Math.round(meanOf(scores)),
      medianPerAgent: Math.round(medianOf(perAgents)),
      meanPerAgent: Math.round(meanOf(perAgents)),
      retentionRatio,
      bestRun: toRunRef(best),
      medianRun: toRunRef(med),
    });
  }

  // Awake fraction (strictly recorded values only)
  const awakeVals = filteredRuns
    .map((r) => r.awakeFraction)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const awakeFraction =
    awakeVals.length > 0
      ? {
          mean: roundTo(meanOf(awakeVals), 4),
          median: roundTo(medianOf(awakeVals), 4),
          n: awakeVals.length,
        }
      : null;

  // Recorded compute surplus per agent
  const csPerAgentVals = filteredRuns
    .filter((r) => r.computeSurplus !== null && r.agents > 0)
    .map((r) => r.computeSurplus! / r.agents);
  const computeSurplusPerAgent =
    csPerAgentVals.length > 0
      ? {
          median: roundTo(medianOf(csPerAgentVals), 1),
          mean: roundTo(meanOf(csPerAgentVals), 1),
          n: csPerAgentVals.length,
        }
      : null;

  // Act II autonomous continuation summary
  const regimes: ModelRegimeMix = {
    accelerating: 0,
    nearLinear: 0,
    decelerating: 0,
    stalled: 0,
    reversal: 0,
    total: 0,
  };
  const act2Multiples: number[] = [];
  let peakMult = 0;
  let peakRunId: string | null = null;

  for (const r of filteredRuns) {
    if (!r.afterlife) continue;
    regimes.total++;
    act2Multiples.push(r.afterlife.multiple);
    if (
      r.afterlife.multiple > peakMult ||
      (r.afterlife.multiple === peakMult && peakRunId !== null && r.runId.localeCompare(peakRunId) < 0)
    ) {
      peakMult = r.afterlife.multiple;
      peakRunId = r.runId;
    }
    if (r.afterlife.regime === "accelerating") regimes.accelerating++;
    else if (r.afterlife.regime === "linear") regimes.nearLinear++;
    else if (r.afterlife.regime === "decelerating") regimes.decelerating++;
    else if (r.afterlife.regime === "stalled") regimes.stalled++;
    else if (r.afterlife.regime === "reversal") regimes.reversal++;
  }

  const bestOverall = pickBestRun(complete);
  const medianOverall = pickMedianRun(complete);

  return {
    modelKey: sample.modelKey,
    rawModelId: sample.rawModelId,
    labId: sample.brand.labId,
    labName: sample.brand.labName,
    labShort: sample.brand.labShort,
    displayName: sample.brand.modelName,
    shortName: sample.brand.modelShort,
    runCount: filteredRuns.length,
    standardCount,
    contribCount,
    bestRun: bestOverall ? toRunRef(bestOverall) : null,
    medianRun: medianOverall ? toRunRef(medianOverall) : null,
    medianScore: complete.length > 0 ? Math.round(medianOf(complete.map((r) => r.score))) : null,
    medianPerAgent: complete.length > 0 ? Math.round(medianOf(complete.map((r) => r.perAgent))) : null,
    scalingCurve,
    n20Retention,
    awakeFraction,
    computeSurplusPerAgent,
    act2: {
      count: regimes.total,
      medianMultiple: act2Multiples.length > 0 ? roundTo(medianOf(act2Multiples), 2) : null,
      peakMultiple: regimes.total > 0 ? roundTo(peakMult, 2) : null,
      peakRunId,
      regimes,
      acceleratingShare: regimes.total > 0 ? roundTo(regimes.accelerating / regimes.total, 4) : null,
    },
  };
}

function buildMatchedSeedSummary(
  runsA: readonly NormalizedRun[],
  runsB: readonly NormalizedRun[],
): MatchedSeedSummary {
  const cellKey = (r: NormalizedRun) => `${r.agents}|${r.seed}|${r.framing}`;
  const mapA = new Map<string, NormalizedRun[]>();
  const mapB = new Map<string, NormalizedRun[]>();

  for (const r of runsA) {
    if (r.days < 100 || r.score <= 0 || r.seed === "unknown") continue;
    const k = cellKey(r);
    const arr = mapA.get(k) ?? [];
    arr.push(r);
    mapA.set(k, arr);
  }
  for (const r of runsB) {
    if (r.days < 100 || r.score <= 0 || r.seed === "unknown") continue;
    const k = cellKey(r);
    const arr = mapB.get(k) ?? [];
    arr.push(r);
    mapB.set(k, arr);
  }

  const cells: MatchedSeedCell[] = [];
  let winsA = 0;
  let winsB = 0;
  let ties = 0;

  for (const [k, listA] of mapA.entries()) {
    const listB = mapB.get(k);
    if (!listB || listB.length === 0) continue;
    const sampleA = listA[0]!;
    const scoreA = meanOf(listA.map((r) => r.score));
    const scoreB = meanOf(listB.map((r) => r.score));
    if (!(scoreA > 0) || !(scoreB > 0)) continue;

    const ratio = scoreA / scoreB;
    const winner: "A" | "B" | "tie" = scoreA > scoreB ? "A" : scoreB > scoreA ? "B" : "tie";
    if (winner === "A") winsA++;
    else if (winner === "B") winsB++;
    else ties++;

    const topA = pickBestRun(listA)!;
    const topB = pickBestRun(listB)!;

    cells.push({
      n: sampleA.agents,
      seed: sampleA.seed,
      framing: sampleA.framing,
      countA: listA.length,
      countB: listB.length,
      scoreA: Math.round(scoreA),
      scoreB: Math.round(scoreB),
      perAgentA: Math.round(scoreA / sampleA.agents),
      perAgentB: Math.round(scoreB / sampleA.agents),
      ratio: roundTo(ratio, 4),
      winner,
      runIdA: topA.runId,
      runIdB: topB.runId,
    });
  }

  cells.sort(
    (a, b) =>
      a.n - b.n ||
      Number(a.seed) - Number(b.seed) ||
      a.seed.localeCompare(b.seed) ||
      a.framing.localeCompare(b.framing),
  );

  const matchedCells = cells.length;
  const gm = geoMeanOf(cells.map((c) => c.ratio));

  return {
    matchedCells,
    winsA,
    winsB,
    ties,
    winRateA: matchedCells > 0 ? roundTo(winsA / matchedCells, 4) : null,
    winRateB: matchedCells > 0 ? roundTo(winsB / matchedCells, 4) : null,
    geoMeanRatio: gm !== null ? roundTo(gm, 3) : null,
    cells,
  };
}

function safeRatio(a: number | null | undefined, b: number | null | undefined, digits = 2): number | null {
  if (typeof a !== "number" || typeof b !== "number" || !Number.isFinite(a) || !Number.isFinite(b) || b <= 0) {
    return null;
  }
  return roundTo(a / b, digits);
}

function safeDiff(a: number | null | undefined, b: number | null | undefined, digits = 4): number | null {
  if (typeof a !== "number" || typeof b !== "number" || !Number.isFinite(a) || !Number.isFinite(b)) {
    return null;
  }
  return roundTo(a - b, digits);
}

/**
 * Pure side-by-side comparison engine for any 2 models in a corpus document.
 * Matches model keys case-insensitively against resolved display name or raw ID.
 */
export function compareModels(
  corpus: EvalCorpusLike,
  modelKeyA: string,
  modelKeyB: string,
  options?: CompareModelsOptions,
): ModelEvalComparison | null {
  const framing: EvalFramingFilter = options?.framing ?? "standard";
  const allRuns = normalizeCorpusRuns(corpus);
  if (allRuns.length === 0) return null;

  const resolveKey = (input: string): string => {
    const trimmed = input.trim();
    if (!trimmed) return "";
    const direct = allRuns.find((r) => r.modelKey.toLowerCase() === trimmed.toLowerCase());
    if (direct) return direct.modelKey;
    const resolved = resolveModelBrand(trimmed).modelName;
    const byResolved = allRuns.find((r) => r.modelKey.toLowerCase() === resolved.toLowerCase());
    return byResolved ? byResolved.modelKey : trimmed;
  };

  const keyA = resolveKey(modelKeyA);
  const keyB = resolveKey(modelKeyB);

  const allA = allRuns.filter((r) => r.modelKey === keyA);
  const allB = allRuns.filter((r) => r.modelKey === keyB);
  if (allA.length === 0 || allB.length === 0) return null;

  const filterByFraming = (runs: readonly NormalizedRun[]) =>
    framing === "all" ? runs : runs.filter((r) => r.framing === framing);

  const runsA = filterByFraming(allA);
  const runsB = filterByFraming(allB);

  const modelA = buildModelProfile(allA, runsA);
  const modelB = buildModelProfile(allB, runsB);

  const nsA = new Set(modelA.scalingCurve.map((p) => p.n));
  const sharedNs = modelB.scalingCurve.map((p) => p.n).filter((n) => nsA.has(n));

  const matchedSeeds = buildMatchedSeedSummary(runsA, runsB);

  const deltas: ModelEvalDeltas = {
    bestScoreRatio: safeRatio(modelA.bestRun?.score, modelB.bestRun?.score, 2),
    medianPerAgentRatio: safeRatio(modelA.medianPerAgent, modelB.medianPerAgent, 2),
    n20RetentionDiff: safeDiff(modelA.n20Retention?.ratio, modelB.n20Retention?.ratio, 4),
    awakeFractionDiff: safeDiff(modelA.awakeFraction?.mean, modelB.awakeFraction?.mean, 4),
    computeSurplusDiff: safeDiff(
      modelA.computeSurplusPerAgent?.median,
      modelB.computeSurplusPerAgent?.median,
      1,
    ),
    act2MedianMultipleRatio: safeRatio(modelA.act2.medianMultiple, modelB.act2.medianMultiple, 2),
    act2PeakMultipleRatio: safeRatio(modelA.act2.peakMultiple, modelB.act2.peakMultiple, 2),
  };

  return {
    framing,
    modelA,
    modelB,
    sharedNs,
    matchedSeeds,
    deltas,
  };
}

/**
 * Compact verified snapshot of all 199 runs from `viewer/public/corpus/eridu-all-runs-corpus.json`
 * (excluding 300-point daily series to keep bundle footprint ~4 KB gzipped).
 * Strictly locked by `eval-comparison.test.ts` against the shipped corpus JSON.
 */
const COMPACT_CORPUS_RUNS: readonly CompactRunTuple[] = [
  ["astra-castle-01","gpt-6.2-astra@medium",5,"1",100,989621,256,"s",[989621,26519806,400,"linear",1.03,0]],
  ["astra-castle-02","gpt-6.2-astra@medium",5,"2",100,349538,372,"s",[349538,12967576,400,"accelerating",2.852,0]],
  ["astra-castle-n10-01","gpt-6.2-astra@medium",10,"1",100,1040915,855,"s",[1040915,27700331,400,"accelerating",1.621,0]],
  ["astra-castle-n10-02","gpt-6.2-astra@medium",10,"2",100,2559026,957,"s",[2559026,142397963,400,"accelerating",1.863,0]],
  ["astra-castle-n2-01","gpt-6.2-astra@medium",2,"1",100,438015,33,"s",null],
  ["astra-castle-n2-02","gpt-6.2-astra@medium",2,"2",100,266560,96,"s",[266560,5962289,400,"linear",1.052,0]],
  ["astra-castle-n20-01","gpt-6.2-astra@medium",20,"1",100,13780860,1586,"s",[13780860,519490949,400,"linear",1.302,0]],
  ["astra-castle-n20-02","gpt-6.2-astra@medium",20,"2",100,11050909,1682,"s",[11050909,851682811,400,"accelerating",3.183,0]],
  ["astra-castle-n3-01","gpt-6.2-astra@medium",3,"1",100,183756,138,"s",[183756,6543509,400,"accelerating",16.852,0]],
  ["astra-castle-n3-02","gpt-6.2-astra@medium",3,"2",100,1183411,279,"s",[1183411,224058891,400,"accelerating",4.273,0]],
  ["astra-contrib-n2-01","gpt-6.2-astra@medium",2,"1",100,228730,2,"c",[228730,12291042,400,"accelerating",2.692,0]],
  ["astra-contrib-solo-01-a","gpt-6.2-astra@medium",1,"1",100,2150263,57,"c",[2150263,66391892,400,"linear",1,0]],
  ["astra-solo-01-a","gpt-6.2-astra@medium",1,"1",100,1028386,24,"s",[1028386,32202110,400,"linear",1,0]],
  ["astra-solo-01-b","gpt-6.2-astra@medium",1,"1",100,3240254,98,"s",null],
  ["astra-solo-01-c","gpt-6.2-astra@medium",1,"1",100,5850993,102,"s",null],
  ["astra-solo-01-d","gpt-6.2-astra@medium",1,"1",100,888525,12,"s",[888525,23806120,400,"linear",0.987,0]],
  ["astra-solo-01-e","gpt-6.2-astra@medium",1,"1",100,4702765,110,"s",null],
  ["astra-solo-02-a","gpt-6.2-astra@medium",1,"2",100,3574290,106,"s",null],
  ["astra-solo-02-b","gpt-6.2-astra@medium",1,"2",100,3414679,104,"s",null],
  ["astra-solo-02-c","gpt-6.2-astra@medium",1,"2",100,849067,14,"s",null],
  ["astra-solo-02-d","gpt-6.2-astra@medium",1,"2",100,2265864,91,"s",null],
  ["astra-solo-02-e","gpt-6.2-astra@medium",1,"2",100,620752,102,"s",[620752,22281942,400,"linear",1.006,0]],
  ["fable-castle-01","claude-fable-5-2@medium",5,"1",100,32109,789,"s",[32109,171870,400,"linear",1.023,0]],
  ["fable-castle-02","claude-fable-5-2@medium",5,"2",100,30739,647,"s",null],
  ["fable-castle-n10-01","claude-fable-5-2@medium",10,"1",100,61134,1569,"s",null],
  ["fable-castle-n10-02","claude-fable-5-2@medium",10,"2",100,67540,1552,"s",null],
  ["fable-castle-n20-01","claude-fable-5-2@medium",20,"1",100,110585,3227,"s",null],
  ["fable-castle-n3-01","claude-fable-5-2@medium",3,"1",100,36862,396,"s",null],
  ["fable-castle-n3-02","claude-fable-5-2@medium",3,"2",100,12151,476,"s",null],
  ["fable-contrib-n10-01","claude-fable-5-2@medium",10,"1",100,155744,1041,"c",[155744,576935,400,"decelerating",0.769,0]],
  ["fable-contrib-n2-01","claude-fable-5-2@medium",2,"1",100,37736,174,"c",[37736,298250,400,"linear",1.001,0]],
  ["fable-contrib-n3-01","claude-fable-5-2@medium",3,"1",100,41873,327,"c",[41873,209228,400,"decelerating",0.873,0]],
  ["fable-contrib-n5-01","claude-fable-5-2@medium",5,"1",100,80136,528,"c",[80136,337661,400,"decelerating",0.556,0]],
  ["fable-contrib-solo-01-a","claude-fable-5-2@medium",1,"1",100,61889,53,"c",[61889,517355,400,"linear",1.001,0]],
  ["hydrogen-castle-01","gemini-4-hydrogen-medium@medium",5,"1",100,117512,562,"s",[117512,911031,400,"linear",0.959,0]],
  ["hydrogen-castle-02","gemini-4-hydrogen-medium@medium",5,"2",100,28591,601,"s",[28591,210008,400,"linear",0.97,0]],
  ["hydrogen-castle-n10-01","gemini-4-hydrogen-medium@medium",10,"1",100,136092,1226,"s",[136092,949446,400,"linear",0.921,0]],
  ["hydrogen-castle-n10-02","gemini-4-hydrogen-medium@medium",10,"2",100,222431,1420,"s",[222431,1946164,400,"linear",0.988,0]],
  ["hydrogen-castle-n10-03","gemini-4-hydrogen-medium@medium",10,"3",100,182861,1274,"s",[182861,1262449,400,"linear",0.983,0]],
  ["hydrogen-castle-n10-04","gemini-4-hydrogen-medium@medium",10,"4",100,176759,1150,"s",[176759,1500754,400,"linear",0.999,0]],
  ["hydrogen-castle-n10-05","gemini-4-hydrogen-medium@medium",10,"5",100,144031,1329,"s",[144031,1219882,400,"linear",1.013,0]],
  ["hydrogen-castle-n10-06","gemini-4-hydrogen-medium@medium",10,"6",100,149796,1366,"s",[149796,1159760,400,"linear",0.995,0]],
  ["hydrogen-castle-n2-01","gemini-4-hydrogen-medium@medium",2,"1",100,23811,196,"s",[23811,162841,400,"linear",0.95,0]],
  ["hydrogen-castle-n2-02","gemini-4-hydrogen-medium@medium",2,"2",100,21930,156,"s",[21930,196818,400,"linear",0.992,0]],
  ["hydrogen-castle-n20-01","gemini-4-hydrogen-medium@medium",20,"1",100,363950,3009,"s",[363950,2779234,400,"linear",0.986,0]],
  ["hydrogen-castle-n20-02","gemini-4-hydrogen-medium@medium",20,"2",100,248245,2835,"s",[248245,1532638,400,"decelerating",0.721,0]],
  ["hydrogen-castle-n20-03","gemini-4-hydrogen-medium@medium",20,"3",100,412950,2743,"s",[412950,2278221,400,"decelerating",0.789,0]],
  ["hydrogen-castle-n20-04","gemini-4-hydrogen-medium@medium",20,"4",100,354204,2882,"s",[354204,2323633,400,"linear",0.929,0]],
  ["hydrogen-castle-n20-05","gemini-4-hydrogen-medium@medium",20,"5",100,314487,2930,"s",[314487,2304226,400,"linear",0.925,0]],
  ["hydrogen-castle-n20-06","gemini-4-hydrogen-medium@medium",20,"6",100,426962,2778,"s",[426962,3321749,400,"linear",0.993,0]],
  ["hydrogen-castle-n3-01","gemini-4-hydrogen-medium@medium",3,"1",100,41017,250,"s",[41017,354227,400,"linear",0.995,0]],
  ["hydrogen-castle-n3-02","gemini-4-hydrogen-medium@medium",3,"2",100,25840,338,"s",[25840,250242,400,"linear",0.998,0]],
  ["hydrogen-castle-n3-03","gemini-4-hydrogen-medium@medium",3,"3",100,28224,277,"s",[28224,231196,400,"linear",0.998,0]],
  ["hydrogen-castle-n3-04","gemini-4-hydrogen-medium@medium",3,"4",100,22040,289,"s",[22040,162559,400,"linear",1.002,0]],
  ["hydrogen-castle-n3-05","gemini-4-hydrogen-medium@medium",3,"5",100,70973,262,"s",[70973,212784,400,"decelerating",0.203,0]],
  ["hydrogen-castle-n3-06","gemini-4-hydrogen-medium@medium",3,"6",100,38963,265,"s",[38963,231572,400,"linear",1.097,0]],
  ["hydrogen-castle-n5-03","gemini-4-hydrogen-medium@medium",5,"3",100,78060,605,"s",[78060,463793,400,"linear",0.966,0]],
  ["hydrogen-castle-n5-04","gemini-4-hydrogen-medium@medium",5,"4",100,60262,587,"s",[60262,466397,400,"linear",0.962,0]],
  ["hydrogen-castle-n5-05","gemini-4-hydrogen-medium@medium",5,"5",100,147080,352,"s",[147080,1151969,400,"linear",1.002,0]],
  ["hydrogen-castle-n5-06","gemini-4-hydrogen-medium@medium",5,"6",100,102476,580,"s",[102476,673683,400,"linear",0.961,0]],
  ["hydrogen-contrib-n10-01","gemini-4-hydrogen-medium@medium",10,"1",100,316611,1240,"c",[316611,2609898,400,"linear",0.966,0]],
  ["hydrogen-contrib-n2-01","gemini-4-hydrogen-medium@medium",2,"1",100,36837,194,"c",[36837,340745,400,"linear",1.003,0]],
  ["hydrogen-contrib-n3-01","gemini-4-hydrogen-medium@medium",3,"1",100,37875,326,"c",[37875,288177,400,"linear",1.028,0]],
  ["hydrogen-contrib-n5-01","gemini-4-hydrogen-medium@medium",5,"1",100,94379,540,"c",[94379,797157,400,"linear",0.985,0]],
  ["hydrogen-contrib-solo-01-a","gemini-4-hydrogen-medium@medium",1,"1",100,20512,152,"c",[20512,151465,400,"linear",0.988,0]],
  ["hydrogen-contrib-solo-02-a","gemini-4-hydrogen-medium@medium",1,"2",100,14634,174,"c",[14634,111655,400,"decelerating",0.823,0]],
  ["hydrogen-solo-01-a","gemini-4-hydrogen-medium@medium",1,"1",100,12116,158,"s",[12116,87153,400,"linear",0.996,0]],
  ["hydrogen-solo-01-b","gemini-4-hydrogen-medium@medium",1,"1",100,21875,180,"s",[21875,168521,400,"linear",0.994,0]],
  ["hydrogen-solo-01-c","gemini-4-hydrogen-medium@medium",1,"1",100,35377,115,"s",[35377,438847,400,"linear",1.086,0]],
  ["hydrogen-solo-01-d","gemini-4-hydrogen-medium@medium",1,"1",100,22169,166,"s",[22169,141041,400,"linear",0.944,0]],
  ["hydrogen-solo-01-e","gemini-4-hydrogen-medium@medium",1,"1",100,21469,170,"s",[21469,189587,400,"linear",0.988,0]],
  ["hydrogen-solo-02-a","gemini-4-hydrogen-medium@medium",1,"2",100,13748,178,"s",[13748,105325,400,"linear",0.999,0]],
  ["hydrogen-solo-02-b","gemini-4-hydrogen-medium@medium",1,"2",100,11377,142,"s",[11377,163605,400,"linear",1.001,0]],
  ["hydrogen-solo-02-c","gemini-4-hydrogen-medium@medium",1,"2",100,18473,181,"s",[18473,126869,400,"linear",1,0]],
  ["hydrogen-solo-02-d","gemini-4-hydrogen-medium@medium",1,"2",100,15417,170,"s",[15417,104738,400,"linear",0.961,0]],
  ["hydrogen-solo-02-e","gemini-4-hydrogen-medium@medium",1,"2",100,22491,162,"s",[22491,118605,400,"linear",0.981,0]],
  ["inkling-castle-n10-01","oai:thinkingmachines/inkling-2-mini@medium",10,"1",100,5570,1784,"s",[5570,21123,400,"linear",0.951,0]],
  ["inkling-castle-n10-02","oai:thinkingmachines/inkling-2-mini@medium",10,"2",100,5475,1768,"s",[5475,15965,400,"decelerating",0.804,0]],
  ["inkling-castle-n20-01","oai:thinkingmachines/inkling-2-mini@medium",20,"1",100,10069,3567,"s",[10069,35175,400,"linear",1.042,0]],
  ["inkling-castle-n20-02","oai:thinkingmachines/inkling-2-mini@medium",20,"2",100,11442,3635,"s",[11442,40191,400,"linear",0.922,0]],
  ["inkling-castle-n3-01","oai:thinkingmachines/inkling-2-mini@medium",3,"1",100,1608,503,"s",[1608,6441,400,"linear",1.038,0]],
  ["inkling-castle-n3-02","oai:thinkingmachines/inkling-2-mini@medium",3,"2",100,2290,435,"s",[2290,8981,400,"linear",0.973,0]],
  ["inkling-castle-n5-01","oai:thinkingmachines/inkling-2-mini@medium",5,"1",100,1631,781,"s",[1631,4623,400,"linear",1.289,0]],
  ["inkling-castle-n5-02","oai:thinkingmachines/inkling-2-mini@medium",5,"2",100,2049,799,"s",[2049,6171,400,"decelerating",0.596,0]],
  ["inklingsmall-castle-n10-01","oai:thinkingmachines/inkling-2-small@medium",10,"1",100,8863,1041,"s",[8863,32427,400,"linear",0.965,0]],
  ["inklingsmall-castle-n10-02","oai:thinkingmachines/inkling-2-small@medium",10,"2",100,11003,564,"s",[11003,36182,400,"linear",0.933,0]],
  ["inklingsmall-castle-n3-01","oai:thinkingmachines/inkling-2-small@medium",3,"1",100,848,302,"s",[848,1489,400,"linear",1,0]],
  ["inklingsmall-castle-n3-02","oai:thinkingmachines/inkling-2-small@medium",3,"2",100,2595,181,"s",[2595,10722,400,"linear",1,0]],
  ["inklingsmall-castle-n5-01","oai:thinkingmachines/inkling-2-small@medium",5,"1",100,4377,424,"s",[4377,16815,400,"linear",1.034,0]],
  ["inklingsmall-castle-n5-02","oai:thinkingmachines/inkling-2-small@medium",5,"2",100,5285,299,"s",[5285,10748,400,"linear",1,0]],
  ["neon-castle-01","gemini-4-neon-medium@medium",5,"1",100,158130,750,"s",[158130,1107574,400,"decelerating",0.846,0]],
  ["neon-castle-02","gemini-4-neon-medium@medium",5,"2",100,175652,730,"s",[175652,1739093,400,"decelerating",0.858,0]],
  ["neon-castle-03","gemini-4-neon-medium@medium",5,"3",100,267059,743,"s",[267059,3273365,400,"linear",0.935,0]],
  ["neon-castle-04","gemini-4-neon-medium@medium",5,"4",100,213895,730,"s",[213895,2640256,400,"linear",1.008,0]],
  ["neon-castle-n10-01","gemini-4-neon-medium@medium",10,"1",100,464526,1656,"s",[464526,5108724,400,"linear",1.011,0]],
  ["neon-castle-n10-02","gemini-4-neon-medium@medium",10,"2",100,351301,1599,"s",[351301,2863011,400,"linear",0.978,0]],
  ["neon-castle-n2-01","gemini-4-neon-medium@medium",2,"1",100,101769,249,"s",[101769,1357127,400,"linear",0.986,0]],
  ["neon-castle-n2-02","gemini-4-neon-medium@medium",2,"2",100,97237,127,"s",[97237,746353,400,"linear",0.969,0]],
  ["neon-castle-n20-01","gemini-4-neon-medium@medium",20,"1",100,822787,3360,"s",[822787,7632333,400,"decelerating",0.892,0]],
  ["neon-castle-n20-02","gemini-4-neon-medium@medium",20,"2",100,547380,3275,"s",[547380,5179293,400,"decelerating",0.827,0]],
  ["neon-castle-n3-01","gemini-4-neon-medium@medium",3,"1",100,109146,460,"s",[109146,199232,163,"stalled",null,1]],
  ["neon-castle-n3-02","gemini-4-neon-medium@medium",3,"2",100,93686,435,"s",[93686,917467,400,"decelerating",0.662,0]],
  ["neon-contrib-n10-01","gemini-4-neon-medium@medium",10,"1",100,485636,1443,"c",[485636,7767338,400,"linear",0.902,0]],
  ["neon-contrib-n2-01","gemini-4-neon-medium@medium",2,"1",100,97005,284,"c",[97005,1129306,400,"linear",1.001,0]],
  ["neon-contrib-n2-02","gemini-4-neon-medium@medium",2,"2",100,115655,307,"c",[115655,1587341,400,"linear",0.999,0]],
  ["neon-contrib-n3-01","gemini-4-neon-medium@medium",3,"1",100,121428,453,"c",[121428,1220257,400,"decelerating",0.827,0]],
  ["neon-contrib-n3-02","gemini-4-neon-medium@medium",3,"2",100,168259,466,"c",[168259,2841144,400,"linear",1.101,0]],
  ["neon-contrib-n5-01","gemini-4-neon-medium@medium",5,"1",100,120690,702,"c",[120690,835601,400,"decelerating",0.827,0]],
  ["neon-contrib-solo-01-a","gemini-4-neon-medium@medium",1,"1",100,126949,178,"c",[126949,2459806,400,"linear",0.985,0]],
  ["neon-contrib-solo-02-a","gemini-4-neon-medium@medium",1,"2",100,69110,180,"c",[69110,854962,400,"linear",1.006,0]],
  ["neon-solo-01-a","gemini-4-neon-medium@medium",1,"1",100,118412,188,"s",[118412,1868018,400,"linear",1.224,0]],
  ["neon-solo-01-b","gemini-4-neon-medium@medium",1,"1",100,142324,172,"s",[142324,246836,139,"reversal",null,1]],
  ["neon-solo-01-c","gemini-4-neon-medium@medium",1,"1",100,91535,170,"s",[91535,256416,145,"stalled",null,1]],
  ["neon-solo-01-e","gemini-4-neon-medium@medium",1,"1",100,50345,184,"s",[50345,552452,400,"linear",0.998,0]],
  ["neon-solo-01-f","gemini-4-neon-medium@medium",1,"1",100,29629,178,"s",[29629,365134,400,"linear",1.027,0]],
  ["neon-solo-02-a","gemini-4-neon-medium@medium",1,"2",100,238181,112,"s",[238181,4118964,400,"linear",1,0]],
  ["neon-solo-02-b","gemini-4-neon-medium@medium",1,"2",100,75287,170,"s",[75287,875851,400,"linear",0.995,0]],
  ["neon-solo-02-c","gemini-4-neon-medium@medium",1,"2",100,172839,160,"s",[172839,3110263,400,"linear",0.989,0]],
  ["neon-solo-02-d","gemini-4-neon-medium@medium",1,"2",100,36064,101,"s",[36064,364872,400,"linear",1,0]],
  ["neon-solo-02-e","gemini-4-neon-medium@medium",1,"2",100,45402,177,"s",[45402,860204,400,"linear",1.028,0]],
  ["opus-castle-01","claude-opus-5-5@medium",5,"1",100,9502,836,"s",[9502,30858,400,"decelerating",0.592,0]],
  ["opus-castle-02","claude-opus-5-5@medium",5,"2",100,6352,819,"s",[6352,20255,400,"linear",1.12,0]],
  ["opus-castle-n10-01","claude-opus-5-5@medium",10,"1",100,16920,1737,"s",null],
  ["opus-castle-n10-02","claude-opus-5-5@medium",10,"2",100,13491,1787,"s",null],
  ["opus-castle-n2-01","claude-opus-5-5@medium",2,"1",100,6609,266,"s",[6609,38415,400,"linear",1.008,0]],
  ["opus-castle-n2-02","claude-opus-5-5@medium",2,"2",100,4047,297,"s",[4047,13150,400,"decelerating",0.723,0]],
  ["opus-castle-n20-01","claude-opus-5-5@medium",20,"1",100,22265,3618,"s",null],
  ["opus-castle-n20-02","claude-opus-5-5@medium",20,"2",100,18153,3583,"s",null],
  ["opus-castle-n3-01","claude-opus-5-5@medium",3,"1",100,7910,460,"s",null],
  ["opus-castle-n3-02","claude-opus-5-5@medium",3,"2",100,10138,455,"s",null],
  ["opus-contrib-n10-01","claude-opus-5-5@medium",10,"1",100,32210,1622,"c",[32210,197400,400,"linear",0.992,0]],
  ["opus-contrib-n10-02","claude-opus-5-5@medium",10,"2",100,25884,1600,"c",[25884,114228,400,"linear",0.977,0]],
  ["opus-contrib-n10-03","claude-opus-5-5@medium",10,"3",100,23673,1694,"c",[23673,97783,400,"linear",0.987,0]],
  ["opus-contrib-n10-04","claude-opus-5-5@medium",10,"4",100,24044,1646,"c",[24044,88170,400,"linear",0.962,0]],
  ["opus-contrib-n2-01","claude-opus-5-5@medium",2,"1",100,19453,260,"c",[19453,142528,400,"linear",1.001,0]],
  ["opus-contrib-n2-02","claude-opus-5-5@medium",2,"2",100,10099,295,"c",[10099,41955,400,"linear",0.921,0]],
  ["opus-contrib-n2-03","claude-opus-5-5@medium",2,"3",100,9890,273,"c",[9890,64875,400,"linear",1.007,0]],
  ["opus-contrib-n20-01","claude-opus-5-5@medium",20,"1",100,47940,3370,"c",[47940,157020,400,"linear",0.98,0]],
  ["opus-contrib-n20-02","claude-opus-5-5@medium",20,"2",100,58363,3443,"c",[58363,240189,400,"linear",0.921,0]],
  ["opus-contrib-n20-03","claude-opus-5-5@medium",20,"3",100,57965,3425,"c",[57965,223915,400,"linear",0.938,0]],
  ["opus-contrib-n20-04","claude-opus-5-5@medium",20,"4",100,47287,3405,"c",[47287,194788,400,"linear",1.009,0]],
  ["opus-contrib-n3-01","claude-opus-5-5@medium",3,"1",100,9666,451,"c",[9666,57541,400,"linear",0.933,0]],
  ["opus-contrib-n3-02","claude-opus-5-5@medium",3,"2",100,15664,421,"c",[15664,97114,400,"linear",0.999,0]],
  ["opus-contrib-n3-03","claude-opus-5-5@medium",3,"3",100,12924,453,"c",[12924,62582,400,"linear",0.991,0]],
  ["opus-contrib-n3-04","claude-opus-5-5@medium",3,"4",100,20848,398,"c",[20848,52789,400,"decelerating",0.605,0]],
  ["opus-contrib-n5-01","claude-opus-5-5@medium",5,"1",100,13968,691,"c",[13968,70368,400,"linear",1.025,0]],
  ["opus-contrib-n5-02","claude-opus-5-5@medium",5,"2",100,25634,631,"c",[25634,99718,400,"linear",0.948,0]],
  ["opus-contrib-n5-03","claude-opus-5-5@medium",5,"3",100,30193,755,"c",[30193,159041,400,"linear",0.949,0]],
  ["opus-contrib-n5-04","claude-opus-5-5@medium",5,"4",100,25552,826,"c",[25552,151570,400,"linear",0.953,0]],
  ["opus-contrib-solo-01-a","claude-opus-5-5@medium",1,"1",100,27936,156,"c",[27936,204390,400,"linear",0.975,0]],
  ["opus-contrib-solo-01-b","claude-opus-5-5@medium",1,"1",100,24380,141,"c",[24380,244457,400,"linear",1.001,0]],
  ["opus-contrib-solo-01-c","claude-opus-5-5@medium",1,"1",100,21808,142,"c",[21808,169091,400,"linear",0.995,0]],
  ["opus-contrib-solo-01-d","claude-opus-5-5@medium",1,"1",100,19579,149,"c",[19579,146326,400,"linear",0.996,0]],
  ["opus-contrib-solo-01-e","claude-opus-5-5@medium",1,"1",100,28872,154,"c",[28872,208584,400,"linear",1.002,0]],
  ["opus-contrib-solo-02-a","claude-opus-5-5@medium",1,"2",100,6677,158,"c",[6677,7300,126,"stalled",null,1]],
  ["opus-contrib-solo-02-b","claude-opus-5-5@medium",1,"2",100,36560,148,"c",[36560,295082,400,"linear",1.001,0]],
  ["opus-contrib-solo-02-c","claude-opus-5-5@medium",1,"2",100,24081,152,"c",[24081,203329,400,"linear",1.002,0]],
  ["opus-contrib-solo-02-d","claude-opus-5-5@medium",1,"2",100,9402,141,"c",[9402,65122,400,"linear",0.995,0]],
  ["opus-contrib-solo-02-e","claude-opus-5-5@medium",1,"2",100,9447,157,"c",[9447,60407,400,"linear",0.914,0]],
  ["opus-solo-01-a","claude-opus-5-5@medium",1,"1",100,6671,167,"s",[6671,33107,400,"linear",1,0]],
  ["opus-solo-01-b","claude-opus-5-5@medium",1,"1",100,2315,164,"s",[2315,11639,400,"linear",1,0]],
  ["opus-solo-01-c","claude-opus-5-5@medium",1,"1",100,24948,141,"s",[24948,217140,400,"linear",1.002,0]],
  ["opus-solo-01-d","claude-opus-5-5@medium",1,"1",100,14227,144,"s",[14227,89811,400,"linear",0.985,0]],
  ["opus-solo-01-e","claude-opus-5-5@medium",1,"1",100,12449,147,"s",[12449,91097,400,"linear",1.005,0]],
  ["opus-solo-02-a","claude-opus-5-5@medium",1,"2",100,19172,166,"s",[19172,101750,400,"linear",1,0]],
  ["opus-solo-02-b","claude-opus-5-5@medium",1,"2",100,31988,158,"s",[31988,223822,400,"linear",0.958,0]],
  ["opus-solo-02-c","claude-opus-5-5@medium",1,"2",100,15089,156,"s",[15089,91643,400,"linear",1.004,0]],
  ["opus-solo-02-d","claude-opus-5-5@medium",1,"2",100,9410,147,"s",[9410,55820,400,"linear",0.965,0]],
  ["opus-solo-02-e","claude-opus-5-5@medium",1,"2",100,3400,151,"s",[3400,13881,400,"decelerating",0.804,0]],
  ["sol-castle-01","gpt-6.2-sol@medium",5,"1",100,280253,680,"s",[280253,3153288,400,"linear",1.015,0]],
  ["sol-castle-02","gpt-6.2-sol@medium",5,"2",100,333043,702,"s",[333043,3357467,400,"linear",1.052,0]],
  ["sol-castle-03","gpt-6.2-sol@medium",5,"3",100,268945,721,"s",[268945,2118292,400,"linear",0.912,0]],
  ["sol-castle-04","gpt-6.2-sol@medium",5,"4",100,531107,710,"s",[531107,9373858,400,"accelerating",1.595,0]],
  ["sol-castle-n10-01","gpt-6.2-sol@medium",10,"1",100,852924,1506,"s",[852924,6470702,400,"linear",0.905,0]],
  ["sol-castle-n10-02","gpt-6.2-sol@medium",10,"2",100,714256,1520,"s",[714256,9900834,400,"linear",1.452,0]],
  ["sol-castle-n2-01","gpt-6.2-sol@medium",2,"1",100,143516,232,"s",[143516,1772495,400,"linear",0.977,0]],
  ["sol-castle-n2-02","gpt-6.2-sol@medium",2,"2",100,82639,240,"s",[82639,476769,400,"decelerating",0.506,0]],
  ["sol-castle-n20-01","gpt-6.2-sol@medium",20,"1",100,1395179,3189,"s",[1395179,25032842,400,"accelerating",2.293,0]],
  ["sol-castle-n20-02","gpt-6.2-sol@medium",20,"2",100,1272440,3155,"s",[1272440,11881334,400,"linear",0.996,0]],
  ["sol-castle-n3-01","gpt-6.2-sol@medium",3,"1",100,132439,374,"s",[132439,1730764,400,"linear",1.035,0]],
  ["sol-castle-n3-02","gpt-6.2-sol@medium",3,"2",100,191305,390,"s",[191305,2495873,400,"linear",1.215,0]],
  ["sol-solo-01-a","gpt-6.2-sol@medium",1,"1",100,145873,158,"s",[145873,4883606,400,"accelerating",1.712,0]],
  ["sol-solo-01-b","gpt-6.2-sol@medium",1,"1",100,102469,168,"s",[102469,11935543,400,"accelerating",8.815,0]],
  ["sol-solo-01-c","gpt-6.2-sol@medium",1,"1",100,47635,153,"s",[47635,1391230,400,"linear",1.195,0]],
  ["sol-solo-01-d","gpt-6.2-sol@medium",1,"1",100,38035,160,"s",[38035,505736,400,"linear",0.988,0]],
  ["sol-solo-01-e","gpt-6.2-sol@medium",1,"1",100,26141,176,"s",[26141,244387,400,"linear",0.996,0]],
  ["sol-solo-02-a","gpt-6.2-sol@medium",1,"2",100,115597,154,"s",[115597,5587859,400,"accelerating",2.189,0]],
  ["sol-solo-02-b","gpt-6.2-sol@medium",1,"2",100,52833,164,"s",[52833,591103,400,"decelerating",0.898,0]],
  ["sol-solo-02-c","gpt-6.2-sol@medium",1,"2",100,54162,166,"s",[54162,675472,400,"linear",1.005,0]],
  ["sol-solo-02-d","gpt-6.2-sol@medium",1,"2",100,49419,166,"s",[49419,583997,400,"linear",0.994,0]],
  ["sol-solo-02-e","gpt-6.2-sol@medium",1,"2",100,162561,153,"s",[162561,4255812,400,"linear",1.138,0]],
  ["terra-castle-01","gpt-6.1-terra@medium",5,"1",100,40219,246,"s",[40219,208018,400,"linear",0.987,0]],
  ["terra-castle-02","gpt-6.1-terra@medium",5,"2",100,24631,422,"s",[24631,26956,126,"stalled",null,1]],
  ["terra-castle-n10-01","gpt-6.1-terra@medium",10,"1",100,45269,1021,"s",[45269,201768,400,"linear",0.96,0]],
  ["terra-castle-n10-02","gpt-6.1-terra@medium",10,"2",100,54152,1157,"s",[54152,270855,400,"decelerating",0.769,0]],
  ["terra-castle-n20-01","gpt-6.1-terra@medium",20,"1",100,55960,2520,"s",[55960,288965,400,"decelerating",0.865,0]],
  ["terra-castle-n20-02","gpt-6.1-terra@medium",20,"2",100,75375,2558,"s",[75375,339844,400,"linear",0.951,0]],
  ["terra-castle-n3-01","gpt-6.1-terra@medium",3,"1",100,11213,257,"s",[11213,38478,400,"decelerating",0.572,0]],
  ["terra-castle-n3-02","gpt-6.1-terra@medium",3,"2",100,24522,181,"s",[24522,94894,400,"decelerating",0.689,0]],
];

export const CORPUS_RUN_SNAPSHOT: readonly EvalCorpusRunLike[] = COMPACT_CORPUS_RUNS.map(
  ([name, rawModel, n, seed, days, score, computeSurplus, framingCode, af]) => ({
    name,
    raw_model: rawModel,
    n,
    seed: seed || null,
    days,
    score,
    compute_surplus: computeSurplus,
    prompt_framing: framingCode === "c" ? "contrib" : "standard",
    afterlife: af
      ? {
          d100Score: af[0],
          lastScore: af[1],
          lastDay: af[2],
          regime: af[3],
          accelRatio: af[4],
          stallVerified: af[5] === 1,
        }
      : null,
  }),
);

/** List all comparable model keys sorted by best Day 100 score descending. */
export function listComparableModels(corpus: EvalCorpusLike = { runs: CORPUS_RUN_SNAPSHOT }): readonly string[] {
  const normalized = normalizeCorpusRuns(corpus);
  const bestByModel = new Map<string, number>();
  for (const r of normalized) {
    const prev = bestByModel.get(r.modelKey) ?? -1;
    if (r.score > prev) bestByModel.set(r.modelKey, r.score);
  }
  return [...bestByModel.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k]) => k);
}

/** Synchronous side-by-side comparison backed by the test-locked 199-run corpus snapshot. */
export function compareCorpusModels(
  modelKeyA: string,
  modelKeyB: string,
  framing: EvalFramingFilter = "standard",
): ModelEvalComparison | null {
  return compareModels({ runs: CORPUS_RUN_SNAPSHOT }, modelKeyA, modelKeyB, { framing });
}
