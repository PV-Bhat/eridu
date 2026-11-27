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
// With carts (the City), everything travels on the roads: goods by cart; a sale is a round trip, the cart coming
// back from the docks with gold on its bed; an order's payout leaves the castle on a covered treasury wagon that
// drives to each contributor in turn and leaves a gold pile in its yard; a coin gift goes by a rider in the
// sender's colour with a sack; goods an expired order returns ride back on the agent's own cart. Without carts
// (and when a road is missing), a flow is an icon on an arc, as before.
//
// One flow event is one particle (with carts, a sale's coin joins its goods' cart, and an order's payouts share
// one wagon). Its size shows the quantity (`particleSize`), with no upper limit.
// Other causes (tax, upkeep, cost, refund, settled_escrow) are counted and reported, not animated.

import type { ObserverEvent } from "../events.gen";
import { agentName } from "../names";
import type { Anchors, Point } from "./frame";
import { idHash, MONUMENT_LOOKS, monumentName } from "./looks";

export type FlowKind = "production" | "processing" | "consumption" | "transfer" | "auto_gift" | "escrow_in" | "escrow_out"
  | "payout" | "sale";

export const FLOW_KINDS: readonly { kind: FlowKind; label: string }[] = [
  { kind: "production", label: "production: rises from the building" },
  { kind: "processing", label: "processing: an input drops into the building" },
  { kind: "consumption", label: "consumption: drops into the house" },
  { kind: "transfer", label: "manual give or take (actions): a round dot from the giver's district to the receiver's" },
  { kind: "auto_gift", label: "automatic policy gift (policies): a diamond from the giver's district to the receiver's" },
  { kind: "escrow_in", label: "delivery to the castle: district to castle" },
  { kind: "escrow_out", label: "goods the castle returned (an order expired): castle to district, on the agent's cart" },
  { kind: "payout", label: "payout: the castle's wagon to each contributor in turn" },
  { kind: "sale", label: "sale to a trader: goods from the district to the gate, and the cart back with gold" },
];

export interface Particle {
  phase: number; // index into the manifest's phase table
  kind: FlowKind;
  item: string;
  qty: number; // always positive
  from: Point;
  to: Point;
  lift: number; // height of the arc at its middle
  start: number; // within the phase, 0..1 (below 0 for a trip carried on from an earlier phase)
  span: number; // in phases: a cart's can be more than 1, and the trip carries on into the next phases
  /** A copy of a trip that began in an earlier phase (or on the day before): it only drives on. */
  carried?: boolean;
  /** Goods on a cart: the ground points the cart drives through, the length up to each, and the cart's model.
   *  `rider`: coin on a horse of that model (no cart). `loads`: what rides on the bed from a share (0 to 1) of the way
   *  on ("" for nothing). `drops`: gold left at each stop, from the share of the way where the stop is. */
  way?: { points: Point[]; upTo: number[]; cart: string; horse: number; rider?: string; pawn?: string;
    loads?: { from: number; model: string }[]; drops?: { at: number; point: Point; model: string }[] };
  /** For a cart: what the flow is, in words and as facts. A pointer on the cart shows it. */
  told?: { text: string; from: string; to: string; phase: string; by: "policy" | "agent"; order?: string; visit?: string };
}

/** A carted flow is drawn as the cart alone: what it carries shows when the cart is pointed at. The rest are icons. */
export const showsIcon = (p: Particle): boolean => !p.way;

/** How goods travel on the ground: the points of the path between two places, and the cart a seat sends. */
export interface Carts {
  way(from: string, to: string): Point[] | null; // `to`: a seat, "plaza" or "gate"
  cart(seat: string, to: string): string;
  /** A seat's riding horse (coin gifts), and the agent's meeple that rides it. Without a horse, coin gifts go by cart like goods. */
  horse?(seat: string): string;
  pawn?(seat: string): string;
  /** The gold model for an amount of coin: a sale's, one contributor's payout, or an order's whole payout. */
  gold?(kind: "sale" | "payout" | "order", coin: number): string;
  /** The treasury wagon that carries an order's payout from the castle. Without it, payouts fly as icons. */
  wagon?: string;
  /** A seat with several districts: the district ("seat" or "seat#k") a good leaves from, and the receiver's district
   *  nearest to a place. Without them, every district is the seat's home. */
  from?(seat: string, item: string): string;
  nearest?(seat: string, near: string): string;
}

/** Where `coin` stands among `amounts` (its mid-rank, 0 to 1), in quarters: 0 small, 1, 2, 3 large. With no amounts,
 *  the middle. */
export function goldStep(coin: number, amounts: readonly number[]): 0 | 1 | 2 | 3 {
  if (!amounts.length) return 1;
  let below = 0, same = 0;
  for (const a of amounts) if (a < coin) below++; else if (a === coin) same++;
  return Math.min(3, Math.floor((4 * (below + same / 2)) / amounts.length)) as 0 | 1 | 2 | 3;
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
  /** Trips still on the road when the day ends: they finish in the next day's first phases (`dayFlows`' `carriedIn`). */
  carriedOut: Particle[];
}

/** The fraction of a phase after which every particle has landed. The view shows the phase's results from here. */
export const SETTLE = 0.9;

// The monuments' standing buyers (E11 castle): the tavern buys wine and the temple's pilgrims buy bread and wine. Their
// sales go to the castle's green, where the monuments stand, not to the docks.
const standing = (visit: string) => visit === "tavern" || visit === "pilgrims";
const buyerName = (visit: string | null | undefined) => visit === "tavern" ? "the tavern" : visit === "pilgrims" ? "the pilgrims" : "the docks";

// What a delivery to the castle is for: one of its orders, its next level ("castle"), or a monument (E11).
const forWhat = (order: string | null | undefined) => order === "castle" ? "for the castle's next level"
  : order && MONUMENT_LOOKS[order] ? `for the ${monumentName(order).toLowerCase()}` : `for order ${order ?? "?"}`;
const unfinished = (order: string | null | undefined) => order === "castle" ? "the castle's works were not finished"
  : order && MONUMENT_LOOKS[order] ? `the ${monumentName(order).toLowerCase()} was not finished` : `order ${order ?? "?"} expired`;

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
const CART_WINDOW = 0.22;
/**
 * Every cart, wagon and rider drives at one speed, in world units per phase, so a longer road takes longer. It is set
 * so that a typical short trip, a district to its nearest neighbour (16 units, eight hexes: the median in the demo and
 * Sol runs), takes 0.64 of a phase, as every cart did before. A trip that does not fit in its phase drives on into the
 * next ones, and past the close into the next day's first phases.
 */
export const CART_SPEED = 25;
const MIN_TRIP = 0.12; // a very short trip still shows for a moment
/** How long a cart takes for a way of this length, in phases. */
export const tripSpan = (length: number): number => Math.max(MIN_TRIP, length / CART_SPEED);

export function dayFlows(events: readonly ObserverEvent[], phases: readonly string[], anchors: Anchors,
  prices: Readonly<Record<string, number>> = {}, carts?: Carts, carriedIn: readonly Particle[] = []): DayFlows {
  const drawn: Record<string, number> = {};
  const notAnimated: Record<string, number> = {};
  let unplaced = 0;
  // A flow before its timing. `back`: a sale's cart coming back with the gold, after its outbound leg.
  type Pending = Omit<Particle, "phase" | "start" | "span"> & { back?: Omit<Particle, "phase" | "start" | "span"> };
  const perPhase: Pending[][] = phases.map(() => []);
  const along = (points: Point[]) => {
    const upTo = [0];
    for (let i = 1; i < points.length; i++) upTo.push(upTo[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![2] - points[i - 1]![2]));
    return upTo;
  };
  // A seat with several districts: a cart leaves from the district that makes the goods (or each in turn), and
  // whatever arrives goes to the receiver's district nearest to where it comes from.
  const isSeat = (place: string) => place !== "plaza" && place !== "gate";
  const fromPlace = (seat: string, item: string) => (isSeat(seat) ? carts?.from?.(seat, item) ?? seat : seat);
  const toPlace = (seat: string, near: string) => (isSeat(seat) ? carts?.nearest?.(seat, near) ?? seat : seat);
  const wayTo = (seat: string | null, to: string | undefined | null, item = ""): Particle["way"] => {
    if (!seat || !to || !carts) return undefined;
    const from = fromPlace(seat, item), dest = toPlace(to, from);
    const points = carts.way(from, dest);
    if (!points || points.length < 2) return undefined;
    return { points, upTo: along(points), cart: carts.cart(seat, to), horse: n };
  };
  /** A road driven towards the seat: from `from` to the seat's district nearest to it, on the seat's own cart. */
  const wayBack = (seat: string | null, from: string): Particle["way"] => {
    if (!seat || !carts) return undefined;
    const points = carts.way(toPlace(seat, from), from);
    if (!points || points.length < 2) return undefined;
    const back = [...points].reverse();
    return { points: back, upTo: along(back), cart: carts.cart(seat, from), horse: n };
  };
  const gold = (kind: "sale" | "payout" | "order", coin: number) => carts?.gold?.(kind, coin) ?? "Gold_Nuggets";
  // with carts: a sale's cart waiting for its coin (by seat, visit and the action that sold), and each order's wagon
  const saleCarts = new Map<string, Pending>();
  const wagons: Map<string, { order: string; stops: { seat: string; qty: number; by: string }[] }>[] = phases.map(() => new Map());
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
      hub = visit && standing(visit) ? { key: "plaza", at: anchors.plaza }
        : { key: `visit:${visit}`, at: (visit && anchors.stall.get(visit)) || anchors.gate };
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
    const by = e.phase === "policies" ? "policy" : "agent";
    const ribbon = () => {
      if (!hub || !home) return;
      const out = from === home;
      const key = out ? `${e.seat}>${hub.key}` : `${hub.key}>${e.seat}`;
      const r = bundles[phase]!.get(key)
        ?? bundles[phase]!.set(key, { from: out ? home : hub.at, to: out ? hub.at : home, value: 0, item, byItem: {} }).get(key)!;
      const value = Math.abs(qty) * (prices[item] ?? 1);
      r.value += value;
      r.byItem[item] = (r.byItem[item] ?? 0) + value;
      if (r.byItem[item]! > (r.byItem[r.item] ?? 0)) r.item = item;
    };
    // With carts, what comes back travels the roads too: a sale's coin on the cart that took the goods, an order's
    // payout on the treasury wagon (built after the loop), goods an expired order returns on the agent's own cart.
    const saleKey = `${phase}|${e.seat}|${visit ?? ""}|${e.cause_eid ?? ""}`;
    const market = visit && standing(visit) ? "plaza" : "gate", buyer = buyerName(visit);
    if (carts && kind === "sale" && qty > 0 && e.seat) {
      const goods = saleCarts.get(saleKey);
      if (goods?.way) {
        // The same cart drives back along the same road with the gold, once it has reached the docks.
        saleCarts.delete(saleKey);
        const points = [...goods.way.points].reverse();
        goods.back = { kind, item, qty, from, to, lift, way: { ...goods.way, points, upTo: along(points), loads: [{ from: 0, model: gold("sale", qty) }] },
          told: { ...goods.told!, text: `${buyer} → ${agentName(e.seat)} · ${qty.toLocaleString("en")} coin for ${goods.qty.toLocaleString("en")} ${goods.item}`,
            from: market, to: e.seat } };
        ribbon();
        continue;
      }
      const back = wayBack(e.seat, market);
      if (back) {
        back.loads = [{ from: 0, model: gold("sale", qty) }];
        perPhase[phase]!.push({ kind, item, qty, from, to, lift, way: back, told: { text: `${buyer} → ${agentName(e.seat)} · ${
          qty.toLocaleString("en")} coin from a sale`, from: market, to: e.seat, phase: e.phase, by, visit: visit ?? undefined } });
        ribbon();
        continue;
      }
    }
    if (carts?.wagon && kind === "payout" && qty > 0 && e.seat && order && wayTo("plaza", e.seat)) {
      const w = wagons[phase]!.get(order) ?? wagons[phase]!.set(order, { order, stops: [] }).get(order)!;
      w.stops.push({ seat: e.seat, qty, by });
      ribbon();
      continue;
    }
    const coin = item === "coin" && (kind === "transfer" || kind === "auto_gift");
    // Goods a seat sends go by cart along the path: to another seat, to the castle for an order, to the docks
    // for a trader. Coin it gives goes by a rider in its colour.
    let way = qty < 0 && e.seat ? (kind === "transfer" || kind === "auto_gift" ? wayTo(e.seat, counterpart, item)
      : kind === "escrow_in" ? wayTo(e.seat, "plaza", item) : kind === "sale" ? wayTo(e.seat, market, item) : undefined) : undefined;
    if (way && coin && carts?.horse) way = { ...way, rider: carts.horse(e.seat!), pawn: carts.pawn?.(e.seat!) };
    if (!way && kind === "escrow_out" && qty > 0 && e.seat) way = wayBack(e.seat, "plaza");
    let told: Particle["told"];
    if (way && e.seat) {
      const amount = `${Math.abs(qty).toLocaleString("en")} ${item}`;
      const sender = `${agentName(e.seat)}${by === "policy" ? "'s policy" : ""}`;
      told = kind === "sale" ? { text: `${sender} → ${buyer} · sells ${amount}`, from: e.seat, to: market, phase: e.phase, by, visit: visit ?? undefined }
        : kind === "escrow_in" ? { text: `${sender} → the castle · ${amount} ${forWhat(order)}`, from: e.seat, to: "plaza", phase: e.phase, by, order: order ?? undefined }
        : kind === "escrow_out" ? { text: `the castle → ${agentName(e.seat)} · returns ${amount} (${unfinished(order)})`, from: "plaza", to: e.seat, phase: e.phase, by: "agent", order: order ?? undefined }
        : { text: `${sender} → ${agentName(counterpart ?? "?")} · ${amount}`, from: e.seat, to: counterpart ?? "?", phase: e.phase, by };
    }
    const flow: Pending = { kind, item, qty: Math.abs(qty), from, to, lift, way, told };
    perPhase[phase]!.push(flow);
    if (carts && kind === "sale" && qty < 0 && way) saleCarts.set(saleKey, flow);
    ribbon();
  }

  // An order's payout: one covered wagon from the castle, to each contributor in turn, a gold pile left in each yard.
  wagons.forEach((list, phase) => {
    for (const w of list.values()) {
      let points: Point[] = [];
      const stops: number[] = [];
      let at = "plaza";
      for (const s of w.stops) {
        const stop = toPlace(s.seat, at), leg = carts!.way(at, stop);
        if (!leg || leg.length < 2) continue;
        points = points.length ? [...points, ...leg.slice(1)] : [...leg];
        stops.push(points.length - 1);
        at = stop;
      }
      if (points.length < 2) continue;
      const upTo = along(points), total = upTo.at(-1)! || 1, coin = w.stops.reduce((x, s) => x + s.qty, 0);
      const drops = w.stops.map((s, i) => ({ at: upTo[stops[i]!]! / total, point: points[stops[i]!]!, model: gold("payout", s.qty) }));
      perPhase[phase]!.push({ kind: "payout", item: "coin", qty: coin, from: anchors.plaza,
        to: anchors.district.get(w.stops.at(-1)!.seat) ?? anchors.plaza, lift: 0,
        way: { points, upTo, cart: carts!.wagon!, horse: n + idHash(w.order), drops,
          loads: [{ from: 0, model: gold("order", coin) }, { from: drops.at(-1)!.at, model: "" }] },
        told: { text: `the castle → ${w.stops.map((s) => agentName(s.seat)).join(", ")} · pays ${coin.toLocaleString("en")} coin for order ${
          w.order} (${w.stops.map((s) => s.qty.toLocaleString("en")).join(", ")})`, from: "plaza", to: w.stops.at(-1)!.seat,
        phase: phases[phase]!, by: "agent", order: w.order } });
    }
  });
  const particles: Particle[] = [];
  const ranges: [number, number][] = [];
  // Trips that run on from an earlier phase, or from the day before (`carriedIn`), are drawn in each phase they cross.
  const carried: Particle[][] = phases.map((_, i) => carriedIn.filter((p) => p.phase === i));
  const carriedOut: Particle[] = [];
  const drive = (p: Particle) => {
    particles.push(p);
    for (let k = 1; p.start - k + p.span > 0; k++) {
      const copy = { ...p, phase: p.phase + k, start: p.start - k, carried: true };
      if (copy.phase < phases.length) carried[copy.phase]!.push(copy);
      else if (copy.phase - phases.length < phases.length) carriedOut.push({ ...copy, phase: copy.phase - phases.length, start: copy.start });
    }
  };
  perPhase.forEach((list, phase) => {
    const first = particles.length;
    particles.push(...carried[phase]!);
    // Carts leave close together early in their phase and drive at one speed (`tripSpan`). A sale's cart comes back
    // with the gold as soon as it reaches the docks.
    list.forEach(({ back, ...f }, i) => {
      if (!f.way) {
        particles.push({ ...f, phase, start: LEAD + WINDOW * (i / list.length), span: f.lift ? ARC : PULSE });
        return;
      }
      const start = LEAD + CART_WINDOW * (i / list.length), span = tripSpan(f.way.upTo.at(-1)!);
      drive({ ...f, phase, start, span });
      if (back?.way) drive({ ...back, phase, start: start + span, span: tripSpan(back.way.upTo.at(-1)!) });
    });
    ranges.push([first, particles.length]);
  });
  const ribbons = bundles.map((m) => [...m.values()].map(({ from, to, value, item }) => ({ from, to, value, item })));
  const ribbonMax = Math.max(0, ...ribbons.flat().map((r) => r.value));
  return { particles, ranges, ribbons, ribbonMax, drawn, notAnimated, unplaced, carriedOut };
}

/**
 * Where a particle is at `u`, the fraction of its phase that has passed. Writes x, y, z into `out` and returns the
 * particle's opacity, or 0 when it is not in flight.
 */
export function particleAt(p: Particle, u: number, out: { x: number; y: number; z: number; yaw?: number; s?: number }): number {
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
    out.s = s;
    return Math.min(1, s * 10, (1 - s) * 10);
  }
  out.x = p.from[0] + (p.to[0] - p.from[0]) * e;
  out.y = p.from[1] + (p.to[1] - p.from[1]) * e + p.lift * 4 * e * (1 - e);
  out.z = p.from[2] + (p.to[2] - p.from[2]) * e;
  return Math.min(1, s * 6, (1 - s) * 6);
}
