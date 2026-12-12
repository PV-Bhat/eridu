import {
  AdditiveBlending, BufferGeometry, Color, DoubleSide, Float32BufferAttribute,
  CylinderGeometry, InstancedMesh, Matrix4, Vector3, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Points, ShaderMaterial, PlaneGeometry, type Material,
} from "three";
import { riverCenterX, riverHalfWidth, type CityRoadGraph } from "./grid";
import type { BuildingRoadFootprint, HarborBerthAnchor } from "./architecture";
import { CURB_TOP_Y, type AvenueLight } from "./road-mesh";

type Point = [number, number, number];
const tau = Math.PI * 2;
const stone = 0xe7bf89, coping = 0xffe7b5, cedar = 0x824129, bronze = 0x503635, gold = 0xde9336;
const silk = [0x98432e,0x446a69,0xb37c3a,0x384e67,0x863e3b];

// Decorative geometry has no economic IDs, pick targets or route nodes.
// Bake in world coordinates once per layout so the entire promenade costs
// one opaque draw, independent of how many merchants' awnings are in view.
class Masonry {
  positions: number[] = [];
  colors: number[] = [];
  private color = new Color();

  triangle(a: Point, b: Point, c: Point, tint: number) {
    this.positions.push(...a, ...b, ...c);
    const { r, g, b: blue } = this.color.setHex(tint);
    this.colors.push(r,g,blue, r,g,blue, r,g,blue);
  }

  panel(a: Point, b: Point, c: Point, d: Point, tint: number) {
    this.triangle(a,b,c,tint);
    this.triangle(a,c,d,tint);
  }

  // Bottoms are never visible. Every edge keeps a flat, crisp facet normal.
  box(x: number, y: number, z: number, width: number, h: number, depth: number, tint: number, yaw = 0) {
    const corners = [[-1,-1],[-1,1],[1,1],[1,-1]] as const;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const top = corners.map(([u,v]): Point => [x + (u*width*c + v*depth*s)/2, y+h, z + (v*depth*c - u*width*s)/2]);
    this.panel(top[0]!,top[1]!,top[2]!,top[3]!,tint);
    top.forEach((a,i) => {
      const b = top[(i+1)%4]!;
      this.panel([a[0],y,a[2]], [b[0],y,b[2]], b,a,tint);
    });
  }

  taper(x: number, y: number, z: number, r: number, end: number, h: number, tint: number, n = 7) {
    for (let i=0; i<n; i++) {
      const a = i*tau/n, b = (i+1)*tau/n;
      const at = (u: number, size: number, v: number): Point => [x + Math.sin(u)*size, y+v, z+Math.cos(u)*size];
      const p = at(a,end,h), q = at(b,end,h);
      this.triangle(at(a,r,0),at(b,r,0),p,tint);
      if (end > 0) {
        this.triangle(at(b,r,0),q,p,tint);
        this.triangle(p,q,[x,y+h,z],tint);
      }
    }
  }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute("position",new Float32BufferAttribute(this.positions,3));
    g.setAttribute("color",new Float32BufferAttribute(this.colors,3));
    g.computeVertexNormals();
    return g;
  }
}

function parcelSeed(x:number,z:number) {
  const n=Math.sin(x*41.131+z*13.72)*45681.57;
  return n-Math.floor(n);
}

// Folded, asymmetric leaf masses catch a cool underside and a dry,
// silver-green sunward edge. No solid hedge cuboids.
function crown(m:Masonry,x:number,y:number,z:number,w:number,h:number,tone:number,segments=7) {
  const low:Point[] = [], high:Point[]=[];
  for(let i=0;i<segments;i++){
    const a=tau*i/segments+x;
    const r=w*(.78+.29*parcelSeed(x+i,z));
    const dx=Math.cos(a)*r,dz=Math.sin(a)*r;
    low.push([x+dx,y+h*(.24+.12*parcelSeed(i,z)),z+dz]);
    high.push([x+dx*.79,y+h*(.58+.21*parcelSeed(x,i)),z+dz*.83]);
  }
  for(let i=0;i<segments;i++) {
    const j=(i+1)%segments;
    m.triangle([x,y,z],low[i]!,low[j]!,0x394730);
    m.panel(low[i]!,high[i]!,high[j]!,low[j]!,i%3===0?0x52603b:tone);
    m.triangle(high[i]!,[x+w*.21,y+h,z],high[j]!,tone===0x2f4a36?0x455b3f:i%2?0x839060:0x727d50);
  }
}
function cypress(m:Masonry,x:number,y:number,z:number,h:number) {
  m.taper(x,y,z,.17,.1,h*.42,0x705038,5);
  crown(m,x,y+h*.13,z,h*.139,h*.67,0x2f4a36);
  crown(m,x+.065,y+h*.42,z,h*.095,h*.58,0x2f4a36);
}
function olive(m:Masonry,x:number,y:number,z:number,h:number,small=false){
  m.taper(x,y,z,h*.08,h*.052,h*.64,0x6a4c34,6);
  for(let k=0;k<(small?3:6);k++) {
    const a=k*2.4+x;
    const r=h*(.18+.08*Math.sin(z+k));
    const dx=r*Math.sin(a),dz=r*Math.cos(a);
    const base=y+h*(.35+k*.043);
    m.triangle([x-.12,y+h*.25,z],[x+.12,y+h*.25,z],[x+dx,base+h*.25,z+dz],0x725336);
    crown(m,x+dx,base,z+dz,h*.29,h*(.45+.12*parcelSeed(k,z)),k%2?0x63714a:0x5b6e44,small?5:7);
  }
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
  }
}
function bed(m:Masonry,x:number,y:number,z:number,w:number,d:number,angle=0) {
  m.box(x,y,z,w,.27,d,0xb49b77,angle);
  m.box(x,y+.27,z,w+.14,.12,d+.14,0xd4be9b,angle);
  m.box(x,y+.38,z,w-.19,.06,d-.19,0x634931,angle);
  for(let j=0;j<Math.ceil(w*d*1.65);j++){
    const u=(parcelSeed(x+j,z)-.5)*(w-.38),v=(parcelSeed(z-j,x)-.5)*(d-.38);
    const px=x+u*Math.cos(angle)+v*Math.sin(angle),pz=z+v*Math.cos(angle)-u*Math.sin(angle);
    const h=.29+parcelSeed(x,j)*.62;
    crown(m,px,y+.39,pz,.31+h*.28,h,j%3?0x536040:0x6f7448,5);
    if(j%3===2) for(let k=0;k<4;k++) {
      const a=j+k*2.4;
      m.triangle([px,y+.52,pz],[px+.08,y+.44+h,pz],[px+Math.cos(a)*.26,y+.59+h,pz+Math.sin(a)*.26],k%2?0x995742:0xb7806d);
    }
  }
}

// The road graph and all survey coordinates remain fixed. These thresholds
// only describe when a recorded town can visually sustain urban paving.
export function settlementStage(buildings: number) {
  return buildings < 400 ? 0 : buildings < 1200 ? 1 : buildings < 3200 ? 2 : 3;
}

function cultivate(m: Masonry,graph:CityRoadGraph,taken:Set<number>,stage:number) {
  const key=(x:number,z:number)=>x*65536+z;
  const f=graph.castleForum;
  // Carve blocks of arable floodplain from vacant two-unit cells. Preserve
  // the towpath, forum, active production footprints and bridge aprons.
  const available=(x:number,z:number)=>{
    const u=x*2+1, v=z*2+1;
    return !taken.has(key(x,z)) && Math.abs(u-riverCenterX(v))>riverHalfWidth(v)+7 &&
      (u<f.minX-2 || u>f.maxX+2 || v<f.minZ-2 || v>f.maxZ+2) &&
      (u/142)**2+(v/132)**2<1;
  };
  const tilth=[0xb99453,0x927341,0x99774d,0x8c8a47,0x869255,0xa58448];
  const barley=[0xd9b567,0xcfaa5c,0xb87e4c,0xa4a05a,0x99a764,0xe2c472];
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
    if(parcelSeed(i+71,j)<.09+stage*.18)continue;
    const x=i*2+w,z=j*2+d;
    const crop=Math.floor(seed*6);
    const orchard=crop===4;
    const base=tilth[crop]!, tips=barley[crop]!;
    m.box(x,0,z,2*w-.45,.11,2*d-.48,base);
    const cross=parcelSeed(i,j+13)>.55;
    const half=cross?d:w,long=cross?w:d;
    for(let k=0;k<half*2-1;k++) {
      const along=k-half+1;
      const tint=k%4===0?base:tips;
      const y=.12+parcelSeed(k,i)*.14;
      const edge=long-.45;
      const at=(a:number,b:number,h:number):Point=>cross?[x+b,h,z+a]:[x+a,h,z+b];
      m.panel(at(along-.37,-edge,.12),at(along-.37,edge,.12),at(along+.37,edge,y),at(along+.37,-edge,y),tint);
    }
    if (orchard) {
      for(let u=-w+2;u<w-1;u+=4.2)for(let v=-d+2;v<d-1;v+=4.2)
        olive(m,x+u,0,z+v,1.9+parcelSeed(u+i,v)*1.3,true);
    }
    if (seed<.24 || (crop===5 && w>4)) {
      // Stone lined water race and a narrow bank path.
      m.box(x,.08,z-d+.12,2*w,.09,.78,0x675638);
      m.box(x,.17,z-d+.12,2*w,.015,.52,0x567c78);
      m.box(x,.12,z-d+.55,2*w,.12,.17,0xc0ad83);
    }
    if((i+j)%3===0) {
      for(let k=0;k<d;k++)m.box(x-w+.17,.04,z-d+1+k*2,.4,.46+.1*parcelSeed(i,k),1.96,k%2?0xb7a381:0xbba888);
      if (seed<.46) cypress(m,x-w+1,0,z+d-1,4.2+seed*3);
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

export function buildPromenade(graph: CityRoadGraph, avenues: readonly AvenueLight[] = [], stage=3, loads=0) {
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
  // retaining wall. Keep the center of the towpath continuous.
  for (const {x,z,side,i,yaw} of quayStations(graph)) {
    const y = 0.18;
    const px = x+side*3.68;
    const angle = yaw;
    const variation=parcelSeed(i,side);
    if (i%3===1 && (stage>=2 || i%2===1)) {
      souk(x+side*3.35,y,z,angle,silk[(i+(side+1))%5]!);
    } else {
      bed(m,px,y,z,1.32,3.8+variation*.91,angle);
      if(variation<.4) palm(m,px,y+.42,z,5.1+variation*4.4);
      else if(variation<.7) olive(m,px,y+.42,z,3.3+variation);
      else for(const k of [-1,0,1]) cypress(m,px+k*Math.sin(angle)*1.25,y+.42,z+k*Math.cos(angle)*1.25,4.2+variation*2.35-k*k*1.6);
    }
    // Step down the sloping strip between the wharf and bank road.
    for(let k=-2;k<=2;k++){
      const v=z+k*1.14;
      const bx=riverCenterX(v)+side*(riverHalfWidth(v)+5.48);
      m.box(bx,-.15,v,1.5,.44,1.12,k%2?0xb39c7c:0xc2a987,angle);
      m.box(bx+.47*side,.29,v,.51,.21,1.12,0xe0c7a2,angle);
      if(k===-2 && variation>.28)cypress(m,bx,.29,v,4.2+variation);
      else if(loads>0 && Math.abs(k)<=1 && i%3!==0){
        const h=.46+.2*parcelSeed(v,i);
        m.taper(bx,.29,v,.18,.36,h,0x995131,7);
        m.taper(bx,.29+h,v,.36,.15,.22,0xab6443,7);
        m.taper(bx,.51+h,v,.15,.17,.13,0xc17b4e,7);
      }
    }
    lamp(x+0.5*side,y,z);
    for (const j of [-2,2]) {
      const bx = x+side*0.31+Math.sin(angle)*j;
      const bz = z+Math.cos(angle)*j;
      m.taper(bx,-0.87,bz,0.19,0.17,1.43,cedar,6);
      m.taper(bx,0.35,bz,0.22,0.22,0.13,bronze,6);
    }
    if (loads>0 && i%(loads>10?3:5) === 2) {
      for (const k of [-1,0,1]) {
        const bx = px + k*Math.sin(angle);
        const bz = z+k*Math.cos(angle);
        m.box(bx-1.11*side,y,bz,0.72,0.68,0.8,0xb67a44,angle);
        m.box(bx-1.11*side,y+0.18,bz,0.76,0.08,0.82,cedar,angle);
        m.box(bx-1.11*side,y+0.51,bz,0.76,0.08,0.82,cedar,angle);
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
      bed(m,x,y,z,4.84,3.97);
      olive(m,x,y+.42,z,4.83);
      cypress(m,x+sign*1.45,y+.42,z+end*.79,6.8);
      cypress(m,x+sign*1.6,y+.42,z-end*.89,4.25);
      for (const k of [-1,1]) lamp(x+k*2.7,y,f.cz+end*length/2,3.85);
    }
    for (const end of [-1,1]) {
      const z = f.cz+end*(halfDepth-1.04);
      for (let i=0;i<4;i++) {
        const u=f.cx+sign*(5.6+i*2.72);
        bed(m,u,y,z,2.61,1.47);
        if(i===2)cypress(m,u,y+.45,z,3.8);
      }
    }
  }
  return { masonry:m.geometry(), fabric:fabric.geometry(), basins, lights, pools, poolColors };
}

// Replant the interior of a block only where the current day's built
// footprint leaves enough space. Existing parcels and roads remain intact.
// Silhouette vocabulary for the three guild forms. The lantern joins the
// existing roof, with a matching tiled drum and a bronze finial above it.
function guildLantern(m:Masonry, b:BuildingRoadFootprint) {
  const gild=b.guild!;
  const seat=gild.seat, form=seat%3, x=b.x, z=b.z;
  const r=Math.min(1.75,Math.min(b.halfW,b.halfD)*.45);
  const y=gild.top, h=2.2+form*1.35+parcelSeed(x,z)*1.8;
  const deck=y+h;
  const sides=form===2?4:8;
  const tile=new Color(gild.tile).lerp(new Color(form===1?0x376168:0xb55237),.42).getHex();
  m.taper(x,y*.57,z,r*.97,r*.82,h+y*.43,stone,sides);
  for(const band of [deck-2.2,deck-.43,deck])
    m.taper(x,band,z,r,r,.21,band===deck?gold:coping,sides);
  // Four arched louvres face the cardinal streets.
  for(let i=0;i<4;i++){
    const a=i*tau/4,s=Math.sin(a),c=Math.cos(a);
    const dist=r*.84;
    const bx=x+s*dist,bz=z+c*dist;
    m.box(bx,deck-1.88,bz,r*.54,1.17,.11,0x35312d,a);
    m.box(bx+s*.065,deck-1.88,bz+c*.065,.09,1.17,.09,coping,a);
  }
  if(form===0) {
    for(let i=0;i<5;i++){
      const radius=(j:number)=>Math.cos(j*.30)*r*1.09;
      m.taper(x,deck+.21+i*.44,z,radius(i),radius(i+1),.44,tile,12);
    }
  } else m.taper(x,deck+.21,z,r*1.18,.15,form===1?3.9:2.9,tile,sides);
  const peak=deck+(form===0?2.36:form===1?4.06:3.06);
  m.taper(x,peak,z,.29,.26,.49,gold,6);
  m.taper(x,peak+.49,z,.13,0,1.14,bronze,6);
}

export function plantCourtyards(graph: CityRoadGraph, footprints: readonly BuildingRoadFootprint[],stage=3) {
  const m = new Masonry();
  const taken = new Set<number>();
  const key = (i: number,j: number) => i*65536+j;
  const mark = (x: number,z: number,w: number,d: number) => {
    for(let i=Math.floor((x-w)/2);i<=Math.floor((x+w)/2);i++)
      for(let j=Math.floor((z-d)/2);j<=Math.floor((z+d)/2);j++) taken.add(key(i,j));
  };
  const guilds=new Set<number>();
  for (const b of footprints) {
    if(stage>=2 && b.guild && !guilds.has(b.guild.seat)){
      guildLantern(m,b);
      guilds.add(b.guild.seat);
    }
    const s = Math.abs(Math.sin(b.yaw)), c = Math.abs(Math.cos(b.yaw));
    mark(b.x,b.z,b.halfW*c+b.halfD*s+0.91,b.halfD*c+b.halfW*s+0.91);
  }
  for (const seg of graph.roadSegments) {
    const a=graph.roadNodes[seg.u]!, b=graph.roadNodes[seg.v]!;
    const margin=seg.width/2+1.18;
    const steps=Math.max(1,Math.ceil(seg.length/2));
    for (let i=0;i<=steps;i++) mark(a.x+(b.x-a.x)*i/steps,a.z+(b.z-a.z)*i/steps,margin,margin);
  }
  if (stage<3) cultivate(m,graph,taken,stage);
  let planted=0;
  for (const b of graph.cityBlocks) {
    if (b.isCivicPlaza || planted >= 450) continue;
    for (let j=0;j<6;j++) {
      const x=b.x+(j%3-1)*b.width*0.215, z=b.z+(j<3?1:-1)*b.depth*0.19;
      if (taken.has(key(Math.floor(x/2), Math.floor(z/2)))) continue;
      const seed=Math.abs(Math.sin(31*x+45*z));
      const h=2+seed*3;
      if(seed<.44)cypress(m,x,0,z,3+h);
      else olive(m,x,0,z,h,true);
      mark(x,z,1.98,1.98);
      planted++;
    }
  }
  return m.geometry();
}


// Ambient pedestrians are illustrative, separate from recorded guildmasters.
// Two meshes share the same gait and route clock. The second carries baskets.
function createPorters() {
  const group=new Group();
  const clock={value:0};
  const linen=new MeshLambertMaterial({vertexColors:true,side:DoubleSide});
  linen.onBeforeCompile=shader=>{
    shader.uniforms.uStride=clock;
    shader.vertexShader="uniform float uStride;\n"+shader.vertexShader.replace("#include <begin_vertex>",`
      #include <begin_vertex>
      float stepPhase=uStride*4.85+instanceMatrix[3].x*.35+instanceMatrix[3].z*.18;
      float stride=sin(stepPhase)*sign(position.x);
      float legs=1.-smoothstep(.0,.49,position.y);
      transformed.z+=stride*(.235*legs-.14*smoothstep(.15,.23,abs(position.x))*step(.6,position.y));
      transformed.y+=abs(stride)*(.031+.055*legs);
    `);
  };
  const make=(porter:boolean)=>{
    const m=new Masonry();
    for(const dir of [-1,1]){
      const x=dir*.113;
      m.taper(x,.07,0,.074,.096,.52,0x51382f,5);
      m.box(x,0,.035,.15,.11,.25,0x382a23);
      m.taper(dir*.23,.76,0,.059,.084,.43,0xc78855,5);
      m.taper(dir*.22,1.05,0,.085,.081,.21,0xffebcc,5);
    }
    m.taper(0,.41,0,.27,.164,.49,0xeed7b2,8);
    m.taper(0,.88,0,.177,.202,.43,0xffefcf,8);
    m.taper(0,.88,0,.195,.195,.069,0x6e4432,7);
    m.taper(0,1.28,0,.086,.099,.12,0xa1603d,6);
    m.taper(0,1.36,0,.116,.153,.245,0xd19364,7);
    m.taper(0,1.55,0,.17,.123,.14,0x422a21,7);
    m.taper(0,1.56,0,porter?.291:.164,.172,.074,porter?0xe1b35e:0xf9eed6,8);
    if(porter) {
      m.taper(0,.74,-.248,.145,.243,.51,0xc69151,7);
      m.taper(0,1.2,-.248,.26,.26,.065,0x704126,7);
    }
    const mesh=new InstancedMesh(m.geometry(),linen,160);
    mesh.count=0;
    mesh.name='Promenade crew';
    mesh.frustumCulled=false;
    mesh.castShadow=mesh.receiveShadow=true;
    group.add(mesh);
    return mesh;
  };
  const walkers=[make(false),make(true)];
  const matrix=new Matrix4(),col=new Color();
  const palette=[0xf1dfc2,0xec985d,0x7f9fbe,0xecdd9a,0xd3765e,0x93bdad,0xd8dbdf];
  let graph:CityRoadGraph|undefined;
  let stage=0,loads=0;
  let berth:HarborBerthAnchor;
  function animate(t:number) {
    if(!graph)return;
    clock.value=t;
    for(const mesh of walkers) mesh.count=0;
    let n=0;
    const person=(x:number,y:number,z:number,yaw:number,porter=false)=>{
      const mesh=walkers[porter?1:0]!;
      if(mesh.count>=160)return;
      const i=mesh.count++,seed=parcelSeed(++n,51);
      const scale=.79+seed*.19;
      matrix.makeRotationY(yaw).scale(tempScale.set(scale,scale,scale)).setPosition(x,y,z);
      mesh.setMatrixAt(i,matrix);
      mesh.setColorAt(i,col.setHex(palette[Math.floor(seed*palette.length)]!));
    };
    for(const side of [-1,1]) {
      // Stay between the mooring bollards and recessed market frontage.
      for(const dir of [-1,1]) {
        const count=4+stage*3+Math.min(4,loads);
        for(let i=0;i<count;i++){
          const z=((i+parcelSeed(i,side)*.58)*102/count + dir*t*1.14+10200)%102-51;
          if(side>0 && Math.abs(z-berth.z)<6.2)continue;
          const bank=(v:number)=>riverCenterX(v)+side*riverHalfWidth(v);
          const x=bank(z)+side*(1.36+dir*.34);
          person(x,.19,z,Math.atan((bank(z+1)-bank(z-1))*.5)+(dir<0?Math.PI:0),i%4===0);
        }
      }
      for(const b of graph.bridges){
        const scale=Math.max(.95,(b.span+2.2)/14);
        const count=2+stage*2;
        for(let i=0;i<count;i++){
          const k=side*(((i+parcelSeed(i,side)*.52)*14/count+t/scale+140)%14-7);
          const u=k*scale,v=side*2.15;
          const c=Math.cos(b.angle),s=Math.sin(b.angle);
          const y=Math.max(.11,1.242-1.2052*Math.max(0,Math.abs(k)-5.95)/1.05);
          person(b.x+u*c-v*s,y,b.z+u*s+v*c,side*Math.PI/2-b.angle,i%3===0);
        }
      }
      const f=graph.castleForum;
      const half=(f.maxX-f.minX)*.5-4.8;
      // Paired walking lanes along the steps. Do not cut through the keep.
      for(const dir of [-1,1]){
        const count=3+stage*3;
        for(let i=0;i<count;i++){
          const u=(((i+parcelSeed(i,dir)*.53)*2*half/count+dir*t+200*half)%(2*half))-half;
          person(f.cx+u,.13,f.cz+side*((f.maxZ-f.minZ)*.5-6.28+dir*.52),dir*Math.PI/2);
        }
      }
    }
    for(const mesh of walkers) {
      mesh.instanceMatrix.needsUpdate=true;
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    }
  }
  const tempScale=new Vector3();
  return {group,animate,
    sync(g:CityRoadGraph,s:number,l:number,b:HarborBerthAnchor){graph=g;stage=s;loads=l;berth=b;},
    dispose(){linen.dispose(); for(const mesh of walkers){mesh.geometry.dispose();mesh.dispose();}}
  };
}

// Attach to the actual pier-local lantern chamber in the L7 and L10 models.
// A fading shaft occupies space, so roofs and rigging occlude it correctly.
function createPharos() {
  const group=new Group();
  const chamber=new Mesh(new CylinderGeometry(1,1,1,8),
    new MeshBasicMaterial({color:0xffce73,toneMapped:false}));
  group.add(chamber);
  const beam=new Mesh(new CylinderGeometry(3.9,.45,39,32,1,true)
    .translate(0,19.5,0).rotateZ(Math.PI/2),new ShaderMaterial({
    transparent:true,blending:AdditiveBlending,depthWrite:false,side:DoubleSide,
    uniforms:{uNight:{value:0}},
    vertexShader:`
      varying float range;
      varying float edge;
      void main(){
        range=uv.y;
        vec4 v=modelViewMatrix*vec4(position,1.);
        edge=abs(dot(normalize(normalMatrix*normal),normalize(v.xyz)));
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:`
      varying float range;
      varying float edge;
      uniform float uNight;
      void main(){
        float mist=pow(1.-range,2.)*smoothstep(.0,.76,edge);
        gl_FragColor=vec4(1.,.59,.18,uNight*.31*mist);
      }`
  }));
  group.add(beam);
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
      const y=.18+(tier>=10?7.84:6.4)*1.12;
      const c=Math.cos(b.yaw),s=Math.sin(b.yaw);
      group.position.set(b.x+x*c+z*s,y,b.z+z*c-x*s);
      const r=tier>=10?.764:.7;
      chamber.scale.set(r,tier>=10?1.34:1.13,r);
      group.visible=enabled && dark>.01;
    },
    setNight(t:number){
      dark=t;
      group.visible=enabled && t>.01;
      beam.material.uniforms.uNight!.value=halo.material.uniforms.uNight!.value=t;
    },
    animate(t:number){beam.rotation.y=.35+t*.31;},
    dispose(){for(const mesh of [beam,chamber,halo]){mesh.geometry.dispose();mesh.material.dispose();}}
  };
}

export function createRiverfront(water:Material) {
  const porters=createPorters(),pharos=createPharos();
  const group = new Group();
  const surface = new MeshLambertMaterial({vertexColors:true,side:DoubleSide});
  const shore = new Mesh(new BufferGeometry(),surface);
  const clock={value:0};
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
  const canopy = new Mesh(new BufferGeometry(),surface);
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
  group.add(shore,canopy,pools,lights,fabric,porters.group,pharos.group);
  let lastStage=-1,lastLoads=-1;
  let current: CityRoadGraph | null = null;
  let streets: readonly AvenueLight[] | undefined;
  return {
    group,
    animate(time:number) {
      clock.value=time;
      pharos.animate(time);
      porters.animate(time);
    },
    setBeacon:pharos.place,
    rebuild(graph: CityRoadGraph, footprints: readonly BuildingRoadFootprint[] | null, avenues: readonly AvenueLight[] | undefined, stage:number, loads:number, berth:HarborBerthAnchor,tier:number) {
      pharos.place(berth,tier);
      porters.sync(graph,stage,loads,berth);
      const bucket=loads>10?11:loads>0?1:0;
      if (graph!==current || streets!==avenues || lastStage!==stage || lastLoads!==bucket) {
        const data = buildPromenade(graph,avenues,stage,bucket);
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
      canopy.geometry.dispose();
      canopy.geometry = plantCourtyards(graph,footprints,stage);
    },
    setNight(night: number) {
      const t = Math.min(1,night*2.7);
      pharos.setNight(t);
      pools.visible = lights.visible = t > 0.01;
      pools.material.opacity = 0.39*t;
      lights.material.uniforms.uNight!.value = t;
    },
    dispose() {
      for (const o of [shore,canopy,pools,lights,fabric,...basins]) o.geometry.dispose();
      porters.dispose();
      pharos.dispose();
      silkMat.dispose();
      surface.dispose();
      pools.material.dispose();
      lights.material.dispose();
    },
  };
}
