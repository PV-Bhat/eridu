import { describe, expect, it } from "vitest";
import { Run } from "../src/load";
import { loadAll, story } from "../src/story";

const files = import.meta.glob("../fixtures/proto-run/observer/**/*", { query: "?raw", import: "default", eager: true }) as
  Record<string, string>;
const proto = () => new Run(async (path) => files[`../fixtures/proto-run/${path}`] ?? null).open();
const text = (l: { parts: (string | { seat: string })[] }) => l.parts.map((p) => (typeof p === "string" ? p : p.seat)).join("");

describe("the day's story", () => {
  it("tells each day in one to three sentences", async () => {
    const run = await proto();
    const data = await loadAll(run);
    for (let d = 0; d <= run.manifest.committed_days; d++) {
      const lines = story(data, d);
      expect(lines.length).toBeGreaterThanOrEqual(1);
      expect(lines.length).toBeLessThanOrEqual(3);
    }
  });

  it("names a policy that moved goods, with its giver, receiver and goods", async () => {
    const run = await proto();
    const data = await loadAll(run);
    const days = Array.from({ length: run.manifest.committed_days }, (_, i) => i + 1);
    const gift = days.flatMap((d) => (data.summary.firings[d] ?? []).filter((f) => f.outcome === "applied" && f.item && f.to)
      .map((f) => ({ d, f })))[0];
    expect(gift).toBeTruthy();
    const said = story(data, gift!.d).map(text).join(" ");
    expect(said).toContain(`${gift!.f.seat}'s policy`);
    expect(said).toContain(gift!.f.to!);
    expect(said).toContain(String(gift!.f.item));
  });

  it("tells a day of manual play: a filled castle order names who was paid, and quiet means nothing happened", async () => {
    const run = await proto();
    const data = await loadAll(run);
    const day = 2;
    const snaps = data.snaps.map((s) => structuredClone(s));
    const id = "oX";
    snaps[day - 1]!.orders[id] = { id, opened: 1, deadline: 6, basket: { bread: 1 }, delivered: {}, escrow: {}, status: "open" };
    snaps[day]!.orders[id] = { id, opened: 1, deadline: 6, basket: { bread: 1 }, delivered: { bread: 1 }, escrow: {},
      status: "settled", payout: { [data.summary.seats[1]!]: 90 } };
    const quiet = { ...data.summary, firings: data.summary.firings.map(() => []), flows: data.summary.flows.map(() => []),
      totals: data.summary.totals.map((t) => ({ ...t, talk: 0 })),
      seatDays: Object.fromEntries(Object.entries(data.summary.seatDays).map(([s, d]) => [s, d.map((c) => ({ ...c, cell: "awake" as const }))])) };
    const said = story({ snaps, summary: quiet }, day).map(text).join(" ");
    expect(said).toContain("The castle took an order from");
    expect(said).toContain(data.summary.seats[1]!);
    const still = snaps.map((s, i) => (i === day ? { ...snaps[day - 1]!, day } : s));   // the day changed nothing
    const nothing = story({ snaps: still, summary: quiet }, day);
    expect(nothing.map(text).join(" ")).toContain("A quiet day");
  });

  it("puts a seat that could not take its turn first, as a problem", async () => {
    const run = await proto();
    const data = await loadAll(run);
    const s = data.summary.seats[0]!;
    const day = 1;
    const cells = { ...data.summary.seatDays, [s]: data.summary.seatDays[s]!.map((c, i) => (i === day ? { ...c, cell: "failed" as const } : c)) };
    const lines = story({ ...data, summary: { ...data.summary, seatDays: cells } }, day);
    expect(lines[0]!.tone).toBe("problem");
    expect(text(lines[0]!)).toContain(s);
  });
});
