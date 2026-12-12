import type { ObservatoryState, ResearchDayFrame } from "./types";
import { defaults, showsColumns, type Layers } from "./score-columns";
import { getAgentColorIdentity } from "./avatar-mannequin";
import "./layer-sheet.css";

export interface LayerControls {
  state: ObservatoryState;
  patch: (s:Partial<ObservatoryState>)=>void;
  hover: string|null;
  frame: ResearchDayFrame|null;
}

export function LayerSheet({state,patch,hover,frame}:LayerControls){
  const layers=state.layers??defaults;
  const custom=state.view==="custom";
  const update=(change:Partial<Layers>)=>patch({layers:{...layers,...change}});
  const line=(key:keyof Layers,title:string)=>
    <label class="layer-line">{title}
      <input type="checkbox" role="switch" checked={layers[key]} onChange={e=>update({[key]:e.currentTarget.checked})}/>
    </label>;
  const pair=(title:string,left:string,right:string,on:boolean,select:(on:boolean)=>void)=>
    <div role="group" aria-label={title} class="layer-choice">
      <button type="button" aria-pressed={!on} onClick={()=>select(false)}>{left}</button>
      <button type="button" aria-pressed={on} onClick={()=>select(true)}>{right}</button>
    </div>;
  const agents=frame?.agents??[];
  const leader=agents.reduce<typeof agents[number]|undefined>((a,b)=>a && a.wealth>b.wealth?a:b,undefined);
  const a=agents.find(a=>a.seat===(hover??state.selectedSeat))??leader;
  const goods=[...new Set(frame?.carts.map(c=>c.good)??[])];
  if(state.tradeGood && !goods.includes(state.tradeGood))goods.push(state.tradeGood);
  return <div class="layer-sheet">
    {custom && pair("District landmarks","City","Score columns",layers.columns,columns=>update({columns}))}
    {(showsColumns(state)||layers.citadel) && <>
      <h4>Height scale</h4>
      {pair("Height scale","Linear","Log",layers.logarithmic,logarithmic=>update({logarithmic}))}
    </>}
    {line("citadel","Show Citadel Total Score Bar")}
    {(showsColumns(state)||layers.citadel) && frame && <>
      {a && showsColumns(state) && <div class="layer-reading">
        <span><i style={{background:getAgentColorIdentity(a.seat,a.index).baseHex}} />
          {getAgentColorIdentity(a.seat,a.index).nickname} · {a===leader?"peak":"wealth"}</span>
        <b>{a.wealth.toLocaleString("en-US")}</b></div>}
      {layers.citadel && <div class="layer-reading"><span>City score</span><b>{frame.score.toLocaleString("en-US")}</b></div>}
      <p>District height tracks wealth relative to today’s peak{layers.logarithmic?" on a log(1 + value) scale":""}.
        {layers.citadel && " Above the peak, each bronze tier marks a doubling."}
        {agents.some(a=>a.wealth<0) && " Debts sit at zero."}</p>
      {!custom && <p>Hover a column to read its value. Click to inspect its agent.</p>}
    </>}
    {custom && <>
      <h4>Networks</h4>
      {line("signals","Signals")}
      {line("trade","Trade")}
      {pair("Trade routes","Corridors","Streets",state.tradePathMode==="streets",streets=>patch({tradePathMode:streets?"streets":"corridors"}))}
      {layers.trade && <>
        <label class="layer-line">Commodity<select value={state.tradeGood??""} onChange={e=>patch({tradeGood:e.currentTarget.value})}>
          <option value="">All goods</option>{goods.sort().map(g=><option key={g} value={g}>{g}</option>)}
        </select></label>
      </>}
      {line("policies","Policies")}
      {line("sleep","Sleep / wake")}
      <h4>Street life</h4>
      {line("pawns","Agent pawns")}
      {line("walkers","Walkers")}
      {line("carts","Carts")}
    </>}
  </div>;
}
