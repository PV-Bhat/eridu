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
