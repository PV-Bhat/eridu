import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  IcosahedronGeometry,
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
  private panes: number[] = [];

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
      for (let i=0; i<uv.count; i++) this.panes.push(start+i,64+uv.getX(i),uv.getY(i));
    }

    _p.set(t.x ?? 0, t.y ?? 0, t.z ?? 0);
    _e.set(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0, "YXZ");
    _q.setFromEuler(_e);
    _s.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1);
    _m.compose(_p, _q, _s);

    const nMat = new Matrix4().extractRotation(_m);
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
      _v.set(nx, ny, nz).applyMatrix4(nMat).normalize();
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
    }

    if (nonIdx !== src) nonIdx.dispose();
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
      const ny = Math.abs(normArr[i * 3 + 1]!);
      const nz = Math.abs(normArr[i * 3 + 2]!);

      if (ny >= 0.45) {
        // Roof slopes & horizontal terraces: align U along eaves and V cleanly down the slope
        if (nz >= nx) {
          uvArr[i * 2] = px * UV_SCALE;
          uvArr[i * 2 + 1] = (pz + py * 0.72) * UV_SCALE;
        } else {
          uvArr[i * 2] = pz * UV_SCALE;
          uvArr[i * 2 + 1] = (px + py * 0.72) * UV_SCALE;
        }
      } else if (nx >= nz) {
        uvArr[i * 2] = pz * UV_SCALE;
        uvArr[i * 2 + 1] = py * UV_SCALE;
      } else {
        uvArr[i * 2] = px * UV_SCALE;
        uvArr[i * 2 + 1] = py * UV_SCALE;
      }
    }

    for (let i=0; i<this.panes.length; i+=3) {
      const j = this.panes[i]! * 2;
      uvArr[j] = this.panes[i+1]!;
      uvArr[j+1] = this.panes[i+2]!;
    }
    geo.setAttribute("position", new BufferAttribute(posArr, 3));
    geo.setAttribute("normal", new BufferAttribute(normArr, 3));
    geo.setAttribute("uv", new BufferAttribute(uvArr, 2));
    geo.setAttribute("color", new BufferAttribute(colArr, 3));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }
}

/** Curated Caesar III / Mediterranean architectural material color constants (muted, cohesive, daylight-true). */
export const PALETTE = {
  plasterCream: 0xe6dcc8,
  plasterWarm: 0xdccbb0,
  plasterShadow: 0xcab89d,
  stoneLight: 0xbcb3a4,
  stoneMid: 0x9e9485,
  stoneDark: 0x7b7266,
  terracotta: 0xb55d3c,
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
  brass: 0xc79e4a,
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
