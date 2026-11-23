// The run-wide coordination summary (pure), computed once per run from exported snapshots and events.
// - Firings are version-true: each `policy_fired` owns the gift or message the engine emitted just before it, so a
//   later edit of the policy never moves its history.
// - Wake causes are split: scheduled, signal, a policy's message, or a manual message (the sender's message of the
//   day before, the lowest id first, as the engine picks it).
// - Cascade links join causes to effects across days. A link the events prove is "proved"; one read from a stock
//   threshold that a gift could have crossed is "inferred".
// The browser computes no game rules: every value here is read or counted from the export.

import type { ComputeChangedData, ObserverEvent } from "../events.gen";
import type { Snapshot } from "../types";

export type Cell =
  | "awake" | "asleep" | "woke-scheduled" | "woke-signal" | "woke-policy-message" | "woke-manual-message" | "woke-checkin"
  | "failed" | "none";

export interface Firing {
  day: number;
  seat: string;
  policy: string;
  version: number;
  do: string;
  outcome: "applied" | "partial" | "refused";
  reason: string;
  to?: string;
  item?: string;
  qty?: number;
  message?: string;
}

export interface Wake {
  cause: "scheduled" | "signal" | "policy-message" | "manual-message" | "checkin";
  by?: string;            // the sender of the waking message
  signal?: string;        // the rising signal
  message?: string;
  firing?: Firing;        // the sender's policy firing that sent the waking message
}

export interface SeatDay {
  cell: Cell;
  wake?: Wake;
  effort: string;         // the effort the wake ran at ("" when asleep or compute is off)
  fired: number;
  refused: number;
  lost: number;           // compute credits spilled
}

export interface DayTotals {
  talk: number;           // manual messages (direct and to all) and posts
  manualGifts: number;    // manual give actions that moved goods or coin
  autoGifts: number;      // applied give and fill firings
  policyMessages: number;
  refused: number;        // refused firings
  flags: number;          // flag changes
  ruleWakes: number;      // wakes by a signal or a message
  asleep: number;
  awake: number;
}

/** A point in a cascade: a seat's firing, a signal rise, a wake, a flag change or a manual message on one day. */
export interface Point {
  day: number;
  seat: string;
  what: string;           // "fire:<policy>", "rise:<signal>", "wake", "flag:<flag>", "talk:<message>", "gift:<to>"
}

export interface Link {
  from: Point;
  to: Point;
  proof: "proved" | "inferred";
  note: string;
}

export type ActivityKind = "auto-gift" | "fill" | "compute" | "compute-returned" | "wake-policy" | "wake-manual"
  | "wake-signal";

/** A direct message and its delivery proof: `shown` is the first day a proved wake showed it, null if never. */
export interface Sent {
  id: string;
  kind: "talk" | "policy-message";
  from: string;           // a node id: the sending policy, or the seat for manual talk
  to: string;
  day: number;
  shown: number | null;
}

/** One activity edge with an amount per day (index = day); `unit` says what the amount counts. */
export interface Activity {
  key: string;
  kind: ActivityKind;
  from: string;           // a node id: "seat:S01", "pol:S01:feed" or "sig:S01:low"
  to: string;
  unit: "reference value" | "messages" | "credits" | "wakes";
  perDay: number[];
  cumulative: number[];   // prefix sums: cumulative[d] = total through day d
}

/** Goods that moved from one seat to another: by the seat's own action, or by one of its rules. */
export interface Flow { from: string; to: string; item: string; qty: number; by: "hand" | "rule"; policy?: string }

/** One agent's compute on one day: the engine's ledger, plus credits refunded after a failed wake and lookup spending. */
export type ComputeDay = ComputeChangedData & { refunded: number; lookup: number };
/** One provider call: the model asked for and the one the provider reported, the effort, and what it cost. */
export interface Call { requested: string; reported: string[]; pin: string; effort: string; seconds: number;
  input: number; output: number; reasoning: number; accepted: boolean; transport: string }

export interface Summary {
  seats: string[];
  ledger: Record<string, (ComputeDay | null)[]>;   // index = day; null when compute was off or the seat had no entry
  calls: Record<string, Call[][]>;                 // index = day; every attempt, in order
  flows: Flow[][];                               // index = day
  days: number;
  seatDays: Record<string, SeatDay[]>;          // index = day (0 unused)
  totals: DayTotals[];                           // index = day
  firings: Firing[][];                           // index = day
  links: Link[];
  activity: Activity[];
  messages: Sent[];
  broadcasts: Record<string, number[]>;          // messages to all, per seat and day
  computeLost: Record<string, number[]>;
}

const seatNode = (s: string) => `seat:${s}`;
const pointKey = (p: Point) => `${p.day}|${p.seat}|${p.what}`;
export { pointKey };

function messageNumber(id: string) {
  return Number(id.replace(/^\D+/, ""));
}

/** Pair each firing with its effects in the policies phase.
 *  E10 emits `policy_fired` with an `eid` BEFORE child events carrying `cause_eid === parent.eid`;
 *  legacy policies emit child events just BEFORE `policy_fired` without `eid`/`cause_eid`. */
export function firingsOf(day: number, events: ObserverEvent[]): Firing[] {
  const polEvents = events.filter((e) => e.phase === "policies");
  const hasEids = polEvents.some((e) => e.type === "policy_fired" && e.eid);
  const out: Firing[] = [];
  if (hasEids) {
    const byParent = new Map<string, ObserverEvent[]>();
    for (const e of polEvents) {
      if (e.cause_eid && (e.type === "resource_flow" || e.type === "message_queued")) {
        const list = byParent.get(e.cause_eid) ?? [];
        list.push(e);
        byParent.set(e.cause_eid, list);
      }
    }
    for (const e of polEvents) {
      if (e.type !== "policy_fired") continue;
      const f: Firing = { day, seat: e.seat!, policy: e.data.policy, version: e.data.version, do: e.data.do,
        outcome: e.data.outcome, reason: e.data.reason };
      for (const x of (e.eid ? byParent.get(e.eid) : undefined) ?? []) {
        if (x.seat !== e.seat) continue;
        if (x.type === "resource_flow" && x.data.qty < 0 && x.data.counterpart) {
          f.to = x.data.counterpart;
          f.item = x.data.item;
          f.qty = -x.data.qty;
        } else if (x.type === "message_queued") {
          f.to = Array.isArray(x.data.to) ? x.data.to[0] : x.data.to;
          f.message = x.data.message;
        }
      }
      out.push(f);
    }
    return out;
  }
  let effects: ObserverEvent[] = [];
  for (const e of polEvents) {
    if (e.type === "resource_flow" || e.type === "message_queued") {
      effects.push(e);
      continue;
    }
    if (e.type !== "policy_fired") continue;
    const f: Firing = { day, seat: e.seat!, policy: e.data.policy, version: e.data.version, do: e.data.do,
      outcome: e.data.outcome, reason: e.data.reason };
    for (const x of effects) {
      if (x.seat !== e.seat) continue;
      if (x.type === "resource_flow" && x.data.qty < 0 && x.data.counterpart) {
        f.to = x.data.counterpart;
        f.item = x.data.item;
        f.qty = -x.data.qty;
      } else if (x.type === "message_queued") {
        f.to = Array.isArray(x.data.to) ? x.data.to[0] : x.data.to;   // a rule's send names one seat
        f.message = x.data.message;
      }
    }
    out.push(f);
    effects = [];
  }
  return out;
}

export function summarize(seats: string[], snaps: Snapshot[], events: ObserverEvent[][],
  prices: Record<string, number>): Summary {
  const days = snaps.length - 1;
  const seatDays: Record<string, SeatDay[]> = {};
  const broadcasts: Record<string, number[]> = {};
  const computeLost: Record<string, number[]> = {};
  for (const s of seats) {
    seatDays[s] = [{ cell: "none", effort: "", fired: 0, refused: 0, lost: 0 }];
    broadcasts[s] = [0];
    computeLost[s] = [0];
  }
  const totals: DayTotals[] = [{ talk: 0, manualGifts: 0, autoGifts: 0, policyMessages: 0, refused: 0, flags: 0,
    ruleWakes: 0, asleep: 0, awake: 0 }];
  const firings: Firing[][] = [[]];
  const flows: Flow[][] = [[]];
  const ledger: Record<string, (ComputeDay | null)[]> = {};
  const calls: Record<string, Call[][]> = {};
  for (const s of seats) {
    ledger[s] = new Array(days + 1).fill(null);
    calls[s] = Array.from({ length: days + 1 }, () => []);
  }
  const num = (u: Record<string, unknown> | null, ...keys: string[]) =>
    keys.reduce((x, k) => x + (typeof u?.[k] === "number" ? (u[k] as number) : 0), 0);
  const links: Link[] = [];
  const act = new Map<string, Activity>();
  const add = (kind: ActivityKind, from: string, to: string, unit: Activity["unit"], day: number, n: number) => {
    const key = `${kind}:${from}->${to}`;
    let a = act.get(key);
    if (!a) {
      a = { key, kind, from, to, unit, perDay: new Array(days + 1).fill(0), cumulative: [] };
      act.set(key, a);
    }
    a.perDay[day] = (a.perDay[day] ?? 0) + n;
  };
  // which policies exist on a day, to draw a firing from its policy node (else from its seat)
  const hasPolicy = (day: number, seat: string, pid: string) =>
    (snaps[day]?.seats[seat]?.auto?.policies ?? []).some((p) => p.id === pid);
  // messages of each day by id: sender, recipient, phase
  const sent: Map<string, { from: string; to: string[]; phase: string; day: number }>[] = [new Map()];
  // the day each direct or group message was first shown to each recipient ("message|seat"), from the snapshots
  const shownDay = new Map<string, number>();
  for (let d = 1; d <= days; d++)
    for (const [mid, m] of Object.entries(snaps[d]?.messages ?? {}))
      if (!m.broadcast)
        for (const r of m.to) if (!shownDay.has(`${mid}|${r}`) && m.delivery[r] === "shown") shownDay.set(`${mid}|${r}`, d);
  const recipientsOf = (to: string | string[]) => (Array.isArray(to) ? to : [to]);
  const lastRise = new Map<string, number>();                    // "seat|signal" -> the latest day it rose
  const messages: Sent[] = [];

  for (let d = 1; d <= days; d++) {
    const ev = events[d] ?? [];
    const t: DayTotals = { talk: 0, manualGifts: 0, autoGifts: 0, policyMessages: 0, refused: 0, flags: 0,
      ruleWakes: 0, asleep: 0, awake: 0 };
    const msgs = new Map<string, { from: string; to: string[]; phase: string; day: number }>();
    sent.push(msgs);
    const fired = firingsOf(d, ev);
    firings.push(fired);
    const moved: Flow[] = fired.filter((f) => f.outcome === "applied" && f.item && f.to && f.qty)
      .map((f) => ({ from: f.seat, to: f.to!, item: f.item!, qty: f.qty!, by: "rule" as const, policy: f.policy }));
    flows.push(moved);
    const failed = new Set<string>(), asleepTried = new Set<string>();
    let tried = false;
    const gate = new Map<string, { woke: boolean; cause: string }>();
    const effort = new Map<string, string>();
    for (const e of ev) {
      if (e.type === "day_tried") {
        tried = true;
        e.data.failed.forEach((x) => failed.add(x));
        (e.data.asleep ?? []).forEach((x) => asleepTried.add(x));
      } else if (e.type === "wake_gate") {
        gate.set(e.seat!, e.data);
      } else if (e.type === "compute_changed") {
        effort.set(e.seat!, e.data.effort);
        computeLost[e.seat!]![d] = e.data.lost;
        const prev = ledger[e.seat!]?.[d];
        if (ledger[e.seat!]) ledger[e.seat!]![d] = { ...e.data, refunded: prev?.refunded ?? 0, lookup: prev?.lookup ?? 0 };
      } else if (e.type === "compute_refund") {
        computeLost[e.seat!]![d] = (computeLost[e.seat!]![d] ?? 0) + e.data.lost;
        const l = ledger[e.seat!]?.[d];
        if (l) l.refunded += e.data.credits;
      } else if (e.type === "compute_lookup") {
        const l = ledger[e.seat!]?.[d];
        if (l) {
          l.lookup += e.data.credits;
          l.spent += e.data.credits;
          l.closing -= e.data.credits;
        }
      } else if (e.type === "attempt_recorded" && e.seat && calls[e.seat]) {
        const u = e.data.usage;
        calls[e.seat]![d]!.push({ requested: e.data.requested, reported: e.data.reported, pin: e.data.pin_status,
          effort: e.data.effort, seconds: e.data.seconds, input: num(u, "input_tokens"), output: num(u, "output_tokens"),
          reasoning: num(u, "reasoning_tokens", "reasoning_output_tokens", "thinking_tokens"), accepted: e.data.accepted,
          transport: e.data.transport });
      } else if (e.type === "message_queued") {
        msgs.set(e.data.message, { from: e.seat!, to: recipientsOf(e.data.to), phase: e.phase, day: d });
        if (e.phase === "policies") t.policyMessages++;
        else {
          t.talk++;
          if (e.data.to === "all") broadcasts[e.seat!]![d] = (broadcasts[e.seat!]![d] ?? 0) + 1;
          else for (const r of recipientsOf(e.data.to))                  // a group message: one edge per recipient
            messages.push({ id: e.data.message, kind: "talk", from: seatNode(e.seat!), to: seatNode(r), day: d,
              shown: shownDay.get(`${e.data.message}|${r}`) ?? null });
        }
      } else if (e.type === "post_published") {
        t.talk++;
      } else if (e.type === "resource_flow" && e.phase === "actions" && (e.data.cause === "give" || e.data.cause === "take")
        && e.data.qty < 0) {
        t.manualGifts++;
        if (e.data.counterpart) moved.push({ from: e.seat!, to: e.data.counterpart, item: e.data.item, qty: -e.data.qty, by: "hand" });
      } else if (e.type === "flag_changed") {
        t.flags++;
      } else if (e.type === "compute_transfer") {
        if (e.data.moved > 0) add("compute", seatNode(e.seat!), seatNode(e.data.to), "credits", d, e.data.moved);
        if (e.data.asked > e.data.moved)
          add("compute-returned", seatNode(e.seat!), seatNode(e.data.to), "credits", d, e.data.asked - e.data.moved);
      }
    }
    for (const f of fired) {
      const from = hasPolicy(d, f.seat, f.policy) ? `pol:${f.seat}:${f.policy}` : seatNode(f.seat);
      if (f.outcome === "refused") {
        t.refused++;
        continue;
      }
      if (f.do === "send" && f.to && f.message)
        messages.push({ id: f.message, kind: "policy-message", from, to: seatNode(f.to), day: d,
          shown: shownDay.get(`${f.message}|${f.to}`) ?? null });
      if ((f.do === "give" || f.do === "fill") && f.to && f.item) {
        t.autoGifts++;
        add(f.do === "fill" ? "fill" : "auto-gift", from, seatNode(f.to), "reference value", d,
          (f.qty ?? 0) * (prices[f.item] ?? 1));
        links.push({ from: { day: d, seat: f.seat, what: `fire:${f.policy}` }, to: { day: d, seat: f.to, what: `gift:${f.seat}` },
          proof: "proved", note: `${f.seat}/${f.policy} gave ${f.qty} ${f.item} to ${f.to}` });
      }
    }

    for (const s of seats) {
      const g = gate.get(s);
      let cell: Cell = tried ? "awake" : "none";
      let wake: Wake | undefined;
      if (g) {
        if (!g.woke) cell = "asleep";
        else if (g.cause === "scheduled") {
          cell = "woke-scheduled";
          wake = { cause: "scheduled" };
        } else if (g.cause === "checkin") {                        // E7: the free look after ten days asleep
          cell = "woke-checkin";
          wake = { cause: "checkin" };
        } else if (g.cause.startsWith("rule:signal:")) {
          cell = "woke-signal";
          wake = { cause: "signal", signal: g.cause.slice("rule:signal:".length) };
          add("wake-signal", `sig:${s}:${wake.signal}`, seatNode(s), "wakes", d, 1);
          links.push({ from: { day: d, seat: s, what: `rise:${wake.signal}` }, to: { day: d, seat: s, what: "wake" },
            proof: "proved", note: `${s}'s signal ${wake.signal} rose and woke it` });
        } else if (g.cause.startsWith("rule:message:")) {
          const by = g.cause.slice("rule:message:".length);
          // the waking message: sent by `by` to this seat the day before (an earlier one would have woken it
          // earlier); the engine takes the lowest id, so manual messages (actions phase) come before policy ones
          const manualOnly = snaps[d - 1]?.seats[s]?.auto?.wake_rule?.source !== "any";
          const cands = [...(sent[d - 1] ?? new Map()).entries()]
            .filter(([, m]) => m.from === by && m.to.includes(s) && (!manualOnly || m.phase !== "policies"))
            .sort((a, b) => messageNumber(a[0]) - messageNumber(b[0]));
          const [mid, m] = cands[0] ?? [undefined, undefined];
          const byPolicy = m?.phase === "policies";
          const firing = byPolicy ? firings[d - 1]!.find((f) => f.message === mid) : undefined;
          wake = { cause: byPolicy ? "policy-message" : "manual-message", by, message: mid, firing };
          cell = byPolicy ? "woke-policy-message" : "woke-manual-message";
          add(byPolicy ? "wake-policy" : "wake-manual",
            firing && hasPolicy(d - 1, by, firing.policy) ? `pol:${by}:${firing.policy}` : seatNode(by), seatNode(s),
            "wakes", d, 1);
          links.push({
            from: firing ? { day: d - 1, seat: by, what: `fire:${firing.policy}` }
              : { day: d - 1, seat: by, what: `talk:${mid ?? "?"}` },
            to: { day: d, seat: s, what: "wake" }, proof: mid ? "proved" : "inferred",
            note: firing ? `${by}/${firing.policy}'s message woke ${s}` : `${by}'s message woke ${s}`,
          });
        }
      }
      if (failed.has(s)) cell = "failed";                       // the wake (and its cause) stays recorded
      if (cell === "asleep") t.asleep++;
      else if (cell !== "none") t.awake++;
      if (wake && wake.cause !== "scheduled" && wake.cause !== "checkin") t.ruleWakes++;
      const own = fired.filter((f) => f.seat === s);
      seatDays[s]!.push({ cell, wake, effort: effort.get(s) ?? "", fired: own.filter((f) => f.outcome === "applied").length,
        refused: own.filter((f) => f.outcome === "refused").length, lost: computeLost[s]![d] ?? 0 });
      broadcasts[s]![d] ??= 0;
      computeLost[s]![d] ??= 0;
    }

    // signal rises and what caused them; and the policies those rises fired
    const snap = snaps[d];
    for (const e of ev) {
      if (e.type !== "signal_evaluated" || !e.data.rose) continue;
      const b = e.seat!, sig = snap?.seats[b]?.auto?.signals.find((x) => x.id === e.data.signal);
      if (!sig) continue;
      lastRise.set(`${b}|${sig.id}`, d);
      const to: Point = { day: d, seat: b, what: `rise:${sig.id}` };
      for (const l of riseCauses(sig, b, d, ev, events[d - 1] ?? [], firings[d - 1] ?? [], shownOn(d - 1, b)))
        links.push({ ...l, to });
    }
    for (const f of fired) {
      const pol = snap?.seats[f.seat]?.auto?.policies.find((p) => p.id === f.policy);
      if (!pol) continue;
      const val = ev.find((e) => e.type === "signal_evaluated" && e.seat === f.seat && e.data.signal === pol.when);
      const rose = val?.type === "signal_evaluated" && val.data.rose;
      const since = lastRise.get(`${f.seat}|${pol.when}`);
      const what = f.outcome === "refused" ? `fired but was refused (${f.reason})` : "fired";
      const to: Point = { day: d, seat: f.seat, what: `fire:${f.policy}` };
      if (rose) links.push({ from: { day: d, seat: f.seat, what: `rise:${pol.when}` }, to, proof: "proved",
        note: `${pol.when} rose, so ${f.policy} ${what}` });
      else if (since !== undefined && val?.type === "signal_evaluated" && val.data.value)
        links.push({ from: { day: since, seat: f.seat, what: `rise:${pol.when}` }, to, proof: "proved",
          note: `${pol.when} has been true since it rose on day ${since} (level trigger), so ${f.policy} ${what}` });
      if (f.do === "fill" && f.to && f.outcome === "applied") {      // the request it filled: shown the day before
        const req = shownOn(d - 1, f.seat).filter((m) => m.from === f.to && m.tag?.kind === "request" && m.tag.good === f.item)
          .sort((a, b) => messageNumber(a.id) - messageNumber(b.id))[0];
        if (req) links.push({ from: req.point, to, proof: "proved",
          note: `${f.to}'s request ${req.id} (shown to ${f.seat} on day ${d - 1}) was filled by ${f.policy}` });
      }
    }
    totals.push(t);
  }
  for (const a of act.values()) {
    let run = 0;
    a.cumulative = a.perDay.map((n) => (run += n));
  }
  return { seats, flows, ledger, calls, days, seatDays, totals, firings, links, activity: [...act.values()], messages, broadcasts, computeLost };

  /** Direct messages shown to `seat` on `day` (proved by the snapshots), with their tag and the point that sent them. */
  function shownOn(day: number, seat: string): Shown[] {
    const out: Shown[] = [];
    for (const [key, at] of shownDay) {
      const [mid, to] = key.split("|") as [string, string];
      if (at !== day || to !== seat) continue;
      const m = snaps[day]!.messages[mid]!;
      const f = firings[m.day]?.find((x) => x.message === mid);
      out.push({ id: mid, from: m.from, tag: m.tag,
        point: { day: m.day, seat: m.from, what: f ? `fire:${f.policy}` : `talk:${mid}` }, policy: f?.policy });
    }
    return out;
  }
}

interface Shown {
  id: string;
  from: string;
  tag?: { kind: string; good: string; number: number };
  point: Point;
  policy?: string;
}

/** What could have made signal `sig` of seat `b` rise on day `d`: a flag change, yesterday's tagged messages, or
 * yesterday's gifts into the seat (inferred). Composite signals inherit the causes of their rising parts. */
function riseCauses(sig: { id: string; kind: string } & Record<string, unknown>, b: string, d: number,
  today: ObserverEvent[], yesterday: ObserverEvent[], firedYesterday: Firing[], shownYesterday: Shown[]): Omit<Link, "to">[] {
  const out: Omit<Link, "to">[] = [];
  if (sig.kind === "flag") {
    const flagged = today.find((e) => e.type === "flag_changed" && e.seat === sig.seat && e.data.flag === sig.flag
      && e.data.raised);
    if (flagged) out.push({ from: { day: d - 1, seat: String(sig.seat), what: `flag:${String(sig.flag)}` }, proof: "proved",
      note: `${String(sig.seat)} raised ${String(sig.flag)} (set the day before)` });
  } else if (sig.kind === "inbox") {
    // the engine counts tagged direct messages shown to the seat on day d - 1: the snapshots prove which those are
    const from = (sig.from as string[] | undefined) ?? [];
    for (const m of shownYesterday) {
      if (from.length && !from.includes(m.from)) continue;
      if (m.tag && (m.tag.kind !== sig.tag || (sig.good != null && m.tag.good !== sig.good))) continue;
      const tag = m.tag ? ` [${m.tag.kind} ${m.tag.good} ${m.tag.number}]` : "";
      out.push({ from: m.point, proof: m.tag ? "proved" : "inferred",
        note: `${m.from}'s ${m.policy ? `policy ${m.policy}` : "manual"} message ${m.id}${tag}, shown to ${b} on day ${d - 1}` });
    }
  } else if (sig.kind === "stock" || sig.kind === "coin") {
    const item = sig.kind === "coin" ? "coin" : String(sig.good);
    // only flows that push the number toward the threshold: in for ">" and ">=", out for "<" and "<="
    const up = sig.op !== "<" && sig.op !== "<=", down = sig.op !== ">" && sig.op !== ">=";
    if (up) for (const f of firedYesterday)
      if (f.outcome === "applied" && f.to === b && f.item === item)
        out.push({ from: { day: d - 1, seat: f.seat, what: `fire:${f.policy}` }, proof: "inferred",
          note: `${f.seat}/${f.policy} gave ${b} ${f.qty} ${item} the day before` });
    if (up) for (const e of yesterday)
      if (e.type === "resource_flow" && e.phase === "actions" && e.seat === b && e.data.item === item && e.data.qty > 0
        && (e.data.cause === "give" || e.data.cause === "take") && e.data.counterpart)
        out.push({ from: { day: d - 1, seat: e.data.counterpart, what: `act:${e.data.cause}` }, proof: "inferred",
          note: `${e.data.counterpart} moved ${e.data.qty} ${item} to ${b} by hand the day before` });
    if (down) for (const e of yesterday)          // or the seat's own act: it gave, sold or spent that item
      if (e.type === "resource_flow" && e.phase === "actions" && e.seat === b && e.data.item === item && e.data.qty < 0
        && ["give", "sale", "cost", "escrow_in"].includes(e.data.cause))
        out.push({ from: { day: d - 1, seat: b, what: `act:${e.data.cause}` }, proof: "inferred",
          note: `${b} ${e.data.cause === "give" ? `gave ${-e.data.qty} ${item} to ${e.data.counterpart}`
            : e.data.cause === "sale" ? `sold ${-e.data.qty} ${item}` : `spent ${-e.data.qty} ${item}`} by hand the day before` });
  } else if (sig.kind === "all" || sig.kind === "any") {
    for (const part of (sig.of as string[]) ?? [])
      if (today.some((e) => e.type === "signal_evaluated" && e.seat === b && e.data.signal === part && e.data.rose))
        out.push({ from: { day: d, seat: b, what: `rise:${part}` }, proof: "proved", note: `${part} rose` });
  }
  return out;
}

/** Every link that leads into or out of `start`, walked up to `hops` steps in one direction. */
export function trace(links: Link[], start: Point[], dir: "up" | "down", hops = 6): Link[] {
  const index = new Map<string, Link[]>();
  for (const l of links) {
    const k = pointKey(dir === "up" ? l.to : l.from);
    const list = index.get(k);
    if (list) list.push(l); else index.set(k, [l]);
  }
  const seen = new Set<string>(), out: Link[] = [];
  let frontier = start.map(pointKey);
  for (let h = 0; h < hops && frontier.length; h++) {
    const next: string[] = [];
    for (const k of frontier) {
      for (const l of index.get(k) ?? []) {
        const id = `${pointKey(l.from)}>${pointKey(l.to)}`;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push(l);
        next.push(pointKey(dir === "up" ? l.from : l.to));
      }
    }
    frontier = next;
  }
  return out;
}

/** The points of one seat on one day: its wake, its firings, its rises and gifts it received. */
export function pointsOf(summary: Summary, seat: string, day: number): Point[] {
  const out = new Set<string>();
  const pts: Point[] = [];
  for (const l of summary.links)
    for (const p of [l.from, l.to])
      if (p.seat === seat && p.day === day && !out.has(pointKey(p))) {
        out.add(pointKey(p));
        pts.push(p);
      }
  return pts;
}
