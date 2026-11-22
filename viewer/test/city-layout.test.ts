import { describe, expect, it } from "vitest";
import { bounds, byId, emptyLayout, extendLayout, homeCell, layoutThrough, PITCH, PLOTS_PER_CELL, roadTiles, spiral, TILE,
  type CityLayout } from "../src/city/layout";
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
const roadNeighbours = (mask: number) => (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1) + ((mask >> 3) & 1);

describe("the city layout", () => {
  it("walks a square spiral without repeating a cell", () => {
    const seen = new Set(Array.from({ length: 2000 }, (_, i) => spiral(i).join(",")));
    expect(seen.size).toBe(2000);
    expect(spiral(0)).toEqual([0, 0]);
    expect(Array.from({ length: 9 }, (_, i) => spiral(i)).every(([x, z]) => Math.abs(x) <= 1 && Math.abs(z) <= 1)).toBe(true);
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

  it("never puts two buildings on one plot, a building on a road, or a building on the plaza", () => {
    const { seats, snapshots } = synthetic(50, 30, 25);
    const l = layoutThrough(seats, snapshots);
    expect(l.plots.size).toBeGreaterThan(700);
    const at = positions(l);
    expect(new Set(at).size).toBe(at.length);
    const roads = roadTiles(l);
    const roadAt = new Set(roads.map((r) => `${r.x},${r.z}`));
    expect(roadAt.size).toBe(roads.length);
    expect(at.some((p) => roadAt.has(p))).toBe(false);
    const half = (PITCH * TILE) / 2 - TILE / 2;
    for (const p of l.plots.values()) {
      const cell = l.cells[p.cell]!;
      expect(cell.owner).toBe(p.seat);
      expect(Math.abs(p.x - cell.x)).toBeLessThan(half);
      expect(Math.abs(p.z - cell.z)).toBeLessThan(half);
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

  it("joins the roads: every road tile has at least two road neighbours", () => {
    const { seats, snapshots } = synthetic(7, 3, 4);
    for (const r of roadTiles(layoutThrough(seats, snapshots))) expect(roadNeighbours(r.mask)).toBeGreaterThanOrEqual(2);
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
