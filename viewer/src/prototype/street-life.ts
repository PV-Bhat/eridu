import { getActiveWorldPlan } from "./world-plan";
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
  const p=getActiveWorldPlan();
  const width=riverHalfWidth(z);
  const basin=p.kind==="coastal" && Math.abs(z-p.canalRange[0])<2*width+1;
  let x=riverCenterX(z)+side*((basin?2:1)*width+1.34+dir*.36);
  for(const bridge of bridges){
    const c=Math.cos(bridge.angle),s=Math.sin(bridge.angle);
    const reach=7*Math.max(.95,(bridge.span+2.2)/14)+1.55;
    const toe=bridge.z+side*reach*s;
    const distance=Math.abs(z-toe);
    if(distance>=12.8 || Math.abs(c)<.1)continue;
    const edge=bridge.x+(side*reach-(z-bridge.z)*s)/c;
    const shift=Math.max(0,side*(edge-x)+.45*dir);
    const u=Math.min(1,(12.8-distance)/7.0);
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
        // Preserve the skin, cargo and leather pigment under an authentic Mesopotamian/Mediterranean dyed tunic.
        float lot=fract(instanceColor.b*23.37);
        vec3 dye=lot<.13?vec3(.14,.30,.56):lot<.25?vec3(.54,.19,.28):
                 lot<.39?vec3(.78,.26,.14):lot<.52?vec3(.92,.58,.18):
                 lot<.65?vec3(.18,.50,.54):lot<.77?vec3(.40,.54,.28):
                 lot<.88?vec3(.68,.31,.22):vec3(1.,.96,.88);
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
  }),800);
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
    if(castShade && shade.count<800){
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
    // Closed continuous promenade stadium loops along the river embankments:
    // walkers turn smoothly at both ends and well clear of the Harbor berth —
    // ZERO teleporting, ZERO random appearing/disappearing, ZERO castle-side stall clipping,
    // and ZERO bridge-parapet clipping! (Real road walkers & horse couriers cross bridges in motion.ts.)
    const emitBankLoop = (
      side: -1 | 1,
      zMin: number,
      zMax: number,
      count: number,
      seedSalt: number,
      includeRider: boolean,
    ) => {
      const straight = zMax - zMin;
      if (straight < 10 || count <= 0) return;
      const turnHalf = 0.44;
      const turnArc = Math.PI * turnHalf;
      const perim = 2 * straight + 2 * turnArc;
      const bridges = graph!.bridges;
      for (let i = 0; i < count; i++) {
        const riding = includeRider && i === 0;
        const role = riding ? 4 : i % 5 === 0 ? 1 : i % 5 === 1 ? 3 : i % 5 === 2 ? 2 : i % 5 === 3 ? 0 : 0;
        const rolePace = role === 4 ? 1.48 : role === 2 ? 1.04 : role === 3 ? 0.86 : role === 1 ? 0.92 : 1.0;
        const speed = riding ? rolePace : rolePace * (0.94 + parcelSeed(i, seedSalt + 7) * 0.22);
        const travel = (i + parcelSeed(i, seedSalt) * 0.45) * (perim / count) + t * speed;
        const s = ((travel % perim) + perim) % perim;
        let z: number;
        let laneOff: number;
        let dirSign: number;
        let yawOverride: number | null = null;
        if (s < straight) {
          // Northbound straight leg on outer lane
          z = zMin + s;
          laneOff = 1;
          dirSign = 1;
        } else if (s < straight + turnArc) {
          // Smooth semicircular turnaround at zMax
          const a = ((s - straight) / turnArc) * Math.PI;
          z = zMax + Math.sin(a) * turnHalf;
          laneOff = Math.cos(a);
          dirSign = 0;
          const dz = Math.cos(a);
          const dx = -Math.sin(a) * side * 0.42;
          yawOverride = Math.atan2(dx, dz);
        } else if (s < 2 * straight + turnArc) {
          // Southbound straight leg on inner lane
          z = zMax - (s - straight - turnArc);
          laneOff = -1;
          dirSign = -1;
        } else {
          // Smooth semicircular turnaround at zMin
          const a = ((s - 2 * straight - turnArc) / turnArc) * Math.PI;
          z = zMin - Math.sin(a) * turnHalf;
          laneOff = -Math.cos(a);
          dirSign = 0;
          const dz = -Math.cos(a);
          const dx = Math.sin(a) * side * 0.42;
          yawOverride = Math.atan2(dx, dz);
        }
        const x = quayLaneX(z, side, laneOff, bridges);
        let yaw: number;
        if (yawOverride !== null) {
          yaw = yawOverride;
        } else {
          const heading = quayLaneX(z + 0.35, side, laneOff, bridges) - quayLaneX(z - 0.35, side, laneOff, bridges);
          yaw = Math.atan2(heading, 0.7) + (dirSign < 0 ? Math.PI : 0);
        }
        person(x, 0.19, z, yaw, role, travel, role === 3 ? 0.92 : 1.0);
      }
    };

    const stageBase = [4, 8, 13, 18][Math.max(0, Math.min(3, Math.floor(stage)))] ?? 12;
    const baseCount = stageBase + Math.min(4, Math.floor(Math.max(0, loads) / 3));
    // West Bank: one uninterrupted continuous closed promenade circuit
    const world=getActiveWorldPlan(), coast=world.kind==="coastal";
    const low=coast ? world.canalRange[0]+2*world.canalHalfWidth(0)+2 : -46;
    const high=coast ? world.seafrontZ-2 : 46;
    emitBankLoop(-1, low, high, baseCount, 11, stage >= 2);
    // East Bank: two clean closed promenade circuits flanking the Harbor plaza (never crossing/vanishing inside berth!)
    const harborClear = 8.6;
    const northMax = Math.min(high-2, berth.z - harborClear);
    const southMin = Math.max(low+2, berth.z + harborClear);
    const northSpan = Math.max(0, northMax - low);
    const southSpan = Math.max(0, high - southMin);
    const totalEast = Math.max(1, northSpan + southSpan);
    const northCount = northSpan >= 12 ? Math.max(2, Math.round(baseCount * (northSpan / totalEast))) : 0;
    const southCount = southSpan >= 12 ? Math.max(2, baseCount - northCount) : 0;
    emitBankLoop(1, low, northMax, northCount, 29, stage >= 2 && northCount >= southCount);
    emitBankLoop(1, southMin, high, southCount, 47, stage >= 2 && southCount > northCount);
    // Dockside trade-loading crew pacing short loops flanking the Harbor berth (stage >= 1 & active trade)
    if (stage >= 1 && loads > 0) {
      const dockCrew = stage >= 3 ? 4 : 2;
      const bridges = graph!.bridges;
      for (let i = 0; i < dockCrew; i++) {
        const flank = i % 2 === 0 ? -1 : 1;
        const zCenter = berth.z + flank * (6.2 + Math.floor(i / 2) * 1.4);
        const phase = t * (0.38 + i * 0.05) + i * 1.7;
        const swayZ = Math.sin(phase) * 1.35;
        const z = Math.max(low,Math.min(high,zCenter + swayZ));
        const x = quayLaneX(z, 1, flank > 0 ? -0.55 : 0.55, bridges);
        const movingNorth = Math.cos(phase) >= 0;
        const walkSpeed = Math.min(1, Math.abs(Math.cos(phase)) * 1.6);
        const yaw = movingNorth ? 0 : Math.PI;
        const role = i % 2 === 0 ? 3 : 2;
        person(x, 0.19, z, yaw, role, t * 0.72 + i * 2.1, walkSpeed);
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
