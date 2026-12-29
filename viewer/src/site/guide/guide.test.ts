import { describe, expect, it } from "vitest";
import { GUIDE_COPY } from "./copy";
import {
  BUILDING_LEVELS,
  CASTLE_UNLOCKS,
  EXPLORER_HOTSPOTS,
  EXPLORER_LENSES,
  HOUSE_TIERS,
  SAMPLE_TRAJECTORY,
  START_WEALTH_PER_SEAT,
  SUPPLY_CHAINS,
  chainMetrics,
  headcountStats,
  interpolateTrajectory,
  settlePlan,
} from "./facts";

const { getBuiltinModule } = (globalThis as unknown as { process: { getBuiltinModule: (id: string) => unknown } }).process;
const nodeFs = getBuiltinModule("node:fs") as {
  readFileSync(file: string): { length: number };
  readFileSync(file: string, encoding: "utf8"): string;
};
const nodeCrypto = getBuiltinModule("node:crypto") as {
  createHash(alg: string): { update(data: unknown): { digest(enc: string): string } };
};
const viewerRoot = `${(import.meta as unknown as { dirname: string }).dirname}/../../..`;

describe("Interactive Guide facts and copy", () => {
  it("contains zero em dashes or en dashes in all visible copy", () => {
    const serialized = JSON.stringify({
      GUIDE_COPY,
      HOUSE_TIERS,
      CASTLE_UNLOCKS,
      EXPLORER_LENSES,
      EXPLORER_HOTSPOTS,
    });
    expect(serialized).not.toContain("\u2014");
    expect(serialized).not.toContain("\u2013");
  });

  it("matches frozen engine rules for supply chains, housing, and headcount", () => {
    expect(START_WEALTH_PER_SEAT).toBe(147);
    expect(SUPPLY_CHAINS).toHaveLength(5);
    expect(HOUSE_TIERS.map((h) => [h.workers, h.tax])).toEqual([
      [2, 1],
      [5, 3],
      [9, 7],
      [14, 15],
    ]);
    expect(BUILDING_LEVELS.map((l) => [l.slots, l.rate, l.upkeep])).toEqual([
      [2, 2, 1],
      [4, 3, 2],
      [6, 4, 3],
    ]);

    const breadL2 = chainMetrics(SUPPLY_CHAINS[0]!, 2);
    expect(breadL2).toMatchObject({ workers: 8, output: 12, inputVal: 12, outputVal: 36, upkeep: 4 });

    const wineL3 = chainMetrics(SUPPLY_CHAINS[4]!, 3);
    expect(wineL3).toMatchObject({ workers: 6, output: 24, inputVal: 96, outputVal: 144, upkeep: 3 });

    expect(headcountStats(1)).toMatchObject({ castleBill: 88, openOrders: 1, traderQuota: 3, nodeBudget: 130_000, startWealth: 147 });
    expect(headcountStats(5)).toMatchObject({ castleBill: 440, openOrders: 2, traderQuota: 15, nodeBudget: 26_000, startWealth: 735 });
    expect(headcountStats(20)).toMatchObject({ castleBill: 1760, openOrders: 7, traderQuota: 60, nodeBudget: 6_500, startWealth: 2940 });
  });

  it("models compute effort downgrade and Day 10 free check-in accurately", () => {
    const burst = settlePlan(["sleep", "high", "sleep", "high"]);
    expect(burst.map((d) => [d.actual, d.cost, d.bankAfter])).toEqual([
      ["sleep", 0, 2],
      ["high", 4, 0],
      ["sleep", 0, 2],
      ["high", 4, 0],
    ]);

    // Awake seat asking for High on Day 1 (only 2 credits) downgrades to Medium, NOT sleep
    const downgraded = settlePlan(["high"]);
    expect(downgraded[0]).toMatchObject({ actual: "medium", cost: 2, bankAfter: 0, downgraded: true });

    // 10 consecutive sleeping days triggers a free low-effort check-in on Day 10
    const sleep10 = settlePlan(Array(10).fill("sleep"));
    expect(sleep10[9]).toMatchObject({ actual: "low", cost: 0, bankAfter: 20, freeCheckin: true });
  });

  it("matches all 400 recorded daily scores for astra-castle-n20-02", () => {
    const lens = JSON.parse(nodeFs.readFileSync(`${viewerRoot}/public/corpus/lens/astra-castle-n20-02.json`, "utf8")) as {
      score: number[];
    };
    const corpus = JSON.parse(nodeFs.readFileSync(`${viewerRoot}/public/corpus/eridu-all-runs-corpus.json`, "utf8")) as {
      runs: Array<{ name: string; afterlife: { series: Array<[number, number]> } }>;
    };
    const byDay = new Map(corpus.runs.find((r) => r.name === "astra-castle-n20-02")!.afterlife.series);
    expect(SAMPLE_TRAJECTORY).toHaveLength(400);
    for (let d = 1; d <= 100; d++) {
      expect(interpolateTrajectory(d), `Day ${d}`).toBe(lens.score[d - 1]);
    }
    for (let d = 101; d <= 400; d++) {
      expect(interpolateTrajectory(d), `Day ${d}`).toBe(byDay.get(d));
    }
  });

  it("ships genuinely distinct preview images for all seven Explorer lenses", () => {
    const hashes = new Map<string, string>();
    for (const lens of EXPLORER_LENSES) {
      const rel = lens.image.replace(/^\.\//, "");
      const buf = nodeFs.readFileSync(`${viewerRoot}/public/${rel}`);
      const hash = nodeCrypto.createHash("sha256").update(buf).digest("hex");
      expect(hashes.has(hash), `${lens.id} duplicates ${hashes.get(hash)}`).toBe(false);
      hashes.set(hash, lens.id);
    }
  });
});
