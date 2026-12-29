/**
 * Keeps the 3D city, the date and the figures on the same day.
 *
 * Only one day is on its way to the screen at a time, and the newest request always wins. A day counts as shown when the
 * renderer has presented its frame, never when it was asked for. This file knows nothing about WebGL, so it can be tested.
 */
export interface StageTarget {
  readonly runId: string;
  readonly day: number;
}

export interface StageSyncDeps<T extends StageTarget, F> {
  /** Loads one recorded day. It must reject once the signal is aborted. */
  readonly load: (target: T, signal: AbortSignal) => Promise<F>;
  /** Hands the frame to the renderer. `presented` must be called when the picture is on the screen. */
  readonly draw: (target: T, frame: F) => void;
  readonly onShown: (target: T) => void;
  readonly onError: (target: T, error: unknown) => void;
  /** Runs a drag request on the next animation frame, or later when the last picture took long. */
  readonly nextFrame: (run: () => void) => void;
  /** Without any sign of life for this long, a load counts as stalled. The load goes on and can still finish. */
  readonly stallMs?: number;
}

export interface StageSync<T extends StageTarget> {
  /** `drag` waits for the next animation frame, so a fast drag asks for one day per frame. */
  show(target: T, drag?: boolean): void;
  /** The renderer has put the last drawn frame on the screen. */
  presented(): void;
  /** Bytes arrived. */
  alive(): void;
  dispose(): void;
}

export class StallError extends Error {}

/** A run, a day and a lens: what the visitor asks for, or what stands on the screen. */
export interface Scene<L extends string = string> {
  readonly runId: string;
  readonly day: number;
  readonly lens: L;
}

/** The scene that the date, the figures and the way into Explore describe. */
export interface PresentedScene<L extends string = string> extends Scene<L> {
  /** Days of the run on the screen. `day` always lies within `1..days`. */
  readonly days: number;
  /** The requested run is still on its way, so the screen shows an older run or none yet. */
  readonly pending: boolean;
  /** Where Explore opens, or null while the requested run loads. */
  readonly dive: Scene<L> | null;
}

/** A day as a position on the timeline, never outside the track. */
export const trackAt = (day: number, days: number): string =>
  `${days > 1 ? Math.max(0, Math.min(1, (day - 1) / (days - 1))) * 100 : 50}%`;

const clampDay =(day: number, days: number) => Math.max(1, Math.min(Math.round(day) || 1, Math.max(1, days)));

/**
 * Binds every readout to the city that the renderer has presented, never to the one that was requested. A switch from a
 * 100-day run to a 40-day run keeps "Day 100 / 100" of the old city until the new one stands, never "Day 100 / 40".
 * `flat`: no 3D city, so the drawn plan shows the request at once.
 */
export function presentedScene<L extends string>(input: {
  readonly requested: Scene<L>;
  readonly requestedDays: number;
  readonly shown: Scene<L> | null;
  readonly shownDays: number | null | undefined;
  readonly flat: boolean;
}): PresentedScene<L> {
  const { requested, requestedDays, shown, shownDays, flat } = input;
  if (flat || !shown) {
    const days = Math.max(1, requestedDays);
    const scene: Scene<L> = { runId: requested.runId, day: clampDay(requested.day, days), lens: requested.lens };
    return { ...scene, days, pending: !flat, dive: flat ? scene : null };
  }
  const days = Math.max(1, shownDays ?? requestedDays);
  const scene: Scene<L> = { runId: shown.runId, day: clampDay(shown.day, days), lens: shown.lens };
  const pending = shown.runId !== requested.runId;
  return { ...scene, days, pending, dive: pending ? null : scene };
}

export function createStageSync<T extends StageTarget, F>(deps: StageSyncDeps<T, F>): StageSync<T> {
  let wanted: T | null = null;
  let loading: { target: T; abort: AbortController } | null = null;
  let drawing: T | null = null;
  let queued = false;
  let disposed = false;
  let stall: ReturnType<typeof setTimeout> | undefined;

  const watch = () => {
    clearTimeout(stall);
    if (!deps.stallMs || !loading) return;
    const { target } = loading;
    stall = setTimeout(() => {
      if (!disposed && loading?.target === target) deps.onError(target, new StallError("The replay stopped arriving"));
    }, deps.stallMs);
  };

  function pump() {
    // A frame that is being drawn finishes first. `presented` then takes the newest request.
    if (disposed || !wanted || drawing) return;
    const target = wanted;
    wanted = null;
    loading?.abort.abort();
    const mine = { target, abort: new AbortController() };
    loading = mine;
    watch();
    deps.load(target, mine.abort.signal).then(
      (frame) => {
        if (disposed || loading !== mine) return;
        loading = null;
        clearTimeout(stall);
        drawing = target;
        try {
          deps.draw(target, frame);
        } catch (error) {
          drawing = null;
          deps.onError(target, error);
          pump();
        }
      },
      (error) => {
        if (disposed || loading !== mine) return;
        loading = null;
        clearTimeout(stall);
        deps.onError(target, error);
      },
    );
  }

  function queue() {
    if (queued) return;
    queued = true;
    deps.nextFrame(() => {
      queued = false;
      pump();
    });
  }

  return {
    show(target, drag = false) {
      wanted = target;
      if (drag) queue();
      else pump();
    },
    presented() {
      const target = drawing;
      if (disposed || !target) return;
      drawing = null;
      deps.onShown(target);
      // A request that came in meanwhile waits a frame, so the pointer gets its turn before the next picture.
      if (wanted) queue();
    },
    alive: watch,
    dispose() {
      disposed = true;
      clearTimeout(stall);
      loading?.abort.abort();
    },
  };
}
