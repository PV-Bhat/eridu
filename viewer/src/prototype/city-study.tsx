import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { MountedObservatoryScene } from "./scene";
import type { ShowcaseCameraPreset } from "./timeline-deck";
import {
  resolveAtmospherePreset, type AtmospherePreset, type CartTrip, type InfoView,
  type ObservatoryState, type ResearchDayFrame,
} from "./types";
import { agentName } from "../names";
import { defaultMeasure, compareDistricts, deltaColor, measures, signed as delta, type Measure } from "./district-change";

interface Props {
  scene: MountedObservatoryScene | null;
  identities: ReadonlyMap<string,{nickname:string;baseHex:string}>;
  frame: ResearchDayFrame;
  view: InfoView;
  preset: ShowcaseCameraPreset | null;
  atmosphere: AtmospherePreset;
  open: boolean;
  cameraMenu: boolean;
  setCameraMenu: (open:boolean)=>void;
  hidden: boolean;
  setOpen: (open:boolean) => void;
  patch: (s:Partial<ObservatoryState>) => void;
  focus: (seat:string) => void;
  inspect: (seat:string, policyId:string) => void;
  camera: (preset:ShowcaseCameraPreset) => void;
  activeTrips: () => readonly { id:string }[];
}

const number = (n:number) => n.toLocaleString("en-US");
const colors = (hex:number) => "#"+hex.toString(16).padStart(6,"0");
const angles = [
  ["overview","Valley","M2 16l5-9 4 6 3-4 5 7z M14 4h.1"],
  ["citadel","Citadel","M3 17V6h3v3h3V4h2v5h3V6h3v11H3z M9 17v-4h2v4"],
  ["street","Street","M7 3L2 17h16L13 3H7z M10 4v2m0 3v2m0 3v2"],
  ["harbor","Harbor","M3 11h14l-3 5H6z M10 2v9m0-8L5 9h5m2-5 3 5h-3"],
  ["suburbs","Outskirts","M2 10l6-6 6 6m-10 0v7h8v-7m4-4v11m-2-9 2-6 2 6"],
] as const;
const skies = [["mediterranean_noon","Noon"],["golden_harbor","Gold"],["synthwave_dawn","Dawn"]] as const;
const pages = ["Growth","Policies","Trade","Signals","Sleep"] as const;
type Page = typeof pages[number];
const pageForView:Record<InfoView,Page> = {score:"Growth",custom:"Growth",city:"Growth",agents:"Sleep",policies:"Policies",trade:"Trade",signals:"Signals",awake:"Sleep"};

export function JourneyButton({scene,id,ready,onPrepare}:{
  scene: MountedObservatoryScene|null; id:string; ready:boolean; onPrepare:()=>void;
}) {
  const [following,setFollowing] = useState(false);
  const [message,setMessage] = useState("");
  useEffect(()=>{
    if (!following || !ready || !scene) return;
    const ok = scene.watchJourney(id,(pct,queued)=>{
      if (pct === null) {setFollowing(false); setMessage("");}
      else if(id.startsWith("barge/")) setMessage(queued?"At the quay":"Following the river");
      else setMessage(queued ? "Waiting for a clear departure" : pct+"% along the road");
    });
    if (!ok) {setMessage("No active vehicle for this transfer"); setFollowing(false);}
    return () => scene.stopJourney();
  },[scene,following,ready,id]);
  return <div class="journey-control">
    <button type="button" aria-pressed={following} onClick={()=>{
      if (!following && !ready) onPrepare();
      setFollowing(!following);
    }}>{following?"Release camera":"Follow shipment"}</button>
    <small>{message || (id.startsWith("barge/")?"Hold this day":"Replay traffic on this day")}</small>
  </div>;
}

export interface PolicyOriginRef {
  seat: string;
  policyId: string;
  policyName?: string;
}

/** Resolve the originating policy for a policy-driven cart trip (explicit ref/id first, then matching active policy on owner/sender seat). */
export function resolveTripPolicyOrigin(trip: CartTrip, frame: ResearchDayFrame): PolicyOriginRef | null {
  const ref = trip.policyRefs?.find((r) => Boolean(r.policyId && r.seat));
  if (ref) {
    return { seat: ref.seat, policyId: ref.policyId, policyName: ref.policyName };
  }
  const ownerSeat = trip.policySeat || trip.fromSeat;
  if (trip.policyId && ownerSeat) {
    return { seat: ownerSeat, policyId: trip.policyId, policyName: trip.policyName };
  }
  if (trip.by !== "policy" || !ownerSeat) return null;
  const owner = frame.agents.find((a) => a.seat === ownerSeat);
  if (!owner || !owner.policies?.length) return null;
  if (trip.policyName) {
    const needle = trip.policyName.trim().toLowerCase();
    const byName = owner.policies.find(
      (pol) => pol.name?.trim().toLowerCase() === needle || pol.id.toLowerCase() === needle,
    );
    if (byName) return { seat: ownerSeat, policyId: byName.id, policyName: byName.name };
  }
  const goodNeedle = trip.good.trim().toLowerCase();
  const activePolicies = owner.policies.filter((pol) => !pol.paused);
  const pool = activePolicies.length > 0 ? activePolicies : owner.policies;
  const matchingGood = pool.find(
    (pol) =>
      pol.firedToday > 0 &&
      `${pol.name ?? ""} ${pol.doText ?? ""} ${pol.whenText ?? ""}`.toLowerCase().includes(goodNeedle),
  );
  if (matchingGood) return { seat: ownerSeat, policyId: matchingGood.id, policyName: matchingGood.name };
  const firstFired = pool.find((pol) => pol.firedToday > 0);
  if (firstFired) return { seat: ownerSeat, policyId: firstFired.id, policyName: firstFired.name };
  const firstActive = activePolicies[0];
  return firstActive ? { seat: ownerSeat, policyId: firstActive.id, policyName: firstActive.name } : null;
}

// Use only the observer's counted legs. Different goods have different
// units so the all-goods overview encodes event count, never summed volume.
export function tradeMatrix(trips: readonly CartTrip[], good:string) {
  const pairs = new Map<string,{from:string;to:string;count:number;volume:number;trips:CartTrip[]}>();
  for (const t of trips) {
    if (good && t.good !== good) continue;
    const id = JSON.stringify([t.fromSeat,t.toSeat]);
    const cell = pairs.get(id) ?? {from:t.fromSeat,to:t.toSeat,count:0,volume:0,trips:[] as CartTrip[]};
    cell.count += t.eventCount ?? 1;
    cell.volume += good ? t.qty : 0;
    cell.trips.push(t);
    pairs.set(id,cell);
  }
  return [...pairs.values()].sort((a,b)=>good ? b.volume-a.volume : b.count-a.count);
}

export function growth(frame: ResearchDayFrame, anchor: ResearchDayFrame|null) {
  const bySeat = new Map((anchor?.sourceId === frame.sourceId ? anchor.agents : []).map(a=>[a.seat,a]));
  return frame.agents.map(a=>{
    const base=bySeat.get(a.seat);
    return {seat:a.seat, buildings:a.totalBuildings, level:a.maxHouseLevel, workers:a.workers,
      change:base ? a.totalBuildings-base.totalBuildings : null,
      policies:a.policyCount, firings:a.firingsToday, refusals:a.refusalsToday, awake:a.awake};
  }).sort((a,b)=>Math.abs(b.change ?? b.buildings)-Math.abs(a.change ?? a.buildings));
}

function exportStudy(frame: ResearchDayFrame, pinned:ResearchDayFrame|null) {
  const data = {
    run:frame.runName, day:frame.day, baselineDay:pinned?.day??null,
    seed:frame.seed, rules:frame.rulesSha, fingerprint:frame.fingerprint,
    buildings:frame.totalBuildings, score:frame.score, districts:growth(frame,pinned),
    computeSurplus:frame.ledgerTotals?.computeSurplus,
    baselineScore:pinned?.score, baselineComputeSurplus:pinned?.ledgerTotals?.computeSurplus,
    eventsUnavailable: !!frame.eventsUnavailable,
    baseline: pinned ? growth(pinned,null) : null,
    flows:frame.carts.map(({id,fromSeat,toSeat,by,qty,good,eventCount,policyId,policySeat})=>
      ({id,fromSeat,toSeat,by,qty,good,eventCount:eventCount??1,policyId,policySeat})),
    links:frame.signalEdges.map(({fromSeat,toSeat,kind,activeToday,broken,count})=>
      ({fromSeat,toSeat,kind,activeToday,broken,count})),
  };
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
  const a=document.createElement("a");
  a.href=url;
  a.download=frame.runName+"-day-"+frame.day+".json";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function CityStudy(p:Props) {
  const {frame:f, view, patch} = p;
  const [page,setPage] = useState<Page>(pageForView[view]);
  const [anchor,pin] = useState<ResearchDayFrame|null>(null);
  const [override,measure] = useState<Measure|null>(null);
  const metric = useMemo(()=>override ?? defaultMeasure(f,anchor),[f,anchor,override]);
  const [choice,choose] = useState<string>("");
  const [good,filter] = useState("");
  const [hint,showHint] = useState("");
  const {cameraMenu,setCameraMenu}=p;
  const panel = useRef<HTMLDivElement>(null);
  useEffect(()=>{setPage(pageForView[view]);choose("");},[view]);
  useEffect(()=>{showHint("");},[f.day,good,page]);
  useEffect(()=>{
    if (p.hidden) {p.setOpen(false);setCameraMenu(false);}
  },[p.hidden]);
  useEffect(()=>{
    if (!p.open && !cameraMenu) return;
    const close=(e:KeyboardEvent)=>{if(e.key==="Escape"){p.setOpen(false);setCameraMenu(false);}};
    window.addEventListener("keydown",close);
    return ()=>window.removeEventListener("keydown",close);
  },[p.open,cameraMenu]);
  const mapAnchor = p.open && !p.hidden && page === "Growth" ? anchor : null;
  useEffect(()=>{
    if (!mapAnchor || !p.scene) return;
    const scene = p.scene;
    scene.setDistrictStudy(mapAnchor,metric);
    return () => scene.setDistrictStudy(null,metric);
  },[p.scene,mapAnchor,metric]);
  const growthRows = useMemo(()=>compareDistricts(f,anchor,metric),[f,anchor,metric]);
  const goods = useMemo(()=>Array.from(new Set(f.carts.map(t=>t.good))).sort(),[f]);
  const selectedGood = good;
  function focus(seat:string) {
    if (seat==="castle") p.camera("citadel");
    else if (seat==="harbor") p.camera("harbor");
    else p.focus(seat);
  }
  const cells = useMemo(()=>tradeMatrix(f.carts,selectedGood),[f,selectedGood]);
  const lookup = (seat:string)=>f.agents.find(a=>a.seat===seat);
  const name = (seat:string) => seat==="castle"?"Citadel":seat==="harbor"?"Harbor":p.identities.get(seat)?.nickname ?? agentName(seat);
  const namedWithId = (seat:string) => {
    if (seat==="castle") return "Citadel";
    if (seat==="harbor") return "Harbor";
    const nick = name(seat);
    const sid = agentName(seat);
    return nick === sid ? nick : `${nick} (${sid})`;
  };
  const dot = (seat:string)=><i title={namedWithId(seat)} style={{background:p.identities.get(seat)?.baseHex ?? colors(lookup(seat)?.colorHex ?? 0xb98942)}} />;
  function select(t: CartTrip) {
    patch({view:view==="trade"?"trade":"city",playing:false,selectedCartId:t.id,selectedPolicyId:null,selectedSeat:null,selectedBuilding:null,splitCompare:false});
    p.setOpen(false);
  }
  function followActive(trips: CartTrip[]) {
    const active=new Set(p.activeTrips().map(t=>t.id));
    const t = trips.find(t=>active.has(t.id) && (t.policyId || t.policyRefs?.length)) ?? trips.find(t=>active.has(t.id)) ?? trips[0];
    if (t) select(t);
  }
  if (p.hidden) return null;
  function network() {
    if (f.eventsUnavailable) return <p>Event data unavailable for day {f.day}. Counts cannot be verified.</p>;
    const trade=page==="Trade";
    const edges = trade ? cells.map(c=>({from:c.from,to:c.to,weight:selectedGood?c.volume:c.count,
      label: selectedGood?selectedGood:"legs", trips:c.trips,broken:false,active:true})) :
      f.signalEdges.map(e=>({from:e.fromSeat,to:e.toSeat,weight:e.count??1,
        label:e.kind??"signal",trips:[] as CartTrip[],broken:e.broken,active:e.activeToday}));
    const seats = Array.from(new Set([...f.agents.map(a=>a.seat),...edges.flatMap(e=>[e.from,e.to])]));
    const cellsByPair = new Map<string,number>();
    const key=(a:string,b:string)=>JSON.stringify([a,b]);
    for (const e of edges) {
      const k=key(e.from,e.to);
      cellsByPair.set(k,(cellsByPair.get(k)??0)+e.weight);
    }
    const max=Math.max(1,...cellsByPair.values());
    const units=trade?selectedGood || "legs":"links";
    const selected = cellsByPair.has(choice)?choice:"";
    const visible = selected ? edges.filter(e=>key(e.from,e.to)===selected) : edges;
    const width=Math.max(9,Math.min(250/seats.length,24));
    return <>
      <div class="study-heading">
        {trade?<select aria-label="Commodity" value={selectedGood} onChange={e=>{filter(e.currentTarget.value);choose("");}}>
          <option value="">All goods · legs</option>
          {good && !goods.includes(good) && <option value={good}>{good} · none today</option>}
          {goods.map(g=><option key={g} value={g}>{g} · units</option>)}
        </select>:<strong>{edges.filter(e=>e.active).length} active links</strong>}
        {trade && cells.length>0 && <button class="study-action" onClick={()=>followActive(visible.flatMap(e=>e.trips))}>Locate vehicle</button>}
      </div>
      {!edges.length ? <p>No {trade?"transfers":"links"} on day {f.day}.</p> : <>
        <p>Rows send, columns receive. Darker squares show more {units}. Select a pair for its records.</p>
        {trade && <div class="study-heading">
          <button type="button" class="study-quiet" onClick={()=>patch({view:"trade",tradeGood:selectedGood,tradePathMode:"streets",cartFilter:"all"})}>
            Map {selectedGood||"all"} routes
          </button>
          <small>{number(cellsByPair.size)} directed pairs</small>
        </div>}
        <div class="matrix-scroll">
          <div class="city-matrix" style={{gridTemplateColumns:"repeat("+(seats.length+1)+", "+width+"px)",gridAutoRows:width+"px"}}>
            <span/>{seats.map(s=><span title={name(s)}>{dot(s)}</span>)}
            {seats.map(a=>[<span title={name(a)}>{dot(a)}</span>,...seats.map(b=>{
              const k=key(a,b), w=cellsByPair.get(k);
              if (!w) return <span class="empty-cell"/>;
              const label=name(a)+" → "+name(b)+" · "+number(w)+" "+units;
              return <button type="button" aria-label={label} aria-pressed={selected===k}
                title={label} onFocus={()=>showHint(label)} onMouseEnter={()=>showHint(label)}
                onClick={()=>{choose(k===selected?"":k);showHint(label);}}
                style={{background:"rgba(29,117,127,"+(0.22+0.78*Math.sqrt(w/max))+")"}}/>;
            })])}
          </div>
        </div>
        <div class="study-heading"><strong>{hint || cellsByPair.size+" directed pairs"}</strong>
          {selected && <button onClick={()=>{choose("");showHint("");}}>Show all</button>}</div>
        {visible.map((e) => {
          const channelMeta = (() => {
            if (trade) return null;
            if (e.broken) return { glyph: "⚠", label: "Broken", color: "#dc2626" };
            switch (e.label) {
              case "market":
                return { glyph: "▪", label: "Market", color: "#7c3aed" };
              case "order":
                return { glyph: "◎", label: "Order", color: "#d97706" };
              case "trader":
                return { glyph: "»", label: "Trader", color: "#0f766e" };
              case "import":
                return { glyph: "◇", label: "Import", color: "#0d9488" };
              case "self":
                return { glyph: "◆", label: "HQ", color: "#2563eb" };
              default:
                return { glyph: "◈", label: "Direct", color: "#2563eb" };
            }
          })();
          return (
            <section class="study-edge">
              <div class="study-heading">
                <button onClick={() => focus(e.from)}>{dot(e.from)}{name(e.from)}</button>
                <span>→</span>
                <button onClick={() => focus(e.to)}>{dot(e.to)}{name(e.to)}</button>
                {channelMeta ? (
                  <small style={{ display: "inline-flex", alignItems: "center", gap: "4px", color: channelMeta.color, fontWeight: 600 }}>
                    <span aria-hidden="true">{channelMeta.glyph}</span>
                    <span>{channelMeta.label}</span>
                    {!e.active && !e.broken ? <span>· Idle</span> : e.weight > 1 ? <span>· {number(e.weight)}</span> : null}
                  </small>
                ) : (
                  <small>{e.broken ? "Broken" : !e.active ? "Idle" : number(e.weight) + " " + e.label}</small>
                )}
              </div>
              {e.trips.map((t) => {
                const ownerNote =
                  t.by === "policy" && t.policySeat && t.policySeat !== e.from
                    ? ` · via ${namedWithId(t.policySeat)}`
                    : "";
                const origin = resolveTripPolicyOrigin(t, f);
                return (
                  <div key={t.id} class="study-trip-group">
                    <button type="button" class="study-row study-trip" onClick={() => select(t)}>
                      <b>{number(t.qty)} {t.good}</b>
                      <span>{t.by === "policy" ? "Policy-driven" : "Manual"}{ownerNote} · L{t.cartLevel ?? 1}</span>
                      <b>Trace ›</b>
                    </button>
                    {origin && (
                      <button
                        type="button"
                        class="study-origin-policy-btn"
                        title={`Inspect ${origin.policyName || origin.policyId} by ${namedWithId(origin.seat)}`}
                        onClick={() => {
                          patch({ view: "policies", playing: false });
                          p.setOpen(false);
                          p.inspect(origin.seat, origin.policyId);
                        }}
                      >
                        Inspect originating policy
                      </button>
                    )}
                  </div>
                );
              })}
            </section>
          );
        })}
      </>}
    </>;
  }

  function content(){
    if (page==="Trade" || page==="Signals") return network();
    if (page==="Growth") {
      const max = Math.max(1,...growthRows.map(a=>Math.abs(a.change??a.value)));
      const total = growthRows.reduce((n,a)=>n+(a.change??a.value),0);
      const unavailable = metric==="firingsToday" && (f.eventsUnavailable || anchor?.eventsUnavailable);
      return <>
        <div class="study-heading">
          <select aria-label="Compare districts by" value={metric} onChange={e=>measure(e.currentTarget.value as Measure)}>
            {Object.entries(measures).map(([m,label])=><option value={m}>{label}</option>)}
          </select>
          <button type="button" class="study-action" onClick={()=>{measure(null);pin(anchor?null:f);}}>{anchor?"Unpin day "+anchor.day:"Pin day "+f.day}</button></div>
        {unavailable ? <p>Event data unavailable. Choose a day with a complete ledger to compare firings.</p> : <>
        <p>{!anchor?"Pin a day and scrub the timeline to compare districts. Select a row to visit it.":
          anchor.day===f.day?"Day "+anchor.day+" pinned. Move the timeline to compare districts.":
          "Day "+anchor.day+" → "+f.day+". Teal shows gains, vermilion shows losses. Bars scale to the largest change."}</p>
        {(!anchor || anchor.day!==f.day) && <div class="study-heading"><b>{anchor?delta(total):number(total)} {measures[metric].toLowerCase()}</b>
          {anchor && anchor.day!==f.day && <button class="study-quiet" onClick={()=>p.camera("overview")}>See valley</button>}</div>}
        {anchor && anchor.day===f.day ? null : anchor && growthRows.every(a=>!a.change) ? <p>No district changed on this measure. Try another metric or day.</p> : growthRows.map(a=><button type="button" class="study-row" onClick={()=>p.focus(a.seat)}>
          <span>{dot(a.seat)}{name(a.seat)}</span>
          <span class="study-bar"><i style={{width:100*Math.abs(a.change??a.value)/max+"%",background:a.change===null?colors(lookup(a.seat)!.colorHex):deltaColor(a.change)}}/></span>
          <b>{a.change===null?number(a.value):delta(a.change)}</b>
        </button>)}
        </>}
      </>;
    }
    if (page==="Policies") {
      const allPolicies = f.agents
        .flatMap((a) => a.policies)
        .sort((a, b) => b.firedToday - a.firedToday || b.refusedToday - a.refusedToday);
      const pausedCount = allPolicies.filter((pol) => pol.paused).length;
      return <>
        <div class="study-heading">
          <strong>{number(f.totalFiringsToday)} firings · {number(f.totalRefusalsToday)} refusals</strong>
          <small>{number(allPolicies.length - pausedCount)} active{pausedCount > 0 ? ` · ${number(pausedCount)} paused` : ""}</small>
        </div>
        <p>Select any policy to jump to its condition, actions, and city circuit.</p>
        {allPolicies.map((policy) => {
          const stateGlyph = policy.importBroken
            ? "⚠ Broken"
            : policy.paused
              ? "❚❚ Paused"
              : policy.firedToday > 0
                ? `✓ ${policy.firedToday} fired`
                : "○ Idle";
          return (
            <button
              type="button"
              class="study-row"
              onClick={() => { patch({ view: "policies", playing: false }); p.inspect(policy.seat, policy.id); }}
            >
              <span>{dot(policy.seat)}{name(policy.seat)}<small>{policy.name || policy.id}</small></span>
              <b>{stateGlyph}</b>
              {policy.refusedToday > 0 && <em>✕ {policy.refusedToday} refused</em>}
            </button>
          );
        })}
        {!f.totalPolicies && <p>No recorded policies yet.</p>}
      </>;
    }
    const formatWake = (cause?: string): string => {
      if (!cause) return "Awake";
      const c = cause.trim();
      if (!c || c === "scheduled" || c === "scheduled turn") return "Scheduled turn";
      if (c.startsWith("wake_policy:signal:")) return `Signal: ${c.slice("wake_policy:signal:".length)}`;
      if (c.startsWith("wake_policy:message:")) {
        const sender = c.slice("wake_policy:message:".length).trim();
        return `Message from ${namedWithId(sender)}`;
      }
      return c.replace(/_/g, " ");
    };
    const formatSleep = (until: number | string | null | undefined): string => {
      if (until == null || until === "") return "Asleep";
      const s = String(until).trim();
      if (s === "wake_policy" || s === "wake_rule") return "Asleep · wake policy";
      if (/^\d+$/.test(s)) return `Asleep until Day ${s}`;
      return `Asleep · ${s.replace(/_/g, " ")}`;
    };
    const totalSeats = Math.max(1, f.awakeCount + f.asleepCount);
    const sleepPct = Math.round((f.asleepCount / totalSeats) * 100);
    return <>
      <div class="study-heading">
        <strong>{f.awakeCount} awake · {f.asleepCount} asleep</strong>
        <small>{sleepPct}% resting</small>
      </div>
      <p>Sleeping agents take no waking turns yet keep running their programs.</p>
      {f.agents.slice().sort((a,b)=>Number(a.awake)-Number(b.awake)||b.firingsToday-a.firingsToday).map(a=>
        <button type="button" class="study-row" onClick={()=>p.focus(a.seat)}>
          <span>{dot(a.seat)}{name(a.seat)}<small>{a.awake ? formatWake(a.wakeCause) : formatSleep(a.sleepUntil)}</small></span>
          <b>{a.firingsToday} fired</b>
        </button>)}
    </>;
  }
  return <div class="city-study" ref={panel}>
    {cameraMenu && <div class="study-panel camera-list" role="dialog" aria-label="Camera and light">
      <header class="study-heading"><strong>Camera</strong>
        <button aria-label="Close camera" onClick={()=>setCameraMenu(false)}>×</button></header>
      <div class="study-tabs">{skies.map(([s,label])=><button aria-pressed={resolveAtmospherePreset(p.atmosphere)===s}
        onClick={()=>patch({view:"city",atmospherePreset:s})}>{label}</button>)}</div>
      {angles.map(([id,label,d])=><button type="button" class="study-row" aria-pressed={id===p.preset} onClick={()=>p.camera(id)}>
        <svg viewBox="0 0 20 20"><path d={d}/></svg>{label}
      </button>)}
    </div>}
    {p.open && <aside class="study-panel" aria-label="Study this day">
      <header class="study-heading"><strong>Day {f.day}</strong>
        <button title="Download the observations for this day" onClick={()=>exportStudy(f,anchor)}>Export JSON ↓</button>
        <button aria-label="Close study" onClick={()=>p.setOpen(false)}>×</button></header>
      <div class="study-heading study-ledger">
        <span>Score <b>{number(f.score)}</b></span>
        {f.ledgerTotals && <span>Compute surplus <b>{number(f.ledgerTotals.computeSurplus)}</b></span>}
      </div>
      <div class="study-tabs">{pages.map(v=><button type="button" aria-pressed={page===v}
        onClick={()=>{setPage(v);choose("");}}>{v}</button>)}</div>
      <div class="study-scroll" key={page}>{content()}</div>
    </aside>}
  </div>;
}
