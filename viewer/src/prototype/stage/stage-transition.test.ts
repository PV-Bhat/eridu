import { describe, expect, it } from "vitest";
import {
  STAGE_HIDE_DECOR_THRESHOLD,
  STAGE_RIPPLE_LAG,
  STAGE_TARGET_AGENTS,
  STAGE_TARGET_CITY,
  STAGE_TARGET_LENS,
  STAGE_TARGET_POLICIES,
  STAGE_TRANSITION_DURATION_MS,
  StageTransitionMachine,
  cubicEaseInOut,
  evalRadialRipple,
  evalStageTrack,
  evalStageTracks,
  quinticEase,
  stageTargetForView,
} from "./stage-transition";
import {
  STAGE_CAP_LANDMARK,
  STAGE_CAP_ORDINARY,
  STAGE_LAYER_LIFT_STEP,
  STAGE_LAYER_RANK,
  STAGE_PLATE_DARK,
  STAGE_PLATE_LIGHT,
  STAGE_PORCELAIN_PALETTE,
  STAGE_RELIEF_SCALE_LANDMARK,
  STAGE_RELIEF_SCALE_ORDINARY,
  applyStagePlateTheme,
  captureStageUniformSnapshot,
  createStageFlattenUniforms,
  evalStageCompressedHeight,
  restoreStageUniformSnapshot,
  softCapHeight,
  stageLayerLiftOffset,
} from "./stage-flatten";

describe("stage-transition (420 ms cubic survey plate choreography)", () => {
  it("evaluates cubic ease-in-out and quintic smootherstep with exact boundary values and monotonicity", () => {
    for (const ease of [cubicEaseInOut, quinticEase]) {
      expect(ease(-0.5)).toBe(0);
      expect(ease(0)).toBe(0);
      expect(ease(0.5)).toBeCloseTo(0.5, 6);
      expect(ease(1)).toBe(1);
      expect(ease(1.5)).toBe(1);

      let prev = 0;
      for (let i = 1; i <= 40; i++) {
        const cur = ease(i / 40);
        expect(cur).toBeGreaterThanOrEqual(prev);
        prev = cur;
      }
    }
  });

  it("evaluates full plate tracks over [0, 1] and keeps sun shadows active (disableShadows = false)", () => {
    const t0 = evalStageTracks(0);
    expect(t0.whiteout).toBe(0);
    expect(t0.flatten).toBe(0);
    expect(t0.prominence).toBe(0);
    expect(t0.connections).toBe(0);
    expect(t0.hideDecor).toBe(false);
    expect(t0.disableShadows).toBe(false);

    const tMid = evalStageTracks(0.5);
    expect(tMid.whiteout).toBeCloseTo(0.5, 6);
    expect(tMid.flatten).toBeCloseTo(0.5, 6);
    expect(tMid.hideDecor).toBe(false);
    expect(tMid.disableShadows).toBe(false);

    const tGate = evalStageTracks(STAGE_HIDE_DECOR_THRESHOLD);
    expect(tGate.hideDecor).toBe(true);
    expect(tGate.disableShadows).toBe(false);
    expect(tGate.connections).toBeGreaterThan(0);

    const t1 = evalStageTracks(1);
    expect(t1.whiteout).toBe(1);
    expect(t1.flatten).toBe(1);
    expect(t1.prominence).toBe(1);
    expect(t1.connections).toBe(1);
    expect(t1.hideDecor).toBe(true);
    expect(t1.disableShadows).toBe(false);
  });

  it("completes a full 0->1 transition in exactly 420ms independent of playback pause", () => {
    expect(STAGE_TRANSITION_DURATION_MS).toBe(420);
    const m = new StageTransitionMachine(0, STAGE_TRANSITION_DURATION_MS);
    m.setTarget(1);
    expect(m.isTransitioning).toBe(true);
    expect(m.direction).toBe(1);

    // Step in 20ms frames (21 frames = 420ms)
    for (let i = 0; i < 20; i++) {
      const dirty = m.step(20);
      expect(dirty).toBe(true);
      expect(m.phase).toBeGreaterThan(0);
      expect(m.phase).toBeLessThan(1);
    }
    expect(m.step(20)).toBe(true);
    expect(m.phase).toBe(1);
    expect(m.isTransitioning).toBe(false);
    expect(m.direction).toBe(0);
    expect(m.step(20)).toBe(false);
  });

  it("never restarts or snaps on mid-flight reversal and holds plate on lens-to-lens switch", () => {
    const m = new StageTransitionMachine(0, 420);
    m.setTarget(stageTargetForView("agents"));
    m.step(70);
    m.step(70);
    m.step(70); // 210ms => phase === 0.5
    expect(m.phase).toBeCloseTo(0.5, 6);

    // Reverse to City mid-flight without snapping
    m.setTarget(stageTargetForView("city"));
    expect(m.phase).toBeCloseTo(0.5, 6);
    expect(m.direction).toBe(-1);

    m.step(52.5);
    m.step(52.5); // 0.5 -> 0.25 (each step <= 100ms clamp)
    expect(m.phase).toBeCloseTo(0.25, 6);

    // Switch to Policies (full plate target 1.0)
    m.setTarget(stageTargetForView("policies"));
    expect(m.phase).toBeCloseTo(0.25, 6);
    expect(m.direction).toBe(1);

    // Finish settling at 1.0
    for (let i = 0; i < 6; i++) m.step(60);
    expect(m.phase).toBe(1);

    // Lens-to-lens switch (Policies -> Signals -> Agents) holds plate at 1.0 with zero dip
    expect(m.setTarget(stageTargetForView("signals"))).toBe(false);
    expect(m.phase).toBe(1);
    expect(m.isTransitioning).toBe(false);
    expect(m.setTarget(stageTargetForView("agents"))).toBe(false);
    expect(m.phase).toBe(1);
  });

  it("evaluates radial ripple with focus leading rim and exact 0/1 endpoint saturation", () => {
    expect(evalRadialRipple(0, 0, 160, STAGE_RIPPLE_LAG)).toBe(0);
    expect(evalRadialRipple(0, 160, 160, STAGE_RIPPLE_LAG)).toBe(0);
    expect(evalRadialRipple(1, 0, 160, STAGE_RIPPLE_LAG)).toBe(1);
    expect(evalRadialRipple(1, 160, 160, STAGE_RIPPLE_LAG)).toBe(1);

    const centerMid = evalRadialRipple(0.5, 0, 160, STAGE_RIPPLE_LAG);
    const edgeMid = evalRadialRipple(0.5, 160, 160, STAGE_RIPPLE_LAG);
    expect(centerMid).toBeGreaterThan(edgeMid);
    expect(centerMid).toBeGreaterThan(0.5);
    expect(edgeMid).toBeGreaterThan(0);
  });

  it("maps City to 0.0 and every non-City lens to full plate strength 1.0", () => {
    expect(stageTargetForView("city")).toBe(STAGE_TARGET_CITY);
    expect(stageTargetForView("agents")).toBe(STAGE_TARGET_AGENTS);
    expect(stageTargetForView("policies")).toBe(STAGE_TARGET_POLICIES);
    expect(stageTargetForView("signals")).toBe(STAGE_TARGET_LENS);
    expect(stageTargetForView("trade")).toBe(STAGE_TARGET_LENS);
    expect(stageTargetForView("awake")).toBe(STAGE_TARGET_LENS);
    expect(stageTargetForView("score")).toBe(STAGE_TARGET_LENS);
    expect(stageTargetForView("custom")).toBe(STAGE_TARGET_LENS);
    expect(evalStageTrack(0.5, 0.5, 0.5)).toBe(1);
  });
});

describe("stage-flatten (50%/70% linear relief & §1.2 Light/Dark survey plate uniforms)", () => {
  it("scales ordinary buildings to 50% relief and landmarks to 70% relief without clamping", () => {
    expect(STAGE_CAP_ORDINARY).toBe(1.0);
    expect(STAGE_CAP_LANDMARK).toBe(2.0);
    expect(STAGE_RELIEF_SCALE_ORDINARY).toBe(0.5);
    expect(STAGE_RELIEF_SCALE_LANDMARK).toBe(0.7);

    expect(softCapHeight(0, STAGE_CAP_ORDINARY)).toBe(0);
    expect(softCapHeight(10, STAGE_CAP_ORDINARY)).toBeCloseTo(5.0, 6);
    expect(softCapHeight(20, STAGE_CAP_ORDINARY)).toBeCloseTo(10.0, 6);
    expect(softCapHeight(20, STAGE_CAP_LANDMARK)).toBeCloseTo(14.0, 6);
    expect(softCapHeight(20, STAGE_CAP_LANDMARK)).toBeGreaterThan(softCapHeight(20, STAGE_CAP_ORDINARY));

    expect(evalStageCompressedHeight(12, 0, STAGE_CAP_ORDINARY)).toBe(12);
    expect(evalStageCompressedHeight(12, 1, STAGE_CAP_ORDINARY)).toBeCloseTo(6, 6);
    expect(evalStageCompressedHeight(12, 1, STAGE_CAP_LANDMARK)).toBeCloseTo(8.4, 6);

    expect(STAGE_LAYER_LIFT_STEP).toBe(0.004);
    expect(stageLayerLiftOffset("terrain")).toBe(0);
    expect(stageLayerLiftOffset("pads")).toBeCloseTo(0.004, 6);
    expect(stageLayerLiftOffset("plinths")).toBeCloseTo(0.008, 6);
    expect(stageLayerLiftOffset("relief")).toBeCloseTo(0.012, 6);
    expect(stageLayerLiftOffset("roads")).toBeCloseTo(0.016, 6);
    expect(STAGE_LAYER_RANK.roads).toBeGreaterThan(STAGE_LAYER_RANK.relief);
  });

  it("matches exact §1.2 Light & Dark survey plate palettes and switches themes cleanly", () => {
    expect(STAGE_PLATE_LIGHT.ground).toBe(0xddd2bd);
    expect(STAGE_PLATE_LIGHT.parcel).toBe(0xe4dac8);
    expect(STAGE_PLATE_LIGHT.road).toBe(0xc6b79c);
    expect(STAGE_PLATE_LIGHT.reliefTop).toBe(0xece4d4);
    expect(STAGE_PLATE_LIGHT.parcelEdge).toBe(0xc9bca4);
    expect(STAGE_PLATE_LIGHT.roofBase).toBe(0xe0cfba);
    expect(STAGE_PLATE_LIGHT.roofHueKeep).toBe(0.22);
    expect(STAGE_PLATE_LIGHT.water).toBe(0xabbdc1);
    expect(STAGE_PLATE_LIGHT.bridge).toBe(0xece4d4);
    expect(STAGE_PLATE_LIGHT.trees).toBe(0xbcc0a4);
    expect(STAGE_PLATE_LIGHT.bg).toBe(0xe9e1d2);

    expect(STAGE_PLATE_DARK.ground).toBe(0x1b2335);
    expect(STAGE_PLATE_DARK.parcel).toBe(0x1f2940);
    expect(STAGE_PLATE_DARK.road).toBe(0x2c3752);
    expect(STAGE_PLATE_DARK.reliefTop).toBe(0x34405c);
    expect(STAGE_PLATE_DARK.parcelEdge).toBe(0x28324a);
    expect(STAGE_PLATE_DARK.roofBase).toBe(0x303b55);
    expect(STAGE_PLATE_DARK.roofHueKeep).toBe(0.15);
    expect(STAGE_PLATE_DARK.water).toBe(0x0f1c30);
    expect(STAGE_PLATE_DARK.bridge).toBe(0x3e4d70);
    expect(STAGE_PLATE_DARK.trees).toBe(0x26344a);
    expect(STAGE_PLATE_DARK.bg).toBe(0x151c2c);

    // Backward-compatible alias matches Light Limestone palette (never white porcelain!)
    expect(STAGE_PORCELAIN_PALETTE.bg).toBe(0xe9e1d2);
    expect(STAGE_PORCELAIN_PALETTE.ground).toBe(0xddd2bd);
    expect(STAGE_PORCELAIN_PALETTE.reliefTop).toBe(0xece4d4);
    expect(STAGE_PORCELAIN_PALETTE.parcelEdge).toBe(0xc9bca4);
    expect(STAGE_PORCELAIN_PALETTE.water).toBe(0xabbdc1);

    const u = createStageFlattenUniforms("light");
    expect(u.uStageGroundCol.value.getHex()).toBe(0xddd2bd);
    expect(u.uStageRoofHueKeep.value).toBe(0.22);

    applyStagePlateTheme(u, "dark");
    expect(u.uStageGroundCol.value.getHex()).toBe(0x1b2335);
    expect(u.uStageRoofHueKeep.value).toBe(0.15);

    u.uStage.value = 1.0;
    u.uStageFlatten.value = 1.0;
    u.uStageWhiteout.value = 1.0;
    const snap = captureStageUniformSnapshot(u);

    u.uStage.value = 0;
    u.uStageFlatten.value = 0;
    u.uStageWhiteout.value = 0;

    restoreStageUniformSnapshot(u, snap);
    expect(u.uStage.value).toBe(1.0);
    expect(u.uStageFlatten.value).toBe(1.0);
    expect(u.uStageWhiteout.value).toBe(1.0);
  });
});
