import { afterEach, expect, it, vi } from "vitest";
import { startFlock } from "../src/swarm-art";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("paces the flock to the compositor and skips missed beats during city startup", () => {
  const view = { draw: vi.fn(), resize: vi.fn() };
  vi.spyOn(performance, "now").mockReturnValue(100);
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
    frames.set(++id, fn);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (key: number) => frames.delete(key));
  const present = (now: number) => {
    expect(frames.size).toBe(1);
    const fn = frames.get(id)!;
    frames.delete(id);
    fn(now);
  };
  const stop = startFlock(view, false);
  present(116);
  present(133);
  present(5100);
  expect(view.draw.mock.calls).toEqual([[0.1], [0.133], [5.1]]);
  stop();
  expect(frames.size).toBe(0);
});

it("paints a single plate when reduced motion is enabled", () => {
  const view = { draw: vi.fn(), resize: vi.fn() };
  const stop = startFlock(view, true);
  stop();
  expect(view.draw.mock.calls).toEqual([[0]]);
});
