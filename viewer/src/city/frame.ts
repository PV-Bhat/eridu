// What the scene draws, as plain lists of model instances, labels and anchors. Pure functions of the layout and the
// city's state (`state.ts`), so they are tested without a GPU. They apply no game rule.
//
//   staticFrame   the land: the city's hexes and the town's ground, the castle, the yards, the harbour, and the
//                 hexagonal landscape around them (`land.ts`); fixed while the layout is the same
//   hexesNow      compression: which hex each standing building is drawn on
//   cityAnchors   where flows start and end on one day: fixed for the day
//   cityFrame     buildings, landmarks, the dressing of empty town hexes, commissions, trader ships, stockpiles,
//                 district blocks, the agents' meeples and board-game pieces, and labels
//   fitPoints     the ground points the camera frames

import { agentName } from "../names";
import { SIGNAL_TOWER_PLATFORMS } from "./craft";
import { extractCitySignals, type CityBeacon, type CitySignals } from "./flows";
import { berth, harbour, landscape, marketHex, meadowGreenery, monumentHexes, pairOf, seaRoute, shipyardHex, type Hex, type LandTone,
  type PathTile } from "./land";
import { bounds, byId, CASTLE_DOOR, cellReach, DIRS, districtHexes, groundTiles, HEX, hexCount, hexDistance, hexesGiven, hexPosition,
  hexShares, homeCell, postPosition, signalTowerHex, yardPosition, type Bounds, type Cell, type CityLayout, type GroundTile, type HexPlot,
  type Slot } from "./layout";
import { BADGED, buildingLook, CART_MODEL, CRATE_MODELS, DECOR, DRESSING_MODELS, FENCE_MODEL, FLAG_MODEL, LANDMARK_LOOKS, MARKET_TENT,
  MEEPLE_MODEL, MEEPLE_TALL, MERCHANT_CART, idHash, inRoof, knownType, look, mix, NATURE, PILES, pileStep, ROOF_COLOR, roofOf, seatColor,
  SHIPYARD_MODEL, SITE_MODELS, STAND_MODEL, STONE_FENCE_MODEL, TILE_MODEL, TOKEN_MODEL, TOWN_GROUND, typeName, WELL_MODEL, CASTLE_MODEL,
  CASTLE_TOWERS, CASTLE_BANNER, CASTLE_L1, CIVIC, MONUMENT_LOOKS, STABLES_MODEL, YARD_MODEL, type Gain, type PileLook,
  type Roof } from "./looks";
import type { Bubble } from "./speech";
import { buildingStatus, type BuildingNow, type DayState, type Visit } from "./state";
import type { MonumentBuilt, MonumentProject } from "../types";

export { extractCitySignals, type CitySignals };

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
  lying?: boolean; // on its back and a little see-through: an agent asleep
  /** Subtle deterministic playback animation tag (beacon bob/spin, brazier flicker, banner flutter, windmill sway, or pop-in). */
  animate?: "beacon" | "brazier" | "pulse" | "pop" | "banner" | "windmill";
}

export interface Label {
  key: string;
  kind: "district" | "annex" | "stack" | "order" | "plaza" | "trader" | "building" | "pile" | "path" | "pawn" | "bubble" | "beacon" | "receiver";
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
  building: Map<string, Point>; // the top of the hex of every building that stands at some moment of the day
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
  /** Signal tower rooftop (or early-tech signal post) mount points for activation light beams. */
  beacon?: Map<string, Point>;
  receiver?: Map<string, Point>;
}

/** A hex of buildings as the cards show it: what stands there, at the shown moment. */
export interface HexInfo { key: string; seat: string; kind: string; ids: string[]; total: number }

/** A rising smoke or kiln-spark particle emitter on an active (staffed, non-starved) workshop. */
export interface Emitter { x: number; y: number; z: number; kind: "smoke" | "spark" }

export interface CityFrame {
  instances: Instance[];
  blocks: Block[];
  scaffolds: Scaffold[];
  pips: Pip[];
  badges: Badge[];
  labels: Label[];
  warnings: string[];
  counts: { buildings: number; constructing: number; idle: number; starved: number };
  /** The hexes of buildings drawn, by their label key ("hex:seat|kind|k"). */
  hexes: Map<string, HexInfo>;
  /** Active workshop smoke & spark emitters (idle/starved buildings emit nothing so economic health reads from motion). */
  emitters?: Emitter[];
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
const COUNTRYSIDE: Gain = [0.74, 0.95, 1.12];
const PLAZA_CORE: Gain = [1.02, 0.94, 3.15]; // warm travertine courtyard
const PLAZA_RIM: Gain = [0.97, 0.91, 2.55];
const TOWN_DIRT: Gain = [1.3, 2.0, 1.9]; // the town's ground: the plot's dirt lifted towards warm clay // the town's ground: the plot's own warm dirt, a touch paler

// The agent's pieces: sizes, and the top of the player stand in its model's units.
const MEEPLE = 0.85, STAND = 1.0, STAND_TOP = 0.375, TOKEN = 0.38;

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

// Smooth trade-wear gain: dressed stone/cobble for royal highways, warm earth for district streets.
function pathGain(p: PathTile): Gain {
  const t = p.traffic ?? (p.wear === 2 ? 1 : p.wear === 1 ? 0.5 : 0);
  if (p.highway) {
    // Dressed travertine-cobble highway: crisp stone contrast against meadow grass, darkening gently with traffic.
    return [0.85 - 0.19 * t, 0.87 - 0.19 * t, 0.94 - 0.20 * t];
  }
  // District streets: warm earthen clay darkening smoothly with traffic.
  return [0.77 - 0.20 * t, 0.90 - 0.22 * t, 0.91 - 0.22 * t];
}

// Subtle deterministic per-hex warmth variation so flat hex fields read as handcrafted terrain.
const HEX_SHADES = [0xffffff, 0xfbfaf5, 0xf6f7f1, 0xfdfbf4, 0xf4f6f0] as const;
const hexTint = (q: number, r: number): number => HEX_SHADES[(((q * 73 + r * 151) % HEX_SHADES.length) + HEX_SHADES.length) % HEX_SHADES.length]!;

export const BLOCK_BASE = 0.6, BLOCK_PER_WORKER = 0.2, BLOCK_MAX_HEIGHT = 4.4;
/** Far-zoom district plinth height: smooth capped sqrt/log1p curve so huge N=20 districts never clip the viewport or bury the castle. */
export function blockHeight(workers: number): number {
  const w = Math.max(0, workers);
  const rise = Math.min(BLOCK_MAX_HEIGHT - BLOCK_BASE, 0.55 * Math.sqrt(w) + 0.25 * Math.log1p(w));
  return Math.round((BLOCK_BASE + rise) * 1000) / 1000;
}
/** Maximum simultaneous map speech bubbles drawn at once (keeps N=20 Day 1 clean and readable). */
export const MAX_MAP_BUBBLES = 3;

interface SignalMount {
  /** Highest built Guild Hall level (0 when no Guild Hall is built yet -> timber signal post; 1..3 -> outer-ring Signal Tower). */
  hallLevel: number;
  q: number;
  r: number;
  baseX: number;
  baseZ: number;
  beacon: Point;
  receiver: Point;
}

/**
 * Where a seat's Beacons and Receivers mount: ALWAYS strictly on the district's dedicated outer-ring Signal Tower hex
 * (`signalTowerHex`, on the castle-facing edge of the outer ring — never inside the core or inner workshop ring).
 * Upgrades from a timber signal post (before a Guild Hall exists) to a stepped KayKit-textured stone Signal Tower (L1–L3).
 */
function signalMountFor(layout: CityLayout, seat: string, state: Pick<DayState, "buildings">): SignalMount | null {
  const home = homeCell(layout, seat);
  if (!home) return null;
  let hallLevel = 0;
  for (const b of state.buildings.values()) {
    if (b.owner === seat && b.type === "guild hall" && b.pending !== "build") {
      hallLevel = Math.max(hallLevel, Math.max(1, b.level));
    }
  }
  const [q, r] = signalTowerHex(layout, home);
  const at = hexPosition(q, r);
  if (hallLevel >= 1) {
    const idx = Math.min(SIGNAL_TOWER_PLATFORMS.length - 1, hallLevel - 1);
    const scale = 1 + idx * 0.04;
    const plat = SIGNAL_TOWER_PLATFORMS[idx]!;
    return {
      hallLevel,
      q,
      r,
      baseX: at.x,
      baseZ: at.z,
      beacon: [at.x + plat.beacon[0] * scale, plat.beacon[1] * scale, at.z + plat.beacon[2] * scale],
      receiver: [at.x + plat.receiver[0] * scale, plat.receiver[1] * scale, at.z + plat.receiver[2] * scale],
    };
  }
  // Early-tech timber signal post standing on the same outer-ring signal hex.
  return {
    hallLevel: 0,
    q,
    r,
    baseX: at.x,
    baseZ: at.z,
    beacon: [at.x - 0.34, 1.08, at.z],
    receiver: [at.x + 0.34, 1.08, at.z],
  };
}

function beaconModel(b: CityBeacon): { model: string; animate?: Instance["animate"] } {
  if (b.broken) return { model: "craft_beacon_broken" };
  if (b.clustered && b.clustered > 1) return { model: b.on ? "craft_beacon_cluster_on" : "craft_beacon_cluster_off", animate: b.on ? "beacon" : undefined };
  if (b.kind === "latch") return { model: b.on ? "craft_beacon_latch_on" : "craft_beacon_latch_off", animate: b.on ? "brazier" : undefined };
  if (b.kind === "pulse" || b.kind === "counter") return { model: b.on || b.rose ? "craft_beacon_pulse_on" : "craft_beacon_pulse_off", animate: b.on || b.rose ? "pulse" : undefined };
  return { model: b.on ? "craft_beacon_computed_on" : "craft_beacon_computed_off", animate: b.on ? "beacon" : undefined };
}
/** The look of a level: level 1 is the first; a level past a type's last look shows its last. */
const tier = (type: string, level: number) => Math.max(0, Math.min(look(type).levels.length - 1, Math.round(level) - 1));

const sum = (r: Record<string, number> | undefined) => Object.values(r ?? {}).reduce((a, b) => a + b, 0);
/** A pile of a good on the ground, `size` times its model's scale: one model, or several copies (barrels of wine). */
function putPile(put: ReturnType<typeof putter>, pile: PileLook, x: number, z: number, size: number, rot: number) {
  const k = pile.scale * size;
  for (const [dx, dy, dz] of pile.copies ?? [[0, 0, 0]]) put(pile.model, x + dx * k, 0.03 + ((pile.lift ?? 0) + dy) * k, z + dz * k, { scale: k, rot });
}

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

/** Points around every district, the castle, and the docks pier: tightly framed so N=5..N=10 open in crisp near zoom even in Split View. */
export function fitPoints(layout: CityLayout, seed = 0): [number, number][] {
  const out: [number, number][] = [], reach = cellReach(layout) + 0.4 * HEX;
  for (const c of layout.cells) {
    for (let i = 0; i < 12; i++) out.push([c.x + reach * Math.cos((i * Math.PI) / 6), c.z + reach * Math.sin((i * Math.PI) / 6)]);
  }
  const port = harbour(layout, seed);
  const at = hexPosition(port.docks[0], port.docks[1]);
  out.push([at.x - HEX, at.z - HEX], [at.x + HEX, at.z + HEX]);
  return out;
}

const groundGain = (t: GroundTile): Gain => {
  if (t.kind === "plaza") return hexDistance(0, 0, t.q, t.r) <= 1 ? PLAZA_CORE : PLAZA_RIM;
  if (t.kind === "meadow") return SETTLEMENT_MEADOW;
  if (t.kind === "lane" || t.kind === "street") return SETTLEMENT_LANE;
  if (t.kind === "country" || t.kind === "workshop") return COUNTRYSIDE;
  return SETTLEMENT_DISTRICT;
};

/** Whether a district hex is always the town's own ground: its core and the agent's hex. The workshop ring becomes
 *  town ground where its workshops stand and beside them (`cityFrame`), so a small district stays a hamlet on grass. */
export const townGround = (kind: GroundTile["kind"]) => kind === "core" || kind === "post";
const townPlot = (put: ReturnType<typeof putter>, q: number, r: number) => {
  const { x, z } = hexPosition(q, r);
  put(TOWN_GROUND, x, 0.01, z, { layer: "always", gain: TOWN_DIRT, rot: ((((q * 7 + r * 3) % 6) + 6) % 6 * 2) / 3 });
};

/** `seed` picks the landscape around the settlement: the same seed, the same land. The town's own ground (its core)
 *  is a dirt plot on the grass. */
export function staticFrame(layout: CityLayout, seed = 0): Instance[] {
  const instances: Instance[] = [];
  const put = putter(instances);
  const tiles = groundTiles(layout);
  const river = landscape(layout, seed).riverKeys; // where the city's ground lies on the river, the land draws the river
  for (const t of tiles) {
    if (river.has(`${t.q},${t.r}`)) continue;
    put(TILE_MODEL, t.x, 0, t.z, { layer: "always", gain: groundGain(t), tint: hexTint(t.q, t.r) });
    if (t.kind === "yard") put(YARD_MODEL, t.x, 0.01, t.z, { layer: "always", gain: TOWN_DIRT });
    else if (townGround(t.kind)) townPlot(put, t.q, t.r);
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

  // The castle's courtyard: its well, a supply cart and its stable (the keep, its towers and wall: `castle`), and the
  // crates of its orders on two rings (r = 2.3 and 3.3, kept clear of everything here).
  const plaza = layout.cells[0]!;
  const cartHex = hexPosition(plaza.q - 1, plaza.r);
  put(CART_MODEL, cartHex.x + 0.55, 0, cartHex.z - 0.65, { scale: 1.9, rot: 1.4, layer: "detail" });
  const wellHex = hexPosition(plaza.q + 1, plaza.r - 1);
  put(WELL_MODEL, wellHex.x, 0, wellHex.z, { scale: 1.1, rot: 0 });
  // The stable: on the inner ring to the castle's left as seen from the camera (the camera looks from +x and +z, so
  // screen left is -x, +z), its open stalls turned to the viewer so the horses show. The yard, in front, stays clear.
  const stallAt = hexPosition(plaza.q - 1, plaza.r + 1);
  put(STABLES_MODEL, stallAt.x, 0, stallAt.z, { scale: 0.86, rot: STABLES_TURN });
  // The shipyard, when the shore beside the docks is the city's own meadow (the land places it otherwise).
  const yard = shipyardHex(layout, seed);
  if (yard) {
    const port = harbour(layout, seed), at = hexPosition(yard[0], yard[1]), dock = hexPosition(port.docks[0], port.docks[1]);
    const back = { x: at.x - dock.x, z: at.z - dock.z }, len = Math.hypot(back.x, back.z);
    put(SHIPYARD_MODEL, at.x + (back.x / len) * 0.2, 0, at.z + (back.z / len) * 0.2, { scale: 0.88, rot: (((6 - port.side) % 6) * 2) / 3 });
  }

  return instances;
}

/**
 * The castle: its keep with a tower on each corner of its courtyard, banners at its gate, and its wall. At level 0 the
 * wall is a low stone curb; while the works toward the next level go on, scaffolding stands round the keep and the
 * goods delivered so far pile in the courtyard. At level 1 the keep is bigger, the towers taller with banners, and the
 * wall is a real wall with gates. Level 2 (E11 castle) adds two great towers either side of the gate; level 3 makes the
 * keep and its towers bigger still, with a banner on each gate tower. The gate (the door) and a north entry stay open.
 */
function castle(put: ReturnType<typeof putter>, layout: CityLayout, level: number, delivered: Readonly<Record<string, number>> | null,
  badges: Badge[]) {
  const plaza = layout.cells[0]!, high = level >= 1, grand = level >= 3;
  put(CASTLE_MODEL, plaza.x, 0, plaza.z, { scale: grand ? 1.5 : high ? 1.32 : 1.05, layer: "always" });
  for (let d = 0; d < 6; d++) {
    const cq = plaza.q + 2 * DIRS[d]![0], cr = plaza.r + 2 * DIRS[d]![1];
    const gateway = (cq === plaza.q + CASTLE_DOOR[0] && cr === plaza.r + CASTLE_DOOR[1]) || (cq === plaza.q && cr === plaza.r - 2);
    if (gateway) continue; // the gate and the north entry stay open
    const c = hexPosition(cq, cr);
    const len = Math.hypot(c.x - plaza.x, c.z - plaza.z), tx = c.x + ((c.x - plaza.x) / len) * 0.55, tz = c.z + ((c.z - plaza.z) / len) * 0.55;
    const size = grand ? 1.18 : high ? 1.05 : 0.82;
    put(CASTLE_TOWERS[d % 2]!, tx, 0, tz, { scale: size, rot: (d * 2) / 3, layer: "always" });
    if (high) put(CASTLE_L1.banner, tx, (d % 2 ? 2.49 : 2.19) * size, tz, { scale: 2.4, rot: (d * 2) / 3, layer: "near", animate: "banner" });
  }
  const gate = hexPosition(plaza.q + CASTLE_DOOR[0], plaza.r + CASTLE_DOOR[1]);
  const out = { x: gate.x - plaza.x, z: gate.z - plaza.z }, olen = Math.hypot(out.x, out.z);
  const side = { x: -out.z / olen, z: out.x / olen };
  for (const s of [-1, 1]) {
    put(CASTLE_BANNER, gate.x + (out.x / olen) * 0.7 + side.x * 0.62 * s, 0, gate.z + (out.z / olen) * 0.7 + side.z * 0.62 * s,
      { scale: high ? 3 : 2.2, rot: Math.atan2(out.x, out.z) / (Math.PI / 2), layer: "detail", animate: "banner" });
    if (high) {
      // Warm courtyard gate lanterns framing the fortified castle entrance
      put("craft_road_lantern", gate.x + (out.x / olen) * 0.35 + side.x * 0.92 * s, 0, gate.z + (out.z / olen) * 0.35 + side.z * 0.92 * s,
        { scale: 0.78, rot: Math.atan2(out.x, out.z) / (Math.PI / 2), layer: "detail" });
    }
    if (level >= 2) {
      // a great tower either side of the gate, just inside the wall
      const tx = gate.x - (out.x / olen) * 0.35 + side.x * 1.05 * s, tz = gate.z - (out.z / olen) * 0.35 + side.z * 1.05 * s;
      put(CASTLE_TOWERS[1], tx, 0, tz, { scale: grand ? 0.95 : 0.8, layer: "always" });
      if (grand) put(CASTLE_L1.banner, tx, 2.49 * 0.95, tz, { scale: 2.4, rot: Math.atan2(out.x, out.z) / (Math.PI / 2), layer: "near", animate: "banner" });
    }
  }
  // The wall along the outward edges of the courtyard's rim.
  const tiles = groundTiles(layout).filter((t) => t.kind === "plaza");
  const inside = new Set(tiles.map((t) => `${t.q},${t.r}`));
  const doorKey = `${plaza.q + CASTLE_DOOR[0]},${plaza.r + CASTLE_DOOR[1]}`;
  for (const t of tiles) {
    if (hexDistance(plaza.q, plaza.r, t.q, t.r) < 2) continue;
    const isDoor = `${t.q},${t.r}` === doorKey;
    for (let dir = 0; dir < 6; dir++) {
      if (inside.has(`${t.q + DIRS[dir]![0]},${t.r + DIRS[dir]![1]}`)) continue;
      const isNorthGate = t.q === plaza.q && t.r === plaza.r - 2 && dir === 4;
      const turn = (((3 - dir + 6) % 6) * 2) / 3; // `fence_stone_straight` sits on edge d3
      if (!high) {
        if (!isDoor && !isNorthGate) put(STONE_FENCE_MODEL, t.x, 0, t.z, { scale: 0.96, rot: turn, layer: "detail" });
        continue;
      }
      // a wall piece (long along its x) turned onto the edge: edge d3 first, then the edge's turn
      const psi = (turn * Math.PI) / 2, ex = -0.93;
      put(isDoor || isNorthGate ? CASTLE_L1.gate : CASTLE_L1.wall, t.x + ex * Math.cos(psi), 0, t.z - ex * Math.sin(psi),
        { scale: 0.6, rot: turn + 1, layer: "near" });
    }
  }
  if (!delivered) return;
  // Works toward the next level: scaffolding round the keep, and the goods delivered so far piled in the courtyard.
  put(CASTLE_L1.scaffold, plaza.x, 0, plaza.z, { scale: grand ? 1.6 : 1.45, layer: "always" });
  const goods = Object.entries(delivered).filter(([, q]) => q > 0).sort(([a], [b]) => (a < b ? -1 : 1));
  // In front of the keep (the camera looks from +x and +z), on an arc inside the ring of the orders' crates.
  goods.forEach(([g, q], i) => {
    const pile = PILES[g]?.[pileStep(q)];
    if (!pile) return;
    const angle = ((10 + i * 17) * Math.PI) / 180, x = plaza.x + 1.85 * Math.cos(angle), z = plaza.z + 1.85 * Math.sin(angle), size = 0.95;
    putPile(put, pile, x, z, size, g === "timber" ? 1 : 0);
    if (BADGED.has(g)) badges.push({ x, y: 0.03 + 0.7 * size, z, item: g });
  });
}

/** How far a monument's project is: the share of its bill delivered, in whole percent. */
export function billShare(p: Pick<MonumentProject, "bill" | "delivered">): number {
  const need = sum(p.bill), got = Object.entries(p.bill).reduce((a, [g, q]) => a + Math.min(q, p.delivered[g] ?? 0), 0);
  return need ? Math.floor((100 * got) / need) : 0;
}

/**
 * Which hex of the castle's green (`monumentHexes`) a monument stands on: the civic ones each have their own, in the
 * order of `CIVIC`; the k-th watchtower and the k-th great house take every other hex after them. Null for a kind this
 * viewer does not know. A copy keeps its hex: its index is its place among the built copies of its kind.
 */
export function monumentSlot(kind: string, k: number): number | null {
  const civic = CIVIC.indexOf(kind);
  if (civic >= 0) return k === 0 ? civic : null;
  if (kind === "watchtower") return CIVIC.length + 2 * k;
  if (kind === "great house") return CIVIC.length + 2 * k + 1;
  return null;
}

export interface MonumentShow { kind: string; k: number; hex: Hex; built?: MonumentBuilt; project?: MonumentProject }

/** The monuments of a moment on their hexes: every built one, and each project under way as the next copy of its kind. */
export function monumentsNow(state: Pick<DayState, "monuments">, hexes: readonly Hex[]): MonumentShow[] {
  const m = state.monuments;
  if (!m) return [];
  const out: MonumentShow[] = [], copies = new Map<string, number>();
  const place = (kind: string, more: Partial<MonumentShow>) => {
    const k = copies.get(kind) ?? 0;
    copies.set(kind, k + 1);
    const slot = MONUMENT_LOOKS[kind] ? monumentSlot(kind, k) : null;
    if (slot !== null && hexes[slot]) out.push({ kind, k, hex: hexes[slot]!, ...more });
  };
  for (const b of m.built) place(b.kind, { built: b });
  for (const kind of [...m.projects.keys()].sort()) place(kind, { project: m.projects.get(kind)! });
  return out;
}

/** A seat's roof colour and shade: every roofed building it owns is built in them. Decoration, from its district. */
export function seatRoof(layout: CityLayout, seat: string): { roof: Roof; shade: number; swatch: number } | null {
  const home = homeCell(layout, seat);
  if (!home) return null;
  const { roof, shade } = roofOf(home.gx, home.gz);
  const part = (s: number) => Math.round((((ROOF_COLOR[roof] >> s) & 255) * ((shade >> s) & 255)) / 255);
  return { roof, shade, swatch: (part(16) << 16) | (part(8) << 8) | part(0) };
}

function topOf(b: { type: string; level: number }): number {
  return look(b.type).height[tier(b.type, b.level)]!;
}

/** One hex of a seat's buildings at a moment: the buildings of one kind that stand there (`hexShares` of the kind's
 *  count), in ID order. */
export interface HexShow {
  plot: HexPlot;
  kind: string;
  seat: string;
  ids: string[];
  /** The seat's buildings of this kind, on all its hexes. */
  total: number;
}

/**
 * Compression: which hex each standing building is drawn on. A seat's `n` buildings of a kind stand on
 * min(hexes given, `hexCount(n)`) hexes, split as evenly as possible in ID order. Buildings of a seat that is not in
 * the layout, or of a kind no hex was given for yet, are not drawn.
 */
export function hexesNow(layout: CityLayout, buildings: Iterable<{ id: string; owner: string; type: string }>):
  { shown: HexShow[]; of: Map<string, HexShow> } {
  const groups = new Map<string, string[]>();
  for (const b of buildings) {
    const k = `${b.owner}|${b.type}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(b.id);
  }
  const shown: HexShow[] = [], of = new Map<string, HexShow>();
  for (const [k, ids] of [...groups].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const cut = k.indexOf("|"), seat = k.slice(0, cut), kind = k.slice(cut + 1);
    ids.sort(byId);
    const h = Math.min(hexesGiven(layout, seat, kind), hexCount(ids.length));
    let at = 0;
    hexShares(ids.length, h).forEach((share, i) => {
      const plot = layout.hexes.get(`${seat}|${kind}|${i}`)!;
      const show: HexShow = { plot, kind, seat, ids: ids.slice(at, at + share), total: ids.length };
      at += share;
      shown.push(show);
      for (const id of show.ids) of.set(id, show);
    });
  }
  return { shown, of };
}

/** The top of a hex of buildings: its tallest standing building's. */
function hexTop(kind: string, buildings: readonly { level: number }[]): number {
  return topOf({ type: kind, level: Math.max(1, ...buildings.map((b) => b.level)) });
}

/**
 * The day's flow anchors, from the states at its start and its end: a building demolished today and one placed today
 * both have one, on the hex it is drawn on. The castle's orders stand on a ring in its courtyard, in order of ID.
 */
export function cityAnchors(layout: CityLayout, start: DayState, end: DayState, seed = 0): Anchors {
  const building = new Map<string, Point>();
  for (const st of [start, end]) {
    for (const h of hexesNow(layout, st.buildings.values()).shown) {
      const top = hexTop(h.kind, h.ids.map((id) => st.buildings.get(id)!));
      for (const id of h.ids) if (!building.has(id) || st === end) building.set(id, [h.plot.x, top, h.plot.z]);
    }
  }
  const district = new Map<string, Point>();
  const beacon = new Map<string, Point>();
  const receiver = new Map<string, Point>();
  for (const seat of layout.seats) {
    const home = homeCell(layout, seat)!;
    district.set(seat, [home.x, 0.6, home.z]);
    const mount = signalMountFor(layout, seat, end) ?? signalMountFor(layout, seat, start);
    if (mount) {
      beacon.set(seat, [mount.beacon[0], mount.beacon[1] + 0.45, mount.beacon[2]]);
      receiver.set(seat, [mount.receiver[0], mount.receiver[1] + 0.45, mount.receiver[2]]);
    }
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
    crate: ids.length > 16 ? 1.5 : 2.4, beacon, receiver };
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

/** A number from 0 to 1 for a hex and a salt: the fixed rule that dresses empty town hexes. */
function roll(q: number, r: number, salt: number): number {
  let h = Math.imul(q + 7919, 668265263) ^ Math.imul(r + 104729, 2246822519) ^ Math.imul(salt + 1, 3266489917);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

/**
 * The dressing of a town hex no building stands on, by a fixed rule of its place: trees, haybales and a fence, a cart
 * and sacks, crates, a trough, a garden, or (in the core) a second well. No barrels: barrels are wine. `shrine`: the
 * district's wayside shrine.
 */
function decorate(put: ReturnType<typeof putter>, q: number, r: number, zone: Slot["zone"], roof: Roof, tint: number, shrine: boolean) {
  const { x, z } = hexPosition(q, r);
  const p = roll(q, r, 1), turn = Math.floor(roll(q, r, 2) * 4), a = roll(q, r, 3) * Math.PI * 2;
  const at = (rad: number, da = 0): [number, number] => [x + Math.cos(a + da) * rad, z + Math.sin(a + da) * rad];
  const nature = (list: readonly { model: string; scale: number }[], i: number, rad: number, da: number, size = 1, layer: Layer = "near") => {
    const pick = list[Math.floor(roll(q, r, 10 + i) * list.length)]!;
    const [px, pz] = at(rad, da);
    put(pick.model, px, 0, pz, { scale: pick.scale * size, rot: roll(q, r, 20 + i) * 4, layer, ...LAND_TONE.nature });
  };
  if (shrine) {
    put(inRoof(DECOR.shrine, roof), x, 0, z, { scale: 1.15, rot: turn, tint });
    nature(NATURE.bushes, 1, 0.75, 0.5, 1.1, "detail");
    return;
  }
  // The core is busy; the workshop ring is quieter: half its empty hexes are bare ground with a tuft or two.
  const options = zone === "core" ? ["trees", "hay", "cart", "crates", "garden", "well", "trough"]
    : ["trees", "bare", "fence", "bare", "garden", "bare", "hay", "bare", "cart", "bare", "trees", "crates"];
  const kind = options[Math.floor(p * options.length)]!;
  switch (kind) {
    case "trees":
      nature(NATURE.broadleaf, 1, 0.38, 0, 1.0);
      nature(roll(q, r, 4) < 0.5 ? NATURE.broadleaf : NATURE.tall, 2, 0.5, 2.4, 0.85);
      nature(NATURE.bushes, 3, 0.6, 4.2, 1.0, "detail");
      break;
    case "hay":
      for (let i = 0; i < 3; i++) { const [px, pz] = at(0.3 + 0.2 * i, i * 1.9); put(DECOR.haybale, px, 0, pz, { scale: 1.9, rot: i + turn, layer: "detail" }); }
      { const [px, pz] = at(0.6, 3.6); put(DECOR.wheelbarrow, px, 0, pz, { scale: 1.7, rot: turn, layer: "detail" }); }
      break;
    case "fence":
      for (let side = 0; side < 2; side++) put(DECOR.fence, x, 0, z, { scale: 0.94, rot: (((turn + side) % 6) * 2) / 3, layer: "detail" });
      put(DECOR.gate, x, 0, z, { scale: 0.94, rot: (((turn + 3) % 6) * 2) / 3, layer: "detail" });
      { const [px, pz] = at(0.25); put(DECOR.haybale, px, 0, pz, { scale: 1.9, rot: turn, layer: "detail" }); }
      break;
    case "cart": {
      const [cx, cz] = at(0.2);
      put(DECOR.cart, cx, 0.05, cz, { scale: 1.05, rot: turn + 0.5 });
      for (let i = 0; i < 2; i++) { const [px, pz] = at(0.62, 2.2 + i * 0.5); put(DECOR.sack, px, 0, pz, { scale: 2.1, rot: i + turn, layer: "detail" }); }
      break;
    }
    case "crates":
      { const [px, pz] = at(0.25); put(DECOR.crate, px, 0, pz, { scale: 1.5, rot: turn }); }
      { const [px, pz] = at(0.55, 2); put(DECOR.crate2, px, 0, pz, { scale: 1.1, rot: turn + 1, layer: "detail" }); }
      { const [px, pz] = at(0.6, 3.3); put(DECOR.sack, px, 0, pz, { scale: 2, rot: turn, layer: "detail" }); }
      break;
    case "well":
      put(inRoof(DECOR.well, roof), x, 0, z, { scale: 1.1, rot: turn, tint });
      { const [px, pz] = at(0.62); put(DECOR.bucket, px, 0, pz, { scale: 2.2, layer: "detail" }); }
      break;
    case "trough":
      put(DECOR.trough, x, 0, z, { scale: 2.6, rot: turn });
      nature(NATURE.broadleaf, 1, 0.6, 2.2, 0.8);
      break;
    case "bare":
      for (let i = 0; i < 2; i++) nature(NATURE.grass, 4 + i, 0.55, i * 2.6, 1.1, "detail");
      break;
    default: // a garden: bushes and grass
      for (let i = 0; i < 3; i++) nature(NATURE.bushes, i, 0.35 + 0.15 * i, i * 2.1, 1.1);
      for (let i = 0; i < 3; i++) nature(NATURE.grass, 4 + i, 0.5, i * 2.1 + 1, 1.2, "detail");
  }
}

/**
 * `asleep`: the seats that sleep on this day; their districts are washed out a little. `plain`: the main view, which
 * leaves out the worker pips and the grey of idle buildings (the counts still have them). `holdings`: what each seat
 * holds at this moment, by good (coin included); each good held is one pile in the district's yard. `paths`: the
 * road tiles (`land.ts`). `woken`: the seats a policy or a message woke today. `failed`: the seats whose turn failed
 * today. `made`: what each building made the day before, by good (the cards on its hex say it).
 */
export function cityFrame(input: { layout: CityLayout; anchors: Anchors; state: DayState; asleep?: ReadonlySet<string>;
  plain?: boolean; holdings?: Readonly<Record<string, Readonly<Record<string, number>>>>; paths?: readonly PathTile[];
  woken?: ReadonlySet<string>; failed?: ReadonlySet<string>; bubbles?: readonly Bubble[];
  /** Hexes with no grass: the river's (`Land.riverKeys`) and the shipyard's (`shipyardHex`). */
  bare?: ReadonlySet<string>;
  made?: ReadonlyMap<string, Readonly<Record<string, number>>>;
  /** The run's land seed: where the monuments stand (`monumentHexes`). */
  seed?: number;
  /** Extracted per-seat Beacons & Receivers (`extractCitySignals`). Optional, backward-compatible. */
  signals?: CitySignals;
  /** Optional set of building IDs newly completed today (renders with gentle pop-in animation). */
  newBuildings?: ReadonlySet<string> }): CityFrame {
  const { layout, anchors, state, asleep, plain = false, holdings, paths, woken, failed, bubbles, bare, made, seed = 0,
    signals, newBuildings } = input;
  const badges: Badge[] = [];
  const instances: Instance[] = [];
  const blocks: Block[] = [];
  const scaffolds: Scaffold[] = [];
  const pips: Pip[] = [];
  const labels: Label[] = [];
  const warnings: string[] = [];
  const counts = { buildings: 0, constructing: 0, idle: 0, starved: 0 };
  const hexes = new Map<string, HexInfo>();
  const emitters: Emitter[] = [];
  const put = putter(instances);

  // Roads: a road tile, just above the grass hex it lies on (a bridge on the river). They show at every zoom.
  const place = (name: string) => (name === "plaza" ? "the castle" : name === "gate" ? "the docks" : agentName(name));
  // Grass on the city's meadow, lanes and empty countryside (and the odd bush on the meadow), off every road.
  const worn = new Set((paths ?? []).map((p) => `${p.q},${p.r}`));
  const now = hexesNow(layout, state.buildings.values());
  const placed = monumentsNow(state, monumentHexes(layout, seed));
  const standing = new Set([...now.shown.map((h) => `${h.plot.q},${h.plot.r}`), ...placed.map((m) => `${m.hex[0]},${m.hex[1]}`),
    ...[...layout.hexes.values()].filter((h) => h.kind.startsWith("@")).map((h) => `${h.q},${h.r}`)]);
  if (signals) {
    for (const seat of layout.seats) {
      if ((signals.beacons[seat]?.length ?? 0) > 0 || (signals.receivers[seat]?.length ?? 0) > 0) {
        const home = homeCell(layout, seat);
        if (home) {
          const [tq, tr] = signalTowerHex(layout, home);
          standing.add(`${tq},${tr}`);
        }
      }
    }
  }
  for (const t of groundTiles(layout)) {
    const k = `${t.q},${t.r}`;
    const green = ((t.kind === "meadow" || t.kind === "lane") && !(t.cell === 0 && standing.has(k))) || (t.kind === "country" && !standing.has(k));
    if (!green || worn.has(k) || bare?.has(k)) continue;
    for (const g of meadowGreenery(t.q, t.r, t.kind !== "meadow")) put(g.model, g.x, 0, g.z, { rot: (g.turn * 2) / 3, scale: g.scale, layer: "detail", ...LAND_TONE.nature });
  }
  for (const p of paths ?? []) {
    if (p.bridge) put(p.model, p.x, 0, p.z, { rot: (p.turn * 2) / 3, layer: "always" });
    else {
      put(p.model, p.x, 0.06, p.z, { rot: (p.turn * 2) / 3, gain: pathGain(p), layer: "always" }); // its trough (0.05 deep) above the grass
      // Wayside lanterns at royal highway junctions & stone milestones along busy stretches.
      if (p.highway) {
        const h = (((p.q * 73 + p.r * 151) % 6) + 6) % 6;
        const ang = (h * Math.PI) / 3 + 0.4;
        if (p.junction && (p.q + p.r) % 2 === 0) {
          put("craft_road_lantern", p.x + Math.cos(ang) * 0.78, 0, p.z + Math.sin(ang) * 0.78, { scale: 0.72, rot: (h * 2) / 3, layer: "detail" });
        } else if (p.wear >= 1 && (((p.q * 31 + p.r * 17) % 3) + 3) % 3 === 0) {
          put("craft_milestone", p.x + Math.cos(ang) * 0.76, 0, p.z + Math.sin(ang) * 0.76, { scale: 0.85, rot: (h * 2) / 3, layer: "detail" });
        }
      }
    }
    if (!p.pairs.length) continue;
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
  // The castle, at its level; with castle levels (guild_halls) its label says the level, or how far the works are.
  const works = state.castle && Object.keys(state.castle.delivered).length ? state.castle : null;
  castle(put, layout, state.castle?.level ?? 0, works ? works.delivered : null, badges);
  const open = `${state.orders.filter((o) => o.status === "open").length} orders open`;
  const share = (c: NonNullable<DayState["castle"]>) => {
    const need = sum(c.bill), got = Object.entries(c.bill).reduce((a, [g, q]) => a + Math.min(q, c.delivered[g] ?? 0), 0);
    return need ? Math.floor((100 * got) / need) : 0;
  };
  const cs = state.castle, next = (cs?.level ?? 0) + 1;
  labels.push({ key: "plaza", kind: "plaza", x: anchors.plaza[0], y: cs?.level ? (cs.level >= 3 ? 3.1 : 2.8) : 2.1, z: anchors.plaza[2], color: null,
    hit: [anchors.plaza[0], 1, anchors.plaza[2]], reach: 1.4,
    title: !cs ? "Castle" : works || !cs.level ? `Castle${cs.level ? ` · level ${cs.level}` : ""} · to level ${next}: ${share(cs)}%` : `Castle · level ${cs.level}`,
    detail: works || (cs && !cs.level) ? `works toward level ${next} · ${open}` : open });

  // Monuments on the castle's green: each built one in its look, facing the castle; a project under way as a building
  // site in scaffolding with the goods delivered so far.
  const owners = new Map(layout.seats.map((s) => [s, seatRoof(layout, s)]));
  for (const m of placed) {
    const at = hexPosition(m.hex[0], m.hex[1]), lk = MONUMENT_LOOKS[m.kind]!, plaza = layout.cells[0]!;
    const yaw = lk.showsFront ? 0.5 : Math.atan2(plaza.x - at.x, plaza.z - at.z) / (Math.PI / 2); // the camera looks from +x and +z
    const c = Math.cos(yaw * (Math.PI / 2)), sn = Math.sin(yaw * (Math.PI / 2));
    const key = `monument:${m.kind}:${m.k}`;
    if (m.built) {
      const owner = lk.owned ? owners.get(m.built.owner) : null;
      lk.pieces.forEach((p, i) => {
        const dx = p.dx ?? 0, dz = p.dz ?? 0;
        put(owner ? inRoof(p.model, owner.roof) : p.model, at.x + dx * c + dz * sn, p.dy ?? 0, at.z - dx * sn + dz * c,
          { scale: p.scale, rot: i === 0 ? yaw : yaw + (p.rot ?? 0), tint: owner?.shade ?? 0xffffff, gain: p.gain,
            layer: i === 0 || p.keep ? "always" : "detail" });
      });
      const whose = lk.owned ? `${agentName(m.built.owner)}'s · ` : "";
      labels.push({ key, kind: "building", x: at.x, y: lk.height * 0.55, z: at.z, color: owner?.swatch ?? null, title: lk.name,
        detail: `${whose}built day ${m.built.completed_day} · book value ${m.built.book_value.toLocaleString("en")}` });
    } else if (m.project) {
      put(SITE_MODELS.processor, at.x, 0, at.z, { scale: 1.25, rot: yaw });
      scaffolds.push({ x: at.x, z: at.z, height: lk.height });
      const goods = Object.entries(m.project.delivered).filter(([, q]) => q > 0).sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, 4);
      goods.forEach(([g, q], i) => {
        const pile = PILES[g]?.[pileStep(q)];
        if (!pile) return;
        const ox = -0.45 + 0.3 * i, x = at.x + ox * c + 0.72 * sn, z = at.z - ox * sn + 0.72 * c;
        putPile(put, pile, x, z, 0.6, 0);
        if (BADGED.has(g)) badges.push({ x, y: 0.45, z, item: g });
      });
      const n = m.project.contributors.length;
      labels.push({ key, kind: "building", x: at.x, y: 1.1, z: at.z, color: null, title: `${lk.name} · ${billShare(m.project)}%`,
        detail: `under way since day ${m.project.opened_day} · ${n} ${n === 1 ? "agent" : "agents"} delivered` });
    }
  }
  if (state.monuments) {
    const lost = state.monuments.built.length + state.monuments.projects.size - placed.length;
    if (lost > 0) warnings.push(`${lost} monuments are not drawn: their kind is unknown to this viewer, or the castle's green is full.`);
  }

  // While a trader is docked, its market stands on the shore: a tent, an unhitched cart, warm glowing pier lanterns, and the goods it buys.
  const docked = state.visits.find((v) => v.open);
  if (docked) {
    const m = anchors.market;
    put(MARKET_TENT, m.tent[0], 0, m.tent[2], { scale: 0.85, rot: m.cartYaw / (Math.PI / 2), layer: "near" });
    put(MERCHANT_CART, m.cart[0], 0.05, m.cart[2], { scale: 1.15, rot: m.cartYaw / (Math.PI / 2) + 1, layer: "near" });
    const sx = -Math.sin(m.cartYaw), sz = Math.cos(m.cartYaw);
    put("craft_road_lantern", m.tent[0] + sx * 0.72, 0, m.tent[2] + sz * 0.72, { scale: 0.82, rot: m.cartYaw / (Math.PI / 2), layer: "near" });
    put("craft_road_lantern", m.tent[0] - sx * 0.72, 0, m.tent[2] - sz * 0.72, { scale: 0.82, rot: m.cartYaw / (Math.PI / 2) + 2, layer: "near" });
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

  // Buildings, one kind on each hex. The model says what the buildings do; its size and props say the highest level
  // on the hex; a badge says how many stand there.
  const per: Record<string, { n: number; idle: number; starved: number }> = {};
  const roofs = new Map(layout.seats.map((s) => [s, seatRoof(layout, s)]));
  const unknownTypes = new Set<string>();
  const isIdle = (b: BuildingNow) => b.pending !== "build" && (look(b.type).kind === "house" ? b.active === 0 : b.staffed === 0);
  const isStarved = (b: BuildingNow) => b.pending !== "build" && b.starved;
  let noPlot = 0;
  for (const b of state.buildings.values()) {
    if (!now.of.has(b.id)) {
      noPlot++;
      continue;
    }
    counts.buildings++;
    if (!knownType(b.type)) unknownTypes.add(b.type);
    const seat = per[b.owner] ??= { n: 0, idle: 0, starved: 0 };
    seat.n++;
    if (b.pending === "build") counts.constructing++;
    else if (isIdle(b) || isStarved(b)) seat.idle++;
    if (isIdle(b)) counts.idle++;
    if (isStarved(b)) {
      counts.starved++;
      seat.starved++;
    }
  }
  for (const h of now.shown) {
    const bs = h.ids.map((id) => state.buildings.get(id)!), plot = h.plot, lk = look(h.kind);
    const built = bs.filter((b) => b.pending !== "build");
    const level = Math.max(0, ...built.map((b) => b.level));
    const starved = bs.some(isStarved), idle = built.length > 0 && built.every(isIdle);
    const sleeps = asleep?.has(h.seat) ?? false;
    const mine = roofs.get(h.seat), shade = mine?.shade ?? 0xffffff;
    const tint = starved ? mix(0xffffff, STARVED, 0.75) : idle && !plain ? mix(0xffffff, GREY, 0.75)
      : sleeps ? mix(shade, SLEEPY, 0.4) : shade; // a tint multiplies: a light grey is a gentle wash
    const height = hexTop(h.kind, built.length ? built : [{ level: 1 }]);
    if (!built.length) {
      put(SITE_MODELS[lk.kind], plot.x, 0, plot.z, { scale: 1.25, tint, rot: idHash(plot.key) % 4 });
    } else {
      // The hex's variant and turn come from its key, so it keeps its look as its buildings change.
      const { pieces, turn } = buildingLook(h.kind, tier(h.kind, level), plot.key);
      const isNew = !!newBuildings && bs.some((b) => newBuildings.has(b.id));
      const activeWork = built.length > 0 && !idle && !starved;
      pieces.forEach((p, i) => {
        const anim: Instance["animate"] = isNew ? "pop" : (i === 0 && h.kind === "bakery" && activeWork) ? "windmill" : undefined;
        put(inRoof(p.model, mine?.roof ?? "red"), plot.x + (p.dx ?? 0), p.dy ?? 0, plot.z + (p.dz ?? 0),
          { scale: p.scale, rot: i === 0 ? (turn * 2) / 3 : p.rot ?? 0, tint, gain: p.gain, ...(anim ? { animate: anim } : {}) });
      });
      // Living economic cues: active bakeries emit gentle hearth smoke and active kilns emit warm sparks + smoke
      // (idle or starved workshops stay visibly still so economic health reads immediately from motion).
      if (activeWork && h.kind === "bakery") {
        emitters.push({ x: plot.x - 0.15, y: height * 0.92, z: plot.z - 0.15, kind: "smoke" });
      } else if (activeWork && h.kind === "kiln") {
        emitters.push({ x: plot.x - 0.35, y: height * 0.88, z: plot.z - 0.25, kind: "spark" });
        emitters.push({ x: plot.x - 0.35, y: height * 0.95, z: plot.z - 0.25, kind: "smoke" });
      }
      // Quiet dressing on the hex, picked by its key: a wooden fence + gate on fields, a sack or a wheelbarrow behind some
      // workshops. Decoration only.
      const hash = idHash(plot.key);
      if (h.kind === "farm" || h.kind === "flax field") {
        const startSide = (hash >>> 20) % 6;
        for (let side = 0; side < 3; side++) {
          put(FENCE_MODEL, plot.x, 0, plot.z, { scale: 0.94, rot: (((startSide + side) % 6) * 2) / 3, layer: "detail" });
        }
      } else if (lk.kind === "processor" && (hash >>> 16) % 3 === 0) {
        const prop = DRESSING_MODELS[(hash >>> 20) % 2]!;
        put(prop.model, plot.x - 0.72, 0, plot.z - 0.28, { scale: prop.scale, rot: (hash >>> 22) % 4, layer: "detail" });
      }
    }
    if (bs.some((b) => b.pending)) scaffolds.push({ x: plot.x, z: plot.z, height: Math.max(height, 1.2) });
    const n = bs.length, key = `hex:${plot.key}`;
    hexes.set(key, { key: plot.key, seat: h.seat, kind: h.kind, ids: h.ids, total: h.total });
    if (n > 1) labels.push({ key: `stack:${plot.key}`, kind: "stack", x: plot.x, y: height + 0.35, z: plot.z, color: null, title: `×${n}`, detail: "" });
    // What a pointer on the hex says: kind, level, how many stand there, and what they made the day before.
    const parts = [agentName(h.seat), built.length ? `level ${level}` : "being built",
      n === 1 ? buildingStatus(bs[0]!) : `${n} here${h.total > n ? ` of ${h.total}` : ""}`];
    if (n > 1) {
      const under = bs.filter((b) => b.pending).length, hungry = bs.filter(isStarved).length;
      if (under) parts.push(`${under} under way`);
      if (hungry) parts.push(`${hungry} starved`);
    }
    if (h.kind === "guild hall") {
      const staffed = built.reduce((a, b) => a + b.staffed, 0);
      parts.push(`${staffed} ${staffed === 1 ? "worker" : "workers"}: ${staffed} policy-only ${staffed === 1 ? "action" : "actions"} the next day`);
    } else if (made && lk.kind !== "house") {
      const goods: Record<string, number> = {};
      for (const id of h.ids) for (const [g, q] of Object.entries(made.get(id) ?? {})) goods[g] = (goods[g] ?? 0) + q;
      const said = Object.entries(goods).map(([g, q]) => `${Math.round(q).toLocaleString("en")} ${g}`);
      parts.push(`made the day before: ${said.length ? said.join(", ") : "nothing"}`);
    }
    labels.push({ key, kind: "building", x: plot.x, y: height * 0.55, z: plot.z, color: mine?.swatch ?? null,
      title: `${typeName(h.kind)}${n > 1 ? ` ×${n}` : ""}`, detail: parts.join(" · ") });
    if (lk.kind !== "house" && built.length && !plain) {
      const staffed = Math.min(12, built.reduce((a, b) => a + b.staffed, 0));
      for (let i = 0; i < staffed; i++) {
        pips.push({ x: plot.x - 0.5 + (i % 6) * 0.2, y: height + 0.25 + Math.floor(i / 6) * 0.2, z: plot.z + 0.5 });
      }
    }
  }
  if (noPlot) warnings.push(`${noPlot} buildings have no hex and are not drawn (their owner is not a seat of this run).`);
  if (unknownTypes.size) {
    warnings.push(`Building types this viewer does not know, drawn as a well: ${[...unknownTypes].sort().join(", ")}.`);
  }

  // Each district's well, its landmarks (once earned), and the dressing of its empty town hexes.
  for (const cell of layout.cells) {
    if (cell.owner === null) continue;
    const seat = cell.owner, mine = roofs.get(seat), roof = mine?.roof ?? "red";
    const sleeps = asleep?.has(seat) ?? false, tint = sleeps ? mix(mine?.shade ?? 0xffffff, SLEEPY, 0.4) : mine?.shade ?? 0xffffff;
    const landmarks = [...layout.hexes.values()].filter((h) => h.cell === cell.index && h.kind.startsWith("@"));
    for (const h of landmarks) {
      const name = h.kind.slice(1), lm = LANDMARK_LOOKS[name];
      if (!lm) continue;
      // facing the yard
      const yaw = Math.atan2(cell.x - h.x, cell.z - h.z) / (Math.PI / 2);
      lm.pieces.forEach((p, i) => {
        const c = Math.cos(yaw * (Math.PI / 2)), s = Math.sin(yaw * (Math.PI / 2)), dx = p.dx ?? 0, dz = p.dz ?? 0;
        put(inRoof(p.model, roof), h.x + dx * c + dz * s, p.dy ?? 0, h.z - dx * s + dz * c,
          { scale: p.scale, rot: i === 0 ? yaw : yaw + (p.rot ?? 0), tint, gain: p.gain, layer: i === 0 ? "near" : "detail" });
      });
      labels.push({ key: `landmark:${h.key}`, kind: "building", x: h.x, y: lm.height * 0.55, z: h.z, color: mine?.swatch ?? null,
        title: lm.name, detail: `${agentName(seat)} · a landmark, earned with ${lm.why}` });
    }
    const taken = new Set([...now.shown.filter((h) => h.plot.cell === cell.index).map((h) => h.plot.slot), ...landmarks.map((h) => h.slot)]);
    const slots = districtHexes(layout, cell);
    // The workshop ring is town ground where something stands and on the ring's hexes beside it.
    const byHex = new Map(slots.map((s) => [`${s.q},${s.r}`, s]));
    const town = new Set<number>();
    for (const s of slots) {
      if (s.slot.zone !== "workshop" || !taken.has(s.slot.i)) continue;
      town.add(s.slot.i);
      for (const [dq, dr] of DIRS) {
        const n = byHex.get(`${s.q + dq},${s.r + dr}`);
        if (n?.slot.zone === "workshop") town.add(n.slot.i);
      }
    }
    const shrineAt = slots.filter((s) => town.has(s.slot.i) && !taken.has(s.slot.i))
      .sort((a, b) => a.slot.angle - b.slot.angle)[0]?.slot.i;
    for (const { slot, q, r } of slots) {
      if (slot.role === "well") {
        const { x, z } = hexPosition(q, r);
        put(inRoof(DECOR.well, roof), x, 0, z, { scale: 1.25, tint });
        continue;
      }
      if (town.has(slot.i)) townPlot(put, q, r);
      if ((slot.zone !== "core" && !town.has(slot.i)) || taken.has(slot.i)) continue;
      decorate(put, q, r, slot.zone, roof, tint, slot.i === shrineAt);
    }
  }

  // Throttle simultaneous map speech bubbles to the top MAX_MAP_BUBBLES highest-signal messages per beat
  // so N=20 Day 1 stays readable instead of burying every district under overlapping dark bars.
  const shownBubbles = new Map<string, Bubble>();
  if (bubbles?.length) {
    const score = (b: Bubble) =>
      (woken?.has(b.seat) ? 8 : 0)
      + (b.byPolicy ? 4 : 0)
      + (b.to !== "all" && b.to !== "its board" ? 3 : 0)
      + Math.min(2, b.more);
    const ranked = [...bubbles].sort((a, b) => score(b) - score(a) || (a.seat < b.seat ? -1 : a.seat > b.seat ? 1 : 0));
    for (const b of ranked.slice(0, MAX_MAP_BUBBLES)) shownBubbles.set(b.seat, b);
  }

  // Districts: the far-zoom blocks (capped stepped plinths), signal towers/beacons/receivers, meeples and labels.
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
    const home = homeCell(layout, seat)!;
    blocks.push({ seat, x: home.x, z: home.z, size: cellReach(layout) + 0.7 * HEX, height: blockHeight(s?.workers ?? 0),
      tint: plain ? mix(body, STARVED, 0.8 * share) : mix(body, GREY, 0.85 * share) });
    const parts = [`${mine.n} buildings`];
    if (mine.idle) parts.push(`${mine.idle} idle or starved`);
    if (s) parts.push(`${s.workers} workers`, `money ${s.money}`, `stock ${s.stock}`);
    else parts.push("no seat data");
    const at = anchors.district.get(seat)!;
    labels.push({ key: `district:${seat}`, kind: "district", x: at[0], y: 2.2, z: at[2], color, title: agentName(seat),
      detail: parts.join(" · "), asleep: sleeps });
    // The agent: a meeple in the seat's colour on its own hex beside the district's door spoke, with the district's
    // board-game pieces in the same colour: a player stand it stands on, a flag behind it and two stacks of tokens.
    // While the agent sleeps, the meeple lies on its back beside the empty stand, a little see-through. A gold ring
    // under it: woken today. A red ring: its turn failed today.
    const post = postPosition(layout, home), colour = roof?.roof ?? "red", shade = roof?.shade ?? 0xffffff;
    const piece = sleeps ? mix(shade, SLEEPY, 0.55) : shade;
    // Offsets on the screen: `r` to the right, `u` up (the camera looks from +x and +z).
    const onPost = (r: number, u: number) => ({ x: post.x + (r - u) * Math.SQRT1_2, z: post.z - (r + u) * Math.SQRT1_2 });
    const stand = onPost(-0.15, 0.1);
    put(STAND_MODEL(colour), stand.x, 0, stand.z, { scale: STAND, rot: 0.5, tint: piece });
    if (sleeps) {
      // head to the left, feet to the right, in front of the empty stand and clear of it
      const mid = onPost(0.3, -0.55), half = (MEEPLE_TALL * MEEPLE) / 2;
      put(MEEPLE_MODEL(colour), mid.x + half * Math.SQRT1_2, 0.2 * MEEPLE, mid.z - half * Math.SQRT1_2, { scale: MEEPLE, rot: 1.5, tint: shade, lying: true });
    } else put(MEEPLE_MODEL(colour), stand.x, STAND_TOP * STAND, stand.z, { scale: MEEPLE, rot: 0.5, tint: shade });
    const flag = onPost(0.45, 0.55);
    put(FLAG_MODEL(colour), flag.x, 0, flag.z, { scale: 0.78, rot: 0.5, tint: piece, layer: "detail", animate: "banner" });
    for (const [r, u, n] of [[-0.78, -0.05, 3], [-0.62, -0.45, 2]] as const) {
      const at = onPost(r, u);
      for (let k = 0; k < n; k++) put(TOKEN_MODEL(colour), at.x, k * 0.1 * TOKEN, at.z, { scale: TOKEN, rot: k * 0.3, tint: piece, layer: "detail" });
    }
    // Outer-Ring Signal Tower: up to 3 Beacons (owned signals) and up to 3 Receivers (external signal listeners),
    // ALWAYS mounted strictly on the district's outer-ring signal hex (stone Signal Tower once a Guild Hall is built,
    // or a compact timber signal post before then).
    const seatBeacons = signals?.beacons[seat] ?? [];
    const seatReceivers = signals?.receivers[seat] ?? [];
    if (seatBeacons.length || seatReceivers.length) {
      const mount = signalMountFor(layout, seat, state);
      if (mount) {
        if (mount.hallLevel >= 1) {
          const lvl = Math.min(3, mount.hallLevel);
          put(inRoof(`craft_signal_tower_L${lvl}_red`, colour), mount.baseX, 0, mount.baseZ, {
            scale: 1 + (lvl - 1) * 0.04,
            tint: piece,
          });
        } else {
          put("craft_signal_post", mount.baseX, 0, mount.baseZ, { scale: 0.96, tint: piece });
        }
        const slotOffsets: readonly (readonly [number, number])[] = seatBeacons.length === 1
          ? [[0, 0]]
          : seatBeacons.length === 2
            ? [[-0.11, 0.08], [0.11, -0.08]]
            : [[0, -0.11], [-0.12, 0.10], [0.12, 0.10]];
        seatBeacons.slice(0, 3).forEach((b, bi) => {
          const [ox, oz] = slotOffsets[bi]!;
          const bm = beaconModel(b);
          put(bm.model, mount.beacon[0] + ox, mount.beacon[1], mount.beacon[2] + oz, {
            scale: mount.hallLevel >= 1 ? 0.92 : 0.80,
            tint: b.broken ? 0xffffff : shade,
            animate: bm.animate,
          });
        });
        const recOffsets: readonly (readonly [number, number])[] = seatReceivers.length === 1
          ? [[0, 0]]
          : seatReceivers.length === 2
            ? [[-0.10, 0.08], [0.10, -0.08]]
            : [[0, -0.10], [-0.12, 0.10], [0.12, 0.10]];
        seatReceivers.slice(0, 3).forEach((r, ri) => {
          const [ox, oz] = recOffsets[ri]!;
          const rx = mount.receiver[0] + ox, ry = mount.receiver[1], rz = mount.receiver[2] + oz;
          if (r.omni) {
            put(r.activeToday ? "craft_receiver_crown_hot" : "craft_receiver_crown", rx, ry, rz, {
              scale: mount.hallLevel >= 1 ? 0.90 : 0.78,
              tint: r.broken ? mix(0xffffff, STARVED, 0.65) : 0xffffff,
            });
          } else {
            const target = homeCell(layout, r.sender);
            const yaw = target ? Math.atan2(target.x - rx, target.z - rz) : 0;
            put(r.activeToday ? "craft_receiver_horn_hot" : "craft_receiver_horn", rx, ry, rz, {
              scale: mount.hallLevel >= 1 ? 0.90 : 0.78,
              rot: yaw / (Math.PI / 2),
              tint: r.broken ? mix(0xffffff, STARVED, 0.65) : 0xffffff,
            });
          }
        });
        // Clickable Beacon & Receiver labels (`beacon:<seat>` / `receiver:<seat>`) so clicking opens the Signal Tower Card.
        if (seatBeacons.length) {
          labels.push({
            key: `beacon:${seat}`,
            kind: "beacon",
            x: mount.beacon[0],
            y: mount.beacon[1] + 0.68,
            z: mount.beacon[2],
            hit: [mount.beacon[0], mount.beacon[1] + 0.35, mount.beacon[2]],
            reach: 0.95,
            color: roof?.swatch ?? null,
            title: `${agentName(seat)} beacons`,
            detail: seatBeacons.map((b) => `${b.name}${b.on ? " (on)" : ""}`).join(", "),
          });
        }
        if (seatReceivers.length) {
          labels.push({
            key: `receiver:${seat}`,
            kind: "receiver",
            x: mount.receiver[0],
            y: mount.receiver[1] + 0.68,
            z: mount.receiver[2],
            hit: [mount.receiver[0], mount.receiver[1] + 0.35, mount.receiver[2]],
            reach: 0.95,
            color: roof?.swatch ?? null,
            title: `${agentName(seat)} receivers`,
            detail: `listens to ${seatReceivers.map((r) => (r.omni ? `${r.senders?.length ?? 0} seats` : agentName(r.sender))).join(", ")}`,
          });
        }
      }
    }
    // What the agent is saying, over its head: top 3 highest-signal bubbles per beat.
    const says = shownBubbles.get(seat);
    if (says) {
      labels.push({ key: `bubble:${seat}`, kind: "bubble", x: stand.x, y: 2.3, z: stand.z, color: null, title: says.text,
        detail: `→ ${says.to}${says.more ? ` · +${says.more}` : ""}`, policy: says.byPolicy });
    }
    labels.push({ key: `pawn:${seat}`, kind: "pawn", x: stand.x, y: 0.8, z: stand.z, color: roof?.swatch ?? null, title: agentName(seat),
      detail: sleeps ? "asleep" : "awake", reach: 0.9 });
    const ring = failed?.has(seat) ? STARVED : woken?.has(seat) ? 0xe2b739 : null;
    if (ring !== null) put("_ring", post.x, 0.02, post.z, { tint: ring, scale: 1.5 });
  });

  // Stockpiles: in each district's yard, one pile for each good the seat holds. The pile's model steps with the quantity.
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
        putPile(put, pile, x, z, size, g === "timber" ? 1 : 0);
        if (BADGED.has(g)) badges.push({ x, y: 0.03 + 0.7 * size, z, item: g });
      });
    }
  }

  const strangers = Object.keys(state.seats).filter((s) => !layout.seats.includes(s));
  if (strangers.length) warnings.push(`Seats in the snapshot but not in the manifest, not drawn: ${strangers.sort().join(", ")}.`);

  return { instances, blocks, scaffolds, pips, badges, labels, warnings, counts, hexes,
    ...(emitters.length ? { emitters } : {}) };
}
