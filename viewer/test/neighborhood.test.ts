import {it,expect} from "vitest";
import {neighborhood} from "../src/prototype/neighborhood";

it("returns the same collision sequence as a full scan, including late additions and negative cells",()=>{
  const sites=Array.from({length:50},(_,i)=>({x:i*3-75,z:(i%4-2)*24,r:i%19}));
  const query=neighborhood(sites,p=>p);
  for(const x of [-48,-24,-.01,0,23.999,24]){
    for(const z of [-24,0,24])for(const r of [.5,6,12,16]){
      const hit=(p:typeof sites[number])=>Math.hypot(p.x-x,p.z-z)<=r+p.r;
      expect(query(x,z,r).filter(hit)).toEqual(sites.filter(hit));
      sites.push({x:x-r,z,r:.01});
      expect(query(x,z,r).filter(hit)).toEqual(sites.filter(hit));
    }
  }
});
