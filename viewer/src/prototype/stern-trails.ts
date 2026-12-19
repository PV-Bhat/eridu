import { coastalWaveEdge, getActiveWorldPlan } from "./world-plan";
import {
  BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, ShaderMaterial,
} from "three";
import { riverCenterX, riverHalfWidth } from "./grid";
import { sampleRiverWave } from "./materials";

const samples = 44, interval = .078, lifetime = (samples - 2) * interval;
type Knot = { x: number; z: number; yaw: number; at: number; speed: number };

// A separate water-space history for each hull. A moored vessel leaves
// its foam behind to disperse. Never join two ends of the river wrap.
export class SternTrail {
  knots: Knot[] = [];
  next = 0;
  count = 0;
  clear() { this.count = this.next = 0; }
  previous(n: number) { return this.knots[(this.next + samples - 1 - n) % samples]!; }
  add(x: number, z: number, yaw: number, speed: number, at: number) {
    const last = this.previous(0);
    if (this.count && Math.hypot(last.x-x,last.z-z)>6) this.clear();
    if (this.count && (at-last.at < interval || Math.hypot(last.x-x,last.z-z)<.065)) return;
    const k = this.knots[this.next] ??= {x,z,yaw,speed,at};
    k.x=x; k.z=z; k.yaw=yaw; k.speed=speed; k.at=at;
    this.count=Math.min(this.count+1,samples);
    this.next=(this.next+1)%samples;
  }
}

export function createWakeFleet(size: number, waterY: number) {
  const trails=Array.from({length:size},()=>new SternTrail());
  const capacity=size*(samples+3)*2;
  const xyz=new BufferAttribute(new Float32Array(capacity*3),3).setUsage(DynamicDrawUsage);
  const surface=new BufferAttribute(new Float32Array(capacity*3),3).setUsage(DynamicDrawUsage);
  const geo=new BufferGeometry();
  geo.setAttribute("position",xyz);
  geo.setAttribute("foam",surface);
  const indices:number[]=[];
  for(let i=0;i<capacity-2;i+=2) indices.push(i,i+1,i+2,i+1,i+3,i+2);
  geo.setIndex(indices);
  const material=new ShaderMaterial({
    transparent:true, depthWrite:false, side:DoubleSide, forceSinglePass:true,
    uniforms:{ time:{value:0} },
    vertexShader:`
      attribute vec3 foam;
      varying vec3 v;
      varying vec2 world;
      void main(){
        v=foam; world=position.xz;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 v;
      varying vec2 world;
      uniform float time;
      void main(){
        float n=sin(dot(world,vec2(4.,2.3))-time*2.)*.55
               +sin(dot(world,vec2(-7.,5.))+time*2.7)*.28
               +sin(dot(world,vec2(14.,11.))+time)*.17;
        float age=v.y, x=abs(v.x);
        float crest=x-.58-.12*n-.04*sin(34.*age-time);
        float strand=exp(-92.*crest*crest)+.42*exp(-190.*(crest+.21)*(crest+.21));
        float lace=.5+.5*sin(age*104.+9.*n+x*14.-time*2.);
        float foam=(strand*(.34+.44*lace)+(.16+.09*n)*exp(-6.*x*x))
                    *v.z*(1.-smoothstep(.07,1.,age))*(1.-smoothstep(.8,1.,x));
        gl_FragColor=vec4(mix(vec3(.22,.69,.74),vec3(.93,1.,.96),.55+.45*lace),foam);
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new Mesh(geo,material);
  mesh.name="River · stern currents";
  mesh.frustumCulled=false;
  mesh.renderOrder=2;
  // Turbulence follows the vessel's clock. Height must follow the
  // rendered water, even during fast playback and paused follow shots.
  let clock=0, head=0, waveTime=0;
  function strip(x:number,z:number,yaw:number,age:number,speed:number,scale:number){
    const w=scale*(.86+2.35*Math.sqrt(age)+.86*age)*(scale<.7 ? 1.28 : 1);
    const dx=Math.cos(yaw)*w,dz=-Math.sin(yaw)*w;
    for(let i=-1;i<=1;i+=2){
      const u=x+i*dx,v=z+i*dz;
      const p=getActiveWorldPlan(), coast=p.kind==="coastal" ? p : undefined;
      const edge=coast ? coastalWaveEdge(coast,u,v) : .82;
      const y=waterY+.058+sampleRiverWave(u,v,waveTime,edge,coast).y;
      xyz.setXYZ(head,u,y,v);
      const bank=coast ? edge : riverHalfWidth(v)-Math.abs(u-riverCenterX(v));
      surface.setXYZ(head++,i,age,Math.min(1,speed*(scale<.7 ? 1.45 : 1))*Math.min(1,Math.max(0,bank)));
    }
  }
  return {
    mesh,
    begin(dt:number,waterClock=clock+dt){waveTime=waterClock;clock+=dt; head=0; material.uniforms.time!.value=clock;},
    track(id:number,x:number,z:number,yaw:number,scale:number,speed:number) {
      const trail=trails[id]!;
      const u=x-2.23*scale*Math.sin(yaw), v=z-2.23*scale*Math.cos(yaw);
      // A paused first observation has no history. Let only fresh
      // movement paint a wake, never fabricate a straight trail.
      if(speed>.04)trail.add(u,v,yaw,speed,clock);
      if(!trail.count || clock-trail.previous(0).at>=lifetime) return;
      // Insert two coincident vertices at the join so the connecting
      // triangles have zero area, even on a crest.
      const start=head;
      if(start) head+=2;
      strip(u,v,yaw,0,speed,scale);
      if(start) for(const attr of [xyz,surface]){
        attr.copyAt(start,attr,start-1);
        attr.copyAt(start+1,attr,start+2);
      }
      for(let j=0;j<trail.count;j++){
        const k=trail.previous(j),age=(clock-k.at)/lifetime;
        if(age>1)break;
        strip(k.x,k.z,k.yaw,age,k.speed*Math.min(1,(trail.count-1-j)/11),scale);
      }
    },
    finish(){ geo.setDrawRange(0,Math.max(0,head/2-1)*6); mesh.visible=head>2; xyz.needsUpdate=surface.needsUpdate=true; },
    clear(id:number){trails[id]!.clear();},
    dispose(){geo.dispose();material.dispose();},
  };
}
