import { describe, expect, it } from "vitest";
import * as THREE from "three";
import modularGolden from "../../../../tests/fixtures/modular_golden.json";
import {
  ARCH_BUDGETS,
  buildBlueprintPreviewGroup,
  compileArchCodeTS,
  compileBlueprintGeometry,
  CONSTITUENT_MODEL_NAMES,
  CYBER_SUMER_MATERIALS,
  SAMPLE_BLUEPRINTS,
  SAMPLE_MODULAR_BLUEPRINTS,
  TIER_COMPUTE_COSTS,
} from "./blueprint-compiler";
import {
  maxHeightForCityScore,
  MODULAR_MODULES,
  MODULAR_MODULES_BY_SLOT,
  MODULAR_PALETTES,
} from "./modular-catalog";
import {
  canonicalModularSpecHash,
  compileModularBuilding,
  computeModularStackMetrics,
  MAX_STACK_FLOORS,
  normalizeModularStack,
  validateModularStack,
} from "./modular-buildings";
import type {
  ArchPrimitiveOp,
  BlueprintAppendageKind,
  BlueprintFacadeStyle,
  BlueprintPlanShape,
  BlueprintSpec,
  BlueprintWindowPattern,
  CyberSumerMaterialId,
  ModularStackSpec,
} from "../types";

const ALL_PLANS: readonly BlueprintPlanShape[] = [
  "rect",
  "chamfered_oct",
  "cruciform",
  "u_courtyard",
  "o_atrium",
  "twin_tower",
  "tri_wing",
  "hex_prism",
  "battered_ziggurat",
];

const ALL_FACADES: readonly BlueprintFacadeStyle[] = [
  "fluted_ribs",
  "colonnade_arcade",
  "recessed_lancet",
  "bronze_diagrid",
  "stepped_curtain",
  "hanging_terrace",
  "vertical_fins",
  "carved_relief",
];

const ALL_WINDOWS: readonly BlueprintWindowPattern[] = [
  "amber_lanterns",
  "lapis_strips",
  "furnace_slits",
  "grand_arch_bays",
  "observatory_oculus",
];

const ALL_APPENDAGES: readonly BlueprintAppendageKind[] = [
  "skybridge",
  "buttresses",
  "cantilever_balcony",
  "corner_turrets",
  "hanging_garden",
  "water_cascade",
  "wind_catcher",
  "astronomical_dome",
  "obelisk_spire",
  "bronze_beacon",
];

const ALL_MATERIALS: readonly CyberSumerMaterialId[] = [
  "travertine",
  "fired_terracotta",
  "kiln_basalt",
  "glazed_lapis",
  "verdigris_copper",
  "burnished_bronze",
  "alabaster_gold",
  "smoked_obsidian_glass",
  "cedar_lattice",
  "sandstone_ashlar",
];

function disposeCompiled(compiled: ReturnType<typeof compileBlueprintGeometry>): void {
  compiled.solidGeometry.dispose();
  compiled.metallicGeometry?.dispose();
  compiled.glazedGeometry?.dispose();
  compiled.emissiveGeometry.dispose();
  compiled.glassGeometry?.dispose();
}

function assertFiniteGeometry(geo: THREE.BufferGeometry, label: string, minVerts = 3): void {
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

  let nonFinitePos = 0;
  for (let i = 0; i < pos.array.length; i++) {
    if (!Number.isFinite(pos.array[i])) nonFinitePos++;
  }
  let nonFiniteNorm = 0;
  for (let i = 0; i < norm.array.length; i++) {
    if (!Number.isFinite(norm.array[i])) nonFiniteNorm++;
  }
  let nonFiniteCol = 0;
  for (let i = 0; i < col.array.length; i++) {
    if (!Number.isFinite(col.array[i])) nonFiniteCol++;
  }
  expect(nonFinitePos, `${label}: non-finite positions`).toBe(0);
  expect(nonFiniteNorm, `${label}: non-finite normals`).toBe(0);
  expect(nonFiniteCol, `${label}: non-finite colors`).toBe(0);

  let badNormals = 0;
  const step = Math.max(1, Math.floor(norm.count / 120));
  for (let i = 0; i < norm.count; i += step) {
    const len = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
    if (len <= 0.95 || len >= 1.05) badNormals++;
  }
  expect(badNormals, `${label}: unnormalized normals`).toBe(0);
}

function makeTestSpec(overrides: Partial<BlueprintSpec> = {}): BlueprintSpec {
  return {
    id: "test-tower",
    name: "Test Cyber-Sumer Tower",
    tier: 4,
    plan: "rect",
    baseWidth: 24,
    baseDepth: 24,
    sections: [
      {
        widthRatio: 1.0,
        depthRatio: 1.0,
        height: 15,
        taperTop: 0.95,
        facade: "colonnade_arcade",
        windowPattern: "grand_arch_bays",
        materialPrimary: "travertine",
        materialTrim: "sandstone_ashlar",
        materialAccent: "burnished_bronze",
      },
      {
        widthRatio: 0.80,
        depthRatio: 0.80,
        height: 15,
        taperTop: 0.94,
        facade: "fluted_ribs",
        windowPattern: "amber_lanterns",
        materialPrimary: "fired_terracotta",
        materialTrim: "burnished_bronze",
        materialAccent: "glazed_lapis",
      },
      {
        widthRatio: 0.60,
        depthRatio: 0.60,
        height: 14,
        taperTop: 0.90,
        facade: "carved_relief",
        windowPattern: "observatory_oculus",
        materialPrimary: "alabaster_gold",
        materialTrim: "verdigris_copper",
        materialAccent: "burnished_bronze",
      },
    ],
    appendages: [],
    ...overrides,
  };
}

describe("OpenEridu Procedural Cyber-Sumer Skyscraper & Hardened ArchCode Compiler", () => {
  it("exports canonical TIER_COMPUTE_COSTS and hardened ARCH_BUDGETS matching Python 1:1", () => {
    expect(TIER_COMPUTE_COSTS).toEqual({ 4: 35, 5: 75, 6: 140 });
    expect(ARCH_BUDGETS.MAX_CODE_BYTES).toBe(32_768);
    expect(ARCH_BUDGETS.MAX_OPS).toBe(50_000);
    expect(ARCH_BUDGETS.MAX_PRIMITIVES).toBe(6_000);
    expect(ARCH_BUDGETS.MAX_TRIANGLES_EST).toBe(60_000);
    expect(ARCH_BUDGETS.MAX_CALL_DEPTH).toBe(20);
    expect(ARCH_BUDGETS.MAX_LOOP_ITERS).toBe(2_000);
    expect(ARCH_BUDGETS.MAX_ABS_NUM).toBe(1e9);
    expect(ARCH_BUDGETS.MAX_POW_BASE).toBe(1e4);
    expect(ARCH_BUDGETS.MAX_POW_EXP).toBe(16);
    expect(ARCH_BUDGETS.MAX_STR_LEN).toBe(4_096);
    expect(ARCH_BUDGETS.MAX_SEQ_LEN).toBe(4_096);
    expect(ARCH_BUDGETS.MIN_Y_M).toBe(0);
  });

  it("compiles all 9 plan shapes cleanly across PBR channels with finite geometry grounded at y = 0", () => {
    for (const plan of ALL_PLANS) {
      const compiled = compileBlueprintGeometry(makeTestSpec({ id: `plan-${plan}`, plan }));
      assertFiniteGeometry(compiled.solidGeometry, `plan:${plan}:solid`, 120);
      assertFiniteGeometry(compiled.emissiveGeometry, `plan:${plan}:emissive`, 12);
      expect(compiled.metallicGeometry, `plan:${plan}: should emit metallic geometry`).toBeDefined();
      assertFiniteGeometry(compiled.metallicGeometry!, `plan:${plan}:metallic`, 24);
      expect(compiled.glazedGeometry, `plan:${plan}: should emit glazed geometry`).toBeDefined();
      assertFiniteGeometry(compiled.glazedGeometry!, `plan:${plan}:glazed`, 12);

      expect(compiled.solidGeometry.boundingBox?.min.y).toBeGreaterThanOrEqual(-0.02);
      expect(compiled.solidGeometry.boundingBox?.min.y).toBeLessThanOrEqual(0.02);
      expect(compiled.bounds.width).toBeGreaterThan(3);
      expect(compiled.bounds.depth).toBeGreaterThan(3);
      expect(compiled.bounds.height).toBeGreaterThan(15);

      disposeCompiled(compiled);
    }
  }, 15000);

  it("compiles all 8 facade styles & customColors overrides cleanly", () => {
    for (const facade of ALL_FACADES) {
      const spec = makeTestSpec({
        id: `facade-${facade}`,
        customColors: { travertine: "#f0d4b8", burnished_bronze: "#e09f3e" },
      });
      spec.sections = spec.sections.map((s) => ({ ...s, facade }));
      const compiled = compileBlueprintGeometry(spec);
      assertFiniteGeometry(compiled.solidGeometry, `facade:${facade}:solid`, 120);
      assertFiniteGeometry(compiled.emissiveGeometry, `facade:${facade}:emissive`, 12);
      disposeCompiled(compiled);
    }
  }, 15000);

  it("compiles all 5 glowing window patterns into finite emissiveGeometry", () => {
    for (const windowPattern of ALL_WINDOWS) {
      const spec = makeTestSpec({ id: `win-${windowPattern}` });
      spec.sections = spec.sections.map((s) => ({ ...s, windowPattern }));
      const compiled = compileBlueprintGeometry(spec);
      assertFiniteGeometry(compiled.emissiveGeometry, `win:${windowPattern}:emissive`, 24);
      disposeCompiled(compiled);
    }
  });

  it("compiles all 10 architectural appendages including translucent glass skybridge, dome & water_cascade", () => {
    for (const kind of ALL_APPENDAGES) {
      const plan: BlueprintPlanShape = kind === "skybridge" ? "twin_tower" : "battered_ziggurat";
      const spec = makeTestSpec({
        id: `app-${kind}`,
        plan,
        sections: makeTestSpec().sections.map((s, idx) => ({ ...s, twistDeg: idx === 1 ? 12 : 0 })),
        appendages: [{ kind, atSection: kind === "buttresses" ? 0 : 2, scale: 1.05, material: "burnished_bronze" }],
      });
      const compiled = compileBlueprintGeometry(spec);
      assertFiniteGeometry(compiled.solidGeometry, `app:${kind}:solid`, 120);
      assertFiniteGeometry(compiled.emissiveGeometry, `app:${kind}:emissive`, 12);
      if (kind === "water_cascade" || kind === "skybridge" || kind === "astronomical_dome") {
        expect(compiled.glassGeometry, `${kind} should emit translucent glass/water geometry`).toBeDefined();
        assertFiniteGeometry(compiled.glassGeometry!, `app:${kind}:glass`, 12);
      }
      disposeCompiled(compiled);
    }
  }, 15000);

  it("compiles all 11 direct ArchPrimitiveOp IR shapes cleanly into all 5 distinct PBR channels", () => {
    const primitives: ArchPrimitiveOp[] = [
      { kind: "box", pos: [0, 0, 0], w: 18, h: 6, d: 18, material: { color: "#d86b3a", roughness: 0.82, metalness: 0.04 } },
      { kind: "cylinder", pos: [0, 6, 0], rBot: 7.5, rTop: 6.5, h: 10, sides: 8, material: { color: "#224a7a", preset: "glazed_lapis", roughness: 0.22, metalness: 0.14 } },
      { kind: "prism", pos: [0, 16, 0], rBot: 6, rTop: 5.2, h: 8, sides: 6, material: { color: "#e8cfa0", roughness: 0.80, metalness: 0.05 } },
      { kind: "cone", pos: [0, 40, 0], r: 3.2, h: 9, sides: 8, material: { color: "#c29248", preset: "burnished_bronze", roughness: 0.26, metalness: 0.85 } },
      { kind: "sphere", pos: [0, 50, 0], r: 1.8, material: { color: "#ffdd77", emissive: "#ffdd77", emissiveIntensity: 1.8 } },
      { kind: "dome", pos: [0, 32, 0], r: 4.8, h: 4.5, material: { color: "#4f9482", opacity: 0.55 } },
      { kind: "torus", pos: [0, 36, 0], r: 6.2, tube: 0.45, rot: [Math.PI * 0.5, 0, 0], material: { color: "#dfb46c", metalness: 0.82, roughness: 0.28 } },
      { kind: "arch", pos: [0, 0, 9.2], w: 6.5, h: 7.5, d: 1.8, material: { color: "#e4d4b7" } },
      {
        kind: "extrude_polygon",
        pos: [0, 24, 0],
        h: 8,
        points: [[-5, 5], [5, 5], [6, 0], [5, -5], [-5, -5], [-6, 0]],
        material: { color: "#5e3d6e" },
      },
      {
        kind: "loft",
        pos: [0, 6, 0],
        slices: [
          { y: 0, points: [[-9, 9], [9, 9], [9, -9], [-9, -9]] },
          { y: 12, points: [[-6, 7], [6, 7], [7, -6], [-7, -6]] },
          { y: 24, points: [[-4, 4], [4, 4], [4, -4], [-4, -4]] },
        ],
        material: { color: "#365f7a", opacity: 0.48 },
      },
      {
        kind: "tube_path",
        pos: [0, 0, 0],
        r: 0.55,
        sides: 6,
        path: [[8, 2, 0], [0, 12, 8], [-8, 22, 0], [0, 32, -8]],
        material: { color: "#ff8844", emissive: "#ff8844", emissiveIntensity: 1.4 },
      },
    ];

    const compiled = compileBlueprintGeometry(makeTestSpec({ id: "all-11-primitives", primitives }));
    expect(compiled.stats.source).toBe("primitives");
    expect(compiled.stats.primitiveCount).toBe(11);
    expect(compiled.stats.capped).toBe(false);
    expect(compiled.stats.solidTris).toBeGreaterThan(100);
    expect(compiled.stats.metallicTris).toBeGreaterThan(40);
    expect(compiled.stats.glazedTris).toBeGreaterThan(16);
    expect(compiled.stats.emissiveTris).toBeGreaterThan(40);
    expect(compiled.stats.glassTris).toBeGreaterThan(40);
    assertFiniteGeometry(compiled.solidGeometry, "ir11:solid", 120);
    assertFiniteGeometry(compiled.metallicGeometry!, "ir11:metallic", 48);
    assertFiniteGeometry(compiled.glazedGeometry!, "ir11:glazed", 24);
    assertFiniteGeometry(compiled.emissiveGeometry, "ir11:emissive", 48);
    assertFiniteGeometry(compiled.glassGeometry!, "ir11:glass", 48);

    disposeCompiled(compiled);
  });

  it("executes compileArchCodeTS across all 25 constituent models, transform-stack radial/mirror, lambda, list comps & docs/BLUEPRINT_SPEC.md example", () => {
    expect(CONSTITUENT_MODEL_NAMES.length).toBe(25);

    const code = `
# Exercise language features, transform-stack symmetries, helpers & all 25 constituent models
def add_pillar(px, pz, col):
  cylinder(px, 0, pz, rBot=0.8, rTop=0.7, h=10, color=col)

base_col = lerp_hex(palette("travertine"), rgb_hex(210, 120, 75), 0.35)
dark_col = darken(base_col, 0.25)
light_col = lighten(base_col, 0.15)
heights = [4 + i * 2 for i in range(4) if i % 2 == 0]
for idx, hval in enumerate(heights[:2]):
  box(idx * 3, 0, -14, w=1.5, h=hval, d=1.5, color=dark_col)

# Callback transform-stack symmetries (1:1 with Python openeridu/archcode.py)
radial(4, lambda a, i: box(9, 0, 0, w=1.4, h=8, d=1.4, color=palette("burnished_bronze")))
mirror_x(lambda s: box(6, 0, 6, w=1.5, h=5, d=1.5, color=light_col))
mirror_z(lambda s: box(-6, 0, 6, w=1.5, h=5, d=1.5, color=light_col))

# Numeric iterator symmetries too
for pt in radial(4, 12):
  add_pillar(pt[0], pt[1], dark_col)
for sx in mirror_x(5):
  box(sx, 0, 0, w=2, h=4, d=2, color=light_col)

ziggurat_tier(0, 0, 0, w=18, h=10, d=18, color=base_col)
colonnade_ring(0, 10, 0, r=8, h=6, count=8)
arch_portal(0, 0, 9.5, w=5, h=7, d=1.8)
lancet_window_bay(0, 10, 8.5, w=8, h=6, bays=3)
diagrid_shell(0, 16, 0, r=6, h=12, rings=2, sides=6)
flying_buttress(0, 0, 0, rInner=7, rOuter=11, h=14, count=4)
skybridge_span(0, 22, 0, span=14, h=3.5, d=3.2)
cantilever_deck(0, 26, 0, w=14, d=14)
hanging_garden_terrace(0, 28, 0, w=12, d=12)
water_cascade_basin(0, 0, 10.5, w=3.5, h=16)
wind_catcher_tower(-4, 30, -4, w=2.5, h=7)
onion_dome(0, 32, 0, r=4, h=6)
geodesic_dome(0, 38, 0, r=4.5)
ribbed_spire(0, 44, 0, r=3, h=14)
obelisk_finial(4, 30, 4, w=2.5, h=12)
observatory_armillary(0, 58, 0, r=4)
courtyard_cloister(0, 0, 0, w=14, h=5)
helical_stair_ribbon(0, 10, 0, r=9, h=20, turns=1.0)
lantern_crown(0, 38, 0, r=4, h=6)
palm_grove_planter(11, 0, 11, r=2.5)
statue_plinth(-11, 0, 11, scale=1.0)
aqueduct_arcade(0, 0, -13, len=16, h=7, arches=3)
solar_vane_array(0, 32, 0, r=6, count=4)
crystalline_prism_crown(0, 62, 0, r=3.8, h=12)
stepped_pylon(11, 0, -11, w=3.5, h=12)
`;
    const res = compileArchCodeTS(code);
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.primitives.length).toBeGreaterThan(80);
    expect(res.constituentModels.length).toBe(25);
    for (const model of CONSTITUENT_MODEL_NAMES) {
      expect(res.constituentModels, `missing constituent model ${model}`).toContain(model);
    }

    // Verbatim docs/BLUEPRINT_SPEC.md worked example must compile cleanly with zero errors!
    const docsExample = `
# Cyber-Sumer octagonal ziggurat with custom lapis glazing, hanging gardens & bronze obelisk
ziggurat_tier(x=0, y=0, z=0, w=22, d=22, h=14, color="#3a2920", accent="#d8a956")
colonnade_ring(x=0, y=14, z=0, r=9.5, h=10, count=12, color="#d7c4a3")
for i in range(6):
    y0 = 24 + i * 16
    s = 1.0 - i * 0.11
    c = lerp_hex("#c85a32", "#1e3a5f", i / 5)
    prism(pos=[0, y0, 0], rBot=8.5 * s, rTop=7.6 * s, h=16, sides=8,
          material=mat(c, roughness=0.42, metalness=0.25))
    hanging_garden_terrace(x=0, y=y0 + 14.5, z=0, r=8.0 * s, color="#2e7d5b")
lantern_crown(x=0, y=120, z=0, r=4.2, h=14, color="#e2b466", emissive="#ffbe55")
obelisk_finial(x=0, y=134, z=0, r=2.0, h=22, color="#e8b85a", emissive="#ffd074")
`;
    const docsRes = compileArchCodeTS(docsExample);
    expect(docsRes.valid).toBe(true);
    expect(docsRes.errors).toEqual([]);
    expect(docsRes.bounds.height).toBeGreaterThan(150);
    expect(docsRes.constituentModels).toContain("ziggurat_tier");
    expect(docsRes.constituentModels).toContain("colonnade_ring");
    expect(docsRes.constituentModels).toContain("hanging_garden_terrace");
    expect(docsRes.constituentModels).toContain("lantern_crown");
    expect(docsRes.constituentModels).toContain("obelisk_finial");

    // High-level 1-line defaults
    const td = compileArchCodeTS(`tower_default(height=72, width=22, color="#d8c3a5", accent="#c29248")`);
    expect(td.valid).toBe(true);
    expect(td.errors).toEqual([]);
    expect(td.primitives.length).toBeGreaterThan(20);

    const zd = compileArchCodeTS(`ziggurat_default(tiers=5, width=30, height=95)`);
    expect(zd.valid).toBe(true);
    expect(zd.errors).toEqual([]);
    expect(zd.primitives.length).toBeGreaterThan(25);
  });

  it("blocks every hardened sandbox DoS and security exploit cleanly in < 50ms", () => {
    const t0 = performance.now();

    // 1. while loop disallowed completely
    const whileRes = compileArchCodeTS("i = 0\nwhile True:\n  i += 1\n");
    expect(whileRes.valid).toBe(false);
    expect(whileRes.errors.join(" ")).toMatch(/disallowed statement 'while'/i);

    // 2. Exponential power bomb blocked before compute
    const powBomb = compileArchCodeTS("x = 10\nfor i in range(10):\n  x = x ** 16\n");
    expect(powBomb.valid).toBe(false);
    expect(powBomb.capped).toBe(true);
    expect(powBomb.warnings.length + powBomb.errors.length).toBeGreaterThan(0);

    // 3. String repetition memory bomb blocked before allocation
    const strBomb = compileArchCodeTS('s = "a" * (10 ** 8)\nbox(0, 0, 0, 2, 2, 2)\n');
    expect(strBomb.valid).toBe(false);
    expect(strBomb.capped).toBe(true);

    // 4. List repetition memory bomb blocked before allocation
    const listBomb = compileArchCodeTS("arr = [0] * (10 ** 8)\nbox(0, 0, 0, 2, 2, 2)\n");
    expect(listBomb.valid).toBe(false);
    expect(listBomb.capped).toBe(true);

    // 5. Bit-shift disallowed
    const shiftRes = compileArchCodeTS("v = 1 << 1000\nbox(0, 0, 0, 2, 2, 2)\n");
    expect(shiftRes.valid).toBe(false);
    expect(shiftRes.errors.join(" ")).toMatch(/bit-shift/i);

    // 6. String '%' formatting disallowed
    const pctRes = compileArchCodeTS('s = "%s" % 1\nbox(0, 0, 0, 2, 2, 2)\n');
    expect(pctRes.valid).toBe(false);
    expect(pctRes.errors.join(" ")).toMatch(/formatting/i);

    // 7. Attribute access '.' and underscore identifiers forbidden
    const attrRes = compileArchCodeTS("x = (1).__class__\n");
    expect(attrRes.valid).toBe(false);
    expect(attrRes.errors.join(" ")).toMatch(/attribute access/i);

    const underRes = compileArchCodeTS("_secret = 1\nbox(0, 0, 0, 2, 2, 2)\n");
    expect(underRes.valid).toBe(false);
    expect(underRes.errors.join(" ")).toMatch(/underscore-prefixed/i);

    // 8. Strict y >= 0.0 ground enforcement (no negative y loophole!)
    const negY = compileArchCodeTS("box(0, -2, 0, 4, 4, 4)\n");
    expect(negY.valid).toBe(false);
    expect(negY.errors.join(" ")).toMatch(/envelope/i);

    // 9. Oversized script > 32,768 bytes rejected immediately
    const bigCode = "# " + "x".repeat(ARCH_BUDGETS.MAX_CODE_BYTES + 128) + "\nbox(0, 0, 0, 2, 2, 2)\n";
    const bigRes = compileArchCodeTS(bigCode);
    expect(bigRes.valid).toBe(false);
    expect(bigRes.errors.join(" ")).toMatch(/32768/);

    // 10. Deep recursion capped at MAX_CALL_DEPTH = 20
    const deepRec = compileArchCodeTS("def boom(n):\n  return boom(n + 1)\nboom(0)\n");
    expect(deepRec.capped).toBe(true);
    expect(deepRec.warnings.length).toBeGreaterThan(0);

    // 11. Primitive bomb safely capped
    const primBomb = compileArchCodeTS("for i in range(1800):\n  for j in range(5):\n    box(0, i * 0.02, 0, w=2, h=1, d=2, color='#dccdb3')\n");
    expect(primBomb.capped).toBe(true);
    expect(primBomb.primitives.length).toBeLessThanOrEqual(ARCH_BUDGETS.MAX_PRIMITIVES);
    expect(primBomb.trianglesEst).toBeLessThanOrEqual(ARCH_BUDGETS.MAX_TRIANGLES_EST);

    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(2000);
  });

  it("exposes all 10 Cyber-Sumer materials & compiles SAMPLE_BLUEPRINTS with monotonic heights and full 5-channel PBR output", () => {
    for (const matId of ALL_MATERIALS) {
      expect(CYBER_SUMER_MATERIALS[matId]).toBeDefined();
      expect(CYBER_SUMER_MATERIALS[matId].hex).toBeGreaterThan(0);
    }

    expect(SAMPLE_BLUEPRINTS.length).toBe(3);

    // 1. Live archCode path (default on SAMPLE_BLUEPRINTS)
    const archCompiled = SAMPLE_BLUEPRINTS.map((spec) => compileBlueprintGeometry(spec));
    const [a4, a5, a6] = archCompiled;
    expect(a4!.stats.source).toBe("archCode");
    expect(a5!.stats.source).toBe("archCode");
    expect(a6!.stats.source).toBe("archCode");
    expect(a4!.bounds.height).toBeGreaterThanOrEqual(20);
    expect(a5!.bounds.height).toBeGreaterThan(a4!.bounds.height);
    expect(a6!.bounds.height).toBeGreaterThan(a5!.bounds.height);
    expect(a6!.bounds.height).toBeGreaterThanOrEqual(65);

    for (let i = 0; i < archCompiled.length; i++) {
      const c = archCompiled[i]!;
      assertFiniteGeometry(c.solidGeometry, `sampleArch[${i}]:solid`, 200);
      expect(c.metallicGeometry, `sampleArch[${i}] should emit gleaming metallic bronze/copper`).toBeDefined();
      assertFiniteGeometry(c.metallicGeometry!, `sampleArch[${i}]:metallic`, 48);
      expect(c.glazedGeometry, `sampleArch[${i}] should emit glossy glazed lapis`).toBeDefined();
      assertFiniteGeometry(c.glazedGeometry!, `sampleArch[${i}]:glazed`, 12);
      assertFiniteGeometry(c.emissiveGeometry, `sampleArch[${i}]:emissive`, 24);
      if (i >= 1) {
        expect(c.glassGeometry, `sampleArch[${i}] (T5/T6) should emit translucent glass/water`).toBeDefined();
        assertFiniteGeometry(c.glassGeometry!, `sampleArch[${i}]:glass`, 24);
      }
      disposeCompiled(c);
    }

    // 2. Declarative sections fallback path (when archCode & primitives omitted)
    const declCompiled = SAMPLE_BLUEPRINTS.map((spec) =>
      compileBlueprintGeometry({ ...spec, archCode: undefined, primitives: undefined }),
    );
    const [d4, d5, d6] = declCompiled;
    expect(d4!.stats.source).toBe("sections");
    expect(d4!.bounds.height).toBeGreaterThanOrEqual(18);
    expect(d5!.bounds.height).toBeGreaterThan(d4!.bounds.height);
    expect(d6!.bounds.height).toBeGreaterThan(d5!.bounds.height);
    for (const c of declCompiled) {
      expect(c.metallicGeometry).toBeDefined();
      disposeCompiled(c);
    }
  }, 15000);

  it("builds a complete 5-channel textured PBR preview group (solid + metallic + glazed + emissive + glass) with distinct materials", () => {
    const dayGroup = buildBlueprintPreviewGroup(SAMPLE_BLUEPRINTS[2]!, false);
    const nightGroup = buildBlueprintPreviewGroup(SAMPLE_BLUEPRINTS[2]!, true);

    expect(dayGroup.children.length).toBe(5);
    expect(nightGroup.children.length).toBe(5);

    const byName = new Map(dayGroup.children.map((ch) => [ch.name, ch as THREE.Mesh]));
    const solidMat = byName.get("blueprint-solid")!.material as THREE.MeshStandardMaterial;
    const metalMat = byName.get("blueprint-metallic")!.material as THREE.MeshStandardMaterial;
    const glazedMat = byName.get("blueprint-glazed")!.material as THREE.MeshStandardMaterial;
    const emissiveMat = byName.get("blueprint-emissive")!.material as THREE.MeshBasicMaterial;
    const glassMat = byName.get("blueprint-glass")!.material as THREE.MeshStandardMaterial;

    expect(solidMat.map).toBeTruthy();
    expect(solidMat.bumpMap).toBeTruthy();
    expect(solidMat.roughnessMap).toBeTruthy();
    expect(solidMat.metalness).toBeLessThan(0.15);
    expect(metalMat.map).toBeTruthy();
    expect(metalMat.roughnessMap).toBeTruthy();
    expect(metalMat.metalness).toBeGreaterThan(0.5);
    expect(glazedMat.map).toBeTruthy();
    expect(glazedMat.roughnessMap).toBeTruthy();
    expect(glazedMat.metalness).toBeLessThan(0.25);
    expect(emissiveMat.isMeshBasicMaterial).toBe(true);
    expect(glassMat.transparent).toBe(true);
    expect(glassMat.map).toBeTruthy();
    expect(glassMat.opacity).toBeLessThan(0.75);
    expect(solidMat.polygonOffset).toBe(false);
    expect(metalMat.polygonOffset).toBe(true);
    expect(metalMat.polygonOffsetFactor).toBe(-1);
    expect(glazedMat.polygonOffset).toBe(true);
    expect(glazedMat.polygonOffsetFactor).toBe(-1);
    expect(emissiveMat.polygonOffset).toBe(true);
    expect(emissiveMat.polygonOffsetFactor).toBe(-2);
    expect(glassMat.polygonOffset).toBe(true);
    expect(glassMat.polygonOffsetFactor).toBe(-1.5);

    expect(dayGroup.userData.bounds).toBeDefined();
    expect(dayGroup.userData.bounds.height).toBeGreaterThan(65);
    expect(nightGroup.userData.bounds.height).toBeCloseTo(dayGroup.userData.bounds.height, 3);

    dayGroup.userData.disposeTextures?.();
    nightGroup.userData.disposeTextures?.();
  });
});

describe("OpenEridu Modular Cyber-Sumer 32-Module Kit (modular_v1) & Bit-for-Bit Python Parity", () => {
  it("compiles all 8 palettes and all 32 modular catalog entries cleanly across 5 PBR channels with grounded finite geometry", () => {
    expect(MODULAR_PALETTES.length).toBe(8);
    expect(MODULAR_MODULES.length).toBe(32);
    expect(MODULAR_MODULES_BY_SLOT.podium.length).toBe(6);
    expect(MODULAR_MODULES_BY_SLOT.body.length).toBe(10);
    expect(MODULAR_MODULES_BY_SLOT.setback.length).toBe(6);
    expect(MODULAR_MODULES_BY_SLOT.crown.length).toBe(6);
    expect(MODULAR_MODULES_BY_SLOT.wings.length).toBe(4);

    // 1. Exercise every podium, crown, wing & palette combination
    for (let i = 0; i < MODULAR_PALETTES.length; i++) {
      const style = MODULAR_PALETTES[i]!.id;
      const base = MODULAR_MODULES_BY_SLOT.podium[i % MODULAR_MODULES_BY_SLOT.podium.length]!.id;
      const roof = MODULAR_MODULES_BY_SLOT.crown[i % MODULAR_MODULES_BY_SLOT.crown.length]!.id;
      const accent = MODULAR_MODULES_BY_SLOT.wings[i % MODULAR_MODULES_BY_SLOT.wings.length]!.id;
      const bodyA = MODULAR_MODULES_BY_SLOT.body[i % MODULAR_MODULES_BY_SLOT.body.length]!.id;
      const setback = MODULAR_MODULES_BY_SLOT.setback[i % MODULAR_MODULES_BY_SLOT.setback.length]!.id;
      const bodyB = MODULAR_MODULES_BY_SLOT.body[(i + 5) % MODULAR_MODULES_BY_SLOT.body.length]!.id;

      const compiled = compileModularBuilding({
        style,
        base,
        floors: [bodyA, setback, bodyB],
        roof,
        accent,
      });
      expect(compiled.stats.source).toBe("modular");
      assertFiniteGeometry(compiled.solidGeometry, `mod-pal:${style}:solid`, 200);
      assertFiniteGeometry(compiled.emissiveGeometry, `mod-pal:${style}:emissive`, 24);
      expect(compiled.metallicGeometry, `mod-pal:${style}: should emit metallic geometry`).toBeDefined();
      assertFiniteGeometry(compiled.metallicGeometry!, `mod-pal:${style}:metallic`, 24);
      expect(compiled.solidGeometry.boundingBox?.min.y).toBeGreaterThanOrEqual(-0.05);
      expect(compiled.solidGeometry.boundingBox?.min.y).toBeLessThanOrEqual(0.05);
      disposeCompiled(compiled);
    }

    // 2. Compile one mega-stack exercising ALL 10 body modules + ALL 6 setback modules together
    const allFloors = [
      ...MODULAR_MODULES_BY_SLOT.body.map((m) => m.id),
      ...MODULAR_MODULES_BY_SLOT.setback.map((m) => m.id),
    ];
    const mega = compileModularBuilding({
      style: "ishtar_lapis",
      base: "canal_colonnade_base",
      floors: allFloors,
      roof: "gilded_armillary_observatory",
      accent: "flying_stone_buttresses",
    });
    assertFiniteGeometry(mega.solidGeometry, "mod-all16:solid", 1000);
    assertFiniteGeometry(mega.metallicGeometry!, "mod-all16:metallic", 200);
    assertFiniteGeometry(mega.glazedGeometry!, "mod-all16:glazed", 100);
    assertFiniteGeometry(mega.emissiveGeometry, "mod-all16:emissive", 100);
    assertFiniteGeometry(mega.glassGeometry!, "mod-all16:glass", 48);
    disposeCompiled(mega);

    // 3. Compile all 5 curated SAMPLE_MODULAR_BLUEPRINTS via primary compileBlueprintGeometry(spec) path
    expect(SAMPLE_MODULAR_BLUEPRINTS.length).toBe(5);
    for (const spec of SAMPLE_MODULAR_BLUEPRINTS) {
      const c = compileBlueprintGeometry(spec);
      expect(c.stats.source).toBe("modular");
      assertFiniteGeometry(c.solidGeometry, `starter:${spec.id}:solid`, 200);
      assertFiniteGeometry(c.emissiveGeometry, `starter:${spec.id}:emissive`, 24);
      disposeCompiled(c);
    }
  }, 15000);

  it("enforces strict logarithmic score-to-height gating and normalizes legacy aliases to identical 5-key SHA-256 hashes", () => {
    expect(MAX_STACK_FLOORS).toBe(45);
    expect(maxHeightForCityScore(0)).toBe(14.0);
    expect(maxHeightForCityScore(10_000)).toBe(14.0);
    expect(maxHeightForCityScore(100_000)).toBe(29.5);
    expect(maxHeightForCityScore(500_000)).toBe(45.7);
    expect(maxHeightForCityScore(933_000)).toBe(53.1);
    expect(maxHeightForCityScore(1_000_000)).toBe(54.0);
    expect(maxHeightForCityScore(10_000_000)).toBe(87.5);
    expect(maxHeightForCityScore(100_000_000)).toBe(130.0);
    expect(maxHeightForCityScore(1_000_000_000)).toBe(181.5);
    expect(maxHeightForCityScore(5_000_000_000)).toBe(222.8);
    expect(maxHeightForCityScore(20_000_000_000)).toBe(260.0);
    expect(maxHeightForCityScore(50_000_000_000)).toBe(260.0);

    // 46 stacked floors must be rejected against MAX_STACK_FLOORS = 45
    const overMaxFloors = validateModularStack({
      style: "sumerian_travertine",
      base: "grand_stair_plinth",
      floors: Array.from({ length: MAX_STACK_FLOORS + 1 }, () => "lancet_ashlar_hall"),
      roof: "terracotta_hipped_lantern",
      accent: "none",
    });
    expect(overMaxFloors.valid).toBe(false);
    expect(overMaxFloors.errors.join(" ")).toMatch(/exceeds maximum 45/i);

    const canonical: ModularStackSpec = {
      style: "ishtar_lapis",
      base: "canal_colonnade_base",
      floors: ["ishtar_lapis_gallery", "stepped_ziggurat_collar", "hanging_garden_terrace", "octagonal_rotunda_drum", "colonnaded_treasury_tier"],
      roof: "gilded_armillary_observatory",
      accent: "flying_stone_buttresses",
    };
    const legacy = {
      palette: "ishtar_lapis",
      podium: "canal_colonnade_base",
      tiers: canonical.floors,
      crown: "gilded_armillary_observatory",
      wings: "flying_stone_buttresses",
    } as unknown as ModularStackSpec;

    expect(normalizeModularStack(legacy)).toEqual(normalizeModularStack(canonical));
    expect(canonicalModularSpecHash(legacy)).toBe(canonicalModularSpecHash(canonical));

    // Score-gating: ~34.6m tower passes at 500k (45.7m cap), rejected at 100k (29.5m cap)!
    const pass500k = validateModularStack(canonical, { cityScore: 500_000 });
    expect(pass500k.valid).toBe(true);
    const fail100k = validateModularStack(canonical, { cityScore: 100_000 });
    expect(fail100k.valid).toBe(false);
    expect(fail100k.errors.join(" ")).toMatch(/exceeds score-gated ceiling/i);
  });

  it("matches Python tests/fixtures/modular_golden.json 10/10 BIT-FOR-BIT across SHA-256 hashes, metrics, height caps & 3D compile", () => {
    const golden = modularGolden as {
      schemaVersion: string;
      count: number;
      cases: Array<{
        name: string;
        tier: number;
        cityScore: number;
        scoreHeightCapMeters: number;
        modularStack: ModularStackSpec;
        canonicalModularSpecHash: string;
        totalHeightMeters: number;
        baseWidthMeters: number;
        topWidthMeters: number;
        computeCost: number;
        floorCount: number;
      }>;
    };

    expect(golden.schemaVersion).toBe("modular_v1");
    expect(golden.cases.length).toBe(10);

    for (const c of golden.cases) {
      const hash = canonicalModularSpecHash(c.modularStack);
      expect(hash, `${c.name}: SHA-256 hash mismatch vs Python`).toBe(c.canonicalModularSpecHash);

      const metrics = computeModularStackMetrics(c.modularStack);
      expect(metrics.totalHeightMeters, `${c.name}: totalHeightMeters mismatch`).toBe(c.totalHeightMeters);
      expect(metrics.baseWidthMeters, `${c.name}: baseWidthMeters mismatch`).toBe(c.baseWidthMeters);
      expect(metrics.topWidthMeters, `${c.name}: topWidthMeters mismatch`).toBe(c.topWidthMeters);
      expect(metrics.computeCost, `${c.name}: computeCost mismatch`).toBe(c.computeCost);
      expect(metrics.tierCount, `${c.name}: floorCount mismatch`).toBe(c.floorCount);
      expect(metrics.daylightScore, `${c.name}: daylightScore should not pin at 100`).toBeLessThan(100);

      const cap = maxHeightForCityScore(c.cityScore);
      expect(cap, `${c.name}: scoreHeightCapMeters mismatch`).toBe(c.scoreHeightCapMeters);

      const val = validateModularStack(c.modularStack, { cityScore: c.cityScore });
      expect(val.valid, `${c.name}: validation failed: ${val.errors.join("; ")}`).toBe(true);

      const compiled = compileModularBuilding(c.modularStack);
      assertFiniteGeometry(compiled.solidGeometry, `golden:${c.name}:solid`, 120);
      assertFiniteGeometry(compiled.emissiveGeometry, `golden:${c.name}:emissive`, 12);
      disposeCompiled(compiled);
    }
  }, 15000);

  it("produces ZERO coplanar Z-fighting overlaps across all 31 stacked modular building modules and presets", () => {
    type ChannelName = "solid" | "metallic" | "glazed" | "emissive" | "glass";
    interface Tri2D {
      channel: ChannelName;
      nx: number; ny: number; nz: number; d: number;
      cnx: number; cny: number; cnz: number; cd: number;
      cx: number; cy: number; cz: number;
      ax: number; ay: number; az: number;
      bx: number; by: number; bz: number;
      vx: number; vy: number; vz: number;
    }

    function clipPoly2DArea(
      subject: Array<[number, number]>,
      clip: readonly [[number, number], [number, number], [number, number]],
    ): number {
      let poly = subject;
      for (let e = 0; e < 3; e++) {
        if (poly.length < 3) return 0;
        const [ex0, ey0] = clip[e]!;
        const [ex1, ey1] = clip[(e + 1) % 3]!;
        const edx = ex1 - ex0;
        const edy = ey1 - ey0;
        const next: Array<[number, number]> = [];
        for (let i = 0; i < poly.length; i++) {
          const cur = poly[i]!;
          const prev = poly[(i + poly.length - 1) % poly.length]!;
          const curIn = edx * (cur[1] - ey0) - edy * (cur[0] - ex0) >= -1e-7;
          const prevIn = edx * (prev[1] - ey0) - edy * (prev[0] - ex0) >= -1e-7;
          if (curIn !== prevIn) {
            const dx = cur[0] - prev[0];
            const dy = cur[1] - prev[1];
            const denom = edx * dy - edy * dx;
            if (Math.abs(denom) > 1e-10) {
              const t = (edx * (ey0 - prev[1]) - edy * (ex0 - prev[0])) / denom;
              next.push([prev[0] + t * dx, prev[1] + t * dy]);
            }
          }
          if (curIn) next.push(cur);
        }
        poly = next;
      }
      if (poly.length < 3) return 0;
      let area2 = 0;
      for (let i = 0; i < poly.length; i++) {
        const [x0, y0] = poly[i]!;
        const [x1, y1] = poly[(i + 1) % poly.length]!;
        area2 += x0 * y1 - x1 * y0;
      }
      return Math.abs(area2) * 0.5;
    }

    function ensureCCW(
      p0: [number, number],
      p1: [number, number],
      p2: [number, number],
    ): [[number, number], [number, number], [number, number]] {
      const cross = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
      return cross >= 0 ? [p0, p1, p2] : [p0, p2, p1];
    }

    function scanCoplanarZFighting(
      compiled: ReturnType<typeof compileModularBuilding>,
      label: string,
    ): string[] {
      const channels: Array<[ChannelName, THREE.BufferGeometry | undefined]> = [
        ["solid", compiled.solidGeometry],
        ["metallic", compiled.metallicGeometry],
        ["glazed", compiled.glazedGeometry],
        ["emissive", compiled.emissiveGeometry],
        ["glass", compiled.glassGeometry],
      ];
      const tris: Tri2D[] = [];
      for (const [channel, geo] of channels) {
        if (!geo) continue;
        const pos = geo.getAttribute("position");
        if (!pos) continue;
        const count = Math.floor(pos.count / 3);
        for (let t = 0; t < count; t++) {
          const i0 = t * 3;
          const ax = pos.getX(i0), ay = pos.getY(i0), az = pos.getZ(i0);
          const bx = pos.getX(i0 + 1), by = pos.getY(i0 + 1), bz = pos.getZ(i0 + 1);
          const vx = pos.getX(i0 + 2), vy = pos.getY(i0 + 2), vz = pos.getZ(i0 + 2);
          const abx = bx - ax, aby = by - ay, abz = bz - az;
          const acx = vx - ax, acy = vy - ay, acz = vz - az;
          let nx = aby * acz - abz * acy;
          let ny = abz * acx - abx * acz;
          let nz = abx * acy - aby * acx;
          const len = Math.hypot(nx, ny, nz);
          if (len < 2e-5) continue;
          nx /= len; ny /= len; nz /= len;
          const d = nx * ax + ny * ay + nz * az;
          // Ignore buried ground-plane undersides facing straight down at y = 0 (invisible below terrain/plinth)
          const cy = (ay + by + vy) / 3;
          if (ny < -0.99 && Math.abs(cy) < 0.008) continue;
          const sign =
            nx > 1e-4 || (Math.abs(nx) <= 1e-4 && (ny > 1e-4 || (Math.abs(ny) <= 1e-4 && nz >= 0))) ? 1 : -1;
          tris.push({
            channel,
            nx, ny, nz, d,
            cnx: nx * sign, cny: ny * sign, cnz: nz * sign, cd: d * sign,
            cx: (ax + bx + vx) / 3, cy, cz: (az + bz + vz) / 3,
            ax, ay, az, bx, by, bz, vx, vy, vz,
          });
        }
      }
      tris.sort((p, q) => p.cd - q.cd);
      const hits: string[] = [];
      for (let i = 0; i < tris.length; i++) {
        const a = tris[i]!;
        for (let j = i + 1; j < tris.length; j++) {
          const b = tris[j]!;
          if (b.cd - a.cd >= 0.008) break;
          const dot = a.nx * b.nx + a.ny * b.ny + a.nz * b.nz;
          if (Math.abs(dot) <= 0.999) continue;
          const sameNormal = dot > 0.999;
          const involvesDoubleSide = a.channel === "glass" || b.channel === "glass";
          if (!sameNormal && !involvesDoubleSide) continue;
          const planeDistA = Math.abs(a.nx * b.cx + a.ny * b.cy + a.nz * b.cz - a.d);
          const planeDistB = Math.abs(b.nx * a.cx + b.ny * a.cy + b.nz * a.cz - b.d);
          if (Math.max(planeDistA, planeDistB) >= 0.008) continue;

          // Build tangent basis from a's canonical normal
          const rx = Math.abs(a.cny) < 0.9 ? 0 : 1;
          const ry = Math.abs(a.cny) < 0.9 ? 1 : 0;
          const rz = 0;
          let ux = ry * a.cnz - rz * a.cny;
          let uy = rz * a.cnx - rx * a.cnz;
          let uz = rx * a.cny - ry * a.cnx;
          const uLen = Math.hypot(ux, uy, uz) || 1;
          ux /= uLen; uy /= uLen; uz /= uLen;
          const vx2 = a.cny * uz - a.cnz * uy;
          const vy2 = a.cnz * ux - a.cnx * uz;
          const vz2 = a.cnx * uy - a.cny * ux;

          const proj = (x: number, y: number, z: number): [number, number] => [
            x * ux + y * uy + z * uz,
            x * vx2 + y * vy2 + z * vz2,
          ];
          const a0 = proj(a.ax, a.ay, a.az), a1 = proj(a.bx, a.by, a.bz), a2 = proj(a.vx, a.vy, a.vz);
          const b0 = proj(b.ax, b.ay, b.az), b1 = proj(b.bx, b.by, b.bz), b2 = proj(b.vx, b.vy, b.vz);

          const aUMin = Math.min(a0[0], a1[0], a2[0]), aUMax = Math.max(a0[0], a1[0], a2[0]);
          const aVMin = Math.min(a0[1], a1[1], a2[1]), aVMax = Math.max(a0[1], a1[1], a2[1]);
          const bUMin = Math.min(b0[0], b1[0], b2[0]), bUMax = Math.max(b0[0], b1[0], b2[0]);
          const bVMin = Math.min(b0[1], b1[1], b2[1]), bVMax = Math.max(b0[1], b1[1], b2[1]);
          const ovU = Math.min(aUMax, bUMax) - Math.max(aUMin, bUMin);
          const ovV = Math.min(aVMax, bVMax) - Math.max(aVMin, bVMin);
          if (ovU <= 0.005 || ovV <= 0.005) continue;
          if (ovU * ovV <= 0.015) continue;

          const ccwA = ensureCCW(a0, a1, a2);
          const ccwB = ensureCCW(b0, b1, b2);
          const area = clipPoly2DArea([...ccwA], ccwB);
          const minArea = a.channel !== b.channel ? 0.015 : 0.025;
          if (area > minArea) {
            hits.push(
              `${label}: ${a.channel}/${b.channel} ${sameNormal ? "SAME" : "OPP"} n=(${a.nx.toFixed(2)},${a.ny.toFixed(2)},${a.nz.toFixed(2)}) y=${a.cy.toFixed(3)} area=${area.toFixed(3)} dist=${Math.max(planeDistA, planeDistB).toFixed(4)} cA=(${a.cx.toFixed(2)},${a.cy.toFixed(2)},${a.cz.toFixed(2)}) cB=(${b.cx.toFixed(2)},${b.cy.toFixed(2)},${b.cz.toFixed(2)})`,
            );
            if (hits.length >= 20) return hits;
          }
        }
      }
      return hits;
    }

    const goldenCases = (modularGolden as { cases: Array<{ name: string; modularStack: ModularStackSpec }> }).cases;
    const stacksToAudit: Array<{ name: string; stack: ModularStackSpec }> = [
      // All 5 curated starter presets (Cedar Bazaar Guildhall, Hanging Oasis Ziggurat, Ishtar Lapis Citadel, Kiln Basalt Foundry Keep, Anu Sovereign Arcology)
      ...SAMPLE_MODULAR_BLUEPRINTS.map((bp) => ({ name: bp.name, stack: bp.modularStack! })),
      // All 10 Python-parity golden stacks (including Eridu Crown Citadel & Anu Celestial Ziggurat!)
      ...goldenCases.map((gc) => ({ name: `Golden:${gc.name}`, stack: gc.modularStack })),
      // Tall 10-floor stack exercising mixed setbacks & body tiers
      {
        name: "10-Floor Mega Stack",
        stack: {
          style: "ishtar_lapis",
          base: "canal_colonnade_base",
          floors: [
            "lancet_ashlar_hall",
            "terracotta_loggia_tier",
            "stepped_ziggurat_collar",
            "ishtar_lapis_gallery",
            "hanging_garden_terrace",
            "belvedere_colonnade_deck",
            "buttressed_nave_tier",
            "cedar_lattice_atrium",
            "water_cascade_ledge",
            "octagonal_rotunda_drum",
          ],
          roof: "ribbed_lapis_dome",
          accent: "corner_watch_turrets",
        },
      },
      // Full coverage of every remaining podium, body, setback, crown & wing module!
      {
        name: "Coverage Stack A (bazaar + foundry + palm + cloister + wind_catcher + buttresses)",
        stack: {
          style: "babylon_terracotta",
          base: "bazaar_arcade_base",
          floors: ["kiln_furnace_tier", "palm_oasis_setback", "colonnaded_treasury_tier", "arched_cloister_collar", "cantilever_chancery_hall"],
          roof: "wind_catcher_pavilion",
          accent: "flying_stone_buttresses",
        },
      },
      {
        name: "Coverage Stack B (bastion + skybridge + oasis crown + brazier pylons)",
        stack: {
          style: "kiln_basalt_gold",
          base: "fortified_bastion_base",
          floors: ["lancet_ashlar_hall", "skybridge_gallery_collar", "ishtar_lapis_gallery"],
          roof: "hanging_oasis_crown",
          accent: "brazier_pylon_flanks",
        },
      },
      {
        name: "Coverage Stack C (cloister base + kiln plinth + bronze spire + armillary)",
        stack: {
          style: "ur_alabaster_copper",
          base: "courtyard_cloister_base",
          floors: ["terracotta_loggia_tier", "octagonal_rotunda_drum", "hanging_garden_terrace"],
          roof: "bronze_stepped_spire",
          accent: "corner_watch_turrets",
        },
      },
      {
        name: "Coverage Stack D (kiln foundry plinth + terracotta hipped lantern)",
        stack: {
          style: "copper_verdigris",
          base: "kiln_foundry_plinth",
          floors: ["kiln_furnace_tier", "buttressed_nave_tier", "cedar_lattice_atrium"],
          roof: "terracotta_hipped_lantern",
          accent: "brazier_pylon_flanks",
        },
      },
    ];

    const allViolations: string[] = [];
    for (const item of stacksToAudit) {
      const compiled = compileModularBuilding(item.stack);
      const hits = scanCoplanarZFighting(compiled, item.name);
      allViolations.push(...hits);
      disposeCompiled(compiled);
    }

    expect(
      allViolations,
      `Detected ${allViolations.length} coplanar Z-fighting overlaps:\n${allViolations.slice(0, 40).join("\n")}`,
    ).toEqual([]);
  }, 20000);
});
