import { describe, expect, it } from "vitest";
import { createFrameCache, frameKey } from "./frame-cache";

describe("the frame cache of a stage", () => {
  it("returns the very object it was given, so a revisited day draws without a copy", () => {
    const cache = createFrameCache<{ day: number }>(4);
    const frame = { day: 12 };
    cache.set(frameKey("astra", 12), frame);
    expect(cache.get(frameKey("astra", 12))).toBe(frame);
    expect(cache.get(frameKey("astra", 13))).toBeUndefined();
    expect(frameKey("astra", 12)).not.toBe(frameKey("astra-2", 12));
  });

  it("lets the day used least recently go first, and never holds more than its limit", () => {
    const cache = createFrameCache<number>(3);
    for (const day of [1, 2, 3]) cache.set(String(day), day);
    // Reading day 1 makes it the newest, so day 2 is now the oldest.
    expect(cache.get("1")).toBe(1);
    cache.set("4", 4);
    expect(cache.size).toBe(3);
    expect(cache.get("2")).toBeUndefined();
    expect([cache.get("1"), cache.get("3"), cache.get("4")]).toEqual([1, 3, 4]);
    // Setting a day again replaces it without growing.
    cache.set("4", 40);
    expect(cache.size).toBe(3);
    expect(cache.get("4")).toBe(40);
  });
});
