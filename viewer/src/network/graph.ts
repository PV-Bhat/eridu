// The coordination network of one day (pure): structure from that day's snapshot, activity from the run summary.
// Two levels: "detail" draws each seat's signals and policies around it; "overview" (the default above 12 seats)
// draws seats only and lifts every edge to seat level. One relation is one edge: a policy's armed target and the
// gifts it made share a path, so nothing is drawn twice.

import type { Snapshot } from "../types";
import type { ActivityKind, Summary } from "./summary";

export type NodeKind = "seat" | "signal" | "policy";
export type StructureKind = "uses" | "composite" | "watches" | "listens" | "tether" | "adopted";
/** Messages are edges only once a proved wake showed them; "unproved" ones (queued, expired, never shown) are apart. */
export type MessageKind = "talk" | "policy-message" | "unproved";
export type EdgeKind = StructureKind | ActivityKind | MessageKind;
export type Mode = "detail" | "overview";
export type Role = "supplier" | "watched" | "bank" | "waker";

export interface NetNode {
  id: string;
  kind: NodeKind;
  seat: string;
  label: string;
  x: number;
  y: number;
  r: number;
  detail: string[];
  asleep?: boolean;
  until?: string;
  flags?: string[];
  value?: boolean;
  rose?: boolean;
  firedToday?: "applied" | "partial" | "refused";
  badge?: string;         // overview: signal and policy counts; detail: "*" for a signal that listens to anyone
  roles?: Role[];
}

export interface NetEdge {
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
  unit: string;
  total: number;          // through the day
  today: number;
  armed: boolean;         // set up in today's definitions (a policy target, a wake policy, a compute plan)
  inactive?: boolean;     // defined but reading nothing (a listing signal on a seat the owner does not subscribe to)
}

export interface Network {
  mode: Mode;
  nodes: NetNode[];
  edges: NetEdge[];
  stats: {
    signals: number; policies: number; firedToday: number; refusedToday: number; firedSoFar: number;
    asleepToday: number; policyWakesToday: number; policyWakesSoFar: number; creditsMovedToday: number;
    creditsReturnedToday: number; creditsLostToday: number; seatsAutomating: number;
  };
  width: number;
  height: number;
}

export const STRUCTURE: StructureKind[] = ["uses", "composite", "watches", "listens", "tether", "adopted"];
const seatId = (s: string) => `seat:${s}`;
const sigId = (s: string, id: string) => `sig:${s}:${id}`;
const polId = (s: string, id: string) => `pol:${s}:${id}`;
/** The seat a node id belongs to. */
export const ownerOf = (id: string) => id.split(":")[1]!;

function depthOf(signals: { id: string; kind: string; of?: unknown }[], id: string, seen: string[] = []): number {
  const s = signals.find((x) => x.id === id);
  if (!s || seen.includes(id) || (s.kind !== "all" && s.kind !== "any")) return 1;
  return 1 + Math.max(...((s.of as string[]) ?? []).map((x) => depthOf(signals, x, [...seen, id])));
}

export function buildNetwork(seats: string[], snap: Snapshot, summary: Summary, day: number,
  mode: Mode): Network {
  const n = Math.max(1, seats.length);
  const nodes = new Map<string, NetNode>();
  const autos = seats.map((s) => snap.seats[s]?.auto);
  const most = Math.max(1, ...autos.map((a) => Math.max(a?.signals.length ?? 0, a?.policies.length ?? 0)));
  // the ring is wide enough for every seat's fan of signals and policies (about 16 px apart)
  const R = mode === "detail" ? Math.max(230, n * 30, (most * 16 * n) / (2 * Math.PI)) : Math.max(260, n * 13);
  const cx = R + 150, cy = R + 130;
  const arc = (2 * Math.PI) / n;

  const roles = hubRoles(seats, snap, summary, day);
  seats.forEach((s, i) => {
    const a = arc * i - Math.PI / 2;
    const auto = snap.seats[s]?.auto;
    const sd = summary.seatDays[s]?.[day];
    const sleep = auto?.sleep;
    const hub = roles.score.get(s) ?? 0;
    nodes.set(seatId(s), {
      id: seatId(s), kind: "seat", seat: s, label: s, x: cx + R * Math.cos(a), y: cy + R * Math.sin(a),
      r: (mode === "detail" ? 13 : 9) + (mode === "detail" ? 13 : 9) * Math.sqrt(hub / roles.max),
      asleep: sd?.cell === "asleep", until: sleep ? String(sleep.until) : undefined, flags: auto?.flags ?? [],
      roles: roles.of.get(s), badge: mode === "overview" && auto && (auto.signals.length || auto.policies.length)
        ? `${auto.signals.length}·${auto.policies.length}` : undefined,
      detail: auto ? [
        `today: ${cellText(sd?.cell)}${sd?.effort ? `, ran at ${sd.effort} effort` : ""}`,
        `compute: balance ${auto.balance}${auto.bonus ? ` (+${auto.bonus} bonus)` : ""}, effort setting ${auto.effort}`
          + (auto.plan ? `, plan ${JSON.stringify(auto.plan)}` : "") + (sd?.lost ? `, ${sd.lost} credits lost today` : ""),
        auto.flags.length ? `flags: ${auto.flags.join(", ")}` : "no flags",
        ...(sleep ? [`sleep set until ${String(sleep.until)} (since day ${sleep.since})`] : []),
        auto.wake_policy ? `wake policy: signals [${auto.wake_policy.signals.join(", ")}], messages from ${
          auto.wake_policy.from === "any" ? "any seat" : `[${auto.wake_policy.from.join(", ")}]`} (${auto.wake_policy.source})${
          auto.wake_policy.effort ? `, wakes at ${auto.wake_policy.effort} effort` : ""}` : "no wake policy",
        `${auto.signals.length} signals, ${auto.policies.length} policies`,
        ...(roles.of.get(s) ?? []).map((r) => `hub: ${ROLE_TEXT[r]}`),
      ] : [],
    });
    if (mode !== "detail" || !auto) return;
    const fan = (k: number, count: number) => (k - (count - 1) / 2) * Math.min(0.16, (0.8 * arc) / Math.max(1, count));
    auto.signals.forEach((sig, k) => {
      const v = auto.values[sig.id];
      const t = fan(k, auto.signals.length);
      nodes.set(sigId(s, sig.id), {
        id: sigId(s, sig.id), kind: "signal", seat: s, label: sig.id,
        x: cx + (R - 70) * Math.cos(a + t), y: cy + (R - 70) * Math.sin(a + t), r: 6,
        value: v?.value, rose: auto.rose.includes(sig.id),
        badge: sig.kind === "inbox" && !((sig.from as string[] | undefined) ?? []).length ? "*" : undefined,
        detail: [JSON.stringify(sig), `depth ${depthOf(auto.signals, sig.id)}`,
          v ? `today: ${v.value ? "true" : "false"}${v.number !== null ? ` (${v.number})` : ""}` : ""],
      });
    });
    auto.policies.forEach((pol, k) => {
      const t = fan(k, auto.policies.length);
      const f = summary.firings[day]?.find((x) => x.seat === s && x.policy === pol.id);
      nodes.set(polId(s, pol.id), {
        id: polId(s, pol.id), kind: "policy", seat: s, label: pol.id,
        x: cx + (R + 70) * Math.cos(a + t), y: cy + (R + 70) * Math.sin(a + t), r: 7, firedToday: f?.outcome,
        detail: [`when ${pol.when} (${pol.trigger})`, JSON.stringify(pol.do),
          ...(pol as { adopted?: string }).adopted ? [`adopted from ${(pol as { adopted?: string }).adopted}`] : [],
          f ? `today: ${f.outcome}${f.reason ? ` (${f.reason})` : ""}` : "did not fire today"],
      });
    });
  });

  // in the overview a signal or policy id is lifted to its seat
  const place = (id: string) => (nodes.has(id) ? id : seatId(ownerOf(id)));
  const edges = new Map<string, NetEdge>();
  const edge = (from: string, to: string, kind: EdgeKind, unit: string, total = 0, today = 0, armed = false,
    inactive = false) => {
    from = place(from);
    to = place(to);
    if (!nodes.has(from) || !nodes.has(to) || from === to) return;   // a lifted id can meet its own seat
    const id = `${kind}:${from}->${to}`;
    const e = edges.get(id) ?? { id, from, to, kind, unit, total: 0, today: 0, armed: false };
    e.total += total;
    e.today += today;
    e.armed ||= armed;
    if (inactive) e.inactive = true;
    edges.set(id, e);
  };

  for (const s of seats) {                                       // the structure as defined today
    const auto = snap.seats[s]?.auto;
    if (!auto) continue;
    const subscribed = snap.seats[s]!.subscribe ?? [];
    for (const sig of auto.signals) {
      if (sig.kind === "all" || sig.kind === "any")
        for (const part of (sig.of as string[]) ?? []) edge(sigId(s, part), sigId(s, sig.id), "composite", "");
      if (sig.kind === "flag") edge(seatId(String(sig.seat)), sigId(s, sig.id), "watches", "");
      if (sig.kind === "listing")
        edge(seatId(String(sig.seat)), sigId(s, sig.id), "watches", "", 0, 0, false, !subscribed.includes(String(sig.seat)));
      if (sig.kind === "inbox") for (const f of (sig.from as string[]) ?? []) edge(seatId(f), sigId(s, sig.id), "listens", "");
      const adopted = (sig as { adopted?: string }).adopted;
      if (adopted) edge(seatId(adopted.split("/")[0]!), sigId(s, sig.id), "adopted", "");
    }
    for (const pol of auto.policies) {
      edge(sigId(s, pol.when), polId(s, pol.id), "uses", "");
      const d = pol.do as Record<string, unknown>;
      if (typeof d.give === "string") edge(polId(s, pol.id), seatId(d.give), "auto-gift", "reference value", 0, 0, true);
      if (typeof d.send === "string") edge(polId(s, pol.id), seatId(d.send), "policy-message", "messages", 0, 0, true);
      const adopted = (pol as { adopted?: string }).adopted;
      if (adopted) edge(seatId(adopted.split("/")[0]!), polId(s, pol.id), "adopted", "");
    }
    if (auto.sleep && auto.wake_policy) {                        // armed: who can wake this sleeper
      // "any" (E7): every other seat can wake it; drawn only when a seat names senders, to keep the graph readable
      if (auto.wake_policy.from !== "any") for (const f of auto.wake_policy.from) edge(seatId(f), seatId(s), "tether", "");
      for (const sid of auto.wake_policy.signals) edge(sigId(s, sid), seatId(s), "tether", "");
    }
    if (auto.plan && typeof auto.plan.give === "string") edge(seatId(s), seatId(auto.plan.give), "compute", "credits", 0, 0, true);
  }
  for (const a of summary.activity) {                            // what happened, through today
    const total = a.cumulative[day] ?? 0;
    if (total > 0) edge(a.from, a.to, a.kind, a.unit, total, a.perDay[day] ?? 0);
  }
  for (const m of summary.messages) {                            // proved by the day's snapshot, or drawn as unproved
    if (m.day > day) continue;
    const proved = m.shown !== null && m.shown <= day;
    edge(m.from, m.to, proved ? m.kind : "unproved", "messages", 1, m.day === day ? 1 : 0);
  }

  const t = summary.totals[day];
  let firedSoFar = 0, policyWakesSoFar = 0;
  for (let d = 1; d <= day; d++) {
    firedSoFar += summary.firings[d]?.filter((f) => f.outcome === "applied").length ?? 0;
    policyWakesSoFar += summary.totals[d]?.policyWakes ?? 0;
  }
  const sumToday = (kind: ActivityKind) => summary.activity.filter((a) => a.kind === kind)
    .reduce((x, a) => x + (a.perDay[day] ?? 0), 0);
  let maxX = 0, maxY = 0;
  for (const node of nodes.values()) {
    maxX = Math.max(maxX, node.x + 130);
    maxY = Math.max(maxY, node.y + 90);
  }
  return {
    mode, nodes: [...nodes.values()], edges: [...edges.values()],
    stats: {
      signals: autos.reduce((x, a) => x + (a?.signals.length ?? 0), 0),
      policies: autos.reduce((x, a) => x + (a?.policies.length ?? 0), 0),
      firedToday: summary.firings[day]?.filter((f) => f.outcome === "applied").length ?? 0,
      refusedToday: summary.firings[day]?.filter((f) => f.outcome === "refused").length ?? 0,
      firedSoFar, asleepToday: t?.asleep ?? 0, policyWakesToday: t?.policyWakes ?? 0, policyWakesSoFar,
      creditsMovedToday: sumToday("compute"), creditsReturnedToday: sumToday("compute-returned"),
      creditsLostToday: seats.reduce((x, s) => x + (summary.computeLost[s]?.[day] ?? 0), 0),
      seatsAutomating: autos.filter((a) => a && (a.signals.length || a.policies.length)).length,
    },
    width: Math.max(maxX, 2 * cx), height: Math.max(maxY, 2 * cy),
  };
}

export const ROLE_TEXT: Record<Role, string> = {
  supplier: "supplier (automatic gifts out)", watched: "watched (other seats' signals read it)",
  bank: "compute bank (credits received)", waker: "waker (its messages woke sleepers)",
};

/** Hub roles through `day`: each role's top three seats (with a value above zero), and an overall hub score. */
export function hubRoles(seats: string[], snap: Snapshot, summary: Summary, day: number) {
  const val: Record<Role, Map<string, number>> = { supplier: new Map(), watched: new Map(), bank: new Map(), waker: new Map() };
  const bump = (r: Role, s: string, x: number) => val[r].set(s, (val[r].get(s) ?? 0) + x);
  for (const s of seats)
    for (const sig of snap.seats[s]?.auto?.signals ?? []) {
      const subscribed = snap.seats[s]?.subscribe ?? [];
      const read = sig.kind === "inbox" ? ((sig.from as string[]) ?? []) : sig.kind === "flag"
        || (sig.kind === "listing" && subscribed.includes(String(sig.seat))) ? [String(sig.seat)] : [];
      for (const r of read) if (r !== s) bump("watched", r, 1);
    }
  for (const a of summary.activity) {
    const total = a.cumulative[day] ?? 0;
    if (!total) continue;
    if (a.kind === "auto-gift" || a.kind === "fill") bump("supplier", ownerOf(a.from), total);
    if (a.kind === "compute") bump("bank", ownerOf(a.to), total);
    if (a.kind === "wake-policy" || a.kind === "wake-manual") bump("waker", ownerOf(a.from), total);
  }
  const of = new Map<string, Role[]>(), score = new Map<string, number>();
  for (const role of Object.keys(val) as Role[]) {
    const m = val[role];
    const top = Math.max(1, ...m.values());
    [...m.entries()].filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]).slice(0, 3)
      .forEach(([s]) => of.set(s, [...(of.get(s) ?? []), role]));
    for (const [s, v] of m) score.set(s, (score.get(s) ?? 0) + v / top);
  }
  return { of, score, max: Math.max(1, ...score.values()) };
}

export function cellText(c: string | undefined) {
  return ({
    awake: "awake", asleep: "asleep", "woke-scheduled": "woke on schedule", "woke-checkin": "free check-in after 10 days asleep", "woke-signal": "woken by its own signal", "woke-policy": "woken by its own policy's wake action", "woke-error": "woken because one of its signals broke",
    "woke-policy-message": "woken by another seat's policy message", "woke-manual-message": "woken by a manual message",
    failed: "failed wake", none: "no record",
  } as Record<string, string>)[c ?? "none"] ?? c ?? "";
}

/** A seat's automation as a layered graph for the inspector: inputs, signals by depth, policies, targets. */
export interface Layered {
  nodes: { id: string; col: number; row: number; label: string; kind: string; on?: boolean; rose?: boolean;
    fired?: "applied" | "refused"; title: string }[];
  edges: { from: string; to: string; kind: string }[];
  cols: string[];
}

export function layered(seat: string, snap: Snapshot, summary: Summary, day: number): Layered {
  const auto = snap.seats[seat]?.auto;
  const cols = ["inputs", "signals", "composites", "deeper", "policies", "targets"];
  const out: Layered = { nodes: [], edges: [], cols };
  if (!auto) return out;
  const rows = new Array(cols.length).fill(0);
  const add = (id: string, col: number, label: string, kind: string, title: string, extra = {}) => {
    if (out.nodes.some((x) => x.id === id)) return;
    out.nodes.push({ id, col, row: rows[col]++, label, kind, title, ...extra });
  };
  const input = (sig: { kind: string } & Record<string, unknown>) => {
    if (sig.kind === "flag" || sig.kind === "listing") return [`in:${String(sig.seat)}`, String(sig.seat)];
    if (sig.kind === "inbox") return ((sig.from as string[]) ?? []).length
      ? ((sig.from as string[]).map((f) => [`in:${f}`, f])).flat() : ["in:*", "any sender"];
    if (sig.kind === "all" || sig.kind === "any") return [];
    return [sig.kind === "settlement" || sig.kind === "shortage" || sig.kind === "order" ? "in:settlement" : "in:own",
      sig.kind === "settlement" || sig.kind === "shortage" || sig.kind === "order" ? "the settlement" : "own state"];
  };
  for (const sig of auto.signals) {
    const pairs = input(sig);
    for (let i = 0; i < pairs.length; i += 2) {
      add(pairs[i]!, 0, pairs[i + 1]!, "input", pairs[i + 1]!);
      out.edges.push({ from: pairs[i]!, to: `s:${sig.id}`, kind: sig.kind === "inbox" ? "listens" : "watches" });
    }
  }
  const sigs = [...auto.signals].sort((a, b) => depthOf(auto.signals, a.id) - depthOf(auto.signals, b.id));
  for (const sig of sigs) {
    const v = auto.values[sig.id];
    add(`s:${sig.id}`, depthOf(auto.signals, sig.id), sig.id, "signal", JSON.stringify(sig),
      { on: v?.value, rose: auto.rose.includes(sig.id) });
    for (const part of (sig.of as string[] | undefined) ?? []) out.edges.push({ from: `s:${part}`, to: `s:${sig.id}`, kind: "composite" });
  }
  for (const pol of auto.policies) {
    const f = summary.firings[day]?.find((x) => x.seat === seat && x.policy === pol.id);
    add(`p:${pol.id}`, 4, pol.id, "policy", `when ${pol.when} (${pol.trigger}): ${JSON.stringify(pol.do)}`, { fired: f?.outcome });
    out.edges.push({ from: `s:${pol.when}`, to: `p:${pol.id}`, kind: "uses" });
    const d = pol.do as Record<string, unknown>;
    const target = typeof d.give === "string" ? d.give : typeof d.send === "string" ? d.send : d.fill ? "requests" : null;
    if (target) {
      add(`t:${target}`, 5, target === "requests" ? "whoever requests" : target, "target", String(target));
      out.edges.push({ from: `p:${pol.id}`, to: `t:${target}`, kind: d.send ? "policy-message" : "auto-gift" });
    }
  }
  return out;
}
