import { getActiveWorldPlan } from "./world-plan";
import type {RiverBridge} from "./grid";

// Distances in world units. The outer edge of the tender wheels is 1.58,
// the kerb starts at 2.35, clear footway ends at the pedestal inner edge (3.27),
// and the parapet wall + coping + pedestals span [3.27, 4.07].
export const BRIDGE_WIDTH_SCALE=1.37;
export const KERB_INNER_EDGE=2.35;
export const PEDESTAL_INNER_EDGE=3.27;
export const PARAPET_OUTER_EDGE=4.07;
export const FOOTWAY=(KERB_INNER_EDGE+PEDESTAL_INNER_EDGE)/2; // 2.810 dead-center clear footway
export const KERB=.112;
export const PARAPET_SPLIT=3.75;
export const PARAPET_OUTER_CLEAR=4.60;

export function bridgeFitsCanal(b:RiverBridge) {
  const plan=getActiveWorldPlan();
  if(plan.kind==="valley")return true;
  const [head,front]=plan.canalRange;
  return b.z>=head && b.z<=front-40 && Math.abs(b.x-plan.canalX)<plan.canalHalfWidth(b.z);
}

export function footwayLift(k:number){
  return KERB*Math.max(0,Math.min(1,(7-Math.abs(k))/1.05));
}

// Constrain the smoothed path, not just its waypoints. Ease onto the
// footway before the ramp toe (k <= 8.2) and keep walkers strictly out of
// the stone parapet / lantern pedestal band (|side| in [3.27, 4.07]).
export function followFootway(w:{worldX:number;worldZ:number},bridges:readonly RiverBridge[]){
  for(const b of bridges){
    if(!bridgeFitsCanal(b))continue;
    const dx=w.worldX-b.x,dz=w.worldZ-b.z;
    const c=Math.cos(b.angle),s=Math.sin(b.angle);
    const scale=Math.max(.95,(b.span+2.2)/14);
    const k=Math.abs(dx*c+dz*s)/scale;
    const side=dz*c-dx*s;
    const absSide=Math.abs(side);
    if(k>8.2 || absSide>PARAPET_OUTER_CLEAR)continue;
    const t=Math.min(1,(8.2-k)/1.0);
    const smooth=t*t*(3-2*t);
    const targetSide=absSide<=PARAPET_SPLIT
      ? (side<0?-FOOTWAY:FOOTWAY)
      : (side<0?-PARAPET_OUTER_CLEAR:PARAPET_OUTER_CLEAR);
    const offset=(targetSide-side)*smooth;
    w.worldX-=s*offset;
    w.worldZ+=c*offset;
    return absSide<=PARAPET_SPLIT ? footwayLift(k) : 0;
  }
  return 0;
}
