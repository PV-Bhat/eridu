import { describe, expect, it } from "vitest";
import {
  CURTAIN_HANDLE_HALF_WIDTH_PX,
  CURTAIN_SNAP_RATIOS,
  clampCurtainRatio,
  clampInteractiveCurtainRatio,
  computeCurtainBounds,
  computeCurtainLayout,
  ratioFromPointerClientX,
  resolveCurtainLabels,
  stepCurtainRatioByKey,
  type CurtainOverlayHandle,
} from "./curtain-overlay";

describe("CurtainOverlay math, safe bounds & pixel-driven handle contract", () => {
  it("uses 22px half-width for translate3d(splitPx - 22px, 0, 0) grip alignment", () => {
    expect(CURTAIN_HANDLE_HALF_WIDTH_PX).toBe(22);
    expect(CURTAIN_SNAP_RATIOS).toEqual([0.25, 0.5, 0.75]);
  });

  it("clamps programmatic curtain ratio across full [0, 1] and interactive ratio to [MIN, MAX]", () => {
    expect(clampCurtainRatio(-0.5)).toBe(0);
    expect(clampCurtainRatio(0)).toBe(0);
    expect(clampCurtainRatio(0.5)).toBe(0.5);
    expect(clampCurtainRatio(1)).toBe(1);
    expect(clampCurtainRatio(1.5)).toBe(1);
    expect(clampCurtainRatio(Number.NaN)).toBe(0.5);

    // At 1280px: 28/1280 = 0.021875 < 0.04 => MIN = 0.04, MAX = 0.96
    expect(computeCurtainBounds(1280)).toEqual({ min: 0.04, max: 0.96 });
    expect(clampInteractiveCurtainRatio(0, 1280)).toBe(0.04);
    expect(clampInteractiveCurtainRatio(1, 1280)).toBe(0.96);

    // At 500px: 28/500 = 0.056 > 0.04 => MIN = 0.056, MAX = 0.944
    const narrow = computeCurtainBounds(500);
    expect(narrow.min).toBeCloseTo(0.056, 5);
    expect(narrow.max).toBeCloseTo(0.944, 5);
    expect(clampInteractiveCurtainRatio(0.01, 500)).toBeCloseTo(0.056, 5);
    expect(clampInteractiveCurtainRatio(0.99, 500)).toBeCloseTo(0.944, 5);
  });

  it("computes integer CSS pixel split and smart label visibility", () => {
    const leftEdge = computeCurtainLayout(0, 1000);
    expect(leftEdge.splitPx).toBe(0);
    expect(leftEdge.handleCenterPx).toBe(0);
    expect(leftEdge.handleEdgeSide).toBe("left");
    expect(leftEdge.showLeftLabel).toBe(false);
    expect(leftEdge.showRightLabel).toBe(true);

    const mid = computeCurtainLayout(0.5, 1000);
    expect(mid.splitPx).toBe(500);
    expect(mid.handleCenterPx).toBe(500);
    expect(mid.handleEdgeSide).toBe("center");
    expect(mid.showLeftLabel).toBe(true);
    expect(mid.showRightLabel).toBe(true);

    const rightEdge = computeCurtainLayout(1, 1000);
    expect(rightEdge.splitPx).toBe(1000);
    expect(rightEdge.handleCenterPx).toBe(1000);
    expect(rightEdge.handleEdgeSide).toBe("right");
    expect(rightEdge.showLeftLabel).toBe(true);
    expect(rightEdge.showRightLabel).toBe(false);
  });

  it("maps pointer clientX into safe [MIN, MAX] relative to container rect", () => {
    expect(ratioFromPointerClientX(50, 100, 800)).toBe(0.04);
    expect(ratioFromPointerClientX(100, 100, 800)).toBe(0.04);
    expect(ratioFromPointerClientX(500, 100, 800)).toBe(0.5);
    expect(ratioFromPointerClientX(900, 100, 800)).toBe(0.96);
    expect(ratioFromPointerClientX(1200, 100, 800)).toBe(0.96);
    expect(ratioFromPointerClientX(300, 100, 0)).toBe(0.5);
  });

  it("supports keyboard stepping (±0.01 fine, ±0.10 Shift), Home=MIN, End=MAX", () => {
    expect(stepCurtainRatioByKey(0.5, "ArrowLeft", false, 1000)).toBe(0.49);
    expect(stepCurtainRatioByKey(0.5, "ArrowRight", false, 1000)).toBe(0.51);
    expect(stepCurtainRatioByKey(0.5, "ArrowLeft", true, 1000)).toBe(0.4);
    expect(stepCurtainRatioByKey(0.5, "ArrowRight", true, 1000)).toBe(0.6);
    expect(stepCurtainRatioByKey(0.06, "ArrowLeft", true, 1000)).toBe(0.04);
    expect(stepCurtainRatioByKey(0.94, "ArrowRight", true, 1000)).toBe(0.96);
    expect(stepCurtainRatioByKey(0.42, "Home", false, 1000)).toBe(0.04);
    expect(stepCurtainRatioByKey(0.42, "End", false, 1000)).toBe(0.96);
    expect(stepCurtainRatioByKey(0.42, "Enter", false, 1000)).toBeNull();
  });

  it("exposes CurtainOverlayHandle.setLivePx for pixel-locked post-present sync", () => {
    let observedPx = -1;
    let observedRatio = -1;
    const handle: CurtainOverlayHandle = {
      setLivePx: (px, r) => {
        observedPx = Math.round(px);
        observedRatio = clampCurtainRatio(r);
      },
      setLiveRatio: (r) => {
        observedRatio = clampCurtainRatio(r);
      },
    };
    handle.setLivePx(640, 0.5);
    expect(observedPx).toBe(640);
    expect(observedRatio).toBe(0.5);
    handle.setLiveRatio(1.4);
    expect(observedRatio).toBe(1);
  });

  it("names the day of Act II on the Score side and Day 100 on every other lens", () => {
    const at = (activeRightView: "score" | "trade", act2Day: number) =>
      resolveCurtainLabels({ leftLabel: "City · Day 100", rightLabel: "ignored", activeRightView, act2: true, act2Day });
    expect(at("score", 101)).toEqual({ left: "City · Day 100", right: "Score · Day 101" });
    expect(at("score", 400).right).toBe("Score · Day 400");
    expect(at("trade", 250)).toEqual({ left: "City · Day 100", right: "Trade · Day 100 record" });
  });
});
