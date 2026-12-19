import type { ComponentChildren } from "preact";
import { useState, useEffect, useRef } from "preact/hooks";
import { currentPreset, presets, standard, type Graphics, type Preset } from "./graphics";
import type { ObservatoryState } from "./types";
import { AtmosphereSelector } from "./ui/atmosphere-selector";
import { atmospherePalette } from "./living-city";
import "./display-settings.css";

interface Props {
  state:ObservatoryState;
  patch:(s:Partial<ObservatoryState>)=>void;
  saved:boolean;
  weather: { clouds?: number; haze?: number };
  setWeather: (value: Props["weather"]) => void;
  canvas:HTMLCanvasElement|null;
  close:()=>void;
  getFps?:()=>number;
  children:ComponentChildren;
}

function Choices<T extends string>({name,options,value,select}:{
  name:string;options:readonly (readonly [T,string])[];value:T|undefined;select:(v:T)=>void;
}){
  return <div class="display-choices" role="group" aria-label={name}>
    {options.map(([id,text])=><button type="button" key={id} aria-pressed={id===value}
      onClick={()=>select(id)}>{text}</button>)}
  </div>;
}

const effects=[["off","Off"],["low","Low"],["high","High"],["ultra","Ultra"]] as const;
const activity=[
  ["crowds","Street crowds & riders"],["fountains","Fountain spray"],
  ["smoke","Chimney smoke"],["birds","Birds"],["glints","Sun motes & glints"],["clouds","Cloud shadows"],
] as const;
const descriptions={
  adaptive:"Keeps the original roofs and façades. Fine trim recedes gradually with distance.",
  full:"Locks the original models at every zoom. Dense cities can run slower.",
  light:"Locks lightweight models at every zoom. Landmarks keep their distinctive shapes.",
};

export function DisplaySettings({state,patch,close,canvas,weather,setWeather,saved,getFps,children}:Props){
  const { clouds, haze } = weather;
  const [page,setPage]=useState<"graphics"|"world"|"more">("graphics");
  const [dimensions,setDimensions]=useState("");
  const [slowAtMaximum,setSlowAtMaximum]=useState(false);
  const lowFpsSinceRef=useRef<number|null>(null);
  const g=state.graphics??standard;
  const preset=currentPreset(state);

  useEffect(()=>{
    if(!canvas)return;
    const update=()=>{
      const cssW=canvas.clientWidth||window.innerWidth||1;
      const pct=Math.max(1,Math.round((canvas.width/cssW)*100));
      setDimensions(`Rendering ${canvas.width} × ${canvas.height} at ${pct}%`);
    };
    update();
    const observer=new MutationObserver(update);
    observer.observe(canvas,{attributes:true,attributeFilter:["width","height"]});
    const ro=typeof ResizeObserver!=="undefined"?new ResizeObserver(update):null;
    ro?.observe(canvas);
    window.addEventListener("resize",update);
    return ()=>{
      observer.disconnect();
      ro?.disconnect();
      window.removeEventListener("resize",update);
    };
  },[canvas,g.resolution]);

  useEffect(()=>{
    if(preset!=="maximum" || !getFps){
      lowFpsSinceRef.current=null;
      setSlowAtMaximum(false);
      return;
    }
    const tick=()=>{
      const fps=getFps();
      if(fps>0 && fps<20){
        const now=performance.now();
        if(lowFpsSinceRef.current==null)lowFpsSinceRef.current=now;
        else if(now-lowFpsSinceRef.current>=3000)setSlowAtMaximum(true);
      } else {
        lowFpsSinceRef.current=null;
        setSlowAtMaximum(false);
      }
    };
    tick();
    const id=window.setInterval(tick,500);
    return ()=>window.clearInterval(id);
  },[preset,getFps]);

  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{
      if(e.key==="Escape"){
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener("keydown",onKey,true);
    return ()=>document.removeEventListener("keydown",onKey,true);
  },[close]);

  const change=(p:Partial<Graphics>)=>patch({graphics:{...g,...p}});
  const pick=<K extends "resolution"|"shadows"|"reflections"|"contact"|"bloom"|"haze">(
    key:K,label:string,options:readonly (readonly [Graphics[K],string])[]
  )=><label class="display-row"><span>{label}</span>
    <select aria-label={label} value={g[key]} onChange={e=>change({[key]:e.currentTarget.value})}>
      {options.map(([id,name])=><option key={id} value={id}>{name}</option>)}
    </select>
  </label>;
  return <aside class="eridu-rail-popover display-settings" aria-label="Display settings">
    <header class="eridu-pop-head"><h3>Display</h3>
      <button type="button" class="eridu-pop-close" aria-label="Close display settings" onClick={close}><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.5"/></svg></button>
    </header>
    <Choices name="Display sections" value={page} select={setPage}
      options={[[ "graphics","Graphics"],["world","World"],["more","More"]]}/>
    <div key={page} class="display-body">
    {page==="graphics" ? <>
      <h4>Quality {preset===undefined && <small>Custom</small>}</h4>
      <Choices<Preset> name="Quality preset" value={preset} select={p=>patch(presets[p])}
        options={[["performance","Performance"],["balanced","Balanced"],["maximum","Maximum"]]}/>
      {slowAtMaximum && preset==="maximum" && (
        <div class="display-slow-note" role="status">
          <span>Running slowly at maximum quality</span>
          <button type="button" onClick={()=>patch(presets.balanced)}>Use balanced quality</button>
        </div>
      )}
      <h4>Building detail</h4>
      <Choices name="Building detail" value={g.buildings} select={buildings=>change({buildings})}
        options={[["light","Light"],["adaptive","Adaptive"],["full","Full"]]}/>
      <p>{descriptions[g.buildings]}</p>
      <div class="display-rule"/>
      {pick("resolution","Render scale",[["auto","Auto"],["75","75%"],["100","100%"],["125","125%"],["150","150%"],["200","200%"]])}
      <label class="display-row"><span>View distance</span>
        <select aria-label="View distance" value={state.renderDistance??"far"} onChange={e=>patch({renderDistance:e.currentTarget.value as ObservatoryState["renderDistance"]})}>
          <option value="near">Near</option><option value="balanced">Balanced</option>
          <option value="far">Far</option><option value="ultra">Ultra</option>
        </select>
      </label>
      {pick("shadows","Sun shadows",[["off","Off"],["auto","Auto"],["512","512"],["1024","1,024"],["2048","2,048"],["4096","4,096"]])}
      {pick("contact","Contact shading",effects)}
      {pick("reflections","Water reflections",effects)}
      {pick("bloom","Bloom",[["off","Off"],["soft","Soft"],["full","Full"]])}
      {pick("haze","Sea haze",[["off","Off"],["light","Subtle"],["natural","Natural"]])}
      <div class="display-rule"/>
      <label class="display-row"><span>Tilt-shift diorama</span>
        <input type="checkbox" checked={!!state.cinematicLens} onChange={e=>patch({cinematicLens:e.currentTarget.checked})}/>
      </label>
      <p>For photos. Keeps the center in focus and softens the edges.</p>
    </> : page==="world" ? <>
      <h4>Atmosphere <small>{atmospherePalette(state.atmospherePreset).label}</small></h4>
      <AtmosphereSelector value={state.atmospherePreset} showSliders clouds={clouds} haze={haze}
        onChange={id=>{
          setWeather({});
          patch({atmospherePreset:id as ObservatoryState["atmospherePreset"]});
        }}
        onCloudsChange={n=>setWeather({...weather,clouds:n})}
        onHazeChange={n=>setWeather({...weather,haze:n})}/>
      <h4>Activity</h4>
      <label class="display-row"><strong>Living city</strong>
        <input type="checkbox" checked={state.livingCity!==false} onChange={e=>patch({livingCity:e.currentTarget.checked})}/>
      </label>
      {activity.map(([k,label])=><label key={k} class="display-row">
        <span>{label}</span><input type="checkbox" disabled={state.livingCity===false} checked={g[k]}
          onChange={e=>change({[k]:e.currentTarget.checked})}/>
      </label>)}
      <p>These effects illustrate the city. Recorded shipments and research data stay available.</p>
    </> : children}
    </div>
    <footer><span>{saved?"Saved in this browser":"Session only · storage unavailable"}</span>
      <span>{dimensions}</span></footer>
  </aside>;
}
