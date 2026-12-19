import { describe, expect, it } from "vitest";
import corpusJson from "../../public/corpus/eridu-all-runs-corpus.json";
import {
  CORPUS_FACTS,
  computeCorpusFacts,
  formatAct2CurtainLabels,
  formatAct2TradeNotice,
  type CorpusDocumentLike,
} from "./corpus-facts";

describe("corpus-facts (v12.1.0)", () => {
  it("computeCorpusFacts matches shipped eridu-all-runs-corpus.json and CORPUS_FACTS", () => {
    const computed = computeCorpusFacts(corpusJson as unknown as CorpusDocumentLike);

    expect(computed).toEqual(CORPUS_FACTS);
    expect(computed.totalCompleteRuns).toBe(199);
    expect(computed.totalStandardRuns).toBe(149);
    expect(computed.totalContribRuns).toBe(50);
    expect(computed.totalContinuations).toBe(179);
    expect(computed.labCount).toBe(4);
    expect(computed.modelCount).toBe(9);
    expect(computed.figureCount).toBe(7);
    expect(computed.regimes).toEqual({
      accelerating: 12,
      nearLinear: 136,
      decelerating: 26,
      stalled: 4,
      reversal: 1,
    });
    expect(computed.peakContinuation).toEqual({
      runId: "astra-castle-n3-02",
      multiple: 189.33,
    });
  });

  it("formatAct2TradeNotice states Day 100 boundary plainly", () => {
    const notice = formatAct2TradeNotice();
    expect(notice).toBe(
      "Transfers shown are from Day 100, the last day recorded. Days 101–400 record the score only.",
    );
  });

  it("formatAct2CurtainLabels labels both halves with Day 100 honesty", () => {
    expect(formatAct2CurtainLabels("Trade")).toEqual({
      left: "City · as built Day 100",
      right: "Trade · Day 100 record",
    });
  });
});
