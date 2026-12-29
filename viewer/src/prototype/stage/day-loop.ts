/**
 * Project ERiDU — Deterministic Day-Loop Clock (`stage/day-loop.ts`)
 *
 * Phase-0 shared timing contract for Sprint 3.
 * Exact same pure functions drive:
 *   - Live interactive playback (`requestAnimationFrame`)
 *   - Offline 4K cinema deterministic frame stepping (`renderFrameAt(tSec)`)
 *   - Rewind & random-access seek (zero stale animations, zero frame jitter)
 *
 * Strictly pure, zero-DOM, zero-allocation.
 */

export const DEFAULT_DAY_LOOP_DURATION_SEC = 4.0;
const TWO_PI = Math.PI * 2;

export type DayLoopClockMode = "wall" | "fixed";

export interface DayLoopSnapshot {
  timeSec: number;
  loopDurationSec: number;
  phase01: number;
  cycleIndex: number;
  sweepAngleRad: number;
  paused: boolean;
  mode: DayLoopClockMode;
}

/**
 * Pure deterministic normalized phase in `[0, 1)` for absolute time `tSec`.
 * Identical across live playback, offline 4K cinema stepping, and random-access seeks.
 */
export function dayLoopPhase01(
  tSec: number,
  loopDurSec: number = DEFAULT_DAY_LOOP_DURATION_SEC,
): number {
  if (!Number.isFinite(tSec)) return 0;
  const dur = Number.isFinite(loopDurSec) && loopDurSec > 1e-6 ? loopDurSec : DEFAULT_DAY_LOOP_DURATION_SEC;
  const mod = ((tSec % dur) + dur) % dur;
  const p = mod / dur;
  // Guard floating-point edge where (-epsilon % dur) + dur === dur -> p === 1
  return p >= 1 || p < 0 ? 0 : p;
}

/**
 * Pure deterministic integer loop cycle index `floor(tSec / loopDurSec)`.
 */
export function dayLoopCycleIndex(
  tSec: number,
  loopDurSec: number = DEFAULT_DAY_LOOP_DURATION_SEC,
): number {
  if (!Number.isFinite(tSec)) return 0;
  const dur = Number.isFinite(loopDurSec) && loopDurSec > 1e-6 ? loopDurSec : DEFAULT_DAY_LOOP_DURATION_SEC;
  return Math.floor(tSec / dur);
}

/**
 * Normalized `[0, 1]` progress inside a sub-window `[start01, end01]` of a single day-loop phase.
 * Returns `0` for `phase01 <= start01`, `1` for `phase01 >= end01`.
 */
export function dayLoopWindow01(phase01: number, start01: number, end01: number): number {
  if (!Number.isFinite(phase01)) return 0;
  const span = end01 - start01;
  if (span <= 1e-6) return phase01 >= start01 ? 1 : 0;
  const u = (phase01 - start01) / span;
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  return u;
}

/**
 * Deterministic clockwise sweep angle in `[0, 2π)` for ME Floor Clock-Dials and radial sweeps.
 */
export function dayLoopSweepAngleRad(
  tSec: number,
  loopDurSec: number = DEFAULT_DAY_LOOP_DURATION_SEC,
): number {
  return dayLoopPhase01(tSec, loopDurSec) * TWO_PI;
}

/**
 * Wrap-aware deterministic impulse `[0, 1]` that peaks at `triggerPhase01`
 * and decays linearly to `0` over `decayWidth01` (wrapping cleanly across 1 -> 0).
 */
export function dayLoopPulse01(
  phase01: number,
  triggerPhase01: number,
  decayWidth01: number = 0.22,
): number {
  if (!Number.isFinite(phase01) || !Number.isFinite(triggerPhase01)) return 0;
  const width = Number.isFinite(decayWidth01) && decayWidth01 > 1e-6 ? decayWidth01 : 0.22;
  const p = ((phase01 % 1) + 1) % 1;
  const trig = ((triggerPhase01 % 1) + 1) % 1;
  const dt = (p - trig + 1) % 1;
  if (dt >= width) return 0;
  return 1 - dt / width;
}

/**
 * Deterministic staggered packet phase `[0, 1)` for a numbered packet/message within a day loop.
 * Uses a golden-ratio fractional offset so simultaneous messages separate cleanly without randomness.
 */
export function dayLoopStaggeredPhase01(
  tSec: number,
  slotIndex: number,
  loopDurSec: number = DEFAULT_DAY_LOOP_DURATION_SEC,
  speedMult: number = 1,
): number {
  const base = dayLoopPhase01(tSec * (Number.isFinite(speedMult) && speedMult > 0 ? speedMult : 1), loopDurSec);
  const offset = ((Math.max(0, Math.floor(slotIndex)) * 0.6180339887498949) % 1 + 1) % 1;
  const p = (base + offset) % 1;
  return p >= 1 || p < 0 ? 0 : p;
}

/**
 * Stateful, zero-allocation controller for interactive + cinema day-loop synchronization.
 * In `"fixed"` (cinema) mode, `setAbsoluteTime(tSec)` sets shot time directly; `advance()` is a no-op
 * unless explicitly called with `forceStep: true`.
 */
export class DayLoopClock {
  private _timeSec = 0;
  private _loopDurationSec: number;
  private _mode: DayLoopClockMode = "wall";
  private _paused = false;

  constructor(loopDurationSec: number = DEFAULT_DAY_LOOP_DURATION_SEC) {
    this._loopDurationSec =
      Number.isFinite(loopDurationSec) && loopDurationSec > 1e-6
        ? loopDurationSec
        : DEFAULT_DAY_LOOP_DURATION_SEC;
  }

  get timeSec(): number {
    return this._timeSec;
  }

  get loopDurationSec(): number {
    return this._loopDurationSec;
  }

  get mode(): DayLoopClockMode {
    return this._mode;
  }

  get paused(): boolean {
    return this._paused;
  }

  setLoopDuration(loopDurationSec: number): void {
    if (Number.isFinite(loopDurationSec) && loopDurationSec > 1e-6) {
      this._loopDurationSec = loopDurationSec;
    }
  }

  setMode(mode: DayLoopClockMode, timeSec?: number): void {
    this._mode = mode;
    if (timeSec !== undefined && Number.isFinite(timeSec)) {
      this._timeSec = timeSec;
    }
  }

  setPaused(paused: boolean): void {
    this._paused = paused;
  }

  /** Authoritative absolute shot-time assignment (used by cinema seeks and day resets). */
  setAbsoluteTime(tSec: number): void {
    if (Number.isFinite(tSec)) {
      this._timeSec = tSec;
    }
  }

  /** Reset clock cleanly to phase 0 (e.g., on day jump or rewind). */
  reset(): void {
    this._timeSec = 0;
  }

  /**
   * Advance clock by `dtSec` (clamped to `[0, 0.25]` in wall mode to avoid huge jumps on tab resume).
   * Returns current normalized phase in `[0, 1)`.
   */
  advance(dtSec: number, forceStep: boolean = false): number {
    if (Number.isFinite(dtSec) && dtSec > 0) {
      if (forceStep) {
        this._timeSec += dtSec;
      } else if (this._mode === "wall" && !this._paused) {
        this._timeSec += Math.min(0.25, dtSec);
      }
    }
    return this.phase01();
  }

  phase01(): number {
    return dayLoopPhase01(this._timeSec, this._loopDurationSec);
  }

  cycleIndex(): number {
    return dayLoopCycleIndex(this._timeSec, this._loopDurationSec);
  }

  sweepAngleRad(): number {
    return dayLoopSweepAngleRad(this._timeSec, this._loopDurationSec);
  }

  /** Zero-allocation snapshot writer when `out` is provided. */
  snapshot(out?: DayLoopSnapshot): DayLoopSnapshot {
    const phase01 = this.phase01();
    const cycleIndex = this.cycleIndex();
    const sweepAngleRad = phase01 * TWO_PI;
    if (out) {
      out.timeSec = this._timeSec;
      out.loopDurationSec = this._loopDurationSec;
      out.phase01 = phase01;
      out.cycleIndex = cycleIndex;
      out.sweepAngleRad = sweepAngleRad;
      out.paused = this._paused;
      out.mode = this._mode;
      return out;
    }
    return {
      timeSec: this._timeSec,
      loopDurationSec: this._loopDurationSec,
      phase01,
      cycleIndex,
      sweepAngleRad,
      paused: this._paused,
      mode: this._mode,
    };
  }
}

export function createDayLoopClock(loopDurationSec: number = DEFAULT_DAY_LOOP_DURATION_SEC): DayLoopClock {
  return new DayLoopClock(loopDurationSec);
}
