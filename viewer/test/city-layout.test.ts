import { describe, expect, it } from "vitest";
import { bounds, byId, CELL_PITCH, CELL_REACH, emptyLayout, extendLayout, groundTiles, hamletZone, hexDistance, HEX, homeCell,
  homeSpiralIndices, layoutThrough, PLOTS_PER_CELL, spiral, yardPosition, type CityLayout } from "../src/city/layout";
import { Run } from "../src/load";

const files = import.meta.glob("../fixtures/bot-run/observer/**/*", { query: "?raw", import: "default", eager: true }) as
  Record<string, string>;
const run = () => new Run(async (p) => files[`../fixtures/bot-run/${p}`] ?? null).open();

type B = { id: string; owner: string };

/** A deterministic synthetic run: every day some seats build, seat 0 builds a lot, and now and then one is demolished. */
function synthetic(n: number, days: number, perDay: number): { seats: string[]; snapshots: Record<string, B>[] } {
  const seats = Array.from({ length: n }, (_, i) => `S${String(i).padStart(2, "0")}`);
  const snapshots: Record<string, B>[] = [];
  let next = 1, seed = 12345;
  const rand = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
  let alive: Record<string, B> = {};
  for (let d = 0; d <= days; d++) {
    alive = { ...alive };
    for (let k = 0; k < perDay; k++) {
      const owner = rand() < 0.3 ? seats[0]! : seats[Math.floor(rand() * n)]!;
      const id = `b${next++}`;
      alive[id] = { id, owner };
    }
    if (d % 3 === 2) delete alive[Object.keys(alive).sort(byId)[Math.floor(rand() * 5)]!];
    snapshots.push(alive);
  }
  return { seats, snapshots };
}

const positions = (l: CityLayout) => [...l.plots.values()].map((p) => `${p.x},${p.z}`);

describe("the city layout", () => {
  it("walks a hex spiral without repeating a hex, ring by ring", () => {
    const seen = new Set(Array.from({ length: 2000 }, (_, i) => spiral(i).join(",")));
    expect(seen.size).toBe(2000);
    expect(spiral(0)).toEqual([0, 0]);
    for (let i = 1; i <= 6; i++) expect(hexDistance(0, 0, ...spiral(i))).toBe(1);
    for (let i = 7; i <= 18; i++) expect(hexDistance(0, 0, ...spiral(i))).toBe(2);
    for (let i = 1; i < 200; i++) expect(hexDistance(...spiral(i), ...spiral(i + 1))).toBeLessThanOrEqual(2); // the walk has no jumps
  });

  it("packs the districts: neighbouring clusters are one pitch apart and share no hex", () => {
    const l = emptyLayout(Array.from({ length: 50 }, (_, i) => `S${i}`));
    for (let i = 1; i <= 6; i++) expect(Math.hypot(l.cells[i]!.x, l.cells[i]!.z)).toBeCloseTo(CELL_PITCH, 3);
    const tiles = groundTiles(l);
    expect(new Set(tiles.map((t) => `${t.q},${t.r}`)).size).toBe(tiles.length);
    expect(new Set(tiles.map((t) => `${t.x},${t.z}`)).size).toBe(tiles.length);
    expect(tiles.filter((t) => t.kind !== "meadow" && t.kind !== "lane")).toHaveLength(51 * 19);
    expect(tiles.filter((t) => t.kind === "yard")).toHaveLength(50);
    expect(tiles.filter((t) => t.kind === "door")).toHaveLength(50);
    // A ring of lane hexes lies around every cluster: no two clusters touch.
    const kind = new Map(tiles.map((t) => [`${t.q},${t.r}`, t]));
    for (const t of tiles) {
      if (t.kind === "lane" || t.kind === "meadow") continue;
      for (const [dq, dr] of [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]] as const) {
        const n = kind.get(`${t.q + dq},${t.r + dr}`)!;
        expect(n.kind === "lane" || n.cell === t.cell).toBe(true);
      }
    }
    expect(tiles.filter((t) => t.kind === "meadow").every((t) => t.out === 1 || t.out === 2)).toBe(true);
  });

  it("gives each seat a home district in seat order, around the plaza, for N from 3 to 50", () => {
    for (const n of [3, 5, 12, 20, 50]) {
      const seats = Array.from({ length: n }, (_, i) => `S${i}`);
      const l = emptyLayout(seats);
      expect(l.cells).toHaveLength(n + 1);
      expect(l.cells[0]!.owner).toBeNull();
      expect(l.cells.slice(1).map((c) => c.owner)).toEqual(seats);
      expect(new Set(l.cells.map((c) => `${c.gx},${c.gz}`)).size).toBe(n + 1);
      expect(homeCell(l, seats[n - 1]!)!.index).toBe(n);
    }
  });

  it("is deterministic: the same input gives the same layout, whatever the order of the records", () => {
    const { seats, snapshots } = synthetic(20, 12, 9);
    const a = layoutThrough(seats, snapshots);
    const b = layoutThrough(seats, snapshots.map((s) => Object.fromEntries(Object.entries(s).reverse())));
    expect([...a.plots.entries()]).toEqual([...b.plots.entries()]);
    expect(a.cells).toEqual(b.cells);
  });

  it("never puts two buildings on one hex, a building on a yard or the meadow, or a building on the plaza", () => {
    const { seats, snapshots } = synthetic(50, 30, 25);
    const l = layoutThrough(seats, snapshots);
    expect(l.plots.size).toBeGreaterThan(700);
    const at = positions(l);
    expect(new Set(at).size).toBe(at.length);
    const ground = new Map(groundTiles(l).map((t) => [`${t.x},${t.z}`, t]));
    for (const p of l.plots.values()) {
      const cell = l.cells[p.cell]!;
      expect(cell.owner).toBe(p.seat);
      expect(Math.hypot(p.x - cell.x, p.z - cell.z)).toBeLessThanOrEqual(CELL_REACH + 1e-3);
      const tile = ground.get(`${p.x},${p.z}`)!;
      expect(tile.kind).toBe("district"); // its own hex of grass: not a yard, the meadow or the plaza
      expect(tile.cell).toBe(p.cell);
      const yard = yardPosition(cell);
      expect(Math.hypot(p.x - yard.x, p.z - yard.z)).toBeGreaterThan(HEX);
    }
    // The first building of a seat stands on the middle hex of its home district.
    for (const seat of seats) {
      const first = [...l.plots.values()].find((p) => p.seat === seat)!;
      expect([first.x, first.z]).toEqual([homeCell(l, seat)!.x, homeCell(l, seat)!.z]);
    }
    const b = bounds(l);
    for (const p of l.plots.values()) {
      expect(p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ).toBe(true);
    }
  });

  it("only appends: every plot and cell of day d - 1 is unchanged on day d, also after a demolition", () => {
    const { seats, snapshots } = synthetic(50, 30, 25);
    let prev = emptyLayout(seats);
    snapshots.forEach((_, d) => {
      const l = layoutThrough(seats, snapshots.slice(0, d + 1));
      expect(l.cells.slice(0, prev.cells.length)).toEqual(prev.cells);
      expect([...l.plots.entries()].slice(0, prev.plots.size)).toEqual([...prev.plots.entries()]);
      prev = l;
    });
    const ids = [...prev.plots.keys()];
    expect(ids).toEqual([...ids].sort(byId));
  });

  it("has no plot limit: a seat that outgrows its district gets annex cells", () => {
    const seats = ["A", "B", "C"];
    const many = Array.from({ length: 500 }, (_, i) => ({ id: `b${i + 1}`, owner: i % 10 ? "A" : "B" }));
    const l = extendLayout(emptyLayout(seats), many);
    expect(l.plots.size).toBe(500);
    expect(l.used).toEqual({ A: 450, B: 50, C: 0 });
    expect(l.cells.filter((c) => c.owner === "A")).toHaveLength(Math.ceil(450 / PLOTS_PER_CELL));
    expect(new Set(positions(l)).size).toBe(500);
    expect(homeCell(l, "C")!.index).toBe(3);
  });

  it("reports a building whose owner is not a seat, and does not place it", () => {
    const l = extendLayout(emptyLayout(["A", "B", "C"]), [{ id: "b1", owner: "A" }, { id: "b2", owner: "Z" }]);
    expect(l.unplaced).toEqual(["b2"]);
    expect(l.plots.has("b2")).toBe(false);
  });

  it("fills the land: every hex of a district has grass, and the meadow wraps the settlement", () => {
    const { seats, snapshots } = synthetic(7, 3, 4);
    const l = layoutThrough(seats, snapshots);
    const tiles = groundTiles(l);
    const at = new Set(tiles.map((t) => `${t.q},${t.r}`));
    for (const t of tiles) {
      if (t.kind === "meadow") continue;
      for (const [dq, dr] of [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]] as const) expect(at.has(`${t.q + dq},${t.r + dr}`)).toBe(true);
    }
    expect(tiles.filter((t) => t.kind === "plaza")).toHaveLength(19);
  });

  it("distributes partial outer rings symmetrically around the plaza and places annexes near their home district", () => {
    expect(homeSpiralIndices(3)).toEqual([1, 3, 5]); // equilateral triangle
    expect(homeSpiralIndices(6)).toEqual([1, 2, 3, 4, 5, 6]); // full hexagon
    expect(homeSpiralIndices(8)).toEqual([1, 2, 3, 4, 5, 6, 7, 13]); // full inner ring + balanced opposite pair
    expect(homeSpiralIndices(12)).toEqual([1, 2, 3, 4, 5, 6, 7, 9, 11, 13, 15, 17]); // 6-pointed star
    const seats = Array.from({ length: 8 }, (_, i) => `S${i}`);
    const many = Array.from({ length: 18 }, (_, i) => ({ id: `b${i + 1}`, owner: "S1", type: "house" }));
    const l = extendLayout(emptyLayout(seats), many);
    const home = homeCell(l, "S1")!;
    const annex = l.cells.find((c) => c.owner === "S1" && c.ordinal === 1)!;
    expect(hexDistance(home.gx, home.gz, annex.gx, annex.gz)).toBe(1); // right beside its home hamlet
  });

  it("zones each hamlet deterministically: homes at the heart, workshops by the yard, fields at the outer edge", () => {
    expect(hamletZone("house")).toBe("house");
    expect(hamletZone("bakery")).toBe("processor");
    expect(hamletZone("farm")).toBe("extractor");
    const buildings = [
      { id: "b1", owner: "A", type: "farm" },
      { id: "b2", owner: "A", type: "bakery" },
      { id: "b3", owner: "A", type: "house" },
      { id: "b4", owner: "A", type: "flax field" },
      { id: "b5", owner: "A", type: "kiln" },
    ];
    const l = extendLayout(emptyLayout(["A"]), buildings);
    const home = homeCell(l, "A")!;
    const yard = yardPosition(home);
    const distCenter = (id: string) => { const p = l.plots.get(id)!; return Math.hypot(p.x - home.x, p.z - home.z); };
    const distYard = (id: string) => { const p = l.plots.get(id)!; return Math.hypot(p.x - yard.x, p.z - yard.z); };
    // The house takes the heart of the hamlet; fields sit at the outer edge; workshops stand nearest the yard.
    expect(distCenter("b3")).toBe(0);
    expect(distCenter("b1")).toBeGreaterThan(3);
    expect(distCenter("b4")).toBeGreaterThan(3);
    expect(distYard("b2")).toBeLessThan(distYard("b1"));
    expect(distYard("b5")).toBeLessThan(distYard("b4"));
    // Append-only: adding more buildings never moves existing ones.
    const next = extendLayout(l, [...buildings, { id: "b6", owner: "A", type: "house" }, { id: "b7", owner: "A", type: "farm" }]);
    for (const b of buildings) expect(next.plots.get(b.id)).toEqual(l.plots.get(b.id));
  });

  it("lays out the bot-run fixture, each day extending the day before", async () => {
    const r = await run();
    let prev = emptyLayout(r.manifest.seats);
    for (let d = 0; d <= r.manifest.committed_days; d++) {
      const s = await r.snapshot(d);
      const l = extendLayout(prev, Object.values(s.buildings));
      expect([...l.plots.entries()].slice(0, prev.plots.size)).toEqual([...prev.plots.entries()]);
      expect(Object.values(s.buildings).every((b) => l.plots.get(b.id)?.seat === b.owner)).toBe(true);
      prev = l;
    }
    expect(prev.unplaced).toEqual([]);
  });
});
