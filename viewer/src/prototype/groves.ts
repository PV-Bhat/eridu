import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";
import type { AssetRegistry } from "./assets/types";
import type { ObservatoryMaterials } from "./materials";
import { parcelSeed } from "./masonry";

export type Planting = {species:"cypress"|"olive"; x:number; y:number; z:number; height:number};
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
const CYPRESS_CANOPY_TINTS = [0xe2ebd8, 0xd5e0ca, 0xebf0e2, 0xcad6be, 0xdce4cf] as const;
const OLIVE_CANOPY_TINTS = [0xe5ead5, 0xd4dbc3, 0xeceee0, 0xc8d2b6, 0xdfe5cd] as const;

// The market, courts and original avenues share the same bark, leaf
// cards, alpha-tested shadows and wind uniforms. Only site and scale vary.
export function createGroves(assets:AssetRegistry,mats:ObservatoryMaterials){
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
  const trees=(type:Planting["species"])=>{
    const tall=type==="cypress";
    const tree=tall?assets.treeCypress:assets.treeBroadleaf;
    const trunk=new InstancedMesh(tree.body,mats.assetTimberMat,1536);
    const leaves=new InstancedMesh(tree.roof!,tall?mats.treeCanopyCypressMat:mats.treeCanopyBroadleafMat,1536);
    leaves.customDepthMaterial=tall?mats.treeCanopyCypressDepthMat:mats.treeCanopyBroadleafDepthMat;
    const contactAO = new InstancedMesh(aoGeo, aoMat, 1536);
    contactAO.name = "Pastoral · " + type + " contactAO";
    contactAO.frustumCulled = false;
    contactAO.count = 0;
    group.add(contactAO);
    const palette = tall ? CYPRESS_CANOPY_TINTS : OLIVE_CANOPY_TINTS;
    for(const mesh of [trunk,leaves]){
      mesh.name="Pastoral · "+type+(mesh===trunk?" bark":" foliage");
      mesh.frustumCulled=false;
      mesh.count=0;
      mesh.castShadow=mesh.receiveShadow=true;
      group.add(mesh);
    }
    function plant(plots:Planting[][]){
      let count=0;
      for(const row of plots)for(const p of row){
        if(p.species!==type || count>=trunk.instanceMatrix.count)continue;
        const seedA = parcelSeed(p.x, p.z);
        const seedB = parcelSeed(p.z * 1.37, p.x + 17.3);
        const h = p.height / tree.bounds.height;
        const w = h * (tall ? 0.88 + seedB * 0.16 : 0.96 + seedB * 0.18);
        // Subtle natural organic lean so avenues & orchards never look like rigid vertical soldiers.
        const maxLean = tall ? 0.022 : 0.058;
        euler.set((seedA - 0.5) * maxLean, seedA * Math.PI * 2, (seedB - 0.5) * maxLean, "YXZ");
        quat.setFromEuler(euler);
        matrix.compose(pos.set(p.x, p.y, p.z), quat, scale.set(w, h, w));
        trunk.setMatrixAt(count, matrix);
        leaves.setMatrixAt(count, matrix);
        // Grounded soft warm-umber contact AO disc so zero trees ever look floating above terrain/plazas.
        const aoR = tall ? Math.max(0.85, p.height * 0.24) : Math.max(1.25, p.height * 0.44);
        matrix.makeScale(aoR * 2, 1, aoR * 2).setPosition(p.x, p.y + 0.022, p.z);
        contactAO.setMatrixAt(count, matrix);
        const tIdx = Math.floor(parcelSeed(p.x * 2.1, p.z + 5.7) * palette.length);
        leaves.setColorAt(count, tint.setHex(palette[tIdx % palette.length]!));
        count++;
      }
      for(const mesh of [trunk,leaves,contactAO]){
        mesh.count=count;
        mesh.instanceMatrix.needsUpdate=true;
      }
      if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    }
    return {plant,dispose(){trunk.dispose(); leaves.dispose(); contactAO.dispose();}};
  };
  const treesA=trees("cypress"),treesB=trees("olive");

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
    plant(...plots:Planting[][]){treesA.plant(plots);treesB.plant(plots);},
    plantShrubs,
    dispose(){
      treesA.dispose();
      treesB.dispose();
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
