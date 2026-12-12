import { Ray, Vector3 } from "three";
import { it, expect } from "vitest";
import { createHarborShipsSystem } from "../src/prototype/harbor-ships";
import { riverCenterX, riverHalfWidth } from "../src/prototype/grid";
import type { ResearchDayFrame } from "../src/prototype/types";


it("keeps a picked hull on actual harbor transfers and forgets prior cargo on a quiet day",()=>{
  const fleet=createHarborShipsSystem();
  const day=(withTrade:boolean)=>({
    carts:[
      {id:"inland",fromSeat:"A",toSeat:"B",good:"wine"},
      ...(withTrade?[{id:"pier",fromSeat:"A",toSeat:"harbor",toKind:"harbor",good:"cloth"}]:[]),
    ],
    castle:{openTraders:5},totalBuildings:10000,
  } as unknown as ResearchDayFrame);
  fleet.setFrame(day(true));
  fleet.animate(0,0,true);
  fleet.group.updateMatrixWorld(true);
  const target=fleet.observe(0)!;
  const ray=new Ray(new Vector3(target.x,50,target.z),new Vector3(0,-1,0));
  expect(fleet.pick(ray)).toMatchObject({id:0,tripId:"pier"});
  expect(fleet.observe(30)).toBeNull();
  fleet.setFrame(day(false));
  expect(fleet.observe(0)?.tripId).toBeNull();
  fleet.setVisible(false);
  expect(fleet.pick(ray)).toBeNull();
  fleet.dispose();
});

it.each([0.05,0.033,0.08])("keeps ships moving and hull centers apart through the port at dt=%s",dt=>{
  const fleet = createHarborShipsSystem();
  fleet.setFrame({carts:[],castle:{openTraders:5},totalBuildings:10000} as unknown as ResearchDayFrame,undefined,[-68,18,85]);
  const ships = fleet.group.children.filter(o=>o.name.startsWith("MerchantShip_"));
  expect(ships.length).toBe(7);
  let min=Infinity, shore=Infinity;
  let docked=0, closest="", arrivals=0, departures=0;
  for (let frame=0;frame*dt<180;frame++) {
    fleet.animate(frame*dt,dt);
    const count=fleet.getDockedShipCount();
    if (count>docked && frame>0) arrivals++;
    if (count<docked) departures++;
    docked=count;
    for(let i=0;i<ships.length;i++) {
      const {x,z}=ships[i]!.position;
      shore = Math.min(shore,riverHalfWidth(z)-Math.abs(x-riverCenterX(z)));
      for(let j=0;j<i;j++){
        const other=ships[j]!.position;
        const clearance=Math.hypot(x-other.x,z-other.z);
        if(clearance<min) {min=clearance;closest=[frame*dt,i,j,x,z,other.x,other.z].join(",");}
      }
    }
  }
  fleet.dispose();
  expect(arrivals).toBeGreaterThan(1);
  expect(departures).toBeGreaterThan(1);
  expect(shore).toBeGreaterThan(2.3);
  expect(min,closest).toBeGreaterThan(2.55);
});
