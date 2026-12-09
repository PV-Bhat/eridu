import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  ARCHITECTURAL_STYLES,
  BUILDING_ROLES,
  type ArchitecturalStyleId,
  type BuildingRole,
} from "../types";
import {
  buildStyledBridge,
  buildStyledBuilding,
  buildStyledCastle,
  buildStyledHarbor,
  buildStyledPerimeterInfill,
  composeCrossStyleStack,
  createStyledMeshCache,
  getRoleLevelSpec,
  getStyleVisualSignature,
  type BuildingVariant,
  type CompiledSteampunkMesh,
} from "./steampunk-styles";

const ALL_STYLES: readonly ArchitecturalStyleId[] = ARCHITECTURAL_STYLES.map((s) => s.id);

function assertFiniteChannel(geo: THREE.BufferGeometry, label: string, minVerts = 3): void {
  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  const col = geo.getAttribute("color");
  const uv = geo.getAttribute("uv");

  expect(pos, `${label}: missing position`).toBeDefined();
  expect(norm, `${label}: missing normal`).toBeDefined();
  expect(col, `${label}: missing color`).toBeDefined();
  expect(uv, `${label}: missing uv`).toBeDefined();
  expect(pos.count, `${label}: insufficient vertices`).toBeGreaterThanOrEqual(minVerts);
  expect(pos.count % 3, `${label}: triangle vertex count mismatch`).toBe(0);

  for (let i = 0; i < pos.array.length; i++) {
    if (!Number.isFinite(pos.array[i])) {
      throw new Error(`${label}: non-finite position at index ${i}`);
    }
  }
  for (let i = 0; i < norm.array.length; i++) {
    if (!Number.isFinite(norm.array[i])) {
      throw new Error(`${label}: non-finite normal at index ${i}`);
    }
  }
  for (let i = 0; i < col.array.length; i++) {
    if (!Number.isFinite(col.array[i])) {
      throw new Error(`${label}: non-finite color at index ${i}`);
    }
  }
}

function geometryFingerprint(mesh: CompiledSteampunkMesh): string {
  // Deterministic geometry + vertex-color fingerprint across all 5 channels
  let h = 2166136261 >>> 0;
  const mix = (n: number) => {
    const q = Math.round(n * 1000);
    h ^= q & 0xff;
    h = Math.imul(h, 16777619) >>> 0;
    h ^= (q >>> 8) & 0xff;
    h = Math.imul(h, 16777619) >>> 0;
  };
  const geos = [mesh.solid, mesh.metallic, mesh.glazed, mesh.emissive, mesh.glass];
  for (let gi = 0; gi < geos.length; gi++) {
    const g = geos[gi];
    mix(gi + 1);
    if (!g) {
      mix(0);
      continue;
    }
    const pos = g.getAttribute("position");
    const col = g.getAttribute("color");
    mix(pos.count);
    const step = Math.max(1, Math.floor(pos.count / 90));
    for (let i = 0; i < pos.count; i += step) {
      mix(pos.getX(i));
      mix(pos.getY(i));
      mix(pos.getZ(i));
      mix(col.getX(i));
      mix(col.getY(i));
      mix(col.getZ(i));
    }
  }
  return `${h.toString(16).padStart(8, "0")}:${mesh.stats.totalTris}`;
}

// ---------------------------------------------------------------- Exact 2D Polygon-Clipped Coplanar Z-Fighting Scanner

type ChannelName = "solid" | "metallic" | "glazed" | "emissive" | "glass";

interface TriInfo {
  channel: ChannelName;
  nx: number; ny: number; nz: number; d: number;
  cnx: number; cny: number; cnz: number; cd: number;
  cx: number; cy: number; cz: number;
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  vx: number; vy: number; vz: number;
}

function clipPoly2DArea(
  subject: Array<[number, number]>,
  clip: readonly [[number, number], [number, number], [number, number]],
): number {
  let poly = subject;
  for (let e = 0; e < 3; e++) {
    if (poly.length < 3) return 0;
    const [ex0, ey0] = clip[e]!;
    const [ex1, ey1] = clip[(e + 1) % 3]!;
    const edx = ex1 - ex0;
    const edy = ey1 - ey0;
    const next: Array<[number, number]> = [];
    for (let i = 0; i < poly.length; i++) {
      const cur = poly[i]!;
      const prev = poly[(i + poly.length - 1) % poly.length]!;
      const curIn = edx * (cur[1] - ey0) - edy * (cur[0] - ex0) >= -1e-7;
      const prevIn = edx * (prev[1] - ey0) - edy * (prev[0] - ex0) >= -1e-7;
      if (curIn !== prevIn) {
        const dx = cur[0] - prev[0];
        const dy = cur[1] - prev[1];
        const denom = edx * dy - edy * dx;
        if (Math.abs(denom) > 1e-10) {
          const t = (edx * (ey0 - prev[1]) - edy * (ex0 - prev[0])) / denom;
          next.push([prev[0] + t * dx, prev[1] + t * dy]);
        }
      }
      if (curIn) next.push(cur);
    }
    poly = next;
  }
  if (poly.length < 3) return 0;
  let area2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i]!;
    const [x1, y1] = poly[(i + 1) % poly.length]!;
    area2 += x0 * y1 - x1 * y0;
  }
  return Math.abs(area2) * 0.5;
}

function ensureCCW(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
): [[number, number], [number, number], [number, number]] {
  const cross = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
  return cross >= 0 ? [p0, p1, p2] : [p0, p2, p1];
}

function scanCoplanarZFighting(mesh: CompiledSteampunkMesh, label: string): string[] {
  const channels: Array<[ChannelName, THREE.BufferGeometry | undefined]> = [
    ["solid", mesh.solid],
    ["metallic", mesh.metallic],
    ["glazed", mesh.glazed],
    ["emissive", mesh.emissive],
    ["glass", mesh.glass],
  ];
  const tris: TriInfo[] = [];
  for (const [channel, geo] of channels) {
    if (!geo) continue;
    const pos = geo.getAttribute("position");
    if (!pos) continue;
    const count = Math.floor(pos.count / 3);
    for (let t = 0; t < count; t++) {
      const i0 = t * 3;
      const ax = pos.getX(i0), ay = pos.getY(i0), az = pos.getZ(i0);
      const bx = pos.getX(i0 + 1), by = pos.getY(i0 + 1), bz = pos.getZ(i0 + 1);
      const vx = pos.getX(i0 + 2), vy = pos.getY(i0 + 2), vz = pos.getZ(i0 + 2);
      const abx = bx - ax, aby = by - ay, abz = bz - az;
      const acx = vx - ax, acy = vy - ay, acz = vz - az;
      let nx = aby * acz - abz * acy;
      let ny = abz * acx - abx * acz;
      let nz = abx * acy - aby * acx;
      const len = Math.hypot(nx, ny, nz);
      if (len < 2e-5) continue;
      nx /= len; ny /= len; nz /= len;
      const d = nx * ax + ny * ay + nz * az;
      const cy = (ay + by + vy) / 3;
      // Ignore buried ground-plane undersides facing straight down at y = 0
      if (ny < -0.99 && Math.abs(cy) < 0.01) continue;
      const sign =
        nx > 1e-4 || (Math.abs(nx) <= 1e-4 && (ny > 1e-4 || (Math.abs(ny) <= 1e-4 && nz >= 0))) ? 1 : -1;
      tris.push({
        channel,
        nx, ny, nz, d,
        cnx: nx * sign, cny: ny * sign, cnz: nz * sign, cd: d * sign,
        cx: (ax + bx + vx) / 3, cy, cz: (az + bz + vz) / 3,
        ax, ay, az, bx, by, bz, vx, vy, vz,
      });
    }
  }
  tris.sort((p, q) => p.cd - q.cd);
  const hits: string[] = [];
  for (let i = 0; i < tris.length; i++) {
    const a = tris[i]!;
    for (let j = i + 1; j < tris.length; j++) {
      const b = tris[j]!;
      if (b.cd - a.cd >= 0.008) break;
      const dot = a.nx * b.nx + a.ny * b.ny + a.nz * b.nz;
      if (Math.abs(dot) <= 0.999) continue;
      const sameNormal = dot > 0.999;
      const involvesDoubleSide = a.channel === "glass" || b.channel === "glass";
      if (!sameNormal && !involvesDoubleSide) continue;
      const planeDistA = Math.abs(a.nx * b.cx + a.ny * b.cy + a.nz * b.cz - a.d);
      const planeDistB = Math.abs(b.nx * a.cx + b.ny * a.cy + b.nz * a.cz - b.d);
      if (Math.max(planeDistA, planeDistB) >= 0.008) continue;

      const rx = Math.abs(a.cny) < 0.9 ? 0 : 1;
      const ry = Math.abs(a.cny) < 0.9 ? 1 : 0;
      const rz = 0;
      let ux = ry * a.cnz - rz * a.cny;
      let uy = rz * a.cnx - rx * a.cnz;
      let uz = rx * a.cny - ry * a.cnx;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen; uy /= uLen; uz /= uLen;
      const vx2 = a.cny * uz - a.cnz * uy;
      const vy2 = a.cnz * ux - a.cnx * uz;
      const vz2 = a.cnx * uy - a.cny * ux;

      const proj = (x: number, y: number, z: number): [number, number] => [
        x * ux + y * uy + z * uz,
        x * vx2 + y * vy2 + z * vz2,
      ];
      const a0 = proj(a.ax, a.ay, a.az), a1 = proj(a.bx, a.by, a.bz), a2 = proj(a.vx, a.vy, a.vz);
      const b0 = proj(b.ax, b.ay, b.az), b1 = proj(b.bx, b.by, b.bz), b2 = proj(b.vx, b.vy, b.vz);

      const aUMin = Math.min(a0[0], a1[0], a2[0]), aUMax = Math.max(a0[0], a1[0], a2[0]);
      const aVMin = Math.min(a0[1], a1[1], a2[1]), aVMax = Math.max(a0[1], a1[1], a2[1]);
      const bUMin = Math.min(b0[0], b1[0], b2[0]), bUMax = Math.max(b0[0], b1[0], b2[0]);
      const bVMin = Math.min(b0[1], b1[1], b2[1]), bVMax = Math.max(b0[1], b1[1], b2[1]);
      const ovU = Math.min(aUMax, bUMax) - Math.max(aUMin, bUMin);
      const ovV = Math.min(aVMax, bVMax) - Math.max(aVMin, bVMin);
      if (ovU <= 0.005 || ovV <= 0.005) continue;
      if (ovU * ovV <= 0.015) continue;

      const area = clipPoly2DArea([...ensureCCW(a0, a1, a2)], ensureCCW(b0, b1, b2));
      const minArea = a.channel !== b.channel ? 0.015 : 0.025;
      if (area > minArea) {
        hits.push(
          `${label}: ${a.channel}/${b.channel} ${sameNormal ? "SAME" : "OPP"} n=(${a.nx.toFixed(2)},${a.ny.toFixed(2)},${a.nz.toFixed(2)}) y=${a.cy.toFixed(3)} area=${area.toFixed(3)} dist=${Math.max(planeDistA, planeDistB).toFixed(4)} cA=(${a.cx.toFixed(2)},${a.cy.toFixed(2)},${a.cz.toFixed(2)}) cB=(${b.cx.toFixed(2)},${b.cy.toFixed(2)},${b.cz.toFixed(2)})`,
        );
        if (hits.length >= 16) return hits;
      }
    }
  }
  return hits;
}

// ---------------------------------------------------------------- Tests

describe("ERiDU Sumer-Steampunk 10-Level × 12-Role × 4-Style 3D Architectural Kit", () => {
  it("exposes distinct visual signatures & measurable 3D silhouette separation for all 4 parallel Sumer-Steampunk styles", () => {
    expect(ALL_STYLES).toEqual(["bastion_fort", "rotunda_arcade", "samarra_spiral", "aqueduct_conservatory"]);
    const sigs = ALL_STYLES.map((s) => getStyleVisualSignature(s));
    const plans = new Set(sigs.map((s) => s.primaryPlan));
    const crowns = new Set(sigs.map((s) => s.crownArchetype));
    expect(plans.size).toBe(4);
    expect(crowns.size).toBe(4);
    // Samarra Spiral uses dramatic 18 deg/floor twist & zero teal (deep royal cobalt glaze!)
    expect(getStyleVisualSignature("samarra_spiral").twistPerFloorDeg).toBeGreaterThanOrEqual(18);
    expect(getStyleVisualSignature("bastion_fort").twistPerFloorDeg).toBe(0);
    expect(getStyleVisualSignature("samarra_spiral").palette.glazed).not.toBe(
      getStyleVisualSignature("aqueduct_conservatory").palette.glazed,
    );

    // Automated 3D silhouette distinctness check (Fable #2): compare upper-shaft taper/spread & radial distribution
    const profiles: Record<string, { upperSpread: number; radialStd: number; aspectZ: number }> = {};
    for (const style of ALL_STYLES) {
      const m = buildStyledBuilding("guild hall", 10, style, 0);
      const pos = m.solid.getAttribute("position");
      const h = m.bounds.height;
      let upperMaxR = 0;
      const radii: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const r = Math.hypot(x, z);
        if (y > h * 0.55 && y < h * 0.85) {
          if (r > upperMaxR) upperMaxR = r;
          radii.push(r);
        }
      }
      const meanR = radii.reduce((a, b) => a + b, 0) / Math.max(1, radii.length);
      const varR = radii.reduce((a, b) => a + (b - meanR) * (b - meanR), 0) / Math.max(1, radii.length);
      profiles[style] = {
        upperSpread: upperMaxR,
        radialStd: Math.sqrt(varR),
        aspectZ: m.bounds.depth / m.bounds.width,
      };
      m.dispose();
    }
    // Samarra Spiral tapers dramatically narrower in upper shaft than Bastion Fort; Aqueduct projects skywalk stubs along Z!
    expect(profiles.samarra_spiral!.upperSpread).toBeLessThan(profiles.bastion_fort!.upperSpread);
    expect(profiles.aqueduct_conservatory!.aspectZ).toBeGreaterThan(0.82);
  });

  it("matches getRoleLevelSpec() 1:1 with compiled.stories across all 12 roles & L1..L10", () => {
    const titles = new Set<string>();
    for (const role of BUILDING_ROLES) {
      for (const lvl of [1, 4, 7, 10] as const) {
        const spec = getRoleLevelSpec(role, lvl);
        const compiled = buildStyledBuilding(role, lvl, "rotunda_arcade", 0);
        expect(spec.stories, `${role} L${lvl} stories parity`).toBe(compiled.stories);
        expect(spec.maxStories, `${role} maxStories >= stories`).toBeGreaterThanOrEqual(spec.stories);
        expect(spec.roleTitle.length).toBeGreaterThan(3);
        expect(spec.unlockHint.length).toBeGreaterThan(8);
        if (lvl === 10) {
          expect(spec.stories, `${role} L10 reaches maxStories`).toBe(spec.maxStories);
        }
        titles.add(spec.roleTitle);
        compiled.dispose();
      }
    }
    expect(titles.size).toBe(12);
    expect(getRoleLevelSpec("winery", 10)).toMatchObject({ stories: 6, maxStories: 6, roleTitle: "Steam Distillery" });
    expect(getRoleLevelSpec("farm", 10)).toMatchObject({ stories: 4, maxStories: 4, roleTitle: "Botanical Conservatory" });
  }, 20000);

  it("grows monotonically from L1 < L4 < L7 < L10 across all 12 roles & 4 styles with authentic role-stratified mid-rise bounds & <= 8.45u parcel footprint", () => {
    const L10_HEIGHT_BANDS: Readonly<Record<BuildingRole, readonly [number, number, number]>> = {
      "guild hall": [19.0, 22.0, 10],
      "great house": [16.0, 19.0, 9],
      house: [12.6, 15.2, 8],
      kiln: [10.5, 13.8, 6],
      weavery: [10.5, 13.8, 6],
      bakery: [10.5, 13.8, 6],
      joinery: [10.5, 13.8, 6],
      winery: [10.5, 13.8, 6],
      "clay pit": [7.4, 10.2, 4],
      farm: [7.4, 10.2, 4],
      woodlot: [7.4, 10.2, 4],
      "flax field": [7.4, 10.2, 4],
    };

    for (const style of ALL_STYLES) {
      const l10Heights = new Map<BuildingRole, number>();
      for (const role of BUILDING_ROLES) {
        const l1 = buildStyledBuilding(role, 1, style);
        const l4 = buildStyledBuilding(role, 4, style);
        const l7 = buildStyledBuilding(role, 7, style);
        const l10 = buildStyledBuilding(role, 10, style);

        for (const [lvl, m] of [
          [1, l1],
          [4, l4],
          [7, l7],
          [10, l10],
        ] as const) {
          assertFiniteChannel(m.solid, `${style}:${role}:L${lvl}:solid`, 36);
          assertFiniteChannel(m.emissive, `${style}:${role}:L${lvl}:emissive`, 6);
          if (m.metallic) assertFiniteChannel(m.metallic, `${style}:${role}:L${lvl}:metallic`, 6);
          if (m.glazed) assertFiniteChannel(m.glazed, `${style}:${role}:L${lvl}:glazed`, 6);
          if (m.glass) assertFiniteChannel(m.glass, `${style}:${role}:L${lvl}:glass`, 6);

          const minY = m.solid.boundingBox?.min.y ?? NaN;
          expect(minY, `${style}:${role}:L${lvl} minY must be grounded at y=0`).toBeGreaterThanOrEqual(-0.02);
          expect(minY, `${style}:${role}:L${lvl} minY must be grounded at y=0`).toBeLessThanOrEqual(0.05);
        }

        expect(l1.bounds.height, `${style}:${role} L1 < L4`).toBeLessThan(l4.bounds.height);
        expect(l4.bounds.height, `${style}:${role} L4 < L7`).toBeLessThan(l7.bounds.height);
        expect(l7.bounds.height, `${style}:${role} L7 < L10`).toBeLessThan(l10.bounds.height);

        const [minH, maxH, expectedStories] = L10_HEIGHT_BANDS[role];
        expect(l10.bounds.height, `${style}:${role} L10 >= ${minH}`).toBeGreaterThanOrEqual(minH);
        expect(l10.bounds.height, `${style}:${role} L10 <= ${maxH}`).toBeLessThanOrEqual(maxH);
        expect(l10.stories, `${style}:${role} L10 stories`).toBe(expectedStories);

        // Grounded wide mid-size parcel footprint (no skinny 5:1 pencils, zero road bleed!)
        expect(l10.bounds.width, `${style}:${role} L10 width <= 8.45`).toBeLessThanOrEqual(8.45);
        expect(l10.bounds.depth, `${style}:${role} L10 depth <= 8.45`).toBeLessThanOrEqual(8.45);
        expect(l10.bounds.width, `${style}:${role} L10 width >= 6.0`).toBeGreaterThanOrEqual(6.0);
        expect(l10.bounds.height / l10.bounds.width, `${style}:${role} aspect <= 3.0`).toBeLessThanOrEqual(3.0);

        l10Heights.set(role, l10.bounds.height);

        l1.dispose();
        l4.dispose();
        l7.dispose();
        l10.dispose();
      }

      // Authentic mid-size city skyline stratification: agrarian < industrial < residential < manor < civic!
      expect(l10Heights.get("farm")!).toBeLessThan(l10Heights.get("kiln")!);
      expect(l10Heights.get("kiln")!).toBeLessThan(l10Heights.get("house")!);
      expect(l10Heights.get("house")!).toBeLessThan(l10Heights.get("great house")!);
      expect(l10Heights.get("great house")!).toBeLessThan(l10Heights.get("guild hall")!);
    }
  }, 35000);

  it("grows strictly monotonically across every single level L1..L10 for representative roles & castles", () => {
    for (const style of ALL_STYLES) {
      let prevH = 0;
      for (let lvl = 1; lvl <= 10; lvl++) {
        const m = buildStyledBuilding("guild hall", lvl, style);
        expect(m.bounds.height, `${style} guild hall L${lvl} > L${lvl - 1}`).toBeGreaterThan(prevH);
        prevH = m.bounds.height;
        m.dispose();
      }
    }

    // Castles L1..L10 across all 4 styles
    for (const style of ALL_STYLES) {
      const c1 = buildStyledCastle(1, style);
      const c5 = buildStyledCastle(5, style);
      const c10 = buildStyledCastle(10, style);

      for (const [lvl, c] of [
        [1, c1],
        [5, c5],
        [10, c10],
      ] as const) {
        assertFiniteChannel(c.solid, `castle:${style}:L${lvl}:solid`, 120);
        assertFiniteChannel(c.emissive, `castle:${style}:L${lvl}:emissive`, 12);
        expect(c.metallic, `castle:${style}:L${lvl} metallic`).toBeDefined();
        expect(c.solid.boundingBox?.min.y).toBeGreaterThanOrEqual(-0.02);
        expect(c.solid.boundingBox?.min.y).toBeLessThanOrEqual(0.05);
      }

      expect(c1.bounds.height).toBeLessThan(c5.bounds.height);
      expect(c5.bounds.height).toBeLessThan(c10.bounds.height);
      // Commanding L10 Castle bounds [26, 36]
      expect(c10.bounds.height, `castle:${style} L10 >= 26`).toBeGreaterThanOrEqual(26);
      expect(c10.bounds.height, `castle:${style} L10 <= 36`).toBeLessThanOrEqual(36);
      expect(c10.bounds.width).toBeGreaterThanOrEqual(15);

      c1.dispose();
      c5.dispose();
      c10.dispose();
    }
  }, 15000);

  it("produces distinct 3D geometry hashes across all 4 styles for buildings, castles & bridges", () => {
    const bHashes = new Set<string>();
    const cHashes = new Set<string>();
    const brHashes = new Set<string>();

    for (const style of ALL_STYLES) {
      const b = buildStyledBuilding("house", 10, style);
      bHashes.add(geometryFingerprint(b));
      b.dispose();

      const c = buildStyledCastle(10, style);
      cHashes.add(geometryFingerprint(c));
      c.dispose();

      const br = buildStyledBridge(style, 12);
      assertFiniteChannel(br.solid, `bridge:${style}:solid`, 48);
      assertFiniteChannel(br.emissive, `bridge:${style}:emissive`, 6);
      expect(br.solid.boundingBox?.min.y).toBeGreaterThanOrEqual(-0.02);
      expect(br.solid.boundingBox?.min.y).toBeLessThanOrEqual(0.05);
      expect(br.bounds.width).toBeGreaterThanOrEqual(11);
      brHashes.add(geometryFingerprint(br));
      br.dispose();
    }

    expect(bHashes.size).toBe(4);
    expect(cHashes.size).toBe(4);
    expect(brHashes.size).toBe(4);
  });

  it("supports socket-snapped cross-style stacking & memoized StyledMeshCache with clean dispose", () => {
    const combos: Array<[ArchitecturalStyleId, ArchitecturalStyleId, ArchitecturalStyleId, BuildingRole, number, number]> = [
      ["bastion_fort", "rotunda_arcade", "samarra_spiral", "guild hall", 19.0, 22.0],
      ["aqueduct_conservatory", "samarra_spiral", "rotunda_arcade", "great house", 16.0, 19.0],
      ["rotunda_arcade", "bastion_fort", "aqueduct_conservatory", "kiln", 10.5, 13.8],
      ["samarra_spiral", "aqueduct_conservatory", "bastion_fort", "weavery", 10.5, 13.8],
    ];
    for (const [baseS, bodyS, crownS, role, minH, maxH] of combos) {
      const mixed = composeCrossStyleStack(baseS, bodyS, crownS, 10, role);
      assertFiniteChannel(mixed.solid, `cross:${baseS}/${bodyS}/${crownS}:solid`, 120);
      assertFiniteChannel(mixed.emissive, `cross:${baseS}/${bodyS}/${crownS}:emissive`, 12);
      expect(mixed.solid.boundingBox?.min.y).toBeGreaterThanOrEqual(-0.02);
      expect(mixed.solid.boundingBox?.min.y).toBeLessThanOrEqual(0.05);
      expect(mixed.bounds.height).toBeGreaterThanOrEqual(minH);
      expect(mixed.bounds.height).toBeLessThanOrEqual(maxH);
      expect(mixed.bounds.width).toBeLessThanOrEqual(8.45);
      expect(mixed.bounds.depth).toBeLessThanOrEqual(8.45);
      mixed.dispose();
    }

    const cache = createStyledMeshCache();
    expect(cache.size()).toBe(0);
    const a1 = cache.getBuilding("bakery", 6, "rotunda_arcade", 0);
    const a2 = cache.getBuilding("bakery", 6, "rotunda_arcade", 0);
    const a3 = cache.getBuilding("bakery", 6, "rotunda_arcade", 1);
    expect(a1).toBe(a2);
    expect(a3).not.toBe(a1);
    expect(cache.size()).toBe(2);
    const c1 = cache.getCastle(10, "samarra_spiral");
    const c2 = cache.getCastle(10, "samarra_spiral");
    expect(c1).toBe(c2);
    const br1 = cache.getBridge("aqueduct_conservatory", 12);
    const br2 = cache.getBridge("aqueduct_conservatory", 12);
    expect(br1).toBe(br2);
    const inf1 = cache.getPerimeterInfill("bastion_fort", 10, 0);
    const inf2 = cache.getPerimeterInfill("bastion_fort", 10, 0);
    expect(inf1).toBe(inf2);
    const hb1 = cache.getHarbor("rotunda_arcade", 10);
    const hb2 = cache.getHarbor("rotunda_arcade", 10);
    expect(hb1).toBe(hb2);
    expect(cache.size()).toBe(6);
    cache.dispose();
    expect(cache.size()).toBe(0);
  });

  it("builds 3 distinct architectural variants per role, styled street-wall perimeter infill & styled river harbors", () => {
    const variants: readonly BuildingVariant[] = [0, 1, 2];
    // 3 distinct L10 architectural variants per role within <= 8.45u footprint
    for (const role of ["house", "kiln", "guild hall", "farm"] as const) {
      const hashes = new Set<string>();
      for (const v of variants) {
        const m = buildStyledBuilding(role, 10, "bastion_fort", v);
        assertFiniteChannel(m.solid, `variant:${role}:v${v}:solid`, 60);
        expect(m.solid.boundingBox?.min.y).toBeGreaterThanOrEqual(-0.02);
        expect(m.solid.boundingBox?.min.y).toBeLessThanOrEqual(0.05);
        expect(m.bounds.width).toBeLessThanOrEqual(8.45);
        expect(m.bounds.depth).toBeLessThanOrEqual(8.45);
        hashes.add(geometryFingerprint(m));
        m.dispose();
      }
      expect(hashes.size, `${role} must have 3 distinct variant hashes`).toBe(3);
    }

    // Styled street-wall perimeter infill across all 4 styles & 3 variants
    const infillHashes = new Set<string>();
    for (const style of ALL_STYLES) {
      const varHashes = new Set<string>();
      for (const v of variants) {
        const inf = buildStyledPerimeterInfill(style, 10, v);
        assertFiniteChannel(inf.solid, `infill:${style}:v${v}:solid`, 48);
        assertFiniteChannel(inf.emissive, `infill:${style}:v${v}:emissive`, 6);
        expect(inf.role).toBe("infill");
        expect(inf.solid.boundingBox?.min.y).toBeGreaterThanOrEqual(-0.02);
        expect(inf.solid.boundingBox?.min.y).toBeLessThanOrEqual(0.05);
        expect(inf.bounds.width).toBeGreaterThanOrEqual(6.8);
        expect(inf.bounds.width).toBeLessThanOrEqual(8.2);
        expect(inf.bounds.height).toBeGreaterThanOrEqual(3.4);
        expect(inf.bounds.height).toBeLessThanOrEqual(7.2);
        varHashes.add(geometryFingerprint(inf));
        if (v === 0) infillHashes.add(geometryFingerprint(inf));
        inf.dispose();
      }
      expect(varHashes.size, `infill:${style} 3 variants`).toBe(3);
    }
    expect(infillHashes.size).toBe(4);

    // Styled river customs houses & brass-crane harbors across all 4 styles
    const harborHashes = new Set<string>();
    for (const style of ALL_STYLES) {
      const hb = buildStyledHarbor(style, 10);
      assertFiniteChannel(hb.solid, `harbor:${style}:solid`, 90);
      assertFiniteChannel(hb.emissive, `harbor:${style}:emissive`, 12);
      expect(hb.metallic, `harbor:${style}:metallic`).toBeDefined();
      expect(hb.role).toBe("harbor");
      expect(hb.solid.boundingBox?.min.y).toBeGreaterThanOrEqual(-0.02);
      expect(hb.solid.boundingBox?.min.y).toBeLessThanOrEqual(0.05);
      expect(hb.bounds.width).toBeGreaterThanOrEqual(9.0);
      expect(hb.bounds.height).toBeGreaterThanOrEqual(6.5);
      expect(hb.bounds.height).toBeLessThanOrEqual(10.5);
      harborHashes.add(geometryFingerprint(hb));
      hb.dispose();
    }
    expect(harborHashes.size).toBe(4);
  });

  it("produces ZERO coplanar Z-fighting triangle overlaps across sampled L1/L5/L10 buildings (all 3 variants), all 4 L10 castles, bridges, infill, harbors & cross-style stacks", () => {
    const violations: string[] = [];

    // 1. Sampled L1, L5, L10 buildings across all 4 styles, all 12 roles & all 3 variants
    const roleCycle: readonly BuildingRole[] = BUILDING_ROLES;
    for (let si = 0; si < ALL_STYLES.length; si++) {
      const style = ALL_STYLES[si]!;
      for (const lvl of [1, 5, 10] as const) {
        const roleA = roleCycle[(si * 3 + (lvl === 1 ? 0 : lvl === 5 ? 1 : 2)) % roleCycle.length]!;
        const v = ((si + lvl) % 3) as BuildingVariant;
        const m = buildStyledBuilding(roleA, lvl, style, v);
        violations.push(...scanCoplanarZFighting(m, `${style}:${roleA}:L${lvl}:v${v}`));
        m.dispose();
      }
    }

    // 2. All 4 L10 Castles (including framed Aqueduct travertine basins + walkways!)
    for (const style of ALL_STYLES) {
      const c = buildStyledCastle(10, style);
      violations.push(...scanCoplanarZFighting(c, `castle:${style}:L10`));
      c.dispose();
    }

    // 3. All 4 Upgraded Twin-Arch Styled River Bridges
    for (const style of ALL_STYLES) {
      const br = buildStyledBridge(style, 12);
      violations.push(...scanCoplanarZFighting(br, `bridge:${style}`));
      br.dispose();
    }

    // 4. All 4 Styled Perimeter Infill Street-Wall Blocks (cycling variants 0, 1, 2)
    for (let si = 0; si < ALL_STYLES.length; si++) {
      const style = ALL_STYLES[si]!;
      const v = (si % 3) as BuildingVariant;
      const inf = buildStyledPerimeterInfill(style, 10, v);
      violations.push(...scanCoplanarZFighting(inf, `infill:${style}:L10:v${v}`));
      inf.dispose();
    }

    // 5. All 4 Styled River Customs Houses & Brass-Crane Harbors
    for (const style of ALL_STYLES) {
      const hb = buildStyledHarbor(style, 10);
      violations.push(...scanCoplanarZFighting(hb, `harbor:${style}:L10`));
      hb.dispose();
    }

    // 6. Cross-style L10 stack proof
    const cross = composeCrossStyleStack("bastion_fort", "samarra_spiral", "aqueduct_conservatory", 10, "guild hall", 1);
    violations.push(...scanCoplanarZFighting(cross, "cross:bastion/samarra/aqueduct:L10:v1"));
    cross.dispose();

    expect(
      violations,
      `Detected ${violations.length} coplanar Z-fighting overlaps:\n${violations.slice(0, 40).join("\n")}`,
    ).toEqual([]);
  }, 30000);
});
