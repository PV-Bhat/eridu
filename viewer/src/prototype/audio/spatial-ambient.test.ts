import { describe, expect, it } from "vitest";
import {
  AMBIENT_BED_ROLES,
  AMBIENT_ZONE_ROLES,
  CLICK_SFX_ROLES,
  MONUMENT_SFX_ROLES,
  buildSfxCandidateUrls,
  isClickSfxMuted,
  playClickSfx,
  resolveClickSfxRole,
  setAmbientBedGains,
  setClickSfxMuted,
  stopAmbientBeds,
} from "./click-sfx";
import {
  SPATIAL_AMBIENT_DEFAULTS,
  computeDensityBedMix,
  createSpatialAmbientScheduler,
  type BedMix,
} from "./spatial-ambient";

describe("Monuments, calm one-shot density swells, and tight spatial zone ambient audio", () => {
  it("wires all 8 Order-of-Magnitude Monuments, lighthouse, aqueduct, and 9 Gemini Omni clips", () => {
    expect(MONUMENT_SFX_ROLES).toHaveLength(9);
    expect(AMBIENT_BED_ROLES).toEqual([
      "ambient_farmland_bed",
      "ambient_settlement_bed",
      "ambient_city_bed",
    ]);
    expect(AMBIENT_ZONE_ROLES).toEqual([
      "ambient_birds_grove",
      "ambient_canal_water",
      "ambient_sea_waves",
      "ambient_crowded_street",
    ]);
    expect(CLICK_SFX_ROLES).toHaveLength(39);

    expect(resolveClickSfxRole("bridgeheadArch")).toBe("palatine_forum");
    expect(resolveClickSfxRole("monumentTemple")).toBe("temple");
    expect(resolveClickSfxRole("monumentTheatre")).toBe("theatre");
    expect(resolveClickSfxRole("wonderImperialBaths")).toBe("imperial_baths");
    expect(resolveClickSfxRole("wonderColosseum")).toBe("colosseum");
    expect(resolveClickSfxRole("wonderPalatineForum")).toBe("palatine_forum");
    expect(resolveClickSfxRole("wonderGrandPortus")).toBe("grand_port");
    expect(resolveClickSfxRole("wonderCircusMaximus")).toBe("hippodrome");
    expect(resolveClickSfxRole("capeLight")).toBe("lighthouse");
    expect(resolveClickSfxRole("aqueduct")).toBe("aqueduct");

    // Owner addendum #1020: zero looping beds, randomized 7–15s one-shot cooldown, >= 45s per-role cooldown.
    expect(SPATIAL_AMBIENT_DEFAULTS.minIntervalMs).toBe(7000);
    expect(SPATIAL_AMBIENT_DEFAULTS.maxIntervalMs).toBe(15000);
    expect(SPATIAL_AMBIENT_DEFAULTS.roleCooldownMs).toBeGreaterThanOrEqual(45000);
    expect(SPATIAL_AMBIENT_DEFAULTS.bedCooldownMs).toBeGreaterThanOrEqual(45000);
    expect(SPATIAL_AMBIENT_DEFAULTS.bedMaxGain).toBe(0);
    expect(SPATIAL_AMBIENT_DEFAULTS.groveCutoffM).toBe(18);
    expect(SPATIAL_AMBIENT_DEFAULTS.canalCutoffM).toBe(26);
    expect(SPATIAL_AMBIENT_DEFAULTS.seaCutoffM).toBe(55);
    expect(SPATIAL_AMBIENT_DEFAULTS.minGain).toBeCloseTo(0.14, 3);
    expect(SPATIAL_AMBIENT_DEFAULTS.maxGain).toBeCloseTo(0.24, 3);

    expect(buildSfxCandidateUrls("palatine_forum")).toEqual([
      "/audio/sfx/palatine_forum.mp3",
      "/audio/sfx/wonder.mp3",
    ]);
    expect(buildSfxCandidateUrls("grand_port")).toEqual([
      "/audio/sfx/grand_port.mp3",
      "/audio/sfx/harbor.mp3",
      "/audio/sfx/lighthouse.mp3",
    ]);
  });

  it("ranks farmland -> settlement -> city density weights cleanly without looping buzz", () => {
    const rural = computeDensityBedMix({ nearbyBuildings: 1, totalBuildings: 4, camY: 28, day: 2, maxGain: 1 });
    expect(rural.ambient_farmland_bed).toBeGreaterThan(rural.ambient_settlement_bed);
    expect(rural.ambient_city_bed).toBe(0);

    const town = computeDensityBedMix({ nearbyBuildings: 10, totalBuildings: 40, camY: 28, day: 35, maxGain: 1 });
    expect(town.ambient_settlement_bed).toBeGreaterThan(town.ambient_farmland_bed);
    expect(town.ambient_settlement_bed).toBeGreaterThan(town.ambient_city_bed);

    const metro = computeDensityBedMix({ nearbyBuildings: 32, totalBuildings: 120, camY: 28, day: 100, maxGain: 1 });
    expect(metro.ambient_city_bed).toBeGreaterThan(metro.ambient_settlement_bed);
    expect(metro.ambient_farmland_bed).toBe(0);

    // Default bedMaxGain is 0 so continuous looping stays silent.
    const defaultMix = computeDensityBedMix({ nearbyBuildings: 32, totalBuildings: 120, camY: 28, day: 100 });
    expect(defaultMix.ambient_city_bed).toBe(0);
  });

  it("schedules calm one-shot zone & density swells with tight proximity and 150ms click ducking", () => {
    const played: string[] = [];
    const duckCalls: Array<{ factor: number; rampMs?: number }> = [];
    let stopCount = 0;
    let lastBed: BedMix = { ambient_farmland_bed: 99, ambient_settlement_bed: 99, ambient_city_bed: 99 };

    const scheduler = createSpatialAmbientScheduler({
      rng: () => 0, // minIntervalMs = 18000ms
      isMutedFn: () => false,
      registerDuckHook: false,
      playFn: (role) => played.push(role),
      fadeOutFn: () => {},
      setBedGainsFn: (g) => {
        lastBed = { ...g };
      },
      setBedDuckFn: (factor, rampMs) => duckCalls.push({ factor, rampMs }),
      stopBedsFn: () => {
        stopCount++;
      },
    });

    // Bed roles passed to scanEmitters are excluded from discrete one-shot emitter list.
    expect(
      scheduler.scanEmitters(
        [
          { role: "ambient_city_bed", x: 0, z: 0 },
          { role: "wonderPalatineForum", x: 200, z: 200 },
        ],
        true,
        0,
      ),
    ).toBe(1);

    scheduler.notifyUserGesture();
    // Tick 1 primes schedule (1000 + 7000 = 8000ms) and forces continuous beds to 0.
    scheduler.tick({
      nowMs: 1000,
      targetX: 0,
      targetZ: 0,
      camY: 28,
      nearbyBuildingCount: 2,
      totalBuildingCount: 8,
      treeDistanceM: 25, // outside tight 18m birds cutoff!
    });
    expect(lastBed).toEqual({ ambient_farmland_bed: 0, ambient_settlement_bed: 0, ambient_city_bed: 0 });
    // Before 7s spacing, nothing plays.
    expect(
      scheduler.tick({
        nowMs: 7000,
        targetX: 0,
        targetZ: 0,
        camY: 28,
        treeDistanceM: 25,
      }),
    ).toBeNull();
    // At 8500ms, birds at 25m are STILL culled by tight 18m cutoff!
    expect(
      scheduler.tick({
        nowMs: 8500,
        targetX: 0,
        targetZ: 0,
        camY: 28,
        treeDistanceM: 25,
      }),
    ).toBeNull();

    // At 16000ms with treeDistanceM = 8m (< 18m), birds swell plays once cleanly.
    const picked = scheduler.tick({
      nowMs: 16000,
      targetX: 0,
      targetZ: 0,
      camY: 28,
      treeDistanceM: 8,
    });
    expect(picked?.role).toBe("ambient_birds_grove");
    expect(played).toEqual(["ambient_birds_grove"]);

    // Click ducks over 150ms.
    scheduler.onUserClickPriority(16500);
    expect(duckCalls[0]).toEqual({ factor: SPATIAL_AMBIENT_DEFAULTS.bedDuckFactor, rampMs: 150 });

    // Even after 60s (> 55s cooldown), birds CANNOT play twice in a row (lastPlayedRole guard).
    expect(
      scheduler.tick({
        nowMs: 80000,
        targetX: 0,
        targetZ: 0,
        camY: 28,
        treeDistanceM: 8,
      }),
    ).toBeNull();

    // Canal (12m < 26m) plays calmly instead.
    const second = scheduler.tick({
      nowMs: 88000,
      targetX: 0,
      targetZ: 0,
      camY: 28,
      treeDistanceM: 8,
      canalDistanceM: 12,
    });
    expect(second?.role).toBe("ambient_canal_water");

    // Verify `loop === false` in click-sfx.ts source (hard owner rule #1020).
    const fs = (globalThis as unknown as { process: { getBuiltinModule: (id: string) => { readFileSync: (p: string, enc: string) => string } } }).process.getBuiltinModule("node:fs");
    const path = (globalThis as unknown as { process: { getBuiltinModule: (id: string) => { resolve: (...a: string[]) => string; dirname: (p: string) => string } } }).process.getBuiltinModule("node:path");
    const urlMod = (globalThis as unknown as { process: { getBuiltinModule: (id: string) => { fileURLToPath: (u: string) => string } } }).process.getBuiltinModule("node:url");
    const clickSrc = fs.readFileSync(path.resolve(path.dirname(urlMod.fileURLToPath(import.meta.url)), "click-sfx.ts"), "utf8");
    expect(clickSrc).not.toMatch(/\.loop\s*=\s*true/);
    expect(clickSrc).toMatch(/\.loop\s*=\s*false/);

    // Hidden tab & mute stop cleanly and stay SSR-safe.
    scheduler.tick({ nowMs: 61000, targetX: 0, targetZ: 0, camY: 28, hidden: true });
    expect(stopCount).toBeGreaterThanOrEqual(1);
    scheduler.setMuted(true);
    scheduler.dispose();

    setClickSfxMuted(true);
    expect(isClickSfxMuted()).toBe(true);
    expect(() => {
      playClickSfx("wonderPalatineForum");
      setAmbientBedGains({ ambient_farmland_bed: 0.1, ambient_settlement_bed: 0, ambient_city_bed: 0 });
      stopAmbientBeds();
    }).not.toThrow();
  });
});
