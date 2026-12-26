import indexHtml from "../../../index.html?raw";
import { homeShot } from "./home-shot";
import { expect, it } from "vitest";
import { MODEL_CARDS_DATA } from "../research/model-cards-data";
import { SOLO_EQUIVALENT_N20 } from "./platform-manifest";
import data from "../../../public/corpus/landing-series.json";
import { endLead } from "./score-series";
import { storageSite } from "../scene";
import type { SelectedBuilding } from "../types";
import { CORPUS_FACTS } from "../corpus-facts";
import { FINDINGS_BY_ID } from "../research/findings-catalog";
import {
  COORDINATION_EVIDENCE as evidence,
  HEADCOUNT_COLUMNS,
  HEADCOUNT_MODELS,
  HEADCOUNT_TOTALS as totals,
  SCALING_PARADOX,
  TWIN_CITIES as twins,
  formatMetric,
  sortHeadcountModels,
} from "./headcount-bench-data";
it("locateSite resolves a warehouse as storage even though it has a guild role", () => {
  const house = { id: "A-house", role: "house", worldPos: [0, 0, 0], seat: "A" } as SelectedBuilding;
  const warehouse = {
    ...house,
    id: "A-warehouse",
    role: "guild hall",
    worldPos: [60, 0, 80],
  } as SelectedBuilding;
  expect(storageSite("warehouse", [house])).toBeNull();
  expect(storageSite("warehouse", [house, warehouse])).toBe(warehouse);
  expect(storageSite("District WAREHOUSE", [house, warehouse], "A")).toBe(warehouse);
  expect(storageSite("granary", [house, warehouse])).toBeNull();
  const granary = { ...warehouse, id: "A-granary" };
  expect(storageSite("District granary", [house, warehouse, granary])).toBe(granary);
  expect(storageSite("warehouse", [house, warehouse], "B")).toBeNull();
  expect(storageSite("warehouses", [house, warehouse])).toBeUndefined();
});
it("matches every displayed team and solo average to the two matched seeds", () => {
  const format = (n: number) => (n >= 1e6 ? (n / 1e6).toPrecision(3) + "M" : Math.round(n / 1e3) + "K");
  for (const bar of SOLO_EQUIVALENT_N20) {
    const stats = MODEL_CARDS_DATA.find((m) => m.modelKey === bar.modelName)!.n20Retention!;
    expect(stats.matchedSeeds).toBe(2);
    expect(stats.matchedN).toBe(2);
    expect(bar.teamAverage).toBe(format(stats.swarmPerAgent * 20));
    expect(bar.soloAverage).toBe(format(stats.soloBaseline));
  }
});
it("uses the actual crossover and Day 400 lead", () => {
  const a = data.series.find((s) => s.runId === data.overtake.winnerRunId)!,
    b = data.series.find((s) => s.runId === data.overtake.runnerUpRunId)!;
  expect(a.days[a.scores.findIndex((v, i) => v > b.scores[i]!)]).toBe(167);
  expect(a.d400Score).toBe(a.scores[300]);
  expect(b.d400Score).toBe(b.scores[300]);
  expect(endLead(a, b)).toBe("+64% (+332.2M)");
});

it("backs the Headcount Bench table with the shipped corpus wherever the corpus covers it", () => {
  for (const bar of SOLO_EQUIVALENT_N20) {
    const model = HEADCOUNT_MODELS.find((m) => m.name === bar.modelName)!;
    const stats = MODEL_CARDS_DATA.find((m) => m.modelKey === bar.modelName)!.n20Retention!;
    expect(model.soloEquivalents).toBe(bar.score);
    expect(model.soloWealth).toBe(stats.soloBaseline);
  }
  const matched = HEADCOUNT_MODELS.filter((m) => m.soloEquivalents !== null);
  expect(matched).toHaveLength(totals.matchedModels);
  expect(matched.filter((m) => m.soloEquivalents! >= 20)).toHaveLength(totals.matchedModelsAtParity);
  const solo = (id: string) => HEADCOUNT_MODELS.find((m) => m.id === id)!.soloWealth!;
  expect(Math.round(solo("opus56") / solo("opus"))).toBe(SCALING_PARADOX.opusSoloRatio);
  expect(totals.frontierRuns + totals.compactRuns).toBe(totals.trajectories);
  expect(totals.labNames).toHaveLength(totals.labs);
  expect(totals.interactiveCities).toBe(CORPUS_FACTS.totalCompleteRuns);
});

it("keeps the coordination evidence internally consistent", () => {
  const { shapley, reuse, deadline } = evidence;
  expect(shapley.topAgents[0].share + shapley.topAgents[1].share).toBeCloseTo(shapley.topTwoShare, 2);
  expect((100 * reuse.graftsNegative) / reuse.grafts).toBeCloseTo(reuse.graftNegativePct, 1);
  expect(deadline.acceleratingCities).toBe(CORPUS_FACTS.regimes.accelerating);
  expect(deadline.strictGate).toEqual({ minRatio: 1.3, recorded: 6, neutralized: 0 });
  expect(deadline.collapsePct).toEqual([-29.2, -97.2]);
  expect(deadline.collapseMedianPct).toBe(-60.2);
  // With days_left counted as 100 - day, the two guards hold on exactly the same days.
  for (let day = 1; day <= totals.activeDays; day++) {
    expect(day < 99, `Day ${day}`).toBe(totals.activeDays - day > 1);
  }
  expect(deadline.guard).toEqual({ absolute: "day < 99", relative: "days_left > 1" });
});

it("takes the twin-city figures from the recorded series", () => {
  const leader = data.series.find((s) => s.runId === twins.leaderRunId)!;
  const twin = data.series.find((s) => s.runId === twins.twinRunId)!;
  const m = (n: number) => Number((n / 1e6).toFixed(1));
  const at = leader.days.indexOf(twins.crossoverDay);
  expect(data.overtake.day).toBe(twins.crossoverDay);
  expect([m(leader.scores[at]!), m(twin.scores[at]!)]).toEqual([...twins.crossoverM]);
  expect([m(leader.d400Score), m(twin.d400Score)]).toEqual([...twins.day400M]);
  expect(m(leader.d400Score - twin.d400Score)).toBe(twins.leadM);
  expect(leader.d400Score / leader.d100Score).toBeCloseTo(twins.multiple, 2);
});

it("sorts unreported metrics last in both directions and links only real 3D findings", () => {
  for (const { key } of HEADCOUNT_COLUMNS) {
    for (const direction of ["asc", "desc"] as const) {
      const values = sortHeadcountModels(HEADCOUNT_MODELS, key, direction).map((m) => m[key]);
      const reported = values.filter((v): v is number => v !== null);
      expect(values.slice(0, reported.length)).toEqual(reported);
      expect(reported).toEqual([...reported].sort((a, b) => (direction === "asc" ? a - b : b - a)));
    }
  }
  expect(formatMetric("soloEquivalents", 16.8)).toBe("16.8 / 20");
  expect(formatMetric("soloWealth", 4_020_000)).toBe("4.02M");
  for (const { inspect } of HEADCOUNT_MODELS) {
    if (inspect === null || inspect === "archive") continue;
    const known = FINDINGS_BY_ID.has(inspect) || SOLO_EQUIVALENT_N20.some((b) => "parity-" + b.id === inspect);
    expect(known, inspect).toBe(true);
  }
});

it("shares the calibrated opening pose with the first desktop and mobile shot", () => {
  expect(homeShot(undefined, false)).toMatchObject({
    target: [-20, 11, -14],
    distance: 155,
    pitchDeg: 4,
    yawDeg: -29,
    durationMs: 0,
  });
  expect(homeShot(undefined, true)).toMatchObject({ target: [0, 11, 0], yawDeg: -38 });
  expect([1, 2, 3].map((i) => homeShot(undefined, false, i).yawDeg)).toEqual([-25, -33, -29]);
  expect(homeShot(undefined, true, 1).durationMs).toBe(12000);
});
it("keeps the JavaScript-free findings consistent with the live charts", () => {
  const page = indexHtml
    .split("<noscript>")[1]!
    .split("</noscript>")[0]!;
  for (const bar of SOLO_EQUIVALENT_N20) expect(page).toContain(String(bar.score));
  expect(page).toContain("Day " + data.overtake.day);
  const a = data.series.find((s) => s.runId === data.overtake.winnerRunId)!;
  const b = data.series.find((s) => s.runId === data.overtake.runnerUpRunId)!;
  expect(page).toContain(((a.d400Score - b.d400Score) / 1e6).toFixed(1) + "M");
});
