// What the scene draws, as plain lists of model instances, labels and anchors. Pure functions of the layout and the
// city's state (`state.ts`), so they are tested without a GPU. They apply no game rule.
//
//   staticFrame   the land: the settlement's hexes, the market, the yards, the gate, and the landscape around
//                 them (`land.ts`); fixed while the layout is the same
//   cityAnchors   where flows start and end on one day: fixed for the day
//   cityFrame     buildings, commissions, trader stalls, stockpiles, district blocks and labels at one moment
//   fitPoints     the ground points the camera frames

import { agentName } from "../names";
import { gateHexes, landscape, type PathTile } from "./land";
import { bounds, byId, CELL_REACH, groundTiles, HEX, hexPosition, homeCell, idNumber, yardPosition, type Bounds,
  type Cell, type CityLayout } from "./layout";
import { BADGED, buildingLook, CART_MODEL, CRATE_MODELS, DRESSING_MODELS, FENCE_MODEL, FLAG_MODEL, idHash, inRoof, knownType,
  look, MARKET_MODEL, mix, typeName, PILES, pileStep, ROOF_COLOR, roofOf, seatColor, SITE_MODEL, TILE_MODEL, TRADER_MODELS, YARD_MODEL,
  type Gain, type Roof } from "./looks";
import { buildingStatus, type DayState } from "./state";

export type Layer = "always" | "near";

export interface Instance {
  model: string;
  x: number;
  y: number;
  z: number;
  rot: number; // quarter turns about the vertical axis
  scale: number;
  tint: number;
  gain?: Gain; // multiplies the tint; a part may be above 1
  ghost: boolean; // translucent: a trader who has not opened yet
  layer: Layer; // "near": hidden when zoomed out to the district blocks
}

export interface Label {
  key: string;
  kind: "district" | "annex" | "order" | "plaza" | "trader" | "building";
  x: number;
  y: number;
  z: number;
  color: number | null;
  title: string;
  detail: string;
  asleep?: boolean; // districts: the seat sleeps on this day
}

/** Far zoom: a district as one hexagonal block. `size` is the distance from its middle to a corner. */
export interface Block { seat: string; x: number; z: number; size: number; height: number; tint: number }
export interface Scaffold { x: number; z: number; height: number }
export interface Pip { x: number; y: number; z: number }
/** A goods icon that floats over a pile whose model does not show the good. */
export interface Badge { x: number; y: number; z: number; item: string }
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
  badges: Badge[];
  labels: Label[];
  warnings: string[];
  counts: { buildings: number; constructing: number; idle: number; starved: number };
}

const GREY = 0x8d8d8d;
export const STARVED = 0xb3261e; // the theme's --fail red: nothing else in the city is red
const SLEEPY = 0xa9adb5; // a sleeping district is washed towards this
const CLAY = 0xd6b088;
/** A district's far-zoom block: mud brick, with a little of the seat's hue so neighbours differ. */
const earth = (seatIndex: number) => mix(seatColor(seatIndex), CLAY, 0.68);

// The pack's grass is a bright yellow-green. These pull it towards the warm, dry land of the clay palette.
const MEADOW: Gain = [0.93, 0.82, 1.0];
const DISTRICT: Gain = [1.0, 0.87, 1.2];
const PLAZA: Gain = [1.08, 0.9, 1.6];
// The land around the settlement is paler and greyer than the settlement, so the settlement stays the focus.
const OUTLAND: Gain = [0.98, 0.9, 1.8];
const WATER: Gain = [1.5, 1.15, 0.8];
const DRESSING = 0xf2eee2;
const RIVER: Gain = [0.98, 0.9, 1.25];
const WEAR: readonly Gain[] = [[0.93, 0.82, 1.0], [0.86, 0.74, 0.9], [0.78, 0.65, 0.8]]; // a path darkens with trade

export const BLOCK_BASE = 0.6, BLOCK_PER_WORKER = 0.2; // far zoom: a district block's height
const BLOCK_SIZE = CELL_REACH + 0.7 * HEX;
const tier = (level: number) => Math.max(0, Math.min(2, Math.round(level) - 1));

const sum = (r: Record<string, number> | undefined) => Object.values(r ?? {}).reduce((a, b) => a + b, 0);
const putter = (instances: Instance[]) => (model: string, x: number, y: number, z: number, more: Partial<Instance> = {}) =>
  instances.push({ model, x, y, z, rot: 0, scale: 1, tint: 0xffffff, ghost: false, layer: "near", ...more });

/** The city gate, where traders stand: on the east edge of the meadow. Decoration, like every position. */
export function gatePoint(layout: CityLayout): Point {
  const at = hexPosition(...gateHexes(layout)[0]!);
  return [at.x, 0.6, at.z];
}

/** The world rectangle the camera may pan over: the city and its meadow. */
export function viewBounds(layout: CityLayout): Bounds {
  return bounds(layout);
}

/** Points around every district, the plaza and the gate: what the camera fits on the stage. */
export function fitPoints(layout: CityLayout): [number, number][] {
  const reach = CELL_REACH + 1.2 * HEX, out: [number, number][] = [];
  for (const c of layout.cells) {
    for (let i = 0; i < 12; i++) out.push([c.x + reach * Math.cos((i * Math.PI) / 6), c.z + reach * Math.sin((i * Math.PI) / 6)]);
  }
  const gate = gatePoint(layout);
  out.push([gate[0] + HEX, gate[2] - 2 * HEX], [gate[0] + HEX, gate[2] + 2 * HEX]);
  return out;
}

const groundGain = (kind: string): Gain => (kind === "meadow" || kind === "lane" ? MEADOW : kind === "plaza" ? PLAZA : DISTRICT);

/** `seed` picks the landscape around the settlement: the same seed, the same land. */
export function staticFrame(layout: CityLayout, seed = 0): Instance[] {
  const instances: Instance[] = [];
  const put = putter(instances);
  for (const t of groundTiles(layout)) {
    put(TILE_MODEL, t.x, 0, t.z, { layer: "always", gain: groundGain(t.kind) });
    if (t.kind === "yard") put(YARD_MODEL, t.x, 0.01, t.z);
  }
  for (const p of landscape(layout, seed).pieces) {
    put(p.model, p.x, p.y, p.z, { rot: (p.turn * 2) / 3, scale: p.scale, layer: p.near ? "near" : "always",
      ...(p.model.startsWith("hex_river") ? { gain: RIVER } : p.tone === "grass" ? { gain: OUTLAND } : p.tone === "water" ? { gain: WATER } : { tint: DRESSING }) });
  }
  const plaza = layout.cells[0]!;
  put(MARKET_MODEL, plaza.x, 0, plaza.z, { scale: 1.3 });
  put(CART_MODEL, plaza.x + 1.25, 0, plaza.z - 0.5, { scale: 2, rot: 1.4 }); // quiet dressing
  const gate = gatePoint(layout);
  put(YARD_MODEL, gate[0], 0.01, gate[2], { layer: "always" });
  return instances;
}

/** A seat's roof colour and shade: every roofed building it owns is built in them. Decoration, from its home district. */
export function seatRoof(layout: CityLayout, seat: string): { roof: Roof; shade: number; swatch: number } | null {
  const home = homeCell(layout, seat);
  if (!home) return null;
  const { roof, shade } = roofOf(home.gx, home.gz);
  const part = (s: number) => Math.round((((ROOF_COLOR[roof] >> s) & 255) * ((shade >> s) & 255)) / 255);
  return { roof, shade, swatch: (part(16) << 16) | (part(8) << 8) | part(0) };
}

function topOf(b: { type: string; level: number }): number {
  return look(b.type).height[tier(b.level)]!;
}

/**
 * The day's flow anchors, from the states at its start and its end: a building demolished today and one placed today
 * both have one. Commissions stand on a ring around the market, in order of ID.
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
    order.set(id, [plazaCell.x + r * Math.cos(a), 0.02, plazaCell.z + r * Math.sin(a)]);
  });
  const gate = gatePoint(layout);
  const visits = [...new Set([...start.visits, ...end.visits].map((v) => v.visit.id))].sort(byId);
  const stands = gateHexes(layout, visits.length).map((h) => hexPosition(h[0], h[1]));
  const stall = new Map<string, Point>(visits.map((id, i) => [id, [stands[i]!.x, 0.6, stands[i]!.z]]));
  return { building, district, order, stall, plaza: [plazaCell.x, 0.4, plazaCell.z], gate, crate: ids.length > 16 ? 1.5 : 2.4 };
}

const PILE_ORDER = Object.keys(PILES);

/**
 * Where a district's piles stand, on its yard hex: [x, z, scale] for each. Up to four piles stand two by two; more
 * stand three by three, smaller.
 */
function yardSpots(home: Cell, n: number): [number, number, number][] {
  const at = yardPosition(home);
  const side = n <= 4 ? 2 : 3, gap = n <= 4 ? 0.72 : 0.5, k = n <= 4 ? 0.75 : 0.52;
  return Array.from({ length: n }, (_, i) => [at.x + ((i % side) - (side - 1) / 2) * gap, at.z + (Math.floor(i / side) - (side - 1) / 2) * gap, k]);
}

/**
 * `asleep`: the seats that sleep on this day; their districts are washed out a little. `plain`: the main view, which
 * leaves out the worker pips and the grey of idle buildings (the counts still have them). `holdings`: what each seat
 * holds at this moment, by good (coin included); each good held is one pile in the district's yard. `paths`: the
 * road tiles of the paths worn so far (`land.ts`).
 */
export function cityFrame(input: { layout: CityLayout; anchors: Anchors; state: DayState; asleep?: ReadonlySet<string>;
  plain?: boolean; holdings?: Readonly<Record<string, Readonly<Record<string, number>>>>; paths?: readonly PathTile[] }): CityFrame {
  const { layout, anchors, state, asleep, plain = false, holdings, paths } = input;
  const badges: Badge[] = [];
  const instances: Instance[] = [];
  const blocks: Block[] = [];
  const scaffolds: Scaffold[] = [];
  const pips: Pip[] = [];
  const labels: Label[] = [];
  const warnings: string[] = [];
  const counts = { buildings: 0, constructing: 0, idle: 0, starved: 0 };
  const put = putter(instances);

  // Paths: a road tile, just above the grass hex it lies on. It shows at every zoom.
  for (const p of paths ?? []) put(p.model, p.x, 0.05, p.z, { rot: (p.turn * 2) / 3, gain: WEAR[p.wear], layer: "always" });

  // Commissions: crates on a ring around the market.
  const k = anchors.crate / 2.4, crate = anchors.crate * 0.9;
  const bright: Gain = [1.7, 1.7, 1.7]; // the crates are dark wood: lift them so the state colour reads
  for (const o of state.orders) {
    const at = anchors.order.get(o.id);
    if (!at) continue;
    const tint = o.status === "open" ? 0xffd66b : o.status === "settled" ? 0x8fd08f : GREY;
    put(CRATE_MODELS[0], at[0] - 0.14 * k, at[1], at[2], { scale: crate, tint, gain: bright });
    put(CRATE_MODELS[1], at[0] + 0.2 * k, at[1], at[2] + 0.14 * k, { scale: crate, tint, gain: bright, rot: 1 });
    labels.push({ key: `order:${o.id}`, kind: "order", x: at[0], y: at[1] + 0.9, z: at[2], color: tint, title: "Commission",
      detail: `${o.status} · due day ${o.deadline} · ${sum(o.delivered)} of ${sum(o.basket)} delivered` });
  }
  labels.push({ key: "plaza", kind: "plaza", x: anchors.plaza[0], y: 2, z: anchors.plaza[2], color: null, title: "Commissions",
    detail: `${state.orders.filter((o) => o.status === "open").length} open` });

  // Traders: a tent at the gate, translucent until the visit opens; then its crate and wheelbarrow stand beside it.
  for (const { visit: v, open } of state.visits) {
    const at = anchors.stall.get(v.id) ?? anchors.gate;
    put(TRADER_MODELS.tent, at[0], 0, at[2], { scale: 2.2, ghost: !open, layer: "always" });
    if (open) {
      put(TRADER_MODELS.crate, at[0] - 0.75, 0, at[2] + 0.35, { scale: 2, layer: "always" });
      put(TRADER_MODELS.barrow, at[0] - 0.2, 0, at[2] + 0.85, { scale: 1.8, layer: "always", rot: 1 });
    }
    const when = open ? `open${v.close === null ? "" : ` to day ${v.close}`}` : `opens day ${v.open ?? "?"}`;
    const left = (g: string) => (v.quota[g] === undefined ? "" : !v.sold ? ` (quota ${v.quota[g]})`
      : v.quota[g]! <= (v.sold[g] ?? 0) ? ` (sold out, quota ${v.quota[g]})` : ` (${v.quota[g]! - (v.sold[g] ?? 0)} of ${v.quota[g]} left)`);
    const buys = Object.entries(v.price).map(([g, p]) => `${g} at ${p}${left(g)}`);
    labels.push({ key: `trader:${v.id}`, kind: "trader", x: at[0], y: 1.6, z: at[2], color: null, title: "Trader",
      detail: `${when} · ${buys.length ? `buys ${buys.join(", ")}` : "its announcement was not read"}` });
  }

  // Buildings, each on its hex. The model says what the building does; its size and props say its level.
  const per: Record<string, { n: number; idle: number; starved: number }> = {};
  const roofs = new Map(layout.seats.map((s) => [s, seatRoof(layout, s)]));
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
    const building = b.pending === "build";
    const idle = !building && (lk.kind === "house" ? b.active === 0 : b.staffed === 0);
    const starved = !building && b.starved;
    const seat = per[b.owner] ??= { n: 0, idle: 0, starved: 0 };
    seat.n++;
    if (building) counts.constructing++;
    else if (idle || starved) seat.idle++;
    if (idle) counts.idle++;
    if (starved) {
      counts.starved++;
      seat.starved++;
    }
    const sleeps = asleep?.has(b.owner) ?? false;
    const mine = roofs.get(b.owner), shade = mine?.shade ?? 0xffffff;
    const tint = starved ? mix(0xffffff, STARVED, 0.75) : idle && !plain ? mix(0xffffff, GREY, 0.75)
      : sleeps ? mix(shade, SLEEPY, 0.4) : shade; // a tint multiplies: a light grey is a gentle wash
    const height = topOf(b);
    if (building) put(SITE_MODEL, plot.x, 0, plot.z, { scale: 1.25, tint, rot: idNumber(b.id) % 4 });
    else {
      // The building's variant and turn come from its ID, so it keeps its look. A sixth of a turn is 2/3 of a quarter.
      const { pieces, turn } = buildingLook(b.type, tier(b.level), b.id);
      pieces.forEach((p, i) => {
        put(inRoof(p.model, mine?.roof ?? "red"), plot.x + (p.dx ?? 0), p.dy ?? 0, plot.z + (p.dz ?? 0),
          { scale: p.scale, rot: i === 0 ? (turn * 2) / 3 : p.rot ?? 0, tint, gain: p.gain });
      });
      // Quiet dressing, picked by the building's ID: a fence on three sides of some fields, a sack or a barrel
      // behind some workshops. Decoration only.
      const h = idHash(b.id);
      if ((b.type === "farm" || b.type === "flax field") && (h >>> 16) % 2 === 0) {
        for (let side = 0; side < 3; side++) put(FENCE_MODEL, plot.x, 0, plot.z, { scale: 0.93, rot: ((((h >>> 20) % 6) + side) * 2) / 3 });
      } else if (lk.kind === "processor" && (h >>> 16) % 3 === 0) {
        put(DRESSING_MODELS[(h >>> 20) % 2]!, plot.x - 0.72, 0, plot.z - 0.28, { scale: 2.6, rot: (h >>> 22) % 4 });
      }
    }
    if (b.pending) scaffolds.push({ x: plot.x, z: plot.z, height: Math.max(height, 1.2) });
    // What a pointer on the building says. The label shows only when the building is pointed at or selected.
    labels.push({ key: `building:${b.id}`, kind: "building", x: plot.x, y: height * 0.55, z: plot.z, color: mine?.swatch ?? null,
      title: typeName(b.type), detail: `${agentName(b.owner)} · level ${b.level} · ${buildingStatus(b)}` });
    if (lk.kind !== "house" && !building && !plain) {
      for (let i = 0; i < b.staffed; i++) {
        pips.push({ x: plot.x - 0.5 + (i % 6) * 0.2, y: height + 0.25 + Math.floor(i / 6) * 0.2, z: plot.z + 0.5 });
      }
    }
  }
  if (noPlot) warnings.push(`${noPlot} buildings have no plot and are not drawn (their owner is not a seat of this run).`);
  if (unknownTypes.size) {
    warnings.push(`Building types this viewer does not know, drawn as a well: ${[...unknownTypes].sort().join(", ")}.`);
  }

  // Districts: the far-zoom blocks (height: workers) and the labels.
  layout.seats.forEach((seat, i) => {
    const color = roofs.get(seat)?.swatch ?? seatColor(i);
    const s = state.seats[seat];
    const mine = per[seat] ?? { n: 0, idle: 0, starved: 0 };
    const sleeps = asleep?.has(seat) ?? false;
    const off = plain ? mine.starved : mine.idle;
    // Far zoom. Main view: the block turns red with the share of starved buildings. Advanced: grey with idle or starved.
    const share = mine.n ? off / mine.n : 0;
    const body = sleeps ? mix(earth(i), SLEEPY, 0.75) : earth(i);
    const block = { seat, size: BLOCK_SIZE, height: BLOCK_BASE + BLOCK_PER_WORKER * (s?.workers ?? 0),
      tint: plain ? mix(body, STARVED, 0.8 * share) : mix(body, GREY, 0.85 * share) };
    for (const c of layout.cells) {
      if (c.owner !== seat) continue;
      blocks.push({ x: c.x, z: c.z, ...block });
      if (c.ordinal > 0) {
        labels.push({ key: `annex:${seat}:${c.ordinal}`, kind: "annex", x: c.x, y: 1, z: c.z, color, title: `${agentName(seat)} +${c.ordinal}`,
          detail: "" });
      }
    }
    const parts = [`${mine.n} buildings`];
    if (mine.idle) parts.push(`${mine.idle} idle or starved`);
    if (s) parts.push(`${s.workers} workers`, `money ${s.money}`, `stock ${s.stock}`);
    else parts.push("no seat data");
    const home = anchors.district.get(seat)!;
    labels.push({ key: `district:${seat}`, kind: "district", x: home[0], y: 2.2, z: home[2], color, title: agentName(seat),
      detail: parts.join(" · "), asleep: sleeps });
    const roof = roofs.get(seat);
    if (roof) put(FLAG_MODEL(roof.roof), home[0] - 0.62, 0, home[2] + 0.5, { scale: 2.6 }); // the seat's flag, on its home hex
  });

  // Stockpiles: a yard per district, one pile for each good the seat holds. The pile's model steps with the quantity.
  if (holdings) {
    for (const seat of layout.seats) {
      const home = homeCell(layout, seat);
      const held = PILE_ORDER.filter((g) => (holdings[seat]?.[g] ?? 0) >= 1);
      if (!home || !held.length) continue;
      const spots = yardSpots(home, held.length);
      held.forEach((g, i) => {
        const pile = PILES[g]![pileStep(holdings[seat]![g]!)];
        const [x, z, size] = spots[i]!;
        put(pile.model, x, 0.03 + (pile.lift ?? 0) * pile.scale * size, z, { scale: pile.scale * size, rot: g === "timber" ? 1 : 0 });
        if (BADGED.has(g)) badges.push({ x, y: 0.03 + 0.7 * size, z, item: g });
      });
    }
  }

  const strangers = Object.keys(state.seats).filter((s) => !layout.seats.includes(s));
  if (strangers.length) warnings.push(`Seats in the snapshot but not in the manifest, not drawn: ${strangers.sort().join(", ")}.`);

  return { instances, blocks, scaffolds, pips, badges, labels, warnings, counts };
}
