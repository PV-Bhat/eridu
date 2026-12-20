import { useMemo } from "preact/hooks";
import { memo } from "preact/compat";
import { buildCityRoadGraph, seedOf, type CityRoadGraph, type ZoneParcel } from "../grid";
import type { AgentDistrictData, ResearchDayFrame } from "../types";
import { getActiveWorldPlan, setActiveWorldPlan } from "../world-plan";

export interface DistrictGeometry {
  viewBox: string;
  streets: string;
  avenues: string;
  neighbours: string;
  parcels: readonly ZoneParcel[];
  home?: ZoneParcel;
}

// Same seed and seat order as scene.setFrame. Keep one graph and per-seat geometry through day changes.
let cache: { key: string; graph: CityRoadGraph } | undefined;
const geometryCache = new Map<string, DistrictGeometry | null>();

function runKeyOf(frame: ResearchDayFrame): string {
  return frame.runName ?? frame.sourceId;
}

function graphKeyOf(frame: ResearchDayFrame): { key: string; name: string; seats: string[]; active: ReturnType<typeof getActiveWorldPlan> } {
  const name = frame.runName || frame.sourceId;
  const seats = frame.agents.map(agent => agent.seat);
  const active = getActiveWorldPlan();
  return { key: JSON.stringify([active.kind, name, seats]), name, seats, active };
}

function graphFor(frame: ResearchDayFrame) {
  const { key, name, seats, active } = graphKeyOf(frame);
  if (cache?.key !== key) {
    // The grid solver installs its plan globally. Keep the renderer's growth state intact.
    try {
      cache = { key, graph: buildCityRoadGraph(seats, seedOf(name)) };
    } finally {
      setActiveWorldPlan(active);
    }
    geometryCache.clear();
  }
  return { graph: cache.graph, graphKey: key };
}

function parcelPath(p: ZoneParcel) {
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  const x = c*p.width/2, z = -s*p.width/2, u = s*p.depth/2, v = c*p.depth/2;
  return `M${p.x-x-u},${p.z-z-v}l${2*x},${2*z} ${2*u},${2*v} ${-2*x},${-2*z}Z`;
}

/**
 * Compute and cache static district geometry (streets, avenues, neighbours, parcels, viewBox, home)
 * once per (active world plan, runKey, seatOrder, seat). Never re-walks roadSegments/zoneParcels on day ticks.
 */
export function geometryFor(frame: ResearchDayFrame, seat: string): DistrictGeometry | null {
  const { graph, graphKey } = graphFor(frame);
  const seatKey = `${graphKey}|${seat}`;
  if (geometryCache.has(seatKey)) return geometryCache.get(seatKey) ?? null;

  const index = frame.agents.findIndex(a => a.seat === seat) + 1;
  const parcels = graph.districtParcels[index];
  if (!parcels?.length) {
    geometryCache.set(seatKey, null);
    return null;
  }
  const x0 = Math.min(...parcels.map(p => p.x - p.width/2)) - 4;
  const z0 = Math.min(...parcels.map(p => p.z - p.depth/2)) - 4;
  const w = Math.max(...parcels.map(p => p.x + p.width/2)) + 4 - x0;
  const h = Math.max(...parcels.map(p => p.z + p.depth/2)) + 4 - z0;
  const span = Math.max(w, h*2.35);
  const left = x0 + (w-span)/2;
  let streets = "", avenues = "", neighbours = "";
  for (const edge of graph.roadSegments) {
    const a = graph.roadNodes[edge.u]!, b = graph.roadNodes[edge.v]!;
    if (Math.max(a.x,b.x) < left || Math.min(a.x,b.x) > left+span ||
        Math.max(a.z,b.z) < z0-h || Math.min(a.z,b.z) > z0+2*h) continue;
    const line = `M${a.x},${a.z}L${b.x},${b.z}`;
    if (edge.tier === "highway" || edge.tier === "avenue") avenues += line;
    else streets += line;
  }
  for (const p of graph.zoneParcels) {
    if (p.districtIndex !== index && p.x >= left && p.x <= left+span &&
        p.z >= z0-h && p.z <= z0+2*h) neighbours += parcelPath(p);
  }
  // Architecture claims the first guild mega lot before allocating other buildings.
  const home = parcels.find(p => p.megaSlot && p.zone === "guild")
    ?? parcels.find(p => p.megaSlot) ?? parcels.find(p => p.zone === "guild");
  const geometry: DistrictGeometry = { viewBox: [x0,z0,w,h].join(" "), streets, avenues, neighbours, parcels, home };
  geometryCache.set(seatKey, geometry);
  return geometry;
}

/**
 * Re-tone only the current district's parcels for a specific day's building counts.
 */
export function tonesFor(geometry: DistrictGeometry, agent: AgentDistrictData): [string, string, string, string] {
  const tones: [string, string, string, string] = ["", "", "", ""];
  for (const parcel of geometry.parcels) {
    const count = parcel.roleHint ? agent.roles[parcel.roleHint]?.count ?? 0 : 0;
    const tone = count === 0 ? 0 : count < 10 ? 1 : count < 100 ? 2 : 3;
    tones[tone] += parcelPath(parcel);
  }
  return tones;
}

/** Clear cached road graph and seat geometries (used by unit tests). */
export function resetDistrictPlanCache(): void {
  cache = undefined;
  geometryCache.clear();
}

export const DistrictPlan = memo(function DistrictPlan({ frame, agent }: {
  frame: ResearchDayFrame; agent: AgentDistrictData;
}) {
  const runKey = runKeyOf(frame);
  const day = frame.day;
  const seat = agent.seat;

  const geometry = useMemo(() => geometryFor(frame, seat), [runKey, seat]);
  const tones = useMemo(() => (geometry ? tonesFor(geometry, agent) : null), [geometry, runKey, day, seat]);
  const home = geometry?.home;

  return <div class="district-plan">
    {geometry && tones ? <svg viewBox={geometry.viewBox} role="img" aria-label={`District plan, Day ${day}. ${agent.totalBuildings.toLocaleString("en-US")} buildings.`}>
      <title>District parcels · Shading shows building counts by planned use · {agent.homeBuildingName ?? "District hall"}</title>
      <path d={geometry.neighbours} fill="var(--ink)" opacity=".062"/>
      <g fill="none" stroke="var(--ink)" opacity=".32">
        <path d={geometry.streets} stroke-width=".34"/>
        <path d={geometry.avenues} stroke-width=".85"/>
      </g>
      <g stroke="var(--house)" stroke-width=".35" fill="var(--house)">
        {tones.map((d,i) => d && <path key={i} d={d} fill-opacity={0.14+i*0.23}/>)}
      </g>
      {home && <g transform={`translate(${home.x} ${home.z})`}>
        <title>{agent.homeBuildingName ?? "District hall"}</title>
        <circle r="4.3" fill="var(--surface)" stroke="var(--ink)" stroke-width=".45"/>
        <path d="M-2.7 0 0-2.5 2.7 0H2V2H-2V0Z" fill="var(--ink)"/>
      </g>}
    </svg> : <span>Plan unavailable</span>}
    <small>Day <span class="num">{day}</span></small>
  </div>;
}, (prev, next) =>
  runKeyOf(prev.frame) === runKeyOf(next.frame) &&
  prev.frame.day === next.frame.day &&
  prev.agent.seat === next.agent.seat
);
