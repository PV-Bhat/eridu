import {DataTexture,LinearFilter,RedFormat} from "three";

// Distant orchards lie beyond the sun map. Project their shade directly
// onto the triangulated terrain so contact survives a grazing view of a
// slope. One channel, no projected quads, no per-frame texture writes.
export function woodlandShade(){
  const size=512;
  const bytes=new Uint8Array(size*size);
  const texture=new DataTexture(bytes,size,size,RedFormat);
  texture.magFilter=texture.minFilter=LinearFilter;
  texture.needsUpdate=true;
  const span={value:1};
  let previous:object|undefined;
  function paint(site:object,radius:number,visit:(plant:(x:number,z:number,r:number)=>void)=>void){
    if(previous===site)return;
    previous=site;
    bytes.fill(0);
    span.value=2*(radius+200);
    const scale=size/span.value;
    visit((x,z,r)=>{
      const u=x*scale+size/2-.5, v=z*scale+size/2-.5, width=r*scale;
      const inverse=1/(width*width);
      for(let j=Math.max(1,Math.floor(v-width));j<=Math.min(size-2,v+width);j++){
        const dy=(j-v)*(j-v);
        for(let i=Math.max(1,Math.floor(u-width));i<=Math.min(size-2,u+width);i++){
          const falloff=1-((i-u)*(i-u)+dy)*inverse;
          if(falloff<=0)continue;
          const k=i+j*size;
          bytes[k]=Math.min(255,bytes[k]!+196*falloff*falloff);
        }
      }
    });
    texture.needsUpdate=true;
  }
  return {texture,span,paint};
}
