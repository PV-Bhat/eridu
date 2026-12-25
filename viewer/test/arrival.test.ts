import { afterEach, expect, it, vi } from "vitest";
import { arrivalProgress, getArrivalEvents, _resetArrivalForTests } from "../src/arrival";
import { BOAT_COUNT, FLOCK_COUNT, paintFlock, startFlock } from "../src/swarm-art";

afterEach(() => {
  _resetArrivalForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function createMockCtx() {
  const grad = { addColorStop: vi.fn() };
  return {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    fillRect: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    setTransform: vi.fn(),
    drawImage: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    createLinearGradient: vi.fn(() => grad),
    createRadialGradient: vi.fn(() => grad),
  };
}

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

it("fills solar rays progressively across 0% -> 50% -> 100% and clamps out-of-range values", () => {
  const mainCtx = createMockCtx();
  const mainSurface = { width: 0, height: 0, getContext: vi.fn(() => mainCtx) };
  const view = paintFlock(
    mainSurface as unknown as HTMLCanvasElement,
    (w, h) => ({ width: w, height: h, getContext: vi.fn(() => createMockCtx()) } as unknown as HTMLCanvasElement),
  );
  view.resize(1280, 800, 1);
  view.setStill(true);

  mainCtx.arc.mockClear();
  view.setProgress(-0.5);
  view.draw(0);
  const arcsAtZero = mainCtx.arc.mock.calls.length;

  mainCtx.arc.mockClear();
  view.setProgress(0.5);
  view.draw(0);
  const arcsAtHalf = mainCtx.arc.mock.calls.length;

  mainCtx.arc.mockClear();
  mainCtx.fill.mockClear();
  view.setProgress(1.5);
  view.draw(0);
  const arcsAtFull = mainCtx.arc.mock.calls.length;
  const fillsAtFullSingleFrame = mainCtx.fill.mock.calls.length;

  expect(arcsAtZero).toBe(0);
  expect(arcsAtHalf).toBeGreaterThan(0);
  expect(arcsAtFull).toBe(arcsAtHalf);
  expect(FLOCK_COUNT).toBe(72);
  expect(BOAT_COUNT).toBe(7);
  expect(fillsAtFullSingleFrame).toBeGreaterThan(FLOCK_COUNT + BOAT_COUNT);
  expect(fillsAtFullSingleFrame).toBeLessThan(180);
});

it("glides boats and organized bird flocks over time and holds still under reduced motion", () => {
  const mainCtx = createMockCtx();
  const mainSurface = { width: 0, height: 0, getContext: vi.fn(() => mainCtx) };
  const view = paintFlock(
    mainSurface as unknown as HTMLCanvasElement,
    (w, h) => ({ width: w, height: h, getContext: vi.fn(() => createMockCtx()) } as unknown as HTMLCanvasElement),
  );
  view.resize(1440, 900, 1);
  view.setProgress(0);

  // Animated mode: boat translations advance smoothly between t=0 and t=4.
  view.setStill(false);
  mainCtx.translate.mockClear();
  view.draw(0);
  const boatPosAtZero = mainCtx.translate.mock.calls.map(([x, y]) => [Number(x.toFixed(2)), Number(y.toFixed(2))]);
  expect(boatPosAtZero.length).toBe(BOAT_COUNT);

  mainCtx.translate.mockClear();
  view.draw(4);
  const boatPosAtFour = mainCtx.translate.mock.calls.map(([x, y]) => [Number(x.toFixed(2)), Number(y.toFixed(2))]);
  expect(boatPosAtFour.length).toBe(BOAT_COUNT);
  expect(boatPosAtFour).not.toEqual(boatPosAtZero);

  // Reduced-motion mode: positions stay frozen at the composed t=0 tableau.
  view.setStill(true);
  mainCtx.translate.mockClear();
  view.draw(0);
  const stillAtZero = mainCtx.translate.mock.calls.map(([x, y]) => [Number(x.toFixed(2)), Number(y.toFixed(2))]);
  mainCtx.translate.mockClear();
  view.draw(4);
  const stillAtFour = mainCtx.translate.mock.calls.map(([x, y]) => [Number(x.toFixed(2)), Number(y.toFixed(2))]);
  expect(stillAtFour).toEqual(stillAtZero);
});

it("keeps website loading invisible until a game is requested",()=>{
  const read=vi.fn();
  vi.stubGlobal("document",{getElementById:read});
  arrivalProgress(1,"Ready");
  expect(getArrivalEvents()).toEqual([]);
  expect(read).not.toHaveBeenCalled();
});
