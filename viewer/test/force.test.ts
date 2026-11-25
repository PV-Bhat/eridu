import { describe, expect, it } from "vitest";
import { Run } from "../src/load";
import { Sim, type NodeSpec } from "../src/network/force";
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
