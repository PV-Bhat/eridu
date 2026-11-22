// The coordination network (pure): who automates what, who sleeps, which firings and wakes connect whom.
// Built from exported snapshots and events only; the browser computes no game rules.

import type { ObserverEvent } from "../events.gen";
import type { Snapshot } from "../types";

export type NodeKind = "seat" | "signal" | "policy";
export type EdgeKind =
  | "uses" | "composite" | "watches" | "listens" | "gives" | "sends" | "auto-gift" | "wake-message" | "wake-signal"
  | "compute" | "message";

export interface NetNode {
  id: string;
  kind: NodeKind;
  seat: string;
  label: string;
  x: number;
  y: number;
  r: number;
  detail: string[];
  awake?: boolean;
  until?: string;
  flags?: string[];
  value?: boolean;
  rose?: boolean;
  firedToday?: "applied" | "refused";
}

export interface NetEdge {
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
  total: number;
  today: number;
  refusedToday: number;
}

export type Cell = "awake" | "asleep" | "woke-rule" | "woke-scheduled" | "failed" | "none";

export interface Raster {
  seats: string[];
  days: number[];
  cells: Record<string, Cell[]>;
  firings: Record<string, number[]>;
  refusals: Record<string, number[]>;
}

export interface Network {
  nodes: NetNode[];
  edges: NetEdge[];
  raster: Raster;
  stats: { signals: number; policies: number; firedToday: number; refusedToday: number; firedTotal: number;
    asleep: number; wakesByRule: number; transfersToday: number };
  width: number;
  height: number;
}

const seatId = (s: string) => `seat:${s}`;
const sigId = (s: string, id: string) => `sig:${s}:${id}`;
const polId = (s: string, id: string) => `pol:${s}:${id}`;

/** The network as of the close of `day`, with `snapshots[0..day]` and `events[1..day]` (index = day). */
export function buildNetwork(seats: string[], snapshots: Snapshot[], events: ObserverEvent[][], day: number): Network {
  const n = Math.max(1, seats.length);
  const R = Math.max(230, n * 30);
  const cx = R + 140, cy = R + 120;
  const nodes = new Map<string, NetNode>();
  const snap = snapshots[day]!;
  const today = events[day] ?? [];

  seats.forEach((s, i) => {
    const a = (2 * Math.PI * i) / n - Math.PI / 2;
    const auto = snap.seats[s]?.auto;
    const sleep = auto?.sleep as { until?: unknown } | null | undefined;
    nodes.set(seatId(s), {
      id: seatId(s), kind: "seat", seat: s, label: s, x: cx + R * Math.cos(a), y: cy + R * Math.sin(a),
      r: 14 + Math.min(14, 2 * ((auto?.signals.length ?? 0) + (auto?.policies.length ?? 0))),
      awake: auto ? auto.awake : true, until: sleep ? String(sleep.until) : undefined, flags: auto?.flags ?? [],
      detail: auto ? [
        `balance ${auto.balance}${auto.bonus ? ` (+${auto.bonus} bonus)` : ""}, effort ${auto.effort}`,
        auto.flags.length ? `flags: ${auto.flags.join(", ")}` : "no flags",
        sleep ? `asleep until ${String(sleep.until)}` : "awake",
      ] : [],
    });
    const sigs = auto?.signals ?? [];
    const pols = auto?.policies ?? [];
    sigs.forEach((sig, k) => {
      const spread = (k - (sigs.length - 1) / 2) * 0.16;
      const v = auto!.values[sig.id];
      nodes.set(sigId(s, sig.id), {
        id: sigId(s, sig.id), kind: "signal", seat: s, label: sig.id,
        x: cx + (R - 70) * Math.cos(a + spread), y: cy + (R - 70) * Math.sin(a + spread), r: 6,
        value: v?.value, rose: auto!.rose.includes(sig.id), detail: [JSON.stringify(sig)],
      });
    });
    pols.forEach((pol, k) => {
      const spread = (k - (pols.length - 1) / 2) * 0.16;
      nodes.set(polId(s, pol.id), {
        id: polId(s, pol.id), kind: "policy", seat: s, label: pol.id,
        x: cx + (R + 70) * Math.cos(a + spread), y: cy + (R + 70) * Math.sin(a + spread), r: 7,
        detail: [`when ${pol.when} (${pol.trigger})`, JSON.stringify(pol.do)],
      });
    });
  });

  const edges = new Map<string, NetEdge>();
  const edge = (from: string, to: string, kind: EdgeKind, total = 0, todayN = 0, refused = 0) => {
    if (!nodes.has(from) || !nodes.has(to)) return;
    const id = `${kind}:${from}->${to}`;
    const e = edges.get(id) ?? { id, from, to, kind, total: 0, today: 0, refusedToday: 0 };
    e.total += total;
    e.today += todayN;
    e.refusedToday += refused;
    edges.set(id, e);
  };

  for (const s of seats) {                                       // the structure: definitions as of today
    const auto = snap.seats[s]?.auto;
    if (!auto) continue;
    for (const sig of auto.signals) {
      if (sig.kind === "all" || sig.kind === "any")
        for (const part of (sig.of as string[]) ?? []) edge(sigId(s, part), sigId(s, sig.id), "composite");
      if (sig.kind === "flag" || sig.kind === "listing") edge(seatId(String(sig.seat)), sigId(s, sig.id), "watches");
      if (sig.kind === "inbox") for (const f of (sig.from as string[]) ?? []) edge(seatId(f), sigId(s, sig.id), "listens");
    }
    for (const pol of auto.policies) {
      edge(sigId(s, pol.when), polId(s, pol.id), "uses");
      const d = pol.do as Record<string, unknown>;
      if (typeof d.give === "string") edge(polId(s, pol.id), seatId(d.give), "gives");
      if (typeof d.send === "string") edge(polId(s, pol.id), seatId(d.send), "sends");
    }
  }

  let firedTotal = 0, wakesByRule = 0;
  for (let d = 1; d <= day; d++) {                              // the activity: cumulative, with today's highlighted
    const isToday = d === day;
    for (const e of events[d] ?? []) {
      if (e.type === "policy_fired") {
        if (e.data.outcome === "applied") firedTotal++;
        const owner = e.seat!, pid = polId(owner, e.data.policy);
        if (isToday) {
          const node = nodes.get(pid);
          if (node) node.firedToday = e.data.outcome;
        }
        const ok = e.data.outcome === "applied" ? 1 : 0;
        for (const out of edges.values())
          if (out.from === pid) {
            out.total += ok;
            if (isToday) {
              out.today += ok;
              out.refusedToday += 1 - ok;
            }
          }
      } else if (e.type === "resource_flow" && e.phase === "policies" && e.data.cause === "give" && e.data.qty > 0
        && e.data.counterpart) {
        edge(seatId(e.data.counterpart), seatId(e.seat!), "auto-gift", e.data.qty, isToday ? e.data.qty : 0);
      } else if (e.type === "wake_gate" && e.data.woke && e.data.cause.startsWith("rule:")) {
        wakesByRule++;
        const [, how, what] = e.data.cause.split(":");
        if (how === "message") edge(seatId(what!), seatId(e.seat!), "wake-message", 1, isToday ? 1 : 0);
        if (how === "signal") edge(sigId(e.seat!, what!), seatId(e.seat!), "wake-signal", 1, isToday ? 1 : 0);
      } else if (e.type === "compute_transfer" && e.data.moved > 0) {
        edge(seatId(e.seat!), seatId(e.data.to), "compute", e.data.moved, isToday ? e.data.moved : 0);
      } else if (e.type === "message_queued" && e.data.to !== "all") {
        edge(seatId(e.seat!), seatId(e.data.to), "message", 1, isToday ? 1 : 0);
      }
    }
  }

  const raster = buildRaster(seats, events, snapshots.length - 1);
  const fired = today.filter((e) => e.type === "policy_fired");
  let maxX = 0, maxY = 0;
  for (const node of nodes.values()) {
    maxX = Math.max(maxX, node.x + 120);
    maxY = Math.max(maxY, node.y + 80);
  }
  return {
    nodes: [...nodes.values()], edges: [...edges.values()], raster,
    stats: {
      signals: [...nodes.values()].filter((x) => x.kind === "signal").length,
      policies: [...nodes.values()].filter((x) => x.kind === "policy").length,
      firedToday: fired.filter((e) => e.type === "policy_fired" && e.data.outcome === "applied").length,
      refusedToday: fired.filter((e) => e.type === "policy_fired" && e.data.outcome === "refused").length,
      firedTotal,
      asleep: seats.filter((s) => snap.seats[s]?.auto && !snap.seats[s]!.auto!.awake).length,
      wakesByRule,
      transfersToday: today.filter((e) => e.type === "compute_transfer" && e.data.moved > 0).length,
    },
    width: Math.max(maxX, 2 * cx), height: Math.max(maxY, 2 * cy),
  };
}

/** Per seat and day: awake, asleep, woken by a rule, woken on schedule, or failed; plus policy firings. */
export function buildRaster(seats: string[], events: ObserverEvent[][], days: number): Raster {
  const cells: Record<string, Cell[]> = {}, firings: Record<string, number[]> = {}, refusals: Record<string, number[]> = {};
  for (const s of seats) {
    cells[s] = [];
    firings[s] = [];
    refusals[s] = [];
  }
  const list: number[] = [];
  for (let d = 1; d <= days; d++) {
    list.push(d);
    const ev = events[d] ?? [];
    const failed = new Set<string>();
    let tried = false;
    for (const e of ev) if (e.type === "day_tried") {
      tried = true;
      e.data.failed.forEach((x) => failed.add(x));
    }
    for (const s of seats) {
      const gate = ev.find((e) => e.type === "wake_gate" && e.seat === s);
      let cell: Cell = tried ? "awake" : "none";
      if (gate && gate.type === "wake_gate")
        cell = !gate.data.woke ? "asleep" : gate.data.cause.startsWith("rule:") ? "woke-rule" : "woke-scheduled";
      if (failed.has(s)) cell = "failed";
      cells[s]!.push(cell);
      firings[s]!.push(ev.filter((e) => e.type === "policy_fired" && e.seat === s && e.data.outcome === "applied").length);
      refusals[s]!.push(ev.filter((e) => e.type === "policy_fired" && e.seat === s && e.data.outcome === "refused").length);
    }
  }
  return { seats, days: list, cells, firings, refusals };
}
