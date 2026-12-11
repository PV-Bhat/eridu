import {describe,expect,it} from "vitest";
import { comparisonCsv, continuations, growthWindows, matches, value } from "../src/river/compare";
import corpus from "../../docs/eridu-v11-corpus.json?raw";

describe("paired evidence",()=>{
  const doc=JSON.parse(corpus);
  const runs=continuations(doc);
  const sol=runs.find(s=>s.id==="sol-castle-n3-01")!;
  const neon=runs.find(s=>s.id==="neon-castle-n3-01")!;
  it("uses only recorded machine series and explicitly matches rules, N and world",()=>{
    expect(runs).toHaveLength(76);
    expect(matches(sol,neon)).toBe(true);
    expect(matches({...sol,rules:"unknown"},{...neon,rules:"unknown"})).toBe(false);
    for(const delta of [{seed:"2"},{seats:20},{rules:"different"},{id:sol.id}]){
      expect(matches(sol,{...neon,...delta})).toBe(false);
    }
    const wrong=structuredClone(doc);
    wrong.runs[0].afterlife.series[2][0]++;
    expect(()=>continuations(wrong)).toThrow();
  });
  it("never extends an early stop, subtracts from a missing day or divides by a zero baseline",()=>{
    expect(value(neon,163,"Score")).toBe(199232);
    expect(value(neon,163,"Daily gain")).toBe(89);
    expect(value(neon,100,"Daily gain")).toBeNull();
    expect(value(neon,164,"Per agent")).toBeNull();
    expect(value({...sol,scores:[0,1]},101,"Multiple")).toBeNull();
    expect(value(sol,100,"Multiple")).toBe(1);
    expect(value(sol,100,"Per agent")).toBe(132439/3);
    expect(growthWindows(neon).at(-1)).toMatchObject({from:160,to:163,pace:89});
    expect(value(neon,100,"Compute surplus")).toBeNull();
    expect(value({...sol,compute:[0,66]},101,"Compute surplus")).toBe(66);
    expect(comparisonCsv(sol,neon).split("\r\n").at(-1)).toMatch(/,400,,,,,\s*$/);
  });
});
