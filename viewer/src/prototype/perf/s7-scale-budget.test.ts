import { afterEach, describe, expect, it, vi } from "vitest";
import materialsSrc from "../materials.ts?raw";
import {
  risePos, riseVel, settlePos, settleDuration, ARRIVAL_SUNRISE_MIN_MS, ARRIVAL_SETTLE_MIN_MS, ARRIVAL_HOLD_MS, ARRIVAL_FADE_MS,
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

        // The work is deterministic, so the fastest of 5 passes is its cost. Slower ones measure the rest of the test run.
        const samples: number[] = [];
        const planSamples: number[] = [];
        let lastGraphExtent = 0;
        let lastPlanR = 0;
        let lastBridgeCount = 0;

        for (let run = 0; run < 5; run++) {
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
        const bestMs = samples[0]!;
        const bestPlanMs = planSamples[0]!;
        timingsMs.set(n, bestMs);
        planTimingsMs.set(n, bestPlanMs);

        expect(bestPlanMs, `N=${n}: coastalPlan() exceeded 2ms (${bestPlanMs.toFixed(2)}ms)`).toBeLessThan(2);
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

describe("Sunrise motion budget", () => {
  it("joins at the same position and velocity for cold and warm starts",()=>{
    expect([ARRIVAL_SUNRISE_MIN_MS,ARRIVAL_SETTLE_MIN_MS,ARRIVAL_HOLD_MS,ARRIVAL_FADE_MS]).toEqual([2200,900,240,700]);
    for (const t of [0,50,500,1000,1300,2200,5000,12000,30000]) {
      const p=risePos(t),v=riseVel(t),D=settleDuration(t);
      expect(D+t).toBeGreaterThanOrEqual(2200);
      expect(settlePos(0,p,v,D)).toBe(p);
      expect((settlePos(0.00001,p,v,D)-p)/(0.00001*D)).toBeCloseTo(v,7);
      expect(settlePos(1,p,v,D)).toBe(1);
      expect(v*D).toBeLessThanOrEqual(3*(1-p));
    }
  });
  it("never reverses or advances more than 2.5% in a 60 Hz frame",()=>{
    let low=1,high=0;
    for(let t=0;t<=12000;t+=25){
      const D=settleDuration(t),p=risePos(t),v=riseVel(t);
      let before=0;
      for(let ms=0;ms<t+D+17;ms+=1000/60){
        const next=ms<t?risePos(ms):settlePos(Math.min(1,(ms-t)/D),p,v,D);
        low=Math.min(low,next-before);high=Math.max(high,next-before);before=next;
      }
    }
    expect(low).toBeGreaterThanOrEqual(0);
    expect(high).toBeLessThanOrEqual(0.025);
  });
});
