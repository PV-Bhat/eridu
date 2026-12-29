import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Euler,
  IcosahedronGeometry,
  Matrix4,
  OctahedronGeometry,
  Quaternion,
  Vector3,
} from "three";
import { MeshComposer, PALETTE, TEX_LAYER } from "./builder";
import type { AssetBundle } from "./types";

/**
 * Project ERiDU — AAA Smooth-Shaded Mediterranean Trees, Outcrops & Courtyard Garden
 *
 * Replaces flat-faceted low-poly dodecahedrons and two-cone lollipops with:
 * - Watertight geodesic foliage puff clusters (`IcosahedronGeometry(1, 1)` hero domes +
 *   `OctahedronGeometry(1, 1)` secondary leaf clouds) sculpted with position-only
 *   deterministic organic dimpling so every lobe stays a closed 2-manifold (`edge count === 2`).
 * - Smooth outward radial + sky-dome normal transfer for painterly, sunlit Mediterranean
 *   canopies (zero ugly polygon facets, zero pitch-black underside faces).
 * - Rich sunlit vertex-color AO (warm golden-olive / sage-pine tops -> lush mid-greens ->
 *   soft moss-emerald core AO, never muddy charcoal).
 */

const _tmpColor = new Color();
const _sunColor = new Color();
const _coreColor = new Color();
const _midColor = new Color();
const _mat = new Matrix4();
const _pos = new Vector3();
const _quat = new Quaternion();
const _euler = new Euler();
const _scale = new Vector3();
const _v = new Vector3();
const _nLocal = new Vector3();
const _nCrown = new Vector3();
const _nOut = new Vector3();
const _sunDir = new Vector3(0.56, 0.77, 0.31).normalize();

interface FoliageLobeSpec {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rx?: number;
  ry?: number;
  rz?: number;
  detail: "hero" | "puff" | "mini";
  seed: number;
  dimple?: number;
  /** Slight vertical taper for teardrop mini-cypresses (`0` = ellipsoid, `> 0` tapers toward top). */
  taper?: number;
  /** Slight per-lobe color shift multiplier (e.g. sunlit upper puff vs deeper inner puff). */
  toneBias?: number;
}

interface SmoothCanopyPalette {
  crownCenterX?: number;
  crownCenterZ?: number;
  crownBaseY: number;
  crownTopY: number;
  crownRadius: number;
  sunHex: number;
  midHex: number;
  coreHex: number;
  /** Optional subtle warm olive/pine sky tint near crown apex. */
  tipHex?: number;
}

/** Deterministic seam-safe organic displacement keyed strictly on quantized unit-sphere coords. */
function organicDimple(ux: number, uy: number, uz: number, seed: number, amp: number): number {
  const qx = Math.round(ux * 1e5) * 1e-5;
  const qy = Math.round(uy * 1e5) * 1e-5;
  const qz = Math.round(uz * 1e5) * 1e-5;
  const w1 = Math.sin(qx * 3.7 + qy * 4.3 + seed * 1.91) * Math.cos(qz * 3.9 - qx * 2.8 + seed * 1.37);
  const w2 = Math.sin(qy * 6.1 - qz * 5.2 + seed * 3.13) * Math.cos(qx * 5.7 + qy * 2.6 - seed * 2.41);
  return 1 + (w1 * 0.68 + w2 * 0.32) * amp;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / Math.max(1e-5, e1 - e0));
  return t * t * (3 - 2 * t);
}

/**
 * Build a unified, non-indexed smooth-shaded foliage canopy BufferGeometry from
 * overlapping closed geodesic leaf-puff lobes.
 *
 * Smooth normal transfer blends each vertex's ellipsoid-local outward normal with
 * the global crown radial normal and a gentle upward sky-dome bias (`+0.22 Y`),
 * yielding silky stylized shading across every lobe seam without dark undersides.
 */
function buildSmoothFoliageCanopy(
  lobes: readonly FoliageLobeSpec[],
  palette: SmoothCanopyPalette,
  clampBounds?: { maxXZ: number; minY: number; maxY: number },
  texLayer: number = TEX_LAYER.FOLIAGE,
): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];

  const cx = palette.crownCenterX ?? 0;
  const cz = palette.crownCenterZ ?? 0;
  const baseY = palette.crownBaseY;
  const topY = palette.crownTopY;
  const spanY = Math.max(0.25, topY - baseY);
  const maxR = Math.max(0.25, palette.crownRadius);

  _sunColor.setHex(palette.sunHex);
  _midColor.setHex(palette.midHex);
  _coreColor.setHex(palette.coreHex);
  const tipColor = palette.tipHex !== undefined ? new Color().setHex(palette.tipHex) : null;

  const heroBase = new IcosahedronGeometry(1, 1);
  const puffBase = new OctahedronGeometry(1, 1);
  const miniBase = new IcosahedronGeometry(1, 0);
  const heroNonIdx = heroBase.index ? heroBase.toNonIndexed() : heroBase;
  const puffNonIdx = puffBase.index ? puffBase.toNonIndexed() : puffBase;
  const miniNonIdx = miniBase.index ? miniBase.toNonIndexed() : miniBase;

  const uvScale = 0.55;

  for (const lobe of lobes) {
    const src = lobe.detail === "hero" ? heroNonIdx : lobe.detail === "mini" ? miniNonIdx : puffNonIdx;
    const posAttr = src.getAttribute("position");
    const dimpleAmp = lobe.dimple ?? 0.085;
    const taper = lobe.taper ?? 0;
    const bias = lobe.toneBias ?? 0;

    _pos.set(lobe.x, lobe.y, lobe.z);
    _euler.set(lobe.rx ?? 0, lobe.ry ?? 0, lobe.rz ?? 0, "YXZ");
    _quat.setFromEuler(_euler);
    _scale.set(lobe.sx, lobe.sy, lobe.sz);
    _mat.compose(_pos, _quat, _scale);

    // Precompute inverse-scale vector for clean ellipsoid normal approximation
    const invSx = 1 / Math.max(0.08, lobe.sx);
    const invSy = 1 / Math.max(0.08, lobe.sy);
    const invSz = 1 / Math.max(0.08, lobe.sz);

    for (let i = 0; i < posAttr.count; i++) {
      const rx0 = posAttr.getX(i);
      const ry0 = posAttr.getY(i);
      const rz0 = posAttr.getZ(i);
      const rLen = Math.hypot(rx0, ry0, rz0) || 1;
      const ux = rx0 / rLen;
      const uy = ry0 / rLen;
      const uz = rz0 / rLen;

      const d = organicDimple(ux, uy, uz, lobe.seed, dimpleAmp);
      const tScale = taper > 0 ? Math.max(0.28, 1 - taper * (uy * 0.5 + 0.5)) : 1;
      const lx = ux * d * tScale;
      const ly = uy * d;
      const lz = uz * d * tScale;

      _v.set(lx, ly, lz).applyMatrix4(_mat);
      if (clampBounds) {
        _v.y = Math.max(clampBounds.minY, Math.min(clampBounds.maxY, _v.y));
        const maxXZ = clampBounds.maxXZ;
        _v.x = Math.max(-maxXZ, Math.min(maxXZ, _v.x));
        _v.z = Math.max(-maxXZ, Math.min(maxXZ, _v.z));
      }
      positions.push(_v.x, _v.y, _v.z);

      // Local smooth ellipsoid outward normal (transformed by lobe rotation)
      _nLocal.set(ux * invSx, uy * invSy, uz * invSz).applyQuaternion(_quat);
      if (_nLocal.lengthSq() > 1e-8) _nLocal.normalize();
      else _nLocal.set(0, 1, 0);

      // Global crown radial normal
      _nCrown.set(_v.x - cx, (_v.y - baseY) * 0.75, _v.z - cz);
      if (_nCrown.lengthSq() > 1e-8) _nCrown.normalize();
      else _nCrown.set(0, 1, 0);

      // AAA smooth normal transfer: lerp(nLocal, nCrown, 0.58) + vec3(0, 0.22, 0)
      _nOut.copy(_nLocal).lerp(_nCrown, 0.58);
      _nOut.y += 0.22;
      if (_nOut.lengthSq() > 1e-8) _nOut.normalize();
      else _nOut.set(0, 1, 0);
      normals.push(_nOut.x, _nOut.y, _nOut.z);

      // Rich sunlit Mediterranean vertex color AO
      const hFrac = clamp01((_v.y - baseY) / spanY);
      const rDist = Math.hypot(_v.x - cx, _v.z - cz);
      const rFrac = clamp01(rDist / maxR);
      const sunDot = clamp01(_nOut.dot(_sunDir) * 0.5 + 0.5);
      const upAO = smoothstep(-0.35, 0.9, _nOut.y);

      const lightMix = clamp01(
        hFrac * 0.42 + sunDot * 0.30 + upAO * 0.16 + rFrac * 0.12 + bias,
      );

      if (lightMix < 0.52) {
        _tmpColor.copy(_coreColor).lerp(_midColor, lightMix / 0.52);
      } else {
        _tmpColor.copy(_midColor).lerp(_sunColor, (lightMix - 0.52) / 0.48);
      }
      if (tipColor && hFrac > 0.65) {
        const tipMix = smoothstep(0.65, 1.0, hFrac) * (0.35 + 0.35 * sunDot);
        _tmpColor.lerp(tipColor, tipMix);
      }

      // Soft inner core AO keeping undersides luminous moss-emerald (never crushed charcoal)
      const coreAO = 0.88 + 0.16 * (rFrac * 0.5 + hFrac * 0.5);
      colors.push(
        clamp01(_tmpColor.r * coreAO),
        clamp01(_tmpColor.g * coreAO),
        clamp01(_tmpColor.b * coreAO),
      );

      // Smooth crown-projected world-scale UVs for foliage normal/roughness detail
      const u = Math.atan2(_v.z - cz, _v.x - cx) / (Math.PI * 2) * maxR * 2.2 * uvScale + _v.x * 0.18;
      const v = (_v.y - baseY) * uvScale * 1.15 + rDist * 0.12;
      uvs.push(u, v);
    }
  }

  heroBase.dispose();
  puffBase.dispose();
  miniBase.dispose();
  if (heroNonIdx !== heroBase) heroNonIdx.dispose();
  if (puffNonIdx !== puffBase) puffNonIdx.dispose();
  if (miniNonIdx !== miniBase) miniNonIdx.dispose();

  const geo = new BufferGeometry();
  const vCount = positions.length / 3;
  const texLayerArr = new Float32Array(vCount);
  texLayerArr.fill(texLayer);
  geo.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  geo.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  geo.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
  geo.setAttribute("aTexLayer", new BufferAttribute(texLayerArr, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** Merge two non-indexed BufferGeometries with position/normal/color/uv attributes. */
function mergeAttrGeometries(geos: readonly BufferGeometry[]): BufferGeometry {
  let totalVerts = 0;
  for (const g of geos) {
    totalVerts += g.getAttribute("position").count;
  }
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const tex = new Float32Array(totalVerts);

  let offset = 0;
  for (const g of geos) {
    const p = g.getAttribute("position");
    const n = g.getAttribute("normal");
    const c = g.getAttribute("color");
    const t = g.getAttribute("uv");
    const tl = g.getAttribute("aTexLayer");
    pos.set(p.array as Float32Array, offset * 3);
    norm.set(n.array as Float32Array, offset * 3);
    col.set(c.array as Float32Array, offset * 3);
    uv.set(t.array as Float32Array, offset * 2);
    if (tl) {
      tex.set(tl.array as Float32Array, offset);
    }
    offset += p.count;
  }

  const out = new BufferGeometry();
  out.setAttribute("position", new BufferAttribute(pos, 3));
  out.setAttribute("normal", new BufferAttribute(norm, 3));
  out.setAttribute("color", new BufferAttribute(col, 3));
  out.setAttribute("uv", new BufferAttribute(uv, 2));
  out.setAttribute("aTexLayer", new BufferAttribute(tex, 1));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/** Add a ground-anchored tapered furrowed cedar-bark limb with subtle vertical shading. */
function addBarkLimb(
  b: MeshComposer,
  rTop: number,
  rBot: number,
  h: number,
  segs: number,
  hex: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): void {
  const g = new CylinderGeometry(rTop, rBot, h, segs);
  g.translate(0, h / 2, 0);
  b.addGeometry(g, hex, { x, y, z, rx, ry, rz, texLayer: TEX_LAYER.PINE_BARK }, { bottom: 0.78, top: 1.04, jitter: 0.03 });
  g.dispose();
}

/** Project cedar trunk/branch grain along U so timber PBR textures read vertically. */
function buildTrunkGeometry(b: MeshComposer): BufferGeometry {
  const geo = b.build();
  const uv = geo.getAttribute("uv");
  const pos = geo.getAttribute("position");
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, pos.getY(i) * 0.25, pos.getX(i) * 0.42 + 0.43);
  }
  return geo;
}

/**
 * 1. Mediterranean Italian Cypress (`treeCypress`, 1.8 × 1.8 × 5.6):
 *    Grounded flared root base + slender cedar trunk + 12 organically staggered,
 *    subtly twisted smooth-shaded billowing needle whorls tapering gracefully from
 *    a full lower skirt (`y ~ 0.95`) to a flame tip (`y ~ 5.54`).
 */
export function buildTreeCypress(): AssetBundle {
  const b = new MeshComposer();
  // Grounded flared root collar + 3 buttress spurs + upright slender trunk
  addBarkLimb(b, 0.13, 0.26, 0.56, 6, 0x7b563c, 0, 0, 0);
  addBarkLimb(b, 0.075, 0.135, 1.48, 5, 0x845f43, 0.01, 0.50, -0.01, 0.02, 0, -0.02);
  addBarkLimb(b, 0.036, 0.075, 1.32, 5, 0x785239, -0.01, 1.92, 0.01, -0.01, 0, 0.025);
  for (let i = 0; i < 3; i++) {
    const a = i * (Math.PI * 2) / 3 + 0.4;
    addBarkLimb(b, 0.04, 0.085, 0.40, 4, 0x6f4b35, Math.sin(a) * 0.11, 0.025, Math.cos(a) * 0.11, -Math.cos(a) * 0.22, a, Math.sin(a) * 0.22);
  }

  // 12 staggered billowing needle whorls: 2 hero mid-belly domes + 10 organic puffs = 480 canopy tris
  const lobes: FoliageLobeSpec[] = [
    // Full rounded lower skirt
    { x: 0.04, y: 1.42, z: 0.02, sx: 0.64, sy: 0.58, sz: 0.62, ry: 0.2, detail: "puff", seed: 11, dimple: 0.11, toneBias: -0.18 },
    { x: -0.11, y: 1.68, z: 0.08, sx: 0.60, sy: 0.62, sz: 0.56, ry: 1.1, detail: "puff", seed: 17, dimple: 0.10, toneBias: -0.12 },
    // Lush mid-lower belly (hero smooth dome)
    { x: 0.06, y: 2.18, z: -0.05, sx: 0.72, sy: 0.74, sz: 0.68, ry: 0.6, detail: "hero", seed: 23, dimple: 0.095, toneBias: -0.05 },
    { x: -0.08, y: 2.52, z: 0.10, sx: 0.62, sy: 0.66, sz: 0.59, ry: 1.9, detail: "puff", seed: 29, dimple: 0.10, toneBias: 0.02 },
    { x: 0.12, y: 2.86, z: 0.06, sx: 0.58, sy: 0.64, sz: 0.58, ry: 2.7, detail: "puff", seed: 31, dimple: 0.10, toneBias: 0.05 },
    // Mid-upper swell (hero smooth dome)
    { x: -0.03, y: 3.30, z: -0.04, sx: 0.60, sy: 0.72, sz: 0.56, ry: 0.4, detail: "hero", seed: 37, dimple: 0.095, toneBias: 0.09 },
    { x: 0.09, y: 3.68, z: -0.08, sx: 0.49, sy: 0.60, sz: 0.48, ry: 1.4, detail: "puff", seed: 41, dimple: 0.10, toneBias: 0.12 },
    { x: -0.07, y: 4.04, z: 0.07, sx: 0.44, sy: 0.56, sz: 0.42, ry: 2.2, detail: "puff", seed: 43, dimple: 0.09, toneBias: 0.15 },
    // Graceful tapering flame spire
    { x: 0.04, y: 4.40, z: -0.03, sx: 0.36, sy: 0.50, sz: 0.35, ry: 0.9, detail: "puff", seed: 47, dimple: 0.085, toneBias: 0.18 },
    { x: -0.03, y: 4.74, z: 0.03, sx: 0.28, sy: 0.44, sz: 0.27, ry: 1.8, detail: "puff", seed: 53, dimple: 0.08, toneBias: 0.22 },
    { x: 0.02, y: 5.06, z: -0.01, sx: 0.20, sy: 0.36, sz: 0.19, ry: 2.6, detail: "puff", seed: 59, dimple: 0.075, toneBias: 0.25 },
    { x: 0.01, y: 5.34, z: 0.0, sx: 0.12, sy: 0.22, sz: 0.12, ry: 0.3, detail: "puff", seed: 61, dimple: 0.06, toneBias: 0.30 },
  ];

  const roof = buildSmoothFoliageCanopy(
    lobes,
    {
      crownBaseY: 0.85,
      crownTopY: 5.56,
      crownRadius: 0.82,
      coreHex: 0x3a572c,
      midHex: 0x4b6e35,
      sunHex: 0x5a8542,
      tipHex: 0x6e984e,
    },
    { maxXZ: 0.88, minY: 0.72, maxY: 5.56 },
  );

  return {
    id: "treeCypress",
    body: buildTrunkGeometry(b),
    roof,
    bounds: { width: 1.8, depth: 1.8, height: 5.6 },
  };
}

/**
 * 2. Mediterranean Olive / Oak Broadleaf Tree (`treeBroadleaf`, 3.8 × 3.8 × 4.8):
 *    Flared multi-buttress root collar -> gently leaning furrowed cedar-bark trunk ->
 *    5 visible angled branching limbs -> 14 overlapping smooth-shaded organic leaf-puff
 *    clusters forming a lush asymmetrical Mediterranean umbrella crown.
 */
export function buildTreeBroadleaf(): AssetBundle {
  const b = new MeshComposer();

  // Flared root buttresses cleanly grounded at y = 0
  addBarkLimb(b, 0.21, 0.34, 0.62, 6, 0x7a563b, 0, 0.01, 0, 0.01, 0, 0.04);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI * 0.5 + 0.35;
    addBarkLimb(
      b,
      0.06,
      0.13,
      0.54,
      4,
      0x6f4c34,
      Math.sin(a) * 0.15,
      0.045,
      Math.cos(a) * 0.15,
      -Math.cos(a) * 0.30,
      a,
      Math.sin(a) * 0.30,
    );
  }
  // Gently curving furrowed main trunk
  addBarkLimb(b, 0.155, 0.22, 0.96, 5, 0x866146, -0.04, 0.52, -0.01, 0.07, 0.2, -0.18);
  addBarkLimb(b, 0.125, 0.165, 0.88, 5, 0x8e694d, 0.08, 1.38, 0.04, -0.06, 0.4, 0.14);

  // 5 clearly visible angled branching limbs reaching into the crown
  const branchSpecs = [
    { a: 0.28, tilt: 0.68, len: 1.24, rTop: 0.048, rBot: 0.105, y: 1.98 },
    { a: 1.54, tilt: 0.72, len: 1.18, rTop: 0.045, rBot: 0.098, y: 2.04 },
    { a: 2.82, tilt: 0.64, len: 1.22, rTop: 0.048, rBot: 0.102, y: 1.96 },
    { a: 4.10, tilt: 0.74, len: 1.14, rTop: 0.044, rBot: 0.096, y: 2.08 },
    { a: 5.32, tilt: 0.60, len: 1.16, rTop: 0.044, rBot: 0.092, y: 2.06 },
  ];
  for (const br of branchSpecs) {
    addBarkLimb(
      b,
      br.rTop,
      br.rBot,
      br.len,
      4,
      0x7d583e,
      0.01 + Math.sin(br.a) * 0.06,
      br.y,
      0.01 + Math.cos(br.a) * 0.06,
      Math.cos(br.a) * br.tilt,
      0,
      -Math.sin(br.a) * br.tilt,
    );
  }

  // 14 overlapping smooth-shaded organic puffs: 2 hero domes + 12 secondary bough clouds = 544 canopy tris
  const lobes: FoliageLobeSpec[] = [
    // Inner shaded core cushion (keeps crown full from low eye-level cameras)
    { x: 0.02, y: 3.12, z: -0.04, sx: 1.05, sy: 0.64, sz: 0.98, ry: 0.3, detail: "puff", seed: 101, dimple: 0.08, toneBias: -0.22 },
    // Lower asymmetrical bough cloud ring (5 lush clusters over the 5 limbs)
    { x: 0.34, y: 2.94, z: 0.94, sx: 0.78, sy: 0.56, sz: 0.72, ry: 0.8, detail: "puff", seed: 107, dimple: 0.10, toneBias: -0.08 },
    { x: 1.00, y: 3.04, z: 0.12, sx: 0.76, sy: 0.58, sz: 0.78, ry: 1.5, detail: "puff", seed: 113, dimple: 0.10, toneBias: -0.02 },
    { x: 0.38, y: 2.98, z: -0.92, sx: 0.80, sy: 0.56, sz: 0.74, ry: 2.1, detail: "puff", seed: 127, dimple: 0.10, toneBias: -0.10 },
    { x: -0.88, y: 3.00, z: -0.54, sx: 0.78, sy: 0.58, sz: 0.76, ry: 2.9, detail: "puff", seed: 131, dimple: 0.10, toneBias: -0.12 },
    { x: -0.86, y: 2.96, z: 0.62, sx: 0.76, sy: 0.55, sz: 0.72, ry: 3.7, detail: "puff", seed: 137, dimple: 0.10, toneBias: -0.06 },
    // Upper sunlit crown domes (2 hero geodesic masses + 2 sculpted puffs)
    { x: 0.42, y: 3.68, z: 0.32, sx: 0.96, sy: 0.68, sz: 0.90, ry: 0.5, detail: "hero", seed: 149, dimple: 0.085, toneBias: 0.10 },
    { x: -0.46, y: 3.62, z: -0.26, sx: 0.92, sy: 0.66, sz: 0.88, ry: 1.9, detail: "puff", seed: 151, dimple: 0.085, toneBias: 0.06 },
    { x: 0.08, y: 4.02, z: -0.06, sx: 0.94, sy: 0.62, sz: 0.88, ry: 2.6, detail: "hero", seed: 157, dimple: 0.085, toneBias: 0.18 },
    { x: -0.34, y: 3.58, z: 0.56, sx: 0.82, sy: 0.60, sz: 0.78, ry: 0.9, detail: "puff", seed: 163, dimple: 0.085, toneBias: 0.08 },
    // Outer playful twig/leaf cloud accents for organic broken silhouette
    { x: 1.18, y: 3.42, z: -0.38, sx: 0.56, sy: 0.44, sz: 0.54, ry: 1.2, detail: "puff", seed: 167, dimple: 0.11, toneBias: 0.12 },
    { x: -1.16, y: 3.36, z: 0.06, sx: 0.56, sy: 0.44, sz: 0.54, ry: 2.4, detail: "puff", seed: 173, dimple: 0.11, toneBias: 0.04 },
    { x: 0.14, y: 3.46, z: 1.12, sx: 0.54, sy: 0.42, sz: 0.52, ry: 0.2, detail: "puff", seed: 179, dimple: 0.11, toneBias: 0.08 },
    { x: 0.52, y: 4.18, z: 0.26, sx: 0.56, sy: 0.40, sz: 0.52, ry: 1.7, detail: "puff", seed: 181, dimple: 0.10, toneBias: 0.24 },
  ];

  const roof = buildSmoothFoliageCanopy(
    lobes,
    {
      crownBaseY: 2.42,
      crownTopY: 4.74,
      crownRadius: 1.82,
      coreHex: 0x3a572c,
      midHex: 0x54783a,
      sunHex: 0x7ea64c,
      tipHex: 0x8fb359,
    },
    { maxXZ: 1.84, minY: 2.34, maxY: 4.76 },
  );

  return {
    id: "treeBroadleaf",
    body: buildTrunkGeometry(b),
    roof,
    bounds: { width: 3.8, depth: 3.8, height: 4.8 },
  };
}

/**
 * 3. Roman Umbrella Stone Pine (`treeStonePine`, 4.8 × 4.8 × 5.6):
 *    Tall slender curving reddish-ochre cedar trunk (`y = 0..3.65`) splitting into
 *    5 sweeping umbrella boughs supporting 17 smooth-shaded flattened Mediterranean
 *    Pinus pinea parasol needle-cloud clusters.
 */
export function buildStonePine(): AssetBundle {
  const b = new MeshComposer();

  // Root collar + tall slender curving Roman umbrella-pine trunk
  addBarkLimb(b, 0.19, 0.30, 0.58, 6, 0x855336, 0, 0.006, 0, 0.02, 0, 0.03);
  addBarkLimb(b, 0.155, 0.20, 1.18, 5, 0x8d5a3b, -0.02, 0.52, -0.01, 0.04, 0, -0.055);
  addBarkLimb(b, 0.125, 0.16, 1.24, 5, 0x946041, 0.04, 1.62, -0.04, -0.03, 0, 0.05);
  addBarkLimb(b, 0.095, 0.13, 0.88, 5, 0x8c593a, -0.02, 2.78, -0.01, 0.02, 0, -0.03);

  // 5 sweeping umbrella boughs visible beneath the wide flat-domed parasol
  const boughs = [
    { a: 0.18, tilt: 0.92, len: 1.62, y: 3.44 },
    { a: 1.44, tilt: 0.95, len: 1.56, y: 3.50 },
    { a: 2.70, tilt: 0.90, len: 1.64, y: 3.42 },
    { a: 3.96, tilt: 0.96, len: 1.54, y: 3.48 },
    { a: 5.20, tilt: 0.91, len: 1.60, y: 3.46 },
  ];
  for (const br of boughs) {
    addBarkLimb(
      b,
      0.042,
      0.09,
      br.len,
      4,
      0x865335,
      Math.sin(br.a) * 0.04,
      br.y,
      Math.cos(br.a) * 0.04,
      Math.cos(br.a) * br.tilt,
      0,
      -Math.sin(br.a) * br.tilt,
    );
  }

  // 16 flattened overlapping parasol needle clouds: 1 hero crown + 15 perimeter/mid puffs = 560 canopy tris (<= 760 total!)
  const lobes: FoliageLobeSpec[] = [
    // Soft underside needle core
    { x: 0.0, y: 4.30, z: 0.0, sx: 1.28, sy: 0.44, sz: 1.22, ry: 0.4, detail: "puff", seed: 211, dimple: 0.075, toneBias: -0.24 },
    // Outer sweeping umbrella rim (8 flattened clusters creating the iconic Pinus pinea disc)
    { x: 0.30, y: 4.38, z: 1.42, sx: 0.92, sy: 0.46, sz: 0.80, ry: 0.2, detail: "puff", seed: 223, dimple: 0.095, toneBias: -0.06 },
    { x: 1.28, y: 4.44, z: 0.78, sx: 0.88, sy: 0.44, sz: 0.82, ry: 0.9, detail: "puff", seed: 227, dimple: 0.095, toneBias: -0.02 },
    { x: 1.46, y: 4.48, z: -0.34, sx: 0.84, sy: 0.45, sz: 0.88, ry: 1.6, detail: "puff", seed: 229, dimple: 0.095, toneBias: 0.02 },
    { x: 0.76, y: 4.40, z: -1.32, sx: 0.90, sy: 0.44, sz: 0.82, ry: 2.3, detail: "puff", seed: 233, dimple: 0.095, toneBias: -0.08 },
    { x: -0.44, y: 4.38, z: -1.42, sx: 0.92, sy: 0.46, sz: 0.80, ry: 3.0, detail: "puff", seed: 239, dimple: 0.095, toneBias: -0.10 },
    { x: -1.34, y: 4.42, z: -0.68, sx: 0.88, sy: 0.44, sz: 0.84, ry: 3.8, detail: "puff", seed: 241, dimple: 0.095, toneBias: -0.06 },
    { x: -1.42, y: 4.44, z: 0.46, sx: 0.86, sy: 0.45, sz: 0.86, ry: 4.5, detail: "puff", seed: 251, dimple: 0.095, toneBias: -0.02 },
    { x: -0.78, y: 4.40, z: 1.28, sx: 0.88, sy: 0.44, sz: 0.82, ry: 5.2, detail: "puff", seed: 257, dimple: 0.095, toneBias: -0.04 },
    // Broad flat-domed sunlit parasol crowns (1 hero dome + 2 sculpted puffs)
    { x: 0.56, y: 4.86, z: 0.30, sx: 1.24, sy: 0.52, sz: 1.16, ry: 0.7, detail: "puff", seed: 263, dimple: 0.08, toneBias: 0.14 },
    { x: -0.58, y: 4.82, z: -0.28, sx: 1.20, sy: 0.50, sz: 1.14, ry: 2.1, detail: "puff", seed: 269, dimple: 0.08, toneBias: 0.10 },
    { x: 0.04, y: 5.02, z: 0.02, sx: 1.28, sy: 0.48, sz: 1.20, ry: 1.3, detail: "hero", seed: 271, dimple: 0.075, toneBias: 0.22 },
    // Mid-upper sunlit needle tufts completing the velvety umbrella dome
    { x: 0.94, y: 4.78, z: -0.56, sx: 0.74, sy: 0.40, sz: 0.70, ry: 0.5, detail: "puff", seed: 277, dimple: 0.09, toneBias: 0.16 },
    { x: -0.92, y: 4.74, z: 0.58, sx: 0.72, sy: 0.40, sz: 0.70, ry: 1.7, detail: "puff", seed: 281, dimple: 0.09, toneBias: 0.12 },
    { x: 0.18, y: 4.78, z: -0.96, sx: 0.74, sy: 0.40, sz: 0.68, ry: 2.8, detail: "puff", seed: 283, dimple: 0.09, toneBias: 0.14 },
    { x: -0.14, y: 4.80, z: 0.94, sx: 0.76, sy: 0.40, sz: 0.70, ry: 3.4, detail: "puff", seed: 293, dimple: 0.09, toneBias: 0.16 },
  ];

  const roof = buildSmoothFoliageCanopy(
    lobes,
    {
      crownBaseY: 3.88,
      crownTopY: 5.56,
      crownRadius: 2.34,
      coreHex: 0x3f5f30,
      midHex: 0x4f7438,
      sunHex: 0x689046,
      tipHex: 0x82a653,
    },
    { maxXZ: 2.34, minY: 3.86, maxY: 5.56 },
  );

  return {
    id: "treeStonePine",
    body: buildTrunkGeometry(b),
    roof,
    bounds: { width: 4.8, depth: 4.8, height: 5.6 },
  };
}

/** Alias exported so callers importing `buildTreeStonePine` resolve to the same AAA Stone Pine. */
export const buildTreeStonePine = buildStonePine;

/**
 * 3b. Caesar V Gnarled Mediterranean Olive (`treeOlive`, 3.6 × 3.6 × 4.2):
 *     Twisted low-forking silvery-bark trunk splitting into 5 sculptural curling limbs,
 *     supporting an airy asymmetrical 12-lobe silvery-sage crown matching `set-E-trees-monuments.jpg`.
 */
export function buildTreeOlive(): AssetBundle {
  const b = new MeshComposer();

  // Gnarled flared root collar & twisting low trunk
  addBarkLimb(b, 0.22, 0.36, 0.52, 6, 0x82786a, 0, 0.01, 0, 0.06, 0.3, -0.12);
  addBarkLimb(b, 0.17, 0.24, 0.68, 5, 0x8f8576, 0.06, 0.46, -0.02, -0.12, 0.6, 0.26);
  addBarkLimb(b, 0.13, 0.18, 0.58, 5, 0x7c7264, -0.08, 1.06, 0.04, 0.10, 1.1, -0.22);
  // 3 gnarled buttress roots hugging y = 0
  for (let i = 0; i < 3; i++) {
    const a = i * (Math.PI * 2) / 3 + 0.5;
    addBarkLimb(
      b,
      0.06,
      0.13,
      0.46,
      4,
      0x70675b,
      Math.sin(a) * 0.17,
      0.045,
      Math.cos(a) * 0.17,
      -Math.cos(a) * 0.30,
      a,
      Math.sin(a) * 0.30,
    );
  }
  // 5 low-forking sculptural olive boughs
  const limbs = [
    { a: 0.15, tilt: 0.86, len: 1.12, y: 1.44 },
    { a: 1.42, tilt: 0.78, len: 1.06, y: 1.50 },
    { a: 2.68, tilt: 0.90, len: 1.14, y: 1.40 },
    { a: 3.92, tilt: 0.74, len: 1.02, y: 1.54 },
    { a: 5.18, tilt: 0.84, len: 1.08, y: 1.46 },
  ];
  for (const br of limbs) {
    addBarkLimb(
      b,
      0.045,
      0.095,
      br.len,
      4,
      0x887f70,
      Math.sin(br.a) * 0.05,
      br.y,
      Math.cos(br.a) * 0.05,
      Math.cos(br.a) * br.tilt,
      0,
      -Math.sin(br.a) * br.tilt,
    );
  }

  // 12 airy silvery-sage foliage lobes (2 hero + 10 puff = 480 canopy tris; ~660 total tris!)
  const lobes: FoliageLobeSpec[] = [
    { x: 0.0, y: 2.52, z: 0.0, sx: 0.96, sy: 0.56, sz: 0.88, ry: 0.4, detail: "puff", seed: 701, dimple: 0.11, toneBias: -0.22 },
    { x: 0.24, y: 2.38, z: 0.96, sx: 0.68, sy: 0.48, sz: 0.64, ry: 0.8, detail: "puff", seed: 709, dimple: 0.12, toneBias: -0.06 },
    { x: 1.02, y: 2.48, z: 0.16, sx: 0.66, sy: 0.50, sz: 0.68, ry: 1.5, detail: "puff", seed: 719, dimple: 0.12, toneBias: 0.02 },
    { x: 0.28, y: 2.34, z: -0.94, sx: 0.70, sy: 0.48, sz: 0.66, ry: 2.1, detail: "puff", seed: 727, dimple: 0.12, toneBias: -0.10 },
    { x: -0.92, y: 2.44, z: -0.44, sx: 0.68, sy: 0.50, sz: 0.66, ry: 2.9, detail: "puff", seed: 733, dimple: 0.12, toneBias: -0.08 },
    { x: -0.84, y: 2.42, z: 0.62, sx: 0.66, sy: 0.48, sz: 0.64, ry: 3.7, detail: "puff", seed: 739, dimple: 0.12, toneBias: -0.04 },
    { x: 0.44, y: 3.06, z: 0.26, sx: 0.82, sy: 0.56, sz: 0.78, ry: 0.6, detail: "hero", seed: 743, dimple: 0.10, toneBias: 0.12 },
    { x: -0.42, y: 3.00, z: -0.22, sx: 0.80, sy: 0.54, sz: 0.76, ry: 1.9, detail: "hero", seed: 751, dimple: 0.10, toneBias: 0.08 },
    { x: -0.04, y: 3.44, z: 0.08, sx: 0.76, sy: 0.50, sz: 0.72, ry: 2.5, detail: "puff", seed: 757, dimple: 0.11, toneBias: 0.20 },
    { x: 1.12, y: 2.88, z: -0.36, sx: 0.48, sy: 0.38, sz: 0.46, ry: 1.1, detail: "puff", seed: 761, dimple: 0.12, toneBias: 0.14 },
    { x: -1.10, y: 2.82, z: 0.18, sx: 0.48, sy: 0.38, sz: 0.46, ry: 2.2, detail: "puff", seed: 769, dimple: 0.12, toneBias: 0.08 },
    { x: 0.18, y: 2.94, z: 1.04, sx: 0.46, sy: 0.36, sz: 0.44, ry: 3.1, detail: "puff", seed: 773, dimple: 0.12, toneBias: 0.12 },
  ];

  const roof = buildSmoothFoliageCanopy(
    lobes,
    {
      crownBaseY: 1.95,
      crownTopY: 4.10,
      crownRadius: 1.72,
      coreHex: 0x5c6e56,
      midHex: 0x7c9273,
      sunHex: 0x9eb292,
      tipHex: 0xb7c7ab,
    },
    { maxXZ: 1.74, minY: 1.88, maxY: 4.14 },
    TEX_LAYER.FOLIAGE,
  );

  return {
    id: "treeOlive",
    body: buildTrunkGeometry(b),
    roof,
    bounds: { width: 3.6, depth: 3.6, height: 4.2 },
  };
}

/**
 * 3c. Caesar V Mediterranean Coastal Palm (`treeCoastalPalm`, 4.2 × 4.2 × 5.8):
 *     Gracefully curved ringed sandy-bark trunk + hanging golden date clusters +
 *     10 arching feathered palm fronds radiating outward with natural droop (`set-E-trees-monuments.jpg`).
 */
export function buildTreeCoastalPalm(): AssetBundle {
  const b = new MeshComposer();

  // Graceful curving 7-segment ringed palm trunk (y = 0 -> ~4.45)
  const segs = 7;
  let px = 0;
  let py = 0;
  let pz = 0;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const rBot = 0.25 * (1 - t0 * 0.48) + (i === 0 ? 0.06 : 0.018);
    const rTop = 0.24 * (1 - t1 * 0.48);
    const segH = 0.68;
    const tiltZ = -0.095 + t0 * 0.06;
    const tiltX = 0.045 * Math.sin(t0 * Math.PI);
    const barkHex = i % 2 === 0 ? 0x967554 : 0x7d5e41;
    addBarkLimb(b, rTop, rBot, segH + 0.06, 5, barkHex, px, py, pz, tiltX, 0, tiltZ);
    px += -Math.sin(tiltZ) * segH;
    pz += Math.sin(tiltX) * segH;
    py += Math.cos(tiltZ) * segH;
  }

  // Hanging golden date clusters nestled right beneath the crownshaft
  b.setTexLayer(TEX_LAYER.NONE);
  for (let d = 0; d < 3; d++) {
    const a = d * (Math.PI * 2) / 3 + 0.3;
    const dx = px + Math.sin(a) * 0.24;
    const dz = pz + Math.cos(a) * 0.24;
    b.cyl(0.035, 0.085, 0.48, 4, 0xd8a03f, dx, py - 0.56, dz);
  }
  b.setTexLayer(TEX_LAYER.NONE);

  // 10 arching feathered palm fronds (`roof` = smooth double-sided closed-ridge leaf blades)
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const texLayers: number[] = [];

  const frondBase = new Color().setHex(0x4a7335);
  const frondMid = new Color().setHex(0x6b9744);
  const frondTip = new Color().setHex(0x8bb056);
  const tmpC = new Color();

  const frondConfigs: Array<{ yaw: number; pitch: number; len: number; width: number; droop: number }> = [
    // 5 lush lower arching fronds
    { yaw: 0.00, pitch: 0.28, len: 2.02, width: 0.52, droop: 1.48 },
    { yaw: 1.26, pitch: 0.32, len: 1.96, width: 0.50, droop: 1.42 },
    { yaw: 2.52, pitch: 0.24, len: 2.04, width: 0.52, droop: 1.52 },
    { yaw: 3.78, pitch: 0.30, len: 1.98, width: 0.50, droop: 1.44 },
    { yaw: 5.04, pitch: 0.26, len: 2.00, width: 0.52, droop: 1.46 },
    // 5 high sunlit crown fronds interleaved between the lower ring
    { yaw: 0.63, pitch: 0.72, len: 1.72, width: 0.44, droop: 1.05 },
    { yaw: 1.89, pitch: 0.76, len: 1.66, width: 0.42, droop: 0.98 },
    { yaw: 3.15, pitch: 0.68, len: 1.74, width: 0.44, droop: 1.08 },
    { yaw: 4.41, pitch: 0.74, len: 1.68, width: 0.42, droop: 1.02 },
    { yaw: 5.67, pitch: 0.70, len: 1.70, width: 0.44, droop: 1.04 },
  ];

  const pushTri = (
    a: Vector3,
    bPt: Vector3,
    cPt: Vector3,
    na: Vector3,
    nb: Vector3,
    nc: Vector3,
    ca: Color,
    cb: Color,
    cc: Color,
    ua: [number, number],
    ub: [number, number],
    uc: [number, number],
  ) => {
    positions.push(a.x, a.y, a.z, bPt.x, bPt.y, bPt.z, cPt.x, cPt.y, cPt.z);
    normals.push(na.x, na.y, na.z, nb.x, nb.y, nb.z, nc.x, nc.y, nc.z);
    colors.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
    uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    texLayers.push(TEX_LAYER.FOLIAGE, TEX_LAYER.FOLIAGE, TEX_LAYER.FOLIAGE);
  };

  const fSegs = 4;
  for (const fc of frondConfigs) {
    const dirX = Math.sin(fc.yaw);
    const dirZ = Math.cos(fc.yaw);
    const sideX = Math.cos(fc.yaw);
    const sideZ = -Math.sin(fc.yaw);

    const spine: Vector3[] = [];
    const lefts: Vector3[] = [];
    const rights: Vector3[] = [];
    const sNorms: Vector3[] = [];
    const sCols: Color[] = [];

    for (let s = 0; s <= fSegs; s++) {
      const t = s / fSegs;
      const dist = t * fc.len;
      const arcY = Math.sin(fc.pitch) * dist - fc.droop * t * t * 0.85;
      const cx = Math.max(-2.06, Math.min(2.06, px + dirX * dist));
      const cy = Math.max(2.6, Math.min(5.74, py - 0.05 + arcY));
      const cz = Math.max(-2.06, Math.min(2.06, pz + dirZ * dist));
      // Feathered taper wider through mid-frond, graceful pointed tip
      const env = Math.sin(Math.pow(t, 0.72) * Math.PI);
      const halfW = s === fSegs ? 0.02 : Math.max(0.04, fc.width * env);
      const dropWing = halfW * 0.42;

      spine.push(new Vector3(cx, cy, cz));
      lefts.push(new Vector3(cx + sideX * halfW, cy - dropWing, cz + sideZ * halfW));
      rights.push(new Vector3(cx - sideX * halfW, cy - dropWing, cz - sideZ * halfW));

      // Upward-blended smooth palm normal so undersides stay lush sunlit green
      const nm = new Vector3(dirX * (0.28 + t * 0.35), 0.92 - t * 0.25, dirZ * (0.28 + t * 0.35)).normalize();
      sNorms.push(nm);

      const c = tmpC.copy(t < 0.5 ? frondBase : frondMid).lerp(t < 0.5 ? frondMid : frondTip, t < 0.5 ? t * 2 : (t - 0.5) * 2).clone();
      sCols.push(c);
    }

    for (let s = 0; s < fSegs; s++) {
      const t0 = s / fSegs;
      const t1 = (s + 1) / fSegs;
      const sp0 = spine[s]!, sp1 = spine[s + 1]!;
      const l0 = lefts[s]!, l1 = lefts[s + 1]!;
      const r0 = rights[s]!, r1 = rights[s + 1]!;
      const n0 = sNorms[s]!, n1 = sNorms[s + 1]!;
      const c0 = sCols[s]!, c1 = sCols[s + 1]!;
      // Slight underside offset creates crisp visible V-ridge thickness from below without flat black faces
      const sp0B = sp0.clone().add(new Vector3(0, -0.025, 0));
      const sp1B = sp1.clone().add(new Vector3(0, -0.025, 0));

      // Top left & right wings
      pushTri(sp0, l0, l1, n0, n0, n1, c0, c0, c1, [0.5, t0], [0, t0], [0, t1]);
      pushTri(sp0, l1, sp1, n0, n1, n1, c0, c1, c1, [0.5, t0], [0, t1], [0.5, t1]);
      pushTri(sp0, r1, r0, n0, n1, n0, c0, c1, c0, [0.5, t0], [1, t1], [1, t0]);
      pushTri(sp0, sp1, r1, n0, n1, n1, c0, c1, c1, [0.5, t0], [0.5, t1], [1, t1]);

      // Underside soft-lit ridge (same upward-friendly normal blend keeps undersides bright!)
      const nb0 = n0.clone().lerp(new Vector3(0, -0.25, 0), 0.18).normalize();
      const nb1 = n1.clone().lerp(new Vector3(0, -0.25, 0), 0.18).normalize();
      pushTri(sp0B, l1, l0, nb0, nb1, nb0, c0, c1, c0, [0.5, t0], [0, t1], [0, t0]);
      pushTri(sp0B, sp1B, l1, nb0, nb1, nb1, c0, c1, c1, [0.5, t0], [0.5, t1], [0, t1]);
      pushTri(sp0B, r0, r1, nb0, nb0, nb1, c0, c0, c1, [0.5, t0], [1, t0], [1, t1]);
      pushTri(sp0B, r1, sp1B, nb0, nb1, nb1, c0, c1, c1, [0.5, t0], [1, t1], [0.5, t1]);
    }
  }

  const roof = new BufferGeometry();
  roof.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  roof.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  roof.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  roof.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
  roof.setAttribute("aTexLayer", new BufferAttribute(new Float32Array(texLayers), 1));
  roof.computeBoundingBox();
  roof.computeBoundingSphere();

  return {
    id: "treeCoastalPalm",
    body: buildTrunkGeometry(b),
    roof,
    bounds: { width: 4.2, depth: 4.2, height: 5.8 },
  };
}

/**
 * 4. Weathered Coastal Limestone Outcrop (`rockOutcrop`, 5.2 × 4.4 × 2.8):
 *    3 multi-tiered stratified coastal limestone boulders (`IcosahedronGeometry(1, 1)`)
 *    seated strictly at exact `minY = -0.15`, plus 3 secondary talus ledges and
 *    lush coastal Mediterranean rosemary/grass tufts nestled in the rock crevices.
 */
export function buildRockOutcrop(): AssetBundle {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];

  const rockWarm = new Color().setHex(0xd6cbb4);
  const rockMid = new Color().setHex(0xb8ab93);
  const rockCrevice = new Color().setHex(0x887d69);
  const rockStrata = new Color().setHex(0xc8baa0);
  const tmpCol = new Color();

  const addBoulder = (
    src: BufferGeometry,
    x: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    rotY: number,
    rotZ: number,
    seed: number,
    seatY: number,
  ): void => {
    const nonIdx = src.index ? src.toNonIndexed() : src;
    const pAttr = nonIdx.getAttribute("position");
    const displaced: Vector3[] = [];
    let minY = Infinity;

    _euler.set(0, rotY, rotZ, "YXZ");
    _quat.setFromEuler(_euler);

    for (let i = 0; i < pAttr.count; i++) {
      const vx = pAttr.getX(i);
      const vy = pAttr.getY(i);
      const vz = pAttr.getZ(i);
      const len = Math.hypot(vx, vy, vz) || 1;
      const ux = vx / len;
      const uy = vy / len;
      const uz = vz / len;

      // Stratified limestone shelves + organic coastal weathering
      const strata = Math.sin(uy * 7.5 + seed * 0.9) * 0.055;
      const frac = organicDimple(ux, uy, uz, seed, 0.145) + strata;
      const p = new Vector3(ux * frac * rx, uy * frac * ry, uz * frac * rz).applyQuaternion(_quat);
      // Slight flat-topped mesa shelf compression on upper crests
      if (p.y > ry * 0.45) {
        p.y = ry * 0.45 + (p.y - ry * 0.45) * 0.58;
      }
      if (p.y < minY) minY = p.y;
      displaced.push(p);
    }

    const offsetY = seatY - minY;
    const uvScale = 0.42;

    for (let i = 0; i < displaced.length; i += 3) {
      const a = displaced[i]!;
      const b = displaced[i + 1]!;
      const c = displaced[i + 2]!;
      const ab = new Vector3().subVectors(b, a);
      const ac = new Vector3().subVectors(c, a);
      const fNorm = new Vector3().crossVectors(ab, ac);
      if (fNorm.lengthSq() > 1e-10) fNorm.normalize();
      else fNorm.set(0, 1, 0);

      for (const p of [a, b, c]) {
        const wx = Math.max(-2.54, Math.min(2.54, x + p.x));
        const wy = Math.min(2.74, p.y + offsetY);
        const wz = Math.max(-2.14, Math.min(2.14, z + p.z));
        positions.push(wx, wy, wz);

        // Gently soften limestone normals toward radial direction while preserving strata facets
        const rN = new Vector3(p.x, p.y + ry * 0.25, p.z);
        if (rN.lengthSq() > 1e-8) rN.normalize();
        const nOut = fNorm.clone().lerp(rN, 0.32).normalize();
        normals.push(nOut.x, nOut.y, nOut.z);

        // Warm coastal travertine banding + fracture crevice AO
        const hFrac = clamp01((wy + 0.15) / 2.65);
        const band = 0.5 + 0.5 * Math.sin(wy * 5.6 + wx * 0.45 - wz * 0.35);
        const crevice = Math.exp(-((wx - 0.46) ** 2 * 3.4 + (wz + 0.12) ** 2 * 0.6));
        const ao = 1 - 0.28 * crevice * Math.max(0, 1 - Math.max(0, wy) / 2.0);
        const upLift = smoothstep(-0.2, 0.85, nOut.y);

        tmpCol.copy(rockCrevice).lerp(rockMid, clamp01(hFrac * 0.72 + upLift * 0.38));
        tmpCol.lerp(rockStrata, band * 0.26);
        tmpCol.lerp(rockWarm, upLift * hFrac * 0.52);

        colors.push(
          clamp01(tmpCol.r * ao),
          clamp01(tmpCol.g * ao),
          clamp01(tmpCol.b * ao),
        );

        const anx = Math.abs(nOut.x);
        const any = Math.abs(nOut.y);
        const anz = Math.abs(nOut.z);
        if (any >= anx && any >= anz) uvs.push(wx * uvScale, wz * uvScale);
        else if (anx >= anz) uvs.push(wz * uvScale, wy * uvScale);
        else uvs.push(wx * uvScale, wy * uvScale);
      }
    }

    if (nonIdx !== src) nonIdx.dispose();
  };

  const heroRock = new IcosahedronGeometry(1, 1);
  const ledgeRock = new OctahedronGeometry(1, 1);

  // 3 primary limestone boulders — EACH seated strictly at exact minY = -0.15
  addBoulder(heroRock, -0.72, -0.28, 1.66, 1.38, 1.48, 0.62, 0.18, 3, -0.15);
  addBoulder(heroRock, 1.06, -0.34, 1.18, 0.96, 1.08, 1.94, -0.14, 8, -0.15);
  addBoulder(heroRock, 0.44, 0.98, 0.92, 0.72, 0.84, 3.12, 0.11, 13, -0.15);

  // 3 secondary stratified shelf/talus ledges (100% inside bounds, seated cleanly at -0.12..-0.09)
  addBoulder(ledgeRock, -1.68, 0.48, 0.72, 0.44, 0.68, 1.1, 0.08, 21, -0.12);
  addBoulder(ledgeRock, 1.68, 0.56, 0.66, 0.40, 0.62, 2.5, -0.06, 29, -0.12);
  addBoulder(ledgeRock, 0.08, -1.16, 0.86, 0.52, 0.72, 4.1, 0.05, 37, -0.10);

  heroRock.dispose();
  ledgeRock.dispose();

  const body = new BufferGeometry();
  const rockTexArr = new Float32Array(positions.length / 3);
  rockTexArr.fill(TEX_LAYER.COASTAL_ROCK);
  body.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  body.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  body.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  body.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
  body.setAttribute("aTexLayer", new BufferAttribute(rockTexArr, 1));
  body.computeBoundingBox();
  body.computeBoundingSphere();

  // Coastal Mediterranean rosemary, thyme & wild grass tufts nestled into rock crevices (`roof` = foliage batch)
  const scrubLobes: FoliageLobeSpec[] = [
    { x: -1.36, y: 0.18, z: 0.86, sx: 0.34, sy: 0.24, sz: 0.30, ry: 0.4, detail: "puff", seed: 401, dimple: 0.14, toneBias: -0.04 },
    { x: -0.46, y: 0.22, z: 1.08, sx: 0.36, sy: 0.26, sz: 0.32, ry: 1.3, detail: "puff", seed: 409, dimple: 0.14, toneBias: 0.06 },
    { x: 1.38, y: 0.20, z: 0.76, sx: 0.32, sy: 0.23, sz: 0.28, ry: 2.1, detail: "puff", seed: 419, dimple: 0.14, toneBias: 0.02 },
    { x: 0.84, y: 0.16, z: 1.48, sx: 0.28, sy: 0.20, sz: 0.26, ry: 0.9, detail: "puff", seed: 421, dimple: 0.14, toneBias: 0.08 },
    // Crevice rosemary perched between primary and secondary limestone boulders
    { x: 0.22, y: 0.92, z: -0.22, sx: 0.30, sy: 0.22, sz: 0.28, ry: 1.7, detail: "puff", seed: 431, dimple: 0.15, toneBias: 0.16 },
    { x: -1.18, y: 0.56, z: 0.18, sx: 0.26, sy: 0.18, sz: 0.24, ry: 2.8, detail: "puff", seed: 439, dimple: 0.15, toneBias: 0.12 },
  ];

  const roof = buildSmoothFoliageCanopy(
    scrubLobes,
    {
      crownBaseY: -0.02,
      crownTopY: 1.24,
      crownRadius: 1.95,
      coreHex: 0x4b6434,
      midHex: 0x678342,
      sunHex: 0x869e50,
      tipHex: 0x9ab05d,
    },
    { maxXZ: 2.48, minY: -0.02, maxY: 1.65 },
  );

  return {
    id: "rockOutcrop",
    body,
    roof,
    bounds: { width: 5.2, depth: 4.4, height: 2.8 },
  };
}

/**
 * 5. Manicured Classical Courtyard Park Garden (`decorParkGarden`, 3.8 × 3.8 × 2.4):
 *    Carved travertine perimeter curb, 4-way cardinal limestone gate bollards with caps,
 *    honed stone cross-paths, central octagonal tiered marble fountain basin with
 *    shimmering turquoise water, 2 carved stone garden benches, terracotta olive urns,
 *    4 clipped multi-lobe organic leafy boxwood hedges, lush rose & marigold floral
 *    clusters, and 4 slender corner smooth-shaded mini-cypresses.
 */
export function buildDecorParkGarden(): AssetBundle {
  const b = new MeshComposer();

  const travertine = 0xe8dec9;
  const lawnGreen = 0x698842;
  const waterTurquoise = 0x3b9aa6;
  const flowerRose = 0xcf565d;
  const flowerMarigold = 0xe8ae39;
  const terracottaUrn = 0xc46841;

  // Carved travertine perimeter curb + lush manicured emerald lawn
  b.setTexLayer(TEX_LAYER.TRAVERTINE);
  b.box(3.72, 0.14, 3.72, PALETTE.stoneLight, 0, 0, 0);
  b.setTexLayer(TEX_LAYER.MEADOW);
  b.box(3.48, 0.08, 3.48, lawnGreen, 0, 0.10, 0);

  // Honed travertine cross-paths + central octagonal court
  b.setTexLayer(TEX_LAYER.COURTYARD);
  b.box(0.68, 0.05, 3.56, travertine, 0, 0.16, 0);
  b.box(3.56, 0.05, 0.68, travertine, 0, 0.155, 0);
  b.cyl(0.84, 0.88, 0.07, 6, PALETTE.stoneLight, 0, 0.16, 0, 0, Math.PI / 6);

  // 4-way cardinal limestone gate bollards (8 crisp plinth bollards flanking all 4 entries)
  b.setTexLayer(TEX_LAYER.TRAVERTINE);
  for (const s of [-1, 1]) {
    b.box(0.18, 0.46, 0.18, PALETTE.stoneLight, s * 0.44, 0.14, 1.62);
    b.box(0.18, 0.46, 0.18, PALETTE.stoneLight, s * 0.44, 0.14, -1.62);
    b.box(0.18, 0.46, 0.18, PALETTE.stoneLight, 1.62, 0.14, s * 0.44);
    b.box(0.18, 0.46, 0.18, PALETTE.stoneLight, -1.62, 0.14, s * 0.44);
  }

  // 4 carved travertine garden benches flanking all 4 sides of the central fountain plaza (set-E-trees-monuments.jpg!)
  for (const s of [-1, 1]) {
    b.box(0.64, 0.16, 0.22, travertine, 0, 0.24, s * 1.14);
    b.box(0.22, 0.16, 0.64, travertine, s * 1.14, 0.24, 0);
  }

  // Central octagonal sculpted tiered marble fountain basin with shimmering turquoise water
  b.cyl(0.56, 0.62, 0.26, 8, PALETTE.stoneLight, 0, 0.23, 0, 0, Math.PI / 8);
  b.setTexLayer(TEX_LAYER.NONE);
  b.cyl(0.46, 0.46, 0.03, 6, waterTurquoise, 0, 0.47, 0, 0, Math.PI / 6);
  b.setTexLayer(TEX_LAYER.TRAVERTINE);
  b.cyl(0.12, 0.18, 0.46, 6, travertine, 0, 0.46, 0);
  b.cyl(0.28, 0.13, 0.14, 8, PALETTE.stoneLight, 0, 0.88, 0);
  b.setTexLayer(TEX_LAYER.NONE);
  b.cyl(0.22, 0.22, 0.03, 6, waterTurquoise, 0, 1.00, 0);

  // 4 Quadrant low stone-edged beds, terracotta olive urns & trunk anchors for corner mini-cypresses
  const quads: readonly [number, number, number][] = [
    [-1.00, -1.00, 0],
    [1.00, -1.00, 1],
    [-1.00, 1.00, 2],
    [1.00, 1.00, 3],
  ];
  for (const [qx, qz] of quads) {
    b.setTexLayer(TEX_LAYER.TRAVERTINE);
    b.box(0.84, 0.09, 0.84, PALETTE.stoneLight, qx, 0.14, qz);
    b.setTexLayer(TEX_LAYER.TERRACOTTA);
    b.cyl(0.09, 0.06, 0.20, 4, terracottaUrn, qx * 0.60, 0.20, qz * 0.60);
    addBarkLimb(b, 0.035, 0.065, 0.48, 4, 0x7b563c, qx * 1.38, 0.14, qz * 1.38);
  }
  b.setTexLayer(TEX_LAYER.NONE);

  // Smooth-shaded botanical foliage using watertight 20-tri geodesic puffs (`"mini"`)
  // keeps total park garden triangles cleanly ~880 tris while looking lush & organic!
  const foliageLobes: FoliageLobeSpec[] = [];
  let seed = 500;

  // 8 manicured perimeter organic boxwood hedge clusters wrapping all 4 sides
  for (const s of [-1, 1]) {
    for (const seg of [-1.02, 1.02]) {
      foliageLobes.push({
        x: seg,
        y: 0.36,
        z: s * 1.60,
        sx: 0.48,
        sy: 0.22,
        sz: 0.19,
        detail: "mini",
        seed: seed++,
        dimple: 0.10,
        toneBias: s > 0 ? 0.05 : -0.05,
      });
      foliageLobes.push({
        x: s * 1.60,
        y: 0.36,
        z: seg,
        sx: 0.19,
        sy: 0.22,
        sz: 0.48,
        detail: "mini",
        seed: seed++,
        dimple: 0.10,
        toneBias: seg > 0 ? 0.05 : -0.05,
      });
    }
  }

  // 4 quadrant leaf cushions + 4 slender tapered smooth-shaded corner mini-cypresses
  for (const [qx, qz, idx] of quads) {
    foliageLobes.push({
      x: qx,
      y: 0.33,
      z: qz,
      sx: 0.36,
      sy: 0.18,
      sz: 0.36,
      ry: idx * 0.8,
      detail: "mini",
      seed: seed++,
      dimple: 0.11,
      toneBias: 0.06,
    });
    // Graceful tapered smooth-shaded flame mini-cypress (apex <= 2.30 < 2.40, zero faceted spikes, #950!)
    foliageLobes.push({
      x: qx * 1.38,
      y: 1.36,
      z: qz * 1.38,
      sx: 0.28,
      sy: 0.88,
      sz: 0.28,
      ry: idx * 0.7,
      detail: "puff",
      seed: seed++,
      dimple: 0.075,
      taper: 0.42,
      toneBias: 0.12,
    });
  }

  const gardenGreens = buildSmoothFoliageCanopy(
    foliageLobes,
    {
      crownBaseY: 0.16,
      crownTopY: 2.28,
      crownRadius: 1.75,
      coreHex: 0x3b5c2d,
      midHex: 0x527839,
      sunHex: 0x769f49,
      tipHex: 0x8bb258,
    },
    { maxXZ: 1.84, minY: 0.14, maxY: 2.34 },
  );

  // Smooth rose & marigold floral clusters crowning alternating quadrant beds
  const roseLobes: FoliageLobeSpec[] = [
    { x: -1.04, y: 0.45, z: -0.96, sx: 0.17, sy: 0.11, sz: 0.17, detail: "mini", seed: 601, dimple: 0.09, toneBias: 0.14 },
    { x: 0.96, y: 0.45, z: 1.04, sx: 0.17, sy: 0.11, sz: 0.17, detail: "mini", seed: 607, dimple: 0.09, toneBias: 0.16 },
  ];
  const marigoldLobes: FoliageLobeSpec[] = [
    { x: 1.04, y: 0.45, z: -0.96, sx: 0.17, sy: 0.11, sz: 0.17, detail: "mini", seed: 613, dimple: 0.09, toneBias: 0.14 },
    { x: -0.96, y: 0.45, z: 1.04, sx: 0.17, sy: 0.11, sz: 0.17, detail: "mini", seed: 619, dimple: 0.09, toneBias: 0.16 },
  ];
  const roseGeo = buildSmoothFoliageCanopy(
    roseLobes,
    { crownBaseY: 0.34, crownTopY: 0.58, crownRadius: 1.5, coreHex: 0x99343b, midHex: flowerRose, sunHex: 0xe67c82 },
    { maxXZ: 1.84, minY: 0.30, maxY: 0.62 },
    TEX_LAYER.NONE,
  );
  const marigoldGeo = buildSmoothFoliageCanopy(
    marigoldLobes,
    { crownBaseY: 0.34, crownTopY: 0.58, crownRadius: 1.5, coreHex: 0xb57a1c, midHex: flowerMarigold, sunHex: 0xf7cf65 },
    { maxXZ: 1.84, minY: 0.30, maxY: 0.62 },
    TEX_LAYER.NONE,
  );

  const bodyGeo = mergeAttrGeometries([b.build(), gardenGreens, roseGeo, marigoldGeo]);
  gardenGreens.dispose();
  roseGeo.dispose();
  marigoldGeo.dispose();

  return {
    id: "decorParkGarden",
    body: bodyGeo,
    bounds: { width: 3.8, depth: 3.8, height: 2.4 },
  };
}
