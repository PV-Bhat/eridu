import { describe, it, expect } from "vitest";
import { DEFAULT_OBSERVATORY_STATE as base } from "../src/prototype/types";
import { currentPreset, normalizeGraphics, parcelBand, pixelRatio, presets, restoreDisplay, standard, storeDisplay } from "../src/prototype/graphics";

describe("Viewer display preferences",()=>{
  it("round trips all locks and quality levels without carrying observation state",()=>{
    for(const preset of Object.values(presets)){
      let raw="";
      const storage={getItem:()=>raw,setItem:(_:string,s:string)=>{raw=s;}};
      const state={...base,...preset,sourceId:"private-run",day:17,selectedSeat:"Sage",cinematicLens:true};
      expect(storeDisplay(state,storage)).toBe(true);
      expect(raw).not.toContain("private-run");
      expect(raw).not.toContain("Sage");
      const next=restoreDisplay(base,"",storage);
      expect(next.graphics).toEqual(preset.graphics);
      expect(next.day).toBe(base.day);
      expect(next.cinematicLens).toBe(true);
      expect(currentPreset(next)).toBe(currentPreset(state));
    }
  });
  it("keeps a custom mix, rejects corrupt options and respects shared scene links",()=>{
    const s=restoreDisplay({...base,showLabels:false,atmospherePreset:"cyber_dusk"},"?sky=cyber_dusk&labels=0",
      {getItem:()=>JSON.stringify({graphics:{buildings:"full",shadows:"off",resolution:"900",birds:false},
        showLabels:true,atmospherePreset:"mediterranean"})});
    expect(s.graphics).toEqual({...standard,buildings:"full",shadows:"off",birds:false});
    expect(s.showLabels).toBe(false);
    expect(s.atmospherePreset).toBe("cyber_dusk");
    expect(currentPreset(s)).toBeUndefined();
    expect(normalizeGraphics({haze:17,contact:null,crowds:"yes"})).toEqual(standard);
    expect(restoreDisplay(base,"",{getItem:()=>"{"})).toBe(base);
    expect(storeDisplay(base,{setItem(){throw Error("denied");}})).toBe(false);
  });
  it("limits the actual back buffer at high DPI while allowing 2x at normal sizes",()=>{
    expect(pixelRatio("200",1,1440,900,4096)).toBe(2);
    expect(pixelRatio("auto",1,1440,900,4096)).toBe(1);
    expect(pixelRatio("75",2,1440,900,4096)).toBe(.75);
    expect(pixelRatio("200",1,3840,2160,8192)**2*3840*2160).toBeLessThanOrEqual(12000001);
    expect(pixelRatio("200",1,4096,700,4096)).toBe(1);
  });
  it("stages trim by parcel and resists flicker on both distance boundaries",()=>{
    const band=(d:number,prev:number)=>parcelBand(d*d,100,0,0,prev);
    expect(band(89,0)).toBe(1);
    expect(band(93,1)).toBe(1);
    expect(band(93,2)).toBe(2);
    expect(band(202,2)).toBe(2);
    expect(band(202,3)).toBe(3);
    expect(band(212,2)).toBe(3);
    const row=Array.from({length:50},(_,slot)=>parcelBand(100**2,100,0,slot,0));
    expect(new Set(row)).toEqual(new Set([1,2]));
  });
});
