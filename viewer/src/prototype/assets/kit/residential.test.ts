import { Box3, Color, Ray, Vector3, type BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { afterAll, describe, expect, it } from "vitest";
import { auditCoplanarFaces, auditFacadeFaces, auditTexLayers } from "../assets.test";
import { PALETTE, TEX_LAYER as T } from "../builder";
import { createClassicHighTierRegistry, disposeClassicHighTierRegistry } from "../classic-tiers";
import { createAssetRegistry, disposeAssetRegistry } from "../index";
import type { AssetBundle } from "../types";
import { buildResidence, hasResidentialStyles } from "../workshops";
import { blockLots } from "./blocks";
import { districts, type ResidenceStyle } from "./residential";

const houseHeights = [3.6, 4.3, 5, 5.8, 7.2, 8.6, 10, 11.4, 12.1, 12.8, 14, 15.2];
const villaHeights = [5.2, 5.7, 6.2, 6.7, 7.2, 7.7, 8.2, 8.8, 9.5, 10.4];
const houses = houseHeights.map((_, i) => "houseL" + (i + 1));
const villas = villaHeights.map((_, i) => (i ? "greatHouseL" + (i + 3) : "greatHouse"));
const blocks = Object.keys(blockLots);
const styles = [0, 1, 2] as const;
const ids = [...houses, ...villas, ...blocks];

function budgets(id: string): readonly [number, number, number, number] {
  const level = Number(id.split("L")[1]);
  if (id.startsWith("houseL")) {
    if (level <= 3) return [1100, 2000, 500, 64];
    if (level <= 7) return [1800, 3400, 850, 120];
    if (level <= 10) return [2800, 4800, 1250, 180];
    return [4000, 6400, 1700, 240];
  }
  if (id === "greatHouse") return [1800, 3200, 850, 144];
  if (id.startsWith("greatHouse")) {
    if (level <= 7) return [2200, 3400, 850, 120];
    if (level <= 10) return [3200, 4800, 1250, 180];
    return [4400, 6600, 1700, 240];
  }
  if (id === "megaResidential") return [5000, 8800, 1700, 240];
  if (id === "citadelResidential") return [5600, 9200, 1700, 240];
  if (id.startsWith("urbanMidrise")) return [2800, level <= 7 ? 3600 : level <= 10 ? 4800 : 6400, 1700, 180];
  return [1100, 3200, 1000, 120];
}

// The shared Fable helpers read three consecutive vertices per triangle. Expand
// indexed courses first and include both tint surfaces and the local fountain jet.
function combined(asset: AssetBundle, lod: number) {
  const g = [asset, asset.lod1, asset.lod2][lod]!;
  const parts = [g.body, g.roof!].map((surface) => (surface.index ? surface.toNonIndexed() : surface));
  if (!lod && asset.animated) parts.push(asset.animated.geometry.clone().translate(...asset.animated.pivot));
  const result = mergeGeometries(parts);
  for (const part of parts) if (part !== g.body && part !== g.roof) part.dispose();
  return result;
}

// A pane must share an edge with a return leading back out to the wall. A dark
// quad over a solid facade, or a pane pulled flush with the plaster, fails here.
function checkRecesses(g: BufferGeometry) {
  const pos = g.getAttribute("position"),
    uv = g.getAttribute("uv"),
    norm = g.getAttribute("normal");
  const key = (i: number) =>
    [pos.getX(i), pos.getY(i), pos.getZ(i)].map((x) => Math.round(x * 1e4)).join(",");
  const returns = new Map<string, number[]>(),
    glass: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    if (uv.getX(i) >= 64 && uv.getX(i) <= 65) {
      glass.push(i, i + 1, i + 2);
      continue;
    }
    for (let j = 0; j < 3; j++) {
      const k = key(i + j);
      if (!returns.has(k)) returns.set(k, []);
      returns.get(k)!.push(i, i + 1, i + 2);
    }
  }
  for (const i of glass) {
    const deep = returns.get(key(i))?.some((j) => {
      const delta = (pos.getX(j) - pos.getX(i)) * norm.getX(i) + (pos.getZ(j) - pos.getZ(i)) * norm.getZ(i);
      return delta >= 0.07 && delta <= 0.26;
    });
    if (!deep) throw new Error("Missing reveal at glazing vertex " + key(i));
  }
}

const albedo = new Map<number, Color>([
  [T.CREAM_STUCCO, new Color(0xf6ecd8)],
  [T.OCHRE_STUCCO, new Color(0xf4e4c4)],
  [T.ROMAN_BRICK, new Color(0xe9aa87)],
  [T.HALF_TIMBER, new Color(0xf2dfbf)],
  [T.TRAVERTINE, new Color(0xf4ead8)],
  [T.TRAVERTINE_TRIM, new Color(0xf4ead8)],
  [T.FLUTED_TRAVERTINE, new Color(0xf4ead8)],
]);

// AO scales all three linear channels together. A neutral replacement, even
// one with the right brightness and texture layer, must fail the hue check.
function matchesPigment(rgb: Color, base: Color) {
  const ao = rgb.r / base.r;
  return ao >= 0.7199 && ao <= 1.0001 &&
    Math.abs(rgb.g - base.g * ao) < 1e-5 && Math.abs(rgb.b - base.b * ao) < 1e-5;
}

function checkRoof(g: BufferGeometry) {
  const colors = g.getAttribute("color"), layers = g.getAttribute("aTexLayer");
  const rgb = new Color(), clay = districts.map((d) => new Color(d.clay));
  const seen = new Set<number>();
  for (let i = 0; i < colors.count; i++) {
    const type = layers.getX(i), base = clay[type - T.TERRACOTTA];
    if (!base) throw new Error("Non-clay surface on tint mesh");
    rgb.fromBufferAttribute(colors, i);
    if (!matchesPigment(rgb, base) || rgb.r <= rgb.g * 1.6 || rgb.g <= rgb.b * 1.44)
      throw new Error("Unexpected roof pigment at " + i);
    seen.add(type);
  }
  return seen;
}

function checkMaterials(g: BufferGeometry, style: ResidenceStyle, id: string, lod: number) {
  const layer = g.getAttribute("aTexLayer"),
    uv = g.getAttribute("uv");
  const color = g.getAttribute("color"),
    normal = g.getAttribute("normal");
  const palette = districts[style],
    rgb = new Color(),
    panes = new Set<string>();
  const pigments = new Set<number>();
  let tiles = 0, timber = 0, leaves = 0, blades = 0;
  for (let i = 0; i < layer.count; i++) {
    const n = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
    if (!(n > 0.99 && n < 1.01)) throw new Error("Non-unit normal at " + i);
    const mat = layer.getX(i),
      u = uv.getX(i);
    if (!Number.isInteger(mat) || mat < 1 || mat > 27) throw new Error("Invalid raw layer at " + i);
    rgb.fromBufferAttribute(color, i);
    if (!Number.isFinite(rgb.r + rgb.g + rgb.b) || Math.min(rgb.r, rgb.g, rgb.b) > 0.96)
      throw new Error("Missing albedo at " + i);
    if (u >= 64 && u <= 65) {
      if (rgb.getHex() !== PALETTE.windowGlass)
        throw new Error("Daylight pane tint at " + i);
      panes.add([Math.round(normal.getX(i)), Math.round(normal.getZ(i))].join());
    } else {
      const base = albedo.get(mat);
      if (base && matchesPigment(rgb, base)) pigments.add(mat);
      else if (base && mat !== T.ROMAN_BRICK && mat !== T.TRAVERTINE)
        throw new Error("Inconsistent finish on layer " + mat);
    }
    if (mat === T.FOLIAGE && i % 3 === 0) {
      leaves++;
      const dot = normal.getX(i) * normal.getX(i + 1) + normal.getY(i) * normal.getY(i + 1) +
        normal.getZ(i) * normal.getZ(i + 1);
      if (dot > 0.99999) throw new Error("Flat-shaded foliage face at " + i);
    }
    if (mat === T.CEDAR_DOOR && normal.getY(i) > 0.2) blades++;
    if (mat === T.TIMBER) timber++;
    if (mat === T.TERRACOTTA || mat === T.TERRACOTTA_OCHRE || mat === T.TERRACOTTA_CRIMSON) tiles++;
  }
  expect(tiles).toBeGreaterThan(0);
  expect(pigments.has(palette.wall), id + " district material at LOD" + lod).toBe(true);
  expect(pigments.has(T.TRAVERTINE), id + " travertine at LOD" + lod).toBe(true);
  if (style === 2) expect(pigments.has(T.HALF_TIMBER) || pigments.has(T.OCHRE_STUCCO)).toBe(true);
  if (!lod) {
    expect(leaves).toBeGreaterThan(0);
    if (houses.slice(0, 7).includes(id))
      expect(blades / 6).toBeGreaterThanOrEqual(id === "houseL4" ? 12 : 6);
    checkRecesses(g);
    expect(timber).toBeGreaterThan(0);
    expect(panes).toEqual(new Set(["0,1", "0,-1", "1,0", "-1,0"]));
    const layers = new Set(layer.array);
    expect(layers.has(T.CEDAR_DOOR)).toBe(true);
    if (id.startsWith("houseL") && id !== "houseL12") expect(layers.has(palette.tile)).toBe(true);
    if (id === "houseL12" || id === "greatHouseL12") {
      expect(layers.has(T.TERRACOTTA_CRIMSON)).toBe(true);
      expect(layers.has(T.VERDIGRIS)).toBe(true);
    }
  }
}

function hits(g: BufferGeometry, origin: Vector3, direction: Vector3) {
  const ray = new Ray(origin, direction),
    p = g.getAttribute("position"),
    layer = g.getAttribute("aTexLayer");
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    v = new Vector3();
  const result: { distance: number; layer: number }[] = [];
  for (let i = 0; i < p.count; i += 3) {
    if (
      ray.intersectTriangle(
        a.fromBufferAttribute(p, i),
        b.fromBufferAttribute(p, i + 1),
        c.fromBufferAttribute(p, i + 2),
        false,
        v,
      )
    )
      result.push({ distance: v.distanceTo(origin), layer: layer.getX(i) });
  }
  return result.sort((a, b) => a.distance - b.distance);
}

// Measure the occupied range independently of the podium, eaves, gate and loggias.
function checkVillaProportions(g: BufferGeometry, label: string) {
  const { x: width, y: height } = g.boundingBox!.getSize(new Vector3());
  expect(height / width, label + " height / width").toBeLessThanOrEqual(1.25);
  const masonry = new Set<number>(districts.map((district) => district.wall));
  for (const x of [-0.73, 0.73]) {
    // Sample the wall piers beside the central door, above the garden plinth.
    const walls = hits(g, new Vector3(x, 1.12, -6), new Vector3(0, 0, 1))
      .filter((hit) => hit.distance <= 6 && masonry.has(hit.layer));
    expect(walls.length, label + " rear and court walls").toBeGreaterThanOrEqual(2);
    expect(walls.at(-1)!.distance - walls[0]!.distance, label + " rear hall depth").toBeGreaterThanOrEqual(2.75);
  }
}

function checkFootprint(g: BufferGeometry) {
  const position = g.getAttribute("position"), box = new Box3(), point = new Vector3();
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) === 0) box.expandByPoint(point.fromBufferAttribute(position, i));
  }
  const { x, z } = box.getSize(point);
  expect(x).toBeGreaterThanOrEqual(7.8);
  expect(x).toBeLessThanOrEqual(8.3);
  expect(z).toBeGreaterThanOrEqual(7.6);
  expect(z).toBeLessThanOrEqual(8.2);
}

function checkKitchenGarden(g: BufferGeometry) {
  const curb = hits(g, new Vector3(2.094, 1, 0.41), new Vector3(0, -1, 0))[0]!;
  expect(curb.layer).toBe(T.TRAVERTINE);
  expect(1 - curb.distance).toBeCloseTo(0.45, 3);
  const oven = (y: number) => hits(g, new Vector3(1.57, y, 1.08), new Vector3(0, 0, -1))[0]!;
  const mouth = oven(0.79), arch = oven(1.18);
  expect(arch.layer).toBe(T.ROMAN_BRICK);
  expect(mouth.layer).toBe(T.ROMAN_BRICK);
  expect(mouth.distance - arch.distance).toBeGreaterThan(0.6);
}

function checkCourt(g: BufferGeometry, asset: AssetBundle) {
  const { depth, height } = asset.bounds;
  const z = height > 15 ? 1.064 : 0.917;
  // Look beside the fountain stem. No occupied floor, roof or canopy across the pool.
  const sight = hits(g, new Vector3(0.465, height + 1, z), new Vector3(0, -1, 0));
  expect(sight[0]?.layer).toBe(T.COURTYARD);
  expect(sight[0]!.distance).toBeGreaterThan(height);
  const passage = hits(g, new Vector3(0, 1.05, depth / 2), new Vector3(0, 0, -1));
  expect(passage[0]!.distance).toBeGreaterThan(1.42);
  // Sample the water itself from both street corners at a 39-degree elevation.
  const imperial = asset.id === "greatHouseL11" || asset.id === "greatHouseL12";
  const waterY = (imperial ? 0.472 : 0.141) + (asset.id === "greatHouse" ? 0.127 : 0.219);
  for (const sign of [-1, 1]) {
    const view = new Vector3().setFromSphericalCoords(1, 51 * Math.PI / 180, sign * 26 * Math.PI / 180);
    let visible = 0;
    for (const x of [-0.54, -0.27, 0, 0.27, 0.54])
      for (const dz of [-0.46, 0, 0.46]) {
        const water = new Vector3(x, waterY, (imperial ? 0.964 : 0.817) + dz);
        const hit = hits(g, water.addScaledVector(view, 24), view.clone().negate())[0];
        if (hit?.layer === T.COURTYARD && Math.abs(hit.distance - 24) < 0.001) visible++;
      }
    expect(visible, asset.id + " visible pool samples").toBeGreaterThanOrEqual(4);
  }
  const layers = new Set(g.getAttribute("aTexLayer").array);
  expect(layers.has(T.FLUTED_TRAVERTINE)).toBe(true);
  expect(layers.has(T.LINEN_AWNING)).toBe(true);
}

function checkRoofGarden(g: BufferGeometry) {
  const p = g.getAttribute("position"),
    layer = g.getAttribute("aTexLayer");
  const posts = new Set<string>();
  for (let i = 0; i < p.count; i += 3) {
    if (layer.getX(i) !== T.TIMBER) continue;
    const min = Math.min(p.getY(i), p.getY(i + 1), p.getY(i + 2));
    const max = Math.max(p.getY(i), p.getY(i + 1), p.getY(i + 2));
    if (max - min < 1 || min < 0.8) continue;
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3;
    const z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    const ground = hits(g, new Vector3(x, min + 0.025, z), new Vector3(0, -1, 0));
    const deck = ground.find((h) => h.layer !== T.TIMBER);
    expect(deck?.layer).toBe(T.COURTYARD);
    expect(deck!.distance).toBeCloseTo(0.025, 3);
    posts.add(x.toFixed(2) + "," + z.toFixed(2));
  }
  expect(posts.size).toBeGreaterThanOrEqual(4);
}

describe("Set B Roman homes, open peristyles and perimeter blocks", () => {
  const base = createAssetRegistry(),
    high = createClassicHighTierRegistry();
  const get = (id: string): AssetBundle =>
    id in high ? high[id as keyof typeof high] : base[id as keyof typeof base];
  afterAll(() => {
    disposeAssetRegistry(base);
    disposeClassicHighTierRegistry(high);
  });

  it("registers the complete roster and raises the measured skyline at each tier", () => {
    expect(ids).toHaveLength(33);
    for (const [keys, heights] of [
      [houses, houseHeights],
      [villas, villaHeights],
    ] as const) {
      for (let lod = 0; lod < 3; lod++) {
        let last = 0;
        for (const [i, id] of keys.entries()) {
          const asset = get(id),
            mesh = combined(asset, lod);
          mesh.computeBoundingBox();
          const y = mesh.boundingBox!.max.y;
          mesh.dispose();
          expect(y, id).toBeCloseTo(heights[i]!, 3);
          expect(y, id).toBeGreaterThan(last);
          expect(Math.max(asset.bounds.width, asset.bounds.depth)).toBeLessThanOrEqual(8.45);
          last = y;
        }
      }
    }
  });

  for (const id of ids)
    for (const style of styles) {
      it(id + " style " + style + " meets the envelope, LOD and four-facade budgets", () => {
        const reference = get(id),
          { width, depth, height } = reference.bounds;
        const asset = style === 0 ? reference : buildResidence(id, width, depth, height, style);
        const [floor, ...caps] = budgets(id);
        try {
          expect(asset.id).toBe(id);
          expect(asset.lod1).toBeDefined();
          expect(asset.lod2).toBeDefined();
          const tiles = checkRoof(asset.roof!);
          expect(checkRoof(asset.lod1!.roof!)).toEqual(tiles);
          expect(checkRoof(asset.lod2!.roof!)).toEqual(tiles);
          expect(hasResidentialStyles(id)).toBe(true);
          expect(asset.bounds).toEqual(reference.bounds);
          expect(asset.animated?.pivot).toEqual(reference.animated?.pivot);
          if (!id.endsWith("Residential")) expect(asset.animated).toBeUndefined();
          let previous = Infinity;
          for (const lod of [0, 1, 2]) {
            const mesh = combined(asset, lod);
            try {
              const triangles = mesh.getAttribute("position").count / 3;
              const label = id + " LOD" + lod;
              expect(triangles, label).toBeLessThan(previous);
              if (!lod) expect(triangles, label).toBeGreaterThanOrEqual(floor);
              expect(triangles, label).toBeLessThanOrEqual(caps[lod]!);
              previous = triangles;
              const facade = auditFacadeFaces(mesh);
              expect(facade.pass, JSON.stringify(facade)).toBe(true);
              expect(auditTexLayers(mesh).pass, label).toBe(true);
              expect(auditCoplanarFaces(mesh).collisions, label).toEqual([]);
              mesh.computeBoundingBox();
              const { min, max } = mesh.boundingBox!;
              expect(min.y, label).toBeCloseTo(0, 5);
              expect(max.y, label).toBeCloseTo(height, 3);
              expect(Math.max(-min.x, max.x), label).toBeLessThanOrEqual(width / 2 + 0.00001);
              expect(Math.max(-min.z, max.z), label).toBeLessThanOrEqual(depth / 2 + 0.00001);
              checkMaterials(mesh, style, id, lod);
              if (id.startsWith("greatHouse")) checkVillaProportions(mesh, label);
              if (/^(house|greatHouse)L1[012]$/.test(id)) checkFootprint(mesh);
              if (id === "houseL1" && lod < 2) checkKitchenGarden(mesh);
              if (!lod && id.startsWith("greatHouse")) checkCourt(mesh, asset);
              if (
                !lod &&
                (id.startsWith("greatHouse") || ["houseL6", "houseL7", "houseL8", "houseL10"].includes(id))
              )
                checkRoofGarden(mesh);
            } finally {
              mesh.dispose();
            }
          }
        } finally {
          if (style !== 0) {
            asset.body.dispose();
            asset.roof?.dispose();
            asset.animated?.geometry.dispose();
          }
        }
      });
    }
});
