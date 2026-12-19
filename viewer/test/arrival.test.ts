import { afterEach, expect, it, vi } from "vitest";
import { arrivalProgress, beginArrival, finishArrival } from "../src/arrival";
import { BOAT_COUNT, FLOCK_COUNT, paintFlock, startFlock } from "../src/swarm-art";

afterEach(() => {
  finishArrival(true);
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

it("tracks arrival progress state, CSS progress variable, and ready transition", () => {
  const titleEl = { textContent: "" };
  const detailEl = { textContent: "" };
  const fillEl = { style: { width: "" } };
  const pctEl = { textContent: "" };
  const barAttrs = new Map<string, string>();
  const barEl = { setAttribute: (k: string, v: string) => barAttrs.set(k, v) };
  const props = new Map<string, string>();
  const panel = {
    hidden: false,
    dataset: {} as Record<string, string>,
    style: { setProperty: (k: string, v: string) => props.set(k, v) },
    setAttribute: vi.fn(),
    removeAttribute: vi.fn(),
    prepend: vi.fn(),
    querySelector(sel: string) {
      if (sel === "strong") return titleEl;
      if (sel === ".reading span") return detailEl;
      if (sel === ".progress-fill") return fillEl;
      if (sel === ".progress .pct") return pctEl;
      if (sel === ".progress") return barEl;
      return null;
    },
  };
  const makeCanvas = () => ({
    width: 0,
    height: 0,
    setAttribute: vi.fn(),
    cloneNode: () => makeCanvas(),
    replaceWith: vi.fn(),
    remove: vi.fn(),
    getContext: () => createMockCtx(),
  });
  vi.stubGlobal("location", { search: "" });
  vi.stubGlobal("innerWidth", 1440);
  vi.stubGlobal("innerHeight", 900);
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("window", {
    matchMedia: () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setTimeout: (fn: () => void) => {
      fn();
      return 1;
    },
  });
  vi.stubGlobal("document", {
    getElementById: (id: string) => (id === "arrival" ? panel : null),
    createElement: () => makeCanvas(),
  });

  beginArrival();
  expect(panel.dataset.state).toBe("loading");
  expect(pctEl.textContent).toBe("5%");
  expect(barAttrs.get("aria-valuenow")).toBe("5");

  arrivalProgress(0.62, "Reading the run", "ASTRA · 3.1 / 5.1 MB");
  expect(panel.dataset.state).toBe("loading");
  expect(props.get("--arrival-progress")).toBe("0.6200");
  expect(titleEl.textContent).toBe("Reading the run");
  expect(detailEl.textContent).toBe("ASTRA · 3.1 / 5.1 MB");
  expect(pctEl.textContent).toBe("62%");

  arrivalProgress(1, "Observatory ready", "Day 100");
  expect(panel.dataset.state).toBe("ready");
  expect(props.get("--arrival-progress")).toBe("1.0000");
  expect(pctEl.textContent).toBe("100%");
});
