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

export interface EriduBootPerfMarks {
  shellPaintMs: number | null;
  sceneChunkLoadedMs: number | null;
  mountStartMs: number | null;
  matsDoneMs: number | null;
  pmremBakeMs: number | null;
  archDoneMs: number | null;
  firstDrawStartMs: number | null;
  firstDrawEndMs: number | null;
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
  [key: string]: unknown;
}

function nowMs(): number {
  return typeof performance !== "undefined" ? Math.round(performance.now() * 100) / 100 : 0;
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
      firstDrawStartMs: null,
      firstDrawEndMs: null,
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
    };
  }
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

  /** Schedules the deferred shadow bake on idle+1 after Frame 0 has presented. */
  scheduleAfterFirstDraw(onReady: () => void): void {
    if (!this._deferred || this._baked || this._scheduled) return;
    this._scheduled = true;
    this._onBakeReady = onReady;

    const trigger = () => {
      this._idleHandle = null;
      this._timeoutHandle = null;
      if (this._baked) return;
      this._baked = true;
      this._fade01 = 0.02;
      getOrInitBootMarks().shadowBakeCompletedMs = nowMs();
      const cb = this._onBakeReady;
      this._onBakeReady = null;
      cb?.();
    };

    const ric =
      typeof window !== "undefined"
        ? (window as unknown as {
            requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
          }).requestIdleCallback
        : undefined;

    if (typeof ric === "function") {
      this._idleHandle = ric(trigger, { timeout: 140 });
    } else {
      this._timeoutHandle = setTimeout(trigger, 48);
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
