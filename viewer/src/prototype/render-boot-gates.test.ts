import { afterEach, describe, expect, it, vi } from "vitest";
import { Color, ShaderChunk } from "three";
import { pixelRatio } from "./graphics";
import { PEAK_HOLD_SEC, VEIL_REVEAL_SEC, brandIntroFrame } from "./brand-intro";
import {
  _resetArrivalForTests,
  arrivalProgress,
  arrivalTrack,
  beginArrival,
  computeArrivalTrackProgress,
  computeGlideTarget,
  finishArrival,
  getArrivalEvents,
} from "../arrival";
import { clearAfterlifeCache, listAvailableRuns, loadRunAfterlifeResult } from "./run-adapter";
import { buildFusedFilmicLutOutputFragmentShader, computeSkyHorizonLinear } from "./materials";
import { createFilmicLutShaderConfig } from "./living-city";
import {
  POST_REVEAL_GAP_THRESHOLD_MS,
  POST_REVEAL_IDLE_DELAY_MS,
  computeCurtainSplitPx,
  computeEffectiveFogDensity,
  quantizeShadowExtent,
  shouldHoldEmptyValleyDraw,
} from "./scene";
import {
  getActiveBackgroundTask,
  getBootPerfMarks,
  recordFirstDrawResourceCounts,
  recordPostRevealFrameGap,
  recordProgramsAtCompileEnd,
  recordRendersBeforeSetFrame,
  withBackgroundTask,
} from "./perf/boot-critical";

describe("Blueprint §6.1 Maximum pixel cap (graphics.ts)", () => {
  it("caps Maximum 200% render target at 8.3M pixels (3840x2160) instead of 12M", () => {
    const w = 2560;
    const h = 1440;
    const pr = pixelRatio("200", 1, w, h, 8192);
    const totalPixels = w * pr * (h * pr);
    expect(totalPixels).toBeLessThanOrEqual(8_300_005);
    expect(totalPixels).toBeGreaterThan(8_200_000);
  });

  it("keeps Balanced 1600x900 and Performance 75% exact", () => {
    expect(pixelRatio("100", 1, 1600, 900, 8192)).toBeCloseTo(1.0, 5);
    expect(pixelRatio("75", 1, 1600, 900, 8192)).toBeCloseTo(0.75, 5);
    expect(pixelRatio("200", 1, 1600, 900, 8192)).toBeCloseTo(2.0, 5); // 3200x1800 = 5.76M < 8.3M
  });
});

describe("Blueprint §1.3 Navy pre-dawn arrival guard & monotonic progress", () => {
  afterEach(() => {
    _resetArrivalForTests();
    vi.restoreAllMocks();
  });

  it("never emits P1 flash and keeps dawn glow <= 22%", () => {
    for (let p = 0; p <= 1; p += 0.1) {
      const f = brandIntroFrame(0, { holding: true, loadingProgress01: p });
      expect(f.phase).toBe("P0");
      expect(f.haloOpacity).toBeLessThanOrEqual(0.22 + 1e-6);
    }
    const hold = brandIntroFrame(PEAK_HOLD_SEC * 0.5);
    expect(hold.phase).toBe("P2");
    expect(hold.done).toBe(false);
    expect(hold.haloOpacity).toBeLessThanOrEqual(0.22 + 1e-6);

    const end = brandIntroFrame(PEAK_HOLD_SEC + VEIL_REVEAL_SEC);
    expect(end.done).toBe(true);
    expect(end.veil).toBeCloseTo(0, 5);
  });

  it("computes monotonic weighted progress via arrivalTrack and never glides past the next ceiling (Sprint 6 §3)", () => {
    expect(
      computeArrivalTrackProgress({ catalog: 0, data: 0, scene: 0, city: 0, shaders: 0, firstFrame: 0 }),
    ).toBeCloseTo(0.06, 5);
    expect(
      computeArrivalTrackProgress({ catalog: 1, data: 1, scene: 1, city: 1, shaders: 1, firstFrame: 1 }),
    ).toBeCloseTo(1.0, 5);
    expect(
      computeArrivalTrackProgress({ catalog: 1, data: 0.5, scene: 0.5, city: 0, shaders: 0, firstFrame: 0 }),
    ).toBeCloseTo(0.06 + 0.04 + 0.07 + 0.12, 5);

    for (const p of [0.05, 0.12, 0.25, 0.5, 0.7, 0.85, 0.96]) {
      const { target, ceiling } = computeGlideTarget(p);
      expect(target).toBeGreaterThanOrEqual(p);
      expect(target).toBeLessThanOrEqual(ceiling);
      expect(target).toBeLessThanOrEqual(0.96);
    }

    const styles = new Map<string, string>();
    const panel = {
      hidden: true,
      dataset: {} as Record<string, string>,
      style: { setProperty: (k: string, v: string) => styles.set(k, v) },
      setAttribute: vi.fn(),
      removeAttribute: vi.fn(),
      querySelector: () => null,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    const origDoc = globalThis.document;
    const origLoc = globalThis.location;
    Object.defineProperty(globalThis, "location", { value: { search: "" }, configurable: true });
    Object.defineProperty(globalThis, "document", {
      value: { getElementById: (id: string) => (id === "arrival" ? panel : null) },
      configurable: true,
    });
    try {
      beginArrival();
      arrivalTrack("catalog", 1, "astra-castle-n20-01");
      expect(styles.get("--arrival-progress")).toBe("0.1000");
      arrivalTrack("data", 0.5, "astra-castle-n20-01");
      expect(styles.get("--arrival-progress")).toBe("0.1700");
      // Out-of-order / regressive track update stays monotonic
      arrivalTrack("data", 0.1, "stale");
      expect(styles.get("--arrival-progress")).toBe("0.1700");
      arrivalTrack("shaders", 0.5, "42 / 84");
      expect(panel.dataset.shaderProgress).toBe("42 / 84");
    } finally {
      Object.defineProperty(globalThis, "document", { value: origDoc, configurable: true });
      Object.defineProperty(globalThis, "location", { value: origLoc, configurable: true });
    }
  });

  it("enforces module-level once-per-load guard on beginArrival() and uses run-switch hairline on re-entry", () => {
    const attrs = new Map<string, string>();
    const styles = new Map<string, string>();
    const panel = {
      hidden: true,
      dataset: {} as Record<string, string>,
      style: {
        setProperty: (k: string, v: string) => styles.set(k, v),
      },
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      removeAttribute: (k: string) => attrs.delete(k),
      querySelector: () => null,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    const bodyChildren: Array<Record<string, unknown>> = [];
    const origDoc = globalThis.document;
    const origLoc = globalThis.location;
    Object.defineProperty(globalThis, "location", {
      value: { search: "" },
      configurable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: {
        getElementById: (id: string) => (id === "arrival" ? panel : null),
        createElement: (tag: string) => ({
          tagName: tag.toUpperCase(),
          id: "",
          className: "",
          isConnected: true,
          dataset: {} as Record<string, string>,
          style: { setProperty: vi.fn() },
          setAttribute: vi.fn(),
          appendChild: vi.fn(),
          remove: vi.fn(),
        }),
        body: {
          appendChild: (el: Record<string, unknown>) => bodyChildren.push(el),
        },
      },
      configurable: true,
    });

    try {
      beginArrival();
      expect(panel.hidden).toBe(false);
      arrivalProgress(0.45, "Raising the city", "geometry built");
      expect(styles.get("--arrival-progress")).toBe("0.4500");
      // Monotonic guard: lower value is ignored
      arrivalProgress(0.20, "Stale", "ignored");
      expect(styles.get("--arrival-progress")).toBe("0.4500");

      finishArrival(true);
      expect(panel.hidden).toBe(true);

      // Second call (e.g. run switch) must NOT re-open the full-screen veil!
      beginArrival();
      expect(panel.hidden).toBe(true);
      expect(bodyChildren.some((el) => el.id === "eridu-run-switch-bar")).toBe(true);
      const events = getArrivalEvents();
      expect(events.map((e) => e.kind)).toEqual(["begin", "finish", "run_switch_begin"]);
      finishArrival(true);
      expect(getArrivalEvents().map((e) => e.kind)).toEqual([
        "begin",
        "finish",
        "run_switch_begin",
        "run_switch_finish",
      ]);
    } finally {
      Object.defineProperty(globalThis, "document", { value: origDoc, configurable: true });
      Object.defineProperty(globalThis, "location", { value: origLoc, configurable: true });
    }
  });
});

describe("Blueprint §6.4 Afterlife 404 skip (run-adapter.ts)", () => {
  afterEach(() => {
    clearAfterlifeCache();
    vi.restoreAllMocks();
  });

  it("skips fetching /afterlife/<run>.json when catalog shows no continuation", async () => {
    const requestedUrls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes("/runs.json")) {
        return new Response(
          JSON.stringify([
            {
              base: "runs/no-cont-n10-01/export",
              name: "no-cont-n10-01",
              days: 100,
              n: 10,
              status: "complete",
              packed_continuation: false,
              afterlife_last_day: null,
              afterlife_regime: "none",
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("Not Found", { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    await listAvailableRuns();
    const res = await loadRunAfterlifeResult("no-cont-n10-01");
    expect(res.status).toBe("missing");
    expect(res.series).toBeNull();
    expect(requestedUrls.some((u) => u.includes("/afterlife/no-cont-n10-01.json"))).toBe(false);
  });
});

describe("Sprint 5 §1.3 Unified Sky-Horizon Fog, W6/W9 LUT Shader & §2.2 Curtain Pixel Contract", () => {
  it("overrides ShaderChunk.fog_fragment with painterly cap (0.86) and luma-protected shadow lift", () => {
    expect(ShaderChunk.fog_fragment).toContain("min(fogFactor, 0.86)");
    expect(ShaderChunk.fog_fragment).toContain("eriduFogLuma");
    expect(ShaderChunk.fog_fragment).toContain("mix(1.0, 0.74, smoothstep(0.30, 1.10, eriduFogLuma))");
  });

  it("computes single-source linear sky horizon colour for daytime city and exact plate bg when skyCityMode = 0", () => {
    const zenith = new Color(0x2862b0);
    const horizon = new Color(0xf6cfa0);
    const sun = new Color(0xffe7b8);
    const dayCol = computeSkyHorizonLinear(zenith, horizon, sun, 1.0);
    // Warm golden-apricot daytime horizon (red > green > blue in linear RGB)
    expect(dayCol.r).toBeGreaterThan(dayCol.g);
    expect(dayCol.g).toBeGreaterThan(dayCol.b);

    // Full plate mode (uSkyCityMode = 0): returns horizon colour (plate bg) verbatim
    const plateBg = new Color(0xe9e1d2);
    const plateCol = computeSkyHorizonLinear(plateBg, plateBg, sun, 0.0);
    expect(plateCol.r).toBeCloseTo(plateBg.r, 5);
    expect(plateCol.g).toBeCloseTo(plateBg.g, 5);
    expect(plateCol.b).toBeCloseTo(plateBg.b, 5);
  });

  it("matches Blueprint §1.3 item 3 fog density multipliers & <= 0.00060 clamp at default Far distance", () => {
    const farDistScale = Math.pow(1.55, -0.8);
    expect(computeEffectiveFogDensity(0.00027, farDistScale, "off")).toBe(0);

    const citySubtle = computeEffectiveFogDensity(0.00027, farDistScale, "light");
    const cityNatural = computeEffectiveFogDensity(0.00027, farDistScale, "natural");
    const fogAt = (d: number, dist: number) => 1 - Math.exp(-(d * dist) * (d * dist));
    expect(fogAt(citySubtle, 600)).toBeCloseTo(0.028, 2);
    expect(fogAt(citySubtle, 1200)).toBeCloseTo(0.108, 2);
    expect(fogAt(citySubtle, 2400)).toBeCloseTo(0.366, 2);
    expect(fogAt(cityNatural, 600)).toBeCloseTo(0.062, 2);
    expect(fogAt(cityNatural, 1200)).toBeCloseTo(0.226, 2);
    expect(fogAt(cityNatural, 2400)).toBeCloseTo(0.642, 2);

    // Hard ceiling <= 0.00060 even at Near distance (distScale > 1.4)
    expect(computeEffectiveFogDensity(0.00045, 1.45, "natural")).toBe(0.00060);
  });

  it("includes W6 uPostFade, W9 NaN/Inf HDR clamp, removes milky post haze, and fuses cleanly", () => {
    const cfg = createFilmicLutShaderConfig(1600, 900);
    expect(cfg.uniforms.uPostFade?.value).toBe(1.0);
    expect(cfg.fragmentShader).toContain("clamp(base.rgb, 0.0, 24.0)");
    expect(cfg.fragmentShader).toContain("uPostFade");
    expect(cfg.fragmentShader).not.toContain("mix(col, uAirColor");
    const fused = buildFusedFilmicLutOutputFragmentShader(cfg.fragmentShader);
    expect(fused).toContain("#include <tonemapping_fragment>");
    expect(fused).toContain("#include <colorspace_fragment>");
  });

  it("computes Curtain split as single integer CSS pixel with zero inset and quantizes shadow extent in 1.25x steps", () => {
    expect(computeCurtainSplitPx(0.5, 1600)).toBe(800);
    expect(computeCurtainSplitPx(0.25, 1280)).toBe(320);
    expect(computeCurtainSplitPx(0, 1600)).toBe(0);
    expect(computeCurtainSplitPx(1, 1600)).toBe(1600);
    expect(computeCurtainSplitPx(-0.5, 1600)).toBe(0);
    expect(computeCurtainSplitPx(1.5, 1600)).toBe(1600);

    const s0 = quantizeShadowExtent(85);
    const s1 = quantizeShadowExtent(106.25);
    const s2 = quantizeShadowExtent(132.8);
    expect(s1 / s0).toBeCloseTo(1.25, 3);
    expect(s2 / s1).toBeCloseTo(1.25, 3);
    // Nearby values snap to the same quantized step (no continuous zoom crawl)
    expect(quantizeShadowExtent(104)).toBe(quantizeShadowExtent(108));
  });
});

describe("Sprint 6 Round 2 — P0/P1/P6 Boot Instrumentation, Empty-Valley Hold & Post-Reveal Pacing", () => {
  afterEach(() => {
    delete (globalThis as unknown as { __ERIDU_PERF__?: unknown }).__ERIDU_PERF__;
    vi.restoreAllMocks();
  });

  it("P1: holds all WebGL draws while frame === null behind active arrival veil and releases once frame arrives or veil ends", () => {
    expect(
      shouldHoldEmptyValleyDraw({
        hasFrame: false,
        clockMode: "wall",
        renderTier: "interactive",
        galleryMode: false,
        arrivalVeilActive: true,
      }),
    ).toBe(true);

    // Released as soon as frame is set
    expect(
      shouldHoldEmptyValleyDraw({
        hasFrame: true,
        clockMode: "wall",
        renderTier: "interactive",
        galleryMode: false,
        arrivalVeilActive: true,
      }),
    ).toBe(false);

    // Never blocks headless/standalone scenes without an active arrival veil, or cinema/fixed/gallery modes
    expect(
      shouldHoldEmptyValleyDraw({
        hasFrame: false,
        clockMode: "wall",
        renderTier: "interactive",
        galleryMode: false,
        arrivalVeilActive: false,
      }),
    ).toBe(false);
    expect(
      shouldHoldEmptyValleyDraw({
        hasFrame: false,
        clockMode: "fixed",
        renderTier: "interactive",
        galleryMode: false,
        arrivalVeilActive: true,
      }),
    ).toBe(false);
    expect(
      shouldHoldEmptyValleyDraw({
        hasFrame: false,
        clockMode: "wall",
        renderTier: "cinema_4k",
        galleryMode: false,
        arrivalVeilActive: true,
      }),
    ).toBe(false);
    expect(
      shouldHoldEmptyValleyDraw({
        hasFrame: false,
        clockMode: "wall",
        renderTier: "interactive",
        galleryMode: true,
        arrivalVeilActive: true,
      }),
    ).toBe(false);
  });

  it("P0: records rendersBeforeSetFrame, compile/firstDraw resource deltas, native perf marks, and post-reveal gap tags", () => {
    const mockGetEntriesByName = vi.spyOn(performance, "getEntriesByName").mockImplementation((name: string) => {
      if (name === "eridu:shellPaint") return [{ startTime: 42.345 } as PerformanceEntry];
      if (name === "eridu:sceneChunkLoaded") return [{ startTime: 128.789 } as PerformanceEntry];
      return [];
    });

    const boot = getBootPerfMarks();
    expect(boot.shellPaintMs).toBe(42.35);
    expect(boot.sceneChunkLoadedMs).toBe(128.79);

    recordRendersBeforeSetFrame(0);
    recordProgramsAtCompileEnd(58);
    recordFirstDrawResourceCounts({
      programsBefore: 58,
      programsAfter: 58,
      texturesBefore: 24,
      texturesAfter: 25,
      geometriesBefore: 110,
      geometriesAfter: 112,
    });

    expect(boot.rendersBeforeSetFrame).toBe(0);
    expect(boot.programsAtCompileEnd).toBe(58);
    expect(boot.programsAtFirstDrawStart).toBe(58);
    expect(boot.programsAtFirstDrawEnd).toBe(58);
    expect(boot.programsCompiledInFirstDraw).toBe(0);
    expect(boot.texturesAtFirstDrawStart).toBe(24);
    expect(boot.texturesAtFirstDrawEnd).toBe(25);
    expect(boot.deltaTexturesFirstDraw).toBe(1);
    expect(boot.geometriesAtFirstDrawStart).toBe(110);
    expect(boot.geometriesAtFirstDrawEnd).toBe(112);
    expect(boot.deltaGeometriesFirstDraw).toBe(2);

    let seenInside: string | null = null;
    withBackgroundTask("prewarmArchGroup", () => {
      seenInside = getActiveBackgroundTask().current;
    });
    expect(seenInside).toBe("prewarmArchGroup");
    expect(getActiveBackgroundTask().current).toBeNull();
    expect(getActiveBackgroundTask().last).toBe("prewarmArchGroup");

    recordPostRevealFrameGap({
      tsMs: 5200,
      msSinceReveal: 1450,
      gapMs: 46.5,
      renderMs: 12.1,
      activeTask: "prewarmArchGroup",
      recentTask: "prewarmArchGroup",
      recentTaskEndedAgoMs: 2.3,
    });
    expect(boot.postRevealGapCount).toBe(1);
    expect(boot.maxPostRevealGapMs).toBe(46.5);
    expect(boot.maxPostRevealGapTask).toBe("prewarmArchGroup");

    mockGetEntriesByName.mockRestore();
  });

  it("P6: enforces >= 1200ms post-reveal idle delay and 40ms gap attribution threshold", () => {
    expect(POST_REVEAL_IDLE_DELAY_MS).toBeGreaterThanOrEqual(1200);
    expect(POST_REVEAL_GAP_THRESHOLD_MS).toBe(40);
  });
});
