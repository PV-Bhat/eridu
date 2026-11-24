// Flow particles and far-zoom ribbons for one day, from its `resource_flow` events. Pure: the scene only asks where
// each particle is at a clock value, so playback is a function of the cursor and nothing else.
//
//   production     a pulse rising from the building
//   processing     an input pulse dropping into the building
//   consumption    a pulse dropping into the house
//   give, take     an arc from the giving district to the receiving one (the engine exports both ends of a
//                  transfer; only the outgoing end is drawn, so a transfer is one arc). A give in the `policies`
//                  phase is automatic and is drawn as a diamond; one in `actions` is manual and is a round dot
//   escrow_in      an arc from the district to the order on the plaza
//   escrow_out     an arc from the order back to the district (an expired order returns its goods)
//   payout         an arc from the order to each contributor
//   sale           goods from the district to the trader at the gate, and coin back
//
// One flow event is one particle. Its size shows the quantity (`particleSize`), with no upper limit.
// Other causes (tax, upkeep, cost, refund, settled_escrow) are counted and reported, not animated.

import type { ObserverEvent } from "../events.gen";
import { agentName } from "../names";
import type { Anchors, Point } from "./frame";

export type FlowKind = "production" | "processing" | "consumption" | "transfer" | "auto_gift" | "escrow_in" | "escrow_out"
  | "payout" | "sale";

export const FLOW_KINDS: readonly { kind: FlowKind; label: string }[] = [
  { kind: "production", label: "production: rises from the building" },
  { kind: "processing", label: "processing: an input drops into the building" },
  { kind: "consumption", label: "consumption: drops into the house" },
  { kind: "transfer", label: "manual give or take (actions): a round dot from the giver's district to the receiver's" },
  { kind: "auto_gift", label: "automatic policy gift (policies): a diamond from the giver's district to the receiver's" },
  { kind: "escrow_in", label: "delivery to the castle: district to castle" },
  { kind: "escrow_out", label: "goods the castle returned (an order expired): castle to district" },
  { kind: "payout", label: "payout: plaza to each contributor" },
  { kind: "sale", label: "sale to a trader: goods from the district to the gate, coin back" },
];

export interface Particle {
  phase: number; // index into the manifest's phase table
  kind: FlowKind;
  item: string;
  qty: number; // always positive
  from: Point;
  to: Point;
  lift: number; // height of the arc at its middle
  start: number; // within the phase, 0..1
  span: number;
  /** Goods on a cart: the ground points the cart drives through, the length up to each, and the cart's model. */
  way?: { points: Point[]; upTo: number[]; cart: string; horse: number };
  /** For a cart: what the flow is, in words and as facts. A pointer on the cart shows it. */
  told?: { text: string; from: string; to: string; phase: string; by: "policy" | "agent"; order?: string; visit?: string };
}

/** A carted flow is drawn as the cart alone: what it carries shows when the cart is pointed at. The rest are icons. */
export const showsIcon = (p: Particle): boolean => !p.way;

/** How goods travel on the ground: the points of the path between two places, and the cart a seat sends. */
export interface Carts {
  way(from: string, to: string): Point[] | null; // `to`: a seat, "plaza" or "gate"
  cart(seat: string, to: string): string;
}

/** Far zoom: everything one place sent to another in one phase, as one wedge. */
export interface Ribbon { from: Point; to: Point; value: number; item: string } // item: the good with the most value

export interface DayFlows {
  particles: Particle[];
  /** Particles of each phase, as index ranges into `particles` (they are sorted by phase). */
  ranges: [number, number][];
  ribbons: Ribbon[][]; // by phase
  ribbonMax: number; // the largest ribbon value of the day: the width scale
  drawn: Record<string, number>; // flow events animated, by kind
  notAnimated: Record<string, number>; // flow events of causes this view does not animate, by cause
  unplaced: number; // flow events whose building, seat or phase is not in the layout: not drawn
}

/** The fraction of a phase after which every particle has landed. The view shows the phase's results from here. */
export const SETTLE = 0.9;

/** How many phases have happened at a clock value (0 to the number of phases): a phase counts once it has settled. */
export const appliedAt = (clock: number, phaseCount: number): number =>
  Math.max(0, Math.min(phaseCount, Math.floor(clock + 1 - SETTLE + 1e-9)));

/** Where the clock lands when a day is opened: its end, so the city is that day's close, like every other view. */
export const endClock = (phaseCount: number): number => phaseCount;

/** Where a phase button lands: early in the phase, with its first flows in flight and the city as the phase found it. */
export const phaseClock = (phase: number): number => phase + 0.3;

/** A particle's diameter, as a multiple of the diameter for one unit. It grows with the logarithm, without a cap. */
export const particleSize = (qty: number): number => 1 + 0.5 * Math.log10(Math.max(1, Math.abs(qty)));

/** A ribbon's width at its sender, in world units: it grows with the square root of its value. `max` is the day's largest. */
export const ribbonWidth = (value: number, max: number): number => 0.5 + 3.5 * Math.sqrt(value / Math.max(1, max));

const ARC = 0.38, PULSE = 0.3, WINDOW = 0.5, LEAD = 0.02;
/** How high above the ground a cart is picked and its hover label rides (a cart draws no goods icon). */
export const CART_ICON = 1.5;
const CART_WINDOW = 0.22, CART_SPAN = 0.64; // LEAD + CART_WINDOW + CART_SPAN stays under SETTLE

export function dayFlows(events: readonly ObserverEvent[], phases: readonly string[], anchors: Anchors,
  prices: Readonly<Record<string, number>> = {}, carts?: Carts): DayFlows {
  const drawn: Record<string, number> = {};
  const notAnimated: Record<string, number> = {};
  let unplaced = 0;
  const perPhase: Omit<Particle, "phase" | "start" | "span">[][] = phases.map(() => []);
  const wayTo = (seat: string | null, to: string | undefined | null): Particle["way"] => {
    const points = seat && to ? carts?.way(seat, to) : null;
    if (!points || points.length < 2) return undefined;
    const upTo = [0];
    for (let i = 1; i < points.length; i++) upTo.push(upTo[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![2] - points[i - 1]![2]));
    return { points, upTo, cart: carts!.cart(seat!, to!), horse: n };
  };
  const bundles: Map<string, Ribbon & { byItem: Record<string, number> }>[] = phases.map(() => new Map());
  let n = 0;
  for (const e of events) {
    if (e.type !== "resource_flow") continue;
    n++;
    const { cause, item, qty, building, counterpart, order, visit } = e.data;
    const phase = phases.indexOf(e.phase);
    const top = building ? anchors.building.get(building) : undefined;
    const home = e.seat ? anchors.district.get(e.seat) : undefined;
    const wobble = ((n * 2654435761) >>> 0) / 2 ** 32 - 0.5; // spreads flows that share both ends
    let kind: FlowKind, ends: [Point, Point] | undefined;
    let hub: { key: string; at: Point } | undefined; // the other end of an arc, as the ribbons see it
    if (cause === "production") {
      kind = cause;
      ends = top && [top, [top[0], top[1] + 1.8, top[2]]];
    } else if (cause === "processing" || cause === "consumption") {
      kind = cause;
      ends = top && [[top[0] + 0.5 + wobble * 0.4, top[1] + 2, top[2] + 0.5], top];
    } else if (cause === "give" || cause === "take") {
      if (qty > 0) continue; // the receiving end of a transfer already drawn from its giving end
      kind = e.phase === "policies" ? "auto_gift" : "transfer";
      const to = counterpart ? anchors.district.get(counterpart) : undefined;
      ends = home && to && [home, to];
      hub = to && { key: counterpart!, at: to };
    } else if (cause === "sale") {
      kind = cause;
      hub = { key: `visit:${visit}`, at: (visit && anchors.stall.get(visit)) || anchors.gate };
      ends = home && (qty < 0 ? [home, hub.at] : [hub.at, home]);
    } else if (cause === "escrow_in" || cause === "escrow_out" || cause === "payout") {
      kind = cause;
      const crate = (order && anchors.order.get(order)) || anchors.plaza;
      hub = { key: "plaza", at: anchors.plaza }; // ribbons join districts and the plaza, not single orders
      ends = home && (qty < 0 ? [home, crate] : [crate, home]);
    } else {
      notAnimated[cause] = (notAnimated[cause] ?? 0) + 1;
      continue;
    }
    if (!ends || phase < 0) {
      unplaced++;
      continue;
    }
    drawn[kind] = (drawn[kind] ?? 0) + 1;
    const [from, to] = ends;
    const lift = hub ? 2 + 0.18 * Math.hypot(from[0] - to[0], from[2] - to[2]) + wobble : 0;
    // Goods a seat sends go by cart along the path: to another seat, to the castle for an order, to the docks
    // for a trader. What comes back (coin, a payout, returned goods) is drawn as an icon in the air.
    const way = qty < 0 && e.seat ? (kind === "transfer" || kind === "auto_gift" ? wayTo(e.seat, counterpart)
      : kind === "escrow_in" ? wayTo(e.seat, "plaza") : kind === "sale" ? wayTo(e.seat, "gate") : undefined) : undefined;
    let told: Particle["told"];
    if (way && e.seat) {
      const amount = `${Math.abs(qty).toLocaleString("en")} ${item}`, by = e.phase === "policies" ? "policy" : "agent";
      const sender = `${agentName(e.seat)}${by === "policy" ? "'s policy" : ""}`;
      told = kind === "sale" ? { text: `${sender} → the docks · sells ${amount}`, from: e.seat, to: "gate", phase: e.phase, by, visit: visit ?? undefined }
        : kind === "escrow_in" ? { text: `${sender} → the castle · ${amount} for order ${order ?? "?"}`, from: e.seat, to: "plaza", phase: e.phase, by, order: order ?? undefined }
        : { text: `${sender} → ${agentName(counterpart ?? "?")} · ${amount}`, from: e.seat, to: counterpart ?? "?", phase: e.phase, by };
    }
    perPhase[phase]!.push({ kind, item, qty: Math.abs(qty), from, to, lift, way, told });
    if (hub && home) {
      const out = from === home;
      const key = out ? `${e.seat}>${hub.key}` : `${hub.key}>${e.seat}`;
      const r = bundles[phase]!.get(key)
        ?? bundles[phase]!.set(key, { from: out ? home : hub.at, to: out ? hub.at : home, value: 0, item, byItem: {} }).get(key)!;
      const value = Math.abs(qty) * (prices[item] ?? 1);
      r.value += value;
      r.byItem[item] = (r.byItem[item] ?? 0) + value;
      if (r.byItem[item]! > (r.byItem[r.item] ?? 0)) r.item = item;
    }
  }
  const particles: Particle[] = [];
  const ranges: [number, number][] = [];
  perPhase.forEach((list, phase) => {
    const first = particles.length;
    // A cart is on the road for most of its phase, so it can be seen and followed; the carts leave close together.
    list.forEach((f, i) => particles.push(f.way ? { ...f, phase, start: LEAD + CART_WINDOW * (i / list.length), span: CART_SPAN }
      : { ...f, phase, start: LEAD + WINDOW * (i / list.length), span: f.lift ? ARC : PULSE }));
    ranges.push([first, particles.length]);
  });
  const ribbons = bundles.map((m) => [...m.values()].map(({ from, to, value, item }) => ({ from, to, value, item })));
  const ribbonMax = Math.max(0, ...ribbons.flat().map((r) => r.value));
  return { particles, ranges, ribbons, ribbonMax, drawn, notAnimated, unplaced };
}

/**
 * Where a particle is at `u`, the fraction of its phase that has passed. Writes x, y, z into `out` and returns the
 * particle's opacity, or 0 when it is not in flight.
 */
export function particleAt(p: Particle, u: number, out: { x: number; y: number; z: number; yaw?: number }): number {
  const s = (u - p.start) / p.span;
  if (!(s > 0 && s < 1)) return 0;
  const e = s * s * (3 - 2 * s);
  if (p.way) {
    // On a cart: along the path at an even pace. `yaw` is the way the cart faces; the icon rides above it.
    const { points, upTo } = p.way, far = s * upTo[upTo.length - 1]!;
    let i = 1;
    while (i < points.length - 1 && upTo[i]! < far) i++;
    const a = points[i - 1]!, b = points[i]!, t = (far - upTo[i - 1]!) / Math.max(1e-9, upTo[i]! - upTo[i - 1]!);
    out.x = a[0] + (b[0] - a[0]) * t;
    out.y = CART_ICON;
    out.z = a[2] + (b[2] - a[2]) * t;
    out.yaw = Math.atan2(b[0] - a[0], b[2] - a[2]);
    return Math.min(1, s * 10, (1 - s) * 10);
  }
  out.x = p.from[0] + (p.to[0] - p.from[0]) * e;
  out.y = p.from[1] + (p.to[1] - p.from[1]) * e + p.lift * 4 * e * (1 - e);
  out.z = p.from[2] + (p.to[2] - p.from[2]) * e;
  return Math.min(1, s * 6, (1 - s) * 6);
}
