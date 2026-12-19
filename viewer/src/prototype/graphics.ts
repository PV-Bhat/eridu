import {
  ATMOSPHERE_ALIASES,
  ATMOSPHERE_PRESET_IDS,
  DEFAULT_ATMOSPHERE_PRESET,
  resolveAtmospherePreset,
  type AtmospherePreset,
  type ObservatoryState,
} from "./types";

export type BuildingQuality = "light" | "adaptive" | "full";
export type EffectQuality = "off" | "low" | "high" | "ultra";
export interface Graphics {
  buildings: BuildingQuality;
  resolution: "auto" | "75" | "100" | "125" | "150" | "200";
  shadows: "off" | "auto" | "512" | "1024" | "2048" | "4096";
  reflections: EffectQuality;
  contact: EffectQuality;
  bloom: "off" | "soft" | "full";
  haze: "off" | "light" | "natural";
  clouds: boolean;
  smoke: boolean;
  birds: boolean;
  glints: boolean;
  crowds: boolean;
  fountains: boolean;
}

export const standard:Graphics = {
  buildings:"adaptive", resolution:"auto", shadows:"auto", reflections:"high",
  contact:"high", bloom:"soft", haze:"natural", clouds:true, smoke:true,
  birds:true, glints:true, crowds:true, fountains:true,
};
export const presets = {
  performance:{graphics:{...standard,buildings:"light",resolution:"75",shadows:"512",
    reflections:"off",contact:"low",bloom:"off",haze:"light",clouds:false,birds:false,glints:false},
    renderDistance:"balanced",livingCity:true},
  balanced:{graphics:standard,renderDistance:"far",livingCity:true},
  maximum:{graphics:{...standard,buildings:"full",resolution:"200",shadows:"4096",
    reflections:"ultra",contact:"ultra",bloom:"full"},renderDistance:"ultra",livingCity:true},
  studio:{graphics:{...standard,buildings:"adaptive",resolution:"150",shadows:"2048",
    reflections:"high",contact:"high",bloom:"soft",haze:"natural"},
    renderDistance:"far",livingCity:true},
  cinema:{graphics:{...standard,buildings:"full",resolution:"200",shadows:"4096",
    reflections:"ultra",contact:"ultra",bloom:"soft",haze:"natural"},
    renderDistance:"ultra",livingCity:true},
} as const;
export type Preset = keyof typeof presets;

export function currentPreset(state:ObservatoryState):Preset | undefined {
  const values=state.graphics??standard;
  return (Object.keys(presets) as Preset[]).find(k=>{
    const p=presets[k];
    return state.livingCity!==false && state.renderDistance===p.renderDistance &&
      (Object.keys(standard) as (keyof Graphics)[]).every(key=>p.graphics[key]===values[key]);
  });
}

// Quality is local to the display. Never persist a run, day, selected
// vehicle, camera, research lens or a synthetic preview in this record.
const storageKey="eridu.atlas.display.v1";
const flags=["showLabels","showSpeechBubbles","showAgentPawns","soundFeedback","cinematicLens","livingCity"] as const;
const levels=["off","low","high","ultra"] as const;
function choice<T extends string>(value:unknown,allowed:readonly T[],fallback:T):T {
  return allowed.includes(value as T)?value as T:fallback;
}
export function normalizeGraphics(input:unknown):Graphics {
  const g=(input??{}) as Partial<Graphics>;
  const v:Graphics={...standard,
    buildings:choice(g.buildings,["light","adaptive","full"],standard.buildings),
    shadows:choice(g.shadows,["off","auto","512","1024","2048","4096"],standard.shadows),
    resolution:choice(g.resolution,["auto","75","100","125","150","200"],standard.resolution),
    reflections:choice(g.reflections,levels,standard.reflections),
    contact:choice(g.contact,levels,standard.contact),
    haze:choice(g.haze,["off","light","natural"],standard.haze),
    bloom:choice(g.bloom,["off","soft","full"],standard.bloom),
  };
  for(const k of ["clouds","smoke","birds","glints","crowds","fountains"] as const)
    if(typeof g[k]==="boolean")v[k]=g[k];
  return v;
}
export function restoreDisplay(base:ObservatoryState,search:string,storage?:Pick<Storage,"getItem">) {
  try {
    const raw=(storage??localStorage).getItem(storageKey);
    if(!raw)return base;
    const saved=JSON.parse(raw);
    const result={...base,graphics:normalizeGraphics(saved.graphics)};
    result.renderDistance=choice(saved.renderDistance,["near","balanced","far","ultra"] as const,base.renderDistance??"far");
    const query=new URLSearchParams(search);
    if(!query.has("sky")) {
      const allowedSkies: readonly AtmospherePreset[] = [
        ...ATMOSPHERE_PRESET_IDS,
        ...(Object.keys(ATMOSPHERE_ALIASES) as Array<keyof typeof ATMOSPHERE_ALIASES>),
      ];
      const picked = choice(
        saved.atmospherePreset,
        allowedSkies,
        base.atmospherePreset ?? DEFAULT_ATMOSPHERE_PRESET,
      );
      result.atmospherePreset = resolveAtmospherePreset(picked);
    }
    const keys:Partial<Record<typeof flags[number],string>>={showLabels:"labels",showSpeechBubbles:"bubbles",showAgentPawns:"pawns"};
    for(const k of flags)if(typeof saved[k]==="boolean" && !query.has(keys[k]??k))result[k]=saved[k];
    return result;
  } catch {return base;}
}
export function storeDisplay(state:ObservatoryState,storage?:Pick<Storage,"setItem">) {
  try {
    const {graphics,renderDistance,atmospherePreset}=state;
    const data:Partial<ObservatoryState>={graphics,renderDistance,atmospherePreset};
    for(const k of flags)if(typeof state[k]==="boolean")data[k]=state[k];
    (storage??localStorage).setItem(storageKey,JSON.stringify(data));
    return true;
  } catch {return false;}
}

// Render scale is relative to CSS pixels. Bound total frame-buffer memory
// even when a window moves from a small panel to a large high-DPI screen (capped at 8.3M px / 3840x2160).
export function pixelRatio(mode:Graphics["resolution"],automatic:number,w:number,h:number,maxSize:number) {
  const requested=mode==="auto"?automatic:Number(mode)/100;
  return Math.min(requested,maxSize/Math.max(1,w,h),Math.sqrt(8_300_000/Math.max(1,w*h)));
}

// Remove only progressively smaller trim, never switch the whole district
// at once. The stable variation avoids synchronized rows and the overlap
// prevents flicker when nudging the camera around a boundary.
export function parcelBand(distanceSq:number,range:number,radius:number,slot:number,previous:number):number {
  const offset=1+(((slot*73)%101)-50)*.002;
  const near=radius+range*offset*(previous===1?1.09:1);
  if(distanceSq<=near*near)return 1;
  const mid=radius+range*2.15*offset*(previous===2?1.08:1);
  return distanceSq<=mid*mid?2:3;
}
