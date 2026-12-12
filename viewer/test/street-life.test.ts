import { expect,it } from "vitest";
import { InstancedMesh } from "three";
import { createPorters } from "../src/prototype/street-life";
import { createFountains } from "../src/prototype/city-craft";
import { buildCityRoadGraph } from "../src/prototype/grid";

it("poses five pedestrian and rider roles by distance and holds a stable pose when paused",()=>{
  const crowd=createPorters();
  const city=buildCityRoadGraph(Array.from({length:20},(_,i)=>"S"+i),42);
  crowd.sync(city,3,11,{...city.harborPos,bankX:0,pierX:0,channelX:0,side:1,yaw:0});
  crowd.animate(1);
  const roles=crowd.group.children.filter(o=>o.name.startsWith("Promenade crew")) as InstancedMesh[];
  expect(roles).toHaveLength(5);
  for(const role of roles) {
    expect(role.count).toBeGreaterThan(0);
    const geo=role.geometry;
    expect(geo.getAttribute("limb").count).toBe(geo.getAttribute("position").count);
    expect(role.instanceMatrix.array.every(Number.isFinite)).toBe(true);
  }
  const rider=roles[4]!;
  const before=rider.instanceColor!.getX(0);
  crowd.animate(1);
  expect(rider.instanceColor!.getX(0)).toBe(before);
  crowd.animate(1.5);
  expect(rider.instanceColor!.getX(0)).toBeGreaterThan(before);
  crowd.dispose();
});

it("clears fountain spray when a new forum has no basins",()=>{
  const jets=createFountains({value:0});
  jets.place([[2,-4,20],[-2,-4,20]]);
  expect(jets.water.geometry.getAttribute("position").count).toBe(2*3*9*24);
  jets.place([]);
  expect(jets.water.visible).toBe(false);
  jets.dispose();
});
