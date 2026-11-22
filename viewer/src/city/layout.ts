// The city's cosmetic layout (docs/build-plan.md, decision E2: the game has no space). Positions are derived only
// from the seat order, building ownership and building IDs. They never mean adjacency or distance.
//
// The plane is a grid of district cells on a square spiral. Cell 0, the centre, is the plaza for commissions. The
// next N cells are the seats' home districts, in manifest order. A cell holds 16 plots. When a seat needs a 17th
// plot it gets the next free cell on the spiral (an annex), so no district has a plot limit. Buildings take plots
// in order of their numeric ID and a placed building never moves: `extendLayout` only appends.

export const TILE = 2; // world units per tile: the KayKit pieces are 2 x 2
export const CELL_PLOTS = 4; // plots along one side of a cell
export const PLOTS_PER_CELL = CELL_PLOTS * CELL_PLOTS;
export const PITCH = CELL_PLOTS + 1; // tiles from one cell to the next: the plots, then one road tile

export interface Cell {
  index: number; // position on the spiral
  gx: number;
  gz: number;
  owner: string | null; // null: the plaza
  ordinal: number; // 0: the seat's home cell; 1 and up: its annexes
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
}

/** The i-th cell of a square spiral around (0, 0). */
export function spiral(i: number): [number, number] {
  if (i <= 0) return [0, 0];
  let ring = Math.ceil((Math.sqrt(i + 1) - 1) / 2);
  while ((2 * ring + 1) ** 2 <= i) ring++; // guard the float square root
  while (ring > 1 && (2 * ring - 1) ** 2 > i) ring--;
  const side = 2 * ring;
  const k = i - (2 * ring - 1) ** 2;
  const off = k % side;
  switch (Math.floor(k / side)) {
    case 0: return [ring, -ring + 1 + off];
    case 1: return [ring - 1 - off, ring];
    case 2: return [-ring, ring - 1 - off];
    default: return [-ring + 1 + off, -ring];
  }
}

/** Plots inside a cell, from the middle outwards, so a small district sits in the middle of its block. */
export const SLOT_ORDER: readonly (readonly [number, number])[] = (() => {
  const mid = (CELL_PLOTS - 1) / 2;
  const all: [number, number][] = [];
  for (let row = 0; row < CELL_PLOTS; row++) for (let col = 0; col < CELL_PLOTS; col++) all.push([col, row]);
  const ring = ([c, r]: [number, number]) => Math.max(Math.abs(c - mid), Math.abs(r - mid));
  return all.sort((a, b) => ring(a) - ring(b) || a[1] - b[1] || a[0] - b[0]);
})();

const tileX = (t: number) => (t - (CELL_PLOTS + 1) / 2) * TILE;

function makeCell(index: number, owner: string | null, ordinal: number): Cell {
  const [gx, gz] = spiral(index);
  return { index, gx, gz, owner, ordinal, x: gx * PITCH * TILE, z: gz * PITCH * TILE };
}

/** World position of one slot of a cell. */
export function slotPosition(cell: Cell, slot: number): { x: number; z: number } {
  const [col, row] = SLOT_ORDER[slot % PLOTS_PER_CELL]!;
  return { x: tileX(cell.gx * PITCH + 1 + col), z: tileX(cell.gz * PITCH + 1 + row) };
}

export function emptyLayout(seats: readonly string[]): CityLayout {
  const cells = [makeCell(0, null, 0), ...seats.map((s, i) => makeCell(i + 1, s, 0))];
  return { seats: [...seats], cells, plots: new Map(), used: Object.fromEntries(seats.map((s) => [s, 0])), unplaced: [] };
}

/** The number in a building or order ID ("b12" is 12). IDs without one sort last. */
export function idNumber(id: string): number {
  const m = /(\d+)$/.exec(id);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

export const byId = (a: string, b: string) => idNumber(a) - idNumber(b) || (a < b ? -1 : a > b ? 1 : 0);

/**
 * Place every building the layout has not seen, in order of numeric ID. Nothing already placed changes, so the
 * layout of day d extends the layout of day d - 1.
 */
export function extendLayout(layout: CityLayout, buildings: Iterable<{ id: string; owner: string }>): CityLayout {
  const fresh = [...buildings].filter((b) => !layout.plots.has(b.id) && !layout.unplaced.includes(b.id))
    .sort((a, b) => byId(a.id, b.id));
  if (!fresh.length) return layout;
  const cells = [...layout.cells];
  const plots = new Map(layout.plots);
  const used = { ...layout.used };
  const unplaced = [...layout.unplaced];
  const owned = new Map<string, Cell[]>();
  for (const c of cells) if (c.owner !== null) (owned.get(c.owner) ?? owned.set(c.owner, []).get(c.owner)!)[c.ordinal] = c;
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
      cell = makeCell(cells.length, b.owner, ordinal);
      cells.push(cell);
      mine[ordinal] = cell;
    }
    const slot = n % PLOTS_PER_CELL;
    plots.set(b.id, { building: b.id, seat: b.owner, cell: cell.index, slot, ...slotPosition(cell, slot) });
    used[b.owner] = n + 1;
  }
  return { seats: layout.seats, cells, plots, used, unplaced };
}

/** The layout after a run of days: the fold of `extendLayout` over each day's buildings, in day order. */
export function layoutThrough(seats: readonly string[],
  days: Iterable<Record<string, { id: string; owner: string }>>): CityLayout {
  let layout = emptyLayout(seats);
  for (const buildings of days) layout = extendLayout(layout, Object.values(buildings));
  return layout;
}

export type RoadKind = "straight" | "corner" | "tsplit" | "junction";

export interface RoadTile {
  tx: number;
  tz: number;
  x: number;
  z: number;
  kind: RoadKind;
  /** Which neighbours are road: 1 north (-z), 2 east (+x), 4 south (+z), 8 west (-x). */
  mask: number;
}

/** The decorative road tiles: one ring around every cell in use, shared between neighbours. */
export function roadTiles(layout: CityLayout): RoadTile[] {
  const seen = new Set<string>();
  const list: [number, number][] = [];
  for (const c of layout.cells) {
    const x0 = c.gx * PITCH, z0 = c.gz * PITCH;
    for (let i = 0; i <= PITCH; i++) {
      for (const [tx, tz] of [[x0 + i, z0], [x0 + i, z0 + PITCH], [x0, z0 + i], [x0 + PITCH, z0 + i]] as const) {
        const key = `${tx},${tz}`;
        if (!seen.has(key)) {
          seen.add(key);
          list.push([tx, tz]);
        }
      }
    }
  }
  return list.map(([tx, tz]) => {
    const mask = (seen.has(`${tx},${tz - 1}`) ? 1 : 0) | (seen.has(`${tx + 1},${tz}`) ? 2 : 0)
      | (seen.has(`${tx},${tz + 1}`) ? 4 : 0) | (seen.has(`${tx - 1},${tz}`) ? 8 : 0);
    const n = (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1) + ((mask >> 3) & 1);
    const kind: RoadKind = n === 4 ? "junction" : n === 3 ? "tsplit" : n === 2 && mask !== 5 && mask !== 10 ? "corner"
      : "straight";
    return { tx, tz, x: tileX(tx), z: tileX(tz), kind, mask };
  });
}

export interface Bounds { minX: number; maxX: number; minZ: number; maxZ: number }

/** The world rectangle that holds every cell and its roads. */
export function bounds(layout: CityLayout): Bounds {
  const half = (PITCH * TILE) / 2 + TILE / 2;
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
