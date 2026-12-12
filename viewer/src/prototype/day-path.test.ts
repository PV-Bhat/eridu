import {expect, it, vi} from "vitest";
import {Run} from "../load";
import {loadDayEventsFast, resolvePublicUrl} from "./run-adapter";

it.each(["./","/eridu/"])("reads worker snapshots, event cache and fallback from the page base %s",async base=>{
  const root=new URL(resolvePublicUrl("/",base),"https://example.test/eridu/index.html?day=1").href;
  expect(resolvePublicUrl("/data/sample/snapshots/day-002.json",root))
    .toBe("https://example.test/eridu/data/sample/snapshots/day-002.json");
  const calls:string[]=[];
  vi.stubGlobal("fetch",async(url:string)=>{
    calls.push(url);
    return calls.length===1 ? new Response("",{status:404}) : new Response("");
  });
  try {
    const run=new Run(async()=>null);
    const day=await loadDayEventsFast("sample",run,2,undefined,false,root);
    expect(day.eventsUnavailable).toBe(false);
    expect(calls).toEqual([
      "https://example.test/eridu/cache/events/sample/day-002.json",
      "https://example.test/eridu/data/sample/observer/events/day-002.jsonl",
    ]);
  }finally{
    vi.unstubAllGlobals();
  }
});
