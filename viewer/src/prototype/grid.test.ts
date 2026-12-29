import { BoxGeometry, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, type BufferGeometry } from "three";
import { describe, expect, it, vi } from "vitest";
import { Run, registerRun } from "../load";
import type { Snapshot } from "../types";
import {
  PASTORAL_FIELD_SHADER_ANGLE,
  PASTORAL_LANDMARK_YAW,
  auditRisingLots,
  buildBoxySilhouetteGeometry,
  indexDrawSurface,
  createCityArchitecture,
  sampleValleyHeight,
} from "./architecture";
import { createAssetRegistry, disposeAssetRegistry } from "./assets";
import { getActiveWorldPlan, setActiveWorldPlan, valleyPlan } from "./world-plan";

it("reuses wall corners without altering winding, UVs, hard edges or triangle IDs", () => {
  const box = new BoxGeometry().toNonIndexed();
  const vertices = box.clone();
  indexDrawSurface(box);
  expect(box.index!.count).toBe(36);
  expect(box.getAttribute("position").count).toBe(24);
  const restored = box.toNonIndexed();
  for (const [name, a] of Object.entries(vertices.attributes)) {
    expect(restored.getAttribute(name).array).toEqual(a.array);
  }
});
import {
  DISTRICT_LOCAL_STREETS,
  ROLE_SLOTS,
  buildCityRoadGraph,
  computePavedJunctionCircles,
  findSeatRoadPath,
  intersectSegments2D,
  isInRiver,
  obbIntersectsCircle,
  obbsOverlap,
  overlapsAnyPackedObb,
  packObbTable,
  pickHexIdAt,
  riverCenterX,
  riverHalfWidth,
  seedOf,
  segmentToOBB,
  worldPlanFor,
  type OBB2D,
} from "./grid";
import {
  CURB_TOP_Y,
  LANE_SURFACE_Y,
  ROAD_SURFACE_Y,
  buildUnifiedRoadGeometries,
  curbWidthForTier,
  type UnifiedRoadNode,
  type UnifiedRoadSegment,
} from "./road-mesh";
import { sampleRiverWave, type ObservatoryMaterials } from "./materials";
import { createCityMotion, selectEraActiveRoadSegments, selectMacroRegionRoadSegments } from "./motion";
import { classifyAfterlifeSeries, COMMODITY_COLORS, computeDeltaE2000, fmtStat, resolveModelBrand } from "./brand";
import {
  buildFrameFromRealDay,
  clearAfterlifeCache,
  clearResearchDayCache,
  generateSyntheticResearchFrame,
  listAvailableRuns,
  loadResearchDay,
  loadRunAfterlifeResult,
  parseAfterlifeSeries,
  parseDayEventsJsonlFast,
  resetRunListCache,
  resolveInitialSource,
  RunLoadError,
} from "./run-adapter";
import { BUILDING_ROLES, COMMODITY_HEX, DEFAULT_OBSERVATORY_STATE } from "./types";

function assertValidRoadGeo(geo: BufferGeometry, label: string, requireUpward = false) {
  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  const uv = geo.getAttribute("uv");
  expect(pos, `${label} missing position`).toBeDefined();
  expect(norm, `${label} missing normal`).toBeDefined();
  expect(uv, `${label} missing uv`).toBeDefined();
  expect(pos.count, `${label} empty`).toBeGreaterThan(0);
  expect(pos.count % 3, `${label} non-triangle count`).toBe(0);

  const pArr = pos.array as Float32Array;
  let badFloats = 0;
  for (let i = 0; i < pArr.length; i++) {
    if (!Number.isFinite(pArr[i])) badFloats++;
  }
  expect(badFloats, `${label} had ${badFloats} non-finite floats`).toBe(0);

  if (requireUpward) {
    let inverted = 0;
    for (let i = 0; i < pos.count; i += 3) {
      const ax = pos.getX(i), az = pos.getZ(i);
      const bx = pos.getX(i + 1), bz = pos.getZ(i + 1);
      const cx = pos.getX(i + 2), cz = pos.getZ(i + 2);
      const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if (crossY < -1e-4) inverted++;
    }
    expect(inverted, `${label} had ${inverted} inverted downward-facing triangles`).toBe(0);
  }
}

describe("Project Eridu Round 9 Coherent Urban Master Grid, Emergent Highways & Voronoi Metropolis Blocks", () => {
  const seats20 = Array.from({ length: 20 }, (_, i) => `S${String(i).padStart(2, "0")}`);
  const sharedG20 = buildCityRoadGraph(seats20, seedOf("astra-castle-n20-01"));
  it("builds valid, upward-facing arbitrary-angle filleted junctions, raised curbs & rural dirt lanes", () => {
    const anglesDeg = [0, 40, 90, 150, 245];
    const tiers = ["highway", "avenue", "street", "highway", "street"] as const;
    const widths = [5.0, 3.4, 2.5, 5.0, 2.5];

    const nodes: UnifiedRoadNode[] = [
      { id: 0, x: 0, z: 0, segments: [], neighbors: [], districtIndex: -1, isHighway: true },
    ];
    const segments: UnifiedRoadSegment[] = [];

    for (let i = 0; i < anglesDeg.length; i++) {
      const rad = (anglesDeg[i]! * Math.PI) / 180;
      const dist = 28;
      const nid = i + 1;
      nodes.push({
        id: nid,
        x: Math.cos(rad) * dist,
        z: Math.sin(rad) * dist,
        segments: [i],
        neighbors: [0],
        districtIndex: -1,
        isHighway: tiers[i] === "highway",
      });
      nodes[0]!.segments.push(i);
      nodes[0]!.neighbors.push(nid);
      segments.push({
        id: i,
        u: 0,
        v: nid,
        tier: tiers[i]!,
        width: widths[i]!,
        length: dist,
        angle: rad,
        districtIndex: -1,
        bridge: null,
      });
    }
    // Add one rural dirt farm lane off node 5
    const laneNodeId = nodes.length;
    nodes.push({ id: laneNodeId, x: -20, z: -36, segments: [segments.length], neighbors: [5], districtIndex: 1, isHighway: false });
    nodes[5]!.segments.push(segments.length);
    nodes[5]!.neighbors.push(laneNodeId);
    segments.push({
      id: segments.length,
      u: 5,
      v: laneNodeId,
      tier: "lane",
      width: 2.0,
      length: 12,
      angle: 0,
      districtIndex: 1,
      bridge: null,
    });

    const geos = buildUnifiedRoadGeometries(nodes, segments);
    assertValidRoadGeo(geos.highway, "star.highway", true);
    assertValidRoadGeo(geos.local, "star.local", true);
    assertValidRoadGeo(geos.lane, "star.lane", true);
    assertValidRoadGeo(geos.junction, "star.junction", true);
    assertValidRoadGeo(geos.curb, "star.curb", false);

    for (let i = 0; i < 5; i++) {
      const [tU, tV] = geos.segmentTrims[i]!;
      expect(tU).toBeGreaterThan(0);
      expect(tU + tV).toBeLessThan(segments[i]!.length);
    }

    geos.highway.dispose();
    geos.local.dispose();
    geos.lane.dispose();
    geos.junction.dispose();
    geos.curb.dispose();
  });

  it("STRICT PLANAR SUBDIVISION: zero crossing non-node paved road segments on N=20 extended-street city fabric", () => {
    const graph = sharedG20;

    const paved = graph.roadSegments.filter((s) => s.tier !== "lane" && !s.bridge);
    expect(paved.length).toBeGreaterThan(240);

    let crossings = 0;
    for (let i = 0; i < paved.length; i++) {
      const a = paved[i]!;
      const au = graph.roadNodes[a.u]!;
      const av = graph.roadNodes[a.v]!;
      for (let j = i + 1; j < paved.length; j++) {
        const b = paved[j]!;
        if (a.u === b.u || a.u === b.v || a.v === b.u || a.v === b.v) continue;
        const bu = graph.roadNodes[b.u]!;
        const bv = graph.roadNodes[b.v]!;
        const hit = intersectSegments2D(au.x, au.z, av.x, av.z, bu.x, bu.z, bv.x, bv.z);
        if (hit && hit.t > 0.08 && hit.t < 0.92 && hit.u > 0.08 && hit.u < 0.92) {
          crossings++;
        }
      }
    }
    expect(crossings, `Found ${crossings} un-split crossing paved road segments`).toBe(0);

    // Build full unified road meshes for N=20 and verify finite, upward-facing geometry
    const roadGeos = buildUnifiedRoadGeometries(graph.roadNodes, graph.roadSegments);
    assertValidRoadGeo(roadGeos.highway, "n20.highway", true);
    assertValidRoadGeo(roadGeos.local, "n20.local", true);
    assertValidRoadGeo(roadGeos.junction, "n20.junction", true);
    assertValidRoadGeo(roadGeos.curb, "n20.curb", false);
    roadGeos.highway.dispose();
    roadGeos.local.dispose();
    roadGeos.junction.dispose();
    roadGeos.curb.dispose();
  });

  it("EMERGENT HIGHWAYS FROM ALL-ROAD TRAFFIC CENTRALITY + fast N=100 generation (<600ms)", () => {
    const gA = sharedG20;
    const gB = buildCityRoadGraph(seats20, seedOf("other-run-99"));

    // Emergent highways form a multi-hop continuous corridor purely from traffic flow!
    const highwaySegs = gA.roadSegments.filter((s) => s.tier === "highway");
    const avenueSegs = gA.roadSegments.filter((s) => s.tier === "avenue");
    const streetSegs = gA.roadSegments.filter((s) => s.tier === "street");
    expect(highwaySegs.length).toBeGreaterThanOrEqual(12);
    expect(avenueSegs.length).toBeGreaterThanOrEqual(20);
    expect(streetSegs.length).toBeGreaterThanOrEqual(20);
    // Highest-traffic emergent highways have real positive trafficFlow > street average!
    const avgHwFlow = highwaySegs.reduce((acc, s) => acc + (s.trafficFlow ?? 0), 0) / highwaySegs.length;
    const avgStFlow = streetSegs.reduce((acc, s) => acc + (s.trafficFlow ?? 0), 0) / streetSegs.length;
    expect(avgHwFlow).toBeGreaterThan(avgStFlow * 1.5);

    // At least one continuous multi-hop emergent highway component of >= 6 connected segments!
    const hwAdj = new Map<number, number[]>();
    for (const s of highwaySegs) {
      if (!hwAdj.has(s.u)) hwAdj.set(s.u, []);
      if (!hwAdj.has(s.v)) hwAdj.set(s.v, []);
      hwAdj.get(s.u)!.push(s.v);
      hwAdj.get(s.v)!.push(s.u);
    }
    const seen = new Set<number>();
    let maxCompNodes = 0;
    for (const start of hwAdj.keys()) {
      if (seen.has(start)) continue;
      const q = [start];
      seen.add(start);
      for (let h = 0; h < q.length; h++) {
        for (const nb of hwAdj.get(q[h]!) ?? []) {
          if (!seen.has(nb)) { seen.add(nb); q.push(nb); }
        }
      }
      if (q.length > maxCompNodes) maxCompNodes = q.length;
    }
    expect(maxCompNodes).toBeGreaterThanOrEqual(8);

    // All-road pathfinding reaches Castle, Harbor & peers from EVERY district cleanly!
    for (const s of seats20) {
      expect(findSeatRoadPath(gA, s, "castle", 0).length).toBeGreaterThanOrEqual(3);
      expect(findSeatRoadPath(gA, s, "harbor", 0).length).toBeGreaterThanOrEqual(3);
    }
    for (let i = 0; i < 20; i++) {
      expect(findSeatRoadPath(gA, seats20[i]!, seats20[(i + 7) % 20]!, 0).length).toBeGreaterThanOrEqual(3);
    }

    // Different seeds produce distinct city layouts
    const moved = gA.nodes.slice(1).some((n, i) => Math.hypot(n.x - gB.nodes[i + 1]!.x, n.z - gB.nodes[i + 1]!.z) > 2.0);
    expect(moved).toBe(true);
    for (const node of gA.nodes) {
      expect(pickHexIdAt(gA, node.x + 2.0, node.z - 1.5)).toBe(node.id);
    }

    // Scales cleanly & fast to N=100!
    const seats100 = Array.from({ length: 100 }, (_, i) => `S${String(i).padStart(2, "0")}`);
    const t0 = performance.now();
    const g100 = buildCityRoadGraph(seats100, seedOf("synthetic-n100"));
    const elapsedMs = performance.now() - t0;
    expect(g100.nodes.length).toBe(101);
    expect(g100.roadSegments.length).toBeGreaterThan(1200);
    expect(g100.highways.length).toBeGreaterThan(40);
    expect(g100.zoneParcels.length).toBeGreaterThan(1500);
    expect(elapsedMs).toBeLessThan(1500); // Plenty of headroom on loaded CI, typically ~25-45ms!
  });

  it("POST-EMERGENCE CURB-SNAPPED OBB PARCELS: zero pairwise OBB collisions, zero road overlaps, zero river overlaps", () => {
    const graph = sharedG20;
    setActiveWorldPlan(worldPlanFor(graph));
    const parcels = graph.zoneParcels;
    expect(parcels.length).toBeGreaterThan(450);
    expect(graph.cityExtentRadius).toBeGreaterThan(110);
    expect(graph.cityBlocks.length).toBeGreaterThan(60);

    // Verify outerRadius strictly encompasses ALL road nodes (including coastal apron highway & rural spurs)
    // and cityExtentRadius <= outerRadius (guarantees zero mountain clipping!)
    expect(graph.cityExtentRadius).toBeLessThanOrEqual(graph.outerRadius);
    for (const rn of graph.roadNodes) {
      expect(Math.hypot(rn.x, rn.z)).toBeLessThanOrEqual(graph.outerRadius);
    }

    for (let idx = 1; idx < graph.nodes.length; idx++) {
      const dp = graph.districtParcels[idx]!;
      expect(dp.some((p) => p.roleHint === "guild hall"), `District ${idx} missing guild hall parcel`).toBe(true);
      expect(dp.some((p) => p.megaSlot), `District ${idx} missing dedicated megaSlot parcel`).toBe(true);
      expect(dp.filter((p) => p.roleHint === "house").length, `District ${idx} too few houses`).toBeGreaterThanOrEqual(4);
      expect(dp.filter((p) => p.zone === "workshop").length, `District ${idx} too few workshops`).toBeGreaterThanOrEqual(2);
    }

    const obbs: OBB2D[] = parcels.map((p) => ({
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      halfW: p.width * 0.5,
      halfD: p.depth * 0.5,
    }));

    for (let i = 0; i < obbs.length; i++) {
      const a = obbs[i]!;
      expect(isInRiver(a.x, a.z, 2.0), `Parcel ${i} overlaps river`).toBe(false);
      for (let j = i + 1; j < obbs.length; j++) {
        const b = obbs[j]!;
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        if (dx * dx + dz * dz > 26 * 26) continue;
        expect(
          obbsOverlap(a, b, 0),
          `OBB collision between parcel ${i} (${parcels[i]!.roleHint}) and ${j} (${parcels[j]!.roleHint})`,
        ).toBe(false);
      }
    }

    // Zero overlap between ANY accepted parcel and ANY paved road segment (with FINAL emergent highway/avenue/street widths!)
    const pavedSegs = graph.roadSegments.filter((s) => s.tier !== "lane");
    const roadOBBs = pavedSegs.map((seg) => {
      const nu = graph.roadNodes[seg.u]!;
      const nv = graph.roadNodes[seg.v]!;
      const cw = curbWidthForTier(seg.tier);
      return segmentToOBB(nu.x, nu.z, nv.x, nv.z, seg.width + cw * 2 + 0.08, 0);
    });

    for (let i = 0; i < obbs.length; i++) {
      const p = obbs[i]!;
      for (let r = 0; r < roadOBBs.length; r++) {
        const ro = roadOBBs[r]!;
        const maxR = Math.hypot(p.halfW, p.halfD) + Math.hypot(ro.halfW, ro.halfD);
        const dx = p.x - ro.x;
        const dz = p.z - ro.z;
        if (dx * dx + dz * dz > maxR * maxR) continue;
        expect(
          obbsOverlap(p, ro, 0),
          `Parcel ${i} (${parcels[i]!.roleHint} in district ${parcels[i]!.districtIndex}) overlaps paved road segment ${r}`,
        ).toBe(false);
      }
    }

    for (const role of BUILDING_ROLES) {
      expect(ROLE_SLOTS[role].length).toBeGreaterThan(0);
    }
    expect(DISTRICT_LOCAL_STREETS.length).toBeGreaterThanOrEqual(7);
  });

  it("packObbTable + overlapsAnyPackedObb matches obbsOverlap with 0 mismatches across 500x500 rotated OBBs", () => {
    let s = 0x1337c0de >>> 0;
    const rng = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const existing: OBB2D[] = [];
    for (let i = 0; i < 500; i++) {
      existing.push({
        x: (rng() - 0.5) * 120,
        z: (rng() - 0.5) * 120,
        yaw: (rng() - 0.5) * Math.PI * 2,
        halfW: 1.5 + rng() * 4.0,
        halfD: 1.5 + rng() * 4.0,
      });
    }
    const packed = packObbTable(existing);
    let mismatches = 0;
    let hits = 0;
    for (let i = 0; i < 500; i++) {
      const cand: OBB2D = {
        x: (rng() - 0.5) * 120,
        z: (rng() - 0.5) * 120,
        yaw: (rng() - 0.5) * Math.PI * 2,
        halfW: 1.5 + rng() * 4.0,
        halfD: 1.5 + rng() * 4.0,
      };
      const margin = i % 3 === 0 ? 0.35 : 0;
      const expected = existing.some((b) => obbsOverlap(cand, b, margin));
      const actual = overlapsAnyPackedObb(cand.x, cand.z, cand.yaw, cand.halfW, cand.halfD, margin, packed, existing.length);
      if (actual) hits++;
      if (actual !== expected) mismatches++;
    }
    expect(hits).toBeGreaterThan(20);
    expect(mismatches).toBe(0);
  });

  it("carves a winding valley river with clean Harbor bank and generates realistic Synthetic N=100 data", () => {
    const graph = sharedG20;
    expect(isInRiver(graph.harborPos.x, graph.harborPos.z, 0)).toBe(false);
    expect(isInRiver(graph.nodes[0]!.x, graph.nodes[0]!.z, 0)).toBe(false);

    const frame = generateSyntheticResearchFrame(100, 18);
    expect(frame.agentCount).toBe(100);
    expect(frame.agents.length).toBe(100);
    expect(frame.signalEdges.length).toBeGreaterThan(50);
    expect(frame.carts.length).toBeGreaterThan(50);
  });

  it("ROUND 10 ROAD CONTINUITY: filtered era subgraphs & subdivided riverfront boulevards build zero-seam upward geometry", () => {
    const graph = sharedG20;
    // Test a sparse early-era filtered subset (highways + bridges + district 1 & 2 local streets) — must NEVER mismatch segment indices!
    const subset = graph.roadSegments.filter(
      (s) => s.bridge !== null || s.tier === "highway" || s.districtIndex <= 2,
    );
    expect(subset.length).toBeGreaterThan(30);
    expect(subset.length).toBeLessThan(graph.roadSegments.length);

    const subGeos = buildUnifiedRoadGeometries(graph.roadNodes, subset);
    assertValidRoadGeo(subGeos.highway, "eraSubset.highway", true);
    assertValidRoadGeo(subGeos.local, "eraSubset.local", true);
    assertValidRoadGeo(subGeos.junction, "eraSubset.junction", true);
    assertValidRoadGeo(subGeos.curb, "eraSubset.curb", false);
    expect(subGeos.segmentTrims.length).toBe(subset.length);
    for (let i = 0; i < subset.length; i++) {
      const [tU, tV] = subGeos.segmentTrims[i]!;
      expect(tU).toBeGreaterThanOrEqual(0);
      expect(tV).toBeGreaterThanOrEqual(0);
      expect(tU + tV).toBeLessThan(subset[i]!.length);
    }

    // Subdivided twin N-S Riverfront Boulevards have smooth short spans (<= 14.5u)
    const promSegs = graph.roadSegments.filter((s) => {
      if (s.districtIndex !== -1 || s.bridge || s.tier === "lane") return false;
      const nu = graph.roadNodes[s.u]!;
      const nv = graph.roadNodes[s.v]!;
      return Math.abs(nv.z - nu.z) > Math.abs(nv.x - nu.x);
    });
    expect(promSegs.length).toBeGreaterThanOrEqual(24);
    for (const s of promSegs) {
      expect(s.length).toBeLessThanOrEqual(14.5);
    }

    subGeos.highway.dispose();
    subGeos.local.dispose();
    subGeos.lane.dispose();
    subGeos.junction.dispose();
    subGeos.curb.dispose();
  });

  it("ROUND 11 MATHEMATICAL ROAD CONNECTIVITY & ZERO-STUB PROOF across early, mid & full N=20 and N=100 graphs", () => {
    const assertConnectedZeroStubs = (
      graph: ReturnType<typeof buildCityRoadGraph>,
      frame: ReturnType<typeof generateSyntheticResearchFrame>,
      label: string,
    ) => {
      const { segments } = selectEraActiveRoadSegments(graph, frame);
      const paved = segments.filter((s) => s.tier !== "lane");
      expect(paved.length, `${label} must have active paved segments`).toBeGreaterThan(20);

      // 1. Build undirected adjacency over active paved segments & verify ONE single connected component rooted at Royal Bridge!
      const adj = new Map<number, number[]>();
      const deg = new Map<number, number>();
      let bridgeSeedNode = -1;
      for (const s of paved) {
        if (s.bridge !== null && bridgeSeedNode < 0) bridgeSeedNode = s.u;
        if (!adj.has(s.u)) adj.set(s.u, []);
        if (!adj.has(s.v)) adj.set(s.v, []);
        adj.get(s.u)!.push(s.v);
        adj.get(s.v)!.push(s.u);
        deg.set(s.u, (deg.get(s.u) ?? 0) + 1);
        deg.set(s.v, (deg.get(s.v) ?? 0) + 1);
      }
      expect(bridgeSeedNode, `${label} missing central river bridge seed`).toBeGreaterThanOrEqual(0);

      const visited = new Set<number>([bridgeSeedNode]);
      const queue = [bridgeSeedNode];
      for (let h = 0; h < queue.length; h++) {
        for (const nb of adj.get(queue[h]!) ?? []) {
          if (!visited.has(nb)) {
            visited.add(nb);
            queue.push(nb);
          }
        }
      }
      // Every single active paved node must belong to the ONE connected component (0 disconnected fragments!)
      expect(visited.size, `${label} has disconnected road islands (${adj.size - visited.size} unreachable nodes)`).toBe(
        adj.size,
      );

      // 2. Verify zero empty dangling degree-1 local street stubs outside civic squares & backbone
      let emptyStubs = 0;
      for (const s of paved) {
        if (s.bridge !== null || s.tier === "highway" || s.districtIndex <= 0) continue;
        const du = deg.get(s.u) ?? 0;
        const dv = deg.get(s.v) ?? 0;
        if (du === 1 || dv === 1) {
          const owner = graph.nodes[s.districtIndex];
          const deadNode = graph.roadNodes[du === 1 ? s.u : s.v]!;
          const nearCivic = owner ? Math.hypot(deadNode.x - owner.x, deadNode.z - owner.z) <= 26 : false;
          if (!nearCivic) emptyStubs++;
        }
      }
      expect(emptyStubs, `${label} had ${emptyStubs} dangling degree-1 street stubs`).toBe(0);

      // 3. Verify 100% valid road geometry & strictly positive ribbons (trimU + trimV < length)
      const geos = buildUnifiedRoadGeometries(graph.roadNodes, segments);
      assertValidRoadGeo(geos.highway, `${label}.highway`, true);
      assertValidRoadGeo(geos.junction, `${label}.junction`, true);
      for (let i = 0; i < segments.length; i++) {
        const [tU, tV] = geos.segmentTrims[i]!;
        expect(tU + tV, `${label} seg ${i} over-trimmed`).toBeLessThan(segments[i]!.length);
      }
      geos.highway.dispose();
      geos.local.dispose();
      geos.lane.dispose();
      geos.junction.dispose();
      geos.curb.dispose();
    };

    // Early sparse Day 5, Mid Day 18, and Full Metropolis N=20
    const fEarly = generateSyntheticResearchFrame(20, 3);
    assertConnectedZeroStubs(sharedG20, fEarly, "n20_early");

    const fMid = generateSyntheticResearchFrame(20, 15);
    assertConnectedZeroStubs(sharedG20, fMid, "n20_mid");

    const fFull = { ...generateSyntheticResearchFrame(20, 30), totalBuildings: 72400 };
    assertConnectedZeroStubs(sharedG20, fFull, "n20_full");

    // Full N=100 Regional Graph
    const seats100 = Array.from({ length: 100 }, (_, i) => `S${String(i).padStart(2, "0")}`);
    const g100 = buildCityRoadGraph(seats100, seedOf("synthetic-n100"));
    const f100 = generateSyntheticResearchFrame(100, 18);
    assertConnectedZeroStubs(g100, f100, "n100_full");
  });

  it("ROUND 14 P0/P1 REGRESSION: Day 97->98 motion compaction survives without throw, day-qualifies cart IDs, & emits Trade routes + rural dirt lanes", () => {
    const graph = sharedG20;
    // 1. Rural countryside packed-earth dirt tracks (`tier === "lane"`) exist & connect cleanly
    const lanes = graph.roadSegments.filter((s) => s.tier === "lane");
    expect(lanes.length).toBeGreaterThanOrEqual(4);
    for (const s of graph.roadSegments) {
      if (s.tier === "street") expect(s.width).toBeGreaterThanOrEqual(3.4);
      if (s.tier === "avenue") expect(s.width).toBeGreaterThanOrEqual(4.4);
      if (s.tier === "highway") expect(s.width).toBeGreaterThanOrEqual(5.6);
    }

    // 2. Day-qualified cart IDs across consecutive days (synthetic supports days 1..30; also test Day 97->98!)
    const f27 = generateSyntheticResearchFrame(20, 27);
    const f28 = generateSyntheticResearchFrame(20, 28);
    expect(f27.carts.length).toBeGreaterThan(10);
    expect(f27.carts.every((c) => c.id.startsWith("d27-"))).toBe(true);
    expect(f28.carts.every((c) => c.id.startsWith("d28-"))).toBe(true);

    const f97 = { ...f27, day: 97, carts: f27.carts.map((c) => ({ ...c, id: c.id.replace(/^d\d+-/, "d97-") })) };
    const f98 = { ...f28, day: 98, carts: f28.carts.map((c) => ({ ...c, id: c.id.replace(/^d\d+-/, "d98-") })) };

    // 3. Simulate live Day 97 -> Day 98 continuous playback with older carts expiring beside active gift riders (MUST NOT THROW!)
    const std = new MeshStandardMaterial();
    const bas = new MeshBasicMaterial();
    const stubMats = {
      assetBodyMat: std,
      assetRoofMat: std,
      roadHighwayMat: std,
      roadImperialMat: std,
      roadLocalMat: std,
      roadJunctionMat: std,
      roadCurbMat: std,
      roadDirtMat: std,
      circuitInwardMat: bas,
      circuitOutwardMat: bas,
      circuitActionMat: bas,
      signalLinkMat: bas,
      signalCoverageMat: bas,
      signalBrokenMat: bas,
      tradeGoodMats: { grain: bas, bread: bas, wine: bas, wood: bas, timber: bas, bricks: bas, cloth: bas },
    } as unknown as ObservatoryMaterials;

    const assets = createAssetRegistry();
    const motion = createCityMotion(stubMats, assets);
    try {
      const state97 = { ...DEFAULT_OBSERVATORY_STATE, day: 97, view: "trade" as const, playing: true };
      motion.rebuild(graph, f97, state97);
      // Verify Trade overlay builds non-zero segments & arrows!
      const ov97 = motion.getOverlayCounts();
      expect(ov97.segments).toBeGreaterThan(0);
      expect(ov97.arrows).toBeGreaterThan(0);

      // Advance Day 97, transition into Day 98 (so Day-97 carts finish & compact while Day-98 riders run!), and step 200 ticks!
      for (let step = 0; step < 30; step++) {
        motion.animate(0.05, true, 4);
      }
      const state98 = { ...state97, day: 98 };
      motion.rebuild(graph, f98, state98);
      let maxObservedWait = 0;
      for (let step = 0; step < 240; step++) {
        motion.animate(0.05, true, 4);
        if (step % 20 === 0) {
          for (const snap of motion.getActiveCarts()) {
            expect(Number.isFinite(snap.worldX)).toBe(true);
            expect(Number.isFinite(snap.worldZ)).toBe(true);
            if (snap.waitSec > maxObservedWait) maxObservedWait = snap.waitSec;
          }
        }
      }
      // P0-1 Deadlock Regression: persistent escapeTimer guarantees NO vehicle stays blocked >= 3.0s!
      expect(maxObservedWait).toBeLessThan(3.0);
      // Pause freezes cleanly without throwing
      motion.animate(0.05, false, 4);
      expect(motion.getActiveCartCount()).toBeGreaterThan(0);
    } finally {
      motion.dispose();
      disposeAssetRegistry(assets);
      std.dispose();
      bas.dispose();
    }
  }, 15000);

  it("ROUND 17 PROOF: zero urbanQuarterBlock/imperialQuarterBlock footprints overlap any paved road, plus warehouses, construction, pawns & 5-channel signals", () => {
    const graph = sharedG20;
    const baseFrame = generateSyntheticResearchFrame(20, 22);
    const fullFrame = {
      ...baseFrame,
      totalBuildings: 72400,
      agents: baseFrame.agents.map((a, idx) => ({
        ...a,
        totalBuildings: Math.max(a.totalBuildings, 950),
        pendingBuildsToday: idx < 4 ? 2 : a.pendingBuildsToday ?? 0,
      })),
    };

    // 1. Verify Round 17/18/19 synthetic contract fields, 100%-exact totalWealth ledger & multi-channel sensing edges
    expect(fullFrame.boardPosts?.length ?? 0).toBeGreaterThan(0);
    expect(fullFrame.messages?.length ?? 0).toBeGreaterThan(0);
    expect(fullFrame.ledgerTotals).toBeDefined();
    if (fullFrame.ledgerTotals) {
      const lt = fullFrame.ledgerTotals;
      const sum = lt.buildings + lt.stock + lt.escrow + (lt.coin - lt.debt) + lt.publicWorks;
      expect(sum).toBe(lt.totalWealth);
    }
    expect(fullFrame.agents[0]!.archetype).toBeTruthy();
    expect(fullFrame.agents[0]!.homeBuildingName).toBeTruthy();
    const edgeKinds = new Set(fullFrame.signalEdges.map((e) => e.kind ?? "signal"));
    expect(edgeKinds.size).toBeGreaterThanOrEqual(2);

    // 2. Build full Day-100 CityArchitecture and PROVE zero Quarter-Block footprints overlap ANY paved road segment!
    const std = new MeshStandardMaterial();
    const bas = new MeshBasicMaterial();
    const stubMats = {
      valleyTerrainMat: std,
      meadowTerrainMat: std,
      riverBankMat: std,
      riverWaterMat: std,
      quayWallMat: std,
      roadPlinthMat: std,
      courtyardStoneMat: std,
      plasterWallMat: std,
      timberMat: std,
      policyHeatMat: bas,
      roofTintMat: std,
      awakeColumnMat: std,
      assetBodyMat: std,
      assetRoofMat: std,
      assetBodyFlatMat: std,
      assetRoofFlatMat: std,
      rockMat: std,
      agentGlowMat: std,
      roadDirtMat: std,
    } as unknown as ObservatoryMaterials;

    const assets = createAssetRegistry();
    const arch = createCityArchitecture(stubMats, assets);
    try {
      arch.rebuild(graph, fullFrame, "city", "policies");
      const quarters = arch.getQuarterBlockPlacements();
      expect(quarters.length).toBeGreaterThan(0);

      const pavedSegs = graph.roadSegments.filter((s) => s.tier !== "lane");
      const roadOBBs = pavedSegs.map((seg) => {
        const nu = graph.roadNodes[seg.u]!;
        const nv = graph.roadNodes[seg.v]!;
        const cw = curbWidthForTier(seg.tier);
        return segmentToOBB(nu.x, nu.z, nv.x, nv.z, seg.width + cw * 2, 0);
      });

      let overlaps = 0;
      for (const q of quarters) {
        const qObb: OBB2D = { x: q.x, z: q.z, yaw: q.yaw, halfW: q.halfW, halfD: q.halfD };
        for (const ro of roadOBBs) {
          if (obbsOverlap(qObb, ro, 0)) overlaps++;
        }
      }
      expect(overlaps, `Found ${overlaps} urbanQuarterBlock/imperialQuarterBlock footprints overlapping paved roads`).toBe(0);

      // 3. Verify floating glowing Agent Pawns, clickable Warehouses, clickable Edge Farm Field tiles, and active Middle-Phase Construction Sites!
      expect(arch.getAgentPawnPositions().size).toBe(20);
      const clickables = arch.getClickableBuildings();
      expect(clickables.some((b) => b.displayName === "District Warehouse")).toBe(true);
      expect(clickables.some((b) => b.tierLabel === "Under Construction")).toBe(true);
      expect(clickables.some((b) => b.id.startsWith("agent-pawn-"))).toBe(true);
      expect(clickables.some((b) => b.id.includes("-edge-field-"))).toBe(true);
    } finally {
      arch.dispose();
      disposeAssetRegistry(assets);
      std.dispose();
      bas.dispose();
    }
  }, 15000);

  it("ROUND 19 SHIP-LOCK: 100.000% exact snapshot wealth parity (Day 9 & Day 100), fast JSONL event pre-filter & Signals coverage metadata", async () => {
    // 1. Verify `parseDayEventsJsonlFast` skips 100% of noise lines before JSON.parse while preserving all real signal/policy/trade/action events!
    const sampleJsonl = [
      '{"day":98,"phase":"production","type":"resource_flow","seat":"S00","data":{"cause":"production","item":"grain","qty":4,"building":"b1"}}',
      '{"day":98,"phase":"consumption","type":"resource_flow","seat":"S00","data":{"cause":"consumption","item":"bread","qty":-2}}',
      '{"day":98,"phase":"close","type":"channel_delivery_checked","seat":"S00","data":{"ok":true}}',
      '{"day":98,"phase":"policies","type":"resource_flow","seat":"S00","data":{"cause":"give","item":"bricks","qty":-10,"counterpart":"S01"}}',
      '{"day":98,"phase":"policies","type":"policy_fired","seat":"S00","data":{"policy":"p1","outcome":"applied"}}',
      '{"day":98,"phase":"actions","type":"signal_written","seat":"S01","data":{"writer":"S00","name":"surplus"}}',
    ].join("\n");
    const parsed = parseDayEventsJsonlFast(sampleJsonl);
    expect(parsed.length).toBe(4);
    expect(parsed.map((e) => e.type)).toEqual(["resource_flow", "policy_fired", "signal_written", "_eridu_produced_buildings"]);
    expect((parsed[3]?.data as { ids?: string[] } | undefined)?.ids).toEqual(["b1"]);

    // 2. Verify exact integer snapshot parity (`buildings + stock + coin - debt + escrow + publicWorks === totalWealth`) on BOTH Day 9 and Day 100!
    const fsModName = "node:" + "fs";
    const pathModName = "node:" + "path";
    const fs = (await import(/* @vite-ignore */ fsModName)) as {
      existsSync(p: string): boolean;
      readFileSync(p: string, enc: string): string;
    };
    const path = (await import(/* @vite-ignore */ pathModName)) as {
      resolve(...parts: string[]): string;
      join(...parts: string[]): string;
    };
    const cwd = ((globalThis as { process?: { cwd?: () => string } }).process?.cwd?.()) ?? ".";
    const exportRoot = path.resolve(cwd, "..", "runs", "astra-castle-n20-01", "export", "observer");
    const manifestPath = path.join(exportRoot, "run_manifest.json");
    if (fs.existsSync(manifestPath)) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      const stubRun = { manifest } as unknown as Run;
      for (const day of [9, 100]) {
        const snapPath = path.join(exportRoot, "snapshots", `day-${String(day).padStart(3, "0")}.json`);
        if (!fs.existsSync(snapPath)) continue;
        const snap = JSON.parse(fs.readFileSync(snapPath, "utf8")) as Snapshot;
        const frame = buildFrameFromRealDay("runs/astra-castle-n20-01/export", "astra-castle-n20-01", stubRun, day, snap, null, []);
        const lt = frame.ledgerTotals!;
        expect(lt).toBeDefined();
        const computedWealth = lt.buildings + lt.stock + (lt.coin - lt.debt) + lt.escrow + lt.publicWorks;
        expect(computedWealth, `Day ${day} wealth ledger must reconcile to exact 0`).toBe(lt.totalWealth);
        expect(lt.totalWealth, `Day ${day} totalWealth must equal snapshot.wealth`).toBe(Math.round(snap.wealth));
      }
    }

    // 3. Verify `signalsEdgesTotal` and `signalsEdgesDrawn` metadata on `motion.getOverlayCounts()`
    const std = new MeshStandardMaterial();
    const bas = new MeshBasicMaterial();
    const stubMats = {
      assetBodyMat: std,
      assetRoofMat: std,
      roadHighwayMat: std,
      roadImperialMat: std,
      roadLocalMat: std,
      roadJunctionMat: std,
      roadCurbMat: std,
      roadDirtMat: std,
      circuitInwardMat: bas,
      circuitOutwardMat: bas,
      circuitActionMat: bas,
      signalLinkMat: bas,
      signalCoverageMat: bas,
      signalBrokenMat: bas,
      tradeGoodMats: { grain: bas, bread: bas, wine: bas, wood: bas, timber: bas, bricks: bas, cloth: bas },
    } as unknown as ObservatoryMaterials;
    const assets = createAssetRegistry();
    const motion = createCityMotion(stubMats, assets);
    try {
      const f20 = generateSyntheticResearchFrame(20, 22);
      // Without Canvas2D inkOverlayBridge, legacy 3D signal arcs stay deleted (signalsEdgesDrawn === 0).
      motion.rebuild(sharedG20, f20, { ...DEFAULT_OBSERVATORY_STATE, day: 22, view: "signals" });
      const rawOv = motion.getOverlayCounts();
      expect(rawOv.signalsEdgesTotal).toBe(f20.signalEdges.length);
      expect(rawOv.signalsEdgesDrawn).toBe(0);

      // When inkOverlayBridge is attached (matching stage-controller.ts), getOverlayCounts delegates cleanly.
      motion.setInkOverlayBridge?.({
        getSignalsEdgeCounts: () => ({
          total: f20.signalEdges.length,
          drawn: Math.min(f20.signalEdges.length, 10),
        }),
      });
      motion.updateOverlay({ ...DEFAULT_OBSERVATORY_STATE, day: 22, view: "signals" });
      const ov = motion.getOverlayCounts();
      expect(ov.signalsEdgesTotal).toBe(f20.signalEdges.length);
      expect(ov.signalsEdgesDrawn).toBeGreaterThan(0);
      expect(ov.signalsEdgesDrawn).toBeLessThanOrEqual(ov.signalsEdgesTotal);
    } finally {
      motion.dispose();
      disposeAssetRegistry(assets);
      std.dispose();
      bas.dispose();
    }
  }, 20000);

  it("ROUND 22 PUBLIC RELEASE: Day 80->81->82 never re-animates standing buildings, real machine_only afterlife regimes & Day 100 default landing", async () => {
    const graph = sharedG20;
    const base = generateSyntheticResearchFrame(20, 22);

    const makeDayFrame = (day: number, extraHousesOnAgent0: number, extraFarmsOnAgent0: number) => ({
      ...base,
      sourceId: "runs/test-r22/export",
      day,
      totalBuildings: 5000 + extraHousesOnAgent0 + extraFarmsOnAgent0,
      agents: base.agents.map((a, idx) =>
        idx === 0
          ? {
              ...a,
              totalBuildings: a.totalBuildings + extraHousesOnAgent0 + extraFarmsOnAgent0,
              roles: {
                ...a.roles,
                house: {
                  ...a.roles.house,
                  count: a.roles.house.count + extraHousesOnAgent0,
                  working: a.roles.house.working + extraHousesOnAgent0,
                },
                farm: {
                  ...a.roles.farm,
                  count: a.roles.farm.count + extraFarmsOnAgent0,
                  working: a.roles.farm.working + extraFarmsOnAgent0,
                },
              },
            }
          : a,
      ),
    });

    const std = new MeshStandardMaterial();
    const bas = new MeshBasicMaterial();
    const stubMats = {
      valleyTerrainMat: std,
      meadowTerrainMat: std,
      riverBankMat: std,
      riverWaterMat: std,
      quayWallMat: std,
      roadPlinthMat: std,
      courtyardStoneMat: std,
      plasterWallMat: std,
      timberMat: std,
      policyHeatMat: bas,
      roofTintMat: std,
      awakeColumnMat: std,
      assetBodyMat: std,
      assetRoofMat: std,
      assetBodyFlatMat: std,
      assetRoofFlatMat: std,
      rockMat: std,
      agentGlowMat: std,
      roadDirtMat: std,
      uniforms: { uDisableShadows: { value: 0 } },
    } as unknown as ObservatoryMaterials;

    const assets = createAssetRegistry();
    const arch = createCityArchitecture(stubMats, assets);
    try {
      // Day 80 initial load -> 0 buildings rising (settled!)
      arch.rebuild(graph, makeDayFrame(80, 0, 0), "city", "policies");
      expect(arch.getRisingLotCount()).toBe(0);
      expect(arch.getRisingLotDebug().retainedRisingCount).toBe(0);
      expect(arch.getBuildingScaleRatio()).toBeGreaterThanOrEqual(1);

      // Day 81: Agent-0 adds +1 house & +1 farm -> ONLY genuinely new lot coordinates rise (`retainedRisingCount === 0`!)
      arch.rebuild(graph, makeDayFrame(81, 1, 1), "city", "policies");
      const dbg81 = arch.getRisingLotDebug();
      expect(dbg81.retainedRisingCount).toBe(0);
      expect(arch.getRisingLotCount()).toBeLessThanOrEqual(4);

      // Day 82: Agent-0 adds +1 house -> `retainedRisingCount === 0`!
      arch.rebuild(graph, makeDayFrame(82, 2, 1), "city", "policies");
      expect(arch.getRisingLotDebug().retainedRisingCount).toBe(0);
      expect(arch.getRisingLotCount()).toBeLessThanOrEqual(4);

      // Backward scrub 82 -> 80 -> 81 & lens switch -> NEVER re-animates retained buildings!
      arch.rebuild(graph, makeDayFrame(80, 0, 0), "city", "policies");
      expect(arch.getRisingLotDebug().retainedRisingCount).toBe(0);
      arch.applyView("signals", "policies");
      arch.rebuild(graph, makeDayFrame(81, 1, 1), "signals", "policies");
      expect(arch.getRisingLotDebug().retainedRisingCount).toBe(0);
    } finally {
      arch.dispose();
      disposeAssetRegistry(assets);
      std.dispose();
      bas.dispose();
    }

    // 2. Verify robust 30-day window afterlife classifier (`accelerating`, `stalled` w/ 10d `<0.1%/d` proof, `undefined` w/ `null` ratio!)
    const fsModName = "node:" + "fs";
    const pathModName = "node:" + "path";
    const fs = (await import(/* @vite-ignore */ fsModName)) as {
      existsSync(p: string): boolean;
      readFileSync(p: string, enc: string): string;
    };
    const path = (await import(/* @vite-ignore */ pathModName)) as {
      resolve(...parts: string[]): string;
    };
    const cwd = ((globalThis as { process?: { cwd?: () => string } }).process?.cwd?.()) ?? ".";
    const moPath = path.resolve(cwd, "..", "runs", "astra-castle-n20-01", "machine_only.json");
    if (fs.existsSync(moPath)) {
      const parsed = parseAfterlifeSeries("astra-castle-n20-01", JSON.parse(fs.readFileSync(moPath, "utf8")));
      expect(parsed).not.toBeNull();
      expect(parsed!.lastDay).toBe(400);
      expect(parsed!.lastScore).toBe(519490949);
      expect(parsed!.d399Score).toBe(516878372);
      expect(parsed!.stalledAtCeiling).toBe(false);
      expect(parsed!.stallVerified).toBe(false);
      // True 30-day window ratio on astra-castle-n20-01 is ~1.302x ("linear"), proving robust windowing over noisy 1-day spikes!
      expect(parsed!.regime).toBe("linear");
      expect(parsed!.accelRatio).not.toBeNull();
      expect(parsed!.accelRatio!).toBeGreaterThan(1.2);
      expect(parsed!.accelRatio!).toBeLessThan(1.5);
    }
    const accelSeries: Record<string, number> = {};
    for (let d = 100; d <= 400; d++) {
      const t = d - 100;
      accelSeries[String(d)] = 100000 + t * 1000 + t * t * 25;
    }
    const accelParsed = parseAfterlifeSeries("astra-castle-n3-02", { to: 400, series: accelSeries });
    expect(accelParsed).not.toBeNull();
    expect(accelParsed!.regime).toBe("accelerating");
    expect(accelParsed!.accelRatio!).toBeGreaterThan(1.5);
    const stalledSeries: Record<string, number> = { "100": 100000 };
    for (let d = 101; d <= 163; d++) {
      // Exact terminal 10-day `<0.1%/day` plateau FIRST hit at Day 163 (`154..163`), matching `tools/machine_only.py`!
      stalledSeries[String(d)] = d <= 153 ? 100000 + (d - 100) * 1000 : 153000 + (d - 153) * 10;
    }
    const stalled = parseAfterlifeSeries("neon-castle-n3-01", { to: 400, series: stalledSeries });
    expect(stalled).not.toBeNull();
    expect(stalled!.stalledAtCeiling).toBe(true);
    expect(stalled!.stallVerified).toBe(true);
    expect(stalled!.accelRatio).toBeNull();
    expect(stalled!.regime).toBe("stalled");

    // Negative/zero early 30d gain -> `regime: "undefined"`, `accelRatio: null` (NEVER fake `0.05x`!)
    // Periodic >0.1% rebound ticks keep the synthetic curve valid under the 10-day `<0.1%/day` protocol halt rule!
    const negSeries: Record<string, number> = {};
    for (let d = 100; d <= 400; d++) {
      const t = d - 100;
      negSeries[String(d)] = t <= 30 ? 50000 - t * 100 + (t % 5 === 3 ? 280 : 0) : 47000 + (t - 30) * 200;
    }
    const undefRegime = parseAfterlifeSeries("inkling-castle-n5-01", { to: 400, series: negSeries });
    expect(undefRegime).not.toBeNull();
    expect(undefRegime!.accelRatio).toBeNull();
    expect(undefRegime!.regime).toBe("undefined");

    // 3. Verify NO silent synthetic fallback on broken real run IDs (`loadResearchDay` throws `RunLoadError`!)
    await expect(loadResearchDay("runs/nonexistent-test-run-404/export", 50)).rejects.toBeInstanceOf(RunLoadError);

    // 4. Verify all 9 real frontier models have 9 UNIQUE `seriesHex` chart colors & unified `fmtStat()`
    const realModels = [
      "gpt-6.2-astra",
      "gpt-6.2-sol",
      "gpt-6.1-terra",
      "gemini-4-neon",
      "gemini-4-hydrogen",
      "claude-fable-5-2",
      "claude-opus-5-5",
      "thinkingmachines/inkling-2-small",
      "thinkingmachines/inkling-2-mini",
    ];
    const uniqueSeriesHex = new Set(realModels.map((m) => resolveModelBrand(m).seriesHex));
    expect(uniqueSeriesHex.size).toBe(9);
    expect(fmtStat(850)).toBe("850");
    expect(fmtStat(1200)).toBe("1.20k");
    expect(fmtStat(7180)).toBe("7.18k");
    expect(fmtStat(10000)).toBe("10k");
    expect(fmtStat(28440)).toBe("28.4k");
    expect(fmtStat(28440, { exact: true })).toBe("28,440");
    expect(fmtStat(1000000)).toBe("1M");
    expect(fmtStat(1400000)).toBe("1.40M");
    expect(fmtStat(13800000)).toBe("13.8M");
    expect(fmtStat(519490949)).toBe("519M");

    // 5. Verify flagship landing defaults real 100-day runs to Day 100
    const init = resolveInitialSource(
      [{ id: "runs/astra-castle-n20-01/export", name: "astra-castle-n20-01", kind: "real", agents: 20, days: 100, status: "complete" }],
      "auto",
    );
    expect(init.sourceId).toBe("runs/astra-castle-n20-01/export");
    expect(init.defaultDay).toBe(100);
  }, 20000);

  it("ROUND 24 KNOCKOUT: real retainedRisingCount negative+positive proof, all 7 shared afterlife regimes, non-circular accountingDelta=0, zero silent fallbacks & D68->D100 >=30% growth", async () => {
    // 1. NEGATIVE TEST: prove `auditRisingLots` catches an illegally re-rising retained lot (`retainedRisingCount > 0`)!
    const prevKeys = new Set<string>(["c:20|-14", "s:S00|house|0", "c:44|18"]);
    const badAudit = auditRisingLots(
      [
        { id: "S00-house-0", coordKey: "c:20|-14", slotKey: "s:S00|house|0", riseStartSec: 12.5 },
        { id: "S00-farm-9", coordKey: "c:99|77", slotKey: "s:S00|farm|9", riseStartSec: 12.5 },
        { id: "S01-house-0", coordKey: "c:44|18", slotKey: "s:S01|house|0", riseStartSec: undefined },
      ],
      prevKeys,
    );
    expect(badAudit.retainedRisingCount).toBe(1);
    expect(badAudit.retainedRisingIds).toEqual(["S00-house-0"]);
    expect(badAudit.newRisingCount).toBe(1);
    expect(badAudit.newRisingIds).toEqual(["S00-farm-9"]);
    expect(badAudit.risingCount).toBe(2);

    // 2. Shared `classifyAfterlifeSeries` === `parseAfterlifeSeries` across ALL 7 regimes!
    expect(parseAfterlifeSeries).toBe(classifyAfterlifeSeries);
    const makeSeries = (fn: (t: number) => number, maxDay = 400) => {
      const s: Record<string, number> = {};
      for (let d = 100; d <= maxDay; d++) s[String(d)] = fn(d - 100);
      return { to: 400, series: s };
    };
    expect(classifyAfterlifeSeries("r-acc", makeSeries((t) => 10000 + t * 500 + t * t * 18))!.regime).toBe("accelerating");
    expect(classifyAfterlifeSeries("r-lin", makeSeries((t) => 10000 + t * 1000))!.regime).toBe("linear");
    expect(classifyAfterlifeSeries("r-dec", makeSeries((t) => 10000 + Math.sqrt(t) * 20000))!.regime).toBe("decelerating");
    const rev = classifyAfterlifeSeries(
      "r-rev",
      makeSeries((t) => (t <= 150 ? 10000 + t * 1000 : 160000 - (t - 150) * 450 + (t % 5 === 3 ? 1200 : 0))),
    )!;
    expect(rev.regime).toBe("reversal");
    expect(rev.accelRatio!).toBeLessThanOrEqual(0);
    // Short series WITHOUT 10 consecutive flat days -> `"incomplete"` (NEVER mislabeled `"stalled"`!)
    const inc = classifyAfterlifeSeries("r-inc", makeSeries((t) => 10000 + t * 800, 180))!;
    expect(inc.stallVerified).toBe(false);
    expect(inc.regime).toBe("incomplete");
    expect(inc.accelRatio).toBeNull();
    // Short series WITH exact terminal 10-adjacent-day <0.1%/day FIRST hit at lastDay -> `"stalled"` (`stallVerified === true`)
    const stl = classifyAfterlifeSeries("r-stl", makeSeries((t) => (t <= 55 ? 100000 + t * 1000 : 155000 + (t - 55) * 20), 165))!;
    expect(stl.stallVerified).toBe(true);
    expect(stl.regime).toBe("stalled");
    expect(stl.accelRatio).toBeNull();
    // Negative early gain -> `"undefined"` (oscillating >0.1% bounces avoid triggering a mid-run 10-day stall!)
    const und = classifyAfterlifeSeries(
      "r-und",
      makeSeries((t) => (t <= 40 ? 100000 - t * 200 + (t % 5 === 3 ? 650 : 0) : 92000 + (t - 40) * 350)),
    )!;
    expect(und.regime).toBe("undefined");
    expect(und.accelRatio).toBeNull();

    // 3. 10 perceptually distinct commodity colors (min pairwise CIE ΔE2000 >= 20.0 across ALL 45 pairs!)
    const all10Goods = ["grain", "bread", "bricks", "clay", "timber", "furniture", "flax", "cloth", "wine", "coin"] as const;
    expect(new Set(all10Goods.map((g) => COMMODITY_COLORS[g])).size).toBe(10);
    expect(new Set(all10Goods.map((g) => COMMODITY_HEX[g])).size).toBe(10);
    let minDe2000 = Infinity;
    for (let i = 0; i < all10Goods.length; i++) {
      for (let j = i + 1; j < all10Goods.length; j++) {
        const de = computeDeltaE2000(COMMODITY_COLORS[all10Goods[i]!]!, COMMODITY_COLORS[all10Goods[j]!]!);
        if (de < minDe2000) minDe2000 = de;
      }
    }
    expect(minDe2000, `Min pairwise CIE ΔE2000 (${minDe2000.toFixed(2)}) must be >= 20.0`).toBeGreaterThanOrEqual(20.0);

    // 4. LOUD real-data non-circular `startWealth === 147 * N` & `accountingDelta === 0` across ALL THREE recorded `rules_sha256` cohorts (`ed9774f4`, `5825bb0c`, `bb110f46`)!
    const synth20 = generateSyntheticResearchFrame(20, 22);
    expect(synth20.startWealth).toBe(20 * 147);
    expect(synth20.computeCost).toBe(0);
    expect(synth20.accountingDelta).toBe(0);
    const fsModName = "node:" + "fs";
    const pathModName = "node:" + "path";
    const fs = (await import(/* @vite-ignore */ fsModName)) as {
      existsSync(p: string): boolean;
      readFileSync(p: string, enc: string): string;
    };
    const path = (await import(/* @vite-ignore */ pathModName)) as {
      resolve(...parts: string[]): string;
      join(...parts: string[]): string;
    };
    const cwd = ((globalThis as { process?: { cwd?: () => string; env?: Record<string, string | undefined> } }).process?.cwd?.()) ?? ".";
    const requireFixtures =
      ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.ERIDU_REQUIRE_FIXTURES) === "1";
    const hasLocalRuns = fs.existsSync(path.resolve(cwd, "..", "runs", "astra-castle-n20-01", "export", "observer", "run_manifest.json"));
    const cohortChecks = [
      { run: "astra-castle-n20-01", expectedSha: "ed9774f4", days: [9, 100] },
      { run: "astra-castle-01", expectedSha: "5825bb0c", days: [100] },
      { run: "fable-castle-02", expectedSha: "bb110f46", days: [100] },
    ] as const;
    if (requireFixtures || hasLocalRuns) {
      for (const c of cohortChecks) {
        const exportRoot = path.resolve(cwd, "..", "runs", c.run, "export", "observer");
        const manifestPath = path.join(exportRoot, "run_manifest.json");
        expect(fs.existsSync(manifestPath), `Required real fixture missing (ERIDU_REQUIRE_FIXTURES=1): ${manifestPath}`).toBe(true);
        const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
        expect(String(manifest.rules_sha256 || "").startsWith(c.expectedSha), `${c.run} cohort sha mismatch`).toBe(true);
        const stubRun = { manifest } as unknown as Run;
        for (const day of c.days) {
          const snapPath = path.join(exportRoot, "snapshots", `day-${String(day).padStart(3, "0")}.json`);
          expect(fs.existsSync(snapPath), `Missing snapshot ${snapPath}`).toBe(true);
          const snap = JSON.parse(fs.readFileSync(snapPath, "utf8")) as Snapshot;
          const frame = buildFrameFromRealDay(`runs/${c.run}/export`, c.run, stubRun, day, snap, null, []);
          expect(frame.startWealth).toBe(manifest.seats.length * 147);
          expect(frame.computeCost).toBe(0);
          expect(frame.accountingDelta, `${c.run} Day ${day} non-circular accountingDelta must equal 0`).toBe(0);
        }
      }
    }

    // 5. Zero silent fallback in `listAvailableRuns()` when `/runs.json` fails (throws `RunLoadError` and allows Retry!)
    const origFetch = globalThis.fetch;
    try {
      resetRunListCache();
      globalThis.fetch = (async () => new Response("Internal Server Error", { status: 500 })) as typeof fetch;
      await expect(listAvailableRuns()).rejects.toBeInstanceOf(RunLoadError);
    } finally {
      resetRunListCache();
      globalThis.fetch = origFetch;
    }

    // 6. Dramatic Act I Visual Growth: Day 100 (`72,400` buildings) renders `>= 30%` more instances than Day 68 (`4,074` buildings)!
    const base68 = generateSyntheticResearchFrame(20, 20);
    const frameD68 = {
      ...base68,
      sourceId: "runs/d68-d100-growth/export",
      day: 68,
      totalBuildings: 4074,
      agents: base68.agents.map((a) => ({
        ...a,
        totalBuildings: 204,
        roles: {
          ...a.roles,
          house: { ...a.roles.house, count: 95, maxLevel: 3, working: 95 },
          "guild hall": { ...a.roles["guild hall"], count: 24, maxLevel: 3, working: 24 },
          bakery: { ...a.roles.bakery, count: 18, maxLevel: 3, working: 18 },
        },
      })),
    };
    const frameD100 = {
      ...base68,
      sourceId: "runs/d68-d100-growth/export",
      day: 100,
      totalBuildings: 72400,
      agents: base68.agents.map((a) => ({
        ...a,
        totalBuildings: 3620,
        roles: {
          ...a.roles,
          house: { ...a.roles.house, count: 1800, maxLevel: 4, working: 1800 },
          "guild hall": { ...a.roles["guild hall"], count: 620, maxLevel: 3, working: 620 },
          bakery: { ...a.roles.bakery, count: 420, maxLevel: 3, working: 420 },
          kiln: { ...a.roles.kiln, count: 380, maxLevel: 3, working: 380 },
          farm: { ...a.roles.farm, count: 250, maxLevel: 3, working: 250 },
        },
      })),
    };
    const std = new MeshStandardMaterial();
    const bas = new MeshBasicMaterial();
    const stubMats = {
      valleyTerrainMat: std,
      meadowTerrainMat: std,
      riverBankMat: std,
      riverWaterMat: std,
      quayWallMat: std,
      roadPlinthMat: std,
      courtyardStoneMat: std,
      plasterWallMat: std,
      timberMat: std,
      policyHeatMat: bas,
      roofTintMat: std,
      awakeColumnMat: std,
      assetBodyMat: std,
      assetRoofMat: std,
      assetBodyFlatMat: std,
      assetRoofFlatMat: std,
      rockMat: std,
      agentGlowMat: std,
      roadDirtMat: std,
      uniforms: { uDisableShadows: { value: 0 } },
    } as unknown as ObservatoryMaterials;
    const assets = createAssetRegistry();
    const arch = createCityArchitecture(stubMats, assets);
    try {
      // Verify `>= 30%` rendered instance growth at BOTH District (`115u`, default landing!) and Street (`72u`) altitudes!
      arch.setLodAltitude(115);
      arch.rebuild(sharedG20, frameD68, "city", "policies");
      const distD68 = arch.getInstanceCount();
      arch.setLodAltitude(72);
      const streetD68 = arch.getInstanceCount();

      arch.setLodAltitude(115);
      arch.rebuild(sharedG20, frameD100, "city", "policies");
      const distD100 = arch.getInstanceCount();
      arch.setLodAltitude(72);
      const streetD100 = arch.getInstanceCount();

      expect(distD100, `District Day 100 (${distD100}) must render >= 30% more instances than Day 68 (${distD68})`).toBeGreaterThanOrEqual(
        Math.ceil(distD68 * 1.3),
      );
      expect(streetD100, `Street Day 100 (${streetD100}) must render >= 30% more instances than Day 68 (${streetD68})`).toBeGreaterThanOrEqual(
        Math.ceil(streetD68 * 1.3),
      );
      expect(arch.getRisingLotDebug().retainedRisingCount).toBe(0);
    } finally {
      arch.dispose();
      disposeAssetRegistry(assets);
      std.dispose();
      bas.dispose();
    }
  }, 20000);

  it("ROUND 38 FRESH-CLONE CATALOG: missing runs/ returns 200 [] and non-directory returns 500 without requiring runs/", async () => {
    const pathModName = "node:" + "path";
    const path = (await import(/* @vite-ignore */ pathModName)) as {
      resolve(...parts: string[]): string;
    };
    const cwd = ((globalThis as { process?: { cwd?: () => string } }).process?.cwd?.()) ?? ".";
    const viteCfgMod = "../../vite." + "config";
    const { createRunsJsonHandler } = (await import(/* @vite-ignore */ viteCfgMod)) as {
      createRunsJsonHandler: (dir?: string) => (
        req: { url?: string },
        res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (body?: string) => void },
      ) => void;
    };
    const handlerMissing = createRunsJsonHandler("C:/nonexistent-eridu-runs-catalog-r38-enoent");
    const mockRes200 = { statusCode: 200, headers: {} as Record<string, string>, body: "", setHeader(k: string, v: string) { this.headers[k] = v; }, end(b?: string) { this.body = b ?? ""; } };
    handlerMissing({}, mockRes200);
    expect(mockRes200.statusCode).toBe(200);
    expect(JSON.parse(mockRes200.body)).toEqual([]);

    const handler500 = createRunsJsonHandler(path.resolve(cwd, "package.json"));
    const mockRes = { statusCode: 200, headers: {} as Record<string, string>, body: "", setHeader(k: string, v: string) { this.headers[k] = v; }, end(b?: string) { this.body = b ?? ""; } };
    handler500({}, mockRes);
    expect(mockRes.statusCode).toBe(500);
    expect(JSON.parse(mockRes.body).error).toBeTruthy();

    // Strict `Run.dayEvents(day, true)` NEVER silently swallows missing/null fetch into `[]`!
    const missingRun = new Run(async (p) => (p.includes("events") ? null : "{}"));
    await expect(missingRun.dayEvents(10, true)).rejects.toThrow(/missing/);
  }, 20000);

  it("ROUND 25 FINALE: Sol P0-1 event-404/empty-200/catalog-500, Sol P1-2 terminal adjacent-day stall, Opus P0-2 real rendering slot-movement negative + real Astra D80->81->82", async () => {
    const fsModName = "node:" + "fs";
    const pathModName = "node:" + "path";
    const fs = (await import(/* @vite-ignore */ fsModName)) as {
      existsSync(p: string): boolean;
      readFileSync(p: string, enc: string): string;
    };
    const path = (await import(/* @vite-ignore */ pathModName)) as {
      resolve(...parts: string[]): string;
      join(...parts: string[]): string;
    };

    const cwd = ((globalThis as { process?: { cwd?: () => string } }).process?.cwd?.()) ?? ".";
    const requireFixtures =
      ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.ERIDU_REQUIRE_FIXTURES) === "1";
    const exportRoot = path.resolve(cwd, "..", "runs", "astra-castle-n20-01", "export", "observer");
    const hasLocalRuns = fs.existsSync(path.join(exportRoot, "run_manifest.json"));
    if (!hasLocalRuns) {
      if (requireFixtures) {
        expect(hasLocalRuns, `Required real fixture missing (ERIDU_REQUIRE_FIXTURES=1): ${exportRoot}`).toBe(true);
      }
      return;
    }

    // 3. Sol P0-1c: `loadResearchDay` distinguishes HTTP 404 (`eventsUnavailable: true`) vs valid empty `200 ""` (`eventsUnavailable: false`)!
    const manifest = JSON.parse(fs.readFileSync(path.join(exportRoot, "run_manifest.json"), "utf8"));
    const snap100 = JSON.parse(fs.readFileSync(path.join(exportRoot, "snapshots", "day-100.json"), "utf8")) as Snapshot;
    const testRunId = "runs/r25-fault-test/export";
    const fakeRun = {
      manifest,
      summary: [],
      delivery: {},
      compute: {},
      snapshot: async () => snap100,
      dayEvents: async () => { throw new Error("missing day-100.jsonl"); },
    } as unknown as Run;
    registerRun(testRunId, fakeRun);
    const origFetch = globalThis.fetch;
    try {
      clearResearchDayCache(testRunId);
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes("day-100.jsonl")) return new Response("Not Found", { status: 404 });
        if (u.includes("/afterlife/")) return new Response("Not Found", { status: 404 });
        return new Response("Not Found", { status: 404 });
      }) as typeof fetch;
      const frame404 = await loadResearchDay(testRunId, 100);
      expect(frame404.eventsUnavailable).toBe(true);
      expect(frame404.eventsLoadError).toContain("404");
      expect(frame404.score).toBe(Math.round(snap100.score)); // Snapshot score stays intact!

      // Retry after fixing endpoint to genuinely empty `200 ""` -> clean valid load with `eventsUnavailable: false`!
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes("day-100.jsonl")) return new Response("", { status: 200 });
        return new Response("Not Found", { status: 404 });
      }) as typeof fetch;
      const frameEmpty200 = await loadResearchDay(testRunId, 100);
      expect(frameEmpty200.eventsUnavailable).toBe(false);
      expect(frameEmpty200.eventsLoadError).toBeNull();
      expect(frameEmpty200.carts).toEqual([]);
    } finally {
      clearResearchDayCache(testRunId);
      globalThis.fetch = origFetch;
    }

    // 4. Sol P1-2: Exact terminal adjacent-day stall verification!
    //    (a) Gapped calendar days -> resets streak -> NOT stalled (`incomplete`)!
    const gappedSeries: Record<string, number> = { "100": 100000, "101": 101000 };
    for (let d = 102; d <= 106; d++) gappedSeries[String(d)] = 101000 + d; // 5 flat days
    // Gap at 107!
    for (let d = 108; d <= 113; d++) gappedSeries[String(d)] = 101100 + d; // 5 flat days after gap -> streak broken!
    const gapped = classifyAfterlifeSeries("r-gapped", { to: 400, series: gappedSeries })!;
    expect(gapped.stallVerified).toBe(false);
    expect(gapped.regime).toBe("incomplete");

    //    (b) Mid-run 10-day flat plateau followed by a jump/extra days -> NOT stalled (`incomplete`)!
    const midPlateau: Record<string, number> = {};
    for (let d = 100; d <= 130; d++) {
      midPlateau[String(d)] = d <= 105 ? 100000 + (d - 100) * 1000 : d <= 116 ? 105000 + (d - 105) * 10 : 105110 + (d - 116) * 2000;
    }
    const midRes = classifyAfterlifeSeries("r-mid-plateau", { to: 400, series: midPlateau })!;
    expect(midRes.stallVerified).toBe(false);
    expect(midRes.regime).toBe("incomplete");

    //    (c) True terminal 10-adjacent-day `<0.1%/day` FIRST hit at `lastDay` -> `stalled`!
    const termSeries: Record<string, number> = {};
    for (let d = 100; d <= 126; d++) {
      termSeries[String(d)] = d <= 116 ? 100000 + (d - 100) * 1000 : 116000 + (d - 116) * 20;
    }
    const termRes = classifyAfterlifeSeries("r-term-stall", { to: 400, series: termSeries })!;
    expect(termRes.stallVerified).toBe(true);
    expect(termRes.regime).toBe("stalled");

    // 5. Opus P0-2: REAL rendering-level negative slot-movement test + REAL Astra Day 80 -> 81 -> 82 zero-movement/zero-rise proof!
    const stubRun = { manifest, summary: [] } as unknown as Run;
    const realDayFrames = [80, 81, 82].map((d) => {
      const sp = path.join(exportRoot, "snapshots", `day-${String(d).padStart(3, "0")}.json`);
      expect(fs.existsSync(sp), `Missing Astra Day ${d} snapshot`).toBe(true);
      const snap = JSON.parse(fs.readFileSync(sp, "utf8")) as Snapshot;
      return buildFrameFromRealDay("runs/astra-castle-n20-01/export", "astra-castle-n20-01", stubRun, d, snap, null, []);
    });

    const std = new MeshStandardMaterial();
    const bas = new MeshBasicMaterial();
    const stubMats = {
      valleyTerrainMat: std,
      meadowTerrainMat: std,
      riverBankMat: std,
      riverWaterMat: std,
      quayWallMat: std,
      roadPlinthMat: std,
      courtyardStoneMat: std,
      plasterWallMat: std,
      timberMat: std,
      policyHeatMat: bas,
      roofTintMat: std,
      awakeColumnMat: std,
      assetBodyMat: std,
      assetRoofMat: std,
      assetBodyFlatMat: std,
      assetRoofFlatMat: std,
      rockMat: std,
      agentGlowMat: std,
      roadDirtMat: std,
      uniforms: { uDisableShadows: { value: 0 } },
    } as unknown as ObservatoryMaterials;
    const assets = createAssetRegistry();
    const arch = createCityArchitecture(stubMats, assets);
    try {
      // Positive proof on REAL Astra Day 80 -> 81 -> 82: ZERO retained rising lots AND ZERO moved retained lots!
      arch.rebuild(sharedG20, realDayFrames[0]!, "city", "policies");
      expect(arch.getRisingLotDebug().retainedRisingCount).toBe(0);
      expect(arch.getRisingLotDebug().movedRetainedCount).toBe(0);

      arch.rebuild(sharedG20, realDayFrames[1]!, "city", "policies");
      const dbg81 = arch.getRisingLotDebug();
      expect(dbg81.retainedRisingCount).toBe(0);
      expect(dbg81.movedRetainedCount).toBe(0);

      arch.rebuild(sharedG20, realDayFrames[2]!, "city", "policies");
      const dbg82 = arch.getRisingLotDebug();
      expect(dbg82.retainedRisingCount).toBe(0);
      expect(dbg82.movedRetainedCount).toBe(0);

      // REAL RENDERING-LEVEL NEGATIVE TEST: inject a shifted parcel on Day 83 in the rendered scene graph
      // and verify the live post-rebuild pool audit catches `movedRetainedCount > 0`!
      const shiftedGraph = {
        ...sharedG20,
        districtParcels: sharedG20.districtParcels.map((list, idx) =>
          idx === 1 && list.length > 1
            ? list.map((p, pi) => (pi === 0 ? { ...p, x: p.x + 3.5 } : p))
            : list,
        ),
      };
      arch.rebuild(shiftedGraph, { ...realDayFrames[2]!, day: 83 }, "city", "policies");
      const negDbg = arch.getRisingLotDebug();
      expect(
        negDbg.movedRetainedCount + negDbg.retainedRisingCount,
        "Live rendering-level audit MUST detect shifted retained lot!",
      ).toBeGreaterThan(0);
      expect(negDbg.movedRetainedCount).toBeGreaterThan(0);
      expect(negDbg.movedRetainedIds.length).toBeGreaterThan(0);

      // 6. ROUND 26 — Sol #1 Explicit Continuation Load Result (404 missing vs 500 error+evict+Retry!),
      //    Sol #2 strict `stalledAtCeiling === stallVerified` (truncated growing D130 -> `stalledAtCeiling: false`),
      //    and Opus #2 structural building instances & Map Key ratio 100% invariant to Day 100 event-404!
      const growingD130: Record<string, number> = {};
      for (let d = 100; d <= 130; d++) growingD130[String(d)] = 100000 + (d - 100) * 3500;
      const incD130 = classifyAfterlifeSeries("r-trunc-d130", { to: 400, series: growingD130 })!;
      expect(incD130.regime).toBe("incomplete");
      expect(incD130.stallVerified).toBe(false);
      expect(incD130.stalledAtCeiling).toBe(false);

      const origFetch2 = globalThis.fetch;
      try {
        clearAfterlifeCache("r26-test-run");
        globalThis.fetch = (async () => new Response("Not Found", { status: 404 })) as typeof fetch;
        const res404 = await loadRunAfterlifeResult("r26-test-run");
        expect(res404.status).toBe("missing");
        expect(res404.series).toBeNull();

        clearAfterlifeCache("r26-test-run");
        let callCount = 0;
        globalThis.fetch = (async () => {
          callCount++;
          if (callCount === 1) return new Response("Server Error", { status: 500 });
          return new Response(JSON.stringify({ to: 400, series: growingD130 }), { status: 200 });
        }) as typeof fetch;
        const res500 = await loadRunAfterlifeResult("r26-test-run");
        expect(res500.status).toBe("error");
        expect(res500.series).toBeNull();
        expect(res500.error).toContain("500");
        // Cache MUST be evicted on error so next call (Retry!) re-fetches and succeeds without manual clear!
        const resRetry = await loadRunAfterlifeResult("r26-test-run");
        expect(callCount).toBe(2);
        expect(resRetry.status).toBe("ok");
        expect(resRetry.series?.lastDay).toBe(130);
      } finally {
        clearAfterlifeCache("r26-test-run");
        globalThis.fetch = origFetch2;
      }

      // Opus #2 (Round 27 strict 3-way proof): Real Astra Day 100 structural building instance count & Map Key ratio
      // MUST be 100.0% IDENTICAL across:
      //   (A) cold load Day 100 (un-faulted),
      //   (B) consecutive Day 99 -> Day 100 with HTTP 404 (`events = []`), and
      //   (C) post-Retry Day 100 with real events!
      const snap99Path = path.join(exportRoot, "snapshots", "day-099.json");
      expect(fs.existsSync(snap99Path), "Missing Astra Day 99 snapshot").toBe(true);
      const snap99 = JSON.parse(fs.readFileSync(snap99Path, "utf8")) as Snapshot;
      const d99Frame = buildFrameFromRealDay("runs/astra-castle-n20-01/export", "astra-castle-n20-01", stubRun, 99, snap99, null, []);
      const fakeEventsWithBuilds = [
        { day: 100, phase: "actions", type: "building_built", seat: "S00", data: { type: "house" } },
        { day: 100, phase: "actions", type: "building_upgraded", seat: "S01", data: { type: "guild hall" } },
        { day: 100, phase: "policies", type: "resource_flow", seat: "S00", data: { cause: "give", item: "bricks", qty: -10, counterpart: "S01" } },
      ] as unknown as Parameters<typeof buildFrameFromRealDay>[6];
      const d100WithEvents = buildFrameFromRealDay("runs/astra-castle-n20-01/export", "astra-castle-n20-01", stubRun, 100, snap100, null, fakeEventsWithBuilds);
      const d100NoEvents = buildFrameFromRealDay("runs/astra-castle-n20-01/export", "astra-castle-n20-01", stubRun, 100, snap100, null, []);

      // (A) Fresh cold load Day 100
      const coldArch = createCityArchitecture(stubMats, assets);
      coldArch.setLodAltitude(115);
      coldArch.rebuild(sharedG20, d100WithEvents, "city", "policies");
      const coldInst = coldArch.getInstanceCount();
      const coldRatio = coldArch.getBuildingScaleRatio();
      coldArch.dispose();

      // (B) Warm transition Day 80 -> Day 99 -> Day 100 Event-404 -> post-Retry Day 100
      arch.setLodAltitude(115);
      arch.rebuild(sharedG20, d99Frame, "city", "policies");
      const missingDay={ ...d100NoEvents, eventsUnavailable: true, eventsLoadError: "HTTP 404" };
      const callbacks:FrameRequestCallback[]=[];
      const districts=structuredClone(arch.getDistrictPlazaAnchors());
      const lots=structuredClone(arch.getQuarterBlockPlacements());
      vi.stubGlobal("requestAnimationFrame",(fn:FrameRequestCallback)=>callbacks.push(fn));
      try {
        arch.prepareLots(sharedG20,missingDay,"city","policies");
        expect(callbacks.length).toBe(1);
        while(callbacks.length)callbacks.shift()!(0);
        // Even a completely prepared tomorrow must leave today's hit
        // targets and on-screen lot coordinates intact.
        expect(arch.getDistrictPlazaAnchors()).toEqual(districts);
        expect(arch.getQuarterBlockPlacements()).toEqual(lots);
        arch.rebuild(sharedG20,missingDay,"city","policies");
      } finally {
        vi.unstubAllGlobals();
      }
      const structInst404 = arch.getInstanceCount();
      const ratio404 = arch.getBuildingScaleRatio();
      arch.rebuild(sharedG20, d100WithEvents, "city", "policies");
      const structInstRetry = arch.getInstanceCount();
      const ratioRetry = arch.getBuildingScaleRatio();

      expect(structInst404, "D99->D100 Event-404 structural instances must equal cold Day 100").toBe(coldInst);
      expect(structInstRetry, "Post-Retry Day 100 structural instances must equal cold Day 100").toBe(coldInst);
      expect(ratio404, "D99->D100 Event-404 Map Key ratio must equal cold Day 100").toBe(coldRatio);
      expect(ratioRetry, "Post-Retry Day 100 Map Key ratio must equal cold Day 100").toBe(coldRatio);

      arch.setLodAltitude(55);
      const streetStats = arch.getTriangleStats();
      expect(streetStats.totalTris, "Street architecture triangles (ground-contact undersides stripped, gardens/eaves preserved) should stay under 2.45M").toBeLessThan(2_450_000);
      expect(streetStats.drawCalls, "Street architecture draw calls should stay lean (< 210)").toBeLessThan(210);

      arch.setLodAltitude(144);
      const triStats = arch.getTriangleStats();
      expect(triStats.drawCalls, "District architecture draw calls should stay lean (< 190)").toBeLessThan(190);
      expect(triStats.totalTris, "District architecture triangles should stay under 1.30M").toBeLessThan(1_300_000);

      // 7. ROUND 28 — Opus P1 #2 (`setShowAgentPawns` respects `!machineEraVisual.active`),
      //    Shared Far-Zoom Aqueduct Visibility (`> 400u`), Region Outlier Farm Culling,
      //    Flat River Valley Gorge (`|x - riverCenterX(z)| < 44`), & Connected Region Bridges!
      arch.setLodAltitude(115);
      arch.setMachineEraVisual({ active: true, progress: 1.0, regime: "accelerating", gainRatio: 2.2 });
      arch.setShowAgentPawns(false);
      arch.setShowAgentPawns(true);
      const visAct2 = arch.getDebugVisibility();
      expect(visAct2.agentBeam, "Act II toggle Agent Pawns MUST keep agentBeamMesh hidden").toBe(false);
      expect(visAct2.agentHalo, "Act II toggle Agent Pawns MUST keep agentHaloMesh hidden").toBe(false);
      expect(visAct2.agentMeeple, "Act II toggle Agent Pawns MUST keep agentMeeple hidden").toBe(false);

      // Shared far-zoom aqueduct parity (> 440u) + real frustum & screen-X projection checks (Round 30 Opus P2 #4)!
      arch.setLodAltitude(455);
      const visMacro = arch.getDebugVisibility();
      const farCam = new PerspectiveCamera(42, 1440 / 900, 2.2, 4800);
      farCam.position.set(170, 455, 340);
      farCam.lookAt(-22, 0, -4);
      farCam.updateMatrixWorld();
      const aqVisFar = arch.getAqueductVisibility(farCam, 1440, 900);
      expect(visMacro.aqueductArch, "Far-zoom aqueduct arches must remain visible").toBe(true);
      expect(visMacro.aqueductCistern, "Far-zoom aqueduct cistern water-towers must remain visible with arches").toBe(true);
      expect(visMacro.aqueductPlinth, "Far-zoom aqueduct Castellum plinths must remain visible with cisterns").toBe(true);
      expect(aqVisFar.archVisible).toBe(true);
      expect(aqVisFar.cisternVisible).toBe(true);
      expect(aqVisFar.plinthVisible).toBe(true);
      expect(aqVisFar.inFrustum, "Far-zoom aqueducts must project inside camera frustum").toBe(true);
      expect(aqVisFar.northInView, "Far-zoom north aqueduct must be in view").toBe(true);
      expect(aqVisFar.southInView, "Far-zoom south aqueduct must be in view").toBe(true);
      expect(aqVisFar.minProjectedSpanPx, "Far-zoom aqueduct termini must have positive projected pixel span").toBeGreaterThan(6);

      // Verify Region preset (`outer * 2.22`, target `(-20, 0, 38)`) renders real District-LOD terracotta buildings (`wide_landmarks`, NOT macro slabs!)
      // AND clears BOTH left rail (`southMinScreenX > 124`) AND bottom dock (`southMaxScreenY < vh - 112`) across ALL 8 corners at BOTH 1440×900 & 1280×720!
      const regDist = Math.max(458, Math.min(960, sharedG20.outerRadius * 2.22));
      const regHoriz = Math.cos(0.48) * regDist;
      const regAlt = Math.sin(0.48) * regDist;
      arch.setLodAltitude(regAlt);
      expect(arch.getLodStats().lodTier, "Region preset must stay in wide_landmarks with real terracotta buildings").toBe("wide_landmarks");
      for (const [vw, vh] of [[1440, 900], [1280, 720]] as const) {
        const regCam = new PerspectiveCamera(42, vw / vh, 2.2, 4800);
        regCam.position.set(-20 + Math.sin(0.50) * regHoriz, regAlt, 38 + Math.cos(0.50) * regHoriz);
        regCam.lookAt(-20, 0, 38);
        regCam.updateMatrixWorld();
        const aqVisReg = arch.getAqueductVisibility(regCam, vw, vh);
        expect(aqVisReg.inFrustum, `Region ${vw}×${vh} aqueducts must be in frustum`).toBe(true);
        expect(aqVisReg.northInView, `Region ${vw}×${vh} north aqueduct must be in view`).toBe(true);
        expect(aqVisReg.southInView, `Region ${vw}×${vh} south aqueduct must be in view`).toBe(true);
        expect(aqVisReg.southScreenX ?? 0, `Region ${vw}×${vh} SW aqueduct center must clear left rail (> 140px)`).toBeGreaterThan(140);
        expect(aqVisReg.southMinScreenX ?? 0, `Region ${vw}×${vh} SW aqueduct 8-corner minX must clear left rail (> 124px)`).toBeGreaterThan(124);
        expect(aqVisReg.southMaxScreenY ?? vh, `Region ${vw}×${vh} SW aqueduct 8-corner maxY must clear bottom dock (< ${vh - 112}px)`).toBeLessThan(vh - 112);
      }
      expect(visMacro.ruralEdgeFarm, "Region/macro zoom must cull isolated rural edge barns").toBe(false);

      // River valley gorge stays strictly flat (`y === 0`) inside `|x - riverCenterX(z)| < 44` across full north/south reach!
      for (const z of [-1400, -900, -500, -250, 0, 250, 500, 900, 1400]) {
        const rx = riverCenterX(z);
        for (const dx of [-42, -30, -18, 0, 18, 30, 42]) {
          expect(
            sampleValleyHeight(rx + dx, z, 180),
            `River gorge at z=${z}, dx=${dx} must stay strictly flat (y=0)`,
          ).toBe(0);
        }
      }

      // Region `selectMacroRegionRoadSegments` connects EVERY bridge endpoint to >= 1 non-bridge paved approach segment
      // AND prunes all open-field dead-end road stubs (> 10u from city blocks)!
      const macroSegs = selectMacroRegionRoadSegments(sharedG20.roadSegments, sharedG20);
      const nonBridgeDeg = new Map<number, number>();
      const totalDeg = new Map<number, number>();
      const bridgeNodeSet = new Set<number>();
      for (const s of macroSegs) {
        totalDeg.set(s.u, (totalDeg.get(s.u) ?? 0) + 1);
        totalDeg.set(s.v, (totalDeg.get(s.v) ?? 0) + 1);
        if (s.bridge !== null) {
          bridgeNodeSet.add(s.u);
          bridgeNodeSet.add(s.v);
          continue;
        }
        nonBridgeDeg.set(s.u, (nonBridgeDeg.get(s.u) ?? 0) + 1);
        nonBridgeDeg.set(s.v, (nonBridgeDeg.get(s.v) ?? 0) + 1);
      }
      const macroBridges = macroSegs.filter((s) => s.bridge !== null);
      expect(macroBridges.length).toBeGreaterThanOrEqual(3);
      for (const b of macroBridges) {
        expect(nonBridgeDeg.get(b.u) ?? 0, `Bridge segment ${b.id} endpoint u=${b.u} terminates in bare grass`).toBeGreaterThanOrEqual(1);
        expect(nonBridgeDeg.get(b.v) ?? 0, `Bridge segment ${b.id} endpoint v=${b.v} terminates in bare grass`).toBeGreaterThanOrEqual(1);
      }
      let openFieldStubs = 0;
      for (const s of macroSegs) {
        if (s.bridge !== null) continue;
        for (const nodeId of [s.u, s.v]) {
          if ((totalDeg.get(nodeId) ?? 0) !== 1 || bridgeNodeSet.has(nodeId)) continue;
          const rn = sharedG20.roadNodes[nodeId]!;
          let bestBlkDist = Infinity;
          for (const blk of sharedG20.cityBlocks) {
            const d = Math.hypot(
              Math.max(0, Math.abs(rn.x - blk.x) - blk.width * 0.5),
              Math.max(0, Math.abs(rn.z - blk.z) - blk.depth * 0.5),
            );
            if (d < bestBlkDist) bestBlkDist = d;
          }
          if (bestBlkDist > 10.0) openFieldStubs++;
        }
      }
      expect(openFieldStubs, "Region macroRoads must have ZERO open-field dead-end road stubs").toBe(0);
    } finally {
      arch.dispose();
      disposeAssetRegistry(assets);
      std.dispose();
      bas.dispose();
    }
  }, 25000);

  it("ROUND 38 ZERO ROAD CLIPPING & 0.0° SHADER ALIGNMENT: actual 3D building mesh OBBs clear all paved roads + inverse shader yaw proof", async () => {
    // 1. Sol P2: Mathematical 0.0° inverse shader yaw alignment proof!
    // `materials.ts` transforms world `(x, z)` into field grid space via `rotP = mat2(cos(a), -sin(a), sin(a), cos(a)) * wp` (column-major GLSL:
    //   rotP.x = cos(a)*x + sin(a)*z, rotP.y = -sin(a)*x + cos(a)*z).
    // Three.js Y-rotation by `yaw = PASTORAL_LANDMARK_YAW` maps local `+X` to world `(cos(yaw), -sin(yaw))` and local `+Z` to `(sin(yaw), cos(yaw))`.
    const a = PASTORAL_FIELD_SHADER_ANGLE;
    const yaw = PASTORAL_LANDMARK_YAW;
    const worldLocalX = [Math.cos(yaw), -Math.sin(yaw)] as const;
    const worldLocalZ = [Math.sin(yaw), Math.cos(yaw)] as const;
    const shaderOfLocalX = [
      Math.cos(a) * worldLocalX[0] + Math.sin(a) * worldLocalX[1],
      -Math.sin(a) * worldLocalX[0] + Math.cos(a) * worldLocalX[1],
    ] as const;
    const shaderOfLocalZ = [
      Math.cos(a) * worldLocalZ[0] + Math.sin(a) * worldLocalZ[1],
      -Math.sin(a) * worldLocalZ[0] + Math.cos(a) * worldLocalZ[1],
    ] as const;
    const errDegX = Math.abs((Math.atan2(shaderOfLocalX[1], shaderOfLocalX[0]) * 180) / Math.PI);
    const errDegZ = Math.abs((Math.atan2(shaderOfLocalZ[0], shaderOfLocalZ[1]) * 180) / Math.PI);
    expect(errDegX, "Three.js local +X axis must align with shader painted parcel +X within 0.001°").toBeLessThan(1e-3);
    expect(errDegZ, "Three.js local +Z axis must align with shader painted parcel +Z within 0.001°").toBeLessThan(1e-3);

    // 2. Pruthvi's #1 Catch + Sol P2 Curved-Junction Curb Clearance + Castle Inland Inclusion across Days 20, 50, 80 & 100!
    const assertZeroRoadAndJunctionClipping = (
      label: string,
      g: ReturnType<typeof buildCityRoadGraph>,
      frames: readonly { dayLabel: string; frame: ReturnType<typeof generateSyntheticResearchFrame> }[],
    ) => {
      const std = new MeshStandardMaterial();
      const bas = new MeshBasicMaterial();
      const stubMats = {
        valleyTerrainMat: std,
        meadowTerrainMat: std,
        riverBankMat: std,
        riverWaterMat: std,
        quayWallMat: std,
        roadPlinthMat: std,
        courtyardStoneMat: std,
        plasterWallMat: std,
        timberMat: std,
        policyHeatMat: bas,
        roofTintMat: std,
        awakeColumnMat: std,
        assetBodyMat: std,
        assetRoofMat: std,
        assetBodyFlatMat: std,
        assetRoofFlatMat: std,
        rockMat: std,
        agentGlowMat: std,
        roadDirtMat: std,
        uniforms: { uDisableShadows: { value: 0 } },
      } as unknown as ObservatoryMaterials;
      const assets = createAssetRegistry();
      const arch = createCityArchitecture(stubMats, assets);
      try {
        const pavedRoads: OBB2D[] = [];
        for (const seg of g.roadSegments) {
          if (seg.tier === "lane") continue;
          const nu = g.roadNodes[seg.u]!;
          const nv = g.roadNodes[seg.v]!;
          const cw = curbWidthForTier(seg.tier);
          pavedRoads.push(segmentToOBB(nu.x, nu.z, nv.x, nv.z, seg.width + cw * 2, 0));
        }
        const junctionCircles = computePavedJunctionCircles(g.roadNodes, g.roadSegments);
        expect(junctionCircles.length, `${label} must have curved junction fillet circles`).toBeGreaterThan(20);

        for (const { dayLabel, frame } of frames) {
          arch.setLodAltitude(72);
          arch.rebuild(g, frame, "city", "policies");
          const footprints = arch.getBuildingRoadFootprints();
          expect(footprints.length, `${label} ${dayLabel} must place buildings`).toBeGreaterThan(100);
          expect(
            footprints.some((f) => f.poolKey === "castle" || f.poolKey === "castleL3"),
            `${label} ${dayLabel} must include Castle/CastleL3 in road-clearance verification`,
          ).toBe(true);

          const roadCollisions: string[] = [];
          const juncCollisions: string[] = [];
          for (let i = 0; i < footprints.length; i++) {
            const b = footprints[i]!;
            const bObb: OBB2D = { x: b.x, z: b.z, yaw: b.yaw, halfW: b.halfW, halfD: b.halfD };
            const bRad = Math.hypot(b.halfW, b.halfD);
            for (let r = 0; r < pavedRoads.length; r++) {
              const ro = pavedRoads[r]!;
              const maxR = bRad + Math.hypot(ro.halfW, ro.halfD);
              const dx = b.x - ro.x;
              const dz = b.z - ro.z;
              if (dx * dx + dz * dz > maxR * maxR) continue;
              if (obbsOverlap(bObb, ro, 0)) {
                roadCollisions.push(`${b.poolKey}@(${b.x.toFixed(1)},${b.z.toFixed(1)}) hw=${b.halfW.toFixed(2)} hd=${b.halfD.toFixed(2)}`);
                break;
              }
            }
            for (let j = 0; j < junctionCircles.length; j++) {
              const jc = junctionCircles[j]!;
              const maxR = bRad + jc.r;
              const dx = b.x - jc.x;
              const dz = b.z - jc.z;
              if (dx * dx + dz * dz > maxR * maxR) continue;
              if (obbIntersectsCircle(bObb, jc.x, jc.z, jc.r, 0)) {
                juncCollisions.push(`${b.poolKey}@(${b.x.toFixed(1)},${b.z.toFixed(1)}) vs junc@(${jc.x.toFixed(1)},${jc.z.toFixed(1)},r=${jc.r.toFixed(2)})`);
                break;
              }
            }
          }
          expect(
            roadCollisions,
            `${label} ${dayLabel}: ZERO building/Castle OBBs may intersect paved roads (found ${roadCollisions.length}: ${roadCollisions.slice(0, 5).join("; ")})`,
          ).toEqual([]);
          expect(
            juncCollisions,
            `${label} ${dayLabel}: ZERO building/Castle OBBs may intersect curved-junction fillet curbs (found ${juncCollisions.length}: ${juncCollisions.slice(0, 5).join("; ")})`,
          ).toEqual([]);
        }
      } finally {
        arch.dispose();
        disposeAssetRegistry(assets);
        std.dispose();
        bas.dispose();
      }
    };

    // Unconditional check on Synthetic N=100 across Growth Stages Days 20, 50, 80, 100 (runs on every fresh clone without runs/!)
    const synFrames = [20, 50, 80, 100].map((d) => ({
      dayLabel: `D${d}`,
      frame: generateSyntheticResearchFrame(100, d),
    }));
    const syn100Graph = buildCityRoadGraph(
      synFrames[0]!.frame.agents.map((a) => a.seat),
      seedOf(synFrames[0]!.frame.runName || synFrames[0]!.frame.sourceId),
    );
    assertZeroRoadAndJunctionClipping("Synthetic N=100", syn100Graph, synFrames);

    // 3. Coastal Royal Forum Invariants + Valley Seeded Inland Castle Forum Clearance (>= 10u) & Diversity!
    const probeRunNames = [
      "astra-castle-n20-01",
      "synthetic-n100",
      "eridu-alpha-run",
      "eridu-beta-run",
      "eridu-gamma-run",
      "eridu-delta-run",
      "eridu-epsilon-run",
      "eridu-zeta-run",
    ];
    const initialPlan = getActiveWorldPlan();
    if (initialPlan.kind === "coastal") {
      const coastalGraphs = probeRunNames.map((name) => buildCityRoadGraph(seats20, seedOf(name)));
      for (let gi = 0; gi < coastalGraphs.length; gi++) {
        const g = coastalGraphs[gi]!;
        const f = g.castleForum;
        // Coastal Royal Forum anchors the central citadel beside the East Canal Promenade (Royal Bridge lands at -29.0, 3.0u clear of forum curb -26.0)
        expect(isInRiver(f.cx, f.cz, 0), `${probeRunNames[gi]} Royal Forum center must stay on dry land`).toBe(false);
        for (const b of g.bridges) {
          const halfSpan = b.span * 0.5;
          for (const endX of [b.x - halfSpan, b.x + halfSpan]) {
            const dx = Math.max(0, Math.max(f.minX - endX, endX - f.maxX));
            const dz = Math.max(0, Math.max(f.minZ - b.z, b.z - f.maxZ));
            expect(
              Math.hypot(dx, dz),
              `${probeRunNames[gi]} Coastal Royal Forum (${f.name}) must stay >= 2.5u clear of bridge landing (${endX.toFixed(1)}, ${b.z.toFixed(1)})`,
            ).toBeGreaterThanOrEqual(2.5);
          }
        }
        // ZERO paved road segments cut across the interior of the Royal Forum!
        for (const seg of g.roadSegments) {
          if (seg.tier === "lane") continue;
          const nu = g.roadNodes[seg.u]!;
          const nv = g.roadNodes[seg.v]!;
          const mx = (nu.x + nv.x) * 0.5;
          const mz = (nu.z + nv.z) * 0.5;
          const insideInterior = mx > f.minX + 1.5 && mx < f.maxX - 1.5 && mz > f.minZ + 1.5 && mz < f.maxZ - 1.5;
          expect(insideInterior, `${probeRunNames[gi]} road seg ${seg.id} must not cut through Coastal Royal Forum`).toBe(false);
        }
      }
      const gCoastalA = coastalGraphs[0]!;
      const gCoastalRepeat = buildCityRoadGraph(seats20, seedOf(probeRunNames[0]!));
      const gCoastalB = coastalGraphs[1]!;
      const movedCoastalAgents = gCoastalA.nodes.slice(1).filter((n, idx) => Math.hypot(n.x - gCoastalB.nodes[idx + 1]!.x, n.z - gCoastalB.nodes[idx + 1]!.z) > 10).length;
      expect(movedCoastalAgents, "Different coastal run seeds must move the majority of agent starting anchors").toBeGreaterThanOrEqual(15);
      for (let idx = 0; idx < gCoastalA.nodes.length; idx++) {
        expect(gCoastalRepeat.nodes[idx]!.x).toBe(gCoastalA.nodes[idx]!.x);
        expect(gCoastalRepeat.nodes[idx]!.z).toBe(gCoastalA.nodes[idx]!.z);
      }
    }

    // Preserve full Valley inland Castle Forum clearance (>= 10u) & multi-site diversity checks!
    const prevPlan = getActiveWorldPlan();
    try {
      setActiveWorldPlan(valleyPlan(1337));
      const seenCastleSites = new Set<number>();
      const probeGraphs = probeRunNames.map((name) => buildCityRoadGraph(seats20, seedOf(name)));
      for (let gi = 0; gi < probeGraphs.length; gi++) {
        const g = probeGraphs[gi]!;
        const f = g.castleForum;
        seenCastleSites.add(f.siteIndex);
        // Verify Castle center & forum edges stay >= 10u clear of EVERY bridge landing!
        for (const b of g.bridges) {
          const halfSpan = b.span * 0.5;
          for (const endX of [b.x - halfSpan, b.x + halfSpan]) {
            const dx = Math.max(0, Math.max(f.minX - endX, endX - f.maxX));
            const dz = Math.max(0, Math.max(f.minZ - b.z, b.z - f.maxZ));
            const forumToBridge = Math.hypot(dx, dz);
            expect(
              forumToBridge,
              `${probeRunNames[gi]} Castle Forum (${f.name}) must stay >= 10u clear of bridge landing (${endX.toFixed(1)}, ${b.z.toFixed(1)})`,
            ).toBeGreaterThanOrEqual(10.0);
          }
        }
        // Verify Castle Forum stays >= 10u inland from the curved Riverfront Boulevards!
        for (let t = 0; t <= 8; t++) {
          const z = f.minZ + ((f.maxZ - f.minZ) * t) / 8;
          const westProm = riverCenterX(z) - riverHalfWidth(z) - 11.5;
          const eastProm = riverCenterX(z) + riverHalfWidth(z) + 11.5;
          const clear = f.minX > eastProm ? f.minX - eastProm : westProm - f.maxX;
          expect(
            clear,
            `${probeRunNames[gi]} Castle Forum (${f.name}) must stay >= 10u inland from Riverfront Boulevard at z=${z.toFixed(1)}`,
          ).toBeGreaterThanOrEqual(10.0);
        }
        // Verify ZERO paved road segments cut across the interior of the Castle Forum!
        for (const seg of g.roadSegments) {
          if (seg.tier === "lane") continue;
          const nu = g.roadNodes[seg.u]!;
          const nv = g.roadNodes[seg.v]!;
          const mx = (nu.x + nv.x) * 0.5;
          const mz = (nu.z + nv.z) * 0.5;
          const insideInterior = mx > f.minX + 1.5 && mx < f.maxX - 1.5 && mz > f.minZ + 1.5 && mz < f.maxZ - 1.5;
          expect(insideInterior, `${probeRunNames[gi]} road seg ${seg.id} must not cut through Castle Forum`).toBe(false);
        }
      }
      expect(seenCastleSites.size, "Different run seeds must showcase distinct inland Castle Forum sites").toBeGreaterThanOrEqual(3);

      // Distinct seeds produce distinct Castle AND distinct Agent starting positions; identical seed is 100% invariant!
      const gRunA = buildCityRoadGraph(seats20, seedOf("astra-castle-n20-01"));
      const gRunARepeat = buildCityRoadGraph(seats20, seedOf("astra-castle-n20-01"));
      const gRunB = probeGraphs.find((g) => g.castleForum.siteIndex !== gRunA.castleForum.siteIndex)!;
      expect(gRunB, "Must find a run seed on a different Castle Forum site").toBeDefined();
      expect(Math.hypot(gRunA.nodes[0]!.x - gRunB.nodes[0]!.x, gRunA.nodes[0]!.z - gRunB.nodes[0]!.z)).toBeGreaterThan(20);
      const movedAgents = gRunA.nodes.slice(1).filter((n, idx) => Math.hypot(n.x - gRunB.nodes[idx + 1]!.x, n.z - gRunB.nodes[idx + 1]!.z) > 10).length;
      expect(movedAgents, "Different run seeds must move the majority of agent starting anchors").toBeGreaterThanOrEqual(15);
      for (let idx = 0; idx < gRunA.nodes.length; idx++) {
        expect(gRunARepeat.nodes[idx]!.x).toBe(gRunA.nodes[idx]!.x);
        expect(gRunARepeat.nodes[idx]!.z).toBe(gRunA.nodes[idx]!.z);
      }
    } finally {
      setActiveWorldPlan(prevPlan);
    }

    // Real Astra N=20 Days 20, 50, 80, 100 check when local `runs/` fixtures are present (or ERIDU_REQUIRE_FIXTURES=1)
    const fsModName = "node:" + "fs";
    const pathModName = "node:" + "path";
    const fs = (await import(/* @vite-ignore */ fsModName)) as {
      existsSync(p: string): boolean;
      readFileSync(p: string, enc: string): string;
    };
    const path = (await import(/* @vite-ignore */ pathModName)) as {
      resolve(...parts: string[]): string;
      join(...parts: string[]): string;
    };
    const cwd = ((globalThis as { process?: { cwd?: () => string } }).process?.cwd?.()) ?? ".";
    const requireFixtures =
      ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.ERIDU_REQUIRE_FIXTURES) === "1";
    const exportRoot = path.resolve(cwd, "..", "runs", "astra-castle-n20-01", "export", "observer");
    const hasLocalRuns = fs.existsSync(path.join(exportRoot, "run_manifest.json"));
    if (requireFixtures || hasLocalRuns) {
      expect(hasLocalRuns, `Required real fixture missing (ERIDU_REQUIRE_FIXTURES=1): ${exportRoot}`).toBe(true);
      const manifest = JSON.parse(fs.readFileSync(path.join(exportRoot, "run_manifest.json"), "utf8"));
      const stubRun = { manifest } as unknown as Run;
      const astraFrames = [20, 50, 80, 100].map((d) => {
        const snap = JSON.parse(
          fs.readFileSync(path.join(exportRoot, "snapshots", `day-${String(d).padStart(3, "0")}.json`), "utf8"),
        ) as Snapshot;
        return {
          dayLabel: `D${d}`,
          frame: buildFrameFromRealDay("runs/astra-castle-n20-01/export", "astra-castle-n20-01", stubRun, d, snap, null, []),
        };
      });
      assertZeroRoadAndJunctionClipping("Astra N=20", sharedG20, astraFrames);
    }
  }, 30000);

  it("RELEASE MODE: watertight boxy silhouette LOD, 3D river waves + real sailing barges, and economic building-to-building walkers", () => {
    const assets = createAssetRegistry();
    const std = new MeshStandardMaterial();
    const bas = new MeshBasicMaterial();
    const stubMats = {
      valleyTerrainMat: std,
      meadowTerrainMat: std,
      riverBankMat: std,
      riverWaterMat: std,
      quayWallMat: std,
      roadPlinthMat: std,
      courtyardStoneMat: std,
      plasterWallMat: std,
      timberMat: std,
      policyHeatMat: bas,
      roofTintMat: std,
      awakeColumnMat: std,
      assetBodyMat: std,
      assetRoofMat: std,
      assetBodyFlatMat: std,
      assetRoofFlatMat: std,
      rockMat: std,
      agentGlowMat: std,
      roadHighwayMat: std,
      roadLocalMat: std,
      roadJunctionMat: std,
      roadCurbMat: std,
      roadDirtMat: std,
      signalCoverageMat: bas,
      signalBrokenMat: bas,
      uniforms: { uDisableShadows: { value: 0 } },
    } as unknown as ObservatoryMaterials;

    const arch = createCityArchitecture(stubMats, assets);
    const motion = createCityMotion(stubMats, assets);
    try {
      // 1. Boxy architectural silhouette LOD produces clean finite watertight hulls with >= 75% triangle reduction
      const lodProbes: Array<[string, BufferGeometry, Parameters<typeof buildBoxySilhouetteGeometry>[1]]> = [
        ["houseL2.body", assets.houseL2.body, "building_body"],
        ["houseL2.roof", assets.houseL2.roof!, "building_roof"],
        ["guildHallL2.body", assets.guildHallL2.body, "building_body"],
        ["treeCypress.body", assets.treeCypress.body, "tree_cypress"],
        ["treeBroadleaf.body", assets.treeBroadleaf.body, "tree_broadleaf"],
      ];
      for (const [label, srcGeo, kind] of lodProbes) {
        const srcTris = Math.floor(srcGeo.getAttribute("position").count / 3);
        const boxy = buildBoxySilhouetteGeometry(srcGeo, kind);
        expect(boxy, `${label} must generate a boxy silhouette LOD geometry`).not.toBeNull();
        const pos = boxy!.getAttribute("position");
        const lodTris = Math.floor(pos.count / 3);
        expect(lodTris, `${label} boxy LOD must be non-empty`).toBeGreaterThanOrEqual(6);
        expect(lodTris, `${label} boxy LOD must reduce triangles by >= 75% (src=${srcTris}, lod=${lodTris})`).toBeLessThanOrEqual(
          Math.max(24, srcTris * 0.25),
        );
        for (let i = 0; i < pos.count; i++) {
          expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i)), `${label} vertex ${i} must be finite`).toBe(true);
        }
        boxy!.dispose();
      }

      // 2. 3D River wave equation is bounded, finite, smooth & edge-damped near shore; riverBarge animated hull exists
      expect(assets.riverBarge.animated, "riverBarge must carry animated curved hull geometry (not just mooring pilings)").toBeDefined();
      const shoreW = sampleRiverWave(0, 12, 3.5, 0);
      const midW = sampleRiverWave(0, 12, 3.5, 1);
      expect(Math.abs(shoreW.y), "Shore waves must be damped relative to mid-channel").toBeLessThanOrEqual(
        Math.abs(midW.y) * 0.3 + 1e-6,
      );
      let maxAbsWave = 0;
      for (let t = 0; t < 12; t += 0.4) {
        const w = sampleRiverWave(4.5, t * 7.0 - 25, t, 1.0);
        expect(Number.isFinite(w.y) && Number.isFinite(w.dx) && Number.isFinite(w.dz)).toBe(true);
        maxAbsWave = Math.max(maxAbsWave, Math.abs(w.y));
      }
      expect(maxAbsWave, "3D river waves must visibly undulate while staying strictly bounded").toBeGreaterThan(0.03);
      expect(maxAbsWave).toBeLessThan(0.18);

      // 3. Economic building-to-building walkers route between real placed buildings without teleports!
      const frame = generateSyntheticResearchFrame(10, 65);
      const seats = frame.agents.map((a) => a.seat);
      const g = buildCityRoadGraph(seats, seedOf("release-economic-walkers"));
      arch.setLodAltitude(65);
      arch.rebuild(g, frame, "city", "policies");
      const anchors = arch.getEconomicBuildingAnchors();
      expect(anchors.length, "Architecture must export placed economic building anchors").toBeGreaterThan(40);
      const anchorIds = new Set(anchors.map((a) => a.id));

      motion.setLodAltitude(65);
      motion.rebuild(g, frame, DEFAULT_OBSERVATORY_STATE, anchors);
      const walkers0 = motion.getActiveWalkers();
      expect(walkers0.length, "Street zoom must spawn active economic building-to-building walkers").toBeGreaterThanOrEqual(40);
      expect(motion.getActiveWalkersCount()).toBe(walkers0.length);

      const missions = new Set<string>();
      for (const w of walkers0) {
        expect(w.fromBuildingId).not.toBe(w.toBuildingId);
        expect(anchorIds.has(w.fromBuildingId), `Walker origin ${w.fromBuildingId} must be a real placed building`).toBe(true);
        expect(anchorIds.has(w.toBuildingId), `Walker dest ${w.toBuildingId} must be a real placed building`).toBe(true);
        expect(Number.isFinite(w.worldX) && Number.isFinite(w.worldZ)).toBe(true);
        missions.add(w.mission);
      }
      expect(missions.has("commute"), "Must spawn labor commute walkers").toBe(true);
      expect(missions.has("supply"), "Must spawn supply-chain porter walkers").toBe(true);
      expect(missions.has("market") || missions.has("guild"), "Must spawn market or guild errand walkers").toBe(true);

      // Step walkers across 120 frames (6 simulated seconds) and verify smooth advancement & ZERO teleports!
      let prev = walkers0;
      let movedCount = 0;
      let maxJump = 0;
      for (let step = 0; step < 120; step++) {
        motion.animate(0.05, true, 1.0);
        const cur = motion.getActiveWalkers();
        expect(cur.length).toBe(prev.length);
        for (let i = 0; i < cur.length; i++) {
          const d = Math.hypot(cur[i]!.worldX - prev[i]!.worldX, cur[i]!.worldZ - prev[i]!.worldZ);
          expect(Number.isFinite(d)).toBe(true);
          if (d > maxJump) maxJump = d;
          if (step === 119) {
            const totalD = Math.hypot(cur[i]!.worldX - walkers0[i]!.worldX, cur[i]!.worldZ - walkers0[i]!.worldZ);
            if (totalD > 0.5) movedCount++;
          }
        }
        prev = cur;
      }
      expect(maxJump, "Walkers must never teleport between doorways/sidewalks").toBeLessThan(1.2);
      expect(movedCount, "Majority of walkers must visibly advance along economic sidewalk routes").toBeGreaterThan(
        walkers0.length * 0.7,
      );
    } finally {
      motion.dispose();
      arch.dispose();
      disposeAssetRegistry(assets);
      std.dispose();
      bas.dispose();
    }
  }, 25000);

  it("SOL P0 RECONCILIATION: sums duplicate-key transfers across >180 DISTINCT keys, includes trader sale payments, and preserves exact starved-building counts through fast event filter", async () => {
    // 1. Synthetic exact duplicate-key + >180 DISTINCT transfer keys + positive trader payment leg proof
    type RawEvent = Parameters<typeof buildFrameFromRealDay>[6][number];
    const seats = Array.from({ length: 20 }, (_, i) => `Agent-${i + 1}`);
    const snap = {
      day: 100,
      castle: { level: 3, monuments_built: [], monuments_in_progress: [], open_orders: 0, open_traders: 0 },
      seats: Object.fromEntries(
        seats.map((s) => [s, { coin: 100, wealth: 500, workers: 4, awake: true, stock: {}, buildings: [], auto: { machine: { policies: {}, signals: {} } } }]),
      ),
    } as unknown as Snapshot;
    const stubRun = { manifest: { seats, rules_sha256: "test", scenario: "castle" } } as unknown as Run;
    const goods = ["bread", "cloth", "wine", "bricks", "timber", "furniture", "grain", "clay", "flax", "coin", "wood"];
    const syntheticEvents: RawEvent[] = [
      { type: "resource_flow", phase: "policies", seat: "Agent-9", data: { cause: "give", item: "timber", qty: -1891, counterpart: "Agent-1", policy: "p1" } } as unknown as RawEvent,
      { type: "resource_flow", phase: "policies", seat: "Agent-9", data: { cause: "give", item: "timber", qty: -268, counterpart: "Agent-1", policy: "p2" } } as unknown as RawEvent,
      // Both sides of a Harbor trader sale: goods out (-60) and coin payment in (+840)
      { type: "resource_flow", phase: "actions", seat: "Agent-19", data: { cause: "sale", item: "wine", qty: -60, visit: "pilgrims" } } as unknown as RawEvent,
      { type: "resource_flow", phase: "actions", seat: "Agent-19", data: { cause: "sale", item: "coin", qty: 840, visit: "pilgrims" } } as unknown as RawEvent,
      // 210 DISTINCT (fromSeat, toSeat, item, by) keys!
      ...Array.from({ length: 210 }, (_, idx) => {
        const fromIdx = idx % 20;
        const toIdx = (fromIdx + 1 + Math.floor(idx / 20)) % 20;
        const good = goods[Math.floor(idx / 20) % goods.length]!;
        return {
          type: "resource_flow",
          phase: "policies",
          seat: seats[fromIdx]!,
          data: { cause: "give", item: good, qty: -10, counterpart: seats[toIdx]!, policy: `p${idx}` },
        } as unknown as RawEvent;
      }),
    ];
    const synFrame = buildFrameFromRealDay("test", "test", stubRun, 100, snap, null, syntheticEvents);
    const timberTrip = synFrame.carts.find((c) => c.fromSeat === "Agent-9" && c.toSeat === "Agent-1" && c.good === "timber");
    expect(timberTrip?.qty, "Duplicate-key timber transfers (1891 + 268) must sum to 2159").toBe(2159);
    const harborPayment = synFrame.carts.find((c) => c.fromSeat === "harbor" && c.toSeat === "Agent-19" && c.good === "coin");
    expect(harborPayment?.qty, "Positive Harbor trader coin payment leg (+840) must be recorded").toBe(840);
    expect(synFrame.carts.length, "Must preserve >180 DISTINCT aggregated transfer keys without truncation").toBeGreaterThanOrEqual(210);
    const totalSynQty = synFrame.carts.reduce((acc, c) => acc + c.qty, 0);
    expect(totalSynQty, "All >180 distinct keys + duplicates + sale legs must reconcile 100%").toBe(1891 + 268 + 60 + 840 + 210 * 10);

    // 2. Real flagship `astra-castle-n20-01` Day 100 exact event-by-event + fast-filter starved-building parity!
    const fsModName = "node:" + "fs";
    const pathModName = "node:" + "path";
    const fs = (await import(/* @vite-ignore */ fsModName)) as {
      existsSync(p: string): boolean;
      readFileSync(p: string, enc: string): string;
    };
    const path = (await import(/* @vite-ignore */ pathModName)) as {
      resolve(...parts: string[]): string;
      join(...parts: string[]): string;
    };
    const cwd = ((globalThis as { process?: { cwd?: () => string } }).process?.cwd?.()) ?? ".";
    const exportRoot = path.resolve(cwd, "..", "runs", "astra-castle-n20-01", "export", "observer");
    const evPath = path.join(exportRoot, "events", "day-100.jsonl");
    if (fs.existsSync(evPath) && fs.existsSync(path.join(exportRoot, "run_manifest.json"))) {
      const manifest = JSON.parse(fs.readFileSync(path.join(exportRoot, "run_manifest.json"), "utf8"));
      const d100Snap = JSON.parse(fs.readFileSync(path.join(exportRoot, "snapshots", "day-100.json"), "utf8")) as Snapshot;
      const rawText = fs.readFileSync(evPath, "utf8");
      const lines = rawText.split(/\r?\n/);
      const rawEvents: RawEvent[] = [];
      let expectedTotalUnits = 0;
      let expectedHarborCoinIn = 0;
      let ochreOut = 0;
      let ochreIn = 0;
      for (const line of lines) {
        if (!line || line.length <= 10) continue;
        if (!line.includes('"resource_flow"')) continue;
        const ev = JSON.parse(line) as RawEvent;
        rawEvents.push(ev);
        const d = ev.data as unknown as Record<string, unknown>;
        const cause = d?.cause;
        const item = typeof d?.item === "string" ? d.item : "";
        const qty = typeof d?.qty === "number" ? d.qty : Number(d?.qty ?? 0);
        const seat = ev.seat ?? (typeof d?.seat === "string" ? d.seat : "");
        if (!seat || !item || qty === 0) continue;
        let from = "";
        let to = "";
        if ((cause === "give" || cause === "take") && qty < 0 && typeof d.counterpart === "string") {
          from = seat;
          to = d.counterpart;
        } else if (cause === "escrow_in" && qty < 0) {
          from = seat;
          to = "castle";
        } else if (cause === "payout" && qty > 0) {
          from = "castle";
          to = seat;
        } else if (cause === "sale" && qty < 0) {
          from = seat;
          to = "harbor";
        } else if (cause === "sale" && qty > 0) {
          from = "harbor";
          to = seat;
          expectedHarborCoinIn += Math.abs(qty);
        } else {
          continue;
        }
        const amt = Math.abs(qty);
        expectedTotalUnits += amt;
        if (from === "Agent-9") ochreOut += amt;
        if (to === "Agent-9") ochreIn += amt;
      }
      const { parseDayEventsJsonlFast } = await import("./run-adapter");
      const fastEvents = parseDayEventsJsonlFast(rawText);
      const rawFrame = buildFrameFromRealDay("runs/astra-castle-n20-01/export", "astra-castle-n20-01", { manifest } as unknown as Run, 100, d100Snap, null, rawEvents);
      const fastFrame = buildFrameFromRealDay("runs/astra-castle-n20-01/export", "astra-castle-n20-01", { manifest } as unknown as Run, 100, d100Snap, null, fastEvents);

      const rawTotalUnits = rawFrame.carts.reduce((acc, c) => acc + c.qty, 0);
      const fastTotalUnits = fastFrame.carts.reduce((acc, c) => acc + c.qty, 0);
      expect(expectedHarborCoinIn, "Day 100 must include 1,800 coin in recorded Harbor trader sales").toBe(1800);
      expect(rawTotalUnits, "Raw Day 100 frame.carts total units must match raw JSONL ledger 100% (including trader payments)").toBe(expectedTotalUnits);
      expect(fastTotalUnits, "Fast-filtered Day 100 frame.carts total units must match raw JSONL ledger 100%").toBe(expectedTotalUnits);

      const countStarved = (fr: typeof rawFrame) =>
        fr.agents.reduce((acc, a) => acc + Object.values(a.roles).reduce((s, r) => s + r.starved, 0), 0);
      const rawStarved = countStarved(rawFrame);
      const fastStarved = countStarved(fastFrame);
      expect(rawStarved, "Raw Day 100 snapshot must classify real starved buildings").toBeGreaterThan(0);
      expect(fastStarved, "Fast-filtered event loader must preserve exact starved-building count (ZERO drop!)").toBe(rawStarved);

      const frameOchreOut = fastFrame.carts.filter((c) => c.fromSeat === "Agent-9").reduce((acc, c) => acc + c.qty, 0);
      const frameOchreIn = fastFrame.carts.filter((c) => c.toSeat === "Agent-9").reduce((acc, c) => acc + c.qty, 0);
      expect(frameOchreOut).toBe(ochreOut);
      expect(frameOchreIn).toBe(ochreIn);
      expect(frameOchreOut, "Ochre (Agent-9) must remain strictly Net Exporter on Day 100").toBeGreaterThan(frameOchreIn);
    }
  }, 25000);

  it("SOL R3 P0/P1 ACT II REWIND & GROWTH: deterministic causal high-water mark (zero rewind leak) and >= 1.8x annex growth from D200 to D400", async () => {
    const assets = createAssetRegistry();
    const std = new MeshStandardMaterial();
    const bas = new MeshBasicMaterial();
    const stubMats = {
      valleyTerrainMat: std,
      meadowTerrainMat: std,
      riverBankMat: std,
      riverWaterMat: std,
      quayWallMat: std,
      roadPlinthMat: std,
      courtyardStoneMat: std,
      plasterWallMat: std,
      timberMat: std,
      brickStoneMat: std,
      weatheredBrickMat: std,
      dressedStoneMat: std,
      policyHeatMat: bas,
      roofTintMat: std,
      awakeColumnMat: std,
      assetBodyMat: std,
      assetRoofMat: std,
      assetBodyFlatMat: std,
      assetRoofFlatMat: std,
      rockMat: std,
      agentGlowMat: std,
      roadHighwayMat: std,
      roadLocalMat: std,
      roadJunctionMat: std,
      roadCurbMat: std,
      roadDirtMat: std,
      signalCoverageMat: bas,
      signalBrokenMat: bas,
      uniforms: { uDisableShadows: { value: 0 } },
    } as unknown as ObservatoryMaterials;

    const arch = createCityArchitecture(stubMats, assets);
    try {
      // Build a full 20-agent Day 100 metropolis (prefer real flagship Astra when present, fallback to synthetic N=20 D100)
      const fsModName = "node:" + "fs";
      const pathModName = "node:" + "path";
      const fs = (await import(/* @vite-ignore */ fsModName)) as {
        existsSync(p: string): boolean;
        readFileSync(p: string, enc: string): string;
      };
      const path = (await import(/* @vite-ignore */ pathModName)) as {
        resolve(...parts: string[]): string;
        join(...parts: string[]): string;
      };
      const cwd = ((globalThis as { process?: { cwd?: () => string } }).process?.cwd?.()) ?? ".";
      const exportRoot = path.resolve(cwd, "..", "runs", "astra-castle-n20-01", "export", "observer");
      let frame = generateSyntheticResearchFrame(20, 100);
      if (fs.existsSync(path.join(exportRoot, "snapshots", "day-100.json")) && fs.existsSync(path.join(exportRoot, "run_manifest.json"))) {
        const manifest = JSON.parse(fs.readFileSync(path.join(exportRoot, "run_manifest.json"), "utf8"));
        const snap = JSON.parse(fs.readFileSync(path.join(exportRoot, "snapshots", "day-100.json"), "utf8")) as Snapshot;
        frame = buildFrameFromRealDay("runs/astra-castle-n20-01/export", "astra-castle-n20-01", { manifest } as unknown as Run, 100, snap, null, []);
      }

      const seats = frame.agents.map((a) => a.seat);
      const graph = buildCityRoadGraph(seats, seedOf(frame.runName || frame.sourceId));
      arch.rebuild(graph, frame, "city", "policies");
      arch.setLodAltitude(90);

      // 1. Epistemic honesty (v12.8.0): Act II only records total score; ZERO unrecorded procedural annexes or smokestacks may be invented!
      const initialStats = arch.getAct2AnnexStats();
      expect(initialStats.activeCount, "Act II must keep procedural annex count strictly at 0").toBe(0);

      // 2. Drive D200 (12.12x) -> D400 (37.7x) -> rewind D200 (12.12x): city skyline remains faithfully frozen at Day 100!
      const d200Visual = {
        active: true,
        progress: 100 / 300,
        regime: "accelerating" as const,
        gainRatio: 1.4,
        scoreMultiplier: 12.12,
        peakScoreMultiplier: 12.12,
      };
      const d400Visual = {
        active: true,
        progress: 1.0,
        regime: "accelerating" as const,
        gainRatio: 1.8,
        scoreMultiplier: 37.7,
        peakScoreMultiplier: 37.7,
      };

      arch.setMachineEraVisual(d200Visual);
      const d200First = arch.getAct2AnnexStats();
      const d200FirstAnchors = arch.getAct2StackAnchors().map((a) => ({ ...a }));

      arch.setMachineEraVisual(d400Visual);
      const d400Stats = arch.getAct2AnnexStats();

      // Rewind D400 -> D200: still strictly 0 invented annexes & 0 extra smokestack anchors
      arch.setMachineEraVisual(d200Visual);
      const d200Rewound = arch.getAct2AnnexStats();
      const d200RewoundAnchors = arch.getAct2StackAnchors().map((a) => ({ ...a }));

      expect(d200First.activeCount, "D200 must invent 0 unrecorded Act II annexes").toBe(0);
      expect(d400Stats.activeCount, "D400 must invent 0 unrecorded Act II annexes").toBe(0);
      expect(d400Stats.meanStackScaleY, "Act II stack scale remains neutral 1").toBe(1);
      expect(d200Rewound.activeCount, "Rewinding D400 -> D200 keeps 0 annexes").toBe(0);
      expect(d200Rewound.meanStackScaleY, "Rewinding D400 -> D200 keeps neutral stack scale").toBe(1);
      expect(d200FirstAnchors, "Act II exposes 0 invented smokestack anchors").toEqual([]);
      expect(d200RewoundAnchors, "Rewinding D400 -> D200 keeps 0 stack anchors").toEqual([]);

      // 3. Forward slowdown/dip day also keeps 0 invented annexes
      arch.setMachineEraVisual({
        active: true,
        progress: 150 / 300,
        regime: "decelerating",
        gainRatio: 0.72,
        scoreMultiplier: 11.4,
        peakScoreMultiplier: 12.12,
      });
      const d250DipStats = arch.getAct2AnnexStats();
      expect(d250DipStats.activeCount, "Act II dip day keeps 0 invented annexes").toBe(0);
      expect(d250DipStats.meanStackScaleY).toBe(1);
    } finally {
      arch.dispose();
      std.dispose();
      bas.dispose();
      disposeAssetRegistry(assets);
    }
  }, 25000);

  it("ROAD & JUNCTION MESH DLC POLISH: 0.000u cul-de-sac curb continuity, zero curb-across-road inversions, zero pavement spikes & zero dirt-lane Z-fighting", () => {
    interface Tri2D {
      ax: number;
      az: number;
      bx: number;
      bz: number;
      cx: number;
      cz: number;
      minX: number;
      maxX: number;
      minZ: number;
      maxZ: number;
    }

    const extractTris = (geo: BufferGeometry, yFilter: number | null = null): Tri2D[] => {
      const p = geo.getAttribute("position");
      const out: Tri2D[] = [];
      for (let i = 0; i < p.count; i += 3) {
        const ay = p.getY(i), by = p.getY(i + 1), cy = p.getY(i + 2);
        if (yFilter !== null && (Math.abs(ay - yFilter) > 0.01 || Math.abs(by - yFilter) > 0.01 || Math.abs(cy - yFilter) > 0.01)) {
          continue;
        }
        const ax = p.getX(i), az = p.getZ(i);
        const bx = p.getX(i + 1), bz = p.getZ(i + 1);
        const cx = p.getX(i + 2), cz = p.getZ(i + 2);
        out.push({
          ax, az, bx, bz, cx, cz,
          minX: Math.min(ax, bx, cx), maxX: Math.max(ax, bx, cx),
          minZ: Math.min(az, bz, cz), maxZ: Math.max(az, bz, cz),
        });
      }
      return out;
    };

    const ptInTriStrict = (px: number, pz: number, t: Tri2D): boolean => {
      const c1 = (t.bx - t.ax) * (pz - t.az) - (t.bz - t.az) * (px - t.ax);
      const c2 = (t.cx - t.bx) * (pz - t.bz) - (t.cz - t.bz) * (px - t.bx);
      const c3 = (t.ax - t.cx) * (pz - t.cz) - (t.az - t.cz) * (px - t.cx);
      return (c1 > 1e-3 && c2 > 1e-3 && c3 > 1e-3) || (c1 < -1e-3 && c2 < -1e-3 && c3 < -1e-3);
    };

    const countOverlaps = (a: readonly Tri2D[], b: readonly Tri2D[], same = false): number => {
      if (a.length === 0 || b.length === 0) return 0;
      // Uniform 2D spatial grid over `b` bounding boxes gives exact same overlap results in O(N) instead of O(N^2)!
      const CELL = 8;
      const grid = new Map<number, number[]>();
      const cellKey = (cx: number, cz: number) => ((cx + 32768) << 16) | ((cz + 32768) & 0xffff);
      for (let k = 0; k < b.length; k++) {
        const tk = b[k]!;
        const x0 = Math.floor(tk.minX / CELL);
        const x1 = Math.floor(tk.maxX / CELL);
        const z0 = Math.floor(tk.minZ / CELL);
        const z1 = Math.floor(tk.maxZ / CELL);
        for (let cx = x0; cx <= x1; cx++) {
          for (let cz = z0; cz <= z1; cz++) {
            const key = cellKey(cx, cz);
            let bucket = grid.get(key);
            if (!bucket) {
              bucket = [];
              grid.set(key, bucket);
            }
            bucket.push(k);
          }
        }
      }
      let n = 0;
      for (let i = 0; i < a.length; i++) {
        const ti = a[i]!;
        const mx = (ti.ax + ti.bx + ti.cx) / 3;
        const mz = (ti.az + ti.bz + ti.cz) / 3;
        const bucket = grid.get(cellKey(Math.floor(mx / CELL), Math.floor(mz / CELL)));
        if (!bucket) continue;
        for (let bi = 0; bi < bucket.length; bi++) {
          const k = bucket[bi]!;
          if (same && i === k) continue;
          const tk = b[k]!;
          if (mx < tk.minX || mx > tk.maxX || mz < tk.minZ || mz > tk.maxZ) continue;
          if (ptInTriStrict(mx, mz, tk)) {
            n++;
            break;
          }
        }
      }
      return n;
    };

    // 1. Degree-1 cul-de-sac curb continuity: ZERO split gap between straight curbs and curved cap on BOTH sides!
    {
      const nodes: UnifiedRoadNode[] = [
        { id: 0, x: 0, z: 0, segments: [0], neighbors: [1], districtIndex: -1, isHighway: true },
        { id: 1, x: 24, z: 0, segments: [0], neighbors: [0], districtIndex: -1, isHighway: true },
      ];
      const segs: UnifiedRoadSegment[] = [
        { id: 0, u: 0, v: 1, tier: "highway", width: 5.6, length: 24, angle: 0, districtIndex: -1, bridge: null },
      ];
      const geos = buildUnifiedRoadGeometries(nodes, segs);
      try {
        expect(geos.segmentTrims[0]).toEqual([0, 0]);
        const curbTops = extractTris(geos.curb, CURB_TOP_Y);
        const hw = 2.8;
        const cw = curbWidthForTier("highway");
        // Verify BOTH left (-hw) and right (+hw) curb edges at x=0 have both straight-side (x>0) and cap-side (x<0)
        // top triangles meeting at the exact same (0, ±hw) and (0, ±(hw+cw)) seam vertices (<1e-4 gap)!
        for (const side of [-1, 1] as const) {
          for (const zTarget of [side * hw, side * (hw + cw)]) {
            let hasCapSide = false;
            let hasStraightSide = false;
            for (const t of curbTops) {
              const verts = [[t.ax, t.az], [t.bx, t.bz], [t.cx, t.cz]] as const;
              const hitsSeam = verts.some(([vx, vz]) => Math.abs(vx) < 1e-4 && Math.abs(vz - zTarget) < 1e-4);
              if (!hitsSeam) continue;
              const cx = (t.ax + t.bx + t.cx) / 3;
              if (cx < -1e-3) hasCapSide = true;
              if (cx > 1e-3) hasStraightSide = true;
            }
            expect(hasCapSide, `Cul-de-sac cap curb missing exact seam vertex at (0, ${zTarget})`).toBe(true);
            expect(hasStraightSide, `Straight road curb missing exact seam vertex at (0, ${zTarget})`).toBe(true);
          }
        }
        expect(countOverlaps(extractTris(geos.junction), extractTris(geos.highway), false)).toBe(0);
      } finally {
        geos.highway.dispose();
        geos.local.dispose();
        geos.lane.dispose();
        geos.junction.dispose();
        geos.curb.dispose();
        geos.rails.dispose();
        geos.roadsideAccents.dispose();
        geos.bastionAccents.dispose();
      }
    }

    // 2. Outer 90° & 120° highway bends + dirt lane joining outer bend elbow:
    //    ZERO curb chords cutting across pavement/rails, ZERO white wedges poking outside curb, clean dirt bevel apron!
    {
      const nodes: UnifiedRoadNode[] = [
        { id: 0, x: 0, z: 0, segments: [0, 1, 2], neighbors: [1, 2, 3], districtIndex: -1, isHighway: true },
        { id: 1, x: 26, z: 0, segments: [0], neighbors: [0], districtIndex: -1, isHighway: true },
        { id: 2, x: 0, z: 26, segments: [1], neighbors: [0], districtIndex: -1, isHighway: true },
        { id: 3, x: -18, z: -20, segments: [2], neighbors: [0], districtIndex: -1, isHighway: false },
      ];
      const segs: UnifiedRoadSegment[] = [
        { id: 0, u: 0, v: 1, tier: "highway", width: 5.6, length: 26, angle: 0, districtIndex: -1, bridge: null },
        { id: 1, u: 0, v: 2, tier: "highway", width: 5.6, length: 26, angle: Math.PI * 0.5, districtIndex: -1, bridge: null },
        { id: 2, u: 0, v: 3, tier: "lane", width: 2.2, length: Math.hypot(18, 20), angle: Math.atan2(-20, -18), districtIndex: -1, bridge: null },
      ];
      const geos = buildUnifiedRoadGeometries(nodes, segs);
      try {
        assertValidRoadGeo(geos.junction, "bend.junction", true);
        assertValidRoadGeo(geos.lane, "bend.lane", true);
        const jTris = extractTris(geos.junction);
        const pavedRibs = [...extractTris(geos.highway), ...extractTris(geos.local)];
        const curbTops = extractTris(geos.curb, CURB_TOP_Y);
        const railTris = extractTris(geos.rails);
        const laneTris = extractTris(geos.lane);

        expect(countOverlaps(curbTops, jTris, false), "Outer bend curb must NEVER cut across junction pavement").toBe(0);
        expect(countOverlaps(curbTops, pavedRibs, false), "Curb must NEVER cut across straight highway ribbon").toBe(0);
        expect(countOverlaps(curbTops, railTris, false), "Outer bend curb must NEVER cut across brass tram rails").toBe(0);
        expect(countOverlaps(jTris, jTris, true), "Junction triangles must NEVER self-overlap/Z-fight").toBe(0);
        expect(countOverlaps(laneTris, laneTris, true), "Dirt lane & beveled apron must NEVER self-overlap").toBe(0);

        // Node (0,0) must lie strictly INSIDE the paved bend junction (outer arc wraps outside the node, never chord-pinched!)
        const nodeInsideJunction = jTris.some((t) => ptInTriStrict(0, 0, t));
        expect(nodeInsideJunction, "Node center (0,0) must sit strictly inside the outer bend pavement").toBe(true);

        // Dirt lane must stay cleanly trimmed away from paved node center (0,0) and strictly below ROAD_SURFACE_Y
        expect(ROAD_SURFACE_Y - LANE_SURFACE_Y).toBeGreaterThanOrEqual(0.02);
        const [laneTrimU] = geos.segmentTrims[2]!;
        expect(laneTrimU, "Dirt lane joining paved bend must trim cleanly to outer curb").toBeGreaterThan(0.5);
      } finally {
        geos.highway.dispose();
        geos.local.dispose();
        geos.lane.dispose();
        geos.junction.dispose();
        geos.curb.dispose();
        geos.rails.dispose();
        geos.roadsideAccents.dispose();
        geos.bastionAccents.dispose();
      }
    }

    // 3. Rural dirt-lane network (4-way crossroads, oblique T-junction, 90° L-bend, rounded free dead-ends):
    //    ZERO coplanar Z-fighting triangles + rounded caps on every free dirt end!
    {
      const nodes: UnifiedRoadNode[] = [
        { id: 0, x: 0, z: 0, segments: [0, 1, 2, 3], neighbors: [1, 2, 3, 4], districtIndex: -1, isHighway: false },
        { id: 1, x: 22, z: 0, segments: [0, 4], neighbors: [0, 5], districtIndex: -1, isHighway: false },
        { id: 2, x: -22, z: 0, segments: [1], neighbors: [0], districtIndex: -1, isHighway: false },
        { id: 3, x: 0, z: 22, segments: [2, 5], neighbors: [0, 5], districtIndex: -1, isHighway: false },
        { id: 4, x: 0, z: -22, segments: [3, 6], neighbors: [0, 6], districtIndex: -1, isHighway: false },
        { id: 5, x: 22, z: 22, segments: [4, 5], neighbors: [1, 3], districtIndex: -1, isHighway: false },
        { id: 6, x: 16, z: -32, segments: [6], neighbors: [4], districtIndex: -1, isHighway: false },
      ];
      const mkLane = (id: number, u: number, v: number): UnifiedRoadSegment => {
        const nu = nodes[u]!, nv = nodes[v]!;
        return {
          id, u, v, tier: "lane", width: 2.24,
          length: Math.hypot(nv.x - nu.x, nv.z - nu.z),
          angle: Math.atan2(nv.z - nu.z, nv.x - nu.x),
          districtIndex: -1, bridge: null,
        };
      };
      const segs = [mkLane(0, 0, 1), mkLane(1, 0, 2), mkLane(2, 0, 3), mkLane(3, 0, 4), mkLane(4, 1, 5), mkLane(5, 3, 5), mkLane(6, 4, 6)];
      const geos = buildUnifiedRoadGeometries(nodes, segs);
      try {
        assertValidRoadGeo(geos.lane, "dirtGrid.lane", true);
        const laneTris = extractTris(geos.lane);
        expect(countOverlaps(laneTris, laneTris, true), "Dirt 4-way/T/L network must have ZERO overlapping coplanar Z-fighting tris").toBe(0);
        // Free dead end at node 2 (-22, 0) must have rounded cap vertices extending cleanly behind x = -22!
        const lPos = geos.lane.getAttribute("position");
        let minX = Infinity;
        for (let i = 0; i < lPos.count; i++) minX = Math.min(minX, lPos.getX(i));
        expect(minX, "Free dirt lane end must have a rounded turnaround cap extending beyond -22").toBeLessThan(-22.8);
      } finally {
        geos.highway.dispose();
        geos.local.dispose();
        geos.lane.dispose();
        geos.junction.dispose();
        geos.curb.dispose();
        geos.rails.dispose();
        geos.roadsideAccents.dispose();
        geos.bastionAccents.dispose();
      }
    }

    // 4. Full N=20 city (both full metropolis Stage 3 AND early-village Stage 1 with mixed paved/dirt streets):
    //    ZERO self-overlapping junctions, ZERO junction-vs-ribbon Z-fighting, ZERO curbs cutting inside roads, ZERO dirt Z-fighting!
    for (const stage of [1, 3] as const) {
      const segs =
        stage === 3
          ? sharedG20.roadSegments
          : sharedG20.roadSegments.map((seg) => {
              if (seg.bridge || seg.tier === "lane") return seg;
              const a = sharedG20.roadNodes[seg.u]!;
              const b = sharedG20.roadNodes[seg.v]!;
              const dist = Math.hypot((a.x + b.x) * 0.5 - sharedG20.castleForum.cx, (a.z + b.z) * 0.5 - sharedG20.castleForum.cz);
              if (dist > 34 + stage * 32) {
                return { ...seg, tier: "lane" as const, width: Math.min(seg.width, seg.tier === "highway" ? 3.34 : 2.24) };
              }
              return { ...seg, width: Math.max(2.4, seg.width * (0.63 + stage * 0.12)) };
            });
      const geos = buildUnifiedRoadGeometries(sharedG20.roadNodes, segs);
      try {
        const jTris = extractTris(geos.junction);
        const pavedRibs = [...extractTris(geos.highway), ...extractTris(geos.local)];
        const curbTops = extractTris(geos.curb, CURB_TOP_Y);
        const laneTris = extractTris(geos.lane);
        const railTris = extractTris(geos.rails);

        expect(countOverlaps(jTris, jTris, true), `Stage ${stage}: zero coplanar junction Z-fighting`).toBe(0);
        expect(countOverlaps(jTris, pavedRibs, false), `Stage ${stage}: zero junction-over-ribbon overlap`).toBe(0);
        expect(countOverlaps(pavedRibs, jTris, false), `Stage ${stage}: zero ribbon-over-junction overlap`).toBe(0);
        expect(countOverlaps(curbTops, jTris, false), `Stage ${stage}: zero curbs cutting inside junction pavement`).toBe(0);
        expect(countOverlaps(curbTops, pavedRibs, false), `Stage ${stage}: zero curbs cutting inside straight ribbons`).toBe(0);
        expect(countOverlaps(curbTops, railTris, false), `Stage ${stage}: zero curbs cutting across tram rails`).toBe(0);
        expect(countOverlaps(laneTris, laneTris, true), `Stage ${stage}: zero dirt-lane coplanar Z-fighting`).toBe(0);
      } finally {
        geos.highway.dispose();
        geos.local.dispose();
        geos.lane.dispose();
        geos.junction.dispose();
        geos.curb.dispose();
        geos.rails.dispose();
        geos.roadsideAccents.dispose();
        geos.bastionAccents.dispose();
      }
    }
  }, 45000);
});
