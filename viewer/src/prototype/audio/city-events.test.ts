import { describe, expect, it } from "vitest";
import { QuietWindow, familyOf, nextTake } from "./city-events";
import { createSpatialAmbientScheduler } from "./spatial-ambient";

describe("City sound spacing", () => {
  it.each([0,.5,1])("measures quiet from completion, random fraction %s", fraction => {
    const gate = new QuietWindow(() => fraction);
    expect(gate.begin("market",0)).toBe(true);
    expect(gate.begin("quay",90000)).toBe(false);
    gate.finish("market",90000);
    const next = 97000+8000*fraction;
    expect(gate.eligible("quay",next-1)).toBe(false);
    expect(gate.eligible("quay",next)).toBe(true);
    const again = 145000+35000*fraction;
    expect(gate.eligible("market",again-1)).toBe(false);
    expect(gate.eligible("market",again)).toBe(true);
    expect(gate.begin("gull",again)).toBe(true);
    gate.finish("gull",again+1000);
    expect(gate.eligible("gull",again+180000)).toBe(false);
  });

  it("shares take history across aliases and never repeats adjacent takes", () => {
    expect(familyOf("ship")).toBe(familyOf("harbor"));
    const urls = Array.from({length:12},(_,i) => nextTake(i%2 ? "ship" : "harbor", () => .2).url);
    expect(new Set(urls).size).toBe(3);
    urls.slice(1).forEach((url,i) => expect(url).not.toBe(urls[i]));
  });

  it.each(["cart","rider","ship"])("attenuates and pans a moving %s", role => {
    const scheduler = createSpatialAmbientScheduler({rng:()=>0,isMutedFn:()=>false,playFn:()=>{},registerDuckHook:false});
    scheduler.notifyUserGesture();
    const tick = (nowMs:number,x:number) => {
      scheduler.scanEmitters([{role,x,z:0}],true,nowMs);
      return scheduler.tick({nowMs,targetX:0,targetZ:0,camY:24,projectScreenX:x=>x/50});
    };
    tick(1,8);
    const near = tick(8000,-8);
    expect(near?.role).toBe(role === "rider" ? "horse" : role);
    expect(near!.pan).toBeLessThan(0);
    scheduler.scanEmitters([{role:"bakery",x:1,z:0}],true,20000);
    scheduler.tick({nowMs:20000,targetX:0,targetZ:0,camY:24});
    const far = tick(95000,42);
    expect(far!.gain).toBeLessThan(near!.gain);
    expect(far!.pan).toBeGreaterThan(0);
    expect(tick(190000,95)).toBeNull();
    scheduler.dispose();
  });
});
