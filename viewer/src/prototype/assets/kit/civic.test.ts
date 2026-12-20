import { Box3, Vector3, Ray, type BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { afterAll, describe, expect, it } from "vitest";
import { auditCoplanarFaces, auditFacadeFaces, auditTexLayers } from "../assets.test";
import { TEX_LAYER as T } from "../builder";
import { buildCharterBoard, createClassicHighTierRegistry, disposeClassicHighTierRegistry } from "../classic-tiers";
import { buildRomanTheatre } from "../extractors";
import { createAssetRegistry, disposeAssetRegistry } from "../index";
import type { AssetBundle } from "../types";
import { capitolPlan } from "./citadel";

const classic = createClassicHighTierRegistry();
const core = createAssetRegistry();
const theatre = buildRomanTheatre();
const castles = ["castle", ...Array.from({ length: 10 }, (_, i) => "castleL" + (i + 3))];
const guilds = Array.from({ length: 12 }, (_, i) => "guildHallL" + (i + 1));
const exchanges = ["megaGuild", "citadelGuild", "apexZiggurat"];
const monuments = {
  monumentTheatre: [16.5, 13.5, 7.8],
  wonderColosseum: [16, 13.6, 8.8],
  wonderCircusMaximus: [37.44, 10.4, 5.6],
  wonderImperialBaths: [16.4, 14.8, 9.2],
  wonderPalatineForum: [16.8, 15.6, 11.2],
  wonderGrandPortus: [16, 14, 10.8],
} as const;
function asset(id: string): AssetBundle {
  if (id === theatre.id) return theatre;
  if (id in classic) return classic[id as keyof typeof classic];
  return core[id as keyof typeof core];
}
afterAll(() => {
  disposeClassicHighTierRegistry(classic);
  disposeAssetRegistry(core);
  theatre.body.dispose();
  theatre.roof?.dispose();
});

function budgets(id: string) {
  const level = Number(id.split("L")[1]);
  if (guilds.includes(id)) {
    if (level < 4) return [1400, 2000] as const;
    if (level < 8) return [2200, 3400] as const;
    if (level < 11) return [3200, 4800] as const;
    return [4200, 6400] as const;
  }
  if (exchanges.includes(id)) return [5000, 8800] as const;
  if (id === theatre.id) return [1800, 2500] as const;
  if (castles.includes(id)) return [5000, 9400] as const;
  return [5500, 9400] as const;
}

// The facade helpers consume triangle lists. Expand any indexed surfaces,
// and translate local cloth to the top of its pole before measuring the lot.
function combined(a: AssetBundle, lod: number) {
  const part = [a, a.lod1, a.lod2][lod]!;
  expect(part?.body).toBeDefined();
  expect(part?.roof).toBeDefined();
  const inputs = [part.body, part.roof!].map((g) => (g.index ? g.toNonIndexed() : g));
  if (!lod && a.animated) inputs.push(a.animated.geometry.clone().translate(...a.animated.pivot));
  const result = mergeGeometries(inputs);
  for (const g of inputs) if (g !== part.body && g !== part.roof) g.dispose();
  return result;
}

// Weld position seams for the support check only. A second pass over the
// connected pieces admits interlocking beams, shafts and walls whose contact
// lies inside a face. This is a conservative gap test, not a manifold test.
function checkSupport(g: BufferGeometry) {
  const pos = g.getAttribute("position");
  const owner = new Map<string, number>(),
    nodes = Array.from({ length: pos.count / 3 }, (_, i) => i);
  function root(i: number): number {
    const next = nodes[i]!;
    if (next === i) return i;
    return (nodes[i] = root(next));
  }
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = [v.x, v.y, v.z].map((x) => Math.round(x * 1e4)).join(",");
    const j = owner.get(key),
      index = Math.floor(i / 3);
    if (j === undefined) owner.set(key, index);
    else nodes[root(index)] = root(j);
  }
  const boxes = new Map<number, Box3>();
  for (let i = 0; i < pos.count; i++) {
    const index = root(Math.floor(i / 3));
    if (!boxes.has(index)) boxes.set(index, new Box3());
    boxes.get(index)!.expandByPoint(v.fromBufferAttribute(pos, i));
  }
  const pending = new Set(boxes.values()),
    stack: Box3[] = [];
  for (const box of pending)
    if (box.min.y < 0.001) {
      pending.delete(box);
      stack.push(box);
    }
  while (stack.length && pending.size) {
    const support = stack.pop()!.expandByScalar(0.002);
    for (const box of pending)
      if (box.intersectsBox(support)) {
        pending.delete(box);
        stack.push(box);
      }
  }
  expect([...pending].slice(0, 3)).toEqual([]);
}

function checkSurface(g: BufferGeometry) {
  const p = g.getAttribute("position"),
    n = g.getAttribute("normal"),
    uv = g.getAttribute("uv"),
    layer = g.getAttribute("aTexLayer");
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  g.computeBoundingBox();
  const bounds = g.boundingBox!;
  const layers = new Set<number>(),
    glass = new Set<string>();
  const vertical: [number, number][] = [];
  for (let i = 0; i < p.count; i++) {
    const t = layer.getX(i),
      u = uv.getX(i),
      v = uv.getY(i);
    layers.add(t);
    if (!Number.isInteger(t) || t < 1 || t > 27) throw Error("Invalid material at " + i);
    if (!Number.isFinite(u + v + p.getX(i) + p.getY(i) + p.getZ(i))) throw Error("Nonfinite vertex " + i);
    if (!(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 0.0001))
      throw Error("Invalid normal " + i);
    if (t === T.WINDOW_GLASS) {
      if (u < 64 || u > 65 || v < 0 || v > 1) throw Error("Invalid pane UV at " + i);
      glass.add([Math.round(n.getX(i)), Math.round(n.getZ(i))].join());
    }
    if (t === T.CEDAR_DOOR || t === T.SHUTTER_TIMBER)
      if (Math.min(u, v) < 0 || Math.max(u, v) > 1) throw Error("Tiled door or shutter at " + i);
    if (i % 3 === 0) {
      a.fromBufferAttribute(p, i);
      b.fromBufferAttribute(p, i + 1);
      c.fromBufferAttribute(p, i + 2);
      vertical.push([Math.min(a.y, b.y, c.y), Math.max(a.y, b.y, c.y)]);
      if (b.sub(a).cross(c.sub(a)).lengthSq() < 1e-14) throw Error("Collapsed triangle " + i / 3);
      if (
        t === T.FOLIAGE &&
        new Vector3().fromBufferAttribute(n, i).dot(new Vector3().fromBufferAttribute(n, i + 1)) > 0.99999
      )
        throw Error("Flat leaf normals at " + i);
    }
  }
  // An empty horizontal slice anywhere up to the summit means a detached cap.
  let reached = 0;
  for (const [lo, hi] of vertical.sort((a, b) => a[0] - b[0])) {
    if (lo > reached + 0.001) throw Error("Unsupported geometry from " + reached + " to " + lo);
    reached = Math.max(reached, hi);
  }
  return { bounds, layers, glass };
}

function hit(g: BufferGeometry, ray: Ray, layer?: number) {
  const p = g.getAttribute("position"),
    t = g.getAttribute("aTexLayer");
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    v = new Vector3();
  let first = Infinity;
  for (let i = 0; i < p.count; i += 3) {
    if (layer !== undefined && t.getX(i) !== layer) continue;
    if (
      ray.intersectTriangle(
        a.fromBufferAttribute(p, i),
        b.fromBufferAttribute(p, i + 1),
        c.fromBufferAttribute(p, i + 2),
        false,
        v,
      )
    )
      first = Math.min(first, ray.origin.distanceTo(v));
  }
  return first;
}

function checkStair(g: BufferGeometry, level: number, lod: number) {
  const plan = capitolPlan(level);
  expect(plan.podium / plan.height).toBeGreaterThanOrEqual(0.2);
  expect(plan.podium / plan.height).toBeLessThanOrEqual(0.23);
  expect(plan.flights).toHaveLength(level >= 4 ? 5 : 1);
  for (const flight of plan.flights) {
    const { at, y, rise, run } = flight;
    if (lod) {
      // A ramp replaces the individual treads at distance. Sample the
      // actual walking surface rather than only testing the nominal plan.
      const heights = [0.125, 0.5, 0.875].map((t) => {
        const start = new Vector3(...at(0, y + rise + 0.053, run * (1 - t)));
        return start.y - hit(g, new Ray(start, new Vector3(0, -1, 0)), T.TRAVERTINE_TRIM);
      });
      expect(heights[1]).toBeCloseTo(y + rise * 0.5, 4);
      expect((Math.atan2(heights[2]! - heights[0]!, run * 0.75) * 180) / Math.PI).toBeCloseTo(28, 3);
      continue;
    }
    const steps = Math.ceil(rise / 0.168);
    const sample = (i: number) => {
      const start = new Vector3(...at(0, y + rise + 0.053, run * (1 - (i + 0.5) / steps)));
      return start.y - hit(g, new Ray(start, new Vector3(0, -1, 0)), T.TRAVERTINE_TRIM);
    };
    const first = sample(0),
      last = sample(steps - 1);
    expect(first).toBeCloseTo(y + rise / steps, 4);
    expect(last).toBeCloseTo(y + rise, 4);
    for (let i = 1; i < steps - 1; i++) expect(sample(i)).toBeCloseTo(y + (rise * (i + 1)) / steps, 4);
    const pitch = (Math.atan2(last - first, (run * (steps - 1)) / steps) * 180) / Math.PI;
    expect(pitch).toBeCloseTo(28, 3);
  }
}

function materialBounds(g: BufferGeometry, layer: number, include: (v: Vector3) => boolean = () => true) {
  const pos = g.getAttribute("position"), tex = g.getAttribute("aTexLayer");
  const box = new Box3(), v = new Vector3();
  for (let i = 0; i < pos.count; i++)
    if (tex.getX(i) === layer && include(v.fromBufferAttribute(pos, i))) box.expandByPoint(v);
  expect(box.isEmpty(), "missing material " + layer).toBe(false);
  return box;
}

function checkTower(g: BufferGeometry, a: AssetBundle, lod: number) {
  const { width: w, depth: d, height: h } = a.bounds;
  // Survey the brick shaft from both sides, independently of the projecting roof and mouldings.
  const shaft = materialBounds(g, T.ROMAN_BRICK, (p) => p.x > w / 3);
  const tw = shaft.max.z - shaft.min.z,
    x = shaft.max.x - tw / 2,
    z = (shaft.max.z + shaft.min.z) / 2;
  expect(h / tw).toBeLessThanOrEqual(3.4);
  expect(shaft.min.y).toBeCloseTo(0.19, 4);
  for (const y of [0.34, h * 0.33, h * 0.55, h - tw * 1.31]) {
    const ray = new Ray(new Vector3(x, y, d / 2), new Vector3(0, 0, -1));
    expect(hit(g, ray, T.ROMAN_BRICK)).toBeCloseTo(d / 2 - shaft.max.z, 4);
    ray.origin.set(w / 2, y, z);
    ray.direction.set(-1, 0, 0);
    expect(hit(g, ray, T.ROMAN_BRICK)).toBeCloseTo(w / 2 - shaft.max.x, 4);
  }
  const cap = new Ray(new Vector3(x, h + 0.25, z), new Vector3(0, -1, 0));
  expect(hit(g, cap, T.TERRACOTTA_CRIMSON)).toBeCloseTo(0.25, 4);
  expect(hit(g, cap, T.TRAVERTINE_TRIM)).toBeCloseTo(0.25 + 0.325 * tw, 4);
  if (!lod) {
    const apse = materialBounds(g, T.ROMAN_BRICK, (p) => p.x < x - tw / 2 - 0.1);
    const centre = apse.getCenter(new Vector3());
    centre.set(centre.x, h * 0.4, apse.max.z + 0.1);
    const naveWidth = hit(g, new Ray(centre, new Vector3(1, 0, 0)), T.TRAVERTINE) +
      hit(g, new Ray(centre, new Vector3(-1, 0, 0)), T.TRAVERTINE);
    expect((apse.max.x - apse.min.x) / 2).toBeGreaterThanOrEqual(0.42 * naveWidth);
    expect(apse.max.z - apse.min.z).toBeCloseTo((apse.max.x - apse.min.x) / 2, 4);
  }
}

function checkCitadel(g: BufferGeometry, level: number) {
  const { width, podium, front } = capitolPlan(level);
  const p = g.getAttribute("position"), t = g.getAttribute("aTexLayer"),
    n = g.getAttribute("normal"), uv = g.getAttribute("uv");
  const recesses = new Set<string>();
  for (let i = 0; i < p.count; i++) {
    if (t.getX(i) === T.CEDAR_DOOR && n.getZ(i) < 0) throw Error("Rear door at " + p.getY(i));
    if (t.getX(i) !== T.TRAVERTINE || p.getY(i) >= podium || Math.abs(n.getX(i)) < 0.99) continue;
    if (Math.abs(p.getX(i)) < 4) continue;
    expect(uv.getX(i)).toBeCloseTo(0.42 * p.getZ(i), 4);
    expect(uv.getY(i)).toBeCloseTo(0.42 * p.getY(i), 4);
    recesses.add([Math.sign(n.getX(i)), p.getZ(i).toFixed(3)].join());
  }
  expect(recesses.size).toBeGreaterThanOrEqual(16);
  if (level < 7) return;
  const centre = new Vector3(0, podium + 0.5, (front - width / 2 + 0.6) / 2 - 0.19);
  const radii: number[] = [];
  for (const k of [-1, 1])
    for (let j = 1; j <= 6; j++) {
      const a = j * Math.PI / 8;
      radii.push(hit(g, new Ray(centre, new Vector3(k * Math.sin(a), 0, Math.cos(a))), T.TRAVERTINE));
    }
  expect(Math.min(...radii)).toBeGreaterThan(4);
  expect(Math.max(...radii) - Math.min(...radii)).toBeLessThan(0.02);
  for (const k of [-1, 1]) {
    const cols = materialBounds(g, T.FLUTED_TRAVERTINE,
      (p) => p.x * k > 4.1 && p.y > podium && p.y < podium + 10);
    expect(cols.max.z - cols.min.z).toBeGreaterThan(6);
    if (level >= 11) {
      const wing = materialBounds(g, T.TERRACOTTA, (p) => p.x * k > 5 && p.y < podium + 5);
      expect(wing.max.z - wing.min.z).toBeGreaterThan(6);
      expect(wing.max.x - wing.min.x).toBeGreaterThan(2);
      expect(wing.max.y - wing.min.y).toBeGreaterThan(1);
    }
  }
}

function checkCourt(g: BufferGeometry) {
  const pool = materialBounds(g, T.COURTYARD), centre = pool.getCenter(new Vector3());
  const span = pool.max.x - pool.min.x;
  expect(centre.z).toBeGreaterThan(0);
  const upper = materialBounds(g, T.COURTYARD, (p) => p.y > centre.y);
  expect(upper.max.x - upper.min.x).toBeGreaterThan(span * 0.35);
  for (const k of [-1, 1]) {
    const side = materialBounds(g, T.FLUTED_TRAVERTINE,
      (p) => (p.x - centre.x) * k > span / 2 && p.z > pool.min.z - span && p.y < pool.max.y);
    expect(side.max.z).toBeGreaterThan(pool.max.z);
    expect(side.min.z).toBeLessThan(pool.min.z);
    const walk = new Ray(new Vector3(centre.x + k * span * 0.74, pool.max.y, centre.z), new Vector3(0, -1, 0));
    expect(hit(g, walk)).toBeCloseTo(hit(g, walk, T.MARBLE_POLYCHROME), 4);
    expect(hit(g, walk)).toBeLessThan(pool.max.y);
  }
}

function checkTheatre(g: BufferGeometry, bounds: Box3) {
  expect(bounds.max.x - bounds.min.x).toBeGreaterThanOrEqual(15);
  expect(bounds.max.z - bounds.min.z).toBeGreaterThan(13);
  for (const x of [-6.16, -3.08, 0, 3.08, 6.16])
    for (const y of [1.52, 4.75]) {
      const rear = new Ray(new Vector3(x, y, -6.75), new Vector3(0, 0, 1));
      expect(hit(g, rear, y < 3 ? T.CEDAR_DOOR : T.WINDOW_GLASS)).toBeLessThan(1.1);
    }
  const royal = new Ray(new Vector3(0, 1.6, -2), new Vector3(0, 0, -1));
  expect(hit(g, royal, T.CEDAR_DOOR)).toBeLessThan(2.5);
  expect(hit(g, royal)).toBeCloseTo(hit(g, royal, T.CEDAR_DOOR), 4);
  const pediment = materialBounds(g, T.TERRACOTTA, (p) => p.y > 7);
  expect(Math.max(Math.abs(pediment.min.x), Math.abs(pediment.max.x))).toBeLessThan(0.2);
  // Probe both sides of each radial seam, all the way from one stage return to the other.
  for (let i = 0; i < 48; i++) {
    const angle = Math.PI * ((i + 0.5) / 48 - 0.5);
    for (const r of [4.5, 6.1, 7.6]) {
      const ray = new Ray(new Vector3(r * Math.sin(angle), 8, r * Math.cos(angle) - 1.65), new Vector3(0, -1, 0));
      expect(hit(g, ray, T.LINEN_AWNING)).toBeLessThan(2.6);
    }
  }
}

describe("Set C civic lots, through the public registries", () => {
  for (const id of [...castles, ...guilds, ...exchanges, ...Object.keys(monuments)]) {
    it(
      id + " has three grounded, textured and balanced meshes",
      () => {
        const a = asset(id),
          level = Number(id.split("L")[1] ?? 1);
        expect(a.id).toBe(id);
        expect(a.animated?.mode).not.toBe("spinY");
        const [min, max] = budgets(id);
        const { width, depth, height } = a.bounds;
        if (id in monuments) expect([width, depth, height]).toEqual(monuments[id as keyof typeof monuments]);
        let prev = Infinity;
        for (const lod of [0, 1, 2]) {
          const mesh = combined(a, lod),
            label = id + " LOD" + lod;
          try {
            const tris = mesh.getAttribute("position").count / 3;
            expect(tris, label).toBeLessThan(prev);
            expect(tris, label).toBeLessThanOrEqual([max, 2400, 420][lod]!);
            if (!lod) expect(tris, label).toBeGreaterThanOrEqual(min);
            prev = tris;
            const { bounds, layers, glass } = checkSurface(mesh);
            checkSupport(mesh);
            expect(bounds.min.y, label).toBeCloseTo(0, 4);
            expect(bounds.max.y, label).toBeCloseTo(height, 1);
            expect(Math.max(-bounds.min.x, bounds.max.x), label).toBeLessThanOrEqual(width / 2 + 0.001);
            expect(Math.max(-bounds.min.z, bounds.max.z), label).toBeLessThanOrEqual(depth / 2 + 0.001);
            const f = auditFacadeFaces(mesh),
              t = auditTexLayers(mesh),
              c = auditCoplanarFaces(mesh, 0.03);
            expect(f.bareRectViolations, label).toEqual([]);
            expect(f.pass, label + " " + [f.frontTris, f.backTris, f.leftTris, f.rightTris]).toBe(true);
            expect([t.zeroVerts, t.invalidVerts], label).toEqual([0, 0]);
            expect(c.collisions, label).toEqual([]);
            if (castles.includes(id)) checkStair(mesh, level, lod);
            if (guilds.includes(id) && level >= 5) checkTower(mesh, a, lod);
            if (lod === 0) {
              expect(layers.has(T.FLUTED_TRAVERTINE), label).toBe(true);
              expect(layers.has(T.TRAVERTINE_TRIM), label).toBe(true);
              if (castles.includes(id) || guilds.includes(id)) {
                for (const side of ["0,1", "0,-1", "1,0", "-1,0"]) expect(glass.has(side), side).toBe(true);
                expect(layers.has(T.CEDAR_DOOR)).toBe(true);
              }
              if (id === theatre.id) {
                expect(a.body.getAttribute("aTexLayer").array).toContain(T.LINEN_AWNING);
                checkTheatre(mesh, bounds);
              }
              if (castles.includes(id)) checkCitadel(mesh, level);
              if ((guilds.includes(id) && level >= 9) || exchanges.includes(id)) checkCourt(mesh);
              if (guilds.includes(id) && level <= 3) expect(layers.has(T.SHUTTER_TIMBER)).toBe(true);
              if (castles.includes(id) || (guilds.includes(id) && level >= 8) || /Baths|Forum/.test(id))
                expect(layers.has(T.MARBLE_POLYCHROME)).toBe(true);
              if (/Theatre|Colosseum/.test(id)) expect(layers.has(T.LINEN_AWNING)).toBe(true);
              if (/Circus|Colosseum/.test(id)) expect(layers.has(T.LOAM)).toBe(true);
              if (/Baths/.test(id))
                for (const x of [-3.822, 3.822])
                  expect(
                    hit(mesh, new Ray(new Vector3(x, 12, 3.389), new Vector3(0, -1, 0)), T.COURTYARD),
                  ).toBeCloseTo(12 - 0.376, 3);
            }
            if (id === "wonderGrandPortus") {
              const passage = new Ray(new Vector3(0, 3, 7), new Vector3(0, 0, -1));
              expect(hit(mesh, passage)).toBe(Infinity);
              passage.origin.y = 7;
              expect(hit(mesh, passage)).toBeLessThan(7);
            }
          } finally {
            mesh.dispose();
          }
        }
      },
      30000,
    );
  }
  it("keeps the charter desk grounded and legible within its three budgets", () => {
    const a=buildCharterBoard();
    try {
      expect(a.id).toBe("charterBoard");
      expect(a.bounds).toEqual({width:2.4,depth:1.8,height:2.6});
      for (const lod of [0,1,2]) {
        const mesh=combined(a,lod);
        try {
          const {bounds,layers}=checkSurface(mesh);
          checkSupport(mesh);
          expect(bounds.getSize(new Vector3()).toArray()).toEqual([expect.closeTo(2.4,4),expect.closeTo(2.6,4),expect.closeTo(1.8,4)]);
          expect(mesh.getAttribute("position").count/3).toBeLessThanOrEqual([650,180,48][lod]!);
          expect(auditFacadeFaces(mesh).bareRectViolations).toEqual([]);
          expect(auditFacadeFaces(mesh).pass,JSON.stringify(auditFacadeFaces(mesh))).toBe(true);
          expect(auditCoplanarFaces(mesh).collisions).toEqual([]);
          expect(auditTexLayers(mesh)).toMatchObject({zeroVerts:0,invalidVerts:0});
          expect(new Set([a,a.lod1,a.lod2][lod]!.roof!.getAttribute("aTexLayer").array)).toEqual(new Set([T.TERRACOTTA]));
          if (!lod) for (const t of [T.TRAVERTINE,T.FLUTED_TRAVERTINE,T.TRAVERTINE_TRIM,T.LINEN_AWNING,T.TIMBER,T.VERDIGRIS])
            expect(layers.has(t)).toBe(true);
        } finally { mesh.dispose(); }
      }
    } finally { a.body.dispose(); a.roof?.dispose(); }
  });

  it("uses full circular returns, two roofed gate towers and a full-length spina",()=>{
    const a=asset("wonderCircusMaximus");
    expect(a.bounds.width/a.bounds.depth).toBeCloseTo(3.6,4);
    for (const part of [a,a.lod1!,a.lod2!]) {
      const track=materialBounds(part.body,T.LOAM);
      const radius=track.max.z, tangent=track.max.x-radius;
      expect(track.max.x/radius).toBeGreaterThan(3.5);
      const p=part.body.getAttribute("position"),layer=part.body.getAttribute("aTexLayer");
      for (const k of [-1,1]) {
        const points=new Set<number>();
        for (let i=0;i<p.count;i++) {
          const dx=k*p.getX(i)-tangent;
          if (layer.getX(i)!==T.LOAM || dx<.01) continue;
          expect(Math.hypot(dx,p.getZ(i))).toBeCloseTo(radius,4);
          points.add(p.getZ(i));
        }
        expect(points.size).toBeGreaterThanOrEqual(7);
        const tower=materialBounds(part.roof!,T.TERRACOTTA,v=>v.z*k>3);
        expect(tower.max.y).toBeGreaterThan(5.5);
        expect(tower.max.x).toBeLessThan(-11);
      }
      const spine=materialBounds(part.body,T.TRAVERTINE,v=>Math.abs(v.z)<.55 && v.y<.51);
      expect(spine.max.x-spine.min.x).toBeGreaterThan(25);
    }
  });

  it("locates hot flame crests on the spina, Colosseum approaches and upper citadel stairs",()=>{
    for (const id of ["wonderCircusMaximus","wonderColosseum",...castles.slice(-6)]) {
      const a=asset(id);
      for (const part of [a,a.lod1!,a.lod2!]) {
        const g=part.body, p=g.getAttribute("position"), uv=g.getAttribute("uv");
        const c=g.getAttribute("color"), layer=g.getAttribute("aTexLayer");
        const tips=new Set<string>();
        for(let i=0;i<p.count;i++) {
          if (uv.getX(i)!==64.5 || c.getX(i)<.95 || c.getZ(i)>.3) continue;
          expect(layer.getX(i)).toBe(T.WINDOW_GLASS);
          const x=p.getX(i), z=p.getZ(i);
          if (id==="wonderCircusMaximus") expect(Math.abs(z)).toBeLessThan(.3);
          else if (id==="wonderColosseum") expect(Math.abs(x)).toBeGreaterThan(7.5);
          else {
            const plan=capitolPlan(Number(id.split("L")[1]));
            expect(Math.abs(x)).toBeGreaterThan(plan.flights[4]!.width/2);
            expect(p.getY(i)).toBeGreaterThan(plan.podium+1);
          }
          tips.add([Math.round(x),Math.round(z)].join());
        }
        expect(tips.size,id).toBe(id.startsWith("castle") ? 2 : 4);
      }
    }
  });

  it("keeps the houseL12 lantern hemispherical including the finial", () => {
    const house = asset("houseL12");
    for (const lod of [0, 1, 2]) {
      const g = combined(house, lod);
      try {
        const dome = materialBounds(g, T.VERDIGRIS, (p) => p.y > house.bounds.height - 2.8);
        expect((dome.max.y - dome.min.y) / (dome.max.x - dome.min.x)).toBeLessThanOrEqual(0.58);
      } finally {
        g.dispose();
      }
    }
  });

  it("uses the complete 27-layer atlas across the civic set", () => {
    const seen = new Set<number>();
    for (const id of [...castles, ...guilds, ...exchanges, ...Object.keys(monuments)]) {
      const a = asset(id);
      for (const g of [a.body, a.roof!, a.animated?.geometry]) {
        if (!g) continue;
        for (const t of g.getAttribute("aTexLayer").array) seen.add(t);
      }
    }
    expect([...seen].sort((a, b) => a - b)).toEqual(Array.from({ length: 27 }, (_, i) => i + 1));
  });

  it("raises the measured skyline at each tier, including both sovereign levels", () => {
    for (const ids of [castles, guilds])
      for (const lod of [0, 1, 2]) {
        let last = 0;
        for (const id of ids) {
          const g = combined(asset(id), lod);
          g.computeBoundingBox();
          const y = g.boundingBox!.max.y;
          expect(y, id).toBeGreaterThan(last);
          last = y;
          g.dispose();
        }
      }
  });
});
