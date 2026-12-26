/**
 * Every featured finding opens a recorded `.epack` replay, in Research and in Explore alike. Explore reads its catalog
 * from `/runs.json` plus `/runs/index.json`, so a run that only the index lists (the gov-* pilots) must still register its
 * pack before the first day loads, and never fall back to a missing `observer/run_manifest.json`.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { BenchRegistry } from "../bench/registry";
import { FLAGSHIP_FINDINGS } from "./research/findings-catalog";
import {
  PUBLIC_RUNS_INDEX_URL,
  hasPackedRun,
  listAvailableRuns,
  loadResearchDay,
  mergePublicRunsIndex,
  resetRunListCache,
  type RawRunEntry,
} from "./run-adapter";

// The project has no Node types, so this names the few calls that the test makes.
const { getBuiltinModule } = (globalThis as unknown as { process: { getBuiltinModule: (id: string) => unknown } }).process;
const fs = getBuiltinModule("node:fs") as {
  readFileSync(file: string, encoding: "utf8"): string;
  existsSync(file: string): boolean;
};
const viewer = `${(import.meta as unknown as { dirname: string }).dirname}/../..`;
const read = (file: string) => fs.readFileSync(`${viewer}/${file}`, "utf8");

const registry = JSON.parse(read("public/corpus/bench-registry.json")) as BenchRegistry;
const indexText = read("public/runs/index.json");
const index = JSON.parse(indexText) as RawRunEntry[];
const FEATURED = ["parity", "capability", "promise-gap", "boundaries", "secret-order", "imports", "institutionalization"];
const featuredRuns = FLAGSHIP_FINDINGS.map((f) => ({ finding: f.id, runId: f.runId, day: f.day }));
const runOf = (id: string) => registry.runs.find((r) => r.id === id)!;
const sourceOf = (id: string) => `runs/${id}/export`;

/** What the frozen pack source (`runs.json` beside `packs/`) lists for a frozen run. */
const frozenRow = (id: string): RawRunEntry => ({
  base: sourceOf(id),
  pack: `packs/${id}.epack`,
  name: id,
  status: "complete",
  committed_days: 100,
  days: 100,
});

const origFetch = globalThis.fetch;
function stubFetch(runsJson: { status: number; rows?: RawRunEntry[] }, seen: string[] = []): void {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    seen.push(url);
    if (url.includes(PUBLIC_RUNS_INDEX_URL)) return new Response(indexText, { status: 200 });
    if (/\/runs\.json(?:\?|$)/.test(url)) {
      return new Response(JSON.stringify(runsJson.rows ?? []), { status: runsJson.status });
    }
    return new Response("Not Found", { status: 404 });
  }) as typeof fetch;
}

afterEach(() => {
  resetRunListCache();
  globalThis.fetch = origFetch;
});

describe("featured findings replay from a real pack", () => {
  it("covers all seven featured findings", () => {
    expect(featuredRuns.map((f) => f.finding)).toEqual(FEATURED);
  });

  it("names a published pack for every featured run", () => {
    for (const { finding, runId } of featuredRuns) {
      const run = runOf(runId);
      expect(run, finding).toBeTruthy();
      if (run.frozen) {
        // The 199 frozen runs are staged into dist/packs with runs.json by scripts/stage-deploy-packs.mjs.
        expect(run.packPath, finding).toBe(`/packs/${runId}.epack`);
        continue;
      }
      expect(run.packPath, finding).toBe(`/runs/packs/${runId}.epack`);
      expect(fs.existsSync(`${viewer}/public${run.packPath}`), `${finding}: ${run.packPath}`).toBe(true);
      const row = index.find((r) => r.name === runId);
      expect(row, `${finding}: ${runId} in public/runs/index.json`).toMatchObject({
        base: sourceOf(runId),
        pack: run.packPath.slice(1),
      });
    }
    // The two pilots that once failed in Explore are among them.
    expect(featuredRuns.filter((f) => !runOf(f.runId).frozen).map((f) => f.runId)).toEqual(
      expect.arrayContaining(["gov-opus56-c2-s1", "gov-sonnet56-c3-s1"]),
    );
  });

  it("registers every featured pack in the Explore catalog, even when runs.json lacks the index runs", async () => {
    const frozen = featuredRuns.filter((f) => runOf(f.runId).frozen).map((f) => frozenRow(f.runId));
    stubFetch({ status: 200, rows: frozen });
    const runs = await listAvailableRuns();
    for (const { finding, runId } of featuredRuns) {
      expect(hasPackedRun(sourceOf(runId)), finding).toBe(true);
      expect(runs.find((r) => r.name === runId)?.packUrl, finding).toBeTruthy();
    }
    // Every index run is listed once.
    for (const row of index) expect(runs.filter((r) => r.name === row.name), row.name).toHaveLength(1);
  });

  it("registers the index packs on static hosting without runs.json", async () => {
    stubFetch({ status: 404 });
    await listAvailableRuns();
    for (const row of index) expect(hasPackedRun(row.base), row.name).toBe(true);
  });

  it("opens a deep link to a pilot from its pack, never from observer files", async () => {
    for (const runId of ["gov-opus56-c2-s1", "gov-sonnet56-c3-s1"]) {
      resetRunListCache();
      const seen: string[] = [];
      // No catalog was asked for yet, as when /explore?run=<id>&day=<d> loads its first day.
      stubFetch({ status: 200, rows: [] }, seen);
      expect(hasPackedRun(sourceOf(runId))).toBe(false);
      const day = featuredRuns.find((f) => f.runId === runId)!.day;
      // The stub has no pack bytes, so the load fails, but on the pack and not on a run manifest.
      await expect(loadResearchDay(sourceOf(runId), day, undefined, false)).rejects.toThrow(`runs/packs/${runId}.epack`);
      expect(hasPackedRun(sourceOf(runId))).toBe(true);
      expect(seen.some((u) => u.includes("run_manifest.json")), runId).toBe(false);
    }
  });

  it("keeps the runs.json row and adds the missing pack from the index", () => {
    const local: RawRunEntry = { base: "runs/x/export", name: "x" };
    const packed: RawRunEntry = { base: "runs/y/export", name: "y", pack: "packs/y.epack" };
    const extra: RawRunEntry[] = [
      { base: "runs/x/export", name: "x", pack: "runs/packs/x.epack" },
      { base: "runs/y/export", name: "y", pack: "runs/packs/y.epack" },
      { base: "runs/z/export", name: "z", pack: "runs/packs/z.epack" },
    ];
    expect(mergePublicRunsIndex([local, packed], extra)).toEqual([
      { ...local, pack: "runs/packs/x.epack" },
      packed,
      extra[2],
    ]);
  });
});
