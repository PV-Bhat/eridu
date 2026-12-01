// The land around the settlement, the harbour, and the paths that wear in between places that have traded. Pure.
//
// The landscape is decoration (decision E2): it comes from the layout and a seed (the run id) and says nothing about
// the game. The world forms a grand regular hexagon: terraced mountains and forested foothills rise along the inland
// rim, natural woodland groves soften the transition into the settlement's meadow, a sinuous river runs down from the
// highlands to the sea, and a smooth sandy coastline frames the harbour and open sea in front. Nothing in it moves.
//
// The roads are laid on day 0 (streets first): each district's own streets, and main roads from every district to
// the castle and from the castle to the docks, on the lanes between districts and on the meadow. Carts drive on them,
// and a road wears darker with the goods carted over it.

import type { ObserverEvent } from "../events.gen";
import { CASTLE_RINGS, cellHexes, DEFAULT_PLAN, DIRS, doorWay, emptyLayout, gateHex, groundTiles, hexDistance, hexPosition, placeCell,
  roomOf, slotHex, spiral, type Cell, type CityLayout } from "./layout";
import { NATURE, type NatureLook } from "./looks";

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

/** Smooth 2D value noise over world coordinates so forests and foothills form cohesive patches, not salt-and-pepper noise. */
function smoothNoise(seed: number, x: number, z: number, scale: number, salt: number): number {
  const sx = x / scale, sz = z / scale;
  const x0 = Math.floor(sx), z0 = Math.floor(sz);
  const fx = sx - x0, fz = sz - z0;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = chance(seed, x0, z0, salt), b = chance(seed, x0 + 1, z0, salt);
  const c = chance(seed, x0, z0 + 1, salt), d = chance(seed, x0 + 1, z0 + 1, salt);
  return (a + (b - a) * ux) * (1 - uz) + (c + (d - c) * ux) * uz;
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

// Coast tiles by their water-facing sides (read directly from the glTF surface geometry):
//   A: 1 water edge (d1), B: 2 adjacent (d1,d2), C: 3 adjacent (d0,d1,d2), D: 4 adjacent (d0,d1,d2,d5).
const COAST_JOINS: readonly (readonly [string, number])[] = [
  ["A", 0b000010], ["B", 0b000110], ["C", 0b000111], ["D", 0b100111],
];

/** The coast tile whose water-facing sides are `waterMask`, and its sixths of a turn. Null when non-contiguous or empty. */
export function coastTile(waterMask: number): { model: string; turn: number } | null {
  if (waterMask === 0 || waterMask === 63) return null;
  for (const [letter, sides] of COAST_JOINS) {
    for (let k = 0; k < 6; k++) if (turnMask(waterMask, k) === sides) return { model: `hex_coast_${letter}`, turn: k };
  }
  return null;
}

const dirOf = (from: Hex, to: Hex) => DIRS.findIndex(([dq, dr]) => from[0] + dq === to[0] && from[1] + dr === to[1]);

// ---------------------------------------------------------------- the harbour

/**
 * The side the sea lies on, as a direction on the ground. Picked deterministically from the seed within the
 * camera-facing front arc (+45° ± 65°) so the harbour and sea sit cleanly in front while mountains frame the back.
 */
export function seaDirection(seed: number): { angle: number; x: number; z: number; riverSide: number } {
  const angle = Math.PI / 4 + (chance(seed, 0, 0, 1) - 0.5) * 2.25;
  const riverSide = chance(seed, 0, 0, 2) < 0.5 ? -1 : 1;
  return { angle, x: Math.cos(angle), z: Math.sin(angle), riverSide };
}

export interface Harbour { gate: Hex; docks: Hex; side: number; shore: number }
const harbours = new WeakMap<CityLayout, Map<number, Harbour>>();
const starts = new Map<string, CityLayout>();

/** The city of day 0 for any later layout of the same run: what the harbour, the routes and the land plan are made from. */
export function startOf(layout: CityLayout): CityLayout {
  const k = `${layout.seats.join("\u0001")}|${layout.away ? `${layout.away.x},${layout.away.z}` : ""}|${JSON.stringify(layout.plan ?? null)}`;
  return starts.get(k) ?? starts.set(k, emptyLayout(layout.seats, layout.away, layout.plan)).get(k)!;
}

/**
 * Where traders land: the hex of the meadow's outer ring nearest the sea is the gate, and the docks stand on the
 * water beside it. `side` is the direction from the gate to the docks; `shore` is how far along the sea's direction
 * the water begins. Decoration, like every position.
 */
export function harbour(layout: CityLayout, seed = 0): Harbour {
  layout = startOf(layout); // the harbour stays where it was on day 0, however the city grows
  const cache = harbours.get(layout) ?? harbours.set(layout, new Map()).get(layout)!;
  const cached = cache.get(seed);
  if (cached) return cached;
  const sea = seaDirection(seed), along = (t: { x: number; z: number }) => t.x * sea.x + t.z * sea.z;
  const tiles = groundTiles(layout);
  const occupied = new Set(tiles.map((t) => key(t.q, t.r)));
  const rim = tiles.filter((t) => t.kind === "meadow" && t.out === 2);
  const gate = rim.reduce((a, b) => (along(b) > along(a) + 1e-6 ? b : a));
  let side = -1, bestAlong = -Infinity;
  for (let i = 0; i < 6; i++) {
    const nq = gate.q + DIRS[i]![0], nr = gate.r + DIRS[i]![1];
    if (occupied.has(key(nq, nr))) continue;
    const v = along(hexPosition(nq, nr));
    if (v > bestAlong + 1e-6) { bestAlong = v; side = i; }
  }
  if (side < 0) side = 0;
  const made: Harbour = {
    gate: [gate.q, gate.r] as const,
    docks: [gate.q + DIRS[side]![0], gate.r + DIRS[side]![1]] as const,
    side,
    shore: along(gate) + 1.0,
  };
  cache.set(seed, made);
  return made;
}

// ---------------------------------------------------------------- the landscape

export type LandTone = "meadow" | "forest" | "highland" | "coast" | "river" | "shallow" | "water" | "hill" | "tree" | "nature" | "dressing" | "plain";

export interface LandPiece {
  model: string;
  x: number;
  y: number;
  z: number;
  turn: number; // sixths of a turn
  scale: number;
  tone: LandTone;
  detail: boolean; // drawn only when zoomed well in
}

export interface Land {
  pieces: LandPiece[];
  river: Hex[];
  sea: Hex[];
  /** Where ships lie when their trader is open, nearest the docks first; and where they wait out at sea. */
  moorings: Hex[];
  offing: Hex[];
  /** The river's hexes, as "q,r": the city draws no ground tile where its ground lies on the river. */
  riverKeys: ReadonlySet<string>;
}

type TileKind = "sea" | "river" | "coast" | "land";
interface Plan {
  tiles: Map<string, { hex: Hex; kind: TileKind; pieces: LandPiece[] }>;
  riverTile: Map<string, { model: string; turn: number }>;
  river: Hex[];
  sea: Hex[];
  moorings: Hex[];
  offing: Hex[];
  /** Raised hexes (hills, mountains): a road goes round them when it can. */
  raised: ReadonlySet<string>;
  /** The board's radius: there is no land beyond it. */
  radius: number;
}

const lands = new WeakMap<CityLayout, Map<number, Land>>();
const plans = new WeakMap<CityLayout, Map<number, Plan>>();
// The harbour's buildings and props: the clearing round the city never removes them.
const HARBOUR_PIECES: ReadonlySet<string> = new Set(["building_docks_red", "building_shipyard_red", "building_watchtower_red", "boatrack", "anchor", "crate_long_A"]);
const apart = (a: Hex, b: Hex) => hexDistance(a[0], a[1], b[0], b[1]);

/**
 * The land and the sea beyond the settlement's meadow. The land is planned once per run (`plan`); a growing city only
 * clears it: nothing stands on the city's ground (an annex lane on the river gets a bridge), and a one-hex ring round
 * the ground is flat grass. The same layout and seed always give the same land, and a city that grows never moves a
 * tree, a rock, the river or the coast outside the ground it takes and that ring.
 */
export function landscape(layout: CityLayout, seed: number): Land {
  const cache = lands.get(layout) ?? lands.set(layout, new Map()).get(layout)!;
  const cached = cache.get(seed);
  if (cached) return cached;
  const planned = plan(startOf(layout), seed);
  const ground = new Map(groundTiles(layout).map((t) => [key(t.q, t.r), t.kind]));
  const ring = new Set<string>();
  for (const k of ground.keys()) {
    const [q, r] = k.split(",").map(Number) as [number, number];
    for (const [dq, dr] of DIRS) if (!ground.has(key(q + dq, r + dr))) ring.add(key(q + dq, r + dr));
  }
  const pieces: LandPiece[] = [];
  for (const [k, t] of planned.tiles) {
    const at = hexPosition(t.hex[0], t.hex[1]);
    if (ground.has(k)) {
      const river = planned.riverTile.get(k);
      if (river) {
        pieces.push({ model: river.model, ...at, y: 0, turn: river.turn, scale: 1, tone: "river", detail: false });
      }
      continue;
    }
    const harbourPieces = t.pieces.filter((p) => HARBOUR_PIECES.has(p.model)); // the harbour stays, cleared or not
    if (ring.has(k) && harbourPieces.length) {
      pieces.push(...t.pieces.filter((p) => p.model.startsWith("hex_") || HARBOUR_PIECES.has(p.model)));
      continue;
    }
    if (ring.has(k) && t.kind === "land") {
      // cleared and flat: grass, a couple of tufts
      pieces.push({ model: "hex_grass", ...at, y: 0, turn: 0, scale: 1, tone: "meadow", detail: false });
      for (const g of meadowGreenery(t.hex[0], t.hex[1], true)) {
        pieces.push({ model: g.model, x: g.x, y: 0, z: g.z, turn: g.turn, scale: g.scale, tone: "nature", detail: true });
      }
      continue;
    }
    if (ring.has(k) && t.kind === "coast") {
      pieces.push(t.pieces[0]!); // the shore tile, nothing on it
      continue;
    }
    pieces.push(...t.pieces);
  }
  const land: Land = { pieces, river: planned.river, sea: planned.sea, moorings: planned.moorings, offing: planned.offing,
    riverKeys: new Set(planned.riverTile.keys()) };
  cache.set(seed, land);
  return land;
}

/**
 * The land of a run, planned around its day-0 city: every district's room is part of the city's ground from day 0
 * (`groundTiles`), so the sea and the river keep out of it, with a margin, and the city grows inside it without the
 * land changing. Each piece is filed under its hex.
 */
function plan(layout: CityLayout, seed: number): Plan {
  const cache = plans.get(layout) ?? plans.set(layout, new Map()).get(layout)!;
  const cached = cache.get(seed);
  if (cached) return cached;

  const port = harbour(layout, seed), dir = seaDirection(seed);
  const alongPos = (x: number, z: number) => x * dir.x + z * dir.z;
  const perpPos = (x: number, z: number) => -x * dir.z + z * dir.x;
  const along = (h: Hex) => { const p = hexPosition(h[0], h[1]); return alongPos(p.x, p.z); };

  // Record every settlement hex and compute the grand regular hexagonal board radius.
  const ground = new Set<string>();
  const steps = new Map<string, number>();
  let maxSettlementR = 0;
  let bfsRim: Hex[] = [];
  const lanes = new Set<string>(); // the river never runs on the city's ground (kept for the tiles it would need)
  const riverSteps = new Map<string, number>();
  let riverRim: Hex[] = [];
  for (const t of groundTiles(layout)) {
    const k = key(t.q, t.r);
    ground.add(k);
    steps.set(k, t.out);
    riverSteps.set(k, t.out);
    maxSettlementR = Math.max(maxSettlementR, hexDistance(0, 0, t.q, t.r));
    if (t.kind === "meadow" && t.out === 2 && t.cell === -1) { bfsRim.push([t.q, t.r]); riverRim.push([t.q, t.r]); }
  }
  const docksR = hexDistance(0, 0, port.docks[0], port.docks[1]);
  const border = layout.cells.length > 25 ? 6 : 8;
  const worldR = Math.max(maxSettlementR + border, docksR + 9);

  // Fill the entire regular hexagon of radius `worldR` centered at (0, 0), excluding settlement ground tiles.
  const hexes = new Map<string, Hex>();
  for (let q = -worldR; q <= worldR; q++) {
    const rMin = Math.max(-worldR, -q - worldR);
    const rMax = Math.min(worldR, -q + worldR);
    for (let r = rMin; r <= rMax; r++) {
      const k = key(q, r);
      if (!ground.has(k)) hexes.set(k, [q, r]);
    }
  }

  // BFS distance out from the settlement's meadow rim over the hexagonal board.
  for (let d = 3; bfsRim.length > 0; d++) {
    const next: Hex[] = [];
    for (const [q, r] of bfsRim) {
      for (const [dq, dr] of DIRS) {
        const nk = key(q + dq, r + dr);
        if (steps.has(nk) || !hexes.has(nk)) continue;
        steps.set(nk, d);
        next.push([q + dq, r + dr]);
      }
    }
    bfsRim = next;
  }
  const distOut = (h: Hex) => steps.get(key(h[0], h[1])) ?? worldR;
  for (let d = 3; riverRim.length > 0; d++) {
    const next: Hex[] = [];
    for (const [q, r] of riverRim) {
      for (const [dq, dr] of DIRS) {
        const nk = key(q + dq, r + dr);
        if (riverSteps.has(nk) || !hexes.has(nk)) continue;
        riverSteps.set(nk, d);
        next.push([q + dq, r + dr]);
      }
    }
    riverRim = next;
  }
  const riverOut = (h: Hex) => riverSteps.get(key(h[0], h[1])) ?? worldR;

  // Natural curving coastline along the front of the hexagon; always calm and open around the docks.
  const phase1 = chance(seed, 1, 2, 11) * Math.PI * 2;
  const phase2 = chance(seed, 3, 4, 12) * Math.PI * 2;
  const sea = new Map<string, Hex>();
  const docksKey = key(...port.docks);
  for (const [k, h] of hexes) {
    if (k === docksKey) { sea.set(k, h); continue; }
    const p = hexPosition(h[0], h[1]);
    const a = alongPos(p.x, p.z), perp = perpPos(p.x, p.z);
    const nearDocks = apart(h, port.docks);
    // Gentle cove curve: quiet near the harbour, organic sweep along the flanks.
    const coveFactor = Math.min(1, Math.max(0, (nearDocks - 2) / 4));
    const wave = coveFactor * (2.2 * Math.sin(perp * 0.085 + phase1) + 1.3 * Math.cos(perp * 0.17 + phase2));
    if (a >= port.shore + wave) sea.set(k, h);
  }

  // Smooth the coastline so every coastal land hex cleanly matches one of `hex_coast_A..D` (no isolated spikes).
  for (let pass = 0; pass < 3; pass++) {
    const toSea: Hex[] = [];
    const toLand: string[] = [];
    for (const [k, h] of hexes) {
      if (k === docksKey) continue;
      let mask = 0, wetN = 0;
      for (let d = 0; d < 6; d++) {
        if (sea.has(key(h[0] + DIRS[d]![0], h[1] + DIRS[d]![1]))) { mask |= 1 << d; wetN++; }
      }
      if (!sea.has(k)) {
        if (wetN > 0 && !coastTile(mask)) toSea.push(h);
      } else {
        // Fill tiny 1-hex inland puddles surrounded on 5+ sides by land.
        if (wetN <= 1 && apart(h, port.docks) > 2) toLand.push(k);
      }
    }
    for (const h of toSea) sea.set(key(...h), h);
    for (const k of toLand) sea.delete(k);
    if (!toSea.length && !toLand.length) break;
  }

  // Identify up to 2 harbour flank hexes beside the gate/docks (dry outland hexes bordering the sea) so the river stays clear.
  const harbourFlanks: Hex[] = [];
  const flankCandidates = [...hexes.values()]
    .filter((h) => !sea.has(key(...h)) && apart(h, port.docks) <= 2 && apart(h, port.gate) <= 2
      && DIRS.some(([eq, er]) => sea.has(key(h[0] + eq, h[1] + er))))
    .sort((a, b) => apart(a, port.gate) - apart(b, port.gate) || apart(a, port.docks) - apart(b, port.docks) || a[0] - b[0] || a[1] - b[1]);
  for (const h of flankCandidates) {
    if (harbourFlanks.length >= 2) break;
    if (harbourFlanks.every((f) => apart(f, h) >= 2)) harbourFlanks.push(h);
  }
  const harbourArea = new Set<string>([docksKey, ...harbourFlanks.map((h) => key(...h))]);

  // Scenic river: flows from a northern/flank rim spring, meanders through the wooded valley, and enters the sea away from the docks.
  const angleOf = (h: Hex) => { const p = hexPosition(h[0], h[1]); return Math.atan2(p.z, p.x); };
  const angleDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const dryHexes = [...hexes.values()].filter((h) => !sea.has(key(...h)));
  const springTarget = dir.angle + Math.PI - dir.riverSide * (0.45 + chance(seed, 5, 6, 13) * 0.45);
  const rimDry = dryHexes.filter((h) => hexDistance(0, 0, h[0], h[1]) === worldR);
  const spring = (rimDry.length ? rimDry : dryHexes).reduce((a, b) =>
    angleDiff(angleOf(b), springTarget) < angleDiff(angleOf(a), springTarget) ? b : a);

  // Mouth goals: dry hexes directly bordering the sea, on the river's side, at least 4 hexes clear of the docks.
  const mouthGoals = new Set<string>();
  const mouthTarget = dir.angle + dir.riverSide * (0.55 + chance(seed, 7, 8, 14) * 0.35);
  const coastalDry = dryHexes.filter((h) =>
    !harbourArea.has(key(...h)) && apart(h, port.docks) >= 4
    && DIRS.some(([dq, dr]) => sea.has(key(h[0] + dq, h[1] + dr))));
  if (coastalDry.length) {
    const preferred = coastalDry.reduce((a, b) =>
      angleDiff(angleOf(b), mouthTarget) < angleDiff(angleOf(a), mouthTarget) ? b : a);
    mouthGoals.add(key(...preferred));
  } else {
    for (const h of dryHexes) {
      if (DIRS.some(([dq, dr]) => sea.has(key(h[0] + dq, h[1] + dr)))) mouthGoals.add(key(...h));
    }
  }

  // Dijkstra from spring to mouth: prefers staying 4..6 steps outside the settlement with gentle organic meanders.
  const rCost = new Map<string, number>([[key(...spring), 0]]);
  const rCame = new Map<string, Hex>();
  const rOpen: Hex[] = [spring];
  let mouthReached: Hex | null = null;
  while (rOpen.length) {
    let bestIdx = 0, bestVal = rCost.get(key(...rOpen[0]!))!;
    for (let i = 1; i < rOpen.length; i++) {
      const v = rCost.get(key(...rOpen[i]!))!;
      if (v < bestVal) { bestVal = v; bestIdx = i; }
    }
    const here = rOpen.splice(bestIdx, 1)[0]!;
    const hk = key(...here);
    if (mouthGoals.has(hk)) { mouthReached = here; break; }
    for (const [dq, dr] of DIRS) {
      const next: Hex = [here[0] + dq, here[1] + dr], nk = key(...next);
      if (!hexes.has(nk) || sea.has(nk) || harbourArea.has(nk)) continue;
      if (!mouthGoals.has(nk) && apart(next, port.docks) < 3) continue;
      const d = riverOut(next);
      // Stay cleanly clear of the meadow (prefer d >= 4) and gently away from the very edge once inside the valley.
      const bandPenalty = d <= 3 ? 6 : d <= 6 ? 1.0 : 2.6;
      const wobble = 0.65 * chance(seed, next[0], next[1], 19);
      const nextCost = bestVal + bandPenalty + wobble;
      if (nextCost < (rCost.get(nk) ?? Infinity)) {
        rCost.set(nk, nextCost);
        rCame.set(nk, here);
        rOpen.push(next);
      }
    }
  }
  const river: Hex[] = [];
  if (mouthReached) {
    let cur: Hex | undefined = mouthReached;
    while (cur) { river.unshift(cur); cur = rCame.get(key(...cur)); }
  }
  const riverAt = new Map(river.map((h, i) => [key(...h), i]));

  // Ships: moored near the docks in open water (each separated by >= 2 hexes); or waiting far out on the horizon.
  const spread = (list: Hex[], count: number) => {
    const taken: Hex[] = [];
    for (const h of list) if (taken.length < count && taken.every((t) => apart(t, h) >= 2)) taken.push(h);
    return taken;
  };
  const openWater = [...sea.values()].filter((h) => apart(h, port.docks) >= 2 && DIRS.every(([dq, dr]) => sea.has(key(h[0] + dq, h[1] + dr))));
  const byDocks = (a: Hex, b: Hex) => apart(a, port.docks) - apart(b, port.docks) || along(b) - along(a) || a[0] - b[0] || a[1] - b[1];
  const moorings = spread([...openWater].sort(byDocks), 8);
  const offing = spread(openWater.filter((h) => apart(h, port.docks) >= 7).sort(byDocks), 8);

  // Elevation map for dry, non-river, non-coastal, non-harbour hexes:
  //   0: valley & woodland, 1: rolling foothills terrace (y = 0.45), 2: back alpine ridge (y = 0.9).
  const elev = new Map<string, 0 | 1 | 2>();
  const backThreshold = port.shore - 5;
  const wetOrHarbour = new Set<string>();
  for (const h of dryHexes) {
    const k = key(...h);
    const touchesWet = DIRS.some(([dq, dr]) => {
      const nk = key(h[0] + dq, h[1] + dr);
      return sea.has(nk) || riverAt.has(nk);
    });
    if (riverAt.has(k) || touchesWet || harbourArea.has(k) || apart(h, port.gate) <= 3) {
      wetOrHarbour.add(k);
      elev.set(k, 0);
      continue;
    }
    const rHex = hexDistance(0, 0, h[0], h[1]);
    const d = distOut(h);
    const p = hexPosition(h[0], h[1]);
    // Multi-octave coherent ridge noise so foothills and alpine ridges form sculpted chains along the inland rim.
    const n = 0.65 * smoothNoise(seed, p.x, p.z, 10.5, 21) + 0.35 * smoothNoise(seed, p.x, p.z, 4.8, 22);
    const ridge = 0.72 * smoothNoise(seed, p.x, p.z, 14, 41) + 0.28 * smoothNoise(seed, p.x, p.z, 6.5, 42);
    const inland = alongPos(p.x, p.z) < backThreshold;
    const rim = rHex >= worldR - 2;
    if (inland && d >= 5 && rim && ridge > 0.56) {
      elev.set(k, 2);
    } else if (inland && d >= 4 && ((rHex >= worldR - 3 && ridge > 0.43) || (d >= 5 && n > 0.63))) {
      elev.set(k, 1);
    } else {
      elev.set(k, 0);
    }
  }
  // Ensure every tier-2 alpine ridge hex sits inside a coherent tier-1 foothill apron (no abrupt sheer drops to valley).
  for (const h of dryHexes) {
    const k = key(...h);
    if (elev.get(k) !== 2) continue;
    for (const [dq, dr] of DIRS) {
      const nk = key(h[0] + dq, h[1] + dr);
      if (elev.get(nk) === 0 && !wetOrHarbour.has(nk) && distOut([h[0] + dq, h[1] + dr]) >= 4) {
        elev.set(nk, 1);
      }
    }
  }

  const tiles: Plan["tiles"] = new Map();
  const riverTile: Plan["riverTile"] = new Map();
  const riverModel = (h: Hex, ri: number) => {
    const [q, r] = h, before = river[ri - 1];
    const after = river[ri + 1] ?? DIRS.map(([dq, dr]) => [q + dq, r + dr] as const).find((w) => sea.has(key(...w)));
    const sides = [before ? dirOf(h, before) : -1, after ? dirOf(h, after) : -1].filter((x) => x >= 0);
    if (sides.length === 1) sides.push((sides[0]! + 3) % 6);
    const tile = joinTile("river", sides.reduce((m, x) => m | (1 << x), 0));
    let model = tile?.model ?? "hex_water";
    if (model === "hex_river_A" && chance(seed, q, r, 31) < 0.55) model = "hex_river_A_curvy";
    return { model, turn: tile?.turn ?? 0, tone: (tile ? "river" : "water") as LandTone };
  };
  for (const [k, ri] of riverAt) if (lanes.has(k)) { const m = riverModel(river[ri]!, ri); riverTile.set(k, { model: m.model, turn: m.turn }); }
  let pieces: LandPiece[] = [];
  const file = (h: Hex, kind: TileKind) => {
    const k = key(...h);
    const t = tiles.get(k) ?? tiles.set(k, { hex: h, kind, pieces: [] }).get(k)!;
    pieces = t.pieces;
  };
  const put = (model: string, h: Hex, more: Partial<LandPiece> = {}) =>
    pieces.push({ model, ...hexPosition(h[0], h[1]), y: 0, turn: 0, scale: 1, tone: "dressing", detail: false, ...more });
  const putAt = (model: string, x: number, z: number, more: Partial<LandPiece> = {}) =>
    pieces.push({ model, x, y: 0, z, turn: 0, scale: 1, tone: "dressing", detail: false, ...more });
  const pick = <T,>(list: readonly T[], p: number): T => list[Math.min(list.length - 1, Math.floor(p * list.length))]!;
  // Loose nature (the Forest Nature pack): `count` pieces spread round the hex at stable spots, each a little turned and
  // sized differently. The first piece of a "keep" scatter stays drawn when zoomed out.
  const scatter = (h: Hex, list: readonly NatureLook[] | ((roll: number, i: number) => NatureLook), count: number, salt: number,
    more: Partial<LandPiece> & { inner?: number; outer?: number; keep?: boolean; sizes?: readonly [number, number] } = {}) => {
    const { inner = 0.15, outer = 0.72, keep = false, sizes = [0.8, 1.2], ...rest } = more;
    const c = hexPosition(h[0], h[1]), [q, r] = h;
    const start = chance(seed, q, r, salt) * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const a = start + (i * 2 * Math.PI) / count + (chance(seed, q, r, salt + 1 + i) - 0.5) * 0.9;
      const rad = inner + (outer - inner) * Math.sqrt(chance(seed, q, r, salt + 11 + i));
      const roll = chance(seed, q, r, salt + 21 + i);
      const look = typeof list === "function" ? list(roll, i) : pick(list, roll);
      const size = sizes[0] + (sizes[1] - sizes[0]) * chance(seed, q, r, salt + 31 + i);
      putAt(look.model, c.x + Math.cos(a) * rad, c.z + Math.sin(a) * rad,
        { tone: "nature", detail: !(keep && i === 0), turn: chance(seed, q, r, salt + 41 + i) * 6, scale: look.scale * size, ...rest });
    }
  };

  // 1. Sea hexes (shallow turquoise near land, deep sea blue further out), boats & coastal waterplants.
  for (const [k, h] of sea) {
    const [q, r] = h;
    file(h, "sea");
    const isShallow = DIRS.some(([dq, dr]) => {
      const nk = key(q + dq, r + dr);
      return !sea.has(nk) && (hexes.has(nk) || ground.has(nk));
    }) || apart(h, port.docks) <= 2;
    put("hex_water", h, { tone: isShallow ? "shallow" : "water" });
    const p = chance(seed, q, r, 5);
    if (apart(h, port.docks) === 1 && apart(h, port.gate) > 1 && p < 0.65) {
      put("boat", h, { y: -0.2, scale: 2.2, turn: Math.floor(p * 30) % 6, tone: "plain" });
    } else if (isShallow && k !== docksKey && apart(h, port.docks) > 1) {
      if (p < 0.09) put(pick(["waterplant_A", "waterplant_B", "waterplant_C"], p / 0.09), h, { y: -0.2, scale: 2.8, turn: Math.floor(p * 60) % 6, detail: true });
      else if (p < 0.14) put(pick(["waterlily_A", "waterlily_B"], (p - 0.09) / 0.05), h, { y: -0.19, scale: 2.6, turn: Math.floor(p * 60) % 6, detail: true });
    }
  }

  // 2. Dry hexes: river, coastline, terraced foothills & mountains, cohesive woodland groves.
  for (const h of dryHexes) {
    const k = key(...h), [q, r] = h;
    const p = chance(seed, q, r, 8), turn = Math.floor(chance(seed, q, r, 9) * 6);

    // River tile (with curvy straight variants & bank reeds).
    const ri = riverAt.get(k);
    file(h, ri !== undefined ? "river" : "land");
    if (ri !== undefined) {
      const { model, turn: rturn, tone } = riverModel(h, ri);
      put(model, h, { tone, turn: rturn });
      riverTile.set(k, { model, turn: rturn });
      if (p < 0.38 && ri > 0 && ri < river.length - 1) {
        const pos = hexPosition(q, r);
        putAt(pick(["waterplant_A", "waterplant_B", "waterplant_C", "waterlily_A", "waterlily_B"], p / 0.38),
          pos.x + (p - 0.19) * 1.4, pos.z + (chance(seed, q, r, 33) - 0.5) * 0.45,
          { y: -0.09, scale: 2.2, turn, detail: true });
      }
      continue;
    }

    // Regions, from low-frequency fields: woods, sunlit glades, rocky ground, lush ground, and stand species.
    const pos = hexPosition(q, r);
    const forest = 0.65 * smoothNoise(seed, pos.x, pos.z, 8.5, 25) + 0.35 * smoothNoise(seed, pos.x, pos.z, 3.8, 26);
    const clearing = smoothNoise(seed, pos.x, pos.z, 6.2, 29); // organic sunlit forest clearings
    const rocky = 0.7 * smoothNoise(seed, pos.x, pos.z, 7, 51) + 0.3 * smoothNoise(seed, pos.x, pos.z, 2.6, 52);
    const nearRiver = DIRS.some(([dq, dr]) => riverAt.has(key(q + dq, r + dr)));
    const lush = smoothNoise(seed, pos.x, pos.z, 5.5, 61) + (nearRiver ? 0.25 : 0);
    const kind = smoothNoise(seed, pos.x, pos.z, 6, 71);
    const stand = (roll: number) => pick(roll < 0.8 ? (kind < 0.5 ? NATURE.broadleaf : NATURE.tall) : (kind < 0.5 ? NATURE.tall : NATURE.broadleaf), roll < 0.8 ? roll / 0.8 : (roll - 0.8) / 0.2);
    // A rock cluster: mostly pebbles and stones round one or two larger rocks; boulders only on very rocky ground.
    const rocks = (h: Hex, count: number, salt: number, more: Parameters<typeof scatter>[4] = {}) =>
      scatter(h, (roll, i) => pick(i === 0 && rocky > 0.64 ? NATURE.boulders : i < 2 ? NATURE.stones : NATURE.pebbles, roll),
        count, salt, { sizes: [0.65, 1.4], ...more });
    const greenery = (h: Hex, salt: number, more: Parameters<typeof scatter>[4] = {}) => {
      const tufts = lush > 0.6 ? 5 : lush > 0.4 ? 4 : 3;
      scatter(h, NATURE.grass, tufts, salt, { sizes: [0.9, 1.6], ...more });
      const g = chance(seed, q, r, salt + 90);
      if (g < 0.45 + lush * 0.45) scatter(h, NATURE.bushes, g < 0.3 ? 2 : 1, salt + 50, { inner: 0.3, sizes: [0.8, 1.5], ...more });
      // Meadow wildflowers on lush open ground and sunlit glades
      if (lush > 0.52 && g > 0.48 && g < 0.82) {
        const wy = more.y ?? 0;
        putAt("craft_wildflowers", pos.x + (chance(seed, q, r, salt + 91) - 0.5) * 0.9, pos.z + (chance(seed, q, r, salt + 92) - 0.5) * 0.9,
          { y: wy, scale: 0.85 + g * 0.4, turn: (turn + 1) % 6, tone: "plain", detail: true });
      }
    };

    // Coastal transition tile (`hex_coast_A..E`) whenever a land hex meets the sea.
    let waterMask = 0;
    for (let d = 0; d < 6; d++) if (sea.has(key(q + DIRS[d]![0], r + DIRS[d]![1]))) waterMask |= 1 << d;
    const coast = coastTile(waterMask);
    if (coast) {
      file(h, "coast");
      put(coast.model, h, { tone: "coast", turn: coast.turn });
      if (!harbourArea.has(k)) {
        if (rocky > 0.6 && p < 0.5) rocks(h, 2 + Math.floor(p * 4), 40, { inner: 0.2, outer: 0.5 });
        else if (p < 0.55) scatter(h, NATURE.grass, 2, 40, { inner: 0.25, outer: 0.5, sizes: [0.7, 1.2] });
      }
      continue;
    }

    // Check inner concave bay corner (`hex_coast_E`: 0 full water edges, but 2 adjacent coastal neighbors share a diagonal sea hex).
    let innerCornerTurn = -1;
    for (let d = 0; d < 6; d++) {
      const n1: Hex = [q + DIRS[d]![0], r + DIRS[d]![1]];
      const n2: Hex = [q + DIRS[(d + 1) % 6]![0], r + DIRS[(d + 1) % 6]![1]];
      const diag: Hex = [q + DIRS[d]![0] + DIRS[(d + 1) % 6]![0], r + DIRS[d]![1] + DIRS[(d + 1) % 6]![1]];
      if (sea.has(key(...diag)) && !sea.has(key(...n1)) && !sea.has(key(...n2)) && hexes.has(key(...n1)) && hexes.has(key(...n2))) {
        // hex_coast_E has its sandy notch between d1 and d2 -> turn so (1 - turn) === d
        innerCornerTurn = (1 - d + 6) % 6;
        break;
      }
    }
    if (innerCornerTurn >= 0 && !harbourArea.has(k)) {
      file(h, "coast");
      put("hex_coast_E", h, { tone: "coast", turn: innerCornerTurn });
      continue;
    }

    const tier = elev.get(k) ?? 0;
    const d = distOut(h);

    if (tier === 2) {
      // A range: grassy and wooded mountains, bare rock only on the highest ridge.
      const ridge = smoothNoise(seed, pos.x, pos.z, 13, 41);
      put("hex_grass", h, { y: 0.9, tone: "highland" });
      const peaks = ridge > 0.72
        ? ["mountain_A", "mountain_B", "mountain_C", "mountain_A_grass", "mountain_B_grass", "mountain_C_grass"]
        : ["mountain_A_grass_trees", "mountain_B_grass_trees", "mountain_C_grass_trees", "mountain_A_grass", "mountain_B_grass",
          "hills_A_trees", "hills_B_trees", "hills_C_trees"];
      put(pick(peaks, p), h, { y: 0.9, turn, tone: "hill" });
    } else if (tier === 1) {
      put("hex_grass", h, { y: 0.45, tone: "highland" });
      if (p < 0.35) {
        put(pick(["hills_A", "hills_B", "hills_C", "hills_A_trees", "hills_C_trees"], p / 0.35), h, { y: 0.45, turn, tone: "hill" });
      } else if (forest > 0.48) {
        scatter(h, stand, 2 + Math.floor(p * 3), 60, { y: 0.45, keep: true, sizes: [0.65, 1.35] });
        greenery(h, 70, { y: 0.45 });
      } else if (rocky > 0.5) {
        rocks(h, 3 + Math.floor(p * 3), 80, { y: 0.45 });
        if (p > 0.8) scatter(h, NATURE.bare, 1, 85, { y: 0.45, inner: 0.4, sizes: [0.7, 1.2] });
        scatter(h, NATURE.grass, 2, 90, { y: 0.45, sizes: [0.7, 1.2] });
      } else {
        greenery(h, 95, { y: 0.45 });
      }
    } else {
      // Check if this lowland hex can form a smooth sloped ramp up to an adjacent tier-1 foothill.
      let slopeTurn = -1;
      if (!nearRiver && !harbourArea.has(k) && d >= 4) {
        for (let dirHigh = 0; dirHigh < 6; dirHigh++) {
          const highN = elev.get(key(q + DIRS[dirHigh]![0], r + DIRS[dirHigh]![1])) ?? 0;
          const lowN = elev.get(key(q + DIRS[(dirHigh + 3) % 6]![0], r + DIRS[(dirHigh + 3) % 6]![1])) ?? 0;
          const side1 = elev.get(key(q + DIRS[(dirHigh + 1) % 6]![0], r + DIRS[(dirHigh + 1) % 6]![1])) ?? 0;
          const side5 = elev.get(key(q + DIRS[(dirHigh + 5) % 6]![0], r + DIRS[(dirHigh + 5) % 6]![1])) ?? 0;
          if (highN >= 1 && lowN === 0 && side1 >= 1 && side5 >= 1) {
            // hex_grass_sloped_low is high on d0,d1,d5 and low on d3 -> turn so (0 - turn) === dirHigh
            slopeTurn = (6 - dirHigh) % 6;
            break;
          }
        }
      }
      if (slopeTurn >= 0) {
        put("hex_grass_sloped_low", h, { y: 0, tone: "highland", turn: slopeTurn });
        continue;
      }
      // Woods grow in cohesive patches with sunlit glades; their edges thin out into wildflower meadows and hedgerows;
      // rocky outcrops cluster where rocky noise peaks, and lush reeds line the riverbanks.
      const groveBoost = nearRiver ? 0.08 : d <= 3 ? -0.12 : 0.04;
      const gladeCut = clearing > 0.78 ? -0.22 : 0; // natural forest clearing
      const density = forest + groveBoost + gladeCut;
      const isWoodland = density > 0.58 && !harbourArea.has(k);
      put("hex_grass", h, { tone: isWoodland ? "forest" : "meadow" });
      if (harbourArea.has(k)) continue;
      if (density > 0.68) {
        if (p < 0.3) put(pick(["trees_A_large", "trees_B_large"], p / 0.3), h, { turn, tone: "tree", detail: d <= 4 });
        else scatter(h, stand, 3 + Math.floor(p * 3), 100, { keep: d > 4, sizes: [0.6, 1.4] });
        scatter(h, NATURE.bushes, 1 + Math.floor(p * 2), 110, { inner: 0.5, outer: 0.82, sizes: [0.7, 1.3] });
      } else if (density > 0.58) {
        scatter(h, stand, 2 + Math.floor(p * 2), 120, { keep: true, sizes: [0.6, 1.35] });
        greenery(h, 130);
      } else if (density > 0.5 && p < 0.6) {
        scatter(h, stand, 1, 150, { inner: 0.1, outer: 0.5, sizes: [0.6, 1.25] });
        greenery(h, 160);
      } else {
        if (nearRiver) {
          scatter(h, NATURE.reeds, 4, 190, { inner: 0.32, outer: 0.78, sizes: [0.75, 1.35] });
          if (rocky > 0.58) rocks(h, 2, 195, { inner: 0.3, outer: 0.65 });
        }
        greenery(h, 200);
        if (rocky > 0.62 && p < 0.55) {
          rocks(h, 2 + Math.floor(p * 4), 220, { inner: 0.25 });
        } else if (!nearRiver && d >= 3 && d <= 5 && p > 0.82) {
          // Countryside stone-and-bush hedgerow framing the outer meadow
          put("craft_hedgerow", h, { scale: 0.95, turn, tone: "plain", detail: true });
        }
      }
    }
  }

  // 3. Harbour complex: the pier on the docks hex, plus a shipyard and coastal beacon tower nestled on the landward side of adjacent shore flanks.
  file(port.docks, "sea");
  put("building_docks_red", port.docks, { turn: (6 - port.side) % 6, tone: "plain" });
  const shoreTurn = (6 - port.side) % 6;
  const insetX = -dir.x * 0.28, insetZ = -dir.z * 0.28;
  if (harbourFlanks[0]) {
    const f0 = harbourFlanks[0], pos = hexPosition(f0[0], f0[1]);
    file(f0, "coast");
    putAt("building_shipyard_red", pos.x + insetX, pos.z + insetZ, { scale: 0.88, turn: shoreTurn, tone: "plain" });
    putAt("boatrack", pos.x + insetX + 0.52, pos.z + insetZ + 0.45, { scale: 1.9, turn: (shoreTurn + 1) % 6, tone: "plain", detail: true });
  }
  if (harbourFlanks[1]) {
    const f1 = harbourFlanks[1], pos = hexPosition(f1[0], f1[1]);
    file(f1, "coast");
    putAt("building_watchtower_red", pos.x + insetX, pos.z + insetZ, { scale: 1.02, turn: shoreTurn, tone: "plain" });
    putAt("anchor", pos.x + insetX - 0.5, pos.z + insetZ + 0.42, { scale: 1.9, turn: shoreTurn, tone: "plain", detail: true });
    putAt("crate_long_A", pos.x + insetX + 0.48, pos.z + insetZ - 0.35, { scale: 1.6, turn: (shoreTurn + 2) % 6, tone: "plain", detail: true });
  }

  const raised = new Set([...elev].filter(([, v]) => v > 0).map(([k]) => k));
  const made: Plan = { tiles, riverTile, river, sea: [...sea.values()], moorings, offing, raised, radius: worldR };
  cache.set(seed, made);
  return made;
}

/**
 * Greenery on one of the city's own meadow hexes (not the land around it): 2 to 4 grass tufts and sometimes a bush,
 * kept off the hex's centre (`grassOnly`: no bush). The city draws them only on hexes with no worn path.
 */
export function meadowGreenery(q: number, r: number, grassOnly = false): { model: string; x: number; z: number; turn: number; scale: number }[] {
  const c = hexPosition(q, r), out: { model: string; x: number; z: number; turn: number; scale: number }[] = [];
  const add = (list: readonly NatureLook[], i: number, salt: number, sizes: readonly [number, number]) => {
    const a = chance(0, q, r, salt + i) * Math.PI * 2, rad = 0.35 + 0.4 * chance(0, q, r, salt + 10 + i);
    const look = list[Math.floor(chance(0, q, r, salt + 20 + i) * list.length)]!;
    out.push({ model: look.model, x: c.x + Math.cos(a) * rad, z: c.z + Math.sin(a) * rad, turn: chance(0, q, r, salt + 30 + i) * 6,
      scale: look.scale * (sizes[0] + (sizes[1] - sizes[0]) * chance(0, q, r, salt + 40 + i)) });
  };
  const tufts = 2 + Math.floor(chance(0, q, r, 300) * 3);
  for (let i = 0; i < tufts; i++) add(NATURE.grass, i, 310, [0.9, 1.5]);
  if (!grassOnly && chance(0, q, r, 360) < 0.3) add(NATURE.bushes, 0, 370, [0.8, 1.3]);
  return out;
}

/**
 * Where the shipyard stands when the land has no dry shore beside the docks for it (the shore there is the city's own
 * meadow): a meadow hex of the day-0 city on the shore beside the docks, not the gate. Null when the land placed it.
 */
export function shipyardHex(layout: CityLayout, seed: number): Hex | null {
  const start = startOf(layout), port = harbour(start, seed), planned = plan(start, seed);
  if ([...planned.tiles.values()].some((t) => t.pieces.some((p) => p.model.startsWith("building_shipyard")))) return null;
  const sea = new Set(planned.sea.map((h) => key(...h)));
  const shore = groundTiles(start).filter((t) => t.kind === "meadow" && apart([t.q, t.r], port.docks) === 1
    && !(t.q === port.gate[0] && t.r === port.gate[1]) && DIRS.some(([dq, dr]) => sea.has(key(t.q + dq, t.r + dr))))
    .sort((a, b) => a.q - b.q || a.r - b.r);
  return shore[0] ? [shore[0].q, shore[0].r] : null;
}

/**
 * Where a docked trader's market stands: a meadow hex of the day-0 city beside the gate, on the shore if one is,
 * nearest the docks, and neither the gate (the road's end) nor the shipyard's hex. Null when there is none.
 */
export function marketHex(layout: CityLayout, seed: number): Hex | null {
  const start = startOf(layout), port = harbour(start, seed), yard = shipyardHex(start, seed);
  const sea = new Set(plan(start, seed).sea.map((h) => key(...h)));
  const wet = (t: { q: number; r: number }) => DIRS.some(([dq, dr]) => sea.has(key(t.q + dq, t.r + dr)));
  const spots = groundTiles(start).filter((t) => t.kind === "meadow" && apart([t.q, t.r], port.gate) === 1
    && !(yard && t.q === yard[0] && t.r === yard[1]))
    .sort((a, b) => Number(wet(b)) - Number(wet(a)) || apart([a.q, a.r], port.docks) - apart([b.q, b.r], port.docks) || a.q - b.q || a.r - b.r);
  return spots[0] ? [spots[0].q, spots[0].r] : null;
}

/** Where a trader's ship ties up: alongside the pier, its bow to the shore. World position and heading (`yaw`: the
 * bow's direction as an angle from +z towards +x). Also the water hex just off the pier's end, where ships turn in. */
export interface Berth { x: number; z: number; yaw: number; approach: Hex }
const berths = new WeakMap<CityLayout, Map<number, Berth>>();

export function berth(layout: CityLayout, seed: number): Berth {
  layout = startOf(layout);
  const cache = berths.get(layout) ?? berths.set(layout, new Map()).get(layout)!;
  const cached = cache.get(seed);
  if (cached) return cached;
  const port = harbour(layout, seed), sea = new Set(plan(layout, seed).sea.map((h) => key(...h)));
  const dock = hexPosition(port.docks[0], port.docks[1]);
  const step = hexPosition(DIRS[port.side]![0], DIRS[port.side]![1]), len = Math.hypot(step.x, step.z);
  const out = { x: step.x / len, z: step.z / len }; // along the pier, out to sea
  // The pier's side that faces open water: the neighbour hex on that side is sea.
  const left = sea.has(key(port.docks[0] + DIRS[(port.side + 1) % 6]![0], port.docks[1] + DIRS[(port.side + 1) % 6]![1]));
  const across = left ? { x: -out.z, z: out.x } : { x: out.z, z: -out.x };
  // keep the side whose neighbour is water; when neither or both are, the left side
  const ahead: Hex = [port.docks[0] + DIRS[port.side]![0], port.docks[1] + DIRS[port.side]![1]];
  const made: Berth = {
    x: dock.x + out.x * 0.25 + across.x * 0.8, z: dock.z + out.z * 0.25 + across.z * 0.8,
    yaw: Math.atan2(-out.x, -out.z),
    approach: sea.has(key(...ahead)) ? ahead : port.docks,
  };
  cache.set(seed, made);
  return made;
}

/** The shortest way by water between two sea hexes (both ends included), or just the two ends when there is none. */
export function seaRoute(layout: CityLayout, seed: number, from: Hex, to: Hex): Hex[] {
  const sea = new Set(plan(startOf(layout), seed).sea.map((h) => key(...h)));
  const came = new Map<string, Hex | null>([[key(...from), null]]);
  const queue: Hex[] = [from];
  for (let i = 0; i < queue.length; i++) {
    const h = queue[i]!;
    if (h[0] === to[0] && h[1] === to[1]) break;
    for (const [dq, dr] of DIRS) {
      const n: Hex = [h[0] + dq, h[1] + dr], k = key(...n);
      if (!sea.has(k) || came.has(k)) continue;
      came.set(k, h);
      queue.push(n);
    }
  }
  if (!came.has(key(...to))) return [from, to];
  const way: Hex[] = [];
  for (let h: Hex | null = to; h; h = came.get(key(...h)) ?? null) way.unshift(h);
  return way;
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
    const { cause, counterpart, visit } = e.data;
    const other = cause === "give" || cause === "take" ? counterpart : cause === "escrow_in" ? "plaza"
      : cause === "sale" ? (visit === "tavern" || visit === "pilgrims" ? "plaza" : "gate") : null; // E11: the monuments' buyers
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
  pairs: string[];
  /** A bridge over the river (its model stands on the river tile). */
  bridge?: boolean;
  /** Main royal highway (castle ↔ districts ↔ docks) vs warm earthen district street. */
  highway?: boolean;
  /** Continuous trade wear (0..1, log-scaled from trade volume) for smooth visual darkening. */
  traffic?: number;
  /** Road junction (3+ connected sides): candidate for a wayside lantern or milestone. */
  junction?: boolean;
}

// ---------------------------------------------------------------- the road network

/** A small binary heap of [cost, value], cheapest first. */
class Heap<T> {
  private a: [number, T][] = [];
  get size() { return this.a.length; }
  push(cost: number, v: T) {
    const a = this.a;
    a.push([cost, v]);
    for (let i = a.length - 1; i > 0;) {
      const p = (i - 1) >> 1;
      if (a[p]![0] <= a[i]![0]) break;
      [a[p], a[i]] = [a[i]!, a[p]!];
      i = p;
    }
  }
  pop(): [number, T] {
    const a = this.a, top = a[0]!, last = a.pop()!;
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l]![0] < a[m]![0]) m = l;
        if (r < a.length && a[r]![0] < a[m]![0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!];
        i = m;
      }
    }
    return top;
  }
}

/** The roads of a city: every road as a walk of hexes, and which hexes each hex is joined to. */
export interface Network { roads: Hex[][]; next: Map<string, Set<string>>; hexes: Set<string> }


function joinRoad(net: Network, walk: Hex[]) {
  if (walk.length < 2) return;
  net.roads.push(walk);
  for (let i = 0; i < walk.length; i++) {
    const k = key(...walk[i]!);
    net.hexes.add(k);
    const n = net.next.get(k) ?? net.next.set(k, new Set()).get(k)!;
    if (i > 0) n.add(key(...walk[i - 1]!));
    if (i < walk.length - 1) n.add(key(...walk[i + 1]!));
  }
}

/**
 * The cheapest road from `from` to any hex `goal` accepts, along hex edges: a turn costs a little, so a road runs
 * straight or bends gently; it follows an existing road when one is near (so roads join at junctions instead of
 * running side by side), keeps to the lanes, goes round hills, and crosses the river only straight over one hex
 * (a bridge). `cost` gives a hex's price, or Infinity where no road may go.
 */
function roadSearch(from: Hex, goal: (k: string) => boolean, cost: (h: Hex, k: string) => number, river: ReadonlySet<string>,
  roads: ReadonlySet<string>): Hex[] | null {
  type State = { h: Hex; d: number }; // d: the direction it arrived in (-1 at the start)
  const sk = (h: Hex, d: number) => `${h[0]},${h[1]},${d}`;
  const best = new Map<string, number>([[sk(from, -1), 0]]);
  const came = new Map<string, string | null>([[sk(from, -1), null]]);
  const heap = new Heap<State>();
  heap.push(0, { h: from, d: -1 });
  let end: string | null = null;
  while (heap.size) {
    const [c, { h, d }] = heap.pop();
    const here = sk(h, d);
    if (c > (best.get(here) ?? Infinity)) continue;
    if (d >= 0 && goal(key(...h))) { end = here; break; }
    for (let nd = 0; nd < 6; nd++) {
      const turn = d < 0 ? 0 : Math.min(Math.abs(nd - d), 6 - Math.abs(nd - d));
      if (turn > 1) continue;                     // no sharp turns
      let n: Hex = [h[0] + DIRS[nd]![0], h[1] + DIRS[nd]![1]];
      let k = key(...n), via: Hex | null = null;
      if (river.has(k) && !roads.has(k)) {        // over the river: straight on, one hex, onto dry land
        via = n;
        n = [n[0] + DIRS[nd]![0], n[1] + DIRS[nd]![1]];
        k = key(...n);
        if (river.has(k)) continue;
      }
      const w = cost(n, k) + (via ? 1 + 3 : 0);
      if (!Number.isFinite(w)) continue;
      const nc = c + w + 0.35 * turn;
      const ns = sk(n, nd);
      if (nc < (best.get(ns) ?? Infinity)) {
        best.set(ns, nc);
        came.set(ns, via ? `${here}|${via[0]},${via[1]}` : here);
        heap.push(nc, { h: n, d: nd });
      }
    }
  }
  if (!end) return null;
  const walk: Hex[] = [];
  for (let s: string | null = end; s;) {
    const [q, r] = s.split(",").map(Number) as [number, number];
    walk.unshift([q, r]);
    const back: string | null = came.get(s) ?? null;
    if (back?.includes("|")) {
      const [prev, via] = back.split("|") as [string, string];
      const [vq, vr] = via.split(",").map(Number) as [number, number];
      walk.unshift([vq, vr]);
      s = prev;
    } else s = back;
  }
  return walk;
}

const networks = new WeakMap<CityLayout, Map<number, Network>>();

/**
 * The main roads of a run's city, laid on day 0: one from the castle's door to the docks, then one from each
 * district's gate (where its door spoke leaves its room, facing the castle) to the nearest road, so every district
 * reaches the castle and the docks and the roads meet at junctions. A road runs on the lanes and the meadow, never
 * through a district's room or the castle's courtyard, goes round hills when it can, and crosses the river straight
 * over one hex, on a bridge.
 */
export function roadNetwork(layout: CityLayout, seed: number): Network {
  const start = startOf(layout);
  const cache = networks.get(start) ?? networks.set(start, new Map()).get(start)!;
  const cached = cache.get(seed);
  if (cached) return cached;
  const net: Network = { roads: [], next: new Map(), hexes: new Set() };
  const planned = plan(start, seed), port = harbour(start, seed), R = roomOf(start);
  const river = new Set(planned.riverTile.keys()), sea = new Set(planned.sea.map((h) => key(...h)));
  const lane = new Set(groundTiles(start).filter((t) => t.kind === "lane").map((t) => key(t.q, t.r)));
  const plaza = start.cells[0]!, districts = start.cells.filter((c) => c.owner !== null);
  const docks = key(...port.docks);
  const cost = (ends: ReadonlySet<string>) => (h: Hex, k: string): number => {
    if (ends.has(k)) return 1;
    if (sea.has(k) || hexDistance(0, 0, h[0], h[1]) > planned.radius - 1) return Infinity;
    if (hexDistance(plaza.q, plaza.r, h[0], h[1]) <= CASTLE_RINGS) return Infinity; // the courtyard and its wall
    for (const c of districts) if (hexDistance(c.q, c.r, h[0], h[1]) <= R) return Infinity; // a district's room
    if (net.hexes.has(k)) return 0.3;
    return (lane.has(k) ? 0.8 : 1) + (planned.raised.has(k) ? 1.5 : 0);
  };
  const door = gateHex(start, plaza), gate = key(...port.gate);
  const out = roadSearch(door, (k) => k === gate, cost(new Set([key(...door), gate])), river, net.hexes);
  if (out) joinRoad(net, [...out, port.docks]);
  const order = [...districts].sort((a, b) => hexDistance(a.q, a.r, plaza.q, plaza.r) - hexDistance(b.q, b.r, plaza.q, plaza.r) || a.index - b.index);
  for (const c of order) {
    const from = gateHex(start, c), k0 = key(...from);
    if (net.hexes.has(k0)) continue;
    const walk = roadSearch(from, (k) => net.hexes.has(k) && !river.has(k) && k !== docks, cost(new Set([k0])), river, net.hexes);
    if (walk) joinRoad(net, walk);
  }
  cache.set(seed, net);
  return net;
}

const routes = new WeakMap<CityLayout, Map<string, Hex[] | null>>();

/**
 * The hexes a cart takes between two places, from the one whose name sorts first: out of one yard along its door
 * spoke, along the main roads (`roadNetwork`), and in along the other's door spoke to its yard. The gate's end is the
 * docks. Null when the roads do not join them.
 */
export function route(layout: CityLayout, a: string, b: string, seed = 0): Hex[] | null {
  layout = startOf(layout); // the districts, the castle, the docks and the roads are all there on day 0
  const cache = routes.get(layout) ?? routes.set(layout, new Map()).get(layout)!;
  const k = `${seed}:${pairKey(a, b)}`;
  if (cache.has(k)) return cache.get(k)!;
  const net = roadNetwork(layout, seed);
  const ends = (place: string): Hex[] | null => {
    if (place === "gate") return [harbour(layout, seed).docks, harbour(layout, seed).gate];
    const cell: Cell | undefined = placeCell(layout, place);
    return cell ? doorWay(layout, cell) : null;
  };
  const [first, second] = a < b ? [a, b] : [b, a];
  const start = ends(first), goal = ends(second);
  let found: Hex[] | null = null;
  if (start && goal) {
    const from = key(...start[start.length - 1]!), to = key(...goal[goal.length - 1]!);
    const came = new Map<string, string | null>([[from, null]]);
    const queue = [from];
    for (let i = 0; i < queue.length && !came.has(to); i++) {
      for (const n of net.next.get(queue[i]!) ?? []) if (!came.has(n)) { came.set(n, queue[i]!); queue.push(n); }
    }
    if (came.has(to)) {
      const walk: Hex[] = [];
      for (let h: string | null = to; h; h = came.get(h) ?? null) {
        const [q, r] = h.split(",").map(Number) as [number, number];
        walk.unshift([q, r]);
      }
      found = [...start.slice(0, -1), ...walk, ...goal.slice(0, -1).reverse()];
    }
  }
  cache.set(k, found);
  return found;
}

/** The bridge models a main road crosses the river on. */
export const BRIDGES = ["building_bridge_A", "building_bridge_B"] as const;

const streetLinks = new WeakMap<CityLayout, Map<number, { sides: Map<string, number>; skip: Set<string> }>>();

/** Every road hex of a run's city and the sides it joins (bit i: towards DIRS[i]): the main roads, and in each
 *  district its door spoke, its ring street and its side spokes. `skip`: joined but drawn as something else (a yard,
 *  the docks, inside the castle). */
export function streets(layout: CityLayout, seed: number): { sides: Map<string, number>; skip: Set<string> } {
  const start = startOf(layout);
  const cache = streetLinks.get(start) ?? streetLinks.set(start, new Map()).get(start)!;
  const cached = cache.get(seed);
  if (cached) return cached;
  const sides = new Map<string, number>(), skip = new Set<string>();
  const link = (a: Hex, b: Hex) => {
    const d = dirOf(a, b);
    if (d < 0) return;
    sides.set(key(...a), (sides.get(key(...a)) ?? 0) | (1 << d));
    sides.set(key(...b), (sides.get(key(...b)) ?? 0) | (1 << ((d + 3) % 6)));
  };
  const walk = (hexes: readonly Hex[]) => { for (let i = 1; i < hexes.length; i++) link(hexes[i - 1]!, hexes[i]!); };
  for (const road of roadNetwork(start, seed).roads) walk(road);
  skip.add(key(...harbour(start, seed).docks));
  const core = start.plan?.core ?? DEFAULT_PLAN.core, R = roomOf(start);
  for (const c of start.cells) {
    const way = doorWay(start, c);
    walk(way);
    skip.add(key(...way[0]!));                    // the yard (the castle: inside its wall)
    if (c.owner === null) continue;
    const ring = core + 1, from = core >= 2 ? 1 : ring;
    const around = Array.from({ length: 6 * ring }, (_, i) => {
      const [dq, dr] = spiral(cellHexes(ring - 1) + i);
      return slotHex(c, { dq, dr });
    });
    walk([...around, around[0]!]);
    for (const d of [2, 4]) {
      const spoke: Hex[] = [];
      for (let k = from === 1 ? 0 : from; k <= core + 2; k++) spoke.push(slotHex(c, { dq: DIRS[d]![0] * k, dr: DIRS[d]![1] * k }));
      walk(spoke);
    }
  }
  const made = { sides, skip };
  cache.set(seed, made);
  return made;
}

/**
 * The road tiles of the city: every street and main road, laid on day 0, each tile joining its neighbours. A road
 * wears darker with the goods carted over it, and a hex the carts of a traded pair of places pass knows the pair.
 * Where a road crosses the river it is a bridge. The same trades and layout always give the same tiles.
 */
export function pathTiles(layout: CityLayout, trades: ReadonlyMap<string, Trade>, seed = 0): PathTile[] {
  const { sides, skip } = streets(layout, seed);
  const used = new Map<string, { qty: number; pairs: string[] }>();
  for (const [pair, { qty }] of [...trades].sort(([x], [y]) => (x < y ? -1 : 1))) {
    const [a, b] = pair.split("|") as [string, string];
    for (const h of route(layout, a, b, seed) ?? []) {
      const u = used.get(key(...h)) ?? used.set(key(...h), { qty: 0, pairs: [] }).get(key(...h))!;
      u.qty = Math.max(u.qty, qty);
      if (!u.pairs.includes(pair)) u.pairs.push(pair);
    }
  }
  const start = startOf(layout);
  const river = plan(start, seed).riverTile;
  const mainRoads = roadNetwork(start, seed).hexes;
  const out: PathTile[] = [];
  for (const [k, mask] of sides) {
    if (skip.has(k)) continue;
    const [q, r] = k.split(",").map(Number) as [number, number];
    const u = used.get(k), qty = u?.qty ?? 0, pairs = u?.pairs ?? [];
    const wear = qty >= 100 ? 2 : qty >= 20 ? 1 : 0;
    const traffic = qty > 0 ? Math.min(1, Math.log1p(qty) / Math.log1p(300)) : 0;
    const highway = mainRoads.has(k);
    // Count connected sides to spot junctions (3+ edges)
    let degree = 0;
    for (let bit = 0; bit < 6; bit++) if (mask & (1 << bit)) degree++;
    const junction = degree >= 3;
    const across = [0, 1, 2].find((i) => mask === ((1 << i) | (1 << (i + 3))));
    if (river.has(k) && across !== undefined) {
      // The bridge's span runs along its model's z axis: turned so it runs from side `across` to the side opposite.
      const model = BRIDGES[(q * 7 + r * 13 + 1000) % 2]!;
      out.push({ q, r, ...hexPosition(q, r), model, turn: 1.5 - across, wear, pairs, bridge: true, highway, traffic, junction });
      continue;
    }
    const tile = joinTile("road", mask);
    if (tile) out.push({ q, r, ...hexPosition(q, r), ...tile, wear, pairs, highway, traffic, junction });
  }
  return out;
}

const monumentPlots = new WeakMap<CityLayout, Map<number, Hex[]>>();

/**
 * Where monuments stand: the castle's green round its courtyard (rings 3 and out), off every main road, the river,
 * the shipyard and the trader's market. Ring 4 first (a hex of grass between them and the castle's wall), then ring 3,
 * then further out; in a ring, the hexes the camera sees first (the camera
 * looks from +x and +z: the castle hides what stands behind it), and the hexes beside the castle's door last, so its
 * gate stays clear. Fixed for a run: the same layout and seed, the same hexes.
 */
export function monumentHexes(layout: CityLayout, seed: number): Hex[] {
  const start = startOf(layout);
  const cache = monumentPlots.get(start) ?? monumentPlots.set(start, new Map()).get(start)!;
  const cached = cache.get(seed);
  if (cached) return cached;
  const plaza = start.cells[0]!, roads = roadNetwork(start, seed).hexes, river = landscape(start, seed).riverKeys;
  const taken = new Set([shipyardHex(start, seed), marketHex(start, seed)].flatMap((h) => (h ? [key(...h)] : [])));
  const door = hexPosition(...gateHex(start, plaza)), at = hexPosition(plaza.q, plaza.r);
  // the angle between a hex and a direction, both seen from the castle, in ten-thousandths of a radian
  const off = (q: number, r: number, toward: number) => {
    const p = hexPosition(q, r), a = Math.atan2(p.z - at.z, p.x - at.x) - toward;
    return Math.round(Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) * 1e4);
  };
  const doorAngle = Math.atan2(door.z - at.z, door.x - at.x), camera = Math.PI / 4;
  const RINGS = (ring: number) => (ring === 4 ? 0 : ring === 3 ? 1 : ring);
  const byDoor = (q: number, r: number) => (off(q, r, doorAngle) < (Math.PI / 4.5) * 1e4 ? 1 : 0); // within 40 degrees
  const out = groundTiles(start)
    .filter((t) => t.kind === "meadow" && t.cell === plaza.index && !roads.has(key(t.q, t.r)) && !river.has(key(t.q, t.r)) && !taken.has(key(t.q, t.r)))
    .map((t) => ({ h: [t.q, t.r] as Hex, ring: hexDistance(plaza.q, plaza.r, t.q, t.r), door: byDoor(t.q, t.r), off: off(t.q, t.r, camera) }))
    .sort((a, b) => RINGS(a.ring) - RINGS(b.ring) || a.door - b.door || a.off - b.off || a.h[0] - b.h[0] || a.h[1] - b.h[1])
    .map((x) => x.h);
  cache.set(seed, out);
  return out;
}
