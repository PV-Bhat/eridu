import {
  BoxGeometry, Color, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Raycaster,
} from "three";
import { getAgentColorIdentity } from "./avatar-mannequin";
import { Masonry } from "./masonry";
import type { ObservatoryState, ResearchDayFrame } from "./types";

export const defaults = {
  columns: true, citadel: false, logarithmic: false, signals: true,
  trade: false, policies: false, sleep: false, pawns: true, walkers: true, carts: true,
};
export type Layers = typeof defaults;
export function showsColumns(s:ObservatoryState) {
  return s.view==="score" || (s.view==="custom" && (s.layers??defaults).columns);
}
export function readLayers(query:URLSearchParams):Layers {
  const values = query.get("layers")?.split(",");
  if(!values)return defaults;
  return Object.fromEntries(Object.keys(defaults).map(key=>[key,values.includes(key)])) as Layers;
}
export function scaled(value:number, peak:number, log:boolean) {
  if(!(peak>0) || !(value>0))return 0;
  return log ? Math.log1p(value)/Math.log1p(peak) : value/peak;
}
// The Citadel shares the first district interval. Beyond the peak we
// compress each doubling into one additional course of the monument.
export function cityHeight(total:number, peak:number, log:boolean) {
  if(!(peak>0) || total<=peak)return 74*scaled(total,peak,log);
  return 74+10*Math.log2(total/peak);
}
export type Site = {x:number;z:number;width:number};
export function createScoreColumns(){
  const group=new Group();
  group.name="Recorded wealth · district columns";
  group.visible=false;
  const shaft=new BoxGeometry(1,1,1).translate(0,.5,0);
  const brass=0xe6b35c, marble=0xffefca, ink=0x32353c;
  // Build the cornice in world-height units so a tiny value never
  // acquires a giant roof. The top of the shaft is the data mark.
  const capital=new Masonry();
  capital.box(0,0,0,1.08,.22,1.08,ink);
  capital.box(0,.22,0,1.16,.22,1.16,brass);
  capital.box(0,.44,0,1.09,.24,1.09,marble);
  capital.box(0,.68,0,.91,.11,.91,ink);
  capital.box(0,.79,0,.67,.085,.67,brass);
  const plinth=new Masonry();
  plinth.box(0,0,0,1.32,.37,1.32,ink);
  plinth.box(0,.37,0,1.2,.23,1.2,marble);
  plinth.box(0,.6,0,1.12,.15,1.12,brass);
  const trim=new Masonry();
  for(const x of [-.483,.483])for(const z of [-.483,.483])
    trim.box(x,0,z,.056,1,.056,brass);
  // Three flutes on each elevation catch light when a cap is viewed
  // almost edge-on. The unbroken shaft remains the quantitative mark.
  for(const s of [-1,1])for(const offset of [-.25,0,.25]){
    trim.box(.501*s,0,offset,.008,1,.012,0xd7ac64);
    trim.box(offset,0,.501*s,.012,1,.008,0xd7ac64);
  }
  const pigment = new MeshStandardMaterial({roughness:.55,metalness:.06});
  const gilt = new MeshStandardMaterial({vertexColors:true,metalness:.3,roughness:.4});
  const capacity=256;
  const pillars=new InstancedMesh(shaft,pigment,capacity);
  const caps=new InstancedMesh(capital.geometry(),gilt,capacity);
  const feet=new InstancedMesh(plinth.geometry(),gilt,capacity);
  const bands=new InstancedMesh(trim.geometry(),gilt,capacity);
  const courses=new InstancedMesh(capital.geometry(),gilt,32);
  const meshes=[pillars,caps,feet,bands,courses];
  for(const mesh of meshes){ mesh.frustumCulled=false; mesh.count=0; group.add(mesh); }
  const matrix=new Matrix4(), color=new Color();
  type Column = Site & {seat:string;value:number;height:number;target:number;hex:number;top:number};
  const markers=new Map<string,Column>();
  let rows:Column[]=[],source="",elapsed=0;
  function paint(){
    let i=0,steps=0;
    for(const row of rows){
      const {x,z,width:w,height:h}=row;
      matrix.makeScale(w,1,w).setPosition(x,.25,z);
      feet.setMatrixAt(i,matrix);
      matrix.setPosition(x,1+h,z);
      caps.setMatrixAt(i,matrix);
      if(row.seat==="castle")for(let y=74;y<h-.5 && steps<32;y+=10){
        matrix.makeScale(w*.92,.66,w*.92).setPosition(x,1+y,z);
        courses.setMatrixAt(steps++,matrix);
      }
      matrix.makeScale(w,Math.max(.001,h),w).setPosition(x,1,z);
      pillars.setMatrixAt(i,matrix);
      bands.setMatrixAt(i,matrix);
      row.top=h+2.6;
      i++;
    }
    for(const mesh of meshes){mesh.count=mesh===courses?steps:i;mesh.instanceMatrix.needsUpdate=true;mesh.boundingSphere=null;}
  }
  function update(frame:ResearchDayFrame,state:ObservatoryState,sites:Map<string,Site>){
    const layers=state.layers??defaults;
    const max=Math.max(0,...frame.agents.map(a=>a.wealth));
    rows=[];
    function append(seat:string,value:number,target:number,hex:number){
      const site=sites.get(seat);
      if(!site || rows.length===capacity)return;
      const previous=source===frame.sourceId?markers.get(seat):undefined;
      const row={...site,seat,value,target,hex,height:previous?.height??target,top:0};
      pillars.setColorAt(rows.length,color.setHex(hex));
      rows.push(row);
    }
    if(showsColumns(state)){
      frame.agents.forEach((a,i)=>{
        const house=getAgentColorIdentity(a.seat,a.index??i);
        append(a.seat,a.wealth,74*scaled(a.wealth,max,layers.logarithmic),Number.parseInt(house.baseHex.slice(1),16));
      });
    }
    if(layers.citadel && (state.view==="score"||state.view==="custom"))
      append("castle",frame.score,cityHeight(frame.score,max,layers.logarithmic),0xb76528);
    source=frame.sourceId;
    markers.clear();
    rows.forEach(row=>markers.set(row.seat,row));
    if(pillars.instanceColor)pillars.instanceColor.needsUpdate=true;
    group.visible=rows.length>0;
    elapsed=0;
    paint();
  }
  function animate(dt:number){
    if(!rows.length || elapsed>=.26)return false;
    const fraction=Math.min(1,dt/(.26-elapsed));
    elapsed+=dt;
    let changed=false;
    for(const row of rows)if(row.height!==row.target){
      row.height+=(row.target-row.height)*(1-(1-fraction)**2);
      changed=true;
    }
    if(changed)paint();
    return changed;
  }
  function hit(ray:Raycaster){
    if(!rows.length)return null;
    const nearest=ray.intersectObjects([pillars,caps,feet],false)[0];
    return nearest?.instanceId==null?null:rows[nearest.instanceId]?.seat??null;
  }
  return {group,markers,animate,update,hit,dispose(){
    for(const mesh of meshes){mesh.geometry.dispose();mesh.dispose();}
    pigment.dispose();gilt.dispose();
  }};
}
