import { coastalPlan, coastGrowth, getActiveWorldPlan, valleyPlan, type WorldPlan } from "./world-plan";
import { worldPlanFor } from "./grid";
import {partition,stageTiles} from "./city-visibility";
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Float32BufferAttribute,
  CylinderGeometry, ExtrudeGeometry, Shape, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Points, ShaderMaterial, PlaneGeometry, type Material, type Ray,
} from "three";
import { mergeAttributes } from "three/addons/utils/BufferGeometryUtils.js";
import { MeshComposer } from "./assets/builder";
import { type CityRoadGraph } from "./grid";
import type { BuildingRoadFootprint, HarborBerthAnchor, HarborPharosAnchor } from "./architecture";
import type { InfoView, MachineEraVisualState } from "./types";
import { CURB_TOP_Y, type AvenueLight } from "./road-mesh";

import { Masonry, parcelSeed, type Point } from "./masonry";
import type { AssetRegistry } from "./assets/types";
import type { ObservatoryMaterials } from "./materials";
import { createGroves, type Planting, type ShrubPlanting } from "./groves";
import { createPorters } from "./street-life";
import { crane, portFurniture, roofLife, createFountains } from "./city-craft";
const tau = Math.PI * 2;
const stone = 0xe6d9bf, coping = 0xf2e8d4, cedar = 0x824129, bronze = 0x503635, gold = 0x9a7838;
const travertine = 0xe6d9bf, travertineMid = 0xd8c6a6, travertineDark = 0xbca988;
const romanBrick = 0xa9604a, terracotta = 0xb9573a, verdigris = 0x5d7e6c, lapisBand = 0x2e4c8a, limestoneRock = 0xb9ae98;
const silk = [0x8f3a2e,0x8d6c44,0xa8763c,0x9c4632,0x7c4a32];

type Park=Masonry & {plots?:Planting[]; shrubs?:ShrubPlanting[]};
function cypress(m:Park,x:number,y:number,z:number,h:number) {
  (m.plots??=[]).push({species:"cypress",x,y,z,height:h});
}
function olive(m:Park,x:number,y:number,z:number,h:number,small=false){
  (m.plots??=[]).push({species:"olive",x,y,z,height:h*(small?.91:1.04)});
}
function palm(m:Masonry,x:number,y:number,z:number,h:number) {
  const phase=x*11.3+z;
  m.taper(x,y,z,.23,.145,h,0x846248,8);
  for(let k=1;k<=10;k++) {
    const r=.24-k*.008;
    m.taper(x,y+h*k/11,z,r,r+.027,.095,0xb28b61,6);
  }
  m.taper(x,y+h-.75,z,.16,.38,.76,0x674428);
  for(let j=0;j<21;j++) {
    const start=m.positions.length;
    const a=j*2.4+phase;
    const len=h*(.32+.14*parcelSeed(j,z));
    const s=Math.sin(a),c=Math.cos(a);
    const reach=1-j*.025;
    const point=(t:number,w:number):Point=>[x+len*(s*t*reach+c*w),
      y+h+len*((.46+j*.054)*t-t*t*(.94+.14*Math.sin(a))-Math.abs(w)*.87),
      z+len*(c*t*reach-s*w)];
    const tint=[0x465431,0x3c5635,0x52643e,0x607140,0x6c7849,0x808552][Math.floor(j/4)]!;
    for(let k=0;k<7;k++){
      const t=k/7, next=t+1/7;
      const a=point(t,0),b=point(next,0);
      for(const sign of [-1,1]){
        const spread=(.023+.12*Math.sin(Math.PI*(t+.07)))*sign;
        const tip=point(next+.068,spread);
        m.triangle(a,b,tip,tint);
        m.triangle(a,tip,point(next-.096,spread*.82),k%3?tint:0x53603a);
      }
    }
    m.flutter(start,1.34);
  }
}
function bed(m:Park,x:number,y:number,z:number,w:number,d:number,angle=0,trunkClearRadius=0) {
  // Subtle dark contact-shadow base plinth so planter beds feel deeply seated on stone paving.
  m.box(x,y,z,w+.12,.045,d+.12,0x6a5a46,angle);
  // Dressed limestone planter basin with proud travertine coping, corner pilasters and recessed garden loam (>= 0.05u step).
  m.box(x,y+.045,z,w,.225,d,0xb49b77,angle);
  m.box(x,y+.27,z,w+.14,.12,d+.14,0xd4be9b,angle);
  m.box(x,y+.39,z,w-.19,.05,d-.19,0x634931,angle);
  const c=Math.cos(angle), s=Math.sin(angle);
  if (w >= 2.2 || d >= 2.2) {
    const pxOff = w * 0.48, pzOff = d * 0.48;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const lx = sx * pxOff, lz = sz * pzOff;
      m.box(x + lx * c + lz * s, y, z + lz * c - lx * s, 0.22, 0.43, 0.22, 0xcab28e, angle);
    }
  }
  const shrubs=(m.shrubs??=[]);
  const count=Math.max(2,Math.min(10,Math.round(w*d*1.15)));
  const maxU=Math.max(.14,(w-.54)*.5), maxV=Math.max(.18,(d-.58)*.5);
  for(let j=0;j<count;j++){
    const u=(parcelSeed(x+j*1.7,z)-.5)*2*maxU;
    const v=(parcelSeed(z-j*2.3,x)-.5)*2*maxV;
    if(trunkClearRadius>0 && Math.hypot(u,v)<trunkClearRadius)continue;
    const px=x+u*c+v*s, pz=z+v*c-u*s;
    const h=.46+parcelSeed(x,j*3.1)*.44;
    const r=.34+h*.30;
    // Rooted woody Mediterranean shrub stem under the alpha-card foliage tuft.
    m.taper(px,y+.43,pz,.048,.026,h*.42,0x5a402c,5);
    shrubs.push({x:px,y:y+.44,z:pz,radius:r,height:h,bloom:j%3===2});
  }
}

// The road graph and all survey coordinates remain fixed. These thresholds
// only describe when a recorded town can visually sustain urban paving.
export function settlementStage(buildings: number) {
  return buildings < 400 ? 0 : buildings < 1200 ? 1 : buildings < 3200 ? 2 : 3;
}

type ExclusionZone = { x: number; z: number; r: number };

function cultivate(m: Park,graph:CourtMap,taken:Set<number>,stage:number,exclusions:readonly ExclusionZone[],totalBuildings?:number,orchardPlots?:Planting[]) {
  const key=(x:number,z:number)=>x*65536+z;
  const plate=graph.plate;
  const plan=plate ? (plate.kind==="coastal" ? coastalPlan(plate.nSeats,38,plate.seed,plate.R) : valleyPlan(plate.seed)) : getActiveWorldPlan();
  const f=graph.castleForum;
  const isClearOfZones=(px:number,pz:number,pad=0)=>{
    for(let k=0;k<exclusions.length;k++){
      const z=exclusions[k]!;
      const rr=z.r+pad;
      if((px-z.x)**2+(pz-z.z)**2<rr*rr)return false;
    }
    return true;
  };
  // Carve blocks of arable floodplain from vacant two-unit cells. Preserve
  // the towpath, forum, active production footprints, parks, fountains, rocks and bridge aprons.
  const basinX=plan.canalX, basinZ=plan.canalRange[0], basinB=2*plan.canalHalfWidth(basinZ);
  const available=(x:number,z:number)=>{
    const u=x*2+1, v=z*2+1;
    const inBasinMarket=plan.kind==="coastal" &&
      u>=basinX-basinB-19 && u<=basinX+basinB+19 &&
      v>=basinZ-basinB-19 && v<=basinZ+basinB+10;
    return !inBasinMarket && !taken.has(key(x,z)) && !plan.isWater(u,v,7) &&
      (plan.kind==="valley" || v<plan.seafrontZ-13) &&
      (u<f.minX-2 || u>f.maxX+2 || v<f.minZ-2 || v>f.maxZ+2) &&
      (u/142)**2+(v/132)**2<1 && isClearOfZones(u,v,1.0);
  };
  const tilth=[0xb99453,0x927341,0x99774d,0x8c8a47,0x73854d,0xa58448];
  const barley=[0xd9b567,0xcfaa5c,0xb87e4c,0xa4a05a,0x7d8f55,0xe2c472];
  for(let j=-65;j<65;j++)for(let i=-70;i<70;i++){
    if(!available(i,j))continue;
    const seed=parcelSeed(i,j);
    let w=0,d=1;
    while(w<6+Math.floor(seed*8) && available(i+w,j))w++;
    if(w<3)continue;
    outer:while(d<4+Math.floor(parcelSeed(j,i)*7)) {
      for(let k=0;k<w;k++)if(!available(i+k,j+d))break outer;
      d++;
    }
    if(d<3) continue;
    for(let k=0;k<w;k++)for(let l=0;l<d;l++)taken.add(key(i+k,j+l));
    // Wave 4 (#114 Defect #5): Scale farmland density cleanly with settlement growth so Day 1 frontier stays open sunlit meadow!
    const isEarlyFrontier = totalBuildings !== undefined && totalBuildings < 80;
    const farmSkip = isEarlyFrontier ? 0.86 : stage === 0 ? 0.62 : stage === 1 ? 0.36 : 0.24;
    if(parcelSeed(i+71,j)<farmSkip)continue;
    const x=i*2+w,z=j*2+d;
    const crop=Math.floor(seed*6);
    const orchard=crop===4;
    const base=tilth[crop]!, tips=barley[crop]!;
    if (orchard) {
      // Natural Mediterranean olive grove rooted directly into the valley meadow —
      // NO harsh raised bright-lime striped grass rug clashing with valley turf!
      for(let u=-w+2;u<w-1;u+=4.2)for(let v=-d+2;v<d-1;v+=4.2){
        const tx=x+u, tz=z+v;
        if(!isClearOfZones(tx,tz,.35))continue;
        m.taper(tx,0,tz,.62,.48,.06,0x6d5a3e,7);
        if(orchardPlots) orchardPlots.push({species:"olive",x:tx,y:0,z:tz,height:(1.9+parcelSeed(u+i,v)*1.3)*.91});
        else olive(m,tx,0,tz,1.9+parcelSeed(u+i,v)*1.3,true);
      }
    } else {
      // Grounded arable tilth bed (height 0.06u) with pitched 3D crop ridges (zero coplanar overlap!).
      m.box(x,0,z,2*w-.45,.06,2*d-.48,base);
      const cross=parcelSeed(i,j+13)>.55;
      const half=cross?d:w,long=cross?w:d;
      for(let k=0;k<half*2-1;k++) {
        const along=k-half+1;
        const tint=k%4===0?base:tips;
        const crest=.14+parcelSeed(k,i)*.12;
        const edge=long-.45;
        const at=(a:number,b:number,h:number):Point=>cross?[x+b,h,z+a]:[x+a,h,z+b];
        m.panel(at(along-.39,-edge,.06),at(along-.39,edge,.06),at(along,edge,crest),at(along,-edge,crest),tint);
        m.panel(at(along,-edge,crest),at(along,edge,crest),at(along+.39,edge,.06),at(along+.39,-edge,.06),base);
      }
    }
    if (!orchard && (seed<.24 || (crop===5 && w>4))) {
      // Stone-lined irrigation race with crisp zero-overlap vertical & lateral coping clearance.
      m.box(x,.065,z-d+.12,2*w,.075,.72,0x675638);
      m.box(x,.14,z-d+.12,2*w,.048,.48,0x4d7774);
      m.box(x,.065,z-d+.57,2*w,.185,.18,0xc4b088);
    }
    if((i+j)%3===0) {
      for(let k=0;k<d;k++)m.box(x-w+.17,.04,z-d+1+k*2,.4,.46+.1*parcelSeed(i,k),1.96,k%2?0xb7a381:0xbba888);
      if (seed<.46 && isClearOfZones(x-w+1,z+d-1,.35)) cypress(m,x-w+1,0,z+d-1,3.2+seed*1.8);
    }
    if(stage===0 && w>=4 && d>=4 && !orchard) {
      // Split-rail enclosures, staggered chalk blocks and orchard shelter.
      if(seed>.43) {
        const edge=x+w-.32;
        for(let v=-d+.44;v<d;v+=2.26)m.box(edge,.025,z+v,.17,1.04,.16,cedar);
        for(const y of [.42,.83])m.box(edge,y,z,.114,.116,2*d-.51,0x966240);
      } else {
        for(let k=0;k<w;k++) {
          const u=x-w+1+k*2;
          m.box(u,.12,z+d-.34,1.95,.36,.53,k%3?0xb7a58d:0x938872);
          m.box(u,.48,z+d-.34,1.87,.18,.43,k%2?0xdfc79a:0xc7b396);
        }
      }
      if(w>6 && seed<.32 && (i-j)%5!==0){
        for(let k=0;k<4;k++){
          const cx=x-w+1.12, cz=z-d+1.4+k*(2*d-2.8)/3;
          if(isClearOfZones(cx,cz,.35)) cypress(m,cx,0,cz,3.2+1.1*parcelSeed(k,i));
        }
      }
      if(w>=6 && d>=5 && parcelSeed(j,i+79)>(isEarlyFrontier ? .92 : .72)) {
        const u=x+w-3.13,v=z-d+2.86;
        m.box(u,.24,v,4.96,.14,4.8,0xbb975b);
        m.box(u,.38,v,3.54,2.1,2.96,0xf1d697);
        m.box(u,.38,v+1.49,1.53,1.75,.11,cedar);
        for(const side of [-1,1]){
          m.panel([u-2.04,2.4,v+side*1.87],[u+2.04,2.4,v+side*1.87],[u+2.04,3.29,v],[u-2.04,3.29,v],0xab5532);
          m.triangle([u+side*1.77,2.48,v-1.48],[u+side*1.77,2.48,v+1.48],[u+side*1.77,3.28,v],stone);
        }
        m.taper(u-2.14,.36,v+.65,.52,.52,.97,0xcd9144,6);
        m.taper(u-2.14,1.33,v+.65,.57,.11,.52,0xe3b25a,6);
      }
    }
    if((i-j)%5===0 && crop!==4){
      for(let k=0;k<2;k++){
        const sx=x+w-1.6-k*2.35,sz=z+d-1.7;
        m.taper(sx,.16,sz,.93,.8,1.12,0xc49746,8);
        m.taper(sx,1.27,sz,.88,.13,.8,0xe4b65e,8);
        m.taper(sx,.66,sz,.96,.93,.07,0x92713b,8);
      }
    }
  }
}

/** Minimum horizontal clearance (m) between civic fountains/plazas and riverfront walls, planters, cypresses & amphorae. */
export const RIVERFRONT_FOUNTAIN_CLEARANCE = 4.8;

/**
 * Returns true iff `(x, z)` lies within `minClearance` (default `4.8m`) of the riverfront
 * promenade retaining wall / cypress / amphora spine (`outward = 5.48m`, spanning `4.73..6.23m`),
 * towpath planters/souks (`0..4.75m`), or coastal seafront quay apron (`z in [seafrontZ - 9..seafrontZ]`).
 */
export function isInsideRiverfrontPromenadeBand(
  x: number,
  z: number,
  minClearance = RIVERFRONT_FOUNTAIN_CLEARANCE,
  plan: WorldPlan = getActiveWorldPlan(),
): boolean {
  const clear = Math.max(0, minClearance);
  const inCanalSpan =
    plan.kind === "coastal"
      ? z >= plan.canalRange[0] + 2 * plan.canalHalfWidth(plan.canalRange[0]) - 2.0 && z <= plan.seafrontZ + 4.0
      : z >= -58 && z <= 62;
  if (inCanalSpan) {
    const outward = Math.abs(x - plan.canalCenterX(z)) - plan.canalHalfWidth(z);
    if (outward < 5.48 + clear) return true;
  }
  if (plan.kind === "coastal" && Math.abs(x) <= plan.seafrontHalfWidth + clear) {
    if (z >= plan.seafrontZ - 9.0 - clear && z <= plan.seafrontZ + clear) return true;
  }
  return false;
}

// All distances to the bank are along X, just as in the curved quay mesh.
// This also keeps the path for the harbor approach clear on every seed.
export function quayStations(graph: Pick<CityRoadGraph,"bridges"|"harborPos">, plan=getActiveWorldPlan()) {
  const stations = [];
  const coastal=plan.kind==="coastal";
  const start=coastal ? plan.canalRange[0]+2*plan.canalHalfWidth(0)+4 : -50;
  const end=coastal ? plan.seafrontZ-4 : 54;
  const count=coastal ? Math.floor((end-start)/6.45)+1 : 17;
  for (const side of [-1,1]) {
    for (let i=0; i<count; i++) {
      const z = start + i*6.45 + side*0.65;
      if(coastal && plan.seafrontZ-z > 14+(end-start)*coastGrowth(plan)) continue;
      if (graph.bridges.some(b => Math.abs(b.z-z) < 6.4)) continue;
      if (side > 0 && Math.abs(z-graph.harborPos.z) < 13.5) continue;
      const bank = (v: number) => plan.canalCenterX(v) + side*plan.canalHalfWidth(v);
      stations.push({ i, side, z, x: bank(z), yaw: Math.atan((bank(z+1)-bank(z-1))*0.5) });
    }
  }
  return stations;
}

// The gallery rail follows the chords, not the tangents, of its polygon.
function gallery(m:Masonry, x:number, y:number, z:number, r:number, n:number, height:number) {
  const half=Math.PI/n, span=2*r*Math.sin(half), apothem=r*Math.cos(half);
  for(let i=0;i<n;i++){
    const a=i*tau/n, b=a+half;
    m.box(x+r*Math.sin(a),y,z+r*Math.cos(a),.12,height+.09,.12,bronze,a);
    m.box(x+apothem*Math.sin(b),y+height-.09,z+apothem*Math.cos(b),span-.08,.09,.11,0x966438,b);
  }
}

// Imperial Roman-Eridu Pharos. Warm travertine ashlar courses, restrained Eridu
// lapis cornice bands, classical stepped plinth, bronze lantern drum, verdigris
// dome cap, and static bronze finial — zero cartoon stripes or floating rings.
function capeLight(p:WorldPlan, m:Masonry, lights:number[]){
  const {x,z,tier}=p.lighthouse, f=p.seafrontZ;
  const scale=tier===3 ? Math.min(1.38,Math.max(1,p.R/500)) : 1;
  const base=(2.65+.95*tier)*scale;
  m.box(x,-1.7,(f+z)/2,6.6,1.96,z-f+2,travertineDark);
  for(const s of [-1,1])m.box(x+s*3.06,.26,(f+z)/2,.38,.38,z-f,travertine);
  m.taper(x,-2,z,12.8,10.7,2.7,travertineDark,12);
  m.taper(x,.7,z,10.5,10.12,.34,travertine,12);
  let y=1.04;
  const course=(r:number,top:number,h:number,tint:number,n=8)=>{
    m.taper(x,y,z,r,top,h,tint,n);
    y+=h;
  };
  // Classical stepped podium plinth with recessed shadow reveal & lapis trim
  course(base+2.02,base+1.90,.42,travertineDark);
  course(base+1.70,base+1.58,.38,travertineMid);
  course(base+1.40,base+1.34,.14,lapisBand);
  course(base+1.22,base+1.06,.34,coping);
  let neck=base;
  for(let k=0;k<tier;k++){
    const r=base-k*1.22*scale, rise=(6.3+2*tier-1.42*k)*scale;
    neck=r-(.75+.12*k)*scale;
    course(r+.56,r+.32,.50,travertineMid);
    const sill=y, radius=(t:number)=>r+(neck-r)*t;
    const bands=8;
    for(let i=0;i<bands;i++){
      const ashlarTint = i%3===0 ? travertineMid : i%2 ? travertine : 0xdfd0b4;
      course(radius(i/bands),radius((i+1)/bands),rise/bands,ashlarTint);
      if(i===3 || i===6){
        // Proud dressed travertine stringcourse lip marking ashlar storey courses
        const ry=radius((i+1)/bands);
        m.taper(x,y-.06,z,ry+.09,ry+.09,.08,coping,8);
      }
    }
    for(let i=0;i<8;i++){
      const a=(i+.5)*tau/8, s=Math.sin(a), c=Math.cos(a);
      // The window reveal leans with the shaft. Its jambs stand proud of
      // the dark pane, which itself clears the masonry by 0.06.
      const at=(u:number,t:number,d:number):Point=>{
        const v=radius(t)*Math.cos(Math.PI/8)+d;
        return [x+s*v+c*u,sill+t*rise,z+c*v-s*u];
      };
      const w=.27*scale;
      const panel=(l:number,b:number,r:number,t:number,d:number,color:number)=>
        m.panel(at(l,b,d),at(r,b,d),at(r,t,d),at(l,t,d),color);
      if(k===0 && i===7){
        // Sea gate. The arch follows the same batter as the window jambs.
        const spring=.24, half=.76*scale;
        panel(-half,0,half,spring,.075,0x49352c);
        for(const d of [-1,1]){
          const u=d*half;
          panel(u-.12,0,u+.12,spring,.24,travertine);
          m.panel(at(u,0,.075),at(u,spring,.075),at(u,spring,.24),at(u,0,.24),travertineDark);
        }
        const arc=(j:number,r:number,d:number):Point=>at(r*Math.cos(j*Math.PI/7),
          spring+r*Math.sin(j*Math.PI/7)/rise,d);
        for(let j=0;j<7;j++){
          m.triangle(at(0,spring,.075),arc(j,half,.075),arc(j+1,half,.075),bronze);
          m.panel(arc(j,half,.075),arc(j+1,half,.075),arc(j+1,half,.24),arc(j,half,.24),travertineDark);
          m.panel(arc(j,half,.24),arc(j+1,half,.24),arc(j+1,half+.28,.24),arc(j,half+.28,.24),j%2?coping:travertine);
        }
        m.box(...at(0,-.55/rise,.4),2*half+.65,.63,1.26,coping,a);
        continue;
      }
      panel(-w,.28,w,.56,.06,0x433530);
      for(const sign of [-1,1]){
        const edge=sign*w;
        m.panel(at(edge,.28,.06),at(edge,.56,.06),at(edge,.56,.21),at(edge,.28,.21),travertineDark);
        panel(edge-.065,.28,edge+.065,.56,.21,travertine);
      }
      m.box(...at(0,.255,.145),2*w+.42,.025*rise,.36,coping,a);
      m.box(...at(0,.56,.145),2*w+.34,.034*rise,.34,coping,a);
    }
    if(tier===3 && k===0){
      // Eight dressed corner pilasters give the tall Pharos a monumental Roman foot.
      for(let j=0;j<8;j++){
        const a=j*tau/8, s=Math.sin(a), c=Math.cos(a);
        const corner=(u:number,t:number,d:number):Point=>
          [x+(radius(t)+d)*s+u*c,sill+t*rise,z+(radius(t)+d)*c-u*s];
        for(const d of [-1,1]){
          m.panel(corner(d*.38,0,-.2),corner(d*.38,0,.24),corner(d*.28,1,.1),corner(d*.28,1,-.2),travertineDark);
        }
        m.panel(corner(-.38,0,.24),corner(.38,0,.24),corner(.28,1,.1),corner(-.28,1,.1),travertine);
      }
    }
    // Restrained Eridu lapis frieze band directly beneath each projecting cornice
    course(neck+.08,neck+.12,.20,lapisBand);
    course(neck+.16,neck+.52,.36,travertine);
    course(neck+.60,neck+.60,.22,coping);
    if(k+1<tier){
      if(tier===3 && k===0)gallery(m,x,y,z,neck+.46,8,.95);
      course(neck+.33,neck+.21,.24,travertineDark);
    }
  }

  const deck=neck+1.03, lens=1.05+.22*tier, drum=2.1+.44*tier;
  course(neck+.12,deck-.18,.51,bronze,16);
  course(deck,deck,.24,travertineDark,16);
  gallery(m,x,y,z,deck-.17,16,1.04);
  course(lens+.37,lens+.24,.38,bronze);
  course(lens+.24,lens+.24,.15,gold);
  const lanternY=y;
  // Leave the panes open between the reflective glass returns. The amber
  // Fresnel lens and existing night sprite remain visible from all bearings.
  for(let i=0;i<8;i++){
    const a=i*tau/8,b=a+tau/16;
    const rim=(angle:number,h:number):Point=>[x+lens*Math.sin(angle),lanternY+h,z+lens*Math.cos(angle)];
    m.box(...rim(a,0),.15,drum,.15,bronze,a);
    const u=a+.14;
    m.panel(rim(a,0),rim(u,0),rim(u,drum),rim(a,drum),0x94b6ae);
    const apothem=lens*Math.cos(Math.PI/8);
    m.box(x+apothem*Math.sin(b),y+drum*.73,z+apothem*Math.cos(b),
      lens*2*Math.sin(Math.PI/8)-.1,.085,.09,bronze,b);
  }
  course(lens*.52,lens*.73,drum*.22,0xf08a45,12);
  course(lens*.73,lens*.73,drum*.56,0xffdb87,12);
  course(lens*.73,lens*.52,drum*.22,0xf5a041,12);
  // Put the existing additive points just outside the opaque lens. A
  // single point at its centre would fail the depth test from every side.
  for(let i=0;i<4;i++){
    const a=(i+.25)*tau/4;
    lights.push(x+lens*.85*Math.sin(a),lanternY+drum*.5,z+lens*.85*Math.cos(a));
  }
  // Static Roman verdigris bronze dome cupola & burnished finial (no floating/spinning rings)
  course(lens+.28,lens+.28,.20,gold);
  course(lens+.65,lens+.49,.19,travertine);
  course(lens+.49,lens*.78,.46+.12*tier,verdigris,12);
  course(lens*.78,.39,.72+.22*tier,verdigris,12);
  course(.44,.29,.30,gold,8);
  course(.28,.06,.88,gold,8);
}

// Varied Roman-Eridu fish-market stall / quayside arcade with travertine colonnettes,
// pitched tegula terracotta roof (consistent down-slope quad winding), varied bay counts,
// varied fabric awnings, and grounded market stock so no two waterfront stalls look identical.
// Muted sun-faded Caesar V linen awning palette (zero cyan/teal, zero banana-yellow, zero candy-red).
const BASIN_SILK = [0x8f3a2e, 0xa8763c, 0x7c4a32, 0x9c4632, 0x8d6c44] as const;

function fishArcade(m:Masonry,cloth:Masonry,x:number,z:number,y:number,seed=0){
  const wide = seed > 0.62;
  const bays = wide ? 3 : 2;
  const baySpan = wide ? 2.28 : 2.95;
  const halfSpan = bays * baySpan * 0.5;
  const spring=y+2.28, eaves=spring+1.18;
  const roofTint = seed > 0.5 ? 0x8c4028 : 0x9f4b2f;
  const awningTint = BASIN_SILK[Math.floor(seed * BASIN_SILK.length) % BASIN_SILK.length]!;
  const hasFrontAwning = seed > 0.25;
  const awningReach = hasFrontAwning ? 0.62 + (seed % 0.35) * 1.15 : 0;
  // Dark recessed plinth contact-AO base grounding the entire hall onto the stone apron
  m.box(x,y-.01,z,halfSpan*2+.92,.14,3.62,0x5c5040);
  m.box(x,y+.12,z,halfSpan*2+.70,.16,3.40,0x8f7e63);
  // Solid articulated rear wall (-Z) in warm Roman brick + travertine pilasters + dark blind arches (360° honesty!)
  m.box(x,y+.28,z-1.26,halfSpan*2+.28,eaves-(y+.28),.44,seed>0.5?0x9f6b4b:0xb09d7e);
  for(let bi=0;bi<bays;bi++){
    const cx=x-halfSpan+(bi+0.5)*baySpan;
    m.box(cx,y+.92,z-1.50,baySpan*0.50,1.38,.08,0x352b24);
    m.box(cx,y+2.26,z-1.52,baySpan*0.58,.14,.12,0xbca889);
    m.box(cx,y+.86,z-1.52,baySpan*0.58,.11,.12,0xbca889);
  }
  for(const side of [-1,1]){
    const front=z+side*1.41;
    for(let bi=0;bi<=bays;bi++){
      const u = -halfSpan + bi * baySpan;
      m.box(x+u,y+.26,front,.52,.28,.54,0x8e7c60);
      m.taper(x+u,y+.54,front,.21,.16,1.54,0xbca889,6);
      m.box(x+u,spring-.2,front,.54,.2,.56,0xc9b697);
    }
    for(let bi=0;bi<bays;bi++){
      const centre = -halfSpan + (bi + 0.5) * baySpan;
      const archHalf = baySpan * 0.43;
      const arc=(j:number,d:number):Point=>[
        x+centre-archHalf*Math.cos(j*Math.PI/6),spring+.86*Math.sin(j*Math.PI/6),front+d
      ];
      for(let j=0;j<6;j++){
        for(const depth of [-.18,.18]){
          const a=arc(j,depth),b=arc(j+1,depth);
          m.panel(a,b,[b[0],eaves,b[2]],[a[0],eaves,a[2]],j%2?0xbca889:0xc9b697);
        }
        m.panel(arc(j,-.18),arc(j,.18),arc(j+1,.18),arc(j+1,-.18),0x6e604a);
      }
      m.box(x+centre,eaves-.34,front+side*.26,.29,.36,.22,0xc9b697);
    }
    for(let bi=0;bi<=bays;bi++){
      const u = -halfSpan + bi * baySpan;
      m.box(x+u,spring,front,.44,1.18,.38,0xbca889);
    }
    // Deep shadow cornice band under overhanging eave
    m.box(x,eaves-.04,front,halfSpan*2+.76,.14,.62,0x5a3e2c);
    m.box(x,eaves+.06,front,halfSpan*2+.82,.14,.64,0x8e7c60);
    const edge=z+side*2.02;
    // Consistent down-slope roof winding (eave -> ridge runs along the second edge pair)
    m.panel([x-halfSpan-.44,eaves+.20,edge],[x+halfSpan+.44,eaves+.20,edge],
      [x+halfSpan+.44,eaves+1.16,z],[x-halfSpan-.44,eaves+1.16,z],roofTint);
    // Raised weathered Roman terracotta barrel-tile ribs down-slope
    const ribCount = Math.max(6, Math.floor((halfSpan * 2) / 0.65));
    for(let ri=0;ri<=ribCount;ri++){
      const rx = x - halfSpan - 0.30 + (ri / ribCount) * (halfSpan * 2 + 0.60);
      const ribTint = ri % 2 === 0 ? 0xae5637 : 0x7d3722;
      const rw = 0.095;
      m.panel([rx-rw,eaves+.23,edge],[rx+rw,eaves+.23,edge],
        [rx+rw,eaves+1.19,z],[rx-rw,eaves+1.19,z],ribTint);
    }
    // Pale travertine gable coping trim on both side gables
    for(const end of [-1,1]){
      const gx = x + end * (halfSpan + 0.40);
      m.panel([gx-0.08,eaves+.22,edge],[gx+0.08,eaves+.22,edge],
        [gx+0.08,eaves+1.21,z],[gx-0.08,eaves+1.21,z],0xc9b697);
    }
    m.box(x,eaves+.06,edge,halfSpan*2+.92,.14,.16,0x7d3722);
    m.triangle([x+side*(halfSpan+.12),eaves+.20,z-1.61],[x+side*(halfSpan+.12),eaves+.20,z+1.61],
      [x+side*(halfSpan+.12),eaves+1.16,z],0xb09d7e);
    m.box(x+side*(halfSpan+.08),eaves,z,.25,.24,2.32,0x5a3e2c);
    // Sun-faded striped linen awning projecting over the seaward (+Z) quay
    if(side === 1 && hasFrontAwning){
      const spanA = halfSpan * (0.64 + (seed % 0.32) * 0.34);
      const yOut = eaves - 0.34 - awningReach * 0.22;
      cloth.panel([x-spanA,eaves-.02,edge+.04],[x+spanA,eaves-.02,edge+.04],
        [x+spanA,yOut,edge+awningReach],[x-spanA,yOut,edge+awningReach],awningTint);
      cloth.panel([x-spanA,yOut,edge+awningReach],[x+spanA,yOut,edge+awningReach],
        [x+spanA,yOut-.22,edge+awningReach],[x-spanA,yOut-.22,edge+awningReach],0xd8ccb2);
    }
  }
  // Travertine ridge cap sealing the peak
  m.box(x,eaves+1.12,z,halfSpan*2+.98,.18,.26,0xc9b697);
  for(let bi=0;bi<bays;bi++){
    const centre = -halfSpan + (bi + 0.5) * baySpan;
    if(seed < 0.18 && bi === bays - 1) continue; // leave one open walk-through bay on some stalls
    const tableW = baySpan * 0.78;
    m.box(x+centre,y,z+.32,tableW,.78,1.04,cedar);
    m.box(x+centre,y+.78,z+.32,tableW+.16,.13,1.20,coping);
    if((bi + Math.floor(seed * 7)) % 2 === 0){
      for(let i=-1;i<=1;i++){
        const cx=x+centre+i*.48;
        m.taper(cx,y+.91,z+.31,.16,.12,.17,i%2?0x80a7a4:0xbcd0bd,5);
        m.triangle([cx-.14,y+.94,z+.71],[cx+.14,y+.94,z+.71],[cx,y+1.05,z+.38],0x668986);
      }
    } else {
      // Amphora jars & terracotta crates on alternating stalls
      for(let i=-1;i<=1;i++){
        const cx=x+centre+i*.46;
        m.taper(cx,y+.91,z+.28,.12,.21,.34,i===0?romanBrick:terracotta,6);
        m.taper(cx,y+1.25,z+.28,.21,.08,.12,romanBrick,6);
      }
    }
  }
}

// Ostia-style Roman-Eridu Horrea harbor warehouse: arched travertine/warm-brick bays,
// rhythmic pilasters, recessed shadowed archways, upper clerestory windows on all 4 walls (360° honesty),
// and pitched corrugated terracotta roof. Supports exact yaw rotation (`0` faces +Z, `Math.PI/2` faces +X,
// `-Math.PI/2` faces -X) and explicit bay count so matching twin warehouses align cleanly.
function harborHorrea(m:Masonry,x:number,z:number,y:number,seed=0,yaw=0,baysOverride?:2|3){
  const bays = baysOverride ?? 3;
  const bayW = 2.12;
  const halfW = bays * bayW * 0.5;
  const depth = 4.75;
  const halfD = depth * 0.5;
  const wallH = 4.55 + (seed > 0.68 ? 0.35 : 0); // stately 2-story Roman brick & travertine horrea
  const archTop = 2.58;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const pt = (u:number,h:number,v:number):Point => [x + u*c + v*s, y + h, z + v*c - u*s];
  const box = (u:number,h:number,v:number,w:number,hh:number,d:number,tint:number) => {
    m.box(x + u*c + v*s, y + h, z + v*c - u*s, w, hh, d, tint, yaw);
  };
  // Grounded dark-base contact-AO plinth
  box(0,-.01,0,halfW*2+.76,.16,depth+.76,0x5c5040);
  box(0,.14,0,halfW*2+.48,.28,depth+.48,0x8e7c60);
  // Warm weathered Roman brick & travertine core
  box(0,.42,0,halfW*2,wallH-.42,depth,seed > 0.45 ? 0x9c6747 : 0xb09d7e);
  // Mid-story stone stringcourse + projecting cornice (pure Caesar V Roman — zero lapis band)
  box(0,2.60,0,halfW*2+.28,.15,depth+.28,0xbca889);
  box(0,wallH-.12,0,halfW*2+.50,.22,depth+.50,0xc9b697);
  // Arched recessed facade bays & pilasters on seaward/landward elevations (+V/-V)
  for(const side of [-1,1]){
    const face = side * (halfD + 0.09);
    for(let bi=0;bi<=bays;bi++){
      const px = -halfW + bi * bayW;
      box(px,.42,face,.40,wallH-.52,.24,0xbca889);
    }
    for(let bi=0;bi<bays;bi++){
      const cx = -halfW + (bi + 0.5) * bayW;
      const openHalf = bayW * 0.34;
      box(cx,.42,side*(halfD+.05),openHalf*2,archTop-.46,.08,0x352b24);
      const springY = archTop - 0.52;
      for(let j=0;j<5;j++){
        const a0 = j * Math.PI / 5, a1 = (j + 1) * Math.PI / 5;
        const p0 = pt(cx - openHalf * Math.cos(a0), springY + 0.48 * Math.sin(a0), face + side * 0.09);
        const p1 = pt(cx - openHalf * Math.cos(a1), springY + 0.48 * Math.sin(a1), face + side * 0.09);
        const q0 = pt(cx - (openHalf + 0.17) * Math.cos(a0), springY + 0.65 * Math.sin(a0), face + side * 0.09);
        const q1 = pt(cx - (openHalf + 0.17) * Math.cos(a1), springY + 0.65 * Math.sin(a1), face + side * 0.09);
        m.panel(p0,p1,q1,q0,j%2 ? 0xc9b697 : 0xbca889);
      }
      // Upper-story recessed clerestory window + travertine lintel/sill (360° honesty)
      box(cx,3.04,side*(halfD+.06),openHalf*1.45,.90,.08,0x352b24);
      box(cx,2.97,side*(halfD+.10),openHalf*1.7,.10,.14,0xc9b697);
      box(cx,3.92,side*(halfD+.10),openHalf*1.7,.10,.14,0xc9b697);
      box(cx,.42,face+side*.08,openHalf*2+.18,.12,.22,0x8e7c60);
    }
  }
  // Articulated gable end walls (+U/-U) with pilasters & recessed dark arched windows (360° honesty)
  for(const end of [-1,1]){
    const ex = end * (halfW + 0.08);
    box(ex,.42,-.92,.14,wallH-.52,.36,0xbca889);
    box(ex,.42,.92,.14,wallH-.52,.36,0xbca889);
    box(ex,.78,0,.10,1.42,1.18,0x352b24);
    box(ex,.72,0,.14,.10,1.42,0xc9b697);
    box(ex,3.02,0,.10,.94,1.18,0x352b24);
    box(ex,2.95,0,.14,.10,1.42,0xc9b697);
  }
  // Pitched corrugated Roman terracotta roof + pale travertine gable copings & ridge cap
  const roofEave = wallH + 0.10;
  const ridgeY = roofEave + 1.42;
  const roofTint = seed > 0.35 ? 0x8c4028 : 0x9f4b2f;
  for(const side of [-1,1]){
    const eZ = side * (halfD + 0.56);
    m.panel(pt(-halfW-.42,roofEave,eZ),pt(halfW+.42,roofEave,eZ),pt(halfW+.42,ridgeY,0),pt(-halfW-.42,ridgeY,0),roofTint);
    const ribCount = Math.max(7, Math.floor((halfW*2)/0.66));
    for(let ri=0;ri<=ribCount;ri++){
      const rx = -halfW - 0.28 + (ri / ribCount) * (halfW * 2 + 0.56);
      m.panel(pt(rx-.09,roofEave+.03,eZ),pt(rx+.09,roofEave+.03,eZ),pt(rx+.09,ridgeY+.03,0),pt(rx-.09,ridgeY+.03,0),ri%2===0?0xae5637:0x7d3722);
    }
    // Pale travertine gable coping trim along both roof rakes
    const gx = side * (halfW + 0.38);
    m.panel(pt(gx-.09,roofEave+.04,eZ),pt(gx+.09,roofEave+.04,eZ),pt(gx+.09,ridgeY+.05,0),pt(gx-.09,ridgeY+.05,0),0xc9b697);
    m.panel(pt(gx-.09,roofEave+.04,-eZ),pt(gx+.09,roofEave+.04,-eZ),pt(gx+.09,ridgeY+.05,0),pt(gx-.09,ridgeY+.05,0),0xc9b697);
    m.triangle(pt(side*halfW,roofEave,-halfD),pt(side*halfW,roofEave,halfD),pt(side*halfW,ridgeY,0),0xb09d7e);
  }
  box(0,ridgeY-.04,0,halfW*2+.88,.18,.26,0xc9b697);
}

// Grounded Mediterranean port clutter (amphorae, timber stacks, barrels, coiled mooring ropes, ballast blocks)
// to break waterfront repetition along seawall and canal quays with zero extra draw calls.
function quayClutter(m:Masonry,x:number,y:number,z:number,yaw:number,seed:number){
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const pt = (u:number,v:number):[number,number] => [x + u*c + v*s, z + v*c - u*s];
  const pick = Math.floor(seed * 4) % 4;
  if(pick === 0){
    // Terracotta amphora cluster (low-poly 6-sided)
    for(let k=0;k<3;k++){
      const [ax,az] = pt((k-1)*0.34, (k%2)*0.24 - 0.10);
      const h = 0.44 + (k%2)*0.12;
      m.taper(ax,y,az,0.12,0.22,h*0.65,k===1?romanBrick:terracotta,6);
      m.taper(ax,y+h*0.65,az,0.22,0.08,h*0.35,terracotta,6);
    }
  } else if(pick === 1){
    // Stacked timber planks + bronze banding
    for(let row=0;row<2;row++){
      const [tx,tz] = pt(0, row*0.08 - 0.04);
      m.box(tx,y+row*0.24,tz,1.35,0.22,0.46,row===0?0x7b4c2d:0x94613b,yaw + row*0.08);
    }
    const [bx,bz] = pt(0.32, 0.36);
    m.taper(bx,y,bz,0.24,0.24,0.52,0x8a5634,6);
  } else if(pick === 2){
    // Coiled mooring rope disc + oak barrel pair
    const [rx,rz] = pt(-0.36, 0.08);
    m.taper(rx,y,rz,0.34,0.30,0.12,0xc4a472,7);
    m.taper(rx,y+0.12,rz,0.25,0.22,0.10,0xb3925e,7);
    for(const k of [0,1]){
      const [bx,bz] = pt(0.24 + k*0.38, -0.08 + k*0.18);
      m.taper(bx,y,bz,0.20,0.22,0.54,k?0x7e4d2e:0x915b38,6);
      m.taper(bx,y+0.16,bz,0.23,0.23,0.06,bronze,6);
    }
  } else {
    // Dressed cargo crate + ballast limestone block + leaning jar
    const [cx,cz] = pt(-0.22, 0);
    m.box(cx,y,cz,0.72,0.62,0.68,0xaa7442,yaw);
    m.box(cx,y+0.62,cz,0.76,0.07,0.72,cedar,yaw);
    const [sx,sz] = pt(0.46, 0.10);
    m.box(sx,y,sz,0.54,0.42,0.48,limestoneRock,yaw + 0.18);
    const [ax,az] = pt(0.32, -0.34);
    m.taper(ax,y,az,0.11,0.19,0.40,romanBrick,6);
  }
}

function seineRack(m:Masonry,cloth:Masonry,x:number,z:number,y:number){
  for(const d of [-1,1]){
    m.taper(x+d*2.35,y,z,.12,.09,2.65,cedar,6);
    m.taper(x+d*2.35,y+2.38,z,.15,.15,.1,bronze,6);
  }
  // Separate warp and weft in depth, including where the cloth flutters.
  const net=(u:number,v:number,d=0):Point=>[x+4.7*(u-.5),
    y+2.36-.48*Math.sin(Math.PI*u)-v*1.43,z+d+.43*v];
  for(let i=0;i<16;i++){
    const a=i/16,b=(i+1)/16;
    cloth.panel(net(a,0),net(a+.01,0),net(a+.01,1),net(a,1),0x526555);
    for(let k=0;k<=5;k++){
      const t=k/5;
      cloth.panel(net(a,t,.065),net(b,t,.065),net(b,t+.035,.065),net(a,t+.035,.065),k?0x67807a:0xbb8957);
    }
  }
  for(const s of [-1,1])m.box(x+s*2.35,y,z+.24,.44,.28,.98,stone);
}

function saltWorks(p:WorldPlan,m:Masonry){
  for(let j=0;j<6;j++){
    const x=p.eastCoastX-56-(j%3)*15,z=p.seafrontZ-25-Math.floor(j/3)*11;
    m.box(x,-.45,z,14,.67,10,0xc0a37b);
    m.box(x,.22,z,13.16,.08,9.16,[0x81b3af,0xb7d3c7,0xecdfc8][j%3]!);
    for(const d of [-1,1]){
      m.box(x+d*6.75,.22,z,.5,.36,10,stone);
      m.box(x,.22,z+d*4.75,12.9,.36,.5,coping);
    }
    m.box(x,.3,z,.32,.16,8.9,stone);
    for(const u of [-4.6,-2.3,2.3,4.6])m.taper(x+u,.3,z+3,.94,0,.62+(j%3)*.21,0xfff0d7,6);
  }
}

function harborSteps(m:Masonry,x:number,z:number,width:number,top:number,sea:number){
  const left=x-width/2, right=x+width/2;
  for(let i=0;i<6;i++){
    const y=top-(top-sea+.1)*i/5, start=z+i*.5, end=start+.5;
    m.panel([left,y,start],[left,y,end],[right,y,end],[right,y,start],i%2?stone:coping);
    m.panel([left,-1.34,end],[right,-1.34,end],[right,y,end],[left,y,end],0xac815c);
    for(const u of [left,right])m.panel([u,-1.34,start],[u,-1.34,end],[u,y,end],[u,y,start],stone);
  }
}

// Varied waterfront derrick cranes: deterministic yaw angle, jib pitch, timber vs bronze hoist,
// and varied cargo (wooden crate, amphora bundle, strapped bale) so no two quay cranes look copy-pasted.
function quayCrane(m:Masonry,x:number,y:number,z:number,seed=0,baseYaw=0){
  const yaw = baseYaw + (seed - 0.5) * 0.42;
  const cYaw = Math.cos(yaw), sYaw = Math.sin(yaw);
  const boomLift = (seed > 0.5 ? 0.55 : -0.25) + (parcelSeed(seed * 17, 3.1) - 0.5) * 0.35;
  const bronzeHoist = seed > 0.56;
  const timberCol = bronzeHoist ? 0x6f4328 : cedar;
  const hoistCol = bronzeHoist ? gold : bronze;
  const rot = (u:number,v:number):[number,number] => [x + u*cYaw + v*sYaw, z + v*cYaw - u*sYaw];
  function brace(u:number,v0:number,h0:number,v1:number,h1:number,width:number,color:number){
    const dv=v1-v0, dh=h1-h0, k=width/(2*Math.hypot(dv,dh));
    const corner=(v:number,h:number,i:number):Point=>{
      const side=i%4<2 ? -1 : 1, normal=i%4===0 || i%4===3 ? -1 : 1;
      const [wx,wz]=rot(u+side*width/2, v-normal*dh*k);
      return [wx, h+normal*dv*k, wz];
    };
    for(let i=0;i<4;i++){
      m.panel(corner(v0,h0,i),corner(v0,h0,i+1),corner(v1,h1,i+1),corner(v1,h1,i),color);
    }
  }
  m.taper(x,y,z,1.28,1.19,.25,travertine,10);
  m.taper(x,y+.25,z,.96,.96,.24,hoistCol,10);
  for(const d of [-1,1]){
    const [px,pz]=rot(d*.34,0);
    m.box(px,y+.49,pz,.24,4.82,.33,timberCol,yaw);
    brace(d*.34,-.74,y+.44,0,3.54,.14,bronzeHoist?bronze:0x96623a);
    brace(d*.22,0,1.88,2.93,4.25+boomLift*.72,.24,timberCol);
    brace(d*.14,0,5.27,4.24,4.51+boomLift,.07,hoistCol);
  }
  m.box(x,5.22,z,1.06,.27,.54,bronzeHoist?0x5c422e:0x895432,yaw);
  m.taper(x,5.49,z,.25,.06,.37,hoistCol,6);
  const [jx,jz]=rot(0,1.47);
  m.box(jx,3.94+boomLift*.32,jz,.32,.38,6.12,timberCol,yaw);
  for(const v of [-1.23,0,2.91,4.25]){
    const [bx,bz]=rot(0,v);
    m.box(bx,3.83+boomLift*(v>0?.22*v:0),bz,.8,.6,.22,hoistCol,yaw);
  }
  const [wx,wz]=rot(0,-1.23);
  m.box(wx,3.18,wz,.98,.76,.66,travertineDark,yaw);
  m.box(x,3.96,z,1.21,.26,.5,gold,yaw);
  const [hx,hz]=rot(0,4.25);
  const hookY=4.43+boomLift;
  const cargoBaseY=1.51+Math.max(0,boomLift*.3);
  m.taper(hx,hookY,hz,.23,.17,.19,gold,6);
  m.taper(hx,cargoBaseY+.73,hz,.056,.056,Math.max(.6,hookY-cargoBaseY-.73),hoistCol,5);
  const cargoType = Math.floor(seed * 3) % 3;
  if(cargoType === 0){
    // Strapped timber shipping crate
    m.box(hx,cargoBaseY,hz,.98,.74,.85,0xbd7c48,yaw);
    for(const d of [-1,1]){
      const [sx,sz]=rot(d*.31,4.25);
      m.box(sx,cargoBaseY-.06,sz,.09,.86,.98,0x693f30,yaw);
      brace(0,4.25+d*.38,cargoBaseY+.77,4.25,cargoBaseY+1.32,.065,hoistCol);
    }
  } else if(cargoType === 1){
    // Bundled terracotta amphorae sling
    for(let k=0;k<3;k++){
      const [ax,az]=rot((k-1)*.26, 4.25+(k===1?.16:-.08));
      m.taper(ax,cargoBaseY,az,.13,.21,.52,k===1?romanBrick:terracotta,6);
      m.taper(ax,cargoBaseY+.52,az,.21,.08,.20,terracotta,6);
    }
    m.box(hx,cargoBaseY+.22,hz,.86,.10,.62,0x8f6642,yaw);
  } else {
    // Grain bale / merchant sack pallet
    m.box(hx,cargoBaseY,hz,1.08,.12,.92,cedar,yaw);
    m.box(hx,cargoBaseY+.12,hz,.94,.56,.78,0xd6be8f,yaw);
    m.box(hx,cargoBaseY+.36,hz,.98,.08,.82,0x8e603a,yaw);
  }
  // Grounded companion clutter beside the crane plinth
  const [cx,cz]=rot(1.78, -0.65);
  quayClutter(m,cx,y,cz,yaw+.4,parcelSeed(x,z));
}

// The shore shares the neutral, non-pickable promenade batches. Bay origins
// stay fixed as the construction front advances from the canal to the cape.
function dressCoast(p: WorldPlan, m: Masonry, cloth: Masonry, lights: number[],
  lamp: (x:number,y:number,z:number,h?:number)=>void) {
  const f=p.seafrontZ, c=p.canalX, h=p.canalHalfWidth(f), growth=coastGrowth(p);
  const pierCount=Math.max(1,Math.round(p.piers.length*growth));
  const wallY=.10;
  for(const side of [-1,1]){
    const inner=c+side*h, outer=side*p.seafrontHalfWidth;
    const run=10+(Math.abs(outer-inner)-10)*growth;
    // The existing bank ends at z=f and the canal quay tops out at .18.
    m.box(inner+side*(run+.08)/2,-1.62,f-4.46,run-.08,1.62+wallY,9.08,0xcdb08a);
    const bays=Math.ceil(run/7);
    for(let i=0;i<bays;i++){
      const w=Math.min(7,run-7*i);
      if(w<.16)continue;
      const x=inner+side*(i*7+w/2);
      const pier=p.piers.some((a,j)=>j<pierCount && Math.abs(a.x-x)<w/2+1.85);
      const mole=p.moles.some(a=>Math.abs(a.x-x)<w/2+2.35);
      if(!pier && !mole && i%8===5 && w>4){
        harborSteps(m,x,f+.08,w-.1,wallY,p.seaLevel);
        continue;
      }
      if(pier || mole)continue;
      m.box(x,-1.1,f-.16,w-.12,1.35,.61,i%3===0?0xc39570:0xb78760);
      m.box(x,.25,f-.24,w-.12,.16,.91,coping);
      if(i<2 || w<6.95)continue;
      const craneBay=i%12===4 && p.nSeats>=10 && growth>=.35;
      if(i%3===0)lamp(x+2.24,wallY,f-1.54,3.55);
      if(i%3===1 || craneBay){
        for(const d of [-1,1]){
          const u=x+d*2.35;
          m.taper(u,.41,f-.24,.26,.17,.42,bronze,6);
          m.taper(u,.83,f-.24,.29,.26,.14,0x95623c,6);
        }
      }else{
        for(let j=-2;j<=2;j++)m.box(x+j*1.52,.41,f-.24,.26,.58,.29,stone);
        m.box(x,.99,f-.24,6.65,.16,.44,coping);
      }
      if(growth<.35)continue;
      const baySeed=parcelSeed(i*3.7+side*11.3, side*7.1);
      if(craneBay){
        quayCrane(m,x,wallY,f-3.1,baySeed);
      }else if(i%12===7){
        seineRack(m,cloth,x,f-3.64,wallY);
        if(baySeed>.32) quayClutter(m,x+(side*1.85),wallY,f-1.85,baySeed*1.2,baySeed);
      }else if(i%12===2 || i%12===3){
        fishArcade(m,cloth,x,f-4.6,wallY,baySeed);
      }else if(i%12===9 && p.nSeats>=10){
        harborHorrea(m,x,f-5.65,wallY,baySeed);
        quayClutter(m,x-side*1.9,wallY,f-1.8,baySeed*.8,parcelSeed(i,side+19));
      }else if(i%3===1){
        // Scatter grounded amphorae, timber stacks, mooring ropes & barrels along open seawall bays
        quayClutter(m,x+(baySeed-.5)*2.6,wallY,f-2.15,(baySeed-.5)*1.4,baySeed);
      }
    }
  }

  for(const [i,pier] of p.piers.entries()){
    if(i>=pierCount)break;
    const length=6+(pier.length-6)*growth, x=pier.x;
    const steps=Math.ceil(length/.75);
    for(let j=0;j<steps;j++){
      const z=f+(j+.5)*length/steps;
      m.box(x,-.09,z,3.5,.31,length/steps-.05,growth<.15?stone:j%2?0x9e6843:0xb77e52);
      if(j%5===0 || j===steps-1)for(const d of [-1,1]){
        m.taper(x+d*1.48,-1.65,z,.17,.145,2.29,cedar,7);
        m.taper(x+d*1.48,.46,z,.21,.21,.11,bronze,7);
      }
    }
  }
  if(growth>=.12) for(const [i,mole] of p.moles.entries()){
    const x=mole.x, tip=mole.z+mole.length*growth, span=tip-f;
    // Arched Roman breakwater mole: recessed dark vaulted core + proud dressed piers & voussoir arches
    const coreHalfW = 1.98;
    m.box(x,-1.85,f+(span-.14)/2,coreHalfW*2,1.73,span+.14,0x5b4d3e);
    const archPitch = 4.2;
    const archCount = Math.max(1, Math.floor((span - 1.6) / archPitch));
    const pierStep = Math.max(2.4, (span - 1.2) / archCount);
    // Deck slab & ashlar parapet coping over the arched piers
    m.box(x,-.12,f+(span-.14)/2,4.46,.32,span+.14,travertineMid);
    for(const side of [-1,1]){
      const u=x+side*1.88;
      const flank=x+side*2.18;
      m.box(u,.2,f+(span-2)/2,.46,.46,span-2,travertine);
      m.box(u,.66,f+(span-2)/2,.58,.18,span-2,coping);
      // Vaulted piers & stone arch rings standing proud of the dark recessed core (zero Z-fighting!)
      for(let a=0;a<=archCount;a++){
        const pz = f + 0.6 + a * pierStep;
        m.box(flank,-1.85,pz,.44,1.95,.84,travertineDark);
        m.box(flank,.02,pz,.50,.14,.94,coping);
        if(a < archCount){
          const cz = pz + pierStep * 0.5;
          const rOpen = Math.max(0.7, pierStep * 0.5 - 0.42);
          for(let j=0;j<5;j++){
            const t0 = j * Math.PI / 5, t1 = (j + 1) * Math.PI / 5;
            const p0:Point = [flank + side*0.18, -1.05 + rOpen*0.62*Math.sin(t0), cz - rOpen*Math.cos(t0)];
            const p1:Point = [flank + side*0.18, -1.05 + rOpen*0.62*Math.sin(t1), cz - rOpen*Math.cos(t1)];
            const q0:Point = [flank + side*0.18, -1.05 + (rOpen+0.26)*0.68*Math.sin(t0), cz - (rOpen+0.26)*Math.cos(t0)];
            const q1:Point = [flank + side*0.18, -1.05 + (rOpen+0.26)*0.68*Math.sin(t1), cz - (rOpen+0.26)*Math.cos(t1)];
            m.panel(p0,p1,q1,q0,j%2?coping:travertine);
          }
          // Grounded bronze mooring bollard on alternating pier bays
          if(a%2===0){
            m.taper(x+side*1.58,.20,cz,.19,.15,.44,bronze,6);
            m.taper(x+side*1.58,.64,cz,.22,.20,.10,gold,6);
          }
        }
      }
      // Coastal limestone armor stones clustered along the outer submerged breakwater toe
      for(let j=0;j*2.8<span-2;j++){
        const rs = parcelSeed(j, i*3.3 + side);
        m.taper(x+side*2.32,-1.52,f+1.2+j*2.8,1.38+.3*rs,.92+.2*rs,1.25+.24*rs,rs>.5?limestoneRock:0x9b907c,6);
      }
    }
    m.taper(x,-1.7,tip,3.52,3.16,2.22,travertine,12);
    m.taper(x,.52,tip,3.26,3.26,.22,coping,12);
    if(i===1){
      // Classical travertine harbor beacon with lapis collar, verdigris dome & static bronze finial
      m.taper(x,.74,tip,1.65,1.44,.42,travertineDark,8);
      m.taper(x,1.16,tip,1.32,1.22,.16,lapisBand,8);
      m.taper(x,1.32,tip,1.20,.88,1.65,travertine,8);
      m.taper(x,2.97,tip,.90,.82,1.65,travertineMid,8);
      m.taper(x,4.62,tip,1.18,1.18,.34,bronze,8);
      m.taper(x,4.96,tip,.64,.64,1.26,0xffcb65,8);
      for(let j=0;j<6;j++){
        const a=tau*j/6;
        m.box(x+.83*Math.sin(a),4.96,tip+.83*Math.cos(a),.11,1.26,.11,bronze,a);
      }
      m.taper(x,6.22,tip,1.14,.22,.88,verdigris,10);
      m.taper(x,7.10,tip,.20,.02,.52,gold,6);
      for(const d of [-1,1])lights.push(x+d*.53,5.58,tip+.53,x+d*.53,5.58,tip-.53);
    }else{
      lamp(x,.74,tip,3.7);
    }
  }
  // Secret #5c: anchor both seawall-to-beach seams organically into weathered coastal limestone boulders (16–18 total)
  const rockPalette = [limestoneRock, 0x9b907c, 0x8a7f6c, 0xa89d88] as const;
  for (const side of [-1, 1] as const) {
    const inner = c + side * h;
    const outer = side * p.seafrontHalfWidth;
    const run = 10 + (Math.abs(outer - inner) - 10) * growth;
    const seamX = inner + side * run;
    for (let k = 0; k < 9; k++) {
      const rs = parcelSeed(k * 2.3 + side * 7.1, seamX * 0.13);
      const rs2 = parcelSeed(seamX * 0.17, k * 4.7 - side * 3.3);
      const bx = seamX + side * (-1.8 + k * 1.45 + (rs - 0.5) * 1.3);
      const bz = f + 0.35 + (rs2 - 0.42) * 5.2;
      const rBot = 1.45 + rs * 1.45;
      const rTop = rBot * (0.48 + rs2 * 0.28);
      const bh = 1.4 + rs2 * 1.65;
      m.taper(bx, -1.65, bz, rBot, rTop, bh, rockPalette[k % rockPalette.length]!, 7);
    }
  }
  capeLight(p,m,lights);
  if(growth>.48)saltWorks(p,m);
}

// Hollow planked Roman fishing & merchant boat with dark recessed bilge cavity, upturned stemposts,
// cargo, cross-thwarts, and realistic furled canvas (or softly slacked warm cream sail — zero white flag triangles!).
function mooredBoat(
  m:Masonry,
  cloth:Masonry,
  x:number,
  z:number,
  yaw:number,
  seaY:number,
  length:number,
  sailTint:number,
  seed:number,
  unfurled=false,
){
  const c=Math.cos(yaw),s=Math.sin(yaw);
  const pt=(u:number,v:number,h:number):Point=>[x+u*c+v*s,seaY+h,z-u*s+v*c];
  const halfL=length*0.5, beam=Math.max(1.22,length*0.30), halfB=beam*0.5;
  const hullBot=-0.30, gunwale=0.60, bilgeY=0.08, wallT=0.14;
  const hullDark=0x382519;
  const hullMid=seed>0.5?0x70472b:0x7d5031;
  const hullRim=0x462d1c;
  const bodyLen=length*0.56;
  // Recessed dark planked bilge floor cavity (true hollow interior!)
  m.box(...pt(0,0,hullBot),beam-wallT*2,bilgeY-hullBot,bodyLen,hullDark,yaw);
  // Port & starboard hollow hull walls rising above the bilge cavity
  for(const side of [-1,1]){
    m.box(...pt(side*(halfB-wallT*0.5),0,hullBot),wallT,gunwale-hullBot,bodyLen,hullMid,yaw);
    // Heavy dark oak rub-rail gunwale cap
    m.box(...pt(side*halfB,0,gunwale-0.08),wallT+0.07,0.11,bodyLen+0.08,hullRim,yaw);
  }
  // Curved tapered hollow bow (+Z) & stern (-Z) ends with upturned Roman stemposts
  for(const dir of [-1,1]){
    const midZ=dir*bodyLen*0.5;
    const tipZ=dir*halfL;
    const pL0=pt(-halfB,midZ,hullBot), pR0=pt(halfB,midZ,hullBot);
    const pL1=pt(-halfB,midZ,gunwale), pR1=pt(halfB,midZ,gunwale);
    const iL1=pt(-(halfB-wallT),midZ,gunwale), iR1=pt(halfB-wallT,midZ,gunwale);
    const tipB=pt(0,tipZ,hullBot+0.14), tipT=pt(0,tipZ+dir*0.18,gunwale+0.22);
    // Outer & inner strake walls
    m.panel(pL0,tipB,tipT,pL1,hullMid);
    m.panel(tipB,pR0,pR1,tipT,hullMid);
    m.panel(iL1,tipT,pt(0,tipZ*0.86,bilgeY),pt(-(halfB-wallT),midZ,bilgeY),hullDark);
    m.panel(tipT,iR1,pt(halfB-wallT,midZ,bilgeY),pt(0,tipZ*0.86,bilgeY),hullDark);
    // Low raised fore/stern bulkhead cap leaving midship open
    m.triangle(pL1,tipT,pR1,hullRim);
    // Carved upturned Roman stempost finial
    m.box(...pt(0,tipZ+dir*0.14,gunwale),0.14,0.56,0.17,hullRim,yaw);
  }
  // Transverse rowing thwarts & keel floor ribs across open bilge
  for(const tv of [-bodyLen*0.30,0,bodyLen*0.30]){
    m.box(...pt(0,tv,bilgeY+0.22),beam-wallT*1.6,0.065,0.22,0x8f623e,yaw);
  }
  // Cargo tucked cleanly inside the open hull cavity (amphorae, wicker fish-baskets, oak crate)
  m.taper(...pt(-0.22,-bodyLen*0.15,bilgeY+0.02),0.19,0.14,0.32,0x9e7e4e,6);
  m.taper(...pt(0.24,bodyLen*0.14,bilgeY+0.02),0.13,0.21,0.36,0x9c4632,6);
  m.box(...pt(0.18,-bodyLen*0.18,bilgeY+0.02),0.36,0.26,0.36,0x7d5438,yaw+0.25);
  // Mast, angled lateen yardarm & authentic furled canvas bundle (or slacked weathered cream sail)
  const mastH=length*0.58;
  m.taper(...pt(0,length*0.02,bilgeY+0.04),0.085,0.055,mastH,0x5a3b26,6);
  const yBase=mastH*0.54;
  const yardA=pt(-0.06,-length*0.28,yBase+0.18);
  const yardB=pt(0.06,length*0.30,yBase+0.88);
  const yardC=pt(0.06,length*0.30,yBase+0.99);
  const yardD=pt(-0.06,-length*0.28,yBase+0.29);
  m.panel(yardA,yardB,yardC,yardD,hullRim);
  if(unfurled){
    // Softly slacked warm cream weathered canvas (NEVER pure #ffffff!)
    const sStart=cloth.positions.length;
    cloth.panel(
      pt(0.05,-length*0.24,yBase+0.22),
      pt(0.05,length*0.26,yBase+0.84),
      pt(0.22,length*0.18,yBase+0.18),
      pt(0.18,-length*0.16,yBase-0.18),
      0xd8ccb0,
    );
    cloth.triangle(pt(0.18,-length*0.16,yBase-0.18),pt(0.22,length*0.18,yBase+0.18),pt(0.26,0.0,yBase-0.22),sailTint);
    cloth.flutter(sStart,0.12);
  } else {
    // Neatly furled weathered canvas roll lashed tightly along the yardarm
    const steps=5;
    for(let k=0;k<steps;k++){
      const t=(k+0.5)/steps;
      const rx=-0.02+0.04*t;
      const rz=-length*0.24+(length*0.50)*t;
      const ry=yBase+0.16+0.68*t;
      m.taper(...pt(rx,rz,ry-0.08),0.13,0.12,0.18,k%2===0?0xc9baa0:sailTint,6);
    }
  }
}

// Rotated colonnaded Caesar V fish-market hall for West (`facing=+1`, +X) and East (`facing=-1`, -X) quays.
// Full 360° honesty: solid articulated Roman brick rear wall, dark recessed windows, plinth AO, corrugated terracotta roof & travertine gable copings.
function sideBasinFishHall(m:Masonry,cloth:Masonry,x:number,z:number,y:number,seed:number,facing:1|-1=1){
  const bays=seed>0.5?3:2;
  const baySpan=bays===3?2.55:3.05;
  const halfSpan=bays*baySpan*0.5;
  const spring=y+2.24, eaves=spring+1.14;
  const roofTint=seed>0.45?0x8c4028:0x9f4b2f;
  const awningTint=BASIN_SILK[Math.floor(seed*BASIN_SILK.length)%BASIN_SILK.length]!;
  // Dark recessed plinth contact-AO base grounding hall flush onto stone apron
  m.box(x,y-.01,z,3.82,.14,halfSpan*2+.92,0x5c5040);
  m.box(x,y+.12,z,3.58,.16,halfSpan*2+.70,0x8f7e63);
  // Solid articulated rear wall (-facing) in warm Roman brick with recessed dark windows
  const backX=x-facing*1.32;
  m.box(backX,y+.28,z,.46,eaves-(y+.28),halfSpan*2+.28,seed>0.48?0x9f6b4b:0xb09d7e);
  for(let bi=0;bi<bays;bi++){
    const cz=z-halfSpan+(bi+0.5)*baySpan;
    m.box(backX-facing*.24,y+.92,cz,.08,1.38,baySpan*.50,0x352b24);
    m.box(backX-facing*.26,y+2.26,cz,.12,.14,baySpan*.58,0xbca889);
    m.box(backX-facing*.26,y+.86,cz,.12,.11,baySpan*.58,0xbca889);
  }
  for(const side of [-1,1]){
    const fx=x+side*1.55;
    for(let bi=0;bi<=bays;bi++){
      const vz=z-halfSpan+bi*baySpan;
      m.box(fx,y+.26,vz,.52,.28,.52,0x8e7c60);
      m.taper(fx,y+.54,vz,.21,.16,1.50,0xbca889,6);
      m.box(fx,spring-.19,vz,.54,.19,.54,0xc9b697);
      m.box(fx,spring,vz,.38,1.14,.44,0xbca889);
    }
    for(let bi=0;bi<bays;bi++){
      const cz=z-halfSpan+(bi+0.5)*baySpan;
      const archHalf=baySpan*0.42;
      const arc=(j:number,d:number):Point=>[fx+d,spring+.82*Math.sin(j*Math.PI/6),cz-archHalf*Math.cos(j*Math.PI/6)];
      for(let j=0;j<6;j++){
        for(const d of [-.17,.17]){
          const a=arc(j,d),b=arc(j+1,d);
          m.panel(a,b,[b[0],eaves,b[2]],[a[0],eaves,a[2]],j%2?0xbca889:0xc9b697);
        }
        m.panel(arc(j,-.17),arc(j,.17),arc(j+1,.17),arc(j+1,-.17),0x6e604a);
      }
      m.box(fx+side*.24,eaves-.32,cz,.22,.34,.28,0xc9b697);
    }
    m.box(fx,eaves-.04,z,.60,.14,halfSpan*2+.76,0x5a3e2c);
    m.box(fx,eaves+.06,z,.62,.14,halfSpan*2+.82,0x8e7c60);
    const edgeX=x+side*2.16;
    m.panel([edgeX,eaves+.20,z-halfSpan-.42],[edgeX,eaves+.20,z+halfSpan+.42],
      [x,eaves+1.16,z+halfSpan+.42],[x,eaves+1.16,z-halfSpan-.42],roofTint);
    const ribCount=Math.max(6,Math.floor((halfSpan*2)/0.65));
    for(let ri=0;ri<=ribCount;ri++){
      const rz=z-halfSpan-0.30+(ri/ribCount)*(halfSpan*2+0.60);
      m.panel([edgeX,eaves+.23,rz-.095],[edgeX,eaves+.23,rz+.095],
        [x,eaves+1.19,rz+.095],[x,eaves+1.19,rz-.095],ri%2===0?0xae5637:0x7d3722);
    }
    for(const end of [-1,1]){
      const gz=z+end*(halfSpan+.40);
      m.panel([edgeX,eaves+.22,gz-.08],[edgeX,eaves+.22,gz+.08],[x,eaves+1.21,gz+.08],[x,eaves+1.21,gz-.08],0xc9b697);
    }
    m.box(edgeX,eaves+.06,z,.16,.14,halfSpan*2+.90,0x7d3722);
    if(side===facing){
      const reach=1.08+(seed%0.28)*0.78;
      const yOut=eaves-0.34-reach*0.20;
      const spanZ=halfSpan*0.86;
      const sStart=cloth.positions.length;
      const tipX=edgeX+facing*reach;
      cloth.panel([edgeX+facing*.04,eaves-.02,z-spanZ],[edgeX+facing*.04,eaves-.02,z+spanZ],
        [tipX,yOut,z+spanZ],[tipX,yOut,z-spanZ],awningTint);
      cloth.panel([tipX,yOut,z+spanZ],[tipX,yOut,z-spanZ],
        [tipX,yOut-.22,z-spanZ],[tipX,yOut-.22,z+spanZ],0xd8ccb2);
      cloth.flutter(sStart,0.12);
    }
  }
  m.box(x,eaves+1.12,z,.26,.18,halfSpan*2+.98,0xc9b697);
  for(const end of [-1,1]){
    const ez=z+end*(halfSpan+.10);
    m.triangle([x-1.75,eaves+.20,ez],[x+1.75,eaves+.20,ez],[x,eaves+1.16,ez],0xb09d7e);
  }
  for(let bi=0;bi<bays;bi++){
    const cz=z-halfSpan+(bi+0.5)*baySpan;
    const tblD=baySpan*0.76;
    m.box(x+facing*.34,y+.26,cz,1.06,.74,tblD,0x5a3e2c);
    m.box(x+facing*.34,y+1.00,cz,1.22,.13,tblD+.16,0xbca889);
    for(let k=-1;k<=1;k++){
      const pz=cz+k*0.48;
      if((bi+k)%2===0)m.taper(x+facing*.36,y+1.13,pz,.16,.13,.22,0x8f7e63,6);
      else m.taper(x+facing*.36,y+1.13,pz,.12,.20,.34,0x9c4632,6);
    }
  }
}

// Dress the rectangular Inner Harbor Basin (Round 3): curb-flush weathered travertine aprons
// (0 grass moat, 0 North Forum void!), twin matching 3-bay Roman horrea flanking an elevated 2-tier
// octagonal fountain court, basin-facing rotated W/E horrea (2 per flank), >= 4.5m crane/palm clearance,
// and filled NW/NE/SW/SE harbor shoulders.
/** Progressive 7-stage Inner Harbor Basin milestone resolver from cumulative harbor trades (#969 #2). */
export type HarborTradeStage = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const HARBOR_TRADE_STAGE_THRESHOLDS: readonly number[] = [0, 1, 12, 45, 150, 500, 1500];
export const HARBOR_TRADE_STAGE_LABELS: readonly string[] = [
  "Starter Basin",
  "First Landing",
  "Local Fish Market",
  "Regional Quay",
  "Maritime Plaza",
  "Bustling Port",
  "Imperial Emporium",
];
export function harborTradeStageFromCount(trades: number): HarborTradeStage {
  const n = Number.isFinite(trades) ? Math.max(0, trades) : 0;
  if (n >= 1500) return 6;
  if (n >= 500) return 5;
  if (n >= 150) return 4;
  if (n >= 45) return 3;
  if (n >= 12) return 2;
  if (n >= 1) return 1;
  return 0;
}

function dressInnerHarborBasin(
  p:WorldPlan,
  graph:CityRoadGraph,
  m:Masonry,
  cloth:Masonry,
  lights:number[],
  lamp:(x:number,y:number,z:number,h:number,skipPool?:boolean,target?:Masonry)=>void,
  stageBuckets?: Array<{ m: Masonry; cloth: Masonry }>,
){
  const bm = (st: HarborTradeStage): Masonry => stageBuckets ? stageBuckets[st]!.m : m;
  const bc = (st: HarborTradeStage): Masonry => stageBuckets ? stageBuckets[st]!.cloth : cloth;
  const cx=p.canalX;
  const cz=p.canalRange[0];
  const h=p.canalHalfWidth(cz);
  const B=2*h;
  const seaY=p.seaLevel;
  const apronY=0.14;
  const courtY=0.175; // strictly below CURB_TOP_Y=0.21, above grass & apronY=0.14!

  // GL-3: 2D spatial grid over paved (non-lane) road segments so `distToPavedRoad` runs in O(1) local lookups
  // instead of scanning every road segment for every apron sub-tile and harbor prop.
  const pavedSegs: Array<{ ax: number; az: number; dx: number; dz: number; invLenSq: number; halfW: number }> = [];
  const roadGrid = new Map<number, number[]>();
  const ROAD_CELL = 16;
  const ROAD_PAD = 10;
  const roadCellKey = (gx: number, gz: number) => ((gx + 32768) << 16) | ((gz + 32768) & 0xffff);
  for (const seg of graph.roadSegments) {
    if (seg.tier === "lane") continue;
    const a = graph.roadNodes[seg.u]!, b = graph.roadNodes[seg.v]!;
    const dx = b.x - a.x, dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz || 1;
    const halfW = seg.width * 0.5;
    const idx = pavedSegs.length;
    pavedSegs.push({ ax: a.x, az: a.z, dx, dz, invLenSq: 1 / lenSq, halfW });
    const pad = halfW + ROAD_PAD;
    const gx0 = Math.floor((Math.min(a.x, b.x) - pad) / ROAD_CELL);
    const gx1 = Math.floor((Math.max(a.x, b.x) + pad) / ROAD_CELL);
    const gz0 = Math.floor((Math.min(a.z, b.z) - pad) / ROAD_CELL);
    const gz1 = Math.floor((Math.max(a.z, b.z) + pad) / ROAD_CELL);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const k = roadCellKey(gx, gz);
        let bucket = roadGrid.get(k);
        if (!bucket) { bucket = []; roadGrid.set(k, bucket); }
        bucket.push(idx);
      }
    }
  }
  const segStamp = new Int32Array(pavedSegs.length);
  let queryStamp = 0;

  const distToPavedRoad=(px:number,pz:number):number=>{
    const bucket = roadGrid.get(roadCellKey(Math.floor(px / ROAD_CELL), Math.floor(pz / ROAD_CELL)));
    if (!bucket) return Infinity;
    queryStamp++;
    let best=Infinity;
    for(let i=0;i<bucket.length;i++){
      const idx=bucket[i]!;
      if(segStamp[idx]===queryStamp)continue;
      segStamp[idx]=queryStamp;
      const s=pavedSegs[idx]!;
      const t=Math.max(0,Math.min(1,((px-s.ax)*s.dx+(pz-s.az)*s.dz)*s.invLenSq));
      const d=Math.hypot(px-(s.ax+s.dx*t),pz-(s.az+s.dz*t))-s.halfW;
      if(d<best)best=d;
    }
    return best;
  };
  const isClearOfRoads=(px:number,pz:number,pad:number):boolean=>distToPavedRoad(px,pz)>=pad;

  // 1. Subtle warm ashlar travertine aprons with 4x4 curb-hugging sub-tiles tucked cleanly to 0.02m of raised curbs
  //    (eliminates the ~1.5m dark-green grass moat around N, W, E avenues & breaks up tan checkerboards!)
  const paveApron=(x0:number,x1:number,z0:number,z1:number,topY=apronY)=>{
    const tileW=3.2, tileD=3.2;
    const nx=Math.max(1,Math.ceil((x1-x0)/tileW));
    const nz=Math.max(1,Math.ceil((z1-z0)/tileD));
    const dw=(x1-x0)/nx, dd=(z1-z0)/nz;
    for(let ix=0;ix<nx;ix++)for(let iz=0;iz<nz;iz++){
      const tx=x0+(ix+0.5)*dw, tz=z0+(iz+0.5)*dd;
      const dEdge=distToPavedRoad(tx,tz);
      if(dEdge>=Math.hypot(dw,dd)*0.52+0.12){
        const s=parcelSeed(tx*1.3,tz*1.7);
        const tone=s>0.74?0xc0b093:s>0.48?0xb8a688:s>0.24?0xb09e81:0xa69477;
        m.box(tx,-0.04,tz,dw-0.04,topY+0.04,dd-0.04,tone);
      } else if(dEdge>=-Math.hypot(dw,dd)*0.52-0.12){
        const sub=4, sw=dw/sub, sd=dd/sub;
        for(let sx=0;sx<sub;sx++)for(let sz=0;sz<sub;sz++){
          const ux=x0+ix*dw+(sx+0.5)*sw, uz=z0+iz*dd+(sz+0.5)*sd;
          if(distToPavedRoad(ux,uz)<-0.06)continue;
          const s=parcelSeed(ux*1.7,uz*1.3);
          const tone=s>0.65?0xbab095:s>0.32?0xb09f82:0xa49275;
          m.box(ux,-0.04,uz,sw-0.02,topY+0.04,sd-0.02,tone);
        }
      }
    }
  };
  paveApron(cx-B-24.0,cx+B+24.0,cz-B-38.0,cz-B-0.2);
  paveApron(cx-B-24.0,cx-B-0.2,cz-B-0.2,cz+B+15.0);
  paveApron(cx+B+0.2,cx+B+24.0,cz-B-0.2,cz+B+15.0);
  paveApron(cx-B-0.2,cx-h-0.2,cz+B+0.2,cz+B+15.0);
  paveApron(cx+h+0.2,cx+B+0.2,cz+B+0.2,cz+B+15.0);

  // Elevated curb-flush North Market Forum court terrace (y = courtY = 0.175 -> ZERO bare green/brown grass void or north sidewalk seam!)
  paveApron(cx-B*0.86,cx+B*0.86,cz-B-36.0,cz-B-8.0,courtY);
  // Subtle darker dressed stone axial walkway & transverse border courses leading straight to the central fountain
  m.box(cx,-0.04,cz-B-12.5,4.2,courtY+0.06,10.5,0x9b8c72);
  m.box(cx,-0.04,cz-B-16.8,B*1.28,courtY+0.05,1.1,0x82735c);
  m.box(cx,-0.04,cz-B-8.6,B*1.64,courtY+0.055,0.75,0x82735c);
  // Darker dressed stone quay apron runner framing W & E Horrea approaches
  m.box(cx-B-10.0,-0.04,cz-B*0.08,1.1,apronY+0.055,B*1.12,0x82735c);
  m.box(cx+B+10.0,-0.04,cz-B*0.08,1.1,apronY+0.055,B*1.12,0x82735c);

  // Damp dark-moss/algae waterline staining band along ALL 3 basin quay walls (N, W, E) + SW/SE wings!
  const algaeCol=0x2c3a30;
  m.box(cx,seaY-0.08,cz-B-0.05,B*2,0.44,0.22,algaeCol);
  m.box(cx-B-0.05,seaY-0.08,cz,0.22,0.44,B*2,algaeCol);
  m.box(cx+B+0.05,seaY-0.08,cz,0.22,0.44,B*2,algaeCol);
  m.box(cx-(B+h)*0.5,seaY-0.08,cz+B+0.05,B-h,0.44,0.22,algaeCol);
  m.box(cx+(B+h)*0.5,seaY-0.08,cz+B+0.05,B-h,0.44,0.22,algaeCol);
  // Dark weathered stone border coping bands framing the quay edge
  m.box(cx,apronY,cz-B-0.75,B*2+1.2,0.06,0.55,0x7d6e56);
  m.box(cx-B-0.75,apronY,cz,0.55,0.06,B*2+1.2,0x7d6e56);
  m.box(cx+B+0.75,apronY,cz,0.55,0.06,B*2+1.2,0x7d6e56);

  // Dedicated clear quay-edge cargo berths for all 3 treadwheel cranes (>= 4.8m clear of ALL palms, halls & stalls!)
  const craneBerths:Array<[number,number,number,number]>=[
    [cx+B*0.10,cz-B-2.15,0.42,0],          // North quay crane: jib sweeps +Z over North pier ships
    [cx-B-2.15,cz+B*0.08,0.62,Math.PI/2],  // West quay crane: jib sweeps +X over West basin water
    [cx+B+2.15,cz+B*0.08,0.74,-Math.PI/2], // East quay crane: jib sweeps -X over East basin water
  ];
  const isClearOfCranes=(px:number,pz:number,pad=4.8):boolean=>{
    for(const [kx,kz] of craneBerths){
      if(Math.hypot(px-kx,pz-kz)<pad)return false;
    }
    return true;
  };
  for(const [ci, [kx,kz,kSeed,kYaw]] of craneBerths.entries()){
    // Progressive cranes: Stage 2 (North), Stage 3 (West), Stage 5 (East) (#969 #2)
    const cm = bm(ci === 0 ? 2 : ci === 1 ? 3 : 5);
    cm.box(kx,apronY-.02,kz,3.6,.09,3.6,0x7b6c55);
    quayCrane(cm,kx,apronY+.06,kz,kSeed,kYaw);
  }

  // 2. Quay-edge grounded stone bollards & warm bronze harbor lanterns (Stage 1: First Landing)
  const b1 = bm(1);
  for(let x=cx-B+4;x<=cx+B-4;x+=10.5){
    const qz=cz-B-1.15;
    if(!isClearOfCranes(x,qz,3.2))continue;
    b1.box(x,apronY,qz,.58,.08,.58,0x5c5040);
    b1.taper(x,apronY+.08,qz,.22,.16,.44,0xa39072,6);
    if(Math.abs(Math.round((x-(cx-B))/10.5))%2===0 && isClearOfCranes(x+1.8,qz-0.8,3.8)){
      lamp(x+1.8,apronY,qz-0.8,3.6,true,b1);
    }
  }
  for(let z=cz-B+5;z<=cz+B-5;z+=10.5){
    for(const side of [-1,1] as const){
      const qx=cx+side*(B+1.15);
      if(!isClearOfCranes(qx,z,3.2))continue;
      b1.box(qx,apronY,z,.58,.08,.58,0x5c5040);
      b1.taper(qx,apronY+.08,z,.22,.16,.44,0xa39072,6);
      if(Math.abs(Math.round((z-(cz-B))/10.5))%2===0 && isClearOfCranes(qx+side*0.8,z+1.8,3.8)){
        lamp(qx+side*0.8,apronY,z+1.8,3.6,true,b1);
      }
    }
  }

  // 3. Coastal Palms (Stage 3: first 4 corners; Stage 5: full palm promenade)
  const palmSpots:Array<[number,number,number]>=[
    [cx-B-3.0,cz-B-3.0,5.9],
    [cx-B*0.86,cz-B-2.7,5.4],
    [cx+B*0.86,cz-B-2.7,6.0],
    [cx+B+3.0,cz-B-3.0,6.1],
    [cx-B-2.8,cz-B*0.78,5.6],
    [cx-B-2.8,cz+B*0.78,5.8],
    [cx+B+2.8,cz-B*0.78,5.7],
    [cx+B+2.8,cz+B*0.78,5.9],
    [cx-B*0.84,cz+B+3.0,5.6],
    [cx+B*0.84,cz+B+3.0,5.8],
  ];
  for(const [pi, [px,pz,ph]] of palmSpots.entries()){
    if(!isClearOfRoads(px,pz,1.6) || !isClearOfCranes(px,pz,6.0))continue;
    const pm = bm(pi < 4 ? 3 : 5);
    pm.taper(px,apronY,pz,.62,.54,.14,0x5c5040,6);
    palm(pm,px,apronY+.12,pz,ph);
  }

  // Muted sun-faded Caesar V striped linen stalls (grounded plinth AO, strict crane/palm clearance!)
  const addStall=(sx:number,sz:number,alongX:boolean,idx:number,baseY=apronY,st:HarborTradeStage=2)=>{
    if(!isClearOfRoads(sx,sz,1.8) || !isClearOfCranes(sx,sz,4.8))return;
    for(const [px,pz] of palmSpots) if(Math.hypot(sx-px,sz-pz)<2.9)return;
    const sm=bm(st), sc=bc(st);
    const pPt=(a:number,b:number,hh:number):Point=>alongX?[sx+b,baseY+hh,sz+a]:[sx+a,baseY+hh,sz+b];
    sm.box(sx,baseY-.01,sz,alongX?2.72:2.04,.10,alongX?2.04:2.72,0x5c5040);
    for(const u of [-0.88,0.88])for(const v of [-1.22,1.22])sm.box(...pPt(u,v,.08),0.1,2.0,0.1,0x5a3e2c);
    sm.box(sx,baseY+.08,sz,alongX?2.48:1.80,0.74,alongX?1.80:2.48,0x6e4a31);
    sm.box(sx,baseY+0.80,sz,alongX?2.58:1.98,0.12,alongX?1.98:2.58,0xbca889);
    const tint=BASIN_SILK[idx%BASIN_SILK.length]!;
    for(let j=0;j<7;j++){
      const a=-1.47+j*0.42, b=a+0.42, col=j%2===0?tint:0xd8ccb2;
      for(const u of [-1.14,1.14]){
        sc.panel(pPt(0,a,2.60),pPt(0,b,2.60),pPt(u,b,2.00),pPt(u,a,2.00),col);
        sc.panel(pPt(u,a,2.01),pPt(u,b,2.01),pPt(u,b,1.82),pPt(u,a,1.82),col);
      }
    }
  };

  // 4. North Quay & Market Forum: Stage 0 gets 1 humble fish shed; Stage 1 gets 1st Horrea;
  //    Stage 2 gets 2nd fish shed + stalls; Stage 4 gets central fountain plaza & 2nd Horrea!
  for(const [i,hx] of [cx-B*0.48,cx+B*0.48].entries()){
    const hz=cz-B-6.8;
    if(!isClearOfRoads(hx,hz,2.4))continue;
    const st:HarborTradeStage=i===0?0:2;
    fishArcade(bm(st),bc(st),hx,hz,apronY,0.38+i*0.36);
    quayClutter(bm(st),hx+(i===0?-3.8:3.8),apronY,cz-B-2.9,i*0.9,0.4+i*0.18);
  }
  [cx-B*0.74,cx-B*0.20,cx+B*0.36,cx+B*0.74].forEach((sx,i)=>addStall(sx,cz-B-3.6,true,i,apronY,2));
  for(const [i,hx] of [cx-B*0.44,cx+B*0.44].entries()){
    const hz=cz-B-16.8;
    if(isClearOfRoads(hx,hz,2.2))harborHorrea(bm(i===0?1:4),hx,hz,courtY,0.62+i*0.12,0,3);
  }
  // Stage 4 (Maritime Plaza): elevated 2-tier octagonal marble fountain + boxwood borders!
  {
    const fm=bm(4);
    const fx=cx, fz=cz-B-15.6;
    fm.taper(fx,courtY,fz,3.45,3.25,.20,0x7d6e56,8);
    fm.taper(fx,courtY+.20,fz,2.95,2.85,.22,0xbca889,8);
    fm.taper(fx,courtY+.42,fz,2.45,2.58,.52,0xc9b697,8);
    fm.taper(fx,courtY+.92,fz,2.15,2.15,.06,0x2f7f88,8);
    fm.taper(fx,courtY+.95,fz,.48,.34,1.08,0xd4c3a4,8);
    fm.taper(fx,courtY+1.98,fz,.34,1.18,.26,0xc9b697,8);
    fm.taper(fx,courtY+2.22,fz,.98,.98,.05,0x3c919a,8);
    fm.taper(fx,courtY+2.24,fz,.22,.12,.68,0xd4c3a4,8);
    fm.taper(fx,courtY+2.90,fz,.18,.48,.16,0xc9b697,8);
    fm.taper(fx,courtY+3.04,fz,.11,.02,.28,0x8cb8bc,8);
    for(const [ox,oz] of [[-4.8,-3.2],[4.8,-3.2],[-4.8,3.2],[4.8,3.2]] as const){
      bed(fm,fx+ox,courtY,fz+oz,2.2,1.6,0,0);
    }
    quayClutter(fm,fx-3.4,courtY,fz+4.4,0.2,0.42);
    quayClutter(fm,fx+3.4,courtY,fz+4.4,-0.3,0.75);
  }
  for(const [dx,dz] of [[-B*0.76,-B-16.4],[B*0.76,-B-16.4]] as const){
    const bx=cx+dx, bz=cz+dz;
    if(!isClearOfRoads(bx,bz,1.8))continue;
    const fm=bm(4);
    bed(fm,bx,courtY,bz,4.6,2.8,0,0.48);
    cypress(fm,bx-1.3,courtY+0.44,bz,4.1);
    cypress(fm,bx+1.3,courtY+0.44,bz,3.8);
  }

  // 5. West Quay: Stage 3 first fish hall; Stage 5 second fish hall & stalls; Stage 6 full 3-bay Horrea!
  for(let i=0;i<2;i++){
    const hx=cx-B-6.8, hz=[cz-B*0.44,cz+B*0.36][i]!;
    if(!isClearOfRoads(hx,hz,2.4))continue;
    const st:HarborTradeStage=i===0?3:5;
    sideBasinFishHall(bm(st),bc(st),hx,hz,apronY,0.32+i*0.35,1);
    quayClutter(bm(st),cx-B-3.0,apronY,hz+(i===0?-3.8:3.8),Math.PI*0.5+i*0.7,0.5+i*0.2);
  }
  [cz-B*0.64,cz-B*0.22,cz+B*0.56,cz+B*0.86].forEach((sz,i)=>addStall(cx-B-3.6,sz,false,i+1,apronY,5));
  for(const [i,hz] of [cz-B*0.44,cz+B*0.26].entries()){
    if(isClearOfRoads(cx-B-14.2,hz,2.0))harborHorrea(bm(6),cx-B-14.2,hz,apronY,0.78+i*0.14,Math.PI/2,3);
  }

  // 6. East Quay: Stage 3 first fish hall; Stage 5 second fish hall & stalls; Stage 6 full 3-bay Horrea!
  for(let i=0;i<2;i++){
    const hx=cx+B+6.8, hz=[cz-B*0.44,cz+B*0.36][i]!;
    if(!isClearOfRoads(hx,hz,2.4))continue;
    const st:HarborTradeStage=i===0?3:5;
    sideBasinFishHall(bm(st),bc(st),hx,hz,apronY,0.52+i*0.28,-1);
    quayClutter(bm(st),cx+B+3.0,apronY,hz+(i===0?-3.8:3.8),-Math.PI*0.5+i*0.6,0.6+i*0.2);
  }
  [cz-B*0.64,cz-B*0.22,cz+B*0.56,cz+B*0.86].forEach((sz,i)=>addStall(cx+B+3.6,sz,false,i+2,apronY,5));
  for(const [i,hz] of [cz-B*0.44,cz+B*0.26].entries()){
    if(isClearOfRoads(cx+B+14.2,hz,2.0))harborHorrea(bm(6),cx+B+14.2,hz,apronY,0.52+i*0.21,-Math.PI/2,3);
  }

  // NW & NE back-corner sheds & cypress beds (Stage 6: Maxed Imperial Emporium)
  for(const side of [-1,1] as const){
    const sx=cx+side*(B+12.2), sz=cz-B-13.2;
    if(isClearOfRoads(sx,sz,2.2)){
      fishArcade(bm(6),bc(6),sx,sz,apronY,side<0?0.28:0.71);
      quayClutter(bm(6),sx-side*4.2,apronY,sz+3.0,side*0.5,0.65);
    }
    const px=cx+side*(B+11.5), pz=cz-B-5.8;
    if(isClearOfRoads(px,pz,1.8)){
      bed(bm(6),px,apronY,pz,3.8,2.2,0,0.42);
      cypress(bm(6),px-0.9,apronY+0.44,pz,3.6);
      cypress(bm(6),px+0.9,apronY+0.44,pz,3.9);
    }
  }

  // South-West & South-East canal shoulders (Stage 6)
  for(const side of [-1,1] as const){
    const rx=cx+side*B*0.74, rz=cz+B+5.8;
    if(isClearOfRoads(rx,rz,2.0)){
      seineRack(bm(6),bc(6),rx,rz,apronY);
      quayClutter(bm(6),cx+side*B*0.58,apronY,cz+B+2.8,side*0.4,side<0?0.72:0.55);
      addStall(cx+side*B*0.86,cz+B+3.2,true,side<0?0:3,apronY,6);
    }
    const shX=cx+side*(B+10.5), shZ=cz+B+5.6;
    if(isClearOfRoads(shX,shZ,2.0)){
      harborHorrea(bm(6),shX,shZ,apronY,side<0?0.36:0.74,side<0?Math.PI/2:-Math.PI/2,2);
      quayClutter(bm(6),shX-side*4.0,apronY,shZ-1.8,side*0.8,0.48);
    }
  }

  // 7. Seven Weathered Dark-Oak Timber Finger Piers (1 pier per stage 0..6!)
  const buildPier=(pm:Masonry,px:number,pz:number,dirX:number,dirZ:number,len:number)=>{
    const width=2.30;
    const steps=Math.max(4,Math.ceil(len/0.85));
    const yaw=Math.atan2(dirX,dirZ);
    pm.box(px+dirX*0.25,-0.12,pz+dirZ*0.25,width+0.75,0.34,0.75,0x8e7c60,yaw);
    for(let j=0;j<steps;j++){
      const dist=(j+0.5)*len/steps;
      const sx=px+dirX*dist, sz=pz+dirZ*dist;
      pm.box(sx,-0.04,sz,width,0.22,len/steps-0.06,j%2?0x6e4a31:0x7d5438,yaw);
      if(j%4===0 || j===steps-1){
        for(const s of [-1,1]){
          const lx=sx+dirZ*s*(width*0.44), lz=sz-dirX*s*(width*0.44);
          pm.taper(lx,-1.45,lz,0.145,0.125,2.04,0x523927,7);
          pm.taper(lx,seaY-0.12,lz,0.152,0.148,0.44,0x2a362e,7);
          pm.taper(lx,0.56,lz,0.165,0.165,0.09,0x6e5942,7);
        }
        pm.box(sx,seaY+0.26,sz,width*0.86,0.12,0.14,0x473121,yaw);
      }
    }
    const cxP=px+dirX*(len-1.6), czP=pz+dirZ*(len-1.6);
    pm.taper(cxP+dirZ*0.55,0.18,czP-dirX*0.55,0.20,0.16,0.26,0x9e7e4e,6);
    const tx=px+dirX*(len-0.55), tz=pz+dirZ*(len-0.55);
    lamp(tx+dirZ*-0.65,0.18,tz+dirX*0.65,3.05,true,pm);
    if (pm === bm(0)) lights.push(tx+dirZ*-0.65,3.35,tz+dirX*0.65);
  };
  buildPier(bm(0),cx-B*0.46,cz-B+0.15,0,1,10.2);
  buildPier(bm(1),cx+B*0.30,cz-B+0.15,0,1,10.2);
  buildPier(bm(2),cx-B+0.15,cz-B*0.26,1,0,9.8);
  buildPier(bm(3),cx+B-0.15,cz-B*0.26,-1,0,9.8);
  buildPier(bm(4),cx-B+0.15,cz+B*0.42,1,0,9.8);
  buildPier(bm(5),cx+B-0.15,cz+B*0.42,-1,0,9.8);
  buildPier(bm(6),cx-B*0.68,cz+B-0.15,0,-1,8.2);

  // 8. Eight Moored Boats unlocking progressively (Stage 0 starts with lone skiff!)
  mooredBoat(bm(0),bc(0),cx-B*0.46+2.7,cz-B+6.4,0.04,seaY,7.2,BASIN_SILK[0]!,0.22,false);
  mooredBoat(bm(1),bc(1),cx-B*0.46-2.7,cz-B+6.8,-0.05,seaY,6.0,BASIN_SILK[1]!,0.64,false);
  mooredBoat(bm(2),bc(2),cx+B*0.30+2.7,cz-B+6.4,0.03,seaY,7.4,BASIN_SILK[2]!,0.41,true);
  mooredBoat(bm(3),bc(3),cx-B+6.6,cz-B*0.26+2.6,Math.PI*0.5+0.04,seaY,6.8,BASIN_SILK[3]!,0.77,false);
  mooredBoat(bm(4),bc(4),cx-B+6.2,cz+B*0.42-2.7,Math.PI*0.5-0.05,seaY,6.8,BASIN_SILK[0]!,0.33,true);
  mooredBoat(bm(5),bc(5),cx+B-6.6,cz-B*0.26+2.6,-Math.PI*0.5-0.04,seaY,6.8,BASIN_SILK[1]!,0.52,false);
  mooredBoat(bm(6),bc(6),cx+B-6.2,cz+B*0.42-2.7,-Math.PI*0.5+0.05,seaY,6.4,BASIN_SILK[0]!,0.19,false);
  mooredBoat(bm(6),bc(6),cx-B*0.68+2.7,cz+B-6.0,Math.PI+0.03,seaY,5.8,BASIN_SILK[4]!,0.85,false);
}

export function buildPromenade(
  graph: CityRoadGraph,
  avenues: readonly AvenueLight[] = [],
  stage = 3,
  loads = 0,
  berth?: HarborBerthAnchor,
  hasEastTheatre = false,
  useBasinStages = false,
  excludeSpots: ReadonlyArray<{ x: number; z: number; r?: number }> = [],
) {
  const plan=worldPlanFor(graph);
  const clearOfExcluded = (px: number, pz: number, minPad = RIVERFRONT_FOUNTAIN_CLEARANCE): boolean => {
    for (let ei = 0; ei < excludeSpots.length; ei++) {
      const sp = excludeSpots[ei]!;
      const req = Math.max(minPad, sp.r ?? 0);
      if ((px - sp.x) ** 2 + (pz - sp.z) ** 2 < req * req) return false;
    }
    return true;
  };
  const basins:Point[]=[];
  const fabric=new Masonry();
  const m = new Masonry();
  const lights: number[] = [];
  const basinStageBuckets = useBasinStages && plan.kind === "coastal"
    ? Array.from({ length: 7 }, () => ({ m: new Masonry(), cloth: new Masonry() }))
    : undefined;
  const pools: number[] = [];
  const poolColors: number[] = [];
  function lamp(x: number,y: number,z: number, h = 2.92, skipPool = false, target: Masonry = m) {
    target.taper(x,y,z,0.22,0.14,0.45,stone,5);
    target.taper(x,y+0.38,z,0.09,0.052,h-0.61,bronze,5);
    target.taper(x,y+h-0.27,z,0.12,0.24,0.11,gold,5);
    target.taper(x,y+h-0.16,z,0.15,0.19,0.39,0xffdc89,5);
    target.taper(x,y+h+0.23,z,0.28,0,0.30,bronze,5);
    if (target === m) lights.push(x,y+h,z);
    if (skipPool) return;
    for (let i=0;i<12;i++) {
      pools.push(x,y+0.055,z);
      poolColors.push(0.85,0.36,0.08);
      for (const a of [i*tau/12,(i+1)*tau/12]) {
        pools.push(x+Math.sin(a)*2.25,y+0.055,z+Math.cos(a)*2.25);
        poolColors.push(0,0,0);
      }
    }
  }

  function souk(x: number,y: number,z: number,yaw: number,tint: number) {
    const p = (a: number,b: number,h: number): Point =>
      [x+a*Math.cos(yaw)+b*Math.sin(yaw),y+h,z+b*Math.cos(yaw)-a*Math.sin(yaw)];
    for (const u of [-0.86,0.86]) for (const v of [-1.22,1.22]) {
      m.box(...p(u,v,0),0.1,2.1,0.1,cedar,yaw);
    }
    m.box(x,y,z,1.8,0.78,2.48,cedar,yaw);
    m.box(x,y+0.76,z,1.98,0.12,2.57,0xcb8d54,yaw);
    for (let j=0;j<7;j++) {
      const a = -1.47+j*0.42, b=a+0.42;
      const color = j%2 === 0 ? tint : 0xffe9bd;
      for (const u of [-1.16,1.16]) {
        fabric.panel(p(0,a,2.67),p(0,b,2.67),p(u,b,2.03),p(u,a,2.03),color);
        fabric.panel(p(u,a,2.04),p(u,b,2.04),p(u,b,1.84),p(u,a,1.84),color);
        fabric.triangle(p(u,a,1.84),p(u,b,1.84),p(u,(a+b)/2,1.7),color);
      }
    }
    for (const v of [-0.86,0,0.86]) {
      m.box(...p(0,v,0.88),1.57,0.11,0.78,0x623d27,yaw);
      for (let j=-1;j<=1;j++) m.taper(...p(j*0.42,v,0.98),0.25,0.12,0.26,v<0?0xea9636:v>0?0x96a345:0xdb3c1f,5);
    }
  }

  if(plan.kind==="coastal") {
    dressCoast(plan,m,fabric,lights,lamp);
    dressInnerHarborBasin(plan,graph,m,fabric,lights,lamp,basinStageBuckets);
  }

  // The promenade follows the same river function as the dressed stone
  // retaining wall. Keep the center of the towpath continuous, and use ONE
  // local bank tangent frame so benches and planter beds never collide.
  for (const {x,z,side,i,yaw} of quayStations(graph,plan)) {
    const y = 0.18;
    const angle = yaw;
    const c = Math.cos(angle), s = Math.sin(angle);
    const at = (outward: number, along: number, height = 0): Point => [
      x + side * outward * c + along * s,
      y + height,
      z - side * outward * s + along * c,
    ];
    const variation=parcelSeed(i,side);
    const nearHarborBerth =
      (!!berth && side === berth.side && Math.abs(z - berth.z) < 16.5) ||
      (side > 0 && Math.abs(z - graph.harborPos.z) < 16.5);
    const isCrane = !nearHarborBerth && (plan.kind==="valley" || (plan.nSeats>=10 && coastGrowth(plan)>.35)) && stage >= 2 && (i === 6 || i === 12);
    const isSouk = !isCrane && i % 3 === 1 && (stage >= 2 || i % 2 === 1);
    if (isCrane) {
      const [cx, , cz] = at(3.65, 0, 0);
      if (clearOfExcluded(cx, cz)) crane(m, cx, cz, side, angle);
    } else if (isSouk) {
      const [sx, , sz] = at(3.35, 0, 0);
      if (clearOfExcluded(sx, sz)) souk(sx, y, sz, angle, silk[(i + (side + 1)) % 5]!);
    } else {
      // Shift planter cleanly onto the -along bay (-2.35..+0.45) leaving a dedicated
      // >= 0.85u stone alcove beside it for the water-facing bench (+1.31..+2.99).
      const bedAlong = -0.95;
      const bedLen = 2.45 + variation * 0.30;
      const [bx, , bz] = at(3.65, bedAlong, 0);
      if (clearOfExcluded(bx, bz)) {
        const hasCenterTree = variation < 0.7;
        bed(m, bx, y, bz, 1.28, bedLen, angle, hasCenterTree ? 0.42 : 0);
        if (variation < 0.4) palm(m, bx, y + 0.44, bz, 4.8 + variation * 3.2);
        else if (variation < 0.7) olive(m, bx, y + 0.44, bz, 3.1 + variation * 0.8);
        else {
          for (const k of [-1, 0, 1]) {
            const [tx, , tz] = at(3.65, bedAlong + k * 0.76, 0);
            cypress(m, tx, y + 0.44, tz, 3.4 + variation * 1.4 - k * k * 0.9);
          }
        }
      }
    }
    if (i % 3 !== 1 && !isCrane) {
      // Water-facing slatted cedar bench in its own clear stone promenade recess
      // (along = +2.15, span [+1.31..+2.99] -> >= 0.86u clear of planter & >= 2.0u from palm trunk!).
      const benchAlong = 2.15;
      const [bcx, , bcz] = at(3.12, benchAlong, 0);
      if (clearOfExcluded(bcx, bcz)) {
        for (const d of [-1, 1]) {
          const [u, h, v] = at(3.12, benchAlong + d * 0.64, 0);
          m.box(u, h, v, 0.46, 0.43, 0.15, bronze, angle);
        }
        for (const k of [0, 1, 2]) m.box(...at(2.90 + 0.18 * k, benchAlong, 0.43), 0.15, 0.11, 1.68, cedar, angle);
        for (const k of [0, 1]) m.box(...at(3.38, benchAlong, 0.54 + 0.20 * k), 0.12, 0.18, 1.68, cedar, angle);
      }
    }
    // Step down the sloping strip between the wharf and bank road.
    for(let k=-2;k<=2;k++){
      const v=z+k*1.14;
      const bx=plan.canalCenterX(v)+side*(plan.canalHalfWidth(v)+5.48);
      if (!clearOfExcluded(bx, v)) continue;
      m.box(bx,-.15,v,1.5,.44,1.12,k%2?0xb39c7c:0xc2a987,angle);
      m.box(bx+.47*side,.29,v,.51,.21,1.12,0xe0c7a2,angle);
      if(k===-2 && variation>.28)cypress(m,bx,.29,v,3.4+variation*.9);
      else if(loads>0 && Math.abs(k)<=1 && i%3!==0){
        const h=.46+.2*parcelSeed(v,i);
        m.taper(bx,.29,v,.18,.36,h,0x995131,7);
        m.taper(bx,.29+h,v,.36,.15,.22,0xab6443,7);
        m.taper(bx,.51+h,v,.15,.17,.13,0xc17b4e,7);
      }
    }
    lamp(x+0.5*side,y,z, stage >= 3 ? 3.22 : stage >= 2 ? 2.98 : 2.58);
    // Stage 3 metropolis splendor: ornate bronze-and-gold harbor braziers flanking major quay bays
    if (stage >= 3 && (i === 4 || i === 8 || i === 10 || i === 14)) {
      const [brx, , brz] = at(0.95, 2.35, 0);
      m.taper(brx, y, brz, 0.34, 0.24, 0.38, stone, 6);
      m.taper(brx, y + 0.38, brz, 0.16, 0.28, 0.42, bronze, 6);
      m.taper(brx, y + 0.80, brz, 0.32, 0.36, 0.10, gold, 6);
      m.taper(brx, y + 0.90, brz, 0.22, 0.06, 0.24, 0xffb200, 6);
      lights.push(brx, y + 1.04, brz);
      for (let k = 0; k < 10; k++) {
        pools.push(brx, y + 0.036, brz);
        poolColors.push(1.0, 0.48, 0.11);
        for (const a of [k * tau / 10, (k + 1) * tau / 10]) {
          pools.push(brx + Math.sin(a) * 2.2, y + 0.036, brz + Math.cos(a) * 2.2);
          poolColors.push(0, 0, 0);
        }
      }
    }
    for (const j of [-2,2]) {
      const bx = x+side*0.31+Math.sin(angle)*j;
      const bz = z+Math.cos(angle)*j;
      // Wet olive-slate waterline foundation collar + timber mooring bollard
      m.taper(bx,-0.88,bz,0.28,0.24,0.44,0x3d4239,6);
      m.taper(bx,-0.44,bz,0.20,0.17,1.00,cedar,6);
      m.taper(bx,0.35,bz,0.22,0.22,0.13,stage >= 2 ? gold : bronze,6);
    }
    // Irregular natural riverbank reed tufts & wet stone blocks along quay foundation waterlines
    if (variation > 0.34 && !isCrane) {
      const reedCount = 3 + Math.floor(variation * 3);
      for (let r = 0; r < reedCount; r++) {
        const along = (parcelSeed(i + r * 3.1, side * 5.7) - 0.5) * 4.2;
        const [rx, , rz] = at(-0.18 - parcelSeed(r, i) * 0.22, along, 0);
        const rh = 0.58 + parcelSeed(r * 2.3, z) * 0.48;
        const start = m.positions.length;
        const ang = parcelSeed(i, r) * Math.PI;
        const ox = Math.cos(ang) * 0.08, oz = Math.sin(ang) * 0.08;
        m.triangle([rx - ox, -0.62, rz - oz], [rx + ox, -0.62, rz + oz], [rx + oz * 1.4, -0.62 + rh, rz - ox * 1.4], r % 2 === 0 ? 0x52643a : 0x627345);
        m.flutter(start, 0.72);
      }
      // Wet weathered foundation masonry ledge hugging the waterline
      const [wx, , wz] = at(0.08, (variation - 0.5) * 1.4, 0);
      m.box(wx, -0.82, wz, 0.46, 0.42, 2.2 + variation * 1.3, 0x474a40, angle);
    }
    if (loads>0 && !isCrane && !isSouk && i%(loads>10?3:5) === 2) {
      const [cx, , cz] = at(2.38, -0.85, 0);
      quayClutter(m, cx, y, cz, angle + (variation - 0.5) * 0.45, parcelSeed(i * 1.9, side * 3.7 + loads));
    } else if (!isCrane && !isSouk && variation > 0.58) {
      // Sparse grounded canal-quay cargo/rope clutter so bays never read copy-pasted
      const [cx, , cz] = at(2.12, -1.6 + variation * 1.4, 0);
      quayClutter(m, cx, y, cz, angle + (variation - 0.5) * 0.6, variation);
    }
  }

  // Stretch silk pennants from the bronze avenue lamps. Their footing is
  // the curb post generated by the active road mesh for this day.
  const placed: AvenueLight[] = [];
  for (const a of avenues) {
    if (placed.length >= 180) break;
    const {x,z,ux,uz,district} = a;
    if (plan.isWater(x,z,4.8)) continue;
    if (Math.abs(x) > 176 || Math.abs(z) > 176) continue;
    if (placed.some(p=>(p.x-x)**2+(p.z-z)**2 < 9**2)) continue;
    placed.push(a);
    lamp(x,CURB_TOP_Y,z,3.54);
    if (district > 0 && district%3 !== 0) continue;
    const point = (t:number,y:number,fold=0):Point => [x+ux*t-uz*fold,y,z+uz*t+ux*fold];
    const tint = silk[Math.abs(district)%silk.length]!;
    m.box(...point(0.61,3.32),1.48,0.07,0.07,gold,-Math.atan2(uz,ux));
    for (let j=0;j<4;j++) {
      const u=0.25+j*0.24,v=u+0.24;
      const p=0.067*Math.sin(j*2.7), q=0.067*Math.sin((j+1)*2.7);
      fabric.panel(point(u,3.32),point(v,3.32),point(v,2.1,q),point(u,2.1,p),tint);
      fabric.panel(point(u,2.1,p),point(v,2.1,q),point(v,1.98,q),point(u,1.98,p),coping);
      fabric.triangle(point(u,1.98,p),point(v,1.98,q),point(0.73,1.61,0.08),tint);
    }
  }

  // Twin sunken water gardens in the long wings of the seeded forum.
  const f = graph.castleForum;
  const halfWidth = (f.maxX-f.minX)/2 - 3.6;
  const halfDepth = (f.maxZ-f.minZ)/2 - 3.6;
  for (const sign of [-1,1]) {
    if (hasEastTheatre && sign > 0) continue;
    const x = f.cx+sign*(halfWidth-3.45);
    const y = 0.085;
    if (halfWidth < 19 || halfDepth < 13) continue;
    const length = halfDepth*1.15;
    m.box(x,y,f.cz,4.52,0.26,length,stone);
    for(const dir of [-1,1]){
      const n=Math.ceil(length/1.26),l=length/n;
      for(let j=0;j<n;j++)
        m.box(x+dir*1.98,y+.26,f.cz+(j+.5)*l-length/2,.49,.35,l-.014,j%2?0xdec49d:0xcdb08e);
      m.box(x,y+.26,f.cz+dir*(length-.56)/2,3.5,.35,.55,coping);
    }
    basins.push([x,f.cz,length-1.02]);
    for (const k of [-1,0,1]) {
      const z = f.cz+k*length*0.31;
      m.taper(x,0.58,z,0.81,0.67,0.3,coping,8);
      m.taper(x,0.88,z,0.5,0.21,0.89,stone,8);
      m.taper(x,1.77,z,0.32,0.97,0.32,coping,8);
      m.taper(x,2.1,z,.88,.86,.06,0x456e73,8);
      m.taper(x,2.16,z,.17,0,.62,0xa37e43,6);
      for (let j=0;j<4;j++) {
        const a = j*tau/4;
        m.taper(x+Math.sin(a)*.86,.52,z+Math.cos(a)*.86,.027,.02,1.59,0x91aba4,4);
      }
    }
    for (const end of [-1,1]) {
      const z = f.cz+end*(halfDepth-3.25);
      bed(m,x,y,z,4.84,3.97,0,0.52);
      olive(m,x,y+.44,z,4.1);
      cypress(m,x+sign*1.45,y+.44,z+end*.79,5.2);
      cypress(m,x+sign*1.6,y+.44,z-end*.89,3.7);
      for (const k of [-1,1]) lamp(x+k*2.7,y,f.cz+end*length/2,3.85);
    }
    // Keep the north monument esplanade free of curb beds and cypresses.
    for (const end of [1]) {
      const z = f.cz+end*(halfDepth-1.04);
      for (let i=0;i<4;i++) {
        const u=f.cx+sign*(5.6+i*2.72);
        bed(m,u,y,z,2.61,1.47,0,i===2?0.36:0);
        if(i===2)cypress(m,u,y+.45,z,3.5);
      }
    }
  }
  if (!berth) portFurniture(m,graph,berth);
  else portFurniture(m,graph);
  return {
    plantings:(m as Park).plots??[],
    shrubs:(m as Park).shrubs??[],
    masonry:m.geometry(),
    fabric:fabric.geometry(),
    basins,
    lights,
    pools,
    poolColors,
    basinStageBuckets,
  };
}

const lampGlass = 0xffb200;
const lapis = 0x25445d;
const firedClay = 0xae4a24;
const _guildToneA = new Color();
const _guildToneB = new Color();

// Recessed round-headed windows, relief courses, four buttresses and
// alternating glazed clay / bronze bands tie the campanile to the keep.
function guildLantern(m:Masonry,b:BuildingRoadFootprint) {
  const gild=b.guild!, x=b.x,z=b.z,form=gild.seat%3;
  // Graceful centered campanile seated cleanly on the Guild Hall roof crown (never crushing the facade or portico).
  const r=Math.min(1.55,Math.min(b.halfW,b.halfD)*.40);
  const tile=_guildToneA.setHex(gild.tile).lerp(_guildToneB.setHex(form===1?0x33515a:0xb45232),.58).getHex();
  const base=Math.max(gild.top-.55,gild.top*.88);
  const shoulder=base+1.55;
  const ledge=shoulder+2.35+form*.56;
  const deck=ledge+2.28;
  const course=(y:number,radius:number,height:number,tint:number)=>{
    m.box(x,y,z,2*radius,height,2*radius,tint);
  };
  course(base,r*1.06,.24,coping);
  course(base+.24,r,shoulder-base-.24,0xdcc7a4);
  course(shoulder-.38,r*1.06,.18,lapis);
  course(shoulder-.20,r*1.09,.20,coping);
  course(shoulder,r*.79,ledge-shoulder,stone);
  course(ledge-.39,r*.94,.22,firedClay);
  course(ledge-.17,r,.17,coping);
  course(ledge,r*.71,deck-ledge,0x44332b);
  for (const i of [-1,1]) for(const j of [-1,1]) {
    const post=(y:number,d:number,w:number,h:number,tint:number)=>
      m.box(x+i*r*d,y,z+j*r*d,w,h,w,tint);
    post(base+.22,.94,.36,shoulder-base-.42,coping);
    post(shoulder,.77,.32,ledge-shoulder-.29,coping);
    post(ledge,.68,.30,deck-ledge-.03,coping);
    post(deck+.53,.82,.24,.46,gold);
  }
  for (let face=0;face<4;face++){
    const a=face*tau/4,s=Math.sin(a),c=Math.cos(a);
    // Engaged central pilaster separating paired blind arches on the lower travertine drum.
    m.box(x+s*r*1.02,base+.24,z+c*r*1.02,.18,shoulder-base-.62,.10,coping,a);
    for(const u of [-.36,.36]){
      const project=(dx:number,y:number,d=.72):Point=>[x+c*(r*u+dx)+s*r*d,y,z-s*(r*u+dx)+c*r*d];
      // Lower drum recessed arched blind niche with bronze mullion & stone archivolt.
      m.box(...project(0,base+.38,1.01),r*.34,shoulder-base-.96,.08,0x4b3f35,a);
      m.box(...project(0,base+.36,1.03),r*.40,.08,.09,coping,a);
      const lowArc=(n:number,rad:number)=>project(r*rad*Math.cos(n*Math.PI/6),shoulder-.58+r*rad*Math.sin(n*Math.PI/6),1.02);
      for(let j=0;j<6;j++){
        m.triangle(project(0,shoulder-.58,1.02),lowArc(j,.17),lowArc(j+1,.17),0x4b3f35);
        m.panel(lowArc(j,.17),lowArc(j,.23),lowArc(j+1,.23),lowArc(j+1,.17),j===3?gold:coping);
      }
      // Mid shaft recessed lapis window panel.
      m.box(...project(0,shoulder+.44,.80),r*.24,ledge-shoulder-1.26,.09,lapis,a);
      // Upper belfry glowing arched lantern window.
      m.box(...project(0,ledge+.27),r*.4,1.18,.08,lampGlass,a);
      m.box(...project(0,ledge+.23,.76),.07,1.28,.09,bronze,a);
      m.box(...project(0,ledge+1.12,.76),r*.45,.08,.08,gold,a);
      const arc=(n:number,rad:number)=>project(r*rad*Math.cos(n*Math.PI/6),ledge+1.47+r*rad*Math.sin(n*Math.PI/6),.74);
      for(let j=0;j<6;j++){
        m.triangle(project(0,ledge+1.45,.74),arc(j,.20),arc(j+1,.20),lampGlass);
        m.panel(arc(j,.2),arc(j,.29),arc(j+1,.29),arc(j+1,.2),j===3?gold:stone);
      }
    }
    m.box(x+s*r*.744,ledge,z+c*r*.744,.18,deck-ledge-.12,.18,stone,a);
  }
  course(deck-.19,r*.84,.24,lapis);
  course(deck+.05,r*.95,.19,gold);
  course(deck+.24,r*.92,.28,coping);
  if(form===0) {
    for(let i=0;i<5;i++){
      const radius=(j:number)=>Math.cos(j*.30)*r*.86;
      m.taper(x,deck+.52+i*.4,z,radius(i),radius(i+1),.4,tile,12);
    }
  } else {
    m.taper(x,deck+.52,z,r*1.12,.42,form===1?2.95:2.05,tile,4);
  }
  const peak=deck+(form===0?2.45:form===1?3.44:2.55);
  m.taper(x,peak,z,.38,.22,.44,gold,6);
  m.taper(x,peak+.44,z,.11,0,1.12,bronze,6);
}

type Surface=Record<string,{data:Float32Array;size:number}>;
export type CourtMap=Pick<CityRoadGraph,"cityBlocks"|"castleForum"|"roadNodes"|"roadSegments"> & {
  plate?: Pick<WorldPlan,"kind"|"seed"|"R"|"nSeats">;
};
export type CourtRequest={
  revision:number;
  map:CourtMap;
  lots:readonly BuildingRoadFootprint[];
  stage:number;
  totalBuildings?:number;
};
function packSurface(g:BufferGeometry):Surface {
  const arrays:Surface={};
  for(const [key,a] of Object.entries(g.attributes))
    arrays[key]={data:a.array as Float32Array,size:a.itemSize};
  return arrays;
}
function unpackSurface(arrays:Surface) {
  const g=new BufferGeometry();
  for(const [key,a] of Object.entries(arrays))g.setAttribute(key,new BufferAttribute(a.data,a.size));
  return g;
}
export function makeCourts({map,lots,stage,revision,totalBuildings}:CourtRequest){
  const works:Park=new Masonry(),plots:Planting[]=[],orchardsOut:Planting[]=[];
  const court=plantCourtyards(map,lots,stage,works,null,plots,totalBuildings,orchardsOut);
  return {revision,tiles:partition(court,21),court:packSurface(court),works:packSurface(works.geometry()),plots,orchards:orchardsOut};
}
type CourtResult=ReturnType<typeof makeCourts>;

export function plantCourtyards(graph: CourtMap, footprints: readonly BuildingRoadFootprint[],stage=3,_annex=new Masonry(),towers?:Masonry|null,plots:Planting[]=[],totalBuildings?:number,orchardsOut?:Planting[]) {
  const m:Park = new Masonry();
  m.plots=plots;
  const taken = new Set<number>();
  const key = (i: number,j: number) => i*65536+j;
  const mark = (x: number,z: number,w: number,d: number) => {
    for(let i=Math.floor((x-w)/2);i<=Math.floor((x+w)/2);i++)
      for(let j=Math.floor((z-d)/2);j<=Math.floor((z+d)/2);j++) taken.add(key(i,j));
  };
  const guilds=new Set<number>();
  const exclusions: ExclusionZone[] = [];
  for (const b of footprints) {
    // Retired synthetic `guildLantern` overlay: handcrafted Classic Eridu Guild Halls already include their own domed/spired belfry crowns.
    if(b.guild && !guilds.has(b.guild.seat)){
      guilds.add(b.guild.seat);
    }
    const isDecor = /^decor/i.test(b.poolKey);
    const isRock = /rockOutcrop|macroAqueductRock/i.test(b.poolKey);
    const s = Math.abs(Math.sin(b.yaw)), c = Math.abs(Math.cos(b.yaw));
    const setback = isDecor ? 1.75 : isRock ? 1.15 : .91;
    mark(b.x,b.z,b.halfW*c+b.halfD*s+setback,b.halfD*c+b.halfW*s+setback);
    if (isDecor) {
      const isMarketDecor = /market|bazaar|stall/i.test(b.poolKey);
      exclusions.push({
        x: b.x,
        z: b.z,
        r: isMarketDecor
          ? Math.max(4.0, Math.hypot(b.halfW, b.halfD) + 2.2)
          : Math.hypot(b.halfW, b.halfD) + 1.35,
      });
    } else if (isRock) {
      exclusions.push({ x: b.x, z: b.z, r: Math.hypot(b.halfW, b.halfD) + 0.85 });
    }
  }
  const isClearOfExclusions = (tx: number, tz: number) => {
    for (let k = 0; k < exclusions.length; k++) {
      const ex = exclusions[k]!;
      if ((tx - ex.x) ** 2 + (tz - ex.z) ** 2 < ex.r * ex.r) return false;
    }
    return true;
  };
  for (const seg of graph.roadSegments) {
    const a=graph.roadNodes[seg.u]!, b=graph.roadNodes[seg.v]!;
    const margin=seg.width/2+1.18;
    const steps=Math.max(1,Math.ceil(seg.length/2));
    for (let i=0;i<=steps;i++) mark(a.x+(b.x-a.x)*i/steps,a.z+(b.z-a.z)*i/steps,margin,margin);
  }
  // Keep open floodplain outside recorded districts as cultivated agricultural
  // fields and orchards across every settlement stage (never stamp synthetic
  // box-roof warehouses or stone-bordered tree grids onto unbuilt riverbanks).
  cultivate(m,graph,taken,stage,exclusions,totalBuildings,orchardsOut);
  if (stage>=2) roofLife(m,footprints);
  const plate=graph.plate;
  const plan=plate ? (plate.kind==="coastal" ? coastalPlan(plate.nSeats,38,plate.seed,plate.R) : valleyPlan(plate.seed)) : getActiveWorldPlan();
  const basinX=plan.canalX, basinZ=plan.canalRange[0], basinB=2*plan.canalHalfWidth(basinZ);
  const inBasinPrecinct=(tx:number,tz:number)=>
    plan.kind==="coastal" &&
    tx>=basinX-basinB-24 && tx<=basinX+basinB+24 &&
    tz>=basinZ-basinB-36 && tz<=basinZ+basinB+15;
  let planted=0;
  let dressedBlocks=0;
  for (const b of graph.cityBlocks) {
    if (b.isCivicPlaza || planted >= 450) continue;
    // Secret #8: classify each city block from its placed building footprints into residential / villa_guild / industrial
    let indScore=0, villaScore=0, resScore=0;
    const bx0=b.x-b.width*0.52, bx1=b.x+b.width*0.52, bz0=b.z-b.depth*0.52, bz1=b.z+b.depth*0.52;
    for(const fp of footprints){
      if(fp.x<bx0 || fp.x>bx1 || fp.z<bz0 || fp.z>bz1)continue;
      if(fp.guild || /(villa|estate|palazzo|temple|forum|mansion|baths|theatre|citadel|houseL([7-9]|1[0-2])|urbanMidriseBlockL(1[0-2]))/i.test(fp.poolKey)){
        villaScore++;
      } else if(/(workshop|mill|kiln|foundry|warehouse|stockpile|smithy|forge|bakery|weavery|winery|joinery|claypit|woodlot|flaxfield|tannery|brewery|press|sawmill|granary|mason)/i.test(fp.poolKey)){
        indScore++;
      } else if(!/^decor|rockOutcrop/i.test(fp.poolKey)){
        resScore++;
      }
    }
    const blockRole:"industrial"|"villa_guild"|"residential" =
      indScore>=villaScore && indScore>=resScore && indScore>0 ? "industrial"
        : villaScore>resScore && villaScore>0 ? "villa_guild"
        : "residential";
    let blockPropPlaced=false;
    for (let j=0;j<6;j++) {
      const x=b.x+(j%3-1)*b.width*0.215, z=b.z+(j<3?1:-1)*b.depth*0.19;
      if (inBasinPrecinct(x, z)) continue;
      if (taken.has(key(Math.floor(x/2), Math.floor(z/2)))) continue;
      if (!isClearOfExclusions(x, z)) continue;
      const seed=Math.abs(Math.sin(31*x+45*z));
      if (!blockPropPlaced && dressedBlocks < 110 && stage >= 1 && !plan.isWater(x, z, 3.0) && Math.abs(x - plan.canalCenterX(z)) > plan.canalHalfWidth(z) + 3.0) {
        blockPropPlaced = true;
        dressedBlocks++;
        const yaw = seed > 0.5 ? 0 : Math.PI * 0.5;
        if (blockRole === "residential") {
          if (seed < 0.60) {
            // Low stone octagonal street well with dark water recess & timber crossbar
            m.taper(x, 0, z, 0.72, 0.68, 0.14, 0x7d6e56, 8);
            m.taper(x, 0.14, z, 0.58, 0.58, 0.54, 0xc4b192, 8);
            m.taper(x, 0.66, z, 0.44, 0.44, 0.04, 0x263a3e, 8);
            for (const s of [-0.52, 0.52]) m.box(x + s, 0.62, z, 0.11, 1.08, 0.11, 0x6b4328);
            m.box(x, 1.66, z, 1.28, 0.10, 0.13, 0x6b4328);
            mark(x, z, 1.55, 1.55);
          } else {
            // Compact dressed-stone planter bed with clipped Mediterranean boxwood (replaces isolated stray wall slab, #914/#916)
            m.box(x, 0, z, 1.65, 0.16, 1.15, 0xc9b697, yaw);
            m.box(x, 0.16, z, 1.77, 0.08, 1.27, 0xd8c7aa, yaw);
            m.box(x, 0.24, z, 1.38, 0.42, 0.88, seed > 0.80 ? 0x465836 : 0x53663d, yaw);
            mark(x, z, 1.45, 1.45);
          }
        } else if (blockRole === "villa_guild") {
          // Clipped Mediterranean boxwood hedge seated on a dressed travertine coping curb
          m.box(x, 0, z, 3.0, 0.18, 0.88, 0xc9b697, yaw);
          m.box(x, 0.18, z, 3.12, 0.09, 0.98, 0xd8c7aa, yaw);
          m.box(x, 0.27, z, 2.76, 0.62, 0.66, seed > 0.5 ? 0x465836 : 0x53663d, yaw);
          mark(x, z, 1.95, 1.95);
        } else {
          // Industrial block: cedar timber fence rail + stacked Roman brick/amphora supply yard
          for (const d of [-1.2, 0, 1.2]) {
            const fx = yaw === 0 ? x + d : x;
            const fz = yaw === 0 ? z : z + d;
            m.box(fx, 0, fz, 0.12, 0.86, 0.12, 0x613c24);
          }
          m.box(x, 0.34, z, 2.55, 0.09, 0.09, 0x7b4c2d, yaw);
          m.box(x, 0.68, z, 2.55, 0.09, 0.09, 0x7b4c2d, yaw);
          const ox = yaw === 0 ? x : x + 0.68;
          const oz = yaw === 0 ? z + 0.68 : z;
          quayClutter(m, ox, 0, oz, yaw + 0.2, seed);
          mark(x, z, 1.95, 1.95);
        }
        continue;
      }
      if(seed<.44)cypress(m,x,0,z,2.9+seed*2.0);
      else olive(m,x,0,z,2.2+seed*1.4,true);
      mark(x,z,1.98,1.98);
      planted++;
    }
  }
  return m.geometry();
}


// Attach to the actual pier-local lantern chamber in the L7 and L10 models.
// A fading shaft occupies space, so roofs and rigging occlude it correctly.
function createPharos() {
  const group=new Group();
  const chamber=new Mesh(new CylinderGeometry(1,1,1,8),
    new MeshBasicMaterial({color:0xffd88a,transparent:true,opacity:0.92,toneMapped:false}));
  group.add(chamber);
  // Project a ribbon normal to the eye-to-beam plane. Its transverse UV
  // is the ray's radial distance. No near/far cone faces to double-blend.
  const beam=new Mesh(new PlaneGeometry(1,1),new ShaderMaterial({
    transparent:true,blending:AdditiveBlending,depthWrite:false,side:DoubleSide,
    uniforms:{uNight:{value:0}},
    vertexShader:`
      varying vec2 plume;
      void main(){
        plume=vec2(uv.x,uv.y*2.-1.);
        vec3 axis=mat3(modelViewMatrix)*vec3(-40.,-10.,0.);
        vec3 v=modelViewMatrix[3].xyz+axis*uv.x;
        vec3 across=cross(v,axis);
        v+=across/max(.01,length(across))*plume.y*(.83+5.4*uv.x);
        gl_Position=projectionMatrix*vec4(v,1.);
      }`,
    fragmentShader:`
      varying vec2 plume;
      uniform float uNight;
      void main(){
        float radial=exp(-4.3*plume.y*plume.y)*(1.-smoothstep(.65,1.,abs(plume.y)));
        float mist=radial*pow(max(0.,1.-plume.x),1.95);
        gl_FragColor=vec4(1.,.61,.21,uNight*.58*mist);
      }`
  }));
  beam.frustumCulled=false;
  beam.material.forceSinglePass=true;
  const glint=new Mesh(new PlaneGeometry(39,12).rotateX(-Math.PI/2).translate(-21,0,0),
    new ShaderMaterial({transparent:true,blending:AdditiveBlending,depthWrite:false,
      uniforms:{uNight:{value:0},uClock:{value:0}},
      vertexShader:`varying vec2 p;
        void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 p;
        uniform float uNight,uClock;
        void main(){
          float t=p.x*553.+p.y*274.+uClock*1.43;
          float chop=sin(39.*p.y+sin(t*.083)*2.+uClock)+.71*sin(113.*p.y-p.x*47.);
          float ripple=pow(.5+.5*sin(t+chop*3.1),8.)*smoothstep(-.8,1.,chop);
          float spot=exp(-19.*pow(abs(p.x-.49),2.)-29.*pow(abs(p.y-.52),2.));
          gl_FragColor=vec4(1.,.54,.12,uNight*spot*(.065+.41*ripple));
        }`
    }));
  group.add(beam,glint);
  const halo=new Points(new BufferGeometry().setAttribute("position",new Float32BufferAttribute([0,0,0],3)),
    new ShaderMaterial({transparent:true,blending:AdditiveBlending,depthWrite:false,
      uniforms:{uNight:{value:0}},
      vertexShader:`void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=clamp(10700./gl_Position.w,12.,280.);}`,
      fragmentShader:`uniform float uNight;void main(){float r=length(gl_PointCoord-.5);
        gl_FragColor=vec4(1.,.45,.09,uNight*(exp(-r*r*31.)*.62+1.9*exp(-r*r*123.)));}`}));
  group.add(halo);
  let dark=0;
  let enabled=false;
  return {group,
    place(b:HarborBerthAnchor,tier:number,anchor?:HarborPharosAnchor) {
      if (anchor) {
        enabled = anchor.enabled;
        group.position.set(anchor.x, anchor.y, anchor.z);
        glint.position.y = -anchor.y - 0.49;
        chamber.scale.set(anchor.radius, anchor.height, anchor.radius);
        group.visible = enabled && dark > 0.01;
        return;
      }
      enabled=tier>=7;
      const x=(tier>=10?-4.22:-4.18)*1.12,z=(tier>=10?-2.48:-2.42)*1.12;
      const y=.24+(tier>=10?7.84:6.4)*1.12;
      const c=Math.cos(b.yaw),s=Math.sin(b.yaw);
      group.position.set(b.x+x*c+z*s,y,b.z+z*c-x*s);
      glint.position.y=-y-.49;
      const r=tier>=10?.764:.7;
      chamber.scale.set(r,tier>=10?1.34:1.13,r);
      group.visible=enabled && dark>.01;
    },
    setNight(t:number){
      dark=t;
      group.visible=enabled && t>.01;
      glint.material.uniforms.uNight!.value=beam.material.uniforms.uNight!.value=halo.material.uniforms.uNight!.value=t;
    },
    animate(t:number){glint.rotation.y=beam.rotation.y=.35+t*.31;glint.material.uniforms.uClock!.value=t;},
    dispose(){for(const mesh of [beam,chamber,halo,glint]){mesh.geometry.dispose();mesh.material.dispose();}}
  };
}

// The standard Citadel (L1/2), Sovereign Citadel and forum use the base
// registry. Bake their trim once, before the lot pools derive LODs. Keep
// each geometry's identity, including the Great House used in Act II.
const finishedBodies=new WeakSet<BufferGeometry>();
function finishCivicModels(_assets:AssetRegistry){
  // Retired stale v11 trim that shoved flat orange shelves through greatHouse, town hall, temple, and watchtower porticos.
  // Handcrafted Classic Roman-Eridu models carry their own self-contained cornices, arches, and roofs.
}

export function createRiverfront(water:Material,assets:AssetRegistry,mats:ObservatoryMaterials,
  createWorker?:()=>Worker,repaint:()=>void=()=>{}) {
  finishCivicModels(assets);
  const grove=createGroves(assets,mats),orchards=createGroves(assets,mats,{allowPalms:false});
  let onShore:Planting[]=[],inCourts:Planting[]=[];
  const porters=createPorters(),pharos=createPharos();
  let portersLodVisible = true;
  let crowdsEnabled = true;
  const group = new Group();
  const surface = new MeshLambertMaterial({vertexColors:true,side:DoubleSide});
  const shore = new Mesh(new BufferGeometry(),surface);
  const clock={value:0};
  const fountains=createFountains(clock);
  let spray=true;
  group.add(fountains.water);
  // Weight only foliage and hanging cloth. A shared world phase lets
  // gusts travel along both banks without bending trunks or parapets.
  function breeze(shader:{uniforms:Record<string,{value:unknown}>;vertexShader:string}){
    shader.uniforms.uWindClock=clock;
    shader.vertexShader="uniform float uWindClock; attribute float windWeight;\n"+shader.vertexShader.replace(
      "#include <begin_vertex>",`
        #include <begin_vertex>
        if(windWeight>.0) {
          float gust=position.x*.23+position.z*.18-uWindClock*1.41;
          float shift=sin(gust)+.48*sin(gust*2.24+position.y*1.16);
          transformed.xz+=windWeight*shift*vec2(.079,.042);
        }`);
  }
  surface.onBeforeCompile=breeze;
  const silkMat=surface.clone();
  silkMat.onBeforeCompile=shader=>{
    shader.uniforms.uBreeze=clock;
    shader.vertexShader="uniform float uBreeze;\n"+shader.vertexShader.replace("#include <begin_vertex>",
      `#include <begin_vertex>
      float flutter=sin(position.x*1.3+position.z*2.7-uBreeze*2.)*smoothstep(.0,.8,3.32-position.y);
      transformed += vec3(.035,.045,.045)*flutter;`);
  };
  const fabric=new Mesh(new BufferGeometry(),silkMat);
  const basins=[0,1].map(()=>{
    const mesh=new Mesh(new PlaneGeometry(1,1,6,28).rotateX(-Math.PI/2),water);
    mesh.receiveShadow=true;
    group.add(mesh);
    return mesh;
  });
  const lamplight={value:0}, era={value:0};
  const masonry=surface.clone();
  masonry.onBeforeCompile=shader=>{
    breeze(shader);
    shader.uniforms.uLitBays=lamplight;
    shader.uniforms.uEra=era;
    shader.fragmentShader="uniform float uLitBays,uEra;\n"+shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",`
        #include <emissivemap_fragment>
        // The glazier's reserved pigment marks recesses and lantern panes.
        if (vColor.r>.99 && vColor.g>.36 && vColor.b<.001) {
          diffuseColor.rgb=vec3(.039,.032,.024);
          totalEmissiveRadiance+=vec3(2.4,.93,.14)*max(uLitBays,uEra*.79);
        }`);
  };
  // One shared monument mesh. A second pigment stream follows the seat
  // owning each triangle, so the split never depends on duplicate models.
  const guildMaterial=masonry.clone();
  guildMaterial.onBeforeCompile=(shader,renderer)=>{
    masonry.onBeforeCompile(shader,renderer);
    shader.uniforms.uWhiteout=mats.uniforms.uWhiteout;
    shader.vertexShader="attribute vec3 district; uniform float uWhiteout;\n"+shader.vertexShader.replace(
      "#include <color_vertex>",`#include <color_vertex>
      vColor.rgb=mix(vColor.rgb,district*(.78+.22*dot(vColor.rgb,vec3(.21,.72,.07))),uWhiteout);`);
  };
  const guilds = new Mesh(new BufferGeometry(),guildMaterial);
  let spires="";
  const towers=new Map<number,{key:string;surface:Surface}>();
  const courses:{seat:number;start:number;end:number;last:number}[]=[];
  const tone=new Color();
  guilds.name="Guild belltowers";
  guilds.castShadow=guilds.receiveShadow=true;
  const canopy = new Mesh(new BufferGeometry(),masonry);
  canopy.name="CityCourts";
  shore.name="RiverMarkets";
  const annex = new Mesh(new BufferGeometry(),masonry);
  const standards = new Mesh(new BufferGeometry(),masonry);
  const beacons=new Points(new BufferGeometry(),new ShaderMaterial({
    transparent:true,blending:AdditiveBlending,depthWrite:false,uniforms:{uEra:era},
    vertexShader:`void main(){
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      gl_PointSize=clamp(3940./gl_Position.w,4.,98.);
    }`,
    fragmentShader:`uniform float uEra;
      void main(){
        float d=distance(gl_PointCoord,vec2(.5));
        gl_FragColor=vec4(1.,.51,.13,uEra*(exp(-d*d*30.)*.67+1.4*exp(-d*d*300.)));
      }`
  }));
  beacons.visible=annex.visible=standards.visible=false;
  annex.receiveShadow=true;
  group.add(annex,standards,beacons,grove.group,orchards.group);
  // Preserve the D100 buildings. Express observed score growth through an
  // illustrative peripheral works layer, without creating any observer IDs.
  let ratio=1;
  let flagStreets:readonly AvenueLight[]|undefined;
  function setWorks(){
    const growth=Math.min(1,Math.log(Math.max(1,ratio))/Math.log(40));
    era.value=growth;
    beacons.visible=standards.visible=growth>.025;
    annex.visible=growth>.10 && Boolean(annex.geometry.getAttribute("position")?.count);
    annex.scale.y=.25+.87*growth;
    orchards.group.visible=annex.visible;
    orchards.group.scale.y=annex.scale.y;
    standards.scale.y=.77+.55*growth;
    beacons.scale.y=standards.scale.y;
  }
  shore.castShadow = canopy.castShadow = true;
  shore.receiveShadow = canopy.receiveShadow = true;
  const poolsGeo = new BufferGeometry();
  poolsGeo.setAttribute("position",new Float32BufferAttribute([],3));
  poolsGeo.setAttribute("color",new Float32BufferAttribute([],3));
  const pools = new Mesh(poolsGeo,new MeshBasicMaterial({
    vertexColors:true,depthWrite:false,transparent:true,side:DoubleSide,blending:AdditiveBlending,
  }));
  const lightsGeo = new BufferGeometry();
  lightsGeo.setAttribute("position",new Float32BufferAttribute([],3));
  const lights = new Points(lightsGeo,new ShaderMaterial({
    transparent:true,blending:AdditiveBlending,depthWrite:false,
    uniforms:{uNight:{value:0}},
    vertexShader:`
      void main(){
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
        gl_PointSize=clamp(2360.0/gl_Position.w,4.0,98.0);
      }`,
    fragmentShader:`
      uniform float uNight;
      void main(){
        float r=length(gl_PointCoord-0.5);
        float falloff=exp(-r*r*31.0);
        gl_FragColor=vec4(vec3(1.,0.46,0.12)*(0.58*falloff+3.8*pow(falloff,14.)),uNight);
      }`,
  }));
  for(const piece of [shore,fabric,pharos.group,pools,lights])piece.traverse(child=>{child.raycast=()=>{};});
  // Progressive 7-stage Inner Harbor Basin meshes (built once; instant 0.001ms `.visible` toggle in setHarborTradeStage!)
  let harborTradeStage: HarborTradeStage = 6;
  const basinStageMasonry: Mesh[] = [];
  const basinStageFabric: Mesh[] = [];
  for (let i = 0; i < 7; i++) {
    const bm = new Mesh(new BufferGeometry(), surface);
    bm.name = `HarborBasinStage${i}Masonry`;
    bm.receiveShadow = true;
    bm.castShadow = false;
    bm.raycast = () => {};
    bm.visible = i <= harborTradeStage;
    const bf = new Mesh(new BufferGeometry(), silkMat);
    bf.name = `HarborBasinStage${i}Fabric`;
    bf.receiveShadow = true;
    bf.castShadow = false;
    bf.raycast = () => {};
    bf.visible = i <= harborTradeStage;
    basinStageMasonry.push(bm);
    basinStageFabric.push(bf);
  }
  group.add(guilds,shore,canopy,pools,lights,fabric,porters.group,pharos.group,...basinStageMasonry,...basinStageFabric);
  let lastStage=-1,lastLoads=-1,lastGrowth=-1,lastHasEastTheatre=false;
  let current: CityRoadGraph | null = null;
  let streets: readonly AvenueLight[] | undefined;
  // A single outstanding job and one overwriteable pending slot bound both
  // memory and latency on a fast timeline. A scrub or run change supersedes
  // every older job. The measured seats and their guilds always update now.
  let worker:Worker|undefined, disabled=false, busy=false;
  let latest:CourtRequest|undefined;
  let revision=0;
  let lastCourtsGraph: CityRoadGraph | null = null;
  let lastCourtsStage = -1;
  let lastCourtsFrontier = -1;
  let lastCourtsFootprintLen = -1;
  let lastCourtsFootprintHash = 0;
  function showCourts(data:CourtResult){
    canopy.geometry.dispose();
    annex.geometry.dispose();
    canopy.geometry=unpackSurface(data.court);
    stageTiles(canopy.geometry,data.tiles);
    annex.geometry=unpackSurface(data.works);
    inCourts=data.plots;
    grove.plant(onShore,inCourts);
    orchards.plant(data.orchards);
    setWorks();
  }
  function fallback(){
    worker?.terminate();
    worker=undefined;
    disabled=true;
    busy=false;
    const job=latest;
    latest=undefined;
    if(job){showCourts(makeCourts(job));repaint()}
  }
  function dispatch(){
    if(!latest || busy)return;
    try{
      if(!worker){
        worker=createWorker!();
        worker.onerror=e=>{e.preventDefault();fallback()};
        worker.onmessageerror=fallback;
        worker.onmessage=({data}:MessageEvent<CourtResult>)=>{
          busy=false;
          if(latest?.revision===data.revision){
            latest=undefined;
            showCourts(data);
            repaint();
          }
          dispatch();
        };
      }
      busy=true;
      worker.postMessage(latest);
    }catch{fallback()}
  }

  return {
    group,
    guilds,
    tintGuilds(view:InfoView,pigment:(seat:number,view:InfoView)=>number){
      const attr=guilds.geometry.getAttribute("district");
      if(!attr)return;
      for(const row of courses){
        const hex=pigment(row.seat,view);
        if(row.last===hex)continue;
        tone.setHex(hex);
        for(let i=row.start;i<row.end;i++)attr.setXYZ(i,tone.r,tone.g,tone.b);
        attr.needsUpdate=true;
        row.last=hex;
      }
    },
    setActivity(crowds:boolean,jets:boolean){
      crowdsEnabled=crowds;
      porters.group.visible=crowds && portersLodVisible;
      spray=jets;
      fountains.water.visible=jets && !!fountains.water.geometry.getAttribute("position")?.count;
    },
    setLodAltitude(altitude:number){
      const next = altitude < 165;
      if(next !== portersLodVisible){
        portersLodVisible = next;
        porters.group.visible = next && crowdsEnabled;
      }
    },
    animate(time:number) {
      clock.value=time;
      pharos.animate(time);
      if(porters.group.visible)porters.animate(time);
    },
    pickWalkerAt(ray: Ray) {
      return porters.group.visible ? porters.pickWalkerAt(ray) : null;
    },
    setMachine(visual:MachineEraVisualState){
      ratio=visual.active && Number.isFinite(visual.scoreMultiplier) ? visual.scoreMultiplier! : 1;
      setWorks();
    },
    setBeacon:pharos.place,
    rebuild(graph: CityRoadGraph, footprints: readonly BuildingRoadFootprint[] | null, avenues: readonly AvenueLight[] | undefined, stage:number, loads:number, berth:HarborBerthAnchor,tier:number,streaming=false,totalBuildings?:number,pharosAnchor?:HarborPharosAnchor,hasEastTheatre=false) {
      const growth=coastGrowth(worldPlanFor(graph));
      const sameDistrict=graph===current && stage===lastStage;
      pharos.place(berth,tier,pharosAnchor);
      porters.sync(graph,stage,loads,berth);
      const bucket=loads>10?11:loads>0?1:0;
      // Most expansion is in local side streets. Preserve the waterfront
      // when the boulevard lamp coordinates and load tier have not changed.
      if(streets && avenues && avenues.length===streets.length && avenues.every((a,i)=>{
        const b=streets![i]!;
        return a.x===b.x && a.z===b.z && a.ux===b.ux && a.uz===b.uz && a.district===b.district;
      }))avenues=streets;
      if (growth!==lastGrowth || graph!==current || streets!==avenues || lastStage!==stage || lastLoads!==bucket || lastHasEastTheatre!==hasEastTheatre) {
        const data = buildPromenade(graph,avenues,stage,bucket,berth,hasEastTheatre,true);
        const rawBuckets = (data as typeof data & { basinStageBuckets?: Array<{ m: Masonry; cloth: Masonry }> }).basinStageBuckets;
        for (let bi = 0; bi < 7; bi++) {
          basinStageMasonry[bi]!.geometry.dispose();
          basinStageFabric[bi]!.geometry.dispose();
          basinStageMasonry[bi]!.geometry = rawBuckets ? rawBuckets[bi]!.m.geometry() : new BufferGeometry();
          basinStageFabric[bi]!.geometry = rawBuckets ? rawBuckets[bi]!.cloth.geometry() : new BufferGeometry();
          basinStageMasonry[bi]!.visible = bi <= harborTradeStage;
          basinStageFabric[bi]!.visible = bi <= harborTradeStage;
        }
        onShore=data.plantings;
        grove.plantShrubs(data.shrubs);
        if(!footprints)grove.plant(onShore,inCourts);
        fountains.place(data.basins);
        fountains.water.visible &&= spray;
        lastGrowth=growth;
        lastStage=stage;
        lastLoads=bucket;
        lastHasEastTheatre=hasEastTheatre;
        fabric.geometry.dispose();
        fabric.geometry=data.fabric;
        basins.forEach((mesh,i)=>{
          const b=data.basins[i];
          mesh.visible=!!b;
          if (!b)return;
          mesh.scale.set(3.55,1,b[2]);
          mesh.position.set(b[0],.51,b[1]);
        });
        streets = avenues;
        current = graph;
        shore.geometry.dispose();
        shore.geometry = data.masonry;
        pools.geometry.dispose();
        pools.geometry = new BufferGeometry();
        pools.geometry.setAttribute("position",new Float32BufferAttribute(data.pools,3));
        pools.geometry.setAttribute("color",new Float32BufferAttribute(data.poolColors,3));
        lights.geometry.dispose();
        lights.geometry = new BufferGeometry();
        lights.geometry.setAttribute("position",new Float32BufferAttribute(data.lights,3));
      }
      if (!footprints) return;
      // Retired synthetic `guildLantern` overlay: handcrafted Classic Eridu Guild Halls already carry their own domed/spired crowns.
      const seats=new Map<number,BuildingRoadFootprint>();
      const signatures: string[] = [];
      const signature=signatures.join("|");
      if(spires!==signature){
        spires=signature;
        let size=0;
        courses.length=0;
        for(const [seat,b] of seats){
          const key=signatures[courses.length]!;
          let item=towers.get(seat);
          if(item?.key!==key){
            const builder=new Masonry();
            guildLantern(builder,b);
            item={key,surface:packSurface(builder.geometry())};
            towers.set(seat,item);
          }
          const end=size+item.surface.position!.data.length/3;
          courses.push({seat,start:size,end,last:-1});
          size=end;
        }
        // Pack surviving surfaces into one draw without retessellating
        // their arches, caps, lanterns and normals on a neighbor's promotion.
        const mesh=new BufferGeometry();
        for(const channel of ["position","normal","color"]){
          const data=new Float32Array(size*3);
          for(const row of courses)data.set(towers.get(row.seat)!.surface[channel]!.data,row.start*3);
          mesh.setAttribute(channel,new BufferAttribute(data,3));
        }
        mesh.setAttribute("district",new BufferAttribute(new Float32Array(size*3).fill(1),3));
        guilds.geometry.dispose();
        guilds.geometry=mesh;
      }
      const frontierBucket = totalBuildings !== undefined && totalBuildings < 80 ? 0 : 1;
      let fpHash = 2166136261 >>> 0;
      for (let i = 0; i < footprints.length; i++) {
        const b = footprints[i]!;
        fpHash = Math.imul(fpHash ^ Math.round(b.x * 4), 16777619) >>> 0;
        fpHash = Math.imul(fpHash ^ Math.round(b.z * 4), 16777619) >>> 0;
        fpHash = Math.imul(fpHash ^ Math.round(b.halfW * 8), 16777619) >>> 0;
      }
      const courtsUnchanged =
        graph === lastCourtsGraph &&
        stage === lastCourtsStage &&
        frontierBucket === lastCourtsFrontier &&
        footprints.length === lastCourtsFootprintLen &&
        fpHash === lastCourtsFootprintHash;
      if (!courtsUnchanged) {
        lastCourtsGraph = graph;
        lastCourtsStage = stage;
        lastCourtsFrontier = frontierBucket;
        lastCourtsFootprintLen = footprints.length;
        lastCourtsFootprintHash = fpHash;
        const {cityBlocks,castleForum,roadNodes,roadSegments}=graph;
        const {kind,seed,R,nSeats}=worldPlanFor(graph);
        const job={revision:++revision,map:{cityBlocks,castleForum,roadNodes,roadSegments,plate:{kind,seed,R,nSeats}},lots:footprints,stage,totalBuildings};
        if(streaming && sameDistrict && !disabled && createWorker){
          latest=job;
          dispatch();
        }else{
          latest=undefined;
          showCourts(makeCourts(job));
        }
      }
      const flags=new Masonry(),points:number[]=[];
      if(flagStreets===avenues)return;
      flagStreets=avenues;
      // A hanging, split-tail vermilion standard per avenue cluster. The
      // braziers follow the existing curb positions, never the active lanes.
      for(const {x,z,ux,uz} of avenues ?? []){
        if(Math.abs(x)>196 || Math.abs(z)>174 || points.length>=720)continue;
        if(worldPlanFor(graph).isWater(x,z,5))continue;
        if(parcelSeed(x,z)<.42)continue;
        const h=7.6+parcelSeed(z,x)*3.25;
        flags.taper(x,0,z,.132,.096,h,bronze,5);
        flags.taper(x,h-.16,z,.53,.44,.53,gold,6);
        flags.taper(x,h+.37,z,.36,.19,.88,lampGlass,6);
        flags.taper(x,h+1.25,z,.29,0,.49,bronze,6);
        points.push(x,h+.78,z);
        const point=(u:number,v:number):Point=>[x+ux*u,h-v,z+uz*u];
        flags.box(...point(1,.51),2.6,.15,.15,gold,-Math.atan2(uz,ux));
        const silkStart=flags.positions.length;
        flags.panel(point(.12,.6),point(2.13,.6),point(2.13,3.8),point(.12,3.8),0xcd3817);
        flags.panel(point(.12,1),point(2.13,1),point(2.13,1.3),point(.12,1.3),gold);
        flags.triangle(point(.12,3.8),point(1.13,3.8),point(.12,4.84),0xc03815);
        flags.triangle(point(1.13,3.8),point(2.13,3.8),point(2.13,4.84),0xc03815);
        flags.flutter(silkStart,1.24);
      }
      for(const o of [standards,beacons])o.geometry.dispose();
      standards.geometry=flags.geometry();
      beacons.geometry=new BufferGeometry().setAttribute("position",new Float32BufferAttribute(points,3));
      setWorks();
    },
    setHarborTradeStage(stage: number) {
      const clamped = Math.max(0, Math.min(6, Math.floor(stage))) as HarborTradeStage;
      harborTradeStage = clamped;
      for (let bi = 0; bi < 7; bi++) {
        basinStageMasonry[bi]!.visible = bi <= clamped;
        basinStageFabric[bi]!.visible = bi <= clamped;
      }
    },
    getHarborTradeStage(): HarborTradeStage {
      return harborTradeStage;
    },
    setNight(night: number) {
      const t = Math.min(1,night*2.7);
      lamplight.value=t;
      pharos.setNight(t);
      pools.visible = lights.visible = t > 0.01;
      pools.material.opacity = 0.16*t;
      lights.material.uniforms.uNight!.value = t;
    },
    dispose() {
      latest=undefined;
      worker?.terminate();
      for (const o of [guilds,shore,canopy,pools,lights,fabric,annex,standards,beacons,...basins,...basinStageMasonry,...basinStageFabric]) o.geometry.dispose();
      fountains.dispose();
      grove.dispose();
      orchards.dispose();
      porters.dispose();
      pharos.dispose();
      beacons.material.dispose();
      guildMaterial.dispose();
      masonry.dispose();
      silkMat.dispose();
      surface.dispose();
      pools.material.dispose();
      lights.material.dispose();
    },
  };
}
