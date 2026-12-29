import { describe, expect, it, vi } from "vitest";
import corpusJson from "../../../public/corpus/eridu-all-runs-corpus.json";
import landing from "../../../public/corpus/landing-series.json";
import registryJson from "../../../public/corpus/bench-registry.json";
import { matchedRuns, soloEquivalents, type BenchLensSlice, type BenchRegistry } from "../../bench/registry";
import { TWIN_CITIES } from "../../prototype/platform/headcount-bench-data";
import { researchHref } from "./chart-kit";
import { MODELS, SHAPES } from "./models";
import {
  TEAM_SIZES, axis, compact, longestQuiet, parityByDay, scalingSeries, spread, tickLabel, toCsv, unbroken, valueAt,
} from "./series";

const { runs } = registryJson as unknown as BenchRegistry;
const files = import.meta.glob<BenchLensSlice>("../../../public/corpus/lens/*.json", { import: "default" });
const lens = (id: string) => files[`../../../public/corpus/lens/${id}.json`]!();
const source = import.meta.glob<string>("./*.{ts,tsx}", { query: "?raw", import: "default", eager: true });

describe("figure 1: score by team size", () => {
  const cell = { framing: "standard", cohort: "published" } as const;

  it("knows every model of the corpus, each with its own color or its own marker", () => {
    const inCorpus = new Set(runs.filter((r) => r.kind === "corpus").map((r) => r.model));
    expect(new Set(MODELS.map((m) => m.model))).toEqual(inCorpus);
    expect(new Set(MODELS.map((m) => m.key + m.shape)).size).toBe(MODELS.length);
    for (const m of MODELS) expect(SHAPES[m.shape].d).toMatch(/^M.*Z$/);
  });

  it("plots the mean Day 100 score, and leaves a gap where there are no runs", () => {
    const sol = scalingSeries(runs, { ...cell, model: "GPT-6.2 Sol", measure: "score" });
    expect(sol.map((p) => p.seats)).toEqual([...TEAM_SIZES]);
    expect(sol.at(-1)!.value).toBe((1_395_179 + 1_272_440) / 2);
    expect(sol.map((p) => p.crossRules)).toEqual([false, false, true, true, true, true]);
    const astra63 = scalingSeries(runs, { model: "GPT-6.3 Astra", framing: "cooperative", cohort: "published", measure: "score" });
    expect(astra63.map((p) => p.seats)).toEqual([1, 10]);
    expect(unbroken(astra63)).toHaveLength(2);
    expect(unbroken(sol)).toHaveLength(1);
  });

  it("agrees with the registry on solo parity", () => {
    for (const m of MODELS) {
      for (const framing of ["standard", "cooperative"] as const) {
        for (const cohort of ["published", "same-rules"] as const) {
          for (const p of scalingSeries(runs, { model: m.model, framing, cohort, measure: "parity" })) {
            if (p.seats === 1) expect(p.value).toBe(1);
            else {
              const cellOf = soloEquivalents(runs, { model: m.model, seats: p.seats, framing, cohort })!;
              expect(p.value).toBeCloseTo(cellOf.parity, 12);
              expect(p.crossRules).toBe(!cellOf.sameRules);
            }
            if (cohort === "same-rules") expect(p.crossRules).toBe(false);
            expect(p.runs).toContain(p.run);
          }
        }
      }
    }
  });
});

describe("figure 2: parity by day", () => {
  it("ends on the published Day 100 parity", async () => {
    for (const model of ["GPT-6.2 Sol", "Gemini 4 Hydrogen", "GPT-6.2 Astra"]) {
      const { teams, solos } = matchedRuns(runs, { model, seats: 20 })!;
      const load = (rows: typeof teams) => Promise.all(rows.map((r) => lens(r.id)));
      const days = parityByDay(await load(teams), await load(solos), 20);
      expect(days.parity).toHaveLength(100);
      expect(days.parity.at(-1)).toBeCloseTo(soloEquivalents(runs, { model, seats: 20 })!.parity, 12);
      // The title of the figure: ahead early, behind on Day 100.
      expect(Math.max(...days.parity.slice(0, 40))).toBeGreaterThan(1.3);
      expect(days.parity.at(-1)).toBeLessThan(1);
      expect(days.parity[days.lastAbove! - 1]).toBeGreaterThanOrEqual(1);
      expect(days.parity[days.lastAbove!]).toBeLessThan(1);
    }
  }, 30_000);
});

describe("figure 3: Day 100 to Day 400", () => {
  const [winner, runnerUp] = [TWIN_CITIES.leaderRunId, TWIN_CITIES.twinRunId].map((id) => landing.series.find((s) => s.runId === id)!);

  it("crosses on Day 167 and only once", () => {
    const ahead = winner!.scores.map((v, i) => v > runnerUp!.scores[i]!);
    expect(winner!.days[ahead.indexOf(true)]).toBe(167);
    expect(ahead.lastIndexOf(false)).toBe(ahead.indexOf(true) - 1);
    expect(landing.overtake).toMatchObject({ day: 167, winnerScore: 113_970_777, runnerUpScore: 113_687_042 });
    expect([winner, runnerUp].map((s) => compact(s!.scores.at(-1)!))).toEqual(["851.68M", "519.49M"]);
    expect((winner!.scores.at(-1)! / winner!.d100Score).toFixed(2)).toBe(String(TWIN_CITIES.multiple));
    expect(TWIN_CITIES.originalDeadlineMultiple).toBe(31.19);
  });

  it("continues the active days, and the two cities have different rules", async () => {
    for (const s of [winner!, runnerUp!]) expect((await lens(s.runId)).score.at(-1)).toBe(s.scores[0]);
    const [a, b] = [winner!, runnerUp!].map((s) => runs.find((r) => r.id === s.runId)!.rules);
    expect(a).not.toBe(b);
  });

  it("offers for comparison only cities with a full daily record", () => {
    const rows = (corpusJson as unknown as { runs: { name: string; afterlife: { series: [number, number][] } | null }[] }).runs;
    const byName = new Map(rows.map((r) => [r.name, r.afterlife?.series]));
    for (const run of runs.filter((r) => r.frozen && r.d400Score !== null)) {
      const series = byName.get(run.id)!;
      expect(series.map(([day]) => day), run.id).toEqual(Array.from({ length: 301 }, (_, i) => 100 + i));
      expect(series[0]![1], run.id).toBe(run.d100Score);
    }
  });

  it("reads a value on a day and nothing outside the record", () => {
    const t = { id: "a", name: "a", rules: "", color: "", d100: 2, points: [[99, 1], [100, 2], [101, 4]] } as const;
    expect([98, 99, 101, 102].map((d) => valueAt(t, d))).toEqual([null, 1, 4, null]);
  });
});

describe("figure 4: messages and rules", () => {
  it("shows the city that the page opens with as the data has it", async () => {
    const city = await lens(TWIN_CITIES.leaderRunId);
    expect([city.policies, city.firings, city.talk].map((row) => row.at(-1))).toEqual([511, 362, 0]);
    expect(longestQuiet(city.talk)).toEqual([34, 83]);
  });

  it("finds the longest quiet stretch", () => {
    expect(longestQuiet([1, 0, 0, 1])).toBeNull();
    expect(longestQuiet([0, 0, 0, 0, 0, 0, 0, 2, ...Array(9).fill(0)])).toEqual([9, 17]);
  });
});

describe("axes and labels", () => {
  it("holds every value and rises upwards", () => {
    for (const scale of ["linear", "log"] as const) {
      for (const values of [[5328, 12_415_885], [0.05, 1.42], [0.03, 77.07], [851_682_811, 270_000], [3], []]) {
        const { at, ticks } = axis(values, scale, 400, 10);
        for (const v of values) {
          expect(at(v), `${scale} ${v}`).toBeLessThanOrEqual(400.001);
          expect(at(v), `${scale} ${v}`).toBeGreaterThanOrEqual(9.999);
        }
        expect(ticks.length, `${scale} ${values}`).toBeGreaterThan(1);
        expect(ticks.length).toBeLessThan(9);
        for (let i = 1; i < ticks.length; i++) expect(at(ticks[i]!)).toBeLessThan(at(ticks[i - 1]!));
      }
    }
  });

  it("keeps labels apart, in order and inside the figure", () => {
    const wanted = [390, 100, 101, 102, 395, 399];
    const y = spread(wanted, 19, 10, 400);
    const sorted = [...y].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]! - sorted[i - 1]!).toBeGreaterThanOrEqual(19 - 1e-9);
    expect(sorted[0]).toBeGreaterThanOrEqual(10);
    expect(sorted.at(-1)).toBeLessThanOrEqual(400);
    expect(wanted.map((_, i) => i).sort((a, b) => wanted[a]! - wanted[b]!)).toEqual(y.map((_, i) => i).sort((a, b) => y[a]! - y[b]!));
  });

  it("writes short numbers and safe CSV", () => {
    expect([851_682_811, 72_310, 5_328, 640].map(compact)).toEqual(["851.68M", "72K", "5.3K", "640"]);
    expect([1e9, 3e6, 250_000, 0.25, 0].map(tickLabel)).toEqual(["1B", "3M", "250K", "0.25", "0"]);
    expect(toCsv(["a", "b"], [["x,y", 1], ['"q"', 2]])).toBe('a,b\n"x,y",1\n"""q""",2\n');
  });

  it("puts a Download CSV button in sight under each of the four figures, outside the closed table", () => {
    const kit = source["./chart-kit.tsx"]!;
    const plotData = kit.slice(kit.indexOf("export function PlotData"), kit.indexOf("export function Waiting"));
    // The button follows the disclosure instead of living inside it, and builds the rows of the current view on a click.
    expect(plotData.indexOf('class="ch-csv"')).toBeGreaterThan(plotData.indexOf("</details>"));
    expect(plotData).toMatch(/toCsv\(head, rows\(\)\)/);
    const charts = ["./scaling-chart.tsx", "./days-chart.tsx", "./handover-chart.tsx", "./machines-chart.tsx"];
    for (const file of charts) expect(source[file], file).toContain("<PlotData");
  });

  it("opens a plotted run in ERiDU Explorer with its run, day and lens, and keeps the findings link on Research", () => {
    vi.stubGlobal("location", { pathname: "/bench" });
    const run = runs.find((r) => r.id === "astra-castle-n20-02")!;
    expect(researchHref(run)).toBe("/explore?run=astra-castle-n20-02&day=100&lens=score");
    expect(researchHref(run, "policies", 40)).toBe("/explore?run=astra-castle-n20-02&day=40&lens=policies");
    vi.stubGlobal("location", { pathname: "/base/bench.html" });
    expect(researchHref(run)).toMatch(/^\/base\/explore\?run=/);
    vi.unstubAllGlobals();
    for (const [file, code] of Object.entries(source)) {
      if (!file.endsWith(".test.ts")) expect(code, file).not.toMatch(/in Research\b/);
    }
    expect(source["./index.tsx"]).toContain('<a href={screenHref("research")}>Read the findings</a>');
  });

  it("uses no long dashes in the page", () => {
    for (const [file, code] of Object.entries(source)) {
      if (!file.endsWith(".test.ts")) expect(code, file).not.toMatch(/[–—]/);
    }
  });
});
