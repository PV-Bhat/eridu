import { useEffect, useMemo, useState } from "preact/hooks";
import { canonicalCorpusFullSeriesString, type CorpusRunRecord } from "./brand";
import "./pace-plate.css";

type Run=CorpusRunRecord;
const format=(n:number)=>n.toLocaleString("en-US",{maximumFractionDigits:1});

export function matched(a: Run,b: Run) {
  return a.name!==b.name && a.n===b.n && a.n>0 &&
    !!a.seed?.trim() && a.seed!=="unknown" && a.seed===b.seed &&
    !!a.rules_sha256 && /^[0-9a-f]{64}$/.test(a.rules_sha256) && a.rules_sha256===b.rules_sha256;
}

// Fixed, complete ten-day windows only. A partial interval is censored,
// including the tail of a verified stall. Never carry forward a final value.
export function paceCells(r: Run) {
  const a=r.afterlife;
  if (!a || a.series[0]?.[1]!==r.score || a.series.at(-1)?.[0]!==a.lastDay ||
    a.series.at(-1)?.[1]!==a.lastScore ||
    !a.series.every(([d,v],i)=>d===100+i && Number.isSafeInteger(v))) throw Error("Inconsistent daily series for "+r.name);
  const base=(a.series[10]?.[1] ?? r.score)-r.score;
  return Array.from({length:30},(_,i)=>{
    const from=i*10, end=a.series[from+10];
    if (!end) return null;
    const gain=end[1]-a.series[from]![1];
    return {gain,relative:base>0 ? gain/base : null};
  });
}

async function archive(url:string,signal:AbortSignal) {
  const response=await fetch(url,{signal});
  if (!response.ok) throw Error("Archive unavailable ("+response.status+")");
  const corpus=await response.json();
  const runs:Run[]=corpus.runs;
  const rows=runs.filter(r=>r.afterlife);
  if (rows.length!==corpus.totalContinuations || rows.length===0 || new Set(rows.map(r=>r.name)).size!==rows.length)
    throw Error("Incomplete continuation catalog");
  if (crypto.subtle) {
    const bytes=new TextEncoder().encode(canonicalCorpusFullSeriesString(runs));
    const hash=await crypto.subtle.digest("SHA-256",bytes);
    if (Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("")!==corpus.fullSeriesSha256)
      throw Error("Continuation checksum mismatch");
  }
  return rows.sort((a,b)=>a.n-b.n || a.name.localeCompare(b.name)).map(run=>({run,cells:paceCells(run)}));
}

export function PacePlate({url,active,cohort}:{url:string;active?:string|null;cohort:string}) {
  const [data,setData]=useState<Awaited<ReturnType<typeof archive>>>([]);
  const [error,setError]=useState("");
  const [selected,select]=useState(active);
  const [peer,setPeer]=useState("");
  const [windowIndex,setWindowIndex]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    archive(url,controller.signal).then(rows=>{if(!controller.signal.aborted)setData(rows);})
      .catch(e=>{if(!controller.signal.aborted)setError(String(e));});
    return ()=>controller.abort();
  },[url]);
  const rows=useMemo(()=>data.filter(({run:r})=>cohort==="all" || (r.rules_sha256?.slice(0,8) ?? "untagged")===cohort),[data,cohort]);
  const current=rows.find(r=>r.run.name===selected) ?? rows[0];
  if (!current) return <p role="status">{error || (data.length?"No archived continuations for this rules cohort.":"Reading archived continuations…")}</p>;
  const peers=rows.filter(r=>matched(r.run,current.run));
  const other=peers.find(r=>r.run.name===peer) ?? peers[0];
  const pinned=other?[current,other]:[current];
  const ordered=[...pinned,...rows.filter(row=>!pinned.includes(row))];
  const start=100+10*windowIndex;
  return <div class="pace-plate">
    <h3>Figure 4 · Machine pace</h3>
    <p>{rows.length} of {data.length} pinned v11 corpus continuations shown below. The header includes local runs.</p>
    <p>Each stripe compares ten days of score gain with that run’s first ten machine days. Day 400 includes settlement.</p>
    <div class="pace-controls">
      <label>Run <select value={current.run.name} onChange={e=>{select(e.currentTarget.value);setPeer("");}}>
        {rows.map(({run})=><option value={run.name}>{run.name}</option>)}
      </select></label>
      {other ? <label>Compare <select value={other.run.name} onChange={e=>setPeer(e.currentTarget.value)}>
        {peers.map(({run})=><option value={run.name}>{run.name}</option>)}
      </select></label> : <strong>No matched peer</strong>}
      <span title={current.run.rules_sha256 ?? "No recorded hash"}>{other?"Matched · ":""}Seed {current.run.seed ?? "unknown"} · N={current.run.n} · Rules {current.run.rules_sha256?.slice(0,8) ?? "unknown"}</span>
    </div>
    <label class="pace-range">Days {start}–{start+10}
      <input type="range" min="0" max="29" value={windowIndex} aria-label="Ten-day window" onInput={e=>setWindowIndex(Number(e.currentTarget.value))}/>
    </label>
    {[current,other].map(r=>{
      if(!r)return null;
      const c=r.cells[windowIndex];
      return <div class="pace-detail"><strong>{r.run.name}</strong>
        <span>{c ? format(c.gain/10)+" / day" : "Recorded to day "+r.run.afterlife!.lastDay}</span>
        <span>{c ? c.relative===null?"No positive baseline":c.relative.toFixed(2)+"× initial pace" : "Window censored"}</span>
      </div>;
    })}
    <div class="pace-key">
      <span class="slower">Slower</span><span>Initial pace</span><span class="faster">Faster</span>
      <span><i class="censored"/> Unobserved tail</span><span>— No positive baseline</span>
    </div>
    <div class="pace-list">
      <div class="pace-line pace-axis"><span>Run · N</span><span>100</span><span>200</span><span>300</span><span>400</span><span>Last day</span></div>
      {ordered.map(({run,cells},index)=>
        <button key={run.name} type="button" class="pace-line" aria-pressed={current.run.name===run.name}
          data-pinned={index<pinned.length} data-boundary={index===pinned.length-1}
          style={index<pinned.length?{top:(index+1)*22+"px"}:undefined}
          data-pair={other?.run.name===run.name} onClick={()=>{select(run.name);setPeer("");}}>
          <span>{run.name} · {run.n}</span>
          {cells.map((c,i)=>{
            const ratio=c?.relative;
            const intensity=ratio==null?0:Math.min(96,Math.abs(Math.log2(Math.max(.01,ratio)))*55+9);
            const tone=(ratio ?? 1)>=1?"var(--primary)":"var(--accent-warm)";
            return <i class={c?"":"censored"} data-cursor={i===windowIndex}
              style={ratio==null?undefined:{background:"color-mix(in srgb,"+tone+" "+intensity+"%,var(--surface))"}}
              title={"Days "+(100+i*10)+"–"+(110+i*10)+" · "+(c?format(c.gain/10)+" per day":"Window censored")}
              onClick={()=>setWindowIndex(i)}>{c && ratio==null?"–":""}</i>;
          })}
          <span title={run.afterlife!.stallVerified?"Verified stall":"Last recorded day"}>{run.afterlife!.lastDay}{run.afterlife!.stallVerified?" *":""}</span>
        </button>)}
    </div>
    <p>* Verified stall. Hatching starts at the first incomplete interval. Matching requires the same recorded seed, agent count and full rules hash. Matches alone do not establish causality.</p>
  </div>;
}
