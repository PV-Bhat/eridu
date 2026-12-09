import { describe, expect, it } from "vitest";
import { check, validate } from "../src/contract";
import { health, viewWealth } from "../src/health";
import { Run } from "../src/load";
import { createFilmicLutShaderConfig } from "../src/prototype/living-city";
import { buildFusedFilmicLutOutputFragmentShader } from "../src/prototype/materials";

const files = import.meta.glob("../fixtures/bot-run/observer/**/*", { query: "?raw", import: "default", eager: true }) as
  Record<string, string>;

function fixture(overrides: Record<string, (text: string) => string> = {}) {
  return new Run(async (path) => {
    const text = files[`../fixtures/bot-run/${path}`];
    if (text === undefined) return null;
    const change = overrides[path];
    return change ? change(text) : text;
  });
}

describe("the bot-run fixture", () => {
  it("loads and passes every check that ran", async () => {
    const run = await fixture().open();
    const h = await health(run);
    expect(run.breaks).toEqual([]);
    const by = Object.fromEntries(h.items.map((i) => [i.key, i.status]));
    expect(by.contract).toBe("ok");
    expect(by.reconcile).toBe("ok");
    expect(by["channel:messages"]).toBe("ok");
    expect(by.pins).toBe("warn");          // bots report only the requested name
    expect(by.stop).toBe("warn");          // the fixture has an aborted try on day 3
    expect(by.prompt).toBe("ok");          // counted with the pinned tokenizer
    expect(h.status).toBe("warn");
    expect(h.failedByDay[3]).toEqual([]);
    expect(run.manifest.aborted_tries.map((a) => [a.day, a.try_no])).toEqual([[3, 1]]);
  });

  it("counts a failure on any try toward the streak", async () => {
    const run = await fixture().open();
    const h = await health(run);
    expect(h.streaks.S00).toBe(0);
  });

  it("shows a contract break instead of skipping it", async () => {
    const run = await fixture({
      "observer/events/day-002.jsonl": (t) => t + JSON.stringify({ day: 2, phase: "close", type: "day_vanished",
        seat: null, data: {}, provenance: "engine", seq: 999, try: 1, phase_order: 6 }) + "\n",
    }).open();
    const h = await health(run);
    expect(h.items.find((i) => i.key === "contract")!.status).toBe("fail");
    expect(h.status).toBe("fail");
  });

  it("calls absence unproved when fewer checks ran than expected", async () => {
    const run = await fixture({
      "observer/aggregates/delivery_audit.json": (t) => {
        const a = JSON.parse(t);
        a.messages.absence_checks_run = a.messages.absence_checks_expected - 1;
        return JSON.stringify(a);
      },
    }).open();
    const item = (await health(run)).items.find((i) => i.key === "channel:messages")!;
    expect(item.status).toBe("unproved");
    expect(item.detail).toContain("not proved");
  });

  it("fails reconciliation when the aggregate disagrees with the view", async () => {
    const run = await fixture({
      "observer/aggregates/daily_summary.json": (t) => {
        const s = JSON.parse(t);
        s.days[2].components.coin += 1;
        return JSON.stringify(s);
      },
    }).open();
    expect((await health(run)).items.find((i) => i.key === "reconcile")!.status).toBe("fail");
  });

  it("recomputes the view's wealth from the snapshot", async () => {
    const run = await fixture().open();
    const snap = await run.snapshot(4);
    expect(viewWealth(snap)).toBe(snap.wealth);
  });

  it("counts what the settlement owns together: the castle's book value and each finished monument's", async () => {
    const owned = (t: string) => {
      const s = JSON.parse(t);
      s.castle = { level: 2, bill: {}, delivered: {}, escrow: {}, book_value: 880 };
      s.monuments = { projects: {}, built: [{ kind: "market", completed_day: 3, book_value: 462, contributors: ["S00", "S01"], owner: "S00" }] };
      s.wealth += 880 + 462;
      return JSON.stringify(s);
    };
    const summed = (t: string) => {
      const s = JSON.parse(t);
      s.days[3].wealth += 880 + 462;
      return JSON.stringify(s);
    };
    const run = await fixture({ "observer/snapshots/day-004.json": owned, "observer/aggregates/daily_summary.json": summed }).open();
    const snap = await run.snapshot(4);
    expect(viewWealth(snap)).toBe(snap.wealth);
    expect((await health(run)).items.find((i) => i.key === "reconcile")!.status).toBe("ok");
  });
});

describe("the contract check matches the Python one", () => {
  const good = { day: 1, phase: "close", type: "day_committed", seat: null, provenance: "engine",
    data: { wealth: 1, score: 0 }, seq: 1, try: 1, phase_order: 6 };
  it("accepts a good event and refuses each break", () => {
    expect(validate(good)).toEqual([]);
    for (const broken of [{ ...good, type: "day_vanished" }, { ...good, data: { wealth: 1 } },
      { ...good, data: { wealth: 1, score: 0, extra: 1 } }, { ...good, phase: "dusk" },
      { ...good, data: { wealth: true, score: 0 } }, { ...good, data: { wealth: 1.5, score: 0 } }])
      expect(validate(broken).length).toBeGreaterThan(0);
    expect(check(null, { type: ["object", "null"] }, "x")).toEqual([]);
  });
});

describe("missing or contradictory evidence is never green (Sol, review 3)", () => {
  const item = async (overrides: Record<string, (t: string) => string | null>, key: string) => {
    const run = await new Run(async (p) => {
      const text = files[`../fixtures/bot-run/${p}`];
      if (text === undefined) return null;
      const change = overrides[p];
      return change ? change(text) : text;
    }).open();
    return (await health(run)).items.find((i) => i.key === key)!;
  };
  const events = Object.keys(files).filter((f) => f.includes("/events/")).map((f) => f.replace("../fixtures/bot-run/", ""));
  const drop = Object.fromEntries(events.map((f) => [f, () => null]));

  it("is unproved when the event files are gone", async () => {
    for (const key of ["contract", "prompt", "attempts", "stop"]) expect((await item(drop, key)).status).toBe("unproved");
  });

  it("is unproved when the absence counts or pins are gone", async () => {
    const noCounts = { "observer/aggregates/delivery_audit.json": () => JSON.stringify({ proved_items: 0, span_checks: 0 }) };
    expect((await item(noCounts, "channel:messages")).status).toBe("unproved");
    const noPins = { "observer/run_manifest.json": (t: string) => JSON.stringify({ ...JSON.parse(t), models: {} }) };
    expect((await item(noPins, "pins")).status).toBe("unproved");
  });

  it("fails a wake over the token cap", async () => {
    const over = { "observer/events/day-002.jsonl": (t: string) => t.replace(/"tokens": \d+/, '"tokens": 8001') };
    expect((await item(over, "prompt")).status).toBe("fail");
  });

  it("calls a larger wake unproved, not failed, when programs are on and the caps leave out the agent's own machine", async () => {
    const over = { "observer/events/day-002.jsonl": (t: string) => t.replace(/"tokens": \d+/, '"tokens": 8001') };
    const machines = (count: boolean) => ({ ...over, "observer/run_manifest.json": (t: string) => {
      const m = JSON.parse(t);
      return JSON.stringify({ ...m, switches: { ...m.switches, machines: true },
        rules: { ...m.rules, wake: { ...(m.rules.wake ?? {}), machines_count_manual: count } } });
    } });
    const free = await item(machines(false), "prompt");
    expect(free.status).toBe("unproved");
    expect(free.detail).toMatch(/leave out the agent's own machine/);
    expect((await item(machines(true), "prompt")).status).toBe("fail");
  });

  it("proves the caps on the wake without the agent's own machine when the export records it (E11)", async () => {
    // every wake records its size without the machine; one wake's whole size is over the caps
    const world = (bytes: number, tokens: number) => Object.fromEntries(events.map((f) => [f, (t: string) => t.replace(
      /"tokens_exact": (true|false)/g, `"tokens_exact": $1, "world_bytes": ${bytes}, "world_tokens": ${tokens}`)]));
    const machines = (t: string) => {
      const m = JSON.parse(t);
      return JSON.stringify({ ...m, switches: { ...m.switches, machines: true },
        rules: { ...m.rules, wake: { ...(m.rules.wake ?? {}), machines_count_manual: false } } });
    };
    const big = { "observer/events/day-002.jsonl": (t: string) => t.replace(/"tokens": \d+/, '"tokens": 9000') };
    const sized = world(1000, 400), day2 = sized["observer/events/day-002.jsonl"]!;
    const within = { ...sized, "observer/run_manifest.json": machines,
      "observer/events/day-002.jsonl": (t: string) => big["observer/events/day-002.jsonl"](day2(t)) };
    const ok = await item(within, "prompt");
    expect(ok.status).toBe("ok");
    expect(ok.detail).toMatch(/^largest wake 1000 of \d+ bytes and 400 of \d+ tokens \(with the agent's own machine: \d+ bytes and 9000 tokens/);
    const over = await item({ ...world(1000, 8001), "observer/run_manifest.json": machines }, "prompt");
    expect(over.status).toBe("fail");
  });

  it("fails compensating errors and a missing summary day", async () => {
    const shifted = { "observer/aggregates/daily_summary.json": (t: string) => {
      const s = JSON.parse(t);
      s.days[1].components.coin += 10;
      s.days[1].components.debt += 10;
      return JSON.stringify(s);
    } };
    expect((await item(shifted, "reconcile")).status).toBe("fail");
    const checksum = { "observer/aggregates/daily_summary.json": (t: string) => {
      const s = JSON.parse(t);
      s.days[1].ledger_checksum.S00 = { coin: 999 };
      return JSON.stringify(s);
    } };
    expect((await item(checksum, "reconcile")).status).toBe("fail");
    const short = { "observer/aggregates/daily_summary.json": (t: string) => {
      const s = JSON.parse(t);
      s.days = s.days.slice(0, 1);
      return JSON.stringify(s);
    } };
    expect((await item(short, "reconcile")).status).toBe("fail");
  });

  it("refuses prototype names as event types", () => {
    const e = { day: 1, phase: "close", type: "toString", seat: null, provenance: "engine", data: {}, seq: 1, try: 1,
      phase_order: 6 };
    expect(validate(e).length).toBeGreaterThan(0);
  });
});

describe("buildFusedFilmicLutOutputFragmentShader (fused LUT + OutputPass guard)", () => {
  it("preserves tone-mapping and colorspace includes on both bypass and graded exits", () => {
    const baseFrag = createFilmicLutShaderConfig(1280, 720).fragmentShader;
    const fused = buildFusedFilmicLutOutputFragmentShader(baseFrag);
    expect(fused.match(/#include <tonemapping_fragment>/g)?.length).toBe(2);
    expect(fused.match(/#include <colorspace_fragment>/g)?.length).toBe(2);
  });

  it("throws cleanly when an upstream LUT shader exit marker is missing", () => {
    expect(() =>
      buildFusedFilmicLutOutputFragmentShader("void main() { gl_FragColor = vec4(outCol, base.a); }"),
    ).toThrow(/missing bypass marker/);
    expect(() =>
      buildFusedFilmicLutOutputFragmentShader("void main() { gl_FragColor = base; return; }"),
    ).toThrow(/missing final output marker/);
  });
});
