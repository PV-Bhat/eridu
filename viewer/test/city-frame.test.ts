import { describe, expect, it } from "vitest";
import { cartCargoForGood, CRAFTED_MODELS, registerCraftedModels, type CraftedPart } from "../src/city/craft";
import { castsShadow, HEX_PICK_TIER } from "../src/city/scene";
import { daylight } from "../src/city/daylight";
import { appliedAt, CART_SPEED, dayFlows, endClock, extractCitySignals, particleAt, particleSize, phaseClock, ribbonWidth, SETTLE, showsIcon, tripSpan } from "../src/city/flows";
import { billShare, BLOCK_MAX_HEIGHT, blockHeight, cityAnchors, cityFrame, hexesNow, MAX_MAP_BUBBLES, monumentSlot, monumentsNow, seatRoof, shipTracks, staticFrame } from "../src/city/frame";
import { buildingLook, CIVIC, DECOR, DRESSING_MODELS, LANDMARK_LOOKS, MODELS, MONUMENT_LOOKS, ROOFS, roofOf } from "../src/city/looks";
import { GOOD_COLOR } from "../src/icons";
import { addTrades, coastTile, copyTrades, harbour, joinTile, landscape, marketHex, monumentHexes, pathTiles, roadNetwork, route, seaDirection, seedOf,
  shipyardHex } from "../src/city/land";
import { DIRS, emptyLayout, extendLayout, groundTiles, hexDistance, hexPosition, homeCell, layoutThrough, postPosition, roomOf, signalTowerHex, yardPosition } from "../src/city/layout";
import { bubblesAt, saidOn, toWhom } from "../src/city/speech";
import type { RunData } from "../src/story";
import { conversationOf } from "../src/talk";
import { monumentEffect } from "../src/city/cards";
import { dayState, visitsIn } from "../src/city/state";
import type { ObserverEvent } from "../src/events.gen";
import { Run } from "../src/load";
import type { Snapshot } from "../src/types";

const files = import.meta.glob("../fixtures/{bot-run,proto-run}/observer/**/*", { query: "?raw", import: "default", eager: true }) as
  Record<string, string>;
const open = (name: string) => new Run(async (p) => files[`../fixtures/${name}/${p}`] ?? null).open();

/** One day of a fixture, with what the City view loads for it. */
async function fixtureDay(name: string, day: number) {
  const run = await open(name);
  const snaps: Snapshot[] = [];
  for (let d = 0; d <= day; d++) snaps.push(await run.snapshot(d));
  const layout = layoutThrough(run.manifest.seats, snaps.map((s) => s.buildings));
  const phases = run.manifest.phases;
  const input = { day, prev: snaps[day - 1] ?? null, snapshot: snaps[day]!, events: day ? await run.dayEvents(day) : [],
    eventsBefore: day > 1 ? await run.dayEvents(day - 1) : undefined, phases };
  const state = (applied: number) => dayState({ ...input, applied });
  const anchors = cityAnchors(layout, state(0), state(phases.length));
  const frame = (applied: number) => cityFrame({ layout, anchors, state: state(applied) });
  return { run, ...input, layout, state, anchors, frame, after: (phase: string) => phases.indexOf(phase) + 1 };
}

const event = (type: string, phase: string, seat: string | null, data: Record<string, unknown>): ObserverEvent =>
  ({ day: 1, phase, type, seat, provenance: "engine", data }) as unknown as ObserverEvent;
const flow = (seat: string, phase: string, data: Record<string, unknown>) => event("resource_flow", phase, seat, data);
const building = (id: string, type: string, more: Record<string, unknown> = {}) =>
  ({ id, owner: "A", type, level: 1, pending: null, active: type === "house" ? 1 : null, staffed: 0, book_value: 0, ...more });
const snap = (more: Record<string, unknown>) => ({ day: 0, seats: {}, buildings: {}, orders: {}, messages: {}, wealth: 0, score: 0, ...more }) as unknown as Snapshot;
const PHASES = ["open", "actions", "production", "close"];
const PHASES_7 = ["open", "signals", "actions", "policies", "production", "consumption", "close"];

describe("the city's state inside a day", () => {
  it("ends every day of the fixtures at that day's snapshot", async () => {
    for (const [name, days] of [["bot-run", 6], ["proto-run", 20]] as const) {
      for (let day = 1; day <= days; day++) {
        const d = await fixtureDay(name, day);
        const end = d.state(d.phases.length);
        expect([...end.buildings.keys()].sort()).toEqual(Object.keys(d.snapshot.buildings).sort());
        for (const b of Object.values(d.snapshot.buildings)) {
          expect(end.buildings.get(b.id), `${name} day ${day} ${b.id}`).toMatchObject({ owner: b.owner, type: b.type, level: b.level,
            pending: b.pending, staffed: b.staffed });
          if (b.type === "house" && !b.pending) expect(end.buildings.get(b.id)!.active).toBe(b.active);
        }
        const closed = new Set(d.events.flatMap((e) => (e.type === "commission_closed" ? [e.data.order] : [])));
        const want = Object.values(d.snapshot.orders).filter((o) => o.status === "open" || closed.has(o.id));
        expect(Object.fromEntries(end.orders.map((o) => [o.id, [o.status, o.deadline, o.delivered]])))
          .toEqual(Object.fromEntries(want.map((o) => [o.id, [o.status, o.deadline, o.delivered]])));
      }
    }
  });

  it("keeps an order that expires in close open until close", async () => {
    const d = await fixtureDay("proto-run", 12);
    const expired = d.events.flatMap((e) => (e.type === "commission_closed" && e.data.status === "expired" ? [e.data.order] : []));
    expect(expired.length).toBeGreaterThan(0);
    const status = (applied: number) => d.state(applied).orders.find((o) => o.id === expired[0])!.status;
    expect(status(0)).toBe("open");
    expect(status(d.after("close") - 1)).toBe("open");
    expect(status(d.after("close"))).toBe("expired");
    const tint = (applied: number) => d.frame(applied).labels.find((l) => l.key === `order:${expired[0]}`)!.color;
    expect(tint(0)).toBe(0xffd66b);
    expect(tint(d.phases.length)).toBe(0x8d8d8d);
    // An order opened in close is not on the plaza before close.
    const opened = d.events.flatMap((e) => (e.type === "commission_opened" ? [e.data.order] : []));
    expect(d.frame(0).labels.some((l) => l.key === `order:${opened[0]}`)).toBe(false);
    expect(d.frame(d.phases.length).labels.some((l) => l.key === `order:${opened[0]}`)).toBe(true);
  });

  it("follows the day's events: a building placed today is absent, then under construction, then standing", async () => {
    const d = await fixtureDay("bot-run", 1);
    const placed = d.events.filter((e) => e.type === "building_placed");
    expect(placed.length).toBeGreaterThan(0);
    const id = (placed[0]!.data as { building: string }).building;
    expect(d.state(d.after("actions") - 1).buildings.has(id)).toBe(false);
    expect(d.state(d.after("actions")).buildings.get(id)!.pending).toBe("build");
    expect(d.state(d.phases.length).buildings.get(id)!.pending).toBe(null);
    const upgrading = d.events.filter((e) => e.type === "building_state_changed" && e.data.state === "upgrading");
    const mid = d.frame(d.after("production"));
    expect(mid.counts.constructing).toBe(placed.length);
    expect(mid.instances.filter((i) => i.model.startsWith("building_stage_"))).toHaveLength(placed.length); // building sites
    expect(mid.scaffolds).toHaveLength(placed.length + upgrading.length);
    expect(d.frame(0).counts.buildings).toBe(d.frame(d.phases.length).counts.buildings - placed.length);
    expect(d.anchors.building.has(id)).toBe(true);
  });

  it("keeps a building demolished in actions until actions, and shows a staffed workshop with no output as starved", () => {
    const prev = snap({ seats: { A: { coin: 50, debt: 20, stock: { grain: 3 }, workers: 4 } }, buildings: {
      b1: building("b1", "house"), b2: building("b2", "bakery", { staffed: 2 }), b3: building("b3", "farm", { staffed: 2 }) } });
    const snapshot = snap({ day: 1, seats: { A: { coin: 9, debt: 0, stock: { grain: 1 }, workers: 6 } }, buildings: {
      b2: building("b2", "bakery", { staffed: 3 }), b3: building("b3", "farm", { staffed: 3 }) } });
    const events = [
      event("population_changed", "open", "A", { workers: 6 }),
      event("building_state_changed", "actions", "A", { building: "b1", state: "demolished", book_value: 0 }),
      event("staffing", "production", "A", { workers: 6, idle: 0, buildings: { b2: 3, b3: 3 } }),
      flow("A", "production", { item: "grain", qty: 6, cause: "production", building: "b3" }),
    ];
    const before = [flow("A", "production", { item: "grain", qty: 4, cause: "production", building: "b3" }),
      flow("A", "production", { item: "bread", qty: 4, cause: "production", building: "b2" })];
    const layout = extendLayout(emptyLayout(["A"]), Object.values(prev.buildings));
    const state = (applied: number) => dayState({ day: 1, prev, snapshot, events, eventsBefore: before, phases: PHASES, applied });
    expect(state(0).buildings.has("b1")).toBe(true);
    expect(state(1).buildings.has("b1")).toBe(true);
    expect(state(2).buildings.has("b1")).toBe(false);
    const anchors = cityAnchors(layout, state(0), state(4));
    expect(anchors.building.has("b1")).toBe(true);
    expect(cityFrame({ layout, anchors, state: state(1) }).counts.buildings).toBe(3);
    expect(cityFrame({ layout, anchors, state: state(2) }).counts.buildings).toBe(2);
    // The bakery made bread yesterday and nothing today: it is starved from today's production on.
    expect(state(2).buildings.get("b2")).toMatchObject({ staffed: 2, starved: false });
    expect(state(3).buildings.get("b2")).toMatchObject({ staffed: 3, starved: true });
    expect(state(3).buildings.get("b3")!.starved).toBe(false);
    const f = cityFrame({ layout, anchors, state: state(3) });
    expect(f.counts).toMatchObject({ starved: 1, idle: 0 });
    expect(f.labels.find((l) => l.key === "district:A")!.detail).toContain("1 idle or starved");
    // Without phase states the totals are coin minus debt: the previous close first, then this day's close.
    expect(state(0).seats.A).toEqual({ workers: 4, money: 30, stock: 3 });
    expect(state(1).seats.A).toEqual({ workers: 6, money: 9, stock: 1 });
  });

  it("shows the district totals a phase starts from: the totals after the phase before it", async () => {
    const d = await fixtureDay("proto-run", 9);
    const seat = d.run.manifest.seats[0]!;
    const before = d.prev!.seats[seat]!;
    expect(d.state(0).seats[seat]!.money).toBe(before.coin - before.debt);
    d.phases.forEach((phase, i) => expect(d.state(i + 1).seats[seat]!.money).toBe(d.snapshot.phases![phase]![seat]!.money));
    expect(d.frame(d.phases.length).labels.find((l) => l.key === `district:${seat}`)!.detail)
      .toContain(`money ${d.snapshot.phases!.close![seat]!.money}`);
  });

  it("draws every building of the closing snapshot, with its workers", async () => {
    const d = await fixtureDay("bot-run", 6);
    const f = d.frame(d.phases.length);
    expect(f.counts.buildings).toBe(Object.keys(d.snapshot.buildings).length);
    expect(f.warnings).toEqual([]);
    for (const seat of d.run.manifest.seats) {
      expect(f.labels.find((l) => l.key === `district:${seat}`)!.detail).toContain(`${d.snapshot.seats[seat]!.workers} workers`);
    }
    expect(f.pips.length).toBe(Object.values(d.snapshot.buildings).reduce((n, b) => n + (b.type === "house" ? 0 : b.staffed), 0));
    expect(f.blocks).toHaveLength(d.layout.cells.length - 1);
    expect(f.blocks.every((b) => b.height > 0)).toBe(true);
  });

  it("shows a pending build or upgrade from the snapshot alone, and warns about what it cannot draw", () => {
    const snapshot = snap({ buildings: {
      b1: building("b1", "house", { level: 0, pending: "build" }), b2: building("b2", "kiln", { level: 2, pending: "upgrade", staffed: 1 }),
      b3: building("b3", "observatory", { staffed: 1 }), b4: building("b4", "farm", { owner: "Z", staffed: 1 }) } });
    const layout = extendLayout(emptyLayout(["A", "B", "C"]), Object.values(snapshot.buildings));
    const state = dayState({ day: 0, prev: null, snapshot, events: [], phases: ["open", "close"], applied: 0 });
    const f = cityFrame({ layout, anchors: cityAnchors(layout, state, state), state });
    expect(f.counts).toMatchObject({ buildings: 3, constructing: 1 });
    expect(f.scaffolds).toHaveLength(2);
    expect(f.warnings.join(" ")).toMatch(/observatory/);
    expect(f.warnings.join(" ")).toMatch(/1 buildings have no hex/);
    expect(f.labels.find((l) => l.key === "district:A")!.detail).toContain("no seat data");
  });

  it("gives up to 34 commissions their own place on the plaza", () => {
    const orders = Object.fromEntries(Array.from({ length: 34 }, (_, i) => [`o${i + 1}`,
      { id: `o${i + 1}`, opened: 0, deadline: 3, basket: { bread: 2 }, delivered: {}, escrow: {}, status: "open" }]));
    const layout = emptyLayout(["A", "B"]);
    const state = dayState({ day: 0, prev: null, snapshot: snap({ orders }), events: [], phases: PHASES, applied: 0 });
    const spots = [...cityAnchors(layout, state, state).order.values()];
    expect(spots).toHaveLength(34);
    for (const [i, a] of spots.entries()) {
      expect(Math.hypot(a[0] - layout.cells[0]!.x, a[2] - layout.cells[0]!.z)).toBeLessThan(4); // on the plaza
      for (const b of spots.slice(i + 1)) expect(Math.hypot(a[0] - b[0], a[2] - b[2])).toBeGreaterThan(0.55);
    }
    expect(cityFrame({ layout, anchors: cityAnchors(layout, state, state), state }).labels.filter((l) => l.kind === "order")).toHaveLength(34);
  });

  it("keeps the land out of the frame that changes with the phase, and draws the castle at its level there", async () => {
    const d = await fixtureDay("bot-run", 2);
    const fixed = staticFrame(d.layout);
    expect(fixed.filter((i) => i.model === "hex_grass").length).toBeGreaterThan(19 * d.layout.cells.length);
    expect(fixed.filter((i) => i.model === "building_castle_red")).toHaveLength(0);
    expect(d.frame(0).instances.some((i) => i.model === "hex_grass")).toBe(false);
    expect(d.frame(0).instances.filter((i) => i.model === "building_castle_red")).toHaveLength(1);
  });

  it("shows a building's job by its model, and its level by a bigger model or one more prop", () => {
    const types = ["house", "farm", "flax field", "woodlot", "clay pit", "bakery", "weavery", "kiln", "joinery"];
    const frameAt = (level: number) => {
      const snapshot = snap({ buildings: Object.fromEntries(types.map((t, i) => [`b${i + 1}`, building(`b${i + 1}`, t, { level, staffed: 1 })])) });
      const layout = extendLayout(emptyLayout(["A"]), Object.values(snapshot.buildings));
      const state = dayState({ day: 0, prev: null, snapshot, events: [], phases: PHASES, applied: 0 });
      const f = cityFrame({ layout, anchors: cityAnchors(layout, state, state), state, plain: true });
      return types.map((_, i) => {
        const plot = hexesNow(layout, state.buildings.values()).of.get(`b${i + 1}`)!.plot;
        return f.instances.filter((p) => Math.hypot(p.x - plot.x, p.z - plot.z) < 1);
      });
    };
    const [one, two, three] = [frameAt(1), frameAt(2), frameAt(3)];
    const plain = (model: string) => model.replace(/_(red|blue|yellow|green)$/, ""); // without the seat's roof colour
    const main = one.map((pieces) => plain(pieces[0]!.model));
    expect(main.slice(1)).toEqual(["building_grain", "building_grain", "building_lumbermill", "building_mine",
      "building_windmill", "building_watermill", "building_blacksmith", "building_workshop"]);
    expect(one[1]![0]!.gain).toBeUndefined(); // grain is gold
    expect(one[2]![0]!.gain).toBeDefined(); // flax is the same field, pulled to blue-green
    types.slice(1).forEach((_, k) => {
      const i = k + 1, size = (pieces: typeof one[number]) => pieces.length + pieces[0]!.scale;
      expect(size(two[i]!)).toBeGreaterThan(size(one[i]!));
      expect(size(three[i]!)).toBeGreaterThan(size(two[i]!));
    });
  });
});

describe("traders", () => {
  it("stands a trader at the gate while a visit is announced or open, and animates the sales of proto-run day 9", async () => {
    const d = await fixtureDay("proto-run", 9);
    const sales = d.events.flatMap((e) => (e.type === "resource_flow" && e.data.cause === "sale" ? [e.data] : []));
    expect(sales.length).toBeGreaterThan(0);
    // Announced on an earlier day: there before it opens, translucent. Open after today's open phase.
    expect(d.state(0).visits.map((v) => [v.visit.id, v.open])).toEqual([["t2", false], ["t3", false]]);
    expect(d.state(d.after("open")).visits.map((v) => [v.visit.id, v.open])).toEqual([["t2", true], ["t3", false]]);
    // t2 sails in to the pier in the open phase of the day it opens; t3 waits out at sea, see-through.
    const visits = [...d.state(0).visits, ...d.state(d.phases.length).visits].map((v) => v.visit);
    const ships = shipTracks(d.anchors, [...new Map(visits.map((v) => [v.id, v])).values()], 9, d.phases.length);
    expect(ships.map((t) => [t.id, t.ghost, t.from, t.to])).toEqual([["t2", false, 0, 1], ["t3", true, 0, 0]]);
    expect(ships[0]!.points.at(-1)).toEqual([d.anchors.stall.get("t2")![0], d.anchors.stall.get("t2")![2]]);
    // While it is docked, its market stands on the shore: a tent, a cart and the goods it buys.
    expect(d.frame(0).instances.some((i) => i.model === "building_tent_blue")).toBe(false);
    const open = d.frame(d.after("actions"));
    expect(open.instances.some((i) => i.model === "cart_merchant" && i.x === d.anchors.market.cart[0])).toBe(true);
    expect(open.instances.some((i) => i.model === "building_tent_blue")).toBe(true);
    expect(open.badges.some((b) => b.item === "bread" && b.x !== undefined)).toBe(true);
    expect(d.frame(d.after("actions")).labels.find((l) => l.key === "trader:t2")!.detail).toMatch(/buys bread at 7/);

    const flows = dayFlows(d.events, d.phases, d.anchors, d.run.manifest.reference_prices);
    expect(flows.drawn.sale).toBe(sales.length);
    expect(flows.notAnimated.sale).toBeUndefined();
    const stall = d.anchors.stall.get("t2")!;
    const sale = flows.particles.filter((p) => p.kind === "sale");
    const goods = sale.filter((p) => p.item !== "coin"), coin = sale.filter((p) => p.item === "coin");
    expect(goods.every((p) => p.to === stall && [...d.anchors.district.values()].includes(p.from))).toBe(true);
    expect(coin.every((p) => p.from === stall && [...d.anchors.district.values()].includes(p.to))).toBe(true);
    expect(goods.length).toBe(coin.length);
    expect(coin.reduce((n, p) => n + p.qty, 0)).toBe(sales.reduce((n, e) => n + (e.item === "coin" ? e.qty : 0), 0));
    // Day 10 has no event for t2 or t3 and announces t4. t2 closes on day 11: it is gone after that day's close.
    expect((await fixtureDay("proto-run", 10)).state(3).visits.map((v) => [v.visit.id, v.open]))
      .toEqual([["t2", true], ["t3", false], ["t4", false]]);
    const last = await fixtureDay("proto-run", 11);
    expect(last.state(last.phases.length - 1).visits.some((v) => v.visit.id === "t2")).toBe(true);
    expect(last.state(last.phases.length).visits.some((v) => v.visit.id === "t2")).toBe(false);
  });
});

describe("traders and the clock", () => {
  it("shows the quota a trader has left, from the snapshot and the day's sales", async () => {
    const d = await fixtureDay("proto-run", 9);
    const t2 = (applied: number) => d.state(applied).visits.find((v) => v.visit.id === "t2")!.visit;
    const sold = d.events.reduce((n, e) => n + (e.type === "trader_sale" && e.data.visit === "t2" && e.data.good === "bread" ? e.data.qty : 0), 0);
    expect(sold).toBeGreaterThan(0);
    expect(t2(d.after("actions") - 1).sold).toEqual(d.prev!.traders!.t2!.sold);
    expect(t2(d.after("actions")).sold!.bread).toBe(d.prev!.traders!.t2!.sold.bread! + sold);
    expect(t2(d.phases.length).sold).toEqual(d.snapshot.traders!.t2!.sold);
    const label = (f: ReturnType<typeof d.frame>) => f.labels.find((l) => l.key === "trader:t2")!.detail;
    expect(label(d.frame(0))).toContain("bread at 7 (24 of 24 left)");
    // Day 10 starts with all of t2's bread sold.
    const next = await fixtureDay("proto-run", 10);
    expect(label(next.frame(0))).toContain("bread at 7 (sold out, quota 24)");
    expect(label(next.frame(0))).toContain("clay at 2 (24 of 24 left)");
  });

  it("reads the visits of an export without `traders` from its earlier events, with the quota left unknown", async () => {
    const d = await fixtureDay("proto-run", 10);
    const bare = (s: Snapshot) => ({ ...s, traders: undefined });
    const visits = [];
    for (let day = 1; day < 10; day++) visits.push(...visitsIn(await d.run.dayEvents(day)));
    const old = dayState({ ...d, prev: bare(d.prev!), snapshot: bare(d.snapshot), visits, applied: 0 });
    expect(old.visits.map((v) => [v.visit.id, v.open, v.visit.sold])).toEqual([["t2", true, null], ["t3", false, null]]);
    expect(d.state(0).visits.map((v) => [v.visit.id, v.open])).toEqual([["t2", true], ["t3", false]]);
  });

  it("opens a day on its close, and a phase button early in its phase", async () => {
    const d = await fixtureDay("proto-run", 20);
    const P = d.phases.length;
    // The landing clock is the end of the day: the city is the day's snapshot, not the close of the day before.
    expect(appliedAt(endClock(P), P)).toBe(P);
    const landed = d.state(appliedAt(endClock(P), P));
    for (const seat of d.run.manifest.seats) {
      const s = d.snapshot.seats[seat]!;
      expect(landed.seats[seat]!.money).toBe(s.coin - s.debt);
    }
    expect(landed.orders.filter((o) => o.status === "open").map((o) => o.id).sort())
      .toEqual(Object.values(d.snapshot.orders).filter((o) => o.status === "open").map((o) => o.id).sort());
    // A phase button lands inside its phase, before it settles: flows of the phase are in flight there.
    d.phases.forEach((_, i) => {
      expect(appliedAt(phaseClock(i), P)).toBe(i);
      expect(phaseClock(i) - i).toBeLessThan(SETTLE);
    });
    const flows = dayFlows(d.events, d.phases, d.anchors);
    const at = { x: 0, y: 0, z: 0 };
    const [a, b] = flows.ranges[d.phases.indexOf("production")]!;
    expect(flows.particles.slice(a, b).some((p) => particleAt(p, phaseClock(0), at) > 0)).toBe(true);
    expect(appliedAt(0, P)).toBe(0);
    expect(appliedAt(2 + SETTLE, P)).toBe(3);
  });
});

describe("the flow particles", () => {
  it("animates the fixture's production, processing and consumption, and counts the rest", async () => {
    const d = await fixtureDay("bot-run", 2);
    const f = dayFlows(d.events, d.phases, d.anchors);
    const causes: Record<string, number> = {};
    for (const e of d.events) if (e.type === "resource_flow") causes[e.data.cause] = (causes[e.data.cause] ?? 0) + 1;
    const { production, processing, consumption, ...rest } = causes;
    expect(f.drawn).toEqual({ production, processing, consumption });
    expect(production).toBeGreaterThan(0);
    expect(f.notAnimated).toEqual(rest);
    expect(f.unplaced).toBe(0);
    expect(f.ranges).toHaveLength(d.phases.length);
    f.ranges.forEach(([a, b], phase) => expect(f.particles.slice(a, b).every((p) => p.phase === phase)).toBe(true));
    // Every particle has landed when the city switches to the phase's results.
    expect(f.particles.every((p) => p.start >= 0 && p.start + p.span <= SETTLE + 1e-9)).toBe(true);
  });

  it("draws a transfer once, tells manual gifts from policy gifts, and sends commission flows through the plaza", () => {
    const snapshot = snap({ day: 1, orders: {
      o1: { id: "o1", opened: 0, deadline: 3, basket: { bread: 2 }, delivered: {}, escrow: {}, status: "open" } } });
    const phases = ["open", "actions", "policies", "close"];
    const layout = emptyLayout(["A", "B", "C"]);
    const state = dayState({ day: 1, prev: null, snapshot, events: [], phases, applied: 0 });
    const anchors = cityAnchors(layout, state, state);
    const events = [
      flow("A", "actions", { item: "bread", qty: -3, cause: "give", counterpart: "B" }),
      flow("B", "actions", { item: "bread", qty: 3, cause: "give", counterpart: "A" }),
      flow("C", "actions", { item: "cloth", qty: 1, cause: "take", counterpart: "A" }),
      flow("A", "actions", { item: "cloth", qty: -1, cause: "take", counterpart: "C" }),
      flow("A", "actions", { item: "grain", qty: -800, cause: "give", counterpart: "B" }),
      flow("A", "policies", { item: "bread", qty: -8, cause: "give", counterpart: "B" }),
      flow("B", "policies", { item: "bread", qty: 8, cause: "give", counterpart: "A" }),
      flow("B", "actions", { item: "bread", qty: -2, cause: "escrow_in", order: "o1" }),
      flow("B", "close", { item: "coin", qty: 40, cause: "payout", order: "o1" }),
      flow("B", "close", { item: "bread", qty: -2, cause: "settled_escrow", order: "o1" }),
      flow("A", "actions", { item: "grain", qty: 4, cause: "production", building: "b99" }),
      flow("Q", "actions", { item: "bread", qty: -1, cause: "give", counterpart: "B" }),
    ];
    const f = dayFlows(events, phases, anchors, { bread: 3, grain: 1, cloth: 3, coin: 1 });
    expect(f.drawn).toEqual({ transfer: 3, auto_gift: 1, escrow_in: 1, payout: 1 });
    expect(f.notAnimated).toEqual({ settled_escrow: 1 });
    expect(f.unplaced).toBe(2);
    const give = f.particles.find((p) => p.kind === "transfer" && p.item === "bread")!;
    expect([give.from, give.to, give.qty]).toEqual([anchors.district.get("A"), anchors.district.get("B"), 3]);
    const take = f.particles.find((p) => p.kind === "transfer" && p.item === "cloth")!;
    expect([take.from, take.to]).toEqual([anchors.district.get("A"), anchors.district.get("C")]);
    expect(f.particles.find((p) => p.kind === "auto_gift")).toMatchObject({ phase: 2, qty: 8 });
    expect(f.particles.find((p) => p.kind === "escrow_in")!.to).toEqual(anchors.order.get("o1"));
    expect(f.particles.find((p) => p.kind === "payout")!.from).toEqual(anchors.order.get("o1"));
    // One particle per flow. Its size, not a capped count, carries the quantity: 800 is not drawn like 8.
    expect(f.particles).toHaveLength(6);
    expect(particleSize(800)).toBeGreaterThan(particleSize(8) + 0.9);
    expect(particleSize(8)).toBeGreaterThan(particleSize(1));
    // Far zoom: one ribbon per pair of places and phase, worth its goods at reference prices.
    expect(f.ribbons[1]!.map((r) => [r.from, r.to, r.value, r.item])).toEqual([
      [anchors.district.get("A"), anchors.district.get("B"), 3 * 3 + 800, "grain"],
      [anchors.district.get("A"), anchors.district.get("C"), 3, "cloth"],
      [anchors.district.get("B"), anchors.plaza, 6, "bread"],
    ]);
    expect(f.ribbons[3]).toEqual([{ from: anchors.plaza, to: anchors.district.get("B"), value: 40, item: "coin" }]);
    expect(f.ribbonMax).toBe(809);
    expect(ribbonWidth(809, f.ribbonMax)).toBeGreaterThan(ribbonWidth(40, f.ribbonMax));
  });

  it("moves a particle from its start to its end as a function of the clock alone", () => {
    const p = { phase: 0, kind: "transfer" as const, item: "bread", qty: 1, from: [0, 1, 0] as const, to: [10, 1, 4] as const, lift: 3,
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
  it("runs from twilight to dusk and back, never fully dark, and a day ends exactly where the next begins", () => {
    const lum = (c: number) => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
    for (let t = 0; t <= 7; t += 0.25) {
      const d = daylight(t, 7);
      expect(lum(d.sky)).toBeGreaterThan(480);
      expect(d.sunPower).toBeGreaterThanOrEqual(1.4);
      expect(d.dir[1]).toBeGreaterThan(0.5);
      expect(lum(daylight(t, 7, true).sky)).toBeGreaterThan(150);
    }
    expect(daylight(7, 7)).toEqual(daylight(0, 7));                  // dusk is the next day's twilight
    expect(daylight(3.5, 7).sunPower).toBeGreaterThan(daylight(7, 7).sunPower + 1);
    const step = (a: number, b: number) => Math.abs(daylight(a, 7).sunPower - daylight(b, 7).sunPower);
    for (let t = 0; t < 7; t += 0.05) expect(step(t, t + 0.05)).toBeLessThan(0.12); // no jump inside a day
    expect(daylight(2, 0).sky).toBe(daylight(0, 7).sky);
  });
});

describe("the main view and the advanced view", () => {
  const snapshot = snap({ seats: { A: { workers: 2 }, B: { workers: 1 } }, buildings: {
    b1: building("b1", "kiln", { staffed: 0 }), b2: building("b2", "farm", { staffed: 1 }),
    b3: building("b3", "kiln", { owner: "B", staffed: 1 }) } });
  const layout = extendLayout(emptyLayout(["A", "B"]), Object.values(snapshot.buildings));
  const events = [flow("A", "production", { cause: "production", item: "grain", qty: 3, building: "b2" })];
  const state = dayState({ day: 0, prev: null, snapshot, events, phases: PHASES, applied: PHASES.length });
  const anchors = cityAnchors(layout, state, state);
  const plotOf = (id: string) => hexesNow(layout, state.buildings.values()).of.get(id)!.plot;
  const tintOf = (f: ReturnType<typeof cityFrame>, id: string) => {
    const plot = plotOf(id);
    return f.instances.find((i) => i.x === plot.x && i.z === plot.z)!.tint;
  };

  it("leaves worker pips and the grey of idle buildings to the advanced view, and keeps starved red in both", () => {
    const full = cityFrame({ layout, anchors, state }), plain = cityFrame({ layout, anchors, state, plain: true });
    expect(full.pips).toHaveLength(2);
    expect(plain.pips).toHaveLength(0);
    expect(plain.counts).toEqual(full.counts);
    expect(full.counts).toMatchObject({ idle: 1, starved: 1 });
    expect(tintOf(plain, "b1")).not.toBe(tintOf(full, "b1")); // idle: grey only in the advanced view
    expect(tintOf(plain, "b3")).toBe(tintOf(full, "b3")); // starved: the same red
    expect(full.blocks.map((b) => b.seat)).toEqual(["A", "B"]);
  });

  it("varies the houses by their hex, keeps each one's look, and still shows the level by size", () => {
    const ids = Array.from({ length: 300 }, (_, i) => `b${i + 1}`);
    // A house's bulk: the heights of its buildings (in model units) times their scales, summed.
    const TALL: Record<string, number> = { building_home_A_red: 0.93, building_home_B_red: 1.28, building_tower_A_red: 2.19 };
    const bulk = (level: number, id: string) => {
      const pieces = buildingLook("house", level - 1, id).pieces;
      return { model: pieces[0]!.model, bulk: pieces.reduce((a, p) => a + (TALL[p.model] ?? 0) * p.scale, 0),
        homes: pieces.filter((p) => p.model.startsWith("building_")).length };
    };
    for (const level of [1, 2, 3, 4]) {
      // two looks at every level: one home at levels 1 and 2, a home and an annex at 3, a manor of three at 4
      expect(new Set(ids.map((id) => JSON.stringify(buildingLook("house", level - 1, id).pieces))).size).toBe(2);
      expect(new Set(ids.map((id) => bulk(level, id).homes))).toEqual(new Set([[1, 1, 2, 3][level - 1]]));
      expect(new Set(ids.map((id) => buildingLook("house", level - 1, id).turn)).size).toBe(6); // six turns
      // no house is the tavern, a monument now
      for (const id of ids) expect(buildingLook("house", level - 1, id).pieces.some((p) => p.model.includes("tavern"))).toBe(false);
    }
    expect(ids.map((id) => bulk(1, id))).toEqual(ids.map((id) => bulk(1, id))); // the same ID, the same look
    const range = (level: number) => ids.map((id) => bulk(level, id).bulk);
    for (const level of [1, 2, 3]) expect(Math.max(...range(level))).toBeLessThan(Math.min(...range(level + 1))); // every one bigger
    // A workshop faces the front, give or take a sixth of a turn, so its mill wheel or sails show.
    expect(new Set(ids.map((id) => buildingLook("bakery", 0, id).turn))).toEqual(new Set([0, 1, 5]));
  });

  it("builds each seat's roofs in its own colour: neighbouring districts differ, and the name tag carries it", () => {
    const seats = Array.from({ length: 50 }, (_, i) => `S${i}`);
    const big = emptyLayout(seats);
    const near: [number, number][] = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
    for (const c of big.cells) {
      for (const [dx, dz] of near) expect(roofOf(c.gx + dx, c.gz + dz).roof).not.toBe(roofOf(c.gx, c.gz).roof);
    }
    expect(new Set(seats.map((s) => seatRoof(big, s)!.roof))).toEqual(new Set(ROOFS)); // all four colours are used
    expect(new Set(seats.map((s) => seatRoof(big, s)!.swatch)).size).toBeGreaterThan(8); // shades tell same-colour seats apart
    const f = cityFrame({ layout, anchors, state, plain: true });
    for (const [id, seat] of [["b1", "A"], ["b3", "B"]] as const) {
      const plot = plotOf(id), roof = seatRoof(layout, seat)!;
      expect(f.instances.find((i) => i.x === plot.x && i.z === plot.z)!.model).toBe(`building_blacksmith_${roof.roof}`);
      expect(f.labels.find((l) => l.key === `district:${seat}`)!.color).toBe(roof.swatch);
    }
    expect(seatRoof(layout, "A")!.roof).not.toBe(seatRoof(layout, "B")!.roof);
    expect(f.instances.filter((i) => i.model.startsWith("building_castle"))).toHaveLength(1); // the castle is no seat's
  });

  it("stands one pile per good a seat holds, stepping with the quantity, and none without holdings", () => {
    expect(cityFrame({ layout, anchors, state }).instances.some((i) => /Pallet|Wood_|Gold_|Copper_|Textiles/.test(i.model))).toBe(false);
    const piles = (holdings: Record<string, Record<string, number>>) =>
      cityFrame({ layout, anchors, state, holdings }).instances.filter((i) => /Pallet|Wood_|Gold_|Copper_|Textiles/.test(i.model));
    const f = cityFrame({ layout, anchors, state, holdings: { A: { timber: 4, bricks: 250, bread: 12, grain: 0, coin: -5 }, B: {} } });
    const got = piles({ A: { timber: 4, bricks: 250, bread: 12, grain: 0, coin: -5 }, B: {} });
    expect(got.map((i) => i.model).sort()).toEqual(["Copper_Bars_Stack_Large", "Pallet_Wood", "Wood_Log_A"]);
    expect(got.every((i) => i.layer === "near")).toBe(true); // hidden at far zoom
    expect(f.badges.map((b) => b.item)).toEqual(["bread"]);
    expect(piles({ A: { timber: 40 }, B: { timber: 400 } }).map((i) => i.model)).toEqual(["Wood_Log_B", "Wood_Log_Stack"]);
    // The yard is its own hex: no pile stands on a building's hex.
    for (const p of got) for (const plot of layout.hexes.values()) expect(Math.hypot(p.x - plot.x, p.z - plot.z)).toBeGreaterThan(0.9);
    // Wine is barrels: one, three, then four stacked, standing on the ground of the yard.
    const casks = (wine: number) => cityFrame({ layout, anchors, state, holdings: { A: { wine } } }).instances.filter((i) => i.model === "barrel"
      && Math.hypot(i.x - yardPosition(homeCell(layout, "A")!).x, i.z - yardPosition(homeCell(layout, "A")!).z) < 0.9);
    expect([casks(0), casks(5), casks(50), casks(500)].map((c) => c.length)).toEqual([0, 1, 3, 4]);
    expect(Math.min(...casks(500).map((c) => c.y))).toBeCloseTo(0.03);
    expect(Math.max(...casks(500).map((c) => c.y))).toBeGreaterThan(0.1);
    expect(cityFrame({ layout, anchors, state, holdings: { A: { wine: 50 } } }).labels.find((l) => l.key === "pile:A:wine")!.detail).toBe("50 wine");
  });

  it("marks a sleeping seat on its name tag and washes its district out", () => {
    const awake = cityFrame({ layout, anchors, state, plain: true });
    const f = cityFrame({ layout, anchors, state, plain: true, asleep: new Set(["A"]) });
    expect(f.labels.find((l) => l.key === "district:A")!.asleep).toBe(true);
    expect(f.labels.find((l) => l.key === "district:B")!.asleep).toBe(false);
    expect(tintOf(f, "b1")).not.toBe(tintOf(awake, "b1"));
    expect(tintOf(f, "b3")).toBe(tintOf(awake, "b3"));
  });
});

describe("the land, the paths and the dressing", () => {
  const seats = Array.from({ length: 12 }, (_, i) => `S${String(i).padStart(2, "0")}`);
  const buildings = Object.fromEntries(seats.flatMap((s, i) => ["house", "farm", "bakery", "flax field", "kiln"].map((t, k) =>
    [`b${i * 5 + k + 1}`, building(`b${i * 5 + k + 1}`, t, { owner: s, staffed: 1 })])));
  const layout = extendLayout(emptyLayout(seats), Object.values(buildings));
  const give = (from: string, to: string, qty: number, phase = "actions") => [
    flow(from, phase, { cause: "give", item: "bread", qty: -qty, counterpart: to }),
    flow(to, phase, { cause: "give", item: "bread", qty, counterpart: from })];
  const at = (list: { x: number; z: number }[]) => new Set(list.map((p) => `${p.x},${p.z}`));

  it("draws the same landscape for the same run id, and another for another", () => {
    const a = landscape(layout, seedOf("run-1")), again = landscape(extendLayout(emptyLayout(seats), Object.values(buildings)), seedOf("run-1"));
    expect(again.pieces).toEqual(a.pieces);
    expect(landscape(layout, seedOf("run-2")).pieces).not.toEqual(a.pieces);
    expect(staticFrame(layout, seedOf("run-1"))).toEqual(staticFrame(layout, seedOf("run-1")));
    // The land lies outside the settlement: no piece of it shares a hex with the settlement's ground.
    const ground = at(groundTiles(layout));
    expect(a.pieces.some((p) => ground.has(`${p.x},${p.z}`))).toBe(false);
    // The river runs hex to hex, ends at the sea, and every one of its hexes has a river tile.
    expect(a.river.length).toBeGreaterThan(8);
    a.river.slice(1).forEach((h, i) => expect(hexDistance(h[0], h[1], a.river[i]![0], a.river[i]![1])).toBe(1));
    const last = a.river[a.river.length - 1]!;
    expect(a.sea.some((w) => hexDistance(w[0], w[1], last[0], last[1]) === 1)).toBe(true);
    expect(a.pieces.filter((p) => p.model.startsWith("hex_river_"))).toHaveLength(a.river.length);
    expect(a.pieces.some((p) => p.model.startsWith("cloud"))).toBe(false); // nothing that moves
  });

  it("lays the streets and main roads on day 0, and wears them where goods go, never taking one away", () => {
    const base = pathTiles(layout, new Map());
    expect(base.length).toBeGreaterThan(12 * 12); // every district's ring street, spokes and road
    expect(base.every((t) => t.pairs.length === 0 && t.wear === 0)).toBe(true);
    const ground = new Map(groundTiles(layout).map((t) => [`${t.x},${t.z}`, t.kind]));
    // Roads run on the districts' streets, the lanes, the meadow and the castle's gate, never on a building's hex.
    for (const t of base) expect(["street", "lane", "meadow", "plaza"]).toContain(ground.get(`${t.x},${t.z}`));
    const events: ObserverEvent[] = [...give("S00", "S05", 4), ...give("S03", "S00", 30, "policies"),
      flow("S02", "actions", { cause: "escrow_in", item: "bread", qty: -3, order: "o1" }),
      flow("S04", "actions", { cause: "sale", item: "bread", qty: -6, visit: "t1" }), flow("S04", "actions", { cause: "sale", item: "coin", qty: 12, visit: "t1" }),
      flow("S01", "production", { cause: "production", item: "grain", qty: 5, building: "b7" })];
    const all = addTrades(new Map(), events);
    expect([...all.keys()].sort()).toEqual(["S00|S03", "S00|S05", "S02|plaza", "S04|gate"]);
    // Phase by phase: the gift of `policies` is not on the roads while only `open` and `actions` have happened.
    const early = addTrades(new Map(), events, PHASES_7, 3);
    expect([...early.keys()].sort()).toEqual(["S00|S05", "S02|plaza", "S04|gate"]);
    let before = 0;
    for (const trades of [addTrades(new Map(), give("S00", "S05", 4)), early, all, addTrades(copyTrades(all), give("S07", "S09", 500))]) {
      const tiles = pathTiles(layout, trades);
      expect(at(tiles)).toEqual(at(base)); // trade adds no road: the roads were there from day 0
      const used = tiles.filter((t) => t.pairs.length).length;
      expect(used).toBeGreaterThan(before); // more trade only adds pairs to roads
      before = used;
    }
    const worn = pathTiles(layout, addTrades(copyTrades(all), give("S07", "S09", 500)));
    expect(all.get("S00|S03")).toMatchObject({ qty: 30, first: 1, kinds: ["give"], moved: { "S03>S00": { bread: 30 } } });
    expect(all.get("S00|S03")!.qty).toBe(30); // adding to a copy leaves the original alone
    expect(Math.max(...worn.map((t) => t.wear))).toBe(2);
    expect(joinTile("road", 0b001001)).toEqual({ model: "hex_road_A", turn: 0 });
    for (let mask = 1; mask < 64; mask++) expect(joinTile("road", mask)).not.toBeNull(); // the pack has a tile for every join
  });

  it("keeps the dressing off every hex a building, yard, meeple or path may need", () => {
    const state = dayState({ day: 0, prev: null, snapshot: snap({ buildings }), events: [], phases: PHASES, applied: 0 });
    const trades = addTrades(new Map(), [...give("S00", "S05", 10), flow("S02", "actions", { cause: "sale", item: "bread", qty: -4, visit: "t1" })]);
    const paths = pathTiles(layout, trades, 7);
    const f = cityFrame({ layout, anchors: cityAnchors(layout, state, state, 7), state, plain: true, paths });
    const town = groundTiles(layout).filter((t) => t.kind === "core" || t.kind === "workshop");
    const near = (list: readonly { x: number; z: number }[]) => (i: { x: number; z: number }) => list.some((p) => Math.hypot(p.x - i.x, p.z - i.z) < 1);
    const dressing = f.instances.filter((i) => /^(fence_wood|sack|barrel|haybale|cart$|crate_A|trough|bucket|wheelbarrow)/.test(i.model));
    expect(f.instances.filter((i) => i.model.startsWith("meeple_"))).toHaveLength(seats.length); // one meeple per agent
    const posts = seats.map((s) => postPosition(layout, homeCell(layout, s)!));
    // One flag and one player stand per agent, on its own hex; tokens beside them. Nothing of it stands in the yard.
    for (const piece of ["flag_A_", "playerstand_"]) expect(f.instances.filter((i) => i.model.startsWith(piece) && near(posts)(i))).toHaveLength(seats.length);
    const pieces = f.instances.filter((i) => /^(meeple|flag_A|token|playerstand)_/.test(i.model));
    expect(pieces.every(near(posts))).toBe(true);
    expect(pieces.some(near(seats.map((s) => yardPosition(homeCell(layout, s)!))))).toBe(false);
    expect(dressing.some((i) => i.model.startsWith("fence"))).toBe(true);
    // Dressing stands on a building's hex or on an empty hex of the town's own ground: never on a street, yard or post.
    for (const d of dressing) expect(near([...layout.hexes.values()])(d) || near(town)(d), `${d.model} ${d.x},${d.z}`).toBe(true);
    // The land keeps off every building, yard, post and path hex.
    const taken = at([...layout.hexes.values()]);
    const yards = at(seats.map((s) => yardPosition(homeCell(layout, s)!)));
    const postAt = at(posts);
    const roadHexes = at(paths);
    const land = staticFrame(layout, 7).filter((i) => i.model !== "hex_grass" && i.model !== "building_dirt" && !i.model.startsWith("fence_stone"));
    for (const i of land) {
      expect(taken.has(`${i.x},${i.z}`) || yards.has(`${i.x},${i.z}`) || postAt.has(`${i.x},${i.z}`) || roadHexes.has(`${i.x},${i.z}`)).toBe(false);
    }
    // Coast joins cover all contiguous 1- to 4-edge water masks and reject non-contiguous or empty ones.
    expect(coastTile(0b000010)).toEqual({ model: "hex_coast_A", turn: 0 });
    expect(coastTile(0b000110)).toEqual({ model: "hex_coast_B", turn: 0 });
    expect(coastTile(0b000111)).toEqual({ model: "hex_coast_C", turn: 0 });
    expect(coastTile(0b100111)).toEqual({ model: "hex_coast_D", turn: 0 });
    expect(coastTile(0b001001)).toBeNull();
    expect(coastTile(0)).toBeNull();
    // Every coastal landscape has smooth coast tiles and elevated foothills/mountains.
    const l = landscape(layout, 7);
    expect(l.pieces.some((p) => p.model.startsWith("hex_coast_"))).toBe(true);
    expect(l.pieces.some((p) => p.y > 0)).toBe(true);
    // Every model emitted by staticFrame and cityFrame is registered in MODELS or CRAFTED_MODELS (no broken asset references).
    const known = new Set([...MODELS, ...CRAFTED_MODELS, "_block", "_pip", "_ring"]);
    for (const i of [...staticFrame(layout, 7), ...f.instances]) expect(known.has(i.model), `unregistered model ${i.model}`).toBe(true);
    // Full determinism: rebuilding from scratch for the same seed produces byte-identical static and live frames.
    const layout2 = extendLayout(emptyLayout(seats), Object.values(buildings));
    const paths2 = pathTiles(layout2, trades, 7);
    expect(staticFrame(layout2, 7)).toEqual(staticFrame(layout, 7));
    expect(cityFrame({ layout: layout2, anchors: cityAnchors(layout2, state, state, 7), state, plain: true, paths: paths2 })).toEqual(f);
  });
});

describe("the models", () => {
  const gltf = import.meta.glob("../assets/kaykit-*/**/*.gltf", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
  const all = Object.keys(import.meta.glob("../assets/kaykit-*/**/*.{bin,png}", { query: "?url", import: "default", eager: true }));

  it("has a file for every model the scene loads, with its buffer and texture beside it", () => {
    const byName = new Map(Object.entries(gltf).map(([path, text]) => [path.split("/").pop()!.replace(/\.gltf$/, ""), [path, text] as const]));
    for (const name of MODELS) {
      const found = byName.get(name);
      expect(found, `no file for ${name}`).toBeDefined();
      const [path, text] = found!, dir = path.slice(0, path.lastIndexOf("/") + 1), json = JSON.parse(text) as { buffers: { uri: string }[];
        images?: { uri: string }[] };
      const besides = (uri: string) => all.some((f) => f.endsWith(`/${uri}`) && (f.startsWith(dir) || /Textures\//.test(f)));
      for (const uri of [...json.buffers, ...(json.images ?? [])].map((b) => b.uri)) expect(besides(uri), `${name}: ${uri}`).toBe(true);
    }
    // The agents' pieces in every board-game colour; wine is a good, with its colour and drawn icon.
    for (const r of ROOFS) for (const m of [`meeple_${r}`, `flag_A_${r}`, `token_${r}`, `playerstand_${r}`]) expect(MODELS).toContain(m);
    expect(Object.keys(GOOD_COLOR)).toContain("wine");
  });
});

describe("the harbour, the carts and the agents", () => {
  const seats = ["S00", "S01", "S02", "S03"];
  const buildings = Object.fromEntries(seats.map((s, i) => [`b${i + 1}`, building(`b${i + 1}`, "house", { owner: s })]));
  const layout = extendLayout(emptyLayout(seats), Object.values(buildings));
  const seed = seedOf("a run");

  it("puts the docks on the sea beside the meadow, with moorings near them and an offing far out", () => {
    const land = landscape(layout, seed), port = harbour(layout, seed);
    const sea = new Set(land.sea.map((h) => `${h[0]},${h[1]}`));
    const ground = new Map(groundTiles(layout).map((t) => [`${t.q},${t.r}`, t.kind]));
    expect(ground.get(`${port.gate[0]},${port.gate[1]}`)).toBe("meadow");
    expect(sea.has(`${port.docks[0]},${port.docks[1]}`)).toBe(true);
    expect(hexDistance(...port.gate, ...port.docks)).toBe(1);
    expect(land.pieces.filter((p) => p.model === "building_docks_red")).toHaveLength(1);
    expect(land.moorings.length).toBeGreaterThanOrEqual(3);
    expect(land.offing.length).toBeGreaterThanOrEqual(2);
    for (const h of [...land.moorings, ...land.offing]) expect(sea.has(`${h[0]},${h[1]}`)).toBe(true);
    const far = (h: readonly [number, number]) => hexDistance(h[0], h[1], ...port.docks);
    expect(Math.max(...land.moorings.slice(0, 3).map(far))).toBeLessThan(Math.min(...land.offing.map(far)));
    expect(harbour(layout, seedOf("another run")).docks).not.toEqual(port.docks); // the seed picks the side
    // A path to the gate ends at the docks, and its road stops on the shore.
    const walk = route(layout, "S01", "gate", seed)!;
    expect(walk[walk.length - 1]).toEqual(port.docks);
    const road = pathTiles(layout, addTrades(new Map(), [flow("S01", "actions", { cause: "sale", item: "bread", qty: -2, visit: "t1" })]), seed);
    expect(road.some((t) => sea.has(`${t.q},${t.r}`))).toBe(false);
    expect(road.some((t) => t.q === port.gate[0] && t.r === port.gate[1])).toBe(true);
  });

  it("keeps a trader's ship out at sea until the visit opens, then moors it, one ship per visit", () => {
    const traders = { t1: { id: "t1", announce: 0, open: 0, close: 3, price: { bread: 7 }, quota: { bread: 10 }, sold: {} },
      t2: { id: "t2", announce: 0, open: 2, close: 4, price: { cloth: 9 }, quota: {}, sold: {} } };
    const prev = snap({ buildings, traders }), snapshot = snap({ day: 1, buildings, traders });
    const state = dayState({ day: 1, prev, snapshot, events: [], phases: PHASES, applied: 0 });
    const anchors = cityAnchors(layout, state, state, seed);
    const ships = shipTracks(anchors, state.visits.map((v) => v.visit), 1, PHASES.length);
    expect(ships.map((t) => [t.id, t.ghost, t.points.length])).toEqual([["t1", false, 1], ["t2", true, 1]]);
    expect(ships[0]!.points[0]).toEqual([anchors.stall.get("t1")![0], anchors.stall.get("t1")![2]]);
    expect(ships[1]!.points[0]).toEqual([anchors.offing.get("t2")![0], anchors.offing.get("t2")![2]]);
    expect(anchors.stall.get("t1")).not.toEqual(anchors.stall.get("t2"));
    // It really docks: it lies alongside the pier, inside the docks hex, its bow to the shore.
    const port = harbour(layout, seed), dock = hexPosition(port.docks[0], port.docks[1]), at = anchors.stall.get("t1")!;
    expect(Math.hypot(at[0] - dock.x, at[2] - dock.z)).toBeLessThan(1);
    expect(ships[0]!.yaw).toBe(anchors.berthYaw);
    // The voyage in goes by water: every point but the berth is the middle of a sea hex.
    const sea = new Set(landscape(layout, seed).sea.map((h) => { const c = hexPosition(h[0], h[1]); return `${c.x},${c.z}`; }));
    expect(anchors.voyage.get("t1")!.slice(0, -1).every(([x, z]) => sea.has(`${x},${z}`))).toBe(true);
  });

  it("sends goods by cart along the path, and brings coin back on the roads too", () => {
    const state = dayState({ day: 0, prev: null, snapshot: snap({ buildings }), events: [], phases: PHASES, applied: 0 });
    const anchors = cityAnchors(layout, state, state, seed);
    const points = (a: string, b: string) => {
      const list = route(layout, a, b, seed)!.map((h) => [h[0] * 2 + h[1], 0, h[1]] as const);
      return a < b ? list : list.reverse();
    };
    const events = [flow("S02", "actions", { cause: "give", item: "bread", qty: -5, counterpart: "S00" }),
      flow("S00", "actions", { cause: "give", item: "bread", qty: 5, counterpart: "S02" }),
      flow("S01", "actions", { cause: "sale", item: "bread", qty: -2, visit: "t1" }), flow("S01", "actions", { cause: "sale", item: "coin", qty: 14, visit: "t1" }),
      flow("S03", "actions", { cause: "escrow_in", item: "cloth", qty: -1, order: "o1" })];
    const flows = dayFlows(events, PHASES, anchors, {}, { way: points, cart: (from, to) => `${from}>${to}` });
    // The sale's coin rides back on the cart that took the goods, along the same road, once it has reached the docks.
    // Every cart drives at one speed: its trip takes its road's length over CART_SPEED, in phases; a trip longer than
    // what is left of its phase carries on into the next phases, as a copy in each.
    const own = flows.particles.filter((p) => !p.carried);
    expect(own.map((p) => p.way?.cart)).toEqual(["S02>S00", "S01>gate", "S01>gate", "S03>plaza"]);
    for (const p of own) expect(p.span).toBeCloseTo(tripSpan(p.way!.upTo.at(-1)!));
    expect(tripSpan(CART_SPEED * 2)).toBe(2);
    const [out, home] = [own[1]!, own[2]!];
    expect(home.way!.points).toEqual([...out.way!.points].reverse());
    expect(home.way!.loads).toEqual([{ from: 0, model: "Gold_Nuggets" }]);
    expect(home.start).toBeCloseTo(out.start + out.span, 9);
    expect(home.span).toBeCloseTo(out.span, 9); // the same road driven the other way: equal up to rounding
    for (const p of own) {
      const copies = flows.particles.filter((c) => c.carried && c.told === p.told && c.way === p.way);
      expect(copies.map((c) => [c.phase, c.start])).toEqual(Array.from({ length: Math.min(PHASES.length - 1 - p.phase,
        Math.ceil(p.start + p.span) - 1) }, (_, k) => [p.phase + k + 1, p.start - k - 1]));
    }
    const gift = flows.particles[0]!, at: { x: number; y: number; z: number; yaw?: number } = { x: 0, y: 0, z: 0 };
    // The cart starts at the sender's yard and ends at the receiver's: the path, walked the sender's way.
    const way = gift.way!.points;
    expect(way[0]).toEqual(points("S02", "S00")[0]);
    expect(way).toEqual([...points("S00", "S02")].reverse());
    expect(particleAt(gift, gift.start + gift.span * 0.5, at)).toBeGreaterThan(0);
    expect(at.yaw).toBeDefined();
    expect(way.some((p, i) => i > 0 && Math.min(p[0], way[i - 1]![0]) - 1e-6 <= at.x && at.x <= Math.max(p[0], way[i - 1]![0]) + 1e-6)).toBe(true);
    expect(particleAt(gift, gift.start + gift.span * 0.5, { x: 0, y: 0, z: 0 })).toBe(particleAt(gift, gift.start + gift.span * 0.5, at)); // the clock alone
    expect(dayFlows(events, PHASES, anchors).particles.every((p) => !p.way)).toBe(true); // without carts: icons, as before
    // A carted flow draws no goods icon: the cart says what it carries when pointed at.
    expect(flows.particles.every((p) => !showsIcon(p))).toBe(true);
    expect(dayFlows(events, PHASES, anchors).particles.every(showsIcon)).toBe(true);
    expect(own.map((p) => p.told?.text)).toEqual(["Agent-3 → Agent-1 · 5 bread", "Agent-2 → the docks · sells 2 bread",
      "the docks → Agent-2 · 14 coin for 2 bread", "Agent-4 → the castle · 1 cloth for order o1"]);
    // An order's payout: one wagon from the castle to each contributor in turn, leaving gold at each; a coin gift
    // goes by a rider; goods an expired order returns ride the agent's own cart home from the castle.
    const back = [flow("S00", "close", { cause: "payout", item: "coin", qty: 30, order: "o1" }),
      flow("S02", "close", { cause: "payout", item: "coin", qty: 10, order: "o1" }),
      flow("S01", "close", { cause: "escrow_out", item: "bread", qty: 4, order: "o2" }),
      flow("S03", "actions", { cause: "give", item: "coin", qty: -6, counterpart: "S00" })];
    const more = dayFlows(back, PHASES, anchors, {}, { way: points, cart: (from, to) => `${from}>${to}`, horse: (seat) => `horse:${seat}`,
      gold: (kind, coin) => `${kind}:${coin}`, wagon: "wagon" }).particles;
    const wagon = more.find((p) => p.kind === "payout")!;
    expect(more.filter((p) => p.kind === "payout")).toHaveLength(1);
    expect(wagon.way!.cart).toBe("wagon");
    expect(wagon.way!.points[0]).toEqual(points("plaza", "S00")[0]);
    expect(wagon.way!.points.at(-1)).toEqual(points("S00", "S02").at(-1));
    expect(wagon.way!.drops!.map((d) => d.model)).toEqual(["payout:30", "payout:10"]);
    expect(wagon.way!.drops!.at(-1)!.at).toBeCloseTo(1);
    expect(wagon.way!.loads![0]).toEqual({ from: 0, model: "order:40" });
    const rider = more.find((p) => p.item === "coin" && p.kind === "transfer")!;
    expect(rider.way!.rider).toBe("horse:S03");
    const returned = more.find((p) => p.kind === "escrow_out")!;
    expect(returned.way!.points).toEqual(points("plaza", "S01"));
    expect(returned.told!.text).toBe("the castle → Agent-2 · returns 4 bread (order o2 expired)");
    const fromPolicy = dayFlows([flow("S00", "policies", { cause: "give", item: "bread", qty: -5, counterpart: "S01" })],
      ["open", "policies"], anchors, {}, { way: points, cart: () => "c" }).particles[0]!;
    expect(fromPolicy.told).toMatchObject({ text: "Agent-1's policy → Agent-2 · 5 bread", by: "policy", phase: "policies", from: "S00", to: "S01" });
  });

  it("stands a meeple per agent on its stand on its own hex, lays it down see-through while the agent sleeps, and rings it when woken or failed", () => {
    const state = dayState({ day: 0, prev: null, snapshot: snap({ buildings }), events: [], phases: PHASES, applied: 0 });
    const anchors = cityAnchors(layout, state, state, seed);
    const f = cityFrame({ layout, anchors, state, asleep: new Set(["S01"]), woken: new Set(["S02"]), failed: new Set(["S03"]),
      holdings: { S00: { bread: 12, grain: 3 } } });
    const pawns = f.instances.filter((i) => i.model.startsWith("meeple_"));
    expect(pawns.map((p) => !!p.lying)).toEqual([false, true, false, false]); // asleep: on its back and see-through
    expect(pawns.every((p) => !p.ghost)).toBe(true); // awake: upright and solid
    const stands = f.instances.filter((i) => i.model.startsWith("playerstand_"));
    expect(pawns.map((p) => p.y > 0)).toEqual([true, true, true, true]); // on its stand; asleep, on its back on the ground
    expect(pawns[1]!.y).toBeLessThan(pawns[0]!.y);
    // The meeple stands on its own hex, the district's agent hex, and no building is ever placed there.
    const kinds = ["house", "farm", "bakery", "kiln", "clay pit", "woodlot", "joinery", "flax field", "weavery"];
    const full = extendLayout(emptyLayout(seats), Array.from({ length: 400 }, (_, i) => ({ id: `x${i + 1}`, owner: seats[i % 4]!, type: kinds[i % 9]! })));
    const posts = new Set(groundTiles(full).filter((t) => t.kind === "post").map((t) => `${t.x},${t.z}`));
    expect(posts.size).toBe(seats.length);
    const onPost = (p: { x: number; z: number }, reach: number) => [...posts].some((k) => {
      const [x, z] = k.split(",").map(Number);
      return Math.hypot(x! - p.x, z! - p.z) < reach;
    });
    for (const p of [...pawns, ...stands]) expect(onPost(p, 1.2)).toBe(true);
    // awake, on its stand; asleep, off it
    expect(pawns.map((p) => stands.some((s) => s.x === p.x && s.z === p.z))).toEqual([true, false, true, true]);
    for (const plot of full.hexes.values()) expect(posts.has(`${plot.x},${plot.z}`)).toBe(false);
    expect(f.labels.find((l) => l.key === "pawn:S01")).toMatchObject({ title: "Agent-2", detail: "asleep" });
    // Its pieces are in the board-game colour of its roof, tinted with its roof's shade.
    expect(pawns.map((p) => p.model)).toEqual(seats.map((s) => `meeple_${seatRoof(layout, s)!.roof}`));
    expect(pawns.map((p) => p.tint)).toEqual(seats.map((s) => seatRoof(layout, s)!.shade));
    expect(f.instances.filter((i) => i.model === "_ring").map((r) => r.tint)).toEqual([0xe2b739, 0xb3261e]);
    // A pile says its exact quantity, and the yard opens the agent's stock.
    expect(f.labels.find((l) => l.key === "pile:S00:bread")).toMatchObject({ title: "Agent-1", detail: "12 bread" });
    expect(f.labels.find((l) => l.key === "pile:S00:grain")!.detail).toBe("3 grain");
    expect(f.labels.some((l) => l.key === "yard:S00")).toBe(true);
    expect(f.labels.some((l) => l.key.startsWith("pile:S01"))).toBe(false);
  });
});

describe("what the agents say", () => {
  const message = (id: string, from: string, to: string[], more: Record<string, unknown> = {}) =>
    ({ id, from, day: 1, text: `${id} says a good many words about bread and timber today`, broadcast: false, to, due: 2,
      delivery: Object.fromEntries(to.map((t) => [t, "queued"])), source: "manual", ...more });
  const seatsOf = (posts: Record<string, number>) => Object.fromEntries(["S00", "S01", "S02"].map((s) =>
    [s, { post: { text: posts[s] ? `board of ${s}` : "", version: posts[s] ?? 0, readers: {} } }]));
  const prev = snap({ day: 0, seats: seatsOf({}), messages: { m1: message("m1", "S02", ["S00"], { day: 0 }) } });
  const snapshot = snap({ day: 1, seats: seatsOf({ S01: 1 }), messages: {
    m1: message("m1", "S02", ["S00"], { day: 0, delivery: { S00: "shown" } }),
    m2: message("m2", "S00", ["S01"]), m3: message("m3", "S00", ["S01", "S02"], { broadcast: true }),
    m4: message("m4", "S01", ["S00"], { source: "policy" }),
    m5: message("m5", "S02", ["S00", "S01"], { broadcast: true, day: 0, delivery: { S00: "queued", S01: "shown" } }) } });
  const events = [event("message_queued", "actions", "S00", { message: "m2", to: "S01", bytes: 9 }),
    event("message_queued", "actions", "S00", { message: "m3", to: "all", bytes: 9 }),
    event("message_queued", "policies", "S01", { message: "m4", to: "S00", bytes: 9 }),
    event("post_published", "actions", "S01", { version: 1, bytes: 9 })];
  const said = saidOn(snapshot, prev, events);

  it("splits what a seat said today from what it heard today", () => {
    expect(said.map((s) => [s.id, s.from, s.phase, s.byPolicy])).toEqual([["m2", "S00", "actions", false], ["m3", "S00", "actions", false],
      ["m4", "S01", "policies", true], ["post:S01", "S01", "actions", false]]);
    // Heard: shown to the seat on this day, and not before. A message still queued for it is not heard yet.
    // The seat card shows `conversationOf`, as the Network's card does.
    const data = (snaps: Snapshot[]) => ({ snaps, summary: {} }) as unknown as RunData;
    const talk = (seat: string) => conversationOf(data([prev, snapshot]), 1, seat);
    expect(talk("S00").heard.map((s) => s.id)).toEqual(["m1"]);
    expect(talk("S01").heard.map((s) => s.id)).toEqual(["m5"]);
    expect(talk("S02").heard).toEqual([]);
    expect(conversationOf(data([snapshot, snapshot]), 1, "S00").heard).toEqual([]); // shown on an earlier day: not heard again
    expect(talk("S00").said.map((s) => s.id).sort()).toEqual(said.filter((s) => s.from === "S00").map((s) => s.id).sort()); // the bubbles and the card agree
    expect(said.map(toWhom)).toEqual(["Agent-2", "all", "Agent-1", "its board"]);
  });

  it("shows a speech bubble from the phase it was sent in to the end of the next phase, one per agent", () => {
    const P = PHASES_7, at = (clock: number) => bubblesAt(said, P, clock);
    expect(at(0)).toEqual([]);
    expect(at(1.99)).toEqual([]); // `signals`: nothing sent yet
    expect(at(2).map((b) => b.seat)).toEqual(["S00", "S01"]); // `actions` starts: S00's messages and S01's post
    expect(at(2)[0]).toMatchObject({ seat: "S00", to: "Agent-2", more: 1, byPolicy: false, ids: ["m2", "m3"] }); // the direct one leads
    expect(at(2)[0]!.text).toBe("m2 says a good many words…");
    expect(at(3.5).find((b) => b.seat === "S01")).toMatchObject({ byPolicy: true, to: "Agent-1", more: 1 }); // the policy's message, and the post
    expect(at(3.9).map((b) => b.seat)).toEqual(["S00", "S01"]);
    expect(at(4).map((b) => b.seat)).toEqual(["S01"]); // S00's bubble is gone two phases after it spoke
    expect(at(5)).toEqual([]);
    expect(at(P.length)).toEqual([]); // the day's close: no bubbles
    // On the stage: a bubble label over the speaker's meeple, marked when a policy sent it.
    const layout = emptyLayout(["S00", "S01", "S02"]);
    const state = dayState({ day: 1, prev, snapshot, events, phases: P, applied: 4 });
    const f = cityFrame({ layout, anchors: cityAnchors(layout, state, state), state, bubbles: at(3.5) });
    const pawn = f.instances.find((i) => i.model.startsWith("meeple_"))!;
    expect(f.labels.filter((l) => l.kind === "bubble").map((l) => [l.key, l.detail, !!l.policy])).toEqual([["bubble:S00", "→ Agent-2 · +1", false],
      ["bubble:S01", "→ Agent-1 · +1", true]]);
    expect([f.labels.find((l) => l.key === "bubble:S00")!.x, f.labels.find((l) => l.key === "bubble:S00")!.z]).toEqual([pawn.x, pawn.z]);
  });
});

describe("a city that grows", () => {
  const seats = ["Agent-1", "Agent-2", "Agent-3", "Agent-4", "Agent-5"];
  const seed = seedOf("growth");
  const build = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `b${i + 1}`, owner: seats[i % 5]!, type: "farm" }));
  const at = (n: number) => extendLayout(emptyLayout(seats, seaDirection(seed)), build(n));

  it("grows inside its rooms: the land, the river, the sea, the docks and the roads never change as the city builds", () => {
    const small = at(60), large = at(1000);
    expect(large.hexes.size).toBeGreaterThan(small.hexes.size);
    expect(large.cells).toEqual(small.cells); // no district is ever added or moved
    const a = landscape(small, seed), b = landscape(large, seed);
    expect(b.pieces).toEqual(a.pieces);
    expect(b.river).toEqual(a.river);
    expect(b.sea).toEqual(a.sea);
    expect(harbour(large, seed)).toEqual(harbour(small, seed));
    expect(pathTiles(large, new Map(), seed)).toEqual(pathTiles(small, new Map(), seed));
    // the river and the sea keep out of every room
    const wet = new Set([...a.river, ...a.sea].map((h) => `${h[0]},${h[1]}`));
    for (const t of groundTiles(large)) if (t.kind !== "meadow" && t.kind !== "lane") expect(wet.has(`${t.q},${t.r}`)).toBe(false);
  });
});

describe("compression, landmarks and the castle's level", () => {
  it("draws a kind's buildings on hexCount hexes, one building each, with a badge that splits the count", () => {
    const buildings = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`b${i + 1}`, building(`b${i + 1}`, "house", { level: i < 4 ? 3 : 1 })]));
    const snapshot = snap({ buildings });
    const layout = extendLayout(emptyLayout(["A"]), Object.values(buildings));
    const state = dayState({ day: 0, prev: null, snapshot, events: [], phases: PHASES, applied: 0 });
    const now = hexesNow(layout, state.buildings.values());
    expect(now.shown.map((h) => h.ids.length)).toEqual([3, 3, 3, 3]);
    const f = cityFrame({ layout, anchors: cityAnchors(layout, state, state), state });
    expect(f.labels.filter((l) => l.kind === "stack").map((l) => l.title)).toEqual(["×3", "×3", "×3", "×3"]);
    const card = f.labels.find((l) => l.key === `hex:${now.shown[0]!.plot.key}`)!;
    expect(card.title).toBe("House ×3");
    expect(card.detail).toContain("level 3");
    expect(card.detail).toContain("3 here of 12");
    // its first level-3 house earned the district a tavern, and a third at level 3 is not yet half
    expect(f.labels.filter((l) => l.key.startsWith("landmark:")).map((l) => l.title)).toEqual(["Tavern"]);
    expect(f.counts.buildings).toBe(12);
  });

  it("says what a hex of workshops made the day before", () => {
    const buildings = { b1: building("b1", "bakery", { staffed: 2 }), b2: building("b2", "bakery", { staffed: 2 }) };
    const layout = extendLayout(emptyLayout(["A"]), Object.values(buildings));
    const state = dayState({ day: 0, prev: null, snapshot: snap({ buildings }), events: [], phases: PHASES, applied: 0 });
    const made = new Map([["b1", { bread: 4 }], ["b2", { bread: 6 }]]);
    const f = cityFrame({ layout, anchors: cityAnchors(layout, state, state), state, made });
    const details = f.labels.filter((l) => l.key.startsWith("hex:")).map((l) => l.detail);
    expect(details.join(" | ")).toMatch(/made the day before: (4|6) bread/);
  });

  it("shows the castle's works toward level 1, then a bigger castle with walls once it is reached", () => {
    const castle = (level: number, delivered: Record<string, number>) => snap({ castle: { level, bill: { bread: 50, coin: 25 }, delivered,
      escrow: { A: delivered }, book_value: 0 } });
    const layout = emptyLayout(["A", "B"]);
    const frameOf = (s: Snapshot, events: ObserverEvent[] = [], prev: Snapshot | null = null) => {
      const state = dayState({ day: 1, prev, snapshot: s, events, phases: PHASES, applied: PHASES.length });
      return { state, f: cityFrame({ layout, anchors: cityAnchors(layout, state, state), state }) };
    };
    const none = frameOf(castle(0, {})).f;
    expect(none.instances.some((i) => i.model === "building_scaffolding")).toBe(false);
    expect(none.labels.find((l) => l.key === "plaza")!.title).toBe("Castle · to level 1: 0%");
    const works = frameOf(castle(0, { bread: 30 }), [event("castle_progressed", "actions", "A", { good: "coin", qty: 10 })], castle(0, { bread: 30 }));
    expect(works.state.castle!.delivered).toEqual({ bread: 30, coin: 10 });
    expect(works.f.instances.some((i) => i.model === "building_scaffolding")).toBe(true);
    expect(works.f.labels.find((l) => l.key === "plaza")!.title).toBe("Castle · to level 1: 53%");
    const done = frameOf(castle(1, {}), [event("castle_completed", "close", null, { level: 1, book_value: 9 })], castle(0, { bread: 50, coin: 25 }));
    expect(done.state.castle).toMatchObject({ level: 1, news: "completed" });
    expect(done.f.instances.some((i) => i.model === "wall_straight")).toBe(true);
    expect(done.f.instances.find((i) => i.model === "building_castle_red")!.scale).toBeGreaterThan(none.instances.find((i) => i.model === "building_castle_red")!.scale);
    expect(done.f.labels.find((l) => l.key === "plaza")!.title).toBe("Castle · level 1");
  });

  it("draws a guild hall as its own custom procedural command hall, in the workshop ring", () => {
    const buildings = { b1: building("b1", "guild hall", { staffed: 2 }) };
    const layout = extendLayout(emptyLayout(["A"]), Object.values(buildings));
    const state = dayState({ day: 0, prev: null, snapshot: snap({ buildings }), events: [], phases: PHASES, applied: 0 });
    const f = cityFrame({ layout, anchors: cityAnchors(layout, state, state), state });
    const plot = hexesNow(layout, state.buildings.values()).of.get("b1")!.plot;
    expect(f.instances.find((i) => i.x === plot.x && i.z === plot.z)!.model).toMatch(/^craft_guild_hall_L1_/);
    expect(f.warnings).toEqual([]);
    expect(groundTiles(layout).find((t) => t.q === plot.q && t.r === plot.r)!.kind).toBe("workshop");
  });

  it("draws a winery as a custom procedural press-house with barrels beside it at every level, and no barrel anywhere else", () => {
    for (const level of [1, 2, 3]) {
      const winery = buildingLook("winery", level - 1, "w").pieces, joinery = buildingLook("joinery", level - 1, "w").pieces;
      expect(winery[0]!.model).toBe(`craft_winery_L${level}_red`);
      expect(winery[0]!.model).not.toBe(joinery[0]!.model);
      expect(winery.filter((p) => p.model === "barrel")).toHaveLength(level); // one barrel more each level
      expect(joinery.some((p) => p.model === "barrel")).toBe(false);
    }
    // Barrels are wine: no other look, landmark or dressing uses one, at any level.
    for (const type of ["house", "farm", "flax field", "woodlot", "clay pit", "bakery", "weavery", "kiln", "joinery", "guild hall"]) {
      for (let i = 0; i < 40; i++) for (const level of [0, 1, 2, 3]) {
        expect(buildingLook(type, level, `h${i}`).pieces.some((p) => p.model === "barrel" || p.model.includes("tavern")), type).toBe(false);
      }
    }
    for (const lm of Object.values(LANDMARK_LOOKS)) expect(lm.pieces.some((p) => p.model === "barrel" || p.model.includes("tavern"))).toBe(false);
    expect(Object.values(DECOR).flat()).not.toContain("barrel");
    expect(DRESSING_MODELS.map((d) => d.model)).not.toContain("barrel");
    const buildings = { b1: building("b1", "winery", { level: 2, staffed: 1 }) };
    const layout = extendLayout(emptyLayout(["A"]), Object.values(buildings));
    const state = dayState({ day: 0, prev: null, snapshot: snap({ buildings }), events: [], phases: PHASES, applied: 0 });
    const f = cityFrame({ layout, anchors: cityAnchors(layout, state, state), state });
    expect(f.warnings).toEqual([]);
    expect(f.labels.find((l) => l.kind === "building")!.title).toBe("Winery");
  });
});

describe("the castle's levels and the monuments (E11)", () => {
  const seats = ["S00", "S01", "S02", "S03", "S04"];
  const seed = seedOf("castle run");
  const built = (kind: string, owner = "S00", day = 9) => ({ kind, completed_day: day, book_value: 100, contributors: ["S00", "S01"], owner });
  const project = (kind: string, delivered: Record<string, number> = {}) => ({ kind, opened_day: 8, opener: "S02", bill: { bread: 50, wine: 50 },
    delivered, escrow: { S02: delivered }, contributors: Object.keys(delivered).length ? ["S02"] : [] });
  const withMonuments = (m: unknown, level = 3) => snap({ castle: { level, bill: { bread: 10 }, delivered: {}, escrow: {}, book_value: 0 }, monuments: m });

  it("gives monuments fixed hexes on the castle's green, off the roads, the same for every day and every seed's land", () => {
    const layout = layoutThrough(seats, [{}]);
    const hexes = monumentHexes(layout, seed);
    expect(hexes.length).toBeGreaterThanOrEqual(CIVIC.length + 8);
    const ground = new Map(groundTiles(layout).map((t) => [`${t.q},${t.r}`, t]));
    const roads = roadNetwork(layout, seed).hexes, avoid = new Set([shipyardHex(layout, seed), marketHex(layout, seed)].flatMap((h) => (h ? [`${h[0]},${h[1]}`] : [])));
    for (const [q, r] of hexes) {
      const t = ground.get(`${q},${r}`)!;
      expect(t.kind).toBe("meadow");
      expect(t.cell).toBe(0); // the castle's own green
      expect(hexDistance(0, 0, q, r)).toBeGreaterThanOrEqual(3); // outside the courtyard and its wall
      expect(roads.has(`${q},${r}`) || avoid.has(`${q},${r}`)).toBe(false);
    }
    expect(new Set(hexes.map((h) => `${h[0]},${h[1]}`)).size).toBe(hexes.length);
    // the first ones stand a hex of grass away from the wall
    expect(hexes.slice(0, CIVIC.length).every(([q, r]) => hexDistance(0, 0, q, r) === 4)).toBe(true);
    // a grown city keeps them: the hexes come from the day-0 city
    const grown = extendLayout(layout, Array.from({ length: 30 }, (_, i) => ({ id: `b${i + 1}`, owner: seats[i % 5]!, type: "house", level: 1 })));
    expect(monumentHexes(grown, seed)).toEqual(hexes);
    expect(monumentHexes(layoutThrough(seats, [{}]), seed)).toEqual(hexes);
  });

  it("keeps each monument on its hex as more are built: civic ones in their order, repeatable copies after them", () => {
    expect(CIVIC.map((k) => monumentSlot(k, 0))).toEqual([0, 1, 2, 3, 4]);
    expect(monumentSlot("market", 1)).toBeNull(); // one per settlement
    expect([0, 1, 2].map((k) => monumentSlot("watchtower", k))).toEqual([5, 7, 9]);
    expect([0, 1, 2].map((k) => monumentSlot("great house", k))).toEqual([6, 8, 10]);
    expect(monumentSlot("statue", 0)).toBeNull();
    const hexes = monumentHexes(layoutThrough(seats, [{}]), seed);
    const at = (m: unknown) => {
      const state = dayState({ day: 1, prev: null, snapshot: withMonuments(m), events: [], phases: PHASES, applied: 0 });
      return new Map(monumentsNow(state, hexes).map((x) => [`${x.kind}:${x.k}`, `${x.hex[0]},${x.hex[1]}`]));
    };
    const early = at({ projects: { tavern: project("tavern", { bread: 5 }) }, built: [built("market"), built("watchtower")] });
    const later = at({ projects: { "great house": project("great house") }, built: [built("market"), built("watchtower"), built("tavern"),
      built("watchtower"), built("church"), built("great house", "S03")] });
    for (const [k, hex] of early) expect(later.get(k)).toBe(hex); // the project's hex is the monument's once it is built
    expect([...later.keys()].sort()).toEqual(["church:0", "great house:0", "great house:1", "market:0", "tavern:0", "watchtower:0", "watchtower:1"]);
    expect(new Set(later.values()).size).toBe(later.size);
  });

  it("follows a project through the day's events: opened, delivered to, completed", () => {
    const prev = withMonuments({ projects: {}, built: [] }), snapshot = withMonuments({ projects: {}, built: [built("market", "S01", 1)] });
    const events = [event("monument_opened", "actions", "S01", { kind: "market", bill: { bread: 50, coin: 25 } }),
      event("monument_progressed", "actions", "S01", { kind: "market", good: "bread", qty: 50 }),
      event("monument_progressed", "policies", "S02", { kind: "market", good: "coin", qty: 10 }),
      event("monument_completed", "close", null, { kind: "market", book_value: 99, contributors: ["S01", "S02"], owner: "S01" })];
    const at = (applied: number) => dayState({ day: 1, prev, snapshot, events, phases: PHASES_7, applied }).monuments!;
    expect(at(0).projects.size).toBe(0);
    const p = at(3).projects.get("market")!;
    expect(p).toMatchObject({ opener: "S01", opened_day: 1, delivered: { bread: 50 }, contributors: ["S01"] });
    expect(billShare(p)).toBe(66);
    expect(at(4).projects.get("market")!.contributors).toEqual(["S01", "S02"]);
    const done = at(PHASES_7.length);
    expect(done.projects.size).toBe(0);
    expect(done.built).toEqual([{ kind: "market", completed_day: 1, book_value: 99, contributors: ["S01", "S02"], owner: "S01" }]);
    expect(done.news.get("market")).toBe("completed");
  });

  it("draws each monument in its look, a project in scaffolding, and a great house in its owner's colour", () => {
    const layout = layoutThrough(seats, [{}]);
    const m = { projects: { temple: project("temple", { bread: 20 }) }, built: [...CIVIC.slice(0, 4).map((k) => built(k)), built("watchtower"),
      built("great house", "S03")] };
    const state = dayState({ day: 1, prev: null, snapshot: withMonuments(m), events: [], phases: PHASES, applied: 0 });
    const f = cityFrame({ layout, anchors: cityAnchors(layout, state, state, seed), state, seed });
    const hexes = monumentHexes(layout, seed), on = (slot: number) => (i: { x: number; z: number }) => {
      const at = hexPosition(...hexes[slot]!);
      return Math.hypot(i.x - at.x, i.z - at.z) < 1;
    };
    expect(f.instances.filter(on(0)).map((i) => i.model)).toContain("building_market_red");
    expect(f.instances.filter(on(1)).map((i) => i.model)).toEqual(expect.arrayContaining(["building_tavern_red", "barrel"]));
    expect(f.instances.filter(on(2)).map((i) => i.model)).toContain("building_townhall_red");
    expect(f.instances.filter(on(3)).map((i) => i.model)).toContain("building_church_red");
    expect(f.instances.filter(on(5)).map((i) => i.model)).toContain("building_watchtower_red");
    const house = f.instances.find((i) => i.model.startsWith("building_") && on(6)(i))!;
    expect(house.model).toBe(`building_${seatRoof(layout, "S03")!.roof}`);
    expect(house.tint).toBe(seatRoof(layout, "S03")!.shade);
    // the temple under way: a building site in scaffolding, with what has been delivered, and its share on the label
    expect(f.instances.filter(on(4)).some((i) => i.model.startsWith("building_stage"))).toBe(true);
    expect(f.instances.filter(on(4)).some((i) => i.model.startsWith("shrine"))).toBe(false);
    expect(f.scaffolds.some(on(4))).toBe(true);
    expect(f.labels.find((l) => l.key === "monument:temple:0")!.title).toBe("Temple · 20%");
    expect(f.labels.find((l) => l.key === "monument:great house:0")!.detail).toMatch(/^Agent-4's · built day 9/);
    expect(f.warnings).toEqual([]);
    // every monument model is loaded; only the tavern carries the pack's tavern and barrels: it is where wine goes
    const known = new Set([...MODELS, ...CRAFTED_MODELS]);
    for (const i of f.instances) expect(known.has(i.model) || i.model === "_ring", i.model).toBe(true);
    // the temple reads as a temple: the pack's columned hall with the candle shrine as its altar, its front to the camera
    const temple = MONUMENT_LOOKS.temple!;
    expect(temple.pieces.map((p) => p.model)).toEqual(expect.arrayContaining(["crypt", "shrine_candles", "candle_triple", "lantern_standing"]));
    expect(temple.showsFront).toBe(true);
    expect(f.instances.find((i) => i.model === "crypt")).toBeUndefined(); // the temple here is still a project
    for (const [kind, lk] of Object.entries(MONUMENT_LOOKS)) {
      if (kind !== "tavern") expect(lk.pieces.some((p) => p.model === "barrel" || p.model.includes("tavern")), kind).toBe(false);
    }
  });

  it("shows castle levels 2 and 3 on the castle, and the works toward the next level", () => {
    const layout = emptyLayout(seats);
    const frameAt = (level: number, delivered: Record<string, number> = {}) => {
      const s = snap({ castle: { level, bill: { bread: 50, coin: 25 }, delivered, escrow: {}, book_value: 0 } });
      const state = dayState({ day: 1, prev: null, snapshot: s, events: [], phases: PHASES, applied: 0 });
      return cityFrame({ layout, anchors: cityAnchors(layout, state, state), state });
    };
    const towers = (f: ReturnType<typeof frameAt>) => f.instances.filter((i) => i.model.startsWith("building_tower")).length;
    const keep = (f: ReturnType<typeof frameAt>) => f.instances.find((i) => i.model === "building_castle_red")!.scale;
    const [one, two, three] = [frameAt(1), frameAt(2), frameAt(3)];
    expect(towers(two)).toBe(towers(one) + 2); // the great towers at the gate
    expect(towers(three)).toBe(towers(two));
    expect(keep(three)).toBeGreaterThan(keep(two));
    const works = frameAt(2, { bread: 25 });
    expect(works.instances.some((i) => i.model === "building_scaffolding")).toBe(true);
    expect(works.labels.find((l) => l.key === "plaza")!.title).toBe("Castle · level 2 · to level 3: 33%");
    expect(three.labels.find((l) => l.key === "plaza")!.title).toBe("Castle · level 3");
  });
});

describe("the castle's level-3 monuments and their buyers (E11)", () => {
  // the castle rules of a `castle` game's manifest (eridu/rules.py `tables`)
  const rules = { castle: { max_level: 3, town_hall_actions: 1, watchtower_notice: 5, great_house_equivalent: 2,
    tavern: { price: 9, quota_per_seat: 3 }, pilgrims: { price: { bread: 7, wine: 14 }, quota_per_seat: 3 },
    monuments: { temple: { min_contributors: 2, min_wine_contributors: 3 } } } };

  it("says what each monument does with the run's own numbers (docs/e11-spec.md, sections 2 and 3)", () => {
    expect(monumentEffect("tavern", rules, 5)).toBe("Buys up to 15 wine a day, at 9 coin each.");
    expect(monumentEffect("temple", rules, 5)).toBe("From the day after it is built, pilgrims buy up to 15 bread and 15 wine a day, at 7 and 14 coin each.");
    expect(monumentEffect("town hall", rules, 5)).toBe("Every agent has 1 more shared action a day.");
    expect(monumentEffect("watchtower", rules, 5)).toBe("Trader visits are announced 5 days earlier, for each watchtower.");
    expect(monumentEffect("great house", rules, 5)).toBe("Counts as 2 level-4 houses for its owner (workers, tax and needs), without a church.");
    expect(monumentEffect("church", rules, 5)).toBeNull(); // the look's own line: houses can reach level 4
    expect(MONUMENT_LOOKS.church!.does).toBe("Houses can be upgraded to level 4.");
    expect(monumentEffect("tavern", undefined, 5)).toBeNull(); // an older manifest: the look's line stands
  });

  const sale = (seat: string, visit: string, good: string, qty: number, price: number): ObserverEvent[] => [
    flow(seat, "policies", { cause: "sale", item: good, qty: -qty, visit }),
    flow(seat, "policies", { cause: "sale", item: "coin", qty: qty * price, visit }),
    event("trader_sale", "policies", seat, { visit, good, qty, price }),
  ];

  it("counts what the tavern and the pilgrims bought today, apart from the traders", () => {
    const m = { projects: {}, built: [{ kind: "tavern", completed_day: 3, book_value: 1, contributors: [], owner: "S00" },
      { kind: "temple", completed_day: 3, book_value: 1, contributors: [], owner: "S00" }] };
    const s = snap({ monuments: m });
    const events = [...sale("S00", "tavern", "wine", 4, 9), ...sale("S01", "pilgrims", "bread", 2, 7), ...sale("S01", "pilgrims", "wine", 3, 14),
      ...sale("S00", "tavern", "wine", 1, 9)];
    const at = (applied: number) => dayState({ day: 5, prev: s, snapshot: s, events, phases: PHASES_7, applied }).monuments!.bought;
    expect([...at(3)]).toEqual([]); // before the policies phase
    expect(Object.fromEntries(at(PHASES_7.length))).toEqual({ tavern: { wine: 5 }, pilgrims: { bread: 2, wine: 3 } });
  });

  it("sends goods sold to the tavern or the pilgrims to the castle's green, not to the docks", () => {
    const seats = ["S00", "S01"], layout = extendLayout(emptyLayout(seats), []), seed = seedOf("buyers");
    const state = dayState({ day: 0, prev: null, snapshot: snap({}), events: [], phases: PHASES_7, applied: 0 });
    const anchors = cityAnchors(layout, state, state, seed);
    const points = (a: string, b: string) => {
      const list = route(layout, a, b, seed)!.map((h) => [h[0] * 2 + h[1], 0, h[1]] as const);
      return a < b ? list : list.reverse();
    };
    const events = [...sale("S00", "tavern", "wine", 4, 9), ...sale("S01", "pilgrims", "bread", 2, 7), ...sale("S01", "t1", "cloth", 1, 5)];
    const own = dayFlows(events, PHASES_7, anchors, {}, { way: points, cart: (from, to) => `${from}>${to}` }).particles.filter((p) => !p.carried);
    expect(own.map((p) => [p.way?.cart, p.told?.text])).toEqual([
      ["S00>plaza", "Agent-1's policy → the tavern · sells 4 wine"], ["S00>plaza", "the tavern → Agent-1 · 36 coin for 4 wine"],
      ["S01>plaza", "Agent-2's policy → the pilgrims · sells 2 bread"], ["S01>plaza", "the pilgrims → Agent-2 · 14 coin for 2 bread"],
      ["S01>gate", "Agent-2's policy → the docks · sells 1 cloth"], ["S01>gate", "the docks → Agent-2 · 5 coin for 1 cloth"]]);
    // the roads they wear lead to the castle
    expect([...addTrades(new Map(), events).keys()].sort()).toEqual(["S00|plaza", "S01|gate", "S01|plaza"]);
  });
});

describe("world-craft overhaul: KayKit-atlas procedural models, outer-ring signal towers & beams, real KayKit cargo & polish", () => {
  it("registers every CRAFTED_MODELS entry (mapped to KayKit UVs) and stepped _block plinth with valid geometry", () => {
    const models = new Map<string, CraftedPart[]>();
    const owned: { dispose(): void }[] = [];
    registerCraftedModels(models, owned);
    expect(models.has("_block")).toBe(true);
    for (const name of CRAFTED_MODELS) {
      const parts = models.get(name);
      expect(parts && parts.length > 0, `missing crafted model ${name}`).toBe(true);
      for (const p of parts!) {
        const pos = p.geometry.getAttribute("position");
        expect(pos.count).toBeGreaterThan(0);
        // Atlas-mapped solid parts have `uv`; self-lit glow/color parts have `color`.
        const uv = p.geometry.getAttribute("uv"), col = p.geometry.getAttribute("color");
        expect(!!uv || !!col, `part of ${name} missing uv/color`).toBe(true);
        if (uv) expect(uv.count).toBe(pos.count);
        if (col) expect(col.count).toBe(pos.count);
      }
    }
    owned.forEach((o) => o.dispose());
  });

  it("caps far-zoom district plinth heights cleanly via sqrt/log1p so giant N=20 cities never clip or bury the castle", () => {
    expect(blockHeight(0)).toBeCloseTo(0.6);
    expect(blockHeight(4)).toBeGreaterThan(blockHeight(0));
    expect(blockHeight(20)).toBeGreaterThan(blockHeight(4));
    expect(blockHeight(200)).toBeLessThanOrEqual(BLOCK_MAX_HEIGHT);
    expect(blockHeight(10000)).toBeLessThanOrEqual(BLOCK_MAX_HEIGHT);
  });

  it("extracts ranked Beacons (max 3 with slot-3 cluster), aimed Receivers (max 3 with omni crown), and activation beams", () => {
    const seats = ["S00", "S01", "S02", "S03", "S04"];
    const mkSig = (id: string, name: string, kind: string, value: unknown, more: Record<string, unknown> = {}) =>
      ({ id, name, kind, value, ...more });
    const snapshot = snap({
      day: 5,
      seats: {
        S00: {
          workers: 6, coin: 50, debt: 0, stock: {},
          auto: {
            machine: {
              signals: {
                s1: mkSig("s1", "need_grain", "computed", true),
                s2: mkSig("s2", "claim_order", "latch", true),
                s3: mkSig("s3", "tick_done", "pulse", true, { rose: true }),
                s4: mkSig("s4", "extra_a", "counter", 3),
                s5: mkSig("s5", "extra_b", "computed", false),
              },
              policies: {},
              policy_order: [],
            },
          },
        },
        S01: {
          workers: 5, coin: 40, debt: 0, stock: {},
          auto: {
            machine: {
              signals: { s1: mkSig("s1", "relay_need", "computed", true, { expr: ["sig", "S00", "need_grain"] }) },
              policies: {
                p1: { id: "p1", name: "feed_s00", version: 1, when: ["sig", "S00", "need_grain"], do: [], else: [] },
              },
              policy_order: ["p1"],
            },
          },
        },
        S02: {
          workers: 5, coin: 40, debt: 0, stock: {},
          auto: {
            machine: {
              signals: { s1: mkSig("s1", "s2_flag", "latch", true) },
              policies: {
                p1: { id: "p1", name: "listen_all", version: 1, when: ["and", ["sig", "S00", "need_grain"], ["sig", "S01", "relay_need"], ["sig", "S03", "s3_flag"], ["sig", "S04", "s4_flag"]], do: [], else: [] },
              },
              policy_order: ["p1"],
            },
          },
        },
        S03: { workers: 4, coin: 30, debt: 0, stock: {}, auto: { machine: { signals: { s1: mkSig("s1", "s3_flag", "latch", true) }, policies: {}, policy_order: [] } } },
        S04: { workers: 4, coin: 30, debt: 0, stock: {}, auto: { machine: { signals: { s1: mkSig("s1", "s4_flag", "latch", false) }, policies: {}, policy_order: [] } } },
      },
      buildings: {
        b1: building("b1", "guild hall", { owner: "S00", level: 2, staffed: 2 }),
        b2: building("b2", "house", { owner: "S01", level: 2 }),
      },
    });
    const events: ObserverEvent[] = [
      { ...event("signal_evaluated", "signals", "S00", { signal: "S00/s1", version: 1, value: true, number: null, rose: true, name: "need_grain", kind: "computed" }), eid: "e1" },
      { ...event("signal_evaluated", "signals", "S01", { signal: "S01/s1", version: 1, value: true, number: null, rose: true, name: "relay_need", kind: "computed", reads: [{ kind: "signal", ref: "S00/s1", value: true, value_day: 5, cause_eid: "e1" }] }), eid: "e2" },
      { ...event("policy_fired", "policies", "S01", { policy: "p1", name: "feed_s00", version: 1, trigger: "expr", do: "give", outcome: "applied", reason: "", allowance_left: 2, outflow_value: 10, reads: [{ kind: "signal", ref: "S00/s1", value: true, value_day: 5, cause_eid: "e1" }] }), eid: "e3" },
      { ...event("policy_fired", "policies", "S02", { policy: "p1", name: "listen_all", version: 1, trigger: "expr", do: "give", outcome: "applied", reason: "", allowance_left: 2, outflow_value: 10, reads: [{ kind: "signal", ref: "S01/s1", value: true, value_day: 5, cause_eid: "e2" }] }), eid: "e4" },
      { ...event("policy_fired", "policies", "S03", { policy: "p9", name: "broken_pol", version: 1, trigger: "expr", do: "give", outcome: "refused", reason: "broken", allowance_left: 0, outflow_value: 0, reads: [{ kind: "signal", ref: "S00/s2", value: false, broken: true }] }), eid: "e5" },
      event("wake_gate", "open", "S04", { woke: true, cause: "signal:S00/s1" }),
    ];

    const sigs = extractCitySignals(snapshot, events, PHASES_7);
    // S00 has 5 signals -> capped at 3 beacons, slot 3 clustered with 3 remaining signals; need_grain (fired + external readers) ranks first!
    expect(sigs.beacons.S00).toHaveLength(3);
    expect(sigs.beacons.S00![0]!.name).toBe("need_grain");
    expect(sigs.beacons.S00![2]!.clustered).toBe(3);
    // S02 reads from 4 distinct senders -> capped at 3 receivers, slot 3 is omnidirectional crown!
    expect(sigs.receivers.S02).toHaveLength(3);
    expect(sigs.receivers.S02![2]!.omni).toBe(true);
    expect(sigs.receivers.S02![2]!.senders).toHaveLength(2);
    // Beams cover applied (gold), chain (cyan), wake (white-gold), and broken (red spark).
    const kinds = new Set(sigs.beams.map((b) => b.kind));
    expect(kinds).toEqual(new Set(["applied", "chain", "wake", "broken"]));
    // Multi-hop chain beams stagger sequentially in hop order.
    const chainBeams = sigs.beams.filter((b) => b.kind === "chain");
    expect(chainBeams.length).toBeGreaterThanOrEqual(2);
    expect(chainBeams.some((b) => b.hop >= 1)).toBe(true);

    // Mount on the OUTER-RING Signal Tower hex for every seat (stone tower once Guild Hall built, timber post before then).
    const layout = extendLayout(emptyLayout(seats), Object.values(snapshot.buildings));
    const state = dayState({ day: 5, prev: null, snapshot, events: [], phases: PHASES_7, applied: PHASES_7.length });
    const anchors = cityAnchors(layout, state, state);
    const frame = cityFrame({ layout, anchors, state, signals: sigs });
    const posts = frame.instances.filter((i) => i.model === "craft_signal_post");
    const towers = frame.instances.filter((i) => i.model.startsWith("craft_signal_tower_"));
    // S00 has a L2 Guild Hall -> outer-ring stone Signal Tower; S01..S04 have no guild hall -> outer-ring timber signal post!
    expect(towers).toHaveLength(1);
    expect(posts).toHaveLength(4);
    // Verify EVERY district's Signal Tower / Beacon mount sits strictly in the OUTER RING (`hexDistance === roomOf(layout)`).
    const outerR = roomOf(layout);
    for (const s of seats) {
      const home = homeCell(layout, s)!;
      const [tq, tr] = signalTowerHex(layout, home);
      expect(hexDistance(home.q, home.r, tq, tr)).toBe(outerR);
      const towerPos = hexPosition(tq, tr);
      const bAnchor = anchors.beacon!.get(s)!;
      expect(Math.hypot(bAnchor[0] - towerPos.x, bAnchor[2] - towerPos.z)).toBeLessThan(1.0);
    }
    expect(frame.instances.some((i) => i.model === "craft_beacon_cluster_on")).toBe(true);
    expect(frame.instances.some((i) => i.model === "craft_receiver_crown" || i.model === "craft_receiver_crown_hot")).toBe(true);
    expect(frame.instances.some((i) => i.model === "craft_receiver_horn_hot")).toBe(true);
    // Clickable beacon:<seat> and receiver:<seat> labels with hit & reach emitted cleanly for Signal Tower card.
    const s00BeaconLabel = frame.labels.find((l) => l.key === "beacon:S00");
    expect(s00BeaconLabel).toMatchObject({ kind: "beacon", title: "Agent-1 beacons" });
    expect(s00BeaconLabel!.hit).toBeDefined();
    expect(s00BeaconLabel!.reach).toBeGreaterThan(0.5);
    const s02RecLabel = frame.labels.find((l) => l.key === "receiver:S02");
    expect(s02RecLabel).toMatchObject({ kind: "receiver", title: "Agent-3 receivers" });
    expect(s02RecLabel!.hit).toBeDefined();
    // Winery scale sits naturally (~0.72-0.80x) alongside houses/workshops.
    expect(buildingLook("winery", 0, "w").pieces[0]!.scale).toBeLessThanOrEqual(0.78);
    expect(buildingLook("winery", 2, "w").pieces[0]!.scale).toBeLessThanOrEqual(0.82);
    // Every emitted model is valid.
    const known = new Set([...MODELS, ...CRAFTED_MODELS, "_block", "_pip", "_ring"]);
    for (const inst of frame.instances) expect(known.has(inst.model), `unknown model ${inst.model}`).toBe(true);

    // Passing signals to dayFlows resolves beam world coordinates from anchors.
    const flows = dayFlows(events, PHASES_7, anchors, {}, undefined, [], sigs);
    expect(flows.beams && flows.beams.length).toBe(sigs.beams.length);
    expect(flows.beams!.every((b) => b.from && b.to)).toBe(true);
    expect(flows.signalLinks && flows.signalLinks.length).toBeGreaterThan(0);
  });

  it("mounts real KayKit cargo props per good category, spaces convoys, emits active smoke/sparks only, and throttles map speech bubbles", () => {
    expect(cartCargoForGood("grain")?.model).toBe("sack");
    expect(cartCargoForGood("timber")?.model).toBe("resource_lumber");
    expect(cartCargoForGood("bricks")?.model).toBe("resource_stone");
    expect(cartCargoForGood("wine")?.model).toBe("barrel");
    expect(cartCargoForGood("cloth")?.model).toBe("crate_long_A");
    expect(cartCargoForGood("furniture")?.model).toBe("crate_A_big");
    // Every cargo prop model is a real loaded KayKit GLTF asset in MODELS.
    for (const g of ["grain", "bread", "timber", "clay", "bricks", "wine", "flax", "cloth", "furniture"]) {
      expect(MODELS).toContain(cartCargoForGood(g)!.model);
    }

    const seats = ["S00", "S01", "S02", "S03", "S04", "S05"];
    const bld = {
      b1: building("b1", "bakery", { owner: "S00", staffed: 2 }),
      b2: building("b2", "kiln", { owner: "S01", staffed: 2 }),
      b3: building("b3", "bakery", { owner: "S02", staffed: 0 }), // idle: must emit NO smoke
      b4: building("b4", "kiln", { owner: "S03", staffed: 2 }),   // starved (no output): must emit NO sparks/smoke
    };
    const layout = extendLayout(emptyLayout(seats), Object.values(bld));
    const prodEvents = [
      flow("S00", "production", { cause: "production", item: "bread", qty: 4, building: "b1" }),
      flow("S01", "production", { cause: "production", item: "bricks", qty: 4, building: "b2" }),
    ];
    const state = dayState({ day: 1, prev: null, snapshot: snap({ buildings: bld }), events: prodEvents, phases: PHASES, applied: PHASES.length });
    const anchors = cityAnchors(layout, state, state);
    const points = () => [[0, 0, 0] as const, [10, 0, 0] as const, [20, 0, 0] as const];
    const events = [
      flow("S00", "actions", { cause: "give", item: "grain", qty: -5, counterpart: "S01" }),
      flow("S00", "actions", { cause: "give", item: "timber", qty: -5, counterpart: "S01" }),
      flow("S00", "actions", { cause: "give", item: "wine", qty: -5, counterpart: "S01" }),
    ];
    const f = dayFlows(events, PHASES, anchors, {}, { way: points, cart: (a, b) => `${a}>${b}` });
    const own = f.particles.filter((p) => !p.carried);
    // Consecutive wagons on the same corridor are spaced apart in start time so they don't clip into each other.
    expect(own[1]!.start - own[0]!.start).toBeGreaterThanOrEqual(0.06);
    expect(own[2]!.start - own[1]!.start).toBeGreaterThanOrEqual(0.06);

    // Active bakery + kiln emit smoke/sparks; idle bakery emits none!
    const bubbles = seats.map((s, i) => ({
      seat: s,
      text: `message from ${s}`,
      to: i === 0 ? "all" : "Agent-1",
      byPolicy: i === 2,
      more: i === 4 ? 3 : 0,
      ids: [`m${i}`],
    }));
    const frame = cityFrame({ layout, anchors, state, bubbles, woken: new Set(["S05"]) });
    expect(frame.emitters?.some((e) => e.kind === "smoke")).toBe(true);
    expect(frame.emitters?.some((e) => e.kind === "spark")).toBe(true);
    expect(frame.emitters).toHaveLength(3); // 1 active bakery smoke + 1 active kiln spark + 1 active kiln smoke (0 from idle S02 bakery)
    const shown = frame.labels.filter((l) => l.kind === "bubble");
    expect(shown).toHaveLength(MAX_MAP_BUBBLES);
    expect(shown.some((l) => l.key === "bubble:S05")).toBe(true); // woken speaker prioritized
  });

  it("gives every building meaningful procedural L2/L3 architectural upgrades and distinguishes royal highways from streets", () => {
    const expectModelAt = (type: string, level: number, needle: string) => {
      const models = buildingLook(type, level - 1, "b1").pieces.map((p) => p.model);
      expect(models, `${type} L${level}`).toContain(needle);
    };
    expectModelAt("house", 2, "craft_chimney");
    expectModelAt("house", 4, "craft_fortified_wall");
    expectModelAt("bakery", 2, "craft_granary_silo");
    expectModelAt("weavery", 2, "craft_loom_shed");
    expectModelAt("kiln", 2, "craft_kiln_stack");
    expectModelAt("joinery", 2, "craft_lumber_crane");
    expectModelAt("farm", 3, "craft_granary_silo");
    expectModelAt("flax field", 2, "craft_field_barn");
    expectModelAt("clay pit", 2, "craft_mine_hoist");
    expectModelAt("woodlot", 2, "craft_lumber_crane");
    expectModelAt("guild hall", 3, "craft_guild_hall_L3_red");
    expectModelAt("winery", 3, "craft_winery_L3_red");

    const seats = ["S00", "S01", "S02", "S03"];
    const layout = emptyLayout(seats);
    const trades = addTrades(new Map(), [
      flow("S00", "actions", { cause: "give", item: "bread", qty: -80, counterpart: "S02" }),
      flow("S01", "actions", { cause: "sale", item: "grain", qty: -60, visit: "t1" }),
    ]);
    const tiles = pathTiles(layout, trades, 7);
    expect(tiles.some((t) => t.highway)).toBe(true);
    expect(tiles.some((t) => !t.highway)).toBe(true);
    expect(tiles.some((t) => (t.traffic ?? 0) > 0.3)).toBe(true);
    const state = dayState({ day: 1, prev: null, snapshot: snap({}), events: [], phases: PHASES, applied: 0 });
    const f = cityFrame({ layout, anchors: cityAnchors(layout, state, state, 7), state, paths: tiles });
    expect(f.instances.some((i) => i.model === "craft_road_lantern" || i.model === "craft_milestone")).toBe(true);
  });

  it("restricts shadow casting to tall structures & actors and orders hex picking tiers cleanly", () => {
    for (const caster of [
      "building_home_A_red", "building_castle_red", "craft_guild_hall_L3_blue", "craft_winery_L2_yellow",
      "craft_signal_tower_L2_red", "craft_signal_post", "crypt", "wall_straight", "Tree_1_A_Color1",
      "trees_A_large", "hills_A", "mountain_B", "cart_red_accent", "horse_A", "meeple_red", "ship",
    ]) {
      expect(castsShadow(caster), caster).toBe(true);
    }
    for (const nonCaster of [
      "hex_grass", "hex_road_A", "hex_water", "hex_coast_B", "building_dirt", "building_grain",
      "Grass_1_A_Color1", "Bush_2_A_Color1", "Rock_1_A_Color1", "rock_single_A", "fence_wood_straight",
      "Pallet_Wood_Covered_A", "Gold_Bars_Stack_Small", "barrel", "sack", "crate_A_big", "haybale",
      "craft_wildflowers", "craft_hedgerow", "craft_milestone", "craft_stone_plinth", "_ring", "_block", "_pip",
    ]) {
      expect(castsShadow(nonCaster), nonCaster).toBe(false);
    }
    expect(HEX_PICK_TIER.beacon).toBeLessThan(HEX_PICK_TIER.pawn);
    expect(HEX_PICK_TIER.pawn).toBeLessThan(HEX_PICK_TIER.building);
    expect(HEX_PICK_TIER.building).toBeLessThan(HEX_PICK_TIER.pile);
    expect(HEX_PICK_TIER.pile).toBeLessThan(HEX_PICK_TIER.district);
    expect(HEX_PICK_TIER.district).toBeLessThan(HEX_PICK_TIER.path);
    expect(HEX_PICK_TIER.path).toBeLessThan(HEX_PICK_TIER.annex);
    expect(HEX_PICK_TIER.path).toBeLessThan(HEX_PICK_TIER.stack);
  });
});
