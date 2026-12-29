import { resolvePublicUrl } from "../run-adapter";
export interface Scores {
  runId: string;
  days: number[];
  scores: number[];
  d400Score: number;
}
interface Series {
  series: Scores[];
  overtake: { day: number; winnerRunId: string; runnerUpRunId: string; winnerScore: number };
}
let request: Promise<Series> | undefined;
export function landingSeries() {
  return (request ??= fetch(resolvePublicUrl("/corpus/landing-series.json"))
    .then(async (res) => {
      if (!res.ok) throw new Error("Score history unavailable");
      return (await res.json()) as Series;
    })
    .catch((error) => {
      request = undefined;
      throw error;
    }));
}
export const millions = (n: number) => (n / 1e6).toFixed(1) + "M";

export function endLead(a: Scores, b: Scores) {
  const lead = a.d400Score - b.d400Score;
  return "+" + Math.round((100 * lead) / b.d400Score) + "% (+" + millions(lead) + ")";
}
