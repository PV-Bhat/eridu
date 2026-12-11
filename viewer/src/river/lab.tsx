import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { compact, download, fmt } from "./model";
import { Icon } from "./map";
import { comparisonCsv, continuations, end, growthWindows, localSeries, matches, metrics, value, type Metric, type Series } from "./compare";
import "./river.css";
import "./lab.css";

const query=new URLSearchParams(location.search);
const colors=["#006f70","#b14e23"];
function show(v:number | null,m:Metric) {
  return v===null ? "—" : fmt(v)+(m==="Multiple"?"×":"");
}
function Pace({rows,choose,a,b}:{rows:Series[];choose:(s:Series)=>void;a:Series;b:Series}) {
  const max=Math.max(...rows.map(end));
  const [detail,describe]=useState("");
  const windows=useMemo(()=>rows.map(s=>growthWindows(s)),[rows]);
  return <section class="ri-pace">
    <h2>{a.start===100?"Which machines kept growing?":"How did growth change?"}</h2>
    <p>Each strip shows one run. Color compares average daily gain in each ten-day interval with that run’s first ten days. The last interval can be shorter. Select a row to change A.</p>
    <div class="ri-scale">
      {["< 0","0–0.5×","0.5–0.9×","0.9–1.1×","1.1–2×","≥ 2×","No ratio"].map((k,i)=>
        <span><i class={"pace-"+i}/>{k}</span>)}
    </div>
    <div class="ri-probe">{detail || "Hover a strip to read the interval. Blank space follows the last recorded day."}</div>
    <div class="ri-strips">
      {rows.map((s,i)=><button key={s.id} aria-pressed={a===s} class={b===s?"ri-b":""} onClick={()=>choose(s)}
        onFocus={()=>describe(s.id+" · D"+s.start+"–"+end(s)+" · "+fmt(s.scores.at(-1)!)+" final score")}>
        <span>{s.id}</span><div>{windows[i]!.map(({from,to,relative:r,pace})=>
          <i class={"pace-"+(r===null?6:r<0?0:r<.5?1:r<.9?2:r<1.1?3:r<2?4:5)}
            style={{width:100*(to-from)/Math.max(1,max-s.start)+"%"}}
            onPointerEnter={()=>describe(s.id+" · D"+from+"–"+to+" · "+fmt(pace)+"/day · "+show(r,"Multiple"))}/>)}</div>
      </button>)}
    </div>
  </section>;
}

function Bench({rows,local,offline}:{rows:Series[];local:boolean;offline:boolean}) {
  const initialA=rows.find(s=>!local && s.id===(query.get("a")||"sol-castle-n3-01"))??rows[0]!;
  const initialB=rows.find(s=>s!==initialA && !local && s.id===(query.get("b")||"neon-castle-n3-01"))??
    rows.find(s=>matches(initialA,s))??rows.find(s=>s!==initialA)!;
  const [a,setA]=useState(initialA), [b,setB]=useState(initialB);
  const [metric,measure]=useState<Metric>(local?"Score":metrics.find(m=>m===query.get("metric"))??"Multiple");
  const choices:Metric[]=local && rows.some(r=>r.compute) ? [...metrics,"Compute surplus"] : metrics;
  const [cursor,seek]=useState(!local && Number.isInteger(Number(query.get("at"))) && query.has("at") ? Number(query.get("at")) : Math.min(end(a),end(b)));
  const [copied,copy]=useState(false);
  const start=a.start, last=Math.max(end(a),end(b)), overlap=Math.min(end(a),end(b));
  const day=Math.max(start,Math.min(last,cursor));
  const same=matches(a,b);
  const selectA=(s:Series)=>{
    const next=matches(s,b) ? b : rows.find(r=>matches(s,r))??(s===b?a:b);
    setA(s);
    setB(next);
    seek(Math.min(end(s),end(next)));
  };
  const path=useMemo(()=>{
    const series=[a,b].map(s=>s.scores.map((_,i)=>value(s,i+s.start,metric)));
    const all=series.flat().filter((v):v is number=>v!==null);
    const low=Math.min(0,...all), high=Math.max(0,...all);
    const range=high-low||1;
    const px=(d:number)=>(d-start)/Math.max(1,last-start);
    const py=(v:number)=>1-(v-low)/range;
    const lines=series.map(vs=>vs.flatMap((v,i)=>v===null ? [] : [px(i+start)*1000+","+py(v)*265]).join(" "));
    return {px,py,lines,low,range};
  },[a,b,metric]);
  useEffect(()=>{
    if(!local && !offline)history.replaceState(null,"","?"+new URLSearchParams({lab:"1",a:a.id,b:b.id,metric,at:String(day)}));
  },[local,offline,a,b,metric,day]);
  const x=path.px(day)*100;
  const first=value(a,day,metric), second=value(b,day,metric);
  const options=rows.filter(s=>s!==a).sort((l,r)=>+matches(a,r)-+matches(a,l));
  const share=async()=>{
    try{await navigator.clipboard.writeText(location.href);copy(true);setTimeout(()=>copy(false),1800);}
    catch{window.prompt("Copy comparison link",location.href);}
  };
  return <div class="ri-research">
    <section>
      <small>{local?"Local observer exports · Unverified":"Castle v11 · Act II · Zero model calls"}</small>
      <h1>{local?"Compare your runs":"After the agents leave"}</h1>
      <p>{local ? "These files stay in this tab. The comparison uses recorded days from each export." :
        "On day 100 the models leave. Only their policies keep running. Compare two economies on the same day and follow the gap."}</p>
      <div class="ri-pair">{[a,b].map((s,i)=>
        <div style={{"--series":colors[i]}}>
          <label>{i?"B":"A"}
            <select aria-label={i?"Run B":"Run A"} value={s.id} onChange={e=>{
              const r=rows.find(t=>t.id===e.currentTarget.value)!;
              if(!i)selectA(r);else{setB(r);seek(Math.min(end(a),end(r)));}
            }}>{(i?options:rows).map(r=><option key={r.id} value={r.id}>{r.id}{i && matches(a,r)?" · matched":""}</option>)}</select>
          </label>
          <div class="ri-current"><strong>{show(value(s,day,metric),metric)}</strong><span>D{day>end(s)?end(s)+" end":day}</span></div>
          <p>{s.model} · N = {s.seats} · Seed {s.seed}</p>
          {!local && <small>{s.id}</small>}
          <p title={s.rules}>Rules {s.rules.slice(0,10)} · Pin {s.pin}</p>
        </div>)}</div>
      <p class={"ri-matching"+(same?"":" warning")}>{same?"Same seed, agent count and rules hash.":"Different or unknown "+[a.seed!==b.seed||a.seed==="unknown"?"seeds":"",a.seats!==b.seats?"agent counts":"",a.rules!==b.rules||a.rules==="unknown"?"rules":""].filter(Boolean).join(", ")+". Treat as exploratory."} One pair cannot establish a model effect.</p>
      <div class="ri-measures">{choices.map(m=><button aria-pressed={m===metric} onClick={()=>measure(m)}>{m}</button>)}</div>
      {local && a.compute && b.compute && first!==null && first===second && metric==="Score" &&
        <p>Same score today. Compute surplus is {fmt(a.compute[day-start]!)} for A and {fmt(b.compute[day-start]!)} for B.</p>}
      <div class="ri-graph">
        {[0,1,2,3,4].map(t=>{
          const v=path.low+path.range*t/4;
          return <div class="ri-axis" style={{bottom:t*25+"%"}}><span>{compact(v)}{metric==="Multiple"?"×":""}</span></div>;
        })}
        {last>overlap && <div class="ri-censored" style={{left:path.px(overlap)*100+"%"}}/>}
        <svg viewBox="0 0 1000 265" preserveAspectRatio="none" width="100%" height="100%">
          {path.lines.map((line,i)=><polyline points={line} fill="none" stroke={colors[i]}
            stroke-width="3" vector-effect="non-scaling-stroke" stroke-dasharray={i?"7 3":undefined}/>)}
        </svg>
        <div class="ri-cursor" style={{left:x+"%"}}/>
        {[first,second].map((v,i)=>v!==null && <i style={{left:x+"%",top:path.py(v)*100+"%",background:colors[i]}}/>)}
        <input aria-label="Comparison day" type="range" min={start} max={last} value={day}
          onInput={e=>seek(+e.currentTarget.value)}/>
      </div>
      <div class="ri-days"><span>D{start}</span><b>Day {day}</b><span>D{last}</span></div>
      <div class="ri-explainer">
        <b>{first!==null && second!==null?"A − B  "+show(first-second,metric):day>overlap?"Outside shared days":"No common value"}</b>
        <button onClick={()=>seek(overlap)}>Last shared day · D{overlap}</button>
      </div>
      <p>{metric==="Compute surplus"?"Compute surplus is the separate balance reported by the observer. An incomplete series is unavailable.":
        metric==="Multiple"?"Score divided by the run’s starting score at D"+start+". Nonpositive baselines have no multiple.":
        metric==="Daily gain"?"Daily gain is the score change since the preceding recorded day.":
        metric==="Per agent"?"Score divided by the original agent count. Compute budgets can differ.":"Raw settlement scores as recorded."}
        {overlap<last && " Hatching starts where one series ends. Missing observations stay blank."}</p>
      <div class="ri-lab-actions">
        <button class="ri-primary" onClick={()=>download("eridu-pair.csv",comparisonCsv(a,b))}><Icon id="Download"/>Paired CSV</button>
        {!local && !offline && <button onClick={share}><Icon id="Link"/>{copied?"Copied":"Share comparison"}</button>}
      </div>
    </section>
    <Pace rows={rows} a={a} b={b} choose={selectA}/>
  </div>;
}

export function Lab({archive}:{archive?:string}) {
  const offline=archive!==undefined;
  const [rows,setRows]=useState<Series[]>([]);
  const [files,loadFiles]=useState<Series[]>([]);
  const [revision,refresh]=useState(0);
  const [error,fail]=useState("");
  const [meta,describe]=useState("");
  const picker=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    const ctrl=new AbortController();
    async function readArchive() {
      if(archive!==undefined)return JSON.parse(archive);
      const res=await fetch(import.meta.env.BASE_URL+"corpus/eridu-v11-corpus.json",{signal:ctrl.signal});
      if(!res.ok)throw Error("Corpus HTTP "+res.status);
      return res.json();
    }
    readArchive().then(doc=>{
      if(ctrl.signal.aborted)return;
      const runs=continuations(doc);
      describe(runs.length+" continuations from "+doc.runs.length+" runs · "+(doc.runs.length-runs.length)+" without Act II · Series SHA-256 "+doc.fullSeriesSha256.slice(0,12));
      setRows(runs);
    }).catch(e=>{if(!ctrl.signal.aborted)fail(String(e));});
    return ()=>ctrl.abort();
  },[archive]);
  const open=async(list:File[])=>{
    try{
      if(list.length<2 || list.reduce((n,f)=>n+f.size,0)>64*1024*1024)throw Error("Select at least two .river.json files, up to 64 MiB total.");
      const next:Series[]=[];
      for(const f of list)next.push(localSeries(JSON.parse(await f.text())));
      if(new Set(next.map(s=>s.id)).size!==next.length)throw Error("Each observer run needs a distinct run id.");
      fail("");refresh(n=>n+1);loadFiles(next);
      if(!offline)history.replaceState(null,"","?lab=1");
    }catch(e){fail(String(e));}
  };
  return <div class="ri-app ri-lab">
    <header class="ri-header">
      {offline ? <><strong class="ri-offline-brand">ERiDU</strong> Offline benchmark lab</> : <>
        <a class="ri-logo" href="?">ERiDU</a><a href="?"><Icon id="Back"/>River Atlas</a>
        <nav><a href="?panel=findings">Findings ↗</a></nav>
      </>}
    </header>
    <div class="ri-lab-bar">
      <span>{files.length?files.length+" local series":meta}</span>
      {files.length>0 && <button onClick={()=>loadFiles([])}>Show archive</button>}
      <details>
        <summary>Run a benchmark</summary>
        <p>From the repository root with Python dependencies and Node installed, run</p>
        <code>python tools/river_benchmark.py</code>
        <p>This plays Steward and StewardMachine on the same castle seed with no model calls. Select both .river.json files from runs/river-benchmark below.</p>
      </details>
      <button onClick={()=>picker.current?.click()}><Icon id="Plus"/>Compare local runs</button>
      <input hidden ref={picker} type="file" accept=".json" multiple onChange={e=>{
        void open(Array.from(e.currentTarget.files??[]));e.currentTarget.value="";
      }}/>
    </div>
    {error && <p role="alert">{error}</p>}
    {files.length ? <Bench key={revision} rows={files} local offline={offline}/> :
      rows.length ? <Bench rows={rows} local={false} offline={offline}/> : !error && <p>Loading continuations…</p>}
  </div>;
}
