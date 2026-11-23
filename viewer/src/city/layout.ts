// The city's cosmetic layout (docs/build-plan.md, decision E2: the game has no space). Positions are derived only
// from the seat order, building ownership, building types and building IDs. They never mean adjacency or distance.
//
// The land is a field of hexes. A district is a cluster of 19 hexes: a middle hex and two rings. The clusters sit on
// a hexagonal lattice, one hex apart: the hexes between them are lanes, where paths may run and nothing is ever built.
// Cluster 0, the centre, is the plaza for commissions. Home districts fill complete hexagonal rings around the plaza,
// and any partial outermost ring is distributed evenly around the hexagon so the settlement reads as one balanced
// hexagonal place. Inside each hamlet, homes cluster near the centre, workshops stand near the yard and road, and
// fields/woodlots/pits sit along the outer edge. One hex of the first ring, at the front, is the district's yard,
// where its stockpiles stand, and the hex in front of that is its door, where its paths leave. Beside the door stands
// the agent, alone on its own hex. So a cluster holds 16 buildings. When a seat needs a 17th it gets the nearest free
// cluster to its home district (an annex), so no district has a plot limit. Buildings take hexes in order of their
// numeric ID and a placed building never moves: `extendLayout` only appends.

export const HEX = 1; // world units from a hex's middle to the middle of a side: the KayKit hexes are 2 wide
export const CELL_RINGS = 2; // rings of hexes around a cluster's middle hex
export const CELL_HEXES = 1 + 3 * CELL_RINGS * (CELL_RINGS + 1); // 19
export const PLOTS_PER_CELL = CELL_HEXES - 3; // one hex is the yard, one the door, one the agent's
/** World distance from a cluster's middle to the middle of its farthest hex. */
export const CELL_REACH = 2 * HEX * CELL_RINGS;
/** World distance between the middles of two neighbouring clusters. */
export const CELL_PITCH = 2 * HEX * Math.sqrt(28);

export interface Cell {
  index: number; // position in layout.cells (0: plaza, 1..N: home districts, N+1..: annexes)
  gx: number; // the cluster's place among the clusters (hex coordinates)
  gz: number;
  q: number; // the middle hex (hex coordinates)
  r: number;
  owner: string | null; // null: the plaza
  ordinal: number; // 0: the seat's home cluster; 1 and up: its annexes
  x: number; // world centre
  z: number;
}

export interface Plot {
  building: string;
  seat: string; // the owner when the building was first seen: the plot stays there
  cell: number;
  slot: number;
  x: number;
  z: number;
}

export interface CityLayout {
  seats: readonly string[];
  cells: readonly Cell[];
  plots: ReadonlyMap<string, Plot>; // in placement order
  used: Readonly<Record<string, number>>; // plots taken per seat, including plots of demolished buildings
  unplaced: readonly string[]; // buildings whose owner is not a seat of the run: reported, never drawn
  /** A ground direction (the sea's) that annexes keep away from, so the city never grows into the water. */
  away?: { readonly x: number; readonly z: number };
}

/** The six neighbours of a hex. Seen from above, direction i points i sixths of a turn from +x towards +z. */
export const DIRS: readonly (readonly [number, number])[] = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];

/** The i-th hex of a hex spiral around (0, 0): the middle, then ring 1 (six hexes), ring 2 (twelve), and so on. */
export function spiral(i: number): [number, number] {
  if (i <= 0) return [0, 0];
  let ring = 1, first = 1;
  while (i >= first + 6 * ring) {
    first += 6 * ring;
    ring++;
  }
  const k = i - first, side = Math.floor(k / ring), step = k % ring;
  const corner = DIRS[side]!, along = DIRS[(side + 2) % 6]!;
  return [corner[0] * ring + along[0] * step, corner[1] * ring + along[1] * step];
}

/** Hex steps between two hexes. */
export const hexDistance = (q1: number, r1: number, q2: number, r2: number): number =>
  (Math.abs(q1 - q2) + Math.abs(r1 - r2) + Math.abs(q1 + r1 - q2 - r2)) / 2;

const round = (v: number) => Math.round(v * 1e4) / 1e4;

/** World position of a hex's middle. */
export function hexPosition(q: number, r: number): { x: number; z: number } {
  return { x: round(2 * HEX * (q + r / 2)), z: round(Math.sqrt(3) * HEX * r) };
}

/** The yard: the hex of the first ring at the front of the cluster (towards the camera). */
const YARD = 2;
export const YARD_HEX = spiral(YARD);
/** The door: the hex of the second ring in front of the yard. Paths leave the district here; nothing is built on it. */
const DOOR = 9;
export const DOOR_HEX = spiral(DOOR);
/** The agent's hex: beside the door. Only the agent's pawn stands there. */
const POST = 8;
export const POST_HEX = spiral(POST);

/** The hexes of a cluster that take buildings, from the middle outwards, as offsets from the middle hex. */
export const SLOT_ORDER: readonly (readonly [number, number])[] =
  Array.from({ length: CELL_HEXES }, (_, i) => i).filter((i) => i !== YARD && i !== DOOR && i !== POST).map(spiral);

// Hamlet zoning: each building category prefers its own area of the 16-hex cluster (all 16 slots are listed as a
// fallback so a district never wastes space).
//   Heart (grouped homes):         0=(0,0), 3=(-1,0), 4=(0,-1), 5=(1,-1), 15=(2,-1), 8=(-2,2)
//   Roadside (workshops by yard):  1=(1,0), 2=(-1,1), 6=(2,0), 7=(-1,2)
//   Outer edge (fields/pits/wood): 11=(-1,-1), 12=(0,-2), 13=(1,-2), 10=(-2,0), 9=(-2,1), 14=(2,-2)
const ZONE_SLOTS: Record<"house" | "processor" | "extractor" | "default", readonly number[]> = {
  house: [0, 3, 4, 5, 15, 8, 1, 2, 6, 7, 11, 12, 13, 10, 9, 14],
  processor: [1, 2, 6, 7, 0, 5, 3, 15, 8, 4, 14, 9, 13, 10, 12, 11],
  extractor: [11, 12, 13, 10, 9, 14, 8, 15, 4, 3, 5, 2, 1, 7, 6, 0],
  default: Array.from({ length: PLOTS_PER_CELL }, (_, i) => i),
};

const PROCESSORS: ReadonlySet<string> = new Set(["bakery", "weavery", "kiln", "joinery"]);
const EXTRACTORS: ReadonlySet<string> = new Set(["farm", "flax field", "woodlot", "clay pit"]);

/** Which hamlet zone a building type prefers. Decoration only. */
export function hamletZone(type?: string): "house" | "processor" | "extractor" | "default" {
  if (!type) return "default";
  if (type === "house") return "house";
  if (PROCESSORS.has(type)) return "processor";
  if (EXTRACTORS.has(type)) return "extractor";
  return "default";
}

function makeCellAt(index: number, gx: number, gz: number, owner: string | null, ordinal: number): Cell {
  // The middles step by these two hex vectors: six hexes apart, so a ring of lane hexes lies between two clusters.
  const q = 4 * gx - 2 * gz, r = 2 * gx + 6 * gz;
  return { index, gx, gz, q, r, owner, ordinal, ...hexPosition(q, r) };
}

/**
 * Balanced spiral indices for `n` home districts around the plaza (index 0). Complete hexagonal rings fill in full;
 * a partial outermost ring spreads its districts evenly around the hexagon instead of clumping on one side.
 */
export function homeSpiralIndices(n: number): number[] {
  const out: number[] = [];
  let left = n, ring = 1, first = 1;
  while (left > 0) {
    const size = 6 * ring;
    const take = Math.min(left, size);
    if (take === size) {
      for (let j = 0; j < size; j++) out.push(first + j);
    } else {
      for (let j = 0; j < take; j++) out.push(first + Math.floor((j * size) / take));
    }
    left -= take;
    first += size;
    ring++;
  }
  return out;
}

/** Whether a cluster slot lies towards `away` (within 60 degrees of it, seen from the plaza). */
export function towardAway(away: CityLayout["away"], gx: number, gz: number): boolean {
  if (!away) return false;
  const c = hexPosition(4 * gx - 2 * gz, 2 * gx + 6 * gz), len = Math.hypot(c.x, c.z) || 1;
  return (c.x * away.x + c.z * away.z) / len > 0.5;
}

/** Pick the unoccupied cluster slot nearest to `home`, keeping the settlement compact and hexagonal, and away from the sea. */
function nextAnnexCoords(cells: readonly Cell[], home: Cell, away?: CityLayout["away"]): [number, number] {
  const taken = new Set(cells.map((c) => `${c.gx},${c.gz}`));
  let maxRing = 1;
  for (const c of cells) maxRing = Math.max(maxRing, hexDistance(0, 0, c.gx, c.gz));
  const limit = 1 + 3 * (maxRing + 1) * (maxRing + 2);
  let best: [number, number] | null = null;
  let bestScore = Infinity;
  for (let i = 1; i < limit; i++) {
    const [gx, gz] = spiral(i);
    if (taken.has(`${gx},${gz}`) || towardAway(away, gx, gz)) continue;
    const score = hexDistance(home.gx, home.gz, gx, gz) * 100 + hexDistance(0, 0, gx, gz) * 12 + i * 1e-4;
    if (score < bestScore) {
      bestScore = score;
      best = [gx, gz];
    }
  }
  return best ?? spiral(cells.length);
}

/** World position of one slot of a cell. */
export function slotPosition(cell: Cell, slot: number): { x: number; z: number } {
  const [dq, dr] = SLOT_ORDER[slot % PLOTS_PER_CELL]!;
  return hexPosition(cell.q + dq, cell.r + dr);
}

/** World position of a cell's agent hex. */
export function postPosition(cell: Cell): { x: number; z: number } {
  return hexPosition(cell.q + POST_HEX[0], cell.r + POST_HEX[1]);
}

/** World position of a cell's yard hex. */
export function yardPosition(cell: Cell): { x: number; z: number } {
  return hexPosition(cell.q + YARD_HEX[0], cell.r + YARD_HEX[1]);
}

export function emptyLayout(seats: readonly string[], away?: CityLayout["away"]): CityLayout {
  const indices = homeSpiralIndices(seats.length);
  const cells = [
    makeCellAt(0, 0, 0, null, 0),
    ...seats.map((s, i) => {
      const [gx, gz] = spiral(indices[i]!);
      return makeCellAt(i + 1, gx, gz, s, 0);
    }),
  ];
  return { seats: [...seats], cells, plots: new Map(), used: Object.fromEntries(seats.map((s) => [s, 0])), unplaced: [],
    ...(away ? { away } : {}) };
}

/**
 * The layout the land is planned around: the districts of day 0 and every free cluster slot one ring further out
 * (not towards `away`), where annexes will go. The land keeps these slots flat, the river runs only through their
 * lanes, and the sea stays clear of them, so the city grows into land that is ready for it.
 */
export function plannedLayout(layout: CityLayout, rings = 1): CityLayout {
  const start = emptyLayout(layout.seats, layout.away);
  let maxRing = 1;
  for (const c of start.cells) maxRing = Math.max(maxRing, hexDistance(0, 0, c.gx, c.gz));
  const taken = new Set(start.cells.map((c) => `${c.gx},${c.gz}`));
  const cells = [...start.cells];
  const limit = 1 + 3 * (maxRing + rings) * (maxRing + rings + 1);
  for (let i = 1; i < limit; i++) {
    const [gx, gz] = spiral(i);
    if (taken.has(`${gx},${gz}`) || towardAway(layout.away, gx, gz)) continue;
    cells.push(makeCellAt(cells.length, gx, gz, "", 1));
  }
  return { ...start, cells };
}

/** The number in a building or order ID ("b12" is 12). IDs without one sort last. */
export function idNumber(id: string): number {
  const m = /(\d+)$/.exec(id);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

export const byId = (a: string, b: string) => idNumber(a) - idNumber(b) || (a < b ? -1 : a > b ? 1 : 0);

/**
 * Place every building the layout has not seen, in order of numeric ID. Nothing already placed changes, so the
 * layout of day d extends the layout of day d - 1. When `type` is provided, buildings pick the first free hex in
 * their hamlet zone (houses in the core, workshops by the yard and road, fields and extractors at the outer edge).
 */
export function extendLayout(layout: CityLayout, buildings: Iterable<{ id: string; owner: string; type?: string }>): CityLayout {
  const fresh = [...buildings].filter((b) => !layout.plots.has(b.id) && !layout.unplaced.includes(b.id))
    .sort((a, b) => byId(a.id, b.id));
  if (!fresh.length) return layout;
  const cells = [...layout.cells];
  const plots = new Map(layout.plots);
  const used = { ...layout.used };
  const unplaced = [...layout.unplaced];
  const owned = new Map<string, Cell[]>();
  for (const c of cells) if (c.owner !== null) (owned.get(c.owner) ?? owned.set(c.owner, []).get(c.owner)!)[c.ordinal] = c;
  const takenSlots = new Map<number, Set<number>>();
  for (const p of plots.values()) {
    (takenSlots.get(p.cell) ?? takenSlots.set(p.cell, new Set()).get(p.cell)!).add(p.slot);
  }
  for (const b of fresh) {
    const mine = owned.get(b.owner);
    if (!mine) {
      unplaced.push(b.id);
      continue;
    }
    const n = used[b.owner] ?? 0;
    const ordinal = Math.floor(n / PLOTS_PER_CELL);
    let cell = mine[ordinal];
    if (!cell) {
      const [gx, gz] = nextAnnexCoords(cells, mine[0]!, layout.away);
      cell = makeCellAt(cells.length, gx, gz, b.owner, ordinal);
      cells.push(cell);
      mine[ordinal] = cell;
    }
    const taken = takenSlots.get(cell.index) ?? takenSlots.set(cell.index, new Set()).get(cell.index)!;
    const prefs = ZONE_SLOTS[hamletZone(b.type)];
    const slot = prefs.find((s) => !taken.has(s)) ?? (n % PLOTS_PER_CELL);
    taken.add(slot);
    plots.set(b.id, { building: b.id, seat: b.owner, cell: cell.index, slot, ...slotPosition(cell, slot) });
    used[b.owner] = n + 1;
  }
  return { seats: layout.seats, cells, plots, used, unplaced, ...(layout.away ? { away: layout.away } : {}) };
}

/** The layout after a run of days: the fold of `extendLayout` over each day's buildings, in day order. */
export function layoutThrough(seats: readonly string[],
  days: Iterable<Record<string, { id: string; owner: string; type?: string }>>): CityLayout {
  let layout = emptyLayout(seats);
  for (const buildings of days) layout = extendLayout(layout, Object.values(buildings));
  return layout;
}

export type GroundKind = "plaza" | "district" | "yard" | "door" | "post" | "lane" | "meadow";

export interface GroundTile {
  q: number;
  r: number;
  x: number;
  z: number;
  kind: GroundKind;
  /** The cluster the hex belongs to; for a lane, a cluster it runs beside; -1 for the meadow. */
  cell: number;
  /** Meadow only: hex steps to the nearest cluster or lane hex (1 or 2). */
  out: number;
}

const MEADOW = 2; // rings of grass around the clusters

const grounds = new WeakMap<CityLayout, GroundTile[]>();

/**
 * Every hex of the settlement's ground, once: the hexes of each cluster, the lanes around them, and a meadow of
 * grass around those, so the settlement reads as one piece of land.
 */
export function groundTiles(layout: CityLayout): GroundTile[] {
  const cached = grounds.get(layout);
  if (cached) return cached;
  const tiles = new Map<string, GroundTile>();
  const tile = (q: number, r: number, kind: GroundKind, cell: number, out: number) =>
    tiles.set(`${q},${r}`, { q, r, ...hexPosition(q, r), kind, cell, out });
  for (const c of layout.cells) {
    for (let i = 0; i < CELL_HEXES; i++) {
      const [dq, dr] = spiral(i);
      tile(c.q + dq, c.r + dr, c.owner === null ? "plaza" : i === YARD ? "yard" : i === DOOR ? "door" : i === POST && c.ordinal === 0 ? "post" : "district", c.index, 0);
    }
  }
  const around = (q: number, r: number, reach: number) => {
    for (let dq = -reach; dq <= reach; dq++) {
      for (let dr = Math.max(-reach, -dq - reach); dr <= Math.min(reach, -dq + reach); dr++) {
        const key = `${q + dq},${r + dr}`, out = hexDistance(0, 0, dq, dr);
        const seen = tiles.get(key);
        if (!seen) tile(q + dq, r + dr, "meadow", -1, out);
        else if (seen.kind === "meadow" && out < seen.out) seen.out = out;
      }
    }
  };
  for (const c of layout.cells) {
    for (let i = CELL_HEXES; i < CELL_HEXES + 6 * (CELL_RINGS + 1); i++) {
      const [dq, dr] = spiral(i);
      if (!tiles.has(`${c.q + dq},${c.r + dr}`)) tile(c.q + dq, c.r + dr, "lane", c.index, 0);
    }
  }
  for (const t of [...tiles.values()]) around(t.q, t.r, MEADOW);
  const list = [...tiles.values()];
  grounds.set(layout, list);
  return list;
}

export interface Bounds { minX: number; maxX: number; minZ: number; maxZ: number }

/** The world rectangle that holds every cluster. */
export function bounds(layout: CityLayout): Bounds {
  const half = CELL_REACH + 3.2 * HEX;
  const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const c of layout.cells) {
    b.minX = Math.min(b.minX, c.x - half);
    b.maxX = Math.max(b.maxX, c.x + half);
    b.minZ = Math.min(b.minZ, c.z - half);
    b.maxZ = Math.max(b.maxZ, c.z + half);
  }
  return b;
}

/** A seat's home cell, the anchor of its district. */
export function homeCell(layout: CityLayout, seat: string): Cell | undefined {
  return layout.cells.find((c) => c.owner === seat && c.ordinal === 0);
}
