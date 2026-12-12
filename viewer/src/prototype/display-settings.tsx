import type { ComponentChildren } from "preact";
import { useState, useEffect } from "preact/hooks";
import { currentPreset, presets, standard, type Graphics, type Preset } from "./graphics";
import type { ObservatoryState } from "./types";
import "./display-settings.css";

interface Props {
  state:ObservatoryState;
  patch:(s:Partial<ObservatoryState>)=>void;
  saved:boolean;
  canvas:HTMLCanvasElement|null;
  close:()=>void;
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

export function DisplaySettings({state,patch,close,canvas,saved,children}:Props){
  const [page,setPage]=useState<"graphics"|"world"|"more">("graphics");
  const [dimensions,setDimensions]=useState("");
  useEffect(()=>{
    if(!canvas)return;
    const update=()=>setDimensions(canvas.width+" × "+canvas.height);
    update();
    const observer=new MutationObserver(update);
    observer.observe(canvas,{attributes:true,attributeFilter:["width","height"]});
    return ()=>observer.disconnect();
  },[canvas]);
  const g=state.graphics??standard;
  const change=(p:Partial<Graphics>)=>patch({graphics:{...g,...p}});
  const preset=currentPreset(state);
  const pick=<K extends "resolution"|"shadows"|"reflections"|"contact"|"bloom"|"haze">(
    key:K,label:string,options:readonly (readonly [Graphics[K],string])[]
  )=><label class="display-row"><span>{label}</span>
    <select aria-label={label} value={g[key]} onChange={e=>change({[key]:e.currentTarget.value})}>
      {options.map(([id,name])=><option key={id} value={id}>{name}</option>)}
    </select>
  </label>;
  return <aside class="eridu-rail-popover display-settings" aria-label="Display settings">
    <header class="eridu-pop-head"><h3>Display</h3>
      <button type="button" class="eridu-pop-close" aria-label="Close display settings" onClick={close}>×</button>
    </header>
    <Choices name="Display sections" value={page} select={setPage}
      options={[[ "graphics","Graphics"],["world","World"],["more","More"]]}/>
    <div key={page} class="display-body">
    {page==="graphics" ? <>
      <h4>Quality {preset===undefined && <small>Custom</small>}</h4>
      <Choices<Preset> name="Quality preset" value={preset} select={p=>patch(presets[p])}
        options={[["performance","Performance"],["balanced","Balanced"],["maximum","Maximum"]]}/>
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
      {pick("reflections","River reflections",effects)}
      {pick("bloom","Bloom",[["off","Off"],["soft","Soft"],["full","Full"]])}
      {pick("haze","Valley haze",[["off","Off"],["light","Light"],["natural","Natural"]])}
      <div class="display-rule"/>
      <label class="display-row"><span>Tilt-shift diorama</span>
        <input type="checkbox" checked={!!state.cinematicLens} onChange={e=>patch({cinematicLens:e.currentTarget.checked})}/>
      </label>
      <p>For photos. Keeps the center in focus and softens the edges.</p>
    </> : page==="world" ? <>
      <h4>Light</h4>
      <Choices name="Lighting" value={state.atmospherePreset} select={atmospherePreset=>patch({atmospherePreset})}
        options={[["golden_hour","Golden"],["mediterranean","Noon"],["cyber_dusk","Brass dusk"]]}/>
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
