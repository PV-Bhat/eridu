import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  IcosahedronGeometry,
  Matrix3,
  Matrix4,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";

const _m = new Matrix4();
const _p = new Vector3();
const _q = new Quaternion();
const _e = new Euler();
const _s = new Vector3();
const _v = new Vector3();
const _c = new Color();
const _edge = new Vector3();
const _faceNormal = new Vector3();
const triangleCorners = [0, 1, 2] as const;
const quadCorners = [0, 1, 2, 0, 2, 3] as const;

export type Point = readonly [number, number, number];
export type UV = readonly [number, number];
export interface AuthoredLod {
  body: BufferGeometry;
  roof?: BufferGeometry;
}

export interface AssetAnchors {
  pharosLantern?: { x: number; y: number; z: number; radius?: number; height?: number };
}

// Keep the sockets and authored meshes visible through the existing lazy registries.
declare module "./types" {
  interface AssetBundle {
    anchors?: AssetAnchors;
    lod1?: AuthoredLod;
    lod2?: AuthoredLod;
  }
}

export interface FaceFinish {
  /** One value per corner, in polygon order (before the quad is triangulated). */
  uv?: readonly UV[];
  ao?: readonly number[];
}

/** Sentinel indicating "use the owning material's default texture" (`aTexLayer = 0.0` on GPU). */
export const TEX_LAYER_NONE = 0;

/**
 * 22-layer Roman-Eridu Nano Banana PBR `DataArrayTexture` indices (`NONE: 0`, layers `1..22`),
 * matching `ROMAN_TEXTURE_STEMS` in `materials/texture-library.ts` (`slice = layer - 1`).
 *
 * WebGL2 unbound float vertex attributes default to `0.0`, so `0` (`NONE`) safely inherits
 * the owning material's default map on every legacy/merged mesh that omits `aTexLayer`.
 */
export const TEX_LAYER = {
  NONE: 0,
  TRAVERTINE: 1,
  ROMAN_BRICK: 2,
  CREAM_STUCCO: 3,
  OCHRE_STUCCO: 4,
  FLUTED_TRAVERTINE: 5,
  HALF_TIMBER: 6,
  CEDAR_DOOR: 7,
  TIMBER: 8,
  TERRACOTTA: 9,
  TERRACOTTA_OCHRE: 10,
  TERRACOTTA_CRIMSON: 11,
  VERDIGRIS: 12,
  LAPIS_FRIEZE: 13,
  COURTYARD: 14,
  FLAGSTONE: 15,
  QUAY_ASHLAR: 16,
  LINEN_AWNING: 17,
  PINE_BARK: 18,
  FOLIAGE: 19,
  MEADOW: 20,
  LOAM: 21,
  COASTAL_ROCK: 22,
  TRAVERTINE_TRIM: 23,
  TRAVERTINE_RUSTICATED: 24,
  MARBLE_POLYCHROME: 25,
  WINDOW_GLASS: 26,
  SHUTTER_TIMBER: 27,
} as const;

export type TexLayerId = (typeof TEX_LAYER)[keyof typeof TEX_LAYER];

export interface PartTransform {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
  /** Optional `TEX_LAYER.*` slice override (`-1` or omitted uses the composer's active layer). */
  texLayer?: number;
}

/**
 * Clean, deterministic low-poly architectural geometry builder with per-vertex color,
 * baked vertical/ambient-occlusion shading, and crisp flat/beveled normals.
 *
 * All coordinates assume `y = 0` is ground level; `box()` places the box's BOTTOM at `y`
 * by default (`centerY = y + h / 2`), making architectural stacking effortless and gap-free!
 */
export class MeshComposer {
  private positions: number[] = [];
  private normals: number[] = [];
  private colors: number[] = [];
  private uvOverrides: number[] = [];
  private texLayers: number[] = [];
  private activeTexLayer: number = TEX_LAYER_NONE;

  /** Set the active `TEX_LAYER.*` slice for subsequent primitives (`TEX_LAYER_NONE` = default material map). */
  setTexLayer(layer: number): this {
    this.activeTexLayer = layer;
    return this;
  }

  /** Scope a `TEX_LAYER.*` slice across a block of geometry calls, restoring the prior layer cleanly. */
  withTexLayer(layer: number, fn: () => void): this {
    const prev = this.activeTexLayer;
    this.activeTexLayer = layer;
    try {
      fn();
    } finally {
      this.activeTexLayer = prev;
    }
    return this;
  }

  /** Append any BufferGeometry with transform, base hex color, and subtle vertical AO shading. */
  addGeometry(
    src: BufferGeometry,
    colorHex: number,
    t: PartTransform = {},
    ao: { bottom?: number; top?: number; jitter?: number } = {},
  ): this {
    const nonIdx = src.index ? src.toNonIndexed() : src;
    const posAttr = nonIdx.getAttribute("position");
    if (!posAttr) return this;

    // Ensure clean flat-faceted architectural normals before transform
    nonIdx.computeVertexNormals();
    const normAttr = nonIdx.getAttribute("normal");
    // Reserve UV tile 64 for glazing on classic buildings. A local 0..1
    // coordinate per window lets the same material shade a whole facade
    // without adding a mesh or a draw per pane. Preserve seams on all faces.
    if (colorHex === PALETTE.windowGlass && src instanceof BoxGeometry) {
      const uv = nonIdx.getAttribute("uv");
      const start = this.positions.length / 3;
      for (let i=0; i<uv.count; i++) this.uvOverrides.push(start+i,64+uv.getX(i),uv.getY(i));
    }

    _p.set(t.x ?? 0, t.y ?? 0, t.z ?? 0);
    _e.set(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0, "YXZ");
    _q.setFromEuler(_e);
    _s.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1);
    _m.compose(_p, _q, _s);

    const nMat = new Matrix3().getNormalMatrix(_m);
    const baseCol = _c.setHex(colorHex);
    const botMul = ao.bottom ?? 0.84;
    const topMul = ao.top ?? 1.05;
    const jitter = ao.jitter ?? 0.025;
    // Both triangles of a single masonry face must share a finish. A diagonal
    // seam is visible on the broad walls and defeats vertex cache reuse.
    const faceSize = src instanceof BoxGeometry ? 6 : 3;

    // Local Y bounds for crisp per-part vertical shading
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < posAttr.count; i++) {
      const py = posAttr.getY(i);
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const spanY = Math.max(1e-4, maxY - minY);

    for (let i = 0; i < posAttr.count; i++) {
      _v.fromBufferAttribute(posAttr, i);
      const fracY = (_v.y - minY) / spanY;
      _v.applyMatrix4(_m);
      this.positions.push(_v.x, _v.y, _v.z);

      const nx = normAttr ? normAttr.getX(i) : 0;
      const ny = normAttr ? normAttr.getY(i) : 1;
      const nz = normAttr ? normAttr.getZ(i) : 0;
      _v.set(nx, ny, nz).applyMatrix3(nMat).normalize();
      this.normals.push(_v.x, _v.y, _v.z);

      // Subtle directional architectural shading: roofs/tops brighter, undersides darker, tiny natural variation
      const shadeY = botMul + (topMul - botMul) * fracY;
      const sideShade = 0.94 + 0.08 * Math.max(0, _v.y) - 0.07 * Math.max(0, -_v.y);
      const face = Math.floor(i / faceSize);
      const hash = Math.sin(face * 12.9898 + colorHex * 0.0013) * 43758.5453;
      const j = ((hash - Math.floor(hash)) * 2 - 1) * jitter;
      const k = Math.max(0.45, Math.min(1.18, shadeY * sideShade + j));
      this.colors.push(
        Math.min(1, baseCol.r * k),
        Math.min(1, baseCol.g * k),
        Math.min(1, baseCol.b * k),
      );
      this.texLayers.push(t.texLayer ?? this.activeTexLayer);
    }

    if (nonIdx !== src) nonIdx.dispose();
    return this;
  }

  /** A flat triangle or convex quad. Supply vertices counterclockwise from outside. */
  face(hex: number, a: Point, b: Point, c: Point, d?: Point, texLayer?: number, finish?: FaceFinish): this {
    const n = _faceNormal.set(b[0]-a[0], b[1]-a[1], b[2]-a[2])
      .cross(_edge.set(c[0]-a[0], c[1]-a[1], c[2]-a[2])).normalize();
    if (hex === PALETTE.windowGlass && d && !finish?.uv) {
      // Preserve the shared night-glazing shader's local 0..1 pane coordinates.
      const offset = this.positions.length / 3;
      this.uvOverrides.push(offset,64,0, offset+1,65,0, offset+2,65,1, offset+3,64,0, offset+4,65,1, offset+5,64,1);
    }
    const col = _c.setHex(hex);
    const light = finish ? 1 : 0.91 + 0.09 * n.y;
    const layer = texLayer ?? this.activeTexLayer;
    for (const i of d ? quadCorners : triangleCorners) {
      const p = i === 0 ? a : i === 1 ? b : i === 2 ? c : d!;
      const uv = finish?.uv?.[i];
      if (uv) this.uvOverrides.push(this.positions.length / 3, uv[0], uv[1]);
      const k = light * (finish?.ao?.[i] ?? 1);
      this.positions.push(...p);
      this.normals.push(n.x, n.y, n.z);
      this.colors.push(col.r * k, col.g * k, col.b * k);
      this.texLayers.push(layer);
    }
    return this;
  }

  /** Ground-anchored box: bottom sits cleanly at `y`. */
  box(
    w: number,
    h: number,
    d: number,
    colorHex: number,
    x = 0,
    y = 0,
    z = 0,
    ry = 0,
    rx = 0,
    rz = 0,
  ): this {
    const g = new BoxGeometry(w, h, d);
    g.translate(0, h / 2, 0);
    this.addGeometry(g, colorHex, { x, y, z, rx, ry, rz });
    g.dispose();
    return this;
  }

  /** Ground-anchored cylinder or tapered frustum: bottom sits cleanly at `y`. */
  cyl(
    rTop: number,
    rBot: number,
    h: number,
    segs: number,
    colorHex: number,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
  ): this {
    // Round 31 GPU perf trim: cap high radial segments (`>= 12 -> 8`, always even to preserve exact axis-aligned bounds!)
    const effSegs = segs >= 12 ? 8 : segs;
    const g = new CylinderGeometry(rTop, rBot, h, effSegs);
    g.translate(0, h / 2, 0);
    this.addGeometry(g, colorHex, { x, y, z, rx, ry, rz });
    g.dispose();
    return this;
  }

  /** Ground-anchored cone / pyramid roof: bottom sits at `y`. */
  cone(
    r: number,
    h: number,
    segs: number,
    colorHex: number,
    x = 0,
    y = 0,
    z = 0,
    ry = 0,
  ): this {
    const effSegs = segs >= 12 ? 8 : segs;
    const g = new ConeGeometry(r, h, effSegs);
    g.translate(0, h / 2, 0);
    this.addGeometry(g, colorHex, { x, y, z, ry });
    g.dispose();
    return this;
  }

  /** Crisp Mediterranean pitched gable roof (ridge runs along X by default, eaves overhang slightly). */
  gableRoof(
    w: number,
    h: number,
    d: number,
    colorHex: number,
    x = 0,
    y = 0,
    z = 0,
    ry = 0,
  ): this {
    // 3-sided prism rotated to form a crisp triangular gable roof along X
    const hw = w / 2;
    const hd = d / 2;
    const verts = new Float32Array([
      // Front slope (+Z)
      -hw, 0, hd,  hw, 0, hd,  hw, h, 0,
      -hw, 0, hd,  hw, h, 0,  -hw, h, 0,
      // Back slope (-Z)
      hw, 0, -hd, -hw, 0, -hd, -hw, h, 0,
      hw, 0, -hd, -hw, h, 0,   hw, h, 0,
      // Left gable end (-X)
      -hw, 0, -hd, -hw, 0, hd, -hw, h, 0,
      // Right gable end (+X)
      hw, 0, hd,   hw, 0, -hd, hw, h, 0,
      // Underside eaves
      -hw, 0, -hd, hw, 0, -hd, hw, 0, hd,
      -hw, 0, -hd, hw, 0, hd, -hw, 0, hd,
    ]);
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(verts, 3));
    this.addGeometry(g, colorHex, { x, y, z, ry });
    g.dispose();
    return this;
  }

  /** Crisp 4-sided Mediterranean hipped roof (flat ridge on top, sloped all 4 sides). */
  hipRoof(
    w: number,
    h: number,
    d: number,
    ridgeW: number,
    ridgeD: number,
    colorHex: number,
    x = 0,
    y = 0,
    z = 0,
    ry = 0,
  ): this {
    const hw = w / 2;
    const hd = d / 2;
    const rw = Math.min(hw * 0.92, ridgeW / 2);
    const rd = Math.min(hd * 0.92, ridgeD / 2);
    const verts = new Float32Array([
      // +Z slope
      -hw, 0, hd,  hw, 0, hd,  rw, h, rd,
      -hw, 0, hd,  rw, h, rd, -rw, h, rd,
      // -Z slope
      hw, 0, -hd, -hw, 0, -hd, -rw, h, -rd,
      hw, 0, -hd, -rw, h, -rd,  rw, h, -rd,
      // +X slope
      hw, 0, hd,   hw, 0, -hd,  rw, h, -rd,
      hw, 0, hd,   rw, h, -rd,  rw, h, rd,
      // -X slope
      -hw, 0, -hd, -hw, 0, hd, -rw, h, rd,
      -hw, 0, -hd, -rw, h, rd, -rw, h, -rd,
      // Top ridge cap
      -rw, h, rd,  rw, h, rd,   rw, h, -rd,
      -rw, h, rd,  rw, h, -rd, -rw, h, -rd,
    ]);
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(verts, 3));
    this.addGeometry(g, colorHex, { x, y, z, ry });
    g.dispose();
    return this;
  }

  /** Organic low-poly foliage crown / bush / boulder (`IcosahedronGeometry(r * 0.88, 0)` = 20 crisp facets vs 36 -> -44% foliage tris, strictly inside dodecahedron bounds!). */
  dodeca(
    r: number,
    colorHex: number,
    x = 0,
    y = 0,
    z = 0,
    sx = 1,
    sy = 1,
    sz = 1,
    ry = 0,
  ): this {
    const g = new IcosahedronGeometry(r * 0.88, 0);
    this.addGeometry(g, colorHex, { x, y, z, sx, sy, sz, ry });
    g.dispose();
    return this;
  }

  /** Soft domed cap or round haystack. */
  dome(
    r: number,
    segs: number,
    colorHex: number,
    x = 0,
    y = 0,
    z = 0,
    sy = 0.72,
  ): this {
    const effSegs = segs >= 12 ? 8 : segs;
    const vSegs = Math.max(3, Math.min(4, Math.floor(effSegs / 2)));
    const g = new SphereGeometry(r, effSegs, vSegs, 0, Math.PI * 2, 0, Math.PI * 0.54);
    this.addGeometry(g, colorHex, { x, y, z, sy });
    g.dispose();
    return this;
  }

  /** Helper: stone foundation plinth with subtle beveled step. */
  plinth(w: number, d: number, h: number, stoneHex = 0xa99e8e, x = 0, y = 0, z = 0, ry = 0): this {
    this.box(w, h * 0.65, d, stoneHex, x, y, z, ry);
    this.box(w * 0.94, h * 0.35, d * 0.94, stoneHex + 0x0a0908, x, y + h * 0.65, z, ry);
    return this;
  }

  /** Finalize into a single merged, lightweight BufferGeometry with automatic world-scale box/slope UVs for PBR textures. */
  build(): BufferGeometry {
    const geo = new BufferGeometry();
    const posArr = new Float32Array(this.positions);
    const normArr = new Float32Array(this.normals);
    const colArr = new Float32Array(this.colors);
    const vCount = posArr.length / 3;
    const uvArr = new Float32Array(vCount * 2);
    const UV_SCALE = 0.42; // consistent architectural tile scale across all 50 assets

    for (let i = 0; i < vCount; i++) {
      const px = posArr[i * 3]!;
      const py = posArr[i * 3 + 1]!;
      const pz = posArr[i * 3 + 2]!;
      const nx = Math.abs(normArr[i * 3]!);
      const nz = Math.abs(normArr[i * 3 + 2]!);

      const up = normArr[i * 3 + 1]!;
      const run = Math.hypot(nx, nz);
      if (run < 1e-5) {
        uvArr[i * 2] = px * UV_SCALE;
        uvArr[i * 2 + 1] = pz * UV_SCALE;
      } else if (up > 1e-5) {
        // Project world down onto the face. The signed horizontal normal
        // selects the right fall on both sides, including rotated hips.
        const x = normArr[i * 3]! / run;
        const z = normArr[i * 3 + 2]! / run;
        uvArr[i * 2] = (pz * x - px * z) * UV_SCALE;
        uvArr[i * 2 + 1] = ((px * x + pz * z) * up - py * run) * UV_SCALE;
      } else if (nx >= nz) {
        uvArr[i * 2] = pz * UV_SCALE;
        uvArr[i * 2 + 1] = py * UV_SCALE;
      } else {
        uvArr[i * 2] = px * UV_SCALE;
        uvArr[i * 2 + 1] = py * UV_SCALE;
      }
    }

    for (let i=0; i<this.uvOverrides.length; i+=3) {
      const j = this.uvOverrides[i]! * 2;
      uvArr[j] = this.uvOverrides[i+1]!;
      uvArr[j+1] = this.uvOverrides[i+2]!;
    }
    const texLayerArr = new Float32Array(vCount);
    for (let i = 0; i < vCount; i++) {
      const raw = this.texLayers[i] ?? TEX_LAYER.NONE;
      // Preserve both base PBR layers (`1..22`) and roof-tint-flagged layers (`32..54` = base + 32).
      texLayerArr[i] = (raw >= 1 && raw <= 27) || (raw >= 32 && raw <= 59) ? Math.floor(raw) : 0;
    }
    geo.setAttribute("position", new BufferAttribute(posArr, 3));
    geo.setAttribute("normal", new BufferAttribute(normArr, 3));
    geo.setAttribute("uv", new BufferAttribute(uvArr, 2));
    geo.setAttribute("color", new BufferAttribute(colArr, 3));
    geo.setAttribute("aTexLayer", new BufferAttribute(texLayerArr, 1));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }
}

/** Curated Caesar III / Mediterranean architectural material color constants (muted, cohesive, daylight-true). */
export const PALETTE = {
  plasterCream: 0xead2a8,
  plasterWarm: 0xe3be8e,
  plasterShadow: 0xcab89d,
  stoneLight: 0xe6d9bf,
  stoneMid: 0x9e9485,
  stoneDark: 0x7b7266,
  terracotta: 0xb9573a,
  brickWarm: 0xa64d32,
  brickDark: 0x7a3724,
  timberLight: 0xa87c4f,
  timberMid: 0x7d5634,
  timberDark: 0x543821,
  thatch: 0xcba963,
  strawGold: 0xd9b554,
  wheatRich: 0xd4aa42,
  flaxBlue: 0x5c8ab5,
  flaxStem: 0x6f8f54,
  clayOchre: 0xb86d42,
  clayDeep: 0x8f4e2d,
  soilDark: 0x6d563d,
  iron: 0x45494e,
  brass: 0x9a7838,
  windowDark: 0x2c2926,
  windowGlass: 0x192a34,
  hearthGlow: 0xe87b2a,
  clothCream: 0xede6d6,
  clothTeal: 0x3b7f87,
  clothCrimson: 0xa63c3c,
  clothOchre: 0xc9933b,
  leafLight: 0x5f8541,
  leafMid: 0x486b32,
  leafDark: 0x345125,
  grapePurple: 0x6b3a6e,
  waterBlue: 0x3a73a8,
  whiteRoofBase: 0xffffff,
} as const;

export const PORT = {
  stone: 0xe6d9bf, shade: 0xcbb899, base: 0xb6a287, cream: 0xead2a8, ochre: 0xe3be8e,
  cornice: 0xf6e8cb, lapis: 0x2e4c8a, bronze: 0x9a7838, patina: 0x5d7e6c, gilt: 0xd4a354,
  cedar: 0x77412b, recess: 0x352922, red: 0x9c3a2b, tile: 0xb9573a, white: 0xffffff,
} as const;

/** Local +Z is the street. Dimensions are the existing placement envelope, in metres. */
export class PortBuilding {
  readonly body = new MeshComposer();
  readonly roof = new MeshComposer();

  constructor(readonly id: string, readonly w: number, readonly d: number, readonly h: number) {}

  finish(animated?: import("./types").AnimatedSubPart): import("./types").AssetBundle {
    return {
      id: this.id, body: this.body.build(), roof: this.roof.build(),
      bounds: { width: this.w, depth: this.d, height: this.h },
      ...(animated ? { animated } : {}),
    };
  }

  /** Single exposed face, including reveals on the returns of the building. */
  panel(x: number, y: number, z: number, w: number, h: number, hex: number, yaw = 0) {
    const dx = Math.cos(yaw) * w / 2, dz = -Math.sin(yaw) * w / 2;
    this.body.face(hex, [x-dx,y,z-dz], [x+dx,y,z+dz], [x+dx,y+h,z+dz], [x-dx,y+h,z-dz]);
  }

  /** Radial wedge faces and a continuous soffit. The opening is clear through the wall. */
  arch(x: number, y: number, z: number, r: number, depth: number, yaw = 0, segments = 7, spandrel = true) {
    const b = this.body;
    const stone = r * 0.21;
    const point = (u: number, v: number, t: number): Point =>
      [x + u * Math.cos(yaw) + t * Math.sin(yaw), y + v, z - u * Math.sin(yaw) + t * Math.cos(yaw)];
    const arc = (i: number, rad: number, t: number) => point(Math.cos(i*Math.PI/segments)*rad, Math.sin(i*Math.PI/segments)*rad, t);
    for (let i = 0; i < segments; i++) {
      const key = i * 2 + 1 === segments;
      const t = depth / 2;
      for (const side of [-1, 1]) {
        const a = side > 0 ? i : i + 1, e = a + side;
        const outer = r + stone;
        const c = arc(a, outer, t*side), d = arc(e, outer, t*side);
        b.face(key ? PORT.cornice : i % 2 ? PORT.stone : PORT.shade,
          arc(a,r,t*side), c, d, arc(e,r,t*side));
        if (spandrel) {
          const top = (n: number) => point(Math.cos(n*Math.PI/segments)*outer, outer * 1.04, t*side);
          b.face(PORT.stone, c, top(a), top(e), d);
        }
      }
      b.face(PORT.base, arc(i,r,t), arc(i+1,r,t), arc(i+1,r,-t), arc(i,r,-t));
    }
  }

  /** Door leaf set cleanly behind proud travertine jambs & archivolt (zero coplanar Z-fighting!). */
  door(x: number, y: number, z: number, w: number, h: number, bronze = false) {
    const r = w * 0.5, spring = y + h - r, t = Math.max(0.08, w * 0.105);
    const recessZ = z + 0.032;
    const leafZ = recessZ + 0.040;
    const bronzeZ = leafZ + 0.043;
    const surroundDepth = Math.max(0.15, leafZ - z + 0.08);
    const surroundCenterZ = z + surroundDepth * 0.5;
    const jambH = Math.max(0.08, h - r);

    // Deep shaded doorway backing & arched tympanum (`+0.032u` clear of wall face)
    this.panel(x, y, recessZ, w, jambH, PORT.recess);
    for (let i = 0; i < 7; i++) {
      const p = (a: number): Point => [x + r * Math.cos(a * Math.PI / 7), spring + r * Math.sin(a * Math.PI / 7), recessZ];
      this.body.face(PORT.recess, [x, spring, recessZ], p(i), p(i + 1));
    }

    for (const s of [-1, 1]) {
      // Twin carved cedar door leaves (`+0.040u` clear in front of recess backing)
      this.body.withTexLayer(TEX_LAYER.CEDAR_DOOR, () => {
        this.panel(x + s * w * 0.225, y + 0.02, leafZ, w * 0.41, Math.max(0.04, jambH * 0.96 - 0.02), bronze ? 0x75502e : PORT.cedar);
      });
      if (bronze) {
        this.panel(x + s * w * 0.225, y + jambH * 0.16, bronzeZ, w * 0.29, jambH * 0.68, PORT.bronze);
      }
      // Proud carved travertine jamb (`>= 0.15u` deep, flush back at `z`, generous `>= 0.08u` reveal ahead of door leaf)
      this.body.withTexLayer(TEX_LAYER.TRAVERTINE, () => {
        this.body.box(t, jambH, surroundDepth, PORT.stone, x + s * (r + t * 0.5), y, surroundCenterZ);
        // Subtle impost molding bridging jamb cleanly into archivolt spring
        this.body.box(t * 1.18, Math.min(0.09, t * 0.72), surroundDepth + 0.025, PORT.cornice, x + s * (r + t * 0.5), spring - 0.03, surroundCenterZ + 0.012);
      });
    }

    // Grounded travertine threshold sill + continuous proud Roman archivolt (`>= 0.08u` ahead of tympanum)
    this.body.withTexLayer(TEX_LAYER.TRAVERTINE, () => {
      this.body.box(w + t * 2.25, Math.min(0.06, t * 0.55), surroundDepth + 0.04, PORT.shade, x, y, surroundCenterZ + 0.02);
      this.arch(x, spring, surroundCenterZ, r, surroundDepth, 0, 7, false);
    });
  }

  /** Open-ended tapered shaft. The base and projecting capital seal the ends. */
  column(x: number, y: number, z: number, h: number, r: number, fluted = false) {
    const b = this.body, n = fluted ? 16 : 6, foot = r * 0.62, neck = y+h-r*1.18;
    b.box(r*2.5,foot,r*2.5,PORT.shade,x,y,z);
    const p = (i: number, py: number, scale: number): Point => {
      const a = i * Math.PI * 2 / n;
      const rad = r * scale * (fluted && i%2 ? 0.84 : 1);
      return [x+Math.sin(a)*rad,py,z+Math.cos(a)*rad];
    };
    for (let i = 0; i < n; i++) {
      const colLayer = fluted ? TEX_LAYER.FLUTED_TRAVERTINE : TEX_LAYER.TRAVERTINE;
      b.face(fluted && i%2 ? 0xdac9aa : PORT.stone, p(i,y+foot,1),p(i+1,y+foot,1),p(i+1,neck,0.84),p(i,neck,0.84), colLayer);
      if (fluted) b.face(i%2 ? PORT.shade : PORT.cornice, p(i,neck,0.84),p(i+1,neck,0.84),p(i+1,y+h-r*0.4,1.35),p(i,y+h-r*0.4,1.35), TEX_LAYER.TRAVERTINE);
    }
    const cap = fluted ? r*0.4 : r*1.18;
    b.box(r*2.82,cap,r*2.82,PORT.cornice,x,y+h-cap,z);
  }

  /** Tiled ridge runs into the lot, with the stone front flush to the cornice. */
  pediment(x: number, y: number, front: number, w: number, depth: number, rise: number, teeth = 7) {
    const b = this.body, t = Math.min(w*0.038, rise*0.25), z = front - depth/2;
    b.box(w,t,depth,PORT.cornice,x,y,z);
    this.roof.gableRoof(depth,rise,w,PORT.white,x,y+t,z,Math.PI/2);
    for (const side of [-1,1]) {
      const f = z + side * (depth/2+0.008);
      b.face(PORT.stone,[x-side*w*0.49,y+t,f],[x+side*w*0.49,y+t,f],[x,y+t+rise*0.985,f]);
    }
    for (const s of [-1,1]) {
      const g = new BoxGeometry(Math.hypot(w/2,rise), t*0.6, t*0.75);
      b.addGeometry(g, PORT.cornice, { x:x+s*w/4, y:y+t+rise/2, z:front+0.024, rz:-s*Math.atan2(rise,w/2) });
      g.dispose();
    }
    if (teeth>=11) {
      // Gilt shield with paired flanking reliefs in the tympanum.
      b.cyl(rise*0.217,rise*0.213,t*0.36,10,PORT.bronze,x,y+t+rise*0.38,front+0.009,Math.PI/2);
      for(const dir of [-1,1]) {
        const f=front+0.014;
        b.face(PORT.shade,[x+dir*w*0.056,y+t+rise*0.2,f],[x+dir*w*0.32,y+t+rise*0.2,f],
          [x+dir*w*0.09,y+t+rise*0.49,f]);
        b.face(PORT.shade,[x+dir*w*0.09,y+t+rise*0.49,f],[x+dir*w*0.32,y+t+rise*0.2,f],
          [x+dir*w*0.056,y+t+rise*0.2,f]);
      }
    }
    for (let i=0; i<teeth; i++) {
      b.box(t*0.7,t*0.7,t*0.7,PORT.cornice,x+w*((i+0.5)/teeth-0.5)*0.93,y-t*0.65,front-t*0.22);
    }
  }

  portico(x: number, base: number, z: number, w: number, h: number, depth: number, count: number, fluted: boolean, rise = w*0.18) {
    const b = this.body, r = w/(count*5.45);
    const shaft = h - w*0.076;
    for (let i=0; i<count; i++) this.column(x+w*0.84*(i/(count-1)-0.5),base,z-r*1.75,shaft,r,fluted);
    b.box(w*0.96,w*0.076,depth,PORT.shade,x,base+shaft,z-depth/2);
    b.box(w*0.964,w*0.024,depth+0.018,PORT.lapis,x,base+shaft+w*0.023,z-depth/2);
    this.pediment(x,base+h,z,w,depth,rise,fluted ? 13 : 7);
  }

  /** Low steps run back from the kerb to the cella. */
  stairs(w: number, z: number, run: number, rise: number, steps: number) {
    for (let i=0; i<steps; i++) this.body.box(w, rise*(i+1)/steps, run/steps, i%2 ? PORT.stone : PORT.shade,
      0,0,z-(i+0.5)*run/steps);
  }
}
