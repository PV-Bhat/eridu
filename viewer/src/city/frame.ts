// What the scene draws, as plain lists of model instances, labels and anchors. Pure functions of the layout and the
// city's state (`state.ts`), so they are tested without a GPU. They apply no game rule.
//
//   staticFrame   the land: the settlement's hexes, the plaza, the yards, the harbour, and the hexagonal landscape
//                 around them (`land.ts`); fixed while the layout is the same
//   cityAnchors   where flows start and end on one day: fixed for the day
//   cityFrame     buildings, commissions, trader ships, stockpiles, district blocks, pawns, banners and labels
//   fitPoints     the ground points the camera frames

import { agentName } from "../names";
import { berth, harbour, landscape, marketHex, meadowGreenery, pairOf, seaRoute, shipyardHex, type LandTone, type PathTile } from "./land";
import { bounds, byId, CELL_REACH, DIRS, DOOR_HEX, groundTiles, HEX, hexDistance, hexPosition, homeCell, idNumber,
  postPosition, YARD_HEX, yardPosition, type Bounds, type Cell, type CityLayout, type GroundTile } from "./layout";
import { BADGED, BANNER_MODEL, buildingLook, CART_MODEL, CRATE_MODELS, DRESSING_MODELS, FENCE_MODEL, MARKET_TENT, MERCHANT_CART,
  idHash, inRoof, knownType, look, mix, PAWN_MODEL, PILES, pileStep, ROOF_COLOR, roofOf, seatColor,
  SHIP_MODEL, SHIPYARD_MODEL, SITE_MODELS, STONE_FENCE_MODEL, TILE_MODEL, typeName, WELL_MODEL, CASTLE_MODEL, CASTLE_TOWERS, CASTLE_BANNER, STABLES_MODEL,
  YARD_MODEL, type Gain, type Roof } from "./looks";
import type { Bubble } from "./speech";
import { buildingStatus, type DayState, type Visit } from "./state";

/** "near": hidden when zoomed out to the district blocks. "detail": shown only when zoomed well in. */
export type Layer = "always" | "near" | "detail";

export interface Instance {
  model: string;
  x: number;
  y: number;
  z: number;
  rot: number; // quarter turns about the vertical axis
  scale: number;
  tint: number;
  gain?: Gain; // multiplies the tint; a part may be above 1
  ghost: boolean; // translucent: a trader's ship that is still on its way
  layer: Layer;
  lying?: boolean; // on its side and a little see-through: an agent asleep
}

export interface Label {
  key: string;
  kind: "district" | "annex" | "order" | "plaza" | "trader" | "building" | "pile" | "path" | "pawn" | "bubble";
  policy?: boolean; // a speech bubble: the message was sent by a policy
  /** Where a pointer picks it, when that is not where the label stands, and how far around, in world units. */
  hit?: Point;
  reach?: number;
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
  stall: Map<string, Point>; // every trader visit announced or open at some moment of the day: where its ship moors
  offing: Map<string, Point>; // where the same ship waits, out at sea, until the visit opens
  /** Each ship's way by water from where it waits to where it moors, as world points (the berth's last). */
  voyage: Map<string, readonly (readonly [number, number])[]>;
  /** The heading of a ship at the pier: bow to the shore. */
  berthYaw: number;
  /** The trader's market on the shore by the pier, while a ship is docked: a tent, a cart and the goods it buys. */
  market: { tent: Point; cart: Point; cartYaw: number; goods: Point };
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

// Biome colour gains calibrated against the KayKit atlas (`hex_grass` is warm yellow-green `#a8b028`,
// `hex_water` is deep blue `#1c58a0`, `hex_road` dirt is `#d0b078`, `hex_coast` sand is `#dcb484`).
// Pulling red down relative to green yields fresh sage/meadow grass while keeping clay, wood and stone warm.
const SETTLEMENT_MEADOW: Gain = [0.70, 0.93, 1.14];
const SETTLEMENT_LANE: Gain = [0.74, 0.93, 1.18];
const SETTLEMENT_DISTRICT: Gain = [0.78, 0.96, 1.22];
const PLAZA_CORE: Gain = [1.02, 0.94, 3.15]; // warm travertine courtyard
const PLAZA_RIM: Gain = [0.97, 0.91, 2.55];

const STABLES_TURN = 0.5; // quarter turns that bring the stable's open side to face the camera

const LAND_TONE: Record<LandTone, { gain?: Gain; tint?: number }> = {
  meadow: { gain: [0.68, 0.91, 1.15] },
  forest: { gain: [0.54, 0.83, 1.10] },
  highland: { gain: [0.68, 0.85, 1.38] },
  coast: { gain: [0.80, 0.94, 1.04] },
  river: { gain: [0.74, 0.93, 1.06] },
  shallow: { gain: [1.46, 1.37, 1.04] },
  water: { gain: [1.05, 1.12, 1.02] },
  hill: { gain: [0.74, 0.89, 1.18] },
  tree: { tint: 0xdde9dd },
  nature: { tint: 0xf1f4ea },
  dressing: { tint: 0xf4f1e6 },
  plain: {},
};

// Roads: grass edge blends with the meadow/lanes while the sandy path stands out clearly and darkens with trade volume.
const WEAR: readonly Gain[] = [[0.78, 0.92, 1.14], [0.71, 0.83, 1.02], [0.62, 0.72, 0.88]];

// Subtle deterministic per-hex warmth variation so flat hex fields read as handcrafted terrain.
const HEX_SHADES = [0xffffff, 0xfbfaf5, 0xf6f7f1, 0xfdfbf4, 0xf4f6f0] as const;
const hexTint = (q: number, r: number): number => HEX_SHADES[(((q * 73 + r * 151) % HEX_SHADES.length) + HEX_SHADES.length) % HEX_SHADES.length]!;

export const BLOCK_BASE = 0.6, BLOCK_PER_WORKER = 0.2; // far zoom: a district block's height
const BLOCK_SIZE = CELL_REACH + 0.7 * HEX;
const tier = (level: number) => Math.max(0, Math.min(2, Math.round(level) - 1));

const sum = (r: Record<string, number> | undefined) => Object.values(r ?? {}).reduce((a, b) => a + b, 0);
const putter = (instances: Instance[]) => (model: string, x: number, y: number, z: number, more: Partial<Instance> = {}) =>
  instances.push({ model, x, y, z, rot: 0, scale: 1, tint: 0xffffff, ghost: false, layer: "near", ...more });

/** The city gate: the docks, where goods for a trader go. Decoration, like every position. */
export function gatePoint(layout: CityLayout, seed = 0): Point {
  const docks = harbour(layout, seed).docks, at = hexPosition(docks[0], docks[1]);
  return [at.x, 0.5, at.z];
}

/** The world rectangle the camera may pan over: the city and its meadow. */
export function viewBounds(layout: CityLayout): Bounds {
  return bounds(layout);
}

/** Points around every district, the plaza, the docks and the nearest moorings: what the camera fits on the stage. */
export function fitPoints(layout: CityLayout, seed = 0): [number, number][] {
  const reach = CELL_REACH + 1.4 * HEX, out: [number, number][] = [];
  for (const c of layout.cells) {
    for (let i = 0; i < 12; i++) out.push([c.x + reach * Math.cos((i * Math.PI) / 6), c.z + reach * Math.sin((i * Math.PI) / 6)]);
  }
  const port = harbour(layout, seed);
  for (const h of [port.docks, ...landscape(layout, seed).moorings.slice(0, 3)]) {
    const at = hexPosition(h[0], h[1]);
    out.push([at.x - HEX, at.z - HEX], [at.x + HEX, at.z + HEX]);
  }
  return out;
}

const groundGain = (t: GroundTile): Gain => {
  if (t.kind === "plaza") return hexDistance(0, 0, t.q, t.r) <= 1 ? PLAZA_CORE : PLAZA_RIM;
  if (t.kind === "meadow") return SETTLEMENT_MEADOW;
  if (t.kind === "lane") return SETTLEMENT_LANE;
  return SETTLEMENT_DISTRICT;
};

/** `seed` picks the landscape around the settlement: the same seed, the same land. */
export function staticFrame(layout: CityLayout, seed = 0): Instance[] {
  const instances: Instance[] = [];
  const put = putter(instances);
  const tiles = groundTiles(layout);
  const plazaSet = new Set<string>();
  const river = landscape(layout, seed).riverKeys; // where the city has grown over the river, the land draws the river
  for (const t of tiles) {
    if (t.kind === "plaza") plazaSet.add(`${t.q},${t.r}`);
    if (river.has(`${t.q},${t.r}`)) continue;
    put(TILE_MODEL, t.x, 0, t.z, { layer: "always", gain: groundGain(t), tint: hexTint(t.q, t.r) });
    if (t.kind === "yard") put(YARD_MODEL, t.x, 0.01, t.z);
  }
  for (const p of landscape(layout, seed).pieces) {
    const style = LAND_TONE[p.tone];
    put(p.model, p.x, p.y, p.z, {
      rot: (p.turn * 2) / 3,
      scale: p.scale,
      layer: p.detail ? "detail" : "always",
      ...style,
    });
  }

  // The castle's courtyard: the castle in the middle (always drawn, even far out), its well, a supply cart, and the
  // crates of its orders on two rings (r = 2.3 and 3.3, kept clear of everything here). The curb is its wall, with a
  // tower on each of the six corners and banners at the gate.
  const plaza = layout.cells[0]!;
  put(CASTLE_MODEL, plaza.x, 0, plaza.z, { scale: 1.05, layer: "always" });
  const cartHex = hexPosition(plaza.q - 1, plaza.r);
  put(CART_MODEL, cartHex.x + 0.55, 0, cartHex.z - 0.65, { scale: 1.9, rot: 1.4, layer: "detail" });
  const wellHex = hexPosition(plaza.q + 1, plaza.r - 1);
  put(WELL_MODEL, wellHex.x, 0, wellHex.z, { scale: 1.1, rot: 0 });
  // The stable: on the inner ring to the castle's left as seen from the camera (the camera looks from +x and +z, so
  // screen left is -x, +z), its open stalls turned to the viewer so the horses show. The yard, in front, stays clear.
  const stallAt = hexPosition(plaza.q - 1, plaza.r + 1);
  put(STABLES_MODEL, stallAt.x, 0, stallAt.z, { scale: 0.86, rot: STABLES_TURN });
  for (let d = 0; d < 6; d++) {
    const cq = plaza.q + 2 * DIRS[d]![0], cr = plaza.r + 2 * DIRS[d]![1];
    const gateway = (cq === plaza.q + DOOR_HEX[0] && cr === plaza.r + DOOR_HEX[1]) || (cq === plaza.q && cr === plaza.r - 2);
    if (gateway) continue; // the gate and the north entry stay open
    const c = hexPosition(cq, cr);
    const len = Math.hypot(c.x - plaza.x, c.z - plaza.z);
    put(CASTLE_TOWERS[d % 2]!, c.x + ((c.x - plaza.x) / len) * 0.55, 0, c.z + ((c.z - plaza.z) / len) * 0.55,
      { scale: 0.82, rot: (d * 2) / 3, layer: "always" });
  }
  const gate = hexPosition(plaza.q + DOOR_HEX[0], plaza.r + DOOR_HEX[1]);
  const out = { x: gate.x - plaza.x, z: gate.z - plaza.z }, olen = Math.hypot(out.x, out.z);
  const side = { x: -out.z / olen, z: out.x / olen };
  for (const s of [-1, 1]) {
    put(CASTLE_BANNER, gate.x + (out.x / olen) * 0.7 + side.x * 0.62 * s, 0, gate.z + (out.z / olen) * 0.7 + side.z * 0.62 * s,
      { scale: 2.2, rot: Math.atan2(out.x, out.z) / (Math.PI / 2), layer: "detail" });
  }

  // The shipyard, when the shore beside the docks is the city's own meadow (the land places it otherwise).
  const yard = shipyardHex(layout, seed);
  if (yard) {
    const port = harbour(layout, seed), at = hexPosition(yard[0], yard[1]), dock = hexPosition(port.docks[0], port.docks[1]);
    const back = { x: at.x - dock.x, z: at.z - dock.z }, len = Math.hypot(back.x, back.z);
    put(SHIPYARD_MODEL, at.x + (back.x / len) * 0.2, 0, at.z + (back.z / len) * 0.2, { scale: 0.88, rot: (((6 - port.side) % 6) * 2) / 3 });
  }

  // The castle wall: a low stone curb along the outer rim of the courtyard, open at the gate (the door) and a north entry.
  const doorKey = `${plaza.q + DOOR_HEX[0]},${plaza.r + DOOR_HEX[1]}`;
  for (const t of tiles) {
    if (t.kind !== "plaza" || hexDistance(plaza.q, plaza.r, t.q, t.r) < 2) continue;
    const isDoor = `${t.q},${t.r}` === doorKey;
    for (let dir = 0; dir < 6; dir++) {
      const nq = t.q + DIRS[dir]![0], nr = t.r + DIRS[dir]![1];
      if (plazaSet.has(`${nq},${nr}`)) continue;
      const isNorthGate = t.q === plaza.q && t.r === plaza.r - 2 && dir === 4;
      if (isDoor || isNorthGate) continue;
      // Place low stone curb along the outward hex edge (`fence_stone_straight` sits on edge d3).
      put(STONE_FENCE_MODEL, t.x, 0, t.z, { scale: 0.96, rot: (((3 - dir + 6) % 6) * 2) / 3, layer: "detail" });
    }
  }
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
 * both have one. The castle's orders stand on a ring in its courtyard, in order of ID.
 */
export function cityAnchors(layout: CityLayout, start: DayState, end: DayState, seed = 0): Anchors {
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
  const gate = gatePoint(layout, seed);
  const visits = [...new Set([...start.visits, ...end.visits].map((v) => v.visit.id))].sort(byId);
  // A ship per visit: a mooring by the docks and a place out at sea, in order of ID. A wave of more visits than
  // the bay has places shares the last one.
  const sea = landscape(layout, seed);
  const place = (list: readonly (readonly [number, number])[], i: number): Point => {
    const h = list[Math.min(i, list.length - 1)], at = h ? hexPosition(h[0], h[1]) : { x: gate[0], z: gate[2] };
    return [at.x, 0.6, at.z];
  };
  // The first visit of the day ties up at the pier (visits never overlap, so it is the one open); any other moors
  // in the bay.
  const pier = berth(layout, seed);
  const stall = new Map<string, Point>(visits.map((id, i) => [id, i === 0 ? [pier.x, 0.6, pier.z] : place(sea.moorings, i)]));
  const offing = new Map<string, Point>(visits.map((id, i) => [id, place(sea.offing, i)]));
  const voyage = new Map(visits.map((id, i) => {
    const from = sea.offing[Math.min(i, sea.offing.length - 1)], to = i === 0 ? pier.approach : sea.moorings[Math.min(i, sea.moorings.length - 1)];
    const way = from && to ? seaRoute(layout, seed, from, to).map((h) => { const c = hexPosition(h[0], h[1]); return [c.x, c.z] as const; }) : [];
    if (i === 0) way.push([pier.x, pier.z]);
    return [id, way] as const;
  }));
  // The market: the tent on its own shore hex beside the gate, facing the gate, with the unhitched cart between them.
  const port = harbour(layout, seed), g = hexPosition(port.gate[0], port.gate[1]);
  const spot = marketHex(layout, seed), m = spot ? hexPosition(spot[0], spot[1]) : hexPosition(port.docks[0], port.docks[1]);
  const len = Math.hypot(g.x - m.x, g.z - m.z) || 1, toGate = { x: (g.x - m.x) / len, z: (g.z - m.z) / len };
  const market = {
    tent: [m.x - toGate.x * 0.15, 0, m.z - toGate.z * 0.15] as Point,
    cart: [m.x + toGate.x * 0.72, 0, m.z + toGate.z * 0.72] as Point,
    cartYaw: Math.atan2(toGate.x, toGate.z),
    goods: [m.x + toGate.x * 0.72, 1.15, m.z + toGate.z * 0.72] as Point,
  };
  return { building, district, order, stall, offing, voyage, berthYaw: pier.yaw, market, plaza: [plazaCell.x, 0.4, plazaCell.z], gate,
    crate: ids.length > 16 ? 1.5 : 2.4 };
}

/**
 * A trader's ship through one day. Before `from` (on the day clock) it is at the first point, after `to` at the last,
 * and in between it sails through the points. It waits out at sea while its visit is announced (small, see-through),
 * sails in to the pier on the morning its visit opens, lies at the pier while it is open, and sails out for good in
 * the close of its last day.
 */
export interface ShipTrack {
  id: string;
  points: readonly (readonly [number, number])[];
  from: number;
  to: number;
  size: readonly [number, number]; // at the first point and at the last
  ghost: boolean;
  /** The heading at the last point (null: the way's own last direction), as an angle from +z towards +x. */
  yaw: number | null;
  vanish: boolean; // gone once it has sailed out
}

export function shipTracks(anchors: Anchors, visits: readonly Visit[], day: number, phases: number): ShipTrack[] {
  const out: ShipTrack[] = [];
  for (const v of visits) {
    const stall = anchors.stall.get(v.id), off = anchors.offing.get(v.id);
    if (!stall || !off) continue;
    const way = anchors.voyage.get(v.id)?.length ? anchors.voyage.get(v.id)! : [[off[0], off[2]] as const, [stall[0], stall[2]] as const];
    const atPier = Math.hypot(way[way.length - 1]![0] - stall[0], way[way.length - 1]![1] - stall[2]) < 0.01;
    const restYaw = atPier ? anchors.berthYaw : null;
    const waitYaw = ((idHash(v.id) % 6) * Math.PI) / 3;
    const opens = v.open, closes = v.close;
    if (opens !== null && opens === day) {
      out.push({ id: v.id, points: way, from: 0, to: 1, size: [0.72, 1.05], ghost: false, yaw: restYaw, vanish: false });
    } else if (opens !== null && opens < day && closes !== null && closes === day) {
      out.push({ id: v.id, points: [...way].reverse(), from: phases - 1, to: phases, size: [1.05, 0.72], ghost: false, yaw: null, vanish: true });
    } else if (opens !== null && opens < day) {
      out.push({ id: v.id, points: [way[way.length - 1]!], from: 0, to: 0, size: [1.05, 1.05], ghost: false, yaw: restYaw, vanish: false });
    } else {
      out.push({ id: v.id, points: [[off[0], off[2]]], from: 0, to: 0, size: [0.72, 0.72], ghost: true, yaw: waitYaw, vanish: false });
    }
  }
  return out;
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
 * road tiles of the paths worn so far (`land.ts`). `woken`: the seats a policy or a message woke today. `failed`: the
 * seats whose turn failed today.
 */
export function cityFrame(input: { layout: CityLayout; anchors: Anchors; state: DayState; asleep?: ReadonlySet<string>;
  plain?: boolean; holdings?: Readonly<Record<string, Readonly<Record<string, number>>>>; paths?: readonly PathTile[];
  woken?: ReadonlySet<string>; failed?: ReadonlySet<string>; bubbles?: readonly Bubble[];
  /** Hexes with no grass: the river's (`Land.riverKeys`) and the shipyard's (`shipyardHex`). */
  bare?: ReadonlySet<string> }): CityFrame {
  const { layout, anchors, state, asleep, plain = false, holdings, paths, woken, failed, bubbles, bare } = input;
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
  const place = (name: string) => (name === "plaza" ? "the castle" : name === "gate" ? "the docks" : agentName(name));
  // A yard answers for itself: the path's end on it is drawn, but a pointer there gets the yard.
  const yards = new Set(layout.cells.map((c) => { const y = yardPosition(c); return `${y.x},${y.z}`; }));
  // Grass on the city's meadow and lanes (and the odd bush on the meadow), off every hex a path has worn.
  const worn = new Set((paths ?? []).map((p) => `${p.q},${p.r}`));
  for (const t of groundTiles(layout)) {
    if ((t.kind !== "meadow" && t.kind !== "lane") || worn.has(`${t.q},${t.r}`) || bare?.has(`${t.q},${t.r}`)) continue;
    for (const g of meadowGreenery(t.q, t.r, t.kind === "lane")) put(g.model, g.x, 0, g.z, { rot: (g.turn * 2) / 3, scale: g.scale, layer: "detail", ...LAND_TONE.nature });
  }
  for (const p of paths ?? []) {
    put(p.model, p.x, 0.04, p.z, { rot: (p.turn * 2) / 3, gain: WEAR[p.wear], layer: "always" });
    if (yards.has(`${p.x},${p.z}`)) continue;
    const [a, b] = pairOf(p.pairs[0]!);
    labels.push({ key: `path:${p.q},${p.r}`, kind: "path", x: p.x, y: 0.1, z: p.z, color: null, reach: 0.8,
      title: `${place(a)} ↔ ${place(b)}`, detail: p.pairs.length > 1 ? `and ${p.pairs.length - 1} more · traded` : "traded" });
  }

  // The castle's orders: crates on a ring in its courtyard, resting on a wooden pallet when space allows.
  const k = anchors.crate / 2.4, crate = anchors.crate * 0.9;
  const bright: Gain = [1.7, 1.7, 1.7]; // the crates are dark wood: lift them so the state colour reads
  for (const o of state.orders) {
    const at = anchors.order.get(o.id);
    if (!at) continue;
    const tint = o.status === "open" ? 0xffd66b : o.status === "settled" ? 0x8fd08f : GREY;
    if (k >= 0.8) put("pallet", at[0], at[1], at[2], { scale: 1.6 * k, tint: 0xe6dcc8, layer: "detail" });
    put(o.status === "open" ? CRATE_MODELS[2] : CRATE_MODELS[0], at[0] - 0.14 * k, at[1], at[2], { scale: crate, tint, gain: bright });
    put(CRATE_MODELS[1], at[0] + 0.2 * k, at[1], at[2] + 0.14 * k, { scale: crate, tint, gain: bright, rot: 1 });
    labels.push({ key: `order:${o.id}`, kind: "order", x: at[0], y: at[1] + 0.9, z: at[2], color: tint, title: "Castle order",
      detail: `${o.status} · due day ${o.deadline} · ${sum(o.delivered)} of ${sum(o.basket)} delivered` });
  }
  labels.push({ key: "plaza", kind: "plaza", x: anchors.plaza[0], y: 2.1, z: anchors.plaza[2], color: null, title: "Castle",
    detail: `${state.orders.filter((o) => o.status === "open").length} open` });

  // While a trader is docked, its market stands on the shore: a tent, an unhitched cart, and the goods it buys.
  const docked = state.visits.find((v) => v.open);
  if (docked) {
    const m = anchors.market;
    put(MARKET_TENT, m.tent[0], 0, m.tent[2], { scale: 0.85, rot: m.cartYaw / (Math.PI / 2), layer: "near" });
    put(MERCHANT_CART, m.cart[0], 0.05, m.cart[2], { scale: 1.15, rot: m.cartYaw / (Math.PI / 2) + 1, layer: "near" });
    const goods = Object.keys(docked.visit.price);
    goods.forEach((item, i) => badges.push({ x: m.goods[0] + (i - (goods.length - 1) / 2) * 0.45, y: m.goods[1], z: m.goods[2], item }));
  }

  // Traders come by sea, one ship per visit: out at sea, small and pale, while the visit is announced; moored by the
  // docks while it is open; gone once it has closed.
  for (const { visit: v, open } of state.visits) {
    const at = (open ? anchors.stall.get(v.id) : anchors.offing.get(v.id)) ?? anchors.gate; // the ship itself: `shipTracks`
    const when = open ? `open${v.close === null ? "" : ` to day ${v.close}`}` : `on its way · opens day ${v.open ?? "?"}`;
    const left = (g: string) => (v.quota[g] === undefined ? "" : !v.sold ? ` (quota ${v.quota[g]})`
      : v.quota[g]! <= (v.sold[g] ?? 0) ? ` (sold out, quota ${v.quota[g]})` : ` (${v.quota[g]! - (v.sold[g] ?? 0)} of ${v.quota[g]} left)`);
    const buys = Object.entries(v.price).map(([g, p]) => `${g} at ${p}${left(g)}`);
    labels.push({ key: `trader:${v.id}`, kind: "trader", x: at[0], y: open ? 2.2 : 1.6, z: at[2], color: null, title: `Trader ${v.id}`, hit: [at[0], 0.7, at[2]], reach: open ? 1.3 : 1,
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
    if (building) {
      put(SITE_MODELS[lk.kind], plot.x, 0, plot.z, { scale: 1.25, tint, rot: idNumber(b.id) % 4 });
    } else {
      // The building's variant and turn come from its ID, so it keeps its look. A sixth of a turn is 2/3 of a quarter.
      const { pieces, turn } = buildingLook(b.type, tier(b.level), b.id);
      pieces.forEach((p, i) => {
        put(inRoof(p.model, mine?.roof ?? "red"), plot.x + (p.dx ?? 0), p.dy ?? 0, plot.z + (p.dz ?? 0),
          { scale: p.scale, rot: i === 0 ? (turn * 2) / 3 : p.rot ?? 0, tint, gain: p.gain });
      });
      // Quiet dressing on the building's own hex, picked by ID: a wooden fence + gate on fields,
      // a sack or barrel behind some workshops. Decoration only.
      const h = idHash(b.id);
      if (b.type === "farm" || b.type === "flax field") {
        const startSide = (h >>> 20) % 6;
        for (let side = 0; side < 3; side++) {
          put(FENCE_MODEL, plot.x, 0, plot.z, { scale: 0.94, rot: (((startSide + side) % 6) * 2) / 3, layer: "detail" });
        }
      } else if (lk.kind === "processor" && (h >>> 16) % 3 === 0) {
        put(DRESSING_MODELS[(h >>> 20) % 2]!, plot.x - 0.72, 0, plot.z - 0.28, { scale: 2.3, rot: (h >>> 22) % 4, layer: "detail" });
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

  // Districts: the far-zoom blocks (height: workers, tinted with the seat's roof colour + warm clay) and the labels.
  layout.seats.forEach((seat, i) => {
    const roof = roofs.get(seat);
    const color = roof?.swatch ?? seatColor(i);
    const s = state.seats[seat];
    const mine = per[seat] ?? { n: 0, idle: 0, starved: 0 };
    const sleeps = asleep?.has(seat) ?? false;
    const off = plain ? mine.starved : mine.idle;
    // Far zoom. Main view: the block turns red with the share of starved buildings. Advanced: grey with idle or starved.
    const share = mine.n ? off / mine.n : 0;
    const baseHue = mix(color, CLAY, 0.45);
    const body = sleeps ? mix(baseHue, SLEEPY, 0.72) : baseHue;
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
    // The agent: a pawn in the seat's colour, alone on its own hex by the district's door, backed by a district banner.
    // Upright and solid while the agent is awake; on its side and a little see-through while it sleeps.
    // A gold ring under it: woken today. A red ring: its turn failed today.
    const post = postPosition(homeCell(layout, seat)!);
    const bannerTint = sleeps ? mix(roof?.shade ?? 0xffffff, SLEEPY, 0.55) : roof?.shade ?? 0xffffff;
    put(PAWN_MODEL(roof?.roof ?? "red"), post.x, sleeps ? 0.4 : 0, post.z, { scale: 4.2, tint: roof?.shade ?? 0xffffff, lying: sleeps });
    put(BANNER_MODEL(roof?.roof ?? "red"), post.x - 0.52, 0, post.z - 0.46, { scale: 2.1, rot: 0.5, tint: bannerTint, layer: "detail" });
    // What the agent is saying, over its head: the first words, who it is for, and how many more it said.
    const says = bubbles?.find((b) => b.seat === seat);
    if (says) {
      labels.push({ key: `bubble:${seat}`, kind: "bubble", x: post.x, y: 2.3, z: post.z, color: null, title: says.text,
        detail: `→ ${says.to}${says.more ? ` · +${says.more}` : ""}`, policy: says.byPolicy });
    }
    labels.push({ key: `pawn:${seat}`, kind: "pawn", x: post.x, y: 0.8, z: post.z, color: roof?.swatch ?? null, title: agentName(seat),
      detail: sleeps ? "asleep" : "awake", reach: 0.9 });
    const ring = failed?.has(seat) ? STARVED : woken?.has(seat) ? 0xe2b739 : null;
    if (ring !== null) put("_ring", post.x, 0.02, post.z, { tint: ring, scale: 1.5 });
  });

  // Stockpiles: a yard per district, one pile for each good the seat holds. The pile's model steps with the quantity.
  if (holdings) {
    for (const seat of layout.seats) {
      const home = homeCell(layout, seat);
      const held = PILE_ORDER.filter((g) => (holdings[seat]?.[g] ?? 0) >= 1);
      if (!home || !held.length) continue;
      const spots = yardSpots(home, held.length), yard = yardPosition(home);
      // The yard and each pile say what is there: the exact quantity, not the pile's size step.
      labels.push({ key: `yard:${seat}`, kind: "pile", x: yard.x, y: 0.1, z: yard.z, color: null, title: agentName(seat), detail: "stock", reach: 0.9 });
      held.forEach((g, i) => {
        labels.push({ key: `pile:${seat}:${g}`, kind: "pile", x: spots[i]![0], y: 0.4, z: spots[i]![1], color: null, title: agentName(seat),
          detail: `${Math.round(holdings[seat]![g]!).toLocaleString("en")} ${g}` });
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
