import {
  AdditiveBlending, BufferGeometry, Color, DoubleSide, Float32BufferAttribute,
  Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Points, ShaderMaterial,
} from "three";
import { riverCenterX, riverHalfWidth, type CityRoadGraph } from "./grid";
import type { BuildingRoadFootprint } from "./architecture";
import { CURB_TOP_Y, type AvenueLight } from "./road-mesh";

type Point = [number, number, number];
const tau = Math.PI * 2;
const stone = 0xe7bf89, coping = 0xffe7b5, cedar = 0x824129, bronze = 0x503635, gold = 0xde9336;
const coolLeaves = [0x367450, 0x58864b, 0x8caa53, 0x206348, 0x37714a];
const silk = [0xbc4633, 0x157e80, 0xe29b32, 0x354f87, 0x993d48];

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

export function buildPromenade(graph: CityRoadGraph, avenues: readonly AvenueLight[] = []) {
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

  function palm(x: number,y: number,z: number,h: number) {
    m.taper(x,y,z,0.31,0.17,h,0x965e3b);
    for (let k=0;k<6;k++) {
      const r = 0.32-k*0.023;
      m.taper(x,y+h*k/6,z,r,r+0.035,0.12,0xc1894e,6);
    }
    m.taper(x,y+h-0.63,z,0.21,0.52,0.73,0x764628);
    // Fold each arcing frond along its midrib. Vary pitch, length and
    // azimuth between whorls to give the crown volume from ground level.
    for (let j=0;j<14;j++) {
      const a = j*2.4 + x;
      const length = h*(0.43 + 0.1*Math.cos(z+j*7.3));
      const [s,c] = [Math.sin(a),Math.cos(a)];
      const spread = 1 - j*0.027;
      const leaf = (t: number,w: number): Point => [
        x+length*(s*t*spread+c*w),
        y+h+length*(t*(0.52+j*0.084)-t*t*1.07-Math.abs(w)*0.45),
        z+length*(c*t*spread-s*w),
      ];
      const root = leaf(0,0), mid = leaf(0.52,0), tip = leaf(1,0);
      for (const sign of [-1,1]) {
        const a = leaf(0.29,sign*0.115), b = leaf(0.70,sign*0.106);
        const tint = coolLeaves[(j+(sign+1)/2)%5]!;
        m.triangle(root,mid,a,tint);
        m.triangle(a,mid,b,tint);
        m.triangle(b,mid,tip,tint);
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
        m.panel(p(0,a,2.67),p(0,b,2.67),p(u,b,2.03),p(u,a,2.03),color);
        m.panel(p(u,a,2.04),p(u,b,2.04),p(u,b,1.84),p(u,a,1.84),color);
        m.triangle(p(u,a,1.84),p(u,b,1.84),p(u,(a+b)/2,1.7),color);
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
    if (i%3 === 1) {
      souk(x+side*3.05,y,z,angle,silk[(i+(side+1))%5]!);
    } else {
      m.box(px,y,z,1.34,0.46,4.95,stone,angle);
      m.box(px,y+0.46,z,1.45,0.12,5.08,coping,angle);
      m.box(px,y+0.58,z,1.15,0.39,4.77,0x597c3c,angle);
      palm(px,y+0.72,z,5.7+1.12*Math.cos(x*7.7));
      for (let k=-2;k<=2;k++) {
        const c = i%2===0 ? 0xdc6947 : 0xf6bf46;
        m.taper(px+Math.sin(angle)*k*0.86,y+0.91,z+Math.cos(angle)*k*0.86,0.36,0.21,0.28,c,6);
      }
    }
    lamp(x+0.5*side,y,z);
    for (const j of [-2,2]) {
      const bx = x+side*0.31+Math.sin(angle)*j;
      const bz = z+Math.cos(angle)*j;
      m.taper(bx,-0.87,bz,0.19,0.17,1.43,cedar,6);
      m.taper(bx,0.35,bz,0.22,0.22,0.13,bronze,6);
    }
    if (i%4 === 2) {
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
      m.panel(point(u,3.32),point(v,3.32),point(v,2.1,q),point(u,2.1,p),tint);
      m.panel(point(u,2.1,p),point(v,2.1,q),point(v,1.98,q),point(u,1.98,p),coping);
      m.triangle(point(u,1.98,p),point(v,1.98,q),point(0.73,1.61,0.08),tint);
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
    m.box(x,y+0.26,f.cz,4.22,0.16,length-0.31,coping);
    m.box(x,y+0.42,f.cz,3.8,0.06,length-0.74,0x31758b);
    m.box(x,y+0.48,f.cz,3.46,0.03,length-1.08,0x287a75);
    for (const k of [-1,0,1]) {
      const z = f.cz+k*length*0.31;
      m.taper(x,0.58,z,0.81,0.67,0.3,coping,8);
      m.taper(x,0.88,z,0.5,0.21,0.89,stone,8);
      m.taper(x,1.77,z,0.32,0.97,0.32,coping,8);
      m.taper(x,2.1,z,0.88,0.86,0.06,0x379cac,8);
      m.taper(x,2.16,z,0.23,0,0.84,gold,6);
      for (let j=0;j<6;j++) {
        const a = j*tau/6;
        m.taper(x+Math.sin(a)*0.86,0.58,z+Math.cos(a)*0.86,0.075,0.045,1.54,0x9de5d9,4);
      }
    }
    for (const end of [-1,1]) {
      const z = f.cz+end*(halfDepth-3.25);
      m.box(x,y,z,4.94,0.45,4.24,stone);
      m.box(x,0.54,z,5.02,0.13,4.34,coping);
      m.box(x,0.67,z,4.5,0.56,3.86,0x42633a);
      palm(x,1.0,z,7.92);
      for (const k of [-1,1]) lamp(x+k*2.7,y,f.cz+end*length/2,3.85);
    }
    for (const end of [-1,1]) {
      const z = f.cz+end*(halfDepth-1.04);
      for (let i=0;i<4;i++) {
        const u=f.cx+sign*(5.6+i*2.72);
        m.box(u,y,z,2.7,0.37,1.46,stone);
        m.box(u,y+0.37,z,2.57,0.53,1.28,0x547b3b);
        for (let k=0;k<6;k++) {
          m.taper(u+(k%3-1)*0.75,0.96,z+(k<3?-0.26:0.26),0.29,0.17,0.18,i%2?0xe2923a:0xc15239,5);
        }
      }
    }
  }
  return { masonry:m.geometry(), lights, pools, poolColors };
}

// Replant the interior of a block only where the current day's built
// footprint leaves enough space. Existing parcels and roads remain intact.
export function plantCourtyards(graph: CityRoadGraph, footprints: readonly BuildingRoadFootprint[]) {
  const m = new Masonry();
  const taken = new Set<number>();
  const key = (i: number,j: number) => i*65536+j;
  const mark = (x: number,z: number,w: number,d: number) => {
    for(let i=Math.floor((x-w)/2);i<=Math.floor((x+w)/2);i++)
      for(let j=Math.floor((z-d)/2);j<=Math.floor((z+d)/2);j++) taken.add(key(i,j));
  };
  for (const b of footprints) {
    const s = Math.abs(Math.sin(b.yaw)), c = Math.abs(Math.cos(b.yaw));
    mark(b.x,b.z,b.halfW*c+b.halfD*s+0.91,b.halfD*c+b.halfW*s+0.91);
  }
  for (const seg of graph.roadSegments) {
    const a=graph.roadNodes[seg.u]!, b=graph.roadNodes[seg.v]!;
    const margin=seg.width/2+1.18;
    const steps=Math.max(1,Math.ceil(seg.length/2));
    for (let i=0;i<=steps;i++) mark(a.x+(b.x-a.x)*i/steps,a.z+(b.z-a.z)*i/steps,margin,margin);
  }
  let planted=0;
  for (const b of graph.cityBlocks) {
    if (b.isCivicPlaza || planted >= 450) continue;
    for (let j=0;j<6;j++) {
      const x=b.x+(j%3-1)*b.width*0.215, z=b.z+(j<3?1:-1)*b.depth*0.19;
      if (taken.has(key(Math.floor(x/2), Math.floor(z/2)))) continue;
      const seed=Math.abs(Math.sin(31*x+45*z));
      const h=2+seed*3;
      m.taper(x,0,z,0.15,0.09,h*0.71,cedar,5);
      if (seed<0.44) {
        m.taper(x,0.92,z,0.82,0.62,2.45,0x386047,6);
        m.taper(x,3.37,z,0.62,0,h*0.94,0x507943,6);
      } else {
        for(let k=0;k<3;k++) {
          const u=x+0.57*Math.cos(k*2.1), v=z+0.51*Math.sin(k*2.1);
          const y=h*0.43+k*0.35;
          m.taper(u,y,v,0.36,1.05,0.97,0x396344,5);
        m.taper(u,y+0.97,v,1.05,0.38,1.05,k===2?0x879648:0x618040,5);
        }
      }
      mark(x,z,1.98,1.98);
      planted++;
    }
  }
  return m.geometry();
}

export function createRiverfront() {
  const group = new Group();
  const surface = new MeshLambertMaterial({vertexColors:true,side:DoubleSide});
  const shore = new Mesh(new BufferGeometry(),surface);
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
  group.add(shore,canopy,pools,lights);
  let current: CityRoadGraph | null = null;
  let streets: readonly AvenueLight[] | undefined;
  return {
    group,
    rebuild(graph: CityRoadGraph, footprints: readonly BuildingRoadFootprint[] | null, avenues?: readonly AvenueLight[]) {
      if (graph !== current || streets !== avenues) {
        const data = buildPromenade(graph,avenues);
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
      canopy.geometry = plantCourtyards(graph,footprints);
    },
    setNight(night: number) {
      const t = Math.min(1,night*2.7);
      pools.visible = lights.visible = t > 0.01;
      pools.material.opacity = 0.39*t;
      lights.material.uniforms.uNight!.value = t;
    },
    dispose() {
      for (const o of [shore,canopy,pools,lights]) o.geometry.dispose();
      surface.dispose();
      pools.material.dispose();
      lights.material.dispose();
    },
  };
}
