import { useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { getAgentColorIdentity } from "../prototype/identity";
import { H, W, landscape, settlement, plan, stream, type Point } from "./landscape";
import { compact, countBuildings, fmt, type Day, type Lens, type River } from "./model";

export const identity = (index: number) => getAgentColorIdentity("", index);
export const name = (index: number) => identity(index).nickname;
const icons = {
  City: "M3 21h18M5 21V10h5v11m0-16h6v16m0-8h4v8M13 5V2",
  Trade: "M3 8h17l-5-5m6 13H4l5 5",
  Designs: "M12 2 2 7l10 5 10-5zM2 12l10 5 10-5M2 17l10 5 10-5",
  Wealth: "M4 20v-6m7 6V9m7 11V4M2 21h20",
  Wake: "M1 12h5l4-9 4 18 4-9h5",
  Fit: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  Lab: "M3 20V4m0 16h18M6 16l5-8 4 3 6-7M6 11l4 4 5-1 6 3",
  Cube: "M12 2 2 7v10l10 5 10-5V7zM2 7l10 5 10-5m-10 5v10",
  Guide: "M12 6C8 3 6 3 2 4v15c4-1 6-1 10 2 4-3 6-3 10-2V4c-4-1-6-1-10 2v15",
  Link: "M10 13a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2",
  Down: "M4 9l8 7 8-7",
  Download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  Plus: "M12 4v16M4 12h16",
  Minus: "M4 12h16",
  Next: "M8 5l7 7-7 7",
  Back: "M16 5l-7 7 7 7",
  Close: "M5 5l14 14m0-14L5 19",
  Dusk: "M20 14a9 9 0 0 1-10-11A9 9 0 1 0 20 14Z",
  Day: "M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
};
export function Icon({ id }: { id: keyof typeof icons }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d={icons[id]}/></svg>;
}

type MapProps = {
  run: River; day: Day; lens: Lens; seat: number | null;
  select: (i: number | null) => void; pin?: Day;
  night: boolean; lighting: () => void; playing: boolean; reframe: number;
};

function overlay(day: Day, lens: Lens, seat: number | null) {
  const edges = lens === "Designs" ? day.towers.filter(t => t.adopted) : lens === "Trade" ? day.trades ?? [] : [];
  const pairs = new Map<string, { from: number; to: number; n: number }>();
  for (const { from, to } of edges) {
    if (seat !== null && from !== seat && to !== seat) continue;
    const k = from + "-" + to;
    const pair = pairs.get(k);
    if (pair) pair.n++;
    else pairs.set(k, { from, to, n: 1 });
  }
  return [...pairs.values()];
}

const fit = { x: 640, y: 400, z: 1 };
const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

export function RiverMap({ run, day, lens, seat, select, pin, night, lighting, playing, reframe }: MapProps) {
  const container = useRef<HTMLDivElement>(null);
  const land = useRef<HTMLCanvasElement>(null);
  const city = useRef<HTMLCanvasElement>(null);
  const [size, resize] = useState({ w: 1000, h: 700 });
  const [cam, move] = useState(fit);
  const drag = useRef<{ id: number; origin: Point; start: Point; moved: boolean } | null>(null);
  const { lots, scale } = useMemo(() => plan(run.seats.length), [run]);
  const flows = useMemo(() => overlay(day, lens, seat), [day, lens, seat]);
  const ratio = Math.min(size.w / W, size.h / H);
  const base = Math.max(ratio, Math.min(size.w / W, .52), size.h / 1580);
  const unit = base * cam.z;
  const screen = (p: Point) => ({ x: size.w/2 + (p.x-cam.x)*unit, y: size.h/2 + (p.y-cam.y)*unit });
  const focus = (p: Point, z: number) => {
    const halfW = Math.min(1280, size.w/(2*base*z));
    const halfH = Math.min(840, size.h/(2*base*z));
    move({ x:clamp(p.x,Math.max(40,halfW-640),Math.min(W-40,1920-halfW)),
      y:clamp(p.y,Math.max(0,halfH-440),Math.min(H,1240-halfH)), z });
  };
  const zoom = (by: number, x=0, y=0) => {
    const z=clamp(cam.z*by, 1, 3.8);
    const delta=1/unit - 1/(base*z);
    if (z===1) move(fit);
    else focus({ x: cam.x+x*delta, y: cam.y+y*delta }, z);
  };
  useLayoutEffect(() => {
    const el = container.current!;
    const obs = new ResizeObserver(([entry]) => {
      if (entry) resize({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  useLayoutEffect(() => {
    const c=land.current!.getContext("2d")!;
    c.setTransform(1.25,0,0,1.25,800,550);
    landscape(c,run.seats.length);
  }, [run]);
  // The paint layer is independent of scores, so unmodified days cost no drawing work.
  const key = JSON.stringify([day.castle,day.towers,day.districts.map(d => d.buildings)]);
  useLayoutEffect(() => {
    const c=city.current!.getContext("2d")!;
    c.setTransform(2,0,0,2,0,0);
    c.clearRect(0,0,W,H);
    settlement(c,day);
  }, [key]);
  useLayoutEffect(() => {
    if (seat === null) return;
    const p = lots[seat]!;
    const s = screen(p);
    if (s.x<70 || s.x>size.w-70 || s.y<110 || s.y>size.h-100) focus(p,Math.max(cam.z,1.45));
  }, [seat]);
  useLayoutEffect(()=>{if(reframe)move(fit);},[reframe]);
  const peak = Math.max(1,...day.districts.map(d => d.wealth));
  const dimmed = lens !== "City";
  const labels = lots.map(screen);
  const labelStep = Math.min(size.w, size.h) < 510 ? .83 : 1;
  const dots = unit * scale < .48;
  const trade = lens === "Trade";
  const legend = {
    City: "One district per agent · Select a name to inspect",
    Trade: "Sender → recipient · Today’s transfers",
    Designs: "Designer → builder · Standing copies",
    Wealth: "Bar height = wealth relative to today’s leader",
    Wake: "Gold = awake · Slate = asleep · End of day",
  };
  return <div class="ri-map" ref={container}
    onWheel={e => {
      e.preventDefault();
      const r=container.current!.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY*.0015),e.clientX-r.left-size.w/2,e.clientY-r.top-size.h/2);
    }}
    onPointerDown={e => {
      if ((e.target as HTMLElement).closest("button,nav") || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={id:e.pointerId,origin:cam,start:{x:e.clientX,y:e.clientY},moved:false};
    }}
    onPointerMove={e => {
      const d=drag.current;
      if (!d || d.id!==e.pointerId) return;
      const dx=e.clientX-d.start.x, dy=e.clientY-d.start.y;
      if (Math.hypot(dx,dy)>4) d.moved=true;
      if (d.moved) focus({x:d.origin.x-dx/unit,y:d.origin.y-dy/unit},cam.z);
    }}
    onPointerCancel={()=>drag.current=null}
    onPointerUp={e=>{
      const d=drag.current; drag.current=null;
      if(!d || d.moved) return;
      const r=e.currentTarget.getBoundingClientRect();
      const found=labels.findIndex(p=>Math.hypot((e.clientX-r.left-p.x)/115,(e.clientY-r.top-p.y+18*unit*scale)/77)<unit*scale);
      select(found<0 || found===seat ? null : found);
    }}>
    <div class={'ri-board'+(dimmed?' ri-dim':'')+(night?' ri-night':'')+(playing?' ri-playing':'')} style={{transform:
      'translate('+(size.w/2-cam.x*unit)+'px,'+(size.h/2-cam.y*unit)+'px) scale('+unit+')'}}>
      <canvas ref={land} width={3200} height={2100} style="left:-640px;top:-440px;width:2560px;height:1680px" />
      <canvas ref={city} width={W*2} height={H*2} style="width:1280px;height:800px" />
      <svg class="ri-life" width={W} height={H} aria-hidden="true">
        <defs>
          <radialGradient id="lantern">
            <stop stop-color="#fffdd5" offset="0%"/>
            <stop stop-color="#ffbf48" offset="18%"/>
            <stop stop-color="#f99732" stop-opacity=".42" offset="38%"/>
            <stop stop-color="#f99732" stop-opacity="0" offset="100%"/>
          </radialGradient>
        </defs>
        {night && <>
          {lots.map((p,i)=><g transform={'translate('+p.x+' '+p.y+') scale('+scale+')'}>
            {Array.from({length:Math.min(countBuildings(day.districts[i]!),12)},(_,j)=>{
              const x=((j*43+11)%161)-80, y=18-Math.abs(x)*.25-(j%3)*15;
              return <g><circle cx={x} cy={y} r={8+j%5} fill="url(#lantern)"/>
                <path d={'M'+x+' '+y+'v3'} stroke="#fff9b8" stroke-width="2"/></g>;
            })}
          </g>)}
          {!!day.castle && [0,1,2,3].map(i=><g>{[-1,1].map(side=>
            <circle cx={640+side*(52-i*11)} cy={390-i*21} r="18" fill="url(#lantern)"/>)}</g>)}
          {[122,404,697].map(y=><g>{[-1,1].map(side=>
            <circle cx={stream(y)+side*(y===404?179:87)} cy={y-22} r="12" fill="url(#lantern)"/>)}</g>)}
        </>}
        {[0,1,2].map(j=><g class="ri-ripples" style={{animationDelay:-j*1.6+"s"}}>
          {Array.from({length:26},(_,i)=>{
            const y=(i*67+j*13)%800;
            return <path d={'M'+(stream(y)+(i*47)%110-60)+' '+y+'l'+(5+i%13)+' -1'} stroke={night?"#b6faff":"#fffae5"} stroke-width="1.7"/>;
          })}
        </g>)}
        <g class="ri-flock" fill="none" stroke={night?"#ffedcd":"#433323"} stroke-width="1.9" stroke-linecap="round">
          {[0,1,2,3,4].map(i=><path transform={'translate('+(-i*13)+' '+(i%2===0?i*6:-i*6)+')'}
            d="M-8 -3Q-3 -4 0 1Q4 -4 8 -3"/>)}
        </g>
      </svg>
    </div>
    <div class="ri-shade"/>
    <svg class="ri-routes" width={size.w} height={size.h} aria-hidden="true">
      {flows.map(({from,to,n})=>{
        const a=labels[from]!, b=labels[to]!;
        const len=Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
        const cx=(a.x+b.x)/2+(b.y-a.y)*.17, cy=(a.y+b.y)/2-(b.x-a.x)*.17;
        const path='M'+a.x+' '+a.y+' Q'+cx+' '+cy+' '+b.x+' '+b.y;
        const color=trade?"#fff1a7":"#adfff2";
        const angle=Math.atan2(b.y-cy,b.x-cx);
        const t=Math.min(19,len*.2);
        return <g key={from+"-"+to}>
          <path d={path} fill="none" stroke="#103435" stroke-width={5+Math.min(n,4)} opacity=".84"/>
          <path d={path} fill="none" stroke={color} stroke-width={1+Math.min(n,4)}/>
          <path class="ri-pulse" d={path} fill="none" stroke="white" stroke-width="4" stroke-dasharray="4 32" stroke-linecap="round"/>
          <circle cx={a.x} cy={a.y} r="5" stroke="#15393d" stroke-width="2" fill={color}/>
          <path transform={'translate('+(b.x-t*Math.cos(angle))+' '+(b.y-t*Math.sin(angle))+') rotate('+angle*180/Math.PI+')'}
            d="M12 0 -7 -8 -4 0 -7 8Z" stroke="#15393d" stroke-width="1.6" fill={color}/>
        </g>;
      })}
      {labels.map(({x,y},i)=>{
        const d=day.districts[i]!;
        if(lens==="Wealth"){
          const height=72*Math.max(0,d.wealth)/peak;
          return <g><rect x={x-8} y={y-height} width="16" height={height} fill="#ffd675" stroke="#524324" stroke-width="2"/>
            <rect x={x-8} y={y-height-3} width="16" height="4" fill="#ffffcd"/></g>;
        }
        if(lens==="Wake" && d.awake!==null)
          return <circle cx={x} cy={y-10} r="13" fill={d.awake?"#ffd065":"#344552"} stroke="white" stroke-width="3"/>;
      })}
    </svg>
    {labels.map(({x,y},i)=>{
      const d=day.districts[i]!, id=identity(i);
      const hasLink=flows.some(e => e.to===i || e.from===i);
      const fade=(lens==="Designs" || trade) && flows.length && !hasLink;
      const label=lens==="Wealth" ? compact(d.wealth) : lens==="Wake" ? d.awake===null ? "?" : d.awake?"Awake":"Asleep" : id.nickname;
      const grew = pin && countBuildings(d)>countBuildings(pin.districts[i]!);
      return <button key={i} style={{left:x+"px",top:(y+52*unit*scale)+"px","--swatch":id.baseHex,"--size":labelStep}}
        class={'ri-tag'+(seat===i?' selected':'')+(fade?' faded':'')+(dots && seat!==i?' dot':'')}
        aria-pressed={seat===i} aria-label={'Inspect '+id.nickname} title={id.nickname+' · '+run.seats[i]+' · Wealth '+fmt(d.wealth)}
        onClick={()=>select(seat===i ? null:i)}>
        <i/>{dots && seat!==i ? i+1 : label}{grew && <b>+</b>}
      </button>;
    })}
    {!!day.castle && !dimmed && <div class="ri-citadel" style={{left:screen({x:640,y:400}).x+"px",top:screen({x:640,y:481}).y+"px"}}>Citadel · {day.castle}</div>}
    <div class="ri-controls">
      <button onClick={lighting} title={night?"Daylight":"Dusk"} aria-label={night?"Daylight":"Dusk"}><Icon id={night?"Day":"Dusk"}/></button>
      <button onClick={()=>zoom(1.35)} aria-label="Zoom in"><Icon id="Plus"/></button>
      <button onClick={()=>zoom(1/1.35)} aria-label="Zoom out"><Icon id="Minus"/></button>
      <button onClick={()=>move(fit)} aria-label="Recenter city"><Icon id="Fit"/></button>
    </div>
    <div class="ri-legend">{legend[lens]}</div>
  </div>;
}
