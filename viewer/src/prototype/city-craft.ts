import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Points, ShaderMaterial } from "three";
import { Masonry, parcelSeed, type Point } from "./masonry";
import type { CityRoadGraph } from "./grid";
import type { BuildingRoadFootprint, HarborBerthAnchor } from "./architecture";

const cedar=0x74452e, limestone=0xe6c696, iron=0x403631, brass=0xcb8a31, clay=0xad5031;

// A derrick with a splayed trestle, sheave, suspended cargo sling and
// mortised tie beams. The boom reaches over the water, clear of foot traffic.
export function crane(m:Masonry,x:number,z:number,side:number,yaw:number) {
  const c=Math.cos(yaw),s=Math.sin(yaw);
  const local=(u:number,h:number,v:number):Point=>[x+side*u*c+v*s,h,z-side*u*s+v*c];
  function girder(a:Point,b:Point,r:number,col:number) {
    for(let i=0;i<4;i++){
      const corner=(p:Point,k:number):Point=>[p[0]+Math.cos(k*Math.PI/2)*r,p[1],p[2]+Math.sin(k*Math.PI/2)*r];
      m.panel(corner(a,i),corner(a,i+1),corner(b,i+1),corner(b,i),col);
    }
  }
  m.box(x,.18,z,1.52,.38,1.72,limestone,yaw);
  for(const d of [-1,1]){
    girder(local(0,.5,d*.63),local(0,5.46,d*.09),.195,cedar);
    girder(local(.52,.56,d*.56),local(-.04,3.8,d*.18),.13,0x956043);
    girder(local(0,4.88,d*.14),local(-3.87,4.07,d*.13),.04,iron);
  }
  m.box(...local(-1.3,3.79,0),5.87,.31,.36,cedar,yaw);
  girder(local(-.1,1.64,0),local(-2.87,3.87,0),.16,0x9b6940);
  m.taper(x,5.26,z,.27,.25,.23,brass,7);
  for(const u of [-3.88,-1.23,.89])m.box(...local(u,3.72,0),.17,.44,.46,iron,yaw);
  const [a,,b]=local(-3.85,0,0);
  m.taper(a,2.4,b,.034,.034,1.4,iron,4);
  m.box(a,1.76,b,.81,.65,.82,0xb67c48,yaw);
  for(const v of [-.24,.24])m.box(...local(-3.85,1.74,v),.83,.71,.075,cedar,yaw);
}

export function portFurniture(m:Masonry,graph:CityRoadGraph,berth?:HarborBerthAnchor) {
  for(const b of graph.bridges){
    const c=Math.cos(b.angle),s=Math.sin(b.angle),scale=Math.max(.95,(b.span+2.2)/14);
    for(const d of [-1,1]){
      const p=(u:number,y:number,v:number):Point=>[b.x+u*c-v*d*s,y,b.z+u*s+v*d*c];
      // Raised coping follows the deck trim and leaves the center lane free.
      for(let j=0;j<20;j++){
        const span=11.9*scale/20, u=(j-9.5)*span;
        m.box(...p(u,1.764,2.84),span-.02,.088,.47,j%3?0xddbe94:limestone,-b.angle);
        m.box(...p(u,1.41,3.06),span*.72,.19,.04,0xa37e54,-b.angle);
      }
      for(const dir of [-1,1]){
        const u=scale*dir*2.25;
        m.box(...p(u,-.89,0),scale*1.1,.94,5.54,0x54503b,-b.angle);
        for(let k=0;k<8;k++){
          m.box(...p(u+(k-3.5)*scale*.138,-.74,2.78),scale*.14,.42+parcelSeed(k,u)*.43,.2,
            k%3?0x4c572a:0x677045,-b.angle);
        }
      }
    }
  }
  if(!berth)return;
  for(const offset of [3.4,-4.4])for(const d of [-1,1]){
    const x=berth.pierX+berth.side*.27,z=berth.z+offset+d*1.98;
    m.taper(x,.14,z,.185,.108,.48,iron,7);
    m.taper(x,.58,z,.193,.18,.08,brass,7);
  }
}

export function roofLife(m:Masonry,blocks:readonly BuildingRoadFootprint[]) {
  // Fable §6.1: Never stamp generic cupolas/pergolas onto pitched (`flat: false`) roofs!
  // Only populate subtle terracotta planters + cedar trellis on explicitly declared flat rooftop terraces.
  let placed = 0;
  for (const b of blocks) {
    if (placed >= 48) break;
    const site = b.roofSite;
    if (!site || !site.flat) continue;
    const seed = parcelSeed(b.x, b.z);
    if (seed < 0.72) continue;
    placed++;
    const y = site.y;
    m.box(site.x, y, site.z, 0.72, 0.36, 0.72, clay, b.yaw);
    const leafStart = m.positions.length;
    m.taper(site.x, y + 0.36, site.z, 0.44, 0.20, 0.54, 0x5c7f3b, 6);
    m.flutter(leafStart, 0.35);
  }
}

// Analytic ballistic arcs and surface spray. One draw for both water
// gardens. Each particle has a fixed origin and time along its trajectory.
export function createFountains(clock:{value:number}){
  const water=new Points(new BufferGeometry(),new ShaderMaterial({
    transparent:true,depthWrite:false,blending:AdditiveBlending,
    uniforms:{uTime:clock},
    vertexShader:`
      attribute vec3 jet;
      uniform float uTime;
      varying float glint;
      void main(){
        float t=fract(jet.y+uTime*jet.z);
        vec2 dir=vec2(cos(jet.x),sin(jet.x));
        vec3 p=position;
        bool crown=jet.z>1.3;
        float r=crown ? .71*t:.75+.86*t;
        p.xz+=dir*r;
        p.y+=crown?2.54+4.4*t-4.77*t*t:2.16+1.95*t-3.57*t*t;
        vec4 mv=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp(113./-mv.z,1.,4.);
        glint=.28+.38*pow(max(0.,sin(jet.y*37.+t*9.)),4.);
      }`,
    fragmentShader:`varying float glint;
      void main(){
        float f=1.-smoothstep(.15,.5,length(gl_PointCoord-.5));
        gl_FragColor=vec4(.54,.89,1.,glint*f);
      }`
  }));
  water.frustumCulled=false;
  water.visible=false;
  function place(basins:readonly (readonly number[])[]){
    const origins:number[]=[],jet:number[]=[];
    for(const b of basins)for(let k=-1;k<=1;k++)for(let j=0;j<9;j++){
      for(let i=0;i<24;i++){
        origins.push(b[0]!,0,b[1]!+k*(b[2]!+1.02)*.31);
        jet.push(j*2.4,i/24+j*.37,j<4?1.05:1.55);
      }
    }
    water.geometry.dispose();
    water.geometry=new BufferGeometry();
    water.geometry.setAttribute("position",new Float32BufferAttribute(origins,3));
    water.geometry.setAttribute("jet",new Float32BufferAttribute(jet,3));
    water.visible=origins.length>0;
  }
  return {water,place,dispose(){water.geometry.dispose();water.material.dispose();}};
}
