import { describe, expect, it } from "vitest";
import { Run } from "../src/load";
import { loadAll } from "../src/story";
import { agentBubbles, conversationOf, talkOf } from "../src/talk";

const files = import.meta.glob("../fixtures/proto-run/observer/**/*", { query: "?raw", import: "default", eager: true }) as
  Record<string, string>;
const proto = () => new Run(async (path) => files[`../fixtures/proto-run/${path}`] ?? null).open();

describe("talk", () => {
  it("lists a day's messages from its snapshot, and splits one agent's view into said and heard", async () => {
    const data = await loadAll(await proto());
    for (let day = 1; day < data.snaps.length; day++) {
      const sent = Object.values(data.snaps[day]!.messages).filter((m) => m.day === day);
      expect(talkOf(data, day).filter((s) => s.kind === "message").map((s) => s.id).sort()).toEqual(sent.map((m) => m.id).sort());
      for (const seat of data.summary.seats) {
        const { said, heard } = conversationOf(data, day, seat);
        expect(said.every((s) => s.from === seat)).toBe(true);
        for (const h of heard) {
          const m = data.snaps[day]!.messages[h.id]!;
          expect(h.from).not.toBe(seat);
          expect(m.delivery[seat]).toBe("shown");
          expect(data.snaps[day - 1]?.messages[h.id]?.delivery[seat]).not.toBe("shown");   // shown today, not before
        }
      }
    }
  });

  it("builds RPG chat bubbles with truthful proved-delivery badges", async () => {
    const data = await loadAll(await proto());
    const last = data.snaps.length - 1;
    const seat = data.summary.seats[0]!;
    const bubbles = agentBubbles(data, last, seat);
    for (const b of bubbles) {
      expect(b.day).toBeLessThanOrEqual(last);
      if (b.kind !== "post") {
        const raw = data.snaps[last]!.messages[b.id]!;
        if (b.direction === "out") expect(raw.from).toBe(seat);
        else expect(raw.from).not.toBe(seat);
        if (b.delivery === "proved") {
          if (b.direction === "in") expect(raw.delivery[seat]).toBe("shown");
          else expect(Object.values(raw.delivery).every((st) => st === "shown")).toBe(true);
        }
      }
    }
  });
});
