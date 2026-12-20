import { Box3, Color, Ray, Vector3, type BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { afterAll, describe, expect, it } from "vitest";
import { auditCoplanarFaces, auditFacadeFaces, auditTexLayers } from "../assets.test";
import { MeshComposer, PALETTE, TEX_LAYER as T } from "../builder";
import { CLASSIC_EXTRACTOR_CASTLE_BUILDERS } from "../classic-tiers";
import { EXTRACTOR_AND_WORLD_BUILDERS } from "../extractors";
import type { AnimatedSubPart } from "../types";
import { addBillowingSail, addCurvedShipHull, merchant, southCrane, treadwheelCrane } from "./wharf";

const tiers = [
  ["harbor", EXTRACTOR_AND_WORLD_BUILDERS.harbor, 2200, 3800],
  ["harborL4", CLASSIC_EXTRACTOR_CASTLE_BUILDERS.harborL4, 3400, 5200],
  ["harborL7", CLASSIC_EXTRACTOR_CASTLE_BUILDERS.harborL7, 4600, 6800],
  ["harborL10", CLASSIC_EXTRACTOR_CASTLE_BUILDERS.harborL10, 5400, 7800],
  ["harborL12", CLASSIC_EXTRACTOR_CASTLE_BUILDERS.harborL12, 6000, 8800],
] as const;

// Evaluate the ends and every interior x/z extremum of the viewer's continuous ±0.34 radian swing.
function sweptBox(arm: AnimatedSubPart) {
  const box = new Box3(), pos = arm.geometry.getAttribute("position");
  const point = new Vector3(), axis = new Vector3(0, 1, 0), limit = 0.34;
  for (let i = 0; i < pos.count; i++) {
    const phase = Math.atan2(pos.getZ(i), pos.getX(i));
    const quarter = Math.PI / 2;
    const extremum = phase - quarter * Math.round(phase / quarter);
    for (const angle of [-limit, limit, extremum])
      if (Math.abs(angle) <= limit)
        box.expandByPoint(point.fromBufferAttribute(pos, i).applyAxisAngle(axis, angle));
  }
  return box.translate(new Vector3(...arm.pivot));
}

function intersects(g: BufferGeometry, ray: Ray) {
  const pos = g.getAttribute("position");
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), hit = new Vector3();
  for (let i = 0; i < pos.count; i += 3)
    if (ray.intersectTriangle(a.fromBufferAttribute(pos, i), b.fromBufferAttribute(pos, i + 1),
      c.fromBufferAttribute(pos, i + 2), false, hit)) return true;
  return false;
}

function checkPassage(body: BufferGeometry, roof: BufferGeometry) {
  // A cart can pass beneath the vault, but a ray above the arch must strike the spandrel.
  const along = new Vector3(1, 0, 0);
  for (const z of [-0.52, 0, 0.52])
    expect(intersects(body, new Ray(new Vector3(-2.78, 2.08, z), along))).toBe(false);
  expect(intersects(body, new Ray(new Vector3(-2.78, 3.4, 0), along))).toBe(true);
  for (const x of [-1.6, 0.1, 3.9])
    for (let i = -16; i <= 16; i++)
      expect(intersects(roof, new Ray(new Vector3(x, 9, i / 10), new Vector3(0, -1, 0)))).toBe(true);
}

function checkMaterials(g: BufferGeometry, tier: number, lod: number) {
  const pos = g.getAttribute("position"), layers = g.getAttribute("aTexLayer");
  const colors = g.getAttribute("color"), uv = g.getAttribute("uv");
  const color = new Color(), cloth = new Set<number>();
  const wet = new Set<number>(), dry = new Set<number>();
  let panes = 0, tiles = 0, sail = 0;
  for (let i = 0; i < pos.count; i++) {
    const layer = layers.getX(i) % 32, y = pos.getY(i);
    const hex = color.fromBufferAttribute(colors, i).getHex();
    if (layer === T.TERRACOTTA || layer === T.TERRACOTTA_CRIMSON) {
      tiles++;
      if ((hex >> 16) < 0xf4 || ((hex >> 8) & 255) < 0xec || (hex & 255) < 0xe0)
        throw new Error("Dark vertex on terracotta tile");
    }
    if (layer === T.QUAY_ASHLAR) {
      if (y <= -0.82 + 0.001) wet.add(hex);
      if (Math.abs(y - -0.35) < 0.001) dry.add(hex);
    }
    if (layer === T.TIMBER || layer === T.CEDAR_DOOR) {
      if ((hex >> 16) > 0x8e || ((hex >> 8) & 255) > 0x5c || (hex & 255) > 0x36)
        throw new Error("Bleached timber or door");
    }
    if (layer === T.LINEN_AWNING) {
      cloth.add(hex);
      if (pos.getX(i) < -3.8 && y > 0.44 && (hex === 0xf2e7d2 || hex === 0xf8f5ed)) sail++;
    }
    if (uv.getX(i) >= 64 && uv.getX(i) <= 65) {
      expect(hex).toBe(PALETTE.windowGlass);
      panes++;
    }
  }
  expect(tiles).toBeGreaterThan(0);
  expect(wet).toEqual(new Set([0x6b7064]));
  expect(dry).toEqual(new Set([0xebe3d3]));
  expect(sail > 0).toBe(tier >= 7);
  if (!lod) {
    expect(panes).toBeGreaterThan(0);
    if (tier >= 4) {
      expect(cloth.has(0xa63a2a)).toBe(true);
      expect(cloth.has(0xf2e7d2)).toBe(true);
    }
    if (tier >= 10) expect(cloth.has(0xc68a3c)).toBe(true);
  }
}

describe("Roman river emporia", () => {
  const ports = tiers.map(([id, build, floor, cap]) => {
    const port = build(), arm = port.animated!;
    return { id, port, arm, floor, cap, lods: [port, port.lod1!, port.lod2!] };
  });
  afterAll(() => {
    for (const { port, arm } of ports) {
      port.body.dispose(); // also releases the two authored distance levels
      port.roof?.dispose();
      arm.geometry.dispose();
    }
  });

  for (const { id, port, arm, floor, cap, lods } of ports) {
    const tier = Number(id.split("L")[1] ?? 1);
    for (const [level, lod] of lods.entries()) {
      it(`${id} LOD${level} is a grounded, fully textured harbor without a lighthouse`, () => {
        expect(port.id).toBe(id);
        expect(port.anchors?.pharosLantern).toBeUndefined();
        expect(arm.mode).toBe("swayY");
        // Both near levels share the live crane. The distant silhouette bakes in its own jib.
        const moving = level < 2 ? arm.geometry.clone().translate(...arm.pivot) : undefined;
        const surfaces = [lod.body, lod.roof!];
        if (moving) surfaces.push(moving);
        const mesh = mergeGeometries(surfaces);
        try {
          const facade = auditFacadeFaces(mesh);
          expect(facade.pass, JSON.stringify(facade)).toBe(true);
          expect(auditTexLayers(mesh).pass).toBe(true);
          expect(auditCoplanarFaces(mesh).collisions).toEqual([]);
          const pos = mesh.getAttribute("position"), tris = pos.count / 3;
          if (!level) expect(tris).toBeGreaterThanOrEqual(floor);
          expect(tris).toBeLessThanOrEqual([cap, 2400, 420][level]!);
          const { width, depth, height } = port.bounds;
          mesh.computeBoundingBox();
          const box = mesh.boundingBox!;
          if (moving) box.union(sweptBox(arm));
          expect(box.min.y).toBeGreaterThanOrEqual(-1.35);
          expect(box.min.y).toBeLessThanOrEqual(-1.0);
          expect(box.max.y).toBeLessThanOrEqual(height);
          expect(Math.max(-box.min.x, box.max.x)).toBeLessThanOrEqual(width / 2);
          expect(Math.max(-box.min.z, box.max.z)).toBeLessThanOrEqual(depth / 2);
          // No high masonry, lantern chamber, or finial anywhere beyond the warehouses.
          let pierTop = 0;
          for (let i = 0; i < pos.count; i++)
            if (pos.getX(i) < -3.1) pierTop = Math.max(pierTop, pos.getY(i));
          expect(pierTop).toBeLessThanOrEqual(tier >= 7 ? 3.55 : 3.2);
          checkMaterials(mesh, tier, level);
          if (tier >= 10) checkPassage(lod.body, lod.roof!);
        } finally {
          mesh.dispose();
          moving?.dispose();
        }
      });
    }
  }

  it("increases both the built footprint and skyline at every detail level", () => {
    for (const level of [0, 1, 2]) {
      const previous = new Vector3();
      for (const { lods } of ports) {
        const lod = lods[level]!;
        const box = lod.body.boundingBox!.clone().union(lod.roof!.boundingBox!);
        const size = box.getSize(new Vector3());
        for (const axis of ["x", "y", "z"] as const) expect(size[axis]).toBeGreaterThan(previous[axis]);
        previous.copy(size);
      }
    }
  });

  it("keeps the imperial cranes beyond the entire ship, sail and mooring lines throughout the swing", () => {
    const { arm, port } = ports.find(({ id }) => id === "harborL12")!;
    const ship = new MeshComposer(), fixed = new MeshComposer();
    addCurvedShipHull(ship, merchant.x, merchant.z);
    addBillowingSail(ship, merchant.x, merchant.z);
    treadwheelCrane(fixed, ...southCrane, 1.52);
    const vessel = ship.build(), crane = fixed.build();
    try {
      // Verify these are the actual installed parts, including the stationary wheel.
      const installed = port.body.getAttribute("position");
      const key = (p: typeof installed, i: number) => [p.getX(i), p.getY(i), p.getZ(i)].join(",");
      const vertices = new Set(Array.from({ length: installed.count }, (_, i) => key(installed, i)));
      for (const part of [vessel, crane]) {
        const p = part.getAttribute("position");
        for (let i = 0; i < p.count; i++) if (!vertices.has(key(p, i))) throw new Error("Missing ship or crane vertex");
      }
      expect(vessel.boundingBox!.min.z - sweptBox(arm).max.z).toBeGreaterThan(0.4);
      expect(crane.boundingBox!.min.z - vessel.boundingBox!.max.z).toBeGreaterThan(0.4);
    } finally {
      vessel.dispose();
      crane.dispose();
    }
  });
});
