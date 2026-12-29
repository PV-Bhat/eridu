import { BufferAttribute, BufferGeometry, CylinderGeometry, Matrix4, RingGeometry } from "three";
import { MeshComposer } from "./builder";

// Silhouette of the L9 engine from above. Its carriage, load, headlamps,
// steam vents and three independent axles still use the original streams.
export function makeRailMetal(){
  const m=new MeshComposer();
  m.box(1.26,.18,2.94,0x393636,0,.44,.02);
  m.box(1.2,.35,.28,0xb58142,0,.14,1.54);
  m.cyl(.42,.42,.86,8,0x9d5436,0,1.06,.61,Math.PI/2);
  for(const z of [.78,1.26]){
    m.cyl(.105,.11,1.17,5,0x393636,0,1.44,z);
    m.cyl(.157,.165,.14,6,0xe4ac4f,0,2.51,z);
    m.cyl(.455,.455,.08,8,0xe4ac4f,0,1.06,z,Math.PI/2);
  }
  for(const x of [-.56,.56])m.box(.092,.058,1.37,0xbb884a,x,1.09,-.774);
  return m.build();
}

// Match the courier's separate dyed saddlecloth and streaming pennant.
export function makeDistantCourier(){
  const m=new MeshComposer(),bay=0x8c4a2d;
  for(const x of [-.14,.14])for(const z of [-.42,.49])
    m.box(.103,.65,.14,bay,x,0,z);
  m.box(.4,.39,1.15,bay,0,.54,.04);
  m.box(.26,.55,.31,bay,0,.74,.53);
  m.box(.22,.23,.39,0x6e3a23,0,1.12,.7);
  m.box(.11,.7,.15,0x3c291f,0,.19,-.56);
  m.box(.33,.46,.24,0xffe6bc,0,.98,0);
  m.box(.23,.27,.25,0xbb744d,0,1.44,.02);
  m.cyl(.16,.18,.12,6,0xf5e2c6,0,1.68,.02);
  m.box(.22,.18,.19,0xe89c32,.22,1.2,.22);
  const g = m.build();
  const count = g.getAttribute("position").count;
  g.setAttribute("limb", new BufferAttribute(new Float32Array(count), 1));
  g.setAttribute("limbPivot", new BufferAttribute(new Float32Array(count * 2), 2));
  return g;
}

export function freightFor(good:string) {
  switch(good.toLowerCase()) {
    case "timber": case "wood": case "logs": return "timber";
    case "bricks": case "brick": case "stone": return "bricks";
    case "wine": case "grapes": return "wine";
    case "grain": case "wheat": return "grain";
    case "cloth": case "linen": return "cloth";
    case "bread": case "food": return "bread";
    case "gold": case "coins": case "coin": case "money": return "coin";
    case "flax": return "flax";
    case "clay": return "clay";
    case "furniture": return "furniture";
    default: return "crate";
  }
}
export type Freight = ReturnType<typeof freightFor>;
const brass=0xf5b047, rope=0xf5d398, oak=0x9a4824;

// Unit manifests are mounted into each vehicle's actual cargo envelope.
// The forward direction of a vehicle and its freight is positive Z.
export function makeFreight(kind:Freight) {
  const m=new MeshComposer();
  if(kind==="cloth" || kind==="timber"){
    const cloth=kind==="cloth";
    for(let i=0;i<5;i++){
      const x=i<3?(i-1)*.321:(i-3.5)*.321,y=i<3?.225:.62;
      const paint=cloth?[0x2a608b,0xbe4220,0xf5c679,0x236e74,0xffefd7][i]!:i%2?oak:0x71391e;
      m.cyl(.16,.16,.98,7,paint,x,y,-.49,Math.PI/2);
      for(const z of [-.5,.5])m.cyl(.118,.118,.015,7,cloth?0xefe1c9:0xe69743,x,y,z,Math.PI/2);
    }
    for(const z of [-.32,.32]){
      m.box(.97,.062,.047,rope,0,.756,z);
      for(const side of [-.46,.46])m.box(.048,.76,.048,rope,side,0,z);
    }
  } else if(kind==="bricks"){
    for(let j=0;j<4;j++)for(let i=0;i<6;i++){
      const x=(i%3-1)*.332,z=(Math.floor(i/3)-.5)*.5;
      m.box(.31,.201,.48,(i+j)%3?0xce5427:0xf78240,j%2?z:x,j*.221,j%2?x:z,j%2?Math.PI/2:0);
    }
  } else if(kind==="grain" || kind==="wine"){
    const wine=kind==="wine";
    for(const x of [-.23,.23])for(const z of [-.23,.23]){
      const color=wine?0x9c3224:0xf6cc81;
      m.cyl(.223,.144,.49,7,color,x,0,z);
      m.cyl(.078,.223,.205,7,color,x,.49,z);
      m.cyl(wine?.095:.138,.064,.175,6,color,x,.695,z);
      m.cyl(.11,.11,.056,6,wine?brass:oak,x,wine?.85:.70,z);
      if(wine)for(const d of [-1,1])m.box(.04,.211,.078,0xea8646,x+d*.144,.56,z,0,0,d*.42);
    }
    for(const x of [-.46,.46])m.box(.054,.048,.96,rope,x,.466,0);
    for(const z of [-.46,.46])m.box(.96,.048,.054,rope,0,.466,z);
  } else if(kind==="furniture"){
    // Slatted joinery case with packed flat panels and brass corners.
    m.box(.93,.67,.91,0x743c26,0,0,0);
    for(const x of [-.34,-.11,.11,.34])m.box(.208,.055,.91,0xca8741,x,.67,0);
    for(const d of [-1,1]){
      for(let j=0;j<3;j++){
        m.box(.04,.16,.9,0xc28352,.469*d,.065+.2*j,0);
        m.box(.93,.16,.04,0xa76539,0,.065+.2*j,.46*d);
      }
      m.box(1,.05,.058,rope,0,.726,.27*d);
      for(const s of [-1,1])m.box(.068,.721,.09,brass,.456*s,.004,.37*d);
    }
  } else if(kind==="flax"){
    for(const x of [-.32,0,.32]) {
      m.cyl(.14,.164,.96,6,0xe7bd65,x,.21,-.48,Math.PI/2);
      m.cyl(.154,.136,.96,6,0xd7ac41,x,.52,-.48,Math.PI/2);
    }
    for(const z of [-.24,.24])m.box(.98,.062,.047,oak,0,.664,z);
  } else if(kind==="clay"){
    m.box(.96,.27,.94,0x714029);
    for(const x of [-.21,.21])for(const z of [-.21,.21])
      m.cyl(.14,.24,.25,6,0xca7352,x,.268,z);
  } else if(kind==="bread"){
    m.box(.98,.34,.98,oak);
    for(let j=-1;j<2;j++)for(let i=-1;i<2;i++)m.cyl(.123,.153,.28,7,0xf4ae46,i*.308,.34,j*.31);
  } else {
    m.box(.94,.64,.85,0x744120);
    m.box(.976,.14,.89,kind==="coin"?brass:0xbd884c,0,.64);
    for(const x of [-.33,.33])m.box(.07,.82,.92,kind==="coin"?0xfcc149:0x422f28,x,0,0);
    if(kind==="coin")for(let i=-1;i<=1;i++)m.cyl(.116,.116,.17,8,0xffcd38,0,.78,i*.27);
  }
  return m.build();
}

export function cargoMount(g:BufferGeometry) {
  if(!g.boundingBox)g.computeBoundingBox();
  const {min:a,max:b}=g.boundingBox!;
  return new Matrix4().makeScale(b.x-a.x,(b.y-a.y)*1.13,b.z-a.z)
    .setPosition((a.x+b.x)/2,a.y,(a.z+b.z)/2);
}

// The tire is open between the hub and felloe. All surfaces share the
// axle rotation including the spokes, brass boss and the oak cheeks.
export function makeWheel(distant=false){
  const m=new MeshComposer();
  if(distant){
    const tire=new CylinderGeometry(1,1,1,8,1,true);
    m.addGeometry(tire,0x362b26,{rz:Math.PI/2});
    const rim=new RingGeometry(.58,1,8);
    for(const sign of [-1,1])m.addGeometry(rim,0xd9903e,{x:sign*.5,ry:sign*Math.PI/2});
    tire.dispose();rim.dispose();
    for(const a of [0,Math.PI/2])m.box(.57,1.77,.16,0xf4c26a,0,-.885*Math.cos(a),-.885*Math.sin(a),0,a);
    return m.build();
  }
  const tire=new CylinderGeometry(1,1,1,14,1,true);
  m.addGeometry(tire,0x362b26,{rz:Math.PI/2});
  const rim=new RingGeometry(.816,1,14);
  for(const sign of [-1,1])m.addGeometry(rim,0xd9903e,{x:sign*.5,ry:sign*Math.PI/2});
  tire.dispose();rim.dispose();
  for(let i=0;i<4;i++){
    const a=i*Math.PI/4;
    m.box(.57,1.77,.093,i%2?0xe1a04d:0xf4c26a,0,-.885*Math.cos(a),-.885*Math.sin(a),0,a);
  }
  m.cyl(.229,.229,1.36,8,0xffcd69,-.68,0,0,0,0,-Math.PI/2);
  return m.build();
}
