import {describe,expect,it} from "vitest";
import {getAgentColorIdentity} from "../src/prototype/avatar-mannequin";
import {createScoreColumns,defaults,readLayers,scaled,showsColumns} from "../src/prototype/score-columns";
import {DEFAULT_OBSERVATORY_STATE as base,type ResearchDayFrame} from "../src/prototype/types";
import {hearthSeed} from "../src/prototype/living-city";
import {Matrix4,InstancedMesh} from "three";

describe("The score lens",()=>{
  it("uses a zero baseline and an independent aggregate scale",()=>{
    expect(scaled(5,20,false)).toBe(.25);
    expect(scaled(3,15,true)).toBeCloseTo(.5);
    expect(scaled(-2,10,true)).toBe(0);
    expect(scaled(0,0,false)).toBe(0);
  });
  it("accepts independent combinations and preserves an explicitly empty sheet",()=>{
    const layers=readLayers(new URLSearchParams("layers=signals,trade,policies,citadel,unknown"));
    expect(layers).toMatchObject({signals:true,trade:true,policies:true,citadel:true,columns:false});
    expect(showsColumns({...base,view:"custom",layers})).toBe(false);
    expect(showsColumns({...base,view:"score",layers})).toBe(true);
    expect(Object.values(readLayers(new URLSearchParams("layers="))).some(Boolean)).toBe(false);
    expect(readLayers(new URLSearchParams())).toEqual(defaults);
  });
  it("keeps the correct seats and interpolates without snapping when the order changes",()=>{
    const bars=createScoreColumns();
    const sites=new Map(["a","b","castle"].map((id,i)=>[id,{x:10*i,z:17,width:5}]));
    const state={...base,view:"custom" as const,layers:{...defaults,citadel:true}};
    const frame={sourceId:"test",agents:[{seat:"a",wealth:20,colorHex:1,index:0},{seat:"b",wealth:5,colorHex:2,index:1}],
      agentCount:2,score:25} as ResearchDayFrame;
    bars.update(frame,state,sites);
    expect(bars.markers.size).toBe(3);
    const first=bars.markers.get("b")!.height;
    expect(first).toBe(bars.markers.get("a")!.height/4);
    expect(bars.markers.get("castle")!.value).toBe(25);
    const shaft=bars.group.children[0] as InstancedMesh;
    const m=new Matrix4();
    shaft.getMatrixAt(1,m);
    expect(m.elements[12]).toBe(10);
    frame.agents.reverse();
    frame.agents[0]!.wealth=10;
    bars.update(frame,state,sites);
    expect(bars.markers.get("castle")!.height).toBeGreaterThan(bars.markers.get("a")!.height);
    for(const a of frame.agents){
      expect(bars.markers.get(a.seat)!.hex).toBe(parseInt(getAgentColorIdentity(a.seat,a.index).baseHex.slice(1),16));
    }
    expect(bars.markers.get("b")!.height).toBe(first);
    expect(bars.animate(.05)).toBe(true);
    expect(bars.markers.get("b")!.height).toBeGreaterThan(first);
    expect(bars.markers.get("b")!.height).toBeLessThan(2*first);
    bars.animate(.4);
    expect(bars.markers.get("b")!.height).toBeCloseTo(2*first);
    bars.update(frame,{...state,view:"city"},sites);
    expect(shaft.count).toBe(0);
    bars.dispose();
  });
});

it("keeps chimney phases tied to sites through insertions and small alignment corrections",()=>{
  const hearths=[[32,55],[-30,8],[9,-42]] as const;
  const phases=hearths.map(([x,z])=>hearthSeed(x,z));
  expect(new Set(phases).size).toBe(3);
  expect(hearthSeed(-30.001,8)).toBe(phases[1]);
});
