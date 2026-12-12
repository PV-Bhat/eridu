import {expect,it} from "vitest";
import {valleySurface} from "../src/prototype/valley-surface";

it("roots trees on both triangles of a river-bent strip and excludes the channel",()=>{
  const ground=valleySurface(new Float32Array([
    -5,1,0, -2,4,0, -6,6,2, -2,12,2,
     2,0,0,  4,2,0,  3,6,2,  6,9,2,
  ]),2,2);
  expect(ground(-4, .5)).toBeCloseTo(3.5);
  expect(ground(-3, 1.5)).toBeCloseTo(8.5);
  expect(ground(0,1)).toBe(0);
  expect(ground(3,1)).toBeCloseTo(3.5);
  expect(ground(5,1)).toBeCloseTo(5.5);
});
