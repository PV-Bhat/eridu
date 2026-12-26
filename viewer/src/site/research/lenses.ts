/** The seven lenses: their words, and the three numbers that each one reports for a day. */
import { MONUMENT_TIERS, monumentCount } from "../../prototype/monument-tiers";
import { topTwoShare, type DayView, type Edge } from "./slice";

/** The ids that the 3D viewer uses for the same lenses. */
export type LensId = "city" | "agents" | "trade" | "policies" | "signals" | "awake" | "score";

export interface Lens {
  readonly id: LensId;
  readonly label: string;
  /** What the lens shows, in one line. */
  readonly look: string;
  /** What the daily line counts. */
  readonly series: string;
}

export const LENSES: readonly Lens[] = [
  { id: "city", label: "City", look: "What stands on the ground, whatever the agents say about it.", series: "Buildings" },
  { id: "agents", label: "Ownership", look: "How the wealth is spread over the agents.", series: "Wealth held by the top two" },
  { id: "trade", label: "Trade", look: "Who sends goods and who receives them.", series: "Goods moved" },
  { id: "policies", label: "Policies", look: "Whose rules ran, and whose rules act on someone else.", series: "Rules run" },
  { id: "signals", label: "Comms", look: "Who wrote to whom.", series: "Messages" },
  { id: "awake", label: "Awake", look: "Who is awake, and whose rules run while they sleep.", series: "Agents awake" },
  { id: "score", label: "Economy", look: "Wealth of each district as a column.", series: "City score" },
];

const byId = new Map<string, Lens>(LENSES.map((l) => [l.id, l]));
export const lensById = (id: LensId): Lens => byId.get(id)!;
/** Reads a lens id from a link. Labels work too, so `?lens=comms` opens Comms. */
export function parseLens(value: string | null | undefined): LensId | null {
  const wanted = value?.toLowerCase();
  return LENSES.find((l) => l.id === wanted || l.label.toLowerCase() === wanted)?.id ?? null;
}

export interface Metric {
  readonly label: string;
  readonly value: string;
}

const whole = (n: number) => Math.round(n).toLocaleString("en-US");
export const percent = (share: number): string => `${(share * 100).toFixed(share < 0.0995 && share > 0 ? 1 : 0)}%`;

/** Three figures at most: "848", "24.6K", "1.21M", "852M". */
export function compact(n: number): string {
  for (const [size, unit] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) {
    if (Math.abs(n) >= size) return `${Number((n / size).toPrecision(3))}${unit}`;
  }
  return whole(n);
}

export function gini(values: readonly number[]): number {
  const v = values.map((x) => Math.max(0, x)).sort((a, b) => a - b);
  const total = v.reduce((a, b) => a + b, 0);
  if (v.length < 2 || total === 0) return 0;
  const ranked = v.reduce((acc, x, i) => acc + (i + 1) * x, 0);
  return (2 * ranked) / (v.length * total) - (v.length + 1) / v.length;
}

const amount = (rows: readonly Edge[]) => rows.reduce((n, e) => n + e.amount, 0);
const pairs = (rows: readonly Edge[]) => new Set(rows.map((e) => `${e.from}>${e.to}`)).size;

export function lensMetrics(view: DayView, lens: LensId): Metric[] {
  const { seats } = view;
  const total = (pick: (s: DayView["seats"][number]) => number) => seats.reduce((n, s) => n + pick(s), 0);
  const wealth = seats.map((s) => s.wealth);
  switch (lens) {
    case "city":
      return [
        { label: "Buildings", value: whole(total((s) => s.buildings)) },
        { label: "Monuments", value: `${monumentCount(view.score)} of ${MONUMENT_TIERS.length}` },
        { label: "Civic works", value: whole(view.civic.length) },
      ];
    case "agents":
      return [
        { label: "Held by the top two", value: seats.length > 1 ? percent(topTwoShare(wealth)) : "100%" },
        { label: "In an even split", value: percent(Math.min(1, 2 / seats.length)) },
        { label: "Gini index", value: gini(wealth).toFixed(2) },
      ];
    case "trade": {
      const moved = amount(view.trade);
      return [
        { label: "Goods moved", value: whole(moved) },
        { label: "Sent by rules", value: moved ? percent(amount(view.trade.filter((e) => e.tag)) / moved) : "0%" },
        { label: "Blocked orders", value: whole(total((s) => s.refused)) },
      ];
    }
    case "policies":
      return [
        { label: "Rules installed", value: whole(total((s) => s.rules)) },
        { label: "Runs today", value: whole(total((s) => s.fired)) },
        { label: "Stop on a fixed day", value: whole(total((s) => s.dated)) },
      ];
    case "signals": {
      const writers = new Set([...view.direct.map((e) => e.from), ...view.broadcast]);
      return [
        { label: "Direct messages", value: whole(amount(view.direct)) },
        { label: "Broadcasts", value: whole(view.broadcast.length) },
        { label: "Silent agents", value: `${seats.length - writers.size} of ${seats.length}` },
      ];
    }
    case "awake":
      return [
        { label: "Awake", value: `${seats.filter((s) => s.awake).length} of ${seats.length}` },
        { label: "Rules run while asleep", value: whole(total((s) => (s.awake ? 0 : s.fired))) },
        { label: "Pairs linked by rules", value: whole(pairs(view.links.filter((e) => !e.tag))) },
      ];
    case "score":
      return [
        { label: "City score", value: compact(view.score) },
        { label: "Held by an average agent", value: compact(total((s) => s.wealth) / seats.length) },
        { label: "Richest agent", value: compact(Math.max(...wealth)) },
      ];
  }
}
