import { Box3, Vector3, type BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { buildRomanResourceProp, RESOURCE_PROP_KEYS } from "./resource-props";

function checkSurface(g: BufferGeometry) {
  const pos = g.getAttribute("position"),
    normal = g.getAttribute("normal");
  const sizes = { position: 3, normal: 3, color: 3, uv: 2, aTexLayer: 1 };
  for (const [name, size] of Object.entries(sizes)) {
    const attr = g.getAttribute(name);
    expect(attr.itemSize).toBe(size);
    expect(attr.count).toBe(pos.count);
    expect(attr.array.every(Number.isFinite)).toBe(true);
  }
  expect(g.getAttribute("aTexLayer").array.every((v) => v === 0)).toBe(true);
  expect(g.getAttribute("color").array.every((v) => v >= 0 && v <= 1)).toBe(true);
  const box = g.boundingBox!,
    sphere = g.boundingSphere!;
  expect([...box.min, ...box.max, ...sphere.center, sphere.radius].every(Number.isFinite)).toBe(true);
  if (!pos.count) return 0;
  expect(sphere.radius).toBeGreaterThan(0);

  const count = g.index?.count ?? pos.count;
  expect(count % 3).toBe(0);
  const vertex = (i: number) => g.index?.getX(i) ?? i;
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    n = new Vector3();
  for (let i = 0; i < count; i += 3) {
    a.fromBufferAttribute(pos, vertex(i));
    b.fromBufferAttribute(pos, vertex(i + 1)).sub(a);
    c.fromBufferAttribute(pos, vertex(i + 2)).sub(a);
    const face = b.cross(c);
    if (face.lengthSq() < 1e-16) throw Error("Collapsed triangle " + i / 3);
    face.normalize();
    for (let j = i; j < i + 3; j++) {
      n.fromBufferAttribute(normal, vertex(j));
      if (Math.abs(n.length() - 1) > 1e-5) throw Error("Non-unit normal at vertex " + j);
      if (face.dot(n) < -1e-5) throw Error("Inverted normal at vertex " + j);
    }
  }
  return count / 3;
}

describe("Roman resource props", () => {
  it("exposes the ten cargo keys in order", () => {
    expect(RESOURCE_PROP_KEYS).toEqual([
      "grain",
      "bread",
      "flax",
      "cloth",
      "timber",
      "furniture",
      "clay",
      "bricks",
      "wine",
      "coin",
    ]);
  });

  it.each(RESOURCE_PROP_KEYS)("grounds and centers %s within the combined triangle budget", (good) => {
    const { body, metal } = buildRomanResourceProp(good);
    try {
      const bodyCount = checkSurface(body),
        metalCount = checkSurface(metal);
      expect(bodyCount).toBeGreaterThan(0);
      expect(bodyCount + metalCount).toBeGreaterThanOrEqual(140);
      expect(bodyCount + metalCount).toBeLessThanOrEqual(550);
      if (["cloth", "furniture", "coin"].includes(good)) expect(metalCount).toBeGreaterThan(0);

      const bounds = new Box3();
      for (const g of [body, metal]) {
        if (!g.getAttribute("position").count) continue;
        g.computeBoundingBox();
        bounds.union(g.boundingBox!);
      }
      const center = bounds.getCenter(new Vector3()),
        size = bounds.getSize(new Vector3());
      expect(center.x).toBeCloseTo(0, 6);
      expect(center.z).toBeCloseTo(0, 6);
      expect(bounds.min.y).toBeCloseTo(0, 6);
      expect(Math.min(...size)).toBeGreaterThan(0);
      expect(Math.max(...size)).toBeGreaterThanOrEqual(0.75);
      expect(Math.max(...size)).toBeLessThanOrEqual(0.95);
    } finally {
      body.dispose();
      metal.dispose();
    }
  });

  it("gives both amphorae decagonal feet with smooth shared normals", () => {
    const { body, metal } = buildRomanResourceProp("wine");
    try {
      const pos = body.getAttribute("position"),
        normal = body.getAttribute("normal");
      const feet = [new Map<string, Vector3>(), new Map<string, Vector3>()];
      for (let i = 0; i < pos.count; i++) {
        // The grapes touch the ground ahead of the feet, outside the two rings.
        if (pos.getY(i) > 1e-6 || pos.getZ(i) > 0) continue;
        const foot = feet[pos.getX(i) < 0 ? 0 : 1]!;
        const key = [pos.getX(i), pos.getZ(i)].join();
        const n = new Vector3().fromBufferAttribute(normal, i);
        if (foot.has(key)) expect(foot.get(key)!.distanceTo(n)).toBeLessThan(1e-6);
        foot.set(key, n);
      }
      expect(feet.map((f) => f.size)).toEqual([10, 10]);
    } finally {
      body.dispose();
      metal.dispose();
    }
  });
});
