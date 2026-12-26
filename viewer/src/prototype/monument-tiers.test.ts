import { describe, expect, it } from "vitest";
import registryJson from "../../public/corpus/bench-registry.json";
import type { BenchRegistry } from "../bench/registry";
import {
  MONUMENT_TIERS,
  PINNACLE_MULTIPLE,
  TOP_RECORDED_DAY100,
  monumentCount,
  monumentTrackPercent,
} from "./monument-tiers";
import { WONDERS, resolveUnlockedWonders } from "./ui/achievements/milestones";

const runs = (registryJson as unknown as BenchRegistry).runs.filter((r) => r.d100Score !== null);
const scoreOf = (id: string) => runs.find((r) => r.id === id)!.d100Score!;
const pinnacle = MONUMENT_TIERS.at(-1)!;

describe("monument tiers", () => {
  it("is anchored on the best Day 100 score in the registry", () => {
    const best = runs.reduce((a, b) => (b.d100Score! > a.d100Score! ? b : a));
    expect({ runId: best.id, score: best.d100Score }).toEqual(TOP_RECORDED_DAY100);
  });

  it("rises strictly and puts only the pinnacle above the best run, by exactly 10x", () => {
    for (let i = 1; i < MONUMENT_TIERS.length; i++) {
      expect(MONUMENT_TIERS[i]!.threshold).toBeGreaterThan(MONUMENT_TIERS[i - 1]!.threshold);
    }
    expect(PINNACLE_MULTIPLE).toBe(10);
    expect(pinnacle.threshold).toBe(TOP_RECORDED_DAY100.score * 10);
    expect(MONUMENT_TIERS.filter((t) => t.threshold > TOP_RECORDED_DAY100.score)).toEqual([pinnacle]);
    expect(monumentCount(TOP_RECORDED_DAY100.score)).toBe(7);
  });

  it("spreads the real runs over every tier, with no tier holding a third of them", () => {
    const perTier = Array<number>(MONUMENT_TIERS.length).fill(0);
    for (const r of runs) perTier[monumentCount(r.d100Score!)]!++;
    // The index is the number of monuments standing. Index 8 would need the pinnacle.
    expect(perTier).toHaveLength(8);
    expect(perTier.every((n) => n > 0)).toBe(true);
    expect(Math.max(...perTier)).toBeLessThan(runs.length / 3);
  });

  it("tells weak, middle, strong and top runs apart", () => {
    const ordered = [...runs].sort((a, b) => a.d100Score! - b.d100Score!);
    const at = (q: number) => monumentCount(ordered[Math.floor(q * (ordered.length - 1))]!.d100Score!);
    expect([0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].map(at)).toEqual([0, 1, 2, 3, 4, 5, 7]);
    expect(monumentCount(scoreOf("opus56-castle-n20-01"))).toBe(7);
    expect(monumentCount(scoreOf("opus-castle-n20-01"))).toBeLessThan(monumentCount(scoreOf("sol-castle-n20-01")));
  });

  it("drives the one wonder table that the 3D city and the panels read", () => {
    expect(WONDERS.map((w) => [w.key, w.threshold, w.shortThreshold])).toEqual(
      MONUMENT_TIERS.map((t) => [t.key, t.threshold, t.label]),
    );
    expect(MONUMENT_TIERS.map((t) => t.label)).toEqual(["5K", "15K", "50K", "150K", "500K", "2M", "5M", "350M"]);
    for (const r of runs) expect(resolveUnlockedWonders(r.d100Score!)).toHaveLength(monumentCount(r.d100Score!));
  });

  it("spaces the track evenly and keeps it in range", () => {
    MONUMENT_TIERS.forEach((t, i) => expect(monumentTrackPercent(t.threshold)).toBeCloseTo((i / 7) * 100, 6));
    expect(monumentTrackPercent(0)).toBe(0);
    expect(monumentTrackPercent(Number.NaN)).toBe(0);
    expect(monumentTrackPercent(1e12)).toBe(100);
  });
});
