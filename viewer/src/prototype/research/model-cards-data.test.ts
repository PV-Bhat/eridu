import { describe, expect, it } from "vitest";
import corpusJson from "../../../public/corpus/eridu-all-runs-corpus.json";
import { CORPUS_FACTS } from "../corpus-facts";
import {
  MODEL_CARDS_DATA,
  RESEARCH_FIGURES,
  computeModelCards,
  type ModelCardsCorpusLike,
} from "./model-cards-data";

describe("model-cards-data (v12.3.0)", () => {
  it("computeModelCards matches shipped eridu-all-runs-corpus.json and MODEL_CARDS_DATA exactly", () => {
    const computed = computeModelCards(corpusJson as unknown as ModelCardsCorpusLike);

    expect(computed).toHaveLength(9);
    expect(computed).toEqual(MODEL_CARDS_DATA);
  });

  it("reconciles every summed count and regime total with CORPUS_FACTS", () => {
    const totalRuns = MODEL_CARDS_DATA.reduce((s, m) => s + m.runCount, 0);
    const totalStandard = MODEL_CARDS_DATA.reduce((s, m) => s + m.standardCount, 0);
    const totalContrib = MODEL_CARDS_DATA.reduce((s, m) => s + m.contribCount, 0);
    const totalContinuations = MODEL_CARDS_DATA.reduce((s, m) => s + m.regimes.total, 0);

    const regimes = MODEL_CARDS_DATA.reduce(
      (acc, m) => ({
        accelerating: acc.accelerating + m.regimes.accelerating,
        nearLinear: acc.nearLinear + m.regimes.nearLinear,
        decelerating: acc.decelerating + m.regimes.decelerating,
        stalled: acc.stalled + m.regimes.stalled,
        reversal: acc.reversal + m.regimes.reversal,
      }),
      { accelerating: 0, nearLinear: 0, decelerating: 0, stalled: 0, reversal: 0 },
    );

    const labs = new Set(MODEL_CARDS_DATA.map((m) => m.labId));

    expect(totalRuns).toBe(CORPUS_FACTS.totalCompleteRuns);
    expect(totalStandard).toBe(CORPUS_FACTS.totalStandardRuns);
    expect(totalContrib).toBe(CORPUS_FACTS.totalContribRuns);
    expect(totalContinuations).toBe(CORPUS_FACTS.totalContinuations);
    expect(regimes).toEqual(CORPUS_FACTS.regimes);
    expect(labs.size).toBe(CORPUS_FACTS.labCount);
    expect(MODEL_CARDS_DATA.length).toBe(CORPUS_FACTS.modelCount);
  });

  it("verifies per-model regime totals equal the sum of all five regime buckets", () => {
    for (const card of MODEL_CARDS_DATA) {
      const { accelerating, nearLinear, decelerating, stalled, reversal, total } = card.regimes;
      expect(accelerating + nearLinear + decelerating + stalled + reversal).toBe(total);
      expect(card.standardCount + card.contribCount).toBe(card.runCount);
    }
  });

  it("reports null n20Retention honestly when standard N=20 or N=1 solo baseline is missing", () => {
    const byName = new Map(MODEL_CARDS_DATA.map((m) => [m.displayName, m]));

    // 5 models with both standard N=1 solo baselines and standard N=20 runs
    expect(byName.get("GPT-6.2 Astra")?.n20Retention).toEqual({
      ratio: 0.2348,
      n: 2,
      matchedN: 2,
      soloCount: 10,
      matchedSeeds: 2,
      swarmPerAgent: 620794,
      soloBaseline: 2643558,
    });
    expect(byName.get("GPT-6.2 Sol")?.n20Retention?.ratio).toBe(0.8392);
    expect(byName.get("Gemini 4 Neon")?.n20Retention?.ratio).toBe(0.3425);
    expect(byName.get("Gemini 4 Hydrogen")?.n20Retention).toEqual({
      ratio: 0.7868,
      n: 6,
      matchedN: 2,
      soloCount: 10,
      matchedSeeds: 2,
      swarmPerAgent: 15305,
      soloBaseline: 19451,
    });
    expect(byName.get("Claude Opus 5.5")?.n20Retention?.ratio).toBe(0.0723);

    // 4 models missing standard N=1 solo baseline and/or N=20 standard runs -> strictly null
    expect(byName.get("Claude Fable 5.2")?.n20Retention).toBeNull();
    expect(byName.get("GPT-6.1 Terra")?.n20Retention).toBeNull();
    expect(byName.get("Inkling 2 Mini")?.n20Retention).toBeNull();
    expect(byName.get("Inkling 2 Small")?.n20Retention).toBeNull();
    expect(byName.get("Inkling 2 Small")?.n20StandardCount).toBe(0);
  });

  it("matches overall peak Act II continuation with CORPUS_FACTS", () => {
    const topPeak = MODEL_CARDS_DATA
      .map((m) => m.peakAct2)
      .filter((p): p is NonNullable<typeof p> => p !== null)
      .sort((a, b) => b.multiple - a.multiple)[0];

    expect(topPeak?.runId).toBe(CORPUS_FACTS.peakContinuation.runId);
    expect(topPeak?.multiple).toBe(CORPUS_FACTS.peakContinuation.multiple);
  });

  it("exports exactly 7 Research figure doors aligned to chapters 00..06", () => {
    expect(RESEARCH_FIGURES).toHaveLength(CORPUS_FACTS.figureCount);
    expect(RESEARCH_FIGURES.map((f) => f.chapterIndex)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("handles empty or minimal synthetic corpora gracefully", () => {
    expect(computeModelCards({ runs: [] })).toEqual([]);
    const single = computeModelCards({
      runs: [
        {
          name: "custom-n20-01",
          raw_model: "gpt-6.3-astra@medium",
          n: 20,
          seed: "1",
          days: 100,
          score: 500000,
          prompt_framing: "standard",
          afterlife: null,
        },
      ],
    });
    expect(single).toHaveLength(1);
    expect(single[0]?.displayName).toBe("GPT-6.3 Astra");
    expect(single[0]?.labId).toBe("openai");
    expect(single[0]?.n20Retention).toBeNull();
    expect(single[0]?.peakAct2).toBeNull();
    expect(single[0]?.regimes.total).toBe(0);
  });
});
