import { describe, expect, it } from "vitest";
import { daylight } from "../src/city/daylight";
import { dayFlows, particleAt, particleCount } from "../src/city/flows";
import { buildingStates, cityFrame } from "../src/city/frame";
import { emptyLayout, extendLayout, layoutThrough } from "../src/city/layout";
import type { ObserverEvent } from "../src/events.gen";
import { Run } from "../src/load";
import type { Snapshot } from "../src/types";

const files = import.meta.glob("../fixtures/bot-run/observer/**/*", { query: "?raw", import: "default", eager: true }) as
  Record<string, string>;
const open = () => new Run(async (p) => files[`../fixtures/bot-run/${p}`] ?? null).open();

async function fixtureDay(day: number) {
  const run = await open();
  const snaps: Snapshot[] = [];
  for (let d = 0; d <= day; d++) snaps.push(await run.snapshot(d));
  const layout = layoutThrough(run.manifest.seats, snaps.map((s) => s.buildings));
  const events = day ? await run.dayEvents(day) : [];
  return { run, snapshot: snaps[day]!, layout, events, phases: run.manifest.phases };
}

const flow = (seat: string, phase: string, data: Record<string, unknown>): ObserverEvent =>
  ({ day: 1, phase, type: "resource_flow", seat, provenance: "engine", data }) as unknown as ObserverEvent;

describe("the city frame", () => {
  it("draws every building of the fixture's snapshot, and labels each district with exported totals", async () => {
    const { run, snapshot, layout, events, phases } = await fixtureDay(6);
    const f = cityFrame({ layout, snapshot, events, phases, phase: phases.length - 1 });
    expect(f.counts.buildings).toBe(Object.keys(snapshot.buildings).length);
    expect(f.buildingTop.size).toBe(f.counts.buildings);
    expect(f.warnings).toEqual([]);
    for (const seat of run.manifest.seats) {
      const label = f.labels.find((l) => l.key === `district:${seat}`)!;
      expect(label.detail).toContain(`${snapshot.seats[seat]!.workers} workers`);
      expect(label.detail).toContain(`money ${snapshot.phases!.close![seat]!.money}`);
    }
    expect(f.pips.length).toBe(Object.values(snapshot.buildings).reduce((n, b) => n + (b.type === "house" ? 0 : b.staffed), 0));
  });

  it("follows the day's events: a building placed today is absent, then under construction, then standing", async () => {
    const { snapshot, layout, events, phases } = await fixtureDay(1);
    const placed = events.filter((e) => e.type === "building_placed");
    expect(placed.length).toBeGreaterThan(0);
    const id = (placed[0]!.data as { building: string }).building;
    const at = (name: string) => buildingStates(snapshot, events, phases, phases.indexOf(name)).get(id)!.state;
    expect(at("open")).toBe("hidden");
    expect(at("actions")).toBe("constructing");
    expect(at("production")).toBe("constructing");
    expect(at("close")).toBe("standing");
    const mid = cityFrame({ layout, snapshot, events, phases, phase: phases.indexOf("production") });
    expect(mid.counts.constructing).toBe(placed.length);
    expect(mid.instances.some((i) => i.ghost)).toBe(true);
    const upgrading = events.filter((e) => e.type === "building_state_changed" && e.data.state === "upgrading");
    expect(mid.scaffolds).toHaveLength(placed.length + upgrading.length);
    expect(cityFrame({ layout, snapshot, events, phases, phase: 0 }).counts.hidden).toBe(placed.length);
  });

  it("shows a pending build or upgrade from the snapshot alone, and warns about what it cannot draw", () => {
    const snapshot = { day: 0, seats: {}, orders: {}, messages: {}, wealth: 0, score: 0, buildings: {
      b1: { id: "b1", owner: "A", type: "house", level: 0, pending: "build", active: null, staffed: 0, book_value: 0 },
      b2: { id: "b2", owner: "A", type: "kiln", level: 2, pending: "upgrade", active: null, staffed: 1, book_value: 0 },
      b3: { id: "b3", owner: "A", type: "observatory", level: 1, pending: null, active: null, staffed: 1, book_value: 0 },
      b4: { id: "b4", owner: "Z", type: "farm", level: 1, pending: null, active: null, staffed: 1, book_value: 0 },
    } } as unknown as Snapshot;
    const layout = extendLayout(emptyLayout(["A", "B", "C"]), Object.values(snapshot.buildings));
    const f = cityFrame({ layout, snapshot, events: [], phases: ["open", "close"], phase: 0 });
    expect(f.counts).toEqual({ buildings: 3, constructing: 1, hidden: 0 });
    expect(f.scaffolds).toHaveLength(2);
    expect(f.warnings.join(" ")).toMatch(/observatory/);
    expect(f.warnings.join(" ")).toMatch(/1 buildings have no plot/);
    expect(f.labels.find((l) => l.key === "district:A")!.detail).toContain("no seat data");
  });
});

describe("the flow particles", () => {
  it("animates the fixture's production, processing and consumption, and counts the rest", async () => {
    const { snapshot, layout, events, phases } = await fixtureDay(2);
    const frame = cityFrame({ layout, snapshot, events, phases, phase: phases.length - 1 });
    const f = dayFlows(events, phases, frame);
    const causes: Record<string, number> = {};
    for (const e of events) if (e.type === "resource_flow") causes[e.data.cause] = (causes[e.data.cause] ?? 0) + 1;
    const { production, processing, consumption, ...rest } = causes;
    expect(f.drawn).toEqual({ production, processing, consumption });
    expect(production).toBeGreaterThan(0);
    expect(f.notAnimated).toEqual(rest);
    expect(f.unplaced).toBe(0);
    expect(f.ranges).toHaveLength(phases.length);
    f.ranges.forEach(([a, b], phase) => expect(f.particles.slice(a, b).every((p) => p.phase === phase)).toBe(true));
    expect(f.particles.every((p) => p.start >= 0 && p.start + p.span <= 1)).toBe(true);
  });

  it("draws a transfer once, from the giver to the receiver, and commission flows through the plaza", () => {
    const snapshot = { day: 1, seats: {}, buildings: {}, messages: {}, wealth: 0, score: 0, orders: {
      o1: { id: "o1", opened: 0, deadline: 3, basket: { bread: 2 }, delivered: {}, escrow: {}, status: "open" } } } as unknown as Snapshot;
    const phases = ["open", "actions", "close"];
    const frame = cityFrame({ layout: emptyLayout(["A", "B", "C"]), snapshot, events: [], phases, phase: 2 });
    const events = [
      flow("A", "actions", { item: "bread", qty: -3, cause: "give", counterpart: "B" }),
      flow("B", "actions", { item: "bread", qty: 3, cause: "give", counterpart: "A" }),
      flow("C", "actions", { item: "cloth", qty: 1, cause: "take", counterpart: "A" }),
      flow("A", "actions", { item: "cloth", qty: -1, cause: "take", counterpart: "C" }),
      flow("B", "actions", { item: "bread", qty: -2, cause: "escrow_in", order: "o1" }),
      flow("B", "close", { item: "coin", qty: 40, cause: "payout", order: "o1" }),
      flow("B", "close", { item: "bread", qty: -2, cause: "settled_escrow", order: "o1" }),
      flow("A", "actions", { item: "grain", qty: 4, cause: "production", building: "b99" }),
      flow("Q", "actions", { item: "bread", qty: -1, cause: "give", counterpart: "B" }),
    ];
    const f = dayFlows(events, phases, frame);
    expect(f.drawn).toEqual({ transfer: 2, escrow_in: 1, payout: 1 });
    expect(f.notAnimated).toEqual({ settled_escrow: 1 });
    expect(f.unplaced).toBe(2);
    const give = f.particles.find((p) => p.kind === "transfer" && p.item === "bread")!;
    expect(give.from).toEqual(frame.district.get("A"));
    expect(give.to).toEqual(frame.district.get("B"));
    const take = f.particles.find((p) => p.kind === "transfer" && p.item === "cloth")!;
    expect([take.from, take.to]).toEqual([frame.district.get("A"), frame.district.get("C")]);
    expect(f.particles.find((p) => p.kind === "escrow_in")!.to).toEqual(frame.order.get("o1"));
    expect(f.particles.find((p) => p.kind === "payout")!.from).toEqual(frame.order.get("o1"));
    expect(f.particles.filter((p) => p.kind === "payout")).toHaveLength(particleCount(40));
  });

  it("moves a particle from its start to its end as a function of the clock alone", () => {
    const p = { phase: 0, kind: "transfer" as const, item: "bread", from: [0, 1, 0] as const, to: [10, 1, 4] as const, lift: 3,
      start: 0.2, span: 0.4 };
    const at = { x: 0, y: 0, z: 0 };
    expect(particleAt(p, 0.1, at)).toBe(0);
    expect(particleAt(p, 0.7, at)).toBe(0);
    expect(particleAt(p, 0.4, at)).toBe(1);
    expect(at.x).toBeCloseTo(5);
    expect(at.y).toBeCloseTo(4);
    expect(at.z).toBeCloseTo(2);
    particleAt(p, 0.21, at);
    expect(at.x).toBeLessThan(0.1);
  });
});

describe("day-phase lighting", () => {
  it("runs from a bright day to a dark night, with the sun above the horizon", () => {
    const lum = (c: number) => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
    const noon = daylight(3.5, 7), night = daylight(7, 7);
    expect(lum(noon.sky)).toBeGreaterThan(lum(night.sky) * 2);
    expect(noon.sunPower).toBeGreaterThan(night.sunPower);
    for (let t = 0; t <= 7; t += 0.25) expect(daylight(t, 7).dir[1]).toBeGreaterThan(0);
    expect(daylight(2, 0).sky).toBe(daylight(0, 7).sky);
  });
});
