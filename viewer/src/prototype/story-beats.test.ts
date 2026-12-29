import { describe, expect, it } from "vitest";
import { deriveBeats, deriveMachineBeats, extractRunStoryBeats, summarizeSeek } from "./story-beats";
import type { AfterlifeSeries, AgentDistrictData, ResearchDayFrame } from "./types";

function makeAgent(index: number, overrides: Partial<AgentDistrictData> = {}): AgentDistrictData {
  const seat = `seat-${index}`;
  return {
    seat,
    displayName: `Agent${index}`,
    index,
    colorHex: 0xc8a24b,
    specialization: "Grain",
    rankTitle: "Steward",
    awake: false,
    effort: "med",
    computeSpentToday: 0,
    totalBuildings: 5,
    totalWorkers: 5,
    workers: 5,
    guildHallCount: 0,
    maxHouseLevel: 1,
    signals: [],
    policies: [],
    policyCount: 2,
    firingsToday: 0,
    refusalsToday: 0,
    loopPassesToday: 0,
    roles: {} as AgentDistrictData["roles"],
    stock: {},
    coin: 1000,
    wealth: 1000 + index * 100,
    ...overrides,
  } as AgentDistrictData;
}

function makeFrame(day: number, overrides: Partial<ResearchDayFrame> = {}, agentCount = 4): ResearchDayFrame {
  const agents = overrides.agents ?? Array.from({ length: agentCount }, (_, i) => makeAgent(i + 1));
  return {
    sourceId: "test-run",
    runName: "test-run",
    isSynthetic: false,
    day,
    totalDays: 100,
    score: 5000,
    agentCount: agents.length,
    awakeCount: agents.filter((a) => a.awake).length,
    asleepCount: agents.filter((a) => !a.awake).length,
    totalPolicies: 10,
    agents,
    carts: [],
    castle: {
      level: 1,
      monumentsBuilt: [],
      monumentsInProgress: [],
      openOrders: 0,
      openTraders: 0,
    },
    ...overrides,
  } as ResearchDayFrame;
}

describe("story-beats", () => {
  it("returns [] for null prev frame and identical frames", () => {
    const f = makeFrame(10);
    expect(deriveBeats(null, f)).toEqual([]);
    expect(deriveBeats(f, f)).toEqual([]);
  });

  it("returns [] on rewind (cur.day <= prev.day)", () => {
    const prev = makeFrame(12, { castle: { level: 1, monumentsBuilt: [], monumentsInProgress: [], openOrders: 0, openTraders: 0 } });
    const cur = makeFrame(11, { castle: { level: 3, monumentsBuilt: ["Ziggurat"], monumentsInProgress: [], openOrders: 0, openTraders: 0 } });
    expect(deriveBeats(prev, cur)).toEqual([]);
  });

  it("emits exactly one castle_up beat with real evidence when castle level increases", () => {
    const prev = makeFrame(10);
    const cur = makeFrame(11, {
      castle: { level: 2, monumentsBuilt: [], monumentsInProgress: [], openOrders: 0, openTraders: 0 },
    });
    const beats = deriveBeats(prev, cur);
    const castles = beats.filter((b) => b.kind === "castle_up");
    expect(castles).toHaveLength(1);
    expect(castles[0]!.salience).toBe(1.0);
    expect(castles[0]!.evidence).toBe("castle.level 1→2");
    expect(castles[0]!.title.length).toBeLessThanOrEqual(42);
    expect(castles[0]!.line.length).toBeLessThanOrEqual(90);
  });

  it("emits inference_shutoff on Day === totalDays using cur.agentCount and human copy", () => {
    const prev = makeFrame(99, { totalPolicies: 42 }, 20);
    const cur = makeFrame(100, { totalPolicies: 42 }, 20);
    const beats = deriveBeats(prev, cur);
    const shutoff = beats.find((b) => b.kind === "inference_shutoff");
    expect(shutoff).toBeDefined();
    expect(shutoff!.salience).toBe(1.0);
    expect(shutoff!.title.toLowerCase()).toContain("last thought");
    expect(shutoff!.line).toContain("20 minds go quiet");
    expect(shutoff!.line).not.toMatch(/0-LLM|afterlife|P0|IVA/i);
  });

  it("emits rank_change, first_guild, monument_done, wealth_cross, and board_post", () => {
    const a1Prev = makeAgent(1, { displayName: "Ninsun", wealth: 10000, guildHallCount: 0 });
    const a2Prev = makeAgent(2, { displayName: "Enlil", wealth: 9000, guildHallCount: 0 });
    const a1Cur = makeAgent(1, { displayName: "Ninsun", wealth: 10500, guildHallCount: 0 });
    const a2Cur = makeAgent(2, {
      displayName: "Enlil",
      wealth: 12000,
      guildHallCount: 1,
      boardPost: { seat: "seat-2", displayName: "Enlil", version: 1, day: 15, text: "Grain south.", readers: [], updatedToday: true },
    });
    const prev = makeFrame(14, { score: 9500, agents: [a1Prev, a2Prev] });
    const cur = makeFrame(15, {
      score: 11000,
      agents: [a1Cur, a2Cur],
      castle: { level: 1, monumentsBuilt: ["Great Terrace"], monumentsInProgress: [], openOrders: 0, openTraders: 0 },
    });

    const beats = deriveBeats(prev, cur);
    expect(beats.some((b) => b.kind === "monument_done")).toBe(true);
    expect(beats.some((b) => b.kind === "first_guild" && b.salience === 0.8)).toBe(true);
    expect(beats.some((b) => b.kind === "rank_change" && b.line.includes("Enlil"))).toBe(true);
    expect(beats.some((b) => b.kind === "wealth_cross")).toBe(true);
    expect(beats.some((b) => b.kind === "board_post" && b.line.includes("Grain south."))).toBe(true);
    for (const b of beats) {
      expect(b.evidence.length).toBeGreaterThan(0);
    }
  });

  it("is strictly deterministic (byte-identical output)", () => {
    const prev = makeFrame(20, { score: 24000 });
    const cur = makeFrame(21, {
      score: 26000,
      totalPolicies: 20,
      castle: { level: 2, monumentsBuilt: [], monumentsInProgress: ["Canal Lock"], openOrders: 0, openTraders: 0 },
    });
    expect(JSON.stringify(deriveBeats(prev, cur))).toBe(JSON.stringify(deriveBeats(prev, cur)));
  });

  it("derives N=20 frames in under 2ms", () => {
    const prev = makeFrame(50, { score: 45000 }, 20);
    const curAgents = Array.from({ length: 20 }, (_, i) => makeAgent(i + 1, { wealth: 2000 + (20 - i) * 150, maxHouseLevel: i === 3 ? 2 : 1 }));
    const cur = makeFrame(51, { score: 52000, totalPolicies: 22, agents: curAgents });
    const t0 = performance.now();
    const beats = deriveBeats(prev, cur);
    const elapsed = performance.now() - t0;
    expect(beats.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(2);
  });

  it("applies rank_change hysteresis (requires day >= 3 and >= 1% wealth margin)", () => {
    const a1Prev = makeAgent(1, { displayName: "Ninsun", wealth: 10000 });
    const a2Prev = makeAgent(2, { displayName: "Enlil", wealth: 9950 });
    const a1Cur = makeAgent(1, { displayName: "Ninsun", wealth: 10000 });
    const a2CurTiny = makeAgent(2, { displayName: "Enlil", wealth: 10050 }); // +0.5% -> suppressed
    const a2CurBig = makeAgent(2, { displayName: "Enlil", wealth: 10150 });  // +1.5% -> fires

    // Day 2 suppressed
    expect(deriveBeats(makeFrame(1, { agents: [a1Prev, a2Prev] }), makeFrame(2, { agents: [a1Cur, a2CurBig] }))
      .some((b) => b.kind === "rank_change")).toBe(false);
    // Day 10 with < 1% margin suppressed
    expect(deriveBeats(makeFrame(9, { agents: [a1Prev, a2Prev] }), makeFrame(10, { agents: [a1Cur, a2CurTiny] }))
      .some((b) => b.kind === "rank_change")).toBe(false);
    // Day 10 with >= 1% margin fires
    expect(deriveBeats(makeFrame(9, { agents: [a1Prev, a2Prev] }), makeFrame(10, { agents: [a1Cur, a2CurBig] }))
      .some((b) => b.kind === "rank_change" && b.line.includes("Enlil"))).toBe(true);
  });

  it("summarizes forward multi-day seeks as seek_summary and returns null on rewind or 1-day step", () => {
    const f1 = makeFrame(10, { score: 1000 });
    const f2 = makeFrame(11, { score: 1200 });
    const f3 = makeFrame(24, {
      score: 9000,
      totalPolicies: 22,
      castle: { level: 3, monumentsBuilt: [], monumentsInProgress: [], openOrders: 0, openTraders: 0 },
    });
    expect(summarizeSeek(f1, f2)).toBeNull();
    expect(summarizeSeek(f3, f1)).toBeNull(); // rewind -> null (Law 2)

    const summary = summarizeSeek(f1, f3);
    expect(summary).not.toBeNull();
    expect(summary!.kind).toBe("seek_summary");
    expect(summary!.salience).toBe(0.2);
    expect(summary!.title).toContain("14 days later");
    expect(summary!.line).toContain("castle rose to Level 3");

    const quiet = summarizeSeek(f1, makeFrame(20, { score: 2500 }));
    expect(quiet).not.toBeNull();
    expect(quiet!.line).toContain("10 days later — output");

    // Bare Agent-17 displayName resolves to house nickname + seat ID ("Ruby (Agent-17)")
    const prevLead = makeAgent(1, { index: 0, seat: "S00", displayName: "Agent-1", wealth: 12000 });
    const newLead = makeAgent(17, { index: 16, seat: "S16", displayName: "Agent-17", wealth: 24000 });
    const leadSwap = summarizeSeek(
      makeFrame(10, { agents: [prevLead, makeAgent(17, { index: 16, seat: "S16", displayName: "Agent-17", wealth: 4000 })] }),
      makeFrame(60, { agents: [prevLead, newLead] }),
    );
    expect(leadSwap).not.toBeNull();
    expect(leadSwap!.line).toContain("Ruby (Agent-17) took the lead");
  });

  it("derives machine multiples and stalls from AfterlifeSeries", () => {
    const series: AfterlifeSeries = {
      runName: "test-run",
      targetDay: 400,
      lastDay: 180,
      d100Score: 1000,
      lastScore: 3200,
      regime: "stalled",
      stallVerified: true,
      points: [
        { day: 100, score: 1000, dailyGain: 10 },
        { day: 120, score: 2100, dailyGain: 40 },
        { day: 180, score: 3200, dailyGain: 0 },
      ],
    } as AfterlifeSeries;

    const multBeats = deriveMachineBeats(series, 100, 120);
    expect(multBeats.some((b) => b.kind === "machine_multiple" && b.title.includes("×2"))).toBe(true);
    const stallBeats = deriveMachineBeats(series, 150, 180);
    expect(stallBeats.some((b) => b.kind === "machine_stall")).toBe(true);
  });

  it("extractRunStoryBeats extracts deduplicated chronological Act I + Act II beats with trailing cart & guild tracking", () => {
    const carts = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `c-${i}`,
        fromSeat: "seat-1",
        toSeat: "seat-2",
        toKind: "agent" as const,
        good: "grain",
        qty: 5,
        by: "policy" as const,
        label: "grain",
      }));

    const f1 = makeFrame(1, { score: 1000, carts: carts(2) });
    const f2 = makeFrame(2, { score: 1500, carts: carts(2) });
    const f3 = makeFrame(3, {
      score: 12000,
      carts: carts(8), // >= 6 and >= 1.6 * 2.0 trailing mean -> trade_boom
      agents: [
        makeAgent(1, { wealth: 5000, guildHallCount: 1 }),
        makeAgent(2, { wealth: 1200, guildHallCount: 0 }),
      ],
    });
    const f4 = makeFrame(4, {
      score: 14000,
      carts: carts(3),
      agents: [
        makeAgent(1, { wealth: 5200, guildHallCount: 1 }),
        makeAgent(2, { wealth: 1300, guildHallCount: 1 }), // second guild in city -> salience 0.48
      ],
      castle: { level: 2, monumentsBuilt: [], monumentsInProgress: [], openOrders: 0, openTraders: 0 },
    });
    const f100 = makeFrame(100, {
      totalDays: 100,
      score: 25000,
      carts: carts(3),
      agents: [
        makeAgent(1, { wealth: 5200, guildHallCount: 1 }),
        makeAgent(2, { wealth: 1300, guildHallCount: 1 }),
      ],
      castle: { level: 2, monumentsBuilt: [], monumentsInProgress: [], openOrders: 0, openTraders: 0 },
    });

    const afterlife: AfterlifeSeries = {
      runName: "test-run",
      targetDay: 400,
      lastDay: 200,
      d100Score: 25000,
      lastScore: 80000,
      regime: "stalled",
      stallVerified: true,
      points: [
        { day: 100, score: 25000, dailyGain: 100 },
        { day: 150, score: 55000, dailyGain: 200 }, // x2
        { day: 200, score: 80000, dailyGain: 0 }, // x3 + stall
      ],
    } as AfterlifeSeries;

    // Pass unsorted frames to verify sorting + dedupe
    const beats = extractRunStoryBeats([f100, f3, f1, f4, f2, f3], afterlife);
    expect(beats.length).toBeGreaterThanOrEqual(6);

    // Strictly chronological
    for (let i = 1; i < beats.length; i++) {
      expect(beats[i]!.day).toBeGreaterThanOrEqual(beats[i - 1]!.day);
    }
    // No duplicate IDs
    expect(new Set(beats.map((b) => b.id)).size).toBe(beats.length);

    expect(beats.some((b) => b.kind === "trade_boom" && b.day === 3)).toBe(true);
    const guilds = beats.filter((b) => b.kind === "first_guild");
    expect(guilds).toHaveLength(2);
    expect(guilds.find((g) => g.day === 3)?.salience).toBe(0.8);
    expect(guilds.find((g) => g.day === 4)?.salience).toBe(0.48);
    expect(beats.some((b) => b.kind === "castle_up" && b.day === 4)).toBe(true);
    expect(beats.some((b) => b.kind === "inference_shutoff" && b.day === 100)).toBe(true);
    expect(beats.some((b) => b.kind === "machine_multiple" && b.day === 150)).toBe(true);
    expect(beats.some((b) => b.kind === "machine_stall" && b.day === 200)).toBe(true);
  });
});
