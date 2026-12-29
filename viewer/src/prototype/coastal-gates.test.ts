import { describe, expect, it } from "vitest";
import {
  buildCityRoadGraph,
  findSeatRoadPath,
  isInRiver,
  seedOf,
} from "./grid";
import {
  ATMOSPHERE_ALIASES,
  ATMOSPHERE_IDS,
  ATMOSPHERE_LUT_PRESETS,
  ATMOSPHERE_PRESETS,
  CLOUD_FIELD_URL,
  atmosphereLut,
  atmospherePalette,
  resolveAtmospherePreset,
} from "./living-city";
import { computeCloudShadowOffset } from "./materials";
import {
  blockWidth,
  coastGrowth,
  coastalPlan,
  getActiveWorldPlan,
  setActiveWorldPlan,
  updateCoastGrowth,
  valleyPlan,
} from "./world-plan";

function makeSeats(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `S${String(i).padStart(2, "0")}`);
}

describe("Sprint 7 Coastal World Plan — Scaling Law R(N, rho) & Geometry Contracts", () => {
  const scalingTable: readonly (readonly [number, number])[] = [
    [1, 190],
    [5, 252],
    [10, 298],
    [20, 364],
    [50, 494],
    [100, 640],
    [140, 732],
  ];

  it("matches Fable §4.2 R(N, rho) = 140 + 50*sqrt(N) + max(0, rho - 38) across N=1..140", () => {
    for (const [n, expectedRounded] of scalingTable) {
      const plan = coastalPlan(n, 38, 1337);
      const exactR = 140 + 50 * Math.sqrt(n);
      expect(plan.kind).toBe("coastal");
      expect(plan.R).toBeCloseTo(exactR, 6);
      expect(Math.round(plan.R)).toBe(expectedRounded);
      expect(plan.seaLevel).toBeCloseTo(-0.58, 6);

      // Derived coastal geometry laws
      const expectedSeafrontZ = 0.42 * plan.R;
      const expectedEastCoastX = 1.3 * plan.R + 60;
      const expectedChordHalf = Math.sqrt(plan.R * plan.R - expectedSeafrontZ * expectedSeafrontZ);
      const expectedCanalHalf = Math.min(18, Math.max(11.5, 11 + 0.6 * Math.sqrt(n)));
      const expectedHeadZ = -0.3 * plan.R;

      expect(plan.seafrontZ).toBeCloseTo(expectedSeafrontZ, 6);
      expect(plan.eastCoastX).toBeCloseTo(expectedEastCoastX, 6);
      expect(plan.seafrontHalfWidth).toBeCloseTo(expectedChordHalf, 6);
      expect(plan.canalHalfWidth(0)).toBeCloseTo(expectedCanalHalf, 6);
      expect(plan.canalRange[0]).toBeCloseTo(expectedHeadZ, 6);
      expect(plan.canalRange[1]).toBeCloseTo(expectedSeafrontZ, 6);

      // Harbor, moles, piers, and cape lighthouse
      expect(plan.harbor.width).toBeCloseTo(3 * expectedCanalHalf, 6);
      expect(plan.harbor.depth).toBeCloseTo(0.1 * plan.R, 6);
      expect(plan.moles.length).toBe(2);
      for (const mole of plan.moles) {
        expect(mole.length).toBeCloseTo(0.16 * plan.R, 6);
      }

      const expectedPierCount = Math.min(10, Math.max(1, Math.round(Math.sqrt(n))));
      expect(plan.piers.length).toBe(expectedPierCount);
      for (const pier of plan.piers) {
        expect(pier.length).toBeCloseTo(18 + 2 * Math.sqrt(n), 6);
      }

      const expectedTier = n < 5 ? 1 : n < 20 ? 2 : 3;
      expect(plan.lighthouse.tier).toBe(expectedTier);
      expect(plan.lighthouse.x).toBeCloseTo(expectedEastCoastX - 20, 6);
      expect(plan.lighthouse.z).toBeCloseTo(expectedSeafrontZ + 0.08 * plan.R, 6);

      // Semantic camera anchors present and finite
      for (const key of [
        "citadel",
        "harborMouth",
        "canalHead",
        "lighthouse",
        "offshore",
        "seafront",
        "royalBridge",
        "overview",
        "macro",
      ] as const) {
        expect(Number.isFinite(plan.anchors[key].x)).toBe(true);
        expect(Number.isFinite(plan.anchors[key].z)).toBe(true);
      }
    }
  });

  it("expands R linearly when maxBuiltRadius > 38 and honors graphExtentRadius floor", () => {
    const base = coastalPlan(20, 38, 42);
    const smallRho = coastalPlan(20, 24, 42);
    const largeRho = coastalPlan(20, 58, 42);
    const floored = coastalPlan(20, 38, 42, 480);

    expect(smallRho.R).toBeCloseTo(base.R, 6);
    expect(largeRho.R).toBeCloseTo(base.R + 20, 6);
    expect(floored.R).toBe(480);
  });

  it("classifies sea, canal, canal-head basin, and northern continuous landmass cleanly in isWater()", () => {
    const plan = coastalPlan(20, 38, 1337);
    const [zHead, zFront] = plan.canalRange;
    const h = plan.canalHalfWidth(0);

    // Sea south of seafront & east of east coast
    expect(plan.isWater(0, zFront + 5, 0)).toBe(true);
    expect(plan.isWater(plan.eastCoastX + 5, 0, 0)).toBe(true);

    // Grand Canal interior between z_h and z_f
    expect(plan.isWater(plan.canalX, 0, 0)).toBe(true);
    expect(plan.isWater(plan.canalX, (zHead + zFront) * 0.5, 0)).toBe(true);

    // Square canal-head basin (side 4*h_c centered on canalX, z_h)
    expect(plan.isWater(plan.canalX + 1.5 * h, zHead, 0)).toBe(true);
    expect(plan.isWater(plan.canalX, zHead - 1.5 * h, 0)).toBe(true);

    // Land north of canal-head basin across the canal axis is DRY (never splits land in two!)
    expect(plan.isWater(plan.canalX, zHead - 2.5 * h - 2, 0)).toBe(false);
    // Citadel forum at origin is DRY
    expect(plan.isWater(0, 0, 0)).toBe(false);
    // Harbor quay is DRY
    expect(plan.isWater(plan.harbor.quay.x, plan.harbor.quay.z, 0)).toBe(false);
  });

  it("tracks grow-only waterfront progression within a run and resets cleanly on rewind or run switch", () => {
    const plan = coastalPlan(20, 38, 77);
    const f1 = updateCoastGrowth(plan, "run-a", 1, 20);
    const f50 = updateCoastGrowth(plan, "run-a", 50, 210);
    const f60LowerFootprint = updateCoastGrowth(plan, "run-a", 60, 150);
    const f100 = updateCoastGrowth(plan, "run-a", 100, 340);

    expect(f1).toBeGreaterThanOrEqual(0);
    expect(f1).toBeLessThan(0.25);
    expect(f50).toBeGreaterThan(f1);
    // Grow-only high-water mark never regresses while advancing forward
    expect(f60LowerFootprint).toBeGreaterThanOrEqual(f50);
    expect(f100).toBeCloseTo(1, 4);
    expect(coastGrowth(plan)).toBeCloseTo(f100, 6);

    // Rewinding or switching run resets growth cleanly
    const fRewind = updateCoastGrowth(plan, "run-a", 1, 20);
    expect(fRewind).toBeLessThan(0.25);
    const fOther = updateCoastGrowth(plan, "run-b", 1, 20);
    expect(fOther).toBeLessThan(0.25);
  });

  it("preserves valleyPlan() as the unlisted ?world=valley escape hatch", () => {
    const vp = valleyPlan(1337);
    expect(vp.kind).toBe("valley");
    expect(vp.canalRange).toEqual([-1600, 1600]);
    expect(vp.piers.length).toBe(0);
  });
});

describe("Sprint 7 Coastal Grid Gates — Clearance, Canal-Head Connectivity, Bridges, Harbor & Determinism", () => {
  const testSizes = [1, 5, 10, 20, 50, 100] as const;

  it("keeps every parcel and road node dry, bridges strictly inside canalRange, and R_used >= cityExtentRadius across N=1..100", () => {
    const prevPlan = getActiveWorldPlan();
    try {
      for (const n of testSizes) {
        const seats = makeSeats(n);
        const seed = seedOf(`coastal-gate-n${n}`);
        setActiveWorldPlan(coastalPlan(n, 38, seed));
        const graph = buildCityRoadGraph(seats, seed);
        const plan = getActiveWorldPlan();

        expect(plan.kind).toBe("coastal");
        expect(plan.R, `N=${n}: active WorldPlan.R must cover cityExtentRadius`).toBeGreaterThanOrEqual(
          graph.cityExtentRadius,
        );

        // Zero parcels in water
        let wetParcels = 0;
        for (const p of graph.zoneParcels) {
          if (plan.isWater(p.x, p.z, 0) || isInRiver(p.x, p.z, 0)) {
            wetParcels++;
          }
        }
        expect(wetParcels, `N=${n}: found ${wetParcels} parcels in water`).toBe(0);

        // Zero road nodes in water
        let wetRoadNodes = 0;
        for (const rn of graph.roadNodes) {
          if (plan.isWater(rn.x, rn.z, 0) || isInRiver(rn.x, rn.z, 0)) {
            wetRoadNodes++;
          }
        }
        expect(wetRoadNodes, `N=${n}: found ${wetRoadNodes} road nodes in water`).toBe(0);

        // Bridges strictly inside canalRange [z_h, z_f]
        const [zHead, zFront] = plan.canalRange;
        expect(graph.bridges.length, `N=${n}: expected >=1 canal bridge`).toBeGreaterThanOrEqual(1);
        for (const b of graph.bridges) {
          expect(b.z, `N=${n}: bridge z=${b.z} must be >= canalHead z_h=${zHead}`).toBeGreaterThanOrEqual(zHead);
          expect(b.z, `N=${n}: bridge z=${b.z} must be <= seafront z_f=${zFront}`).toBeLessThanOrEqual(zFront);
          expect(Math.abs(b.x - plan.canalX), `N=${n}: bridge x=${b.x} must align with canalX=${plan.canalX}`).toBeLessThanOrEqual(4);
          expect(b.span, `N=${n}: bridge span=${b.span} must clear canal width`).toBeGreaterThanOrEqual(2 * plan.canalHalfWidth(b.z));
        }

        // Harbor sits dry on the basin quay and its vertex is valid
        expect(plan.isWater(graph.harborPos.x, graph.harborPos.z, 0), `N=${n}: harborPos must be dry`).toBe(false);
        expect(Math.abs(graph.harborPos.z - zFront), `N=${n}: harborPos must sit near seafront quay`).toBeLessThanOrEqual(24);
        expect(
          Math.abs(graph.harborPos.x - plan.canalX),
          `N=${n}: harborPos must sit near canal mouth basin`,
        ).toBeLessThanOrEqual(3 * plan.canalHalfWidth(zFront) + blockWidth + 16);

        const hNode = graph.roadNodes[graph.harborVertexId];
        expect(hNode, `N=${n}: harborVertexId must index a valid road node`).toBeDefined();
        expect(plan.isWater(hNode!.x, hNode!.z, 0)).toBe(false);
      }
    } finally {
      setActiveWorldPlan(prevPlan);
    }
  });

  it("maintains full road connectivity across the canal and around the canal head (z < z_h)", () => {
    const prevPlan = getActiveWorldPlan();
    try {
      for (const n of [10, 20, 50] as const) {
        const seats = makeSeats(n);
        const seed = seedOf(`canal-head-conn-n${n}`);
        setActiveWorldPlan(coastalPlan(n, 38, seed));
        const graph = buildCityRoadGraph(seats, seed);
        const plan = getActiveWorldPlan();
        const [zHead] = plan.canalRange;

        // Every seat must reach castle, harbor, and cross-canal peers
        for (const seat of seats) {
          expect(
            findSeatRoadPath(graph, seat, "castle", 0).length,
            `N=${n}: ${seat} cannot reach castle`,
          ).toBeGreaterThanOrEqual(2);
          expect(
            findSeatRoadPath(graph, seat, "harbor", 0).length,
            `N=${n}: ${seat} cannot reach harbor`,
          ).toBeGreaterThanOrEqual(2);
        }

        // Explicitly check northern districts (z < z_h) connect to west, east, and southern districts
        const northSeats = graph.nodes.filter((nd) => nd.index > 0 && nd.z < zHead);
        const westSeats = graph.nodes.filter((nd) => nd.index > 0 && nd.x < plan.canalX);
        const eastSeats = graph.nodes.filter((nd) => nd.index > 0 && nd.x > plan.canalX);

        if (n >= 20) {
          expect(northSeats.length, `N=${n}: expected districts north of canal head z_h=${zHead}`).toBeGreaterThan(0);
          expect(westSeats.length).toBeGreaterThan(0);
          expect(eastSeats.length).toBeGreaterThan(0);
        }

        for (const north of northSeats) {
          const targetEast = eastSeats[0];
          const targetWest = westSeats[0];
          if (targetEast && targetEast.id !== north.id) {
            expect(
              findSeatRoadPath(graph, north.id, targetEast.id, 0).length,
              `N=${n}: northern seat ${north.id} disconnected from eastern seat ${targetEast.id}`,
            ).toBeGreaterThanOrEqual(2);
          }
          if (targetWest && targetWest.id !== north.id) {
            expect(
              findSeatRoadPath(graph, north.id, targetWest.id, 0).length,
              `N=${n}: northern seat ${north.id} disconnected from western seat ${targetWest.id}`,
            ).toBeGreaterThanOrEqual(2);
          }
        }
      }
    } finally {
      setActiveWorldPlan(prevPlan);
    }
  });

  it("is strictly deterministic per seed and varies layout across distinct seeds", () => {
    const prevPlan = getActiveWorldPlan();
    try {
      const seats = makeSeats(20);
      const seedA = seedOf("astra-castle-n20-02");
      const seedB = seedOf("astra-castle-n20-01");

      setActiveWorldPlan(coastalPlan(20, 38, seedA));
      const g1 = buildCityRoadGraph(seats, seedA);
      setActiveWorldPlan(coastalPlan(20, 38, seedA));
      const g2 = buildCityRoadGraph(seats, seedA);

      expect(g1.cityExtentRadius).toBe(g2.cityExtentRadius);
      expect(g1.harborPos).toEqual(g2.harborPos);
      expect(g1.bridges.length).toBe(g2.bridges.length);
      expect(g1.zoneParcels.length).toBe(g2.zoneParcels.length);
      for (let i = 0; i < g1.nodes.length; i++) {
        expect(g1.nodes[i]!.x).toBe(g2.nodes[i]!.x);
        expect(g1.nodes[i]!.z).toBe(g2.nodes[i]!.z);
      }

      setActiveWorldPlan(coastalPlan(20, 38, seedB));
      const gOther = buildCityRoadGraph(seats, seedB);
      const anyMoved = g1.nodes.slice(1).some((nd, idx) => {
        const other = gOther.nodes[idx + 1]!;
        return Math.hypot(nd.x - other.x, nd.z - other.z) > 1.0;
      });
      expect(anyMoved).toBe(true);
    } finally {
      setActiveWorldPlan(prevPlan);
    }
  });
});

describe("Sprint 7 Atmosphere — 5 Presets, ?sky= Legacy Aliases & Cloud-Shadow Coordinate Lock", () => {
  it("exposes 5 canonical atmosphere presets and resolves all legacy ?sky= aliases cleanly", () => {
    expect(ATMOSPHERE_IDS.length).toBe(5);
    expect(ATMOSPHERE_IDS).toContain("dawn_rise");
    expect(ATMOSPHERE_IDS).toContain("mediterranean_noon");
    expect(ATMOSPHERE_IDS).toContain("golden_harbor");
    expect(ATMOSPHERE_IDS).toContain("nordic_crisp");

    // Supports both pre-rename `synthwave_dusk` and #423 Owner Dawn Override `synthwave_dawn`
    const hasSynthwaveDawn = (ATMOSPHERE_IDS as readonly string[]).includes("synthwave_dawn");
    const canonicalSynthwave = hasSynthwaveDawn ? "synthwave_dawn" : "synthwave_dusk";
    expect(ATMOSPHERE_IDS).toContain(canonicalSynthwave);

    // Canonical identity resolution
    for (const id of ATMOSPHERE_IDS) {
      expect(resolveAtmospherePreset(id)).toBe(id);
      const pal = atmospherePalette(id);
      const lut = atmosphereLut(id);
      expect(pal.sunIntensity).toBeGreaterThan(0);
      expect(pal.sunOffset.length).toBe(3);
      expect(lut.contrast).toBeGreaterThan(0.5);
    }

    // Legacy ?sky= aliases survive shared links
    expect(resolveAtmospherePreset("dawn_eridu")).toBe("dawn_rise");
    expect(resolveAtmospherePreset("mediterranean")).toBe("mediterranean_noon");
    expect(resolveAtmospherePreset("golden_hour")).toBe("golden_harbor");
    expect(resolveAtmospherePreset("cyber_dusk")).toBe(canonicalSynthwave);
    expect(resolveAtmospherePreset("synthwave_dusk")).toBe(canonicalSynthwave);

    // Every alias in ATMOSPHERE_ALIASES maps to a valid canonical preset and matches palette/LUT
    for (const [alias, canonical] of Object.entries(ATMOSPHERE_ALIASES)) {
      expect(resolveAtmospherePreset(alias)).toBe(canonical);
      expect(ATMOSPHERE_PRESETS[alias as keyof typeof ATMOSPHERE_PRESETS]).toBe(
        ATMOSPHERE_PRESETS[canonical as keyof typeof ATMOSPHERE_PRESETS],
      );
      expect(ATMOSPHERE_LUT_PRESETS[alias as keyof typeof ATMOSPHERE_LUT_PRESETS]).toBe(
        ATMOSPHERE_LUT_PRESETS[canonical as keyof typeof ATMOSPHERE_LUT_PRESETS],
      );
    }

    // Unknown/untrusted ?sky= falls back cleanly to default golden_harbor
    expect(resolveAtmospherePreset("")).toBe("golden_harbor");
    expect(resolveAtmospherePreset(null)).toBe("golden_harbor");
    expect(resolveAtmospherePreset(undefined)).toBe("golden_harbor");
    expect(resolveAtmospherePreset("nonexistent_preset_xyz")).toBe("golden_harbor");
  });

  it("points CLOUD_FIELD_URL at the shared static cloud-field texture asset", () => {
    expect(CLOUD_FIELD_URL).toContain("sky/cloud-field.png");
    expect(CLOUD_FIELD_URL.startsWith("/") || CLOUD_FIELD_URL.startsWith("./")).toBe(true);
  });

  it("locks computeCloudShadowOffset(sunDir, 900) to 900 * tan(zenith) within 1% and opposes sunDir.xz", () => {
    const SLAB_BASE = 900;
    // Test moderate-to-high sun elevations (above the max(0.12, sunDir.y) ~6.9 deg grazing clamp)
    const testCases: readonly (readonly [number, number])[] = [
      [18, 232], // Golden Harbor
      [34, 150], // Nordic Crisp
      [45, 135], // Mid-morning reference
      [58, 168], // Mediterranean Noon
      [72, 180], // High zenith
    ];

    for (const [elDeg, azDeg] of testCases) {
      const el = (elDeg * Math.PI) / 180;
      const az = (azDeg * Math.PI) / 180;
      const zenith = Math.PI / 2 - el;
      const sunDir = {
        x: Math.cos(el) * Math.sin(az),
        y: Math.sin(el),
        z: -Math.cos(el) * Math.cos(az),
      };

      const offset = computeCloudShadowOffset(sunDir, SLAB_BASE);
      const offsetMag = Math.hypot(offset.x, offset.z);
      const expectedMag = SLAB_BASE * Math.tan(zenith);
      const relErr = Math.abs(offsetMag - expectedMag) / expectedMag;

      expect(
        relErr,
        `Elevation ${elDeg}°: offsetMag=${offsetMag.toFixed(2)} vs 900*tan(zenith)=${expectedMag.toFixed(2)} (relErr=${(relErr * 100).toFixed(3)}%)`,
      ).toBeLessThan(0.01);

      // Shadow displacement must point directly opposite sunDir.xz
      const horizLen = Math.hypot(sunDir.x, sunDir.z);
      const dotNorm = (offset.x * sunDir.x + offset.z * sunDir.z) / (offsetMag * horizLen);
      expect(dotNorm).toBeCloseTo(-1, 5);
    }

    // Also verify grazing Dawn elevations (4.5°, 7°) produce finite, non-NaN clamped offsets
    for (const [elDeg, azDeg] of [
      [4.5, 212],
      [7, 96],
    ] as const) {
      const el = (elDeg * Math.PI) / 180;
      const az = (azDeg * Math.PI) / 180;
      const sunDir = {
        x: Math.cos(el) * Math.sin(az),
        y: Math.sin(el),
        z: -Math.cos(el) * Math.cos(az),
      };
      const offset = computeCloudShadowOffset(sunDir, SLAB_BASE);
      expect(Number.isFinite(offset.x)).toBe(true);
      expect(Number.isFinite(offset.z)).toBe(true);
      expect(Math.hypot(offset.x, offset.z)).toBeGreaterThan(0);
    }
  });
});
