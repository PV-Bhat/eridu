import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { districtCsv, download, fieldGuide, fmt, lenses, metro, readRiver, type City, type Lens, type River } from "./model";
import { Clock, Inspector } from "./inspector";
import { Icon, RiverMap } from "./map";
import "./river.css";

const query = new URLSearchParams(location.search);
const base = import.meta.env.BASE_URL;
async function get(path: string, signal: AbortSignal) {
  const res = await fetch(base + path, { signal });
  if (!res.ok) throw Error(path+" returned HTTP "+res.status);
  return res.json();
}

export function Replay({run,city}:{run:River; city?:City}) {
  const max=run.days.length;
  const initial=city ? Number(query.get("day")) : 0;
  const [day,setDay]=useState(Number.isInteger(initial) && initial>=1 && initial<=max ? initial : Math.min(max,156));
  const [seat,select]=useState<number|null>(() => {
    const i=city ? run.seats.indexOf(query.get("seat")??"") : -1;
    return i<0?null:i;
  });
  const [lens,setLens]=useState<Lens>(()=>city && lenses.find(l=>l===query.get("lens")) || "City");
  const [pin,setPin]=useState<number|null>(() => {
    const n=Number(query.get("pin"));
    return city && Number.isInteger(n) && n>=1 && n<=max ? n : null;
  });
  const [playing,play]=useState(false);
  const [night,setNight]=useState(query.get("light")==="dusk");
  const [reframe,resetView]=useState(0);
  const [speed,onSpeed]=useState(1);
  const [step,guide]=useState<number|null>(null);
  const [copied,copy]=useState("");
  const stops=useMemo(()=>fieldGuide(run),[run]);
  const stop=step!==null ? stops[step] : undefined;
  const d=run.days[day-1]!;
  const pinned=pin===null?undefined:run.days[pin-1];
  const go=(n:number)=>{play(false);setDay(Math.max(1,Math.min(max,n)));};
  const toggle=()=>{if(day===max && !playing)setDay(1);play(!playing);};
  const visit=(i:number)=>{
    const s=stops[i];
    if(!s){guide(null);return;}
    setPin(null);
    resetView(v=>v+1);
    guide(i);go(s.day);setLens(s.lens);select(s.seat??null);
  };
  useEffect(()=>{
    if(!playing) return;
    if(day>=max){play(false);return;}
    const timer=setTimeout(()=>setDay(day+1),650/speed);
    return ()=>clearTimeout(timer);
  },[playing,day,speed]);
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(e.altKey || e.ctrlKey || e.metaKey || document.querySelector("dialog[open]") ||
        (e.target as HTMLElement)?.closest?.("input,select,textarea")) return;
      if(e.key===" " && !(e.target as HTMLElement).closest?.("button,a")){e.preventDefault();toggle();}
      if(e.key==="ArrowLeft")go(day-1);
      if(e.key==="ArrowRight")go(day+1);
      if(e.key==="Escape"){select(null);guide(null);}
      const l=lenses[Number(e.key)-1];
      if(l)setLens(l);
    };
    const hide=()=>{if(document.hidden)play(false);};
    document.addEventListener("visibilitychange",hide);
    document.addEventListener("keydown",key);
    return ()=>{document.removeEventListener("keydown",key);document.removeEventListener("visibilitychange",hide);};
  },[playing,day]);
  const search=new URLSearchParams({atlas:city?.slug??"",day:String(day),lens});
  if(seat!==null)search.set("seat",run.seats[seat]!);
  if(pin!==null)search.set("pin",String(pin));
  if(night)search.set("light","dusk");
  useEffect(()=>{
    if(city && !playing)history.replaceState(null,"","?"+search);
  },[city,day,lens,seat,pin,playing,night]);
  const copyLink=async()=>{
    const url=new URL("?"+search,location.href).href;
    try{await navigator.clipboard.writeText(url);copy("Copied");setTimeout(()=>copy(""),2000);}
    catch{window.prompt("Copy this replay link",url);}
  };
  const full=new URLSearchParams({city:city?.slug??"",day:String(day),play:"0"});
  if(seat!==null)full.set("agent",run.seats[seat]!);
  if(lens==="Trade" || lens==="Wake")full.set("view",lens==="Trade"?"trade":"awake");
  const panel=useRef<HTMLElement>(null);
  useEffect(()=>{panel.current?.scrollTo(0,0);},[lens,seat,step]);
  return <>
    <main class="ri-world">
      <RiverMap run={run} day={d} lens={lens} seat={seat} select={select} pin={pinned}
        night={night} lighting={()=>setNight(v=>!v)} playing={playing} reframe={reframe}/>
      <nav class="ri-lenses" aria-label="Map layers">{lenses.map((l,i)=>
        <button key={l} aria-pressed={l===lens} title={l+" ("+(i+1)+")"} onClick={()=>{setLens(l);guide(null);}}>
          <Icon id={l}/>{l}</button>)}</nav>
      <button class="ri-guide" aria-pressed={step!==null} onClick={()=>visit(step===null?0:-1)}><Icon id="Guide"/>{step===null?"Guided tour":"End tour"}</button>
    </main>
    <aside class="ri-panel" ref={panel}>
      {step!==null && stop && <section class="ri-lesson">
        <small>Field guide · {step+1} / {stops.length}</small>
        <h2>{stop.question}</h2><p>{stop.clue}</p>
        <div><button onClick={()=>visit(step)}>Reset D{stop.day}</button>
          <button onClick={()=>visit(step+1)}>{step===stops.length-1?"Finish":"Next stop"} <Icon id="Next"/></button></div>
      </section>}
      {pin && <div class="ri-pinned">Changes vs D{pin} · + marks districts with more buildings</div>}
      <Inspector run={run} day={d} seat={seat} lens={lens} select={select} go={go} pin={pinned}/>
      <section class="ri-source">
        <h3>Run record</h3>
        <p>{city ? city.runMode==="reference" ? "OpenEridu reference simulation. Scripted policies control the agents." : "Self-reported community run." : "Local replay · Unverified. Data stays in this tab."}</p>
        <code>{run.run}</code>
        <p>Seed {run.seed} · Rules <span title={run.rules}>{run.rules.slice(0,12)}</span></p>
        {d.compute!=null && <p>Compute surplus · {fmt(d.compute)}</p>}
        <p>Locations and architecture are illustrative. Counts, balances and links come from observer records.</p>
      </section>
    </aside>
    <div class="ri-export">
      <button title="Export all seat-days" onClick={()=>download("districts.csv",districtCsv(run))}><Icon id="Download"/> CSV</button>
      {city && <button onClick={copyLink}><Icon id="Link"/>{copied||"Share"}</button>}
      {city && <a class="ri-primary" href={"?"+full}><Icon id="Cube"/>3D city ↗</a>}
    </div>
    <Clock run={run} day={d} go={go} playing={playing} toggle={toggle} speed={speed} onSpeed={onSpeed}
      pin={pinned} onPin={()=>setPin(pin===null?day:null)}/>
  </>;
}

export function Atlas() {
  const [cities,setCities]=useState<City[]>([]);
  const [city,setCity]=useState<City>();
  const [run,setRun]=useState<River>();
  const [revision,setRevision]=useState(0);
  const [error,setError]=useState("");
  const [fileError,fileFail]=useState("");
  const chooser=useRef<HTMLDialogElement>(null);
  const request=useRef(new AbortController());
  useEffect(()=>{
    const ctrl=request.current;
    const load=async()=>{
      const list:City[]=(await get("cities/registry.json",ctrl.signal)).cities;
      setCities(list);
      const slug=query.get("atlas") || metro;
      const chosen=list.find(c=>c.slug===slug);
      if(!chosen || !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(slug))throw Error("This city is absent from the public gallery.");
      const r=readRiver(await get("river/"+slug+".json",ctrl.signal));
      if(r.run!==slug || r.days.at(-1)?.score!==chosen.score || r.days.length!==chosen.days ||
          r.seats.length!==chosen.agents || (chosen.seed!=null && r.seed!==String(chosen.seed))) throw Error("City metadata and replay disagree.");
      if(!ctrl.signal.aborted){setCity(chosen);setRun(r);}
    };
    load().catch(e=>{if(!ctrl.signal.aborted)setError(String(e));});
    return ()=>ctrl.abort();
  },[]);
  const openFile=async(file:File)=>{
    try{
      if(file.size>32*1024*1024)throw Error("Replay exceeds the 32 MiB browser limit.");
      const next=readRiver(JSON.parse(await file.text()));
      request.current.abort();
      setRevision(n=>n+1);setCity(undefined);setError("");fileFail("");setRun(next);
      history.replaceState(null,"",location.pathname);
      chooser.current?.close();
    }catch(e){fileFail(String(e));}
  };
  return <div class="ri-app">
    <header class="ri-header">
      <a href="?" class="ri-logo" aria-label="Eridu home">
        <svg width="40" height="38" viewBox="0 0 42 38" fill="none" stroke="#f6c472" stroke-width="2">
          <circle cx="21" cy="12" r="7" fill="#edb45f"/>
          <path d="M1 34h40M4 29h34M7 25h28M11 21h20M3 21l4-1M2 14h5M5 6l4 3M39 21l-4-1m5-6h-5m2-8-4 3"/>
        </svg>ERiDU
      </a>
      <button class="ri-switch" onClick={()=>chooser.current?.showModal()}>
        <span>{city?.title??run?.run??"Choose a city"}</span><Icon id="Down"/>
      </button>
      {run && <span class="ri-kind">{city?city.runMode==="reference"?city.verifiedStatus==="verified_custom_mod"?"Modded reference":"Reference swarm":"Community":"Local file"} · N={run.seats.length}</span>}
      <nav>
        <a href="?prototype=1&studio=1"><Icon id="Plus"/>New run</a>
        <a href="?lab=1"><Icon id="Lab"/>Benchmark lab</a>
      </nav>
    </header>
    {run ? <Replay key={revision} run={run} city={city}/> :
      <section class="ri-loading" role="status">{error||"Drawing the river valley…"}
        {error && <><button onClick={()=>chooser.current?.showModal()}>Open another run</button><a href="?prototype=1">Open 3D Observatory</a></>}</section>}
    <dialog ref={chooser} class="ri-dialog" aria-label="Choose a city">
      <button class="ri-close" aria-label="Close" onClick={()=>chooser.current?.close()}><Icon id="Close"/></button>
      <small>OpenEridu · Public gallery</small><h2>Choose a city</h2>
      {cities.map(c=><a key={c.slug} href={"?atlas="+encodeURIComponent(c.slug)}>
        <span>{c.title}<small>{c.agents} agents · {c.days} days · {c.runMode}</small></span><Icon id="Next"/></a>)}
      <h3>Explore your own observer export</h3>
      <p>From the viewer folder, make a portable file with the command below. Open it here to explore it locally.</p>
      <code>npm run river -- ../runs/NAME/export/observer city.river.json</code>
      <input type="file" aria-label="Open local replay" accept=".json" onChange={e=>{
        const file=e.currentTarget.files?.[0];if(file)void openFile(file);e.currentTarget.value="";
      }}/>
      {fileError && <p role="alert">{fileError}</p>}
      <a href="?panel=archive">All recorded runs & 3D scenes <Icon id="Next"/></a>
    </dialog>
  </div>;
}
