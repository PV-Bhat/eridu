// The land around the settlement, the gate, and the paths that wear in between places that have traded. Pure.
//
// The landscape is decoration (decision E2): it comes from the layout and a seed (the run id) and says nothing about
// the game. Beyond the settlement's meadow lie open woodland, then hills, then mountains at the far edge. A river
// comes down from the mountains, runs through the outskirts and ends in a lake. Nothing in it moves.
//
// A path is a fact: it joins two places once goods have moved between them in the exported events. Paths run on the
// lanes between districts and on the meadow, from yard to yard, and never on a hex a building may stand on.

import type { ObserverEvent } from "../events.gen";
import { DIRS, DOOR_HEX, groundTiles, hexPosition, homeCell, YARD_HEX, type Cell, type CityLayout } from "./layout";

export type Hex = readonly [number, number];
const key = (q: number, r: number) => `${q},${r}`;

/** A stable 32-bit number from a text: the seed of a run's landscape. */
export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A number from 0 to 1 for a hex, fixed by the seed. */
function chance(seed: number, q: number, r: number, salt = 0): number {
  let h = (seed ^ Math.imul(q + 374761, 668265263) ^ Math.imul(r + 91138, 2246822519) ^ Math.imul(salt + 1, 3266489917)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

// ---------------------------------------------------------------- tiles that join

// The pack's road and river tiles, by the sides they join (bit i: the side towards DIRS[i]). Each letter is one
// shape; a turn of the tile gives the others. Read from the models' geometry.
const JOINS: readonly (readonly [string, number])[] = [
  ["A", 0b001001], ["B", 0b101000], ["C", 0b011000], ["D", 0b101010], ["E", 0b101001], ["F", 0b001011], ["G", 0b011100],
  ["H", 0b011101], ["I", 0b110110], ["J", 0b001111], ["K", 0b111110], ["L", 0b111111], ["M", 0b001000],
];
const turnMask = (mask: number, k: number) => ((mask << k) | (mask >> (6 - k))) & 63;

/** The tile whose sides are `mask`, and the sixths of a turn to give it. Null when the pack has no such tile. */
export function joinTile(kind: "road" | "river", mask: number): { model: string; turn: number } | null {
  for (const [letter, sides] of JOINS) {
    if (kind === "river" && letter === "M") continue; // a river has no dead end
    // Turning a model by k sixths moves the side at direction i to direction i - k.
    for (let k = 0; k < 6; k++) if (turnMask(mask, k) === sides) return { model: `hex_${kind}_${letter}`, turn: k };
  }
  return null;
}

const dirOf = (from: Hex, to: Hex) => DIRS.findIndex(([dq, dr]) => from[0] + dq === to[0] && from[1] + dr === to[1]);

// ---------------------------------------------------------------- the harbour

/** The side the sea lies on, as a direction on the ground. The seed picks it. */
function seaDirection(seed: number): { angle: number; x: number; z: number; round: number } {
  const from = chance(seed, 0, 0, 1) * 2 * Math.PI;
  const round = (chance(seed, 0, 0, 2) < 0.5 ? -1 : 1) * (1.9 + chance(seed, 0, 0, 3) * 0.9);
  return { angle: from + round, x: Math.cos(from + round), z: Math.sin(from + round), round };
}

export interface Harbour { gate: Hex; docks: Hex; side: number; shore: number }
const harbours = new WeakMap<CityLayout, Map<number, Harbour>>();

/**
 * Where traders land: the hex of the meadow's outer ring nearest the sea is the gate, and the docks stand on the
 * water beside it. `side` is the direction from the gate to the docks; `shore` is how far along the sea's direction
 * the water begins. Decoration, like every position.
 */
export function harbour(layout: CityLayout, seed = 0): Harbour {
  const cache = harbours.get(layout) ?? harbours.set(layout, new Map()).get(layout)!;
  const cached = cache.get(seed);
  if (cached) return cached;
  const sea = seaDirection(seed), along = (t: { x: number; z: number }) => t.x * sea.x + t.z * sea.z;
  const rim = groundTiles(layout).filter((t) => t.kind === "meadow" && t.out === 2);
  const gate = rim.reduce((a, b) => (along(b) > along(a) + 1e-6 ? b : a));
  let side = 0;
  for (let i = 1; i < 6; i++) {
    const at = (k: number) => along(hexPosition(gate.q + DIRS[k]![0], gate.r + DIRS[k]![1]));
    if (at(i) > at(side) + 1e-6) side = i;
  }
  const made = { gate: [gate.q, gate.r] as const, docks: [gate.q + DIRS[side]![0], gate.r + DIRS[side]![1]] as const, side,
    shore: along(gate) + 1.2 };
  cache.set(seed, made);
  return made;
}

// ---------------------------------------------------------------- the landscape

export interface LandPiece {
  model: string;
  x: number;
  y: number;
  z: number;
  turn: number; // sixths of a turn
  scale: number;
  tone: "grass" | "water" | "dressing" | "plain";
  detail: boolean; // drawn only when zoomed well in
}

export interface Land {
  pieces: LandPiece[];
  river: Hex[];
  sea: Hex[];
  /** Where ships lie when their trader is open, nearest the docks first; and where they wait out at sea. */
  moorings: Hex[];
  offing: Hex[];
}

const WOODS_FROM = 3, HILLS_AT = 7, EDGE = 8, SEA_TO = 12; // hex steps out from the settlement
const lands = new WeakMap<CityLayout, Map<number, Land>>();
const apart = (a: Hex, b: Hex) => (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[0] + a[1] - b[0] - b[1])) / 2;

/** The land and the sea beyond the settlement's meadow. The same layout and seed always give the same land. */
export function landscape(layout: CityLayout, seed: number): Land {
  const cache = lands.get(layout) ?? lands.set(layout, new Map()).get(layout)!;
  const cached = cache.get(seed);
  if (cached) return cached;
  const port = harbour(layout, seed), dir = seaDirection(seed);
  const along = (h: Hex) => { const p = hexPosition(h[0], h[1]); return p.x * dir.x + p.z * dir.z; };

  // How far each hex is from the settlement: the meadow's rings are 1 and 2; the land goes on to EDGE, the sea further.
  const steps = new Map<string, number>();
  const hexes = new Map<string, Hex>();
  let rim: Hex[] = [];
  for (const t of groundTiles(layout)) {
    steps.set(key(t.q, t.r), t.out);
    if (t.kind === "meadow" && t.out === 2) rim.push([t.q, t.r]);
  }
  // The shore wanders a little, except by the docks.
  const wet = (h: Hex) => along(h) >= port.shore + (apart(h, port.docks) <= 2 ? 0 : (chance(seed, h[0], h[1], 4) - 0.5) * 1.6);
  const sea = new Map<string, Hex>();
  for (let d = WOODS_FROM; d <= SEA_TO; d++) {
    const next: Hex[] = [];
    for (const [q, r] of rim) {
      for (const [dq, dr] of DIRS) {
        const k = key(q + dq, r + dr), h: Hex = [q + dq, r + dr];
        if (steps.has(k)) continue;
        steps.set(k, d);
        if (wet(h)) sea.set(k, h);
        else if (d > EDGE) continue; // past the mountains there is only sea
        hexes.set(k, h);
        next.push(h);
      }
    }
    rim = next;
  }
  const at = (h: Hex) => steps.get(key(h[0], h[1])) ?? Infinity;
  const angle = (h: Hex) => { const p = hexPosition(h[0], h[1]); return Math.atan2(p.z, p.x); };
  const turnTo = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const dry = [...hexes.values()].filter((h) => !sea.has(key(...h)));
  const closest = (d: number, to: number) => dry.filter((h) => at(h) === d)
    .reduce((a, b) => (turnTo(angle(b), to) < turnTo(angle(a), to) ? b : a));

  // The river: down from the mountains on one side, along the outskirts, to the sea a little way from the docks.
  const from = dir.angle - dir.round, end = dir.angle - Math.sign(dir.round) * 0.6;
  const head = closest(4, from), foot = closest(4, end);
  const outwards = (start: Hex, towards: number) => {
    const walk = [start];
    while (at(walk[walk.length - 1]!) < EDGE && !sea.has(key(...walk[walk.length - 1]!))) {
      const here = walk[walk.length - 1]!;
      const up = DIRS.map(([dq, dr]) => [here[0] + dq, here[1] + dr] as const).filter((h) => at(h) === at(here) + 1 && hexes.has(key(...h)));
      if (!up.length) break;
      walk.push(up.reduce((a, b) => (turnTo(angle(b), towards) < turnTo(angle(a), towards) ? b : a)));
    }
    return walk;
  };
  // Along the outskirts: the cheapest way from head to foot that stays 3 to 5 steps out and likes 4 best.
  const cost = new Map<string, number>([[key(...head), 0]]), came = new Map<string, Hex>();
  const open: Hex[] = [head];
  while (open.length) {
    open.sort((a, b) => cost.get(key(...a))! - cost.get(key(...b))!);
    const here = open.shift()!;
    if (here[0] === foot[0] && here[1] === foot[1]) break;
    for (const [dq, dr] of DIRS) {
      const next: Hex = [here[0] + dq, here[1] + dr], d = at(next);
      if (d < 3 || d > 5 || sea.has(key(...next))) continue;
      const c = cost.get(key(...here))! + (d === 4 ? 1 : 4);
      if (c >= (cost.get(key(...next)) ?? Infinity)) continue;
      cost.set(key(...next), c);
      came.set(key(...next), here);
      open.push(next);
    }
  }
  const course: Hex[] = [foot];
  while (came.has(key(...course[0]!))) course.unshift(came.get(key(...course[0]!))!);
  const river = [...outwards(head, from).slice(1).reverse(), ...course, ...outwards(foot, dir.angle).slice(1)].filter((h) => !sea.has(key(...h)));
  const riverAt = new Map(river.map((h, i) => [key(...h), i]));

  // Ships: moored a little off the docks, each clear of the next; or waiting far out, where the sea meets the edge.
  const spread = (list: Hex[], count: number) => {
    const taken: Hex[] = [];
    for (const h of list) if (taken.length < count && taken.every((t) => apart(t, h) >= 2)) taken.push(h);
    return taken;
  };
  const water = [...sea.values()].filter((h) => apart(h, port.docks) >= 2 && DIRS.every(([dq, dr]) => sea.has(key(h[0] + dq, h[1] + dr))));
  const byDocks = (a: Hex, b: Hex) => apart(a, port.docks) - apart(b, port.docks) || along(b) - along(a) || a[0] - b[0] || a[1] - b[1];
  const moorings = spread([...water].sort(byDocks), 8);
  const offing = spread(water.filter((h) => apart(h, port.docks) >= 7).sort(byDocks), 8);

  const pieces: LandPiece[] = [];
  const put = (model: string, h: Hex, more: Partial<LandPiece> = {}) =>
    pieces.push({ model, ...hexPosition(h[0], h[1]), y: 0, turn: 0, scale: 1, tone: "dressing", detail: false, ...more });
  const pick = <T,>(list: readonly T[], p: number): T => list[Math.min(list.length - 1, Math.floor(p * list.length))]!;
  for (const h of hexes.values()) {
    const k = key(...h), d = at(h), [q, r] = h;
    if (sea.has(k)) {
      put("hex_water", h, { tone: "water" });
      const p = chance(seed, q, r, 5);
      if (apart(h, port.docks) === 1 && apart(h, port.gate) > 1 && p < 0.6) put("boat", h, { y: -0.2, scale: 2.2, turn: Math.floor(p * 30) % 6, tone: "plain" });
      else if (p < 0.12 && DIRS.some(([dq, dr]) => !sea.has(key(q + dq, r + dr)))) put("waterplant_A", h, { y: -0.2, scale: 3, detail: true });
      continue;
    }
    const i = riverAt.get(k);
    if (i !== undefined) {
      // The sides the water crosses: towards the hex before and the hex after. The first hex carries on off the edge
      // of the land; the last one meets the sea.
      const before = river[i - 1], after = river[i + 1] ?? [...sea.values()].find((w) => dirOf(h, w) >= 0);
      const sides = [before ? dirOf(h, before) : -1, after ? dirOf(h, after) : -1].filter((x) => x >= 0);
      if (sides.length === 1) sides.push((sides[0]! + 3) % 6);
      const tile = joinTile("river", sides.reduce((m, x) => m | (1 << x), 0));
      put(tile?.model ?? "hex_water", h, { tone: tile ? "grass" : "water", turn: tile?.turn ?? 0 });
      continue;
    }
    put("hex_grass", h, { tone: "grass" });
    // Patches, not noise: a hex shares its luck with the hexes around it.
    const patch = 0.6 * chance(seed, Math.floor((q + r / 2) / 2.2), Math.floor(r / 2.2), 6) + 0.4 * chance(seed, q, r, 7);
    const p = chance(seed, q, r, 8), turn = Math.floor(chance(seed, q, r, 9) * 6);
    const damp = DIRS.some(([dq, dr]) => riverAt.has(key(q + dq, r + dr)) || sea.has(key(q + dq, r + dr)));
    if (d >= EDGE) {
      if (p < 0.8 && !damp) put(pick(["mountain_A_grass", "mountain_B_grass", "mountain_C_grass", "mountain_A", "mountain_C", "hills_B"], p / 0.8), h, { turn });
    } else if (d === HILLS_AT) {
      if (patch > 0.5 && !damp) put(pick(["hills_A", "hills_B", "hills_C", "hills_A_trees", "hills_C_trees"], p), h, { turn });
      else if (p < 0.4) put("trees_A_small", h, { turn, detail: true });
    } else if (patch > 0.6 && !damp) {
      put(pick(["trees_A_small", "trees_A_small", "trees_B_small"], p), h, { turn, detail: true });
    } else if (p < 0.14) {
      put(pick(["tree_single_A", "tree_single_B", "rock_single_C", "hill_single_A"], p / 0.14), h, { turn, detail: true });
    }
  }
  // The docks: a pier out from the gate, and a boat rack on the shore beside it.
  put("building_docks_red", port.docks, { turn: (6 - port.side) % 6, tone: "plain" });
  const land = { pieces, river, sea: [...sea.values()], moorings, offing };
  cache.set(seed, land);
  return land;
}

// ---------------------------------------------------------------- paths

/** Goods moved so far between two places, by pair. A place is a seat, "plaza" or "gate". */
export interface Trade {
  qty: number; // every good moved, both ways
  first: number; // the first day they traded
  kinds: string[]; // "give", "take", "escrow_in", "sale": the causes seen
  moved: Record<string, Record<string, number>>; // "S00>S03": the goods that went that way, by good
}
export type Trades = Map<string, Trade>;
/** A copy that can be added to without changing the original. */
export const copyTrades = (t: ReadonlyMap<string, Trade>): Trades => new Map([...t].map(([k, v]) =>
  [k, { ...v, kinds: [...v.kinds], moved: Object.fromEntries(Object.entries(v.moved).map(([way, goods]) => [way, { ...goods }])) }]));
export const pairOf = (key: string) => key.split("|") as [string, string];
const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * Add the trades of some events: a gift or a take between two seats, a delivery to a commission, a sale to a trader.
 * With `phases` and `applied`, only the events of the first `applied` phases count.
 */
export function addTrades(into: Trades, events: readonly ObserverEvent[], phases?: readonly string[], applied?: number): Trades {
  for (const e of events) {
    if (e.type !== "resource_flow" || !e.seat || e.data.qty >= 0) continue; // the giving end of each movement
    if (phases && applied !== undefined) {
      const i = phases.indexOf(e.phase);
      if (i < 0 || i >= applied) continue;
    }
    const { cause, counterpart } = e.data;
    const other = cause === "give" || cause === "take" ? counterpart : cause === "escrow_in" ? "plaza" : cause === "sale" ? "gate" : null;
    if (!other || other === e.seat) continue;
    const k = pairKey(e.seat, other), qty = Math.abs(e.data.qty);
    const t = into.get(k) ?? into.set(k, { qty: 0, first: e.day, kinds: [], moved: {} }).get(k)!;
    t.qty += qty;
    t.first = Math.min(t.first, e.day);
    if (!t.kinds.includes(cause)) t.kinds.push(cause);
    const way = t.moved[`${e.seat}>${other}`] ??= {};
    way[e.data.item] = (way[e.data.item] ?? 0) + qty;
  }
  return into;
}

export interface PathTile { q: number; r: number; x: number; z: number; model: string; turn: number; wear: 0 | 1 | 2;
  /** The pairs of places whose path uses this hex, as trade keys. */
  pairs: string[] }

const routes = new WeakMap<CityLayout, Map<string, Hex[] | null>>();

/**
 * The hexes a path takes between two places, from the one whose name sorts first: out of one yard, along lanes and
 * meadow, into the other. The gate's end is the docks.
 */
export function route(layout: CityLayout, a: string, b: string, seed = 0): Hex[] | null {
  const cache = routes.get(layout) ?? routes.set(layout, new Map()).get(layout)!;
  const k = `${seed}:${pairKey(a, b)}`;
  if (cache.has(k)) return cache.get(k)!;
  const open = new Set<string>();
  for (const t of groundTiles(layout)) if (t.kind === "lane" || t.kind === "meadow") open.add(key(t.q, t.r));
  const ends = (place: string): Hex[] | null => {
    if (place === "gate") return [harbour(layout, seed).docks, harbour(layout, seed).gate];
    const cell: Cell | undefined = place === "plaza" ? layout.cells[0] : homeCell(layout, place);
    return cell ? [[cell.q + YARD_HEX[0], cell.r + YARD_HEX[1]], [cell.q + DOOR_HEX[0], cell.r + DOOR_HEX[1]]] : null;
  };
  const [first, second] = a < b ? [a, b] : [b, a];
  const start = ends(first), goal = ends(second);
  let found: Hex[] | null = null;
  if (start && goal) {
    const from = start[start.length - 1]!, to = goal[goal.length - 1]!;
    open.add(key(...from));
    open.add(key(...to));
    const came = new Map<string, Hex | null>([[key(...from), null]]);
    let rim: Hex[] = [from];
    while (rim.length && !came.has(key(...to))) {
      const next: Hex[] = [];
      for (const h of rim) {
        for (const [dq, dr] of DIRS) {
          const n: Hex = [h[0] + dq, h[1] + dr], nk = key(...n);
          if (!open.has(nk) || came.has(nk)) continue;
          came.set(nk, h);
          next.push(n);
        }
      }
      rim = next;
    }
    if (came.has(key(...to))) {
      const walk: Hex[] = [to];
      for (let h = came.get(key(...to)); h; h = came.get(key(...h))) walk.unshift(h);
      found = [...start.slice(0, -1), ...walk, ...goal.slice(0, -1).reverse()];
    }
  }
  cache.set(k, found);
  return found;
}

/**
 * The road tiles of every path. A pair of places has a path once it has traded; more trade wears it darker. The
 * same trades and layout always give the same tiles, and more trades only ever add to them.
 */
export function pathTiles(layout: CityLayout, trades: ReadonlyMap<string, Trade>, seed = 0): PathTile[] {
  const sides = new Map<string, { hex: Hex; mask: number; qty: number; pairs: string[] }>();
  const mark = (h: Hex, side: number, qty: number, pair: string) => {
    const k = key(...h), t = sides.get(k) ?? sides.set(k, { hex: h, mask: 0, qty: 0, pairs: [] }).get(k)!;
    if (!t.pairs.includes(pair)) t.pairs.push(pair);
    if (side >= 0) t.mask |= 1 << side;
    t.qty = Math.max(t.qty, qty);
  };
  for (const [pair, { qty }] of [...trades].sort(([x], [y]) => (x < y ? -1 : 1))) {
    const [a, b] = pair.split("|") as [string, string];
    const walk = route(layout, a, b, seed)?.filter((h) => !(a === "gate" || b === "gate") || h !== harbour(layout, seed).docks);
    if (!walk) continue;
    for (let i = 0; i < walk.length; i++) {
      if (i > 0) mark(walk[i]!, dirOf(walk[i]!, walk[i - 1]!), qty, pair);
      if (i < walk.length - 1) mark(walk[i]!, dirOf(walk[i]!, walk[i + 1]!), qty, pair);
    }
  }
  const out: PathTile[] = [];
  for (const { hex, mask, qty, pairs } of sides.values()) {
    const tile = joinTile("road", mask);
    if (tile) out.push({ q: hex[0], r: hex[1], ...hexPosition(hex[0], hex[1]), ...tile, wear: qty >= 100 ? 2 : qty >= 20 ? 1 : 0, pairs });
  }
  return out;
}
