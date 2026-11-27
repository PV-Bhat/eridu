// The city's state at a moment inside a day: the previous day's closing snapshot plus this day's events up to that
// moment. Pure. It applies no game rule: every change is an exported event, copied onto the state.
//
// `applied` counts the phases whose events have happened: 0 is the previous day's close, `phases.length` is this
// day's close and equals this day's snapshot.

import type { ObserverEvent } from "../events.gen";
import type { MonumentBuilt, MonumentProject, Snapshot } from "../types";

export interface BuildingNow {
  id: string;
  owner: string;
  type: string;
  level: number;
  pending: string | null; // "build", "upgrade" or null
  active: number | null; // houses: the active level
  staffed: number;
  starved: boolean; // has workers, but its last production phase made nothing
}

/** A building's state in one or two words. */
export function buildingStatus(b: BuildingNow): "being built" | "being upgraded" | "starved" | "idle" | "working" | "lived in" | "empty" {
  if (b.pending === "build") return "being built";
  if (b.pending === "upgrade") return "being upgraded";
  if (b.type === "house") return b.active === 0 ? "empty" : "lived in";
  return b.starved ? "starved" : b.staffed === 0 ? "idle" : "working";
}

export interface OrderNow {
  id: string;
  deadline: number;
  status: string;
  basket: Record<string, number>;
  delivered: Record<string, number>;
}

/** A trader visit. */
export interface Visit {
  id: string;
  announced: number | null; // day; null when the announcement was not read
  open: number | null;
  close: number | null;
  price: Record<string, number>;
  quota: Record<string, number>; // for the whole visit
  sold: Record<string, number> | null; // so far; null when the export does not say (before draft 3)
}

export interface SeatNow { workers: number | null; money: number | null; stock: number | null }

/** The castle (E10 guild_halls, E11 castle): its level, and the works toward its next level. */
export interface CastleNow {
  level: number;
  bill: Record<string, number>;
  delivered: Record<string, number>;
  escrow: Record<string, Record<string, number>>; // by seat
  /** The day's events changed it: "completed" (a level reached at this day's close) or "refunded". */
  news: "completed" | "refunded" | null;
  book_value?: number;
}

/** The monuments (E11 castle): one project under way per kind, and the ones built, in the order they were built. */
export interface MonumentsNow {
  projects: Map<string, MonumentProject>;
  built: MonumentBuilt[];
  /** The kinds whose project the day's events completed or refunded so far. */
  news: Map<string, "completed" | "refunded">;
  /** What the standing buyers ("tavern", "pilgrims") bought so far today, by good. */
  bought: Map<string, Record<string, number>>;
}

/** The standing buyers of the monuments (E11 castle): sales to them are `trader_sale` events with these visits. */
export const STANDING_BUYERS: Readonly<Record<string, string>> = { tavern: "tavern", pilgrims: "temple" };

export interface DayState {
  buildings: Map<string, BuildingNow>;
  orders: OrderNow[]; // open, or closed today
  seats: Record<string, SeatNow>;
  visits: { visit: Visit; open: boolean }[]; // announced or open now
  /** Only in a game with castle levels (guild_halls). */
  castle?: CastleNow;
  /** Only in a game with monuments (castle). */
  monuments?: MonumentsNow;
}

const sum = (r: Record<string, number> | undefined) => Object.values(r ?? {}).reduce((a, b) => a + b, 0);

/** Every visit announced in these events. */
export function visitsIn(events: readonly ObserverEvent[]): Visit[] {
  const out: Visit[] = [];
  for (const e of events) {
    if (e.type !== "trader_announced") continue;
    out.push({ id: e.data.visit, announced: e.day, open: e.data.open, close: e.data.close,
      price: e.data.price as Record<string, number>, quota: e.data.quota as Record<string, number>,
      sold: null });
  }
  return out;
}

/** The buildings that made something in these events. */
function producers(events: readonly ObserverEvent[] | undefined): Set<string> | null {
  if (!events) return null;
  const made = new Set<string>();
  for (const e of events) {
    if (e.type === "resource_flow" && e.data.cause === "production" && e.data.qty > 0 && e.data.building) made.add(e.data.building);
  }
  return made;
}

export function dayState(input: {
  day: number;
  /** The previous day's snapshot. Without it the state is this day's close in every phase. */
  prev: Snapshot | null;
  snapshot: Snapshot;
  events: readonly ObserverEvent[];
  /** The previous day's events: they say which workshops were starved before today's production. */
  eventsBefore?: readonly ObserverEvent[];
  /** Old exports only (snapshots without `traders`): the visits announced on earlier days, from their events. */
  visits?: readonly Visit[];
  phases: readonly string[];
  applied: number;
}): DayState {
  const { day, prev, snapshot, phases, applied } = input;
  const base = prev ?? snapshot;
  const events = prev ? input.events.filter((e) => { const at = phases.indexOf(e.phase); return at >= 0 && at < applied; }) : [];

  const buildings = new Map<string, BuildingNow>();
  for (const b of Object.values(base.buildings)) {
    buildings.set(b.id, { id: b.id, owner: b.owner, type: b.type, level: b.level, pending: b.pending, active: b.active,
      staffed: b.staffed, starved: false });
  }
  const orders = new Map<string, OrderNow>();
  for (const o of Object.values(base.orders)) {
    if (o.status === "open") orders.set(o.id, { id: o.id, deadline: o.deadline, status: o.status, basket: o.basket, delivered: { ...o.delivered } });
  }
  // Visits come from the snapshot the state starts from. From the previous close, a visit is there through its
  // closing day and is open if it opened on an earlier day; from this day's close, it is gone once closed.
  const known: Visit[] = base.traders
    ? Object.values(base.traders).map((t) => ({ id: t.id, announced: t.announce, open: t.open, close: t.close, price: t.price,
      quota: t.quota, sold: { ...t.sold } }))
    : (input.visits ?? []).filter((v) => v.announced !== null && v.announced < day);
  const last = prev ? day : day + 1; // the first day whose start still has the visit
  const visits = new Map<string, { visit: Visit; open: boolean }>();
  for (const v of known) if ((v.close ?? Infinity) >= last) visits.set(v.id, { visit: v, open: (v.open ?? Infinity) < last });
  const workers: Record<string, number> = {};
  let staffedToday = false;
  const c0 = base.castle;
  const castle: CastleNow | undefined = c0 && { level: c0.level, bill: { ...c0.bill }, delivered: { ...c0.delivered },
    escrow: Object.fromEntries(Object.entries(c0.escrow ?? {}).map(([k, v]) => [k, { ...v }])), news: null, book_value: c0.book_value };
  const m0 = base.monuments;
  const copy = (p: MonumentProject): MonumentProject => ({ ...p, bill: { ...p.bill }, delivered: { ...p.delivered },
    escrow: Object.fromEntries(Object.entries(p.escrow ?? {}).map(([k, v]) => [k, { ...v }])), contributors: [...(p.contributors ?? [])] });
  const monuments: MonumentsNow | undefined = m0 && { projects: new Map(Object.entries(m0.projects ?? {}).map(([k, p]) => [k, copy(p)])),
    built: [...(m0.built ?? [])], news: new Map(), bought: new Map() };

  for (const e of events) {
    if (e.type === "building_placed" && e.seat) {
      // The event has no active level. It does not change on the day of placing, so the day's snapshot has it.
      buildings.set(e.data.building, { id: e.data.building, owner: e.seat, type: e.data.building_type, level: 0, pending: "build",
        active: snapshot.buildings[e.data.building]?.active ?? null, staffed: 0, starved: false });
    } else if (e.type === "building_state_changed") {
      const b = buildings.get(e.data.building);
      if (!b) continue;
      if (e.data.state === "demolished") buildings.delete(b.id);
      else if (e.data.state === "upgrading") b.pending = "upgrade";
      else if (e.data.state === "active") Object.assign(b, { pending: null, level: e.data.level ?? b.level });
      else if (e.data.state === "active_level") b.active = e.data.active ?? b.active;
    } else if (e.type === "staffing") {
      staffedToday = true;
      const at = e.data.buildings as Record<string, number>;
      for (const b of buildings.values()) if (b.owner === e.seat) b.staffed = at[b.id] ?? 0;
    } else if (e.type === "population_changed" && e.seat) {
      workers[e.seat] = e.data.workers;
    } else if (e.type === "commission_opened") {
      orders.set(e.data.order, { id: e.data.order, deadline: e.data.deadline, status: "open", basket: e.data.basket as Record<string, number>,
        delivered: {} });
    } else if (e.type === "commission_progressed") {
      const o = orders.get(e.data.order);
      if (o) o.delivered[e.data.good] = (o.delivered[e.data.good] ?? 0) + e.data.qty;
    } else if (e.type === "commission_closed") {
      const o = orders.get(e.data.order);
      if (o) o.status = e.data.status;
    } else if (e.type === "trader_announced") {
      visits.set(e.data.visit, { visit: { ...visitsIn([e])[0]!, sold: {} }, open: false }); // announced today: nothing sold yet
    } else if (e.type === "trader_opened") {
      const v = visits.get(e.data.visit);
      if (v) v.open = true;
      else visits.set(e.data.visit, { visit: { id: e.data.visit, announced: null, open: day, close: null, price: {}, quota: {}, sold: null }, open: true });
    } else if (e.type === "trader_sale" && monuments && e.data.visit in STANDING_BUYERS) {
      const got = monuments.bought.get(e.data.visit) ?? monuments.bought.set(e.data.visit, {}).get(e.data.visit)!;
      got[e.data.good] = (got[e.data.good] ?? 0) + e.data.qty;
    } else if (e.type === "trader_sale") {
      const sold = visits.get(e.data.visit)?.visit.sold;
      if (sold) sold[e.data.good] = (sold[e.data.good] ?? 0) + e.data.qty;
    } else if (e.type === "trader_closed") {
      visits.delete(e.data.visit);
    } else if (e.type === "castle_progressed" && castle && e.seat) {
      const { good, qty } = e.data as { good: string; qty: number };
      castle.delivered[good] = (castle.delivered[good] ?? 0) + qty;
      const mine = castle.escrow[e.seat] ??= {};
      mine[good] = (mine[good] ?? 0) + qty;
    } else if (e.type === "castle_completed" && castle) {
      Object.assign(castle, { level: (e.data as { level?: number }).level ?? 1, delivered: {}, escrow: {}, news: "completed",
        book_value: e.data.book_value });
      // the next level's bill is in the day's closing snapshot
      if (snapshot.castle && snapshot.castle.level === castle.level) castle.bill = { ...snapshot.castle.bill };
    } else if (e.type === "monument_opened" && monuments && e.seat) {
      monuments.projects.set(e.data.kind, { kind: e.data.kind, opened_day: day, opener: e.seat, bill: { ...(e.data.bill as Record<string, number>) },
        delivered: {}, escrow: {}, contributors: [] });
    } else if (e.type === "monument_progressed" && monuments && e.seat) {
      const p = monuments.projects.get(e.data.kind);
      if (!p) continue;
      p.delivered[e.data.good] = (p.delivered[e.data.good] ?? 0) + e.data.qty;
      const mine = p.escrow[e.seat] ??= {};
      mine[e.data.good] = (mine[e.data.good] ?? 0) + e.data.qty;
      if (!p.contributors.includes(e.seat)) {
        const order = Object.keys(snapshot.seats), at = (x: string) => (order.includes(x) ? order.indexOf(x) : order.length);
        p.contributors = [...p.contributors, e.seat].sort((a, b) => at(a) - at(b)); // in seat order, as the engine keeps them
      }
    } else if (e.type === "monument_completed" && monuments) {
      monuments.projects.delete(e.data.kind);
      monuments.built.push({ kind: e.data.kind, completed_day: day, book_value: e.data.book_value, contributors: e.data.contributors,
        owner: e.data.owner });
      monuments.news.set(e.data.kind, "completed");
    } else if (e.type === "monument_refunded" && monuments) {
      monuments.projects.delete(e.data.kind);
      monuments.news.set(e.data.kind, "refunded");
    } else if (e.type === "castle_refunded" && castle) {
      Object.assign(castle, { delivered: {}, escrow: {}, news: "refunded" });
    }
  }

  // A staffed workshop that made nothing in its last production phase is starved.
  const made = producers(staffedToday ? events : prev ? input.eventsBefore : input.events);
  // A guild hall makes no goods: its staffed workers give policy-only actions (E10 guild_halls), so it is never starved.
  if (made) for (const b of buildings.values()) b.starved = b.staffed > 0 && b.type !== "house" && b.type !== "guild hall" && !made.has(b.id);

  // Holdings: the exported state after the last applied phase. Before the first phase, the previous close.
  const after = applied > 0 ? snapshot.phases?.[phases[Math.min(applied, phases.length) - 1] ?? ""] : undefined;
  const seats: Record<string, SeatNow> = {};
  for (const seat of new Set([...Object.keys(base.seats), ...Object.keys(snapshot.seats)])) {
    const s = (prev && applied === 0 ? prev.seats[seat] : snapshot.seats[seat]) ?? base.seats[seat];
    const at = after?.[seat];
    seats[seat] = { workers: workers[seat] ?? base.seats[seat]?.workers ?? null,
      money: at ? at.money : s ? s.coin - s.debt : null, stock: at ? sum(at.stock) : s ? sum(s.stock) : null };
  }
  return { buildings, orders: [...orders.values()], seats, visits: [...visits.values()], ...(castle ? { castle } : {}),
    ...(monuments ? { monuments } : {}) };
}
