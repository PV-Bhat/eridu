// Flow particles for one day, from its `resource_flow` events. Pure: the scene only asks where each particle is at
// a clock value, so playback is a function of the cursor and nothing else.
//
//   production     a pulse rising from the building
//   processing     an input pulse dropping into the building
//   consumption    a pulse dropping into the house
//   give, take     an arc from the giving district to the receiving one (the engine exports both ends of a
//                  transfer; only the outgoing end is drawn, so a transfer is one arc)
//   escrow_in      an arc from the district to the order on the plaza
//   escrow_out     an arc from the order back to the district (an expired order returns its goods)
//   payout         an arc from the order to each contributor
//
// Other causes (tax, upkeep, cost, refund, settled_escrow) are counted and reported, not animated.

import type { ObserverEvent } from "../events.gen";
import type { CityFrame, Point } from "./frame";

export type FlowKind = "production" | "processing" | "consumption" | "transfer" | "escrow_in" | "escrow_out" | "payout";

export const FLOW_KINDS: readonly { kind: FlowKind; label: string }[] = [
  { kind: "production", label: "production: rises from the building" },
  { kind: "processing", label: "processing: an input drops into the building" },
  { kind: "consumption", label: "consumption: drops into the house" },
  { kind: "transfer", label: "give or take: an arc from the giver's district to the receiver's" },
  { kind: "escrow_in", label: "delivery to a commission: district to plaza" },
  { kind: "escrow_out", label: "goods returned by an expired commission: plaza to district" },
  { kind: "payout", label: "payout: plaza to each contributor" },
];

export interface Particle {
  phase: number; // index into the manifest's phase table
  kind: FlowKind;
  item: string;
  from: Point;
  to: Point;
  lift: number; // height of the arc at its middle
  start: number; // within the phase, 0..1
  span: number;
}

export interface DayFlows {
  particles: Particle[];
  /** Particles of each phase, as index ranges into `particles` (they are sorted by phase). */
  ranges: [number, number][];
  drawn: Record<string, number>; // flow events animated, by kind
  notAnimated: Record<string, number>; // flow events of causes this view does not animate, by cause
  unplaced: number; // flow events whose building, seat or phase is not in the layout: not drawn
}

/** How many particles one flow gets: 1 for one unit, up to 4 for eight or more. */
export const particleCount = (qty: number): number => Math.min(4, 1 + Math.floor(Math.log2(Math.max(1, Math.abs(qty)))));

const ARC = 0.38, PULSE = 0.3, STAGGER = 0.025, WINDOW = 0.5, LEAD = 0.02;

export function dayFlows(events: readonly ObserverEvent[], phases: readonly string[], frame: CityFrame): DayFlows {
  const drawn: Record<string, number> = {};
  const notAnimated: Record<string, number> = {};
  let unplaced = 0;
  const perPhase: { kind: FlowKind; item: string; qty: number; from: Point; to: Point; lift: number }[][] =
    phases.map(() => []);
  let n = 0;
  for (const e of events) {
    if (e.type !== "resource_flow") continue;
    n++;
    const { cause, item, qty, building, counterpart, order } = e.data;
    const phase = phases.indexOf(e.phase);
    const top = building ? frame.buildingTop.get(building) : undefined;
    const home = e.seat ? frame.district.get(e.seat) : undefined;
    const stall = order ? frame.order.get(order) ?? frame.plaza : frame.plaza;
    const wobble = ((n * 2654435761) >>> 0) / 2 ** 32 - 0.5; // spreads flows that share both ends
    let flow: { kind: FlowKind; from: Point; to: Point; lift: number } | null | undefined;
    if (cause === "production") {
      flow = top && { kind: "production", from: top, to: [top[0], top[1] + 1.8, top[2]], lift: 0 };
    } else if (cause === "processing" || cause === "consumption") {
      flow = top && { kind: cause, from: [top[0] + 0.5 + wobble * 0.4, top[1] + 2, top[2] + 0.5], to: top, lift: 0 };
    } else if (cause === "give" || cause === "take") {
      if (qty > 0) continue; // the receiving end of a transfer already drawn from its giving end
      const to = counterpart ? frame.district.get(counterpart) : undefined;
      flow = home && to && { kind: "transfer", from: home, to, lift: arc(home, to) + wobble };
    } else if (cause === "escrow_in") {
      flow = home && { kind: "escrow_in", from: home, to: stall, lift: arc(home, stall) + wobble };
    } else if (cause === "escrow_out" || cause === "payout") {
      flow = home && { kind: cause, from: stall, to: home, lift: arc(home, stall) + wobble };
    } else {
      notAnimated[cause] = (notAnimated[cause] ?? 0) + 1;
      continue;
    }
    if (!flow || phase < 0) {
      unplaced++;
      continue;
    }
    drawn[flow.kind] = (drawn[flow.kind] ?? 0) + 1;
    perPhase[phase]!.push({ ...flow, item, qty });
  }
  const particles: Particle[] = [];
  const ranges: [number, number][] = [];
  perPhase.forEach((list, phase) => {
    const first = particles.length;
    list.forEach((f, i) => {
      const span = f.kind === "production" || f.kind === "processing" || f.kind === "consumption" ? PULSE : ARC;
      const start = LEAD + WINDOW * (i / list.length);
      for (let j = 0; j < particleCount(f.qty); j++) {
        particles.push({ phase, kind: f.kind, item: f.item, from: f.from, to: f.to, lift: f.lift, start: start + j * STAGGER, span });
      }
    });
    ranges.push([first, particles.length]);
  });
  return { particles, ranges, drawn, notAnimated, unplaced };
}

function arc(a: Point, b: Point): number {
  return 2 + 0.18 * Math.hypot(a[0] - b[0], a[2] - b[2]);
}

/**
 * Where a particle is at `u`, the fraction of its phase that has passed. Writes x, y, z into `out` and returns the
 * particle's opacity, or 0 when it is not in flight.
 */
export function particleAt(p: Particle, u: number, out: { x: number; y: number; z: number }): number {
  const s = (u - p.start) / p.span;
  if (!(s > 0 && s < 1)) return 0;
  const e = s * s * (3 - 2 * s);
  out.x = p.from[0] + (p.to[0] - p.from[0]) * e;
  out.y = p.from[1] + (p.to[1] - p.from[1]) * e + p.lift * 4 * e * (1 - e);
  out.z = p.from[2] + (p.to[2] - p.from[2]) * e;
  return Math.min(1, s * 6, (1 - s) * 6);
}
