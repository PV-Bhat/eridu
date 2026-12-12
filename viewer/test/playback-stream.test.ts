import {afterEach,expect,it,vi} from "vitest";
import {BatchedMesh, BoxGeometry, Color, Group, Matrix4, Mesh, MeshStandardMaterial, SphereGeometry} from "three";
import {createActorBatch} from "../src/prototype/actor-batch";
import {workerChannel} from "../src/prototype/worker-channel";
import {buildUnifiedRoadGeometries} from "../src/prototype/road-mesh";
import {packRoads,unpackRoads} from "../src/prototype/road-stream";
import {buildCityRoadGraph} from "../src/prototype/grid";

afterEach(()=>vi.unstubAllGlobals());

it("keeps every curb, junction and rail byte-identical across worker ownership",()=>{
  const graph=buildCityRoadGraph(["A","B","C"],42);
  const city=buildUnifiedRoadGeometries(graph.roadNodes,graph.roadSegments);
  const transfer:ArrayBuffer[]=[];
  const data=packRoads(city,transfer);
  const original=city.rails.getAttribute("position").array.slice();
  const copy=unpackRoads(structuredClone(data,{transfer}));
  expect(data.rails.pos.byteLength).toBe(0);
  expect(copy.rails.getAttribute("position").array).toEqual(original);
  expect(copy.curb.boundingSphere).toEqual(city.curb.boundingSphere);
  expect(copy.avenueLights).toEqual(city.avenueLights);
  expect(copy.segmentTrims).toEqual(city.segmentTrims);
});

it("resolves only the matching day and releases all pending work on worker failure",async()=>{
  vi.stubGlobal("Worker",class {});
  const worker={postMessage:vi.fn(),terminate:vi.fn()} as unknown as Worker;
  const stream=workerChannel<number,number>(()=>worker);
  const a=stream.submit(5),b=stream.submit(6);
  worker.onmessage!(new MessageEvent("message",{data:{id:2,result:60}}));
  worker.onmessageerror!(new MessageEvent("error"));
  expect(await b).toBe(60);
  expect(await a).toBeNull();
  expect(await stream.submit(7)).toBeNull();
  expect(worker.terminate).toHaveBeenCalledOnce();
});

it("preserves shapes, joint transforms and ownership through the multi-draw path",()=>{
  const root=new Group(),arm=new Group();
  const a=new Mesh(new BoxGeometry(),new MeshStandardMaterial({color:0x1862ab}));
  const b=new Mesh(new SphereGeometry(),new MeshStandardMaterial({color:0xe54622}));
  root.add(arm);
  arm.add(a,b);
  arm.position.set(1,2,3);
  b.position.set(4,5,6);
  const actors=createActorBatch(root,true);
  actors.sync(true);
  const mesh=root.children.find(c=>c instanceof BatchedMesh)!;
  const m=new Matrix4(),tint=new Color();
  mesh.getMatrixAt(1,m);
  mesh.getColorAt(0,tint);
  expect(m.elements.slice(12,15)).toEqual([5,7,9]);
  expect(tint.getHex()).toBe(0x1862ab);
  arm.visible=false;
  actors.sync(true);
  expect(mesh.getVisibleAt(1)).toBe(false);
  actors.dispose();
  expect(root.children).toEqual([arm]);
  expect(b.layers.isEnabled(0)).toBe(true);
  for(const p of [a,b]){p.material.dispose();p.geometry.dispose()}
});
