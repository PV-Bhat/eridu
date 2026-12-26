import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs build script without type declarations
import { filterDayEvents, readLines } from "../scripts/day-events-filter.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eridu-day-events-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

function write(name: string, text: string): string {
  const p = path.join(dir, name);
  fs.writeFileSync(p, text, "utf8");
  return p;
}

describe("readLines", () => {
  it("matches text.split('\n') across chunk boundaries, multi-byte characters and a missing final newline", () => {
    const text = ["héllo wörld ✓", "", "x".repeat(37), "日本語のテキスト", "\r", "last line without newline"].join("\n");
    const p = write("lines.txt", text);
    for (const chunk of [1, 2, 3, 5, 7, 64, 1 << 20]) {
      expect([...readLines(p, chunk)]).toEqual(text.split("\n"));
    }
  });
  it("drops only the empty piece after a final newline", () => {
    const p = write("trailing.txt", "a\nb\n");
    expect([...readLines(p, 2)]).toEqual(["a", "b"]);
  });
});

describe("filterDayEvents", () => {
  it("keeps frame events, drops non-transfer flows, and dedupes produced building ids", () => {
    const lines = [
      { type: "resource_flow", data: { cause: "production", qty: 2, building: "b1" } },
      { type: "resource_flow", data: { cause: "production", qty: 1, building: "b1" } },
      { type: "resource_flow", data: { cause: "production", qty: 0, building: "b2" } },
      { type: "resource_flow", data: { cause: "upkeep", qty: 3, building: "b3" } },
      { type: "resource_flow", data: { cause: "trade", qty: 3, from: "A", to: "B" } },
      { type: "channel_delivery_checked", data: {} },
      { type: "policy_fired", data: { id: "p" } },
    ].map((e) => JSON.stringify(e));
    const p = write("day-001.jsonl", lines.join("\n") + "\n{\"type\":\"trunc");
    const evs = filterDayEvents(p);
    expect(evs.map((e: { type: string }) => e.type)).toEqual(["resource_flow", "policy_fired", "_eridu_produced_buildings"]);
    expect(evs[2].data.ids).toEqual(["b1"]);
  });
  it("returns [] for a missing day", () => {
    expect(filterDayEvents(path.join(dir, "nope.jsonl"))).toEqual([]);
  });
});
