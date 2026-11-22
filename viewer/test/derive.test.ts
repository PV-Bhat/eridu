import { describe, expect, it } from "vitest";
import { deliveryCounts, highlight, messageMatrix, seatDay } from "../src/derive";
import { Run } from "../src/load";

const files = import.meta.glob("../fixtures/bot-run/observer/**/*", { query: "?raw", import: "default", eager: true }) as
  Record<string, string>;
const run = () => new Run(async (p) => files[`../fixtures/bot-run/${p}`] ?? null).open();

describe("derivations over the bot-run fixture", () => {
  it("counts direct messages by sender and recipient", async () => {
    const r = await run();
    const snap = await r.snapshot(r.manifest.committed_days);
    const m = messageMatrix(snap, r.manifest.seats);
    const total = m.flat().reduce((a, b) => a + b, 0);
    const direct = Object.values(snap.messages).filter((x) => !x.broadcast).length;
    expect(total).toBe(direct);
    expect(m.every((row, i) => row[i] === 0 || r.manifest.seats.length === 1)).toBe(true);
  });

  it("counts delivery states exactly as recorded", async () => {
    const r = await run();
    const snap = await r.snapshot(r.manifest.committed_days);
    const c = deliveryCounts(snap);
    const recorded = Object.values(snap.messages).reduce((n, m) => n + Object.keys(m.delivery).length, 0);
    const counted = [c.direct, c.broadcast].reduce((n, x) => n + x.shown + x.queued + x.expired + x.notShown + x.gameEnded, 0);
    expect(counted).toBe(recorded);
    expect(c.direct.gameEnded + c.broadcast.gameEnded).toBeGreaterThan(0);
  });

  it("collects one seat's day, including a retried attempt", async () => {
    const r = await run();
    const day = seatDay(await r.dayEvents(2), "S00");
    expect(day.attempts.map((a) => [a.number, a.transport, a.accepted])).toEqual([[1, "failed", false], [2, "ok", true]]);
    expect(day.resolved).toBe("accepted (parsed)");
    expect(day.wake!.bytes).toBeGreaterThan(0);
  });

  it("highlights byte spans, not character spans", () => {
    const prompt = "é from A: héllo\n";
    const bytes = new TextEncoder().encode(prompt);
    const start = bytes.length - new TextEncoder().encode("héllo\n").length;
    const parts = highlight(prompt, [{ item: "message:m1", start, end: start + 6 }]);
    expect(parts.map((p) => p.text).join("")).toBe(prompt);
    expect(parts.find((p) => p.item)!.text).toBe("héllo");
  });
});
