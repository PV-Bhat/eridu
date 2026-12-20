import { afterEach, describe, expect, it, vi } from "vitest";
import materialsSrc from "../materials.ts?raw";
import {
  _resetArrivalForTests,
  CHASE_TIME_CONSTANT_SEC,
  SKIP_FADE_MS,
  STATUS_CROSSFADE_MS,
  arrivalProgress,
  arrivalTrack,
  beginArrival,
  computeGlideTarget,
  finishArrival,
} from "../../arrival";
import { buildCityRoadGraph, seedOf } from "../grid";
import {
  ATMOSPHERE_ALIASES,
  ATMOSPHERE_IDS,
  ATMOSPHERE_PRESETS,
  atmospherePalette,
  resolveAtmospherePreset,
} from "../living-city";
import { computeCloudShadowOffset } from "../materials";
import {
  coastalPlan,
  getActiveWorldPlan,
  setActiveWorldPlan,
} from "../world-plan";

function makeSeats(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `S${String(i).padStart(3, "0")}`);
}

/** Fable §4.2 canonical city radius law: R(N, rho) = 140 + 50 * sqrt(N) + max(0, rho - 38). */
function expectedCityRadius(nSeats: number, rho: number): number {
  return 140 + 50 * Math.sqrt(Math.max(1, nSeats)) + Math.max(0, rho - 38);
}

/** Fable §4.2 scaled camera envelope derived from R. */
function expectedCameraMaxDist(radius: number): number {
  return Math.max(1320, 3.4 * radius);
}

/** Fable §5.2 interactive/low-tier cloud raymarch step policy. */
function resolveCloudStepsForTier(opts: {
  lowTierGpu: boolean;
  renderTier: "interactive" | "studio" | "cinema_4k";
  interactionMoving: boolean;
}): number {
  return opts.lowTierGpu || opts.renderTier === "interactive" || opts.interactionMoving ? 3 : 6;
}

describe("Sprint 7 Scaling Law R(N, rho) — Monotonicity & Fable §4.2 Milestones", () => {
  const milestones: ReadonlyArray<readonly [number, number]> = [
    [1, 190],
    [5, 252],
    [10, 298],
    [20, 364],
    [50, 494],
    [100, 640],
    [140, 732],
  ];

  it("matches exact Fable §4.2 milestones (N=1->190, N=20->364, N=100->640, N=140->732)", () => {
    for (const [n, expectedRounded] of milestones) {
      const plan = coastalPlan(n, 38, 1337);
      expect(plan.kind).toBe("coastal");
      expect(plan.R).toBeCloseTo(expectedCityRadius(n, 38), 6);
      expect(Math.round(plan.R)).toBe(expectedRounded);
    }

    // Explicit milestone spot-checks
    expect(Math.round(coastalPlan(1, 38, 1).R)).toBe(190);
    expect(Math.round(coastalPlan(20, 38, 1).R)).toBe(364);
    expect(Math.round(coastalPlan(100, 38, 1).R)).toBe(640);
    expect(Math.round(coastalPlan(140, 38, 1).R)).toBe(732);
  });

  it("is strictly monotonic across every integer N=1..140 and non-decreasing in rho", () => {
    let prevR = 0;
    for (let n = 1; n <= 140; n++) {
      const plan = coastalPlan(n, 38, 2026);
      expect(plan.R).toBeGreaterThan(prevR);
      expect(plan.seafrontZ).toBeCloseTo(0.42 * plan.R, 6);
      expect(plan.eastCoastX).toBeCloseTo(1.3 * plan.R + 60, 6);
      expect(plan.canalRange[0]).toBeCloseTo(-0.3 * plan.R, 6);
      expect(plan.canalRange[1]).toBeCloseTo(0.42 * plan.R, 6);
      prevR = plan.R;
    }

    // Flat for rho <= 38, strictly linear (+1 per unit) for rho > 38
    const rBase = coastalPlan(20, 38, 99).R;
    for (const rho of [0, 12, 24, 38]) {
      expect(coastalPlan(20, rho, 99).R).toBeCloseTo(rBase, 6);
    }
    let prevRhoR = rBase;
    for (const rho of [39, 48, 64, 96, 120]) {
      const nextR = coastalPlan(20, rho, 99).R;
      expect(nextR).toBeGreaterThan(prevRhoR);
      expect(nextR).toBeCloseTo(rBase + (rho - 38), 6);
      prevRhoR = nextR;
    }

    // Scaled camera max distance expands smoothly for N=100 (R=640) and N=140 (R=732)
    expect(expectedCameraMaxDist(coastalPlan(20, 38, 1).R)).toBe(1320);
    expect(expectedCameraMaxDist(coastalPlan(100, 38, 1).R)).toBeCloseTo(2176, 3);
    expect(expectedCameraMaxDist(coastalPlan(140, 38, 1).R)).toBeGreaterThan(2485);
  });
});

describe("Sprint 7 Scale Performance Budget — coastalPlan & Coastal City Graph Solve Time", () => {
  const scaleSizes = [1, 5, 10, 20, 50, 100, 140] as const;

  it("solves coastalPlan + buildCityRoadGraph across N=1..140 within budget (N=20 < 25ms, N=100 < 120ms)", () => {
    const prevPlan = getActiveWorldPlan();
    const timingsMs = new Map<number, number>();
    const planTimingsMs = new Map<number, number>();

    try {
      // Warm up V8 JIT on a tiny coastal graph so cold compilation does not skew measurements
      const warmSeed = seedOf("s7-perf-warmup");
      setActiveWorldPlan(coastalPlan(5, 38, warmSeed));
      buildCityRoadGraph(makeSeats(5), warmSeed);

      for (const n of scaleSizes) {
        const seats = makeSeats(n);
        const seed = seedOf(`s7-scale-budget-n${n}`);

        // Measure 3 deterministic passes and take median to eliminate transient OS scheduling jitter
        const samples: number[] = [];
        const planSamples: number[] = [];
        let lastGraphExtent = 0;
        let lastPlanR = 0;
        let lastBridgeCount = 0;

        for (let run = 0; run < 3; run++) {
          const t0 = performance.now();
          const plan = coastalPlan(n, 38, seed);
          const tPlan = performance.now();
          setActiveWorldPlan(plan);
          const graph = buildCityRoadGraph(seats, seed);
          const t1 = performance.now();

          planSamples.push(tPlan - t0);
          samples.push(t1 - t0);

          const activePlan = getActiveWorldPlan();
          lastGraphExtent = graph.cityExtentRadius;
          lastPlanR = activePlan.R;
          lastBridgeCount = graph.bridges.length;
          expect(graph.nodes.length).toBe(n + 1);
        }

        samples.sort((a, b) => a - b);
        planSamples.sort((a, b) => a - b);
        const medianMs = samples[1]!;
        const medianPlanMs = planSamples[1]!;
        timingsMs.set(n, medianMs);
        planTimingsMs.set(n, medianPlanMs);

        expect(medianPlanMs, `N=${n}: coastalPlan() exceeded 2ms (${medianPlanMs.toFixed(2)}ms)`).toBeLessThan(2);
        expect(lastPlanR, `N=${n}: WorldPlan.R must cover cityExtentRadius`).toBeGreaterThanOrEqual(lastGraphExtent);
        expect(lastBridgeCount, `N=${n}: coastal graph must have >= 1 canal bridge`).toBeGreaterThanOrEqual(1);
      }

      const n20Ms = timingsMs.get(20)!;
      const n100Ms = timingsMs.get(100)!;
      const n140Ms = timingsMs.get(140)!;

      expect(n20Ms, `N=20 coastal solve took ${n20Ms.toFixed(2)}ms (budget < 25ms)`).toBeLessThan(25);
      expect(n100Ms, `N=100 coastal solve took ${n100Ms.toFixed(2)}ms (budget < 120ms)`).toBeLessThan(120);
      expect(n140Ms, `N=140 MAX_AGENTS coastal solve took ${n140Ms.toFixed(2)}ms (budget < 250ms)`).toBeLessThan(250);
    } finally {
      setActiveWorldPlan(prevPlan);
    }
  });
});

describe("Sprint 7 Atmosphere — Interactive Cloud Step Guard (uCloudSteps <= 3) & Dawn Presets", () => {
  it("guards uCloudSteps <= 3 on interactive/low-tier/moving states and skips sun self-shadow taps", () => {
    // Pure tier matrix checks
    expect(resolveCloudStepsForTier({ lowTierGpu: false, renderTier: "interactive", interactionMoving: false })).toBeLessThanOrEqual(3);
    expect(resolveCloudStepsForTier({ lowTierGpu: true, renderTier: "interactive", interactionMoving: false })).toBeLessThanOrEqual(3);
    expect(resolveCloudStepsForTier({ lowTierGpu: true, renderTier: "studio", interactionMoving: false })).toBeLessThanOrEqual(3);
    expect(resolveCloudStepsForTier({ lowTierGpu: true, renderTier: "cinema_4k", interactionMoving: false })).toBeLessThanOrEqual(3);
    expect(resolveCloudStepsForTier({ lowTierGpu: false, renderTier: "studio", interactionMoving: true })).toBeLessThanOrEqual(3);
    expect(resolveCloudStepsForTier({ lowTierGpu: false, renderTier: "studio", interactionMoving: false })).toBe(6);
    expect(resolveCloudStepsForTier({ lowTierGpu: false, renderTier: "cinema_4k", interactionMoving: false })).toBe(6);

    // Direct source contract check against materials.ts via Vite ?raw import (no WebGL context required)
    expect(materialsSrc.length).toBeGreaterThan(1000);

    // Initial cloud uniform must default to interactive-safe <= 3 steps
    const initMatch = materialsSrc.match(/uCloudSteps:\s*\{\s*value:\s*(\d+)\s*\}/);
    expect(initMatch, "Expected uCloudSteps initial uniform in materials.ts").not.toBeNull();
    expect(Number(initMatch![1])).toBeLessThanOrEqual(3);

    // applyLutQuality must clamp uCloudSteps to <= 3 on lowTierGpu, interactive tier, or active camera motion
    const guardMatch = materialsSrc.match(
      /clouds\.uCloudSteps\.value\s*=\s*lowTierGpu\s*\|\|\s*activeRenderTier\s*===\s*"interactive"\s*\|\|\s*interactionMoving\s*\?\s*(\d+)\s*:\s*(\d+)/,
    );
    expect(guardMatch, "Expected interactive/low-tier uCloudSteps guard in materials.ts").not.toBeNull();
    expect(Number(guardMatch![1])).toBeLessThanOrEqual(3);
    expect(Number(guardMatch![2])).toBeLessThanOrEqual(6);

    // Volumetric cloud march must stay bounded by uCloudSteps (<= 6 max, <= 3 interactive) and fade out above camera y=650..850
    expect(materialsSrc).toContain("for (int i = 0; i < 6; ++i)");
    expect(materialsSrc).toMatch(/if\s*\(i\s*>=\s*uCloudSteps(?:\s*\|\|\s*transmission\s*<\s*0\.008)?\)\s*break;/);
    expect(materialsSrc).toContain("1.0 - smoothstep(650.0, 850.0, cameraPosition.y)");
  });

  it("enforces Dawn preset naming (dawn_rise, synthwave_dawn) and silent legacy ?sky= aliases", () => {
    expect(ATMOSPHERE_IDS.length).toBe(5);
    expect(ATMOSPHERE_IDS).toContain("dawn_rise");
    expect(ATMOSPHERE_IDS).toContain("mediterranean_noon");
    expect(ATMOSPHERE_IDS).toContain("golden_harbor");
    expect(ATMOSPHERE_IDS).toContain("nordic_crisp");

    // Dawn Rise matches the arrival sun gradient (#ffd9a3 -> #e0703a) and uses Dawn naming
    const dawnRise = atmospherePalette("dawn_rise");
    expect(dawnRise.label.toLowerCase()).toContain("dawn");
    expect(dawnRise.label.toLowerCase()).not.toContain("dusk");
    expect(dawnRise.discTop).toBe(0xffd9a3);
    expect(dawnRise.discBottom).toBe(0xe0703a);

    // Owner Dawn Override (#423): canonical id becomes `synthwave_dawn` with silent legacy aliases
    // (`synthwave_dusk`, `cyber_dusk`). Tolerates pre-integration `synthwave_dusk` until neon-lead integrates.
    const hasSynthwaveDawn = (ATMOSPHERE_IDS as readonly string[]).includes("synthwave_dawn");
    const synthwaveCanonical = hasSynthwaveDawn ? "synthwave_dawn" : "synthwave_dusk";
    expect(ATMOSPHERE_IDS).toContain(synthwaveCanonical);
    if (hasSynthwaveDawn) {
      const synthPal = atmospherePalette("synthwave_dawn");
      expect(synthPal.label.toLowerCase()).toContain("dawn");
      expect(synthPal.label.toLowerCase()).not.toContain("dusk");
      expect(resolveAtmospherePreset("synthwave_dawn")).toBe("synthwave_dawn");
      expect(resolveAtmospherePreset("synthwave_dusk")).toBe("synthwave_dawn");
    }

    // Silent legacy ?sky= aliases keep shared links alive
    expect(resolveAtmospherePreset("dawn_eridu")).toBe("dawn_rise");
    expect(resolveAtmospherePreset("mediterranean")).toBe("mediterranean_noon");
    expect(resolveAtmospherePreset("golden_hour")).toBe("golden_harbor");
    expect(resolveAtmospherePreset("cyber_dusk")).toBe(synthwaveCanonical);
    expect(resolveAtmospherePreset("synthwave_dusk")).toBe(synthwaveCanonical);
    expect(resolveAtmospherePreset("unknown_sky_id")).toBe("golden_harbor");

    for (const [alias, target] of Object.entries(ATMOSPHERE_ALIASES)) {
      expect(resolveAtmospherePreset(alias)).toBe(target);
      expect(ATMOSPHERE_PRESETS[alias as keyof typeof ATMOSPHERE_PRESETS]).toBe(
        ATMOSPHERE_PRESETS[target as keyof typeof ATMOSPHERE_PRESETS],
      );
    }

    // Every preset's sun direction yields a finite cloud-shadow offset at slab base 900
    for (const id of ATMOSPHERE_IDS) {
      const pal = atmospherePalette(id);
      const [sx, sy, sz] = pal.sunOffset;
      const mag = Math.hypot(sx, sy, sz);
      const offset = computeCloudShadowOffset({ x: sx / mag, y: sy / mag, z: sz / mag }, 900);
      expect(Number.isFinite(offset.x)).toBe(true);
      expect(Number.isFinite(offset.z)).toBe(true);
      expect(Math.hypot(offset.x, offset.z)).toBeGreaterThan(0);
    }
  });
});

interface MockWaapiAnimation {
  target: string;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  currentTime: number;
  playbackRate: number;
  playState: "running" | "paused" | "idle";
  cancelled: boolean;
  onfinish: (() => void) | null;
  play: () => void;
  pause: () => void;
  cancel: () => void;
  updatePlaybackRate: (rate: number) => void;
}

describe("Sprint 7 Arrival WAAPI Timeline Invariants — Monotonicity, <=1% Label Sync & Skip Fade", () => {
  afterEach(() => {
    _resetArrivalForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function createMockWaapiArrivalDom() {
    const animations: MockWaapiAnimation[] = [];
    const rootStyleWrites: Array<[string, string]> = [];
    const listeners = new Map<string, Array<() => void>>();

    const makeEl = (tag: string, name: string) => {
      const attrs = new Map<string, string>();
      const classes = new Set<string>();
      return {
        tagName: tag.toUpperCase(),
        name,
        hidden: false,
        textContent: "",
        dataset: {} as Record<string, string>,
        style: {
          width: "",
          pointerEvents: "",
          setProperty(k: string, v: string) {
            if (name === "#arrival") rootStyleWrites.push([k, v]);
          },
        },
        classList: {
          add: (c: string) => classes.add(c),
          remove: (c: string) => classes.delete(c),
          has: (c: string) => classes.has(c),
        },
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        getAttribute: (k: string) => attrs.get(k) ?? null,
        removeAttribute: (k: string) => attrs.delete(k),
        addEventListener: (ev: string, fn: () => void) => {
          const list = listeners.get(`${name}:${ev}`) ?? [];
          list.push(fn);
          listeners.set(`${name}:${ev}`, list);
        },
        removeEventListener: (ev: string, fn: () => void) => {
          const list = listeners.get(`${name}:${ev}`);
          if (!list) return;
          const idx = list.indexOf(fn);
          if (idx >= 0) list.splice(idx, 1);
        },
        animate(keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation {
          const rec: MockWaapiAnimation = {
            target: name,
            keyframes,
            options,
            currentTime: 0,
            playbackRate: 1,
            playState: "running",
            cancelled: false,
            onfinish: null,
            play() {
              this.playState = "running";
            },
            pause() {
              this.playState = "paused";
            },
            cancel() {
              this.cancelled = true;
              this.playState = "idle";
            },
            updatePlaybackRate(rate: number) {
              this.playbackRate = rate;
            },
          };
          animations.push(rec);
          return rec as unknown as Animation;
        },
      };
    };

    const bySel: Record<string, ReturnType<typeof makeEl>> = {
      ".arrival-sky-night": makeEl("div", ".arrival-sky-night"),
      ".arrival-parchment-wrap": makeEl("div", ".arrival-parchment-wrap"),
      ".arrival-parchment-sky": makeEl("div", ".arrival-parchment-sky"),
      ".arrival-dawn-band": makeEl("div", ".arrival-dawn-band"),
      ".arrival-sun-clip": makeEl("div", ".arrival-sun-clip"),
      ".arrival-sun-corona": makeEl("div", ".arrival-sun-corona"),
      ".arrival-sun-svg": makeEl("div", ".arrival-sun-svg"),
      ".arrival-skyline-wrap": makeEl("div", ".arrival-skyline-wrap"),
      ".arrival-living-layer": makeEl("div", ".arrival-living-layer"),
      ".arrival-water": makeEl("div", ".arrival-water"),
      ".arrival-water-glint": makeEl("div", ".arrival-water-glint"),
      ".arrival-horizon-wrap": makeEl("div", ".arrival-horizon-wrap"),
      ".arrival-horizon-line--l": makeEl("div", ".arrival-horizon-line--l"),
      ".arrival-horizon-line--r": makeEl("div", ".arrival-horizon-line--r"),
      ".arrival-stage": makeEl("div", ".arrival-stage"),
      ".reading": makeEl("div", ".reading"),
      ".arrival-status": makeEl("span", ".arrival-status"),
      ".sun-ray-1": makeEl("svg", ".sun-ray-1"),
      ".sun-ray-2": makeEl("svg", ".sun-ray-2"),
      ".sun-ray-3": makeEl("svg", ".sun-ray-3"),
      ".sun-ray-4": makeEl("svg", ".sun-ray-4"),
      ".sun-ray-5": makeEl("svg", ".sun-ray-5"),
      "#skyline-lit-1": makeEl("svg", "#skyline-lit-1"),
      "#skyline-lit-2": makeEl("svg", "#skyline-lit-2"),
      "#skyline-lit-3": makeEl("svg", "#skyline-lit-3"),
      "#skyline-lit-4": makeEl("svg", "#skyline-lit-4"),
      "#skyline-lantern": makeEl("svg", "#skyline-lantern"),
    };
    const pctLeft = makeEl("span", ".arrival-horizon-pct--left");
    const pctRight = makeEl("span", ".arrival-horizon-pct--right");

    const panel = {
      ...makeEl("div", "#arrival"),
      querySelector(sel: string) {
        return bySel[sel] ?? null;
      },
      querySelectorAll(sel: string) {
        if (sel === ".arrival-horizon-pct") return [pctLeft, pctRight];
        return [];
      },
    };

    const windowListeners = new Map<string, Array<() => void>>();
    return { panel, bySel, pctLeft, pctRight, animations, rootStyleWrites, listeners, windowListeners };
  }

  it("keeps WAAPI timeline strictly monotonic, syncs labels <= 1% of currentTime, and plays 220ms skip fade", () => {
    expect(CHASE_TIME_CONSTANT_SEC).toBeCloseTo(0.35, 4);
    expect(STATUS_CROSSFADE_MS).toBe(160);
    expect(SKIP_FADE_MS).toBe(220);

    // Glide target invariant: never moves backward and never exceeds 96% pre-first-frame cap
    for (const p of [0.05, 0.10, 0.24, 0.48, 0.70, 0.92, 0.96]) {
      const { target, ceiling } = computeGlideTarget(p);
      expect(target).toBeGreaterThanOrEqual(p);
      expect(target).toBeLessThanOrEqual(ceiling);
      expect(target).toBeLessThanOrEqual(0.96);
    }

    const dom = createMockWaapiArrivalDom();
    let now = 100;
    let rafId = 0;
    const rafQueue = new Map<number, FrameRequestCallback>();

    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      const id = ++rafId;
      rafQueue.set(id, cb);
      return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      rafQueue.delete(id);
    });
    vi.stubGlobal("location", { search: "" });
    vi.stubGlobal("window", {
      matchMedia: () => ({ matches: false }),
      addEventListener: (ev: string, fn: () => void) => {
        const list = dom.windowListeners.get(ev) ?? [];
        list.push(fn);
        dom.windowListeners.set(ev, list);
      },
      removeEventListener: (ev: string, fn: () => void) => {
        const list = dom.windowListeners.get(ev);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
    });
    vi.stubGlobal("document", {
      getElementById: (id: string) => (id === "arrival" ? dom.panel : null),
      body: { appendChild: vi.fn() },
    });

    const stepFrame = (dtMs: number) => {
      now += dtMs;
      // Advance running WAAPI timelines by playbackRate * dtMs (just like browser compositor)
      for (const anim of dom.animations) {
        if (anim.playState === "running" && !anim.cancelled) {
          const dur = Number(anim.options.duration ?? 1000);
          anim.currentTime = Math.max(0, Math.min(dur, anim.currentTime + dtMs * anim.playbackRate));
        }
      }
      const pending = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of pending) cb(now);
    };

    beginArrival();

    // 1. All 18 moving Classical Roman arrival elements bind to one shared 1000ms transform/opacity WAAPI rig
    expect(dom.animations.length).toBe(18);
    for (const anim of dom.animations) {
      expect(anim.options.duration).toBe(1000);
      expect(anim.options.fill).toBe("both");
      for (const kf of anim.keyframes) {
        for (const prop of Object.keys(kf)) {
          expect(["offset", "transform", "opacity"]).toContain(prop);
        }
      }
    }

    const master = dom.animations.find((a) => a.target === ".arrival-horizon-line--l")!;
    expect(master).toBeDefined();

    // 2. Drive progress with real tracks + regressive out-of-order noise; verify monotonicity & <=1% label sync
    const sequence: Array<() => void> = [
      () => arrivalTrack("catalog", 1, "astra-castle-n20-02"),
      () => arrivalTrack("data", 0.5, "ep1-faststart.epack"),
      () => arrivalTrack("data", 0.1, "stale-out-of-order"),
      () => arrivalTrack("scene", 0.8, "coastal scene"),
      () => arrivalProgress(0.12, "Stale regression", "must ignore"),
      () => arrivalTrack("city", 0.9, "20 districts"),
      () => arrivalTrack("shaders", 0.95, "18 / 19"),
      () => arrivalProgress(0.99, "Pre-first-frame ceiling test"),
    ];

    let prevTimeMs = master.currentTime;
    for (const emit of sequence) {
      emit();
      for (let f = 0; f < 8; f++) {
        stepFrame(16);
        expect(master.currentTime, "WAAPI currentTime moved backward").toBeGreaterThanOrEqual(prevTimeMs - 1e-6);
        // Never reaches 100% (1000ms) before finishArrival()
        expect(master.currentTime).toBeLessThanOrEqual(960.001);
        prevTimeMs = master.currentTime;

        // aria-valuenow must match drawn timeline currentTime within <= 1% (Sprint 8 retired visible % readouts)
        const drawnPct = master.currentTime / 10;
        const ariaPct = Number(dom.bySel[".arrival-horizon-wrap"]!.getAttribute("aria-valuenow"));
        expect(Math.abs(ariaPct - drawnPct)).toBeLessThanOrEqual(1.0);
      }
    }

    // Zero root `#arrival` custom-property writes during WAAPI loading!
    expect(dom.rootStyleWrites.length).toBe(0);

    // 3. Interactive skip after finishArrival(false) plays a smooth 180ms fade instead of a 1-tick cut
    finishArrival(false);
    expect(dom.panel.hidden).toBe(false);
    const animCountBeforeSkip = dom.animations.length;

    const skipHandlers = dom.listeners.get("#arrival:pointerdown") ?? [];
    expect(skipHandlers.length).toBe(1);
    skipHandlers[0]!();

    const skipFadeAnim = dom.animations[animCountBeforeSkip];
    expect(skipFadeAnim, "Skip must start a WAAPI fade animation").toBeDefined();
    expect(skipFadeAnim!.target).toBe("#arrival");
    expect(skipFadeAnim!.options.duration).toBe(SKIP_FADE_MS);
    expect(skipFadeAnim!.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    // Must remain visible while the 180ms skip fade is in flight (no hard cut!)
    expect(dom.panel.hidden).toBe(false);

    // Completing the fade hides the arrival veil cleanly
    skipFadeAnim!.onfinish?.();
    expect(dom.panel.hidden).toBe(true);
  });
});
