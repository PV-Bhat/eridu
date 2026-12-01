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
import type { MachineSignal, Snapshot } from "../types";
import type { Anchors, Point } from "./frame";
import { idHash, MONUMENT_LOOKS, monumentName } from "./looks";

// ---------------------------------------------------------------- signal towers & activation beams

export type BeaconKind = "computed" | "latch" | "pulse" | "counter";

export interface CityBeacon {
  id: string;
  name: string;
  kind: BeaconKind;
  on: boolean;
  rose: boolean;
  broken: boolean;
  firedToday: boolean;
  externalReaders: number;
  /** Present on slot 3 when an agent owns >3 signals: how many signals are grouped into this cluster. */
  clustered?: number;
  extraNames?: string[];
}

export interface CityReceiver {
  /** Sender seat ID, or "*" for an omnidirectional crown receiver covering 3+ distinct senders. */
  sender: string;
  signals: string[];
  omni?: boolean;
  senders?: string[];
  activeToday: boolean;
  broken: boolean;
}

export type SignalBeamKind = "applied" | "chain" | "wake" | "broken";

export interface SignalBeam {
  id: string;
  phase: number;
  fromSeat: string;
  toSeat: string;
  signalName: string;
  policyName?: string;
  kind: SignalBeamKind;
  hop: number;
  start: number;
  span: number;
  from?: Point;
  to?: Point;
}

export interface SignalLink {
  fromSeat: string;
  toSeat: string;
  signals: string[];
  from?: Point;
  to?: Point;
}

export interface CitySignals {
  beacons: Record<string, CityBeacon[]>;
  receivers: Record<string, CityReceiver[]>;
  beams: SignalBeam[];
  links: SignalLink[];
}

const SIGNAL_OPS = new Set(["sig", "prev", "rose", "sig_exists"]);

const isSignalOn = (v: unknown): boolean => v === true || (typeof v === "number" && v !== 0);

function normalizeBeaconKind(raw: string | undefined): BeaconKind {
  if (raw === "latch" || raw === "pulse" || raw === "counter" || raw === "computed") return raw;
  return "computed";
}

function collectExprSignalRefs(
  expr: unknown,
  ownSeat: string,
  out: { owner: string | null; name: string }[],
) {
  if (!Array.isArray(expr) || !expr.length) return;
  const [op, ...args] = expr as unknown[];
  if (typeof op !== "string") {
    for (const x of expr) collectExprSignalRefs(x, ownSeat, out);
    return;
  }
  const last = args.at(-1);
  if (SIGNAL_OPS.has(op) && typeof last === "string") {
    if (args.length === 1) {
      const cut = last.indexOf("/");
      out.push(cut > 0 ? { owner: last.slice(0, cut), name: last.slice(cut + 1) } : { owner: ownSeat, name: last });
    } else if (typeof args[0] === "string") {
      out.push({ owner: args[0], name: last });
    } else if (Array.isArray(args[0]) && args[0][0] === "this_seat") {
      out.push({ owner: null, name: last });
    }
  }
  for (const a of args) collectExprSignalRefs(a, ownSeat, out);
}

function matchSeat(raw: string, seats: readonly string[]): string | null {
  const k = raw.replace(/^@/, "").trim().toLowerCase();
  return seats.find((s) => s.toLowerCase() === k) ?? null;
}

function parseSignalRef(ref: string, seats: readonly string[]): { owner: string; sig: string } | null {
  const cut = ref.indexOf("/");
  if (cut < 1) return null;
  const owner = matchSeat(ref.slice(0, cut), seats);
  if (!owner) return null;
  return { owner, sig: ref.slice(cut + 1) };
}

/**
 * Extract per-seat ranked Beacons (max 3), Receivers (max 3 grouped by sender), static sightline links,
 * and animated activation light beams from exported observer snapshot + day events. Pure, deterministic.
 */
export function extractCitySignals(
  snapshot: Snapshot | null | undefined,
  events: readonly ObserverEvent[],
  phases: readonly string[] = ["open", "signals", "actions", "policies", "production", "consumption", "close"],
): CitySignals {
  const beacons: Record<string, CityBeacon[]> = {};
  const receivers: Record<string, CityReceiver[]> = {};
  const beams: SignalBeam[] = [];
  const links: SignalLink[] = [];
  if (!snapshot) return { beacons, receivers, beams, links };

  const seats = Object.keys(snapshot.seats).sort();
  if (!seats.length) return { beacons, receivers, beams, links };

  // 1. Gather every seat's owned signals (E10/E11 machine signals, with fallback to legacy auto.signals).
  const owned = new Map<string, Map<string, { id: string; name: string; kind: BeaconKind; on: boolean; rose: boolean; broken: boolean }>>();
  const findSig = (owner: string, ref: string) => {
    const map = owned.get(owner);
    if (!map) return null;
    if (map.has(ref)) return map.get(ref)!;
    for (const s of map.values()) if (s.name === ref) return s;
    return null;
  };
  for (const seat of seats) {
    const map = new Map<string, { id: string; name: string; kind: BeaconKind; on: boolean; rose: boolean; broken: boolean }>();
    owned.set(seat, map);
    const auto = snapshot.seats[seat]?.auto;
    if (!auto) continue;
    const machine = auto.machine;
    if (machine?.signals) {
      for (const s of Object.values(machine.signals) as MachineSignal[]) {
        map.set(s.id, {
          id: s.id,
          name: s.name || s.id,
          kind: normalizeBeaconKind(s.kind),
          on: isSignalOn(s.value),
          rose: !!s.rose,
          broken: !!(s.broken || s.import_broken),
        });
      }
    } else if (auto.signals?.length) {
      const roseSet = new Set(auto.rose ?? []);
      for (const s of auto.signals) {
        const val = auto.values?.[s.id];
        map.set(s.id, {
          id: s.id,
          name: typeof s.name === "string" ? s.name : s.id,
          kind: normalizeBeaconKind(s.kind),
          on: val ? (val.value || (val.number !== null && val.number !== 0)) : false,
          rose: roseSet.has(s.id),
          broken: false,
        });
      }
    }
  }

  // 2. Track static & dynamic external signal reads: owner/sig -> readers, and reader -> sender -> signals.
  const extReaders = new Map<string, Set<string>>(); // "owner/sigId" -> Set<readerSeat>
  const firedSignals = new Set<string>();            // "owner/sigId"
  const activeSenderPair = new Set<string>();        // "reader|sender"
  const brokenSenderPair = new Set<string>();        // "reader|sender"
  const pairSignals = new Map<string, Set<string>>(); // "reader|sender" -> Set<sigName>

  const recordRead = (reader: string, owner: string, sigId: string, sigName: string) => {
    if (reader === owner) return;
    const sk = `${owner}/${sigId}`;
    (extReaders.get(sk) ?? extReaders.set(sk, new Set()).get(sk)!).add(reader);
    const pk = `${reader}|${owner}`;
    (pairSignals.get(pk) ?? pairSignals.set(pk, new Set()).get(pk)!).add(sigName);
  };

  for (const seat of seats) {
    const auto = snapshot.seats[seat]?.auto;
    if (!auto) continue;
    const refs: { owner: string | null; name: string }[] = [];
    if (auto.machine) {
      for (const s of Object.values(auto.machine.signals ?? {})) {
        if (s.kind === "computed" && s.expr !== undefined) collectExprSignalRefs(s.expr, seat, refs);
      }
      for (const p of Object.values(auto.machine.policies ?? {})) {
        collectExprSignalRefs([p.when, p.do, p.else], seat, refs);
      }
    }
    for (const r of refs) {
      const owners = r.owner === null ? seats : [matchSeat(r.owner, seats)].filter((x): x is string => !!x);
      for (const owner of owners) {
        if (owner === seat) continue;
        const sig = findSig(owner, r.name);
        if (sig) recordRead(seat, owner, sig.id, sig.name);
      }
    }
    // Wake policy signal subscriptions also count as external reads
    for (const ref of auto.wake_policy?.signals ?? []) {
      const parsed = parseSignalRef(ref, seats);
      if (parsed && parsed.owner !== seat) {
        const sig = findSig(parsed.owner, parsed.sig);
        recordRead(seat, parsed.owner, sig?.id ?? parsed.sig, sig?.name ?? parsed.sig);
      }
    }
  }

  // 3. Walk today's events for live state, same-day causal hop depths, and activation beams.
  const signalsPhase = Math.max(0, phases.indexOf("signals") >= 0 ? phases.indexOf("signals") : 1);
  const policiesPhase = Math.max(0, phases.indexOf("policies") >= 0 ? phases.indexOf("policies") : Math.min(phases.length - 1, 3));
  const openPhase = Math.max(0, phases.indexOf("open"));

  // Map event eid -> { seat, hop } so multi-hop same-day causal chains stagger sequentially.
  const eidHop = new Map<string, { seat: string; hop: number }>();
  const beamSeen = new Set<string>();
  let beamSeq = 0;

  const pushBeam = (
    phase: number,
    fromSeat: string,
    toSeat: string,
    signalName: string,
    kind: SignalBeamKind,
    hop: number,
    policyName?: string,
  ) => {
    if (fromSeat === toSeat) return;
    const dedup = `${phase}|${fromSeat}|${toSeat}|${signalName}|${kind}|${hop}`;
    if (beamSeen.has(dedup)) return;
    beamSeen.add(dedup);
    beamSeq++;
    // Stagger multi-hop chains clearly in hop order so each jump ignites -> leaps -> impacts before the next hop launches.
    const stagger = kind === "chain"
      ? Math.min(0.62, 0.04 + hop * 0.24)
      : kind === "wake"
        ? 0.10
        : Math.min(0.52, 0.05 + ((beamSeq - 1) % 5) * 0.09);
    const span = kind === "broken" ? 0.28 : kind === "wake" ? 0.56 : kind === "chain" ? 0.38 : 0.40;
    beams.push({
      id: `beam:${beamSeq}`,
      phase,
      fromSeat,
      toSeat,
      signalName,
      ...(policyName ? { policyName } : {}),
      kind,
      hop,
      start: stagger,
      span,
    });
  };

  for (const e of events) {
    const phaseIdx = phases.indexOf(e.phase);
    const effPhase = phaseIdx >= 0 ? phaseIdx : (e.type === "signal_evaluated" ? signalsPhase : policiesPhase);

    if (e.type === "signal_evaluated" && e.seat) {
      const tail = e.data.signal.includes("/") ? e.data.signal.split("/").at(-1)! : e.data.signal;
      const sig = findSig(e.seat, tail);
      if (sig) {
        sig.on = e.data.value || (e.data.number !== null && e.data.number !== 0);
        if (e.data.rose) sig.rose = true;
        if (e.data.broken) sig.broken = true;
        if (e.data.rose) firedSignals.add(`${e.seat}/${sig.id}`);
      }
      let myHop = 0;
      for (const r of e.data.reads ?? []) {
        if (r.kind !== "signal" || typeof r.ref !== "string") continue;
        const parsed = parseSignalRef(r.ref, seats);
        if (!parsed || parsed.owner === e.seat) continue;
        const srcSig = findSig(parsed.owner, parsed.sig);
        const sName = srcSig?.name ?? parsed.sig;
        recordRead(e.seat, parsed.owner, srcSig?.id ?? parsed.sig, sName);
        if (r.broken || r.missing) {
          brokenSenderPair.add(`${e.seat}|${parsed.owner}`);
          pushBeam(effPhase, parsed.owner, e.seat, sName, "broken", 0);
        } else if (isSignalOn(r.value)) {
          const prev = typeof r.cause_eid === "string" ? eidHop.get(r.cause_eid) : undefined;
          const hop = prev ? prev.hop + 1 : 0;
          myHop = Math.max(myHop, hop + 1);
          activeSenderPair.add(`${e.seat}|${parsed.owner}`);
          firedSignals.add(`${parsed.owner}/${srcSig?.id ?? parsed.sig}`);
          if (hop >= 1 || prev) {
            pushBeam(effPhase, parsed.owner, e.seat, sName, "chain", hop);
          }
        }
      }
      if (e.eid) eidHop.set(e.eid, { seat: e.seat, hop: myHop });
    } else if (e.type === "signal_written" && e.seat) {
      const tail = e.data.signal.includes("/") ? e.data.signal.split("/").at(-1)! : e.data.signal;
      const sig = findSig(e.seat, tail);
      if (sig) {
        sig.on = isSignalOn(e.data.new_value);
        sig.rose = true;
        firedSignals.add(`${e.seat}/${sig.id}`);
      }
      const prev = e.cause_eid ? eidHop.get(e.cause_eid) : undefined;
      if (e.eid) eidHop.set(e.eid, { seat: e.seat, hop: prev ? prev.hop + 1 : 0 });
    } else if (e.type === "policy_fired" && e.seat) {
      const pName = e.data.name ?? e.data.policy;
      let maxHop = 0;
      const extReads: { owner: string; sigId: string; sigName: string; hop: number; broken: boolean; active: boolean }[] = [];
      for (const r of e.data.reads ?? []) {
        if (r.kind !== "signal" || typeof r.ref !== "string") continue;
        const parsed = parseSignalRef(r.ref, seats);
        if (!parsed || parsed.owner === e.seat) continue;
        const srcSig = findSig(parsed.owner, parsed.sig);
        const sName = srcSig?.name ?? parsed.sig;
        recordRead(e.seat, parsed.owner, srcSig?.id ?? parsed.sig, sName);
        const prev = typeof r.cause_eid === "string" ? eidHop.get(r.cause_eid) : undefined;
        const hop = prev ? prev.hop : 0;
        if (hop > maxHop) maxHop = hop;
        extReads.push({
          owner: parsed.owner,
          sigId: srcSig?.id ?? parsed.sig,
          sigName: sName,
          hop,
          broken: !!(r.broken || r.missing),
          active: isSignalOn(r.value),
        });
      }
      if (e.eid) eidHop.set(e.eid, { seat: e.seat, hop: maxHop + 1 });
      for (const rd of extReads) {
        if (rd.broken || e.data.outcome === "refused") {
          brokenSenderPair.add(`${e.seat}|${rd.owner}`);
          pushBeam(effPhase, rd.owner, e.seat, rd.sigName, "broken", rd.hop, pName);
        } else {
          activeSenderPair.add(`${e.seat}|${rd.owner}`);
          firedSignals.add(`${rd.owner}/${rd.sigId}`);
          const kind: SignalBeamKind = rd.hop >= 1 ? "chain" : "applied";
          pushBeam(effPhase, rd.owner, e.seat, rd.sigName, kind, rd.hop, pName);
        }
      }
    } else if (e.type === "policy_evaluated" && e.seat) {
      for (const r of e.data.reads ?? []) {
        if (r.kind !== "signal" || typeof r.ref !== "string") continue;
        const parsed = parseSignalRef(r.ref, seats);
        if (!parsed || parsed.owner === e.seat) continue;
        const srcSig = findSig(parsed.owner, parsed.sig);
        const sName = srcSig?.name ?? parsed.sig;
        recordRead(e.seat, parsed.owner, srcSig?.id ?? parsed.sig, sName);
        if (r.broken || r.missing) {
          brokenSenderPair.add(`${e.seat}|${parsed.owner}`);
          pushBeam(effPhase, parsed.owner, e.seat, sName, "broken", 0, e.data.name ?? e.data.policy);
        }
      }
    } else if (e.type === "wake_gate" && e.data.woke && e.seat) {
      // Find who woke this sleeping agent from cause string (e.g. "signal:Agent-1/s2" or "message:m12")
      const cause = String(e.data.cause ?? "");
      let fromSeat: string | null = null;
      let label = cause;
      const slash = cause.indexOf("/");
      if (slash > 0) {
        const prefix = cause.slice(0, slash).replace(/^signal:/, "").trim();
        fromSeat = matchSeat(prefix, seats);
        label = cause.slice(slash + 1);
      } else {
        // Check if cause names a message ID in snapshot.messages
        const msgId = cause.replace(/^message:/, "").trim();
        const msg = snapshot.messages?.[msgId];
        if (msg && msg.from && msg.from !== e.seat) {
          fromSeat = msg.from;
          label = msg.source === "policy" ? "policy wake" : "message wake";
        }
      }
      if (fromSeat && fromSeat !== e.seat) {
        activeSenderPair.add(`${e.seat}|${fromSeat}`);
        pushBeam(phaseIdx >= 0 ? phaseIdx : openPhase, fromSeat, e.seat, label, "wake", 0);
      }
    }
  }

  // 4. Rank Beacons per seat (max 3): fired today -> external reader count -> active -> stable ID.
  for (const seat of seats) {
    const map = owned.get(seat)!;
    if (!map.size) continue;
    const all: CityBeacon[] = [...map.values()].map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.kind,
      on: s.on,
      rose: s.rose,
      broken: s.broken,
      firedToday: firedSignals.has(`${seat}/${s.id}`),
      externalReaders: extReaders.get(`${seat}/${s.id}`)?.size ?? 0,
    }));
    all.sort((a, b) =>
      Number(b.firedToday) - Number(a.firedToday)
      || b.externalReaders - a.externalReaders
      || Number(b.on) - Number(a.on)
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    if (all.length <= 3) {
      beacons[seat] = all;
    } else {
      const rest = all.slice(2);
      beacons[seat] = [
        all[0]!,
        all[1]!,
        {
          id: `cluster:${rest.map((r) => r.id).join("+")}`,
          name: `${rest[0]!.name} +${rest.length - 1}`,
          kind: rest[0]!.kind,
          on: rest.some((r) => r.on),
          rose: rest.some((r) => r.rose),
          broken: rest.some((r) => r.broken),
          firedToday: rest.some((r) => r.firedToday),
          externalReaders: rest.reduce((n, r) => n + r.externalReaders, 0),
          clustered: rest.length,
          extraNames: rest.map((r) => r.name),
        },
      ];
    }
  }

  // 5. Rank Receivers per seat (max 3, grouped by distinct sender district) + static sightline links.
  for (const reader of seats) {
    const bySender: CityReceiver[] = [];
    for (const sender of seats) {
      if (sender === reader) continue;
      const pk = `${reader}|${sender}`;
      const sigs = pairSignals.get(pk);
      if (!sigs?.size) continue;
      const sigList = [...sigs].sort();
      links.push({ fromSeat: sender, toSeat: reader, signals: sigList });
      bySender.push({
        sender,
        signals: sigList,
        activeToday: activeSenderPair.has(pk),
        broken: brokenSenderPair.has(pk),
      });
    }
    if (!bySender.length) continue;
    bySender.sort((a, b) =>
      Number(b.activeToday) - Number(a.activeToday)
      || b.signals.length - a.signals.length
      || (a.sender < b.sender ? -1 : a.sender > b.sender ? 1 : 0));
    if (bySender.length <= 3) {
      receivers[reader] = bySender;
    } else {
      const rest = bySender.slice(2);
      receivers[reader] = [
        bySender[0]!,
        bySender[1]!,
        {
          sender: "*",
          omni: true,
          senders: rest.map((r) => r.sender),
          signals: rest.flatMap((r) => r.signals),
          activeToday: rest.some((r) => r.activeToday),
          broken: rest.some((r) => r.broken),
        },
      ];
    }
  }

  return { beacons, receivers, beams, links };
}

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
  /** Goods on a cart: the ground points the cart drives through, the length up to each, and the real KayKit cart model.
   *  `rider`: coin on a horse of that model (no cart). `loads`: what rides in the bed from a share (0 to 1) of the way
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
  /** Signal activation light beams resolved to world beacon/receiver anchors. */
  beams?: SignalBeam[];
  /** Static signal sightlines (subtle hover overlay when idle). */
  signalLinks?: SignalLink[];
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
  prices: Readonly<Record<string, number>> = {}, carts?: Carts, carriedIn: readonly Particle[] = [],
  signals?: CitySignals): DayFlows {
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
  const CONVOY_GAP = 0.065; // ~1.6 world units between consecutive wagons departing the same corridor
  perPhase.forEach((list, phase) => {
    const first = particles.length;
    particles.push(...carried[phase]!);
    // Track per-corridor departure count so multi-wagon convoys space out cleanly along polylines and corners.
    const corridorCount = new Map<string, number>();
    list.forEach(({ back, ...f }, i) => {
      if (!f.way) {
        particles.push({ ...f, phase, start: LEAD + WINDOW * (i / list.length), span: f.lift ? ARC : PULSE });
        return;
      }
      const key = f.told ? `${f.told.from}>${f.told.to}` : f.way.cart;
      const slot = corridorCount.get(key) ?? 0;
      corridorCount.set(key, slot + 1);
      const baseStart = LEAD + CART_WINDOW * (i / list.length);
      const start = Math.max(baseStart, LEAD + slot * CONVOY_GAP);
      const span = tripSpan(f.way.upTo.at(-1)!);
      drive({ ...f, phase, start, span });
      if (back?.way) drive({ ...back, phase, start: start + span, span: tripSpan(back.way.upTo.at(-1)!) });
    });
    ranges.push([first, particles.length]);
  });
  const ribbons = bundles.map((m) => [...m.values()].map(({ from, to, value, item }) => ({ from, to, value, item })));
  const ribbonMax = Math.max(0, ...ribbons.flat().map((r) => r.value));
  // Resolve signal beams and static sightlines to world beacon/receiver coordinates.
  const beaconOf = (seat: string): Point | undefined => {
    const b = anchors.beacon?.get(seat);
    if (b) return b;
    const d = anchors.district.get(seat);
    return d ? [d[0], d[1] + 2.0, d[2]] : undefined;
  };
  const receiverOf = (seat: string): Point | undefined => {
    const r = anchors.receiver?.get(seat);
    if (r) return r;
    const d = anchors.district.get(seat);
    return d ? [d[0], d[1] + 2.0, d[2]] : undefined;
  };
  const beams: SignalBeam[] = [];
  for (const b of signals?.beams ?? []) {
    const from = beaconOf(b.fromSeat), to = receiverOf(b.toSeat);
    if (from && to) beams.push({ ...b, from, to });
  }
  const signalLinks: SignalLink[] = [];
  for (const l of signals?.links ?? []) {
    const from = beaconOf(l.fromSeat), to = receiverOf(l.toSeat);
    if (from && to) signalLinks.push({ ...l, from, to });
  }
  return { particles, ranges, ribbons, ribbonMax, drawn, notAnimated, unplaced, carriedOut,
    ...(beams.length ? { beams } : {}), ...(signalLinks.length ? { signalLinks } : {}) };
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
