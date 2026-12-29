import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";
import type { AssetBundle, AssetRegistry } from "./assets/types";
import { buildStonePine, buildTreeCoastalPalm, buildTreeOlive } from "./assets/mediterranean-trees";
import type { ObservatoryMaterials } from "./materials";
import { parcelSeed } from "./masonry";

export type Planting = {
  species: "cypress" | "olive" | "palm" | "stonePine" | "broadleaf";
  x: number;
  y: number;
  z: number;
  height: number;
};
export type ShrubPlanting = {
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  bloom?: boolean;
};

interface ShrubCardSpec {
  cx: number;
  cy: number;
  cz: number;
  width: number;
  height: number;
  bow: number;
  rx?: number;
  ry: number;
  aoBot: number;
  aoTop: number;
}

// Multi-card bowed botanical leaf-card cluster sharing the painted alpha-cutout
// broadleaf canopy texture, wind sway and dappled shadows (unit radius, unit height).
function buildBotanicalShrubGeometry(): BufferGeometry {
  const cards: ShrubCardSpec[] = [
    // 3 radial-star crossed vertical bowed foliage cards (0°, 60°, 120°)
    { cx: 0, cy: 0.50, cz: 0, width: 1.92, height: 1.02, bow: 0.22, ry: 0.0, aoBot: 0.68, aoTop: 1.0 },
    { cx: 0, cy: 0.52, cz: 0, width: 1.88, height: 1.00, bow: 0.22, ry: Math.PI / 3, aoBot: 0.68, aoTop: 1.0 },
    { cx: 0, cy: 0.48, cz: 0, width: 1.90, height: 0.98, bow: 0.22, ry: (Math.PI * 2) / 3, aoBot: 0.68, aoTop: 1.0 },
    // 3 lower skirt sprigs angled gently outward for dense organic silhouette
    { cx: 0.22, cy: 0.36, cz: 0.14, width: 1.48, height: 0.80, bow: 0.20, rx: 0.28, ry: Math.PI / 6, aoBot: 0.64, aoTop: 0.94 },
    { cx: -0.22, cy: 0.38, cz: 0.12, width: 1.44, height: 0.78, bow: 0.20, rx: 0.28, ry: (Math.PI * 5) / 6, aoBot: 0.64, aoTop: 0.94 },
    { cx: 0.02, cy: 0.34, cz: -0.24, width: 1.46, height: 0.76, bow: 0.20, rx: 0.28, ry: (Math.PI * 3) / 2, aoBot: 0.64, aoTop: 0.94 },
    // 2 softly cupped overhead crown cards so elevated cameras see full feathery greenery
    { cx: 0.04, cy: 0.76, cz: 0.03, width: 1.66, height: 1.56, bow: 0.28, rx: -Math.PI * 0.40, ry: 0.42, aoBot: 0.78, aoTop: 1.0 },
    { cx: -0.05, cy: 0.80, cz: -0.03, width: 1.46, height: 1.40, bow: 0.26, rx: -Math.PI * 0.42, ry: 1.98, aoBot: 0.82, aoTop: 1.0 },
    // Low rooting collar card so close street-level cameras see foliage nestled firmly into soil
    { cx: 0.0, cy: 0.20, cz: 0.0, width: 1.58, height: 1.52, bow: 0.16, rx: -Math.PI * 0.46, ry: 1.15, aoBot: 0.56, aoTop: 0.78 },
  ];

  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const q = new Quaternion();
  const e = new Euler();
  const v = new Vector3();
  const n = new Vector3();

  for (const c of cards) {
    e.set(c.rx ?? 0, c.ry, 0, "YXZ");
    q.setFromEuler(e);
    const hw = c.width * 0.5;
    const hh = c.height * 0.5;
    const midY = 0;
    const bow = c.bow;
    // 6-vertex, 4-triangle gently bowed quad (matches alpha-card foliage seamlessly)
    const pts: readonly [number, number, number, number, number, number][] = [
      [-hw, -hh, 0, 0, 0, c.aoBot],
      [hw, -hh, 0, 1, 0, c.aoBot],
      [-hw * 0.92, midY, bow, 0, 0.52, (c.aoBot + c.aoTop) * 0.52],
      [hw * 0.92, midY, bow, 1, 0.52, (c.aoBot + c.aoTop) * 0.52],
      [-hw * 0.78, hh, bow * 0.38, 0, 1, c.aoTop],
      [hw * 0.78, hh, bow * 0.38, 1, 1, c.aoTop],
    ];
    const worldPts = pts.map(([lx, ly, lz, u, vt, ao]) => {
      v.set(lx, ly, lz).applyQuaternion(q);
      const wx = c.cx + v.x;
      const wy = Math.max(0.02, c.cy + v.y);
      const wz = c.cz + v.z;
      // Soft radial dome normal so foliage shades smoothly from every sun angle
      n.set(wx, wy - 0.15, wz).normalize();
      return [wx, wy, wz, n.x, n.y, n.z, u, vt, ao] as const;
    });
    const tris: readonly [number, number, number][] = [
      [0, 1, 3],
      [0, 3, 2],
      [2, 3, 5],
      [2, 5, 4],
    ];
    for (const [ia, ib, ic] of tris) {
      for (const idx of [ia, ib, ic]) {
        const p = worldPts[idx]!;
        pos.push(p[0], p[1], p[2]);
        norm.push(p[3], p[4], p[5]);
        uv.push(p[6], p[7]);
        col.push(p[8], p[8], p[8]);
      }
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("normal", new BufferAttribute(new Float32Array(norm), 3));
  geo.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  geo.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

// Delicate cupped multi-petal oleander/bougainvillea blossom rosettes nestled on
// the upper leafy crown (replaces crude giant triangular pink spikes).
function buildShrubBlossomGeometry(): BufferGeometry {
  const clusters: readonly [number, number, number, number][] = [
    [0.24, 0.74, 0.18, 0.15],
    [-0.26, 0.68, 0.14, 0.14],
    [0.06, 0.84, -0.22, 0.14],
    [-0.14, 0.56, -0.26, 0.12],
    [0.28, 0.54, -0.10, 0.12],
  ];
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];
  const petals = 5;
  for (let ci = 0; ci < clusters.length; ci++) {
    const [cx, cy, cz, r] = clusters[ci]!;
    const phase = ci * 1.13;
    for (let p = 0; p < petals; p++) {
      const a0 = phase + (p / petals) * Math.PI * 2;
      const aMid = a0 + Math.PI / petals;
      const a1 = a0 + (Math.PI * 2) / petals;
      const lift = r * 0.42;
      const tipR = r * 1.05;
      const ax = cx, ay = cy, az = cz;
      const bx = cx + Math.cos(a0) * r * 0.62, by = cy + lift * 0.55, bz = cz + Math.sin(a0) * r * 0.62;
      const dx = cx + Math.cos(aMid) * tipR, dy = cy + lift, dz = cz + Math.sin(aMid) * tipR;
      const ex = cx + Math.cos(a1) * r * 0.62, ey = cy + lift * 0.55, ez = cz + Math.sin(a1) * r * 0.62;
      const shade = p % 2 === 0 ? 1.0 : 0.90;
      const push = (x: number, y: number, z: number, s: number) => {
        pos.push(x, y, z);
        norm.push(0, 1, 0);
        col.push(s, s * 0.96, s * 0.94);
      };
      push(ax, ay, az, shade * 0.84);
      push(bx, by, bz, shade);
      push(dx, dy, dz, Math.min(1, shade * 1.04));
      push(ax, ay, az, shade * 0.84);
      push(dx, dy, dz, Math.min(1, shade * 1.04));
      push(ex, ey, ez, shade);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("normal", new BufferAttribute(new Float32Array(norm), 3));
  geo.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

const SHRUB_FOLIAGE_TINTS = [0x8ea672, 0x7c9665, 0xa2b37c, 0x6f8b5b, 0x8a9d6a, 0x99ab78] as const;
const SHRUB_BLOSSOM_TINTS = [0xc9564e, 0xdd8d7a, 0xb34354, 0xebcb9e, 0xd46b4b] as const;
const CYPRESS_CANOPY_TINTS = [0xedf3e2, 0xe2ebd5, 0xf4f7ea, 0xd8e4c8, 0xe8efda] as const;
const OLIVE_CANOPY_TINTS = [0xf0f4e6, 0xe5ecd8, 0xf6f8ec, 0xdbe5ca, 0xebf1dc] as const;
const PALM_CANOPY_TINTS = [0xf4f8e8, 0xe8f2d8, 0xf8f9ee, 0xdce8ca, 0xeff4de] as const;
const PINE_CANOPY_TINTS = [0xedf2e0, 0xe2e9d2, 0xf3f5e8, 0xd7e0c5, 0xe7edd8] as const;

/** Route legacy `"cypress" | "olive"` placements into all 5 Caesar V botanical species cleanly by terrain elevation & deterministic hash. */
function resolveGroveSpecies(p: Planting, allowPalms = true): Planting["species"] {
  if (p.species === "palm") return allowPalms ? "palm" : "olive";
  if (p.species === "stonePine" || p.species === "broadleaf") return p.species;
  const seed = parcelSeed(p.x * 1.13 + 3.7, p.z * 0.91 - 5.2);
  if (p.species === "cypress") {
    // Low waterfront promenades mix occasional graceful coastal palms beside Tuscan cypresses
    return allowPalms && p.y <= 0.55 && seed < 0.16 ? "palm" : "cypress";
  }
  if (!allowPalms) {
    // Agricultural orchards: authentic Mediterranean gnarled olives & stone pines (zero palms in farm rows!)
    if (seed > 0.76) return "stonePine";
    if (seed > 0.62) return "broadleaf";
    return "olive";
  }
  // `olive` -> Coastal Palms along waterfront/beaches, Stone Pines on hills/rural fringes,
  // Plane Trees (broadleaf) in sunny courts, and Gnarled Silvery-Sage Olives across groves!
  if (p.y <= 0.65 || (p.y <= 1.25 && seed < 0.24)) return "palm";
  if (p.y >= 2.2 || seed > 0.72) return "stonePine";
  if (seed >= 0.42) return "broadleaf";
  return "olive";
}

/** Build compact smooth-shaded LOD1 (~100–160 tris) and LOD2 (~28–40 tris) tree hulls for 80–95% fewer overview tree tris! */
function buildTreeLodBundle(
  type: Planting["species"],
  lod: 1 | 2,
): { body: BufferGeometry; roof: BufferGeometry } {
  const isCypress = type === "cypress";
  const isPalm = type === "palm";
  const isPine = type === "stonePine";
  const isOlive = type === "olive";

  const trunkH = isPalm ? 4.4 : isPine ? 3.8 : isCypress ? 2.8 : isOlive ? 2.0 : 2.5;
  const rBot = isCypress ? 0.22 : isPalm ? 0.22 : 0.26;
  const rTop = isCypress ? 0.08 : 0.11;
  const trunk = new CylinderGeometry(rTop, rBot, trunkH, lod === 1 ? 4 : 3);
  trunk.translate(0, trunkH * 0.5, 0);
  const tNonIdx = trunk.index ? trunk.toNonIndexed() : trunk;
  if (tNonIdx !== trunk) trunk.dispose();
  tNonIdx.computeVertexNormals();
  const tCol = new Color().setHex(isOlive ? 0x82786a : isPalm ? 0x8c6b4a : 0x7b563c);
  const tCount = tNonIdx.getAttribute("position").count;
  const tColors = new Float32Array(tCount * 3);
  const tTex = new Float32Array(tCount);
  for (let i = 0; i < tCount; i++) {
    tColors[i * 3] = tCol.r;
    tColors[i * 3 + 1] = tCol.g;
    tColors[i * 3 + 2] = tCol.b;
    tTex[i] = 18; // TEX_LAYER.PINE_BARK
  }
  tNonIdx.setAttribute("color", new BufferAttribute(tColors, 3));
  tNonIdx.setAttribute("aTexLayer", new BufferAttribute(tTex, 1));

  const crownGeo = lod === 1 ? new OctahedronGeometry(1, 1) : new IcosahedronGeometry(1, 0);
  const cNonIdx = crownGeo.index ? crownGeo.toNonIndexed() : crownGeo;
  if (cNonIdx !== crownGeo) crownGeo.dispose();

  const cy = isPalm ? 4.65 : isPine ? 4.68 : isCypress ? 3.25 : isOlive ? 2.95 : 3.45;
  const sx = isCypress ? 0.68 : isPine ? 2.18 : isPalm ? 1.85 : isOlive ? 1.62 : 1.72;
  const sy = isCypress ? 2.25 : isPine ? 0.80 : isPalm ? 0.90 : isOlive ? 1.05 : 1.18;
  const sz = sx * 0.96;

  const pos = cNonIdx.getAttribute("position");
  const norm = new Float32Array(pos.count * 3);
  const col = new Float32Array(pos.count * 3);
  const uv = new Float32Array(pos.count * 2);
  const tex = new Float32Array(pos.count);
  const cCore = new Color().setHex(isOlive ? 0x5c6e56 : isCypress ? 0x3a572c : isPine ? 0x3f5f30 : 0x3f602f);
  const cSun = new Color().setHex(isOlive ? 0xa5b999 : isCypress ? 0x628f48 : isPine ? 0x769c4c : isPalm ? 0x7ca64e : 0x86ad54);
  const cTmp = new Color();
  const nTmp = new Vector3();

  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);
    const taper = isCypress ? Math.max(0.24, 1 - 0.62 * (uy * 0.5 + 0.5)) : 1;
    const vx = ux * sx * taper;
    const vy = Math.max(0.65, cy + uy * sy);
    const vz = uz * sz * taper;
    pos.setXYZ(i, vx, vy, vz);
    nTmp.set(ux, uy + 0.35, uz).normalize();
    norm[i * 3] = nTmp.x;
    norm[i * 3 + 1] = nTmp.y;
    norm[i * 3 + 2] = nTmp.z;
    const f = Math.max(0, Math.min(1, uy * 0.5 + 0.5));
    cTmp.copy(cCore).lerp(cSun, f);
    col[i * 3] = cTmp.r;
    col[i * 3 + 1] = cTmp.g;
    col[i * 3 + 2] = cTmp.b;
    uv[i * 2] = ux * 0.5 + 0.5;
    uv[i * 2 + 1] = uy * 0.5 + 0.5;
    tex[i] = 19; // TEX_LAYER.FOLIAGE
  }
  cNonIdx.setAttribute("normal", new BufferAttribute(norm, 3));
  cNonIdx.setAttribute("color", new BufferAttribute(col, 3));
  cNonIdx.setAttribute("uv", new BufferAttribute(uv, 2));
  cNonIdx.setAttribute("aTexLayer", new BufferAttribute(tex, 1));
  cNonIdx.computeBoundingBox();
  cNonIdx.computeBoundingSphere();

  return { body: tNonIdx, roof: cNonIdx };
}

const TREE_LOD1_DIST_SQ = 92 * 92;

// The market, courts and original avenues share the same bark, leaf
// cards, alpha-tested shadows and wind uniforms. Only site and scale vary.
export function createGroves(assets:AssetRegistry,mats:ObservatoryMaterials,opts?:{allowPalms?:boolean}){
  const allowPalms = opts?.allowPalms !== false;
  const group=new Group(), matrix=new Matrix4(), scale=new Vector3(), tint=new Color(), euler=new Euler(), quat=new Quaternion(), pos=new Vector3();
  const aoGeo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const aoMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    vertexShader: `varying vec2 vUv;
      void main() { vUv = uv - 0.5; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec2 vUv;
      void main() {
        float r2 = dot(vUv, vUv);
        float a = 0.42 * exp(-r2 * 13.5);
        if (a < 0.01) discard;
        gl_FragColor = vec4(0.08, 0.06, 0.035, a);
      }`,
  });
  const extraBundles: AssetBundle[] = [];
  const palmBundle = buildTreeCoastalPalm();
  const oliveBundle = buildTreeOlive();
  const pineBundle = buildStonePine();
  extraBundles.push(palmBundle, oliveBundle, pineBundle);

  const treeBundleFor = (type: Planting["species"]): AssetBundle => {
    switch (type) {
      case "cypress": return assets.treeCypress;
      case "broadleaf": return assets.treeBroadleaf;
      case "palm": return palmBundle;
      case "stonePine": return pineBundle;
      case "olive": return oliveBundle;
    }
  };
  const paletteFor = (type: Planting["species"]) => {
    switch (type) {
      case "cypress": return CYPRESS_CANOPY_TINTS;
      case "palm": return PALM_CANOPY_TINTS;
      case "stonePine": return PINE_CANOPY_TINTS;
      default: return OLIVE_CANOPY_TINTS;
    }
  };
  const lastLodCamPos = new Vector3(1e9, 1e9, 1e9);
  const lodRebucketFns: Array<(camPos: Vector3) => void> = [];
  const syncAllLods = (camPos: Vector3) => {
    if (camPos.distanceToSquared(lastLodCamPos) < 144) return;
    lastLodCamPos.copy(camPos);
    for (const fn of lodRebucketFns) fn(camPos);
  };

  // Single shared contact-AO InstancedMesh across all 5 species (-4 draws per createGroves instance!).
  const TOTAL_TREE_CAP = 1536 + 768 + 768 + 768 + 512;
  const sharedContactAO = new InstancedMesh(aoGeo, aoMat, TOTAL_TREE_CAP);
  sharedContactAO.name = "Pastoral · shared contactAO";
  sharedContactAO.frustumCulled = false;
  sharedContactAO.count = 0;
  sharedContactAO.visible = false;
  group.add(sharedContactAO);

  type TreeEntry = { x: number; y: number; z: number; mat: Matrix4; aoMat: Matrix4; hex: number };

  const trees=(type:Planting["species"], cap = 1024)=>{
    const tall=type==="cypress";
    const isPalm=type==="palm";
    const tree=treeBundleFor(type);
    const lod1 = buildTreeLodBundle(type, 1);
    const entries: TreeEntry[] = [];

    const makePair = (bodyGeo: BufferGeometry, roofGeo: BufferGeometry, tag: string, castShad: boolean) => {
      const tr = new InstancedMesh(bodyGeo, mats.assetTimberMat, cap);
      const lv = new InstancedMesh(roofGeo, mats.assetFoliageMat ?? mats.assetBodyMat, cap);
      for (const mesh of [tr, lv]) {
        mesh.name = `Pastoral · ${type} ${tag}${mesh === tr ? " bark" : " foliage"}`;
        mesh.frustumCulled = false;
        mesh.count = 0;
        mesh.visible = false;
        mesh.castShadow = castShad;
        mesh.receiveShadow = true;
        // Pre-allocate white instanceColor on BOTH bark & foliage so shared USE_INSTANCING_COLOR
        // programs never sample uninitialized (0,0,0) black on promoted LOD0 trees/trunks!
        mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
        group.add(mesh);
      }
      return { tr, lv };
    };
    const p0 = makePair(tree.body, tree.roof!, "L0", true);
    const p1 = makePair(lod1.body, lod1.roof, "L1", false);
    const palette = paletteFor(type);

    const rebucket = (camPos: Vector3) => {
      let c0 = 0, c1 = 0;
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i]!;
        const dx = e.x - camPos.x;
        const dy = e.y - camPos.y;
        const dz = e.z - camPos.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        const dst = d2 < TREE_LOD1_DIST_SQ ? p0 : p1;
        const idx = d2 < TREE_LOD1_DIST_SQ ? c0++ : c1++;
        dst.tr.setMatrixAt(idx, e.mat);
        dst.lv.setMatrixAt(idx, e.mat);
        dst.lv.setColorAt(idx, tint.setHex(e.hex));
      }
      p0.tr.count = p0.lv.count = c0;
      p1.tr.count = p1.lv.count = c1;
      for (const dst of [p0, p1]) {
        dst.tr.visible = dst.tr.count > 0;
        dst.lv.visible = dst.lv.count > 0;
        dst.tr.instanceMatrix.needsUpdate = true;
        dst.lv.instanceMatrix.needsUpdate = true;
        if (dst.lv.instanceColor) dst.lv.instanceColor.needsUpdate = true;
      }
    };
    lodRebucketFns.push(rebucket);

    function plant(plots:Planting[][]){
      entries.length = 0;
      let count=0;
      for(const row of plots)for(const p of row){
        if(resolveGroveSpecies(p, allowPalms)!==type || count>=cap)continue;
        const seedA = parcelSeed(p.x, p.z);
        const seedB = parcelSeed(p.z * 1.37, p.x + 17.3);
        const h = p.height / tree.bounds.height;
        const w = h * (tall ? 0.88 + seedB * 0.16 : isPalm ? 0.94 + seedB * 0.14 : 0.96 + seedB * 0.18);
        const maxLean = tall ? 0.022 : isPalm ? 0.045 : 0.058;
        euler.set((seedA - 0.5) * maxLean, seedA * Math.PI * 2, (seedB - 0.5) * maxLean, "YXZ");
        quat.setFromEuler(euler);
        const m = new Matrix4().compose(pos.set(p.x, p.y, p.z), quat, scale.set(w, h, w));
        const aoR = tall ? Math.max(0.85, p.height * 0.24) : isPalm ? Math.max(0.95, p.height * 0.28) : Math.max(1.25, p.height * 0.44);
        const aoM = new Matrix4().makeScale(aoR * 2, 1, aoR * 2).setPosition(p.x, p.y + 0.022, p.z);
        const tIdx = Math.floor(parcelSeed(p.x * 2.1, p.z + 5.7) * palette.length);
        entries.push({ x: p.x, y: p.y, z: p.z, mat: m, aoMat: aoM, hex: palette[tIdx % palette.length]! });
        count++;
      }
      lastLodCamPos.set(1e9, 1e9, 1e9);
      rebucket(new Vector3(0, 120, 120));
    }
    return {
      plant,
      entries,
      p0,
      p1,
      dispose(){
        for (const dst of [p0, p1]) { dst.tr.dispose(); dst.lv.dispose(); }
        lod1.body.dispose(); lod1.roof.dispose();
      },
    };
  };
  const treePools = [
    trees("cypress", 1536),
    trees("olive", 768),
    trees("broadleaf", 768),
    trees("stonePine", 768),
    trees("palm", 512),
  ];
  if (treePools[0]) {
    // Hook both LOD tiers so syncAllLods fires even when camera starts > 92m from cypresses!
    for (const pair of [treePools[0].p0, treePools[0].p1]) {
      pair.lv.onBeforeRender = (_r, _s, cam) => {
        syncAllLods(cam.position);
      };
    }
  }

  const shrubGeo = buildBotanicalShrubGeometry();
  const shrubLeaves = new InstancedMesh(shrubGeo, mats.treeCanopyBroadleafMat ?? mats.foliageMat, 1024);
  shrubLeaves.name = "Pastoral · shrub foliage";
  shrubLeaves.customDepthMaterial = mats.treeCanopyBroadleafDepthMat;
  shrubLeaves.frustumCulled = false;
  shrubLeaves.count = 0;
  shrubLeaves.castShadow = shrubLeaves.receiveShadow = true;
  group.add(shrubLeaves);

  const blossomGeo = buildShrubBlossomGeometry();
  const blossomMat = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  const shrubBlossoms = new InstancedMesh(blossomGeo, blossomMat, 512);
  shrubBlossoms.name = "Pastoral · shrub blossoms";
  shrubBlossoms.frustumCulled = false;
  shrubBlossoms.count = 0;
  shrubBlossoms.castShadow = false;
  shrubBlossoms.receiveShadow = true;
  group.add(shrubBlossoms);

  function plantShrubs(...beds: ShrubPlanting[][]) {
    let sc = 0;
    let bc = 0;
    for (const row of beds) {
      for (const s of row) {
        if (sc >= shrubLeaves.instanceMatrix.count) break;
        const yaw = parcelSeed(s.x * 1.7, s.z * 2.3) * Math.PI * 2;
        matrix.makeRotationY(yaw).scale(scale.set(s.radius, s.height, s.radius)).setPosition(s.x, s.y, s.z);
        shrubLeaves.setMatrixAt(sc, matrix);
        const fIdx = Math.floor(parcelSeed(s.x, s.z + 11) * SHRUB_FOLIAGE_TINTS.length);
        shrubLeaves.setColorAt(sc, tint.setHex(SHRUB_FOLIAGE_TINTS[fIdx % SHRUB_FOLIAGE_TINTS.length]!));
        sc++;
        if (s.bloom && bc < shrubBlossoms.instanceMatrix.count) {
          shrubBlossoms.setMatrixAt(bc, matrix);
          const bIdx = Math.floor(parcelSeed(s.z, s.x + 19) * SHRUB_BLOSSOM_TINTS.length);
          shrubBlossoms.setColorAt(bc, tint.setHex(SHRUB_BLOSSOM_TINTS[bIdx % SHRUB_BLOSSOM_TINTS.length]!));
          bc++;
        }
      }
    }
    shrubLeaves.count = sc;
    shrubLeaves.instanceMatrix.needsUpdate = true;
    if (shrubLeaves.instanceColor) shrubLeaves.instanceColor.needsUpdate = true;
    shrubBlossoms.count = bc;
    shrubBlossoms.instanceMatrix.needsUpdate = true;
    if (shrubBlossoms.instanceColor) shrubBlossoms.instanceColor.needsUpdate = true;
  }

  return {
    group,
    plant(...plots:Planting[][]){
      let aoIdx = 0;
      for (const tp of treePools) {
        tp.plant(plots);
        for (let i = 0; i < tp.entries.length && aoIdx < TOTAL_TREE_CAP; i++) {
          sharedContactAO.setMatrixAt(aoIdx++, tp.entries[i]!.aoMat);
        }
      }
      sharedContactAO.count = aoIdx;
      sharedContactAO.visible = aoIdx > 0;
      sharedContactAO.instanceMatrix.needsUpdate = true;
    },
    plantShrubs,
    dispose(){
      for(const tp of treePools)tp.dispose();
      sharedContactAO.dispose();
      for(const b of extraBundles){b.body.dispose();b.roof?.dispose();}
      aoGeo.dispose();
      aoMat.dispose();
      shrubLeaves.dispose();
      shrubBlossoms.dispose();
      shrubGeo.dispose();
      blossomGeo.dispose();
      blossomMat.dispose();
    },
  };
}
