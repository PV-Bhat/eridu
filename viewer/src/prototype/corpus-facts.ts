/**
 * Canonical Corpus Facts & Act II Honesty Helpers — Project ERiDU (v12.1.0)
 *
 * Single source of truth derived from `viewer/public/corpus/eridu-all-runs-corpus.json`.
 * Home, Atlas, Findings, Model Cards, Curtain Split, and Trade panels all import from here
 * so every surface reports identical run counts, named populations (`n`), and Day 100 labels.
 */

export interface CorpusFacts {
  totalCompleteRuns: number;      // 199
  totalStandardRuns: number;      // 149
  totalContribRuns: number;       // 50
  totalContinuations: number;     // 179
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

export interface CorpusDocumentLike {
  totalCompleteRuns?: number;
  totalStandardRuns?: number;
  totalContribRuns?: number;
  totalContinuations?: number;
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
    lab?: string;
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
    if (r.model) models.add(r.model);
    if (r.prompt_framing === "contrib") contribCount++;
    else standardCount++;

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

  const primary = doc.regimeCounts?.primary;
  return {
    totalCompleteRuns: doc.totalCompleteRuns ?? runs.length,
    totalStandardRuns: doc.totalStandardRuns ?? standardCount,
    totalContribRuns: doc.totalContribRuns ?? contribCount,
    totalContinuations: doc.totalContinuations ?? continuations,
    labCount: labs.size,
    modelCount: models.size,
    figureCount,
    regimes: {
      accelerating: primary?.accelerating ?? regimes.accelerating,
      nearLinear: primary?.linear ?? regimes.nearLinear,
      decelerating: primary?.decelerating ?? regimes.decelerating,
      stalled: primary?.stalled ?? regimes.stalled,
      reversal: primary?.reversal ?? regimes.reversal,
    },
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
  totalCompleteRuns: 199,
  totalStandardRuns: 149,
  totalContribRuns: 50,
  totalContinuations: 179,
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
