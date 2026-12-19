/**
 * Project ERiDU — Episode Playback Engine (Sprint 7 v12.3.0 Groundwork)
 *
 * Single authoritative engine clock driving chapters, shots, captions, and evidence chips:
 *   - Uses `audio.currentTime` when a voice-over stem is attached, or a monotonic performance clock otherwise.
 *   - Supports play, pause, seek, back/forward 10s, next/prev chapter, and 1x / 1.5x speed.
 *   - `stepInside()` pauses playback and records exact `{ chapterId, chapterIndex, chapterLocalSec, timeSec, pose, fromToken }`
 *     with NO auto-resume timer; `resume()` restores the exact frame and pose within 1 frame.
 *   - `reducedMotion` converts camera glide ranges/easings into instant cuts (`"step"`) while keeping sunrise & day progression.
 *   - `episodeToStoryboard()` produces a valid `EriduStoryboardV1` for 100% offline 4K parity through `window.__ERIDU_CINEMA__`.
 */

import {
  evaluateStoryboardAtTime,
  normalizeStoryboardAtmosphere,
  type EriduStoryboardV1,
  type EvaluatedStoryboardFrame,
  type StoryboardCameraSpec,
  type StoryboardShot,
  type StoryboardTitleCard,
} from "../storyboard";
import type { AtmospherePreset } from "../types";
import type {
  EpisodeAtmosphereId,
  EpisodeCaption,
  EpisodeChapter,
  EpisodeEvidence,
  EpisodeManifestV1,
  StepInsideTarget,
} from "./episode-manifest";

export type EpisodePlaybackSpeed = 1 | 1.5;
export type EpisodePlaybackStatus = "idle" | "playing" | "paused" | "stepped_inside" | "ended";

export interface EpisodeCameraPose {
  pos: [number, number, number];
  target: [number, number, number];
  fovDeg?: number;
}

export interface EpisodeStepInsideSnapshot {
  chapterId: string;
  chapterIndex: number;
  chapterLocalSec: number;
  timeSec: number;
  pose: EpisodeCameraPose | null;
  target: StepInsideTarget;
  /** Compact URL breadcrumb e.g. `"ep1.3@41"` (Blueprint §2.3). */
  fromToken: string;
}

export interface EpisodeChapterSpan {
  chapter: EpisodeChapter;
  startSec: number;
  endSec: number;
}

export interface EpisodeEvaluation {
  timeSec: number;
  durationSec: number;
  progress01: number;
  done: boolean;
  chapter: EpisodeChapter;
  chapterIndex: number;
  chapterStartSec: number;
  chapterLocalSec: number;
  chapterProgress01: number;
  day: number;
  act: 1 | 2;
  shot: StoryboardShot | null;
  shotLocalSec: number;
  shotProgress01: number;
  evaluatedShot: EvaluatedStoryboardFrame;
  activeCaption: EpisodeCaption | null;
  /** At most 3 concurrent hairline evidence chips (Blueprint §2.3). */
  activeEvidence: EpisodeEvidence[];
}

export interface EpisodeSnapshot extends EpisodeEvaluation {
  status: EpisodePlaybackStatus;
  speed: EpisodePlaybackSpeed;
  reducedMotion: boolean;
  steppedInside: EpisodeStepInsideSnapshot | null;
  clockSource: "audio" | "performance";
}

export interface EpisodeAudioClock {
  currentTime: number;
  paused?: boolean;
  playbackRate?: number;
  play?: () => void | Promise<void>;
  pause?: () => void;
}

export interface EpisodeEngineOptions {
  initialTimeSec?: number;
  initialSpeed?: EpisodePlaybackSpeed;
  reducedMotion?: boolean;
  audioClock?: EpisodeAudioClock | null;
  /** Injectable wall clock in ms (defaults to `performance.now`). */
  nowMs?: () => number;
  /** Enable automatic rAF loop while playing (default `true` in browsers, set `false` for manual `tick()` tests). */
  autoRaf?: boolean;
}

export interface EpisodeEngine {
  readonly manifest: EpisodeManifestV1;
  readonly chapters: readonly EpisodeChapterSpan[];
  getState(): EpisodeSnapshot;
  subscribe(listener: (snap: EpisodeSnapshot) => void): () => void;
  play(): void;
  pause(): void;
  togglePlay(): void;
  seek(timeSec: number): EpisodeSnapshot;
  seekChapter(chapterIndexOrId: number | string, localSec?: number): EpisodeSnapshot;
  back(seconds?: number): EpisodeSnapshot;
  forward(seconds?: number): EpisodeSnapshot;
  nextChapter(): EpisodeSnapshot;
  prevChapter(): EpisodeSnapshot;
  setSpeed(speed: EpisodePlaybackSpeed): EpisodeSnapshot;
  setReducedMotion(enabled: boolean): EpisodeSnapshot;
  setAudioClock(audio: EpisodeAudioClock | null): EpisodeSnapshot;
  stepInside(opts?: { pose?: EpisodeCameraPose | null; targetOverride?: StepInsideTarget }): EpisodeStepInsideSnapshot;
  resume(opts?: { autoPlay?: boolean }): { snapshot: EpisodeSnapshot; pose: EpisodeCameraPose | null };
  tick(nowOverrideMs?: number): EpisodeSnapshot;
  toStoryboard(opts?: { fps?: number; reducedMotion?: boolean }): EriduStoryboardV1;
  dispose(): void;
}

const MAX_CONCURRENT_EVIDENCE = 3;
const MAX_STEP_DT_SEC = 0.25;

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return v <= lo ? lo : v >= hi ? hi : v;
}

function resolveChapterAtmosphere(
  atm: EpisodeAtmosphereId | { from: EpisodeAtmosphereId; to: EpisodeAtmosphereId },
  localProgress01: number,
): AtmospherePreset {
  if (typeof atm === "string") {
    return normalizeStoryboardAtmosphere(atm, "golden_hour");
  }
  return normalizeStoryboardAtmosphere(localProgress01 < 0.5 ? atm.from : atm.to, "golden_hour");
}

/** Build ordered `[startSec, endSec]` spans for every chapter in an episode manifest. */
export function buildChapterTimeline(manifest: EpisodeManifestV1): EpisodeChapterSpan[] {
  const spans: EpisodeChapterSpan[] = [];
  let cursor = 0;
  for (const chapter of manifest.chapters) {
    const dur = Math.max(0.1, Number.isFinite(chapter.durationSec) ? chapter.durationSec : 1);
    spans.push({ chapter, startSec: cursor, endSec: cursor + dur });
    cursor += dur;
  }
  return spans;
}

/** Format a compact Step-Inside breadcrumb token: e.g. `"ep1.3@41"` (Blueprint §2.3). */
export function formatEpisodeFromToken(epNumber: number, chapterIndex: number, chapterLocalSec: number): string {
  const ep = Math.max(1, Math.round(epNumber));
  const ch = Math.max(1, Math.round(chapterIndex));
  const sec = Math.max(0, Math.round(chapterLocalSec));
  return `ep${ep}.${ch}@${sec}`;
}

/** Parse a breadcrumb token like `"ep1.3@41"` back into `{ ep, ch, t }`. */
export function parseEpisodeFromToken(token: string | null | undefined): { ep: number; ch: number; t: number } | null {
  if (typeof token !== "string") return null;
  const m = /^ep(\d+)\.(\d+)@(\d+(?:\.\d+)?)$/i.exec(token.trim());
  if (!m) return null;
  const ep = Number(m[1]);
  const ch = Number(m[2]);
  const t = Number(m[3]);
  if (!Number.isFinite(ep) || !Number.isFinite(ch) || !Number.isFinite(t)) return null;
  return { ep, ch, t };
}

function collapseCameraForReducedMotion(cam: StoryboardCameraSpec): StoryboardCameraSpec {
  const collapseRange = (v: number | [number, number] | undefined): number | undefined =>
    Array.isArray(v) ? v[1] : v;
  return {
    ...cam,
    ease: "step",
    orbitDegPerSec: 0,
    ...(cam.distance !== undefined ? { distance: collapseRange(cam.distance) } : {}),
    ...(cam.yawDeg !== undefined ? { yawDeg: collapseRange(cam.yawDeg) } : {}),
    ...(cam.pitchDeg !== undefined ? { pitchDeg: collapseRange(cam.pitchDeg) } : {}),
    ...(cam.fovDeg !== undefined ? { fovDeg: collapseRange(cam.fovDeg) } : {}),
    ...(cam.toPos ? { pos: cam.toPos, fromPos: undefined, toPos: undefined } : {}),
    ...(cam.toTarget ? { target: cam.toTarget, fromTarget: undefined, toTarget: undefined } : {}),
  };
}

/** Synthesize a clean semantic-anchor shot for chapters whose authored `shots` list is empty (v12.1.0 groundwork). */
function synthesizeChapterShot(chapter: EpisodeChapter): StoryboardShot {
  const target = chapter.stepInside.seat
    ? (`seat:${chapter.stepInside.seat}` as const)
    : chapter.index === 1
      ? ("citadel" as const)
      : chapter.index === 3
        ? ("seafront" as const)
        : chapter.index === 4
          ? ("offshore" as const)
          : ("citadel" as const);

  const [startDay, endDay] = chapter.days;
  return {
    id: `${chapter.id}-default`,
    kind: "scene",
    durationSec: chapter.durationSec,
    label: chapter.title,
    day: startDay === endDay ? startDay : { from: startDay, to: endDay, ease: "linear" },
    camera: {
      kind: chapter.stepInside.seat ? "follow" : "orbit",
      target,
      ...(chapter.stepInside.seat ? { seat: chapter.stepInside.seat } : {}),
      distance: chapter.index === 6 ? 260 : chapter.index === 3 ? 95 : 175,
      yawDeg: [-24, 24],
      pitchDeg: chapter.index === 6 ? 42 : 28,
      orbitDegPerSec: chapter.index === 6 ? 1.5 : 3.0,
      ease: "easeInOutCubic",
    },
    view: chapter.lens,
    atmosphere: resolveChapterAtmosphere(chapter.atmosphere, 0.5),
    ...(chapter.curtain
      ? {
          curtain: {
            enabled: true,
            x: chapter.curtain.ratio,
            leftView: "city",
            rightView: chapter.curtain.right,
            hairline: true,
          },
        }
      : {}),
    ...(chapter.index === 5 ? { ceremony: "last_thought" as const } : {}),
  };
}

/**
 * Compile an `EpisodeManifestV1` into an `EriduStoryboardV1` for 100% deterministic offline 4K rendering
 * through `window.__ERIDU_CINEMA__` AND live preview evaluation.
 */
export function episodeToStoryboard(
  manifest: EpisodeManifestV1,
  opts: { fps?: number; reducedMotion?: boolean } = {},
): EriduStoryboardV1 {
  const spans = buildChapterTimeline(manifest);
  const shots: StoryboardShot[] = [];
  const titleCards: StoryboardTitleCard[] = [];
  const reduced = Boolean(opts.reducedMotion);

  for (const span of spans) {
    const ch = span.chapter;
    const rawShots = ch.shots.length > 0 ? ch.shots : [synthesizeChapterShot(ch)];
    const rawSum = rawShots.reduce((acc, s) => acc + Math.max(0.1, s.durationSec), 0);
    const scale = rawSum > 0 ? ch.durationSec / rawSum : 1;

    for (let i = 0; i < rawShots.length; i++) {
      const s = rawShots[i]!;
      const shotDur = Math.max(0.1, s.durationSec * scale);
      shots.push({
        ...s,
        id: s.id || `${ch.id}-s${i + 1}`,
        durationSec: Number(shotDur.toFixed(4)),
        camera: reduced ? collapseCameraForReducedMotion(s.camera) : s.camera,
        atmosphere: normalizeStoryboardAtmosphere(
          s.atmosphere ?? (typeof ch.atmosphere === "string" ? ch.atmosphere : ch.atmosphere.from),
          "golden_hour",
        ),
      });
    }

    for (const cap of ch.captions) {
      const startSec = Number((span.startSec + cap.atSec).toFixed(3));
      const endSec = Number(Math.min(span.endSec, span.startSec + cap.atSec + cap.holdSec).toFixed(3));
      if (endSec > startSec) {
        titleCards.push({
          id: cap.id,
          startSec,
          endSec,
          heading: cap.text,
          ...(cap.quote ? { kicker: `${cap.quote.seat} · Day ${cap.quote.day}` } : { kicker: `Chapter ${ch.index} · ${ch.title}` }),
          position: "lower_third",
          style: "editorial",
          fadeSec: reduced ? 0 : 0.24,
        });
      }
    }
  }

  return {
    version: 1,
    title: manifest.title,
    subtitle: manifest.logline,
    runId: manifest.runId,
    fps: opts.fps ?? 30,
    width: 3840,
    height: 2160,
    renderTier: "cinema_4k",
    theme: "dark",
    atmosphere: "golden_hour",
    hideHud: true,
    watermark: false,
    ...(manifest.audio?.music ? { audio: { bed: manifest.audio.music } } : {}),
    shots,
    titleCards,
  };
}

/**
 * Pure deterministic evaluator for an episode at any timestamp `timeSec`.
 */
export function evaluateEpisodeAtTime(
  manifest: EpisodeManifestV1,
  timeSec: number,
  opts: { reducedMotion?: boolean; storyboardCache?: EriduStoryboardV1 } = {},
): EpisodeEvaluation {
  const spans = buildChapterTimeline(manifest);
  const totalDur = spans.length > 0 ? spans[spans.length - 1]!.endSec : Math.max(0.1, manifest.durationSec);
  const clampedTime = clamp(timeSec, 0, totalDur);
  const done = totalDur > 0 && timeSec >= totalDur;

  let activeSpan = spans[spans.length - 1]!;
  for (let i = 0; i < spans.length; i++) {
    const sp = spans[i]!;
    if (clampedTime < sp.endSec || i === spans.length - 1) {
      activeSpan = sp;
      break;
    }
  }

  const ch = activeSpan.chapter;
  const chDur = Math.max(0.1, activeSpan.endSec - activeSpan.startSec);
  const chapterLocalSec = clamp(clampedTime - activeSpan.startSec, 0, chDur);
  const chapterProgress01 = clamp(chapterLocalSec / chDur, 0, 1);

  const sb = opts.storyboardCache ?? episodeToStoryboard(manifest, { reducedMotion: opts.reducedMotion });
  const evaluatedShot = evaluateStoryboardAtTime(sb, clampedTime);

  // Locate active shot inside chapter (if authored) or from compiled storyboard
  const matchedShot = sb.shots[evaluatedShot.shotIndex] ?? null;

  // Active caption (latest caption whose [atSec, atSec + holdSec] window contains chapterLocalSec)
  let activeCaption: EpisodeCaption | null = null;
  for (const cap of ch.captions) {
    if (chapterLocalSec >= cap.atSec && chapterLocalSec <= cap.atSec + cap.holdSec) {
      activeCaption = cap;
    }
  }

  // Active evidence chips (at most 3 concurrent chips per Blueprint §2.3)
  const activeEvidence: EpisodeEvidence[] = [];
  for (const ev of ch.evidence) {
    if (chapterLocalSec >= ev.atSec && chapterLocalSec <= ev.atSec + ev.holdSec) {
      activeEvidence.push(ev);
      if (activeEvidence.length >= MAX_CONCURRENT_EVIDENCE) break;
    }
  }

  const day = evaluatedShot.act2Day ?? evaluatedShot.day;

  return {
    timeSec: clampedTime,
    durationSec: totalDur,
    progress01: totalDur > 0 ? clamp(clampedTime / totalDur, 0, 1) : 0,
    done,
    chapter: ch,
    chapterIndex: ch.index,
    chapterStartSec: activeSpan.startSec,
    chapterLocalSec,
    chapterProgress01,
    day,
    act: ch.act,
    shot: matchedShot,
    shotLocalSec: evaluatedShot.shotLocalSec,
    shotProgress01: evaluatedShot.shotProgress01,
    evaluatedShot,
    activeCaption,
    activeEvidence,
  };
}

/**
 * Create a live interactive Episode Engine with one authoritative clock (VO audio or performance clock),
 * playback controls, Step-Inside / Resume state preservation, and cinema offline parity.
 */
export function createEpisodeEngine(
  manifest: EpisodeManifestV1,
  options: EpisodeEngineOptions = {},
): EpisodeEngine {
  const spans = buildChapterTimeline(manifest);
  const durationSec = spans.length > 0 ? spans[spans.length - 1]!.endSec : Math.max(0.1, manifest.durationSec);
  const nowFn = options.nowMs ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const autoRaf = options.autoRaf ?? true;

  let status: EpisodePlaybackStatus = "idle";
  let speed: EpisodePlaybackSpeed = options.initialSpeed ?? 1;
  let reducedMotion = Boolean(options.reducedMotion);
  let audioClock: EpisodeAudioClock | null = options.audioClock ?? null;
  let timeSec = clamp(options.initialTimeSec ?? 0, 0, durationSec);
  let lastTickMs: number | null = null;
  let steppedInside: EpisodeStepInsideSnapshot | null = null;
  let rafId = 0;
  let disposed = false;

  let sbNormal: EriduStoryboardV1 | null = null;
  let sbReduced: EriduStoryboardV1 | null = null;

  const listeners = new Set<(snap: EpisodeSnapshot) => void>();

  const getCachedStoryboard = (): EriduStoryboardV1 => {
    if (reducedMotion) {
      if (!sbReduced) sbReduced = episodeToStoryboard(manifest, { reducedMotion: true });
      return sbReduced;
    }
    if (!sbNormal) sbNormal = episodeToStoryboard(manifest, { reducedMotion: false });
    return sbNormal;
  };

  const buildSnapshot = (): EpisodeSnapshot => {
    const evalState = evaluateEpisodeAtTime(manifest, timeSec, {
      reducedMotion,
      storyboardCache: getCachedStoryboard(),
    });
    return {
      ...evalState,
      status,
      speed,
      reducedMotion,
      steppedInside,
      clockSource: audioClock ? "audio" : "performance",
    };
  };

  const emit = (): EpisodeSnapshot => {
    const snap = buildSnapshot();
    for (const fn of [...listeners]) {
      try {
        fn(snap);
      } catch (err) {
        console.error("EpisodeEngine subscriber error", err);
      }
    }
    return snap;
  };

  const stopRaf = () => {
    if (rafId && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
    }
    rafId = 0;
  };

  const scheduleRaf = () => {
    if (!autoRaf || disposed || status !== "playing" || typeof requestAnimationFrame !== "function") return;
    if (rafId) return;
    const step = () => {
      rafId = 0;
      if (disposed || status !== "playing") return;
      tick();
      if (status === "playing") {
        rafId = requestAnimationFrame(step);
      }
    };
    rafId = requestAnimationFrame(step);
  };

  const syncAudioToTime = (t: number) => {
    if (!audioClock) return;
    try {
      audioClock.currentTime = t;
      if (typeof audioClock.playbackRate === "number") {
        audioClock.playbackRate = speed;
      }
    } catch {
      /* ignore detached audio element errors */
    }
  };

  const tick = (nowOverrideMs?: number): EpisodeSnapshot => {
    if (disposed) return buildSnapshot();
    const now = nowOverrideMs ?? nowFn();

    if (status === "playing") {
      if (audioClock) {
        // When a VO stem is present, audio.currentTime is the authoritative clock (Blueprint §2.3)
        timeSec = clamp(audioClock.currentTime, 0, durationSec);
      } else {
        if (lastTickMs !== null) {
          const rawDt = Math.max(0, (now - lastTickMs) / 1000);
          const dt = Math.min(MAX_STEP_DT_SEC, rawDt);
          timeSec = clamp(timeSec + dt * speed, 0, durationSec);
        }
        lastTickMs = now;
      }

      if (timeSec >= durationSec) {
        status = "ended";
        stopRaf();
        audioClock?.pause?.();
      }
      return emit();
    }

    lastTickMs = now;
    return buildSnapshot();
  };

  const play = (): void => {
    if (disposed) return;
    if (status === "ended" || timeSec >= durationSec) {
      timeSec = 0;
      syncAudioToTime(0);
    }
    steppedInside = null;
    status = "playing";
    lastTickMs = nowFn();
    if (audioClock) {
      if (typeof audioClock.playbackRate === "number") audioClock.playbackRate = speed;
      void audioClock.play?.();
    }
    emit();
    scheduleRaf();
  };

  const pause = (): void => {
    if (disposed) return;
    stopRaf();
    if (status === "playing") {
      status = "paused";
      lastTickMs = null;
      audioClock?.pause?.();
      emit();
    }
  };

  const togglePlay = (): void => {
    if (status === "playing") pause();
    else play();
  };

  const seek = (nextTimeSec: number): EpisodeSnapshot => {
    timeSec = clamp(nextTimeSec, 0, durationSec);
    lastTickMs = nowFn();
    syncAudioToTime(timeSec);
    if (status === "ended" && timeSec < durationSec) {
      status = "paused";
    }
    return emit();
  };

  const seekChapter = (chapterIndexOrId: number | string, localSec = 0): EpisodeSnapshot => {
    const span =
      typeof chapterIndexOrId === "number"
        ? spans.find((s) => s.chapter.index === chapterIndexOrId) ?? spans[clamp(chapterIndexOrId - 1, 0, spans.length - 1)]
        : spans.find((s) => s.chapter.id === chapterIndexOrId);
    if (!span) return buildSnapshot();
    const clampedLocal = clamp(localSec, 0, Math.max(0, span.endSec - span.startSec - 0.001));
    return seek(span.startSec + clampedLocal);
  };

  const back = (seconds = 10): EpisodeSnapshot => seek(timeSec - Math.abs(seconds));
  const forward = (seconds = 10): EpisodeSnapshot => seek(timeSec + Math.abs(seconds));

  const nextChapter = (): EpisodeSnapshot => {
    const cur = buildSnapshot();
    const nextIdx = Math.min(spans.length, cur.chapterIndex + 1);
    return seekChapter(nextIdx, 0);
  };

  const prevChapter = (): EpisodeSnapshot => {
    const cur = buildSnapshot();
    // If more than 3s into current chapter, restart current chapter; else step to previous chapter
    if (cur.chapterLocalSec > 3) {
      return seekChapter(cur.chapterIndex, 0);
    }
    const prevIdx = Math.max(1, cur.chapterIndex - 1);
    return seekChapter(prevIdx, 0);
  };

  const setSpeed = (nextSpeed: EpisodePlaybackSpeed): EpisodeSnapshot => {
    speed = nextSpeed === 1.5 ? 1.5 : 1;
    if (audioClock && typeof audioClock.playbackRate === "number") {
      audioClock.playbackRate = speed;
    }
    return emit();
  };

  const setReducedMotion = (enabled: boolean): EpisodeSnapshot => {
    reducedMotion = Boolean(enabled);
    return emit();
  };

  const setAudioClock = (audio: EpisodeAudioClock | null): EpisodeSnapshot => {
    audioClock = audio;
    if (audioClock) {
      syncAudioToTime(timeSec);
      if (status === "playing") {
        void audioClock.play?.();
      }
    }
    return emit();
  };

  const stepInside = (opts?: {
    pose?: EpisodeCameraPose | null;
    targetOverride?: StepInsideTarget;
  }): EpisodeStepInsideSnapshot => {
    stopRaf();
    audioClock?.pause?.();
    const cur = buildSnapshot();
    const storedPose: EpisodeCameraPose | null = opts?.pose
      ? {
          pos: [opts.pose.pos[0], opts.pose.pos[1], opts.pose.pos[2]],
          target: [opts.pose.target[0], opts.pose.target[1], opts.pose.target[2]],
          ...(opts.pose.fovDeg !== undefined ? { fovDeg: opts.pose.fovDeg } : {}),
        }
      : null;

    steppedInside = {
      chapterId: cur.chapter.id,
      chapterIndex: cur.chapterIndex,
      chapterLocalSec: cur.chapterLocalSec,
      timeSec: cur.timeSec,
      pose: storedPose,
      target: opts?.targetOverride ?? cur.chapter.stepInside,
      fromToken: formatEpisodeFromToken(manifest.number, cur.chapterIndex, cur.chapterLocalSec),
    };
    status = "stepped_inside";
    lastTickMs = null;
    emit();
    return steppedInside;
  };

  const resume = (opts?: { autoPlay?: boolean }): { snapshot: EpisodeSnapshot; pose: EpisodeCameraPose | null } => {
    const saved = steppedInside;
    const savedPose = saved?.pose ?? null;
    if (saved) {
      // Restore exact stored frame timestamp (within 0ms / 1 frame)
      timeSec = clamp(saved.timeSec, 0, durationSec);
      syncAudioToTime(timeSec);
    }
    steppedInside = null;
    const shouldPlay = opts?.autoPlay !== false;
    if (shouldPlay && timeSec < durationSec) {
      status = "playing";
      lastTickMs = nowFn();
      if (audioClock) {
        if (typeof audioClock.playbackRate === "number") audioClock.playbackRate = speed;
        void audioClock.play?.();
      }
      const snapshot = emit();
      scheduleRaf();
      return { snapshot, pose: savedPose };
    }
    status = timeSec >= durationSec ? "ended" : "paused";
    const snapshot = emit();
    return { snapshot, pose: savedPose };
  };

  const toStoryboard = (opts?: { fps?: number; reducedMotion?: boolean }): EriduStoryboardV1 =>
    episodeToStoryboard(manifest, {
      fps: opts?.fps ?? 30,
      reducedMotion: opts?.reducedMotion ?? reducedMotion,
    });

  const subscribe = (listener: (snap: EpisodeSnapshot) => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const dispose = (): void => {
    disposed = true;
    stopRaf();
    audioClock?.pause?.();
    listeners.clear();
  };

  return {
    manifest,
    chapters: spans,
    getState: buildSnapshot,
    subscribe,
    play,
    pause,
    togglePlay,
    seek,
    seekChapter,
    back,
    forward,
    nextChapter,
    prevChapter,
    setSpeed,
    setReducedMotion,
    setAudioClock,
    stepInside,
    resume,
    tick,
    toStoryboard,
    dispose,
  };
}
