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
  // A fixed density per eligible roof prevents duplicate flues on the
  // same grouped model. Roof positions are derived from real mesh faces.
  // Pools arrive in archetype order. A cap on that order would spend
  // every pot on distant level-one cottages before the first workshop.
  const rank=(b:BuildingRoadFootprint)=>b.x*b.x+b.z*b.z-(/kiln|bakery|workshop/i.test(b.poolKey)?6000:0);
  const district=blocks.filter(b=>b.roofSite && !b.guild && !/^houseL1(?!\d)/.test(b.poolKey));
  district.sort((a,b)=>rank(a)-rank(b));
  let count=0;
  for(const b of district){
    if(count>=340)break;
    const seed=parcelSeed(b.x,b.z);
    const {x,y:surface,z,flat}=b.roofSite!, yaw=b.yaw;
    let y=surface;
    const industrial=/kiln|bakery|workshop/i.test(b.poolKey);
    if(!industrial && seed<.31)continue;
    count++;
    const terrace=flat || (seed>.742 && Math.min(b.halfW,b.halfD)>1.95);
    // On a pitched roof build a raised dormer platform into the roof
    // plane. None of the four pergola feet should hang over the tiles.
    if(terrace && !flat && !industrial && seed>=.59){
      m.box(x,y-.88,z,1.92,1.6,1.81,0xd1a173,yaw);
      m.box(x,y+.67,z,2.1,.135,2.03,limestone,yaw);
      y+=.805;
    }
    if(industrial || seed<.59) {
      const h=industrial?1.62:.91+seed*.5;
      m.box(x,y-.88,z,.63,h+.88,.57,0xa4593c,yaw);
      m.box(x,y+h-.17,z,.79,.19,.74,0xe3aa70,yaw);
      for(const d of [-1,1]){
        const u=x+d*.169*Math.cos(yaw),v=z-d*.169*Math.sin(yaw);
        m.taper(u,y+h,v,.137,.116,.34,clay,5);
        m.taper(u,y+h+.32,v,.099,.098,.032,iron,5);
      }
    } else if(!terrace) {
      // A shuttered roof dormer and projecting lintel.
      m.box(x,y-.79,z,1.25,1.39,.97,0xe1b581,yaw);
      m.box(x,y-.14,z,1.31,.53,1.01,0x38556a,yaw);
      m.box(x,y+.58,z,1.48,.17,1.15,seed>.8?clay:cedar,yaw);
    } else if(seed>.87){
      m.taper(x,y-.29,z,.76,.76,1.46,0x897358,8);
      m.taper(x,y+.81,z,.79,.79,.14,iron,8);
      m.taper(x,y+1.17,z,.81,.19,.56,0x48716b,8);
    } else {
      const c=Math.cos(yaw),s=Math.sin(yaw);
      const at=(u:number,v:number,h:number):Point=>[x+u*c+v*s,y+h,z+v*c-u*s];
      for(const u of [-.78,.78]) for(const v of [-.68,.68]){
        m.box(...at(u,v,-.035),.082,1.56,.083,cedar,yaw);
      }
      for(let k=-2;k<=2;k++)m.box(...at(k*.4,0,1.52),.246,.14,1.84,cedar,yaw);
      const start=m.positions.length;
      m.box(x,y+1.66,z,1.43,.066,1.68,seed>.807?0xbd703d:0x458483,yaw);
      m.flutter(start,.31);
      m.taper(...at(.52,.23,0),.22,.33,.41,clay,6);
      m.taper(...at(.52,.23,.4),.37,.09,.63,0x597241,6);
    }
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
