import { describe, expect, it } from "vitest";
import corpusJson from "../../../public/corpus/eridu-all-runs-corpus.json";
import { CORPUS_FACTS } from "../corpus-facts";
import {
  CORPUS_RUN_SNAPSHOT,
  EVAL_SCALING_NS,
  compareCorpusModels,
  compareModels,
  listComparableModels,
  type EvalCorpusLike,
} from "./eval-comparison";

describe("eval-comparison (v12.3.0)", () => {
  const fullCorpus = corpusJson as unknown as EvalCorpusLike;

  it("locks CORPUS_RUN_SNAPSHOT 1:1 against shipped eridu-all-runs-corpus.json", () => {
    const shipped = fullCorpus.runs ?? [];
    expect(CORPUS_RUN_SNAPSHOT).toHaveLength(CORPUS_FACTS.totalCompleteRuns);
    expect(CORPUS_RUN_SNAPSHOT).toHaveLength(shipped.length);

    for (let i = 0; i < shipped.length; i++) {
      const a = CORPUS_RUN_SNAPSHOT[i]!;
      const b = shipped[i]!;
      expect(a.name).toBe(b.name);
      expect(a.raw_model).toBe(b.raw_model);
      expect(a.n).toBe(b.n);
      expect(a.seed ?? null).toBe(b.seed ?? null);
      expect(a.days).toBe(b.days);
      expect(a.score).toBe(b.score);
      expect(a.compute_surplus).toBe(b.compute_surplus);
      expect(a.prompt_framing).toBe(b.prompt_framing === "contrib" ? "contrib" : "standard");
      if (b.afterlife) {
        expect(a.afterlife).toEqual({
          d100Score: b.afterlife.d100Score,
          lastScore: b.afterlife.lastScore,
          lastDay: b.afterlife.lastDay ?? b.afterlife.to ?? 400,
          regime: b.afterlife.regime,
          accelRatio: typeof b.afterlife.accelRatio === "number" ? b.afterlife.accelRatio : null,
          stallVerified: Boolean(b.afterlife.stallVerified),
        });
      } else {
        expect(a.afterlife).toBeNull();
      }
    }
  });

  it("lists all 9 comparable corpus models in deterministic peak Day 100 order", () => {
    const models = listComparableModels(fullCorpus);
    expect(models).toEqual([
      "GPT-6.2 Astra",
      "GPT-6.2 Sol",
      "Gemini 4 Neon",
      "Gemini 4 Hydrogen",
      "Claude Fable 5.2",
      "GPT-6.1 Terra",
      "Claude Opus 5.5",
      "Inkling 2 Mini",
      "Inkling 2 Small",
    ]);
    expect(listComparableModels()).toEqual(models);
  });

  it("compares GPT-6.2 Astra vs GPT-6.2 Sol across all 12 standard matched-seed cells", () => {
    const fromFull = compareModels(fullCorpus, "GPT-6.2 Astra", "GPT-6.2 Sol", { framing: "standard" });
    const fromSnap = compareCorpusModels("GPT-6.2 Astra", "GPT-6.2 Sol", "standard");

    expect(fromFull).not.toBeNull();
    expect(fromSnap).toEqual(fromFull);

    const cmp = fromFull!;
    expect(cmp.sharedNs).toEqual([...EVAL_SCALING_NS]);
    expect(cmp.modelA.runCount).toBe(20);
    expect(cmp.modelB.runCount).toBe(22);

    // Exact matched-seed win rate (N ∈ {1,2,3,5,10,20} × seeds {1,2} = 12 cells)
    expect(cmp.matchedSeeds.matchedCells).toBe(12);
    expect(cmp.matchedSeeds.winsA).toBe(12);
    expect(cmp.matchedSeeds.winsB).toBe(0);
    expect(cmp.matchedSeeds.ties).toBe(0);
    expect(cmp.matchedSeeds.winRateA).toBe(1);
    expect(cmp.matchedSeeds.winRateB).toBe(0);
    expect(cmp.matchedSeeds.geoMeanRatio).toBeGreaterThan(4);

    // Exact N=20 retention (Sol retains much higher per-agent share than Astra)
    expect(cmp.modelA.n20Retention?.ratio).toBe(0.2348);
    expect(cmp.modelB.n20Retention?.ratio).toBe(0.8392);
    expect(cmp.deltas.n20RetentionDiff).toBe(-0.6044);

    // Exact Act II peaks & regimes
    expect(cmp.modelA.act2.peakMultiple).toBe(189.33);
    expect(cmp.modelA.act2.peakRunId).toBe("astra-castle-n3-02");
    expect(cmp.modelB.act2.peakMultiple).toBe(116.48);
    expect(cmp.modelB.act2.peakRunId).toBe("sol-solo-01-b");

    // Raw summary corpus omits awake_fraction -> strictly null (zero fabricated numbers)
    expect(cmp.modelA.awakeFraction).toBeNull();
    expect(cmp.modelB.awakeFraction).toBeNull();
    expect(cmp.deltas.awakeFractionDiff).toBeNull();

    // Recorded compute_surplus per agent is populated for every run
    expect(cmp.modelA.computeSurplusPerAgent?.n).toBe(20);
    expect(cmp.modelB.computeSurplusPerAgent?.n).toBe(22);
    expect(cmp.deltas.computeSurplusDiff).not.toBeNull();
  });

  it("preserves comparison symmetry when swapping Model A and Model B", () => {
    const ab = compareCorpusModels("Gemini 4 Neon", "Claude Opus 5.5", "all")!;
    const ba = compareCorpusModels("Claude Opus 5.5", "Gemini 4 Neon", "all")!;

    expect(ab.matchedSeeds.matchedCells).toBe(ba.matchedSeeds.matchedCells);
    expect(ab.matchedSeeds.matchedCells).toBeGreaterThan(10);
    expect(ab.matchedSeeds.winsA).toBe(ba.matchedSeeds.winsB);
    expect(ab.matchedSeeds.winsB).toBe(ba.matchedSeeds.winsA);
    expect(ab.deltas.n20RetentionDiff).toBe(-(ba.deltas.n20RetentionDiff ?? 0));
    expect(ab.matchedSeeds.geoMeanRatio! * ba.matchedSeeds.geoMeanRatio!).toBeCloseTo(1, 2);
  });

  it("handles models without solo baselines or N=20 runs cleanly with null retention", () => {
    const cmp = compareCorpusModels("Inkling 2 Mini", "Inkling 2 Small", "standard")!;
    expect(cmp.sharedNs).toEqual([3, 5, 10]);
    expect(cmp.modelA.n20Retention).toBeNull();
    expect(cmp.modelB.n20Retention).toBeNull();
    expect(cmp.deltas.n20RetentionDiff).toBeNull();
    expect(cmp.matchedSeeds.matchedCells).toBe(6);
    expect(cmp.modelA.bestRun?.runId).toBe("inkling-castle-n20-02");
    expect(cmp.modelB.bestRun?.runId).toBe("inklingsmall-castle-n10-02");
  });

  it("computes exact awakeFraction when runs supply awake_fraction or awake_agent_days", () => {
    const syntheticCorpus: EvalCorpusLike = {
      runs: [
        {
          name: "astra-test-n20-01",
          raw_model: "gpt-6.2-astra@medium",
          n: 20,
          seed: "1",
          days: 100,
          score: 11050909,
          compute_surplus: 1682,
          awake_agent_days: 853, // exact Ep1 figure -> 0.4265
          prompt_framing: "standard",
        },
        {
          name: "neon-test-n20-01",
          raw_model: "gemini-4-neon-medium@medium",
          n: 20,
          seed: "1",
          days: 100,
          score: 822787,
          compute_surplus: 3200,
          awake_fraction: 0.1875,
          prompt_framing: "standard",
        },
      ],
    };

    const cmp = compareModels(syntheticCorpus, "gpt-6.2-astra", "gemini-4-neon", { framing: "standard" })!;
    expect(cmp.modelA.awakeFraction).toEqual({ mean: 0.4265, median: 0.4265, n: 1 });
    expect(cmp.modelB.awakeFraction).toEqual({ mean: 0.1875, median: 0.1875, n: 1 });
    expect(cmp.deltas.awakeFractionDiff).toBe(0.239);
    expect(cmp.matchedSeeds.matchedCells).toBe(1);
    expect(cmp.matchedSeeds.winsA).toBe(1);
  });

  it("returns null gracefully for unknown models or empty corpora", () => {
    expect(compareCorpusModels("Unknown Model", "GPT-6.2 Astra")).toBeNull();
    expect(compareModels({ runs: [] }, "GPT-6.2 Astra", "GPT-6.2 Sol")).toBeNull();
  });
});
