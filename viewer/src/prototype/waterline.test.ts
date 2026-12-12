import { expect, it } from "vitest";
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, Texture } from "three";
import { createActorBatch } from "./actor-batch";
import { buildCityRoadGraph, seedOf, riverCenterX, riverHalfWidth } from "./grid";
import { plantCourtyards, settlementStage } from "./riverfront";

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

it("keeps urban infill outside the river channel and preserves the road graph",()=>{
  const graph=buildCityRoadGraph(Array.from({length:20},(_,i)=>"S"+i),seedOf("astra-castle-n20-01"));
  const count=graph.roadSegments.length;
  expect(settlementStage(209)).toBe(0);
  expect(settlementStage(72435)).toBe(3);
  const land=plantCourtyards(graph,[],3);
  const pos=land.getAttribute("position");
  expect(pos.count).toBeGreaterThan(0);
  let minBank=Infinity;
  for(let i=0;i<pos.count;i++){
    const z=pos.getZ(i);
    minBank=Math.min(minBank,Math.abs(pos.getX(i)-riverCenterX(z))-riverHalfWidth(z));
  }
  expect(minBank).toBeGreaterThan(0);
  expect(graph.roadSegments.length).toBe(count);
  land.dispose();
});
