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

// ---------------------------------------------------------------- the gate

/**
 * Where traders stand: the hex of the meadow's outer ring that lies farthest east, then the ones nearest to it.
 * Decoration, like every position.
 */
export function gateHexes(layout: CityLayout, count = 1): Hex[] {
  const rim = groundTiles(layout).filter((t) => t.kind === "meadow" && t.out === 2);
  const gate = rim.reduce((a, b) => (b.x > a.x + 1e-6 || (Math.abs(b.x - a.x) < 1e-6 && Math.abs(b.z) < Math.abs(a.z)) ? b : a));
  const near = rim.filter((t) => t !== gate).map((t) => ({ t, d: Math.hypot(t.x - gate.x, t.z - gate.z) }))
    .sort((a, b) => a.d - b.d || a.t.z - b.t.z);
  return [gate, ...near.slice(0, Math.max(0, count - 1)).map((n) => n.t)].map((t) => [t.q, t.r] as const);
}

// ---------------------------------------------------------------- the landscape

export interface LandPiece {
  model: string;
  x: number;
  y: number;
  z: number;
  turn: number; // sixths of a turn
  scale: number;
  tone: "grass" | "water" | "dressing";
  near: boolean; // drawn only when zoomed in
}

export interface Land { pieces: LandPiece[]; river: Hex[]; lake: Hex[] }

const WOODS_FROM = 3, HILLS_AT = 7, MOUNTAINS_FROM = 8, EDGE = 8; // hex steps out from the settlement
const lands = new WeakMap<CityLayout, Map<number, Land>>();

/** The land beyond the settlement's meadow. The same layout and seed always give the same land. */
export function landscape(layout: CityLayout, seed: number): Land {
  const cache = lands.get(layout) ?? lands.set(layout, new Map()).get(layout)!;
  const cached = cache.get(seed);
  if (cached) return cached;

  // How far each hex is from the settlement: the meadow's rings are 1 and 2; the land goes on to EDGE.
  const steps = new Map<string, number>();
  const hexes = new Map<string, Hex>();
  let rim: Hex[] = [];
  for (const t of groundTiles(layout)) {
    steps.set(key(t.q, t.r), t.out);
    if (t.kind === "meadow" && t.out === 2) rim.push([t.q, t.r]);
  }
  for (let d = WOODS_FROM; d <= EDGE; d++) {
    const next: Hex[] = [];
    for (const [q, r] of rim) {
      for (const [dq, dr] of DIRS) {
        const k = key(q + dq, r + dr);
        if (steps.has(k)) continue;
        steps.set(k, d);
        hexes.set(k, [q + dq, r + dr]);
        next.push([q + dq, r + dr]);
      }
    }
    rim = next;
  }
  const at = (h: Hex) => steps.get(key(h[0], h[1])) ?? Infinity;
  const angle = (h: Hex) => { const p = hexPosition(h[0], h[1]); return Math.atan2(p.z, p.x); };
  const turnTo = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const closest = (d: number, to: number) => [...hexes.values()].filter((h) => at(h) === d)
    .reduce((a, b) => (turnTo(angle(b), to) < turnTo(angle(a), to) ? b : a));

  // The river: down from the mountains on one side, along the outskirts, to a lake a good way round.
  const from = chance(seed, 0, 0, 1) * 2 * Math.PI, round = (chance(seed, 0, 0, 2) < 0.5 ? -1 : 1) * (1.9 + chance(seed, 0, 0, 3) * 0.9);
  const head = closest(4, from), foot = closest(4, from + round);
  const outwards = (start: Hex, to: number, towards: number) => {
    const walk = [start];
    while (at(walk[walk.length - 1]!) < to) {
      const here = walk[walk.length - 1]!;
      const up = DIRS.map(([dq, dr]) => [here[0] + dq, here[1] + dr] as const).filter((h) => at(h) === at(here) + 1);
      if (!up.length) break;
      walk.push(up.reduce((a, b) => (turnTo(angle(b), towards) < turnTo(angle(a), towards) ? b : a)));
    }
    return walk;
  };
  // Along the outskirts: the cheapest way from head to foot that stays 3 to 5 steps out and likes 4 best.
  const cost = new Map<string, number>([[key(...head), 0]]), came = new Map<string, Hex>();
  let open: Hex[] = [head];
  while (open.length) {
    open.sort((a, b) => cost.get(key(...a))! - cost.get(key(...b))!);
    const here = open.shift()!;
    if (here[0] === foot[0] && here[1] === foot[1]) break;
    for (const [dq, dr] of DIRS) {
      const next: Hex = [here[0] + dq, here[1] + dr], d = at(next);
      if (d < 3 || d > 5) continue;
      const c = cost.get(key(...here))! + (d === 4 ? 1 : 4);
      if (c >= (cost.get(key(...next)) ?? Infinity)) continue;
      cost.set(key(...next), c);
      came.set(key(...next), here);
      open.push(next);
    }
  }
  const along: Hex[] = [foot];
  while (came.has(key(...along[0]!))) along.unshift(came.get(key(...along[0]!))!);
  const source = outwards(head, EDGE, from).slice(1).reverse();
  const mouth = outwards(foot, 6, from + round);
  const middle = mouth[mouth.length - 1]!;
  const lake = new Map<string, Hex>();
  for (const h of hexes.values()) {
    const far = (Math.abs(h[0] - middle[0]) + Math.abs(h[1] - middle[1]) + Math.abs(h[0] + h[1] - middle[0] - middle[1])) / 2;
    if (at(h) >= 5 && (far <= 1 || (far === 2 && chance(seed, h[0], h[1], 4) < 0.55))) lake.set(key(...h), h);
  }
  for (const h of mouth.slice(1)) lake.set(key(...h), h);
  const river = [...source, ...along].filter((h) => !lake.has(key(...h)));
  const riverAt = new Map(river.map((h, i) => [key(...h), i]));

  const pieces: LandPiece[] = [];
  const put = (model: string, h: Hex, more: Partial<LandPiece> = {}) =>
    pieces.push({ model, ...hexPosition(h[0], h[1]), y: 0, turn: 0, scale: 1, tone: "dressing", near: false, ...more });
  const pick = <T,>(list: readonly T[], p: number): T => list[Math.min(list.length - 1, Math.floor(p * list.length))]!;
  for (const h of hexes.values()) {
    const k = key(...h), d = at(h), [q, r] = h;
    if (lake.has(k)) {
      put("hex_water", h, { tone: "water" });
      const p = chance(seed, q, r, 5);
      if (p < 0.3) put(p < 0.15 ? "waterlily_A" : "waterplant_A", h, { y: -0.2, scale: 3, near: true, turn: Math.floor(p * 40) % 6 });
      continue;
    }
    const i = riverAt.get(k);
    if (i !== undefined) {
      // The sides the water crosses: towards the hex before and the hex after. The first hex carries on off the edge
      // of the land; the last one meets the lake.
      const before = river[i - 1], after = river[i + 1] ?? [...lake.values()].find((w) => dirOf(h, w) >= 0);
      const sides = [before ? dirOf(h, before) : -1, after ? dirOf(h, after) : -1].filter((s) => s >= 0);
      if (sides.length === 1) sides.push((sides[0]! + 3) % 6);
      const tile = joinTile("river", sides.reduce((m, s) => m | (1 << s), 0));
      put(tile?.model ?? "hex_water", h, { tone: tile ? "grass" : "water", turn: tile?.turn ?? 0 });
      continue;
    }
    put("hex_grass", h, { tone: "grass" });
    // Patches, not noise: a hex shares its luck with the hexes around it.
    const patch = 0.6 * chance(seed, Math.floor((q + r / 2) / 2.2), Math.floor(r / 2.2), 6) + 0.4 * chance(seed, q, r, 7);
    const p = chance(seed, q, r, 8), turn = Math.floor(chance(seed, q, r, 9) * 6);
    const wet = DIRS.some(([dq, dr]) => riverAt.has(key(q + dq, r + dr)) || lake.has(key(q + dq, r + dr)));
    if (d >= MOUNTAINS_FROM) {
      if (p < 0.8) put(pick(["mountain_A_grass", "mountain_B_grass", "mountain_C_grass", "mountain_A", "mountain_C", "hills_B"], p / 0.8), h, { turn });
    } else if (d === HILLS_AT) {
      if (patch > 0.5) put(pick(["hills_A", "hills_B", "hills_C", "hills_A_trees", "hills_C_trees"], p), h, { turn });
      else if (p < 0.4) put("trees_A_small", h, { turn, near: true });
    } else if (patch > 0.6 && !wet) {
      put(pick(["trees_A_small", "trees_A_small", "trees_B_small"], p), h, { turn, near: true });
    } else if (p < 0.14) {
      put(pick(["tree_single_A", "tree_single_B", "rock_single_C", "hill_single_A"], p / 0.14), h, { turn, near: true });
    }
  }
  const land = { pieces, river, lake: [...lake.values()] };
  cache.set(seed, land);
  return land;
}

// ---------------------------------------------------------------- paths

/** Goods moved so far between two places, by pair. A place is a seat, "plaza" or "gate". */
export type Trades = Map<string, number>;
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
    const k = pairKey(e.seat, other);
    into.set(k, (into.get(k) ?? 0) + Math.abs(e.data.qty));
  }
  return into;
}

export interface PathTile { q: number; r: number; x: number; z: number; model: string; turn: number; wear: 0 | 1 | 2 }

const routes = new WeakMap<CityLayout, Map<string, Hex[] | null>>();

/** The hexes a path takes between two places: out of one yard, along lanes and meadow, into the other. */
function route(layout: CityLayout, a: string, b: string): Hex[] | null {
  const cache = routes.get(layout) ?? routes.set(layout, new Map()).get(layout)!;
  const k = pairKey(a, b);
  if (cache.has(k)) return cache.get(k)!;
  const open = new Set<string>();
  for (const t of groundTiles(layout)) if (t.kind === "lane" || t.kind === "meadow") open.add(key(t.q, t.r));
  const ends = (place: string): Hex[] | null => {
    if (place === "gate") return [gateHexes(layout)[0]!];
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
export function pathTiles(layout: CityLayout, trades: ReadonlyMap<string, number>): PathTile[] {
  const sides = new Map<string, { hex: Hex; mask: number; qty: number }>();
  const mark = (h: Hex, side: number, qty: number) => {
    const k = key(...h), t = sides.get(k) ?? sides.set(k, { hex: h, mask: 0, qty: 0 }).get(k)!;
    if (side >= 0) t.mask |= 1 << side;
    t.qty = Math.max(t.qty, qty);
  };
  for (const [pair, qty] of [...trades].sort(([x], [y]) => (x < y ? -1 : 1))) {
    const [a, b] = pair.split("|") as [string, string];
    const walk = route(layout, a, b);
    if (!walk) continue;
    for (let i = 0; i < walk.length; i++) {
      if (i > 0) mark(walk[i]!, dirOf(walk[i]!, walk[i - 1]!), qty);
      if (i < walk.length - 1) mark(walk[i]!, dirOf(walk[i]!, walk[i + 1]!), qty);
    }
  }
  const out: PathTile[] = [];
  for (const { hex, mask, qty } of sides.values()) {
    const tile = joinTile("road", mask);
    if (tile) out.push({ q: hex[0], r: hex[1], ...hexPosition(hex[0], hex[1]), ...tile, wear: qty >= 100 ? 2 : qty >= 20 ? 1 : 0 });
  }
  return out;
}
