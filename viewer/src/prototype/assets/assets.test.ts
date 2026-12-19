import {BRIDGE_WIDTH_SCALE,FOOTWAY,KERB} from "../bridge-section";
import { Box3, Vector3, type BufferGeometry } from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAssetRegistry, disposeAssetRegistry } from "./index";
import type { AssetBundle, AssetRegistry } from "./types";

const EXPECTED_KEYS: readonly (keyof AssetRegistry)[] = [
  // Residential & Civic (8)
  "houseL1",
  "houseL2",
  "houseL3",
  "houseL4",
  "greatHouse",
  "urbanRowHouses",
  "urbanMarketArcade",
  "imperialRowInsula",
  "urbanQuarterBlock",
  "imperialQuarterBlock",
  "guildHallL1",
  "guildHallL2",
  "guildHallL3",
  // 4 Monumental Megacomplexes (Round 9)
  "megaResidential",
  "megaWorkshop",
  "megaExtractor",
  "megaGuild",
  // 5 Towering Tier-4/5 Sumerpunk Landmarks (Round 10)
  "citadelResidential",
  "citadelWorkshop",
  "citadelExtractor",
  "citadelGuild",
  "apexZiggurat",
  // 5 Workshops / Processors (15)
  "bakeryL1",
  "bakeryL2",
  "bakeryL3",
  "weaveryL1",
  "weaveryL2",
  "weaveryL3",
  "kilnL1",
  "kilnL2",
  "kilnL3",
  "joineryL1",
  "joineryL2",
  "joineryL3",
  "wineryL1",
  "wineryL2",
  "wineryL3",
  // 4 Extractors (12)
  "farmL1",
  "farmL2",
  "farmL3",
  "flaxFieldL1",
  "flaxFieldL2",
  "flaxFieldL3",
  "clayPitL1",
  "clayPitL2",
  "clayPitL3",
  "woodlotL1",
  "woodlotL2",
  "woodlotL3",
  // Settlement Core, Infrastructure, Parks/Decor, Nature & Agents (24)
  "castle",
  "castleL3",
  "harbor",
  "monumentMarket",
  "monumentTavern",
  "monumentTownHall",
  "monumentChurch",
  "monumentTemple",
  "monumentWatchtower",
  "bridgeArch",
  "decorParkGarden",
  "decorFountainPlaza",
  "decorGazebo",
  "decorStatuePlinth",
  "decorAqueductArch",
  "decorAqueductCistern",
  "decorStreetLamp",
  "decorMarketStall",
  "riverBarge",
  "cartWood",
  "cartTimber",
  "cartBricks",
  "cartGrain",
  "cartWine",
  "cartBread",
  "cartCloth",
  "walkerHorseRider",
  "walkerPeasant",
  "walkerArtisan",
  "walkerScholar",
  "walkerNoble",
  "ruralOrchardPlot",
  "ruralWheatPatch",
  "riverReeds",
  "agentMeeple",
  "treeCypress",
  "treeBroadleaf",
  "rockOutcrop",
  "stockpileYard",
  "warehouse",
  "constructionSmall",
  "constructionLarge",
];

function checkGeometryAttributes(geo: BufferGeometry, label: string): number {
  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  const col = geo.getAttribute("color");
  const uv = geo.getAttribute("uv");
  expect(pos, `${label} missing position attribute`).toBeDefined();
  expect(norm, `${label} missing normal attribute`).toBeDefined();
  expect(col, `${label} missing color attribute`).toBeDefined();
  expect(uv, `${label} missing uv attribute`).toBeDefined();
  expect(pos.count, `${label} empty position attribute`).toBeGreaterThan(0);
  expect(pos.count % 3, `${label} non-triangle vertex count`).toBe(0);
  expect(norm.count, `${label} normal count mismatch`).toBe(pos.count);
  expect(col.count, `${label} color count mismatch`).toBe(pos.count);
  expect(uv.count, `${label} uv count mismatch`).toBe(pos.count);

  const arr = pos.array as Float32Array;
  let badPos = 0;
  for (let i = 0; i < arr.length; i++) {
    if (!Number.isFinite(arr[i])) badPos++;
  }
  expect(badPos, `${label} has ${badPos} non-finite position floats`).toBe(0);

  const nArr = norm.array as Float32Array;
  let badNorm = 0;
  for (let i = 0; i < nArr.length; i++) {
    if (!Number.isFinite(nArr[i])) badNorm++;
  }
  expect(badNorm, `${label} has ${badNorm} non-finite normal floats`).toBe(0);

  const cArr = col.array as Float32Array;
  let badCol = 0;
  for (let i = 0; i < cArr.length; i++) {
    const v = cArr[i]!;
    if (!Number.isFinite(v) || v < 0 || v > 1.001) badCol++;
  }
  expect(badCol, `${label} has ${badCol} out-of-range color channels`).toBe(0);
  return pos.count / 3;
}

function measureBox(geo: BufferGeometry, offset?: readonly [number, number, number]): Box3 {
  geo.computeBoundingBox();
  const box = geo.boundingBox!.clone();
  if (offset) {
    box.translate(new Vector3(offset[0], offset[1], offset[2]));
  }
  return box;
}

describe("Project Eridu Handcrafted 3D Asset Registry (All 91 Bundles)", () => {
  let registry: AssetRegistry;
  beforeAll(() => {
    registry = createAssetRegistry();
  });
  afterAll(() => {
    disposeAssetRegistry(registry);
  });

  it("builds all assets cleanly with valid positions, normals, colors, grounding, and declared bounds", () => {
    const keys = Object.keys(registry) as (keyof AssetRegistry)[];
    expect(keys).toHaveLength(EXPECTED_KEYS.length);
    expect(new Set(keys)).toEqual(new Set(EXPECTED_KEYS));

    const eps = 0.05;
    const violations: string[] = [];

    for (const key of EXPECTED_KEYS) {
      const bundle: AssetBundle = registry[key];
      expect(bundle.id).toBe(key);
      expect(bundle.bounds.width).toBeGreaterThan(0);
      expect(bundle.bounds.depth).toBeGreaterThan(0);
      expect(bundle.bounds.height).toBeGreaterThan(0);

      let totalTris = checkGeometryAttributes(bundle.body, `${key}.body`);
      const combined = measureBox(bundle.body);

      if (bundle.roof) {
        totalTris += checkGeometryAttributes(bundle.roof, `${key}.roof`);
        combined.union(measureBox(bundle.roof));
      }

      if (bundle.animated) {
        totalTris += checkGeometryAttributes(bundle.animated.geometry, `${key}.animated`);
        const animBox = measureBox(bundle.animated.geometry, bundle.animated.pivot);
        if (animBox.min.y < -0.05) {
          violations.push(`${key}.animated minY=${animBox.min.y.toFixed(3)} < -0.05`);
        }
      }

      const halfW = bundle.bounds.width * 0.5 + eps;
      const halfD = bundle.bounds.depth * 0.5 + eps;

      if (combined.min.y < -0.05) {
        violations.push(`${key} minY=${combined.min.y.toFixed(3)} < -0.05`);
      }
      if (combined.min.y > 0.20) {
        violations.push(`${key} minY=${combined.min.y.toFixed(3)} > 0.20 (floating)`);
      }
      if (combined.min.x < -halfW || combined.max.x > halfW) {
        violations.push(
          `${key} X=[${combined.min.x.toFixed(2)}, ${combined.max.x.toFixed(2)}] outside ±${(bundle.bounds.width * 0.5).toFixed(2)}`,
        );
      }
      if (combined.min.z < -halfD || combined.max.z > halfD) {
        violations.push(
          `${key} Z=[${combined.min.z.toFixed(2)}, ${combined.max.z.toFixed(2)}] outside ±${(bundle.bounds.depth * 0.5).toFixed(2)}`,
        );
      }
      if (combined.max.y > bundle.bounds.height + eps) {
        violations.push(`${key} maxY=${combined.max.y.toFixed(2)} > height ${bundle.bounds.height}`);
      }

      const keyStr = key as string;
      const isHeroLandmark =
        keyStr === "castle" ||
        keyStr === "harbor" ||
        keyStr.startsWith("citadel") ||
        keyStr === "apexZiggurat" ||
        keyStr === "castleL3";
      const maxTris = isHeroLandmark ? 6200 : 3200;
      if (totalTris > maxTris) {
        violations.push(`${key} tris=${totalTris} > ${maxTris}`);
      }
    }

    expect(violations, `Asset geometry violations:\n${violations.join("\n")}`).toEqual([]);
  }, 20000);

  it("aligns bridgeArch roadway deck surface at exactly y = 1.35 with clear roadway corridor", () => {
    const bridge = registry.bridgeArch;
    expect(bridge.bounds.width).toBeCloseTo(6.0, 5);
    expect(bridge.bounds.depth).toBeCloseTo(14.0, 5);

    // Test the same physical carriageway as the original 1.06-wide
    // bridge. Check the raised outer paths separately on both sides.
    const clear=2.2*1.06;
    const steps=[-Infinity,-Infinity];
    const pos = bridge.body.getAttribute("position");
    let maxCorridorY = -Infinity;
    for (let i = 0; i < pos.count; i += 3) {
      const minX = Math.min(pos.getX(i), pos.getX(i + 1), pos.getX(i + 2));
      const maxX = Math.max(pos.getX(i), pos.getX(i + 1), pos.getX(i + 2));
      const minZ = Math.min(pos.getZ(i), pos.getZ(i + 1), pos.getZ(i + 2));
      const maxZ = Math.max(pos.getZ(i), pos.getZ(i + 1), pos.getZ(i + 2));
      for(const [j,x] of [-FOOTWAY,FOOTWAY].entries()){
        if(minX*BRIDGE_WIDTH_SCALE<=x && maxX*BRIDGE_WIDTH_SCALE>=x && minZ<=0 && maxZ>=0)
          steps[j]=Math.max(steps[j]!,pos.getY(i),pos.getY(i+1),pos.getY(i+2));
      }
      if (maxX*BRIDGE_WIDTH_SCALE>=-clear && minX*BRIDGE_WIDTH_SCALE<=clear && maxZ >= -5.6 && minZ <= 5.6) {
        const triMaxY = Math.max(pos.getY(i), pos.getY(i + 1), pos.getY(i + 2));
        if (triMaxY > maxCorridorY) maxCorridorY = triMaxY;
      }
    }
    expect(maxCorridorY).toBeCloseTo(1.35, 3);
    for(const step of steps)expect((step-1.35)*.92).toBeCloseTo(KERB,3);
  });

  it("provides separate agent-tintable roof geometry on agentMeeple, cartWood, and civic landmarks", () => {
    for (const key of [
      "agentMeeple",
      "cartWood",
      "cartTimber",
      "cartBricks",
      "cartGrain",
      "cartWine",
      "cartBread",
      "cartCloth",
      "megaResidential",
      "megaWorkshop",
      "megaExtractor",
      "megaGuild",
      "castle",
      "harbor",
      "monumentMarket",
      "monumentTavern",
      "monumentTownHall",
      "monumentChurch",
      "monumentTemple",
      "monumentWatchtower",
      "warehouse",
      "constructionSmall",
      "constructionLarge",
    ] as const) {
      expect(registry[key].roof, `${key} should expose roof geometry for tinting`).toBeDefined();
    }
    for (const key of [
      "harbor",
      "clayPitL2",
      "clayPitL3",
      "woodlotL3",
      "castle",
      "megaResidential",
      "megaWorkshop",
      "megaExtractor",
      "megaGuild",
      "agentMeeple",
      "constructionSmall",
      "constructionLarge",
    ] as const) {
      expect(registry[key].animated, `${key} should expose animated sub-part`).toBeDefined();
    }
  });
});
