import type {RiverBridge} from "./grid";

// Distances in world units. The outer edge of the tender wheels is 1.58,
// the kerb starts at 2.35 and clear space ends at the plinth at 3.27.
export const BRIDGE_WIDTH_SCALE=1.37;
export const FOOTWAY=2.815;
export const KERB=.112;

export function footwayLift(k:number){
  return KERB*Math.max(0,Math.min(1,(7-Math.abs(k))/1.05));
}

// Constrain the smoothed path, not just its waypoints. Ease onto the
// pavement on approach and release at the far end of each ramp.
export function followFootway(w:{worldX:number;worldZ:number},bridges:readonly RiverBridge[]){
  for(const b of bridges){
    const dx=w.worldX-b.x,dz=w.worldZ-b.z;
    const c=Math.cos(b.angle),s=Math.sin(b.angle);
    const scale=Math.max(.95,(b.span+2.2)/14);
    const k=Math.abs(dx*c+dz*s)/scale;
    const side=dz*c-dx*s;
    if(k>7.5 || Math.abs(side)>3.52)continue;
    const t=Math.min(1,(7.5-k)*2);
    const offset=((side<0?-FOOTWAY:FOOTWAY)-side)*t*t*(3-2*t);
    w.worldX-=s*offset;
    w.worldZ+=c*offset;
    return footwayLift(k);
  }
  return 0;
}
