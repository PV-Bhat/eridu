import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  ARCH_BUDGETS,
  ARCH_PRIMITIVE_SCALE,
  buildBlueprintPreviewGroup,
  compileArchCodeTS,
  compileBlueprintGeometry,
  CONSTITUENT_MODEL_NAMES,
  type CompiledBlueprintGeometry,
} from "../blueprint-compiler";
import { COASTAL_LANDMARK_ENTRIES } from "./coastal-landmarks-catalog";
import {
  COASTAL_PROP_BLUEPRINTS,
  COASTAL_PROP_ENTRIES,
  COASTAL_PROPS_BY_ID,
  compileCoastalProp,
  getCoastalPropBlueprint,
  makeCoastalPropRecord,
  type CoastalPropId,
} from "./coastal-district-props";

const EXPECTED_PROP_IDS: readonly CoastalPropId[] = [
  "seawall-salt-pans-pavilion",
  "harbor-crane-tower",
  "timber-grain-silo-complex",
  "merchants-guild-exchange",
  "tidal-breakwater-beacon",
  "amphitheater-harbor-steps",
];

function disposeCompiled(compiled: CompiledBlueprintGeometry): void {
  compiled.solidGeometry.dispose();
  compiled.metallicGeometry?.dispose();
  compiled.glazedGeometry?.dispose();
  compiled.emissiveGeometry.dispose();
  compiled.glassGeometry?.dispose();
}

function assertValidGeometry(geo: THREE.BufferGeometry, label: string, minVerts = 12): void {
  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  const col = geo.getAttribute("color");
  const uv = geo.getAttribute("uv");

  expect(pos, `${label}: missing position attribute`).toBeDefined();
  expect(norm, `${label}: missing normal attribute`).toBeDefined();
  expect(col, `${label}: missing color attribute`).toBeDefined();
  expect(uv, `${label}: missing uv attribute`).toBeDefined();
  expect(pos.count, `${label}: insufficient vertices`).toBeGreaterThanOrEqual(minVerts);
  expect(pos.count % 3, `${label}: vertex count must form complete triangles`).toBe(0);

  for (let i = 0; i < pos.array.length; i++) {
    expect(Number.isFinite(pos.array[i]), `${label}: non-finite position at ${i}`).toBe(true);
  }
  for (let i = 0; i < norm.array.length; i++) {
    expect(Number.isFinite(norm.array[i]), `${label}: non-finite normal at ${i}`).toBe(true);
  }
  for (let i = 0; i < col.array.length; i++) {
    expect(Number.isFinite(col.array[i]), `${label}: non-finite color at ${i}`).toBe(true);
  }

  const step = Math.max(1, Math.floor(norm.count / 120));
  for (let i = 0; i < norm.count; i += step) {
    const len = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
    expect(len, `${label}: unnormalized normal at vertex ${i}`).toBeGreaterThan(0.95);
    expect(len, `${label}: unnormalized normal at vertex ${i}`).toBeLessThan(1.05);
  }
}

function rgbToHsv(hex: string): { h: number; s: number; v: number } {
  const clean = hex.replace(/^#/, "");
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  const s = max > 1e-6 ? d / max : 0;
  return { h, s, v: max };
}

function isRestrainedCoastalHex(hex: string): boolean {
  const lower = hex.toLowerCase();
  if (lower === "#e8846b" || lower === "#ff6b6b" || lower === "#00ffff" || lower === "#ff00ff") {
    return false;
  }
  const { h, s, v } = rgbToHsv(lower);
  if (h >= 170 && h <= 205 && s > 0.72 && v > 0.72) return false;
  if (h >= 265 && h <= 345 && s > 0.45 && v > 0.45) return false;
  if (h >= 70 && h <= 145 && s > 0.65 && v > 0.65) return false;
  if (h >= 3 && h <= 16 && v > 0.85 && s > 0.45) return false;
  return true;
}

describe("Open Eridu Dawn Coastal Civic & Maritime District Props", () => {
  it("exports all 6 canonical coastal props with disjoint IDs from landmarks and valid Studio records", () => {
    expect(COASTAL_PROP_ENTRIES.length).toBe(6);
    expect(COASTAL_PROP_BLUEPRINTS.length).toBe(6);
    expect(COASTAL_PROP_ENTRIES.map((e) => e.id)).toEqual(EXPECTED_PROP_IDS);
    expect(COASTAL_PROP_BLUEPRINTS.map((s) => s.id)).toEqual(EXPECTED_PROP_IDS);

    const landmarkIds = new Set<string>(COASTAL_LANDMARK_ENTRIES.map((e) => e.id));
    for (let i = 0; i < COASTAL_PROP_ENTRIES.length; i++) {
      const entry = COASTAL_PROP_ENTRIES[i]!;
      expect(landmarkIds.has(entry.id), `${entry.id}: collides with landmark catalog ID`).toBe(false);
      expect(COASTAL_PROPS_BY_ID[entry.id]).toBe(entry);
      expect(getCoastalPropBlueprint(entry.id)).toBe(entry.spec);
      expect(entry.spec.format).toBe("archcode_v1");
      expect(entry.spec.archCode?.trim().length).toBeGreaterThan(200);
      expect(entry.spec.sections.length).toBeGreaterThanOrEqual(3);

      const rec = makeCoastalPropRecord(entry, i);
      expect(rec.spec.id).toBe(entry.id);
      expect(rec.totalHeightMeters).toBe(entry.targetHeightMeters);
      expect(rec.blueprintHash).toBe(`coastal-prop-${entry.id}`);
    }
  });

  it("compiles all 6 prop ArchCode scripts through compileArchCodeTS with zero errors, zero warnings, and clean structural bounds", () => {
    const validKitSet = new Set<string>(CONSTITUENT_MODEL_NAMES);

    for (const entry of COASTAL_PROP_ENTRIES) {
      const res = compileArchCodeTS(entry.spec.archCode ?? "");
      expect(res.valid, `${entry.id}: ArchCode invalid -> ${res.errors.join("; ")}`).toBe(true);
      expect(res.errors, `${entry.id}: unexpected ArchCode errors`).toEqual([]);
      expect(res.warnings, `${entry.id}: unexpected ArchCode warnings`).toEqual([]);
      expect(res.capped, `${entry.id}: ArchCode hit safety cap`).toBe(false);

      expect(res.primitives.length, `${entry.id}: too few primitives`).toBeGreaterThan(25);
      expect(res.primitives.length).toBeLessThanOrEqual(ARCH_BUDGETS.MAX_PRIMITIVES);
      expect(res.trianglesEst).toBeLessThanOrEqual(ARCH_BUDGETS.MAX_TRIANGLES_EST);
      expect(res.opsUsed).toBeLessThanOrEqual(ARCH_BUDGETS.MAX_OPS);

      for (const model of entry.spec.constituentModels ?? []) {
        expect(validKitSet.has(model), `${entry.id}: unknown kit model ${model}`).toBe(true);
        expect(res.constituentModels, `${entry.id}: declared model ${model} not emitted`).toContain(model);
      }

      expect(res.bounds.width).toBeGreaterThanOrEqual(entry.footprintMeters[0] * 0.85);
      expect(res.bounds.width).toBeLessThanOrEqual(entry.footprintMeters[0] * 1.45);
      expect(res.bounds.depth).toBeGreaterThanOrEqual(entry.footprintMeters[1] * 0.85);
      expect(res.bounds.depth).toBeLessThanOrEqual(entry.footprintMeters[1] * 1.45);
      expect(res.bounds.height).toBeGreaterThanOrEqual(entry.targetHeightMeters * 0.88);
      expect(res.bounds.height).toBeLessThanOrEqual(entry.targetHeightMeters * 1.15);
    }
  });

  it("compiles all 6 props through compileBlueprintGeometry into grounded 5-channel PBR Three.js geometry and Studio preview groups", () => {
    for (const entry of COASTAL_PROP_ENTRIES) {
      const { archCodeResult, geometry } = compileCoastalProp(entry.id);
      expect(archCodeResult.valid).toBe(true);
      expect(archCodeResult.warnings).toEqual([]);
      expect(geometry.stats.source).toBe("archCode");
      expect(geometry.stats.capped).toBe(false);

      assertValidGeometry(geometry.solidGeometry, `${entry.id}:solid`, 180);
      expect(geometry.metallicGeometry, `${entry.id}: expected metallic geometry`).toBeDefined();
      assertValidGeometry(geometry.metallicGeometry!, `${entry.id}:metallic`, 48);
      expect(geometry.glazedGeometry, `${entry.id}: expected glazed lapis geometry`).toBeDefined();
      assertValidGeometry(geometry.glazedGeometry!, `${entry.id}:glazed`, 12);
      assertValidGeometry(geometry.emissiveGeometry, `${entry.id}:emissive`, 24);
      expect(geometry.glassGeometry, `${entry.id}: expected translucent glass/water geometry`).toBeDefined();
      assertValidGeometry(geometry.glassGeometry!, `${entry.id}:glass`, 12);

      const combined = new THREE.Box3();
      for (const geo of [
        geometry.solidGeometry,
        geometry.metallicGeometry,
        geometry.glazedGeometry,
        geometry.emissiveGeometry,
        geometry.glassGeometry,
      ]) {
        if (geo?.boundingBox && !geo.boundingBox.isEmpty()) {
          combined.union(geo.boundingBox);
        }
      }
      expect(combined.isEmpty()).toBe(false);
      expect(combined.min.y, `${entry.id}: geometry sank below ground y = 0`).toBeGreaterThanOrEqual(-0.05);
      expect(combined.min.y, `${entry.id}: geometry floating above ground y = 0`).toBeLessThanOrEqual(0.05);

      const expectedWorldH = entry.targetHeightMeters * ARCH_PRIMITIVE_SCALE;
      expect(geometry.bounds.height).toBeGreaterThanOrEqual(expectedWorldH * 0.85);
      expect(geometry.bounds.height).toBeLessThanOrEqual(expectedWorldH * 1.18);

      disposeCompiled(geometry);

      // Declarative sections fallback path must also compile cleanly
      const fallback = compileBlueprintGeometry({
        ...entry.spec,
        archCode: undefined,
        primitives: undefined,
      });
      expect(fallback.stats.source).toBe("sections");
      assertValidGeometry(fallback.solidGeometry, `${entry.id}:fallback:solid`, 120);
      assertValidGeometry(fallback.emissiveGeometry, `${entry.id}:fallback:emissive`, 12);
      expect(fallback.solidGeometry.boundingBox?.min.y).toBeGreaterThanOrEqual(-0.05);
      expect(fallback.solidGeometry.boundingBox?.min.y).toBeLessThanOrEqual(0.05);
      disposeCompiled(fallback);

      // Blueprint Studio textured PBR preview group (day & Dawn modes)
      for (const nightMode of [false, true]) {
        const preview = buildBlueprintPreviewGroup(entry.spec, nightMode);
        expect(preview.children.length).toBe(5);
        expect(preview.userData.bounds.height).toBeGreaterThan(6);
        preview.userData.disposeTextures?.();
        preview.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.geometry) mesh.geometry.dispose();
          const mat = mesh.material;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else if (mat) mat.dispose();
        });
      }
    }

    // Verify BlueprintSpec overload directly
    const bySpec = compileCoastalProp(getCoastalPropBlueprint("harbor-crane-tower"));
    expect(bySpec.archCodeResult.valid).toBe(true);
    expect(bySpec.archCodeResult.warnings).toEqual([]);
    expect(bySpec.geometry.stats.source).toBe("archCode");
    disposeCompiled(bySpec.geometry);
  }, 25000);

  it("verifies signature maritime and civic silhouettes across crane, silos, and amphitheater", () => {
    // 1. Harbor Crane Tower jib reaches forward past the quay wall over the berth (z > 12m, y > 30m)
    const craneIr = compileArchCodeTS(getCoastalPropBlueprint("harbor-crane-tower").archCode ?? "");
    const jibTubes = craneIr.primitives.filter((op) => op.kind === "tube_path");
    expect(jibTubes.length).toBeGreaterThanOrEqual(6);
    const maxJibZ = Math.max(
      ...jibTubes.flatMap((op) => (op.path ?? []).map((pt) => pt[2])),
    );
    const maxJibY = Math.max(
      ...jibTubes.flatMap((op) => (op.path ?? []).map((pt) => pt[1])),
    );
    expect(maxJibZ).toBeGreaterThan(12.0);
    expect(maxJibY).toBeGreaterThan(31.0);

    // 2. Timber Grain Silo Complex emits 6 clustered cylindrical silos (sandstone + cedar drums + cones)
    const siloIr = compileArchCodeTS(getCoastalPropBlueprint("timber-grain-silo-complex").archCode ?? "");
    const siloDrums = siloIr.primitives.filter(
      (op) => op.kind === "cylinder" && (op.rBot ?? 0) >= 3.8 && (op.h ?? 0) >= 9.0,
    );
    const siloCones = siloIr.primitives.filter((op) => op.kind === "cone" && (op.r ?? 0) >= 4.0);
    expect(siloDrums.length).toBe(12);
    expect(siloCones.length).toBe(6);

    // 3. Amphitheater Harbor Steps emits concentric semicircular seating wedges (8 tiers x 9 segments = 72)
    const amphiIr = compileArchCodeTS(getCoastalPropBlueprint("amphitheater-harbor-steps").archCode ?? "");
    const rotatedStepBoxes = amphiIr.primitives.filter(
      (op) => op.kind === "box" && op.rot && Math.abs(op.rot[1]) > 0.1 && Math.abs(op.pos[1] - 2.2) < 0.01,
    );
    expect(rotatedStepBoxes.length).toBe(72);
  });

  it("produces bit-for-bit deterministic ArchCode IR and Three.js geometry on repeated compilation", () => {
    for (const spec of COASTAL_PROP_BLUEPRINTS) {
      const irA = compileArchCodeTS(spec.archCode ?? "");
      const irB = compileArchCodeTS(spec.archCode ?? "");
      expect(irB).toEqual(irA);

      const geoA = compileBlueprintGeometry(spec);
      const geoB = compileBlueprintGeometry(spec);
      expect(geoB.bounds).toEqual(geoA.bounds);
      expect(geoB.stats).toEqual(geoA.stats);

      const pairs: Array<[THREE.BufferGeometry | undefined, THREE.BufferGeometry | undefined]> = [
        [geoA.solidGeometry, geoB.solidGeometry],
        [geoA.metallicGeometry, geoB.metallicGeometry],
        [geoA.glazedGeometry, geoB.glazedGeometry],
        [geoA.emissiveGeometry, geoB.emissiveGeometry],
        [geoA.glassGeometry, geoB.glassGeometry],
      ];

      for (const [a, b] of pairs) {
        expect(Boolean(a)).toBe(Boolean(b));
        if (!a || !b) continue;
        for (const attr of ["position", "normal", "color", "uv"] as const) {
          const arrA = a.getAttribute(attr).array as Float32Array;
          const arrB = b.getAttribute(attr).array as Float32Array;
          expect(arrB.length).toBe(arrA.length);
          expect(Array.from(arrB)).toEqual(Array.from(arrA));
        }
      }

      disposeCompiled(geoA);
      disposeCompiled(geoB);
    }
  }, 20000);

  it("enforces restrained Dawn coastal palettes and zero forbidden brand or theme copy", () => {
    for (const entry of COASTAL_PROP_ENTRIES) {
      for (const [k, hex] of Object.entries(entry.palette)) {
        expect(hex, `${entry.id}.palette.${k} invalid hex`).toMatch(/^#[0-9a-f]{6}$/i);
        expect(isRestrainedCoastalHex(hex), `${entry.id}.palette.${k} (${hex}) out of palette`).toBe(true);
      }
      for (const [k, hex] of Object.entries(entry.spec.customColors ?? {})) {
        expect(isRestrainedCoastalHex(hex), `${entry.id}.customColors.${k} (${hex}) out of palette`).toBe(true);
      }

      const ir = compileArchCodeTS(entry.spec.archCode ?? "");
      for (let i = 0; i < ir.primitives.length; i++) {
        const mat = ir.primitives[i]!.material;
        expect(
          isRestrainedCoastalHex(mat.color),
          `${entry.id}: primitive[${i}] color ${mat.color} out of palette`,
        ).toBe(true);
        if (mat.emissive) {
          expect(
            isRestrainedCoastalHex(mat.emissive),
            `${entry.id}: primitive[${i}] emissive ${mat.emissive} out of palette`,
          ).toBe(true);
        }
      }
    }

    const serialized = JSON.stringify({
      entries: COASTAL_PROP_ENTRIES,
      records: COASTAL_PROP_ENTRIES.map((e, i) => makeCoastalPropRecord(e, i)),
    });

    const forbiddenBrandRe = new RegExp("open" + "eridu", "i");
    const forbiddenThemeRe = new RegExp("du" + "sk", "i");
    const forbiddenCoralHexRe = /#e8846b/i;

    expect(serialized).not.toMatch(forbiddenBrandRe);
    expect(serialized).not.toMatch(forbiddenThemeRe);
    expect(serialized).not.toMatch(forbiddenCoralHexRe);
    expect(serialized).not.toMatch(/\u2014|\u2013/);
  });
});
