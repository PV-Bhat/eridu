import { describe, expect, it } from "vitest";
import { Run } from "../src/load";
import { Sim, type NodeSpec } from "../src/network/force";
import { buildLiveModel, computeLayoutPositions, policyHaloOf, specializationOf } from "../src/network/live";
import { loadAll } from "../src/story";

const files = import.meta.glob("../fixtures/proto-run/observer/**/*", { query: "?raw", import: "default", eager: true }) as
  Record<string, string>;
const proto = () => new Run(async (path) => files[`../fixtures/proto-run/${path}`] ?? null).open();

const seats = ["S00", "S01", "S02", "S03"];
const specs = (extra: NodeSpec[] = []): NodeSpec[] => [
  ...seats.map((s) => ({ id: `seat:${s}`, kind: "seat" as const, owner: s, r: 16, charge: 900 })), ...extra];
const links = [{ a: "seat:S00", b: "seat:S01", length: 150, strength: 0.3 }];
const positions = (sim: Sim) => [...sim.nodes.values()].map((n) => [n.id, Math.round(n.x * 1000), Math.round(n.y * 1000)]);

describe("the live network's force simulation", () => {
  it("gives the same layout for the same graph and steps", () => {
    const a = new Sim(), b = new Sim();
    a.set(specs(), links, seats); a.settle();
    b.set(specs(), links, seats); b.settle();
    expect(positions(a)).toEqual(positions(b));
  });

  it("keeps a node where it is when the next day adds nodes, and starts the new ones beside their seat", () => {
    const sim = new Sim();
    sim.set(specs(), links, seats);
    sim.settle();
    const before = { ...sim.nodes.get("seat:S02")! };
    sim.set(specs([{ id: "bld:B9", kind: "building", owner: "S02", r: 9, charge: 60 }]), links, seats);
    const after = sim.nodes.get("seat:S02")!, added = sim.nodes.get("bld:B9")!;
    expect([after.x, after.y]).toEqual([before.x, before.y]);
    expect(Math.hypot(added.x - after.x, added.y - after.y)).toBeLessThan(100);
    expect(sim.hot).toBe(true);                      // the graph wakes to make room
  });

  it("stays finite and on screen when seats carry hundreds of buildings and policies (astra-guild-01, played fast)", () => {
    // Five seats that trade every good with each other: one link per arrow kind and good per pair, plus the history
    // and signal links, up to 60 policies and 180 buildings per seat. Each day re-sets the graph, as playing does.
    const five = ["A1", "A2", "A3", "A4", "A5"];
    const sim = new Sim();
    for (let day = 1; day <= 60; day++) {
      const nodes: NodeSpec[] = five.map((s) => ({ id: `seat:${s}`, kind: "seat", owner: s, r: 34, charge: 900 }));
      const ls = [];
      for (const a of five) for (const b of five) if (a !== b) {
        for (let k = 0; k < 20; k++) ls.push({ a: `seat:${a}`, b: `seat:${b}`, length: 150, strength: 0.08 });
        ls.push({ a: `seat:${a}`, b: `seat:${b}`, length: 150, strength: 0.34 }, { a: `seat:${a}`, b: `seat:${b}`, length: 170, strength: 0.06 });
      }
      five.forEach((s, i) => {
        for (let p = 0; p < day; p++) {
          nodes.push({ id: `pol:${s}:p${p}`, kind: "policy", owner: s, r: 6, charge: 45 });
          ls.push({ a: `seat:${s}`, b: `pol:${s}:p${p}`, length: 54, strength: 0.7 },
            { a: `pol:${s}:p${p}`, b: `seat:${five[(i + 1 + (p % 4)) % 5]}`, length: 160, strength: 0.02 });
        }
        for (let k = 0; k < 3 * day; k++) {
          nodes.push({ id: `bld:${s}:${k}`, kind: "building", owner: s, r: 13, charge: 60 });
          ls.push({ a: `seat:${s}`, b: `bld:${s}:${k}`, length: 60, strength: 0.6 });
        }
      });
      sim.set(nodes, ls, five);
      for (let i = 0; i < 4; i++) sim.step();          // a few frames a day: playing at speed
    }
    const b = sim.bounds();
    for (const v of [b.x0, b.y0, b.x1, b.y1]) expect(Number.isFinite(v)).toBe(true);
    expect(Math.max(b.x1 - b.x0, b.y1 - b.y0)).toBeLessThan(5000);
  });

  it("pulls linked seats closer than unlinked ones", () => {
    const sim = new Sim();
    sim.set(specs(), [{ a: "seat:S00", b: "seat:S01", length: 80, strength: 0.8 }], seats);
    sim.settle(600);
    const d = (x: string, y: string) => { const p = sim.nodes.get(x)!, q = sim.nodes.get(y)!; return Math.hypot(p.x - q.x, p.y - q.y); };
    expect(d("seat:S00", "seat:S01")).toBeLessThan(d("seat:S02", "seat:S03"));
  });
});

describe("goods flows in the run summary", () => {
  it("records every applied policy gift as a flow by policy, with its policy", async () => {
    const data = await loadAll(await proto());
    for (let d = 1; d < data.summary.firings.length; d++) {
      const gifts = (data.summary.firings[d] ?? []).filter((f) => f.outcome === "applied" && f.item && f.to && f.qty);
      const policy = (data.summary.flows[d] ?? []).filter((f) => f.by === "policy");
      expect(policy.map((f) => [f.from, f.to, f.item, f.qty, f.policy])).toEqual(gifts.map((f) => [f.seat, f.to, f.item, f.qty, f.policy]));
    }
  });
});

describe("overhauled Live Network: seat-only physics, Specialization Rings, and Policy Circuit Halos", () => {
  it("simulates only N seat nodes even when Buildings and Policies toggles are ON", async () => {
    const run = await proto();
    const data = await loadAll(run);
    const day = run.manifest.committed_days;
    const layers = new Set(["Buildings", "Policies", "Programs", "Goods", "Messages", "History"] as const);
    const model = buildLiveModel(run, data, day, layers);
    expect(model.specs.length).toBe(run.manifest.seats.length);
    expect(model.specs.every((s) => s.kind === "seat")).toBe(true);
    // Deduplicated springs: at most one spring per undirected seat pair so nodes spread out cleanly
    const pairs = new Set(model.links.map((l) => (l.a < l.b ? `${l.a}|${l.b}` : `${l.b}|${l.a}`)));
    expect(model.links.length).toBe(pairs.size);

    const seat = run.manifest.seats[0]!;
    const spec = specializationOf(data.snaps[day], seat, run.manifest.rules as { extractors?: Record<string, string>; processors?: Record<string, [string, string]> });
    if (spec.total > 0) {
      const shareSum = spec.segments.reduce((acc, s) => acc + s.share, 0);
      expect(shareSum).toBeCloseTo(1, 5);
    }

    const halo = policyHaloOf(data.snaps[day], data, day, seat, run.manifest.seats);
    expect(halo.total).toBe(halo.arcs.length);
    expect(halo.fired).toBeLessThanOrEqual(halo.total);
  });

  it("enforces hard minSeatDist separation and generates non-overlapping Ring and Roles layouts", async () => {
    const run = await proto();
    const data = await loadAll(run);
    const day = run.manifest.committed_days;
    const seatList = run.manifest.seats;
    const rules = run.manifest.rules as { extractors?: Record<string, string>; processors?: Record<string, [string, string]> };

    // Ring layout: every seat pair well separated with zero overlap
    const ring = computeLayoutPositions("ring", seatList, data.snaps[day], rules);
    expect(ring.positions.size).toBe(seatList.length);
    const pts = [...ring.positions.values()];
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        expect(Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.y - pts[j]!.y)).toBeGreaterThan(80);
      }
    }

    // Roles layout: groups seats into industry columns with column headers
    const roles = computeLayoutPositions("roles", seatList, data.snaps[day], rules);
    expect(roles.positions.size).toBe(seatList.length);
    expect(roles.columns.length).toBeGreaterThan(0);

    // Sim with minSeatDist keeps seats strictly separated even under strong spring attraction
    const sim = new Sim({ minSeatDist: 140 });
    const four = ["S00", "S01", "S02", "S03"];
    sim.set(
      four.map((s) => ({ id: `seat:${s}`, kind: "seat", owner: s, r: 20, charge: 1200 })),
      [{ a: "seat:S00", b: "seat:S01", length: 20, strength: 0.9 }],
      four,
    );
    sim.settle(200);
    const a = sim.nodes.get("seat:S00")!, b = sim.nodes.get("seat:S01")!;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(120);
  });
});
