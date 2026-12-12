import { describe, expect, it } from "vitest";
import { growth, tradeMatrix } from "../src/prototype/city-study";
import { buildCityRoadGraph, riverCenterX, riverHalfWidth } from "../src/prototype/grid";
import { buildPromenade, quayStations } from "../src/prototype/riverfront";
import type { CartTrip, ResearchDayFrame } from "../src/prototype/types";

describe("evidence in the city", () => {
  const trips = [
    { fromSeat:"A",toSeat:"B",good:"grain",qty:37,eventCount:3 },
    { fromSeat:"A",toSeat:"B",good:"wine",qty:9 },
    { fromSeat:"B",toSeat:"A",good:"grain",qty:8 },
    { fromSeat:"A",toSeat:"B",good:"grain",qty:4,eventCount:2 },
  ] as CartTrip[];
  it("counts ledger legs, separates directions and only weighs one good at a time", () => {
    const all=tradeMatrix(trips,"");
    expect(all.map(t=>[t.from,t.to,t.count,t.volume])).toEqual([["A","B",6,0],["B","A",1,0]]);
    expect(tradeMatrix(trips,"grain").map(t=>[t.count,t.volume])).toEqual([[5,41],[1,8]]);
    expect(tradeMatrix(trips,"bread")).toEqual([]);
  });
  it("compares the same agent despite reordered ranks and never crosses run boundaries", () => {
    const f = {sourceId:"a",agents:[{seat:"A",totalBuildings:2},{seat:"B",totalBuildings:7}]} as ResearchDayFrame;
    const g = {sourceId:"a",agents:[{seat:"B",totalBuildings:3},{seat:"A",totalBuildings:3}]} as ResearchDayFrame;
    expect(growth(f,g).map(r=>[r.seat,r.change])).toEqual([["B",4],["A",-1]]);
    expect(growth(f,{...g,sourceId:"b"}).map(r=>r.change)).toEqual([null,null]);
  });
  for (const seed of [1,2,3,4]) {
    it("reserves ship and bridge approaches on seed "+seed, () => {
      const g = buildCityRoadGraph(["Agent-1","Agent-2","Agent-3"],seed);
      const stations = quayStations(g);
      expect(stations.length).toBeGreaterThan(5);
      for (const q of stations) {
        expect(Math.abs(q.x-riverCenterX(q.z))).toBeCloseTo(riverHalfWidth(q.z),5);
        expect(g.bridges.every(b=>Math.abs(b.z-q.z)>=6.4)).toBe(true);
        if (q.side>0) expect(Math.abs(q.z-g.harborPos.z)).toBeGreaterThanOrEqual(10);
      }
      const {masonry,lights,pools,poolColors}=buildPromenade(g);
      expect(lights.length).toBeGreaterThan(3*stations.length);
      expect(pools.length).toBe(poolColors.length);
      expect(masonry.getAttribute("position").array.every(Number.isFinite)).toBe(true);
      masonry.dispose();
    });
  }
});
