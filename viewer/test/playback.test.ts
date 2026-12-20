import {quayLaneX} from "../src/prototype/street-life";
import {followFootway,FOOTWAY,PARAPET_OUTER_CLEAR} from "../src/prototype/bridge-section";
import {getActiveWorldPlan} from "../src/prototype/world-plan";
import {describe,expect,it} from "vitest";
import {actorCadence,continuesJourney} from "../src/prototype/playback";
import {buildLeveledCartSet} from "../src/prototype/assets/leveled-carts";
import {cargoMount,freightFor,makeFreight,makeWheel} from "../src/prototype/assets/freight";

it("keeps bridge walkers strictly outside the stone parapet band [3.27, 4.07]",()=>{
  const plan = getActiveWorldPlan();
  const bridge={x:plan.kind==="coastal"?plan.canalX:-11.503,z:18,angle:0.18,span:24};
  const c=Math.cos(bridge.angle),s=Math.sin(bridge.angle);
  const scale=Math.max(.95,(bridge.span+2.2)/14);
  for(const k of [0,3.5,5.75,6.8,7.0]){
    for(const rawSide of [-4.2,-3.8,-3.65,-3.4,-2.9,2.9,3.4,3.65,3.8,4.2]){
      const w={worldX:bridge.x+c*k*scale-s*rawSide,worldZ:bridge.z+s*k*scale+c*rawSide};
      followFootway(w,[bridge]);
      const side=Math.abs((w.worldZ-bridge.z)*c-(w.worldX-bridge.x)*s);
      const insideClear=Math.abs(side-FOOTWAY)<.02;
      const outsideClear=side>=PARAPET_OUTER_CLEAR-.02;
      expect(insideClear||outsideClear).toBe(true);
    }
  }
});

it("routes both quay lanes past each end of the stone bridge",()=>{
  const plan = getActiveWorldPlan();
  const bridge={x:plan.kind==="coastal"?plan.canalX:-11.503,z:18,angle:0,span:43.43};
  for(const dir of [-1,1])for(const side of [-1,1]){
    let previous=quayLaneX(6,side,dir,[bridge]);
    for(let i=1;i<=240;i++){
      const z=6+i/10,x=quayLaneX(z,side,dir,[bridge]);
      if(Math.abs(z-bridge.z)<4)expect(side*(x-bridge.x)).toBeGreaterThan(bridge.span/2+1.1);
      expect(Math.abs(x-previous)).toBeLessThan(.5);
      previous=x;
    }
  }
});

describe("The presentation clock",()=>{
  it("integrates time without a speed change resetting phase",()=>{
    const rates=[1,2,4,8].map(actorCadence);
    expect(rates).toEqual([1,1.26,1.52,1.78]);
    for (const step of [1,2,3]) expect(continuesJourney(72,72+step)).toBe(true);
    expect(continuesJourney(72,34)).toBe(false);
  });
  it("fits each freight onto every milestone with open wheel rims",()=>{
    const fleet=buildLeveledCartSet();
    const wheel=makeWheel();
    wheel.computeBoundingBox();
    expect(wheel.boundingBox!.min.y).toBeCloseTo(-1,1);
    const goods=["grain","bread","wine","timber","bricks","cloth","coin","furniture","clay","flax"];
    expect(new Set(goods.map(freightFor)).size).toBe(goods.length);
    for(const asset of fleet.levels){
      const mount=cargoMount(asset.cargo);
      expect(mount.determinant()).toBeGreaterThan(0);
      expect(asset.wheelAxles.length).toBeGreaterThan(0);
      for(const good of goods){
        const g=makeFreight(freightFor(good)).applyMatrix4(mount);
        g.computeBoundingBox();
        expect(g.boundingBox!.min.y).toBeGreaterThan(0);
        g.dispose();
      }
    }
    wheel.dispose();
    fleet.dispose();
  });
});
