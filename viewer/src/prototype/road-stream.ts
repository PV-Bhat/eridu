import {partition,stageTiles,type SurfaceTiles} from "./city-visibility";
import {BufferAttribute,BufferGeometry,Sphere,Vector3} from "three";
import type {UnifiedRoadGeometries,UnifiedRoadNode,UnifiedRoadSegment} from "./road-mesh";

export interface RoadJob {
  nodes:readonly UnifiedRoadNode[];
  streets:readonly UnifiedRoadSegment[];
  arteries:readonly UnifiedRoadSegment[];
}
const channels=["highway","local","lane","junction","curb","rails","roadsideAccents","bastionAccents"] as const;
type Surface=typeof channels[number];
type Channel={pos:Float32Array;norm:Float32Array;uv:Float32Array;sphere:number[];tiles?:SurfaceTiles};
export type RoadPacket=Omit<UnifiedRoadGeometries,Surface>&Record<Surface,Channel>;

export function packRoads(source:UnifiedRoadGeometries,transfer:ArrayBuffer[]):RoadPacket{
  const {avenueLights,nodeRadii,segmentTrims}=source;
  const result={avenueLights,nodeRadii,segmentTrims} as RoadPacket;
  for(const key of channels){
    const g=source[key],sphere=g.boundingSphere!;
    const pos=g.getAttribute("position").array as Float32Array;
    const norm=g.getAttribute("normal").array as Float32Array;
    const uv=g.getAttribute("uv").array as Float32Array;
    transfer.push(pos.buffer as ArrayBuffer,norm.buffer as ArrayBuffer,uv.buffer as ArrayBuffer);
    const span=key==="curb"||key==="rails"?28:key==="local"||key==="roadsideAccents"?32:0;
    const tiles=span?partition(g,span,transfer):undefined;
    result[key]={pos,norm,uv,tiles,sphere:[...sphere.center.toArray(),sphere.radius]};
  }
  return result;
}
export function unpackRoads(data:RoadPacket):UnifiedRoadGeometries{
  const {avenueLights,nodeRadii,segmentTrims}=data;
  const result={avenueLights,nodeRadii,segmentTrims} as UnifiedRoadGeometries;
  for(const key of channels){
    const {pos,norm,uv,sphere}=data[key],g=new BufferGeometry();
    g.setAttribute("position",new BufferAttribute(pos,3));
    g.setAttribute("normal",new BufferAttribute(norm,3));
    g.setAttribute("uv",new BufferAttribute(uv,2));
    g.boundingSphere=new Sphere(new Vector3().fromArray(sphere),sphere[3]);
    const tiles=data[key].tiles;
    if(tiles)stageTiles(g,tiles);
    result[key]=g;
  }
  return result;
}
