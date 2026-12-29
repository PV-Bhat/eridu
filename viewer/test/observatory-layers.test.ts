import { describe, expect, it } from "vitest";
import { getAgentColorIdentity } from "../src/prototype/agent-palette";
import {
  AGENT_BASE_HEIGHT,
  agentScoreAdded,
  CASTLE_BASE_HEIGHT,
  CASTLE_MIN_LEAD,
  createScoreColumns,
  defaults,
  readLayers,
  scaled,
  showsColumns,
} from "../src/prototype/score-columns";
import { DEFAULT_OBSERVATORY_STATE as base, type ResearchDayFrame } from "../src/prototype/types";
import { hearthSeed } from "../src/prototype/living-city";
import { Matrix4, InstancedMesh } from "three";

describe("The score lens", () => {
  it("uses a zero baseline and an independent aggregate scale", () => {
    expect(scaled(5, 20, false)).toBe(0.25);
    expect(scaled(3, 15, true)).toBeCloseTo(0.5);
    expect(scaled(-2, 10, true)).toBe(0);
    expect(scaled(0, 0, false)).toBe(0);
    expect(agentScoreAdded(147, 147)).toBe(0);
    expect(agentScoreAdded(1147, 147)).toBe(1000);
    expect(agentScoreAdded(50, 147)).toBe(0);
  });

  it("accepts independent combinations and preserves an explicitly empty sheet", () => {
    const layers = readLayers(new URLSearchParams("layers=signals,trade,policies,citadel,unknown"));
    expect(layers).toMatchObject({ signals: true, trade: true, policies: true, citadel: true, columns: false });
    expect(showsColumns({ ...base, view: "custom", layers })).toBe(false);
    expect(showsColumns({ ...base, view: "score", layers })).toBe(true);
    expect(Object.values(readLayers(new URLSearchParams("layers="))).some(Boolean)).toBe(false);
    expect(readLayers(new URLSearchParams())).toEqual(defaults);
    expect(defaults.citadel).toBe(true);
  });

  it("starts at building level, rises strictly proportionally per agent, never shrinks when peers grow, and keeps Citadel tallest", () => {
    const bars = createScoreColumns();
    const sites = new Map(["a", "b", "castle"].map((id, i) => [id, { x: 10 * i, z: 17, width: 5 }]));
    const state = { ...base, view: "score" as const, layers: { ...defaults, citadel: true, logarithmic: false } };

    // Day 1: zero score added -> bars start at building level, Castle still strictly taller
    const day1 = {
      sourceId: "run-1",
      startWealth: 294, // 2 * 147
      agents: [
        { seat: "a", wealth: 147, colorHex: 1, index: 0 },
        { seat: "b", wealth: 147, colorHex: 2, index: 1 },
      ],
      agentCount: 2,
      score: 0,
    } as ResearchDayFrame;
    bars.update(day1, state, sites, { runScaleScore: 100_000 });
    expect(bars.markers.size).toBe(3);
    expect(bars.markers.get("a")!.height).toBeCloseTo(AGENT_BASE_HEIGHT, 4);
    expect(bars.markers.get("b")!.height).toBeCloseTo(AGENT_BASE_HEIGHT, 4);
    expect(bars.markers.get("castle")!.height).toBeGreaterThanOrEqual(
      Math.max(CASTLE_BASE_HEIGHT, AGENT_BASE_HEIGHT + CASTLE_MIN_LEAD) - 1e-4,
    );

    // Day 50: Agent A adds 20,000, Agent B adds 5,000 (4:1 ratio above building base!)
    const day50 = {
      sourceId: "run-1",
      startWealth: 294,
      agents: [
        { seat: "a", wealth: 20_147, colorHex: 1, index: 0 },
        { seat: "b", wealth: 5_147, colorHex: 2, index: 1 },
      ],
      agentCount: 2,
      score: 25_000,
    } as ResearchDayFrame;
    bars.update(day50, state, sites, { runScaleScore: 100_000 });
    bars.animate(0.5); // settle
    const riseA50 = bars.markers.get("a")!.height - AGENT_BASE_HEIGHT;
    const riseB50 = bars.markers.get("b")!.height - AGENT_BASE_HEIGHT;
    expect(riseA50).toBeGreaterThan(0);
    expect(riseA50 / riseB50).toBeCloseTo(4.0, 4);
    expect(bars.markers.get("a")!.value).toBe(20_000);
    expect(bars.markers.get("b")!.value).toBe(5_000);
    expect(bars.markers.get("castle")!.value).toBe(25_000);
    expect(bars.markers.get("castle")!.height).toBeGreaterThan(bars.markers.get("a")!.height);

    // Day 80: Agent A shoots up to 80,000 while Agent B stays at 5,000 -> Agent B MUST NOT shrink!
    const day80 = {
      sourceId: "run-1",
      startWealth: 294,
      agents: [
        { seat: "b", wealth: 5_147, colorHex: 2, index: 1 },
        { seat: "a", wealth: 80_147, colorHex: 1, index: 0 },
      ],
      agentCount: 2,
      score: 85_000,
    } as ResearchDayFrame;
    const bHeightBefore = bars.markers.get("b")!.height;
    const aHeightBefore = bars.markers.get("a")!.height;
    bars.update(day80, state, sites, { runScaleScore: 100_000 });
    expect(bars.markers.get("a")!.height).toBeCloseTo(aHeightBefore, 4);
    expect(bars.animate(0.05)).toBe(true);
    expect(bars.markers.get("a")!.height).toBeGreaterThan(aHeightBefore);
    bars.animate(0.5);
    expect(bars.markers.get("b")!.height).toBeCloseTo(bHeightBefore, 4); // NEVER shrinks when peer grows!
    expect(bars.markers.get("a")!.height - AGENT_BASE_HEIGHT).toBeCloseTo(riseA50 * 4, 3);
    expect(bars.markers.get("castle")!.height).toBeGreaterThan(bars.markers.get("a")!.height);

    // Act II records the city total only. So the agent bars go, rather than scale by a guess, and the total grows.
    const aDay80 = bars.markers.get("a")!.height;
    const cDay80 = bars.markers.get("castle")!.height;
    bars.update(day80, state, sites, { runScaleScore: 100_000, machineScoreMultiplier: 3.0 });
    bars.animate(0.5);
    expect([...bars.markers.keys()]).toEqual(["castle"]);
    expect(bars.markers.get("castle")!.height).toBeGreaterThan(cDay80);
    expect(bars.markers.get("castle")!.value).toBe(255_000);
    // A recorded day wins over the multiplier, also on Day 101, when the multiplier still reads 1.
    bars.update(day80, state, sites, { runScaleScore: 100_000, act2CityTotalOnly: true, recordedCityTotal: 86_000 });
    expect([...bars.markers.keys()]).toEqual(["castle"]);
    expect(bars.markers.get("castle")!.value).toBe(86_000);

    // Back in Act I every agent bar returns at its own height.
    bars.update(day80, state, sites, { runScaleScore: 100_000 });
    bars.animate(0.5);
    expect(bars.markers.size).toBe(3);
    expect(bars.markers.get("a")!.height).toBeCloseTo(aDay80, 4);

    for (const a of day80.agents) {
      expect(bars.markers.get(a.seat)!.hex).toBe(parseInt(getAgentColorIdentity(a.seat, a.index).baseHex.slice(1), 16));
    }

    const shaft = bars.group.children[0] as InstancedMesh;
    const m = new Matrix4();
    shaft.getMatrixAt(0, m);
    expect(m.elements[12]).toBe(10); // seat "b" kept its site x=10 after reverse

    bars.update(day80, { ...state, view: "city" }, sites);
    expect(shaft.count).toBe(0);
    bars.dispose();
  });
});

it("keeps chimney phases tied to sites through insertions and small alignment corrections", () => {
  const hearths = [[32, 55], [-30, 8], [9, -42]] as const;
  const phases = hearths.map(([x, z]) => hearthSeed(x, z));
  expect(new Set(phases).size).toBe(3);
  expect(hearthSeed(-30.001, 8)).toBe(phases[1]);
});
