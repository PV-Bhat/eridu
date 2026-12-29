import { describe, expect, it } from "vitest";
import harnessSrc from "./memory-leak-harness.ts?raw";
import {
  DEFAULT_COASTAL_SCALE_SEQUENCE,
  ListenerAuditRegistry,
  SOAK_PLATFORM_ROOMS,
  createSimulatedObservatorySoakDriver,
  publishSoakAuditToGlobal,
  runMemorySoakAudit,
  sampleWebGLAndListeners,
} from "./memory-leak-harness";

describe("Sprint 7 Memory Soak-Test & Disposal Auditor — Clean 50-Cycle Soak", () => {
  it("passes 50 run switches, 50 five-room switches, and N=1->N=100 coastal rebuilds with zero leaks", async () => {
    let clock = 10_000;
    const { driver, getVisitedRooms, getVisitedCoastalNs } = createSimulatedObservatorySoakDriver();

    const scorecard = await runMemorySoakAudit(driver, {
      runSwitchCycles: 50,
      roomSwitchCycles: 50,
      coastalScaleSequence: DEFAULT_COASTAL_SCALE_SEQUENCE,
      now: () => {
        clock += 0.5;
        return clock;
      },
    });

    expect(scorecard.version).toBe(1);
    expect(scorecard.overallPass).toBe(true);
    expect(scorecard.canvasPersistent).toBe(true);
    expect(scorecard.failedScenarios).toEqual([]);
    expect(scorecard.leakedResourcesSummary).toEqual([]);
    expect(scorecard.totalCycles).toBe(50 + 50 + DEFAULT_COASTAL_SCALE_SEQUENCE.length);

    // Scenario 1: 50 simulated run switches
    const runs = scorecard.scenarios.runSwitches;
    expect(runs.passed).toBe(true);
    expect(runs.cycles).toBe(50);
    expect(runs.delta).toEqual({
      geometries: 0,
      textures: 0,
      programs: 0,
      listeners: 0,
      abortControllers: 0,
    });
    expect(runs.slopePerCycle).toEqual({
      geometries: 0,
      textures: 0,
      programs: 0,
      listeners: 0,
      abortControllers: 0,
    });

    // Scenario 2: 50 room switches cycling Home -> Watch -> Explore -> Research -> Studio
    const rooms = scorecard.scenarios.roomSwitches;
    expect(rooms.passed).toBe(true);
    expect(rooms.cycles).toBe(50);
    expect(rooms.delta).toEqual({
      geometries: 0,
      textures: 0,
      programs: 0,
      listeners: 0,
      abortControllers: 0,
    });
    const visitedRooms = getVisitedRooms();
    for (const room of SOAK_PLATFORM_ROOMS) {
      expect(visitedRooms).toContain(room);
    }
    expect(visitedRooms.slice(0, 5)).toEqual(["home", "watch", "explore", "research", "studio"]);

    // Scenario 3: N=1 -> N=100 -> N=1 coastal rebuild sweep
    const coast = scorecard.scenarios.coastalRebuilds;
    expect(coast.passed).toBe(true);
    expect(coast.cycles).toBe(DEFAULT_COASTAL_SCALE_SEQUENCE.length);
    // Peak geometry count rose during N=100 (10 piers) then fully disposed back to N=1 baseline (1 pier)
    expect(coast.peak.geometries).toBeGreaterThan(coast.baseline.geometries);
    expect(coast.final.geometries).toBe(coast.baseline.geometries);
    expect(coast.delta).toEqual({
      geometries: 0,
      textures: 0,
      programs: 0,
      listeners: 0,
      abortControllers: 0,
    });
    const visitedNs = getVisitedCoastalNs();
    expect(visitedNs).toContain(1);
    expect(visitedNs).toContain(20);
    expect(visitedNs).toContain(100);
  });
});

describe("Sprint 7 Memory Soak-Test — Leak & Canvas-Unmount Detection Sensitivity", () => {
  it("catches WebGL geometry leaks across run switches", async () => {
    const { driver } = createSimulatedObservatorySoakDriver({ leakGeometryPerRunSwitch: 1 });
    const scorecard = await runMemorySoakAudit(driver, { runSwitchCycles: 20, roomSwitchCycles: 10 });

    expect(scorecard.overallPass).toBe(false);
    expect(scorecard.failedScenarios).toContain("run_switches");
    expect(scorecard.scenarios.runSwitches.passed).toBe(false);
    expect(scorecard.scenarios.runSwitches.delta.geometries).toBe(20);
    expect(scorecard.scenarios.runSwitches.slopePerCycle.geometries).toBeCloseTo(1, 2);
    expect(scorecard.scenarios.roomSwitches.passed).toBe(true);
    expect(scorecard.scenarios.coastalRebuilds.passed).toBe(true);
  });

  it("catches WebGL texture leaks across N=1->N=100 coastal rebuilds", async () => {
    const { driver } = createSimulatedObservatorySoakDriver({ leakTexturePerCoastalRebuild: 2 });
    const scorecard = await runMemorySoakAudit(driver, { runSwitchCycles: 10, roomSwitchCycles: 10 });

    expect(scorecard.overallPass).toBe(false);
    expect(scorecard.failedScenarios).toContain("coastal_rebuilds");
    expect(scorecard.scenarios.coastalRebuilds.passed).toBe(false);
    expect(scorecard.scenarios.coastalRebuilds.delta.textures).toBe(
      DEFAULT_COASTAL_SCALE_SEQUENCE.length * 2,
    );
    expect(scorecard.scenarios.coastalRebuilds.slopePerCycle.textures).toBeCloseTo(2, 2);
  });

  it("catches shader program leaks, DOM listener leaks, and illegal canvas unmounts across room switches", async () => {
    const { driver } = createSimulatedObservatorySoakDriver({
      leakProgramPerRoomSwitch: 1,
      leakListenerPerRoomSwitch: 1,
      unmountCanvasOnRoomSwitch: true,
    });
    const scorecard = await runMemorySoakAudit(driver, { runSwitchCycles: 10, roomSwitchCycles: 15 });

    expect(scorecard.overallPass).toBe(false);
    expect(scorecard.canvasPersistent).toBe(false);
    expect(scorecard.failedScenarios).toContain("room_switches");
    const roomRes = scorecard.scenarios.roomSwitches;
    expect(roomRes.passed).toBe(false);
    expect(roomRes.canvasPersistent).toBe(false);
    expect(roomRes.delta.programs).toBe(15);
    expect(roomRes.delta.listeners).toBe(15);
    expect(roomRes.leakedListeners.some((e) => e.tag === "window:keydown" && e.count >= 15)).toBe(true);
    expect(roomRes.failures.some((f) => f.includes("canvas"))).toBe(true);
  });

  it("catches unaborted AbortController leaks across run switches with per-tag breakdown", async () => {
    const { driver } = createSimulatedObservatorySoakDriver({ leakAbortControllerPerRunSwitch: 1 });
    const scorecard = await runMemorySoakAudit(driver, { runSwitchCycles: 12, roomSwitchCycles: 10 });

    expect(scorecard.overallPass).toBe(false);
    expect(scorecard.failedScenarios).toContain("run_switches");
    const runRes = scorecard.scenarios.runSwitches;
    expect(runRes.passed).toBe(false);
    expect(runRes.delta.abortControllers).toBe(12);
    expect(runRes.leakedAbortControllers.length).toBeGreaterThan(0);
    expect(runRes.leakedAbortControllers.reduce((sum, e) => sum + e.count, 0)).toBeGreaterThanOrEqual(12);
  });
});

describe("Sprint 7 ListenerAuditRegistry, __ERIDU_PERF__.soakAudit Export & Dawn Hygiene", () => {
  it("tracks add/remove pairs, { signal } auto-cleanup, and renderer.info sampling accurately", () => {
    const registry = new ListenerAuditRegistry();
    const rawTarget = {
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    const wrapped = registry.wrapEventTarget(rawTarget, "canvas");

    const onWheel = () => {};
    wrapped.addEventListener("wheel", onWheel, { capture: true });
    // Duplicate identical registration must not double-count
    wrapped.addEventListener("wheel", onWheel, { capture: true });
    expect(registry.activeListenerCount).toBe(1);

    const ctrl = registry.createAbortController("episode-player");
    wrapped.addEventListener("keydown", () => {}, { signal: ctrl.signal });
    expect(registry.activeListenerCount).toBe(2);
    expect(registry.activeAbortControllerCount).toBe(1);

    // Aborting controller clears both the controller AND its signal-bound listener
    ctrl.abort();
    expect(registry.activeAbortControllerCount).toBe(0);
    expect(registry.activeListenerCount).toBe(1);

    wrapped.removeEventListener("wheel", onWheel, { capture: true });
    expect(registry.activeListenerCount).toBe(0);

    const sample = sampleWebGLAndListeners(
      {
        memory: { geometries: 84, textures: 42 },
        programs: { length: 24 },
      },
      registry,
    );
    expect(sample.geometries).toBe(84);
    expect(sample.textures).toBe(42);
    expect(sample.programs).toBe(24);
    expect(sample.listeners).toBe(0);
    expect(sample.abortControllers).toBe(0);
  });

  it("publishes JSON-serializable scorecard to window.__ERIDU_PERF__.soakAudit without clobbering sibling perf keys", async () => {
    const { driver } = createSimulatedObservatorySoakDriver();
    const scorecard = await runMemorySoakAudit(driver, { runSwitchCycles: 10, roomSwitchCycles: 10 });

    const mockHost: Record<string, unknown> = {
      __ERIDU_PERF__: {
        boot: { shellPaintMs: 12.5 },
        gpuBudget: { version: 1 },
      },
    };
    publishSoakAuditToGlobal(scorecard, mockHost);

    const perf = mockHost.__ERIDU_PERF__ as Record<string, unknown>;
    expect(perf.boot).toEqual({ shellPaintMs: 12.5 });
    expect(perf.gpuBudget).toEqual({ version: 1 });
    expect(perf.soakAudit).toEqual(scorecard);
    expect(JSON.parse(JSON.stringify(perf.soakAudit))).toEqual(scorecard);

    // Dawn / brand hygiene check on source module
    expect(harnessSrc.toLowerCase()).not.toContain("dusk");
    expect(harnessSrc).not.toContain("OpenERiDU");
    expect(harnessSrc).not.toContain("OpenEridu");
  });
});
