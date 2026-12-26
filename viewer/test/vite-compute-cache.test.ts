import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  getOrBuildFilteredEventsCache,
  invalidateFilteredEventsCache,
  invalidateRunsCatalogMemo,
  listRuns,
} from "../vite.config";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  invalidateRunsCatalogMemo();
  invalidateFilteredEventsCache();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("vite compute cache wins", () => {
  it("memoizes unchanged runs per-file and invalidates immediately when manifest or machine_only changes", () => {
    const root = makeTempDir("eridu-list-runs-");
    const obsDir = path.join(root, "run-a", "export", "observer");
    fs.mkdirSync(obsDir, { recursive: true });
    const manPath = path.join(obsDir, "run_manifest.json");
    fs.writeFileSync(
      manPath,
      JSON.stringify({ status: "complete", committed_days: 100, days: 100, n: 5, score: 12345 }),
      "utf8",
    );

    const first = listRuns(root);
    expect(first).toHaveLength(1);
    expect(first[0]?.score).toBe(12345);

    // Second call hits per-run stat memo and returns identical entry reference
    const second = listRuns(root);
    expect(second).toHaveLength(1);
    expect(second[0]).toBe(first[0]);

    // Updating manifest (size + mtime change) invalidates that run immediately
    fs.writeFileSync(
      manPath,
      JSON.stringify({ status: "complete", committed_days: 100, days: 100, n: 5, score: 999999 }),
      "utf8",
    );
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(manPath, future, future);

    const third = listRuns(root);
    expect(third[0]?.score).toBe(999999);
    expect(third[0]).not.toBe(first[0]);
  });

  it("serves filtered events from in-memory LRU and zero-parse sidecar meta cache, invalidating on source change", async () => {
    const root = makeTempDir("eridu-ev-cache-");
    const evPath = path.join(root, "day-001.jsonl");
    const lines = [
      JSON.stringify({ type: "resource_flow", data: { cause: "production", building: "b1", qty: 4 } }),
      JSON.stringify({ type: "resource_flow", data: { cause: "production", building: "b1", qty: 2 } }),
      JSON.stringify({ type: "resource_flow", data: { cause: "consumption", building: "b1", qty: 1 } }),
      JSON.stringify({ type: "resource_flow", data: { cause: "trade", good: "bread", qty: 5 } }),
      JSON.stringify({ type: "channel_delivery_checked", data: {} }),
    ];
    fs.writeFileSync(evPath, lines.join("\n") + "\n", "utf8");

    const cold = await getOrBuildFilteredEventsCache(evPath);
    expect(cold.hit).toBe(false);
    const parsedCold = JSON.parse(cold.payload) as { events: Array<{ type: string; data?: { ids?: string[] } }> };
    expect(parsedCold.events).toHaveLength(2);
    expect(parsedCold.events[0]?.type).toBe("resource_flow");
    expect(parsedCold.events[1]?.type).toBe("_eridu_produced_buildings");
    expect(parsedCold.events[1]?.data?.ids).toEqual(["b1"]);

    // Memory LRU hit
    const memHit = await getOrBuildFilteredEventsCache(evPath);
    expect(memHit.hit).toBe(true);
    expect(memHit.payload).toBe(cold.payload);

    // Clear memory LRU -> sidecar .meta.json disk hit (zero JSON.parse of main cache payload)
    invalidateFilteredEventsCache();
    const diskHit = await getOrBuildFilteredEventsCache(evPath);
    expect(diskHit.hit).toBe(true);
    expect(diskHit.payload).toBe(cold.payload);

    // Modify source file -> clean cache miss & rebuild
    lines.push(JSON.stringify({ type: "post_published", data: { text: "hello" } }));
    fs.writeFileSync(evPath, lines.join("\n") + "\n", "utf8");
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(evPath, future, future);

    const refreshed = await getOrBuildFilteredEventsCache(evPath);
    expect(refreshed.hit).toBe(false);
    const parsedRefreshed = JSON.parse(refreshed.payload) as { events: unknown[] };
    expect(parsedRefreshed.events).toHaveLength(3);
  });
});
