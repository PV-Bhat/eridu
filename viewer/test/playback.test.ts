import {describe,expect,it} from "vitest";
import {actorCadence,continuesJourney} from "../src/prototype/playback";
import {buildLeveledCartSet} from "../src/prototype/assets/leveled-carts";
import {cargoMount,freightFor,makeFreight,makeWheel} from "../src/prototype/assets/freight";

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
