import { Box3, Color, InstancedMesh, Matrix4, MeshBasicMaterial, Ray, Vector3, type BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { afterAll, describe, expect, it } from "vitest";
import { auditCoplanarFaces, auditFacadeFaces, auditTexLayers } from "../assets.test";
import { TEX_LAYER as T } from "../builder";
import {
  createClassicHighTierRegistry,
  disposeClassicHighTierRegistry,
  granary,
  warehouse,
  stockpileBreadBaskets,
  stockpileBrickPallets,
  stockpileCedarLumber,
  stockpileClothBolts,
  stockpileGrainSacks,
  stockpileWineAmphorae,
  updateStockpileInstances,
} from "../classic-tiers";
import { createAssetRegistry, disposeAssetRegistry } from "../index";
import type { AssetBundle } from "../types";
import { Masonry } from "./citadel";
import { roundAmphora } from "./storage-kit";

const core = createAssetRegistry(),
  tiers = createClassicHighTierRegistry();
const roles = ["bakery", "kiln", "weavery", "joinery", "winery", "farm", "woodlot", "clayPit", "flaxField"];
const specials = ["megaWorkshop", "citadelWorkshop", "megaExtractor", "citadelExtractor"];
const props = {
  stockpileGrainSacks: stockpileGrainSacks(),
  stockpileBrickPallets: stockpileBrickPallets(),
  stockpileCedarLumber: stockpileCedarLumber(),
  stockpileWineAmphorae: stockpileWineAmphorae(),
  stockpileClothBolts: stockpileClothBolts(),
  stockpileBreadBaskets: stockpileBreadBaskets(),
};
const grainStore = granary();
const series = roles.map((role) => Array.from({ length: 10 }, (_, i) => role + "L" + (i + 1)));
const ids = [...series.flat(), ...specials, "granary", "warehouse", ...Object.keys(props)];

function asset(id: string): AssetBundle {
  if (id === "granary") return grainStore;
  if (id in props) return props[id as keyof typeof props];
  if (id in tiers) return tiers[id as keyof typeof tiers];
  return core[id as keyof typeof core];
}

afterAll(() => {
  disposeAssetRegistry(core);
  disposeClassicHighTierRegistry(tiers);
  grainStore.body.dispose();
  grainStore.roof?.dispose();
  for (const p of Object.values(props)) p.body.dispose();
});

function combined(a: AssetBundle, detail: number) {
  const part = [a, a.lod1, a.lod2][detail]!;
  expect(part.body).toBeDefined();
  const inputs = [part.body];
  if (!(a.id in props)) {
    expect(part.roof).toBeDefined();
    for (const layer of new Set(part.roof!.getAttribute("aTexLayer").array))
      expect([T.TERRACOTTA, T.TERRACOTTA_OCHRE, T.TERRACOTTA_CRIMSON]).toContain(layer);
    inputs.push(part.roof!);
  }
  const moving =
    detail === 0 && a.animated ? a.animated.geometry.clone().translate(...a.animated.pivot) : undefined;
  if (moving) inputs.push(moving);
  const mesh = mergeGeometries(inputs);
  moving?.dispose();
  mesh.computeBoundingBox();
  return mesh;
}

function checkSurface(g: BufferGeometry) {
  const { position: p, normal: n, aTexLayer: t, uv } = g.attributes;
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  for (let i = 0; i < p!.count; i++) {
    const layer = t!.getX(i),
      u = uv!.getX(i),
      v = uv!.getY(i);
    if (!Number.isInteger(layer) || layer < 1 || layer > 27) throw Error("Invalid layer at " + i);
    if (!Number.isFinite(u + v + p!.getX(i) + p!.getY(i) + p!.getZ(i))) throw Error("Invalid coordinates at " + i);
    if (!(Math.abs(a.fromBufferAttribute(n!, i).length() - 1) < 0.0001)) throw Error("Invalid normal at " + i);
    if (layer === T.WINDOW_GLASS && (u < 64 || u > 65 || v < 0 || v > 1)) throw Error("Invalid glass UV at " + i);
    if (i % 3 === 0) {
      if (layer === T.FOLIAGE && a.dot(b.fromBufferAttribute(n!, i + 1)) > 0.99999)
        throw Error("Flat leaf normals at " + i);
      a.fromBufferAttribute(p!, i);
      b.fromBufferAttribute(p!, i + 1).sub(a);
      c.fromBufferAttribute(p!, i + 2).sub(a);
      if (b.cross(c).lengthSq() < 1e-14) throw Error("Degenerate triangle at " + i / 3);
    }
  }
}

// A grounded courtyard can hide a floating stack in the overall bounding box.
// Group triangles across UV seams, then allow mortised joints inside adjacent parts.
function checkSupport(g: BufferGeometry, label: string) {
  const p = g.getAttribute("position");
  const parent = Array.from({ length: p.count / 3 }, (_, i) => i);
  const seam = new Map<string, number>();
  const v = new Vector3();
  function root(i: number): number {
    if (parent[i] !== i) parent[i] = root(parent[i]!);
    return parent[i]!;
  }
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = [v.x, v.y, v.z].map((x) => Math.round(x * 10000)).join();
    const tri = Math.floor(i / 3), other = seam.get(key);
    if (other === undefined) seam.set(key, tri);
    else parent[root(tri)] = root(other);
  }
  const parts = new Map<number, Box3>();
  for (let i = 0; i < p.count; i++) {
    const id = root(Math.floor(i / 3));
    if (!parts.has(id)) parts.set(id, new Box3());
    parts.get(id)!.expandByPoint(v.fromBufferAttribute(p, i));
  }
  const pending = new Set(parts.values());
  const supports = [...pending].filter((box) => box.min.y < 0.001);
  for (const box of supports) pending.delete(box);
  while (supports.length && pending.size) {
    const support = supports.pop()!.expandByScalar(0.002);
    for (const box of pending) {
      if (!box.intersectsBox(support)) continue;
      pending.delete(box);
      supports.push(box);
    }
  }
  expect([...pending].slice(0, 3), label + " detached parts").toEqual([]);
}

function limits(id: string) {
  if (id in props) return [260, 90, 32];
  const level = Number(id.split("L")[1] ?? 1);
  return [
    id === "bakeryL8"
      ? 4400
      : id.startsWith("citadel") || level >= 8
        ? 4500
        : level >= 4
          ? 3500
          : id.match(/L[1-3]$/)
            ? 2600
            : 3200,
    1100,
    220,
  ];
}

describe("Set D industry and storage", () => {
  for (const id of ids)
    it(id + " has three grounded, textured LODs within budget", () => {
      const a = asset(id);
      expect(a.id).toBe(id);
      const { width, depth, height } = a.bounds;
      let previous = Infinity;
      for (const lod of [0, 1, 2]) {
        const mesh = combined(a, lod),
          label = id + " LOD" + lod;
        try {
          const count = mesh.getAttribute("position").count / 3;
          expect(count, label).toBeLessThan(previous);
          expect(count, label).toBeLessThanOrEqual(limits(id)[lod]!);
          previous = count;
          checkSurface(mesh);
          checkSupport(mesh, label);
          const { min, max } = mesh.boundingBox!;
          expect(min.y, label).toBeCloseTo(0, 5);
          expect(max.y, label).toBeLessThanOrEqual(height + 0.001);
          expect(Math.max(-min.x, max.x), label).toBeLessThanOrEqual(width / 2 + 0.001);
          expect(Math.max(-min.z, max.z), label).toBeLessThanOrEqual(depth / 2 + 0.001);
          const faces = auditFacadeFaces(mesh);
          expect(faces.bareRectViolations, label).toEqual([]);
          expect(
            faces.pass,
            label + " " + [faces.frontTris, faces.backTris, faces.leftTris, faces.rightTris],
          ).toBe(true);
          expect(auditTexLayers(mesh).pass, label).toBe(true);
          expect(auditCoplanarFaces(mesh).collisions, label).toEqual([]);
        } finally {
          mesh.dispose();
        }
      }
    });

  it("uses the complete atlas, including woven cargo and weathered metal", () => {
    const seen = new Set<number>();
    for (const id of ids) {
      const a = asset(id);
      for (const g of [a.body, a.roof, a.animated?.geometry]) {
        if (g) for (const layer of g.getAttribute("aTexLayer").array) seen.add(layer);
      }
    }
    expect([...seen].sort((a, b) => a - b)).toEqual(Array.from({ length: 27 }, (_, i) => i + 1));
  });

  it("keeps the trade's loft finish on all four elevations at every distance", () => {
    for (const [id, layer, pigment] of [
      ["bakeryL8", T.ROMAN_BRICK, 0xe8a784],
      ["kilnL8", T.ROMAN_BRICK, 0xe8a784],
      ["wineryL8", T.OCHRE_STUCCO, 0xf4e4c4],
      ["weaveryL8", T.CREAM_STUCCO, 0xf6ecd8],
      ["farmL8", T.CREAM_STUCCO, 0xf6ecd8],
      ["joineryL8", T.HALF_TIMBER, 0xf0d8b2],
      ["woodlotL8", T.HALF_TIMBER, 0xf0d8b2],
    ] as const) {
      const a = asset(id);
      const paint = new Color(pigment);
      for (const part of [a, a.lod1!, a.lod2!]) {
        const g = part.body, p = g.getAttribute("position"), n = g.getAttribute("normal");
        const t = g.getAttribute("aTexLayer"), c = g.getAttribute("color");
        const sides = new Set<string>();
        if (layer !== T.HALF_TIMBER) expect(t.array.includes(T.HALF_TIMBER), id).toBe(false);
        for (let i = 0; i < p.count; i++) {
          // Above the L8 stringcourses, ignore roofs, props and ambient shading.
          if (p.getY(i) < 3.3 || t.getX(i) !== layer || Math.abs(n.getY(i)) > 0.001) continue;
          const ao = c.getX(i) / paint.r;
          if (Math.abs(c.getY(i) - paint.g * ao) < 1e-5 && Math.abs(c.getZ(i) - paint.b * ao) < 1e-5)
            sides.add([Math.round(n.getX(i)), Math.round(n.getZ(i))].join());
        }
        expect(sides, id).toEqual(new Set(["-1,0", "1,0", "0,-1", "0,1"]));
      }
    }
  });

  it("raises every skyline through L1 to L10", () => {
    for (const family of series)
      for (const lod of [0, 1, 2]) {
        let last = 0;
        for (const id of family) {
          const g = combined(asset(id), lod);
          const y = g.boundingBox!.max.y;
          g.dispose();
          expect(y, id + " LOD" + lod).toBeGreaterThan(last);
          last = y;
        }
      }
  });

  it("revolves a smooth ten-sided belly with a narrow neck, two handles and a flared lip", () => {
    const b = new Masonry();
    roundAmphora(b, 0, 0, 0);
    const g = b.build(),
      p = g.getAttribute("position"),
      n = g.getAttribute("normal");
    try {
      const angles = new Set<number>(),
        normals = new Map<string, Vector3>();
      let radius = 0,
        neck = 0,
        lip = 0;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
          y = p.getY(i),
          z = p.getZ(i),
          r = Math.hypot(x, z);
        if (Math.abs(y - 0.256) < 0.0001) {
          const key = [x, z].map((v) => Math.round(v * 10000)).join();
          angles.add(Math.round(((Math.atan2(x, z) + Math.PI) * 5) / Math.PI) % 10);
          const normal = new Vector3().fromBufferAttribute(n, i);
          expect(normal.dot(new Vector3(x, 0, z).normalize())).toBeGreaterThan(0.95);
          if (normals.has(key)) expect(normal.dot(normals.get(key)!)).toBeGreaterThan(0.9999);
          normals.set(key, normal);
          radius = Math.max(radius, r);
        }
        if (Math.abs(y - 0.414) < 0.0001) neck = Math.max(neck, r);
        if (Math.abs(y - 0.505) < 0.0001) lip = Math.max(lip, r);
      }
      expect(angles.size).toBe(10);
      expect(normals.size).toBe(10);
      expect(radius).toBeGreaterThan(2 * neck);
      expect(lip).toBeGreaterThan(neck);
      for (const sign of [-1, 1])
        expect(
          Array.from({ length: p.count }, (_, i) => sign * p.getX(i) > 0.115 && p.getY(i) > 0.431).some(Boolean),
        ).toBe(true);
      // The ochre cellar walls share the pottery layer. Only count the lathe's
      // clay, handles and dark throat, whose pigments survive the lot scaling.
      const rgb = new Color();
      const pottery = new Set<number>();
      const colors = g.getAttribute("color");
      for (let i = 0; i < colors.count; i++) pottery.add(rgb.fromBufferAttribute(colors, i).getHex());
      for (const [bundle, count] of [
        [props.stockpileWineAmphorae, 2],
        [core.wineryL1, 6],
        [tiers.wineryL10, 12],
      ] as const) {
        const attr = bundle.body.getAttribute("aTexLayer");
        const tint = bundle.body.getAttribute("color");
        let vertices = 0;
        for (let i = 0; i < attr.count; i++)
          if (attr.getX(i) === T.OCHRE_STUCCO && pottery.has(rgb.fromBufferAttribute(tint, i).getHex())) vertices++;
        expect(vertices, bundle.id).toBe(count * p.count);
      }
    } finally {
      g.dispose();
    }
  });

  it("leaves all four warehouse portals open below their arch crowns at every LOD", () => {
    const a = warehouse(),
      v = new Vector3(),
      b = new Vector3(),
      c = new Vector3(),
      hit = new Vector3();
    try {
      for (const part of [a, a.lod1, a.lod2]) {
        const p = part.body.getAttribute("position");
        const blocked = (x: number, y: number) => {
          const ray = new Ray(new Vector3(x, y, 0.189), new Vector3(0, 0, -1));
          for (let i = 0; i < p.count; i += 3)
            if (
              ray.intersectTriangle(
                v.fromBufferAttribute(p, i),
                b.fromBufferAttribute(p, i + 1),
                c.fromBufferAttribute(p, i + 2),
                false,
                hit,
              ) &&
              hit.z > -0.861
            )
              return true;
          return false;
        };
        for (const x of [-1.4475, -0.4825, 0.4825, 1.4475]) {
          for (const u of [-0.38, 0, 0.38]) expect(blocked(x + u, 0.641)).toBe(false);
          expect(blocked(x, 1.367)).toBe(false);
          expect(blocked(x + 0.368, 1.435)).toBe(true);
          expect(blocked(x, 1.641)).toBe(true);
        }
      }
    } finally {
      a.body.dispose();
      a.roof?.dispose();
    }
  });

  it("updates instanced stacks without overlaps, stale stock or allocation past capacity", () => {
    const mat = new MeshBasicMaterial();
    const mesh = (p: AssetBundle) => new InstancedMesh(p.body, mat, 8);
    const batches = {
      grain: mesh(props.stockpileGrainSacks),
      bricks: mesh(props.stockpileBrickPallets),
      timber: mesh(props.stockpileCedarLumber),
      wine: mesh(props.stockpileWineAmphorae),
      bread: mesh(props.stockpileBreadBaskets),
      cloth: mesh(props.stockpileClothBolts),
    };
    const all = Object.values(batches),
      matrix = new Matrix4();
    try {
      updateStockpileInstances(batches, { grain: 100, bricks: 102, timber: 9, wine: 72, cloth: 3, bread: 11 }, 10);
      const boxes: Box3[] = [];
      for (const batch of all) {
        expect(batch.count).toBeGreaterThan(0);
        for (let i = 0; i < batch.count; i++) {
          batch.getMatrixAt(i, matrix);
          const box = batch.geometry.boundingBox!.clone().applyMatrix4(matrix);
          expect(box.min.y).toBeCloseTo(0.12, 5);
          expect(boxes.some((other) => other.intersectsBox(box))).toBe(false);
          boxes.push(box);
        }
      }
      expect(boxes).toHaveLength(8);
      updateStockpileInstances(batches, { wine: 12, cloth: NaN, bread: -1 }, 10);
      expect(all.map((m) => m.count)).toEqual([0, 0, 0, 2, 0, 0]);
      updateStockpileInstances(batches, {}, 10);
      expect(all.every((m) => m.count === 0)).toBe(true);
    } finally {
      for (const m of all) m.dispose();
      mat.dispose();
    }
  });
});
