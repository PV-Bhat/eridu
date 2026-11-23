// What the scene draws, as plain lists of model instances, labels and anchors. Pure functions of the layout and the
// city's state (`state.ts`), so they are tested without a GPU. They apply no game rule.
//
//   staticFrame   roads, ground, plaza and gate: fixed while the layout is the same
//   cityAnchors   where flows start and end on one day: fixed for the day
//   cityFrame     buildings, commissions, trader stalls, district blocks and labels at one moment

import { bounds, byId, homeCell, idNumber, PLOTS_PER_CELL, roadTiles, slotPosition, TILE, CELL_PLOTS, type Bounds,
  type CityLayout, type RoadTile } from "./layout";
import { FAMILY_COLOR, knownType, look, mix, MODEL_HEIGHT, seatColor } from "./looks";
import type { DayState } from "./state";

export type Layer = "always" | "near";

export interface Instance {
  model: string;
  x: number;
  y: number;
  z: number;
  rot: number; // quarter turns about the vertical axis
  scale: number;
  tint: number;
  ghost: boolean; // translucent: under construction, or a trader who has not opened yet
  layer: Layer; // "near": hidden when zoomed out to the district blocks
}

export interface Label {
  key: string;
  kind: "district" | "annex" | "order" | "plaza" | "trader";
  x: number;
  y: number;
  z: number;
  color: number | null;
  title: string;
  detail: string;
}

export interface Block { x: number; z: number; size: number; height: number; tint: number }
export interface Scaffold { x: number; z: number; height: number }
export interface Pip { x: number; y: number; z: number }
export type Point = readonly [number, number, number];

export interface Anchors {
  building: Map<string, Point>; // the top of every building that stands at some moment of the day
  district: Map<string, Point>;
  order: Map<string, Point>; // every commission open at some moment of the day
  stall: Map<string, Point>; // every trader visit announced or open at some moment of the day
  plaza: Point;
  gate: Point;
  crate: number; // scale of a commission's crates: smaller when the plaza is full
}

export interface CityFrame {
  instances: Instance[];
  blocks: Block[];
  scaffolds: Scaffold[];
  pips: Pip[];
  labels: Label[];
  warnings: string[];
  counts: { buildings: number; constructing: number; idle: number; starved: number };
}

const GREY = 0x8d8d8d;
export const STARVED = 0xb5372b;
export const BLOCK_BASE = 0.6, BLOCK_PER_WORKER = 0.2; // far zoom: a district block's height
const tier = (level: number) => Math.max(0, Math.min(2, Math.round(level) - 1));
const PROP_SPOTS: readonly (readonly [number, number])[] = [
  [-0.55, -0.55], [0, -0.55], [0.55, -0.55], [-0.55, 0], [0, 0], [0.55, 0], [-0.55, 0.55], [0, 0.55], [0.55, 0.55],
];

// How the pack's road pieces must turn to join their neighbours (mask: 1 north, 2 east, 4 south, 8 west).
const ROAD_ROT: Record<string, Record<number, number>> = {
  straight: { 5: 0, 1: 0, 4: 0, 10: 1, 2: 1, 8: 1, 0: 0 },
  corner: { 6: 0, 12: 3, 9: 2, 3: 1 },
  tsplit: { 14: 0, 13: 3, 11: 2, 7: 1 },
  junction: { 15: 0 },
};

function road(t: RoadTile): Instance {
  return { model: `road_${t.kind}`, x: t.x, y: 0, z: t.z, rot: ROAD_ROT[t.kind]?.[t.mask] ?? 0, scale: 1,
    tint: 0xffffff, ghost: false, layer: "always" };
}

const sum = (r: Record<string, number> | undefined) => Object.values(r ?? {}).reduce((a, b) => a + b, 0);
const putter = (instances: Instance[]) => (model: string, x: number, y: number, z: number, more: Partial<Instance> = {}) =>
  instances.push({ model, x, y, z, rot: 0, scale: 1, tint: 0xffffff, ghost: false, layer: "near", ...more });

/** The city gate, where traders stand: just outside the city, level with the plaza. Decoration, like every position. */
export function gatePoint(layout: CityLayout): Point {
  return [bounds(layout).maxX + 2 * TILE, 0.6, layout.cells[0]!.z];
}

/** The world rectangle the camera frames: the city and its gate. */
export function viewBounds(layout: CityLayout): Bounds {
  const b = bounds(layout);
  return { ...b, maxX: b.maxX + 4 * TILE };
}

export function staticFrame(layout: CityLayout): Instance[] {
  const instances: Instance[] = [];
  const put = putter(instances);

  // Roads, with a parked car now and then (decoration).
  roadTiles(layout).forEach((t) => {
    instances.push(road(t));
    const pick = ((t.tx * 73856093) ^ (t.tz * 19349663)) >>> 0;
    if (t.kind === "straight" && pick % 13 === 0) {
      const along = t.mask === 5 || t.mask === 1 || t.mask === 4; // the road runs north to south
      const flip = (pick >>> 4) % 2 === 1;
      put(["car_sedan", "car_taxi", "car_hatchback"][(pick >>> 8) % 3]!, t.x + (along ? (flip ? 0.45 : -0.45) : 0), 0.1,
        t.z + (along ? 0 : flip ? 0.45 : -0.45), { rot: (along ? 0 : 1) + (flip ? 2 : 0) });
    }
  });

  // The ground of every plot. District plots sit a little low, so a building's own base covers them.
  for (const c of layout.cells) {
    const tint = c.owner === null ? 0xf3ead2 : mix(seatColor(layout.seats.indexOf(c.owner)), 0xffffff, 0.45);
    for (let s = 0; s < PLOTS_PER_CELL; s++) {
      const p = slotPosition(c, s);
      if (c.owner === null) put("base", p.x, 0, p.z, { tint, layer: "always" });
      else put("base", p.x, -0.03, p.z, { tint });
    }
  }

  // Plaza furniture and the gate.
  const plaza = layout.cells[0]!;
  put("watertower", plaza.x, 0.1, plaza.z, { scale: 2.2 });
  for (const [i, [dx, dz]] of ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).entries()) {
    put("bench", plaza.x + dx * 1.3, 0.1, plaza.z + dz * 1.3, { rot: i, scale: 1.6 });
    put("streetlight", plaza.x + dx * 3.6, 0.1, plaza.z + dz * 3.6, { rot: i, scale: 1.4 });
    put("bush", plaza.x + dx * 0.7, 0.1, plaza.z + dz * 0.7, { scale: 1.6 });
  }
  const gate = gatePoint(layout);
  for (const dz of [-TILE, 0, TILE]) put("base", gate[0], 0, gate[2] + dz, { tint: 0xe2d3ad, layer: "always" });
  for (const dz of [-1.5 * TILE, 1.5 * TILE]) put("streetlight", gate[0] - TILE / 2, 0, gate[2] + dz, { scale: 1.4 });
  return instances;
}

function topOf(b: { type: string; level: number }): number {
  const lk = look(b.type);
  return lk.kind === "extractor" ? 0.1 + lk.prop!.scale * 0.38 : MODEL_HEIGHT[lk.models[tier(b.level)]!] ?? 2;
}

/**
 * The day's flow anchors, from the states at its start and its end: a building demolished today and one placed today
 * both have one. Commissions stand on a ring around the plaza, in order of ID.
 */
export function cityAnchors(layout: CityLayout, start: DayState, end: DayState): Anchors {
  const building = new Map<string, Point>();
  for (const b of [...start.buildings.values(), ...end.buildings.values()]) {
    const plot = layout.plots.get(b.id);
    if (plot) building.set(b.id, [plot.x, topOf(b), plot.z]);
  }
  const district = new Map<string, Point>();
  for (const seat of layout.seats) {
    const home = homeCell(layout, seat)!;
    district.set(seat, [home.x, 0.6, home.z]);
  }
  const plazaCell = layout.cells[0]!;
  const ids = [...new Set([...start.orders, ...end.orders].map((o) => o.id))].sort(byId);
  const order = new Map<string, Point>();
  ids.forEach((id, i) => {
    // The outer ring holds 34, the most the rules allow at N = 50; any more go on an inner ring.
    const inner = i >= 34;
    const n = inner ? Math.max(12, ids.length - 34) : Math.max(12, Math.min(34, ids.length));
    const a = (2 * Math.PI * (inner ? i - 34 : i)) / n, r = inner ? 2.3 : 3.3;
    order.set(id, [plazaCell.x + r * Math.cos(a), 0.1, plazaCell.z + r * Math.sin(a)]);
  });
  const gate = gatePoint(layout);
  const visits = [...new Set([...start.visits, ...end.visits].map((v) => v.visit.id))].sort(byId);
  const stall = new Map<string, Point>(visits.map((id, i) => [id, [gate[0], 0.6, gate[2] + (i - (visits.length - 1) / 2) * 5]]));
  return { building, district, order, stall, plaza: [plazaCell.x, 0.4, plazaCell.z], gate, crate: ids.length > 16 ? 1.5 : 2.4 };
}

export function cityFrame(input: { layout: CityLayout; anchors: Anchors; state: DayState }): CityFrame {
  const { layout, anchors, state } = input;
  const instances: Instance[] = [];
  const blocks: Block[] = [];
  const scaffolds: Scaffold[] = [];
  const pips: Pip[] = [];
  const labels: Label[] = [];
  const warnings: string[] = [];
  const counts = { buildings: 0, constructing: 0, idle: 0, starved: 0 };
  const put = putter(instances);

  // Commissions: crates on the plaza ring.
  const k = anchors.crate / 2.4;
  for (const o of state.orders) {
    const at = anchors.order.get(o.id);
    if (!at) continue;
    const tint = o.status === "open" ? 0xffd66b : o.status === "settled" ? 0x8fd08f : GREY;
    put("box_A", at[0] - 0.2 * k, at[1], at[2], { scale: anchors.crate, tint });
    put("box_B", at[0] + 0.35 * k, at[1], at[2] + 0.2 * k, { scale: anchors.crate, tint, rot: 1 });
    labels.push({ key: `order:${o.id}`, kind: "order", x: at[0], y: at[1] + 0.9, z: at[2], color: tint, title: `${o.id} ${o.status}`,
      detail: `due day ${o.deadline} · ${sum(o.delivered)} of ${sum(o.basket)} delivered` });
  }
  labels.push({ key: "plaza", kind: "plaza", x: anchors.plaza[0], y: 2, z: anchors.plaza[2], color: null, title: "Commissions",
    detail: `${state.orders.filter((o) => o.status === "open").length} open` });

  // Traders: a wagon at the gate, translucent until the visit opens.
  for (const { visit: v, open } of state.visits) {
    const at = anchors.stall.get(v.id) ?? anchors.gate;
    put("car_stationwagon", at[0], 0.1, at[2], { scale: 1.5, ghost: !open, layer: "always", rot: 1 });
    if (open) {
      put("box_A", at[0] - 1.3, 0.1, at[2] - 0.4, { scale: 2.4, tint: 0xffd66b, layer: "always" });
      put("box_B", at[0] - 1.3, 0.1, at[2] + 0.4, { scale: 2.4, tint: 0xffd66b, layer: "always" });
    }
    const when = open ? `open${v.close === null ? "" : ` to day ${v.close}`}` : `opens day ${v.open ?? "?"}`;
    const left = (g: string) => (v.quota[g] === undefined ? "" : !v.sold ? ` (quota ${v.quota[g]})`
      : v.quota[g]! <= (v.sold[g] ?? 0) ? ` (sold out, quota ${v.quota[g]})` : ` (${v.quota[g]! - (v.sold[g] ?? 0)} of ${v.quota[g]} left)`);
    const buys = Object.entries(v.price).map(([g, p]) => `${g} at ${p}${left(g)}`);
    labels.push({ key: `trader:${v.id}`, kind: "trader", x: at[0], y: 1.6, z: at[2], color: null, title: `Trader ${v.id} ${when}`,
      detail: buys.length ? `buys ${buys.join(", ")}` : "its announcement was not read" });
  }

  // Buildings, on their plots.
  const per: Record<string, { n: number; idle: number }> = {};
  const unknownTypes = new Set<string>();
  let noPlot = 0;
  for (const b of [...state.buildings.values()].sort((a, c) => byId(a.id, c.id))) {
    const plot = layout.plots.get(b.id);
    if (!plot) {
      noPlot++;
      continue;
    }
    counts.buildings++;
    const lk = look(b.type);
    if (!knownType(b.type)) unknownTypes.add(b.type);
    const ghost = b.pending === "build";
    const idle = !ghost && (lk.kind === "house" ? b.active === 0 : b.staffed === 0);
    const starved = !ghost && b.starved;
    const seat = per[b.owner] ??= { n: 0, idle: 0 };
    seat.n++;
    if (ghost) counts.constructing++;
    else if (idle || starved) seat.idle++;
    if (idle) counts.idle++;
    if (starved) counts.starved++;
    const dull = (c: number, t: number) => (starved ? mix(c, STARVED, 0.6) : idle ? mix(c, GREY, t) : c);
    const height = topOf(b);
    if (lk.kind === "extractor") {
      put("base", plot.x, 0, plot.z, { tint: dull(mix(FAMILY_COLOR[lk.family], 0xffffff, 0.35), 0.6), ghost });
      const prop = lk.prop!;
      const n = Math.min(PROP_SPOTS.length, 3 * (tier(b.level) + 1));
      for (let i = 0; i < n; i++) {
        const [dx, dz] = PROP_SPOTS[i]!; // a row of three per level
        put(prop.model, plot.x + dx, 0.1, plot.z + dz, { scale: prop.scale, tint: dull(prop.tint, 0.6), ghost, rot: (idNumber(b.id) + i) % 4 });
      }
    } else {
      const base = lk.kind === "house" ? 0xffffff : mix(FAMILY_COLOR[lk.family], 0xffffff, 0.4);
      put(lk.models[tier(b.level)]!, plot.x, 0, plot.z, { tint: dull(base, 0.7), ghost });
    }
    if (b.pending) scaffolds.push({ x: plot.x, z: plot.z, height: Math.max(height, 1.2) + 0.4 });
    if (lk.kind !== "house" && !ghost) {
      for (let i = 0; i < b.staffed; i++) {
        pips.push({ x: plot.x - 0.6 + (i % 6) * 0.24, y: height + 0.3 + Math.floor(i / 6) * 0.26, z: plot.z + 0.6 });
      }
    }
  }
  if (noPlot) warnings.push(`${noPlot} buildings have no plot and are not drawn (their owner is not a seat of this run).`);
  if (unknownTypes.size) {
    warnings.push(`Building types this viewer does not know, drawn as a plain block: ${[...unknownTypes].sort().join(", ")}.`);
  }

  // Districts: the far-zoom blocks (height: workers; greyer: more of its buildings idle or starved) and the labels.
  layout.seats.forEach((seat, i) => {
    const color = seatColor(i);
    const s = state.seats[seat];
    const mine = per[seat] ?? { n: 0, idle: 0 };
    const block = { size: CELL_PLOTS * TILE, height: BLOCK_BASE + BLOCK_PER_WORKER * (s?.workers ?? 0),
      tint: mix(color, GREY, mine.n ? (0.85 * mine.idle) / mine.n : 0) };
    for (const c of layout.cells) {
      if (c.owner !== seat) continue;
      blocks.push({ x: c.x, z: c.z, ...block });
      if (c.ordinal > 0) {
        labels.push({ key: `annex:${seat}:${c.ordinal}`, kind: "annex", x: c.x, y: 1, z: c.z, color, title: `${seat} +${c.ordinal}`,
          detail: "" });
      }
    }
    const parts = [`${mine.n} buildings`];
    if (mine.idle) parts.push(`${mine.idle} idle or starved`);
    if (s) parts.push(`${s.workers} workers`, `money ${s.money}`, `stock ${s.stock}`);
    else parts.push("no seat data");
    const home = anchors.district.get(seat)!;
    labels.push({ key: `district:${seat}`, kind: "district", x: home[0], y: 1, z: home[2], color, title: seat, detail: parts.join(" · ") });
  });
  const strangers = Object.keys(state.seats).filter((s) => !layout.seats.includes(s));
  if (strangers.length) warnings.push(`Seats in the snapshot but not in the manifest, not drawn: ${strangers.sort().join(", ")}.`);

  return { instances, blocks, scaffolds, pips, labels, warnings, counts };
}
