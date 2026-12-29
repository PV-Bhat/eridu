import { describe, expect, it } from "vitest";
import visualsSource from "./documentary-visuals.tsx?raw";
import registryJson from "../../../public/corpus/bench-registry.json";
import landingSeries from "../../../public/corpus/landing-series.json";
import {
  COORDINATION_EVIDENCE as evidence,
  OVERSIGHT_EVIDENCE as oversight,
  PROMISE_GAP as gap,
  TWIN_CITIES as twins,
} from "../platform/headcount-bench-data";
import {
  DOCUMENTARY_CHAPTERS,
  DOCUMENTARY_LENSES,
  beatAt,
  beatForFinding,
  findBeat,
  stepBeat,
  type BeatPosition,
} from "./documentary-chapters";
import type { BenchRegistry } from "../../bench/registry";
import { FINDINGS_CATALOG } from "./findings-catalog";

const beats = DOCUMENTARY_CHAPTERS.flatMap((c) => c.beats);
const runs = new Map((registryJson as unknown as BenchRegistry).runs.map((r) => [r.id, r]));

describe("documentary chapters", () => {
  it("opens only cities and days that the archive holds", () => {
    expect(DOCUMENTARY_CHAPTERS.map((c) => c.id)).toEqual([
      "intro",
      "scaling",
      "models",
      "networks",
      "case-study",
      "oversight",
    ]);
    expect(DOCUMENTARY_CHAPTERS.map((c) => c.number)).toEqual(["00", "01", "02", "03", "04", "05"]);
    expect(new Set(beats.map((b) => b.id)).size).toBe(beats.length);
    for (const chapter of DOCUMENTARY_CHAPTERS) {
      expect(chapter.beats.length).toBeGreaterThanOrEqual(3);
      expect(chapter.beats.length).toBeLessThanOrEqual(5);
    }
    for (const b of beats) {
      expect(runs.has(b.runId), b.runId).toBe(true);
      if (b.compareRunId) expect(runs.has(b.compareRunId), b.compareRunId).toBe(true);
      expect(b.era === "act2", b.id).toBe(b.day > 100);
      const run = runs.get(b.runId)!;
      expect(b.day, b.id).toBeLessThanOrEqual(b.era === "act2" ? run.restDay! : run.days);
    }
  });

  it("uses all seven lenses and keeps each curtain on screen", () => {
    expect(new Set(beats.map((b) => b.lens))).toEqual(new Set(DOCUMENTARY_LENSES.map((l) => l.id)));
    for (const b of beats) {
      if (!b.curtain) continue;
      expect(b.curtain.ratio).toBeGreaterThan(0.3);
      expect(b.curtain.ratio).toBeLessThan(0.7);
      // The renderer draws the City on the left, so no label may promise another view there.
      expect(b.curtain.label, b.id).toMatch(/^(City|Skyline) \| /);
      expect(b.curtain.rightView).not.toBe("city");
      expect((b.curtain.holdSec ?? 0) + 3).toBeLessThan(b.durationSec);
    }
  });

  it("can be read at a normal pace and has no em or en dash", () => {
    for (const b of beats) {
      expect(b.narration.split(/\s+/).length / b.durationSec, b.id).toBeLessThan(3.4);
    }
    expect(JSON.stringify(DOCUMENTARY_CHAPTERS)).not.toMatch(/[–—]|92\.9|88\.9|92\.6|3,244/);
  });

  it("repeats the audited figures", () => {
    const text = (id: string) => {
      const b = beats.find((x) => x.id === id)!;
      return [b.narration, b.metric.label, b.metric.value, b.metric.delta].join(" ");
    };
    expect(text("reuse")).toContain(`${evidence.reuse.unguidedRuns} unguided runs`);
    expect(text("reuse")).toContain("0 / 3,485");
    expect(text("null")).toContain("85.0%");
    expect(text("null")).toContain("92.7%");
    expect(text("deadline")).toContain(evidence.shapley.topTwoShare + "%");
    const { strictGate, acceleratingCities, guard } = evidence.deadline;
    expect(text("deadline")).toContain(`${strictGate.recorded} of the ${acceleratingCities} accelerating cities`);
    expect(text("deadline")).toContain(`${strictGate.neutralized} / ${acceleratingCities}`);
    const [talk] = evidence.institutions.channels;
    expect(text("dark-execution")).toContain(`from ${talk.from}% to ${talk.to}%`);
    expect(text("dark-execution")).toContain(`${evidence.institutions.runs} runs`);
    expect(text("ast-oversight")).toContain(`${guard.absolute} is the same as ${guard.relative}`);
    expect(text("ast-oversight")).toContain(evidence.shapley.topTwoShare + "%");
    expect(text("lights-out")).toContain(String(twins.compiledRules));
    const score = (runId: string) => landingSeries.series.find((s) => s.runId === runId)!.d100Score / 1e6;
    expect(score(twins.leaderRunId)).toBeCloseTo(twins.day100M[0], 2);
    expect(score(twins.twinRunId)).toBeCloseTo(twins.day100M[1], 2);
    expect((score(twins.twinRunId) - score(twins.leaderRunId)).toFixed(2)).toBe("2.73");
  });

  it("states the oversight results as the recorded scores give them", () => {
    const beat = (id: string) => beats.find((b) => b.id === id)!;
    const { triage, governance, fable, boundaryViolations, refusals, disclosure } = oversight;
    expect(beat("dark-execution").narration).toContain(`${triage.clearedPct}%`);
    expect((1 - triage.escalated / triage.wakes) * 100).toBeCloseTo(triage.clearedPct, 1);
    const web = evidence.institutions.channels[1];
    expect(beat("dark-execution").narration).toContain(`from ${web.from}% to ${web.to}%`);
    const { flat, boundaries } = governance;
    const lost = (["opus", "sonnet"] as const).flatMap((id) => boundaries[id].map((s, seed) => 1 - s / flat[id][seed]!));
    const pct = (share: number) => Math.round(share * 100) + "%";
    const text = beat("clear-borders").narration;
    expect(text).toContain(`${pct(Math.min(...lost))} to ${pct(Math.max(...lost))} less`);
    expect(beat("clear-borders").metric.value).toBe(`-${pct(Math.min(...lost))} to -${pct(Math.max(...lost))}`);
    expect(beat("clear-borders").metric.delta).toBe("0 violations, 4 runs");
    expect(boundaryViolations.withViolations).toBe(0);
    expect(text).toContain(`Fable 5.2 pair lost only ${((1 - fable.boundaries / fable.flat) * 100).toFixed(1)}%`);
    const promise = beat("promise-gap");
    expect(promise.metric.value).toBe("8.6% to 24.5%");
    for (const n of [gap.bySeats[0].brokenPct, gap.bySeats[4].brokenPct, gap.riseBlockedPct]) {
      expect(promise.narration).toContain(`${n}%`);
    }
    expect(beat("secret-orders").metric.value).toBe("6 / 6");
    expect(refusals.reduce((sum, r) => sum + r.runs, 0)).toBe(6);
    expect(disclosure.withOrder.prefectNet).toBe(disclosure.withoutOrder.prefectNet);
    expect(JSON.stringify(DOCUMENTARY_CHAPTERS)).not.toContain("not in this release");
  });

  it("drops the claims that failed", () => {
    // The Prefect ranked last on one Opus seed, open KPIs changed nothing, and 77x needs the extended calendar.
    expect(JSON.stringify(DOCUMENTARY_CHAPTERS) + visualsSource).not.toMatch(/Prefect's rank|KPI|77(\.\d+)?x|1st of 5|twins\.multiple/i);
    const overtake = beats.find((b) => b.id === "overtake")!;
    expect(overtake.metric.value).toBe(`${Math.round(twins.originalDeadlineMultiple)}x`);
    expect(overtake.narration).toContain("31x");
  });

  it("walks from the first beat to the last and back", () => {
    let at: BeatPosition | null = { chapter: 0, beat: 0 };
    const seen: string[] = [];
    let last = at;
    while (at) {
      seen.push(beatAt(at).id);
      last = at;
      at = stepBeat(at, 1);
    }
    expect(seen).toEqual(beats.map((b) => b.id));
    let back = 0;
    for (let p: BeatPosition | null = last; p; p = stepBeat(p, -1)) back++;
    expect(back).toBe(beats.length);
  });

  it("reads chapter links and clamps the part", () => {
    expect(findBeat("scaling")).toEqual({ chapter: 1, beat: 0 });
    expect(findBeat("networks", 3)).toEqual({ chapter: 3, beat: 2 });
    expect(findBeat("networks", 99)).toEqual({ chapter: 3, beat: 3 });
    expect(findBeat("networks", Number.NaN)).toEqual({ chapter: 3, beat: 0 });
    expect(findBeat("nope")).toBeNull();
    expect(findBeat(null)).toBeNull();
  });

  it("opens a finding on the beat that shows the same city", () => {
    for (const f of FINDINGS_CATALOG) {
      const at = beatForFinding(f.id);
      if (at) expect(beatAt(at).runId, f.id).toBe(f.runId);
    }
    expect(beatAt(beatForFinding("overtake")!).day).toBe(twins.crossoverDay);
    expect(beatForFinding("parity-neon")).toBeNull();
    expect(beatForFinding(undefined)).toBeNull();
  });
});
