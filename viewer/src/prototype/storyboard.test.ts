import { describe, expect, it } from "vitest";
import { PEAK_HOLD_SEC, WORDMARK_FADE_SEC } from "./brand-intro";
import {
  STORYBOARD_SCHEMA_VERSION,
  applyEasing,
  buildAutoStoryboardFromBeats,
  computeCameraPoseFromEvaluated,
  evaluateStoryboardAtTime,
  getStoryboardDurationSec,
  validateStoryboard,
  type EriduStoryboardV1,
} from "./storyboard";
import type { StoryBeat } from "./story-beats";

function makeSampleStoryboard(): EriduStoryboardV1 {
  return {
    version: STORYBOARD_SCHEMA_VERSION,
    title: "Test Chronicle",
    runId: "test-run-01",
    fps: 30,
    width: 1920,
    height: 1080,
    renderTier: "cinema_4k",
    theme: "light",
    atmosphere: "golden_hour",
    hideHud: true,
    audio: { bed: "ambient-desert-01" },
    shots: [
      {
        id: "shot-1",
        durationSec: 10,
        day: { from: 1, to: 11, ease: "linear" },
        camera: {
          kind: "orbit",
          target: "world",
          distance: [100, 60],
          yawDeg: 20,
          pitchDeg: [35, 25],
          orbitDegPerSec: 4,
          ease: "linear",
        },
        view: "city",
        curtain: {
          enabled: true,
          x: [0.0, 1.0],
          leftView: "city",
          rightView: "trade",
          ease: "linear",
        },
      },
      {
        id: "shot-2",
        durationSec: 10,
        day: { from: 95, to: 115, ease: "linear" },
        camera: {
          kind: "pan",
          fromPos: [0, 20, 40],
          toPos: [20, 30, 80],
          fromTarget: [0, 0, 0],
          toTarget: [10, 5, -10],
          ease: "linear",
        },
        view: "custom",
        customFilter: {
          enabled: true,
          version: 1,
          presetId: "agent_spotlight",
          preset: "agent_spotlight",
          selectedSeats: ["seat-1"],
          highlightSeats: ["seat-1"],
          dimBackground: 0.55,
          signalChannels: ["direct", "market"],
          tradeGoods: ["grain", "bread"],
          policyMetric: "policies",
          dimOthers: true,
          showTraffic: true,
          layers: {
            signals: true,
            signalChannels: { direct: true, market: true, order: false, trader: false, self: false },
          },
        },
        atmosphere: "cyber_dusk",
        theme: "dark",
        ceremony: "last_thought",
      },
    ],
    titleCards: [
      {
        id: "card-1",
        startSec: 2,
        endSec: 8,
        kicker: "Act I",
        heading: "Founding",
        subheading: "Days 1–11",
        position: "center",
        style: "editorial",
        fadeSec: 1,
      },
    ],
  };
}

describe("storyboard v1 schema & evaluator", () => {
  it("validates a correct storyboard and rejects malformed inputs with helpful messages", () => {
    const sb = makeSampleStoryboard();
    const okRes = validateStoryboard(sb);
    expect(okRes.ok).toBe(true);

    const bad = validateStoryboard({
      version: 2,
      title: "",
      shots: [
        {
          id: "dup",
          durationSec: 0,
          day: -5,
          camera: { kind: "zoom" },
          view: "invalid_view",
          curtain: { enabled: true, x: [0.2, 1.5] },
        },
        {
          id: "dup",
          durationSec: 5,
          day: 10,
          camera: { kind: "orbit" },
        },
      ],
      titleCards: [
        { id: "c1", startSec: 5, endSec: 3, heading: "" },
      ],
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.errors.length).toBeGreaterThanOrEqual(6);
      expect(bad.errors.some((e) => e.includes("version"))).toBe(true);
      expect(bad.errors.some((e) => e.includes("durationSec"))).toBe(true);
      expect(bad.errors.some((e) => e.includes("curtain.x"))).toBe(true);
      expect(bad.errors.some((e) => e.includes("duplicated"))).toBe(true);
      expect(bad.errors.some((e) => e.includes("endSec"))).toBe(true);
    }
  });

  it("evaluates all easing curves cleanly and clamps out-of-range t", () => {
    const easings = [
      "linear",
      "easeInOutCubic",
      "easeOutCubic",
      "easeInOutQuint",
      "smootherstep",
      "step",
    ] as const;
    for (const ease of easings) {
      expect(applyEasing(-0.5, ease)).toBe(0);
      expect(applyEasing(0, ease)).toBe(0);
      expect(applyEasing(1, ease)).toBe(1);
      expect(applyEasing(1.5, ease)).toBe(1);
    }
    expect(applyEasing(0.5, "linear")).toBe(0.5);
    expect(applyEasing(0.5, "easeInOutCubic")).toBeCloseTo(0.5, 5);
    expect(applyEasing(0.5, "easeOutCubic")).toBeCloseTo(0.875, 5);
    expect(applyEasing(0.5, "step")).toBe(0);
    expect(applyEasing(0.999, "step")).toBe(0);
    expect(applyEasing(Number.NaN, "easeInOutCubic")).toBe(0);
  });

  it("interpolates day, camera, 0..1 curtain sweep, and custom filters accurately", () => {
    const sb = makeSampleStoryboard();
    expect(getStoryboardDurationSec(sb)).toBe(20);

    const f0 = evaluateStoryboardAtTime(sb, 0);
    expect(f0.shotIndex).toBe(0);
    expect(f0.shotId).toBe("shot-1");
    expect(f0.day).toBe(1);
    expect(f0.act2Day).toBeNull();
    expect(f0.curtain).toEqual({ enabled: true, x: 0, leftView: "city", rightView: "trade", hairline: true });
    expect(f0.camera.distance).toBeCloseTo(100, 5);
    expect(f0.camera.fovDeg).toBe(45);
    expect(f0.camera.yawDeg).toBeCloseTo(20, 5);
    expect(f0.done).toBe(false);

    const fMid = evaluateStoryboardAtTime(sb, 5);
    expect(fMid.shotProgress01).toBeCloseTo(0.5, 5);
    expect(fMid.day).toBe(6);
    expect(fMid.curtain.x).toBeCloseTo(0.5, 5);
    expect(fMid.camera.distance).toBeCloseTo(80, 5);
    expect(fMid.camera.pitchDeg).toBeCloseTo(30, 5);
    expect(fMid.camera.yawDeg).toBeCloseTo(40, 5);

    const fEnd1 = evaluateStoryboardAtTime(sb, 9.999);
    expect(fEnd1.curtain.x).toBeGreaterThan(0.99);
  });

  it("routes act2Day strictly when day > 100 and interpolates pan camera pos/target", () => {
    const sb = makeSampleStoryboard();

    const fBefore = evaluateStoryboardAtTime(sb, 10);
    expect(fBefore.shotId).toBe("shot-2");
    expect(fBefore.day).toBe(95);
    expect(fBefore.act2Day).toBeNull();
    expect(fBefore.atmosphere).toBe("cyber_dusk");
    expect(fBefore.theme).toBe("dark");
    expect(fBefore.ceremony).toBe("last_thought");
    expect(fBefore.customFilter?.highlightSeats).toEqual(["seat-1"]);

    const fAct2 = evaluateStoryboardAtTime(sb, 15);
    expect(fAct2.day).toBe(105);
    expect(fAct2.act2Day).toBe(105);
    expect(fAct2.camera.pos).toEqual([10, 25, 60]);
    expect(fAct2.camera.target).toEqual([5, 2.5, -5]);

    const fDone = evaluateStoryboardAtTime(sb, 25);
    expect(fDone.done).toBe(true);
    expect(fDone.timeSec).toBe(20);
    expect(fDone.day).toBe(115);
    expect(fDone.act2Day).toBe(115);
  });

  it("computes smooth fade-in and fade-out opacity on title cards", () => {
    const sb = makeSampleStoryboard();
    expect(evaluateStoryboardAtTime(sb, 1.5).titleCards).toHaveLength(0);
    const fadeIn = evaluateStoryboardAtTime(sb, 2.5).titleCards;
    expect(fadeIn).toHaveLength(1);
    expect(fadeIn[0]!.opacity01).toBeGreaterThan(0.2);
    expect(fadeIn[0]!.opacity01).toBeLessThan(0.8);

    const hold = evaluateStoryboardAtTime(sb, 5).titleCards;
    expect(hold[0]!.opacity01).toBe(1);

    const fadeOut = evaluateStoryboardAtTime(sb, 7.5).titleCards;
    expect(fadeOut[0]!.opacity01).toBeGreaterThan(0.2);
    expect(fadeOut[0]!.opacity01).toBeLessThan(0.8);

    expect(evaluateStoryboardAtTime(sb, 8.5).titleCards).toHaveLength(0);
  });

  it("is strictly deterministic for identical timestamps", () => {
    const sb = makeSampleStoryboard();
    const a = evaluateStoryboardAtTime(sb, 13.37);
    const b = evaluateStoryboardAtTime(sb, 13.37);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("auto-builds valid 5-to-7 shot storyboards from beats (with and without Act II)", () => {
    const beats: StoryBeat[] = [
      {
        id: "r:18:trade_boom:",
        day: 18,
        kind: "trade_boom",
        salience: 0.6,
        title: "Trade boom across the valley",
        line: "14 carts on the roads.",
        focus: { kind: "world", radius: 48 },
        evidence: "carts.length 6→14",
      },
      {
        id: "r:42:policy_surge:",
        day: 42,
        kind: "policy_surge",
        salience: 0.55,
        title: "+12 new programs written",
        line: "Automation surged.",
        focus: { kind: "world", radius: 48 },
        evidence: "totalPolicies 20→32",
      },
      {
        id: "r:58:rank_change:seat-3",
        day: 58,
        kind: "rank_change",
        salience: 0.75,
        title: "Enki takes the lead",
        line: "Enki overtakes Ninsun.",
        seat: "seat-3",
        focus: { kind: "seat", seat: "seat-3", radius: 20 },
        evidence: "leader seat-1→seat-3",
      },
      {
        id: "r:72:castle_up:",
        day: 72,
        kind: "castle_up",
        salience: 1.0,
        title: "Castle rises to Level 3",
        line: "Citadel climbs.",
        focus: { kind: "castle", radius: 26 },
        evidence: "castle.level 2→3",
      },
      {
        id: "r:220:machine_multiple:x5",
        day: 220,
        kind: "machine_multiple",
        salience: 0.8,
        title: "×5 since the minds went quiet",
        line: "Running on code alone.",
        focus: { kind: "world", radius: 58 },
        evidence: "score/d100 4.8→5.1",
      },
    ];

    const sbRich = buildAutoStoryboardFromBeats("rich-run", beats, {
      title: "Rich Run Film",
      totalDays: 100,
      afterlifeLastDay: 400,
    });
    expect(validateStoryboard(sbRich).ok).toBe(true);
    expect(sbRich.shots.length).toBeGreaterThanOrEqual(5);
    expect(sbRich.shots.length).toBeLessThanOrEqual(7);
    expect(sbRich.shots.some((s) => s.curtain?.enabled)).toBe(true);
    expect(sbRich.shots.some((s) => s.customFilter?.highlightSeats?.includes("seat-3"))).toBe(true);
    expect(sbRich.shots.some((s) => s.ceremony === "last_thought")).toBe(true);
    expect(sbRich.shots.some((s) => s.id === "act2_coda")).toBe(true);
    expect(sbRich.width).toBe(3840);
    expect(sbRich.height).toBe(2160);
    expect(sbRich.fps).toBe(30);
    expect(sbRich.shots.find((s) => s.curtain?.enabled)?.curtain?.x).toEqual([0.0, 1.0]);
    expect(sbRich.shots.find((s) => s.customFilter?.enabled)?.customFilter?.signalChannels).toEqual([
      "direct",
      "market",
      "order",
      "trader",
      "self",
    ]);

    const sbEmpty = buildAutoStoryboardFromBeats("empty-run", []);
    expect(validateStoryboard(sbEmpty).ok).toBe(true);
    expect(sbEmpty.shots.length).toBeGreaterThanOrEqual(5);
    expect(sbEmpty.shots.length).toBeLessThanOrEqual(7);
  });

  it("normalizes legacy signal channel aliases to canonical D1 'direct' and rejects invalid channels", () => {
    const legacy = makeSampleStoryboard();
    (legacy.shots[1]!.customFilter!.signalChannels as unknown as string[]) = ["signal", "import", "market"];
    const res = validateStoryboard(legacy);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.storyboard.shots[1]!.customFilter?.signalChannels).toEqual(["direct", "market"]);
    }

    const invalid = makeSampleStoryboard();
    (invalid.shots[1]!.customFilter!.signalChannels as unknown as string[]) = ["bogus"];
    expect(validateStoryboard(invalid).ok).toBe(false);
  });

  it("computes pure world camera pose f(t) for spherical orbit and explicit pos", () => {
    const spherical = computeCameraPoseFromEvaluated(
      {
        kind: "orbit",
        target: "world",
        distance: 100,
        yawDeg: 0,
        pitchDeg: 0,
        fovDeg: 50,
        orbitDegPerSec: 4,
      },
      [10, 5, -2],
    );
    expect(spherical.target).toEqual([10, 5, -2]);
    expect(spherical.fovDeg).toBe(50);
    expect(spherical.pos[0]).toBeCloseTo(10, 5);
    expect(spherical.pos[1]).toBeCloseTo(5, 5);
    expect(spherical.pos[2]).toBeCloseTo(98, 5);

    const explicit = computeCameraPoseFromEvaluated(
      {
        kind: "pose",
        target: "castle",
        distance: 50,
        yawDeg: 30,
        pitchDeg: 20,
        fovDeg: 38,
        pos: [1, 2, 3],
        orbitDegPerSec: 0,
      },
      [4, 5, 6],
    );
    expect(explicit).toEqual({ pos: [1, 2, 3], target: [4, 5, 6], fovDeg: 38 });
  });

  it("rejects unknown keys with Levenshtein <=2 suggestions and unrecognized customFilter presets (Opus #212)", () => {
    const sbWithTypo = makeSampleStoryboard() as unknown as Record<string, unknown>;
    sbWithTypo.shotz = [];
    const r1 = validateStoryboard(sbWithTypo);
    expect(r1.ok).toBe(false);
    if (!r1.ok) {
      expect(r1.errors.some((e) => e.includes("shotz") && e.includes("did you mean 'shots'"))).toBe(true);
    }

    const sbBadPreset = makeSampleStoryboard();
    (sbBadPreset.shots[1]!.customFilter as unknown as Record<string, unknown>).preset = "signal_nerve";
    const r2 = validateStoryboard(sbBadPreset);
    expect(r2.ok).toBe(false);
    if (!r2.ok) {
      expect(r2.errors.some((e) => e.includes("signal_nerve") && e.includes("did you mean 'signal_nerves'"))).toBe(true);
    }

    const sbBadLayerKey = makeSampleStoryboard();
    ((sbBadLayerKey.shots[1]!.customFilter as unknown as Record<string, unknown>).layers as Record<string, unknown>).signal = true;
    const r3 = validateStoryboard(sbBadLayerKey);
    expect(r3.ok).toBe(false);
    if (!r3.ok) {
      expect(r3.errors.some((e) => e.includes("signal") && e.includes("did you mean 'signals'"))).toBe(true);
    }

    // Accepts presetId alias when preset value is valid
    const sbAlias = makeSampleStoryboard();
    delete (sbAlias.shots[1]!.customFilter as unknown as Record<string, unknown>).preset;
    (sbAlias.shots[1]!.customFilter as unknown as Record<string, unknown>).presetId = "signal_nerves";
    expect(validateStoryboard(sbAlias).ok).toBe(true);

    // buildAutoStoryboardFromBeats skips cross-agent claims when crossAgentTotal === 0
    const autoNoCross = buildAutoStoryboardFromBeats("solo-city", [], {
      totalDays: 100,
      signalSummary: { direct: 0, market: 0, order: 0, trader: 0, self: 12, crossAgentTotal: 0 },
    });
    expect(validateStoryboard(autoNoCross).ok).toBe(true);
    const spot = autoNoCross.shots.find((s) => s.id === "leader_spotlight");
    expect(spot?.customFilter?.signalChannels).toEqual(["self"]);
  });

  it("supports Wave 4 brand_intro, brand_outro, watermark, dawn_eridu, and procedural audio defaults", () => {
    const auto = buildAutoStoryboardFromBeats("brand-city", [], { totalDays: 100 });
    expect(validateStoryboard(auto).ok).toBe(true);
    expect(auto.watermark).toBe(true);
    expect(auto.audio?.bed).toBe("procedural");
    expect(auto.shots[0]?.kind).toBe("brand_intro");
    expect(auto.shots[0]?.atmosphere).toBe("dawn_eridu");
    expect(auto.shots.at(-1)?.kind).toBe("brand_outro");

    const fIntroHold = evaluateStoryboardAtTime(auto, 0.4 + PEAK_HOLD_SEC * 0.5);
    expect(fIntroHold.shotKind).toBe("brand_intro");
    expect(fIntroHold.brandIntro?.phase).toBe("P2");
    expect(fIntroHold.watermark).toBe(false);

    const fIntro = evaluateStoryboardAtTime(auto, 0.4 + PEAK_HOLD_SEC + WORDMARK_FADE_SEC + 0.1);
    expect(fIntro.shotKind).toBe("brand_intro");
    expect(fIntro.brandIntro?.phase).toBe("P3");
    expect(fIntro.watermark).toBe(false);

    const fScene = evaluateStoryboardAtTime(auto, 4.0);
    expect(fScene.shotKind).toBe("scene");
    expect(fScene.brandIntro).toBeNull();
    expect(fScene.watermark).toBe(true);

    const total = getStoryboardDurationSec(auto);
    const fOutro = evaluateStoryboardAtTime(auto, total - 1.0);
    expect(fOutro.shotKind).toBe("brand_outro");
    expect(fOutro.brandOutro).not.toBeNull();
    expect(fOutro.watermark).toBe(false);
  });

  it("grounds Act I ceremony cutoff day for both 100-day and 200-day runs (Astra R2 P0)", () => {
    const auto100 = buildAutoStoryboardFromBeats("run-100", [], { totalDays: 100 });
    const cer100 = auto100.shots.find((s) => s.ceremony === "last_thought");
    expect(cer100?.day).toBe(100);

    const auto200 = buildAutoStoryboardFromBeats("run-200", [], { totalDays: 200 });
    const cer200 = auto200.shots.find((s) => s.ceremony === "last_thought");
    expect(cer200?.day).toBe(200);
  });
});
