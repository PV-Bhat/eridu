/**
 * OpenERiDU — Shared Survey Plate & Relief Scale Uniform Contract (`stage/stage-flatten.ts`)
 *
 * Defines the single shared `StageFlattenUniforms` object injected into EVERY
 * architecture material at creation time so toggling any lens or Curtain
 * triggers ZERO shader recompiles (`Δprograms = 0`), while preserving river,
 * bridges, citadel silhouette, roads and roof hue on a warm limestone (light)
 * or navy slate (dark) survey plate.
 */

import { Color, Vector2 } from "three";
import { STAGE_DEFAULT_RIPPLE_RADIUS, STAGE_RIPPLE_LAG } from "./stage-transition";

/** Relief scale identifier passed via `uStageLocalCapScale`: ordinary urban buildings scale to 50% height. */
export const STAGE_CAP_ORDINARY = 1.0;

/** Relief scale identifier passed via `uStageLocalCapScale`: Citadel, Harbor & stepped landmarks scale to 70% height. */
export const STAGE_CAP_LANDMARK = 2.0;

/** Target vertical relief multiplier for ordinary buildings on the survey plate (50% linear scale, never clamped). */
export const STAGE_RELIEF_SCALE_ORDINARY = 0.5;

/** Target vertical relief multiplier for Citadel and Harbor landmarks on the survey plate (70% linear scale). */
export const STAGE_RELIEF_SCALE_LANDMARK = 0.7;

/**
 * Deterministic vertical separation step (`+0.004u * layerRank`) applied on the survey plate
 * to prevent coplanar z-fighting across terrain/pads/plinths/relief/roads.
 */
export const STAGE_LAYER_LIFT_STEP = 0.004;

export const STAGE_LAYER_RANK = {
  terrain: 0,
  pads: 1,
  plinths: 2,
  relief: 3,
  roads: 4,
} as const;

export type StageLayerRankName = keyof typeof STAGE_LAYER_RANK;

export function stageLayerLiftOffset(rank: StageLayerRankName | number): number {
  const r = typeof rank === "number" ? rank : STAGE_LAYER_RANK[rank];
  return Math.max(0, r) * STAGE_LAYER_LIFT_STEP;
}

export type StagePlateTheme = "light" | "dark";

export interface StagePlatePalette {
  readonly bg: number;
  readonly ground: number;
  readonly parcel: number;
  readonly road: number;
  readonly reliefTop: number;
  readonly parcelEdge: number;
  readonly roofBase: number;
  readonly roofHueKeep: number;
  readonly water: number;
  readonly bridge: number;
  readonly trees: number;
  readonly treeMix: number;
  readonly ink: number;
}

export interface StagePlateCssPalette {
  readonly bg: string;
  readonly ground: string;
  readonly parcel: string;
  readonly road: string;
  readonly reliefTop: string;
  readonly parcelEdge: string;
  readonly roofBase: string;
  readonly water: string;
  readonly bridge: string;
  readonly trees: string;
  readonly ink: string;
}

/**
 * Warm limestone survey plate palette (Light theme — Blueprint §1.2).
 * Tonal order: water (#abbdc1) < road (#c6b79c) < ground (#ddd2bd) < building top (#ece4d4).
 */
export const STAGE_PLATE_LIGHT: StagePlatePalette = {
  bg: 0xe9e1d2,
  ground: 0xddd2bd,
  parcel: 0xe4dac8,
  road: 0xc6b79c,
  reliefTop: 0xece4d4,
  parcelEdge: 0xc9bca4,
  roofBase: 0xe0cfba,
  roofHueKeep: 0.22,
  water: 0xabbdc1,
  bridge: 0xece4d4,
  trees: 0xbcc0a4,
  treeMix: 0.7,
  ink: 0x1b2133,
} as const;

/**
 * Navy slate survey plate palette (Dark theme — Blueprint §1.2).
 */
export const STAGE_PLATE_DARK: StagePlatePalette = {
  bg: 0x151c2c,
  ground: 0x1b2335,
  parcel: 0x1f2940,
  road: 0x2c3752,
  reliefTop: 0x34405c,
  parcelEdge: 0x28324a,
  roofBase: 0x303b55,
  roofHueKeep: 0.15,
  water: 0x0f1c30,
  bridge: 0x3e4d70,
  trees: 0x26344a,
  treeMix: 1.0,
  ink: 0xf3ede6,
} as const;

export const STAGE_PLATE_PALETTES: Readonly<Record<StagePlateTheme, StagePlatePalette>> = {
  light: STAGE_PLATE_LIGHT,
  dark: STAGE_PLATE_DARK,
} as const;

export const STAGE_PLATE_CSS: Readonly<Record<StagePlateTheme, StagePlateCssPalette>> = {
  light: {
    bg: "#e9e1d2",
    ground: "#ddd2bd",
    parcel: "#e4dac8",
    road: "#c6b79c",
    reliefTop: "#ece4d4",
    parcelEdge: "#c9bca4",
    roofBase: "#e0cfba",
    water: "#abbdc1",
    bridge: "#ece4d4",
    trees: "#bcc0a4",
    ink: "#1b2133",
  },
  dark: {
    bg: "#151c2c",
    ground: "#1b2335",
    parcel: "#1f2940",
    road: "#2c3752",
    reliefTop: "#34405c",
    parcelEdge: "#28324a",
    roofBase: "#303b55",
    water: "#0f1c30",
    bridge: "#3e4d70",
    trees: "#26344a",
    ink: "#f3ede6",
  },
} as const;

/**
 * Backward-compatible alias pointing to the Warm Limestone light survey plate (§1.2).
 */
export const STAGE_PORCELAIN_PALETTE = {
  bg: STAGE_PLATE_LIGHT.bg,
  ground: STAGE_PLATE_LIGHT.ground,
  reliefTop: STAGE_PLATE_LIGHT.reliefTop,
  parcelEdge: STAGE_PLATE_LIGHT.parcelEdge,
  water: STAGE_PLATE_LIGHT.water,
  ink: STAGE_PLATE_LIGHT.ink,
} as const;

export const STAGE_PORCELAIN_CSS = {
  bg: STAGE_PLATE_CSS.light.bg,
  ground: STAGE_PLATE_CSS.light.ground,
  reliefTop: STAGE_PLATE_CSS.light.reliefTop,
  parcelEdge: STAGE_PLATE_CSS.light.parcelEdge,
  water: STAGE_PLATE_CSS.light.water,
  ink: STAGE_PLATE_CSS.light.ink,
} as const;

export interface StageFlattenUniforms {
  /** Master stage phase ∈ [0, 1] (`0` = city, `1.0` = any non-City lens). */
  uStage: { value: number };
  /** Relief scale track ∈ [0, 1] (0–420 ms cubic ease-in-out). */
  uStageFlatten: { value: number };
  /** Survey plate colour blend track ∈ [0, 1] (0–420 ms cubic ease-in-out). */
  uStageWhiteout: { value: number };
  /** World-space camera focus `(x, z)` driving the radial ripple wavefront. */
  uStageFocusXZ: { value: Vector2 };
  /** Radial ripple sweep radius `R` in world units. */
  uStageRippleRadius: { value: number };
  /** Radial ripple lag (`0..0.25`). */
  uStageRippleLag: { value: number };
  /** Global relief identifier scale (1.0 ordinary -> 50% height; >1.5 landmark -> 70% height). */
  uStageCapH: { value: number };
  /** Shader-side shadow suppression (kept 0.0 so sun shadows stay active at 45% strength). */
  uStageDisableShadows: { value: number };
  /** Deferred shadow bake fade-in (`0 -> 1`). */
  uShadowFade: { value: number };
  /** Survey plate building top face colour (`#ece4d4` light / `#34405c` dark). */
  uStageReliefTopCol: { value: Color };
  /** Survey plate building shaded side colour (`#c9bca4` light / `#28324a` dark). */
  uStageParcelEdgeCol: { value: Color };
  /** Survey plate terrain & open ground colour (`#ddd2bd` light / `#1b2335` dark). */
  uStageGroundCol: { value: Color };
  /** Survey plate water colour (`#abbdc1` light / `#0f1c30` dark). */
  uStageWaterCol: { value: Color };
  /** Survey plate parcels & pads colour (`#e4dac8` light / `#1f2940` dark). */
  uStageParcelCol: { value: Color };
  /** Survey plate road colour (`#c6b79c` light / `#2c3752` dark). */
  uStageRoadCol: { value: Color };
  /** Survey plate roof base colour (`#e0cfba` light / `#303b55` dark). */
  uStageRoofBaseCol: { value: Color };
  /** Fraction of own roof hue retained on the survey plate (`0.22` light / `0.15` dark). */
  uStageRoofHueKeep: { value: number };
  /** Survey plate bridges & quays colour (`#ece4d4` light / `#3e4d70` dark). */
  uStageBridgeCol: { value: Color };
  /** Survey plate tree foliage colour (`#bcc0a4` light / `#26344a` dark). */
  uStageTreeCol: { value: Color };
  /** Survey plate tree blend strength (`0.70` light / `1.0` dark). */
  uStageTreeMix: { value: number };
  /** Survey plate sky & distance haze colour (`#e9e1d2` light / `#151c2c` dark). */
  uStageBgCol: { value: Color };
}

export function createStageFlattenUniforms(theme: StagePlateTheme = "light"): StageFlattenUniforms {
  const pal = STAGE_PLATE_PALETTES[theme];
  return {
    uStage: { value: 0.0 },
    uStageFlatten: { value: 0.0 },
    uStageWhiteout: { value: 0.0 },
    uStageFocusXZ: { value: new Vector2(0, 0) },
    uStageRippleRadius: { value: STAGE_DEFAULT_RIPPLE_RADIUS },
    uStageRippleLag: { value: STAGE_RIPPLE_LAG },
    uStageCapH: { value: STAGE_CAP_ORDINARY },
    uStageDisableShadows: { value: 0.0 },
    uShadowFade: { value: 1.0 },
    uStageReliefTopCol: { value: new Color(pal.reliefTop) },
    uStageParcelEdgeCol: { value: new Color(pal.parcelEdge) },
    uStageGroundCol: { value: new Color(pal.ground) },
    uStageWaterCol: { value: new Color(pal.water) },
    uStageParcelCol: { value: new Color(pal.parcel) },
    uStageRoadCol: { value: new Color(pal.road) },
    uStageRoofBaseCol: { value: new Color(pal.roofBase) },
    uStageRoofHueKeep: { value: pal.roofHueKeep },
    uStageBridgeCol: { value: new Color(pal.bridge) },
    uStageTreeCol: { value: new Color(pal.trees) },
    uStageTreeMix: { value: pal.treeMix },
    uStageBgCol: { value: new Color(pal.bg) },
  };
}

/** Updates all colour/mix uniforms on `StageFlattenUniforms` to the Light or Dark survey plate palette. */
export function applyStagePlateTheme(uniforms: StageFlattenUniforms, theme: StagePlateTheme): void {
  const pal = STAGE_PLATE_PALETTES[theme];
  uniforms.uStageReliefTopCol.value.setHex(pal.reliefTop);
  uniforms.uStageParcelEdgeCol.value.setHex(pal.parcelEdge);
  uniforms.uStageGroundCol.value.setHex(pal.ground);
  uniforms.uStageWaterCol.value.setHex(pal.water);
  uniforms.uStageParcelCol.value.setHex(pal.parcel);
  uniforms.uStageRoadCol.value.setHex(pal.road);
  uniforms.uStageRoofBaseCol.value.setHex(pal.roofBase);
  uniforms.uStageRoofHueKeep.value = pal.roofHueKeep;
  uniforms.uStageBridgeCol.value.setHex(pal.bridge);
  uniforms.uStageTreeCol.value.setHex(pal.trees);
  uniforms.uStageTreeMix.value = pal.treeMix;
  uniforms.uStageBgCol.value.setHex(pal.bg);
}

/**
 * Pure CPU mirror of the survey plate relief scale law:
 * Ordinary buildings scale linearly to 50% of their height; landmarks scale to 70%
 * (never clamped to a cap so district silhouettes survive intact).
 */
export function reliefScaleForCap(cap: number = STAGE_CAP_ORDINARY): number {
  return cap > 1.5 ? STAGE_RELIEF_SCALE_LANDMARK : STAGE_RELIEF_SCALE_ORDINARY;
}

/**
 * Pure CPU mirror of the plate relief height:
 *   `H_plate = H * (cap > 1.5 ? 0.70 : 0.50)`
 * Kept exported under `softCapHeight` for backward compatibility.
 */
export function softCapHeight(height: number, cap: number = STAGE_CAP_ORDINARY): number {
  if (!Number.isFinite(height) || height <= 0) return Math.min(0, height || 0);
  return height * reliefScaleForCap(cap);
}

/**
 * Evaluates effective relief height at flatten progress `t ∈ [0, 1]`.
 * Linear blend between full height `H` and scaled plate height `H * reliefScale`.
 */
export function evalStageCompressedHeight(
  height: number,
  flattenT: number,
  cap: number = STAGE_CAP_ORDINARY,
): number {
  if (!Number.isFinite(height) || height <= 0) return height || 0;
  const t = flattenT <= 0 ? 0 : flattenT >= 1 ? 1 : flattenT;
  const scaled = softCapHeight(height, cap);
  return height + (scaled - height) * t;
}

/**
 * Uniform declaration snippet shared across vertex shaders that support survey plate relief scaling.
 * Always compiled into architecture materials so `Δprograms = 0`.
 */
export const STAGE_FLATTEN_VERT_UNIFORMS_GLSL = /* glsl */ `
uniform float uStage;
uniform float uStageFlatten;
uniform float uStageWhiteout;
uniform vec2 uStageFocusXZ;
uniform float uStageRippleRadius;
uniform float uStageRippleLag;
uniform float uStageCapH;
uniform float uStageLocalCapScale;
uniform float uStageGroundY;
uniform float uStageLayerLift;
varying float vStageRippleT;
varying float vStageHeight01;
`;

/**
 * Survey Plate Relief Step 1 (inject immediately after `#include <beginnormal_vertex>`,
 * BEFORE `#include <defaultnormal_vertex>` so Three.js builds `vNormal` with exact
 * inverse-transpose normal scaling during 50%/70% vertical relief scaling!).
 */
export const STAGE_FLATTEN_BEGINNORMAL_GLSL = /* glsl */ `
  float _stSy = 1.0;
  float _stBaseY = 0.0;
  vStageRippleT = 0.0;
  vStageHeight01 = 0.0;
  if (uStageFlatten > 0.0005) {
    #ifdef USE_INSTANCING
      vec4 _stWorldOrigin = modelMatrix * vec4(instanceMatrix[3].xyz, 1.0);
      vec2 _stRippleXZ = _stWorldOrigin.xz;
      float _stAssemblyScaleY = max(0.001, length(instanceMatrix[1].xyz));
      _stBaseY = 0.0;
      float _stLocalH = max(0.0, position.y * _stAssemblyScaleY);
    #else
      vec4 _stWorldPos0 = modelMatrix * vec4(position, 1.0);
      vec2 _stOriginXZ = modelMatrix[3].xz;
      vec2 _stRippleXZ = length(_stOriginXZ) > 0.01 ? _stOriginXZ : _stWorldPos0.xz;
      float _stAssemblyScaleY = max(0.001, length(modelMatrix[1].xyz));
      _stBaseY = uStageGroundY;
      float _stLocalH = max(0.0, (position.y - _stBaseY) * _stAssemblyScaleY);
    #endif
    float _stDist = length(_stRippleXZ - uStageFocusXZ);
    float _stDNorm = clamp(_stDist / max(1.0, uStageRippleRadius), 0.0, 1.0);
    float _stLag = clamp(uStageRippleLag, 0.0, 0.85);
    float _stRaw = clamp((uStageFlatten - _stLag * _stDNorm) / max(0.001, 1.0 - _stLag), 0.0, 1.0);
    float _stT = _stRaw * _stRaw * (3.0 - 2.0 * _stRaw);
    vStageRippleT = _stT;
    float _stReliefScale = (uStageCapH * uStageLocalCapScale) > 1.5 ? 0.70 : 0.50;
    if (_stLocalH > 0.0005) {
      _stSy = mix(1.0, _stReliefScale, _stT);
      vStageHeight01 = clamp((_stLocalH * _stSy) / 8.0, 0.0, 1.0);
      float _stInvSy = 1.0 / max(0.25, _stSy);
      objectNormal = normalize(vec3(objectNormal.x, objectNormal.y * _stInvSy, objectNormal.z));
      #ifdef USE_TANGENT
        objectTangent = normalize(vec3(objectTangent.x, objectTangent.y * _stSy, objectTangent.z));
      #endif
    }
  }
`;

/**
 * Survey Plate Relief Step 2 (inject immediately after `#include <begin_vertex>`):
 * Applies the exact precomputed linear vertical relief scaling `_stSy` about `_stBaseY`.
 */
export const STAGE_FLATTEN_BEGINVERTEX_GLSL = /* glsl */ `
  if (_stSy < 0.9999) {
    transformed.y = _stBaseY + (transformed.y - _stBaseY) * _stSy;
  }
  if (uStageWhiteout > 0.0005 && uStageLayerLift > 0.0) {
    transformed.y += uStageLayerLift * uStageWhiteout;
  }
`;

/** Backwards-compatible alias for single-point injection when normals are not modified separately. */
export const STAGE_FLATTEN_VERT_APPLY_GLSL = /* glsl */ `
${STAGE_FLATTEN_BEGINNORMAL_GLSL}
${STAGE_FLATTEN_BEGINVERTEX_GLSL}
`;

/**
 * Fragment uniform declarations for warm limestone / navy slate survey plate shading.
 */
export const STAGE_WHITEOUT_FRAG_UNIFORMS_GLSL = /* glsl */ `
uniform float uStage;
uniform float uStageWhiteout;
uniform float uStageDisableShadows;
uniform float uShadowFade;
uniform vec3 uStageReliefTopCol;
uniform vec3 uStageParcelEdgeCol;
uniform vec3 uStageGroundCol;
uniform vec3 uStageWaterCol;
uniform vec3 uStageParcelCol;
uniform vec3 uStageRoadCol;
uniform vec3 uStageRoofBaseCol;
uniform float uStageRoofHueKeep;
uniform vec3 uStageBridgeCol;
uniform vec3 uStageTreeCol;
uniform float uStageTreeMix;
varying float vStageRippleT;
varying float vStageHeight01;
`;

export type StageSurfaceKind =
  | "building"
  | "landmark"
  | "ground"
  | "water"
  | "parcel"
  | "road"
  | "roof"
  | "bridge"
  | "tree";

/**
 * Fragment snippet applying the §1.2 Warm Limestone (light) / Navy Slate (dark) survey plate shading
 * smoothly blended by `uStageWhiteout` without mutating or swapping materials.
 */
export function buildStagePorcelainFragGlsl(surfaceKind: StageSurfaceKind): string {
  if (surfaceKind === "water") {
    return /* glsl */ `
      if (uStageWhiteout > 0.004) {
        diffuseColor.rgb = mix(diffuseColor.rgb, uStageWaterCol, uStageWhiteout);
      }
    `;
  }
  if (surfaceKind === "ground") {
    return /* glsl */ `
      if (uStageWhiteout > 0.004) {
        diffuseColor.rgb = mix(diffuseColor.rgb, uStageGroundCol, uStageWhiteout);
      }
    `;
  }
  if (surfaceKind === "parcel") {
    return /* glsl */ `
      if (uStageWhiteout > 0.004) {
        diffuseColor.rgb = mix(diffuseColor.rgb, uStageParcelCol, uStageWhiteout);
      }
    `;
  }
  if (surfaceKind === "road") {
    return /* glsl */ `
      if (uStageWhiteout > 0.004) {
        diffuseColor.rgb = mix(diffuseColor.rgb, uStageRoadCol, uStageWhiteout);
      }
    `;
  }
  if (surfaceKind === "bridge") {
    return /* glsl */ `
      if (uStageWhiteout > 0.004) {
        diffuseColor.rgb = mix(diffuseColor.rgb, uStageBridgeCol, uStageWhiteout);
      }
    `;
  }
  if (surfaceKind === "tree") {
    return /* glsl */ `
      if (uStageWhiteout > 0.004) {
        diffuseColor.rgb = mix(diffuseColor.rgb, uStageTreeCol, uStageWhiteout * uStageTreeMix);
      }
    `;
  }
  if (surfaceKind === "roof") {
    return /* glsl */ `
      if (uStageWhiteout > 0.004) {
        vec3 _stRoofTarget = mix(uStageRoofBaseCol, diffuseColor.rgb, uStageRoofHueKeep);
        diffuseColor.rgb = mix(diffuseColor.rgb, _stRoofTarget, uStageWhiteout);
      }
    `;
  }
  const topLift = surfaceKind === "landmark" ? "0.98" : "1.0";
  return /* glsl */ `
    if (uStageWhiteout > 0.004) {
      vec3 _stWn = normalize(vEriduWorldNormal);
      float _stUp = clamp(_stWn.y, 0.0, 1.0);
      vec3 _stBaseCol = mix(uStageParcelEdgeCol, uStageReliefTopCol * ${topLift}, smoothstep(0.18, 0.72, _stUp));
      float _stStepShade = mix(0.95, 1.0, clamp(vStageHeight01 * 0.7 + _stUp * 0.3, 0.0, 1.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, _stBaseCol * _stStepShade, uStageWhiteout);
    }
  `;
}

/**
 * Snapshot used to save/restore stage uniforms cleanly across Curtain Wipe left/right passes.
 */
export interface StageUniformSnapshot {
  uStage: number;
  uStageFlatten: number;
  uStageWhiteout: number;
  uStageDisableShadows: number;
  uStageRippleLag: number;
}

export function captureStageUniformSnapshot(
  u: StageFlattenUniforms,
  out?: StageUniformSnapshot,
): StageUniformSnapshot {
  const s: StageUniformSnapshot = out ?? {
    uStage: 0,
    uStageFlatten: 0,
    uStageWhiteout: 0,
    uStageDisableShadows: 0,
    uStageRippleLag: STAGE_RIPPLE_LAG,
  };
  s.uStage = u.uStage.value;
  s.uStageFlatten = u.uStageFlatten.value;
  s.uStageWhiteout = u.uStageWhiteout.value;
  s.uStageDisableShadows = u.uStageDisableShadows.value;
  s.uStageRippleLag = u.uStageRippleLag.value;
  return s;
}

export function restoreStageUniformSnapshot(
  u: StageFlattenUniforms,
  s: Readonly<StageUniformSnapshot>,
): void {
  u.uStage.value = s.uStage;
  u.uStageFlatten.value = s.uStageFlatten;
  u.uStageWhiteout.value = s.uStageWhiteout;
  u.uStageDisableShadows.value = s.uStageDisableShadows;
  u.uStageRippleLag.value = s.uStageRippleLag;
}
