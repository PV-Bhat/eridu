import { describe, it, expect } from "vitest";
import { SternTrail, createWakeFleet } from "../src/prototype/stern-trails";
describe("Stern trails",()=>{
  it("keeps earlier stern positions through a turn, then cuts the river wrap",()=>{
    const trail=new SternTrail();
    trail.add(3,5,0,.8,0);
    trail.add(3,6,.2,.9,.13);
    trail.add(3.4,6.6,.6,1,.26);
    expect(trail.previous(2)).toMatchObject({x:3,z:5,yaw:0});
    trail.add(1,-175,0,.8,.39);
    expect(trail.count).toBe(1);
  });
  it("allows lather to subside after berthing",()=>{
    const fleet=createWakeFleet(1,-.58);
    for(let i=0;i<60;i++){
      fleet.begin(.09);
      fleet.track(0,0,i*.24,0,1,.85);
      fleet.finish();
    }
    expect(fleet.mesh.visible).toBe(true);
    fleet.begin(4);
    fleet.track(0,0,14.16,0,1,0);
    fleet.finish();
    expect(fleet.mesh.visible).toBe(false);
    fleet.dispose();
  });
});
