import { expect, it } from "vitest";
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, Texture } from "three";
import { createActorBatch } from "./actor-batch";
import { buildCityRoadGraph, seedOf, riverCenterX, riverHalfWidth, worldPlanFor } from "./grid";
import {
  buildPromenade,
  isInsideRiverfrontPromenadeBand,
  plantCourtyards,
  quayStations,
  RIVERFRONT_FOUNTAIN_CLEARANCE,
  settlementStage,
} from "./riverfront";

it("keeps waterline alpha per vessel and does not merge separate layers",()=>{
  const root=new Group();
  const map=new Texture(), geometry=new BoxGeometry();
  const make=(opacity:number,order:number)=>{
    const material=new MeshBasicMaterial({transparent:true,map,depthWrite:false,polygonOffset:true,opacity});
    const mesh=new Mesh(geometry,material);
    mesh.renderOrder=order;
    root.add(mesh);
    return mesh;
  };
  const a=make(.3,2),b=make(.6,2),outlier=make(.5,4);
  const batch=createActorBatch(root);
  batch.sync(true);
  const mesh=root.children.find(x=>x instanceof InstancedMesh) as InstancedMesh;
  expect(mesh.renderOrder).toBe(2);
  expect(mesh.count).toBe(2);
  expect(outlier.layers.isEnabled(0)).toBe(true);
  expect(mesh.instanceColor?.getX(0)).toBeCloseTo(.3);
  expect(mesh.instanceColor?.getX(1)).toBeCloseTo(.6);
  a.visible=false;
  b.material.opacity=.2;
  batch.sync(true);
  expect(mesh.count).toBe(1);
  expect(mesh.instanceColor?.getX(0)).toBeCloseTo(.2);
  batch.dispose();
  expect(a.layers.isEnabled(0)).toBe(true);
  expect(root.children).toHaveLength(3);
  map.dispose();
  geometry.dispose();
  for(const o of [a,b,outlier])o.material.dispose();
});

it("keeps cultivated floodplain outside the river channel, omits synthetic infill boxes, and preserves the road graph",()=>{
  const graph=buildCityRoadGraph(Array.from({length:20},(_,i)=>"S"+i),seedOf("astra-castle-n20-01"));
  const count=graph.roadSegments.length;
  expect(settlementStage(209)).toBe(0);
  expect(settlementStage(72435)).toBe(3);
  const plots: Array<{species: "cypress" | "olive"; x: number; y: number; z: number; height: number}> = [];
  const land=plantCourtyards(graph,[],3,undefined,undefined,plots);
  const pos=land.getAttribute("position");
  expect(pos.count).toBeGreaterThan(0);
  let minBank=Infinity;
  let maxY=-Infinity;
  for(let i=0;i<pos.count;i++){
    const z=pos.getZ(i);
    minBank=Math.min(minBank,Math.abs(pos.getX(i)-riverCenterX(z))-riverHalfWidth(z));
    maxY=Math.max(maxY,pos.getY(i));
  }
  expect(minBank).toBeGreaterThan(0);
  // Cultivated floodplain fields & walls stay low (no tall synthetic red/blue box infill warehouses).
  expect(maxY).toBeLessThan(3.0);
  // Cypress & olive trees keep realistic architectural proportions (no 12m needle spires).
  for(const p of plots) expect(p.height).toBeLessThanOrEqual(5.5);
  expect(graph.roadSegments.length).toBe(count);
  land.dispose();
});

it("enforces >= 4.8m clearance between waterfront fountains and riverfront promenade walls, planters, cypresses & amphorae", () => {
  const graph = buildCityRoadGraph(Array.from({ length: 20 }, (_, i) => "S" + i), seedOf("astra-castle-n20-02"));
  const plan = worldPlanFor(graph);
  const stations = quayStations(graph, plan);
  expect(stations.length).toBeGreaterThan(0);

  // Every quay station's planter (3.65m), retaining wall / cypress / amphora spine (5.48m),
  // and legacy bridgehead fountain offset (5.5m) MUST be rejected by `isInsideRiverfrontPromenadeBand`!
  let checkedMidCanal = 0;
  for (const st of stations) {
    const wallX = riverCenterX(st.z) + st.side * (riverHalfWidth(st.z) + 5.48);
    const planterX = riverCenterX(st.z) + st.side * (riverHalfWidth(st.z) + 3.65);
    const legacyFountainX = riverCenterX(st.z) - riverHalfWidth(st.z) - 5.5;
    expect(isInsideRiverfrontPromenadeBand(wallX, st.z, RIVERFRONT_FOUNTAIN_CLEARANCE, plan)).toBe(true);
    expect(isInsideRiverfrontPromenadeBand(planterX, st.z, RIVERFRONT_FOUNTAIN_CLEARANCE, plan)).toBe(true);
    expect(isInsideRiverfrontPromenadeBand(legacyFountainX, st.z, RIVERFRONT_FOUNTAIN_CLEARANCE, plan)).toBe(true);

    // Outside the coastal seafront quay apron, a spot >= 4.8m past the retaining wall spine is clear.
    const clearX = riverCenterX(st.z) + st.side * (riverHalfWidth(st.z) + 5.48 + RIVERFRONT_FOUNTAIN_CLEARANCE + 0.1);
    const inSeafrontApron = plan.kind === "coastal" && st.z >= plan.seafrontZ - 9.0 - RIVERFRONT_FOUNTAIN_CLEARANCE;
    if (!inSeafrontApron) {
      expect(isInsideRiverfrontPromenadeBand(clearX, st.z, RIVERFRONT_FOUNTAIN_CLEARANCE, plan)).toBe(false);
      checkedMidCanal++;
    } else {
      expect(isInsideRiverfrontPromenadeBand(clearX, st.z, RIVERFRONT_FOUNTAIN_CLEARANCE, plan)).toBe(true);
    }
    expect(Math.abs(clearX - wallX)).toBeGreaterThanOrEqual(RIVERFRONT_FOUNTAIN_CLEARANCE);
  }
  expect(checkedMidCanal).toBeGreaterThan(0);

  // Defense-in-depth: `buildPromenade` with an explicit fountain exclusion clears all cypress/olive plantings within 4.8m.
  const probe = stations[Math.floor(stations.length / 2)]!;
  const exclX = riverCenterX(probe.z) + probe.side * (riverHalfWidth(probe.z) + 5.48);
  const prom = buildPromenade(graph, [], 3, 11, undefined, false, false, [
    { x: exclX, z: probe.z, r: RIVERFRONT_FOUNTAIN_CLEARANCE },
  ]);
  for (const tree of prom.plantings) {
    expect(Math.hypot(tree.x - exclX, tree.z - probe.z)).toBeGreaterThanOrEqual(RIVERFRONT_FOUNTAIN_CLEARANCE - 0.01);
  }
  prom.masonry.dispose();
  prom.fabric.dispose();
});
