import { describe, expect, it } from "vitest";
// @ts-expect-error The Node exporter also runs without a TS loader.
import { gallery, projectDay } from "../scripts/river.mjs";
import { districtCsv, fieldGuide, readRiver, wealthShare } from "../src/river/model";

describe("portable observer projection", () => {
  const seat = { wealth: 30, workers: 4, auto: { awake: false, plan: "SECRET" } };
  const snapshot = { day: 1, score: -3, seats: { a: seat, b: seat }, buildings: {},
    messages: { secret: "SECRET" }, towers: [{ builtDay: 2 }] };
  const events = [
    { type: "resource_flow", day: 1, seat: "b", data: { counterpart: "a", item: "wood", cause: "take", qty: 5 } },
    { type: "resource_flow", day: 1, seat: "a", data: { counterpart: "b", item: "wood", cause: "take", qty: -5 } },
    { type: "resource_flow", day: 1, data: { from: "b", to: "a", good: "coin", cause: "give", qty: 7 } },
    { type: "policy_fired", day: 1, seat: "b", data: { name: "SECRET" } },
  ];
  const seats = ["a","b"];
  const pack = { format: "eridu.river/1", run: "x", rules: "abcd", seed: "3", seats };
  it("counts the outbound v11 leg once, preserves directed OpenEridu flows and drops text", () => {
    const d = projectDay(snapshot, events, seats);
    expect(d.trades).toEqual([{ from: 0, to: 1, good: "wood", qty: 5 }, { from: 1, to: 0, good: "coin", qty: 7 }]);
    expect(d.towers).toHaveLength(0);
    expect(JSON.stringify(d)).not.toContain("SECRET");
    expect(wealthShare(d, 1)).toBe(50);
    expect(fieldGuide(readRiver({ ...pack, days: [d] })).map(s => s.lens)).toEqual(["Trade", "Wake", "Wealth"]);
    expect(() => readRiver({ ...pack, days: [{ ...d, day: 2 }] })).toThrow();
    expect(() => readRiver({ ...pack, days: [{ ...d, trades: [{ ...d.trades[0], to: 2 }] }] })).toThrow();
  });
  it("keeps unavailable events distinct from a recorded quiet day", () => {
    const d = projectDay(snapshot, null, seats);
    expect(d.trades).toBeNull();
    expect(d.compute).toBeNull();
    expect(projectDay({ ...snapshot, compute_surplus: 0 }, [], seats).compute).toBe(0);
    expect(districtCsv(readRiver({ ...pack, days: [d] }))).toContain("1,1,-3,30,4,0,false,,,,0,0");
    expect(projectDay(snapshot, [], seats).trades).toEqual([]);
  });
  it("parses the release gallery and finds the first design reuse from standing towers", () => {
    const cities = new Map<string, string>(gallery("public/cities"));
    for (const json of cities.values()) readRiver(JSON.parse(json));
    const r = readRiver(JSON.parse(cities.get("openeridu-ziggurat-metro-01.json")!));
    expect(r.days.at(-1)?.score).toBe(870753);
    expect(fieldGuide(r).find(s => s.lens === "Designs")).toMatchObject({ day: 39, seat: 3 });
    expect(r.days[155]?.trades).toHaveLength(3);
  });
});
