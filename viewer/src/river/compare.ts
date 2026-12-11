import { readRiver } from "./model";

export type Metric = "Score" | "Per agent" | "Multiple" | "Daily gain" | "Compute surplus";
export const metrics: Metric[] = ["Score", "Per agent", "Multiple", "Daily gain"];

export interface Series {
  id: string;
  model: string;
  seats: number;
  seed: string;
  rules: string;
  pin: string;
  start: number;
  scores: number[];
  compute?: number[];
}

interface RecordV11 {
  name: string;
  model: string;
  n: number;
  seed: string;
  rules_sha256: string;
  pin_status: string;
  score: number;
  afterlife?: { series: [number, number][]; lastDay: number; lastScore: number } | null;
}

export function continuations(doc: { runs: RecordV11[]; totalContinuations: number }): Series[] {
  const rows: Series[] = [];
  for (const r of doc.runs) {
    if (!r.afterlife) continue;
    const { series, lastDay, lastScore } = r.afterlife;
    if (series[0]?.[1] !== r.score || series.at(-1)?.[0] !== lastDay || series.at(-1)?.[1] !== lastScore ||
      !series.every(([d,v],i) => d===100+i && Number.isSafeInteger(v))) {
      throw Error("Inconsistent continuation for "+r.name);
    }
    rows.push({id:r.name, model:r.model, seats:r.n, seed:r.seed, rules:r.rules_sha256,
      pin:r.pin_status, start:100, scores:series.map(point=>point[1])});
  }
  if (rows.length!==doc.totalContinuations || rows.length < 2) throw Error("Incomplete continuation catalog");
  return rows;
}

export function localSeries(file: unknown): Series {
  const r=readRiver(file);
  return { id:r.run, model:r.run, seats:r.seats.length, seed:r.seed, rules:r.rules,
    pin:"local, unverified", start:1, scores:r.days.map(d=>d.score),
    compute:r.days.every(d=>d.compute!=null) ? r.days.map(d=>d.compute!) : undefined };
}

export const end = (s: Series) => s.start+s.scores.length-1;
export const matches = (a: Series,b: Series) =>
  a.id!==b.id && a.seats===b.seats && a.seed!=="unknown" && a.seed===b.seed &&
  a.rules!=="unknown" && a.rules===b.rules && a.start===b.start;

export function value(s: Series, day: number, metric: Metric): number | null {
  const i=day-s.start;
  const v=s.scores[i];
  if(v===undefined)return null; // No interpolation or carrying forward a stopped run.
  if(metric==="Compute surplus")return s.compute?.[i]??null;
  if(metric==="Per agent")return v/s.seats;
  if(metric==="Multiple")return s.scores[0]!>0 ? v/s.scores[0]! : null;
  if(metric==="Daily gain")return i===0 ? null : v-s.scores[i-1]!;
  return v;
}

export function comparisonCsv(a:Series,b:Series) {
  const rows=["run,seed,seats,rules_sha256,pin_status,day,score,per_agent,multiple,daily_gain,compute_surplus"];
  const quote=(s:string)=>'"'+(/^[\s=+@-]/.test(s)?"'":"")+s.replaceAll('"','""')+'"';
  for(let day=a.start;day<=Math.max(end(a),end(b));day++){
    for(const s of [a,b])rows.push([quote(s.id),quote(s.seed),s.seats,quote(s.rules),quote(s.pin),day,
      ...metrics.map(m=>value(s,day,m)),value(s,day,"Compute surplus")].join(","));
  }
  return rows.join("\r\n");
}

// Windows don't cross the recorded endpoint. Divide each window's net gain by
// its length and the first window rate, so city size does not dictate color.
export function growthWindows(s: Series, width=10) {
  const cells=[];
  const base=(s.scores[width]!-s.scores[0]!)/width;
  for(let i=0;i<s.scores.length-1;i+=width) {
    const j=Math.min(s.scores.length-1,i+width);
    const pace=(s.scores[j]!-s.scores[i]!)/(j-i);
    cells.push({from:s.start+i,to:s.start+j,pace,relative:base>0?pace/base:null});
  }
  return cells;
}
