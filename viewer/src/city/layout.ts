// The city's cosmetic layout (docs/build-plan.md, decision E2: the game has no space). Positions are derived only
// from the seat order, building ownership, building types, levels and IDs. They never mean adjacency or distance.
//
// The city is planned (docs/proposals/city-redesign.md). Each seat has one district: a fixed room of hexes round its
// yard, laid out on day 0 and filled as the seat builds, so a district grows without the map ever moving.
//
//   yard          the middle hex: the seat's stockpiles
//   core          the ring(s) round the yard: houses, a well, and the landmarks a district earns
//   ring street   the ring of road between the core and the workshops
//   workshops     the next ring: bakeries, weaveries, kilns and joineries
//   countryside   the outer ring: farms, flax fields, clay pits and woodlots, on grass
//
// Streets come first: besides the ring street, a spoke runs from the yard out of the district towards the castle
// (its door), and two more spokes cross the workshops to the fields, so every building hex in the town (core and
// workshops) touches a street; the fields lie along the spokes' ends.
// Raw goods come in from the countryside, become goods in the workshops and feed the houses in the core.
//
// Compression: a hex shows one kind of building. A kind with `n` buildings gets `hexCount(n)` = min(n, 1 + floor(log2 n))
// hexes, and the buildings are split between them (a count badge says how many stand there). Each workshop kind and
// the field that feeds it share a sixth of the district, behind a spoke. Landmarks (tavern, market, town hall,
// church) take their own hexes in the core once the district earns them; in a game with the `castle` switch they are
// real monuments instead, and districts earn none. A hex once given never moves: `extendLayout` only appends.

export const HEX = 1; // world units from a hex's middle to the middle of a side: the KayKit hexes are 2 wide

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

/** The hexes within `rings` rings of a middle hex. */
export const cellHexes = (rings: number) => 1 + 3 * rings * (rings + 1);

/** Hex steps between two hexes. */
export const hexDistance = (q1: number, r1: number, q2: number, r2: number): number =>
  (Math.abs(q1 - q2) + Math.abs(r1 - r2) + Math.abs(q1 + r1 - q2 - r2)) / 2;

const round = (v: number) => Math.round(v * 1e4) / 1e4;

/** World position of a hex's middle. */
export function hexPosition(q: number, r: number): { x: number; z: number } {
  return { x: round(2 * HEX * (q + r / 2)), z: round(Math.sqrt(3) * HEX * r) };
}

/** Exact axial hex `(q, r)` containing world ground coordinates `(x, z)` (cube-rounded inverse of `hexPosition`). */
export function hexAt(x: number, z: number): [number, number] {
  const rf = z / (Math.sqrt(3) * HEX);
  const qf = x / (2 * HEX) - rf / 2;
  const sf = -qf - rf;
  let rq = Math.round(qf);
  let rr = Math.round(rf);
  const rs = Math.round(sf);
  const dq = Math.abs(rq - qf);
  const dr = Math.abs(rr - rf);
  const ds = Math.abs(rs - sf);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return [rq || 0, rr || 0];
}

/** A hex offset turned by `k` sixths of a turn (direction i becomes direction i + k). */
export function turnHex(q: number, r: number, k: number): [number, number] {
  let a = q, b = r;
  for (let i = 0; i < ((k % 6) + 6) % 6; i++) [a, b] = [0 - b, a + b];
  return [a, b];
}

/** How many hexes `n` buildings of one kind take: min(n, 1 + floor(log2 n)). 1 gives 1, 4 give 3, 16 give 5. */
export const hexCount = (n: number): number => (n <= 0 ? 0 : Math.min(n, 1 + Math.floor(Math.log2(n))));

/** How `n` buildings are split between `h` hexes: as evenly as possible, the first hexes taking one more. */
export const hexShares = (n: number, h: number): number[] =>
  Array.from({ length: h }, (_, i) => Math.floor(n / h) + (i < n % h ? 1 : 0));

// ---------------------------------------------------------------- a district's plan

export type Zone = "yard" | "street" | "post" | "core" | "workshop" | "country";
export type Landmark = "tavern" | "market" | "townhall" | "church";
export const LANDMARKS: readonly Landmark[] = ["tavern", "market", "townhall", "church"];

/** One hex of a district's plan, as an offset from its yard with the door towards direction 0 (+x). */
export interface Slot {
  i: number; // its index in the plan
  dq: number;
  dr: number;
  ring: number;
  angle: number; // degrees from the door, 0 to 360
  zone: Zone;
  /** In the core: what the hex is kept for (a well, a landmark until it is earned, or houses). */
  role?: "well" | Landmark | "house";
}

/** The rings of a district's core (1 or 2, sized for the run: `planDistricts`). Its room has three rings more.
 *  `landmarks: false` (games with the `castle` switch): districts earn no landmarks, and their hexes hold houses. */
export interface DistrictPlan { core: number; landmarks?: false }
export const DEFAULT_PLAN: DistrictPlan = { core: 2 };
export const roomRings = (plan: DistrictPlan = DEFAULT_PLAN) => plan.core + 3;

const angleOf = (dq: number, dr: number) => {
  const p = hexPosition(dq, dr);
  return (Math.round(((((Math.atan2(p.z, p.x) * 180) / Math.PI) + 360) % 360) * 1e4) / 1e4) % 360;
};

/** Whether an offset lies on one of a district's spokes: the door's (direction 0) out of the yard to the room's edge,
 *  and the side spokes (directions 2 and 4) from the yard (a core of two rings) or the ring street out through the
 *  workshops, to the fields. */
function onSpoke(dq: number, dr: number, core: number): boolean {
  const ring = hexDistance(0, 0, dq, dr);
  if (ring === 0) return false;
  if (dr === 0 && dq > 0) return true;
  const from = core >= 2 ? 1 : core + 1;
  return ring >= from && ring <= core + 2 && ((dq === -dr && dr > 0) || (dq === 0 && dr < 0));
}

// The core's hexes, by their ring and angle from the door. A core of two rings keeps a hex for each landmark.
const CORE_ROLES: Record<number, readonly (readonly [number, number, NonNullable<Slot["role"]> | "post"])[]> = {
  1: [[1, 60, "post"], [1, 300, "well"], [1, 120, "house"], [1, 240, "house"], [1, 180, "house"]],
  2: [[2, 30, "post"], [2, 330, "well"], [1, 180, "market"], [1, 60, "tavern"], [1, 300, "church"], [2, 180, "townhall"],
    [2, 60, "house"], [2, 300, "house"], [2, 90, "house"], [2, 270, "house"], [2, 150, "house"], [2, 210, "house"]],
};

const plans = new Map<string, Slot[]>();
/** The hexes of a district's room, in spiral order, with the door towards direction 0. */
export function districtPlan(core: number, landmarks = true): Slot[] {
  const cached = plans.get(`${core}|${landmarks}`);
  if (cached) return cached;
  const R = core + 3, roles = CORE_ROLES[core] ?? CORE_ROLES[2]!, out: Slot[] = [];
  for (let i = 0; i < cellHexes(R); i++) {
    const [dq, dr] = spiral(i), ring = hexDistance(0, 0, dq, dr), angle = ring ? angleOf(dq, dr) : 0;
    const zone: Zone = ring === 0 ? "yard" : onSpoke(dq, dr, core) || ring === core + 1 ? "street"
      : ring <= core ? "core" : ring === core + 2 ? "workshop" : "country";
    const slot: Slot = { i, dq, dr, ring, angle, zone };
    if (zone === "core") {
      const role = roles.find(([rr, a]) => rr === ring && Math.abs(a - angle) < 1e-3)?.[2];
      if (role === "post") slot.zone = "post";
      else slot.role = role === "well" || landmarks ? role ?? "house" : "house";
    }
    out.push(slot);
  }
  plans.set(`${core}|${landmarks}`, out);
  return out;
}

// Which sixth of the district each kind stands in: a workshop and the field that feeds it share one, behind a spoke.
// [the spoke's angle, the angle the kind grows towards from it]
const SECTOR: Record<string, readonly [number, number]> = {
  bakery: [120, 60], farm: [120, 60],
  weavery: [120, 180], "flax field": [120, 180],
  kiln: [240, 180], "clay pit": [240, 180],
  joinery: [240, 300], woodlot: [240, 300],
};
const PROCESSORS: ReadonlySet<string> = new Set(["bakery", "weavery", "kiln", "joinery"]);
const EXTRACTORS: ReadonlySet<string> = new Set(["farm", "flax field", "woodlot", "clay pit"]);

/** Which zone a building type belongs to. Decoration only. */
export function zoneOf(type?: string): "core" | "workshop" | "country" {
  if (type && PROCESSORS.has(type)) return "workshop";
  if (type && EXTRACTORS.has(type)) return "country";
  return type === "house" ? "core" : "workshop";
}

const arc = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
const CORE_ORDER = (s: Slot) => [60, 300, 90, 270, 150, 210, 120, 240, 180].indexOf(Math.round(s.angle)) + 1 || 50;

/** How well a free slot suits a kind (lower is better; Infinity: never). */
function suits(kind: string, s: Slot): number {
  if (s.zone === "yard" || s.zone === "street" || s.zone === "post" || s.role === "well") return Infinity;
  if (kind.startsWith("@")) {                                     // a landmark: its own hex, else the core, else by the door
    const name = kind.slice(1);
    if (s.role === name) return 0;
    if (s.zone === "core") return s.role === "house" ? 100 + s.ring * 10 + CORE_ORDER(s) : Infinity;
    return 1000 + (s.zone === "workshop" ? 0 : 1000) + arc(s.angle, 0);
  }
  if (s.role && s.role !== "house") return Infinity;              // kept for a landmark
  if (kind === "house") {
    if (s.zone === "core") return s.ring * 10 + CORE_ORDER(s);
    return 1000 + (s.zone === "workshop" ? 0 : 1000) + arc(s.angle, 0);
  }
  const zone = zoneOf(kind), sector = SECTOR[kind];
  const rank = s.zone === zone ? 0 : s.zone === "core" ? 2 : 1;
  // Keep the castle-facing outer-ring signal-tower hex (`dq === R, dr === -1`) clear for the district's Signal Tower.
  const towerReserve = s.zone === "country" && s.dr === -1 && s.dq === s.ring ? 500 : 0;
  if (!sector) return rank * 1000 + arc(s.angle, 0) + towerReserve;
  const [spoke, toward] = sector, mid = (spoke + toward) / 2;
  const inside = arc(s.angle, mid) < 30 + 1e-6;
  return rank * 1000 + (inside ? arc(s.angle, spoke) : 400 + arc(s.angle, mid)) + towerReserve;
}

// ---------------------------------------------------------------- the city

export interface Cell {
  index: number; // position in layout.cells (0: the castle, 1..N: the seats' districts)
  gx: number; // the district's place among the districts (hex coordinates)
  gz: number;
  q: number; // the yard (hex coordinates)
  r: number;
  owner: string | null; // null: the castle
  /** The direction (0 to 5) the district's door faces: towards the castle. */
  door: number;
  x: number; // world centre
  z: number;
}

/** A hex given to one kind of a seat's buildings (or to a landmark: kind "@tavern" and so on). */
export interface HexPlot {
  key: string; // "seat|kind|k"
  seat: string;
  kind: string;
  k: number; // the kind's k-th hex
  cell: number;
  slot: number;
  q: number;
  r: number;
  x: number;
  z: number;
}

export interface CityLayout {
  seats: readonly string[];
  cells: readonly Cell[];
  hexes: ReadonlyMap<string, HexPlot>; // in the order they were given
  unplaced: readonly string[]; // buildings whose owner is not a seat of the run: reported, never drawn
  /** A ground direction (the sea's). */
  away?: { readonly x: number; readonly z: number };
  plan?: DistrictPlan;
}

/** The rings of room every district of a layout has. */
export const roomOf = (layout: Pick<CityLayout, "plan">) => roomRings(layout.plan);
const coreOf = (layout: Pick<CityLayout, "plan">) => layout.plan?.core ?? DEFAULT_PLAN.core;
const planOf = (layout: Pick<CityLayout, "plan">) => districtPlan(coreOf(layout), layout.plan?.landmarks ?? true);

/**
 * Balanced spiral indices for `n` districts around the castle (index 0). Complete hexagonal rings fill in full;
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

/** The yard of district place (gx, gz): rooms of `R` rings stand 2R + 2 hexes apart, a lane between them. */
function cellMiddle(gx: number, gz: number, R: number): [number, number] {
  return [(R + 2) * gx - R * gz, R * gx + (2 * R + 2) * gz];
}

/** The direction from a hex towards (0, 0), to the nearest sixth of a turn. */
function towardsCastle(q: number, r: number): number {
  const p = hexPosition(-q, -r), a = ((((Math.atan2(p.z, p.x) * 180) / Math.PI) + 360) % 360);
  return Math.round(a / 60) % 6;
}

function makeCell(index: number, gx: number, gz: number, owner: string | null, R: number): Cell {
  const [q, r] = cellMiddle(gx, gz, R);
  return { index, gx, gz, q, r, owner, door: owner === null ? 1 : towardsCastle(q, r), ...hexPosition(q, r) };
}

export function emptyLayout(seats: readonly string[], away?: CityLayout["away"], plan?: DistrictPlan): CityLayout {
  const indices = homeSpiralIndices(seats.length), R = roomRings(plan);
  const cells = [
    makeCell(0, 0, 0, null, R),
    ...seats.map((s, i) => {
      const [gx, gz] = spiral(indices[i]!);
      return makeCell(i + 1, gx, gz, s, R);
    }),
  ];
  return { seats: [...seats], cells, hexes: new Map(), unplaced: [], ...(away ? { away } : {}), ...(plan ? { plan } : {}) };
}

/** The layout the land is planned around: the districts of day 0, whose rooms are fixed for the run. */
export const plannedLayout = (layout: CityLayout): CityLayout => emptyLayout(layout.seats, layout.away, layout.plan);

/** A district's hex for a plan offset, on the map. */
export function slotHex(cell: Pick<Cell, "q" | "r" | "door">, s: Pick<Slot, "dq" | "dr">): [number, number] {
  const [dq, dr] = turnHex(s.dq, s.dr, cell.door);
  return [cell.q + dq, cell.r + dr];
}

/** Every hex of a district's room on the map, with its plan slot. */
export function districtHexes(layout: Pick<CityLayout, "plan">, cell: Cell): { slot: Slot; q: number; r: number }[] {
  return planOf(layout).map((slot) => { const [q, r] = slotHex(cell, slot); return { slot, q, r }; });
}

/** The number in a building or order ID ("b12" is 12). IDs without one sort last. */
export function idNumber(id: string): number {
  const m = /(\d+)$/.exec(id);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

export const byId = (a: string, b: string) => idNumber(a) - idNumber(b) || (a < b ? -1 : a > b ? 1 : 0);

export interface BuildingIn { id: string; owner: string; type?: string; level?: number }

/** The landmarks a district has earned, from its buildings. */
export function earned(buildings: readonly BuildingIn[]): Landmark[] {
  const houses3 = buildings.filter((b) => b.type === "house" && (b.level ?? 0) >= 3).length;
  const level3 = buildings.filter((b) => (b.level ?? 0) >= 3).length;
  const kinds = new Set(buildings.map((b) => b.type));
  const out: Landmark[] = [];
  if (houses3 >= 1) out.push("tavern");                                                   // its first level-3 house
  if (["bakery", "weavery", "kiln", "joinery"].every((k) => kinds.has(k))) out.push("market"); // a workshop of every kind
  if (buildings.length > 0 && 2 * level3 >= buildings.length) out.push("townhall");       // at least half at level 3
  if (houses3 >= 10) out.push("church");                                                  // ten level-3 houses
  return out;
}

/**
 * Give hexes for the buildings of one day (its closing snapshot): each kind of a seat gets `hexCount` of its count,
 * and each landmark the seat has earned gets one. Nothing already given moves, so the layout of day d extends the
 * layout of day d - 1. Kinds take hexes in order of their oldest building's ID.
 */
export function extendLayout(layout: CityLayout, buildings: Iterable<BuildingIn>): CityLayout {
  const bySeat = new Map<string, BuildingIn[]>();
  const unplaced = [...layout.unplaced];
  for (const b of buildings) {
    if (!layout.seats.includes(b.owner)) {
      if (!unplaced.includes(b.id)) unplaced.push(b.id);
      continue;
    }
    (bySeat.get(b.owner) ?? bySeat.set(b.owner, []).get(b.owner)!).push(b);
  }
  let hexes: Map<string, HexPlot> | null = null;
  const plan = planOf(layout), landmarks = layout.plan?.landmarks ?? true;
  for (const cell of layout.cells) {
    if (cell.owner === null) continue;
    const mine = (bySeat.get(cell.owner) ?? []).sort((a, b) => byId(a.id, b.id));
    const kinds = new Map<string, number>();
    for (const b of mine) { const t = b.type ?? "unknown"; kinds.set(t, (kinds.get(t) ?? 0) + 1); }
    const wants: [string, number][] = [...kinds].map(([k, n]) => [k, hexCount(n)]);
    if (landmarks) for (const l of earned(mine)) wants.push([`@${l}`, 1]);
    for (const [kind, need] of wants) {
      for (let k = 0; k < need; k++) {
        const key = `${cell.owner}|${kind}|${k}`;
        if ((hexes ?? layout.hexes).has(key)) continue;
        hexes ??= new Map(layout.hexes);
        const taken = new Set<number>();
        for (const h of hexes.values()) if (h.cell === cell.index) taken.add(h.slot);
        let best: Slot | null = null, bestScore = Infinity;
        for (const s of plan) {
          if (taken.has(s.i)) continue;
          const v = suits(kind, s);
          if (v < bestScore) { bestScore = v; best = s; }
        }
        if (!best) break;                                         // the room is full: the kind's hexes hold more each
        const [q, r] = slotHex(cell, best);
        hexes.set(key, { key, seat: cell.owner, kind, k, cell: cell.index, slot: best.i, q, r, ...hexPosition(q, r) });
      }
    }
  }
  if (!hexes && unplaced.length === layout.unplaced.length) return layout;
  return { ...layout, hexes: hexes ?? layout.hexes, unplaced };
}

/** The layout after a run of days: the fold of `extendLayout` over each day's buildings, in day order. */
export function layoutThrough(seats: readonly string[], days: Iterable<Record<string, BuildingIn>>, plan?: DistrictPlan): CityLayout {
  let layout = emptyLayout(seats, undefined, plan);
  for (const buildings of days) layout = extendLayout(layout, Object.values(buildings));
  return layout;
}

/** How many hexes a seat's kind has been given (a landmark, "@tavern": 1 once earned). */
export const hexesGiven = (layout: CityLayout, seat: string, kind: string): number => {
  let n = 0;
  while (layout.hexes.has(`${seat}|${kind}|${n}`)) n++;
  return n;
};

/**
 * The core of every district, from every day of a run: one ring when no seat ever needs more than three hexes
 * there for its houses and landmarks (a small game stays a hamlet), else two. A run in progress counts what its
 * seats will have if they keep building as they have (`progress`: the day reached and the run's last day).
 * `landmarks: false`: a game with the `castle` switch, whose districts earn none.
 */
export function planDistricts(seats: readonly string[], days: Iterable<Record<string, BuildingIn>>,
  progress?: { now: number; last: number }, landmarks = true): DistrictPlan {
  let most = 0;
  for (const buildings of days) {
    const bySeat = new Map<string, BuildingIn[]>();
    for (const b of Object.values(buildings)) (bySeat.get(b.owner) ?? bySeat.set(b.owner, []).get(b.owner)!).push(b);
    for (const s of seats) {
      const mine = bySeat.get(s) ?? [];
      const houses = mine.filter((b) => b.type === "house").length;
      const grown = progress && progress.now > 0 ? Math.ceil((houses * progress.last) / progress.now) : houses;
      most = Math.max(most, hexCount(grown) + (landmarks ? earned(mine).length : 0) + (progress && progress.now < progress.last ? 1 : 0));
    }
  }
  return { core: most <= 3 ? 1 : 2, ...(landmarks ? {} : { landmarks: false as const }) };
}

// ---------------------------------------------------------------- the ground

export type GroundKind = "plaza" | "yard" | "street" | "post" | "core" | "workshop" | "country" | "lane" | "meadow";

export interface GroundTile {
  q: number;
  r: number;
  x: number;
  z: number;
  kind: GroundKind;
  /** The district (or the castle, 0) the hex belongs to; for a lane, a district it runs beside; -1 for the meadow. */
  cell: number;
  /** Meadow only: hex steps to the nearest district or lane hex (1 or 2; the castle's green: 1). */
  out: number;
  /** A district's hexes: the plan slot. */
  slot?: Slot;
}

const MEADOW = 2; // rings of grass around the districts
export const CASTLE_RINGS = 2; // the castle's courtyard; the rest of its room is its green

const grounds = new Map<string, GroundTile[]>();
const groundKey = (l: CityLayout) => `${l.seats.join("\u0001")}|${coreOf(l)}|${l.plan?.landmarks ?? true}`;

/**
 * Every hex of the city's ground, once: each district's room (its yard, streets, core, workshops and countryside),
 * the castle's courtyard and green, a lane round every room, and a meadow of grass round all of it. It is fixed for
 * a run: the districts grow inside their rooms.
 */
export function groundTiles(layout: CityLayout): GroundTile[] {
  const k = groundKey(layout), cached = grounds.get(k);
  if (cached) return cached;
  const R = roomOf(layout);
  const tiles = new Map<string, GroundTile>();
  const tile = (q: number, r: number, kind: GroundKind, cell: number, out: number, slot?: Slot) =>
    tiles.set(`${q},${r}`, { q, r, ...hexPosition(q, r), kind, cell, out, ...(slot ? { slot } : {}) });
  for (const c of layout.cells) {
    if (c.owner === null) {
      for (let i = 0; i < cellHexes(R); i++) {
        const [dq, dr] = spiral(i), d = hexDistance(0, 0, dq, dr);
        tile(c.q + dq, c.r + dr, d <= CASTLE_RINGS ? "plaza" : "meadow", c.index, d <= CASTLE_RINGS ? 0 : 1);
      }
      continue;
    }
    for (const { slot, q, r } of districtHexes(layout, c)) tile(q, r, slot.zone, c.index, 0, slot);
  }
  for (const c of layout.cells) {                   // the lane round each room
    for (let i = cellHexes(R); i < cellHexes(R + 1); i++) {
      const [dq, dr] = spiral(i);
      if (!tiles.has(`${c.q + dq},${c.r + dr}`)) tile(c.q + dq, c.r + dr, "lane", c.index, 0);
    }
  }
  const inner = [...tiles.values()].filter((t) => t.kind !== "meadow");
  const around = (q: number, r: number) => {
    for (let dq = -MEADOW; dq <= MEADOW; dq++) {
      for (let dr = Math.max(-MEADOW, -dq - MEADOW); dr <= Math.min(MEADOW, -dq + MEADOW); dr++) {
        const key = `${q + dq},${r + dr}`, out = hexDistance(0, 0, dq, dr);
        const seen = tiles.get(key);
        if (!seen) tile(q + dq, r + dr, "meadow", -1, out);
        else if (seen.kind === "meadow" && seen.cell === -1 && out < seen.out) seen.out = out;
      }
    }
  };
  for (const t of inner) around(t.q, t.r);
  const list = [...tiles.values()];
  grounds.set(k, list);
  return list;
}

export interface Bounds { minX: number; maxX: number; minZ: number; maxZ: number }

/** World distance from a district's yard to the middle of the farthest hex of its room. */
export const cellReach = (layout: Pick<CityLayout, "plan">) => 2 * HEX * roomOf(layout);

/** The world rectangle that holds every district's room. */
export function bounds(layout: CityLayout): Bounds {
  const half = cellReach(layout) + 3.2 * HEX;
  const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const c of layout.cells) {
    b.minX = Math.min(b.minX, c.x - half);
    b.maxX = Math.max(b.maxX, c.x + half);
    b.minZ = Math.min(b.minZ, c.z - half);
    b.maxZ = Math.max(b.maxZ, c.z + half);
  }
  return b;
}

/** A seat's district. */
export function homeCell(layout: CityLayout, seat: string): Cell | undefined {
  return layout.cells.find((c) => c.owner === seat);
}

/** The cell a place names: a seat's district, or the castle ("plaza"). */
export function placeCell(layout: CityLayout, place: string): Cell | undefined {
  return place === "plaza" ? layout.cells[0] : homeCell(layout, place);
}

/** The castle's door: the gap in its courtyard wall that roads join, and the hex inside it. */
export const CASTLE_DOOR: readonly [number, number] = spiral(9);
const CASTLE_INNER: readonly [number, number] = spiral(2);

/** The hex just outside a district's room on its door spoke, where its road leaves; for the castle, its door. */
export function gateHex(layout: Pick<CityLayout, "plan">, cell: Cell): [number, number] {
  if (cell.owner === null) return [cell.q + CASTLE_DOOR[0], cell.r + CASTLE_DOOR[1]];
  return slotHex(cell, { dq: roomOf(layout) + 1, dr: 0 });
}

/** The hexes from a district's yard out along its door spoke to its gate (both ends included); for the castle,
 *  from inside its courtyard to its door. */
export function doorWay(layout: Pick<CityLayout, "plan">, cell: Cell): [number, number][] {
  if (cell.owner === null) return [[cell.q + CASTLE_INNER[0], cell.r + CASTLE_INNER[1]], gateHex(layout, cell)];
  return Array.from({ length: roomOf(layout) + 2 }, (_, k) => slotHex(cell, { dq: k, dr: 0 }));
}

/** A district's hex by its plan slot, on the map. */
export function roleHex(layout: Pick<CityLayout, "plan">, cell: Cell, pick: (s: Slot) => boolean): [number, number] | null {
  const s = planOf(layout).find(pick);
  return s ? slotHex(cell, s) : null;
}

/** World position of a district's agent hex (in the core, beside its door spoke). */
export function postPosition(layout: Pick<CityLayout, "plan">, cell: Cell): { x: number; z: number } {
  return hexPosition(...roleHex(layout, cell, (s) => s.zone === "post")!);
}

/** Outer-ring hex reserved for a district's Signal Tower (max-3 Beacons + max-3 Receivers), on the castle-facing edge of the outer ring. */
export function signalTowerHex(layout: Pick<CityLayout, "plan">, cell: Cell): [number, number] {
  return slotHex(cell, { dq: roomOf(layout), dr: -1 });
}

/** World position of a district's yard: its middle hex. */
export function yardPosition(cell: Cell): { x: number; z: number } {
  return { x: cell.x, z: cell.z };
}
