import {partition,stageTiles} from "./city-visibility";
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Float32BufferAttribute,
  CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Points, ShaderMaterial, PlaneGeometry, type Material,
} from "three";
import { riverCenterX, riverHalfWidth, type CityRoadGraph } from "./grid";
import type { BuildingRoadFootprint, HarborBerthAnchor } from "./architecture";
import type { InfoView, MachineEraVisualState } from "./types";
import { CURB_TOP_Y, type AvenueLight } from "./road-mesh";

import { Masonry, parcelSeed, type Point } from "./masonry";
import type { AssetRegistry } from "./assets/types";
import type { ObservatoryMaterials } from "./materials";
import { createGroves, type Planting, type ShrubPlanting } from "./groves";
import { createPorters } from "./street-life";
import { crane, portFurniture, roofLife, createFountains } from "./city-craft";
const tau = Math.PI * 2;
const stone = 0xe7bf89, coping = 0xffe7b5, cedar = 0x824129, bronze = 0x503635, gold = 0xde9336;
const silk = [0x98432e,0x446a69,0xb37c3a,0x384e67,0x863e3b];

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

function cultivate(m: Park,graph:CourtMap,taken:Set<number>,stage:number,exclusions:readonly ExclusionZone[],totalBuildings?:number) {
  const key=(x:number,z:number)=>x*65536+z;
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
  const available=(x:number,z:number)=>{
    const u=x*2+1, v=z*2+1;
    return !taken.has(key(x,z)) && Math.abs(u-riverCenterX(v))>riverHalfWidth(v)+7 &&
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
        olive(m,tx,0,tz,1.9+parcelSeed(u+i,v)*1.3,true);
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

// All distances to the bank are along X, just as in the curved quay mesh.
// This also keeps the path for the harbor approach clear on every seed.
export function quayStations(graph: Pick<CityRoadGraph,"bridges"|"harborPos">) {
  const stations = [];
  for (const side of [-1,1]) {
    for (let i=0; i<17; i++) {
      const z = -50 + i*6.45 + side*0.65;
      if (graph.bridges.some(b => Math.abs(b.z-z) < 6.4)) continue;
      if (side > 0 && Math.abs(z-graph.harborPos.z) < 10) continue;
      const bank = (v: number) => riverCenterX(v) + side*riverHalfWidth(v);
      stations.push({ i, side, z, x: bank(z), yaw: Math.atan((bank(z+1)-bank(z-1))*0.5) });
    }
  }
  return stations;
}

export function buildPromenade(graph: CityRoadGraph, avenues: readonly AvenueLight[] = [], stage=3, loads=0, berth?:HarborBerthAnchor) {
  const basins:Point[]=[];
  const fabric=new Masonry();
  const m = new Masonry();
  const lights: number[] = [];
  const pools: number[] = [];
  const poolColors: number[] = [];
  function lamp(x: number,y: number,z: number, h = 2.92) {
    m.taper(x,y,z,0.22,0.14,0.45,stone,5);
    m.taper(x,y+0.38,z,0.09,0.052,h-0.61,bronze,5);
    m.taper(x,y+h-0.27,z,0.12,0.24,0.11,gold,5);
    m.taper(x,y+h-0.16,z,0.15,0.19,0.39,0xffdc89,5);
    m.taper(x,y+h+0.23,z,0.28,0,0.30,bronze,5);
    lights.push(x,y+h,z);
    for (let i=0;i<12;i++) {
      pools.push(x,y+0.032,z);
      poolColors.push(1,0.4,0.085);
      for (const a of [i*tau/12,(i+1)*tau/12]) {
        pools.push(x+Math.sin(a)*2.65,y+0.032,z+Math.cos(a)*2.65);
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

  // The promenade follows the same river function as the dressed stone
  // retaining wall. Keep the center of the towpath continuous, and use ONE
  // local bank tangent frame so benches and planter beds never collide.
  for (const {x,z,side,i,yaw} of quayStations(graph)) {
    const y = 0.18;
    const angle = yaw;
    const c = Math.cos(angle), s = Math.sin(angle);
    const at = (outward: number, along: number, height = 0): Point => [
      x + side * outward * c + along * s,
      y + height,
      z - side * outward * s + along * c,
    ];
    const variation=parcelSeed(i,side);
    const isCrane = stage >= 2 && (i === 6 || i === 12);
    const isSouk = !isCrane && i % 3 === 1 && (stage >= 2 || i % 2 === 1);
    if (isCrane) {
      const [cx, , cz] = at(3.65, 0, 0);
      crane(m, cx, cz, side, angle);
    } else if (isSouk) {
      const [sx, , sz] = at(3.35, 0, 0);
      souk(sx, y, sz, angle, silk[(i + (side + 1)) % 5]!);
    } else {
      // Shift planter cleanly onto the -along bay (-2.35..+0.45) leaving a dedicated
      // >= 0.85u stone alcove beside it for the water-facing bench (+1.31..+2.99).
      const bedAlong = -0.95;
      const bedLen = 2.45 + variation * 0.30;
      const [bx, , bz] = at(3.65, bedAlong, 0);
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
    if (i % 3 !== 1 && !isCrane) {
      // Water-facing slatted cedar bench in its own clear stone promenade recess
      // (along = +2.15, span [+1.31..+2.99] -> >= 0.86u clear of planter & >= 2.0u from palm trunk!).
      const benchAlong = 2.15;
      for (const d of [-1, 1]) {
        const [u, h, v] = at(3.12, benchAlong + d * 0.64, 0);
        m.box(u, h, v, 0.46, 0.43, 0.15, bronze, angle);
      }
      for (const k of [0, 1, 2]) m.box(...at(2.90 + 0.18 * k, benchAlong, 0.43), 0.15, 0.11, 1.68, cedar, angle);
      for (const k of [0, 1]) m.box(...at(3.38, benchAlong, 0.54 + 0.20 * k), 0.12, 0.18, 1.68, cedar, angle);
    }
    // Step down the sloping strip between the wharf and bank road.
    for(let k=-2;k<=2;k++){
      const v=z+k*1.14;
      const bx=riverCenterX(v)+side*(riverHalfWidth(v)+5.48);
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
      for (const k of [-1,0,1]) {
        const [cx, , cz] = at(2.38, -0.95 + k * 0.86, 0);
        m.box(cx,y,cz,0.72,0.68,0.8,0xb67a44,angle);
        m.box(cx,y+0.18,cz,0.76,0.08,0.82,cedar,angle);
        m.box(cx,y+0.51,cz,0.76,0.08,0.82,cedar,angle);
      }
    }
  }

  // Stretch silk pennants from the bronze avenue lamps. Their footing is
  // the curb post generated by the active road mesh for this day.
  const placed: AvenueLight[] = [];
  for (const a of avenues) {
    if (placed.length >= 180) break;
    const {x,z,ux,uz,district} = a;
    if (Math.abs(x-riverCenterX(z)) < riverHalfWidth(z)+4.8) continue;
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
    for (const end of [-1,1]) {
      const z = f.cz+end*(halfDepth-1.04);
      for (let i=0;i<4;i++) {
        const u=f.cx+sign*(5.6+i*2.72);
        bed(m,u,y,z,2.61,1.47,0,i===2?0.36:0);
        if(i===2)cypress(m,u,y+.45,z,3.5);
      }
    }
  }
  portFurniture(m,graph,berth);
  return {
    plantings:(m as Park).plots??[],
    shrubs:(m as Park).shrubs??[],
    masonry:m.geometry(),
    fabric:fabric.geometry(),
    basins,
    lights,
    pools,
    poolColors,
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
  const r=Math.min(2.48,Math.min(b.halfW,b.halfD)*.65);
  const tile=_guildToneA.setHex(gild.tile).lerp(_guildToneB.setHex(form===1?0x33515a:0xb45232),.58).getHex();
  const base=gild.top*.40;
  const shoulder=gild.top*.70+.9;
  const ledge=shoulder+2.55+form*.66;
  const deck=ledge+2.48;
  const course=(y:number,radius:number,height:number,tint:number)=>{
    m.box(x,y,z,2*radius,height,2*radius,tint);
  };
  course(base,r,shoulder-base,0xb38a5c);
  for (let y=base+.8;y<shoulder-.3;y+=1.36)course(y,r+.03,.09,0x765435);
  course(shoulder-.53,r*1.08,.32,coping);
  course(shoulder-.21,r*1.04,.24,lapis);
  course(shoulder,r*.79,ledge-shoulder,0xd4b487);
  course(ledge-.39,r*.94,.22,firedClay);
  course(ledge-.17,r,.17,coping);
  course(ledge,r*.71,2.48,0x44332b);
  for (const i of [-1,1]) for(const j of [-1,1]) {
    const post=(y:number,d:number,w:number,h:number,tint:number)=>
      m.box(x+i*r*d,y,z+j*r*d,w,h,w,tint);
    post(base,.92,.72,shoulder-base-.54,0xc69e70);
    post(shoulder,.77,.45,ledge-shoulder-.29,stone);
    post(ledge,.68,.39,2.45,coping);
    post(deck+.53,.82,.29,.52,gold);
  }
  for (let face=0;face<4;face++){
    const a=face*tau/4,s=Math.sin(a),c=Math.cos(a);
    for(const u of [-.36,.36]){
      const project=(dx:number,y:number,d=.72):Point=>[x+c*(r*u+dx)+s*r*d,y,z-s*(r*u+dx)+c*r*d];
      m.box(...project(0,shoulder+.48,.80),r*.24,ledge-shoulder-1.42,.09,lapis,a);
      m.box(...project(0,ledge+.29),r*.4,1.33,.08,lampGlass,a);
      m.box(...project(0,ledge+.25,.76),.08,1.44,.09,bronze,a);
      m.box(...project(0,ledge+1.23,.76),r*.45,.09,.08,gold,a);
      const arc=(n:number,rad:number)=>project(r*rad*Math.cos(n*Math.PI/6),ledge+1.61+r*rad*Math.sin(n*Math.PI/6),.74);
      for(let j=0;j<6;j++){
        m.triangle(project(0,ledge+1.59,.74),arc(j,.20),arc(j+1,.20),lampGlass);
        m.panel(arc(j,.2),arc(j,.29),arc(j+1,.29),arc(j+1,.2),j===3?gold:stone);
      }
    }
    m.box(x+s*r*.744,ledge,z+c*r*.744,.2,2.36,.2,stone,a);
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
    m.taper(x,deck+.52,z,r*1.16,.47,form===1?3.15:2.18,tile,4);
  }
  const peak=deck+(form===0?2.45:form===1?3.64:2.68);
  m.taper(x,peak,z,.44,.25,.49,gold,6);
  m.taper(x,peak+.49,z,.13,0,1.22,bronze,6);
}

type Surface=Record<string,{data:Float32Array;size:number}>;
export type CourtMap=Pick<CityRoadGraph,"cityBlocks"|"castleForum"|"roadNodes"|"roadSegments">;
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
  const works:Park=new Masonry(),plots:Planting[]=[];
  const court=plantCourtyards(map,lots,stage,works,null,plots,totalBuildings);
  return {revision,tiles:partition(court,21),court:packSurface(court),works:packSurface(works.geometry()),plots,orchards:works.plots??[]};
}
type CourtResult=ReturnType<typeof makeCourts>;

export function plantCourtyards(graph: CourtMap, footprints: readonly BuildingRoadFootprint[],stage=3,_annex=new Masonry(),towers?:Masonry|null,plots:Planting[]=[],totalBuildings?:number) {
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
    if(towers!==null && stage>=2 && b.guild && !guilds.has(b.guild.seat)){
      guildLantern(towers??m,b);
      guilds.add(b.guild.seat);
    }
    const isDecor = /^decor/i.test(b.poolKey);
    const isRock = /rockOutcrop|macroAqueductRock/i.test(b.poolKey);
    const s = Math.abs(Math.sin(b.yaw)), c = Math.abs(Math.cos(b.yaw));
    const setback = isDecor ? 1.75 : isRock ? 1.15 : .91;
    mark(b.x,b.z,b.halfW*c+b.halfD*s+setback,b.halfD*c+b.halfW*s+setback);
    if (isDecor) {
      exclusions.push({ x: b.x, z: b.z, r: Math.hypot(b.halfW, b.halfD) + 1.35 });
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
  cultivate(m,graph,taken,stage,exclusions,totalBuildings);
  if (stage>=2) roofLife(m,footprints);
  let planted=0;
  for (const b of graph.cityBlocks) {
    if (b.isCivicPlaza || planted >= 450) continue;
    for (let j=0;j<6;j++) {
      const x=b.x+(j%3-1)*b.width*0.215, z=b.z+(j<3?1:-1)*b.depth*0.19;
      if (taken.has(key(Math.floor(x/2), Math.floor(z/2)))) continue;
      if (!isClearOfExclusions(x, z)) continue;
      const seed=Math.abs(Math.sin(31*x+45*z));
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
    new MeshBasicMaterial({color:0xffce73,toneMapped:false}));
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
    place(b:HarborBerthAnchor,tier:number) {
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

export function createRiverfront(water:Material,assets:AssetRegistry,mats:ObservatoryMaterials,
  createWorker?:()=>Worker,repaint:()=>void=()=>{}) {
  const grove=createGroves(assets,mats),orchards=createGroves(assets,mats);
  let onShore:Planting[]=[],inCourts:Planting[]=[];
  const porters=createPorters(),pharos=createPharos();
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
  const pools = new Mesh(new BufferGeometry(),new MeshBasicMaterial({
    vertexColors:true,depthWrite:false,transparent:true,side:DoubleSide,blending:AdditiveBlending,
  }));
  const lights = new Points(new BufferGeometry(),new ShaderMaterial({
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
  group.add(guilds,shore,canopy,pools,lights,fabric,porters.group,pharos.group);
  let lastStage=-1,lastLoads=-1;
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
      porters.group.visible=crowds;
      spray=jets;
      fountains.water.visible=jets && !!fountains.water.geometry.getAttribute("position")?.count;
    },
    animate(time:number) {
      clock.value=time;
      pharos.animate(time);
      if(porters.group.visible)porters.animate(time);
    },
    setMachine(visual:MachineEraVisualState){
      ratio=visual.active && Number.isFinite(visual.scoreMultiplier) ? visual.scoreMultiplier! : 1;
      setWorks();
    },
    setBeacon:pharos.place,
    rebuild(graph: CityRoadGraph, footprints: readonly BuildingRoadFootprint[] | null, avenues: readonly AvenueLight[] | undefined, stage:number, loads:number, berth:HarborBerthAnchor,tier:number,streaming=false,totalBuildings?:number) {
      const sameDistrict=graph===current && stage===lastStage;
      pharos.place(berth,tier);
      porters.sync(graph,stage,loads,berth);
      const bucket=loads>10?11:loads>0?1:0;
      // Most expansion is in local side streets. Preserve the waterfront
      // when the boulevard lamp coordinates and load tier have not changed.
      if(streets && avenues && avenues.length===streets.length && avenues.every((a,i)=>{
        const b=streets![i]!;
        return a.x===b.x && a.z===b.z && a.ux===b.ux && a.uz===b.uz && a.district===b.district;
      }))avenues=streets;
      if (graph!==current || streets!==avenues || lastStage!==stage || lastLoads!==bucket) {
        const data = buildPromenade(graph,avenues,stage,bucket,berth);
        onShore=data.plantings;
        grove.plantShrubs(data.shrubs);
        if(!footprints)grove.plant(onShore,inCourts);
        fountains.place(data.basins);
        fountains.water.visible &&= spray;
        lastStage=stage;
        lastLoads=bucket;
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
      const seats=new Map<number,BuildingRoadFootprint>();
      if(stage>=2)for(const b of footprints)if(b.guild && !seats.has(b.guild.seat))seats.set(b.guild.seat,b);
      const signatures=Array.from(seats.values(),b=>[b.guild!.seat,b.x,b.z,
        Math.min(2.48,Math.min(b.halfW,b.halfD)*.65),b.guild!.top,b.guild!.tile].join(","));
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
        const job={revision:++revision,map:{cityBlocks,castleForum,roadNodes,roadSegments},lots:footprints,stage,totalBuildings};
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
        if(Math.abs(x-riverCenterX(z))<riverHalfWidth(z)+5)continue;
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
    setNight(night: number) {
      const t = Math.min(1,night*2.7);
      lamplight.value=t;
      pharos.setNight(t);
      pools.visible = lights.visible = t > 0.01;
      pools.material.opacity = 0.39*t;
      lights.material.uniforms.uNight!.value = t;
    },
    dispose() {
      latest=undefined;
      worker?.terminate();
      for (const o of [guilds,shore,canopy,pools,lights,fabric,annex,standards,beacons,...basins]) o.geometry.dispose();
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
