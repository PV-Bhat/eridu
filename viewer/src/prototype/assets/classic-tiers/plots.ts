import { obbsOverlap, segmentToOBB, type CityRoadGraph, type OBB2D } from "../../grid";
import { Masonry, parcelSeed, type Point } from "../../masonry";
import { neighborhood } from "../../neighborhood";
import { CURB_TOP_Y, LANE_SURFACE_Y, curbWidthForTier } from "../../road-mesh";
import type { BuildingRole } from "../../types";
import { PORT } from "../builder";
import type { ResidenceStyle } from "../workshops";

type Position = { x: number; z: number };
type Transform = Position & { ry: number; sx: number; sy: number; sz: number };
export const yards = {
  woodlot: "timber", joinery: "timber", farm: "grain", bakery: "grain",
  "clay pit": "brick", kiln: "brick", winery: "wine", weavery: "cloth",
  "flax field": "cloth", house: "residence", "great house": "residence", "guild hall": "forum",
} as const satisfies Record<BuildingRole, string>;

export interface Plot {
  lot: OBB2D;
  pose: Transform;
  role: BuildingRole;
  style: ResidenceStyle;
  floor: number;
  gate: number;
  rearGate?: number;
  front: number;
  warehouse: boolean;
}

/** A quarter block can share its footprint with individual workshops in
 * the same block. Split the overlapping portion between their street faces.
 * Compute every cut against the originals so the result is order independent.
 * Oblique single parcels already have a separate road fitting pass. */
export function sharedFrontages(lots: readonly OBB2D[]): OBB2D[] {
  const bounds=lots.map(lot=>{
    const swap=Math.abs(Math.sin(lot.yaw))>.5;
    const w=swap ? lot.halfD : lot.halfW,d=swap ? lot.halfW : lot.halfD;
    return {lot,swap,w,d,aligned:Math.abs(Math.sin(2*lot.yaw))<.0001};
  });
  const nearby=neighborhood(bounds,b=>({x:b.lot.x,z:b.lot.z,r:Math.hypot(b.w,b.d)}));
  return bounds.map(a=>{
    const {lot,w,d}=a;
    if(!a.aligned)return lot;
    let left=-w,right=w,back=-d,front=d;
    for (const b of nearby(lot.x,lot.z,Math.hypot(w,d)+.72)) {
      if(a===b || !b.aligned)continue;
      const dx=b.lot.x-lot.x,dz=b.lot.z-lot.z;
      const u=Math.abs(dx)/(w+b.w),v=Math.abs(dz)/(d+b.d);
      if(u>=1 || v>=1 || Math.max(u,v)<.2)continue;
      // The larger of the two relative separations costs less frontage.
      // Reserve a shared alley when both addresses have enough space.
      if(u>=v) {
        const cut=Math.max(w*.32,w*u-.36);
        if(dx<0)left=Math.max(left,-cut);
        else right=Math.min(right,cut);
      } else {
        const cut=Math.max(d*.32,d*v-.36);
        if(dz<0)back=Math.max(back,-cut);
        else front=Math.min(front,cut);
      }
    }
    const hx=(right-left)*.5,hz=(front-back)*.5;
    return {x:lot.x+(left+right)*.5,z:lot.z+(back+front)*.5,yaw:lot.yaw,
      halfW:a.swap ? hz : hx,halfD:a.swap ? hx : hz};
  });
}

/** Inset the *render* transform into the road-checked envelope. Keep the
 * original lot for history, route anchors, selection and the next day. */
export function planPlot(e: Transform & { y: number }, hx: number, hz: number,
  role: BuildingRole, key: string,
  lot: OBB2D={x:e.x,z:e.z,halfW:hx*e.sx,halfD:hz*e.sz,yaw:e.ry}): Plot {
  const {halfW:w,halfD:d}=lot, seed=parcelSeed(e.x,e.z);
  const row=/Row|Quarter|MarketArcade/.test(key);
  const industrial=/^(woodlot|joinery|farm|flaxField|clayPit|kiln|winery|weavery|bakery|ruralEdge)/.test(key);
  const civic=yards[role]==="forum";
  const turn=(parcelSeed(e.z+8,e.x)-.5)*Math.min(row ? .024 : .086,w/d,d/w);
  const c=Math.abs(Math.cos(turn)), s=Math.abs(Math.sin(turn));
  const side=Math.min(w*.11,.15+.12*seed);
  const court=Math.min(d*(row ? .17 : .37),(civic ? 1.65 : industrial ? 1.28 : .84)+seed*.32);
  const back=Math.min(.14,d*.07);
  const setback=(court-back)*.5;
  // The rotated half extents are c*x+s*z and s*x+c*z. Solve both
  // simultaneously so even long row houses stay inside their parcel.
  const width=w-side, depth=d-(court+back)*.5, det=c*c-s*s;
  const sx=(width*c-depth*s)/(det*hx), sz=(depth*c-width*s)/(det*hz);
  // Keep the windows of a narrow infill block in proportion. Its tier and
  // all recorded coordinates remain those of the original address.
  const span=Math.min(w/Math.max(.001,hx*e.sx),d/Math.max(.001,hz*e.sz));
  const sy=e.sy*(key.startsWith("urbanMidriseBlock") ? Math.max(.62,Math.sqrt(span)) : 1);
  const pose={x:lot.x-Math.sin(e.ry)*setback,z:lot.z-Math.cos(e.ry)*setback,ry:e.ry+turn,sx,sy,sz};
  const door=industrial ? -.326*hx : key==="urbanQuarterBlock" ? -.92 : 0;
  // The packed quarters and terraced houses have a second courtyard
  // entrance on the opposite wall. Keep its axis in the reversed frame.
  const rearGate=row ? -door*sx+Math.sin(turn)*hz*sz : undefined;
  return {lot,pose,role,style:Math.floor(3*parcelSeed(e.x+31,e.z-17)) as ResidenceStyle,
    floor:e.y,gate:door*sx+Math.sin(turn)*hz*sz,rearGate,front:d-court,warehouse:key==="warehouse"};
}

function local(lot: OBB2D, u: number, v: number): Position {
  const c=Math.cos(lot.yaw),s=Math.sin(lot.yaw);
  return { x:lot.x+c*u+s*v, z:lot.z-s*u+c*v };
}

export function frontages(graph: Pick<CityRoadGraph,"roadNodes"|"roadSegments"|"castleForum">,stage=3) {
  const roads=graph.roadSegments.flatMap(seg=>{
    const a=graph.roadNodes[seg.u]!, b=graph.roadNodes[seg.v]!;
    const length=Math.hypot(b.x-a.x,b.z-a.z);
    if(length<.01 || seg.bridge) return [];
    // Match motion.roadPlan's temporary earth lanes and narrower civic
    // streets. Clearance still uses the eventual full-width paved grid.
    const dist=Math.hypot((a.x+b.x)*.5-graph.castleForum.cx,(a.z+b.z)*.5-graph.castleForum.cz);
    const lane=seg.tier==="lane" || (stage<3 && dist>34+stage*32 && (stage<2 || seg.tier!=="highway"));
    const width=stage===3 || seg.tier==="lane" ? seg.width : lane
      ? Math.min(seg.width,seg.tier==="highway" ? 3.34 : 2.24)
      : Math.max(2.4,seg.width*(.63+stage*.12));
    const edge=width*.5+(lane ? 0 : curbWidthForTier(seg.tier));
    return [{x:(a.x+b.x)*.5,z:(a.z+b.z)*.5,r:length*.5+edge,
      ux:(b.x-a.x)/length,uz:(b.z-a.z)/length,half:length*.5,edge,lane}];
  });
  return neighborhood(roads,r=>r);
}

export type Access = { points: Position[]; lane: boolean; width: number };
type Blocked = (strip: OBB2D, own: OBB2D)=>boolean;

export function connectPlot(plot:Plot, roads:ReturnType<typeof frontages>, blocked:Blocked,
  nearby:(x:number,z:number,r:number)=>readonly OBB2D[], sparse:boolean):Access|undefined {
  const {lot}=plot;
  const front=footpath(plot,roads,blocked);
  if(front)return front;
  if(plot.rearGate!==undefined) {
    const reverse={...lot,yaw:lot.yaw+Math.PI};
    const back=footpath({...plot,lot:reverse,gate:plot.rearGate},roads,strip=>blocked(strip,lot));
    if(back) {
      back.points[0]=local(reverse,plot.rearGate,lot.halfD-.19);
      return back;
    }
  }
  const passage=alley(plot,roads,blocked,nearby(lot.x,lot.z,12));
  if(passage || !sparse)return passage;
  // Isolated homesteads can be several blocks beyond the last village
  // intersection. A beaten track may follow the edge of a planted field.
  const track=footpath(plot,roads,blocked,78);
  if(!track)return;
  const {points}=track, a=points[points.length-2]!,b=points[points.length-1]!;
  const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
  if(len<14)return track;
  track.width=Math.min(track.width,.67);
  const offset=(parcelSeed(lot.z,lot.x)<.5 ? 1 : -1)*Math.min(1.8,len*.054);
  for(const bend of [offset,-offset]) {
    const mid={x:a.x+dx*.42+dz*bend/len,z:a.z+dz*.42-dx*bend/len};
    const first=segmentToOBB(a.x,a.z,mid.x,mid.z,track.width);
    const last=segmentToOBB(mid.x,mid.z,b.x,b.z,track.width);
    if(blocked(first,lot) || blocked(last,lot) || obbsOverlap(last,lot))continue;
    if(points.length===2 && (mid.x-a.x)*Math.sin(lot.yaw)+(mid.z-a.z)*Math.cos(lot.yaw)<0)continue;
    points.splice(points.length-1,0,mid);
    break;
  }
  return track;
}

export function footpath(plot: Plot, roads: ReturnType<typeof frontages>,
  blocked: Blocked, reach=12): Access | undefined {
  const {lot,gate}=plot, {halfW:w,halfD:d}=lot;
  const start=local(lot,gate,d-.02);
  const candidates: (Omit<Access,"width"> & {cost:number})[]=[];
  const s=Math.sin(lot.yaw),c=Math.cos(lot.yaw);
  for (const road of roads(start.x,start.z,reach)) {
    const dx=start.x-road.x,dz=start.z-road.z;
    const nearest=Math.max(-road.half,Math.min(road.half,dx*road.ux+dz*road.uz));
    const nx=dx-nearest*road.ux,nz=dz-nearest*road.uz;
    const gap=Math.hypot(nx,nz);
    if(gap<.01 || gap>road.edge+reach)continue;
    const offset=Math.min(1,(road.edge-.035)/gap);
    // A tree or a cart shed can obstruct the shortest perpendicular. Try
    // the same frontage a few paces either side before giving up on it.
    for (const shift of [0,-2.8,2.8]) {
      const along=nearest+shift;
      if(Math.abs(along)>road.half)continue;
      const x=road.x+along*road.ux,z=road.z+along*road.uz;
      const len=Math.hypot(x-start.x,z-start.z);
      if(len<.01 || len>road.edge+reach)continue;
      const end={x:x+nx*offset,z:z+nz*offset};
      const fwd=(end.x-start.x)*s+(end.z-start.z)*c;
      const lateral=(end.x-start.x)*c-(end.z-start.z)*s;
      const rear=fwd<-.05 && Math.abs(lateral+gate)<w+.44;
      for(const dir of rear ? [-1,1] : [Math.sign(lateral+gate || 1)]) {
        const points=[start];
        if(fwd<-.05) {
          // Walk around a rear-facing house instead of crossing its garden.
          const side=dir*(w+.46);
          points.push(local(lot,side,d+.46));
          if(rear)points.push(local(lot,side,-d-.46));
        }
        points.push(end);
        let cost=0;
        for(let i=1;i<points.length;i++)cost+=Math.hypot(points[i]!.x-points[i-1]!.x,points[i]!.z-points[i-1]!.z);
        candidates.push({points,cost,lane:road.lane});
      }
    }
  }
  candidates.sort((a,b)=>a.cost-b.cost);
  // Narrow paved passages are useful between closely packed insulae.
  for (const width of [Math.min(.88,w*.49),.46]) {
    const route=candidates.find(({points})=>points.every((b,i)=>{
      if(!i)return true;
      const a=points[i-1]!;
      return !blocked(segmentToOBB(a.x,a.z,b.x,b.z,width),lot);
    }));
    if(route)return {points:route.points,lane:route.lane,width};
  }
  // For a blocked entrance try a short return along the front wall, then
  // rejoin the closest available lane. Keep both legs outside the lot.
  const width=.46;
  for(const {points,lane} of candidates.slice(0,12)) {
    const end=points[points.length-1]!;
    if((end.x-start.x)*s+(end.z-start.z)*c<0)continue;
    for (const dir of [-1,1]) for(const u of [w*.66,w+.28]) {
      const corner=local(lot,dir*u,d+.29);
      if(!blocked(segmentToOBB(start.x,start.z,corner.x,corner.z,width),lot) &&
         !blocked(segmentToOBB(corner.x,corner.z,end.x,end.z,width),lot)) {
        return {points:[start,corner,end],lane,width};
      }
    }
  }
}

/** A workshop enclosed by a perimeter of housing needs more than one
 * turn. Only visit nearby corners, and only after direct access fails. */
export function alley(plot:Plot, roads:ReturnType<typeof frontages>, blocked:Blocked,
  obstacles:readonly OBB2D[]): Access | undefined {
  const {lot,gate}=plot, width=.42, margin=.27;
  const start=local(lot,gate,lot.halfD-.02), mouth=local(lot,gate,lot.halfD+margin);
  if(blocked(segmentToOBB(start.x,start.z,mouth.x,mouth.z,width),lot))return;
  const length=(a:Position,b:Position)=>Math.hypot(a.x-b.x,a.z-b.z);
  const corners:Position[]=[];
  for(const block of obstacles) {
    if(length(block,mouth)>12+block.halfW+block.halfD)continue;
    for (const u of [-1,1]) for(const v of [-1,1]) {
      const p=local(block,u*(block.halfW+margin),v*(block.halfD+margin));
      if(length(p,mouth)<12)corners.push(p);
    }
  }
  const queue=[{at:mouth,points:[start,mouth],cost:0}];
  const best=new Map<Position,number>();
  const clear=(a:Position,b:Position)=>{
    const strip=segmentToOBB(a.x,a.z,b.x,b.z,width);
    return !obbsOverlap(strip,lot) && !blocked(strip,lot);
  };
  for(let visit=0;queue.length && visit<32;visit++) {
    queue.sort((a,b)=>b.cost-a.cost);
    const {at,points,cost}=queue.pop()!;
    if(cost>(best.get(at) ?? Infinity))continue;
    let access:Access|undefined, nearest=12;
    for(const road of roads(at.x,at.z,nearest)) {
      const dx=at.x-road.x,dz=at.z-road.z;
      const u=Math.max(-road.half,Math.min(road.half,dx*road.ux+dz*road.uz));
      const nx=dx-u*road.ux,nz=dz-u*road.uz;
      const gap=Math.hypot(nx,nz),walk=gap-road.edge+.035;
      if(walk<=0 || walk>=nearest)continue;
      const end={x:at.x-nx*walk/gap,z:at.z-nz*walk/gap};
      if(!clear(at,end))continue;
      nearest=walk;
      access={points:[...points,end],lane:road.lane,width};
    }
    if(access)return access;
    for (const corner of corners) {
      const dist=length(at,corner),next=cost+dist;
      if(dist<.04 || next>18 || next>=(best.get(corner) ?? Infinity) || !clear(at,corner))continue;
      best.set(corner,next);
      queue.push({at:corner,cost:next,points:[...points,corner]});
    }
  }
}

/** World-space faces are appended directly to the district buffer. */
export function dressPlot(m: Masonry, plot: Plot, access: Access | undefined, ground: (x:number,z:number)=>number) {
  const {lot,gate,front,role}=plot, {halfW:w,halfD:d,yaw}=lot;
  const kind=yards[role], civic=kind==="forum", seed=parcelSeed(lot.x,lot.z);
  const y=Math.max(.086,plot.floor,ground(lot.x,lot.z)+.018);
  const depth=d-front, mid=(d+front)*.5;
  const at=(u:number,v:number,h=0):Point=>{const p=local(lot,u,v);return [p.x,y+h,p.z]};
  const box=(u:number,v:number,bottom:number,width:number,h:number,length:number,color:number,turn=0)=>{
    const p=local(lot,u,v);
    m.box(p.x,y+bottom,p.z,width,h,length,color,yaw+turn);
  };
  const pot=(u:number,v:number,bottom:number,r:number,end:number,h:number,color:number,n=6)=>{
    const p=local(lot,u,v);
    m.taper(p.x,y+bottom,p.z,r,end,h,color,n);
  };
  const pad=civic ? 0xd9ceb9 : kind==="brick" ? 0xc8b498 : kind==="grain" ? 0xd0be9e :
    kind==="residence" ? (seed<.45 ? 0xd6cab4 : 0xcebfa6) : 0xccbda4;
  // Bury the skirt below the block paving. Warm weathered travertine aprons lead into
  // the existing foundation (matching Roman flagstone sidewalks & house foundations seamlessly).
  box(0,mid-.04,-y-.04,2*w-.06,y+.06,depth+.08,pad);
  const gateWidth=Math.min(w*.58,civic ? 1.9 : 1.05);
  box(gate,mid,.02,gateWidth,.045,depth,access?.lane ? 0xb89f7c : 0xe0d5c1);
  if(civic && !plot.warehouse) {
    // Broad staggered joints and a central stair below the basilica doors.
    const span=(w-gateWidth*.5)/3;
    for (const dir of [-1,1]) for(let i=0;i<3;i++) {
      const u=dir*(gateWidth*.5+span*(i+.5));
      box(u,mid,.02,span-.025,.025,depth-.026,i===1 ? 0xdfd4c0 : 0xd3c6ae);
    }
    for(let i=0;i<3;i++) box(gate,front+depth*(.12+i*.24),.065,gateWidth+.34-i*.12,.05*(3-i),depth*.242,0xe3d9c6);
  }
  if(access) {
    const ruralPlot=role==="farm" || role==="flax field" || role==="woodlot" || role==="clay pit";
    const dirtTrack=access.lane && ruralPlot;
    for(let i=1;i<access.points.length;i++) {
      const a=access.points[i-1]!,b=access.points[i]!;
      const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
      if(len<.025)continue;
      const count=Math.ceil(len/(dirtTrack ? 1.8 : 1.06));
      const height=(p:Position)=>Math.max(civic ? .111 : .083,ground(p.x,p.z)+.025);
      const finish=access.lane ? LANE_SURFACE_Y : CURB_TOP_Y;
      if(i>1)m.taper(a.x,-.04,a.z,access.width*.51,access.width*.51,height(a)+.043,
        dirtTrack ? 0xc5b08f : 0xdccfba,8);
      const edge=(j:number,side:number):Point=>{
        const t=j/count, width=Math.min(access.width*.5,gateWidth*.43)*(1-.18*t);
        const x=a.x+dx*t+side*width*dz/len,z=a.z+dz*t-side*width*dx/len;
        const h=j===0 && i===1 ? y+.06 : j===count && i===access.points.length-1 ? finish-.002 : height({x,z});
        return [x,h,z];
      };
      for(let j=0;j<count;j++) {
        const l=edge(j,-1),r=edge(j,1),nl=edge(j+1,-1),nr=edge(j+1,1);
        m.panel(l,nl,nr,r,dirtTrack ? (j%2 ? 0xc5b08f : 0xbca583) : (j%2 ? 0xd9cdb7 : 0xe1d6c2));
        for(const [a,b] of [[l,nl],[nr,r]] as const) {
          m.panel([a[0],-.04,a[2]],[b[0],-.04,b[2]],b,a,dirtTrack ? 0xb49d7b : 0xcbc0aa);
        }
      }
    }
  }
  if(w<1.16 || plot.warehouse)return;
  if(depth<.42) {
    // Narrow terraced streets have room for a doorstep planter only.
    if(kind==="residence") {
      const u=(seed<.5 ? 1 : -1)*w*.72;
      box(u,mid,.02,w*.39,.18,depth*.94,PORT.shade);
      box(u,mid,.2,w*.35,.22,depth*.91,seed<.5 ? 0x507042 : 0x6a8141);
    }
    return;
  }
  // Left and right returns have a true gate opening. The back is left
  // open on compact lots for the shared service alley.
  const rural=role==="farm" || role==="flax field" || role==="woodlot" || role==="clay pit";
  for(const sign of [-1,1]) {
    const x=sign*(w-.075);
    if(rural && sign===1) {
      for(const v of [-.77,0,.77])box(x,v*d,-y,.11,y+.64,.12,PORT.cedar);
      for(const h of [.22,.5])box(x,0,h,.08,.105,d*1.6,0xa36c40);
    } else {
      const h=sign===-1 && kind==="residence" ? .49 : .32;
      box(x,d*.05,-y,.146,h+y,d*1.88,seed<.5 ? 0xcbb699 : 0xb9a280);
      box(x,d*.05,h,.15,.062,d*1.88,PORT.stone);
    }
    if(!civic && sign===-1 && kind==="residence") {
      box(x+.05,d*.13,.55,.25,.24,d*1.31,0x506339);
    }
  }
  const unit=Math.min(1,depth/1.26,w/2.5), x=w*.55;
  const z=mid;
  if(kind==="residence") {
    const side=seed<.5 ? 1 : -1;
    box(side*x,z,.02,w*.59,.1,depth*.84,0x805536);
    for(const dir of [-1,1])box(side*x,z+dir*depth*.19,.12,w*.55,.16,depth*.22,dir>0 ? 0x668347 : 0x8e9d54);
    const r=unit*.37;
    pot(-side*x,z,.02,r*.68,r*.93,.41*unit,PORT.tile);
    pot(-side*x,z,.02+.41*unit,r,r*.75,.67*unit,0x45613b);
    pot(-side*x,z,.02+1.08*unit,r*.76,0,1.05*unit,0x536d40);
  } else if(kind==="timber") {
    for(const dir of [-1,1]) {
      for(const s of [-1,1])box(x+dir*.54*unit,z+s*.22*unit,.02,.1,.56*unit,.11,PORT.cedar);
      box(x+dir*.54*unit,z,.02+.56*unit,.14,.12,.74*unit,0xa36d40);
    }
    for(let j=0;j<3;j++)box(x,z+(j-1)*.178*unit,.14+.56*unit,1.72*unit,.13,.16*unit,j===1 ? 0xba8047 : 0xd9a467);
  } else if(kind==="grain") {
    for(const [u,v] of [[-.43,.08],[.06,-.18],[.47,.16]] as const) {
      pot(x+u*unit,z+v*unit,.02,.235*unit,.18*unit,.45*unit,0xe9ce99);
      pot(x+u*unit,z+v*unit,.02+.45*unit,.11*unit,.055*unit,.12*unit,0xbc925f,5);
    }
    const u=-w*.78;
    pot(u,z,.02,.38*unit,.34*unit,.82*unit,0xab7042);
    pot(u,z,.02+.82*unit,.43*unit,0,.39*unit,0xe2b45d);
  } else if(kind==="brick") {
    box(x,z,.02,1.75*unit,.12,.88*unit,PORT.cedar);
    for(let j=0;j<5;j++)box(x+(j-2)*.31*unit,z,.14,.25*unit,.44*unit,.75*unit,j%2 ? 0xc86a41 : 0xa4462c);
    for(let j=0;j<3;j++)box(-w*.77,z,.02+j*.14,.66*unit,.14,.75*unit,j%2 ? PORT.tile : 0xd18651);
  } else if(kind==="wine") {
    for(const dir of [-1,1])box(x+dir*.78*unit,z,.02,.1,1.75*unit,.11,PORT.cedar);
    box(x,z,.02+1.7*unit,1.76*unit,.12,.14,PORT.cedar);
    for(let j=0;j<3;j++) {
      const u=x+(j-1)*.48*unit;
      box(u,z,.1+1.7*unit,.47*unit,.16+(j%2)*.1,.68*unit,j===1 ? 0x62783f : 0x83954b);
      pot(u,z,.02,.105*unit,.22*unit,.47*unit,PORT.tile);
      pot(u,z,.02+.47*unit,.22*unit,.082*unit,.23*unit,0xd58459);
      pot(u,z,.02+.70*unit,.082*unit,.1*unit,.14*unit,PORT.red);
    }
  } else if(kind==="cloth") {
    // Two sloping panels per bolt, with a folded valance on the street.
    for(const side of [-1,1])for(const dir of [-1,1])box(x+side*.84*unit,z+dir*.43*unit,.02,.08,1.66*unit,.08,PORT.cedar);
    for(let j=0;j<3;j++) {
      const l=x+(j-1.5)*.57*unit,r=l+.57*unit;
      const dye=[PORT.red,PORT.lapis,PORT.cornice][j]!;
      for(const dir of [-1,1]){
        const edge=z+dir*.45*unit;
        const a=at(l,edge,.02+1.66*unit),b=at(r,edge,.02+1.66*unit);
        const c=at(r,z,.02+1.48*unit),d=at(l,z,.02+1.48*unit);
        m.panel(a,b,c,d,dye);m.panel(d,c,b,a,dye);
        m.panel(at(l,edge,1.2*unit),at(r,edge,1.2*unit),b,a,dye);
      }
    }
    for(const side of [-1,1]){
      const u=x+side*.37*unit;
      box(u,z,.02,.69*unit,.36*unit,.69*unit,PORT.shade);
      box(u,z,.02+.36*unit,.54*unit,.015,.54*unit,side<0 ? 0x244678 : PORT.red);
      for(const dir of [-1,1]) {
        box(u+dir*.302*unit,z,.02+.36*unit,.09*unit,.11*unit,.69*unit,PORT.stone);
        box(u,z+dir*.302*unit,.02+.36*unit,.515*unit,.11*unit,.09*unit,PORT.stone);
      }
    }
  } else {
    for(const dir of [-1,1]) {
      const u=dir*w*.79;
      box(u,z,.02,.44,.26,.46,0xdfd5c2);
      box(u,z,.28,.076,2.86,.076,PORT.bronze);
      box(u-dir*.29,z,3.04,.74,.075,.09,PORT.gilt);
      box(u-dir*.33,z,1.84,.49,1.2,.045,PORT.lapis);
      box(u-dir*.33,z,1.84,.51,.115,.055,PORT.gilt);
      box(u-dir*.33,z,2.17,.073,.64,.057,PORT.gilt);
    }
    if(w>=4.2) {
      // Grand Guild Halls / Basilicas already feature a built-in portico fountain;
      // flank their entrance terrace with sculpted travertine laurel urns instead of a duplicate fountain.
      for(const dir of [-1,1]) {
        const u=dir*w*.46;
        pot(u,z,.02,.32*unit,.28*unit,.16,0xd8ccb7,10);
        pot(u,z,.18,.18*unit,.34*unit,.34*unit,0xe6dcc8,12);
        pot(u,z,.18+.34*unit,.36*unit,.32*unit,.06,0xeee6d5,12);
        pot(u,z,.22+.36*unit,.33*unit,.26*unit,.38*unit,0x4c6b3d,10);
        pot(u,z,.22+.72*unit,.26*unit,.06*unit,.34*unit,0x5e7d47,10);
      }
    } else {
      // Compact civic plaza: sculpted 12-sided Classical Roman Tiered Marble Fountain
      // with glistening recessed turquoise basin water and flared marble bowl (zero blocky hex cap!).
      const u=-w*.42;
      pot(u,z,.02,.62*unit,.58*unit,.14,0xd4c8b2,12);
      pot(u,z,.16,.48*unit,.56*unit,.28,0xe6dcc8,12);
      pot(u,z,.44,.60*unit,.59*unit,.065,0xefe7d7,12);
      pot(u,z,.49,.50*unit,.50*unit,.018,0x2fa8b0,12);
      pot(u,z,.505,.13*unit,.085*unit,.22,0xe4dac6,12);
      pot(u,z,.725,.085*unit,.115*unit,.18,0xe4dac6,12);
      pot(u,z,.905,.10*unit,.30*unit,.125,0xefe7d7,12);
      pot(u,z,1.028,.25*unit,.25*unit,.016,0x38bcc4,12);
      pot(u,z,1.04,.055*unit,.016*unit,.18,PORT.gilt,10);
    }
  }
}
