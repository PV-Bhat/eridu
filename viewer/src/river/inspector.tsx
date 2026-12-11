import { useMemo } from "preact/hooks";
import { Icon, identity, name } from "./map";
import { change, compact, countBuildings, fmt, leader, wealthShare, type Day, type Lens, type River } from "./model";

interface Props {
  run: River; day: Day; seat: number | null; lens: Lens;
  select: (i: number | null) => void; go: (d: number) => void; pin?: Day;
}

function numbers(d: Day, i: number | null) {
  const members=i===null ? d.districts : [d.districts[i]!];
  return [
    i===null ? d.score : members[0]!.wealth,
    members.reduce((a,s)=>a+countBuildings(s),0),
    members.reduce((a,s)=>a+s.workers,0),
    members.some(s=>s.awake===null) ? null : members.filter(s=>s.awake).length,
  ];
}

export function Inspector({ run, day:d, seat, lens, select, go, pin }: Props) {
  const agent=seat!==null ? d.districts[seat]! : null;
  const previous=pin ?? run.days[d.day-2];
  const base=previous && numbers(previous,seat);
  const values=numbers(d,seat);
  const measure=seat===null ? "City score" : "Seat wealth";
  const peer=(i:number)=><button class="ri-inline" onClick={()=>select(i)}><i style={{background:identity(i).baseHex}}/>{name(i)}</button>;
  const ties=(t:{from:number;to:number})=>seat===null || seat===t.from || seat===t.to;
  const trades=d.trades?.filter(ties);
  const towers=d.towers.filter(ties);
  const copies=towers.filter(t=>t.adopted);
  const l=leader(d), share=wealthShare(d,l);
  const order=d.districts.map((s,i)=>({ ...s,i })).sort((a,b)=>b.wealth-a.wealth);
  const max=Math.max(1,...order.map(s=>Math.abs(s.wealth)));
  const total=d.districts.reduce((sum,s)=>sum+(s.fired??0),0);
  const diff=base ? values[0]!-base[0]! : null;
  const series=useMemo(()=>run.days.map(frame=>seat===null ? frame.score : frame.districts[seat]!.wealth),[run,seat]);
  const min=Math.min(...series), spread=Math.max(1,Math.max(...series)-min);
  const path=series.slice(0,d.day).map((v,i)=>(i?"L":"M")+(i*100/Math.max(1,series.length-1))+" "+(34-32*(v-min)/spread)).join(" ");
  return <>
    <div class="ri-subhead">{agent ? "Agent district · "+run.seats[seat!] : "Settlement · "+run.seats.length+" agents"}
      {agent && <button class="ri-inline" onClick={()=>select(null)}>All agents <Icon id="Close"/></button>}
    </div>
    <div class="ri-title">
      {seat!==null && <i style={{background:identity(seat).baseHex}}/>}
      <h1>{seat!==null?name(seat):({City:"City overview",Trade:"Goods in motion",Designs:"Design exchange",Wealth:"Wealth distribution",Wake:"Wake & automation"})[lens]}</h1>
    </div>
    <section class="ri-figures">
      <div class="ri-metric">
        <div><small>{measure}</small><strong>{fmt(values[0]!)}</strong>
          <span class={diff!==null && diff<0?"negative":""}>{diff===null?"First observation":change(diff)+" vs D"+previous!.day}</span></div>
        <svg width="104" height="42" viewBox="0 0 100 38" role="img" aria-label={measure+" through day "+d.day}>
          <path d="M0 36H100" stroke="#cec5af" stroke-dasharray="3 2"/>
          <path d={path} fill="none" stroke="#187571" stroke-width="2.5" stroke-linejoin="round"/>
          <circle cx={(d.day-1)*100/Math.max(1,series.length-1)} cy={34-32*(values[0]!-min)/spread} fill="#187571" r="3.3"/>
        </svg>
      </div>
      <div class="ri-stats">{["Buildings","Workers","Awake"].map((k,j)=>{
        const v=values[j+1], b=base?.[j+1];
        return <div key={k}><small>{k}</small><strong>{v==null?"—":agent && j===2?v?"Yes":"No":fmt(v)}</strong>
          {pin && v!=null && b!=null && <em>{change(v-b)}</em>}</div>;
      })}</div>
    </section>
    {lens==="City" && agent && <>
      <h3>District buildings</h3>
      <div class="ri-stock">{Object.entries(agent.buildings).map(([k,v])=><div key={k}>{k}<b>{fmt(v)}</b></div>)}</div>
      <p>{trades ? trades.length+" peer transfers today" : "No event file"} · {towers.filter(t=>t.to===seat).length} towers here</p>
    </>}
    {(lens==="Wealth" || (lens==="City" && !agent)) && <>
      <h3>Wealth by agent</h3>
      <p>{peer(l)} {share!==null ? "holds "+fmt(share)+"% of seat wealth. An equal split would give each agent "+fmt(100/d.districts.length)+"%." : "has the highest balance. Shares require nonnegative balances."}</p>
      <div class="ri-ranks">{order.map(s=>
        <button key={s.i} onClick={()=>select(s.i===seat ? null : s.i)} aria-pressed={s.i===seat}>
          <span>{name(s.i)}</span><div><i style={{width:100*Math.abs(s.wealth)/max+"%",background:identity(s.i).baseHex}}/></div>
          <b>{compact(s.wealth)}</b>
        </button>)}</div>
      <p class="ri-note">Bars show balance magnitude. City score and seat wealth use different baselines.</p>
    </>}
    {lens==="Trade" && <>
      <h3>Peer transfers · {trades?.length??"—"}</h3>
      <p>Each row records one outbound movement between agents. Harbor sales and public works are excluded.</p>
      {!trades ? <p role="status">Events unavailable for this day.</p> : trades.length===0 ? <p>No matching transfers today.</p> :
        trades.map(t=><div class="ri-record">{peer(t.from)} → {peer(t.to)} <b>{fmt(t.qty)} {t.good}</b></div>)}
    </>}
    {lens==="Designs" && <>
      <h3>{copies.length} copied · {towers.length} linked {towers.length===1?"tower":"towers"}</h3>
      <p>Links trace a standing tower back to its designer. Pick a build day to rewind to that moment.</p>
      {towers.length===0 && <p>No matching towers on this day.</p>}
      {towers.slice().sort((a,b)=>b.built-a.built).map(t=>
        <div class="ri-record"><button onClick={()=>go(t.built)}>D{t.built}</button>{peer(t.from)} {t.adopted?<>→ {peer(t.to)}</>:" designed"}
        <small>{t.design.replace(/^bp-/,"").replace(/-t\d+$/,"").replaceAll("-"," ")} · tier {t.tier}</small></div>)}
    </>}
    {lens==="Wake" && <>
      <h3>Policy firings · {d.trades===null?"unavailable":fmt(total)}</h3>
      <p>Wake status is a snapshot. Firings count policy events across the day, including refused attempts.</p>
      {d.districts.map((s,i)=><div class="ri-record">{peer(i)}<span>{s.awake===null?"Unknown":s.awake?"Awake":"Asleep"}</span><b>{s.fired??"—"} fired</b></div>)}
    </>}
  </>;
}

export function Clock({run,day:d,go,playing,toggle,speed,onSpeed,pin,onPin}:{
  run:River;day:Day;go:(day:number)=>void;playing:boolean;toggle:()=>void;
  speed:number;onSpeed:(n:number)=>void;pin?:Day;onPin:()=>void;
}) {
  const n=run.days.length;
  const position=(day:number)=>(day-1)/Math.max(1,n-1)*100;
  const {path,markers}=useMemo(()=>{
    const scores=run.days.map(day=>day.score);
    const min=Math.min(...scores), spread=Math.max(1,Math.max(...scores)-min);
    return {
      path:scores.map((s,i)=>(i?"L":"M")+position(i+1)*10+" "+(43-40*(s-min)/spread)).join(" "),
      markers:run.days.filter(day=>day.towers.some(t=>t.built===day.day)),
    };
  },[run]);
  return <footer class="ri-clock">
    <div class="ri-action">
      <button class="ri-play" aria-label={playing?"Pause":"Play"} onClick={toggle}>
        <svg width="17" height="17" viewBox="0 0 16 16" fill="currentColor"><path d={playing?"M3 2h3v12H3zm7 0h3v12h-3z":"M3 1l12 7-12 7Z"}/></svg>
      </button>
      <button aria-label="Previous day" disabled={d.day<=1} onClick={()=>go(d.day-1)}><Icon id="Back"/></button>
      <strong>Day {d.day} <span>/ {n}</span></strong>
      <button aria-label="Next day" disabled={d.day===n} onClick={()=>go(d.day+1)}><Icon id="Next"/></button>
      <button title="Change playback speed" onClick={()=>onSpeed(speed===4 ? 1:speed*2)}>{speed}×</button>
      <span class="ri-key">City score {markers.length>0 && <><i/> Tower built</>}</span>
      <button class="ri-pin" aria-pressed={!!pin} onClick={onPin}>{pin?"Clear D"+pin.day:"Pin day"}</button>
    </div>
    <div class="ri-timeline">
      <svg width="100%" height="100%" viewBox="0 0 1000 46" preserveAspectRatio="none" aria-hidden="true">
        <path d={path+" L1000 46 H0Z"} fill="#37898220"/>
        <path d={path} fill="none" stroke="#247769" stroke-width="2" vector-effect="non-scaling-stroke"/>
      </svg>
      {markers.map(t=><i style={{left:position(t.day)+"%"}}/>)}
      <div class="ri-future" style={{left:position(d.day)+"%"}}/>
      {pin && <div class="ri-notch" style={{left:position(pin.day)+"%"}}/>}
      <input type="range" min={1} max={n} value={d.day} onInput={e=>go(+e.currentTarget.value)} aria-label="Replay day"/>
    </div>
    <div class="ri-ticks">{Array.from(new Set([1,...Array.from({length:5},(_,i)=>Math.max(1,Math.round((i+1)*n/5)))])).map(t=>
      <button key={t} onClick={()=>go(t)}>D{t}</button>)}</div>
  </footer>;
}
