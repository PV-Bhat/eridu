/**
 * Project ERiDU — Pure Director State Machine
 *
 * Orchestrates automated camera choreography, beat deduplication, speed gating,
 * dwell/cooldown pacing, and immediate user yield.
 *
 * Modes:
 *   - "director": autonomous cuts driven by ranked `StoryBeat` salience
 *   - "follow":   tracks a selected citizen without auto-cutting away
 *   - "free":     user has full manual camera control
 */

import type { BeatFocus, StoryBeat } from "./story-beats";
import type { StoryboardCustomFilter } from "./storyboard";
import type { AtmospherePreset, InfoView } from "./types";

export type DirectorMode = "director" | "follow" | "free";

export interface BeatVisualChoreography {
  recommendedView: InfoView;
  recommendedFilter: StoryboardCustomFilter | null;
  curtainSweep: { from: number; to: number; rightView: InfoView } | null;
  atmosphereHint?: AtmospherePreset;
}

export interface DirectorShot {
  id: string;
  beatId: string;
  day: number;
  focus: BeatFocus;
  durationMs: number;
  ease: "glide" | "cut";
  dwellMs: number;
  orbitDegPerSec: number;
  title: string;
  line: string;
  recommendedView?: InfoView;
  recommendedFilter?: StoryboardCustomFilter | null;
  curtainSweep?: { from: number; to: number; rightView: InfoView } | null;
  atmosphereHint?: AtmospherePreset;
}

export interface DirectorState {
  mode: DirectorMode;
  speed: number;
  playing: boolean;
  reducedMotion: boolean;
  /** When true, attach layer/filter/curtain/atmosphere hints to emitted DirectorShots. */
  choreographLayers?: boolean;
  /** Timestamp until which Director/Follow yields to manual user camera input. */
  yieldUntilMs: number;
  /** Timestamp of the most recent automated camera cut. */
  lastCutMs: number;
  /** Timestamp when current shot dwell completes. */
  dwellUntilMs: number;
  /** Salience of the shot currently on screen (used for preemption checks). */
  currentShotSalience: number;
  /** Latest simulation day observed (used to expire stale pending beats). */
  currentDay: number;
  /** Best gated beat waiting for dwell/cooldown clearance. */
  pending: { beat: StoryBeat; enqueuedMs: number } | null;
  /** Whether the Director is currently holding an establishing fallback shot. */
  atEstablishing: boolean;
  /** Followed agent seat when `mode === "follow"`. */
  followSeat: string | null;
  /** Seen beat IDs for dedupe across repeated frame evaluations. */
  seenBeatIds: ReadonlySet<string>;
}

export type DirectorEvent =
  | { type: "beats"; beats: readonly StoryBeat[] }
  | { type: "user_input" }
  | { type: "set_mode"; mode: DirectorMode; followSeat?: string | null }
  | { type: "set_speed"; speed: number }
  | { type: "set_playing"; playing: boolean }
  | { type: "set_reduced_motion"; reducedMotion: boolean }
  | { type: "set_choreograph_layers"; enabled: boolean }
  | { type: "tick"; day?: number }
  | { type: "reset" };

export interface DirectorStepResult {
  state: DirectorState;
  shot?: DirectorShot;
  chronicleBeats: StoryBeat[];
  /** Non-zero while yielded to user input (for "Director resumes in Xs (D)"). */
  yieldRemainingSec: number;
}

export const DIRECTOR_MIN_DWELL_MS = 5_000;
export const DIRECTOR_COOLDOWN_MS = 6_000;
export const DIRECTOR_YIELD_MS = 12_000;
export const DIRECTOR_ORBIT_DEG_PER_SEC = 3.5;
export const DIRECTOR_PREEMPT_AFTER_MS = 2_500;
export const DIRECTOR_PREEMPT_MARGIN = 0.25;
export const DIRECTOR_PENDING_MAX_AGE_MS = 8_000;
export const DIRECTOR_PENDING_MAX_DAYS = 3;

/** Salience threshold gated by playback speed: 1× ≥0.5, 2× ≥0.7, 4×/8× ≥0.9. */
export function directorSpeedGate(speed: number): number {
  if (speed >= 4) return 0.9;
  if (speed >= 2) return 0.7;
  return 0.5;
}

/** Remaining whole seconds until Director or Follow chase cam resumes after user input (0 if not yielded). */
export function getYieldRemainingSec(state: DirectorState, nowMs: number): number {
  if (state.mode !== "director" && state.mode !== "follow") return 0;
  const rem = state.yieldUntilMs - nowMs;
  return rem > 0 ? Math.ceil(rem / 1000) : 0;
}

export function createDirectorState(initial?: Partial<Omit<DirectorState, "seenBeatIds">>): DirectorState {
  return {
    mode: initial?.mode ?? "director",
    speed: initial?.speed ?? 1,
    playing: initial?.playing ?? true,
    reducedMotion: initial?.reducedMotion ?? false,
    choreographLayers: initial?.choreographLayers ?? false,
    yieldUntilMs: initial?.yieldUntilMs ?? 0,
    lastCutMs: initial?.lastCutMs ?? -Infinity,
    dwellUntilMs: initial?.dwellUntilMs ?? 0,
    currentShotSalience: initial?.currentShotSalience ?? 0,
    currentDay: initial?.currentDay ?? 0,
    pending: initial?.pending ?? null,
    atEstablishing: initial?.atEstablishing ?? true,
    followSeat: initial?.followSeat ?? null,
    seenBeatIds: new Set<string>(),
  };
}

/**
 * Pure visual choreography suggestion for a `StoryBeat`.
 * Used by the Director when `choreographLayers` is enabled.
 */
export function suggestBeatVisualChoreography(beat: StoryBeat): BeatVisualChoreography {
  switch (beat.kind) {
    case "trade_boom":
      return {
        recommendedView: "trade",
        recommendedFilter: { enabled: true, preset: "trade_boom", showTraffic: true },
        curtainSweep: { from: 0.15, to: 0.85, rightView: "trade" },
      };
    case "policy_surge":
      return {
        recommendedView: "policies",
        recommendedFilter: { enabled: true, preset: "policy_surge", policyMetric: "policies" },
        curtainSweep: null,
      };
    case "rank_change":
      return {
        recommendedView: "custom",
        recommendedFilter: {
          enabled: true,
          preset: "seat_spotlight",
          ...(beat.seat ? { highlightSeats: [beat.seat] } : {}),
          dimOthers: true,
          showTraffic: true,
        },
        curtainSweep: null,
      };
    case "first_guild":
      return {
        recommendedView: "custom",
        recommendedFilter: {
          enabled: true,
          preset: "guild_spotlight",
          ...(beat.seat ? { highlightSeats: [beat.seat] } : {}),
          dimOthers: true,
        },
        curtainSweep: null,
      };
    case "tower_rises":
      return {
        recommendedView: "city",
        recommendedFilter: beat.seat
          ? { enabled: true, preset: "seat_spotlight", highlightSeats: [beat.seat], dimOthers: false }
          : null,
        curtainSweep: null,
      };
    case "board_post":
      return {
        recommendedView: "signals",
        recommendedFilter: beat.seat
          ? {
              enabled: true,
              preset: "signal_spotlight",
              highlightSeats: [beat.seat],
              signalChannels: ["direct"],
              dimOthers: true,
            }
          : null,
        curtainSweep: null,
      };
    case "agent_wakes":
      return {
        recommendedView: "awake",
        recommendedFilter: beat.seat
          ? {
              enabled: true,
              preset: "awake_spotlight",
              highlightSeats: [beat.seat],
              onlyAwake: true,
              dimOthers: true,
            }
          : null,
        curtainSweep: null,
      };
    case "wealth_cross":
      return {
        recommendedView: "score",
        recommendedFilter: null,
        curtainSweep: { from: 0.15, to: 0.85, rightView: "score" },
      };
    case "inference_shutoff":
      return {
        recommendedView: "city",
        recommendedFilter: null,
        curtainSweep: null,
        atmosphereHint: "cyber_dusk",
      };
    case "machine_multiple":
      return {
        recommendedView: "score",
        recommendedFilter: null,
        curtainSweep: { from: 0.15, to: 0.85, rightView: "score" },
        atmosphereHint: "cyber_dusk",
      };
    case "machine_stall":
      return {
        recommendedView: "score",
        recommendedFilter: null,
        curtainSweep: null,
        atmosphereHint: "cyber_dusk",
      };
    case "castle_up":
    case "monument_done":
    case "monument_started":
      return {
        recommendedView: "city",
        recommendedFilter: null,
        curtainSweep: null,
        atmosphereHint: "golden_hour",
      };
    default:
      return {
        recommendedView: "city",
        recommendedFilter: null,
        curtainSweep: null,
      };
  }
}

function buildShotFromBeat(
  beat: StoryBeat,
  reducedMotion: boolean,
  nowMs: number,
  choreographLayers = false,
): DirectorShot {
  const durationMs = reducedMotion
    ? 400
    : beat.salience >= 0.95
      ? 2_200
      : beat.salience >= 0.75
        ? 1_900
        : 1_700;
  const base: DirectorShot = {
    id: `shot:${beat.id}:${nowMs}`,
    beatId: beat.id,
    day: beat.day,
    focus: beat.focus,
    durationMs,
    ease: reducedMotion ? "cut" : "glide",
    dwellMs: DIRECTOR_MIN_DWELL_MS,
    orbitDegPerSec: reducedMotion ? 0 : DIRECTOR_ORBIT_DEG_PER_SEC,
    title: beat.title,
    line: beat.line,
  };
  if (!choreographLayers) return base;
  const choreo = suggestBeatVisualChoreography(beat);
  return {
    ...base,
    recommendedView: choreo.recommendedView,
    recommendedFilter: choreo.recommendedFilter,
    curtainSweep: choreo.curtainSweep,
    ...(choreo.atmosphereHint ? { atmosphereHint: choreo.atmosphereHint } : {}),
  };
}

function buildEstablishingShot(reducedMotion: boolean, nowMs: number): DirectorShot {
  return {
    id: `shot:establishing:${nowMs}`,
    beatId: "establishing",
    day: 0,
    focus: { kind: "world", radius: 60 },
    durationMs: reducedMotion ? 400 : 2_000,
    ease: reducedMotion ? "cut" : "glide",
    dwellMs: DIRECTOR_MIN_DWELL_MS,
    orbitDegPerSec: reducedMotion ? 0 : 1.5,
    title: "Establishing view",
    line: "",
  };
}

/**
 * Pure transition function for the Director state machine.
 */
export function step(
  state: DirectorState,
  event: DirectorEvent,
  nowMs: number,
): DirectorStepResult {
  switch (event.type) {
    case "reset": {
      const next = createDirectorState({
        mode: state.mode,
        speed: state.speed,
        playing: state.playing,
        reducedMotion: state.reducedMotion,
        choreographLayers: state.choreographLayers,
        followSeat: state.followSeat,
      });
      return { state: next, chronicleBeats: [], yieldRemainingSec: 0 };
    }

    case "set_speed": {
      const next = { ...state, speed: event.speed };
      return { state: next, chronicleBeats: [], yieldRemainingSec: getYieldRemainingSec(next, nowMs) };
    }

    case "set_playing": {
      const next = { ...state, playing: event.playing };
      return { state: next, chronicleBeats: [], yieldRemainingSec: getYieldRemainingSec(next, nowMs) };
    }

    case "set_reduced_motion": {
      const next = { ...state, reducedMotion: event.reducedMotion };
      return { state: next, chronicleBeats: [], yieldRemainingSec: getYieldRemainingSec(next, nowMs) };
    }

    case "set_choreograph_layers": {
      const next = { ...state, choreographLayers: event.enabled };
      return { state: next, chronicleBeats: [], yieldRemainingSec: getYieldRemainingSec(next, nowMs) };
    }

    case "set_mode": {
      const next: DirectorState = {
        ...state,
        mode: event.mode,
        followSeat: event.mode === "follow" ? (event.followSeat ?? state.followSeat) : null,
        yieldUntilMs: event.mode === "director" ? 0 : state.yieldUntilMs,
        pending: event.mode === "director" ? state.pending : null,
      };
      return { state: next, chronicleBeats: [], yieldRemainingSec: 0 };
    }

    case "user_input": {
      if (state.mode !== "director" && state.mode !== "follow") {
        return { state, chronicleBeats: [], yieldRemainingSec: 0 };
      }
      const next: DirectorState = {
        ...state,
        yieldUntilMs: nowMs + DIRECTOR_YIELD_MS,
      };
      return {
        state: next,
        chronicleBeats: [],
        yieldRemainingSec: getYieldRemainingSec(next, nowMs),
      };
    }

    case "tick": {
      const curDay = event.day != null && event.day > state.currentDay ? event.day : state.currentDay;
      let nextState = curDay !== state.currentDay ? { ...state, currentDay: curDay } : state;

      // Expire stale pending beats (> 8s or > 3 days old)
      if (nextState.pending) {
        const ageMs = nowMs - nextState.pending.enqueuedMs;
        const ageDays = curDay > 0 ? curDay - nextState.pending.beat.day : 0;
        if (ageMs > DIRECTOR_PENDING_MAX_AGE_MS || ageDays > DIRECTOR_PENDING_MAX_DAYS) {
          nextState = { ...nextState, pending: null };
        }
      }

      if (nextState.mode !== "director") {
        return { state: nextState, chronicleBeats: [], yieldRemainingSec: getYieldRemainingSec(nextState, nowMs) };
      }
      const yieldRem = getYieldRemainingSec(nextState, nowMs);
      if (yieldRem > 0) {
        return { state: nextState, chronicleBeats: [], yieldRemainingSec: yieldRem };
      }

      // Check if a pending beat can fire (cooldown cleared OR preempt after 2.5s dwell with >= +0.25 salience margin)
      if (nextState.pending) {
        const pBeat = nextState.pending.beat;
        const elapsedSinceCut = nowMs - nextState.lastCutMs;
        const cooldownClear = elapsedSinceCut >= DIRECTOR_COOLDOWN_MS && nowMs >= nextState.dwellUntilMs;
        const canPreempt =
          !nextState.atEstablishing &&
          elapsedSinceCut >= DIRECTOR_PREEMPT_AFTER_MS &&
          pBeat.salience >= nextState.currentShotSalience + DIRECTOR_PREEMPT_MARGIN;
        if (pBeat.salience >= 1.0 || cooldownClear || canPreempt) {
          const shot = buildShotFromBeat(pBeat, nextState.reducedMotion, nowMs, Boolean(nextState.choreographLayers));
          const next: DirectorState = {
            ...nextState,
            pending: null,
            atEstablishing: false,
            currentShotSalience: pBeat.salience,
            lastCutMs: nowMs,
            dwellUntilMs: nowMs + shot.durationMs + shot.dwellMs,
          };
          return { state: next, shot, chronicleBeats: [], yieldRemainingSec: 0 };
        }
      }

      // While paused, NEVER auto-return to establishing shot (user paused to inspect)
      if (!nextState.playing) {
        return { state: nextState, chronicleBeats: [], yieldRemainingSec: 0 };
      }

      // Return smoothly to establishing shot once dwell expires and we're still focused on a beat
      if (!nextState.atEstablishing && nowMs >= nextState.dwellUntilMs && nowMs - nextState.lastCutMs >= DIRECTOR_COOLDOWN_MS) {
        const shot = buildEstablishingShot(nextState.reducedMotion, nowMs);
        const next: DirectorState = {
          ...nextState,
          atEstablishing: true,
          currentShotSalience: 0,
          lastCutMs: nowMs,
          dwellUntilMs: nowMs + shot.durationMs + shot.dwellMs,
        };
        return { state: next, shot, chronicleBeats: [], yieldRemainingSec: 0 };
      }
      return { state: nextState, chronicleBeats: [], yieldRemainingSec: 0 };
    }

    case "beats": {
      const fresh: StoryBeat[] = [];
      let nextSeen: Set<string> | null = null;
      let maxDay = state.currentDay;
      for (const b of event.beats) {
        if (b.day > maxDay) maxDay = b.day;
        if (state.seenBeatIds.has(b.id) || nextSeen?.has(b.id)) continue;
        if (!nextSeen) nextSeen = new Set(state.seenBeatIds);
        nextSeen.add(b.id);
        fresh.push(b);
      }
      if (!fresh.length) {
        return {
          state,
          chronicleBeats: [],
          yieldRemainingSec: getYieldRemainingSec(state, nowMs),
        };
      }

      // Always send all fresh beats (sorted salience desc) to the chronicle
      const ordered = [...fresh].sort((a, b) => b.salience - a.salience || a.id.localeCompare(b.id));
      const baseNext: DirectorState = { ...state, currentDay: maxDay, seenBeatIds: nextSeen ?? state.seenBeatIds };
      const yieldRem = getYieldRemainingSec(baseNext, nowMs);

      // Follow & Free modes never cut the camera automatically
      if (baseNext.mode !== "director" || yieldRem > 0) {
        return {
          state: baseNext,
          chronicleBeats: ordered,
          yieldRemainingSec: yieldRem,
        };
      }

      // Same-day merge: pick highest-salience candidate meeting the speed gate (seek_summary never cuts!)
      const minSalience = directorSpeedGate(baseNext.speed);
      const best = ordered.find((b) => b.kind !== "seek_summary");
      if (!best || best.salience < minSalience) {
        return {
          state: baseNext,
          chronicleBeats: ordered,
          yieldRemainingSec: 0,
        };
      }

      const elapsedSinceCut = nowMs - baseNext.lastCutMs;
      const isUrgentInterrupt = best.salience >= 1.0;
      const cooldownClear = elapsedSinceCut >= DIRECTOR_COOLDOWN_MS && nowMs >= baseNext.dwellUntilMs;
      const canPreempt =
        !baseNext.atEstablishing &&
        elapsedSinceCut >= DIRECTOR_PREEMPT_AFTER_MS &&
        best.salience >= baseNext.currentShotSalience + DIRECTOR_PREEMPT_MARGIN;

      if (isUrgentInterrupt || cooldownClear || canPreempt) {
        const shot = buildShotFromBeat(best, baseNext.reducedMotion, nowMs, Boolean(baseNext.choreographLayers));
        const next: DirectorState = {
          ...baseNext,
          pending: null,
          atEstablishing: false,
          currentShotSalience: best.salience,
          lastCutMs: nowMs,
          dwellUntilMs: nowMs + shot.durationMs + shot.dwellMs,
        };
        return {
          state: next,
          shot,
          chronicleBeats: ordered,
          yieldRemainingSec: 0,
        };
      }

      // Hold the highest-salience gated beat in `pending` so it fires once dwell/cooldown clears
      const curPending = baseNext.pending;
      const shouldReplacePending = !curPending || best.salience >= curPending.beat.salience;
      const next: DirectorState = shouldReplacePending
        ? { ...baseNext, pending: { beat: best, enqueuedMs: nowMs } }
        : baseNext;
      return {
        state: next,
        chronicleBeats: ordered,
        yieldRemainingSec: 0,
      };
    }
  }
}
