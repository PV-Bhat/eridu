import { MeshBasicMaterial, MeshStandardMaterial, Ray, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createAssetRegistry } from "./assets";
import { buildCityRoadGraph, type CityRoadGraph, type HexNode } from "./grid";
import type { ObservatoryMaterials } from "./materials";
import { createCityMotion } from "./motion";
import type { UnifiedRoadNode, UnifiedRoadSegment } from "./road-mesh";
import { generateSyntheticResearchFrame } from "./run-adapter";
import {
  PIPELINE_BASE_Y_OFFSET,
  PIPELINE_LAYER_STEP,
  PIPELINE_MAX_WIDTH,
  PIPELINE_MIN_WIDTH,
  SIGNAL_BROKEN_COLOR_CSS,
  SIGNAL_BROKEN_COLOR_HEX,
  SIGNAL_CHANNEL_SPECS,
  SIGNAL_CHANNEL_SPEC_BY_ID,
  SIGNAL_IMPORT_COLOR_CSS,
  SIGNAL_IMPORT_COLOR_HEX,
  canonicalEdgeKey,
  computeBasePipelineWidth,
  computeTradePipelines,
  createTradePipelineRenderer,
  matchesSignalChannelFilter,
  resolveSignalChannelColor,
  resolveSignalChannelCss,
  resolveSignalChannelId,
  type SignalChannelId,
  type TradePipelineInput,
} from "./trade-pipelines";
import { COMMODITY_HEX, DEFAULT_OBSERVATORY_STATE } from "./types";

/**
 * Minimal deterministic 5-node cross + corridor synthetic road graph for exact geometric proofs:
 *
 *         N2 (0, -40) [north]
 *             |
 *  N1 (-40,0) - N0 (0,0) - N3 (40,0) - N5 (80,0) [farEast]
 *             |
 *         N4 (0, 40) [south]
 */
function makeCrossRoadGraph(): CityRoadGraph {
  const rawNodes: Array<[number, number]> = [
    [0, 0],     // 0: central junction
    [-40, 0],   // 1: west
    [0, -40],   // 2: north
    [40, 0],    // 3: east
    [0, 40],    // 4: south
    [80, 0],    // 5: farEast (consecutive straight highway after N3!)
  ];

  const roadNodes: UnifiedRoadNode[] = rawNodes.map(([x, z], id) => ({
    id,
    x,
    z,
    segments: [],
    neighbors: [],
    districtIndex: id,
    isHighway: true,
  }));

  const rawSegs: Array<[number, number, number, "highway" | "avenue" | "street", boolean]> = [
    [1, 0, 5.0, "highway", false], // west <-> center
    [0, 3, 5.0, "highway", true],  // center <-> east (arched river bridge!)
    [3, 5, 5.0, "highway", false], // east <-> farEast (consecutive straight eastbound!)
    [2, 0, 3.4, "avenue", false],  // north <-> center
    [0, 4, 3.4, "avenue", false],  // center <-> south
  ];

  const roadSegments: UnifiedRoadSegment[] = rawSegs.map(([u, v, width, tier, isBridge], id) => {
    const nu = roadNodes[u]!;
    const nv = roadNodes[v]!;
    const dx = nv.x - nu.x;
    const dz = nv.z - nu.z;
    const length = Math.hypot(dx, dz);
    const angle = Math.atan2(dz, dx);
    nu.segments.push(id);
    nv.segments.push(id);
    nu.neighbors.push(v);
    nv.neighbors.push(u);
    return {
      id,
      u,
      v,
      tier,
      width,
      length,
      angle,
      districtIndex: -1,
      bridge: isBridge ? { x: (nu.x + nv.x) * 0.5, z: (nu.z + nv.z) * 0.5, angle, span: 16 } : null,
    };
  });

  const seatDefs: Array<[string, number]> = [
    ["castle", 0],
    ["west", 1],
    ["north", 2],
    ["east", 3],
    ["south", 4],
    ["farEast", 5],
  ];

  const nodes: HexNode[] = seatDefs.map(([id, roadId], index) => {
    const rn = roadNodes[roadId]!;
    return {
      id,
      index,
      q: index,
      r: 0,
      ring: index === 0 ? 0 : 1,
      x: rn.x,
      z: rn.z,
      rotY: 0,
      gateX: rn.x,
      gateZ: rn.z,
      gateVertexId: roadId,
      civicRoadNodeId: roadId,
      neighbors: [-1, -1, -1, -1, -1, -1] as const,
      gateVertexIds: [roadId] as const,
    };
  });

  const byId = new Map<string, number>();
  for (const n of nodes) byId.set(n.id, n.index);

  return {
    seed: 42,
    castleForum: {
      siteIndex: 0,
      name: "Test Forum",
      minX: -10,
      maxX: 10,
      minZ: -10,
      maxZ: 10,
      cx: 0,
      cz: 0,
    },
    nodes,
    byId,
    byCoord: new Map(),
    roadNodes,
    roadSegments,
    zoneParcels: [],
    districtParcels: [],
    cityBlocks: [],
    highwayVertices: [],
    highways: [],
    localStreets: [],
    roads: [],
    bridges: [{ x: 20, z: 0, angle: 0, span: 16 }],
    harborPos: { x: 80, z: 0 },
    harborVertexId: 5,
    outerRadius: 100,
    cityExtentRadius: 100,
  };
}

function makeStubMaterials(): ObservatoryMaterials {
  const std = new MeshStandardMaterial({ color: 0xffffff });
  const bas = new MeshBasicMaterial({ color: 0xffffff });
  return {
    roadHighwayMat: std,
    roadLocalMat: std,
    roadDirtMat: std,
    roadCurbMat: std,
    roadRailMat: std,
    roadAccentMat: std,
    cartWoodMat: std,
    cartWheelMat: std,
    cartClothMat: std,
    riderCloakMat: std,
    signalCoverageMat: bas,
    signalBrokenMat: bas,
    tradeGoodMats: {
      grain: bas,
      bread: bas,
      wine: bas,
      wood: bas,
      timber: bas,
      bricks: bas,
      cloth: bas,
    },
  } as unknown as ObservatoryMaterials;
}

describe("Trade Pipelines — Cities: Skylines Road-Hugging Broad Corridors", () => {
  it("scales solo pipeline core width generously within [0.65u, 1.45u] monotonically with trade volume", () => {
    const wSmall = computeBasePipelineWidth(5);
    const wMed = computeBasePipelineWidth(250);
    const wLarge = computeBasePipelineWidth(15_000);
    expect(wSmall).toBeGreaterThanOrEqual(PIPELINE_MIN_WIDTH);
    expect(wLarge).toBeLessThanOrEqual(PIPELINE_MAX_WIDTH);
    expect(wSmall).toBeLessThan(wMed);
    expect(wMed).toBeLessThan(wLarge);
  });

  it("assigns distinct, non-overlapping, symmetrically centered lateral lanes on shared edges (same + opposite direction)", () => {
    const graph = makeCrossRoadGraph();
    const flatElev = () => 0.11;

    // 4 pipelines sharing the highway west -> center -> east -> farEast (2 eastbound, 2 westbound)
    const inputs: TradePipelineInput[] = [
      { id: "trade|west|farEast|bread", fromSeat: "west", toSeat: "farEast", good: "bread", colorHex: COMMODITY_HEX.bread!, qty: 1200 },
      { id: "trade|west|farEast|timber", fromSeat: "west", toSeat: "farEast", good: "timber", colorHex: COMMODITY_HEX.timber!, qty: 800 },
      { id: "trade|farEast|west|wine", fromSeat: "farEast", toSeat: "west", good: "wine", colorHex: COMMODITY_HEX.wine!, qty: 950 },
      { id: "trade|farEast|west|cloth", fromSeat: "farEast", toSeat: "west", good: "cloth", colorHex: COMMODITY_HEX.cloth!, qty: 400 },
    ];

    const pipes = computeTradePipelines(graph, inputs, flatElev);
    expect(pipes).toHaveLength(4);

    const sharedEdgeKey = canonicalEdgeKey(0, 3);
    const lanesOnShared = pipes
      .map((p) => ({
        id: p.id,
        from: p.fromSeat,
        ea: p.edgeAssignments.find((e) => e.edgeKey === sharedEdgeKey)!,
      }))
      .sort((a, b) => a.ea.lateralOffset - b.ea.lateralOffset);

    expect(lanesOnShared.every((x) => x.ea !== undefined)).toBe(true);
    expect(lanesOnShared.every((x) => x.ea.bundleSize === 4)).toBe(true);

    // 1. Strictly non-overlapping adjacent lanes AND strictly clamped inside road carriageway (`5.0 * 0.92 = 4.6u`)
    const usableHalfW = 5.0 * 0.92 * 0.5;
    for (let i = 0; i < lanesOnShared.length; i++) {
      const cur = lanesOnShared[i]!.ea;
      expect(Math.abs(cur.lateralOffset) + cur.totalWidth * 0.5).toBeLessThanOrEqual(usableHalfW + 1e-5);
      if (i > 0) {
        const prev = lanesOnShared[i - 1]!.ea;
        const prevRight = prev.lateralOffset + prev.totalWidth * 0.5;
        const curLeft = cur.lateralOffset - cur.totalWidth * 0.5;
        expect(curLeft).toBeGreaterThanOrEqual(prevRight - 1e-6);
        expect(cur.lateralOffset - prev.lateralOffset).toBeGreaterThan(0.4);
      }
    }

    // 2. Opposite-direction flows separate cleanly onto opposite sides of the highway centerline
    const eastbound = lanesOnShared.filter((x) => x.from === "west");
    const westbound = lanesOnShared.filter((x) => x.from === "farEast");
    expect(eastbound).toHaveLength(2);
    expect(westbound).toHaveLength(2);
    const maxWestbound = Math.max(...westbound.map((x) => x.ea.lateralOffset));
    const minEastbound = Math.min(...eastbound.map((x) => x.ea.lateralOffset));
    expect(maxWestbound).toBeLessThan(minEastbound);

    // 3. Consecutive straight shared edges (0->3 and 3->5) preserve exact lane ordering (ZERO braiding!)
    const nextEdgeKey = canonicalEdgeKey(3, 5);
    for (const p of pipes) {
      const e1 = p.edgeAssignments.find((e) => e.edgeKey === sharedEdgeKey)!;
      const e2 = p.edgeAssignments.find((e) => e.edgeKey === nextEdgeKey)!;
      expect(e1.laneIndex).toBe(e2.laneIndex);
      expect(Math.abs(e1.lateralOffset - e2.lateralOffset)).toBeLessThan(1e-5);
    }

    // 4. Verify automatic per-lane width scaling when K >= 3 vs solo K = 1
    const solo = computeTradePipelines(graph, [inputs[0]!], flatElev)[0]!;
    const soloW = solo.edgeAssignments.find((e) => e.edgeKey === sharedEdgeKey)!.coreWidth;
    const bundledW = pipes
      .find((p) => p.id === inputs[0]!.id)!
      .edgeAssignments.find((e) => e.edgeKey === sharedEdgeKey)!.coreWidth;
    expect(bundledW).toBeLessThan(soloW);
  });

  it("assigns strictly separated Y micro-layers (>= 0.025u) for crossing corridors and hugs arched bridge decks cleanly", () => {
    const graph = makeCrossRoadGraph();
    // Simulate real bridge elevation ramp & flat deck across x in [10, 30], z near 0
    const bridgeElev = (x: number, z: number) => {
      if (Math.abs(z) <= 3.8 && x >= 10 && x <= 30) {
        if (x >= 13 && x <= 27) return 1.242;
        const edgeDist = x < 13 ? (x - 10) / 3 : (30 - x) / 3;
        return 0.11 + edgeDist * (1.242 - 0.11);
      }
      return 0.11;
    };

    // Two orthogonal crossing corridors meeting at central junction N0 (0, 0), plus a third turning corridor
    const inputs: TradePipelineInput[] = [
      { id: "trade|west|farEast|grain", fromSeat: "west", toSeat: "farEast", good: "grain", colorHex: COMMODITY_HEX.grain!, qty: 1000 },
      { id: "trade|north|south|bricks", fromSeat: "north", toSeat: "south", good: "bricks", colorHex: COMMODITY_HEX.bricks!, qty: 600 },
      { id: "trade|north|east|wine", fromSeat: "north", toSeat: "east", good: "wine", colorHex: COMMODITY_HEX.wine!, qty: 400 },
    ];

    const pipes = computeTradePipelines(graph, inputs, bridgeElev);
    expect(pipes).toHaveLength(3);

    // Every pair crosses/merges at N0 -> strictly distinct layerIndex & Y gap >= 0.025u!
    for (let i = 0; i < pipes.length; i++) {
      for (let j = i + 1; j < pipes.length; j++) {
        const a = pipes[i]!;
        const b = pipes[j]!;
        expect(a.layerIndex).not.toBe(b.layerIndex);
        expect(Math.abs(a.yOffset - b.yOffset)).toBeGreaterThanOrEqual(0.025);
        expect(Math.abs(a.yOffset - b.yOffset)).toBeGreaterThanOrEqual(PIPELINE_LAYER_STEP - 1e-6);
      }
    }

    // Verify bridge hugging: samples over bridge deck x in [14, 26] sit strictly above 1.242 + 0.14!
    const bridgePipe = pipes.find((p) => p.id === "trade|west|farEast|grain")!;
    const deckSamples = bridgePipe.samples.filter((s) => s.x >= 14 && s.x <= 26);
    expect(deckSamples.length).toBeGreaterThanOrEqual(5);
    for (const s of deckSamples) {
      expect(s.roadY).toBeCloseTo(1.242, 3);
      expect(s.y).toBeCloseTo(1.242 + PIPELINE_BASE_Y_OFFSET + bridgePipe.layerIndex * PIPELINE_LAYER_STEP, 5);
    }
  });

  it("aligns destination arrowheads strictly with the final road tangent and trims shafts cleanly at the arrowhead neck", () => {
    const graph = makeCrossRoadGraph();
    const flatElev = () => 0.11;

    const inputs: TradePipelineInput[] = [
      { id: "trade|west|farEast|bread", fromSeat: "west", toSeat: "farEast", good: "bread", colorHex: COMMODITY_HEX.bread!, qty: 900 },
      { id: "trade|north|south|cloth", fromSeat: "north", toSeat: "south", good: "cloth", colorHex: COMMODITY_HEX.cloth!, qty: 700 },
      { id: "trade|north|west|timber", fromSeat: "north", toSeat: "west", good: "timber", colorHex: COMMODITY_HEX.timber!, qty: 500 },
    ];

    const pipes = computeTradePipelines(graph, inputs, flatElev);
    expect(pipes).toHaveLength(3);

    for (const pipe of pipes) {
      expect(pipe.arrowhead).not.toBeNull();
      expect(pipe.origin).not.toBeNull();
      const head = pipe.arrowhead!;

      // Expected unit tangent of final road edge `(nodePath[n-2] -> nodePath[n-1])`
      const uNode = graph.roadNodes[pipe.nodePath[pipe.nodePath.length - 2]!]!;
      const vNode = graph.roadNodes[pipe.nodePath[pipe.nodePath.length - 1]!]!;
      const ex = vNode.x - uNode.x;
      const ez = vNode.z - uNode.z;
      const eLen = Math.hypot(ex, ez);
      const expectedTx = ex / eLen;
      const expectedTz = ez / eLen;

      // Arrowhead direction must match final road tangent within < 0.01 rad (`dot > 0.999`)!
      const dot = head.dirX * expectedTx + head.dirZ * expectedTz;
      expect(dot).toBeGreaterThan(0.999);

      // Arrowhead is unmistakably broader than the terminal shaft
      const lastEa = pipe.edgeAssignments[pipe.edgeAssignments.length - 1]!;
      expect(head.width).toBeGreaterThan(lastEa.coreWidth * 1.45);

      // Shaft terminates before the tip (never pokes past destination arrowhead tip!)
      const shaftEnd = pipe.shaftSamples[pipe.shaftSamples.length - 1]!;
      const toTipAlong = (head.tipX - shaftEnd.x) * head.dirX + (head.tipZ - shaftEnd.z) * head.dirZ;
      expect(toTipAlong).toBeGreaterThan(0.4);
    }
  });

  it("builds valid GPU ribbon/marker/chevron buffers and updates hover lift/dim state cleanly", () => {
    const graph = makeCrossRoadGraph();
    const renderer = createTradePipelineRenderer();
    try {
      const inputs: TradePipelineInput[] = [
        { id: "trade|west|farEast|bread", fromSeat: "west", toSeat: "farEast", good: "bread", colorHex: COMMODITY_HEX.bread!, qty: 1400 },
        { id: "trade|north|south|wine", fromSeat: "north", toSeat: "south", good: "wine", colorHex: COMMODITY_HEX.wine!, qty: 900 },
      ];
      const computed = renderer.rebuild(graph, inputs, () => 0.11);
      expect(computed).toHaveLength(2);
      expect(renderer.hasPipelines()).toBe(true);
      const counts = renderer.getCounts();
      expect(counts.segments).toBeGreaterThan(20);
      expect(counts.arrows).toBeGreaterThan(2);

      // Animate chevrons & verify hover update without throwing
      renderer.animate(0.1, true, 2);
      renderer.setHovered("trade|west|farEast|bread");
      renderer.animate(0.1, false, 1);
      renderer.setHovered(null);
      renderer.clear();
      expect(renderer.hasPipelines()).toBe(false);
    } finally {
      renderer.dispose();
    }
  });

  it("keeps Trade corridors road-hugging while Policy & Signal corridors remain elevated 3D parabolic arcs", () => {
    const frame = generateSyntheticResearchFrame(22, 10);
    const seats = frame.agents.map((a) => a.seat);
    const graph = buildCityRoadGraph(seats, 42);
    const assets = createAssetRegistry();
    const motion = createCityMotion(makeStubMaterials(), assets);

    try {
      // 1. Trade view -> road-hugging broad pipelines (worldAnchor.y stays low on roads/bridges, NEVER rooftop parabolic arcs!)
      motion.rebuild(graph, frame, { ...DEFAULT_OBSERVATORY_STATE, day: 22, view: "trade" });
      const tradeCounts = motion.getOverlayCounts();
      expect(tradeCounts.segments).toBeGreaterThan(0);
      expect(tradeCounts.arrows).toBeGreaterThan(0);
      expect(motion.getPickableOverlayArcCount()).toBeGreaterThan(0);

      // Cast downward picking rays over trade pipeline anchors computed directly from the graph
      const sampleTradeInputs: TradePipelineInput[] = frame.carts.slice(0, 6).map((c) => ({
        id: `trade|${c.fromSeat}|${c.toSeat}|${c.good}`,
        fromSeat: c.fromSeat,
        toSeat: c.toSeat,
        good: c.good,
        colorHex: COMMODITY_HEX[c.good] ?? 0xf59e0b,
        qty: c.qty,
      }));
      const computed = computeTradePipelines(graph, sampleTradeInputs, () => 0.11);
      expect(computed.length).toBeGreaterThan(0);

      // Verify ray picking hits a trade pipeline cleanly & hover state toggles
      let pickedTrade = null;
      for (const pipe of computed) {
        const mid = pipe.pickGeometry.worldAnchor;
        const ray = new Ray(new Vector3(mid.x, 40, mid.z), new Vector3(0, -1, 0));
        const hit = motion.pickOverlayArc(ray);
        if (hit && hit.kind === "trade") {
          pickedTrade = hit;
          break;
        }
      }
      expect(pickedTrade).not.toBeNull();
      expect(pickedTrade!.worldAnchor.y).toBeLessThan(5.0); // road-hugging pipeline, NOT a 15..30u parabolic arc!
      expect(motion.setHoveredOverlayArc(pickedTrade!.id)).toBe(true);
      expect(motion.getHoveredOverlayArc()?.id).toBe(pickedTrade!.id);
      expect(motion.setHoveredOverlayArc(null)).toBe(true);

      // 2. Policies view -> MUST remain elevated 3D parabolic arcs!
      motion.updateOverlay({ ...DEFAULT_OBSERVATORY_STATE, day: 22, view: "policies" });
      const policyCounts = motion.getOverlayCounts();
      expect(policyCounts.segments).toBeGreaterThan(0);
      expect(policyCounts.arrows).toBeGreaterThan(0);
      expect(motion.getPickableOverlayArcCount()).toBeGreaterThan(0);

      // Sweep high-altitude horizontal/downward rays over midpoints between agents to verify policy arcs remain elevated (>= 9u)
      let foundElevatedPolicyArc = false;
      for (const a of frame.agents) {
        for (const p of a.policies) {
          for (const act of p.actions) {
            if (!act.targetSeat || act.targetSeat === a.seat) continue;
            const nA = graph.nodes[graph.byId.get(a.seat) ?? -1];
            const nB = act.targetSeat === "castle"
              ? graph.nodes[0]
              : graph.nodes[graph.byId.get(act.targetSeat) ?? -1];
            if (!nA || !nB) continue;
            const mx = (nA.x + nB.x) * 0.5;
            const mz = (nA.z + nB.z) * 0.5;
            const ray = new Ray(new Vector3(mx, 60, mz), new Vector3(0, -1, 0));
            const hit = motion.pickOverlayArc(ray);
            if (hit && hit.kind === "policies") {
              expect(hit.worldAnchor.y).toBeGreaterThanOrEqual(9.0);
              foundElevatedPolicyArc = true;
              break;
            }
          }
          if (foundElevatedPolicyArc) break;
        }
        if (foundElevatedPolicyArc) break;
      }
      // Also check signal edges in policy view if policy actions were local
      if (!foundElevatedPolicyArc) {
        for (const e of frame.signalEdges) {
          const nA = e.fromSeat === "castle" ? graph.nodes[0] : graph.nodes[graph.byId.get(e.fromSeat) ?? -1];
          const nB = e.toSeat === "castle" ? graph.nodes[0] : graph.nodes[graph.byId.get(e.toSeat) ?? -1];
          if (!nA || !nB) continue;
          const mx = (nA.x + nB.x) * 0.5;
          const mz = (nA.z + nB.z) * 0.5;
          const ray = new Ray(new Vector3(mx, 60, mz), new Vector3(0, -1, 0));
          const hit = motion.pickOverlayArc(ray);
          if (hit && hit.kind === "policies") {
            expect(hit.worldAnchor.y).toBeGreaterThanOrEqual(9.0);
            foundElevatedPolicyArc = true;
            break;
          }
        }
      }
      expect(foundElevatedPolicyArc).toBe(true);

      // 3. Signals view -> MUST remain elevated 3D parabolic arcs!
      motion.updateOverlay({ ...DEFAULT_OBSERVATORY_STATE, day: 22, view: "signals" });
      let foundElevatedSignalArc = false;
      for (const e of frame.signalEdges) {
        const nA = e.fromSeat === "castle" ? graph.nodes[0] : graph.nodes[graph.byId.get(e.fromSeat) ?? -1];
        const nB = e.toSeat === "castle" ? graph.nodes[0] : graph.nodes[graph.byId.get(e.toSeat) ?? -1];
        if (!nA || !nB) continue;
        const mx = (nA.x + nB.x) * 0.5;
        const mz = (nA.z + nB.z) * 0.5;
        const ray = new Ray(new Vector3(mx, 60, mz), new Vector3(0, -1, 0));
        const hit = motion.pickOverlayArc(ray);
        if (hit && hit.kind === "signals") {
          expect(hit.worldAnchor.y).toBeGreaterThanOrEqual(9.0);
          foundElevatedSignalArc = true;
          break;
        }
      }
      expect(foundElevatedSignalArc).toBe(true);

      // 4. Custom multi-layer view (`trade` + `policies`) -> Trade stays road-hugging while Policies soar overhead simultaneously!
      motion.updateOverlay({
        ...DEFAULT_OBSERVATORY_STATE,
        day: 22,
        view: "custom",
        layers: {
          columns: false,
          citadel: false,
          logarithmic: false,
          signals: false,
          trade: true,
          policies: true,
          sleep: false,
          pawns: true,
          walkers: true,
          carts: true,
        },
      });
      let sawCustomTrade = false;
      for (const pipe of computed) {
        const mid = pipe.pickGeometry.worldAnchor;
        const hit = motion.pickOverlayArc(new Ray(new Vector3(mid.x, 40, mid.z), new Vector3(0, -1, 0)));
        if (hit && hit.kind === "trade" && hit.worldAnchor.y < 5.0) {
          sawCustomTrade = true;
          break;
        }
      }
      expect(sawCustomTrade).toBe(true);
    } finally {
      motion.dispose();
    }
  });

  it("handles a dense 20-agent city with 28 overlapping trade corridors with zero lane overlap, zero coplanar crossings & finite GPU buffers", () => {
    const frame = generateSyntheticResearchFrame(97, 20);
    const seats = frame.agents.map((a) => a.seat);
    const graph = buildCityRoadGraph(seats, 97);

    // Bundle like motion.ts and take top 28 dense corridors
    const bundleMap = new Map<string, TradePipelineInput>();
    for (const trip of frame.carts) {
      const id = `trade|${trip.fromSeat}|${trip.toSeat}|${trip.good}`;
      const prev = bundleMap.get(id);
      if (prev) {
        prev.qty += trip.qty;
      } else {
        bundleMap.set(id, {
          id,
          fromSeat: trip.fromSeat,
          toSeat: trip.toSeat,
          good: trip.good,
          colorHex: COMMODITY_HEX[trip.good] ?? 0xf59e0b,
          qty: trip.qty,
        });
      }
    }
    const top28 = [...bundleMap.values()].sort((a, b) => b.qty - a.qty).slice(0, 28);
    expect(top28.length).toBeGreaterThanOrEqual(10);

    const renderer = createTradePipelineRenderer();
    try {
      const pipes = renderer.rebuild(graph, top28, () => 0.11);
      expect(pipes.length).toBeGreaterThanOrEqual(10);

      // 1. Audit EVERY shared road edge across the entire 20-agent city
      const byEdge = new Map<string, Array<{ offset: number; totalW: number; roadW: number }>>();
      for (const p of pipes) {
        for (const ea of p.edgeAssignments) {
          let list = byEdge.get(ea.edgeKey);
          if (!list) {
            list = [];
            byEdge.set(ea.edgeKey, list);
          }
          list.push({ offset: ea.lateralOffset, totalW: ea.totalWidth, roadW: ea.roadWidth });
        }
      }
      let sharedEdgeCount = 0;
      for (const lanes of byEdge.values()) {
        if (lanes.length < 2) continue;
        sharedEdgeCount++;
        lanes.sort((a, b) => a.offset - b.offset);
        const usableHalfW = Math.max(2.1, lanes[0]!.roadW * 0.92) * 0.5;
        for (let i = 0; i < lanes.length; i++) {
          const cur = lanes[i]!;
          expect(Math.abs(cur.offset) + cur.totalW * 0.5).toBeLessThanOrEqual(usableHalfW + 1e-4);
          if (i > 0) {
            const prev = lanes[i - 1]!;
            expect(cur.offset - cur.totalW * 0.5).toBeGreaterThanOrEqual(prev.offset + prev.totalW * 0.5 - 1e-4);
          }
        }
      }
      expect(sharedEdgeCount).toBeGreaterThan(0);

      // 2. Audit EVERY pair of pipelines sharing ANY road node -> strictly separated Y layers >= 0.025u
      const nodeSets = pipes.map((p) => new Set(p.nodePath));
      for (let i = 0; i < pipes.length; i++) {
        for (let j = i + 1; j < pipes.length; j++) {
          let sharesNode = false;
          for (const nid of nodeSets[i]!) {
            if (nodeSets[j]!.has(nid)) {
              sharesNode = true;
              break;
            }
          }
          if (sharesNode) {
            expect(Math.abs(pipes[i]!.yOffset - pipes[j]!.yOffset)).toBeGreaterThanOrEqual(0.025);
          }
        }
      }

      // 3. Audit EVERY primary pipeline arrowhead alignment & finite samples
      for (const p of pipes) {
        expect(p.arrowhead).not.toBeNull();
        expect(p.origin).not.toBeNull();
        for (const s of p.samples) {
          expect(Number.isFinite(s.x)).toBe(true);
          expect(Number.isFinite(s.y)).toBe(true);
          expect(Number.isFinite(s.z)).toBe(true);
        }
      }

      // 4. Audit GPU buffer floats are 100% finite
      for (const child of renderer.group.children) {
        if ("geometry" in child && child.geometry) {
          const pos = (child.geometry as { getAttribute?: (n: string) => { array: Float32Array } | undefined }).getAttribute?.("position");
          if (pos) {
            for (let k = 0; k < pos.array.length; k++) {
              expect(Number.isFinite(pos.array[k])).toBe(true);
            }
          }
        }
      }
    } finally {
      renderer.dispose();
    }
  });

  it("clamps dusk luminosity boost cleanly across parchment daylight and nocturnal dusk modes without throwing", () => {
    const renderer = createTradePipelineRenderer();
    try {
      expect(typeof renderer.setDuskBoost).toBe("function");
      renderer.setDuskBoost?.(0);
      renderer.setDuskBoost?.(1);
      renderer.setDuskBoost?.(2.5);
      renderer.setDuskBoost?.(-1);
      renderer.setDuskBoost?.(Number.NaN);
      for (const child of renderer.group.children) {
        const mat = (child as { material?: { uniforms?: Record<string, { value: number }> } }).material;
        if (mat?.uniforms?.uDuskBoost) {
          expect(mat.uniforms.uDuskBoost.value).toBeGreaterThanOrEqual(0);
          expect(mat.uniforms.uDuskBoost.value).toBeLessThanOrEqual(1);
        }
      }
    } finally {
      renderer.dispose();
    }
  });

  it("fires a one-shot non-looping 2s policy pulse, honors reducedMotion, and toggles cool machine mode", () => {
    const graph = makeCrossRoadGraph();
    const renderer = createTradePipelineRenderer();
    try {
      const inputs: TradePipelineInput[] = [
        { id: "p-grain", fromSeat: "west", toSeat: "east", good: "grain", colorHex: COMMODITY_HEX.grain!, qty: 500 },
        { id: "p-wine", fromSeat: "north", toSeat: "south", good: "wine", colorHex: COMMODITY_HEX.wine!, qty: 400 },
      ];
      renderer.rebuild(graph, inputs, () => 0.11);

      const getPulseAttr = () => {
        for (const child of renderer.group.children) {
          const geo = (child as { geometry?: { getAttribute?: (n: string) => { array: Float32Array } | undefined } }).geometry;
          const attr = geo?.getAttribute?.("aPulse");
          if (attr) return attr.array;
        }
        return null;
      };

      // Initially all inactive (-1)
      expect(renderer.getActivePulseCount?.()).toBe(0);
      expect(Array.from(getPulseAttr()!).every((v) => v === -1)).toBe(true);

      // Trigger by { fromSeat }
      const hit = renderer.triggerPolicyFirePulse({ fromSeat: "west" });
      expect(hit).toBe(1);
      expect(renderer.getActivePulseCount?.()).toBe(1);

      // Advance 1.0s -> halfway traveling pulse (~0.5)
      renderer.animate(1.0, true, 1);
      const midArr = getPulseAttr()!;
      expect(midArr.some((v) => Math.abs(v - 0.5) < 0.02)).toBe(true);
      expect(midArr.some((v) => v === -1)).toBe(true); // unmatched corridor stays inactive

      // Advance another 1.05s -> strictly expired & reset to -1 (NEVER loops)
      renderer.animate(1.05, true, 1);
      expect(renderer.getActivePulseCount?.()).toBe(0);
      expect(Array.from(getPulseAttr()!).every((v) => v === -1)).toBe(true);

      // Reduced motion uses calm non-traveling value in [2..3] and expires at 400ms
      expect(renderer.triggerPolicyFirePulse("p-wine", { reducedMotion: true })).toBe(1);
      renderer.animate(0.2, true, 1);
      expect(Array.from(getPulseAttr()!).some((v) => v >= 2.4 && v <= 2.6)).toBe(true);
      renderer.animate(0.25, true, 1);
      expect(renderer.getActivePulseCount?.()).toBe(0);

      // Machine mode sets uMachineMode uniform cleanly
      renderer.setMachineMode(true);
      for (const child of renderer.group.children) {
        const mat = (child as { material?: { uniforms?: Record<string, { value: number }> } }).material;
        if (mat?.uniforms?.uMachineMode) expect(mat.uniforms.uMachineMode.value).toBe(1);
      }
      renderer.setMachineMode(false);
      for (const child of renderer.group.children) {
        const mat = (child as { material?: { uniforms?: Record<string, { value: number }> } }).material;
        if (mat?.uniforms?.uMachineMode) expect(mat.uniforms.uMachineMode.value).toBe(0);
      }
    } finally {
      renderer.dispose();
    }
  });

  it("preserves multiple policyRefs + policyOwnerSeat, dims unrelated routes on setFocusFilter, and clamps overview declutter", () => {
    const graph = makeCrossRoadGraph();
    const renderer = createTradePipelineRenderer();
    try {
      const inputs: TradePipelineInput[] = [
        {
          id: "p-grain",
          fromSeat: "west",
          toSeat: "east",
          policyOwnerSeat: "north",
          good: "grain",
          colorHex: COMMODITY_HEX.grain!,
          qty: 500,
          policyRefs: [
            { seat: "north", policyId: "auto-buy", name: "Auto Buy", firedToday: 3, refusedToday: 0 },
            { seat: "west", policyId: "export-cap", name: "Export Cap", firedToday: 1, refusedToday: 1 },
          ],
        },
        {
          id: "p-wine",
          fromSeat: "north",
          toSeat: "south",
          good: "wine",
          colorHex: COMMODITY_HEX.wine!,
          qty: 400,
        },
      ];
      const computed = renderer.rebuild(graph, inputs, () => 0.11);
      const grain = computed.find((c) => c.id === "p-grain")!;
      expect(grain.policyOwnerSeat).toBe("north");
      expect(grain.policyRefs).toHaveLength(2);
      expect(grain.policyRefs?.[0]?.policyId).toBe("auto-buy");
      expect(grain.policyRefs?.[1]?.refusedToday).toBe(1);

      const getMetaStates = () => {
        for (const child of renderer.group.children) {
          const geo = (child as { geometry?: { getAttribute?: (n: string) => { array: Float32Array } | undefined } }).geometry;
          const attr = geo?.getAttribute?.("aMeta");
          if (attr) {
            const states: number[] = [];
            for (let i = 2; i < attr.array.length; i += 4) states.push(attr.array[i]!);
            return states;
          }
        }
        return [];
      };

      // Focus single corridor -> matched=+1, unrelated=-1
      renderer.setFocusFilter({ corridorId: "p-grain" });
      const states1 = getMetaStates();
      expect(states1.includes(1)).toBe(true);
      expect(states1.includes(-1)).toBe(true);

      // Focus by policyOwnerSeat ("north") -> both grain (owner) and wine (fromSeat) match (+1, no -1)
      renderer.setFocusFilter({ seat: "north" });
      const states2 = getMetaStates();
      expect(states2.every((s) => s === 1)).toBe(true);

      // Clear focus filter -> all return to 0
      renderer.setFocusFilter(null);
      expect(getMetaStates().every((s) => s === 0)).toBe(true);

      // Overview declutter clamps cleanly to [0, 1]
      renderer.setOverviewDeclutter(50);
      renderer.setOverviewDeclutter(500);
      renderer.setOverviewDeclutter(Number.NaN);
      for (const child of renderer.group.children) {
        const mat = (child as { material?: { uniforms?: Record<string, { value: number }> } }).material;
        if (mat?.uniforms?.uDeclutter) {
          expect(mat.uniforms.uDeclutter.value).toBeGreaterThanOrEqual(0);
          expect(mat.uniforms.uDeclutter.value).toBeLessThanOrEqual(1);
        }
      }
    } finally {
      renderer.dispose();
    }
  });
});

describe("Signal Channel Grammar — 5 Distinctive 3D & HUD Channels", () => {
  it("defines 5 strictly distinct channels with unique colors, cadences, packets, endpoints, dash patterns, and icons", () => {
    expect(SIGNAL_CHANNEL_SPECS).toHaveLength(5);
    const ids = new Set(SIGNAL_CHANNEL_SPECS.map((s) => s.id));
    expect(ids).toEqual(new Set<SignalChannelId>(["direct", "order", "market", "trader", "self"]));

    // Every channel must be immediately distinguishable without relying on color alone
    expect(new Set(SIGNAL_CHANNEL_SPECS.map((s) => s.colorHex)).size).toBe(5);
    expect(new Set(SIGNAL_CHANNEL_SPECS.map((s) => s.colorCss)).size).toBe(5);
    expect(new Set(SIGNAL_CHANNEL_SPECS.map((s) => s.cadence)).size).toBe(5);
    expect(new Set(SIGNAL_CHANNEL_SPECS.map((s) => s.packetKind)).size).toBe(5);
    expect(new Set(SIGNAL_CHANNEL_SPECS.map((s) => s.endpointMarker)).size).toBe(5);
    expect(new Set(SIGNAL_CHANNEL_SPECS.map((s) => s.packetSpeed)).size).toBe(5);
    expect(new Set(SIGNAL_CHANNEL_SPECS.map((s) => s.swatchLabel)).size).toBe(5);
    expect(new Set(SIGNAL_CHANNEL_SPECS.map((s) => s.swatchGlyph)).size).toBe(5);
    expect(new Set(SIGNAL_CHANNEL_SPECS.map((s) => s.icon)).size).toBe(5);
    expect(new Set(SIGNAL_CHANNEL_SPECS.map((s) => s.iconPath)).size).toBe(5);

    // Verify exact Opus R1 channel speeds
    expect(SIGNAL_CHANNEL_SPEC_BY_ID.direct.packetSpeed).toBe(1.0);
    expect(SIGNAL_CHANNEL_SPEC_BY_ID.trader.packetSpeed).toBe(0.8);
    expect(SIGNAL_CHANNEL_SPEC_BY_ID.market.packetSpeed).toBe(0.6);
    expect(SIGNAL_CHANNEL_SPEC_BY_ID.market.dwellSec).toBe(0.25);
    expect(SIGNAL_CHANNEL_SPEC_BY_ID.self.packetSpeed).toBe(0.5);
    expect(SIGNAL_CHANNEL_SPEC_BY_ID.order.packetSpeed).toBe(0.35);

    // All 4 elevated arc channels occupy strictly distinct altitude bands AND strictly distinct dash patterns (grayscale-separable!)
    const arcSpecs = SIGNAL_CHANNEL_SPECS.filter((s) => s.id !== "self");
    expect(new Set(arcSpecs.map((s) => s.baseY)).size).toBe(4);
    expect(new Set(arcSpecs.map((s) => s.minApex)).size).toBe(4);
    expect(new Set(arcSpecs.map((s) => s.maxApex)).size).toBe(4);
    expect(new Set(arcSpecs.map((s) => s.strokeDasharray)).size).toBe(4);
    expect(SIGNAL_CHANNEL_SPEC_BY_ID.direct.strokeDasharray).toBe("none");
    expect(SIGNAL_CHANNEL_SPEC_BY_ID.order.strokeDasharray.split(" ")).toHaveLength(4);
    const [marketDot, marketGap] = SIGNAL_CHANNEL_SPEC_BY_ID.market.strokeDasharray.split(" ").map(Number);
    expect(marketDot!).toBeLessThan(marketGap!);
    expect(SIGNAL_CHANNEL_SPEC_BY_ID.trader.strokeDasharray.split(" ")).toHaveLength(2);
    expect(SIGNAL_CHANNEL_SPEC_BY_ID.direct.minApex).toBeGreaterThan(SIGNAL_CHANNEL_SPEC_BY_ID.order.minApex);
    expect(SIGNAL_CHANNEL_SPEC_BY_ID.order.minApex).toBeGreaterThan(SIGNAL_CHANNEL_SPEC_BY_ID.market.minApex);
    expect(SIGNAL_CHANNEL_SPEC_BY_ID.market.minApex).toBeGreaterThan(SIGNAL_CHANNEL_SPEC_BY_ID.trader.minApex);
  });

  it("maps raw SignalEdgeKind values accurately including aliases, library import accent and broken vermilion override", () => {
    expect(resolveSignalChannelId("signal")).toBe("direct");
    expect(resolveSignalChannelId(undefined)).toBe("direct");
    expect(resolveSignalChannelId("import")).toBe("direct");
    expect(resolveSignalChannelId("market")).toBe("market");
    expect(resolveSignalChannelId("order")).toBe("order");
    expect(resolveSignalChannelId("castle")).toBe("order");
    expect(resolveSignalChannelId("trader")).toBe("trader");
    expect(resolveSignalChannelId("harbor")).toBe("trader");
    expect(resolveSignalChannelId("self")).toBe("self");

    expect(resolveSignalChannelColor("import", false)).toBe(SIGNAL_IMPORT_COLOR_HEX);
    expect(resolveSignalChannelCss("import", false)).toBe(SIGNAL_IMPORT_COLOR_CSS);
    expect(resolveSignalChannelColor("market", true)).toBe(SIGNAL_BROKEN_COLOR_HEX);
    expect(resolveSignalChannelCss("order", true)).toBe(SIGNAL_BROKEN_COLOR_CSS);
    expect(resolveSignalChannelColor("signal", false)).toBe(SIGNAL_CHANNEL_SPEC_BY_ID.direct.colorHex);
  });

  it("filters accurately across legacy modes, individual channels, 2-arg map/set overloads, and custom overrides", () => {
    // Legacy modes
    expect(matchesSignalChannelFilter("signal", "all")).toBe(true);
    expect(matchesSignalChannelFilter("trader", "all")).toBe(true);
    expect(matchesSignalChannelFilter("self", "all")).toBe(true);

    expect(matchesSignalChannelFilter("signal", "direct")).toBe(true);
    expect(matchesSignalChannelFilter("import", "direct")).toBe(true);
    expect(matchesSignalChannelFilter("market", "direct")).toBe(false);
    expect(matchesSignalChannelFilter("order", "direct")).toBe(false);
    expect(matchesSignalChannelFilter("trader", "direct")).toBe(false);
    expect(matchesSignalChannelFilter("self", "direct")).toBe(false);

    expect(matchesSignalChannelFilter("market", "market")).toBe(true);
    expect(matchesSignalChannelFilter("order", "market")).toBe(true);
    expect(matchesSignalChannelFilter("trader", "market")).toBe(true);
    expect(matchesSignalChannelFilter("signal", "market")).toBe(false);
    expect(matchesSignalChannelFilter("import", "market")).toBe(false);

    // Individual channel IDs
    expect(matchesSignalChannelFilter("order", "order")).toBe(true);
    expect(matchesSignalChannelFilter("trader", "order")).toBe(false);
    expect(matchesSignalChannelFilter("trader", "trader")).toBe(true);
    expect(matchesSignalChannelFilter("market", "trader")).toBe(false);
    expect(matchesSignalChannelFilter("self", "self")).toBe(true);
    expect(matchesSignalChannelFilter("signal", "self")).toBe(false);

    // 2-arg map/set overloads (matches motion.ts calling convention!)
    const mapFilter = { market: false, order: true };
    expect(matchesSignalChannelFilter("market", mapFilter)).toBe(false);
    expect(matchesSignalChannelFilter("order", mapFilter)).toBe(true);
    expect(matchesSignalChannelFilter("signal", mapFilter)).toBe(true);
    expect(matchesSignalChannelFilter("market", "all", mapFilter)).toBe(false);
    expect(matchesSignalChannelFilter("order", "direct", mapFilter)).toBe(true);

    const setFilter = new Set<SignalChannelId>(["direct", "trader"]);
    expect(matchesSignalChannelFilter("import", setFilter)).toBe(true);
    expect(matchesSignalChannelFilter("trader", setFilter)).toBe(true);
    expect(matchesSignalChannelFilter("market", setFilter)).toBe(false);
    expect(matchesSignalChannelFilter("self", setFilter)).toBe(false);
    expect(matchesSignalChannelFilter("import", "all", setFilter)).toBe(true);
    expect(matchesSignalChannelFilter("market", "all", setFilter)).toBe(false);
  });

  it("renders elevated distinctive signal channels, doubles segments & packets in cinema_4k, and supports setFocusSeats", () => {
    const frame = generateSyntheticResearchFrame(24, 12);
    const seats = frame.agents.map((a) => a.seat);
    const graph = buildCityRoadGraph(seats, 42);
    const assets = createAssetRegistry();
    const motion = createCityMotion(makeStubMaterials(), assets);

    try {
      motion.rebuild(graph, frame, { ...DEFAULT_OBSERVATORY_STATE, day: 24, view: "signals" });
      const interactiveCounts = motion.getOverlayCounts();
      expect(interactiveCounts.signalsEdgesDrawn).toBeGreaterThan(0);
      expect(interactiveCounts.segments).toBeGreaterThan(0);
      expect(motion.getInstanceCount()).toBeGreaterThan(interactiveCounts.segments);

      // Animate spire collars, market dwell pings & channel packets cleanly
      motion.animate(0.25, false, 1);
      motion.animate(0.25, true, 2);

      // Studio tier
      expect(typeof motion.setRenderTier).toBe("function");
      motion.setRenderTier?.("studio");
      const studioCounts = motion.getOverlayCounts();
      expect(studioCounts.segments).toBeGreaterThanOrEqual(interactiveCounts.segments);

      // Cinema 4K tier doubles BOTH ribbon tessellation AND packet count
      motion.setRenderTier?.("cinema_4k");
      const cinemaCounts = motion.getOverlayCounts();
      expect(cinemaCounts.segments).toBeGreaterThan(interactiveCounts.segments * 1.5);
      expect(cinemaCounts.arrows).toBeGreaterThanOrEqual(interactiveCounts.arrows);

      // Return to interactive tier cleanly
      motion.setRenderTier?.("interactive");
      const backCounts = motion.getOverlayCounts();
      expect(backCounts.segments).toBe(interactiveCounts.segments);

      // Focus seats API dims non-focused channels & boosts focused edge tessellation
      expect(typeof motion.setFocusSeats).toBe("function");
      motion.setFocusSeats?.(new Set([seats[0]!]), 0.15);
      const focusedCounts = motion.getOverlayCounts();
      expect(focusedCounts.segments).toBeGreaterThan(0);
      motion.setFocusSeats?.(null);
      expect(motion.getOverlayCounts().segments).toBe(interactiveCounts.segments);
    } finally {
      motion.dispose();
    }
  });
});
