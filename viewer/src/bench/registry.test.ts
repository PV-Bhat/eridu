import { describe, expect, it } from "vitest";
import corpusJson from "../../public/corpus/eridu-all-runs-corpus.json";
import registryJson from "../../public/corpus/bench-registry.json";
import {
  HEADCOUNT_MODELS,
  HEADCOUNT_TOTALS,
  OVERSIGHT_EVIDENCE as oversight,
  PARITY_EXCEPTION,
} from "../prototype/platform/headcount-bench-data";
import {
  charterEffects,
  cohortRuns,
  filterRuns,
  matchedRuns,
  parityTable,
  registryCounts,
  registryProblems,
  soloEquivalents,
  trialReason,
  type BenchLensSlice,
  type BenchRegistry,
  type BenchRun,
} from "./registry";

const registry = registryJson as unknown as BenchRegistry;
const { runs } = registry;
const lenses = import.meta.glob<BenchLensSlice>("../../public/corpus/lens/*.json", { import: "default" });
const sample = runs.find((r) => r.id === "opus56-castle-n20-01")!;

describe("Headcount Bench registry", () => {
  it("is valid, holds no trial run and matches the published counts", () => {
    expect(registryProblems(registry)).toEqual([]);
    expect(runs.some((r) => /smoke|trial|stopped/i.test(r.id))).toBe(false);
    const counts = registryCounts(runs);
    expect(counts.total).toBe(HEADCOUNT_TOTALS.registryRuns);
    expect(counts.pilot).toBe(HEADCOUNT_TOTALS.registryPilots);
    expect(counts.frozen).toBe(HEADCOUNT_TOTALS.interactiveCities);
    // 264 audited runs, less 3 special-prompt pilots, plus the Opus 5.6 and GPT-6.3 Astra teams of 20 that finished later.
    expect(counts.corpus).toBe(HEADCOUNT_TOTALS.frontierRuns - 3 + 2);
  });

  it("covers every completed Opus 5.6, Sonnet 5.6, Fable 5.2, Helium and governance run", () => {
    const count = (filter: Parameters<typeof filterRuns>[1]) => filterRuns(runs, filter).length;
    expect(filterRuns(runs, { model: "Claude Opus 5.6", kind: "corpus" }).map((r) => r.seats).sort((a, b) => a - b)).toEqual([1, 2, 3, 5, 10, 20]);
    expect(count({ model: "Gemini 4 Helium" })).toBe(26);
    expect(count({ model: "Claude Fable 5.2", kind: "corpus" })).toBe(14);
    const governance = (model: string) =>
      runs.filter((r) => r.model === model && /^C\d$/.test(r.charter ?? "")).map((r) => `${r.charter}-${r.seed}`).sort();
    const finished = ["C0-1", "C0-2", "C1-1", "C1-2", "C2-1", "C2-2", "C3-1", "C4-1", "C4-2"];
    expect(governance("Claude Opus 5.6")).toEqual(finished);
    expect(governance("Claude Sonnet 5.6")).toEqual(finished);
    expect(governance("Claude Fable 5.2")).toEqual(["C0-1", "C2-1"]);
    expect(runs.filter((r) => r.id.startsWith("oversight-"))).toHaveLength(8);
  });

  it("repeats the frozen corpus exactly", () => {
    const rows = (corpusJson as unknown as { runs: { name: string; score: number; n: number; afterlife: { lastDay: number; lastScore: number } | null }[] }).runs;
    const byId = new Map(runs.map((r) => [r.id, r]));
    for (const row of rows) {
      const run = byId.get(row.name)!;
      expect(run, row.name).toMatchObject({ frozen: true, kind: "corpus", d100Score: row.score, seats: row.n });
      expect(run.d400Score, row.name).toBe(row.afterlife?.lastDay === 400 ? row.afterlife.lastScore : null);
    }
  });

  it("computes the published solo equivalents from the rows", () => {
    for (const model of HEADCOUNT_MODELS) {
      if (model.soloEquivalents === null) continue;
      const cell = soloEquivalents(runs, { model: model.name, seats: 20 })!;
      expect(cell.seeds, model.name).toHaveLength(2);
      expect(Number(cell.value.toFixed(1)), model.name).toBe(model.soloEquivalents);
      expect(cell.parity).toBeLessThan(1);
    }
    const exception = soloEquivalents(runs, { model: PARITY_EXCEPTION.model, seats: 20, framing: "cooperative" })!;
    expect(Number(exception.parity.toFixed(2))).toBe(PARITY_EXCEPTION.parity);
    expect(exception.teamRuns).toBe(PARITY_EXCEPTION.cities);
    // It is the only cell with two matched seeds at or above parity.
    expect(parityTable(runs).filter((r) => r.seeds.length > 1 && r.parity >= 1)).toEqual([exception]);
    expect(soloEquivalents(runs, { model: "Claude Opus 5.6", seats: 20 })!.value).toBeCloseTo(1.54, 2);
    expect(soloEquivalents(runs, { model: "no such model", seats: 20 })).toBeNull();
  });

  it("never mixes rules versions in the same-rules cohort, and says when the published one does", () => {
    const cells = new Set(runs.filter((r) => r.kind === "corpus").map((r) => `${r.model}|${r.framing}`));
    for (const cell of cells) {
      const [model, framing] = cell.split("|") as [string, BenchRun["framing"]];
      const strict = cohortRuns(runs, { model, framing, cohort: "same-rules" });
      expect(strict.runs.length, cell).toBeGreaterThan(0);
      expect(new Set(strict.runs.map((r) => r.rules)), cell).toEqual(new Set([strict.rules]));
    }
    for (const seats of [2, 3, 5, 10, 20]) {
      for (const row of parityTable(runs, seats, "same-rules")) expect(row.sameRules, `${row.model} ${seats}`).toBe(true);
      for (const row of parityTable(runs, seats)) {
        const used = matchedRuns(runs, row)!;
        expect(row.sameRules).toBe(new Set([...used.teams, ...used.solos].map((r) => r.rules)).size === 1);
      }
    }
    // The published Sol figure compares two rules versions, so the strict cohort has none.
    expect(soloEquivalents(runs, { model: "GPT-6.2 Sol", seats: 20 })).toMatchObject({
      sameRules: false, teamRules: ["5825bb0c"], soloRules: ["bb110f46"],
    });
    expect(soloEquivalents(runs, { model: "GPT-6.2 Sol", seats: 20, cohort: "same-rules" })).toBeNull();
    // Only seed 2 of the Astra teams of 20 has the rules of the soloists.
    expect(soloEquivalents(runs, { model: "GPT-6.2 Astra", seats: 20, cohort: "same-rules" })).toMatchObject({
      sameRules: true, seeds: ["2"], teamRuns: 1, soloRuns: 5,
    });
    expect(soloEquivalents(runs, { model: "Claude Opus 5.6", seats: 20 })!.sameRules).toBe(true);
  });

  it("computes the cost of each charter against the flat team of the same model and seed", () => {
    const cost = (charter: "C1" | "C2", model: string) =>
      charterEffects(runs, charter).filter((e) => e.model === model).map((e) => Number(e.restPct!.toFixed(1)));
    expect(cost("C2", "Claude Opus 5.6")).toEqual([-60.3, -78.9]);
    expect(cost("C2", "Claude Sonnet 5.6")).toEqual([-82.9, -70.9]);
    expect(cost("C2", "Claude Fable 5.2")).toEqual([-12]);
    expect(cost("C1", "Claude Opus 5.6")).toEqual([-9.3, -9.2]);
    expect(cost("C1", "Claude Sonnet 5.6")).toEqual([-74.2, -40.7]);
    const scores = (charter: BenchRun["charter"], model: string) => filterRuns(runs, { charter, model }).map((r) => r.restScore);
    const { governance, fable } = oversight;
    for (const [id, model] of [["opus", "Claude Opus 5.6"], ["sonnet", "Claude Sonnet 5.6"]] as const) {
      expect(scores("C0", model)).toEqual(governance.flat[id]);
      expect(scores("C1", model)).toEqual(governance.hierarchy[id]);
      expect(scores("C2", model)).toEqual(governance.boundaries[id]);
    }
    expect([...scores("C0", "Claude Fable 5.2"), ...scores("C2", "Claude Fable 5.2")]).toEqual([fable.flat, fable.boundaries]);
  });

  it("gives every run a lens that ends on its recorded score", async () => {
    for (const run of runs) {
      const load = lenses[`../../public${run.lensSlicePath}`];
      expect(load, run.id).toBeDefined();
      const lens = await load!();
      expect(lens.id).toBe(run.id);
      expect(lens.days).toHaveLength(run.days);
      expect(lens.score.at(-1), run.id).toBe(run.activeScore);
      expect(Math.max(...lens.awake), run.id).toBeLessThanOrEqual(run.seats);
      for (const key of ["awake", "talk", "policies", "firings", "refusals", "policyLinks", "handTrades", "autoTrades", "gini"] as const) {
        expect(lens[key], `${run.id} ${key}`).toHaveLength(run.days);
      }
    }
  }, 30_000); // 293 files, which take more than the default 5 s when the whole suite runs at once

  it("rejects trials, duplicates and inconsistent rows", () => {
    expect(trialReason({ id: "neon-castle-smoke-01", days: 100, activeScore: 1, seats: 5 })).toContain("trial");
    expect(trialReason({ id: "neon-castle-01", days: 10, activeScore: 864, seats: 5 })).toContain("active days");
    expect(trialReason({ id: "neon-castle-01", days: 100, activeScore: 0, seats: 5 })).toContain("score");
    const problems = (patch: Partial<BenchRun>) => registryProblems({ ...registry, runs: [{ ...sample, ...patch }] });
    expect(problems({})).toEqual([]);
    expect(registryProblems({ ...registry, runs: [sample, sample] })).toEqual(["opus56-castle-n20-01: duplicate id"]);
    expect(problems({ days: 40 })).not.toEqual([]);
    expect(problems({ d400Score: 1 })).not.toEqual([]);
    expect(problems({ packPath: "/runs/private/x.epack" })).not.toEqual([]);
  });
});
