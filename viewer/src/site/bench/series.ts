/** The numbers behind the four figures. No UI, so `series.test.ts` can check them against the shipped files. */
import {
  cohortRuns,
  matchedRuns,
  type BenchFraming,
  type BenchLensSlice,
  type BenchRun,
  type RulesCohort,
} from "../../bench/registry";

export const TEAM_SIZES = [1, 2, 3, 5, 10, 20] as const;
export type Measure = "score" | "parity";
export type Scale = "linear" | "log";

const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;

export interface ScalePoint {
  readonly seats: number;
  readonly value: number;
  readonly runs: readonly BenchRun[];
  /** The run whose score is nearest to the mean. The point opens it in ERiDU Explorer. */
  readonly run: BenchRun;
  /** The runs of this point and the soloists of the model had different rules versions. */
  readonly crossRules: boolean;
}

/** Day 100 by team size for one model. A team size without runs has no point, so the line never invents one. */
export function scalingSeries(
  runs: readonly BenchRun[],
  cell: { model: string; framing: BenchFraming; cohort: RulesCohort; measure: Measure },
): ScalePoint[] {
  const { runs: allowed, rules } = cohortRuns(runs, cell);
  const hasSolo = allowed.some((r) => r.seats === 1);
  const point = (seats: number, rows: readonly BenchRun[], value: number, crossRules: boolean): ScalePoint => {
    const middle = mean(rows.map((r) => r.d100Score!));
    const off = (r: BenchRun) => Math.abs(r.d100Score! - middle);
    return { seats, value, runs: rows, run: rows.reduce((a, b) => (off(b) < off(a) ? b : a)), crossRules };
  };
  return TEAM_SIZES.flatMap((seats) => {
    if (cell.measure === "score" || seats === 1) {
      const rows = allowed.filter((r) => r.seats === seats);
      if (!rows.length) return [];
      const value = cell.measure === "parity" ? 1 : mean(rows.map((r) => r.d100Score!));
      return [point(seats, rows, value, hasSolo && rows.some((r) => r.rules !== rules))];
    }
    const matched = matchedRuns(runs, { ...cell, seats });
    if (!matched) return [];
    const { teams, solos } = matched;
    const value = mean(teams.map((r) => r.d100Score!)) / (seats * mean(solos.map((r) => r.d100Score!)));
    return [point(seats, teams, value, new Set([...teams, ...solos].map((r) => r.rules)).size > 1)];
  });
}

/** Splits a series where a team size has no runs, so that no line crosses the gap. */
export function unbroken(points: readonly ScalePoint[]): ScalePoint[][] {
  const out: ScalePoint[][] = [];
  let last = -2;
  for (const p of points) {
    const at = (TEAM_SIZES as readonly number[]).indexOf(p.seats);
    if (at === last + 1) out.at(-1)!.push(p);
    else out.push([p]);
    last = at;
  }
  return out;
}

export interface ParityDays {
  readonly team: readonly number[];
  readonly solo: readonly number[];
  readonly parity: readonly number[];
  /** The last day at or above 1.0. Null when the team ends above it. */
  readonly lastAbove: number | null;
}

/** Mean score of the teams over the mean score of that many soloists, for each day that every run has. */
export function parityByDay(
  teams: readonly BenchLensSlice[],
  solos: readonly BenchLensSlice[],
  seats: number,
): ParityDays {
  const days = Math.min(...[...teams, ...solos].map((s) => s.score.length));
  const daily = (rows: readonly BenchLensSlice[]) =>
    Array.from({ length: days }, (_, d) => mean(rows.map((s) => s.score[d]!)));
  const team = daily(teams);
  const solo = daily(solos);
  const parity = team.map((v, d) => v / (seats * solo[d]!));
  let last = days - 1;
  while (last >= 0 && parity[last]! < 1) last--;
  return { team, solo, parity, lastAbove: last < 0 || last === days - 1 ? null : last + 1 };
}

/** The longest stretch of days at zero, as its first and last day. Null when it is shorter than a week. */
export function longestQuiet(perDay: readonly number[]): readonly [number, number] | null {
  let best: [number, number] | null = null;
  let from = 0;
  for (let i = 0; i <= perDay.length; i++) {
    if (i < perDay.length && perDay[i] === 0) continue;
    if (i - from >= 7 && (!best || i - from > best[1] - best[0] + 1)) best = [from + 1, i];
    from = i + 1;
  }
  return best;
}

export interface Trajectory {
  readonly id: string;
  readonly name: string;
  readonly rules: string;
  /** A color token of `bench.css`. */
  readonly color: string;
  readonly d100: number;
  /** Day and score, one for each day, in order. */
  readonly points: readonly (readonly [number, number])[];
}

/** The value on a day, or null outside the record. */
export function valueAt({ points }: Trajectory, day: number): number | null {
  const hit = points.length ? points[day - points[0]![0]] : undefined;
  return hit?.[0] === day ? hit[1] : null;
}

export function compact(n: number): string {
  if (n >= 999_500) return (n / 1e6).toFixed(2) + "M";
  if (n >= 9_950) return Math.round(n / 1e3) + "K";
  if (n >= 1_000) return (n / 1e3).toFixed(1) + "K";
  return String(Math.round(n));
}

/** Tick labels: no digit that the tick does not need. */
export function tickLabel(n: number): string {
  if (n >= 1e9) return +(n / 1e9).toFixed(1) + "B";
  if (n >= 1e6) return +(n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return +(n / 1e3).toFixed(1) + "K";
  return String(+n.toPrecision(3));
}

export interface Axis {
  readonly ticks: readonly number[];
  readonly at: (value: number) => number;
}

const HALF_DECADE = Math.log10(3);

/** A vertical axis from `bottom` to `top` in pixels that holds every value. */
export function axis(values: readonly number[], scale: Scale, bottom: number, top: number): Axis {
  const max = Math.max(...values, 0) || 1;
  if (scale === "log") {
    const above = values.filter((v) => v > 0);
    const low = Math.log10(above.length ? Math.min(...above) : 1);
    const high = Math.log10(max);
    // The axis ends on 1, 3, 10, 30 and so on, so no half of the figure stays empty.
    const down = low - Math.floor(low) >= HALF_DECADE ? Math.floor(low) + HALF_DECADE : Math.floor(low);
    const past = high - Math.floor(high);
    const up = past < 1e-9 ? high : Math.floor(high) + (past <= HALF_DECADE ? HALF_DECADE : 1);
    const span = Math.max(up - down, 1); // At least a decade, so there are always two ticks.
    const ticks: number[] = [];
    for (let e = Math.floor(down); e <= down + span; e++) {
      for (const v of span < 2.2 ? [10 ** e, 3 * 10 ** e] : [10 ** e]) {
        if (Math.log10(v) >= down - 1e-9 && Math.log10(v) <= down + span + 1e-9) ticks.push(v);
      }
    }
    return { ticks, at: (v) => bottom - ((Math.log10(Math.max(v, 10 ** down)) - down) / span) * (bottom - top) };
  }
  const raw = max / 5;
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * unit).find((s) => s >= raw)!;
  const count = Math.ceil(max / step - 1e-9);
  return {
    ticks: Array.from({ length: count + 1 }, (_, i) => +(i * step).toPrecision(12)),
    at: (v) => bottom - (v / (count * step)) * (bottom - top),
  };
}

/** Moves label positions apart until none is closer than `gap`, and keeps their order. */
export function spread(wanted: readonly number[], gap: number, min: number, max: number): number[] {
  const order = wanted.map((_, i) => i).sort((a, b) => wanted[a]! - wanted[b]! || a - b);
  const out = order.map((i) => Math.min(max, Math.max(min, wanted[i]!)));
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i]!, out[i - 1]! + gap);
  for (let i = out.length - 1; i >= 0; i--) out[i] = Math.min(out[i]!, max - (out.length - 1 - i) * gap);
  const back = [...wanted];
  order.forEach((i, k) => (back[i] = out[k]!));
  return back;
}

export function toCsv(head: readonly string[], rows: readonly (readonly (string | number)[])[]): string {
  const cell = (v: string | number) => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
  return [head, ...rows].map((row) => row.map(cell).join(",")).join("\n") + "\n";
}
