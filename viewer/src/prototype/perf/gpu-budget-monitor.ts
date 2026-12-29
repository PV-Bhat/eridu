/**
 * Project ERiDU — Sprint 7 Zero-Allocation Runtime GPU Budget & Shader-Leak Monitor
 *
 * Designed for interactive 60 FPS telemetry, Studio diagnostics, and headless Edge CDP gates:
 *   - Fixed-capacity TypedArray ring buffers (`Float64Array` / `Uint32Array`) allocated ONCE
 *     in the constructor — steady-state `recordFrame()`, `recordRendererFrame()`, and
 *     preset-switch tracking perform ZERO heap allocations per frame.
 *   - Computes exact rolling window frame-time statistics (`median`, `p95`, `p99`, `max`,
 *     `mean`, `fpsMedian`) using a pre-allocated scratch TypedArray (`sortScratch`).
 *   - Tracks WebGL draw budget (`drawCalls`, `triangles`, `programs`, `geometries`, `textures`),
 *     steady-state baseline drift, and a strict shader-program delta leak detector across
 *     atmosphere/lens preset switches asserting `deltaPrograms === 0` and max frame `<= 50ms`.
 *   - Publishes a clean JSON-serializable snapshot onto `window.__ERIDU_PERF__.gpuBudget`
 *     without mutating existing `boot` or `programAudit` entries.
 */

export interface RendererInfoLike {
  readonly render?: {
    readonly calls?: number;
    readonly triangles?: number;
  };
  readonly memory?: {
    readonly geometries?: number;
    readonly textures?: number;
  };
  readonly programs?: { readonly length: number } | null;
}

export interface GpuBudgetThresholds {
  /** Dev-GPU interactive median frame-time target (`18.18ms` ~= 55 FPS). */
  readonly devTargetFrameMs: number;
  /** Integrated-GPU median frame-time target (`33.33ms` ~= 30 FPS). */
  readonly integratedTargetFrameMs: number;
  /** Arrival / interactive smoothness frame gap threshold (`34ms`). */
  readonly maxFrameGapMs: number;
  /** Rapid preset-switch worst-frame ceiling (`50ms`, Fable §7 gate). */
  readonly presetSwitchMaxFrameMs: number;
  /** Maximum permitted new compiled shader programs during a preset switch (`0`). */
  readonly maxPresetSwitchProgramDelta: number;
  /** Draw-call budget ceiling for v12.3.4 overview freeze target (`250`, Opus §B7). */
  readonly maxDrawCalls: number;
  /** Triangle budget ceiling for v12.3.4 overview freeze target (`900_000`, Opus §B7). */
  readonly maxTriangles: number;
}

export const DEFAULT_GPU_BUDGET_THRESHOLDS: Readonly<GpuBudgetThresholds> = {
  devTargetFrameMs: 18.18,
  integratedTargetFrameMs: 33.33,
  maxFrameGapMs: 34,
  presetSwitchMaxFrameMs: 50,
  maxPresetSwitchProgramDelta: 0,
  maxDrawCalls: 250,
  maxTriangles: 900_000,
};

export interface PresetSwitchRecord {
  readonly fromPreset: string;
  readonly toPreset: string;
  readonly programsBefore: number;
  readonly programsAfter: number;
  readonly deltaPrograms: number;
  readonly maxFrameMs: number;
  readonly leaked: boolean;
  readonly frameSpike: boolean;
  readonly tsMs: number;
}

export interface GpuResourceSnapshot {
  readonly drawCalls: number;
  readonly triangles: number;
  readonly programs: number;
  readonly geometries: number;
  readonly textures: number;
}

export interface GpuBaselineDrift {
  readonly marked: boolean;
  readonly deltaPrograms: number;
  readonly deltaGeometries: number;
  readonly deltaTextures: number;
}

export interface FrameTimeStats {
  readonly sampleCount: number;
  readonly totalFrames: number;
  readonly lastMs: number;
  readonly meanMs: number;
  readonly medianMs: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly maxMs: number;
  readonly peakEverMs: number;
  readonly fpsMedian: number;
  readonly fpsP95: number;
  readonly framesOver18ms: number;
  readonly framesOver34ms: number;
  readonly framesOver50ms: number;
  readonly maxConsecutiveSlowFrames: number;
}

export interface PresetSwitchAudit {
  readonly switchCount: number;
  readonly leakCount: number;
  readonly totalProgramDelta: number;
  readonly maxProgramDelta: number;
  readonly maxSwitchFrameMs: number;
  readonly frameSpikeCount: number;
  readonly pass: boolean;
  readonly recent: PresetSwitchRecord[];
}

export interface GpuBudgetStatus {
  readonly devFpsOk: boolean;
  readonly integratedFpsOk: boolean;
  readonly drawCallsOk: boolean;
  readonly trianglesOk: boolean;
  readonly presetSwitchZeroLeak: boolean;
  readonly presetSwitchFrameBudgetOk: boolean;
  readonly overallPass: boolean;
}

export interface GpuBudgetSnapshot {
  readonly version: 1;
  readonly capturedAtMs: number;
  readonly capacity: number;
  readonly frameTime: FrameTimeStats;
  readonly current: GpuResourceSnapshot;
  readonly peaks: GpuResourceSnapshot;
  readonly windowAvg: {
    readonly drawCalls: number;
    readonly triangles: number;
  };
  readonly baselineDrift: GpuBaselineDrift;
  readonly presetSwitches: PresetSwitchAudit;
  readonly thresholds: GpuBudgetThresholds;
  readonly status: GpuBudgetStatus;
}

export interface GpuBudgetMonitorOptions {
  /** Ring buffer window size in frames (default `240` = 4s @ 60 FPS). */
  readonly capacity?: number;
  /** Preset switch history ring size (default `32`). */
  readonly switchHistoryCapacity?: number;
  /** Override any live budget thresholds. */
  readonly thresholds?: Partial<GpuBudgetThresholds>;
  /** Optional clock override for deterministic tests. */
  readonly now?: () => number;
}

function defaultNowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function clampNonNeg(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function clampNonNegInt(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Computes exact nearest-rank percentile from a sorted `Float64Array` slice `[0, count)`
 * with zero heap allocations.
 */
function percentileSorted(sorted: Float64Array, count: number, q: number): number {
  if (count <= 0) return 0;
  if (count === 1) return sorted[0]!;
  if (q === 0.5) {
    const mid = count >>> 1;
    return (count & 1) === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) * 0.5;
  }
  const idx = Math.min(count - 1, Math.max(0, Math.ceil(count * q) - 1));
  return sorted[idx]!;
}

/**
 * Zero-allocation ring-buffer GPU & frame-time budget monitor for Open Eridu / Project ERiDU.
 */
export class GpuBudgetMonitor {
  readonly capacity: number;
  readonly switchCapacity: number;
  readonly thresholds: GpuBudgetThresholds;

  private readonly nowFn: () => number;

  // Fixed TypedArray ring buffers (allocated once in constructor)
  private readonly frameMsRing: Float64Array;
  private readonly drawCallsRing: Uint32Array;
  private readonly trianglesRing: Uint32Array;
  private readonly programsRing: Uint32Array;
  private readonly geometriesRing: Uint32Array;
  private readonly texturesRing: Uint32Array;
  private readonly sortScratch: Float64Array;

  // Frame cursor & running counters
  private head = 0;
  private sampleCount = 0;
  private totalFrames = 0;
  private lastFrameMs = 0;
  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private lastPrograms = 0;
  private lastGeometries = 0;
  private lastTextures = 0;

  private peakEverFrameMs = 0;
  private peakDrawCalls = 0;
  private peakTriangles = 0;
  private peakPrograms = 0;
  private peakGeometries = 0;
  private peakTextures = 0;

  private framesOver18ms = 0;
  private framesOver34ms = 0;
  private framesOver50ms = 0;
  private consecutiveSlowFrames = 0;
  private maxConsecutiveSlowFrames = 0;

  // Steady-state baseline tracking (for drift/leak detection over playback)
  private baselineMarked = false;
  private baselinePrograms = 0;
  private baselineGeometries = 0;
  private baselineTextures = 0;

  // Fixed-capacity preset switch ring buffers (zero allocation on switch)
  private readonly swFromPreset: string[];
  private readonly swToPreset: string[];
  private readonly swProgramsBefore: Int32Array;
  private readonly swProgramsAfter: Int32Array;
  private readonly swDeltaPrograms: Int32Array;
  private readonly swMaxFrameMs: Float64Array;
  private readonly swTsMs: Float64Array;
  private swHead = 0;
  private swCount = 0;
  private swTotalCount = 0;
  private swLeakCount = 0;
  private swTotalProgramDelta = 0;
  private swMaxProgramDelta = 0;
  private swMaxFrameMsEver = 0;
  private swFrameSpikeCount = 0;

  // In-flight preset switch transaction state
  private activeSwitch = false;
  private activeSwitchFrom = "";
  private activeSwitchTo = "";
  private activeSwitchProgramsBefore = 0;
  private activeSwitchMaxFrameMs = 0;
  private activeSwitchStartTs = 0;

  // Reusable mutable stat cache for zero-allocation steady-state reads
  private readonly scratchStats = {
    meanMs: 0,
    medianMs: 0,
    p95Ms: 0,
    p99Ms: 0,
    maxMs: 0,
    avgDrawCalls: 0,
    avgTriangles: 0,
  };

  constructor(options: GpuBudgetMonitorOptions = {}) {
    this.capacity = Math.max(16, Math.floor(options.capacity ?? 240));
    this.switchCapacity = Math.max(4, Math.floor(options.switchHistoryCapacity ?? 32));
    this.thresholds = {
      ...DEFAULT_GPU_BUDGET_THRESHOLDS,
      ...options.thresholds,
    };
    this.nowFn = options.now ?? defaultNowMs;

    this.frameMsRing = new Float64Array(this.capacity);
    this.drawCallsRing = new Uint32Array(this.capacity);
    this.trianglesRing = new Uint32Array(this.capacity);
    this.programsRing = new Uint32Array(this.capacity);
    this.geometriesRing = new Uint32Array(this.capacity);
    this.texturesRing = new Uint32Array(this.capacity);
    this.sortScratch = new Float64Array(this.capacity);

    this.swFromPreset = new Array<string>(this.switchCapacity).fill("");
    this.swToPreset = new Array<string>(this.switchCapacity).fill("");
    this.swProgramsBefore = new Int32Array(this.switchCapacity);
    this.swProgramsAfter = new Int32Array(this.switchCapacity);
    this.swDeltaPrograms = new Int32Array(this.switchCapacity);
    this.swMaxFrameMs = new Float64Array(this.switchCapacity);
    this.swTsMs = new Float64Array(this.switchCapacity);
  }

  /**
   * Hot-path zero-allocation frame sample ingestion.
   * Writes directly into pre-allocated TypedArray ring buffers with zero object allocation.
   */
  recordFrame(
    frameMs: number,
    drawCalls: number,
    triangles: number,
    programs: number,
    geometries: number,
    textures: number,
  ): void {
    const dt = clampNonNeg(frameMs);
    const dc = clampNonNegInt(drawCalls);
    const tri = clampNonNegInt(triangles);
    const prg = clampNonNegInt(programs);
    const geo = clampNonNegInt(geometries);
    const tex = clampNonNegInt(textures);

    const idx = this.head;
    this.frameMsRing[idx] = dt;
    this.drawCallsRing[idx] = dc;
    this.trianglesRing[idx] = tri;
    this.programsRing[idx] = prg;
    this.geometriesRing[idx] = geo;
    this.texturesRing[idx] = tex;

    this.head = idx + 1 >= this.capacity ? 0 : idx + 1;
    if (this.sampleCount < this.capacity) {
      this.sampleCount++;
    }
    this.totalFrames++;

    this.lastFrameMs = dt;
    this.lastDrawCalls = dc;
    this.lastTriangles = tri;
    this.lastPrograms = prg;
    this.lastGeometries = geo;
    this.lastTextures = tex;

    if (dt > this.peakEverFrameMs) this.peakEverFrameMs = dt;
    if (dc > this.peakDrawCalls) this.peakDrawCalls = dc;
    if (tri > this.peakTriangles) this.peakTriangles = tri;
    if (prg > this.peakPrograms) this.peakPrograms = prg;
    if (geo > this.peakGeometries) this.peakGeometries = geo;
    if (tex > this.peakTextures) this.peakTextures = tex;

    if (dt > this.thresholds.devTargetFrameMs) this.framesOver18ms++;
    if (dt > this.thresholds.maxFrameGapMs) {
      this.framesOver34ms++;
      this.consecutiveSlowFrames++;
      if (this.consecutiveSlowFrames > this.maxConsecutiveSlowFrames) {
        this.maxConsecutiveSlowFrames = this.consecutiveSlowFrames;
      }
    } else {
      this.consecutiveSlowFrames = 0;
    }
    if (dt > this.thresholds.presetSwitchMaxFrameMs) this.framesOver50ms++;

    if (this.activeSwitch && dt > this.activeSwitchMaxFrameMs) {
      this.activeSwitchMaxFrameMs = dt;
    }
  }

  /** Convenience zero-allocation ingestion straight from Three.js `renderer.info`. */
  recordRendererFrame(frameMs: number, info: RendererInfoLike | null | undefined): void {
    const dc = info?.render?.calls ?? 0;
    const tri = info?.render?.triangles ?? 0;
    const prg = info?.programs?.length ?? 0;
    const geo = info?.memory?.geometries ?? 0;
    const tex = info?.memory?.textures ?? 0;
    this.recordFrame(frameMs, dc, tri, prg, geo, tex);
  }

  /** Records the steady-state resource baseline (after boot prewarm) to track drift. */
  markSteadyStateBaseline(
    programs = this.lastPrograms,
    geometries = this.lastGeometries,
    textures = this.lastTextures,
  ): void {
    this.baselineMarked = true;
    this.baselinePrograms = clampNonNegInt(programs);
    this.baselineGeometries = clampNonNegInt(geometries);
    this.baselineTextures = clampNonNegInt(textures);
  }

  /** Begins tracking an atmosphere/lens preset switch transaction (`deltaPrograms === 0` gate). */
  beginPresetSwitch(
    fromPreset: string,
    toPreset: string,
    programsBefore = this.lastPrograms,
    tsMs = this.nowFn(),
  ): void {
    this.activeSwitch = true;
    this.activeSwitchFrom = fromPreset;
    this.activeSwitchTo = toPreset;
    this.activeSwitchProgramsBefore = clampNonNegInt(programsBefore);
    this.activeSwitchMaxFrameMs = 0;
    this.activeSwitchStartTs = tsMs;
  }

  /** Completes an in-flight preset switch and returns the recorded `deltaPrograms`. */
  endPresetSwitch(programsAfter = this.lastPrograms, tsMs = this.nowFn()): number {
    if (!this.activeSwitch) return 0;
    const from = this.activeSwitchFrom;
    const to = this.activeSwitchTo;
    const before = this.activeSwitchProgramsBefore;
    const maxMs = this.activeSwitchMaxFrameMs;
    const stamp = Number.isFinite(tsMs) ? tsMs : this.activeSwitchStartTs;
    this.activeSwitch = false;
    return this.recordPresetSwitch(from, to, before, programsAfter, maxMs, stamp);
  }

  /**
   * Records a completed preset switch directly into pre-allocated ring buffers (zero allocation).
   * Returns `deltaPrograms = programsAfter - programsBefore`.
   */
  recordPresetSwitch(
    fromPreset: string,
    toPreset: string,
    programsBefore: number,
    programsAfter: number,
    maxFrameMs = 0,
    tsMs = this.nowFn(),
  ): number {
    const before = clampNonNegInt(programsBefore);
    const after = clampNonNegInt(programsAfter);
    const delta = after - before;
    const framePeak = clampNonNeg(maxFrameMs);

    const idx = this.swHead;
    this.swFromPreset[idx] = fromPreset;
    this.swToPreset[idx] = toPreset;
    this.swProgramsBefore[idx] = before;
    this.swProgramsAfter[idx] = after;
    this.swDeltaPrograms[idx] = delta;
    this.swMaxFrameMs[idx] = framePeak;
    this.swTsMs[idx] = Number.isFinite(tsMs) ? tsMs : 0;

    this.swHead = idx + 1 >= this.switchCapacity ? 0 : idx + 1;
    if (this.swCount < this.switchCapacity) {
      this.swCount++;
    }
    this.swTotalCount++;

    if (delta > this.thresholds.maxPresetSwitchProgramDelta) {
      this.swLeakCount++;
      this.swTotalProgramDelta += delta;
    }
    if (delta > this.swMaxProgramDelta) {
      this.swMaxProgramDelta = delta;
    }
    if (framePeak > this.swMaxFrameMsEver) {
      this.swMaxFrameMsEver = framePeak;
    }
    if (framePeak > this.thresholds.presetSwitchMaxFrameMs) {
      this.swFrameSpikeCount++;
    }
    return delta;
  }

  /** Resets all counters and ring buffers in place without reallocating TypedArrays. */
  reset(): void {
    this.frameMsRing.fill(0);
    this.drawCallsRing.fill(0);
    this.trianglesRing.fill(0);
    this.programsRing.fill(0);
    this.geometriesRing.fill(0);
    this.texturesRing.fill(0);
    this.sortScratch.fill(0);

    this.head = 0;
    this.sampleCount = 0;
    this.totalFrames = 0;
    this.lastFrameMs = 0;
    this.lastDrawCalls = 0;
    this.lastTriangles = 0;
    this.lastPrograms = 0;
    this.lastGeometries = 0;
    this.lastTextures = 0;

    this.peakEverFrameMs = 0;
    this.peakDrawCalls = 0;
    this.peakTriangles = 0;
    this.peakPrograms = 0;
    this.peakGeometries = 0;
    this.peakTextures = 0;

    this.framesOver18ms = 0;
    this.framesOver34ms = 0;
    this.framesOver50ms = 0;
    this.consecutiveSlowFrames = 0;
    this.maxConsecutiveSlowFrames = 0;

    this.baselineMarked = false;
    this.baselinePrograms = 0;
    this.baselineGeometries = 0;
    this.baselineTextures = 0;

    this.swFromPreset.fill("");
    this.swToPreset.fill("");
    this.swProgramsBefore.fill(0);
    this.swProgramsAfter.fill(0);
    this.swDeltaPrograms.fill(0);
    this.swMaxFrameMs.fill(0);
    this.swTsMs.fill(0);
    this.swHead = 0;
    this.swCount = 0;
    this.swTotalCount = 0;
    this.swLeakCount = 0;
    this.swTotalProgramDelta = 0;
    this.swMaxProgramDelta = 0;
    this.swMaxFrameMsEver = 0;
    this.swFrameSpikeCount = 0;

    this.activeSwitch = false;
    this.activeSwitchFrom = "";
    this.activeSwitchTo = "";
    this.activeSwitchProgramsBefore = 0;
    this.activeSwitchMaxFrameMs = 0;
    this.activeSwitchStartTs = 0;
  }

  /**
   * Computes rolling window frame-time quantiles into `this.scratchStats` using
   * `this.sortScratch` in place (ZERO heap allocations).
   */
  computeWindowStatsInPlace(): Readonly<typeof this.scratchStats> {
    const n = this.sampleCount;
    if (n === 0) {
      this.scratchStats.meanMs = 0;
      this.scratchStats.medianMs = 0;
      this.scratchStats.p95Ms = 0;
      this.scratchStats.p99Ms = 0;
      this.scratchStats.maxMs = 0;
      this.scratchStats.avgDrawCalls = 0;
      this.scratchStats.avgTriangles = 0;
      return this.scratchStats;
    }

    let sumMs = 0;
    let sumDc = 0;
    let sumTri = 0;
    const start = n < this.capacity ? 0 : this.head;
    for (let i = 0; i < n; i++) {
      const idx = start + i >= this.capacity ? start + i - this.capacity : start + i;
      const ms = this.frameMsRing[idx]!;
      this.sortScratch[i] = ms;
      sumMs += ms;
      sumDc += this.drawCallsRing[idx]!;
      sumTri += this.trianglesRing[idx]!;
    }

    // In-place numeric sort on pre-allocated Float64Array subarray (zero allocations)
    const view = this.sortScratch.subarray(0, n);
    view.sort();

    this.scratchStats.meanMs = sumMs / n;
    this.scratchStats.medianMs = percentileSorted(view, n, 0.5);
    this.scratchStats.p95Ms = percentileSorted(view, n, 0.95);
    this.scratchStats.p99Ms = percentileSorted(view, n, 0.99);
    this.scratchStats.maxMs = view[n - 1]!;
    this.scratchStats.avgDrawCalls = sumDc / n;
    this.scratchStats.avgTriangles = sumTri / n;
    return this.scratchStats;
  }

  /** True when zero shader program leaks and zero >50ms frame spikes occurred across preset switches. */
  isPresetSwitchClean(): boolean {
    return this.swLeakCount === 0 && this.swFrameSpikeCount === 0;
  }

  /** Produces a clean, JSON-serializable snapshot for Studio diagnostics and Edge CDP verification. */
  snapshot(): GpuBudgetSnapshot {
    const s = this.computeWindowStatsInPlace();
    const medianMs = round2(s.medianMs);
    const p95Ms = round2(s.p95Ms);
    const p99Ms = round2(s.p99Ms);
    const maxMs = round2(s.maxMs);
    const fpsMedian = s.medianMs > 0 ? round2(1000 / s.medianMs) : 0;
    const fpsP95 = s.p95Ms > 0 ? round2(1000 / s.p95Ms) : 0;

    const recent: PresetSwitchRecord[] = [];
    const swStart = this.swCount < this.switchCapacity ? 0 : this.swHead;
    for (let i = 0; i < this.swCount; i++) {
      const idx = swStart + i >= this.switchCapacity ? swStart + i - this.switchCapacity : swStart + i;
      const delta = this.swDeltaPrograms[idx]!;
      const peakMs = round2(this.swMaxFrameMs[idx]!);
      recent.push({
        fromPreset: this.swFromPreset[idx]!,
        toPreset: this.swToPreset[idx]!,
        programsBefore: this.swProgramsBefore[idx]!,
        programsAfter: this.swProgramsAfter[idx]!,
        deltaPrograms: delta,
        maxFrameMs: peakMs,
        leaked: delta > this.thresholds.maxPresetSwitchProgramDelta,
        frameSpike: peakMs > this.thresholds.presetSwitchMaxFrameMs,
        tsMs: round2(this.swTsMs[idx]!),
      });
    }

    const devFpsOk = this.sampleCount === 0 || s.medianMs <= this.thresholds.devTargetFrameMs;
    const integratedFpsOk = this.sampleCount === 0 || s.medianMs <= this.thresholds.integratedTargetFrameMs;
    const drawCallsOk = this.peakDrawCalls <= this.thresholds.maxDrawCalls;
    const trianglesOk = this.peakTriangles <= this.thresholds.maxTriangles;
    const presetSwitchZeroLeak = this.swLeakCount === 0;
    const presetSwitchFrameBudgetOk = this.swFrameSpikeCount === 0;

    return {
      version: 1,
      capturedAtMs: round2(this.nowFn()),
      capacity: this.capacity,
      frameTime: {
        sampleCount: this.sampleCount,
        totalFrames: this.totalFrames,
        lastMs: round2(this.lastFrameMs),
        meanMs: round2(s.meanMs),
        medianMs,
        p95Ms,
        p99Ms,
        maxMs,
        peakEverMs: round2(this.peakEverFrameMs),
        fpsMedian,
        fpsP95,
        framesOver18ms: this.framesOver18ms,
        framesOver34ms: this.framesOver34ms,
        framesOver50ms: this.framesOver50ms,
        maxConsecutiveSlowFrames: this.maxConsecutiveSlowFrames,
      },
      current: {
        drawCalls: this.lastDrawCalls,
        triangles: this.lastTriangles,
        programs: this.lastPrograms,
        geometries: this.lastGeometries,
        textures: this.lastTextures,
      },
      peaks: {
        drawCalls: this.peakDrawCalls,
        triangles: this.peakTriangles,
        programs: this.peakPrograms,
        geometries: this.peakGeometries,
        textures: this.peakTextures,
      },
      windowAvg: {
        drawCalls: round2(s.avgDrawCalls),
        triangles: Math.round(s.avgTriangles),
      },
      baselineDrift: {
        marked: this.baselineMarked,
        deltaPrograms: this.baselineMarked ? this.lastPrograms - this.baselinePrograms : 0,
        deltaGeometries: this.baselineMarked ? this.lastGeometries - this.baselineGeometries : 0,
        deltaTextures: this.baselineMarked ? this.lastTextures - this.baselineTextures : 0,
      },
      presetSwitches: {
        switchCount: this.swTotalCount,
        leakCount: this.swLeakCount,
        totalProgramDelta: this.swTotalProgramDelta,
        maxProgramDelta: this.swMaxProgramDelta,
        maxSwitchFrameMs: round2(this.swMaxFrameMsEver),
        frameSpikeCount: this.swFrameSpikeCount,
        pass: presetSwitchZeroLeak && presetSwitchFrameBudgetOk,
        recent,
      },
      thresholds: { ...this.thresholds },
      status: {
        devFpsOk,
        integratedFpsOk,
        drawCallsOk,
        trianglesOk,
        presetSwitchZeroLeak,
        presetSwitchFrameBudgetOk,
        overallPass:
          integratedFpsOk &&
          drawCallsOk &&
          trianglesOk &&
          presetSwitchZeroLeak &&
          presetSwitchFrameBudgetOk,
      },
    };
  }

  /**
   * Exports the latest snapshot and a live `getGpuBudgetSnapshot()` getter onto
   * `window.__ERIDU_PERF__` (preserving existing `boot` and `programAudit` keys).
   */
  publishToGlobal(targetObj?: Record<string, unknown>): GpuBudgetSnapshot {
    const snap = this.snapshot();
    const host = (targetObj ??
      (typeof window !== "undefined" ? window : globalThis)) as Record<string, unknown>;
    let perf = host.__ERIDU_PERF__ as Record<string, unknown> | undefined;
    if (!perf || typeof perf !== "object") {
      perf = {};
      host.__ERIDU_PERF__ = perf;
    }
    perf.gpuBudget = snap;
    perf.getGpuBudgetSnapshot = () => this.snapshot();
    return snap;
  }
}

export function createGpuBudgetMonitor(options?: GpuBudgetMonitorOptions): GpuBudgetMonitor {
  return new GpuBudgetMonitor(options);
}
