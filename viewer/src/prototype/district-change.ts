import { BoxGeometry, Color, Group, InstancedMesh, Matrix4, MeshBasicMaterial } from "three";
import type { CityRoadGraph } from "./grid";
import type { ResearchDayFrame } from "./types";

export const measures = {
  totalBuildings: "Buildings", workers: "Workers", policyCount: "Policies", firingsToday: "Firings", wealth: "Wealth",
} as const;
export type Measure = keyof typeof measures;
export const deltaColor = (value: number) => value < 0 ? "#cb5236" : "#13877c";
export const signed = (n: number) => (n > 0 ? "+" : "") + n.toLocaleString("en-US");

// Prefer construction. On quiet days choose the measure that changed
// across the most seats, without comparing incompatible units.
export function defaultMeasure(frame: ResearchDayFrame, anchor: ResearchDayFrame|null): Measure {
  if (!anchor || anchor.day===frame.day || anchor.sourceId!==frame.sourceId) return "totalBuildings";
  let best:Measure="totalBuildings", count=0;
  for (const key of ["totalBuildings","firingsToday","wealth","workers","policyCount"] as const) {
    const n=compareDistricts(frame,anchor,key).filter(row=>!!row.change).length;
    if (key==="totalBuildings" && n) return key;
    if (n>count) {best=key;count=n;}
  }
  return best;
}

export function compareDistricts(frame: ResearchDayFrame, anchor: ResearchDayFrame | null, metric: Measure) {
  const prior = new Map((anchor?.sourceId === frame.sourceId ? anchor.agents : []).map(a => [a.seat,a]));
  return frame.agents.map(a => {
    const base = prior.get(a.seat);
    const missing = metric === "firingsToday" && (frame.eventsUnavailable || anchor?.eventsUnavailable);
    const value = a[metric];
    return { seat: a.seat, value, change: base && !missing ? value - base[metric] : null };
  }).sort((a,b) => Math.abs(b.change ?? b.value) - Math.abs(a.change ?? a.value));
}

// The stem locates a district even when the district hall is behind a roof.
// Only the solid portion, starting on a common datum, encodes the delta.
// One instanced draw, no contribution to shadow maps, picking or the economy.
export function createDistrictStudy() {
  const group = new Group();
  const geo = new BoxGeometry(1,1,1);
  const material = new MeshBasicMaterial({ depthWrite:false, transparent:true, opacity:0.93, toneMapped:false });
  const matrix = new Matrix4(), color = new Color();
  const markers = new Map<string,{ top:number; change:number }>();
  let bars: InstancedMesh | undefined;
  let anchor: ResearchDayFrame | null = null;
  let metric: Measure = "totalBuildings";

  function rebuild(frame: ResearchDayFrame | null, graph: CityRoadGraph | null) {
    markers.clear();
    group.visible = false;
    if (!frame || !graph || !anchor || frame.sourceId !== anchor.sourceId || frame.day === anchor.day) return;
    const rows = compareDistricts(frame,anchor,metric);
    const max = Math.max(1,...rows.map(row => Math.abs(row.change ?? 0)));
    if (!bars || bars.instanceMatrix.count < rows.length * 3) {
      if (bars) { group.remove(bars); bars.dispose(); }
      bars = new InstancedMesh(geo,material,Math.max(3,rows.length * 3));
      bars.frustumCulled = false;
      bars.renderOrder = 8;
      group.add(bars);
    }
    const mesh = bars;
    mesh.count = 0;
    const part = (x:number, y:number, z:number, width:number, height:number, tint:string) => {
      matrix.makeScale(width,height,width).setPosition(x,y+height/2,z);
      mesh.setMatrixAt(mesh.count,matrix);
      mesh.setColorAt(mesh.count++,color.set(tint));
    };
    for (const {seat,change} of rows) {
      if (!change) continue;
      const n = graph.nodes[graph.byId.get(seat) ?? -1];
      if (!n) continue;
      const height = 28*Math.abs(change)/max;
      const tint = deltaColor(change);
      // Raise the shared datum over the belfry roofline for dense runs.
      const datum=frame.totalBuildings>=3200 ? 27 : 16;
      part(n.x,1,n.z,.44,datum-1,tint);
      part(n.x,datum-.3,n.z,3.8,.3,"#fff4d1");
      part(n.x,datum,n.z,3.2,height,tint);
      markers.set(seat,{top:datum+height,change});
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.visible = markers.size > 0;
  }
  return {
    group, markers, rebuild,
    set(next: ResearchDayFrame | null, m: Measure) { anchor = next; metric = m; },
    dispose() { bars?.dispose(); geo.dispose(); material.dispose(); },
  };
}
