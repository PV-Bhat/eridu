/**
 * Project ERiDU — Grounded Model Cards & Research Figures Data Builder (v12.3.0)
 *
 * Pure builder computing exact, corpus-grounded statistics for all 9 models in
 * `viewer/public/corpus/eridu-all-runs-corpus.json` with zero fabricated numbers.
 *
 * Static snapshot `MODEL_CARDS_DATA` stays lightweight (no 800 KB JSON import in
 * the main bundle) and is strictly locked against `eridu-all-runs-corpus.json`
 * in `model-cards-data.test.ts`.
 */

import { resolveModelBrand, type ModelLabId } from "../brand";
import { CORPUS_FACTS } from "../corpus-facts";

export type PromptFraming = "standard" | "contrib";

export interface ModelBestDay100 {
  score: number;
  runId: string;
  agents: number;
  framing: PromptFraming;
}

export interface ModelN20Retention {
  /** World-matched per-agent retention ratio σ = (Score_20 / 20) / SoloBaseline (4-decimal precision). */
  ratio: number;
  /** Total standard N=20 runs for this model in the corpus. */
  n: number;
  /** Number of standard N=20 runs entering the matched-seed estimator. */
  matchedN: number;
  /** Number of standard N=1 solo baseline runs for this model. */
  soloCount: number;
  /** Number of matched world seeds ({1, 2}) paired between N=20 and N=1. */
  matchedSeeds: number;
  /** Matched-seed mean per-agent Day 100 score at N=20 (rounded integer). */
  swarmPerAgent: number;
  /** Matched-seed mean Day 100 solo baseline score at N=1 (rounded integer). */
  soloBaseline: number;
}

export interface ModelRegimeMix {
  accelerating: number;
  nearLinear: number;
  decelerating: number;
  stalled: number;
  reversal: number;
  total: number;
}

export interface ModelPeakAct2 {
  multiple: number;
  runId: string;
  lastDay: number;
}

export interface ModelCardData {
  /** Canonical model filter key passed to `onOpenModelCities(modelKey)` (matches Atlas modelName & search). */
  modelKey: string;
  /** Canonical raw requested model identifier from the corpus. */
  rawModelId: string;
  labId: ModelLabId;
  labName: string;
  labShort: string;
  displayName: string;
  shortName: string;
  runCount: number;
  standardCount: number;
  contribCount: number;
  /** Number of complete standard N=20 runs for this model. */
  n20StandardCount: number;
  /** Number of complete standard N=1 solo baseline runs for this model. */
  soloStandardCount: number;
  bestDay100: ModelBestDay100;
  /**
   * Per-agent retention at N=20 vs matched N=1 solo baseline (standard framing).
   * Strictly `null` when the model lacks either standard N=20 runs or a standard N=1 solo baseline.
   */
  n20Retention: ModelN20Retention | null;
  regimes: ModelRegimeMix;
  peakAct2: ModelPeakAct2 | null;
}

export interface CorpusRunInputLike {
  name?: string;
  model?: string;
  raw_model?: string;
  lab?: string;
  n?: number;
  seed?: string | null;
  days?: number;
  score?: number;
  prompt_framing?: string;
  afterlife?: {
    to?: number;
    lastDay?: number;
    d100Score?: number;
    lastScore?: number;
    regime?: string;
  } | null;
}

export interface ModelCardsCorpusLike {
  runs?: ReadonlyArray<CorpusRunInputLike>;
}

export interface ResearchFigureDoor {
  /** 0-based chapter index matching FindingsModal's 7 chapters (00–06). */
  chapterIndex: number;
  num: string;
  chapterId: string;
  question: string;
  /** Concise grounded population & evidence readout (prints `n`). */
  populationNote: string;
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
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

/**
 * Pure builder computing exact per-model cards from a parsed `eridu-all-runs-corpus.json`.
 * Sorted deterministically by best Day 100 score descending (tie-break by displayName).
 */
export function computeModelCards(corpus: ModelCardsCorpusLike): ModelCardData[] {
  const runs = Array.isArray(corpus.runs) ? corpus.runs : [];

  interface Bucket {
    rawModelId: string;
    brand: ReturnType<typeof resolveModelBrand>;
    runs: CorpusRunInputLike[];
  }

  const buckets = new Map<string, Bucket>();

  for (const run of runs) {
    const rawCandidate = (run.raw_model ?? run.model ?? "").trim();
    if (!rawCandidate) continue;
    const brand = resolveModelBrand(rawCandidate, run.name);
    const key = brand.modelName;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        rawModelId: brand.rawModelId,
        brand,
        runs: [],
      };
      buckets.set(key, bucket);
    }
    bucket.runs.push(run);
  }

  const cards: ModelCardData[] = [];

  for (const [displayName, bucket] of buckets.entries()) {
    const list = bucket.runs;
    let standardCount = 0;
    let contribCount = 0;

    let bestScore = -1;
    let bestRunId = "";
    let bestAgents = 0;
    let bestFraming: PromptFraming = "standard";

    const n1Std: CorpusRunInputLike[] = [];
    const n20Std: CorpusRunInputLike[] = [];

    const regimes: ModelRegimeMix = {
      accelerating: 0,
      nearLinear: 0,
      decelerating: 0,
      stalled: 0,
      reversal: 0,
      total: 0,
    };

    let peakMult = 0;
    let peakRunId = "";
    let peakLastDay = 0;

    for (const r of list) {
      const framing = normalizeFraming(r.prompt_framing);
      if (framing === "contrib") contribCount++;
      else standardCount++;

      const score = typeof r.score === "number" && Number.isFinite(r.score) ? r.score : 0;
      const days = typeof r.days === "number" && Number.isFinite(r.days) ? r.days : 0;
      const agents = typeof r.n === "number" && Number.isFinite(r.n) ? r.n : 0;
      const runName = (r.name ?? "").trim();

      if (score > bestScore || (score === bestScore && runName.localeCompare(bestRunId) < 0)) {
        bestScore = score;
        bestRunId = runName;
        bestAgents = agents;
        bestFraming = framing;
      }

      if (framing === "standard" && days >= 100 && score > 0) {
        if (agents === 1) n1Std.push(r);
        else if (agents === 20) n20Std.push(r);
      }

      const af = r.afterlife;
      if (
        af &&
        typeof af.d100Score === "number" &&
        af.d100Score > 0 &&
        typeof af.lastScore === "number" &&
        Number.isFinite(af.lastScore)
      ) {
        regimes.total++;
        const mult = af.lastScore / af.d100Score;
        if (mult > peakMult || (mult === peakMult && runName.localeCompare(peakRunId) < 0)) {
          peakMult = mult;
          peakRunId = runName;
          peakLastDay = typeof af.lastDay === "number" ? af.lastDay : typeof af.to === "number" ? af.to : 400;
        }
        if (af.regime === "accelerating") regimes.accelerating++;
        else if (af.regime === "linear") regimes.nearLinear++;
        else if (af.regime === "decelerating") regimes.decelerating++;
        else if (af.regime === "stalled") regimes.stalled++;
        else if (af.regime === "reversal") regimes.reversal++;
      }
    }

    // Per-agent retention at N=20 vs matched N=1 solo baseline (matches findings-analytics.ts `matched_mean`)
    let n20Retention: ModelN20Retention | null = null;
    if (n20Std.length > 0 && n1Std.length > 0) {
      const soloBySeed = new Map<string, number[]>();
      for (const s of n1Std) {
        const sk = normalizeSeed(s.seed);
        const arr = soloBySeed.get(sk) ?? [];
        arr.push(s.score!);
        soloBySeed.set(sk, arr);
      }
      const n20BySeed = new Map<string, number[]>();
      for (const sw of n20Std) {
        const sk = normalizeSeed(sw.seed);
        const arr = n20BySeed.get(sk) ?? [];
        arr.push(sw.score! / 20);
        n20BySeed.set(sk, arr);
      }
      const matchedSeeds = ["1", "2"].filter(
        (sk) => (soloBySeed.get(sk)?.length ?? 0) > 0 && (n20BySeed.get(sk)?.length ?? 0) > 0,
      );

      let swarmPerAgent: number;
      let soloBaseline: number;
      let matchedN: number;

      if (matchedSeeds.length > 0) {
        swarmPerAgent = mean(matchedSeeds.map((sk) => mean(n20BySeed.get(sk)!)));
        soloBaseline = mean(matchedSeeds.map((sk) => mean(soloBySeed.get(sk)!)));
        matchedN = matchedSeeds.reduce((acc, sk) => acc + (n20BySeed.get(sk)?.length ?? 0), 0);
      } else {
        swarmPerAgent = median(n20Std.map((r) => r.score! / 20));
        soloBaseline = median(n1Std.map((r) => r.score!));
        matchedN = n20Std.length;
      }

      if (soloBaseline > 0 && Number.isFinite(swarmPerAgent / soloBaseline)) {
        n20Retention = {
          ratio: Math.round((swarmPerAgent / soloBaseline) * 10000) / 10000,
          n: n20Std.length,
          matchedN,
          soloCount: n1Std.length,
          matchedSeeds: matchedSeeds.length,
          swarmPerAgent: Math.round(swarmPerAgent),
          soloBaseline: Math.round(soloBaseline),
        };
      }
    }

    cards.push({
      modelKey: displayName,
      rawModelId: bucket.rawModelId,
      labId: bucket.brand.labId,
      labName: bucket.brand.labName,
      labShort: bucket.brand.labShort,
      displayName,
      shortName: bucket.brand.modelShort,
      runCount: list.length,
      standardCount,
      contribCount,
      n20StandardCount: n20Std.length,
      soloStandardCount: n1Std.length,
      bestDay100: {
        score: Math.max(0, bestScore),
        runId: bestRunId,
        agents: bestAgents,
        framing: bestFraming,
      },
      n20Retention,
      regimes,
      peakAct2:
        regimes.total > 0 && peakRunId
          ? {
              multiple: Math.round(peakMult * 100) / 100,
              runId: peakRunId,
              lastDay: peakLastDay,
            }
          : null,
    });
  }

  cards.sort(
    (a, b) => b.bestDay100.score - a.bestDay100.score || a.displayName.localeCompare(b.displayName),
  );

  return cards;
}

/**
 * Verified static snapshot of all 9 models from `viewer/public/corpus/eridu-all-runs-corpus.json`.
 * Locked by unit test in `model-cards-data.test.ts` so every figure stays 100% grounded.
 */
export const MODEL_CARDS_DATA: readonly ModelCardData[] = [
  {
    modelKey: "GPT-6.2 Astra",
    rawModelId: "gpt-6.2-astra@medium",
    labId: "openai",
    labName: "OpenAI",
    labShort: "OpenAI",
    displayName: "GPT-6.2 Astra",
    shortName: "Astra",
    runCount: 22,
    standardCount: 20,
    contribCount: 2,
    n20StandardCount: 2,
    soloStandardCount: 10,
    bestDay100: {
      score: 13780860,
      runId: "astra-castle-n20-01",
      agents: 20,
      framing: "standard",
    },
    n20Retention: {
      ratio: 0.2348,
      n: 2,
      matchedN: 2,
      soloCount: 10,
      matchedSeeds: 2,
      swarmPerAgent: 620794,
      soloBaseline: 2643558,
    },
    regimes: {
      accelerating: 7,
      nearLinear: 7,
      decelerating: 0,
      stalled: 0,
      reversal: 0,
      total: 14,
    },
    peakAct2: {
      multiple: 189.33,
      runId: "astra-castle-n3-02",
      lastDay: 400,
    },
  },
  {
    modelKey: "GPT-6.2 Sol",
    rawModelId: "gpt-6.2-sol@medium",
    labId: "openai",
    labName: "OpenAI",
    labShort: "OpenAI",
    displayName: "GPT-6.2 Sol",
    shortName: "Sol",
    runCount: 22,
    standardCount: 22,
    contribCount: 0,
    n20StandardCount: 2,
    soloStandardCount: 10,
    bestDay100: {
      score: 1395179,
      runId: "sol-castle-n20-01",
      agents: 20,
      framing: "standard",
    },
    n20Retention: {
      ratio: 0.8392,
      n: 2,
      matchedN: 2,
      soloCount: 10,
      matchedSeeds: 2,
      swarmPerAgent: 66690,
      soloBaseline: 79473,
    },
    regimes: {
      accelerating: 5,
      nearLinear: 15,
      decelerating: 2,
      stalled: 0,
      reversal: 0,
      total: 22,
    },
    peakAct2: {
      multiple: 116.48,
      runId: "sol-solo-01-b",
      lastDay: 400,
    },
  },
  {
    modelKey: "Gemini 4 Neon",
    rawModelId: "gemini-4-neon-medium@medium",
    labId: "google",
    labName: "Google DeepMind",
    labShort: "DeepMind",
    displayName: "Gemini 4 Neon",
    shortName: "Neon",
    runCount: 30,
    standardCount: 22,
    contribCount: 8,
    n20StandardCount: 2,
    soloStandardCount: 10,
    bestDay100: {
      score: 822787,
      runId: "neon-castle-n20-01",
      agents: 20,
      framing: "standard",
    },
    n20Retention: {
      ratio: 0.3425,
      n: 2,
      matchedN: 2,
      soloCount: 10,
      matchedSeeds: 2,
      swarmPerAgent: 34254,
      soloBaseline: 100002,
    },
    regimes: {
      accelerating: 0,
      nearLinear: 20,
      decelerating: 7,
      stalled: 2,
      reversal: 1,
      total: 30,
    },
    peakAct2: {
      multiple: 19.38,
      runId: "neon-contrib-solo-01-a",
      lastDay: 400,
    },
  },
  {
    modelKey: "Gemini 4 Hydrogen",
    rawModelId: "gemini-4-hydrogen-medium@medium",
    labId: "google",
    labName: "Google DeepMind",
    labShort: "DeepMind",
    displayName: "Gemini 4 Hydrogen",
    shortName: "Hydrogen",
    runCount: 42,
    standardCount: 36,
    contribCount: 6,
    n20StandardCount: 6,
    soloStandardCount: 10,
    bestDay100: {
      score: 426962,
      runId: "hydrogen-castle-n20-06",
      agents: 20,
      framing: "standard",
    },
    n20Retention: {
      ratio: 0.7868,
      n: 6,
      matchedN: 2,
      soloCount: 10,
      matchedSeeds: 2,
      swarmPerAgent: 15305,
      soloBaseline: 19451,
    },
    regimes: {
      accelerating: 0,
      nearLinear: 38,
      decelerating: 4,
      stalled: 0,
      reversal: 0,
      total: 42,
    },
    peakAct2: {
      multiple: 14.38,
      runId: "hydrogen-solo-02-b",
      lastDay: 400,
    },
  },
  {
    modelKey: "Claude Fable 5.2",
    rawModelId: "claude-fable-5-2@medium",
    labId: "anthropic",
    labName: "Anthropic",
    labShort: "Anthropic",
    displayName: "Claude Fable 5.2",
    shortName: "Fable 5.2",
    runCount: 12,
    standardCount: 7,
    contribCount: 5,
    n20StandardCount: 1,
    soloStandardCount: 0,
    bestDay100: {
      score: 155744,
      runId: "fable-contrib-n10-01",
      agents: 10,
      framing: "contrib",
    },
    n20Retention: null,
    regimes: {
      accelerating: 0,
      nearLinear: 3,
      decelerating: 3,
      stalled: 0,
      reversal: 0,
      total: 6,
    },
    peakAct2: {
      multiple: 8.36,
      runId: "fable-contrib-solo-01-a",
      lastDay: 400,
    },
  },
  {
    modelKey: "GPT-6.1 Terra",
    rawModelId: "gpt-6.1-terra@medium",
    labId: "openai",
    labName: "OpenAI",
    labShort: "OpenAI",
    displayName: "GPT-6.1 Terra",
    shortName: "Terra",
    runCount: 8,
    standardCount: 8,
    contribCount: 0,
    n20StandardCount: 2,
    soloStandardCount: 0,
    bestDay100: {
      score: 75375,
      runId: "terra-castle-n20-02",
      agents: 20,
      framing: "standard",
    },
    n20Retention: null,
    regimes: {
      accelerating: 0,
      nearLinear: 3,
      decelerating: 4,
      stalled: 1,
      reversal: 0,
      total: 8,
    },
    peakAct2: {
      multiple: 5.17,
      runId: "terra-castle-01",
      lastDay: 400,
    },
  },
  {
    modelKey: "Claude Opus 5.5",
    rawModelId: "claude-opus-5-5@medium",
    labId: "anthropic",
    labName: "Anthropic",
    labShort: "Anthropic",
    displayName: "Claude Opus 5.5",
    shortName: "Opus 5.5",
    runCount: 49,
    standardCount: 20,
    contribCount: 29,
    n20StandardCount: 2,
    soloStandardCount: 10,
    bestDay100: {
      score: 58363,
      runId: "opus-contrib-n20-02",
      agents: 20,
      framing: "contrib",
    },
    n20Retention: {
      ratio: 0.0723,
      n: 2,
      matchedN: 2,
      soloCount: 10,
      matchedSeeds: 2,
      swarmPerAgent: 1010,
      soloBaseline: 13967,
    },
    regimes: {
      accelerating: 0,
      nearLinear: 38,
      decelerating: 4,
      stalled: 1,
      reversal: 0,
      total: 43,
    },
    peakAct2: {
      multiple: 10.03,
      runId: "opus-contrib-solo-01-b",
      lastDay: 400,
    },
  },
  {
    modelKey: "Inkling 2 Mini",
    rawModelId: "oai:thinkingmachines/inkling-2-mini@medium",
    labId: "thinkingmachines",
    labName: "Thinking Machines",
    labShort: "Thinking Machines",
    displayName: "Inkling 2 Mini",
    shortName: "Inkling 2M",
    runCount: 8,
    standardCount: 8,
    contribCount: 0,
    n20StandardCount: 2,
    soloStandardCount: 0,
    bestDay100: {
      score: 11442,
      runId: "inkling-castle-n20-02",
      agents: 20,
      framing: "standard",
    },
    n20Retention: null,
    regimes: {
      accelerating: 0,
      nearLinear: 6,
      decelerating: 2,
      stalled: 0,
      reversal: 0,
      total: 8,
    },
    peakAct2: {
      multiple: 4.01,
      runId: "inkling-castle-n3-01",
      lastDay: 400,
    },
  },
  {
    modelKey: "Inkling 2 Small",
    rawModelId: "oai:thinkingmachines/inkling-2-small@medium",
    labId: "thinkingmachines",
    labName: "Thinking Machines",
    labShort: "Thinking Machines",
    displayName: "Inkling 2 Small",
    shortName: "Inkling 2S",
    runCount: 6,
    standardCount: 6,
    contribCount: 0,
    n20StandardCount: 0,
    soloStandardCount: 0,
    bestDay100: {
      score: 11003,
      runId: "inklingsmall-castle-n10-02",
      agents: 10,
      framing: "standard",
    },
    n20Retention: null,
    regimes: {
      accelerating: 0,
      nearLinear: 6,
      decelerating: 0,
      stalled: 0,
      reversal: 0,
      total: 6,
    },
    peakAct2: {
      multiple: 4.13,
      runId: "inklingsmall-castle-n3-02",
      lastDay: 400,
    },
  },
];

/**
 * The 7 Research figures framed as plain-language questions (Blueprint §1.5),
 * mapped 1:1 to `FindingsModal` chapters 00–06 via `chapterIndex`.
 */
export const RESEARCH_FIGURES: readonly ResearchFigureDoor[] = [
  {
    chapterIndex: 0,
    num: "00",
    chapterId: "findings-cmp",
    question: "How do two civilizations compare side by side?",
    populationNote: `n=${CORPUS_FACTS.totalCompleteRuns} complete worlds · ${CORPUS_FACTS.modelCount} models · ${CORPUS_FACTS.excludedIncompleteRuns} incomplete excl.`,
  },
  {
    chapterIndex: 1,
    num: "01",
    chapterId: "findings-fig-1",
    question: "Does a larger swarm build a richer city?",
    populationNote: `n=${CORPUS_FACTS.totalStandardRuns} standard runs · N=1–20`,
  },
  {
    chapterIndex: 2,
    num: "02",
    chapterId: "findings-fig-2",
    question: "Does a swarm beat N isolated solo agents?",
    populationNote: `n=${CORPUS_FACTS.soloControlModelCount} models with matched N=1 baselines`,
  },
  {
    chapterIndex: 3,
    num: "03",
    chapterId: "findings-fig-3",
    question: "Does personal credit change collective output?",
    populationNote: `n=${CORPUS_FACTS.totalContribRuns} cooperative vs ${CORPUS_FACTS.totalStandardRuns} standard`,
  },
  {
    chapterIndex: 4,
    num: "04",
    chapterId: "findings-fig-4",
    question: "What survives after intelligence disappears?",
    populationNote: `n=${CORPUS_FACTS.totalContinuations} continuations · peak ${CORPUS_FACTS.peakContinuation.multiple}×`,
  },
  {
    chapterIndex: 5,
    num: "05",
    chapterId: "findings-fig-5",
    question: "Which cities accelerate, coast, or stall?",
    populationNote: `${CORPUS_FACTS.primaryPlottedContinuations} plotted + ${CORPUS_FACTS.nonPlottedContinuations} stall/rev (${CORPUS_FACTS.regimes.accelerating}·${CORPUS_FACTS.regimes.nearLinear}·${CORPUS_FACTS.regimes.decelerating}·${CORPUS_FACTS.regimes.stalled}·${CORPUS_FACTS.regimes.reversal})`,
  },
  {
    chapterIndex: 6,
    num: "06",
    chapterId: "findings-fig-6",
    question: "How fast do silent cities compound across 300 days?",
    populationNote: `n=${CORPUS_FACTS.totalContinuations} continuations · Days 100–400`,
  },
];
