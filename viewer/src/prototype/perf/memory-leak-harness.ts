/**
 * Project ERiDU — Sprint 7 Deterministic Memory Soak-Test & Disposal Auditor
 *
 * Verifies zero WebGL (`geometries`, `textures`, `programs`) and DOM / `AbortController`
 * listener leaks across:
 *   1. 50 simulated run switches (checking persistent canvas + full geometry/texture disposal)
 *   2. 50 five-room platform switches (`home -> watch -> explore -> research -> studio`)
 *   3. `N=1 -> N=100` coastal world rebuild cycles backed by real `coastalPlan(N, rho, seed)`
 *
 * Publishes a structured, JSON-serializable `SoakAuditScorecard` onto
 * `window.__ERIDU_PERF__.soakAudit` without disturbing existing `boot`, `programAudit`,
 * or `gpuBudget` keys.
 */

import { coastalPlan, type WorldPlan } from "../world-plan";
import type { RendererInfoLike } from "./gpu-budget-monitor";

export const SOAK_PLATFORM_ROOMS = ["home", "watch", "explore", "research", "studio"] as const;
export type SoakPlatformRoom = (typeof SOAK_PLATFORM_ROOMS)[number];

export const DEFAULT_SOAK_RUN_IDS = [
  "astra-castle-n20-02",
  "astra-castle-n3-02",
  "neon-solo-01-b",
  "sol-solo-01-b",
  "astra-castle-n20-01",
] as const;

/** Two symmetric N=1 -> N=100 -> N=1 coastal scale waves (exact 0.000 OLS slope when leak-free, with >=2 visits per N). */
export const DEFAULT_COASTAL_SCALE_SEQUENCE = [
  1, 5, 10, 20, 50, 100, 50, 20, 10, 5, 1, 5, 10, 20, 50, 100, 50, 20, 10, 5, 1,
] as const;

export interface SoakResourceSample {
  readonly geometries: number;
  readonly textures: number;
  readonly programs: number;
  readonly listeners: number;
  readonly abortControllers: number;
  readonly jsHeapBytes?: number | null;
}

export interface SoakResourceDelta {
  readonly geometries: number;
  readonly textures: number;
  readonly programs: number;
  readonly listeners: number;
  readonly abortControllers: number;
}

export interface SoakLeakTolerances {
  readonly maxGeometryDelta: number;
  readonly maxTextureDelta: number;
  readonly maxProgramDelta: number;
  readonly maxListenerDelta: number;
  readonly maxAbortControllerDelta: number;
  /** Maximum permitted positive linear slope (leaked units per cycle) after warmup. */
  readonly maxSlopePerCycle: number;
}

export const DEFAULT_SOAK_TOLERANCES: Readonly<SoakLeakTolerances> = {
  maxGeometryDelta: 0,
  maxTextureDelta: 0,
  maxProgramDelta: 0,
  maxListenerDelta: 0,
  maxAbortControllerDelta: 0,
  maxSlopePerCycle: 0.05,
};

export interface LeakedEntryBreakdown {
  readonly tag: string;
  readonly count: number;
}

export interface SoakScenarioResult {
  readonly name: "run_switches" | "room_switches" | "coastal_rebuilds";
  readonly cycles: number;
  readonly warmupCycles: number;
  readonly durationMs: number;
  readonly baseline: SoakResourceSample;
  readonly final: SoakResourceSample;
  readonly peak: SoakResourceSample;
  readonly delta: SoakResourceDelta;
  readonly slopePerCycle: SoakResourceDelta;
  readonly canvasPersistent: boolean;
  readonly leakedListeners: LeakedEntryBreakdown[];
  readonly leakedAbortControllers: LeakedEntryBreakdown[];
  readonly passed: boolean;
  readonly failures: string[];
}

export interface SoakAuditScorecard {
  readonly version: 1;
  readonly auditedAtMs: number;
  readonly totalCycles: number;
  readonly durationMs: number;
  readonly canvasPersistent: boolean;
  readonly tolerances: SoakLeakTolerances;
  readonly scenarios: {
    readonly runSwitches: SoakScenarioResult;
    readonly roomSwitches: SoakScenarioResult;
    readonly coastalRebuilds: SoakScenarioResult;
  };
  readonly failedScenarios: string[];
  readonly leakedResourcesSummary: string[];
  readonly overallPass: boolean;
}

export interface SoakDriver {
  /** Switch active archived run (must dispose replaced run-specific buffers/listeners). */
  switchRun(runId: string, cycleIndex: number): void | Promise<void>;
  /** Switch active Open Eridu room without unmounting the persistent WebGL canvas. */
  switchRoom(room: SoakPlatformRoom, cycleIndex: number): void | Promise<void>;
  /** Rebuild coastal world meshes/water/piers for the solved `WorldPlan`. */
  rebuildCoastalWorld(plan: WorldPlan, nSeats: number, cycleIndex: number): void | Promise<void>;
  /** Sample current WebGL + DOM listener + AbortController resource counts. */
  sampleResources(): SoakResourceSample;
  /** Optional persistent canvas identity token (changing identity flags an illegal unmount). */
  getCanvasToken?(): string | number | object | null;
  /** Optional listener breakdown for pinpoint leak reporting. */
  getActiveListenerBreakdown?(): LeakedEntryBreakdown[];
  /** Optional AbortController breakdown for pinpoint leak reporting. */
  getActiveAbortBreakdown?(): LeakedEntryBreakdown[];
  /** Optional settle hook invoked between cycles (e.g. flushing microtasks/GC). */
  settle?(): void | Promise<void>;
}

export interface RunMemorySoakOptions {
  readonly runSwitchCycles?: number;
  readonly roomSwitchCycles?: number;
  readonly coastalScaleSequence?: readonly number[];
  readonly runIds?: readonly string[];
  readonly warmupCycles?: number;
  readonly tolerances?: Partial<SoakLeakTolerances>;
  readonly now?: () => number;
}

export interface EventTargetLike {
  addEventListener(
    type: string,
    listener: unknown,
    options?: boolean | { capture?: boolean; once?: boolean; signal?: AbortSignal },
  ): void;
  removeEventListener(
    type: string,
    listener: unknown,
    options?: boolean | { capture?: boolean },
  ): void;
}

interface TrackedListenerKey {
  readonly tag: string;
  readonly type: string;
  readonly listener: unknown;
  readonly capture: boolean;
}

/**
 * Deterministic tracker for DOM event listeners and `AbortController` lifecycles.
 * Wraps any `EventTargetLike` without patching global prototypes, and automatically
 * accounts for `{ signal }` aborts and explicit `removeEventListener()` calls.
 */
export class ListenerAuditRegistry {
  private readonly listeners = new Set<TrackedListenerKey>();
  private readonly controllers = new Map<AbortController, string>();

  get activeListenerCount(): number {
    return this.listeners.size;
  }

  get activeAbortControllerCount(): number {
    return this.controllers.size;
  }

  /** Creates a tracked `AbortController` that automatically clears once `.abort()` fires. */
  createAbortController(tag: string): AbortController {
    const ctrl = new AbortController();
    this.controllers.set(ctrl, tag);
    const cleanup = () => {
      this.controllers.delete(ctrl);
    };
    ctrl.signal.addEventListener("abort", cleanup, { once: true });
    return ctrl;
  }

  /** Manually registers an externally constructed `AbortController`. */
  trackAbortController(ctrl: AbortController, tag: string): AbortController {
    if (ctrl.signal.aborted) return ctrl;
    this.controllers.set(ctrl, tag);
    ctrl.signal.addEventListener("abort", () => {
      this.controllers.delete(ctrl);
    }, { once: true });
    return ctrl;
  }

  /** Explicitly tracks a listener addition (or use `wrapEventTarget`). */
  trackAddListener(
    tag: string,
    type: string,
    listener: unknown,
    options?: boolean | { capture?: boolean; once?: boolean; signal?: AbortSignal },
  ): void {
    const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
    const signal = typeof options === "object" && options ? options.signal : undefined;
    if (signal?.aborted) return;

    for (const existing of this.listeners) {
      if (
        existing.tag === tag &&
        existing.type === type &&
        existing.listener === listener &&
        existing.capture === capture
      ) {
        return;
      }
    }

    const entry: TrackedListenerKey = { tag, type, listener, capture };
    this.listeners.add(entry);
    if (signal) {
      signal.addEventListener(
        "abort",
        () => {
          this.listeners.delete(entry);
        },
        { once: true },
      );
    }
  }

  /** Explicitly tracks a listener removal. */
  trackRemoveListener(
    tag: string,
    type: string,
    listener: unknown,
    options?: boolean | { capture?: boolean },
  ): void {
    const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
    for (const existing of this.listeners) {
      if (
        existing.tag === tag &&
        existing.type === type &&
        existing.listener === listener &&
        existing.capture === capture
      ) {
        this.listeners.delete(existing);
        return;
      }
    }
  }

  /** Wraps an `EventTargetLike` to audit every add/remove pair cleanly. */
  wrapEventTarget<T extends EventTargetLike>(target: T, tag: string): EventTargetLike {
    return {
      addEventListener: (type, listener, options) => {
        this.trackAddListener(tag, type, listener, options);
        target.addEventListener(type, listener, options);
      },
      removeEventListener: (type, listener, options) => {
        this.trackRemoveListener(tag, type, listener, options);
        target.removeEventListener(type, listener, options);
      },
    };
  }

  getListenerBreakdown(): LeakedEntryBreakdown[] {
    const counts = new Map<string, number>();
    for (const entry of this.listeners) {
      const key = `${entry.tag}:${entry.type}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }

  getAbortBreakdown(): LeakedEntryBreakdown[] {
    const counts = new Map<string, number>();
    for (const tag of this.controllers.values()) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }

  clear(): void {
    this.listeners.clear();
    this.controllers.clear();
  }
}

/** Convenience helper combining Three.js `renderer.info` and a `ListenerAuditRegistry`. */
export function sampleWebGLAndListeners(
  info: RendererInfoLike | null | undefined,
  registry: ListenerAuditRegistry,
): SoakResourceSample {
  const perfMem =
    typeof performance !== "undefined"
      ? (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory
      : undefined;
  return {
    geometries: info?.memory?.geometries ?? 0,
    textures: info?.memory?.textures ?? 0,
    programs: info?.programs?.length ?? 0,
    listeners: registry.activeListenerCount,
    abortControllers: registry.activeAbortControllerCount,
    jsHeapBytes: typeof perfMem?.usedJSHeapSize === "number" ? perfMem.usedJSHeapSize : null,
  };
}

function defaultNowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/** Ordinary least-squares linear slope of `values` over index `0..n-1`. */
function linearSlope(values: readonly number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const meanX = (n - 1) * 0.5;
  let sumY = 0;
  for (let i = 0; i < n; i++) sumY += values[i]!;
  const meanY = sumY / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - meanX;
    num += dx * (values[i]! - meanY);
    den += dx * dx;
  }
  return den > 0 ? num / den : 0;
}

function computePeak(samples: readonly SoakResourceSample[]): SoakResourceSample {
  let geometries = 0;
  let textures = 0;
  let programs = 0;
  let listeners = 0;
  let abortControllers = 0;
  let jsHeapBytes: number | null = null;

  for (const s of samples) {
    if (s.geometries > geometries) geometries = s.geometries;
    if (s.textures > textures) textures = s.textures;
    if (s.programs > programs) programs = s.programs;
    if (s.listeners > listeners) listeners = s.listeners;
    if (s.abortControllers > abortControllers) abortControllers = s.abortControllers;
    if (typeof s.jsHeapBytes === "number") {
      jsHeapBytes = jsHeapBytes === null ? s.jsHeapBytes : Math.max(jsHeapBytes, s.jsHeapBytes);
    }
  }
  return { geometries, textures, programs, listeners, abortControllers, jsHeapBytes };
}

function evaluateScenario(
  name: SoakScenarioResult["name"],
  cycles: number,
  warmupCycles: number,
  durationMs: number,
  baseline: SoakResourceSample,
  samples: readonly SoakResourceSample[],
  canvasPersistent: boolean,
  tolerances: SoakLeakTolerances,
  leakedListeners: LeakedEntryBreakdown[],
  leakedAbortControllers: LeakedEntryBreakdown[],
): SoakScenarioResult {
  const finalSample = samples[samples.length - 1] ?? baseline;
  const peak = computePeak([baseline, ...samples]);
  const delta: SoakResourceDelta = {
    geometries: finalSample.geometries - baseline.geometries,
    textures: finalSample.textures - baseline.textures,
    programs: finalSample.programs - baseline.programs,
    listeners: finalSample.listeners - baseline.listeners,
    abortControllers: finalSample.abortControllers - baseline.abortControllers,
  };

  const postWarmup = samples.slice(Math.min(warmupCycles, Math.max(0, samples.length - 1)));
  const slopePerCycle: SoakResourceDelta = {
    geometries: round3(linearSlope(postWarmup.map((s) => s.geometries))),
    textures: round3(linearSlope(postWarmup.map((s) => s.textures))),
    programs: round3(linearSlope(postWarmup.map((s) => s.programs))),
    listeners: round3(linearSlope(postWarmup.map((s) => s.listeners))),
    abortControllers: round3(linearSlope(postWarmup.map((s) => s.abortControllers))),
  };

  const failures: string[] = [];
  if (!canvasPersistent) {
    failures.push("WebGL canvas identity changed (unmounted during soak)");
  }
  if (delta.geometries > tolerances.maxGeometryDelta) {
    failures.push(`geometry leak: +${delta.geometries} (max ${tolerances.maxGeometryDelta})`);
  }
  if (delta.textures > tolerances.maxTextureDelta) {
    failures.push(`texture leak: +${delta.textures} (max ${tolerances.maxTextureDelta})`);
  }
  if (delta.programs > tolerances.maxProgramDelta) {
    failures.push(`program leak: +${delta.programs} (max ${tolerances.maxProgramDelta})`);
  }
  if (delta.listeners > tolerances.maxListenerDelta) {
    failures.push(`listener leak: +${delta.listeners} (max ${tolerances.maxListenerDelta})`);
  }
  if (delta.abortControllers > tolerances.maxAbortControllerDelta) {
    failures.push(
      `AbortController leak: +${delta.abortControllers} (max ${tolerances.maxAbortControllerDelta})`,
    );
  }
  if (slopePerCycle.geometries > tolerances.maxSlopePerCycle) {
    failures.push(`geometry positive drift slope: +${slopePerCycle.geometries}/cycle`);
  }
  if (slopePerCycle.textures > tolerances.maxSlopePerCycle) {
    failures.push(`texture positive drift slope: +${slopePerCycle.textures}/cycle`);
  }
  if (slopePerCycle.programs > tolerances.maxSlopePerCycle) {
    failures.push(`program positive drift slope: +${slopePerCycle.programs}/cycle`);
  }
  if (slopePerCycle.listeners > tolerances.maxSlopePerCycle) {
    failures.push(`listener positive drift slope: +${slopePerCycle.listeners}/cycle`);
  }
  if (slopePerCycle.abortControllers > tolerances.maxSlopePerCycle) {
    failures.push(`AbortController positive drift slope: +${slopePerCycle.abortControllers}/cycle`);
  }

  return {
    name,
    cycles,
    warmupCycles,
    durationMs: round2(durationMs),
    baseline,
    final: finalSample,
    peak,
    delta,
    slopePerCycle,
    canvasPersistent,
    leakedListeners: delta.listeners > 0 ? leakedListeners : [],
    leakedAbortControllers: delta.abortControllers > 0 ? leakedAbortControllers : [],
    passed: failures.length === 0,
    failures,
  };
}

/**
 * Executes the full deterministic 3-scenario Sprint 7 memory soak & disposal audit:
 *   1. `run_switches` (default 50 switches)
 *   2. `room_switches` (default 50 transitions across `home -> watch -> explore -> research -> studio`)
 *   3. `coastal_rebuilds` (default `N=1 -> N=100 -> N=1` scale sweep via real `coastalPlan`)
 */
export async function runMemorySoakAudit(
  driver: SoakDriver,
  options: RunMemorySoakOptions = {},
): Promise<SoakAuditScorecard> {
  const nowFn = options.now ?? defaultNowMs;
  const runSwitchCycles = Math.max(2, Math.floor(options.runSwitchCycles ?? 50));
  const roomSwitchCycles = Math.max(5, Math.floor(options.roomSwitchCycles ?? 50));
  const coastalSeq = options.coastalScaleSequence ?? DEFAULT_COASTAL_SCALE_SEQUENCE;
  const runIds = options.runIds && options.runIds.length > 0 ? options.runIds : DEFAULT_SOAK_RUN_IDS;
  const warmupCycles = Math.max(0, Math.floor(options.warmupCycles ?? 2));
  const tolerances: SoakLeakTolerances = {
    ...DEFAULT_SOAK_TOLERANCES,
    ...options.tolerances,
  };

  const tAuditStart = nowFn();
  const initialCanvasToken = driver.getCanvasToken ? driver.getCanvasToken() : null;
  let globalCanvasPersistent = true;

  const checkCanvas = (): boolean => {
    if (!driver.getCanvasToken) return true;
    const cur = driver.getCanvasToken();
    const ok = cur === initialCanvasToken;
    if (!ok) globalCanvasPersistent = false;
    return ok;
  };

  // --- Scenario 1: 50 Simulated Run Switches ---
  const tRunStart = nowFn();
  let runCanvasOk = true;
  const runSamples: SoakResourceSample[] = [];
  await driver.switchRun(runIds[0]!, 0);
  await driver.settle?.();
  const runBaseline = driver.sampleResources();
  if (!checkCanvas()) runCanvasOk = false;

  for (let i = 1; i <= runSwitchCycles; i++) {
    const runId = runIds[i % runIds.length]!;
    await driver.switchRun(runId, i);
    await driver.settle?.();
    if (!checkCanvas()) runCanvasOk = false;
    runSamples.push(driver.sampleResources());
  }
  const runSwitches = evaluateScenario(
    "run_switches",
    runSwitchCycles,
    warmupCycles,
    nowFn() - tRunStart,
    runBaseline,
    runSamples,
    runCanvasOk,
    tolerances,
    driver.getActiveListenerBreakdown?.() ?? [],
    driver.getActiveAbortBreakdown?.() ?? [],
  );

  // --- Scenario 2: 50 Five-Room Switches (Home -> Watch -> Explore -> Research -> Studio) ---
  const tRoomStart = nowFn();
  let roomCanvasOk = true;
  const roomSamples: SoakResourceSample[] = [];
  await driver.switchRoom(SOAK_PLATFORM_ROOMS[0], 0);
  await driver.settle?.();
  const roomBaseline = driver.sampleResources();
  if (!checkCanvas()) roomCanvasOk = false;

  for (let i = 1; i <= roomSwitchCycles; i++) {
    const room = SOAK_PLATFORM_ROOMS[i % SOAK_PLATFORM_ROOMS.length]!;
    await driver.switchRoom(room, i);
    await driver.settle?.();
    if (!checkCanvas()) roomCanvasOk = false;
    roomSamples.push(driver.sampleResources());
  }
  const roomSwitches = evaluateScenario(
    "room_switches",
    roomSwitchCycles,
    warmupCycles,
    nowFn() - tRoomStart,
    roomBaseline,
    roomSamples,
    roomCanvasOk,
    tolerances,
    driver.getActiveListenerBreakdown?.() ?? [],
    driver.getActiveAbortBreakdown?.() ?? [],
  );

  // --- Scenario 3: N=1 -> N=100 Coastal World Rebuilds ---
  const tCoastStart = nowFn();
  let coastCanvasOk = true;
  const coastSamples: SoakResourceSample[] = [];
  const basePlan = coastalPlan(coastalSeq[0] ?? 1, 38, 1337);
  await driver.rebuildCoastalWorld(basePlan, coastalSeq[0] ?? 1, 0);
  await driver.settle?.();
  const coastBaseline = driver.sampleResources();
  if (!checkCanvas()) coastCanvasOk = false;

  const firstByScale = new Map<number, SoakResourceSample>();
  const lastByScale = new Map<number, SoakResourceSample>();
  firstByScale.set(coastalSeq[0] ?? 1, coastBaseline);

  for (let i = 0; i < coastalSeq.length; i++) {
    const nSeats = coastalSeq[i]!;
    const plan = coastalPlan(nSeats, 38, 1337 + i);
    await driver.rebuildCoastalWorld(plan, nSeats, i + 1);
    await driver.settle?.();
    if (!checkCanvas()) coastCanvasOk = false;
    const sample = driver.sampleResources();
    coastSamples.push(sample);
    if (!firstByScale.has(nSeats)) firstByScale.set(nSeats, sample);
    lastByScale.set(nSeats, sample);
  }
  const coastalRebuildsRaw = evaluateScenario(
    "coastal_rebuilds",
    coastalSeq.length,
    0,
    nowFn() - tCoastStart,
    coastBaseline,
    coastSamples,
    coastCanvasOk,
    tolerances,
    driver.getActiveListenerBreakdown?.() ?? [],
    driver.getActiveAbortBreakdown?.() ?? [],
  );

  // Matched-scale disposal check: repeated visits to any N (e.g. N=100 -> ... -> N=100) must not accumulate resources
  const matchedScaleFailures: string[] = [];
  for (const [nSeats, first] of firstByScale.entries()) {
    const last = lastByScale.get(nSeats);
    if (!last || last === first) continue;
    if (last.geometries - first.geometries > tolerances.maxGeometryDelta) {
      matchedScaleFailures.push(`matched-scale N=${nSeats} geometry drift: +${last.geometries - first.geometries}`);
    }
    if (last.textures - first.textures > tolerances.maxTextureDelta) {
      matchedScaleFailures.push(`matched-scale N=${nSeats} texture drift: +${last.textures - first.textures}`);
    }
    if (last.programs - first.programs > tolerances.maxProgramDelta) {
      matchedScaleFailures.push(`matched-scale N=${nSeats} program drift: +${last.programs - first.programs}`);
    }
  }
  const coastalFailures = [...coastalRebuildsRaw.failures, ...matchedScaleFailures];
  const coastalRebuilds: SoakScenarioResult = {
    ...coastalRebuildsRaw,
    failures: coastalFailures,
    passed: coastalFailures.length === 0,
  };

  const all = [runSwitches, roomSwitches, coastalRebuilds];
  const failedScenarios = all.filter((s) => !s.passed).map((s) => s.name);
  const leakedResourcesSummary = all.flatMap((s) => s.failures.map((f) => `${s.name}: ${f}`));

  return {
    version: 1,
    auditedAtMs: round2(nowFn()),
    totalCycles: runSwitchCycles + roomSwitchCycles + coastalSeq.length,
    durationMs: round2(nowFn() - tAuditStart),
    canvasPersistent: globalCanvasPersistent,
    tolerances,
    scenarios: {
      runSwitches,
      roomSwitches,
      coastalRebuilds,
    },
    failedScenarios,
    leakedResourcesSummary,
    overallPass: failedScenarios.length === 0 && globalCanvasPersistent,
  };
}

/**
 * Publishes the soak-test scorecard onto `window.__ERIDU_PERF__.soakAudit` without
 * overwriting existing `boot`, `programAudit`, or `gpuBudget` fields.
 */
export function publishSoakAuditToGlobal(
  scorecard: SoakAuditScorecard,
  targetObj?: Record<string, unknown>,
): SoakAuditScorecard {
  const host = (targetObj ??
    (typeof window !== "undefined" ? window : globalThis)) as Record<string, unknown>;
  let perf = host.__ERIDU_PERF__ as Record<string, unknown> | undefined;
  if (!perf || typeof perf !== "object") {
    perf = {};
    host.__ERIDU_PERF__ = perf;
  }
  perf.soakAudit = scorecard;
  return scorecard;
}

export interface SimulatedFaultInjection {
  readonly leakGeometryPerRunSwitch?: number;
  readonly leakTexturePerCoastalRebuild?: number;
  readonly leakProgramPerRoomSwitch?: number;
  readonly leakListenerPerRoomSwitch?: number;
  readonly leakAbortControllerPerRunSwitch?: number;
  readonly unmountCanvasOnRoomSwitch?: boolean;
}

/**
 * Deterministic reference Observatory soak driver modeling proper WebGL geometry/texture/program
 * disposal, persistent canvas identity, and AbortController-scoped room/run listeners, with
 * optional fault injection for validating leak detection sensitivity.
 */
export function createSimulatedObservatorySoakDriver(
  faults: SimulatedFaultInjection = {},
): {
  driver: SoakDriver;
  registry: ListenerAuditRegistry;
  getVisitedRooms: () => SoakPlatformRoom[];
  getVisitedCoastalNs: () => number[];
} {
  const registry = new ListenerAuditRegistry();
  const visitedRooms: SoakPlatformRoom[] = [];
  const visitedCoastalNs: number[] = [];

  // Base static WebGL scene resources (sky dome, shared PBR atlases, persistent shader programs)
  const staticGeometries = 48;
  const staticTextures = 36;
  const basePrograms = 24;

  // Dynamic replaceable resources that MUST be disposed on switch/rebuild
  let runGeometries = 0;
  let runTextures = 0;
  let coastalGeometries = 0;
  let coastalTextures = 0;

  // Fault-injected leaked accumulators (0 in healthy driver)
  let leakedGeometries = 0;
  let leakedTextures = 0;
  let leakedPrograms = 0;

  let canvasToken: { id: number } = { id: 1 };
  let activeRunAbort: AbortController | null = null;
  let activeRoomAbort: AbortController | null = null;

  const mockTarget: EventTargetLike = {
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const trackedWindow = registry.wrapEventTarget(mockTarget, "window");

  const driver: SoakDriver = {
    switchRun(runId: string, cycleIndex: number) {
      // Dispose previous run fetch controller + transient buffers
      if (activeRunAbort) {
        if ((faults.leakAbortControllerPerRunSwitch ?? 0) > 0 && cycleIndex > 0) {
          // Intentionally forget to abort previous controller when fault-injected
        } else {
          activeRunAbort.abort();
        }
      }
      activeRunAbort = registry.createAbortController(`run:${runId}`);
      trackedWindow.addEventListener("keydown", () => {}, { signal: activeRunAbort.signal });

      // Replace per-run dynamic buffers cleanly
      runGeometries = 18;
      runTextures = 6;
      if (cycleIndex > 0 && (faults.leakGeometryPerRunSwitch ?? 0) > 0) {
        leakedGeometries += faults.leakGeometryPerRunSwitch!;
      }
    },

    switchRoom(room: SoakPlatformRoom, cycleIndex: number) {
      visitedRooms.push(room);
      if (activeRoomAbort) {
        activeRoomAbort.abort();
      }
      activeRoomAbort = registry.createAbortController(`room:${room}`);
      trackedWindow.addEventListener("resize", () => {}, { signal: activeRoomAbort.signal });
      trackedWindow.addEventListener("pointerdown", () => {}, { signal: activeRoomAbort.signal });

      if (cycleIndex > 0 && (faults.leakListenerPerRoomSwitch ?? 0) > 0) {
        for (let k = 0; k < faults.leakListenerPerRoomSwitch!; k++) {
          trackedWindow.addEventListener("keydown", () => {});
        }
      }
      if (cycleIndex > 0 && (faults.leakProgramPerRoomSwitch ?? 0) > 0) {
        leakedPrograms += faults.leakProgramPerRoomSwitch!;
      }
      if (cycleIndex > 0 && faults.unmountCanvasOnRoomSwitch && room === "research") {
        canvasToken = { id: canvasToken.id + 1 };
      }
    },

    rebuildCoastalWorld(plan: WorldPlan, nSeats: number, cycleIndex: number) {
      visitedCoastalNs.push(nSeats);
      // Dispose old coastal plate/water/piers and allocate new ones proportional to pier count
      coastalGeometries = 12 + plan.piers.length;
      coastalTextures = 4;
      if (cycleIndex > 0 && (faults.leakTexturePerCoastalRebuild ?? 0) > 0) {
        leakedTextures += faults.leakTexturePerCoastalRebuild!;
      }
    },

    sampleResources(): SoakResourceSample {
      return {
        geometries: staticGeometries + runGeometries + coastalGeometries + leakedGeometries,
        textures: staticTextures + runTextures + coastalTextures + leakedTextures,
        programs: basePrograms + leakedPrograms,
        listeners: registry.activeListenerCount,
        abortControllers: registry.activeAbortControllerCount,
        jsHeapBytes: null,
      };
    },

    getCanvasToken() {
      return canvasToken;
    },

    getActiveListenerBreakdown() {
      return registry.getListenerBreakdown();
    },

    getActiveAbortBreakdown() {
      return registry.getAbortBreakdown();
    },
  };

  return {
    driver,
    registry,
    getVisitedRooms: () => visitedRooms.slice(),
    getVisitedCoastalNs: () => visitedCoastalNs.slice(),
  };
}
