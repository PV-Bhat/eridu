/**
 * The days that a stage drew last, ready to draw again at once: no load, no copy and no filter, and the same object, so
 * the renderer can tell a day it already holds. The day used least recently leaves first. It knows nothing about WebGL,
 * so it can be tested.
 */
export interface FrameCache<F> {
  get(key: string): F | undefined;
  set(key: string, frame: F): void;
  readonly size: number;
}

export function createFrameCache<F>(limit: number): FrameCache<F> {
  const frames = new Map<string, F>();
  return {
    get(key) {
      const frame = frames.get(key);
      if (frame === undefined) return undefined;
      // A Map keeps the order of insertion, so a hit moves the day to the newest end.
      frames.delete(key);
      frames.set(key, frame);
      return frame;
    },
    set(key, frame) {
      frames.delete(key);
      frames.set(key, frame);
      for (const oldest of frames.keys()) {
        if (frames.size <= limit) break;
        frames.delete(oldest);
      }
    },
    get size() {
      return frames.size;
    },
  };
}

/** The key of one recorded day of one run. */
export const frameKey = (runId: string, day: number): string => `${runId}@${day}`;
