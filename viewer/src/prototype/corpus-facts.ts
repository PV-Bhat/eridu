/**
 * Canonical Corpus Facts & Act II Honesty Helpers — Project ERiDU (v12.1.0)
 *
 * Single source of truth derived from `viewer/public/corpus/eridu-all-runs-corpus.json`.
 * Home, Atlas, Findings, Model Cards, Curtain Split, and Trade panels all import from here
 * so every surface reports identical run counts, named populations (`n`), and Day 100 labels.
 */

export interface CorpusFacts {
  schemaVersion: string;
  frozenAt: string;
  totalCompleteRuns: number;      // 199
  totalStandardRuns: number;      // 149
  totalContribRuns: number;       // 50
  totalContinuations: number;     // 179
  primaryPlottedContinuations: number; // 174 (accelerating + nearLinear + decelerating)
  nonPlottedContinuations: number;     // 5 (stalled + reversal)
  excludedIncompleteRuns: number;      // 4 incomplete runs excluded at snapshot freeze
  totalArchiveEntriesAtFreeze: number; // 203 (199 complete + 4 excluded incomplete)
  ruleCohortCounts: Readonly<Record<string, number>>; // 5825bb0c:34, ed9774f4:42, bb110f46:73, 840d438b:50
  ruleCohortCount: number;        // 4 distinct rules_sha256 cohorts in frozen corpus
  soloControlModelCount: number;  // 5 models with matched standard N=1 solo baselines & N=20 runs
  largeNetworkRunsAudited: number;// 52 N=10/N=20 runs audited for 4-layer network divergence
  labCount: number;               // 4
  modelCount: number;             // 9
  figureCount: number;            // 7
  regimes: {
    accelerating: number;
    nearLinear: number;
    decelerating: number;
    stalled: number;
    reversal: number;
  };
  peakContinuation: { runId: string; multiple: number };
}

export interface LiveCatalogScope {
  /** True when the mounted catalog matches the frozen benchmark snapshot (no extra post-freeze runs). */
  isFrozenBenchmark: boolean;
  /** Total AI-lab entries in the mounted catalog (including short/incomplete runs). */
  catalogAiLabTotal: number;
  /** Complete 100-day AI-lab runs in the mounted catalog. */
  catalogCompleteRuns: number;
  /** Incomplete/short AI-lab runs (<100 days or score <= 0) in the mounted catalog. */
  catalogIncompleteRuns: number;
  /** Number of extra complete AI-lab runs beyond the frozen benchmark corpus (0 when frozen). */
  postFreezeExtraCompleteRuns: number;
  /** Concise transparent scope badge label. */
  scopeLabel: string;
}

/**
 * Reconcile a live mounted catalog (which may include post-freeze local `runs/`,
 * incomplete runs, community cities, or smoke tests) against the frozen benchmark
 * corpus so no surface silently displays conflicting denominators.
 */
export function describeLiveCatalogScope(input: {
  catalogAiLabTotal: number;
  catalogCompleteRuns: number;
  catalogContinuations?: number;
}): LiveCatalogScope {
  const catalogAiLabTotal = Math.max(0, Math.floor(input.catalogAiLabTotal));
  const catalogCompleteRuns = Math.max(0, Math.floor(input.catalogCompleteRuns));
  const catalogIncompleteRuns = Math.max(0, catalogAiLabTotal - catalogCompleteRuns);
  const postFreezeExtraCompleteRuns = Math.max(0, catalogCompleteRuns - CORPUS_FACTS.totalCompleteRuns);
  const isFrozenBenchmark =
    catalogCompleteRuns === CORPUS_FACTS.totalCompleteRuns && postFreezeExtraCompleteRuns === 0;
  const scopeLabel = isFrozenBenchmark
    ? `Frozen benchmark · n = ${CORPUS_FACTS.totalCompleteRuns}`
    : catalogCompleteRuns > CORPUS_FACTS.totalCompleteRuns
      ? `Live local catalog · n = ${catalogCompleteRuns} (benchmark = ${CORPUS_FACTS.totalCompleteRuns})`
      : `Filtered view · n = ${catalogCompleteRuns} of ${CORPUS_FACTS.totalCompleteRuns} benchmark`;
  return {
    isFrozenBenchmark,
    catalogAiLabTotal,
    catalogCompleteRuns,
    catalogIncompleteRuns,
    postFreezeExtraCompleteRuns,
    scopeLabel,
  };
}

export interface CorpusDocumentLike {
  schemaVersion?: string;
  generatedAt?: string;
  totalCompleteRuns?: number;
  totalStandardRuns?: number;
  totalContribRuns?: number;
  totalContinuations?: number;
  excludedIncompleteRuns?: number;
  regimeCounts?: {
    primary?: {
      accelerating?: number;
      linear?: number;
      decelerating?: number;
      stalled?: number;
      reversal?: number;
    };
  };
  runs?: ReadonlyArray<{
    name?: string;
    model?: string;
    raw_model?: string;
    lab?: string;
    n?: number;
    days?: number;
    score?: number;
    rules_sha256?: string;
    prompt_framing?: string;
    afterlife?: {
      d100Score?: number;
      lastScore?: number;
      regime?: string;
    } | null;
  }>;
}

/**
 * Derive exact CorpusFacts from a parsed `eridu-all-runs-corpus.json` document.
 * Verified at test time against the shipped public corpus so `CORPUS_FACTS` never drifts.
 */
export function computeCorpusFacts(doc: CorpusDocumentLike, figureCount = 7): CorpusFacts {
  const runs = Array.isArray(doc.runs) ? doc.runs : [];
  const labs = new Set<string>();
  const models = new Set<string>();
  const ruleCohortMap: Record<string, number> = {};
  const soloModels = new Set<string>();
  const n20Models = new Set<string>();
  let largeNetworkRuns = 0;
  let standardCount = 0;
  let contribCount = 0;
  let continuations = 0;
  let peakRunId = "";
  let peakMult = 0;
  const regimes = {
    accelerating: 0,
    nearLinear: 0,
    decelerating: 0,
    stalled: 0,
    reversal: 0,
  };

  for (const r of runs) {
    if (r.lab) labs.add(r.lab);
    const modelKey = r.raw_model || r.model || "";
    if (r.model) models.add(r.model);
    if (r.prompt_framing === "contrib") contribCount++;
    else standardCount++;

    const shaPrefix = r.rules_sha256 ? r.rules_sha256.slice(0, 8) : "untagged";
    ruleCohortMap[shaPrefix] = (ruleCohortMap[shaPrefix] ?? 0) + 1;

    if (typeof r.n === "number" && r.n >= 10) largeNetworkRuns++;
    if (r.prompt_framing !== "contrib" && (r.days ?? 100) >= 100 && (r.score ?? 1) > 0 && modelKey) {
      if (r.n === 1) soloModels.add(modelKey);
      else if (r.n === 20) n20Models.add(modelKey);
    }

    const af = r.afterlife;
    if (af && typeof af.d100Score === "number" && af.d100Score > 0 && typeof af.lastScore === "number") {
      continuations++;
      const mult = af.lastScore / af.d100Score;
      if (mult > peakMult && r.name) {
        peakMult = mult;
        peakRunId = r.name;
      }
      if (af.regime === "accelerating") regimes.accelerating++;
      else if (af.regime === "linear") regimes.nearLinear++;
      else if (af.regime === "decelerating") regimes.decelerating++;
      else if (af.regime === "stalled") regimes.stalled++;
      else if (af.regime === "reversal") regimes.reversal++;
    }
  }

  let soloControlModelCount = 0;
  for (const mk of soloModels) {
    if (n20Models.has(mk)) soloControlModelCount++;
  }

  const primary = doc.regimeCounts?.primary;
  const resolvedRegimes = {
    accelerating: primary?.accelerating ?? regimes.accelerating,
    nearLinear: primary?.linear ?? regimes.nearLinear,
    decelerating: primary?.decelerating ?? regimes.decelerating,
    stalled: primary?.stalled ?? regimes.stalled,
    reversal: primary?.reversal ?? regimes.reversal,
  };
  const totalCompleteRuns = doc.totalCompleteRuns ?? runs.length;
  const excludedIncompleteRuns = doc.excludedIncompleteRuns ?? 0;
  const primaryPlottedContinuations =
    resolvedRegimes.accelerating + resolvedRegimes.nearLinear + resolvedRegimes.decelerating;
  const nonPlottedContinuations = resolvedRegimes.stalled + resolvedRegimes.reversal;

  return {
    schemaVersion: doc.schemaVersion ?? "eridu-v11-corpus-2.0",
    frozenAt: (doc.generatedAt ?? "2026-12-13").slice(0, 10),
    totalCompleteRuns,
    totalStandardRuns: doc.totalStandardRuns ?? standardCount,
    totalContribRuns: doc.totalContribRuns ?? contribCount,
    totalContinuations: doc.totalContinuations ?? continuations,
    primaryPlottedContinuations,
    nonPlottedContinuations,
    excludedIncompleteRuns,
    totalArchiveEntriesAtFreeze: totalCompleteRuns + excludedIncompleteRuns,
    ruleCohortCounts: ruleCohortMap,
    ruleCohortCount: Object.keys(ruleCohortMap).length,
    soloControlModelCount,
    largeNetworkRunsAudited: largeNetworkRuns,
    labCount: labs.size,
    modelCount: models.size,
    figureCount,
    regimes: resolvedRegimes,
    peakContinuation: {
      runId: peakRunId || "astra-castle-n3-02",
      multiple: Math.round(peakMult * 100) / 100,
    },
  };
}

/**
 * Verified canonical facts for the shipped `public/corpus/eridu-all-runs-corpus.json`.
 * Kept lightweight (no 800 KB static JSON import in the main bundle) and locked by unit test
 * against `public/corpus/eridu-all-runs-corpus.json`.
 */
export const CORPUS_FACTS: CorpusFacts = {
  schemaVersion: "eridu-v11-corpus-2.0",
  frozenAt: "2026-12-13",
  totalCompleteRuns: 199,
  totalStandardRuns: 149,
  totalContribRuns: 50,
  totalContinuations: 179,
  primaryPlottedContinuations: 174,
  nonPlottedContinuations: 5,
  excludedIncompleteRuns: 4,
  totalArchiveEntriesAtFreeze: 203,
  ruleCohortCounts: {
    "5825bb0c": 34,
    "ed9774f4": 42,
    "bb110f46": 73,
    "840d438b": 50,
  },
  ruleCohortCount: 4,
  soloControlModelCount: 5,
  largeNetworkRunsAudited: 52,
  labCount: 4,
  modelCount: 9,
  figureCount: 7,
  regimes: {
    accelerating: 12,
    nearLinear: 136,
    decelerating: 26,
    stalled: 4,
    reversal: 1,
  },
  peakContinuation: {
    runId: "astra-castle-n3-02",
    multiple: 189.33,
  },
};

/** Plain-language honesty notice for Act II Trade panels and overlays (Blueprint §8.2). */
export function formatAct2TradeNotice(): string {
  return "Transfers shown are from Day 100, the last day recorded. Days 101–400 record the score only.";
}

/** Plain-language Act II curtain split labels naming the frozen Day 100 record (Blueprint §8.2). */
export function formatAct2CurtainLabels(lensLabel: string): { left: string; right: string } {
  const clean = (lensLabel || "Lens").trim();
  return {
    left: "City · as built Day 100",
    right: `${clean} · Day 100 record`,
  };
}
