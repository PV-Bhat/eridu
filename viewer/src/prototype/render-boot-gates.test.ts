import { afterEach, describe, expect, it, vi } from "vitest";
import { Color, ShaderChunk } from "three";
import { pixelRatio } from "./graphics";
import { brandIntroFrame } from "./brand-intro";
import {
  _resetArrivalForTests,
  arrivalProgress,
  beginArrival,
  finishArrival,
  getArrivalEvents,
} from "../arrival";
import { clearAfterlifeCache, listAvailableRuns, loadRunAfterlifeResult } from "./run-adapter";
import { buildFusedFilmicLutOutputFragmentShader, computeSkyHorizonLinear } from "./materials";
import { createFilmicLutShaderConfig } from "./living-city";
import { computeCurtainSplitPx, computeEffectiveFogDensity, quantizeShadowExtent } from "./scene";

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
    const end = brandIntroFrame(0.7);
    expect(end.done).toBe(true);
    expect(end.veil).toBeCloseTo(0, 5);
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
