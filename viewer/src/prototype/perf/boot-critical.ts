/**
 * OpenERiDU Sprint 3 — Cold Dawn Boot Critical Telemetry & Deferred Shadow Bake Manager
 *
 * Exposes structured `window.__ERIDU_PERF__.boot` micro-marks and emits the exact
 * `performance.mark("eridu:*")` events required by Cold Dawn P0 (`perf-bench.mjs`):
 *   - `eridu:shellPaint`
 *   - `eridu:sceneChunkLoaded`
 *   - `eridu:mountStart` / `eridu:matsDone` / `eridu:archDone`
 *   - `eridu:firstDrawStart` / `eridu:firstDrawEnd`
 *   - `eridu:dayPresented` / `eridu:firstFramePresented`
 *   - `eridu:interactiveReady`
 *   - `eridu:stageAgentsActivated` / `eridu:stagePoliciesActivated`
 *
 * Also manages Cold Dawn #4 deferred first-frame shadow bake -> idle+1 with smooth
 * `uShadowFade` (`0 -> 1` over 240 ms) so Frame 0 skips the directional shadow pass
 * without black-shadow artifacts and never breaks deterministic `cinema_4k` / fixed-clock renders.
 */

export interface PostRevealFrameGapEntry {
  tsMs: number;
  msSinceReveal: number;
  gapMs: number;
  renderMs: number;
  activeTask: string;
  recentTask: string | null;
  recentTaskEndedAgoMs: number | null;
}

export interface EriduBootPerfMarks {
  shellPaintMs: number | null;
  sceneChunkLoadedMs: number | null;
  mountStartMs: number | null;
  matsDoneMs: number | null;
  pmremBakeMs: number | null;
  archDoneMs: number | null;
  motionDoneMs: number | null;
  riverfrontDoneMs: number | null;
  actorsDoneMs: number | null;
  stageDoneMs: number | null;
  mountEndMs: number | null;
  dayFrameResolvedMs: number | null;
  setFrameStartMs: number | null;
  setFrameEndMs: number | null;
  rendersBeforeSetFrame: number | null;
  compileStartMs: number | null;
  compileEndMs: number | null;
  programsAtCompileEnd: number | null;
  workerFallbackUsed: boolean;
  firstDrawStartMs: number | null;
  firstDrawEndMs: number | null;
  programsAtFirstDrawStart: number | null;
  programsAtFirstDrawEnd: number | null;
  programsCompiledInFirstDraw: number | null;
  texturesAtFirstDrawStart: number | null;
  texturesAtFirstDrawEnd: number | null;
  deltaTexturesFirstDraw: number | null;
  geometriesAtFirstDrawStart: number | null;
  geometriesAtFirstDrawEnd: number | null;
  deltaGeometriesFirstDraw: number | null;
  dayPresentedMs: number | null;
  firstFramePresentedMs: number | null;
  interactiveReadyMs: number | null;
  shadowBakeDeferred: boolean;
  shadowBakeCompletedMs: number | null;
  shadowFadeDoneMs: number | null;
  stageAgentsActivatedMs: number | null;
  stagePoliciesActivatedMs: number | null;
  programsAtFirstFrame: number | null;
  programsBeforeStage: number | null;
  programsAfterStage: number | null;
  deltaProgramsStage: number;
  morphSamplesCount: number;
  morphP95Ms: number;
  morphP99Ms: number;
  morphMaxMs: number;
  newOverlayDraws: number;
  postRevealGapCount: number;
  maxPostRevealGapMs: number;
  maxPostRevealGapTask: string | null;
}

export interface StageCoverageOffender {
  name: string;
  root: string;
  material: string;
  reason: string;
}

export interface StageCoverageAuditReport {
  auditedAtMs: number;
  uStage: number;
  totalMeshes: number;
  coveredCount: number;
  hiddenCount: number;
  allowListedCount: number;
  offenderCount: number;
  offenders: StageCoverageOffender[];
}

export interface ProgramBreakdownEntry {
  cacheKey: string;
  count: number;
}

export interface ProgramBreakdownReport {
  frame0Programs: number | null;
  totalPrograms: number;
  byCacheKey: ProgramBreakdownEntry[];
}

export interface EriduPerfGlobal {
  boot: EriduBootPerfMarks;
  prewarmDone?: boolean;
  prewarmDoneMs?: number | null;
  programCountAtFrame0?: number | null;
  stageCoverage?: StageCoverageAuditReport;
  programBreakdown?: ProgramBreakdownReport;
  postRevealGaps?: PostRevealFrameGapEntry[];
  [key: string]: unknown;
}

function nowMs(): number {
  return typeof performance !== "undefined" ? Math.round(performance.now() * 100) / 100 : 0;
}

function syncNativePerformanceMarks(boot: EriduBootPerfMarks): void {
  if (typeof performance === "undefined" || typeof performance.getEntriesByName !== "function") return;
  try {
    if (boot.shellPaintMs === null) {
      const entries = performance.getEntriesByName("eridu:shellPaint", "mark");
      const first = entries[0];
      if (first && Number.isFinite(first.startTime)) {
        boot.shellPaintMs = Math.round(first.startTime * 100) / 100;
      }
    }
    if (boot.sceneChunkLoadedMs === null) {
      const entries = performance.getEntriesByName("eridu:sceneChunkLoaded", "mark");
      const first = entries[0];
      if (first && Number.isFinite(first.startTime)) {
        boot.sceneChunkLoadedMs = Math.round(first.startTime * 100) / 100;
      }
    }
  } catch {
    // Ignore in environments without full Performance Timeline support
  }
}

let activeBgTaskName: string | null = null;
let lastBgTaskName: string | null = null;
let lastBgTaskEndedAtMs: number | null = null;

export function setActiveBackgroundTask(taskName: string | null): void {
  if (taskName) {
    activeBgTaskName = taskName;
    lastBgTaskName = taskName;
  } else {
    if (activeBgTaskName) {
      lastBgTaskName = activeBgTaskName;
      lastBgTaskEndedAtMs = nowMs();
    }
    activeBgTaskName = null;
  }
}

export function getActiveBackgroundTask(): {
  current: string | null;
  last: string | null;
  lastEndedMs: number | null;
} {
  return {
    current: activeBgTaskName,
    last: lastBgTaskName,
    lastEndedMs: lastBgTaskEndedAtMs,
  };
}

export function withBackgroundTask<T>(taskName: string, fn: () => T): T {
  const prev = activeBgTaskName;
  setActiveBackgroundTask(taskName);
  try {
    return fn();
  } finally {
    if (prev) {
      lastBgTaskName = taskName;
      lastBgTaskEndedAtMs = nowMs();
      activeBgTaskName = prev;
    } else {
      setActiveBackgroundTask(null);
    }
  }
}

function getOrInitBootMarks(): EriduBootPerfMarks {
  const g = (typeof window !== "undefined" ? window : globalThis) as unknown as {
    __ERIDU_PERF__?: EriduPerfGlobal;
  };
  if (!g.__ERIDU_PERF__) {
    g.__ERIDU_PERF__ = {} as EriduPerfGlobal;
  }
  if (!g.__ERIDU_PERF__.boot) {
    g.__ERIDU_PERF__.boot = {
      shellPaintMs: null,
      sceneChunkLoadedMs: null,
      mountStartMs: null,
      matsDoneMs: null,
      pmremBakeMs: null,
      archDoneMs: null,
      motionDoneMs: null,
      riverfrontDoneMs: null,
      actorsDoneMs: null,
      stageDoneMs: null,
      mountEndMs: null,
      dayFrameResolvedMs: null,
      setFrameStartMs: null,
      setFrameEndMs: null,
      rendersBeforeSetFrame: null,
      compileStartMs: null,
      compileEndMs: null,
      programsAtCompileEnd: null,
      workerFallbackUsed: false,
      firstDrawStartMs: null,
      firstDrawEndMs: null,
      programsAtFirstDrawStart: null,
      programsAtFirstDrawEnd: null,
      programsCompiledInFirstDraw: null,
      texturesAtFirstDrawStart: null,
      texturesAtFirstDrawEnd: null,
      deltaTexturesFirstDraw: null,
      geometriesAtFirstDrawStart: null,
      geometriesAtFirstDrawEnd: null,
      deltaGeometriesFirstDraw: null,
      dayPresentedMs: null,
      firstFramePresentedMs: null,
      interactiveReadyMs: null,
      shadowBakeDeferred: false,
      shadowBakeCompletedMs: null,
      shadowFadeDoneMs: null,
      stageAgentsActivatedMs: null,
      stagePoliciesActivatedMs: null,
      programsAtFirstFrame: null,
      programsBeforeStage: null,
      programsAfterStage: null,
      deltaProgramsStage: 0,
      morphSamplesCount: 0,
      morphP95Ms: 0,
      morphP99Ms: 0,
      morphMaxMs: 0,
      newOverlayDraws: 0,
      postRevealGapCount: 0,
      maxPostRevealGapMs: 0,
      maxPostRevealGapTask: null,
    };
  }
  syncNativePerformanceMarks(g.__ERIDU_PERF__.boot);
  return g.__ERIDU_PERF__.boot;
}

export function getBootPerfMarks(): EriduBootPerfMarks {
  return getOrInitBootMarks();
}

export function markBootPhase(
  phase:
    | "shellPaint"
    | "sceneChunkLoaded"
    | "mountStart"
    | "matsDone"
    | "archDone"
    | "motionDone"
    | "riverfrontDone"
    | "actorsDone"
    | "stageDone"
    | "mountEnd"
    | "dayFrameResolved"
    | "setFrameStart"
    | "setFrameEnd"
    | "compileStart"
    | "compileEnd"
    | "firstDrawStart"
    | "firstDrawEnd"
    | "dayPresented"
    | "firstFramePresented"
    | "interactiveReady"
    | "prewarmDone"
    | "stageAgentsActivated"
    | "stagePoliciesActivated",
): number {
  const t = nowMs();
  try {
    performance.mark?.(`eridu:${phase}`);
  } catch {
    // Ignore in environments without Performance API
  }
  const boot = getOrInitBootMarks();
  switch (phase) {
    case "shellPaint":
      if (boot.shellPaintMs === null) boot.shellPaintMs = t;
      break;
    case "sceneChunkLoaded":
      if (boot.sceneChunkLoadedMs === null) boot.sceneChunkLoadedMs = t;
      break;
    case "mountStart":
      boot.mountStartMs = t;
      break;
    case "matsDone":
      boot.matsDoneMs = t;
      break;
    case "archDone":
      boot.archDoneMs = t;
      break;
    case "motionDone":
      boot.motionDoneMs = t;
      break;
    case "riverfrontDone":
      boot.riverfrontDoneMs = t;
      break;
    case "actorsDone":
      boot.actorsDoneMs = t;
      break;
    case "stageDone":
      boot.stageDoneMs = t;
      break;
    case "mountEnd":
      if (boot.mountEndMs === null) boot.mountEndMs = t;
      break;
    case "dayFrameResolved":
      if (boot.dayFrameResolvedMs === null) boot.dayFrameResolvedMs = t;
      break;
    case "setFrameStart":
      if (boot.setFrameStartMs === null) boot.setFrameStartMs = t;
      break;
    case "setFrameEnd":
      if (boot.setFrameEndMs === null) boot.setFrameEndMs = t;
      break;
    case "compileStart":
      if (boot.compileStartMs === null) boot.compileStartMs = t;
      break;
    case "compileEnd":
      if (boot.compileEndMs === null) boot.compileEndMs = t;
      break;
    case "firstDrawStart":
      if (boot.firstDrawStartMs === null) boot.firstDrawStartMs = t;
      break;
    case "firstDrawEnd":
      if (boot.firstDrawEndMs === null) boot.firstDrawEndMs = t;
      break;
    case "dayPresented":
      if (boot.dayPresentedMs === null) boot.dayPresentedMs = t;
      break;
    case "firstFramePresented":
      if (boot.firstFramePresentedMs === null) boot.firstFramePresentedMs = t;
      break;
    case "interactiveReady":
      if (boot.interactiveReadyMs === null) boot.interactiveReadyMs = t;
      break;
    case "prewarmDone": {
      const g = (typeof window !== "undefined" ? window : globalThis) as unknown as {
        __ERIDU_PERF__?: EriduPerfGlobal;
      };
      if (g.__ERIDU_PERF__) {
        g.__ERIDU_PERF__.prewarmDone = true;
        if (g.__ERIDU_PERF__.prewarmDoneMs == null) g.__ERIDU_PERF__.prewarmDoneMs = t;
      }
      break;
    }
    case "stageAgentsActivated":
      if (boot.stageAgentsActivatedMs === null) boot.stageAgentsActivatedMs = t;
      break;
    case "stagePoliciesActivated":
      if (boot.stagePoliciesActivatedMs === null) boot.stagePoliciesActivatedMs = t;
      break;
  }
  return t;
}

export function recordPmremBakeMs(bakeMs: number): void {
  const boot = getOrInitBootMarks();
  boot.pmremBakeMs = Math.round(bakeMs * 100) / 100;
}

export function recordWorkerFallbackUsed(used = true): void {
  const boot = getOrInitBootMarks();
  boot.workerFallbackUsed = Boolean(used);
  if (used) {
    try {
      performance.mark?.("eridu:workerFallbackUsed");
    } catch {
      // Ignore
    }
  }
}

export function recordFirstFramePrograms(programCount: number): void {
  const boot = getOrInitBootMarks();
  const count = Math.max(0, Math.round(programCount));
  if (boot.programsAtFirstFrame === null) {
    boot.programsAtFirstFrame = count;
  }
  const g = (typeof window !== "undefined" ? window : globalThis) as unknown as {
    __ERIDU_PERF__?: EriduPerfGlobal;
  };
  if (g.__ERIDU_PERF__) {
    if (g.__ERIDU_PERF__.programCountAtFrame0 == null) {
      g.__ERIDU_PERF__.programCountAtFrame0 = boot.programsAtFirstFrame;
    }
    if (!g.__ERIDU_PERF__.programBreakdown) {
      g.__ERIDU_PERF__.programBreakdown = {
        frame0Programs: boot.programsAtFirstFrame,
        totalPrograms: count,
        byCacheKey: [],
      };
    } else if (g.__ERIDU_PERF__.programBreakdown.frame0Programs === null) {
      g.__ERIDU_PERF__.programBreakdown.frame0Programs = boot.programsAtFirstFrame;
    }
  }
}

export function recordRendersBeforeSetFrame(renderCount: number): void {
  const boot = getOrInitBootMarks();
  if (boot.rendersBeforeSetFrame === null) {
    boot.rendersBeforeSetFrame = Math.max(0, Math.round(renderCount));
  }
}

export function recordProgramsAtCompileEnd(programCount: number): void {
  const boot = getOrInitBootMarks();
  if (boot.programsAtCompileEnd === null) {
    boot.programsAtCompileEnd = Math.max(0, Math.round(programCount));
  }
}

export function recordFirstDrawResourceCounts(snapshot: {
  programsBefore: number;
  programsAfter: number;
  texturesBefore: number;
  texturesAfter: number;
  geometriesBefore: number;
  geometriesAfter: number;
}): void {
  const boot = getOrInitBootMarks();
  if (boot.programsAtFirstDrawEnd !== null) return;
  const pBefore = Math.max(0, Math.round(snapshot.programsBefore));
  const pAfter = Math.max(0, Math.round(snapshot.programsAfter));
  const tBefore = Math.max(0, Math.round(snapshot.texturesBefore));
  const tAfter = Math.max(0, Math.round(snapshot.texturesAfter));
  const gBefore = Math.max(0, Math.round(snapshot.geometriesBefore));
  const gAfter = Math.max(0, Math.round(snapshot.geometriesAfter));
  boot.programsAtFirstDrawStart = pBefore;
  boot.programsAtFirstDrawEnd = pAfter;
  boot.programsCompiledInFirstDraw = Math.max(0, pAfter - pBefore);
  boot.texturesAtFirstDrawStart = tBefore;
  boot.texturesAtFirstDrawEnd = tAfter;
  boot.deltaTexturesFirstDraw = tAfter - tBefore;
  boot.geometriesAtFirstDrawStart = gBefore;
  boot.geometriesAtFirstDrawEnd = gAfter;
  boot.deltaGeometriesFirstDraw = gAfter - gBefore;
}

export function recordPostRevealFrameGap(entry: PostRevealFrameGapEntry): void {
  const boot = getOrInitBootMarks();
  const g = (typeof window !== "undefined" ? window : globalThis) as unknown as {
    __ERIDU_PERF__?: EriduPerfGlobal;
  };
  if (!g.__ERIDU_PERF__) {
    g.__ERIDU_PERF__ = { boot };
  }
  if (!Array.isArray(g.__ERIDU_PERF__.postRevealGaps)) {
    g.__ERIDU_PERF__.postRevealGaps = [];
  }
  const clean: PostRevealFrameGapEntry = {
    tsMs: Math.round(entry.tsMs * 100) / 100,
    msSinceReveal: Math.round(entry.msSinceReveal * 100) / 100,
    gapMs: Math.round(entry.gapMs * 100) / 100,
    renderMs: Math.round(entry.renderMs * 100) / 100,
    activeTask: entry.activeTask,
    recentTask: entry.recentTask,
    recentTaskEndedAgoMs:
      entry.recentTaskEndedAgoMs !== null ? Math.round(entry.recentTaskEndedAgoMs * 100) / 100 : null,
  };
  g.__ERIDU_PERF__.postRevealGaps.push(clean);
  if (g.__ERIDU_PERF__.postRevealGaps.length > 120) {
    g.__ERIDU_PERF__.postRevealGaps.shift();
  }
  boot.postRevealGapCount++;
  if (clean.gapMs > boot.maxPostRevealGapMs) {
    boot.maxPostRevealGapMs = clean.gapMs;
    boot.maxPostRevealGapTask = clean.activeTask;
  }
}

export function recordStageProgramDelta(
  programsBefore: number,
  programsAfter: number,
  overlayDraws: number,
): void {
  const boot = getOrInitBootMarks();
  boot.programsBeforeStage = Math.max(0, Math.round(programsBefore));
  boot.programsAfterStage = Math.max(0, Math.round(programsAfter));
  boot.deltaProgramsStage = Math.max(0, boot.programsAfterStage - boot.programsBeforeStage);
  boot.newOverlayDraws = Math.max(0, Math.round(overlayDraws));
}

export function recordProgramBreakdown(
  programs: ReadonlyArray<{ cacheKey?: string; name?: string }> | undefined | null,
  isFrame0 = false,
): ProgramBreakdownReport {
  const list = Array.isArray(programs) ? programs : [];
  const counts = new Map<string, number>();
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const raw = (p?.cacheKey || p?.name || "unknown").trim();
    // Collapse long Three.js numeric suffix hashes so identical logical shaders group cleanly
    const shortKey = raw.length > 72 ? raw.slice(0, 72) : raw;
    counts.set(shortKey, (counts.get(shortKey) ?? 0) + 1);
  }
  const byCacheKey: ProgramBreakdownEntry[] = Array.from(counts.entries())
    .map(([cacheKey, count]) => ({ cacheKey, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 40);
  const g = (typeof window !== "undefined" ? window : globalThis) as unknown as {
    __ERIDU_PERF__?: EriduPerfGlobal;
  };
  if (!g.__ERIDU_PERF__) {
    g.__ERIDU_PERF__ = { boot: getOrInitBootMarks() };
  }
  const prevFrame0 =
    g.__ERIDU_PERF__.programBreakdown?.frame0Programs ??
    g.__ERIDU_PERF__.boot?.programsAtFirstFrame ??
    null;
  const resolvedFrame0 = isFrame0 ? list.length : (prevFrame0 ?? list.length);
  const report: ProgramBreakdownReport = {
    frame0Programs: resolvedFrame0,
    totalPrograms: list.length,
    byCacheKey,
  };
  g.__ERIDU_PERF__.programBreakdown = report;
  g.__ERIDU_PERF__.programCountAtFrame0 = resolvedFrame0;
  return report;
}

export function recordStageCoverageAudit(report: StageCoverageAuditReport): StageCoverageAuditReport {
  const g = (typeof window !== "undefined" ? window : globalThis) as unknown as {
    __ERIDU_PERF__?: EriduPerfGlobal;
  };
  if (!g.__ERIDU_PERF__) {
    g.__ERIDU_PERF__ = { boot: getOrInitBootMarks() };
  }
  g.__ERIDU_PERF__.stageCoverage = report;
  return report;
}

const morphSamples: number[] = [];

export function recordStageMorphInterval(dtMs: number): void {
  if (!Number.isFinite(dtMs) || dtMs <= 0) return;
  morphSamples.push(dtMs);
  if (morphSamples.length > 240) morphSamples.shift();
  const sorted = morphSamples.slice().sort((a, b) => a - b);
  const n = sorted.length;
  const p95 = sorted[Math.min(n - 1, Math.floor(n * 0.95))] ?? 0;
  const p99 = sorted[Math.min(n - 1, Math.floor(n * 0.99))] ?? 0;
  const max = sorted[n - 1] ?? 0;
  const boot = getOrInitBootMarks();
  boot.morphSamplesCount = n;
  boot.morphP95Ms = Math.round(p95 * 100) / 100;
  boot.morphP99Ms = Math.round(p99 * 100) / 100;
  boot.morphMaxMs = Math.round(max * 100) / 100;
}

/**
 * Cold Dawn #4 — Deferred Shadow Bake Controller.
 * Defers the initial expensive directional shadow-map bake from Frame 0 to the first
 * idle+1 callback after first draw, then smoothly ramps `uShadowFade` `0 -> 1` over `240 ms`.
 * Automatically bypassed when `forceImmediate` is true (e.g. `cinema_4k` or fixed-clock offline render).
 */
export class DeferredShadowBakeController {
  private _deferred = true;
  private _baked = false;
  private _scheduled = false;
  private _fade01 = 0;
  private _fadeDurationMs: number;
  private _idleHandle: number | null = null;
  private _timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  private _onBakeReady: (() => void) | null = null;

  constructor(deferOnBoot = true, fadeDurationMs = 240) {
    this._deferred = deferOnBoot;
    this._baked = !deferOnBoot;
    this._fade01 = deferOnBoot ? 0 : 1;
    this._fadeDurationMs = Math.max(1, fadeDurationMs);
    getOrInitBootMarks().shadowBakeDeferred = deferOnBoot;
  }

  /** True if Frame 0 should skip the directional shadow-map render pass. */
  get isAwaitingFirstBake(): boolean {
    return this._deferred && !this._baked;
  }

  get fade01(): number {
    return this._fade01;
  }

  get isFading(): boolean {
    return this._baked && this._fade01 < 0.999;
  }

  /** Immediately enables shadows at full opacity (used for cinema_4k / fixed clock / photo capture). */
  forceImmediate(): void {
    this.cancelScheduled();
    this._deferred = false;
    this._baked = true;
    this._fade01 = 1;
    const boot = getOrInitBootMarks();
    if (boot.shadowBakeCompletedMs === null) boot.shadowBakeCompletedMs = nowMs();
    if (boot.shadowFadeDoneMs === null) boot.shadowFadeDoneMs = nowMs();
  }

  /**
   * Sprint 6 (F9): Bake the first directional shadow map immediately on the next frame
   * behind the 250ms opaque veil peak hold at full opacity (`uShadowFade = 1.0`),
   * so the city reveals with final crisp shadows at first sight (zero fade-in, zero post-reveal stutter).
   */
  scheduleAfterFirstDraw(onReady: () => void): void {
    if (!this._deferred || this._baked || this._scheduled) return;
    this._scheduled = true;
    this._onBakeReady = onReady;

    const trigger = () => {
      this._idleHandle = null;
      this._timeoutHandle = null;
      if (this._baked) return;
      this._baked = true;
      this._fade01 = 1.0;
      const t = nowMs();
      const boot = getOrInitBootMarks();
      boot.shadowBakeCompletedMs = t;
      boot.shadowFadeDoneMs = t;
      const cb = this._onBakeReady;
      this._onBakeReady = null;
      cb?.();
    };

    if (typeof requestAnimationFrame === "function" && typeof document !== "undefined" && !document.hidden) {
      this._idleHandle = requestAnimationFrame(trigger);
    } else {
      this._timeoutHandle = setTimeout(trigger, 16);
    }
  }

  /** Advances `uShadowFade` smoothly after the idle+1 shadow bake completes. Returns true while fading. */
  stepFade(dtMs: number): boolean {
    if (!this._baked || this._fade01 >= 1) return false;
    const safeDt = Number.isFinite(dtMs) && dtMs > 0 ? Math.min(dtMs, 100) : 16;
    this._fade01 = Math.min(1, this._fade01 + safeDt / this._fadeDurationMs);
    if (this._fade01 >= 1) {
      getOrInitBootMarks().shadowFadeDoneMs = nowMs();
    }
    return true;
  }

  dispose(): void {
    this.cancelScheduled();
    this._onBakeReady = null;
  }

  private cancelScheduled(): void {
    if (this._idleHandle !== null && typeof window !== "undefined") {
      if (typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this._idleHandle);
      }
      const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      cic?.(this._idleHandle);
      this._idleHandle = null;
    }
    if (this._timeoutHandle !== null) {
      clearTimeout(this._timeoutHandle);
      this._timeoutHandle = null;
    }
    this._scheduled = false;
  }
}
