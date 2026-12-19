/**
 * OpenERiDU — Pure Zero-DOM Stage Transition Choreography
 *
 * Reversible single-phase cubic ease-in-out survey-plate choreography:
 *   - Master `phase ∈ [0, 1]`, 420 ms nominal duration (independent of simulation playback pause).
 *   - Reversing target mid-flight flips direction from the CURRENT phase (never snaps or restarts).
 *   - All non-City lenses (`agents`, `policies`, `signals`, `trade`, `awake`, `score`, `custom`)
 *     target full plate strength (`1.0`), so lens-to-lens transitions hold the survey plate without
 *     ever dipping back through City.
 *   - Building relief eases to 50% scale (70% landmarks) and city colour eases to the survey plate
 *     over 0–420 ms; sun shadows remain active (at 45% intensity in lenses, `disableShadows = false`).
 */

export const STAGE_TRANSITION_DURATION_MS = 420;
export const STAGE_HIDE_DECOR_THRESHOLD = 0.6;
export const STAGE_RIPPLE_LAG = 0.25;
export const STAGE_DEFAULT_RIPPLE_RADIUS = 160;

export const STAGE_TARGET_CITY = 0.0;
export const STAGE_TARGET_LENS = 1.0;
export const STAGE_TARGET_POLICIES = 1.0;
export const STAGE_TARGET_AGENTS = 1.0;

export const STAGE_TRACK_WINDOWS = {
  whiteout: [0.0, 1.0] as const,
  flatten: [0.0, 1.0] as const,
  prominence: [0.0, 1.0] as const,
  connections: [0.45, 1.0] as const,
} as const;

export interface StageTracks {
  /** Master normalized stage phase ∈ [0, 1]. */
  phase: number;
  /** Survey plate colour blend ∈ [0, 1] (0–420 ms cubic ease-in-out). */
  whiteout: number;
  /** Architectural 50%/70% relief scale blend ∈ [0, 1] (0–420 ms cubic ease-in-out). */
  flatten: number;
  /** Normalized lens prominence ∈ [0, 1] (no longer scales 3D avatars). */
  prominence: number;
  /** Overlay ink reveal track ∈ [0, 1]. */
  connections: number;
  /** True when phase >= 0.6 (hides street decor, smoke, crowds, carts and birds while keeping roofs & crowns). */
  hideDecor: boolean;
  /** Always false so sun shadows remain active at 45% strength through `shadow.intensity`. */
  disableShadows: boolean;
}

export function clamp01(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}

/** Smooth cubic ease-in-out on [0, 1]. */
export function cubicEaseInOut(u: number): number {
  const t = clamp01(u);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** C2-continuous Perlin quintic smootherstep: 6u^5 - 15u^4 + 10u^3 (kept exported for compatibility). */
export function quinticEase(u: number): number {
  const t = clamp01(u);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Evaluates a single cubic ease-in-out track on [start, end] from master phase ∈ [0, 1]. */
export function evalStageTrack(phase: number, start: number, end: number): number {
  const span = end - start;
  if (span <= 0) return phase >= end ? 1 : 0;
  return cubicEaseInOut((phase - start) / span);
}

/** Evaluates all choreography tracks and threshold gates for a given master phase. */
export function evalStageTracks(phase: number, out?: StageTracks): StageTracks {
  const p = clamp01(phase);
  const target: StageTracks = out ?? {
    phase: 0,
    whiteout: 0,
    flatten: 0,
    prominence: 0,
    connections: 0,
    hideDecor: false,
    disableShadows: false,
  };
  target.phase = p;
  target.whiteout = evalStageTrack(p, STAGE_TRACK_WINDOWS.whiteout[0], STAGE_TRACK_WINDOWS.whiteout[1]);
  target.flatten = evalStageTrack(p, STAGE_TRACK_WINDOWS.flatten[0], STAGE_TRACK_WINDOWS.flatten[1]);
  target.prominence = evalStageTrack(p, STAGE_TRACK_WINDOWS.prominence[0], STAGE_TRACK_WINDOWS.prominence[1]);
  target.connections = evalStageTrack(p, STAGE_TRACK_WINDOWS.connections[0], STAGE_TRACK_WINDOWS.connections[1]);
  target.hideDecor = p >= STAGE_HIDE_DECOR_THRESHOLD;
  target.disableShadows = false;
  return target;
}

/**
 * Evaluates per-building radial ripple flatten factor from the global flatten track:
 *   `t_i = clamp((flattenTrack - lag * clamp(distXZ / R, 0, 1)) / (1 - lag), 0, 1)`
 * Guarantees exact 0 at flattenTrack=0 and exact 1 at flattenTrack=1 across the entire city.
 */
export function evalRadialRipple(
  flattenTrack: number,
  distXZ: number,
  rippleRadius: number = STAGE_DEFAULT_RIPPLE_RADIUS,
  rippleLag: number = STAGE_RIPPLE_LAG,
): number {
  const track = clamp01(flattenTrack);
  const lag = Math.max(0, Math.min(0.85, rippleLag));
  if (lag <= 1e-5 || rippleRadius <= 1e-4) return track;
  const dNorm = clamp01(Math.max(0, distXZ) / rippleRadius);
  const denom = Math.max(1e-4, 1 - lag);
  const raw = clamp01((track - lag * dNorm) / denom);
  return raw * raw * (3 - 2 * raw);
}

/** Maps an InfoView string to its canonical master `uStage` target phase (`0.0` for City, `1.0` for all lenses). */
export function stageTargetForView(view: string): number {
  if (!view || view === "city") return STAGE_TARGET_CITY;
  return STAGE_TARGET_LENS;
}

/**
 * Imperative, zero-DOM, zero-React-commit stage phase state machine.
 * Driven by real frame dtMs so transitions run smoothly even when simulation playback is paused,
 * and can also be set deterministically for offline 4K cinema frame stepping.
 */
export class StageTransitionMachine {
  private _phase = 0;
  private _target = 0;
  private _durationMs: number;
  private _direction: -1 | 0 | 1 = 0;
  private _rippleLag = STAGE_RIPPLE_LAG;
  private readonly _tracks: StageTracks = evalStageTracks(0);

  constructor(initialPhase = 0, durationMs = STAGE_TRANSITION_DURATION_MS) {
    this._durationMs = Math.max(1, durationMs);
    this._phase = clamp01(initialPhase);
    this._target = this._phase;
    this._rippleLag = this.computeEffectiveRippleLag();
    evalStageTracks(this._phase, this._tracks);
  }

  get phase(): number {
    return this._phase;
  }

  get target(): number {
    return this._target;
  }

  get durationMs(): number {
    return this._durationMs;
  }

  get direction(): -1 | 0 | 1 {
    return this._direction;
  }

  get isTransitioning(): boolean {
    return Math.abs(this._target - this._phase) > 1e-6;
  }

  /** Effective radial ripple lag ∈ [0, STAGE_RIPPLE_LAG]. */
  get effectiveRippleLag(): number {
    return this._rippleLag;
  }

  /** Preallocated live tracks snapshot (zero per-frame allocations). */
  get tracks(): Readonly<StageTracks> {
    return this._tracks;
  }

  /** Sets a new target phase. Reversing mid-flight continues smoothly from the current phase without resetting. */
  setTarget(targetPhase: number, immediate = false): boolean {
    const nextTarget = clamp01(targetPhase);
    if (immediate) {
      return this.setPhaseImmediate(nextTarget);
    }
    const changed = Math.abs(nextTarget - this._target) > 1e-6;
    this._target = nextTarget;
    const delta = this._target - this._phase;
    this._direction = Math.abs(delta) <= 1e-6 ? 0 : delta > 0 ? 1 : -1;
    this._rippleLag = this.computeEffectiveRippleLag();
    return changed;
  }

  /** Deterministic jump to an exact phase (cinema stepping / tests / instant restore). */
  setPhaseImmediate(phase: number): boolean {
    const clamped = clamp01(phase);
    const changed = Math.abs(clamped - this._phase) > 1e-6 || Math.abs(clamped - this._target) > 1e-6;
    this._phase = clamped;
    this._target = clamped;
    this._direction = 0;
    this._rippleLag = this.computeEffectiveRippleLag();
    evalStageTracks(this._phase, this._tracks);
    return changed;
  }

  /**
   * Advances phase toward target by real wall-clock `dtMs`.
   * Works identically when simulation playback is paused.
   * Returns true if uniforms need updating this frame.
   */
  step(dtMs: number): boolean {
    const delta = this._target - this._phase;
    if (Math.abs(delta) <= 1e-6) {
      if (this._phase !== this._target || this._direction !== 0) {
        this._phase = this._target;
        this._direction = 0;
        this._rippleLag = this.computeEffectiveRippleLag();
        evalStageTracks(this._phase, this._tracks);
        return true;
      }
      return false;
    }

    const safeDt = Number.isFinite(dtMs) && dtMs > 0 ? Math.min(dtMs, 100) : 0;
    if (safeDt <= 0) return false;

    const maxStep = safeDt / this._durationMs;
    if (Math.abs(delta) <= maxStep) {
      this._phase = this._target;
      this._direction = 0;
    } else {
      const dir: -1 | 1 = delta > 0 ? 1 : -1;
      this._direction = dir;
      this._phase = clamp01(this._phase + dir * maxStep);
    }

    this._rippleLag = this.computeEffectiveRippleLag();
    evalStageTracks(this._phase, this._tracks);
    return true;
  }

  /**
   * Full endpoints (target === 0 or target === 1) use the radial ripple lag during the sweep
   * because the ripple naturally reaches exact 0 at track=0 and exact 1 at track=1 everywhere.
   * For any intermediate target, lag relaxes smoothly to 0 on arrival.
   */
  private computeEffectiveRippleLag(): number {
    if (this._target <= 1e-4 || this._target >= 1 - 1e-4) {
      return STAGE_RIPPLE_LAG;
    }
    const rem = Math.abs(this._target - this._phase);
    const settleBand = 0.12;
    const blend = clamp01(rem / settleBand);
    return STAGE_RIPPLE_LAG * blend;
  }
}
