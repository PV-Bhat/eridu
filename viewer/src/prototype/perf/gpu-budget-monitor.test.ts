import { describe, expect, it } from "vitest";
import monitorSrc from "./gpu-budget-monitor.ts?raw";
import {
  DEFAULT_GPU_BUDGET_THRESHOLDS,
  GpuBudgetMonitor,
  createGpuBudgetMonitor,
  type RendererInfoLike,
} from "./gpu-budget-monitor";

const DAWN_PRESETS = [
  "dawn_rise",
  "mediterranean_noon",
  "golden_harbor",
  "nordic_crisp",
  "synthwave_dawn",
] as const;

describe("Sprint 7 GPU Budget Monitor — 120-Frame Bursts, P95/P99 Spikes & Ring Wraparound", () => {
  it("computes exact median, P95, P99, max, FPS, and spike counts across a 120-frame burst", () => {
    let now = 1000;
    const monitor = createGpuBudgetMonitor({ capacity: 120, now: () => now });

    // 120-frame burst: 112 smooth frames (16.0ms), 5 warm frames (22.0ms),
    // 2 consecutive slow frames (38.0ms, 41.0ms), and 1 heavy spike (58.0ms).
    const frames: number[] = [
      ...Array.from({ length: 112 }, () => 16.0),
      22.0,
      22.0,
      22.0,
      22.0,
      22.0,
      38.0,
      41.0,
      58.0,
    ];
    expect(frames.length).toBe(120);

    for (let i = 0; i < frames.length; i++) {
      now += frames[i]!;
      monitor.recordFrame(frames[i]!, 140 + (i % 10), 420_000 + i * 100, 24, 310, 64);
    }

    const snap = monitor.snapshot();
    expect(snap.version).toBe(1);
    expect(snap.frameTime.sampleCount).toBe(120);
    expect(snap.frameTime.totalFrames).toBe(120);
    expect(snap.frameTime.medianMs).toBeCloseTo(16.0, 2);
    expect(snap.frameTime.fpsMedian).toBeCloseTo(62.5, 2);
    // Nearest-rank P95 of 120 items -> index ceil(114)-1 = 113 (22.0ms)
    expect(snap.frameTime.p95Ms).toBeCloseTo(22.0, 2);
    // Nearest-rank P99 of 120 items -> index ceil(118.8)-1 = 118 (41.0ms)
    expect(snap.frameTime.p99Ms).toBeCloseTo(41.0, 2);
    expect(snap.frameTime.maxMs).toBeCloseTo(58.0, 2);
    expect(snap.frameTime.peakEverMs).toBeCloseTo(58.0, 2);

    // Threshold counters (>18.18ms: 8 frames, >34ms: 3 consecutive frames, >50ms: 1 frame)
    expect(snap.frameTime.framesOver18ms).toBe(8);
    expect(snap.frameTime.framesOver34ms).toBe(3);
    expect(snap.frameTime.framesOver50ms).toBe(1);
    expect(snap.frameTime.maxConsecutiveSlowFrames).toBe(3);

    // WebGL resource tracking
    expect(snap.current.programs).toBe(24);
    expect(snap.current.geometries).toBe(310);
    expect(snap.current.textures).toBe(64);
    expect(snap.peaks.drawCalls).toBe(149);
    expect(snap.windowAvg.drawCalls).toBeCloseTo(144.5, 1);
    expect(snap.status.devFpsOk).toBe(true);
    expect(snap.status.integratedFpsOk).toBe(true);
    expect(snap.status.drawCallsOk).toBe(true);
    expect(snap.status.trianglesOk).toBe(true);
    expect(snap.status.overallPass).toBe(true);
  });

  it("evicts stale spikes cleanly on ring wraparound while retaining peakEverMs and resource peaks", () => {
    const monitor = new GpuBudgetMonitor({ capacity: 32 });

    // Early boot spike followed by 64 clean 16.5ms frames (2 full wraps of 32-frame ring)
    monitor.recordFrame(74.5, 280, 900_000, 26, 400, 80);
    for (let i = 0; i < 64; i++) {
      monitor.recordFrame(16.5, 120, 350_000, 26, 400, 80);
    }

    const snap = monitor.snapshot();
    expect(snap.frameTime.sampleCount).toBe(32);
    expect(snap.frameTime.totalFrames).toBe(65);
    // Rolling window contains only clean 16.5ms frames
    expect(snap.frameTime.medianMs).toBeCloseTo(16.5, 2);
    expect(snap.frameTime.p95Ms).toBeCloseTo(16.5, 2);
    expect(snap.frameTime.p99Ms).toBeCloseTo(16.5, 2);
    expect(snap.frameTime.maxMs).toBeCloseTo(16.5, 2);
    // Historical session peaks remain recorded
    expect(snap.frameTime.peakEverMs).toBeCloseTo(74.5, 2);
    expect(snap.peaks.drawCalls).toBe(280);
    expect(snap.peaks.triangles).toBe(900_000);
    expect(snap.windowAvg.drawCalls).toBe(120);
  });
});

describe("Sprint 7 Shader-Program Delta Leak Detector Across Dawn Preset Switches", () => {
  it("passes Fable §7 20x rapid preset-switch gate when deltaPrograms === 0 and max frame <= 50ms", () => {
    let now = 5000;
    const monitor = createGpuBudgetMonitor({ capacity: 120, switchHistoryCapacity: 32, now: () => now });
    const basePrograms = 24;

    monitor.recordFrame(16.2, 130, 410_000, basePrograms, 280, 58);
    monitor.markSteadyStateBaseline();

    for (let i = 0; i < 20; i++) {
      const fromPreset = DAWN_PRESETS[i % DAWN_PRESETS.length]!;
      const toPreset = DAWN_PRESETS[(i + 1) % DAWN_PRESETS.length]!;
      monitor.beginPresetSwitch(fromPreset, toPreset, basePrograms, now);
      // 3 interactive frames during preset tween (all <= 26ms, zero new shader programs)
      for (let f = 0; f < 3; f++) {
        const dt = f === 0 ? 22.4 : 16.6;
        now += dt;
        monitor.recordFrame(dt, 132, 415_000, basePrograms, 280, 58);
      }
      const delta = monitor.endPresetSwitch(basePrograms, now);
      expect(delta).toBe(0);
    }

    const snap = monitor.snapshot();
    expect(monitor.isPresetSwitchClean()).toBe(true);
    expect(snap.presetSwitches.switchCount).toBe(20);
    expect(snap.presetSwitches.leakCount).toBe(0);
    expect(snap.presetSwitches.totalProgramDelta).toBe(0);
    expect(snap.presetSwitches.maxProgramDelta).toBe(0);
    expect(snap.presetSwitches.frameSpikeCount).toBe(0);
    expect(snap.presetSwitches.maxSwitchFrameMs).toBeCloseTo(22.4, 2);
    expect(snap.presetSwitches.pass).toBe(true);
    expect(snap.presetSwitches.recent.length).toBe(20);
    expect(snap.baselineDrift).toEqual({
      marked: true,
      deltaPrograms: 0,
      deltaGeometries: 0,
      deltaTextures: 0,
    });
    expect(snap.status.presetSwitchZeroLeak).toBe(true);
    expect(snap.status.presetSwitchFrameBudgetOk).toBe(true);
    expect(snap.status.overallPass).toBe(true);
  });

  it("flags shader-program leaks (deltaPrograms > 0) and >50ms frame spikes during preset switches", () => {
    let now = 8000;
    const monitor = createGpuBudgetMonitor({ now: () => now });

    monitor.recordFrame(16.0, 125, 400_000, 24, 300, 60);
    monitor.markSteadyStateBaseline();

    // Switch 1: clean
    monitor.beginPresetSwitch("golden_harbor", "dawn_rise", 24, now);
    now += 17.5;
    monitor.recordFrame(17.5, 125, 400_000, 24, 300, 60);
    expect(monitor.endPresetSwitch(24, now)).toBe(0);

    // Switch 2: leaks 2 shader programs AND spikes to 64.2ms (e.g. uncached PMREM ShaderMaterial)
    monitor.beginPresetSwitch("dawn_rise", "synthwave_dawn", 24, now);
    now += 64.2;
    monitor.recordFrame(64.2, 130, 405_000, 26, 301, 61);
    now += 16.5;
    monitor.recordFrame(16.5, 130, 405_000, 26, 301, 61);
    expect(monitor.endPresetSwitch(26, now)).toBe(2);

    const snap = monitor.snapshot();
    expect(monitor.isPresetSwitchClean()).toBe(false);
    expect(snap.presetSwitches.switchCount).toBe(2);
    expect(snap.presetSwitches.leakCount).toBe(1);
    expect(snap.presetSwitches.totalProgramDelta).toBe(2);
    expect(snap.presetSwitches.maxProgramDelta).toBe(2);
    expect(snap.presetSwitches.frameSpikeCount).toBe(1);
    expect(snap.presetSwitches.maxSwitchFrameMs).toBeCloseTo(64.2, 2);
    expect(snap.presetSwitches.pass).toBe(false);
    expect(snap.presetSwitches.recent[1]).toMatchObject({
      fromPreset: "dawn_rise",
      toPreset: "synthwave_dawn",
      programsBefore: 24,
      programsAfter: 26,
      deltaPrograms: 2,
      maxFrameMs: 64.2,
      leaked: true,
      frameSpike: true,
    });
    expect(snap.baselineDrift).toEqual({
      marked: true,
      deltaPrograms: 2,
      deltaGeometries: 1,
      deltaTextures: 1,
    });
    expect(snap.status.presetSwitchZeroLeak).toBe(false);
    expect(snap.status.presetSwitchFrameBudgetOk).toBe(false);
    expect(snap.status.overallPass).toBe(false);
  });
});

describe("Sprint 7 GPU Budget Monitor — RendererInfo Ingestion, Global Export & Zero-Allocation Steady State", () => {
  it("ingests Three.js renderer.info, detects draw/triangle budget breaches, and merges cleanly into __ERIDU_PERF__", () => {
    const monitor = createGpuBudgetMonitor({
      thresholds: { maxDrawCalls: 250, maxTriangles: 1_000_000 },
    });

    const mockInfo: RendererInfoLike = {
      render: { calls: 312, triangles: 1_240_000 },
      memory: { geometries: 412, textures: 88 },
      programs: { length: 28 },
    };

    monitor.recordRendererFrame(19.4, mockInfo);

    const mockWindow: Record<string, unknown> = {
      __ERIDU_PERF__: {
        boot: { shellPaintMs: 14.2 },
        programAudit: { compiledCount: 28 },
      },
    };
    const published = monitor.publishToGlobal(mockWindow);
    const perfGlobal = mockWindow.__ERIDU_PERF__ as Record<string, unknown>;

    // Must preserve existing boot & programAudit entries untouched
    expect(perfGlobal.boot).toEqual({ shellPaintMs: 14.2 });
    expect(perfGlobal.programAudit).toEqual({ compiledCount: 28 });
    expect(perfGlobal.gpuBudget).toEqual(published);
    expect(typeof perfGlobal.getGpuBudgetSnapshot).toBe("function");

    // Draw & triangle budgets flagged accurately
    expect(published.current).toEqual({
      drawCalls: 312,
      triangles: 1_240_000,
      programs: 28,
      geometries: 412,
      textures: 88,
    });
    expect(published.status.drawCallsOk).toBe(false);
    expect(published.status.trianglesOk).toBe(false);
    expect(published.status.devFpsOk).toBe(false);
    expect(published.status.integratedFpsOk).toBe(true);
    expect(published.status.overallPass).toBe(false);

    // JSON round-trip clean for Edge CDP Runtime.evaluate returnByValue
    const roundTripped = JSON.parse(JSON.stringify(published));
    expect(roundTripped).toEqual(published);

    // Reset clears everything cleanly and live getter reflects updated state
    monitor.reset();
    const afterReset = (perfGlobal.getGpuBudgetSnapshot as () => ReturnType<GpuBudgetMonitor["snapshot"]>)();
    expect(afterReset.frameTime.totalFrames).toBe(0);
    expect(afterReset.frameTime.sampleCount).toBe(0);
    expect(afterReset.peaks.drawCalls).toBe(0);
    expect(afterReset.presetSwitches.switchCount).toBe(0);
    expect(DEFAULT_GPU_BUDGET_THRESHOLDS.maxPresetSwitchProgramDelta).toBe(0);
  });

  it("maintains zero steady-state allocations on hot paths and adheres to Dawn terminology", () => {
    const monitor = createGpuBudgetMonitor({ capacity: 120, switchHistoryCapacity: 16 });
    const mockInfo: RendererInfoLike = {
      render: { calls: 118, triangles: 380_000 },
      memory: { geometries: 290, textures: 54 },
      programs: { length: 22 },
    };

    // Steady-state hot loop: 1,000 frames + 40 preset switches + 200 in-place stat queries
    const firstStatsRef = monitor.computeWindowStatsInPlace();
    for (let i = 0; i < 1000; i++) {
      if (i % 25 === 0) {
        monitor.beginPresetSwitch("golden_harbor", "dawn_rise", 22, i * 16.6);
      }
      monitor.recordRendererFrame(16.2 + (i % 5) * 0.3, mockInfo);
      if (i % 25 === 2) {
        monitor.endPresetSwitch(22, i * 16.6);
      }
      if (i % 5 === 0) {
        // Must return the exact same reusable scratch stats reference every call (0 object allocs)
        expect(monitor.computeWindowStatsInPlace()).toBe(firstStatsRef);
      }
    }

    expect(firstStatsRef.medianMs).toBeGreaterThan(16);
    expect(firstStatsRef.medianMs).toBeLessThan(18);
    expect(monitor.isPresetSwitchClean()).toBe(true);

    // Static hot-path hygiene check: hot-path methods inside GpuBudgetMonitor never allocate via `new `, `.slice(`, `.map(`, or `.push(`.
    const classBody = monitorSrc.slice(monitorSrc.indexOf("export class GpuBudgetMonitor"));
    const recordFrameBody = classBody.slice(
      classBody.indexOf("\n  recordFrame("),
      classBody.indexOf("\n  markSteadyStateBaseline("),
    );
    expect(recordFrameBody.length).toBeGreaterThan(200);
    expect(recordFrameBody).not.toContain("new ");
    expect(recordFrameBody).not.toContain(".slice(");
    expect(recordFrameBody).not.toContain(".map(");
    expect(recordFrameBody).not.toContain(".push(");

    const switchBody = classBody.slice(
      classBody.indexOf("\n  beginPresetSwitch("),
      classBody.indexOf("\n  reset("),
    );
    expect(switchBody.length).toBeGreaterThan(200);
    expect(switchBody).not.toContain("new ");
    expect(switchBody).not.toContain(".slice(");
    expect(switchBody).not.toContain(".map(");
    expect(switchBody).not.toContain(".push(");

    const inPlaceBody = classBody.slice(
      classBody.indexOf("\n  computeWindowStatsInPlace("),
      classBody.indexOf("\n  isPresetSwitchClean("),
    );
    expect(inPlaceBody.length).toBeGreaterThan(200);
    expect(inPlaceBody).not.toContain("new ");
    expect(inPlaceBody).not.toContain(".slice(");
    expect(inPlaceBody).not.toContain(".map(");
    expect(inPlaceBody).not.toContain(".push(");

    // Zero dusk / OpenERiDU copy in gpu-budget-monitor.ts
    expect(monitorSrc.toLowerCase()).not.toContain("dusk");
    expect(monitorSrc).not.toContain("OpenERiDU");
    expect(monitorSrc).not.toContain("OpenEridu");
  });
});
