import { describe, expect, it } from "vitest";
import {
  BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Frustum, Group,
  InstancedMesh, Matrix4, MeshBasicMaterial, PerspectiveCamera,
} from "three";
import { cityVisibility, partition, stageTiles, tileSurface } from "./city-visibility";

describe("Camera submission", () => {
  const camera = new PerspectiveCamera(65,1,1,100);
  it.each([false,true])("keeps crossing faces and restores the entire terrain for shadow and split views (worker=%s)", (worker) => {
    const geo = new BufferGeometry();
    geo.setAttribute("position",new Float32BufferAttribute([
      -50,0,-10, 0,1,-10, 0,0,-10,
      50,1,-10, 51,0,-10, 50,0,-10,
    ],3));
    if(worker){
      const transfer:ArrayBuffer[]=[];
      const tiles=partition(geo,10,transfer);
      stageTiles(geo,structuredClone(tiles,{transfer}));
      expect(tiles.ids.byteLength).toBe(0);
    }
    const submit=tileSurface(geo,10);
    submit(new Frustum().setFromProjectionMatrix(camera.projectionMatrix));
    expect(geo.drawRange.count).toBe(3);
    expect([...geo.index!.array.slice(0,3)]).toEqual([0,1,2]);
    geo.index!.clearUpdateRanges(); // Simulate the renderer consuming the first upload.
    submit(null);
    expect(geo.index!.updateRanges).toEqual([{start:3,count:3}]);
    const version=geo.index!.version;
    submit(new Frustum().setFromProjectionMatrix(camera.projectionMatrix));
    expect(geo.index!.version).toBe(version);
    expect(geo.drawRange.count).toBe(3);
    submit(null);
    expect(geo.drawRange.count).toBe(6);
    expect([...geo.index!.array]).toEqual([0,1,2,3,4,5]);
  });

  it("retains shipment colors and stable pick slots even after a failed frame", () => {
    const group=new Group();
    const carts=new InstancedMesh(new BoxGeometry(),new MeshBasicMaterial(),6);
    carts.name="LeveledCartL9Body";
    for(let i=0;i<6;i++) {
      carts.setMatrixAt(i,new Matrix4().makeTranslation(i%2===0?90:i,0,-10));
      carts.setColorAt(i,new Color(i/6,.5,.5));
    }
    const before=carts.instanceMatrix.array.slice();
    const colors=carts.instanceColor!.array.slice();
    group.add(carts);
    const paint=cityVisibility([group]);
    expect(()=>paint(camera,true,()=>{
      expect(carts.count).toBe(3);
      expect(carts.instanceMatrix.array[12]).toBe(1);
      expect(carts.instanceColor!.array[0]).toBe(colors[3]);
      throw Error("canvas");
    })).toThrow("canvas");
    paint(camera,false,()=>{
      expect(carts.count).toBe(6);
      expect(carts.instanceMatrix.array).toEqual(before);
      expect(carts.instanceColor!.array).toEqual(colors);
    });
  });
});
