/**
 * OpenEridu — Interactive 3D Modular Blueprint Studio & Skyline Gallery (`blueprint-studio.tsx`)
 *
 * Two-tab museum-grade workspace:
 *   1. City Combinations Catalog (Day-1 "Starter Modular Blueprints" when empty):
 *      Browse every modular combination originated & adopted by agents in the city (or curated
 *      Cyber-Sumer starter presets), inspect on an interactive textured PBR 3D turntable OR
 *      zero-scrollbar 1024×1024 4-view sheet lightbox, view cultural adoption (-15% resource
 *      discount), score-gated height ceiling, and remix any combination in 1 click.
 *   2. Modular Stack Builder + Custom Module / ArchCode Lab:
 *      Live click-to-customize 5-key Cyber-Sumer combinations (`style / base / floors / roof / accent`)
 *      with 8 cohesive palettes, 32 socket-snapped modules, live Target City Score height-cap
 *      preview (`50k -> 1B+`), 5-line JSON copy/download, plus an optional ArchCode Lab tab for
 *      modders & community PR contributors.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import * as THREE from "three";
import { buildAgentIdentityMap } from "./avatar-mannequin";
import {
  ARCH_BUDGETS,
  buildBlueprintPreviewGroup,
  compileArchCodeTS,
  CONSTITUENT_MODEL_NAMES,
  SAMPLE_BLUEPRINTS,
  SAMPLE_MODULAR_BLUEPRINTS,
  TIER_COMPUTE_COSTS,
} from "./assets/blueprint-compiler";
import {
  maxHeightForCityScore,
  MODULAR_MODULES_BY_ID,
  MODULAR_MODULES_BY_SLOT,
  MODULAR_PALETTES,
  MODULAR_PALETTES_BY_ID,
  STARTER_MODULAR_PRESETS,
  STUDIO_SCORE_MILESTONES,
} from "./assets/modular-catalog";
import {
  canonicalModularSpecHash,
  computeModularStackMetrics,
  MAX_STACK_FLOORS,
  normalizeModularStack,
  validateModularStack,
} from "./assets/modular-buildings";
import {
  ARCHITECTURAL_STYLE_BY_ID,
  type ArchitecturalStyleId,
  type BlueprintAppendageKind,
  type BlueprintFacadeStyle,
  type BlueprintPlanShape,
  type BlueprintRecord,
  type BlueprintSection,
  type BlueprintSpec,
  type BlueprintWindowPattern,
  type CyberSumerMaterialId,
  type ModularStackSpec,
  type ResearchDayFrame,
} from "./types";
import "./blueprint-studio.css";

const PLAN_SHAPES: readonly { id: BlueprintPlanShape; label: string }[] = [
  { id: "battered_ziggurat", label: "Battered Ziggurat" },
  { id: "chamfered_oct", label: "Chamfered Octagon" },
  { id: "cruciform", label: "Cruciform Cross" },
  { id: "twin_tower", label: "Twin Spires" },
  { id: "tri_wing", label: "Tri-Wing Star" },
  { id: "o_atrium", label: "Atrium Court (O)" },
  { id: "u_courtyard", label: "Courtyard (U)" },
  { id: "hex_prism", label: "Hexagonal Prism" },
  { id: "rect", label: "Stepped Tower" },
];

const FACADE_STYLES: readonly { id: BlueprintFacadeStyle; label: string }[] = [
  { id: "colonnade_arcade", label: "Colonnade Arcade" },
  { id: "fluted_ribs", label: "Fluted Stone Ribs" },
  { id: "recessed_lancet", label: "Recessed Lancets" },
  { id: "bronze_diagrid", label: "Bronze Diagrid" },
  { id: "stepped_curtain", label: "Stepped Curtain" },
  { id: "hanging_terrace", label: "Hanging Terraces" },
  { id: "vertical_fins", label: "Vertical Fins" },
  { id: "carved_relief", label: "Carved Relief" },
];

const WINDOW_PATTERNS: readonly { id: BlueprintWindowPattern; label: string }[] = [
  { id: "amber_lanterns", label: "Amber Lanterns" },
  { id: "lapis_strips", label: "Lapis Light Strips" },
  { id: "furnace_slits", label: "Furnace Slits" },
  { id: "grand_arch_bays", label: "Grand Arch Bays" },
  { id: "observatory_oculus", label: "Observatory Oculus" },
];

const APPENDAGE_KINDS: readonly { id: BlueprintAppendageKind; label: string; atTop?: boolean }[] = [
  { id: "buttresses", label: "Buttresses" },
  { id: "cantilever_balcony", label: "Cantilever Balcony" },
  { id: "corner_turrets", label: "Corner Turrets" },
  { id: "skybridge", label: "Skybridge" },
  { id: "hanging_garden", label: "Hanging Garden" },
  { id: "water_cascade", label: "Water Cascade" },
  { id: "wind_catcher", label: "Wind Catcher" },
  { id: "astronomical_dome", label: "Astronomical Dome", atTop: true },
  { id: "obelisk_spire", label: "Obelisk Spire", atTop: true },
  { id: "bronze_beacon", label: "Bronze Beacon", atTop: true },
];

const MATERIALS: readonly { id: CyberSumerMaterialId; label: string }[] = [
  { id: "kiln_basalt", label: "Kiln Basalt" },
  { id: "fired_terracotta", label: "Fired Terracotta" },
  { id: "travertine", label: "Travertine Stone" },
  { id: "sandstone_ashlar", label: "Sandstone Ashlar" },
  { id: "burnished_bronze", label: "Burnished Bronze" },
  { id: "alabaster_gold", label: "Alabaster Gold" },
  { id: "glazed_lapis", label: "Glazed Lapis" },
  { id: "verdigris_copper", label: "Verdigris Copper" },
  { id: "smoked_obsidian_glass", label: "Smoked Obsidian Glass" },
  { id: "cedar_lattice", label: "Cedar Lattice" },
];

const FALLBACK_ARCHCODE = `# Open Eridu ArchCode Lab — Grand Ziggurat Observatory
ziggurat_tier(y=0, w=26, d=26, h=24, color="#2c2420", trim="#d4a04a")
colonnade_ring(y=24, r=11, h=14, count=12, color="#d8c8b0")
for i in range(4):
    w = 20 - i * 3.2
    y = 38 + i * 18
    box(0, y, 0, w, 18, w, color=lerp_hex("#b85d38", "#3a4552", i / 3))
    lancet_window_bay(y=y + 2, w=w + 0.3, h=14, color="#f5b855", emissive="#f5b855")
hanging_garden_terrace(y=74, w=15, d=15, color="#3b7a57")
water_cascade_basin(y=56, x=9, z=0, h=30, color="#2ea8b8")
lantern_finial(y=110, r=5.5, color="#e2b466")
lantern_crown(y=120, r=3.2, color="#f5b855")
`;

function humanize(s: string): string {
  return s.replace(/[_-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()).trim();
}

function fmtHeight(m: number): string {
  return `${(Math.round(m * 10) / 10).toFixed(1)}m`;
}

function specTotalHeight(spec: BlueprintSpec): number {
  if (spec.modularStack) {
    return computeModularStackMetrics(spec.modularStack).totalHeightMeters;
  }
  if (spec.primitives && spec.primitives.length > 0) {
    let maxY = 0;
    for (const op of spec.primitives) {
      const top = (op.pos[1] ?? 0) + (op.h ?? op.r ?? 2);
      if (top > maxY) maxY = top;
    }
    if (maxY > 0) return Math.round(maxY * 10) / 10;
  }
  return Math.round(spec.sections.reduce((acc, s) => acc + Math.max(0, s.height), 0) * 10) / 10;
}

function kitSnippet(model: string, y: number): string {
  const yy = Math.max(0, Math.round(y));
  switch (model) {
    case "ziggurat_tier": return `ziggurat_tier(y=${yy}, w=20, d=20, h=14, color="#8f4a2e", trim="#e2b466")`;
    case "colonnade_ring": return `colonnade_ring(y=${yy}, r=9, h=10, count=12, color="#d8c8b0")`;
    case "arch_portal": return `arch_portal(y=${yy}, w=8, h=10, color="#c85a32")`;
    case "lancet_window_bay": return `lancet_window_bay(y=${yy}, w=12, h=12, color="#f5b855", emissive="#f5b855")`;
    case "diagrid_shell": return `diagrid_shell(y=${yy}, r=8, h=20, color="#d4a04a")`;
    case "flying_buttress": return `flying_buttress(y=${yy}, r=11, h=16, count=4, color="#3a2e28")`;
    case "skybridge_span": return `skybridge_span(y=${yy}, span=18, h=4, color="#d4a04a")`;
    case "cantilever_deck": return `cantilever_deck(y=${yy}, w=16, d=8, color="#d8c8b0")`;
    case "hanging_garden_terrace": return `hanging_garden_terrace(y=${yy}, w=14, d=14, color="#3b7a57")`;
    case "water_cascade_basin": return `water_cascade_basin(y=${yy}, x=7, z=0, h=18, color="#2ea8b8")`;
    case "wind_catcher_tower": return `wind_catcher_tower(y=${yy}, x=5, z=5, h=14, color="#b85d38")`;
    case "onion_dome": return `onion_dome(y=${yy}, r=5.5, h=10, color="#2e8b7d")`;
    case "geodesic_dome": return `geodesic_dome(y=${yy}, r=6, color="#38bdf8", opacity=0.55)`;
    case "ribbed_spire": return `ribbed_spire(y=${yy}, r=4, h=22, color="#e2b466")`;
    case "obelisk_finial": return `obelisk_finial(y=${yy}, w=3, h=18, color="#d4a04a")`;
    case "lantern_finial": return `lantern_finial(y=${yy}, r=5, color="#e2b466")`;
    case "courtyard_cloister": return `courtyard_cloister(y=${yy}, w=18, d=18, h=8, color="#d8c8b0")`;
    case "helical_stair_ribbon": return `helical_stair_ribbon(y=${yy}, r=7, h=24, turns=2, color="#e2b466")`;
    case "lantern_crown": return `lantern_crown(y=${yy}, r=4, color="#f5b855")`;
    case "palm_grove_planter": return `palm_grove_planter(y=${yy}, r=9, count=6, color="#4a7c44")`;
    case "statue_plinth": return `statue_plinth(y=${yy}, x=0, z=10, h=6, color="#d4a04a")`;
    case "aqueduct_arcade": return `aqueduct_arcade(y=${yy}, span=20, h=8, color="#cbb89d")`;
    case "solar_vane_array": return `solar_vane_array(y=${yy}, r=6, count=8, color="#e2b466")`;
    case "crystalline_prism_crown": return `crystalline_prism_crown(y=${yy}, r=4.5, h=16, color="#38bdf8")`;
    case "stepped_pylon": return `stepped_pylon(y=${yy}, w=6, h=18, color="#3a2e28")`;
    default: return `${model}(y=${yy}, color="#d4a04a")`;
  }
}

function makeStarterModularRecord(spec: BlueprintSpec, idx: number): BlueprintRecord {
  const stack = spec.modularStack;
  const metrics = stack ? computeModularStackMetrics(stack) : null;
  const totalHeight = metrics ? metrics.totalHeightMeters : specTotalHeight(spec);
  const hash = stack ? canonicalModularSpecHash(stack) : `starter-${spec.id}`;
  const seat = `Agent-${idx + 1}`;
  const nick = ["Cobalt", "Vermilion", "Sage", "Ochre", "Indigo"][idx % 5]!;
  return {
    spec,
    format: stack ? "modular_v1" : "archcode_v1",
    modularStack: stack,
    authorSeat: seat,
    authorNickname: nick,
    originatorSeatId: seat,
    adoptedBySeats: [],
    adoptionCount: 0,
    resourceDiscountPct: 15,
    designedDay: 1,
    computeSpent: metrics ? metrics.computeCost : spec.tier >= 6 ? 140 : spec.tier === 5 ? 75 : 35,
    licenseFeeCoin: 0,
    licenseFeeCompute: Math.max(4, Math.round((metrics?.computeCost ?? 35) * 0.25)),
    licensees: [],
    builtCount: 1,
    craftScore: metrics ? metrics.craftScore : 82,
    daylightScore: metrics ? metrics.daylightScore : 79,
    throughputMultiplier: spec.tier >= 6 ? 2.4 : spec.tier === 5 ? 1.85 : spec.tier === 4 ? 1.42 : 1.18,
    totalHeightMeters: totalHeight,
    scoreHeightCapMeters: maxHeightForCityScore(STARTER_MODULAR_PRESETS[idx]?.targetScore ?? 500_000),
    blueprintHash: hash,
    structuralNotes: ["Starter Roman-Eridu combination — click Remix to customize any floor, roof, wing, or palette."],
  };
}

function makeModularBlueprintSpec(name: string, stack: ModularStackSpec): BlueprintSpec {
  const norm = normalizeModularStack(stack);
  const metrics = computeModularStackMetrics(norm);
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "custom-combination";
  const palName = MODULAR_PALETTES_BY_ID.get(norm.style)?.name ?? humanize(norm.style);
  return {
    id: slug,
    name: name || "Custom Modular Landmark",
    tier: metrics.inferredTier,
    format: "modular_v1",
    modularStack: {
      style: norm.style,
      base: norm.base,
      floors: norm.floors,
      roof: norm.roof,
      accent: norm.accent,
    },
    plan: "battered_ziggurat",
    baseWidth: metrics.baseWidthMeters,
    baseDepth: metrics.baseWidthMeters,
    sections: [],
    appendages: [],
    constituentModels: [
      norm.base,
      ...Array.from(new Set(norm.floors)),
      norm.roof,
      ...(norm.accent !== "none" ? [norm.accent] : []),
    ],
    paletteSummary: palName,
  };
}

function disposeObject3D(obj: THREE.Object3D): void {
  if (typeof obj.userData?.disposeTextures === "function") {
    try {
      obj.userData.disposeTextures();
    } catch { /* ignore */ }
  }
  obj.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat) mat.dispose();
  });
}

function BlueprintTurntableCanvas({
  spec,
  twilight,
  autoRotate,
}: {
  spec: BlueprintSpec;
  twilight: boolean;
  autoRotate: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({
    azimuth: 0.72,
    elevation: 0.27,
    distance: 42,
    targetY: 10,
    maxDistance: 280,
    dragging: false,
    lastX: 0,
    lastY: 0,
    autoRotate,
  });
  stateRef.current.autoRotate = autoRotate;

  const sceneRefs = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    towerHolder: THREE.Group;
    keyLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    hemiLight: THREE.HemisphereLight;
    plinthMat: THREE.MeshStandardMaterial;
  } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.3, 900);

    const hemiLight = new THREE.HemisphereLight(0xffe8c6, 0x3b2a20, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffdfb0, 1.95);
    keyLight.position.set(42, 68, 36);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x74a9e8, 0.85);
    rimLight.position.set(-48, 34, -36);
    scene.add(rimLight);

    const plinthGroup = new THREE.Group();
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x332820,
      roughness: 0.82,
      metalness: 0.10,
    });
    const baseCyl = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 9.0, 0.9, 48), plinthMat);
    baseCyl.position.y = -0.45;
    plinthGroup.add(baseCyl);

    const goldRingMat = new THREE.MeshStandardMaterial({
      color: 0xe2b466,
      roughness: 0.34,
      metalness: 0.58,
      emissive: 0x5d3d12,
      emissiveIntensity: 0.28,
    });
    const ringOuter = new THREE.Mesh(new THREE.TorusGeometry(7.9, 0.08, 12, 64), goldRingMat);
    ringOuter.rotation.x = Math.PI / 2;
    ringOuter.position.y = 0.03;
    plinthGroup.add(ringOuter);

    const ringInner = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.05, 10, 48), goldRingMat);
    ringInner.rotation.x = Math.PI / 2;
    ringInner.position.y = 0.02;
    plinthGroup.add(ringInner);
    scene.add(plinthGroup);

    const towerHolder = new THREE.Group();
    scene.add(towerHolder);

    sceneRefs.current = { scene, camera, renderer, towerHolder, keyLight, rimLight, hemiLight, plinthMat };

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    syncSize();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncSize) : null;
    if (ro) ro.observe(canvas);

    let rafId = 0;
    let lastTs = performance.now();
    const tick = (ts: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
      lastTs = ts;
      const st = stateRef.current;
      if (st.autoRotate && !st.dragging) {
        st.azimuth += dt * 0.30;
      }
      const horiz = Math.cos(st.elevation) * st.distance;
      camera.position.set(
        Math.sin(st.azimuth) * horiz,
        st.targetY + Math.sin(st.elevation) * st.distance,
        Math.cos(st.azimuth) * horiz,
      );
      camera.lookAt(0, st.targetY, 0);
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      if (ro) ro.disconnect();
      disposeObject3D(towerHolder);
      disposeObject3D(plinthGroup);
      renderer.dispose();
      sceneRefs.current = null;
    };
  }, []);

  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;

    while (refs.towerHolder.children.length > 0) {
      const child = refs.towerHolder.children[0]!;
      refs.towerHolder.remove(child);
      disposeObject3D(child);
    }

    if (twilight) {
      refs.keyLight.color.setHex(0xf2a968);
      refs.keyLight.intensity = 1.45;
      refs.rimLight.color.setHex(0x64b0e6);
      refs.rimLight.intensity = 0.95;
      refs.hemiLight.color.setHex(0x886454);
      refs.hemiLight.groundColor.setHex(0x281b14);
      refs.hemiLight.intensity = 0.86;
      refs.plinthMat.color.setHex(0x271e18);
    } else {
      refs.keyLight.color.setHex(0xffe9c2);
      refs.keyLight.intensity = 2.15;
      refs.rimLight.color.setHex(0x98ccff);
      refs.rimLight.intensity = 0.78;
      refs.hemiLight.color.setHex(0xfff4df);
      refs.hemiLight.groundColor.setHex(0x624d3b);
      refs.hemiLight.intensity = 1.02;
      refs.plinthMat.color.setHex(0x524234);
    }

    try {
      const group = buildBlueprintPreviewGroup(spec, twilight);
      const box = new THREE.Box3().setFromObject(group);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      group.position.set(-center.x, -box.min.y, -center.z);
      refs.towerHolder.add(group);

      const h = Math.max(4.5, size.y);
      const w = Math.max(4.5, Math.hypot(size.x, size.z));
      const fovRad = (refs.camera.fov * Math.PI) / 180;
      const halfTan = Math.max(0.2, Math.tan(fovRad / 2));
      const aspect = Math.max(0.65, refs.camera.aspect || 1);
      const fitHeightDist = (h * 0.70) / halfTan;
      const fitWidthDist = (w * 0.80) / (halfTan * aspect);
      const fitDist = Math.max(12, h * 1.28, w * 1.85, fitHeightDist, fitWidthDist);
      stateRef.current.targetY = Math.max(2.0, h * 0.49);
      stateRef.current.distance = fitDist;
      stateRef.current.maxDistance = Math.max(260, fitDist * 2.8);
      refs.camera.far = Math.max(1200, fitDist * 8);
      refs.camera.updateProjectionMatrix();
    } catch {
      // Defensive fallback if spec is mid-edit
    }
  }, [spec, twilight]);

  return (
    <canvas
      ref={canvasRef}
      class="oe-turntable-canvas"
      aria-label={`Interactive 3D turntable for ${spec.name}`}
      onPointerDown={(e) => {
        const st = stateRef.current;
        st.dragging = true;
        st.lastX = e.clientX;
        st.lastY = e.clientY;
        (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const st = stateRef.current;
        if (!st.dragging) return;
        const dx = e.clientX - st.lastX;
        const dy = e.clientY - st.lastY;
        st.lastX = e.clientX;
        st.lastY = e.clientY;
        st.azimuth -= dx * 0.0085;
        st.elevation = Math.max(0.06, Math.min(1.18, st.elevation + dy * 0.007));
      }}
      onPointerUp={(e) => {
        stateRef.current.dragging = false;
        try {
          (e.currentTarget as HTMLCanvasElement).releasePointerCapture(e.pointerId);
        } catch { /* ignore */ }
      }}
      onPointerCancel={() => {
        stateRef.current.dragging = false;
      }}
      onWheel={(e) => {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.09 : 0.91;
        stateRef.current.distance = Math.max(6, Math.min(stateRef.current.maxDistance, stateRef.current.distance * factor));
      }}
    />
  );
}

// The modal can also be mounted without the host's Atlas theme variables.
// Use opaque surfaces for the stage labels: the canvas can be noon or twilight.
const studioContrast = `
.oe-studio-backdrop {
  color-scheme: light;
  --paper: #f7f0e2; --tile: #fffaf0; --inset: #eee5d5; --line: #b6a48b;
  --ink: #1a1714; --caption: #5a5045; --ochre: #9a4b12; --lapis: #1d4f82;
  --selected: #e4edf5; --alert: #8d291f; --alert-bg: #fbe7dd;
  --action: #204e78; --on-action: #fffaf0;
  --foreground: var(--ink); --muted-foreground: var(--caption);
  --background: var(--paper); --surface: var(--tile); --muted: var(--inset);
  --border: var(--line); --border-strong: var(--line);
  --primary: var(--lapis); --primary-soft: var(--selected);
  --destructive: var(--alert); --destructive-soft: var(--alert-bg);
  --cs-text-1: var(--ink); --cs-text-2: var(--caption); --cs-text-3: var(--caption);
  --cs-gold-ink: var(--ochre); --cs-border: var(--line); --cs-border-gold: var(--ochre);
  --cs-hairline: var(--line); --cs-bg-1: var(--tile); --cs-tile-bg: var(--tile);
  --cs-surface-1: var(--tile); --cs-surface-2: var(--inset); --cs-surface-3: var(--selected);
  accent-color: var(--lapis);
}
.oe-studio-backdrop[data-theme="dark"],
:is(.dark, [data-theme="dark"]) .oe-studio-backdrop:not([data-theme]) {
  color-scheme: dark;
  --paper: #191613; --tile: #27221e; --inset: #342d26; --line: #89755d;
  --ink: #fff6e8; --caption: #d7c9b6; --ochre: #ffcb82; --lapis: #b3d9ff;
  --selected: #263d51; --alert: #ffbbae; --alert-bg: #46241f;
  --action: #f3c383; --on-action: #211a12;
}
.oe-studio-backdrop .oe-studio-modal { background: var(--paper) !important; color: var(--ink); }
/* Swap surfaces and ink in the same frame when changing themes. */
.oe-studio-backdrop button { transition-property: transform, border-color; }
.oe-studio-backdrop :is(.oe-cat-col,.oe-sandbox-col,.oe-dossier-col,.oe-sheet-lightbox-card) {
  background: var(--paper); color: var(--ink); border-color: var(--line);
}
.oe-studio-backdrop :is(.oe-bp-item,.oe-kpi,.oe-prov-card,.oe-floor-row,.oe-json-pre,.oe-arch-editor,
  .oe-input,.oe-select,option,.oe-stage-title-pill,.oe-stage-hint,button:not(.oe-sheet-img-btn)) {
  background: var(--tile); color: var(--ink); border-color: var(--line); text-shadow: none;
}
.oe-studio-backdrop :is(.oe-bp-item-meta,.oe-prov-row,.oe-kpi small,.oe-notes-list,.oe-field label,
  .oe-meter-head,.oe-floor-meta,.oe-stage-title-pill small,.oe-stage-hint,.oe-sheet-lightbox-head span) {
  color: var(--caption);
}
.oe-studio-backdrop :is(.oe-bp-item-top b,.oe-prov-row b,.oe-kpi b,.oe-sheet-lightbox-head b,.oe-stage-title-pill h3) {
  color: var(--ink);
}
.oe-studio-backdrop :is(.oe-sec-label,.oe-kpi.hi b,.oe-meter-head b,.oe-field label b,.oe-floor-idx,
  .oe-tier-cost-pill b,.oe-valid-strip b,.oe-cat-notice b) { color: var(--ochre); }
.oe-studio-backdrop :is(.oe-cat-notice,.oe-valid-strip,.oe-tier-cost-pill,.oe-color-chip,.oe-tag-pill) {
  background: var(--inset); color: var(--ink); border-color: var(--line);
}
.oe-studio-backdrop :is(.oe-adoption-pill,.oe-tier-pill,.oe-tier-pill.t6,.oe-bp-adopt-pill,
  .oe-tier-cost-pill.is-active,button.is-active,button.is-on,button.oe-author-btn,
  button:not(:disabled):not(.oe-sheet-img-btn):hover) {
  background: var(--selected); color: var(--lapis); border-color: var(--lapis);
}
.oe-studio-backdrop button.oe-btn.primary, .oe-studio-backdrop button.oe-btn.primary:hover {
  background: var(--action); color: var(--on-action); filter: none; border-color: var(--action);
}
.oe-studio-backdrop button:disabled {
  opacity: 1; background: var(--inset); color: var(--caption); border-style: dashed;
}
.oe-studio-backdrop :is(input,textarea)::placeholder { opacity: 1; color: var(--caption); }
.oe-studio-backdrop .oe-range { accent-color: var(--lapis); }
.oe-studio-backdrop :is(.oe-err-box,.oe-budget-warning) { background: var(--alert-bg); color: var(--alert); }
.oe-studio-backdrop :is(button,input,textarea,select):focus-visible {
  outline: 2px solid var(--lapis); outline-offset: 2px;
}
`;

export interface BlueprintStudioModalProps {
  frame: ResearchDayFrame;
  initialBlueprintId?: string | null;
  initialTab?: "catalog" | "sandbox";
  activeStyle?: ArchitecturalStyleId;
  theme?: "dark" | "light";
  onJumpSeat?: (seat: string) => void;
  onClose: () => void;
}

export function BlueprintStudioModal({
  frame,
  initialBlueprintId = null,
  initialTab = "catalog",
  activeStyle,
  theme,
  onJumpSeat,
  onClose,
}: BlueprintStudioModalProps) {
  const modalRef = useRef<HTMLElement | null>(null);
  const lightboxRef = useRef<HTMLDivElement | null>(null);
  const lightboxCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const expandBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasLightboxOpenRef = useRef(false);
  const [tab, setTab] = useState<"catalog" | "sandbox">(initialTab);
  const [catalogStageMode, setCatalogStageMode] = useState<"3d" | "sheet">("3d");
  const [sheetLightboxOpen, setSheetLightboxOpen] = useState(false);
  const [sandboxMode, setSandboxMode] = useState<"modular" | "archcode" | "visual">("modular");
  const [twilight, setTwilight] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);
  const [tierFilter, setTierFilter] = useState<"all" | 3 | 4 | 5 | 6>("all");
  const [originatorFilter, setOriginatorFilter] = useState<string>("all");
  const [inspectPanel, setInspectPanel] = useState<"none" | "archcode" | "json">("none");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Automatic keyboard focus into Studio dialog on open + restore previous focus on close!
  useEffect(() => {
    const prevFocused = document.activeElement as HTMLElement | null;
    modalRef.current?.focus();
    return () => {
      try {
        prevFocused?.focus?.();
      } catch { /* ignore */ }
    };
  }, []);

  // Nested 4-View Sheet Lightbox focus management: move focus inside lightbox on open, restore to Expand button on close!
  useEffect(() => {
    if (sheetLightboxOpen) {
      wasLightboxOpenRef.current = true;
      const target = lightboxCloseBtnRef.current ?? lightboxRef.current;
      target?.focus();
    } else if (wasLightboxOpenRef.current) {
      wasLightboxOpenRef.current = false;
      const returnTarget =
        expandBtnRef.current && document.contains(expandBtnRef.current)
          ? expandBtnRef.current
          : modalRef.current;
      returnTarget?.focus();
    }
  }, [sheetLightboxOpen]);

  const identities = useMemo(() => buildAgentIdentityMap(frame.agents), [frame.agents]);
  const agentBySeat = useMemo(() => new Map(frame.agents.map((a) => [a.seat, a] as const)), [frame.agents]);

  const formatSeatLabel = useCallback(
    (seat: string, fallbackNick?: string): string => {
      const a = agentBySeat.get(seat);
      const id = identities.get(seat);
      const nick = id?.nickname ?? fallbackNick;
      const canon = a?.displayName ?? seat;
      return nick && nick !== canon ? `${nick} (${canon})` : canon;
    },
    [agentBySeat, identities],
  );

  const starterModularSpecs = useMemo(
    () => (SAMPLE_MODULAR_BLUEPRINTS.length > 0 ? SAMPLE_MODULAR_BLUEPRINTS : SAMPLE_BLUEPRINTS),
    [],
  );

  const isLiveCityBlueprints = (frame.blueprints?.length ?? 0) > 0;
  const catalogRecords = useMemo<BlueprintRecord[]>(() => {
    if (frame.blueprints && frame.blueprints.length > 0) {
      return [...frame.blueprints].sort(
        (a, b) => b.spec.tier - a.spec.tier || b.craftScore - a.craftScore || b.totalHeightMeters - a.totalHeightMeters,
      );
    }
    return starterModularSpecs.map((spec, idx) => makeStarterModularRecord(spec, idx));
  }, [frame.blueprints, starterModularSpecs]);

  const originatorOptions = useMemo(() => {
    const seats = [...new Set(catalogRecords.map((r) => r.originatorSeatId ?? r.authorSeat))];
    return seats.map((seat) => ({ seat, label: formatSeatLabel(seat) }));
  }, [catalogRecords, formatSeatLabel]);

  const filteredRecords = useMemo(() => {
    return catalogRecords.filter((r) => {
      if (tierFilter !== "all" && r.spec.tier !== tierFilter) return false;
      const orig = r.originatorSeatId ?? r.authorSeat;
      if (originatorFilter !== "all" && orig !== originatorFilter) return false;
      return true;
    });
  }, [catalogRecords, tierFilter, originatorFilter]);

  const [selectedBpId, setSelectedBpId] = useState<string>(() => {
    if (initialBlueprintId && catalogRecords.some((r) => r.spec.id === initialBlueprintId)) {
      return initialBlueprintId;
    }
    return catalogRecords[0]?.spec.id ?? "";
  });

  useEffect(() => {
    if (initialBlueprintId && catalogRecords.some((r) => r.spec.id === initialBlueprintId)) {
      setSelectedBpId(initialBlueprintId);
      setTab("catalog");
    }
  }, [initialBlueprintId, catalogRecords]);

  const activeRecord = useMemo(
    () =>
      filteredRecords.find((r) => r.spec.id === selectedBpId) ??
      catalogRecords.find((r) => r.spec.id === selectedBpId) ??
      filteredRecords[0] ??
      catalogRecords[0]!,
    [filteredRecords, catalogRecords, selectedBpId],
  );

  useEffect(() => {
    if (catalogStageMode === "sheet" && !activeRecord.spec.previewImageUrl) {
      setCatalogStageMode("3d");
    }
  }, [activeRecord.spec.previewImageUrl, catalogStageMode]);

  // Tab 2 — Primary Modular Stack Builder state + Secondary ArchCode Lab state
  const defaultStarter = STARTER_MODULAR_PRESETS[1] ?? STARTER_MODULAR_PRESETS[0]!;
  const [modName, setModName] = useState<string>(defaultStarter.name);
  const [modStack, setModStack] = useState<ModularStackSpec>(() => structuredClone(defaultStarter.stack));
  const [targetCityScore, setTargetCityScore] = useState<number>(Math.max(50_000, frame.score || 500_000));
  const [addFloorId, setAddFloorId] = useState<string>("lancet_ashlar_hall");

  const defaultArchPreset = SAMPLE_BLUEPRINTS[0]!;
  const [sandboxSpec, setSandboxSpec] = useState<BlueprintSpec>(() => structuredClone(defaultArchPreset));
  const [sandboxCode, setSandboxCode] = useState<string>(() => defaultArchPreset.archCode ?? FALLBACK_ARCHCODE);
  const [sandboxSecIdx, setSandboxSecIdx] = useState(0);

  const modValidation = useMemo(
    () => validateModularStack(modStack, { cityScore: targetCityScore }),
    [modStack, targetCityScore],
  );
  const modCanonicalJson = useMemo(() => {
    const n = modValidation.normalized;
    return JSON.stringify(
      {
        style: n.style,
        base: n.base,
        floors: n.floors,
        roof: n.roof,
        accent: n.accent,
      },
      null,
      2,
    );
  }, [modValidation.normalized]);

  const liveArchCompile = useMemo(() => {
    if (sandboxMode !== "archcode") return null;
    try {
      return compileArchCodeTS(sandboxCode);
    } catch (err) {
      return {
        primitives: [],
        opsUsed: 0,
        trianglesEst: 0,
        capped: false,
        constituentModels: [] as string[],
        errors: [err instanceof Error ? err.message : String(err)],
        warnings: [] as string[],
      };
    }
  }, [sandboxMode, sandboxCode]);

  const liveSandboxSpec = useMemo<BlueprintSpec>(() => {
    if (sandboxMode === "modular") {
      return makeModularBlueprintSpec(modName, modStack);
    }
    if (sandboxMode === "archcode" && liveArchCompile && liveArchCompile.primitives.length > 0) {
      return {
        ...sandboxSpec,
        format: "archcode_v1",
        modularStack: undefined,
        archCode: sandboxCode,
        primitives: liveArchCompile.primitives,
        constituentModels: liveArchCompile.constituentModels,
      };
    }
    const { archCode: _ac, primitives: _pr, modularStack: _ms, ...decl } = sandboxSpec;
    void _ac;
    void _pr;
    void _ms;
    return decl;
  }, [sandboxMode, modName, modStack, sandboxSpec, sandboxCode, liveArchCompile]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (sheetLightboxOpen) setSheetLightboxOpen(false);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, sheetLightboxOpen]);

  const copyText = (text: string, tag: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        setCopiedId(tag);
        window.setTimeout(() => setCopiedId((cur) => (cur === tag ? null : cur)), 1800);
      }).catch(() => {});
    }
  };

  const downloadFile = (content: string, filename: string, mime = "application/json") => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const moveFloor = (idx: number, delta: -1 | 1) => {
    setModStack((prev) => {
      const next = [...prev.floors];
      const target = idx + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target]!, next[idx]!];
      return { ...prev, floors: next };
    });
  };

  const removeFloor = (idx: number) => {
    setModStack((prev) => {
      if (prev.floors.length <= 1) return prev;
      return { ...prev, floors: prev.floors.filter((_, i) => i !== idx) };
    });
  };

  const addFloor = (moduleId: string) => {
    setModStack((prev) => {
      if (prev.floors.length >= MAX_STACK_FLOORS) return prev;
      return { ...prev, floors: [...prev.floors, moduleId] };
    });
  };

  const updateSandboxSectionCount = (count: number) => {
    const clamped = Math.max(3, Math.min(10, count));
    setSandboxSpec((prev) => {
      const nextSections: BlueprintSection[] = [];
      for (let i = 0; i < clamped; i++) {
        const existing = prev.sections[i] ?? prev.sections[prev.sections.length - 1] ?? defaultArchPreset.sections[0]!;
        const t = clamped <= 1 ? 0 : i / (clamped - 1);
        const ratio = Math.round((1.0 - t * 0.72) * 100) / 100;
        nextSections.push({
          ...existing,
          widthRatio: prev.sections[i]?.widthRatio ?? ratio,
          depthRatio: prev.sections[i]?.depthRatio ?? ratio,
        });
      }
      const nextApp = prev.appendages.map((ap) => ({
        ...ap,
        atSection: Math.min(clamped - 1, ap.atSection),
      }));
      return { ...prev, sections: nextSections, appendages: nextApp };
    });
    setSandboxSecIdx((idx) => Math.min(idx, clamped - 1));
  };

  const patchSandboxSection = (patch: Partial<BlueprintSection>) => {
    setSandboxSpec((prev) => {
      const idx = Math.min(sandboxSecIdx, prev.sections.length - 1);
      const nextSections = prev.sections.map((s, i) => (i === idx ? { ...s, ...patch } : s));
      return { ...prev, sections: nextSections };
    });
  };

  const patchCustomColor = (key: string, hex: string) => {
    setSandboxSpec((prev) => ({
      ...prev,
      customColors: { ...(prev.customColors ?? {}), [key]: hex },
    }));
  };

  const toggleSandboxAppendage = (kind: BlueprintAppendageKind, atTop?: boolean) => {
    setSandboxSpec((prev) => {
      const exists = prev.appendages.some((a) => a.kind === kind);
      if (exists) {
        return { ...prev, appendages: prev.appendages.filter((a) => a.kind !== kind) };
      }
      const targetSec = atTop
        ? Math.max(0, prev.sections.length - 1)
        : Math.min(prev.sections.length - 1, Math.max(0, Math.floor(prev.sections.length * 0.35)));
      return {
        ...prev,
        appendages: [...prev.appendages, { kind, atSection: targetSec, scale: 1.0, material: "burnished_bronze" }],
      };
    });
  };

  const activeSpec = tab === "catalog" ? activeRecord.spec : liveSandboxSpec;
  const activeSec = sandboxSpec.sections[Math.min(sandboxSecIdx, sandboxSpec.sections.length - 1)] ?? defaultArchPreset.sections[0]!;
  const kitModels = CONSTITUENT_MODEL_NAMES;

  const sandboxHeight = useMemo(() => specTotalHeight(liveSandboxSpec), [liveSandboxSpec]);
  const standingTowersToday = useMemo(
    () => (frame.towers ?? []).filter((t) => t.builtDay <= frame.day).length,
    [frame.towers, frame.day],
  );

  const activeOriginator = activeRecord.originatorSeatId ?? activeRecord.authorSeat;
  // Day-scoped defense-in-depth: derive adoptions & standing count from `frame.towers` up to `frame.day` when live towers exist!
  const { activeAdopters, activeAdoptionCount, activeBuiltCount } = useMemo(() => {
    const liveTowers = frame.towers;
    const bpId = activeRecord.spec.id;
    if (isLiveCityBlueprints && Array.isArray(liveTowers)) {
      const standing = liveTowers.filter(
        (t) => t.blueprintId === bpId && (typeof t.builtDay !== "number" || t.builtDay <= frame.day),
      );
      const adoptedSet = new Set<string>();
      for (const t of standing) {
        const ext = t as typeof t & { seatId?: string; adopted?: boolean; originatorSeatId?: string };
        const seat = ext.ownerSeat ?? ext.seatId ?? "";
        if (!seat) continue;
        const orig = ext.originatorSeatId ?? ext.authorSeat ?? activeOriginator;
        if (ext.adopted === true || (orig && seat !== orig)) adoptedSet.add(seat);
      }
      const list = [...adoptedSet];
      return { activeAdopters: list, activeAdoptionCount: list.length, activeBuiltCount: standing.length };
    }
    const fallback = activeRecord.adoptedBySeats ?? activeRecord.licensees ?? [];
    return {
      activeAdopters: fallback,
      activeAdoptionCount: activeRecord.adoptionCount ?? fallback.length,
      activeBuiltCount: activeRecord.builtCount,
    };
  }, [activeRecord, activeOriginator, frame.towers, frame.day, isLiveCityBlueprints]);
  const activeDiscountPct = activeRecord.resourceDiscountPct ?? 15;
  const activeModular = activeRecord.modularStack ?? activeRecord.spec.modularStack;
  const activeScoreCap = activeRecord.scoreHeightCapMeters ?? maxHeightForCityScore(frame.score || 10_000);

  const maxOps = ARCH_BUDGETS?.maxOps ?? 50_000;
  const maxPrims = ARCH_BUDGETS?.maxPrimitives ?? 6_000;
  const maxTris = ARCH_BUDGETS?.maxTriangles ?? 60_000;
  const targetHeightCap = maxHeightForCityScore(targetCityScore);
  const exceedsTargetCap = modValidation.metrics.totalHeightMeters > targetHeightCap + 0.05;

  return (
    <div
      class="oe-studio-backdrop"
      data-theme={theme}
      role="dialog"
      aria-modal="true"
      aria-label="Open Eridu Modular 3D Building Studio"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <style>{studioContrast}</style>
      <section ref={modalRef} tabIndex={-1} class="oe-studio-modal">
        <header class="oe-studio-head">
          <div class="oe-studio-brand">
            <span class="oe-studio-crest">Open Eridu</span>
            <div class="oe-studio-titles">
              <h2>
                {isLiveCityBlueprints
                  ? "Modular 3D Building Studio & City Styles"
                  : "Starter Modular Blueprints & 3D Stack Builder"}
              </h2>
              <p>
                {isLiveCityBlueprints ? (
                  <>
                    <b>{frame.blueprints!.length}</b> {frame.blueprints!.length === 1 ? "modular combination" : "modular combinations"} ·{" "}
                    <b>{standingTowersToday}</b> {standingTowersToday === 1 ? "landmark" : "landmarks"} standing on Day {frame.day} · Current city cap{" "}
                    <b>{fmtHeight(maxHeightForCityScore(frame.score))}</b>
                    {activeStyle && ARCHITECTURAL_STYLE_BY_ID[activeStyle] ? (
                      <> · City Style: <b>{ARCHITECTURAL_STYLE_BY_ID[activeStyle].shortName}</b></>
                    ) : null}
                  </>
                ) : (
                  <>
                    Starter Modular Blueprints · Stack <b>32 Roman-Eridu modules</b> across <b>8 palettes</b>
                    {activeStyle && ARCHITECTURAL_STYLE_BY_ID[activeStyle] ? (
                      <> · Active City Style: <b>{ARCHITECTURAL_STYLE_BY_ID[activeStyle].name}</b></>
                    ) : null}
                    {" "}· Peers adopt styles for <b>-15% resources</b>
                  </>
                )}
              </p>
            </div>
          </div>

          <div class="oe-studio-tabs" role="tablist" aria-label="Blueprint Studio mode">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "catalog"}
              class={`oe-studio-tab${tab === "catalog" ? " is-active" : ""}`}
              onClick={() => setTab("catalog")}
            >
              {isLiveCityBlueprints ? `City Styles (${catalogRecords.length})` : `Starter Modular Blueprints (${catalogRecords.length})`}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "sandbox"}
              class={`oe-studio-tab${tab === "sandbox" ? " is-active" : ""}`}
              onClick={() => setTab("sandbox")}
            >
              Modular Stack Builder &amp; Lab
            </button>
          </div>

          <button type="button" class="oe-studio-close" onClick={onClose} aria-label="Close Blueprint Studio" title="Close (Esc)">
            ×
          </button>
        </header>

        <div class={`oe-studio-body${tab === "sandbox" ? " is-sandbox" : ""}`}>
          {tab === "catalog" ? (
            <>
              {/* Left Column: City Combinations / Starter Modular Catalog */}
              <aside class="oe-cat-col" aria-label="Modular Building Catalog">
                <div class="oe-cat-filters">
                  <div class="oe-tier-chips" role="group" aria-label="Filter by architectural tier">
                    {(["all", 6, 5, 4, 3] as const).map((tf) => (
                      <button
                        key={String(tf)}
                        type="button"
                        class={`oe-chip${tierFilter === tf ? " is-active" : ""}`}
                        onClick={() => setTierFilter(tf)}
                      >
                        {tf === "all" ? "All" : `T${tf}`}
                      </button>
                    ))}
                  </div>
                  <select
                    class="oe-select"
                    aria-label="Filter by originator"
                    value={originatorFilter}
                    onChange={(e) => setOriginatorFilter((e.currentTarget as HTMLSelectElement).value)}
                  >
                    <option value="all">All Originators ({originatorOptions.length})</option>
                    {originatorOptions.map((opt) => (
                      <option key={opt.seat} value={opt.seat}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {!isLiveCityBlueprints && (
                  <div class="oe-cat-notice">
                    <b>Starter blueprints</b> · Curated Roman-Eridu archetypes ready to inspect or remix before peer adoptions occur.
                  </div>
                )}

                <div class="oe-cat-list" role="listbox" aria-label="Modular building combinations">
                  {filteredRecords.map((rec) => {
                    const isSel = rec.spec.id === activeRecord.spec.id;
                    const origSeat = rec.originatorSeatId ?? rec.authorSeat;
                    const adopters = rec.adoptionCount ?? (rec.adoptedBySeats ?? rec.licensees).length;
                    return (
                      <button
                        key={rec.spec.id}
                        type="button"
                        role="option"
                        aria-selected={isSel}
                        class={`oe-bp-item${isSel ? " is-active" : ""}`}
                        onClick={() => setSelectedBpId(rec.spec.id)}
                      >
                        <div class="oe-bp-item-top">
                          <b title={rec.spec.name}>{rec.spec.name}</b>
                          <span class={`oe-tier-pill${rec.spec.tier >= 6 ? " t6" : ""}`}>T{rec.spec.tier}</span>
                        </div>
                        <div class="oe-bp-item-meta">
                          <span class="oe-bp-orig" title={`Originated by ${formatSeatLabel(origSeat, rec.authorNickname)}`}>
                            Originated by {formatSeatLabel(origSeat, rec.authorNickname)}
                          </span>
                          <span class="oe-bp-meta-right">
                            <span class="oe-bp-ht">{fmtHeight(rec.totalHeightMeters)}</span>
                            {adopters > 0 && <span class="oe-bp-adopt-pill">{adopters} adopted</span>}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </aside>

              {/* Center Column: Interactive Textured PBR 3D WebGL Turntable OR 4-View Sheet */}
              <div class={`oe-stage-col${twilight ? "" : " is-day"}`}>
                {catalogStageMode === "sheet" && activeRecord.spec.previewImageUrl ? (
                  <div class="oe-sheet-wrap">
                    <button
                      type="button"
                      class="oe-sheet-img-btn"
                      onClick={() => setSheetLightboxOpen(true)}
                      title="Click to inspect centered full-size 1024×1024 4-View Sheet"
                      aria-label={`Expand full-size 1024×1024 4-view sheet for ${activeRecord.spec.name}`}
                    >
                      <img
                        src={activeRecord.spec.previewImageUrl}
                        alt={`4-view architectural preview sheet for ${activeRecord.spec.name}`}
                        class="oe-sheet-img"
                      />
                    </button>
                  </div>
                ) : (
                  <BlueprintTurntableCanvas spec={activeSpec} twilight={twilight} autoRotate={autoRotate} />
                )}

                <div class="oe-stage-overlay-top">
                  <div class="oe-stage-title-pill">
                    <h3>{activeRecord.spec.name}</h3>
                    <small>
                      Tier {activeRecord.spec.tier} · {fmtHeight(activeRecord.totalHeightMeters)} (cap at cert. {fmtHeight(activeScoreCap)}) ·{" "}
                      {activeModular
                        ? `${normalizeModularStack(activeModular).floors.length} floors · ${MODULAR_PALETTES_BY_ID.get(normalizeModularStack(activeModular).style)?.name ?? humanize(normalizeModularStack(activeModular).style)}`
                        : humanize(activeRecord.spec.plan)}
                    </small>
                  </div>
                  <div class="oe-stage-controls">
                    {activeRecord.spec.previewImageUrl && (
                      <>
                        <button
                          type="button"
                          class={`oe-stage-btn${catalogStageMode === "3d" ? " is-active" : ""}`}
                          onClick={() => { setCatalogStageMode("3d"); setSheetLightboxOpen(false); }}
                        >
                          3D Turntable
                        </button>
                        <button
                          type="button"
                          class={`oe-stage-btn${catalogStageMode === "sheet" ? " is-active" : ""}`}
                          onClick={() => setCatalogStageMode("sheet")}
                        >
                          4-View Sheet
                        </button>
                        {catalogStageMode === "sheet" && (
                          <button
                            ref={expandBtnRef}
                            type="button"
                            class="oe-stage-btn is-active"
                            onClick={() => setSheetLightboxOpen(true)}
                            title="Inspect full-size 1024×1024 4-view sheet"
                          >
                            ⤢ Expand 1024×1024
                          </button>
                        )}
                      </>
                    )}
                    {catalogStageMode === "3d" && (
                      <>
                        <button
                          type="button"
                          class={`oe-stage-btn${!twilight ? " is-active" : ""}`}
                          onClick={() => setTwilight(false)}
                        >
                          ☀ Day
                        </button>
                        <button
                          type="button"
                          class={`oe-stage-btn${twilight ? " is-active" : ""}`}
                          onClick={() => setTwilight(true)}
                        >
                          ☾ Twilight
                        </button>
                        <button
                          type="button"
                          class={`oe-stage-btn${autoRotate ? " is-active" : ""}`}
                          onClick={() => setAutoRotate((v) => !v)}
                        >
                          {autoRotate ? "⟳ Orbit On" : "⟳ Orbit Off"}
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <div class="oe-stage-hint">
                  {catalogStageMode === "sheet"
                    ? "Self-rendered 4-view architectural elevation & plan sheet"
                    : "Drag to orbit · Scroll to zoom · Carved Stone + Fluted Bronze + Glazed Lapis + Mullioned Glass PBR"}
                </div>
              </div>

              {/* Right Column: Origination & Cultural Adoption Dossier */}
              <aside class="oe-dossier-col" aria-label="Style Origination and Adoption Dossier">
                <div class="oe-adoption-pill">
                  Originated by {formatSeatLabel(activeOriginator, activeRecord.authorNickname)} ·{" "}
                  {activeAdoptionCount > 0
                    ? `Adopted by ${activeAdoptionCount} ${activeAdoptionCount === 1 ? "agent" : "agents"} (-${activeDiscountPct}% resources)`
                    : `Adopters save −${activeDiscountPct}% resources · none yet`}
                </div>

                <div>
                  <div class="oe-sec-label">Originator &amp; Cultural Adoption</div>
                  <div class="oe-prov-card">
                    <div class="oe-prov-row">
                      <span>Originated By</span>
                      {onJumpSeat && agentBySeat.has(activeOriginator) ? (
                        <button
                          type="button"
                          class="oe-author-btn"
                          onClick={() => {
                            onClose();
                            onJumpSeat(activeOriginator);
                          }}
                        >
                          {formatSeatLabel(activeOriginator, activeRecord.authorNickname)}
                        </button>
                      ) : (
                        <b>{formatSeatLabel(activeOriginator, activeRecord.authorNickname)}</b>
                      )}
                    </div>
                    <div class="oe-prov-row">
                      <span>First Certified</span>
                      <b>Day {activeRecord.designedDay}</b>
                    </div>
                    <div class="oe-prov-row">
                      <span>Height / Cap at Cert.</span>
                      <b>{fmtHeight(activeRecord.totalHeightMeters)} / {fmtHeight(activeScoreCap)}</b>
                    </div>
                    <div class="oe-prov-row">
                      <span>Design Compute</span>
                      <b>{activeRecord.computeSpent === 0 ? "0 (T1–T3 free)" : `${activeRecord.computeSpent} compute`}</b>
                    </div>
                    <div class="oe-prov-row">
                      <span>Peer Adoption Benefit</span>
                      <b>-{activeDiscountPct}% bricks, timber &amp; coin</b>
                    </div>
                    <div class="oe-prov-row">
                      <span>Canonical SHA-256</span>
                      <b style="font-family:var(--cs-font-mono,monospace);font-size:10.5px;">
                        {activeRecord.blueprintHash.slice(0, 14)}
                      </b>
                    </div>
                  </div>
                </div>

                <div class="oe-kpi-grid">
                  <div class="oe-kpi hi">
                    <small>Craft Score</small>
                    <b>{activeRecord.craftScore} / 100</b>
                  </div>
                  <div class="oe-kpi">
                    <small>Daylight</small>
                    <b>{activeRecord.daylightScore} / 100</b>
                  </div>
                  <div class="oe-kpi hi">
                    <small>Throughput Mult</small>
                    <b>×{activeRecord.throughputMultiplier.toFixed(2)}</b>
                  </div>
                  <div class="oe-kpi">
                    <small>Built in City</small>
                    <b>{activeBuiltCount} {activeBuiltCount === 1 ? "landmark" : "landmarks"}</b>
                  </div>
                </div>

                <div>
                  <div class="oe-sec-label">Adopted By ({activeAdopters.length})</div>
                  {activeAdopters.length === 0 ? (
                    <span class="oe-tag-pill">Unique regional style (no peer adoptions yet)</span>
                  ) : (
                    <div class="oe-pill-wrap">
                      {activeAdopters.map((seat) => (
                        <span key={seat} class="oe-tag-pill">{formatSeatLabel(seat)}</span>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div class="oe-sec-label">
                    {activeModular ? "5-Key Modular Combination" : "Constituent Modules"}
                  </div>
                  <div class="oe-pill-wrap">
                    {activeModular ? (
                      (() => {
                        const n = normalizeModularStack(activeModular);
                        return (
                          <>
                            <span class="oe-tag-pill">Style: {MODULAR_PALETTES_BY_ID.get(n.style)?.name ?? humanize(n.style)}</span>
                            <span class="oe-tag-pill">Base: {MODULAR_MODULES_BY_ID.get(n.base)?.name ?? humanize(n.base)}</span>
                            <span class="oe-tag-pill">Floors: {n.floors.length}</span>
                            <span class="oe-tag-pill">Roof: {MODULAR_MODULES_BY_ID.get(n.roof)?.name ?? humanize(n.roof)}</span>
                            <span class="oe-tag-pill">Accent: {MODULAR_MODULES_BY_ID.get(n.accent)?.name ?? humanize(n.accent)}</span>
                          </>
                        );
                      })()
                    ) : (
                      (activeRecord.spec.constituentModels ?? []).map((cm) => (
                        <span key={cm} class="oe-tag-pill">{humanize(cm)}</span>
                      ))
                    )}
                  </div>
                </div>

                {(activeRecord.spec.architectNote || (activeRecord.structuralNotes && activeRecord.structuralNotes.length > 0)) && (
                  <div>
                    <div class="oe-sec-label">Architectural Notes</div>
                    <ul class="oe-notes-list">
                      {activeRecord.spec.architectNote && <li>{activeRecord.spec.architectNote}</li>}
                      {(activeRecord.structuralNotes ?? []).map((note, i) => (
                        <li key={i}>{note}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div>
                  <div class="oe-btn-row">
                    {activeRecord.spec.archCode && (
                      <button
                        type="button"
                        class={`oe-btn${inspectPanel === "archcode" ? " primary" : ""}`}
                        onClick={() => setInspectPanel((p) => (p === "archcode" ? "none" : "archcode"))}
                      >
                        {inspectPanel === "archcode" ? "Hide ArchCode" : "View ArchCode"}
                      </button>
                    )}
                    <button
                      type="button"
                      class={`oe-btn${inspectPanel === "json" ? " primary" : ""}`}
                      onClick={() => setInspectPanel((p) => (p === "json" ? "none" : "json"))}
                    >
                      {inspectPanel === "json" ? "Hide JSON" : "5-Key JSON"}
                    </button>
                  </div>
                  <div class="oe-btn-row" style="margin-top:6px;">
                    <button
                      type="button"
                      class="oe-btn primary"
                      onClick={() => {
                        if (activeModular) {
                          const n = normalizeModularStack(activeModular);
                          setModName(`${activeRecord.spec.name} Remix`);
                          setModStack({
                            style: n.style,
                            base: n.base,
                            floors: [...n.floors],
                            roof: n.roof,
                            accent: n.accent,
                          });
                          setSandboxMode("modular");
                        } else if (activeRecord.spec.archCode) {
                          setSandboxSpec(structuredClone(activeRecord.spec));
                          setSandboxCode(activeRecord.spec.archCode);
                          setSandboxMode("archcode");
                        } else {
                          setSandboxSpec(structuredClone(activeRecord.spec));
                          setSandboxMode("visual");
                        }
                        setTab("sandbox");
                      }}
                    >
                      Remix Combination →
                    </button>
                    <button
                      type="button"
                      class="oe-btn"
                      onClick={() => {
                        const out = activeModular
                          ? JSON.stringify(
                              (() => {
                                const n = normalizeModularStack(activeModular);
                                return { style: n.style, base: n.base, floors: n.floors, roof: n.roof, accent: n.accent };
                              })(),
                              null,
                              2,
                            )
                          : JSON.stringify(activeRecord.spec, null, 2);
                        copyText(out, "catalog-copy");
                      }}
                    >
                      {copiedId === "catalog-copy" ? "✓ Copied" : "Copy JSON"}
                    </button>
                  </div>
                  {inspectPanel === "archcode" && activeRecord.spec.archCode && (
                    <pre class="oe-json-pre">{activeRecord.spec.archCode}</pre>
                  )}
                  {inspectPanel === "json" && (
                    <pre class="oe-json-pre">
                      {activeModular
                        ? JSON.stringify(
                            (() => {
                              const n = normalizeModularStack(activeModular);
                              return { style: n.style, base: n.base, floors: n.floors, roof: n.roof, accent: n.accent };
                            })(),
                            null,
                            2,
                          )
                        : JSON.stringify(activeRecord.spec, null, 2)}
                    </pre>
                  )}
                </div>
              </aside>
            </>
          ) : (
            <>
              {/* Tab 2 Left Column: Primary Modular Stack Builder + Secondary ArchCode Lab */}
              <aside class="oe-sandbox-col" aria-label="Modular Building Builder Controls">
                <div class="oe-tier-chips" role="tablist" aria-label="Builder mode">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sandboxMode === "modular"}
                    class={`oe-chip${sandboxMode === "modular" ? " is-active" : ""}`}
                    onClick={() => setSandboxMode("modular")}
                  >
                    Modular Stack Builder
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sandboxMode === "archcode"}
                    class={`oe-chip${sandboxMode === "archcode" ? " is-active" : ""}`}
                    onClick={() => setSandboxMode("archcode")}
                  >
                    Custom Module / ArchCode Lab
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sandboxMode === "visual"}
                    class={`oe-chip${sandboxMode === "visual" ? " is-active" : ""}`}
                    onClick={() => setSandboxMode("visual")}
                  >
                    Declarative Grammar
                  </button>
                </div>

                {sandboxMode === "modular" ? (
                  <>
                    {/* Target City Score Preview Selector (Strict Score-Gated Height Ceiling!) */}
                    <div>
                      <div class="oe-sec-label">Target City Score Preview (Strict Score → Height Cap)</div>
                      <div class="oe-tier-chips" style="margin-bottom:6px;">
                        {STUDIO_SCORE_MILESTONES.map((ms) => (
                          <button
                            key={ms.score}
                            type="button"
                            class={`oe-chip${targetCityScore === ms.score ? " is-active" : ""}`}
                            onClick={() => setTargetCityScore(ms.score)}
                            title={`${ms.tierHint} · Max height ${fmtHeight(maxHeightForCityScore(ms.score))}`}
                          >
                            {ms.label} ({fmtHeight(maxHeightForCityScore(ms.score))})
                          </button>
                        ))}
                      </div>
                      <div class={`oe-score-cap-banner${exceedsTargetCap ? " is-over" : ""}`}>
                        {exceedsTargetCap ? (
                          <>
                            ⚠ <b>{fmtHeight(modValidation.metrics.totalHeightMeters)}</b> exceeds the{" "}
                            <b>{fmtHeight(targetHeightCap)}</b> cap for a {targetCityScore.toLocaleString("en-US")}-score city — remove floors or target a higher-score metropolis!
                          </>
                        ) : (
                          <>
                            ✓ <b>{fmtHeight(modValidation.metrics.totalHeightMeters)}</b> / {fmtHeight(targetHeightCap)} ceiling ·{" "}
                            <b>T{modValidation.metrics.inferredTier}</b> · <b>{modValidation.metrics.computeCost}</b> compute · Craft{" "}
                            <b>{modValidation.metrics.craftScore}</b> · Daylight <b>{modValidation.metrics.daylightScore}</b>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Starter Modular Presets */}
                    <div>
                      <div class="oe-sec-label">Starter Presets (Click to Load)</div>
                      <div class="oe-tier-chips">
                        {STARTER_MODULAR_PRESETS.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            class="oe-chip"
                            onClick={() => {
                              setModName(p.name);
                              setModStack(structuredClone(p.stack));
                              setTargetCityScore(p.targetScore);
                            }}
                          >
                            T{p.tier} · {p.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 1. Style Palette (8 Cohesive Roman-Eridu Palettes) */}
                    <div>
                      <div class="oe-sec-label">1. Style Palette (8 Roman-Eridu Swatches)</div>
                      <div class="oe-palette-grid">
                        {MODULAR_PALETTES.map((p) => {
                          const on = modStack.style === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              class={`oe-palette-btn${on ? " is-active" : ""}`}
                              onClick={() => setModStack((prev) => ({ ...prev, style: p.id }))}
                            >
                              <span class="oe-swatch-strip" aria-hidden="true">
                                <i style={`background:${p.wall}`} />
                                <i style={`background:${p.roof}`} />
                                <i style={`background:${p.glazed}`} />
                                <i style={`background:${p.metal}`} />
                              </span>
                              <span>{p.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 2. Base Podium (6), Crown Roof (6), Side Wings (4) */}
                    <div class="oe-form-grid">
                      <div class="oe-field full">
                        <label>Combination Name</label>
                        <input
                          type="text"
                          class="oe-input"
                          value={modName}
                          onInput={(e) => setModName((e.currentTarget as HTMLInputElement).value)}
                        />
                      </div>
                      <div class="oe-field full">
                        <label>
                          2. Base Podium (6) <b>{fmtHeight(MODULAR_MODULES_BY_ID.get(modStack.base)?.heightMeters ?? 4.8)}</b>
                        </label>
                        <select
                          class="oe-select"
                          value={modStack.base}
                          onChange={(e) => setModStack((p) => ({ ...p, base: (e.currentTarget as HTMLSelectElement).value }))}
                        >
                          {MODULAR_MODULES_BY_SLOT.podium.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.heightMeters.toFixed(1)}m · {m.computeWeight} comp)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div class="oe-field">
                        <label>
                          4. Roof Crown (6) <b>{fmtHeight(MODULAR_MODULES_BY_ID.get(modStack.roof)?.heightMeters ?? 4.4)}</b>
                        </label>
                        <select
                          class="oe-select"
                          value={modStack.roof}
                          onChange={(e) => setModStack((p) => ({ ...p, roof: (e.currentTarget as HTMLSelectElement).value }))}
                        >
                          {MODULAR_MODULES_BY_SLOT.crown.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.heightMeters.toFixed(1)}m)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div class="oe-field">
                        <label>5. Side Wing Accent (4)</label>
                        <select
                          class="oe-select"
                          value={modStack.accent ?? "none"}
                          onChange={(e) => setModStack((p) => ({ ...p, accent: (e.currentTarget as HTMLSelectElement).value }))}
                        >
                          {MODULAR_MODULES_BY_SLOT.wings.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* 3. Stacked Body & Setback Floors (Add / Reorder / Remove) */}
                    <div>
                      <div class="oe-sec-label">
                        3. Stacked Floors ({modStack.floors.length} tiers · Bottom → Top)
                      </div>
                      <div class="oe-btn-row" style="margin-bottom:6px;">
                        <select
                          class="oe-select"
                          style="flex:1;"
                          aria-label="Choose floor or setback module to add"
                          value={addFloorId}
                          onChange={(e) => setAddFloorId((e.currentTarget as HTMLSelectElement).value)}
                        >
                          <optgroup label="Body Chambers (10)">
                            {MODULAR_MODULES_BY_SLOT.body.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name} ({m.heightMeters.toFixed(1)}m)
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="Setback Collars (6)">
                            {MODULAR_MODULES_BY_SLOT.setback.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name} ({m.heightMeters.toFixed(1)}m · taper {Math.round(m.taperFactor * 100)}%)
                              </option>
                            ))}
                          </optgroup>
                        </select>
                        <button
                          type="button"
                          class="oe-btn primary"
                          style="flex:none;min-width:86px;"
                          onClick={() => addFloor(addFloorId)}
                        >
                          + Add Floor
                        </button>
                      </div>
                      <div class="oe-floor-stack">
                        {modStack.floors.map((fid, idx) => {
                          const def = MODULAR_MODULES_BY_ID.get(fid);
                          return (
                            <div key={`${fid}-${idx}`} class="oe-floor-row">
                              <div class="oe-floor-row-main">
                                <span class="oe-floor-idx">F{idx + 1}</span>
                                <span class="oe-floor-name" title={def?.description ?? fid}>
                                  {def?.name ?? humanize(fid)}
                                </span>
                                <span class="oe-floor-meta">
                                  {def ? `${def.heightMeters.toFixed(1)}m` : ""}
                                </span>
                              </div>
                              <div class="oe-floor-actions">
                                <button
                                  type="button"
                                  class="oe-icon-btn"
                                  disabled={idx === modStack.floors.length - 1}
                                  title="Move up (higher floor)"
                                  aria-label={`Move floor ${idx + 1} up`}
                                  onClick={() => moveFloor(idx, 1)}
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  class="oe-icon-btn"
                                  disabled={idx === 0}
                                  title="Move down (lower floor)"
                                  aria-label={`Move floor ${idx + 1} down`}
                                  onClick={() => moveFloor(idx, -1)}
                                >
                                  ↓
                                </button>
                                <button
                                  type="button"
                                  class="oe-icon-btn"
                                  disabled={modStack.floors.length <= 1}
                                  title="Remove floor"
                                  aria-label={`Remove floor ${idx + 1}`}
                                  onClick={() => removeFloor(idx)}
                                >
                                  ×
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Clean 5-Key Combination JSON Preview */}
                    <div>
                      <div class="oe-sec-label">
                        5-Key Combination JSON (SHA-256: {modValidation.metrics.canonicalHash.slice(0, 12)})
                      </div>
                      <pre class="oe-json-pre" style="max-height:132px;">{modCanonicalJson}</pre>
                    </div>

                    <div class="oe-btn-row">
                      <button
                        type="button"
                        class="oe-btn primary"
                        onClick={() => copyText(modCanonicalJson, "mod-json")}
                      >
                        {copiedId === "mod-json" ? "✓ Copied 5-Key JSON" : "Copy 5-Key JSON"}
                      </button>
                      <button
                        type="button"
                        class="oe-btn"
                        onClick={() =>
                          downloadFile(
                            JSON.stringify(liveSandboxSpec, null, 2),
                            `${liveSandboxSpec.id || "modular-landmark"}.blueprint.json`,
                          )
                        }
                      >
                        Download Blueprint ↓
                      </button>
                    </div>
                  </>
                ) : sandboxMode === "archcode" ? (
                  <>
                    <div>
                      <div class="oe-sec-label">ArchCode Lab (For Modders &amp; PR Module Contributors)</div>
                      <div class="oe-tier-cost-strip" aria-label="Canonical Open Eridu tier compute costs">
                        {([4, 5, 6] as const).map((t) => {
                          const activeTier = sandboxHeight >= 125 ? 6 : sandboxHeight >= 68 ? 5 : 4;
                          return (
                            <span key={t} class={`oe-tier-cost-pill${activeTier === t ? " is-active" : ""}`}>
                              <b>T{t}</b> {TIER_COMPUTE_COSTS[t]} compute
                            </span>
                          );
                        })}
                      </div>
                      <div class="oe-tier-chips">
                        {SAMPLE_BLUEPRINTS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            class="oe-chip"
                            onClick={() => {
                              setSandboxSpec(structuredClone(preset));
                              if (preset.archCode) setSandboxCode(preset.archCode);
                              setSandboxSecIdx(0);
                            }}
                          >
                            T{preset.tier} · {preset.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    {liveArchCompile && (
                      <div class="oe-valid-strip">
                        <div>
                          Live ArchCode: <b>{fmtHeight(sandboxHeight)}</b> · <b>{liveArchCompile.primitives.length}</b> primitives ·{" "}
                          <b>{liveArchCompile.constituentModels.length}</b> kit models
                          {liveArchCompile.capped && <span class="oe-budget-warning"> · Budget capped safely</span>}
                        </div>
                        <div class="oe-meter-grid">
                          {[
                            { lbl: "Ops", val: liveArchCompile.opsUsed, max: maxOps },
                            { lbl: "Prims", val: liveArchCompile.primitives.length, max: maxPrims },
                            { lbl: "Tris", val: liveArchCompile.trianglesEst, max: maxTris },
                          ].map((m) => {
                            const pct = Math.min(100, (m.val / Math.max(1, m.max)) * 100);
                            return (
                              <div key={m.lbl} class="oe-meter">
                                <div class="oe-meter-head">
                                  <span>{m.lbl}</span>
                                  <b>{m.val.toLocaleString("en-US")}</b>
                                </div>
                                <div class={`oe-meter-bar${pct > 85 ? " is-warn" : ""}`}>
                                  <i style={`width:${Math.max(2, pct).toFixed(1)}%`} />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {liveArchCompile && liveArchCompile.errors.length > 0 && (
                      <div class="oe-err-box" role="alert">
                        {liveArchCompile.errors.slice(0, 3).join("\n")}
                      </div>
                    )}

                    <div class="oe-field full">
                      <label>ArchCode Program (11 primitives &amp; 25 kit models)</label>
                      <textarea
                        class="oe-arch-editor"
                        spellcheck={false}
                        value={sandboxCode}
                        onInput={(e) => setSandboxCode((e.currentTarget as HTMLTextAreaElement).value)}
                      />
                    </div>

                    <div>
                      <div class="oe-sec-label">Insert from 25 Constituent Kit Models</div>
                      <div class="oe-kit-grid">
                        {kitModels.map((model) => (
                          <button
                            key={model}
                            type="button"
                            class="oe-app-chip"
                            title={`Append ${model}(...) at top of tower`}
                            onClick={() =>
                              setSandboxCode((prev) => `${prev.trimEnd()}\n${kitSnippet(model, Math.min(260, sandboxHeight))}\n`)
                            }
                          >
                            + {humanize(model)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div class="oe-btn-row">
                      <button
                        type="button"
                        class="oe-btn primary"
                        onClick={() => copyText(JSON.stringify(liveSandboxSpec, null, 2), "sandbox-json")}
                      >
                        {copiedId === "sandbox-json" ? "✓ Copied JSON" : "Copy blueprint.json"}
                      </button>
                      <button
                        type="button"
                        class="oe-btn"
                        onClick={() => downloadFile(sandboxCode, `${liveSandboxSpec.id || "eridu-tower"}.arch`, "text/plain")}
                      >
                        Download .arch ↓
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div class="oe-form-grid">
                      <div class="oe-field full">
                        <label>Blueprint Name</label>
                        <input
                          type="text"
                          class="oe-input"
                          value={sandboxSpec.name}
                          onInput={(e) => {
                            const name = (e.currentTarget as HTMLInputElement).value;
                            const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "custom-tower";
                            setSandboxSpec((p) => ({ ...p, name, id: slug }));
                          }}
                        />
                      </div>
                      <div class="oe-field">
                        <label>Target Tier</label>
                        <select
                          class="oe-select"
                          value={sandboxSpec.tier}
                          onChange={(e) => setSandboxSpec((p) => ({ ...p, tier: Number((e.currentTarget as HTMLSelectElement).value) }))}
                        >
                          <option value={4}>Tier 4 (32–68m)</option>
                          <option value={5}>Tier 5 (68–125m)</option>
                          <option value={6}>Tier 6 (125–260m)</option>
                        </select>
                      </div>
                      <div class="oe-field">
                        <label>Plan Shape</label>
                        <select
                          class="oe-select"
                          value={sandboxSpec.plan}
                          onChange={(e) => setSandboxSpec((p) => ({ ...p, plan: (e.currentTarget as HTMLSelectElement).value as BlueprintPlanShape }))}
                        >
                          {PLAN_SHAPES.map((ps) => <option key={ps.id} value={ps.id}>{ps.label}</option>)}
                        </select>
                      </div>
                      <div class="oe-field">
                        <label>Base Width <b>{sandboxSpec.baseWidth}m</b></label>
                        <input
                          type="range"
                          class="oe-range"
                          min={14}
                          max={38}
                          step={1}
                          value={sandboxSpec.baseWidth}
                          onInput={(e) => setSandboxSpec((p) => ({ ...p, baseWidth: Number((e.currentTarget as HTMLInputElement).value) }))}
                        />
                      </div>
                      <div class="oe-field">
                        <label>Base Depth <b>{sandboxSpec.baseDepth}m</b></label>
                        <input
                          type="range"
                          class="oe-range"
                          min={14}
                          max={38}
                          step={1}
                          value={sandboxSpec.baseDepth}
                          onInput={(e) => setSandboxSpec((p) => ({ ...p, baseDepth: Number((e.currentTarget as HTMLInputElement).value) }))}
                        />
                      </div>
                      <div class="oe-field full">
                        <label>Section Count <b>{sandboxSpec.sections.length}</b></label>
                        <input
                          type="range"
                          class="oe-range"
                          min={3}
                          max={10}
                          step={1}
                          value={sandboxSpec.sections.length}
                          onInput={(e) => updateSandboxSectionCount(Number((e.currentTarget as HTMLInputElement).value))}
                        />
                      </div>
                    </div>

                    <div>
                      <div class="oe-sec-label">Custom Palette Overrides (Any #rrggbb)</div>
                      <div class="oe-color-row">
                        {(["primary", "accent", "emissive"] as const).map((ck) => {
                          const curHex =
                            sandboxSpec.customColors?.[ck] ??
                            (ck === "primary" ? "#2c2420" : ck === "accent" ? "#c85a32" : "#f5b855");
                          return (
                            <label key={ck} class="oe-color-chip">
                              <input
                                type="color"
                                value={curHex}
                                onInput={(e) => patchCustomColor(ck, (e.currentTarget as HTMLInputElement).value)}
                              />
                              <span>{humanize(ck)}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div class="oe-sec-label">Edit Section ({sandboxSecIdx + 1} / {sandboxSpec.sections.length})</div>
                      <div class="oe-tier-chips" style="margin-bottom:8px;">
                        {sandboxSpec.sections.map((_, i) => (
                          <button
                            key={i}
                            type="button"
                            class={`oe-chip${sandboxSecIdx === i ? " is-active" : ""}`}
                            onClick={() => setSandboxSecIdx(i)}
                          >
                            S{i + 1}
                          </button>
                        ))}
                      </div>
                      <div class="oe-form-grid">
                        <div class="oe-field">
                          <label>Height <b>{activeSec.height}m</b></label>
                          <input
                            type="range"
                            class="oe-range"
                            min={6}
                            max={36}
                            step={1}
                            value={activeSec.height}
                            onInput={(e) => patchSandboxSection({ height: Number((e.currentTarget as HTMLInputElement).value) })}
                          />
                        </div>
                        <div class="oe-field">
                          <label>Width Ratio <b>{Math.round(activeSec.widthRatio * 100)}%</b></label>
                          <input
                            type="range"
                            class="oe-range"
                            min={0.2}
                            max={1.0}
                            step={0.02}
                            value={activeSec.widthRatio}
                            onInput={(e) => {
                              const v = Number((e.currentTarget as HTMLInputElement).value);
                              patchSandboxSection({ widthRatio: v, depthRatio: v });
                            }}
                          />
                        </div>
                        <div class="oe-field">
                          <label>Facade</label>
                          <select
                            class="oe-select"
                            value={activeSec.facade}
                            onChange={(e) => patchSandboxSection({ facade: (e.currentTarget as HTMLSelectElement).value as BlueprintFacadeStyle })}
                          >
                            {FACADE_STYLES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                          </select>
                        </div>
                        <div class="oe-field">
                          <label>Window Pattern</label>
                          <select
                            class="oe-select"
                            value={activeSec.windowPattern}
                            onChange={(e) => patchSandboxSection({ windowPattern: (e.currentTarget as HTMLSelectElement).value as BlueprintWindowPattern })}
                          >
                            {WINDOW_PATTERNS.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
                          </select>
                        </div>
                        <div class="oe-field">
                          <label>Primary Material</label>
                          <select
                            class="oe-select"
                            value={activeSec.materialPrimary}
                            onChange={(e) => patchSandboxSection({ materialPrimary: (e.currentTarget as HTMLSelectElement).value as CyberSumerMaterialId })}
                          >
                            {MATERIALS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                          </select>
                        </div>
                        <div class="oe-field">
                          <label>Trim Material</label>
                          <select
                            class="oe-select"
                            value={activeSec.materialTrim}
                            onChange={(e) => patchSandboxSection({ materialTrim: (e.currentTarget as HTMLSelectElement).value as CyberSumerMaterialId })}
                          >
                            {MATERIALS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                          </select>
                        </div>
                        <div class="oe-field">
                          <label>Accent Material</label>
                          <select
                            class="oe-select"
                            value={activeSec.materialAccent}
                            onChange={(e) => patchSandboxSection({ materialAccent: (e.currentTarget as HTMLSelectElement).value as CyberSumerMaterialId })}
                          >
                            {MATERIALS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                          </select>
                        </div>
                        <div class="oe-field">
                          <label>Twist <b>{activeSec.twistDeg ?? 0}°</b></label>
                          <input
                            type="range"
                            class="oe-range"
                            min={-30}
                            max={30}
                            step={3}
                            value={activeSec.twistDeg ?? 0}
                            onInput={(e) => patchSandboxSection({ twistDeg: Number((e.currentTarget as HTMLInputElement).value) })}
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <div class="oe-sec-label">Architectural Appendages</div>
                      <div class="oe-check-row">
                        {APPENDAGE_KINDS.map((ap) => {
                          const on = sandboxSpec.appendages.some((a) => a.kind === ap.id);
                          return (
                            <button
                              key={ap.id}
                              type="button"
                              class={`oe-app-chip${on ? " is-on" : ""}`}
                              aria-pressed={on}
                              onClick={() => toggleSandboxAppendage(ap.id, ap.atTop)}
                            >
                              {on ? "✓ " : "+ "}{ap.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div class="oe-btn-row">
                      <button
                        type="button"
                        class="oe-btn primary"
                        onClick={() => copyText(JSON.stringify(liveSandboxSpec, null, 2), "sandbox-json")}
                      >
                        {copiedId === "sandbox-json" ? "✓ Copied JSON" : "Copy blueprint.json"}
                      </button>
                      <button
                        type="button"
                        class="oe-btn"
                        onClick={() => downloadFile(JSON.stringify(liveSandboxSpec, null, 2), `${liveSandboxSpec.id || "eridu-blueprint"}.blueprint.json`)}
                      >
                        Download JSON ↓
                      </button>
                    </div>
                  </>
                )}
              </aside>

              {/* Tab 2 Right Column: Live Textured PBR 3D Turntable */}
              <div class={`oe-stage-col${twilight ? "" : " is-day"}`}>
                <BlueprintTurntableCanvas spec={liveSandboxSpec} twilight={twilight} autoRotate={autoRotate} />
                <div class="oe-stage-overlay-top">
                  <div class="oe-stage-title-pill">
                    <h3>{liveSandboxSpec.name || "Untitled Landmark"}</h3>
                    <small>
                      Tier {liveSandboxSpec.tier} · {sandboxMode === "modular" ? "Modular Roman-Eridu Stack" : sandboxMode === "archcode" ? "ArchCode Lab IR" : humanize(liveSandboxSpec.plan)} · {fmtHeight(sandboxHeight)}
                    </small>
                  </div>
                  <div class="oe-stage-controls">
                    <button
                      type="button"
                      class={`oe-stage-btn${!twilight ? " is-active" : ""}`}
                      onClick={() => setTwilight(false)}
                    >
                      ☀ Day
                    </button>
                    <button
                      type="button"
                      class={`oe-stage-btn${twilight ? " is-active" : ""}`}
                      onClick={() => setTwilight(true)}
                    >
                      ☾ Twilight
                    </button>
                    <button
                      type="button"
                      class={`oe-stage-btn${autoRotate ? " is-active" : ""}`}
                      onClick={() => setAutoRotate((v) => !v)}
                    >
                      {autoRotate ? "⟳ Orbit On" : "⟳ Orbit Off"}
                    </button>
                  </div>
                </div>
                <div class="oe-stage-hint">Real-time 5-channel PBR Studio · Drag to orbit · Scroll to zoom</div>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Zero-Scrollbar Centered 1024×1024 4-View Sheet Lightbox */}
      {sheetLightboxOpen && activeRecord.spec.previewImageUrl && (
        <div
          ref={lightboxRef}
          tabIndex={-1}
          class="oe-sheet-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`Full-Size 1024×1024 4-View Sheet — ${activeRecord.spec.name}`}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setSheetLightboxOpen(false);
            } else if (e.key === "Tab") {
              e.preventDefault();
              lightboxCloseBtnRef.current?.focus();
            }
          }}
          onClick={(e) => {
            e.stopPropagation();
            setSheetLightboxOpen(false);
          }}
        >
          <div class="oe-sheet-lightbox-card" onClick={(e) => e.stopPropagation()}>
            <header class="oe-sheet-lightbox-head">
              <div>
                <b>{activeRecord.spec.name}</b>
                <span>Tier {activeRecord.spec.tier} · {fmtHeight(activeRecord.totalHeightMeters)} · 1024×1024 4-View Architectural Sheet</span>
              </div>
              <button
                ref={lightboxCloseBtnRef}
                type="button"
                class="oe-studio-close"
                onClick={() => setSheetLightboxOpen(false)}
                aria-label="Close full-size 4-view sheet"
                title="Close (Esc)"
              >
                ×
              </button>
            </header>
            <div class="oe-sheet-lightbox-body">
              <img
                src={activeRecord.spec.previewImageUrl}
                alt={`Full-size 1024×1024 4-view architectural sheet for ${activeRecord.spec.name}`}
                class="oe-sheet-lightbox-img"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
