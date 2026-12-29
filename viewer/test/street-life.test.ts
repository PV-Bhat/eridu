import { expect,it } from "vitest";
import { InstancedMesh } from "three";
import { createPorters } from "../src/prototype/street-life";
import { Masonry, parcelSeed } from "../src/prototype/masonry";
import { createFountains, roofLife } from "../src/prototype/city-craft";
import { buildCityRoadGraph } from "../src/prototype/grid";

it("poses five pedestrian roles on the harbor promenade, keeps horse riders off the piers, and holds a stable pose when paused",()=>{
  const crowd=createPorters();
  const city=buildCityRoadGraph(Array.from({length:20},(_,i)=>"S"+i),42);
  crowd.sync(city,0,0,{...city.harborPos,bankX:0,pierX:0,channelX:0,side:1,yaw:0});
  crowd.animate(0);
  const emptyRiders=crowd.group.getObjectByName("Promenade crew · rider") as InstancedMesh;
  expect(emptyRiders.instanceColor).not.toBeNull();
  expect(emptyRiders.visible).toBe(false);
  crowd.sync(city,3,11,{...city.harborPos,bankX:0,pierX:0,channelX:0,side:1,yaw:0});
  crowd.animate(1);
  const roles=crowd.group.children.filter(o=>o.name.startsWith("Promenade crew")) as InstancedMesh[];
  expect(roles.map(o=>o.name.split(" · ")[1])).toEqual(["citizen","potter","steward","carrier","rider","guard"]);
  for(const role of roles) {
    const geo=role.geometry;
    expect(geo.getAttribute("limb").count).toBe(geo.getAttribute("position").count);
    expect(role.instanceMatrix.array.every(Number.isFinite)).toBe(true);
    if(role.name.endsWith("rider")) {
      expect(role.count).toBe(0);
      expect(role.visible).toBe(false);
    } else {
      expect(role.count).toBeGreaterThan(0);
      expect(role.visible).toBe(true);
    }
  }
  const citizen=roles.find(o=>o.name.endsWith("citizen"))!;
  const before=citizen.instanceColor!.getX(0);
  crowd.animate(1);
  expect(citizen.instanceColor!.getX(0)).toBe(before);
  crowd.animate(1.5);
  expect(citizen.instanceColor!.getX(0)).toBeGreaterThan(before);
  crowd.dispose();
});

it("keeps pitched roofs free of synthetic clutter and places wind-swaying planters only on explicit flat terraces",()=>{
  const x=Array.from({length:100},(_,i)=>i).find(i=>parcelSeed(i,0)>.75 && parcelSeed(i,0)<.86)!;
  const pitched={x,z:0,poolKey:"houseL10",yaw:0,halfW:3,halfD:3,roofSite:{x,y:6,z:0,flat:false}};
  const mPitched=new Masonry();
  roofLife(mPitched,[pitched]);
  const pitchedGeo=mPitched.geometry();
  expect(pitchedGeo.getAttribute("position").count).toBe(0);
  pitchedGeo.dispose();

  const terrace={x,z:0,poolKey:"houseL10",yaw:0,halfW:3,halfD:3,roofSite:{x,y:6,z:0,flat:true}};
  const m=new Masonry();
  roofLife(m,[...Array(100).fill(pitched),terrace]);
  const geometry=m.geometry();
  const positions=geometry.getAttribute("position");
  expect(positions.count).toBeGreaterThan(0);
  expect(positions.count).toBeLessThan(600);
  expect(geometry.hasAttribute("windWeight")).toBe(true);
  geometry.computeBoundingBox();
  expect(geometry.boundingBox!.min.y).toBeGreaterThanOrEqual(5.99);
  expect(geometry.boundingBox!.max.y).toBeGreaterThan(6.5);
  geometry.dispose();
});

it("clears fountain spray when a new forum has no basins",()=>{
  const jets=createFountains({value:0});
  jets.place([[2,-4,20],[-2,-4,20]]);
  expect(jets.water.geometry.getAttribute("position").count).toBe(2*3*9*24);
  jets.place([]);
  expect(jets.water.visible).toBe(false);
  jets.dispose();
});
