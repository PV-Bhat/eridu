import { FOOTWAY, footwayLift } from "./bridge-section";
import {
  Color, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Matrix4, MeshLambertMaterial, Vector3, PlaneGeometry, ShaderMaterial,
} from "three";
import { Masonry, parcelSeed } from "./masonry";
import { riverCenterX, riverHalfWidth, type CityRoadGraph } from "./grid";
import type { HarborBerthAnchor } from "./architecture";

import { distantModel } from "./city-visibility";

// A quay lane must pass the foot of the ramp before crossing the road.
// The bridge itself is elevated above this path, including its parapets.
export function quayLaneX(z:number,side:number,dir:number,bridges:CityRoadGraph["bridges"]){
  let x=riverCenterX(z)+side*(riverHalfWidth(z)+1.34+dir*.36);
  for(const bridge of bridges){
    const c=Math.cos(bridge.angle),s=Math.sin(bridge.angle);
    const reach=7*Math.max(.95,(bridge.span+2.2)/14)+1.2;
    const toe=bridge.z+side*reach*s;
    const distance=Math.abs(z-toe);
    if(distance>=12 || Math.abs(c)<.1)continue;
    const edge=bridge.x+(side*reach-(z-bridge.z)*s)/c;
    const shift=Math.max(0,side*(edge-x)+.42*dir);
    const u=Math.min(1,(12-distance)/6.7);
    x+=side*shift*u*u*(3-2*u);
  }
  return x;
}

type Role = "citizen" | "potter" | "steward" | "carrier" | "rider";

// The sign identifies the side of the body. The joint number selects
// the chain in the vertex program. Feet and hands inherit both rotations.
class Rig extends Masonry {
  private readonly joints: number[]=[];
  bind(joint=0) {
    while(this.joints.length<this.positions.length/3) this.joints.push(joint);
  }
  geometry(){
    this.bind();
    const g=super.geometry();
    g.setAttribute("limb",new Float32BufferAttribute(this.joints,1));
    return g;
  }
}

// Match the pivots, colors and role silhouettes of the near rig. At
// valley scale a face is well under one pixel but a swinging leg is not.
function pilgrim(role:Role) {
  const m=new Rig();
  const riding=role==="rider", loading=role==="carrier", official=role==="steward";
  const cloth=official?0x405985:riding?0xa64c33:0xffe6b7;
  const rise=riding ? .71:0;
  if(riding){
    for(const dir of [-1,1]) for(const end of [-1,1]){
      const x=dir*.15,z=end*.49;
      m.box(x,.45,z,.17,.58,.17,0x8e4829);m.bind(dir*(end>0?5:7));
      m.box(x,0,z,.13,.45,.17,0x552e24);m.bind(dir*(end>0?6:8));
    }
    m.box(0,.84,0,.49,.5,1.15,0x8e4829);
    m.box(0,1.05,.5,.34,.68,.36,0x8e4829);
    m.box(0,1.46,.78,.26,.29,.47,0x8e4829);
    m.bind(9);
  }
  for(const d of [-1,1]){
    const x=d*(riding ? .285:.109);
    m.box(x,.35+rise,0,.16,.4,.16,0x593b35); m.bind(riding?9:d);
    m.box(x,rise,.025,.13,.36,.17,0x804d35); m.bind(riding?9:2*d);
    m.box(d*.234,.91+rise,0,.15,.33,.15,cloth); m.bind(loading||riding?9:3*d);
    m.box(d*.234,(loading||riding ? .91:.657)+rise,.065,.13,.27,.15,0xbc764b);m.bind(loading||riding?9:4*d);
  }
  m.taper(0,(official ? .25:.52)+rise,0,.269,.213,official?1.04:.77,cloth,5);
  m.box(0,1.29+rise,.014,.243,.29,.26,0xbc764b);
  m.taper(0,1.55+rise,0,role==="potter"||loading ? .253:.166,.14,.133,official?0xe5ae51:0xffefcf,5);
  if(role==="potter") m.taper(0,.75,-.284,.205,.135,.55,0xb35434,5);
  if(loading)m.box(0,.822,.333,.455,.376,.34,0xbc804b);
  return m.geometry();
}

function inhabitant(role:Role) {
  const m=new Rig();
  const riding=role==="rider", loading=role==="carrier", official=role==="steward";
  const cloth=official?0x405985:riding?0xa64c33:0xffe6b7;
  const skin=0xbc764b, leather=0x5d3525, linen=0xffefcf, brass=0xe5ae51;
  const rise=riding ? .71:0;
  if(riding){
    // A bay with a dark mane, white fetlocks and a lapis saddle blanket.
    const bay=0x8e4829;
    for(const dir of [-1,1]) for(const end of [-1,1]) {
      const x=dir*.15,z=end*.49;
      m.taper(x,.45,z,.063,.12,.58,bay,5);
      m.bind(dir*(end>0?5:7));
      m.taper(x,.1,z,.05,.067,.37,0x552e24,5);
      m.taper(x,.08,z,.066,.059,.14,linen,5);
      m.box(x,0,z+.02,.14,.12,.19,0x312522);
      m.bind(dir*(end>0?6:8));
    }
    m.box(0,.86,0,.49,.45,1.11,bay);
    m.taper(0,.79,.43,.132,.259,.26,bay,7);
    m.taper(0,1.05,.43,.259,.185,.3,bay,7);
    m.taper(0,.89,-.48,.21,.23,.47,bay,6);
    m.taper(0,.24,-.69,.06,.105,1.08,0x301f1f,5);
    m.box(0,1.02,0,.555,.33,.68,0x274867);
    m.box(0,1.35,0,.51,.11,.5,leather);
    m.bind(9);
    m.taper(0,1.03,.51,.205,.135,.68,bay,6);
    m.box(0,1.24,.39,.18,.48,.12,0x352025);
    m.box(0,1.5,.72,.26,.285,.48,bay);
    m.box(0,1.44,.95,.21,.22,.21,0x57372c);
    m.box(0,1.46,.864,.275,.232,.054,leather);
    m.box(0,1.655,.911,.233,.025,.048,brass);
    for(const d of [-1,1]){
      m.taper(d*.105,1.76,.59,.071,.016,.184,bay,4);
      m.box(d*.131,1.665,.76,.018,.048,.045,0x261d17);
      m.box(d*.136,1.527,.851,.034,.074,.074,brass);
      m.panel([d*.125,1.515,.847],[d*.125,1.545,.845],[d*.23,1.704,.21],[d*.23,1.679,.21],leather);
    }
    m.bind(10);
  }
  for(const d of [-1,1]) {
    const x=d*(riding ? .285:.109);
    m.taper(x,.35+rise,0,.066,.107,.4,0x593b35,5);
    m.bind(riding?9:d);
    m.taper(x,.07+rise,0,.057,.084,.3,skin,5);
    m.box(x,rise,.048,.15,.106,.253,leather);
    m.bind(riding?9:2*d);
    const sx=d*.234;
    m.taper(sx,.91+rise,0,.064,.082,.32,skin,5);
    m.taper(sx,1.08+rise,0,.081,.09,.16,cloth,5);
    m.bind(loading || riding?9:3*d);
    if(loading || riding) m.box(sx,.91+rise,.129,.126,.118,.3,skin);
    else m.taper(sx,.657,.05,.06,.07,.27,skin,5);
    m.bind(loading || riding?9:4*d);
  }
  m.taper(0,(official ? .25:.52)+rise,0,.26,.16,official ? .63:.36,cloth,7);
  m.taper(0,.874+rise,0,.167,.223,.412,cloth,7);
  m.taper(0,.86+rise,0,.197,.193,.075,leather,7);
  m.box(0,.86+rise,.189,.09,.07,.025,brass);
  m.taper(0,1.266+rise,0,.086,.094,.129,skin,5);
  m.taper(0,1.35+rise,.014,.112,.156,.246,skin,7);
  m.taper(0,1.55+rise,0,.164,.112,.12,0x44291d,7);
  m.box(0,1.447+rise,.141,.04,.05,.047,skin);
  for(const d of [-1,1]) m.box(d*.061,1.491+rise,.14,.031,.023,.022,0x352420);
  m.taper(0,1.561+rise,0,role==="potter"||loading ? .253:.166,.174,.064,official?brass:linen,8);
  if(!official && !riding) {
    m.taper(0,1.616,0,.157,.128,.09,cloth,7);
    m.taper(0,.553,0,.263,.253,.034,role==="potter"?0x8d3e2d:0x234259,7);
  }
  if(official) {
    m.taper(0,1.622,0,.16,.107,.117,0x263954,7);
    m.taper(0,1.18,0,.245,.14,.144,brass,7);
    m.panel([-.24,1.27,-.11],[.24,1.27,-.11],[.29,.29,-.275],[-.29,.29,-.275],0x773535);
  }
  if(role==="potter"){
    m.taper(0,.72,-.284,.073,.22,.36,0xb35434,7);
    m.taper(0,1.08,-.284,.22,.072,.16,0xd18c52,7);
    m.taper(0,1.24,-.284,.072,.107,.15,0x9d462d,7);
    for(const d of [-1,1])m.box(.158*d,1.124,-.284,.051,.172,.074,0xc17a42);
  }
  if(loading){
    m.box(0,.822,.333,.455,.376,.34,0xbc804b);
    for(const y of [.851,1.11])m.box(0,y,.333,.48,.05,.364,leather);
  }
  return m.geometry();
}

const gait = `
  attribute float limb;
  vec2 pivot(vec2 p,float a,float y) {
    float c=cos(a), s=sin(a);
    return mat2(c,s,-s,c)*(p-vec2(y,0.))+vec2(y,0.);
  }
  vec3 pose(vec3 p) {
    // Per-instance distance keeps the footfall rate locked to travel.
    float phase=instanceColor.r;
    float speed=instanceColor.g;
    float joint=abs(limb), side=sign(limb);
    float wave=sin(phase)*side, swing=cos(phase)*side;
    float bounce=(1.+cos(phase*2.))*.019*speed;
    if(joint==1. || joint==2.) {
      if(joint==2.)p.yz=pivot(p.yz,.76*max(.0,swing)*speed,.354);
      p.yz=pivot(p.yz,-.435*wave*speed,.732);
    } else if(joint==3. || joint==4.) {
      if(joint==4.)p.yz=pivot(p.yz,-.31-.16*swing*speed,.926);
      p.yz=pivot(p.yz,.392*wave*speed,1.225);
    } else if(joint>=5. && joint<=8.) {
      // Diagonal pairs trot together. The hock folds in the swing phase.
      float end=joint>6.?-1.:1.;
      if(joint==6.||joint==8.)p.yz=pivot(p.yz,.67*max(0.,end*swing)*speed,.45);
      p.yz=pivot(p.yz,-.42*wave*end*speed,1.02);
    } else if(joint==10.) {
      p.yz=pivot(p.yz,.088*sin(phase*2.)*speed,1.2);
    }
    p.y+=bounce;
    p.x+=sin(phase)*.025*speed*smoothstep(.55,1.55,p.y);
    return p;
  }
`;

export function createPorters() {
  const group=new Group();
  const linen=new MeshLambertMaterial({vertexColors:true,side:DoubleSide});
  linen.onBeforeCompile=shader=>{
    shader.vertexShader=gait+shader.vertexShader
      .replace("#include <begin_vertex>","vec3 transformed=pose(position);")
      .replace("#include <color_vertex>",`
        // Preserve the skin, cargo and leather pigment under a dyed tunic.
        float lot=fract(instanceColor.b*23.37);
        vec3 dye=lot<.23?vec3(.18,.48,.56):lot<.45?vec3(.76,.25,.13):
                 lot<.65?vec3(.9,.53,.18):lot<.8?vec3(.4,.55,.3):vec3(1.,.98,.93);
        vColor=vec4(color.rgb*mix(vec3(1.),dye,step(.92,color.r)*step(.69,color.g)),1.);
      `);
  };
  const make=(role:Role)=>{
    const mesh=new InstancedMesh(inhabitant(role),linen,160);
    distantModel(mesh,pilgrim(role));
    // Three chooses the shader defines before drawing the first
    // instance. A rural replay can start with an empty rider pool.
    mesh.setColorAt(0,new Color(0,0,0));
    mesh.count=0;
    mesh.name='Promenade crew · '+role;
    mesh.frustumCulled=false;
    // Grounding is drawn at the feet. A cached noon shadow must never
    // leave a walking person's silhouette behind on the quay.
    mesh.receiveShadow=true;
    group.add(mesh);
    return mesh;
  };
  const walkers=[make("citizen"),make("potter"),make("steward"),make("carrier"),make("rider")];
  const shade=new InstancedMesh(new PlaneGeometry(1,1).rotateX(-Math.PI/2),new ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,
    vertexShader:`varying vec2 v;
      void main(){v=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 v;
      void main(){gl_FragColor=vec4(.043,.029,.053,.69*exp(-13.*dot(v,v)));}`,
  }),480);
  shade.frustumCulled=false;
  shade.count=0;
  group.add(shade);
  const matrix=new Matrix4(),col=new Color(),tempScale=new Vector3();
  let graph:CityRoadGraph|undefined;
  let stage=0,loads=0;
  let berth:HarborBerthAnchor;
  // A fixed pool avoids allocating a new matrix or route per pedestrian.
  let serial=0;
  function person(x:number,y:number,z:number,yaw:number,role:number,distance:number,speed=1,identity=serial++,castShade=true) {
    const mesh=walkers[role]!,id=identity;
    if(mesh.count>=160)return;
    const i=mesh.count++, seed=parcelSeed(id,51);
    const scale=.84+seed*.17;
    matrix.makeRotationY(yaw).scale(tempScale.setScalar(scale)).setPosition(x,y,z);
    mesh.setMatrixAt(i,matrix);
    if(castShade && shade.count<480){
      matrix.makeRotationY(yaw).scale(tempScale.set(role===4?1.65:1.29,1,role===4?2.85:1.55));
      matrix.setPosition(x-.055,y+.024,z-.047);
      shade.setMatrixAt(shade.count++,matrix);
    }
    mesh.setColorAt(i,col.setRGB(distance*(role===4?3.2:5.03)/scale+seed*6.28,speed,seed));
  }
  function begin() {
    serial=0;
    shade.count=0;
    for(const mesh of walkers) mesh.count=0;
  }
  function animate(t:number) {
    if(!graph)return;
    begin();
    for(let side=-1;side<=1;side+=2) {
      // The quay has a passing lane and a slower lane by the stalls.
      // Ease into a rest at each market pitch before carrying on.
      for(let dir=-1;dir<=1;dir+=2) {
        const count=4+stage*3+Math.min(4,loads);
        for(let i=0;i<count;i++){
          const dist=t*(dir>0?1.13:1.04)+parcelSeed(i,side)*.89;
          const slot=i*16/count+dist/6.45;
          const phase=Math.min(1,(slot%1)*1.24);
          const progress=dir>0?phase*phase*(3-2*phase):slot%1;
          const pace=dir>0?Math.min(1,phase*(1-phase)*5.5):1;
          const along=(Math.floor(slot)+progress)*6.45;
          const z=dir*((along+3.225)%103.2-51.6)+side*.65;
          const x=quayLaneX(z,side,dir,graph.bridges);
          const heading=quayLaneX(z+.35,side,dir,graph.bridges)-quayLaneX(z-.35,side,dir,graph.bridges);
          const yaw=Math.atan2(heading,.7)+(dir<0?Math.PI:0);
          const role=i%4===0?1:i%4===2?3:0;
          // Keep the index even while passing behind the harbor office.
          if(side>0 && Math.abs(z-berth.z)<6.2) {serial++;continue;}
          person(x,.19,z,yaw,role,along,pace);
        }
      }
      for(const b of graph.bridges){
        const scale=Math.max(.95,(b.span+2.2)/14);
        const count=2+stage*2;
        for(let i=0;i<count;i++){
          const riding=stage>=2 && i===(side>0?1:5);
          const travel=(i+parcelSeed(i,side)*.39)*14*scale/count+t*1.38;
          const k=side*((travel/scale)%14-7);
          const u=k*scale,v=side*FOOTWAY;
          const c=Math.cos(b.angle),s=Math.sin(b.angle);
          const y=Math.max(.11,1.242-1.2052*Math.max(0,Math.abs(k)-5.95)/1.05);
          person(b.x+u*c-v*s,y+footwayLift(k),b.z+u*s+v*c,side*Math.PI/2-b.angle,riding?4:i%3===0?3:i%3===1?1:0,travel);
        }
      }
      const f=graph.castleForum;
      const half=(f.maxX-f.minX)*.5-4.8;
      for(let dir=-1;dir<=1;dir+=2){
        const count=3+stage*3;
        for(let i=0;i<count;i++){
          const travel=(i+parcelSeed(i,dir)*.53)*2*half/count+t;
          const u=dir*(travel%(2*half)-half);
          person(f.cx+u,.13,f.cz+side*((f.maxZ-f.minZ)*.5-6.28+dir*.52),dir*Math.PI/2,i%3===0?2:0,travel);
        }
      }
    }
    finish();
  }
  function finish() {
    shade.instanceMatrix.needsUpdate=true;
    for(const mesh of walkers) {
      mesh.visible=mesh.count>0;
      if(!mesh.visible)continue;
      mesh.instanceMatrix.needsUpdate=true;
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    }
  }
  return {group,animate,begin,person,finish,
    sync(g:CityRoadGraph,s:number,l:number,b:HarborBerthAnchor){graph=g;stage=s;loads=l;berth=b;},
    dispose(){shade.dispose(); shade.geometry.dispose(); shade.material.dispose(); linen.dispose(); for(const mesh of walkers){mesh.geometry.dispose();mesh.dispose();}}
  };
}
