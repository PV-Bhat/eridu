import { describe,expect,it } from "vitest";
import { readFileSync } from "node:fs";
import type { CorpusRunRecord } from "./brand";
import { matched,paceCells } from "./pace-plate";
import { defaultMeasure } from "./district-change";
import type { ResearchDayFrame } from "./types";

describe("Findings and pinned days",()=>{
  const runs:CorpusRunRecord[]=JSON.parse(readFileSync("../docs/eridu-v11-corpus.json","utf8")).runs;
  it("uses only complete windows through each recorded end",()=>{
    const rows=runs.filter(r=>r.afterlife);
    expect(rows).toHaveLength(76);
    expect(rows.filter(r=>r.afterlife!.lastDay<400)).toHaveLength(2);
    for(const r of rows) {
      const cells=paceCells(r);
      expect(cells).toHaveLength(30);
      expect(cells.filter(Boolean)).toHaveLength(Math.floor((r.afterlife!.lastDay-100)/10));
      if(cells[0]!.gain>0)expect(cells[0]!.relative).toBe(1);
    }
  });
  it("never matches missing seeds, different populations or common hash prefixes",()=>{
    const a=runs.find(r=>!!r.seed && !!r.rules_sha256)!;
    const b={...a,name:"peer"};
    expect(matched(a,b)).toBe(true);
    expect(matched(a,a)).toBe(false);
    expect(matched({...a,seed:null},{...b,seed:null})).toBe(false);
    expect(matched(a,{...b,n:a.n+1})).toBe(false);
    expect(matched(a,{...b,rules_sha256:a.rules_sha256!.slice(0,8)+"0".repeat(56)})).toBe(false);
  });
  it("skips missing firing records and respects changed building counts",()=>{
    const frame=(day:number,totalBuildings:number,eventsUnavailable=false)=>({
      day,sourceId:"test",agents:[{seat:"s",totalBuildings,wealth:day,firingsToday:day}],eventsUnavailable,
    }) as unknown as ResearchDayFrame;
    expect(defaultMeasure(frame(99,10),frame(100,10))).toBe("firingsToday");
    expect(defaultMeasure(frame(99,10,true),frame(100,10))).toBe("wealth");
    expect(defaultMeasure(frame(99,9),frame(100,10))).toBe("totalBuildings");
  });
});
