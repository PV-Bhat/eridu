import { describe, expect, it } from "vitest";
import type { BenchRegistry } from "../bench/registry";
import { lookupOpeningPacket, resolveFastEntry } from "../fast-entry";
import { FLAGSHIP_FINDINGS } from "./research/findings-catalog";
import { MONUMENT_TIERS, monumentCount } from "./monument-tiers";
import {
  FAST_START_PACKS,
  eagerPackedIndex,
  generateImperialMonumentsShowcaseFrame,
  lazyPackedIndex,
  resolveAutoRunId,
  slicePackedBundle,
  type PackedRunBundleV1,
} from "./run-adapter";
import type { ResearchDayFrame, RunOption } from "./types";

// The project has no Node types, so this names the one call that the test makes.
const { getBuiltinModule } = (globalThis as unknown as { process: { getBuiltinModule: (id: string) => unknown } }).process;
const fs = getBuiltinModule("node:fs") as {
  readFileSync(file: string, encoding: "utf8"): string;
  existsSync(file: string): boolean;
};
const viewer = `${(import.meta as unknown as { dirname: string }).dirname}/../..`;
const registry = JSON.parse(fs.readFileSync(`${viewer}/public/corpus/bench-registry.json`, "utf8")) as BenchRegistry;

/** Every number inside a value, with the path to it. */
function numbers(value: unknown, at = "frame", out: [string, number][] = []): [string, number][] {
  if (typeof value === "number") out.push([at, value]);
  else if (Array.isArray(value)) value.forEach((v, i) => numbers(v, `${at}[${i}]`, out));
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) numbers(v, `${at}.${k}`, out);
  return out;
}

describe("the packs that open before the catalog", () => {
  it("are the packs of the registry", () => {
    for (const [runId, packPath] of Object.entries(FAST_START_PACKS)) {
      expect(registry.runs.find((r) => r.id === runId)?.packPath, runId).toBe(packPath);
    }
  });

  it("include the run that Explore opens by default", () => {
    const runs = Object.keys(FAST_START_PACKS).map((name) => ({ id: `runs/${name}/export`, name, kind: "real", days: 100 }) as RunOption);
    expect(FAST_START_PACKS).toHaveProperty(resolveAutoRunId(runs).replace(/^runs\/|\/export$/g, ""));
  });

  it("ship exact-day EntryPacketV1 files for all 7 featured Research findings", () => {
    expect(FLAGSHIP_FINDINGS).toHaveLength(7);
    for (const f of FLAGSHIP_FINDINGS) {
      const def = lookupOpeningPacket(f.runId, f.day);
      expect(def, `${f.id} (${f.runId} d${f.day})`).toBeTruthy();
      expect(fs.existsSync(`${viewer}/public${def!.packetUrl}`), def!.packetUrl).toBe(true);
    }
  });

  it("resolveFastEntry matches eligible direct worlds and excludes research/watch/non-baked days", () => {
    expect(resolveFastEntry("?run=astra63-castle-n20-01&day=100")).toMatchObject({
      sourceId: "runs/astra63-castle-n20-01/export",
      day: 100,
      packetUrl: "/runs/opening/astra63-castle-n20-01/day-100.json",
    });
    expect(resolveFastEntry("?run=astra63-castle-n20-01&day=50")).toBeNull();
    expect(resolveFastEntry("?mode=research")).toBeNull();
    expect(resolveFastEntry("?ep=1")).toBeNull();
    expect(resolveFastEntry("?game=live1")).toBeNull();
    expect(resolveFastEntry("?gallery=1")).toBeNull();
    expect(resolveFastEntry("?classic=1")).toBeNull();
  });
});

describe("a pack read one day at a time", () => {
  const frame = (day: number, score: number) => ({ day, score, sourceId: "runs/t/export", agents: [{ seat: "A", wealth: score }] }) as unknown as ResearchDayFrame;
  const bundle = {
    v: 1,
    manifest: { run_id: "t", days: 3, committed_days: 3 },
    summary: [{ day: 1 }, { day: 2 }, { day: 3 }],
    // Out of order on purpose: the page sorts by day.
    frames: [frame(2, 50), frame(1, 10), frame(3, 90)],
    messages: [
      { id: "b", day: 2 },
      { id: "a", day: 1 },
      { id: "c", day: 2 },
      { id: "d", day: 3 },
    ],
  } as unknown as PackedRunBundleV1;

  it("serves the same days and messages as the whole pack, and moves its bytes instead of copying them", () => {
    const { slices, transfer } = slicePackedBundle(bundle);
    expect(transfer).toHaveLength(slices.frames.length + slices.messages.length);
    expect(new Set(transfer).size).toBe(transfer.length);
    const lazy = lazyPackedIndex(slices);
    const eager = eagerPackedIndex(bundle);
    expect(lazy.days).toEqual([1, 2, 3]);
    expect(lazy.days).toEqual(eager.days);
    expect(lazy.lastScore).toBe(eager.lastScore);
    expect(lazy.manifest).toEqual(eager.manifest);
    for (let i = 0; i < lazy.days.length; i++) {
      expect(lazy.frameAt(i)).toEqual(eager.frameAt(i));
      // A day is parsed once, then served as the same object.
      expect(lazy.frameAt(i)).toBe(lazy.frameAt(i));
    }
    for (const day of [0, 1, 2, 3, 9]) expect(lazy.messagesThrough(day)).toEqual(eager.messagesThrough(day));
    expect(lazy.messagesThrough(2).map((m) => m.id)).toEqual(["a", "b", "c"]);
  });
});

describe("the showcase city of the home page", () => {
  const city = generateImperialMonumentsShowcaseFrame(100);

  it("raises every monument, the Hippodrome included, and its Citadel at the top level", () => {
    expect(monumentCount(city.score)).toBe(MONUMENT_TIERS.length);
    expect(MONUMENT_TIERS.map((t) => t.key)).toContain("wonderCircusMaximus");
    expect(city.score).toBeGreaterThanOrEqual(MONUMENT_TIERS.at(-1)!.threshold);
    expect(city.castle.level).toBe(city.cityTierLevel);
    expect(city.agents.length).toBeGreaterThan(0);
    expect(city.isSynthetic).toBe(false);
  });

  it("holds no number that is not finite", () => {
    const bad = numbers(city).filter(([, n]) => !Number.isFinite(n));
    expect(bad).toEqual([]);
  });
});
