/**
 * Per-seat daily record of one run, small enough to load on a phone (about 4 to 40 KB on the wire, against 1 to 5 MB
 * for the 3D replay). Written by `scripts/build-lens-slices.mjs`.
 *
 * Seats are numbered from 0. In `trade`, `seats.length` is the Citadel and `seats.length + 1` is the Harbor.
 */
import { resolvePublicUrl } from "../../public-url";
import type { LensId } from "./lenses";

/** Flat rows of from, to, tag, amount. */
type EdgeRows = readonly number[];

export interface DetailSlice {
  readonly v: 1;
  readonly id: string;
  readonly seats: readonly string[];
  readonly craft: readonly string[];
  readonly days: readonly number[];
  readonly score: readonly number[];
  /** The next eight are indexed by seat, then by day. */
  readonly wealth: readonly (readonly number[])[];
  readonly homes: readonly (readonly number[])[];
  readonly fields: readonly (readonly number[])[];
  readonly workshops: readonly (readonly number[])[];
  /** One string of 0 and 1 per seat. */
  readonly awake: readonly string[];
  readonly rules: readonly (readonly number[])[];
  readonly fired: readonly (readonly number[])[];
  readonly refused: readonly (readonly number[])[];
  /** Goods by day. Tag 1: a policy sent the load. */
  readonly trade: readonly EdgeRows[];
  /** Program reads between seats by day. Tag 1: the link is broken. */
  readonly links: readonly EdgeRows[];
  /** Direct messages by day. */
  readonly direct: readonly EdgeRows[];
  /** Senders of broadcasts by day. */
  readonly broadcast: readonly (readonly number[])[];
  /** Sender, receiver (-1 for everyone) and text. */
  readonly quotes: readonly (readonly [number, number, string] | null)[];
  /** Rules with a literal day bound: seat, name, last day it can fire, first and last day installed. */
  readonly flags: readonly (readonly [number, string, number, number, number])[];
  /** Per seat, the rule that ran on the most days, and that number of days. */
  readonly topRule: readonly (readonly [string, number] | null)[];
  /** Civic works in the order they were finished, with the day. */
  readonly civic: readonly (readonly [string, number])[];
}

export interface Edge {
  readonly from: number;
  readonly to: number;
  /** Sent by a policy in trade, broken in policy links. */
  readonly tag: boolean;
  readonly amount: number;
}

export function edges(rows: EdgeRows | undefined): Edge[] {
  const out: Edge[] = [];
  for (let i = 0; rows && i + 3 < rows.length; i += 4) {
    out.push({ from: rows[i]!, to: rows[i + 1]!, tag: rows[i + 2] === 1, amount: rows[i + 3]! });
  }
  return out;
}

/** Everything that the map and the readout need for one day. */
export interface DayView {
  readonly day: number;
  readonly score: number;
  readonly seats: readonly SeatDay[];
  readonly trade: readonly Edge[];
  readonly links: readonly Edge[];
  readonly direct: readonly Edge[];
  readonly broadcast: readonly number[];
  readonly quote: DetailSlice["quotes"][number];
  readonly civic: readonly string[];
}

export interface SeatDay {
  readonly name: string;
  readonly craft: string;
  readonly wealth: number;
  /** Share of the wealth that all agents hold, 0 to 1. */
  readonly share: number;
  readonly homes: number;
  readonly fields: number;
  readonly workshops: number;
  readonly buildings: number;
  readonly awake: boolean;
  readonly rules: number;
  readonly fired: number;
  readonly refused: number;
  /** Installed rules that stop on a fixed day, and how many of them have already stopped. */
  readonly dated: number;
  readonly expired: number;
  readonly topRule: string | null;
}

/** The index of a day, clamped to the record. */
export const dayIndex = (s: DetailSlice, day: number): number =>
  Math.max(0, Math.min(s.days.length - 1, Math.round(day) - s.days[0]!));

export function readDay(s: DetailSlice, wanted: number): DayView {
  const d = dayIndex(s, wanted);
  const day = s.days[d]!;
  const total = s.wealth.reduce((sum, row) => sum + Math.max(0, row[d]!), 0);
  const installed = s.flags.filter((f) => f[3] <= day && day <= f[4]);
  return {
    day,
    score: s.score[d]!,
    seats: s.seats.map((name, i) => {
      const [homes, fields, workshops] = [s.homes[i]![d]!, s.fields[i]![d]!, s.workshops[i]![d]!];
      const dated = installed.filter((f) => f[0] === i);
      return {
        name,
        craft: s.craft[i] ?? "",
        wealth: s.wealth[i]![d]!,
        share: total > 0 ? Math.max(0, s.wealth[i]![d]!) / total : 0,
        homes, fields, workshops,
        buildings: homes + fields + workshops,
        awake: s.awake[i]![d] === "1",
        rules: s.rules[i]![d]!,
        fired: s.fired[i]![d]!,
        refused: s.refused[i]![d]!,
        dated: dated.length,
        expired: dated.filter((f) => f[2] < day).length,
        topRule: s.topRule[i]?.[0] ?? null,
      };
    }),
    trade: edges(s.trade[d]),
    links: edges(s.links[d]),
    direct: edges(s.direct[d]),
    broadcast: s.broadcast[d] ?? [],
    quote: s.quotes[d] ?? null,
    civic: s.civic.filter(([, since]) => since <= day).map(([name]) => name),
  };
}

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const amounts = (rows: EdgeRows, tag?: number) =>
  rows.reduce((total, amount, i) => total + (i % 4 === 3 && (tag === undefined || rows[i - 1] === tag) ? amount : 0), 0);

/** Share of the wealth held by the two richest seats, 0 to 1. */
export function topTwoShare(wealth: readonly number[]): number {
  const held = wealth.map((w) => Math.max(0, w)).sort((a, b) => b - a);
  const total = sum(held);
  return total > 0 ? (held[0]! + (held[1] ?? 0)) / total : 0;
}

/** The daily line under the map for one lens. `part` is a second value inside the first. */
export function lensSeries(s: DetailSlice, lens: LensId): { readonly whole: number[]; readonly part: number[] | null } {
  const perDay = (rows: readonly (readonly number[])[]) => s.days.map((_, d) => sum(rows.map((row) => row[d]!)));
  switch (lens) {
    case "city":
      return { whole: perDay([...s.homes, ...s.fields, ...s.workshops]), part: null };
    case "agents":
      return { whole: s.days.map((_, d) => topTwoShare(s.wealth.map((row) => row[d]!))), part: null };
    case "trade":
      return { whole: s.trade.map((rows) => amounts(rows)), part: s.trade.map((rows) => amounts(rows, 1)) };
    case "policies":
      return { whole: perDay(s.fired), part: null };
    case "signals": {
      const direct = s.direct.map((rows) => amounts(rows));
      return { whole: direct.map((n, d) => n + s.broadcast[d]!.length), part: direct };
    }
    case "awake":
      return { whole: s.days.map((_, d) => s.awake.filter((row) => row[d] === "1").length), part: null };
    case "score":
      return { whole: [...s.score], part: null };
  }
}

const cache = new Map<string, Promise<DetailSlice>>();

/** Loads one slice once. A failed load is forgotten, so a retry asks again. */
export function loadDetail(id: string): Promise<DetailSlice> {
  let hit = cache.get(id);
  if (!hit) {
    hit = fetch(resolvePublicUrl(`/corpus/lens/detail/${id}.json`)).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<DetailSlice>;
    });
    hit.catch(() => cache.delete(id));
    cache.set(id, hit);
  }
  return hit;
}
