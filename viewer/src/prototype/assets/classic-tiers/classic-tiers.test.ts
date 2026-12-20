import { Box3, Vector3, type BufferGeometry } from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AssetBundle } from "../types";
import {
  createClassicHighTierRegistry,
  disposeClassicHighTierRegistry,
  type ClassicHighTierKey,
  type ClassicHighTierRegistry,
} from "./index";

function checkGeo(geo: BufferGeometry, label: string): number {
  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  const col = geo.getAttribute("color");
  const uv = geo.getAttribute("uv");
  expect(pos, `${label} missing position`).toBeDefined();
  expect(norm, `${label} missing normal`).toBeDefined();
  expect(col, `${label} missing color`).toBeDefined();
  expect(uv, `${label} missing uv`).toBeDefined();
  expect(pos.count).toBeGreaterThan(0);
  expect(pos.count % 3).toBe(0);
  const arr = pos.array as Float32Array;
  for (let i = 0; i < arr.length; i++) {
    expect(Number.isFinite(arr[i]), `${label} non-finite pos`).toBe(true);
  }
  return pos.count / 3;
}

function measureBox(geo: BufferGeometry, offset?: readonly [number, number, number]): Box3 {
  geo.computeBoundingBox();
  const b = geo.boundingBox!.clone();
  if (offset) b.translate(new Vector3(offset[0], offset[1], offset[2]));
  return b;
}

describe("Classic ERiDU Handcrafted L4–L10 Artisan Tiers (All 96 Bundles)", () => {
  let reg: ClassicHighTierRegistry;

  beforeAll(() => {
    reg = createClassicHighTierRegistry();
  }, 120000);

  afterAll(() => {
    disposeClassicHighTierRegistry(reg);
  });

  it("builds all 96 handcrafted L4–L10 bundles grounded at y=0, within declared bounds, and roof-tintable", () => {
    const keys = Object.keys(reg) as ClassicHighTierKey[];
    expect(keys.length).toBe(96);

    const eps = 0.08;
    const violations: string[] = [];

    for (const key of keys) {
      const bundle: AssetBundle = reg[key];
      expect(bundle.id).toBe(key);
      checkGeo(bundle.body, `${key}.body`);
      const combined = measureBox(bundle.body);
      expect(bundle.roof, `${key} should have tintable roof geometry`).toBeDefined();
      if (bundle.roof) {
        checkGeo(bundle.roof, `${key}.roof`);
        combined.union(measureBox(bundle.roof));
      }
      if (bundle.animated) {
        checkGeo(bundle.animated.geometry, `${key}.animated`);
      }
      const halfW = bundle.bounds.width * 0.5 + eps;
      const halfD = bundle.bounds.depth * 0.5 + eps;
      if (combined.min.y < -0.06) violations.push(`${key} minY=${combined.min.y.toFixed(3)} < -0.06`);
      if (combined.min.y > 0.25) violations.push(`${key} minY=${combined.min.y.toFixed(3)} > 0.25`);
      if (combined.min.x < -halfW || combined.max.x > halfW) {
        violations.push(`${key} X=[${combined.min.x.toFixed(2)}, ${combined.max.x.toFixed(2)}] > ±${halfW.toFixed(2)}`);
      }
      if (combined.min.z < -halfD || combined.max.z > halfD) {
        violations.push(`${key} Z=[${combined.min.z.toFixed(2)}, ${combined.max.z.toFixed(2)}] > ±${halfD.toFixed(2)}`);
      }
      if (combined.max.y > bundle.bounds.height + 0.15) {
        violations.push(`${key} maxY=${combined.max.y.toFixed(2)} > height ${bundle.bounds.height}`);
      }
    }

    expect(violations, violations.join("\n")).toEqual([]);
  }, 120000);

  it("counts moving parts and roofs against the architectural tier budgets", () => {
    for (const bundle of Object.values(reg) as AssetBundle[]) {
      const level=Number(bundle.id.split("L")[1]);
      const limit=bundle.id.startsWith("castle") ? 6000 : level<8 ? 1200 : 2500;
      const tris=[bundle.body,bundle.roof,bundle.animated?.geometry]
        .reduce((n,g)=>n+(g?.getAttribute("position").count ?? 0)/3,0);
      expect(tris,bundle.id).toBeLessThanOrEqual(limit);
    }
  });

  it("scales height strictly monotonically across L4..L10 for every handcrafted role, castle & harbor", () => {
    const series: readonly (readonly ClassicHighTierKey[])[] = [
      ["houseL5", "houseL6", "houseL7", "houseL8", "houseL9", "houseL10"],
      ["greatHouseL4", "greatHouseL5", "greatHouseL6", "greatHouseL7", "greatHouseL8", "greatHouseL9", "greatHouseL10"],
      ["guildHallL4", "guildHallL5", "guildHallL6", "guildHallL7", "guildHallL8", "guildHallL9", "guildHallL10"],
      ["urbanMidriseBlockL6", "urbanMidriseBlockL8", "urbanMidriseBlockL10"],
      ["bakeryL4", "bakeryL5", "bakeryL6", "bakeryL7", "bakeryL8", "bakeryL9", "bakeryL10"],
      ["weaveryL4", "weaveryL5", "weaveryL6", "weaveryL7", "weaveryL8", "weaveryL9", "weaveryL10"],
      ["kilnL4", "kilnL5", "kilnL6", "kilnL7", "kilnL8", "kilnL9", "kilnL10"],
      ["joineryL4", "joineryL5", "joineryL6", "joineryL7", "joineryL8", "joineryL9", "joineryL10"],
      ["wineryL4", "wineryL5", "wineryL6", "wineryL7", "wineryL8", "wineryL9", "wineryL10"],
      ["farmL4", "farmL5", "farmL6", "farmL7", "farmL8", "farmL9", "farmL10"],
      ["flaxFieldL4", "flaxFieldL5", "flaxFieldL6", "flaxFieldL7", "flaxFieldL8", "flaxFieldL9", "flaxFieldL10"],
      ["clayPitL4", "clayPitL5", "clayPitL6", "clayPitL7", "clayPitL8", "clayPitL9", "clayPitL10"],
      ["woodlotL4", "woodlotL5", "woodlotL6", "woodlotL7", "woodlotL8", "woodlotL9", "woodlotL10"],
      ["castleL4", "castleL5", "castleL6", "castleL7", "castleL8", "castleL9", "castleL10"],
      ["harborL4", "harborL7", "harborL10"],
    ];
    const totalMaxY = (bundle: AssetBundle): number => {
      const box = measureBox(bundle.body);
      if (bundle.roof) box.union(measureBox(bundle.roof));
      if (bundle.animated) box.union(measureBox(bundle.animated.geometry, bundle.animated.pivot));
      return box.max.y;
    };
    for (const seq of series) {
      for (let i = 1; i < seq.length; i++) {
        const prev = totalMaxY(reg[seq[i - 1]!]);
        const curr = totalMaxY(reg[seq[i]!]);
        expect(curr, `${seq[i]} (${curr.toFixed(2)}) should rise above ${seq[i - 1]} (${prev.toFixed(2)})`).toBeGreaterThan(prev);
      }
    }
  });
});
