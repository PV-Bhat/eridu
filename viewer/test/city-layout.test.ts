import { describe, expect, it } from "vitest";
import { bounds, byId, cellHexes, districtHexes, districtPlan, DIRS, earned, emptyLayout, extendLayout, gateHex, groundTiles, hexAt, hexCount,
  hexDistance, hexesGiven, hexPosition, hexShares, homeCell, homeSpiralIndices, layoutThrough, planDistricts, roomRings, spiral, turnHex,
  yardPosition, zoneOf, type BuildingIn, type CityLayout } from "../src/city/layout";
import { Run } from "../src/load";

const files = import.meta.glob("../fixtures/bot-run/observer/**/*", { query: "?raw", import: "default", eager: true }) as
  Record<string, string>;
const run = () => new Run(async (p) => files[`../fixtures/bot-run/${p}`] ?? null).open();

const KINDS = ["house", "farm", "bakery", "flax field", "weavery", "woodlot", "joinery", "clay pit", "kiln"];

/** A deterministic synthetic run: every day some seats build, seat 0 builds a lot, now and then one is demolished,
 *  and buildings level up with age. */
function synthetic(n: number, days: number, perDay: number): { seats: string[]; snapshots: Record<string, BuildingIn>[] } {
  const seats = Array.from({ length: n }, (_, i) => `S${String(i).padStart(2, "0")}`);
  const snapshots: Record<string, BuildingIn>[] = [];
  let next = 1, seed = 12345;
  const rand = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
  let alive: Record<string, BuildingIn> = {};
  for (let d = 0; d <= days; d++) {
    alive = Object.fromEntries(Object.entries(alive).map(([k, b]) => [k, { ...b, level: Math.min(3, (b.level ?? 1) + (rand() < 0.1 ? 1 : 0)) }]));
    for (let k = 0; k < perDay; k++) {
      const owner = rand() < 0.3 ? seats[0]! : seats[Math.floor(rand() * n)]!;
      const id = `b${next++}`;
      alive[id] = { id, owner, type: rand() < 0.4 ? "house" : KINDS[Math.floor(rand() * KINDS.length)]!, level: 1 };
    }
    if (d % 3 === 2) delete alive[Object.keys(alive).sort(byId)[Math.floor(rand() * 5)]!];
    snapshots.push(alive);
  }
  return { seats, snapshots };
}
const hexKeys = (l: CityLayout) => [...l.hexes.values()].map((h) => `${h.q},${h.r}`);

describe("the city layout", () => {
  it("walks a hex spiral without repeating a hex, ring by ring", () => {
    const seen = new Set(Array.from({ length: 2000 }, (_, i) => spiral(i).join(",")));
    expect(seen.size).toBe(2000);
    expect(spiral(0)).toEqual([0, 0]);
    for (let i = 1; i <= 6; i++) expect(hexDistance(0, 0, ...spiral(i))).toBe(1);
    for (let i = 7; i <= 18; i++) expect(hexDistance(0, 0, ...spiral(i))).toBe(2);
    for (let i = 1; i < 200; i++) expect(hexDistance(...spiral(i), ...spiral(i + 1))).toBeLessThanOrEqual(2); // the walk has no jumps
    for (let d = 0; d < 6; d++) expect(turnHex(1, 0, d)).toEqual([...DIRS[d]!]);
  });

  it("compresses a kind's buildings onto 1 + floor(log2 n) hexes, at most n, and splits the count between them", () => {
    expect([1, 2, 3, 4, 8, 16, 64, 152].map(hexCount)).toEqual([1, 2, 2, 3, 4, 5, 7, 8]);
    expect(hexCount(0)).toBe(0);
    expect(hexShares(12, 4)).toEqual([3, 3, 3, 3]);
    expect(hexShares(5, 3)).toEqual([2, 2, 1]);
    expect(hexShares(152, 8).reduce((a, b) => a + b, 0)).toBe(152);
  });

  it("plans a district in zoned rings: yard, core, ring street, workshops, countryside; every town hex touches a street", () => {
    for (const core of [1, 2]) {
      const plan = districtPlan(core), R = roomRings({ core });
      expect(plan).toHaveLength(cellHexes(R));
      expect(plan[0]!.zone).toBe("yard");
      const at = new Map(plan.map((s) => [`${s.dq},${s.dr}`, s]));
      for (const s of plan) {
        if (s.ring === core + 1) expect(s.zone).toBe("street"); // the ring street
        if (s.ring >= 1 && s.ring <= core && s.zone !== "street") expect(["core", "post"]).toContain(s.zone);
        if (s.ring === core + 2 && s.zone !== "street") expect(s.zone).toBe("workshop");
        if (s.ring === R && s.zone !== "street") expect(s.zone).toBe("country");
        if (s.zone === "core" || s.zone === "post" || s.zone === "workshop") {
          expect(DIRS.some(([dq, dr]) => at.get(`${s.dq + dq},${s.dr + dr}`)?.zone === "street")).toBe(true);
        }
      }
      // the door spoke runs from the yard to the room's edge
      for (let k = 1; k <= R; k++) expect(at.get(`${k},0`)!.zone).toBe("street");
      expect(plan.filter((s) => s.zone === "post")).toHaveLength(1);
      expect(plan.filter((s) => s.role === "well")).toHaveLength(1);
    }
    // a core of two rings keeps a hex for each landmark
    expect(districtPlan(2).filter((s) => s.role && s.role !== "house" && s.role !== "well").map((s) => s.role).sort())
      .toEqual(["church", "market", "tavern", "townhall"]);
  });

  it("gives each seat a district in seat order round the castle, rooms apart with a lane between, door to the castle", () => {
    for (const n of [3, 5, 12, 20]) {
      const seats = Array.from({ length: n }, (_, i) => `S${i}`);
      const l = emptyLayout(seats);
      expect(l.cells).toHaveLength(n + 1);
      expect(l.cells[0]!.owner).toBeNull();
      expect(l.cells.slice(1).map((c) => c.owner)).toEqual(seats);
      const R = roomRings();
      for (const a of l.cells) for (const b of l.cells) if (a !== b) expect(hexDistance(a.q, a.r, b.q, b.r)).toBeGreaterThanOrEqual(2 * R + 2);
      for (const c of l.cells.slice(1)) {
        const [gq, gr] = gateHex(l, c);
        expect(hexDistance(gq, gr, 0, 0)).toBeLessThan(hexDistance(c.q, c.r, 0, 0)); // the gate faces the castle
      }
      const tiles = groundTiles(l);
      expect(new Set(tiles.map((t) => `${t.q},${t.r}`)).size).toBe(tiles.length);
      expect(tiles.filter((t) => t.kind === "yard")).toHaveLength(n);
      expect(tiles.filter((t) => t.kind === "post")).toHaveLength(n);
    }
  });

  it("is deterministic: the same input gives the same layout, whatever the order of the records", () => {
    const { seats, snapshots } = synthetic(12, 20, 9);
    const a = layoutThrough(seats, snapshots);
    const b = layoutThrough(seats, snapshots.map((s) => Object.fromEntries(Object.entries(s).reverse())));
    expect([...a.hexes.entries()]).toEqual([...b.hexes.entries()]);
    expect(a.cells).toEqual(b.cells);
  });

  it("puts each hex in its own district's room, never on a street, the yard or the agent's hex, and never two on one hex", () => {
    const { seats, snapshots } = synthetic(20, 40, 25);
    const l = layoutThrough(seats, snapshots);
    expect(l.hexes.size).toBeGreaterThan(200);
    const at = hexKeys(l);
    expect(new Set(at).size).toBe(at.length);
    const ground = new Map(groundTiles(l).map((t) => [`${t.q},${t.r}`, t]));
    for (const h of l.hexes.values()) {
      const tile = ground.get(`${h.q},${h.r}`)!;
      expect(["core", "workshop", "country"]).toContain(tile.kind);
      expect(tile.cell).toBe(h.cell);
      expect(l.cells[h.cell]!.owner).toBe(h.seat);
    }
    const b = bounds(l);
    for (const h of l.hexes.values()) expect(h.x > b.minX && h.x < b.maxX && h.z > b.minZ && h.z < b.maxZ).toBe(true);
  });

  it("gives every kind a seat builds its hexes, and a big kind spills from its zone without moving anything", () => {
    const { seats, snapshots } = synthetic(5, 30, 12);
    const l = layoutThrough(seats, snapshots);
    for (const b of Object.values(snapshots.at(-1)!)) expect(hexesGiven(l, b.owner, b.type!)).toBeGreaterThan(0);
    // a district of 152 houses gets 8 house hexes: 6 in the core, the rest by the door in the workshop ring
    const many = Array.from({ length: 152 }, (_, i) => ({ id: `b${i + 1}`, owner: "A", type: "house", level: 1 }));
    const big = extendLayout(emptyLayout(["A"]), many);
    expect(hexesGiven(big, "A", "house")).toBe(8);
    const zones = [...big.hexes.values()].map((h) => districtPlan(2)[h.slot]!.zone);
    expect(zones.filter((z) => z === "core")).toHaveLength(6);
    expect(zones.filter((z) => z === "workshop")).toHaveLength(2);
  });

  it("zones by the economy: houses in the core, workshops in their ring, fields outside, each field behind its workshop", () => {
    expect([zoneOf("house"), zoneOf("bakery"), zoneOf("farm"), zoneOf("guild hall")]).toEqual(["core", "workshop", "country", "workshop"]);
    const buildings = KINDS.map((type, i) => ({ id: `b${i + 1}`, owner: "A", type, level: 1 }));
    const l = extendLayout(emptyLayout(["A"]), buildings), plan = districtPlan(2);
    const slot = (kind: string) => plan[l.hexes.get(`A|${kind}|0`)!.slot]!;
    expect(slot("house").zone).toBe("core");
    for (const k of ["bakery", "weavery", "kiln", "joinery"]) expect(slot(k).zone).toBe("workshop");
    for (const k of ["farm", "flax field", "clay pit", "woodlot"]) expect(slot(k).zone).toBe("country");
    for (const [w, f] of [["bakery", "farm"], ["weavery", "flax field"], ["kiln", "clay pit"], ["joinery", "woodlot"]] as const) {
      const d = Math.abs(slot(w).angle - slot(f).angle);
      expect(Math.min(d, 360 - d)).toBeLessThanOrEqual(30);
    }
  });

  it("earns landmarks from the game state: tavern, market, town hall and church", () => {
    const b = (i: number, type: string, level: number): BuildingIn => ({ id: `b${i}`, owner: "A", type, level });
    expect(earned([b(1, "house", 2), b(2, "farm", 1)])).toEqual([]);
    expect(earned([b(1, "house", 3), b(2, "farm", 1)])).toEqual(["tavern", "townhall"]);
    expect(earned(["bakery", "weavery", "kiln", "joinery"].map((t, i) => b(i, t, 1)))).toEqual(["market"]);
    expect(earned(Array.from({ length: 10 }, (_, i) => b(i, "house", 3)))).toEqual(["tavern", "townhall", "church"]);
    const l = extendLayout(emptyLayout(["A"]), Array.from({ length: 10 }, (_, i) => b(i + 1, "house", 3)));
    for (const name of ["tavern", "townhall", "church"]) {
      const h = l.hexes.get(`A|@${name}|0`)!;
      expect(districtPlan(2)[h.slot]!.role).toBe(name); // on the hex its district keeps for it
    }
    expect(l.hexes.has("A|@market|0")).toBe(false);
  });

  it("earns no landmarks in a game with the castle, and gives their hexes to houses", () => {
    const b = (i: number, type: string, level: number): BuildingIn => ({ id: `b${i}`, owner: "A", type, level });
    const houses = Array.from({ length: 10 }, (_, i) => b(i + 1, "house", 3));
    const plan = planDistricts(["A"], [Object.fromEntries(houses.map((h) => [h.id, h]))], undefined, false);
    expect(plan).toEqual({ core: 2, landmarks: false });
    const l = extendLayout(emptyLayout(["A"], undefined, plan), houses);
    expect([...l.hexes.keys()].some((k) => k.includes("|@"))).toBe(false);
    expect(districtPlan(2, false).some((s) => s.role && s.role !== "house" && s.role !== "well")).toBe(false);
    expect(districtPlan(2, false).filter((s) => s.role === "well")).toHaveLength(1);
    // The houses take the hexes the landmarks would have had, nearest the yard first.
    const rings = [...l.hexes.values()].map((h) => districtPlan(2, false)[h.slot]!.ring);
    expect(rings.filter((r) => r === 1)).toHaveLength(districtPlan(2, false).filter((s) => s.zone === "core" && s.ring === 1).length);
    // A game without the castle is unchanged.
    expect(extendLayout(emptyLayout(["A"]), houses).hexes.has("A|@tavern|0")).toBe(true);
    expect(planDistricts(["A"], [{ b1: b(1, "house", 3) }], undefined, false)).toEqual({ core: 1, landmarks: false });
    expect(planDistricts(["A"], [{ b1: b(1, "house", 3) }])).toEqual({ core: 1 });
  });

  it("only appends: every hex and cell of day d - 1 is unchanged on day d, also after a demolition", () => {
    const { seats, snapshots } = synthetic(12, 30, 15);
    let prev = emptyLayout(seats);
    snapshots.forEach((_, d) => {
      const l = layoutThrough(seats, snapshots.slice(0, d + 1));
      expect(l.cells).toEqual(prev.cells);
      expect([...l.hexes.entries()].slice(0, prev.hexes.size)).toEqual([...prev.hexes.entries()]);
      prev = l;
    });
  });

  it("reports a building whose owner is not a seat, and does not place it", () => {
    const l = extendLayout(emptyLayout(["A", "B", "C"]), [{ id: "b1", owner: "A", type: "house" }, { id: "b2", owner: "Z", type: "house" }]);
    expect(l.unplaced).toEqual(["b2"]);
    expect([...l.hexes.values()].every((h) => h.seat === "A")).toBe(true);
  });

  it("fills the land: every hex of a room has its neighbours, and the meadow wraps the settlement", () => {
    const l = emptyLayout(Array.from({ length: 7 }, (_, i) => `S${i}`));
    const tiles = groundTiles(l);
    const at = new Set(tiles.map((t) => `${t.q},${t.r}`));
    for (const t of tiles) {
      if (t.kind === "meadow") continue;
      for (const [dq, dr] of DIRS) expect(at.has(`${t.q + dq},${t.r + dr}`)).toBe(true);
    }
    expect(tiles.filter((t) => t.kind === "plaza")).toHaveLength(19);
    for (const c of l.cells.slice(1)) expect(districtHexes(l, c)).toHaveLength(cellHexes(roomRings()));
    expect(yardPosition(homeCell(l, "S3")!)).toEqual({ x: homeCell(l, "S3")!.x, z: homeCell(l, "S3")!.z });
  });

  it("distributes partial outer rings symmetrically around the castle", () => {
    expect(homeSpiralIndices(3)).toEqual([1, 3, 5]); // equilateral triangle
    expect(homeSpiralIndices(6)).toEqual([1, 2, 3, 4, 5, 6]); // full hexagon
    expect(homeSpiralIndices(8)).toEqual([1, 2, 3, 4, 5, 6, 7, 13]); // full inner ring + balanced opposite pair
    expect(homeSpiralIndices(12)).toEqual([1, 2, 3, 4, 5, 6, 7, 9, 11, 13, 15, 17]); // 6-pointed star
  });

  it("sizes the core for the run: one ring for a hamlet, two once any seat needs more than three core hexes", () => {
    const small = [{ b1: { id: "b1", owner: "A", type: "house", level: 1 }, b2: { id: "b2", owner: "A", type: "house", level: 2 } }];
    expect(planDistricts(["A"], small)).toEqual({ core: 1 });
    const grown = Array.from({ length: 8 }, (_, i) => ({ id: `b${i + 1}`, owner: "A", type: "house", level: 1 }));
    expect(planDistricts(["A"], [Object.fromEntries(grown.map((b) => [b.id, b]))])).toEqual({ core: 2 });
  });

  it("inverts hexPosition exactly with hexAt across axial rings and off-center interior clicks", () => {
    for (let q = -10; q <= 10; q++) {
      for (let r = -10; r <= 10; r++) {
        const { x, z } = hexPosition(q, r);
        expect(hexAt(x, z)).toEqual([q, r]);
        for (const [dx, dz] of [[0.45, 0.25], [-0.45, -0.25], [0.35, -0.4], [-0.35, 0.4]] as const) {
          expect(hexAt(x + dx, z + dz)).toEqual([q, r]);
        }
      }
    }
  });

  it("lays out the bot-run fixture, each day extending the day before", async () => {
    const r = await run();
    let prev = emptyLayout(r.manifest.seats);
    for (let d = 0; d <= r.manifest.committed_days; d++) {
      const s = await r.snapshot(d);
      const l = extendLayout(prev, Object.values(s.buildings));
      expect([...l.hexes.entries()].slice(0, prev.hexes.size)).toEqual([...prev.hexes.entries()]);
      for (const b of Object.values(s.buildings)) expect(hexesGiven(l, b.owner, b.type)).toBeGreaterThan(0);
      prev = l;
    }
    expect(prev.unplaced).toEqual([]);
  });
});
