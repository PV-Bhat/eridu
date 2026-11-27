// The run-wide coordination summary (pure), computed once per run from exported snapshots and events.
// - Firings are version-true: each `policy_fired` owns the gifts and messages the engine emitted for it (E10: its
//   children by `cause_eid`; before: the ones just before it), so a later edit of the policy never moves its history.
// - Wake causes are split: scheduled, signal, a policy's message, or a manual message (the sender's message of the
//   day before, the lowest id first, as the engine picks it).
// - Cascade links join causes to effects across days. A link the events prove is "proved"; one read from a stock
//   threshold that a gift could have crossed is "inferred".
// The browser computes no game rules: every value here is read or counted from the export.

import type { ComputeChangedData, ObserverEvent } from "../events.gen";
import type { LibraryEntry, MachinePolicy, MachineSignal, Snapshot } from "../types";

export type Cell =
  | "awake" | "asleep" | "woke-scheduled" | "woke-signal" | "woke-policy-message" | "woke-manual-message" | "woke-checkin"
  | "woke-policy" | "woke-error" | "failed" | "none";

/** One step's effect, read from its own child event: goods given, or a message sent to one seat. */
export type Effect = { kind: "gift"; to: string; item: string; qty: number; verb?: "give" | "fill"; request?: string; eid?: string }
  | { kind: "message"; to: string; message: string };

export interface Firing {
  day: number;
  seat: string;
  policy: string;
  version: number;
  do: string;
  outcome: "applied" | "partial" | "refused";
  reason: string;
  eid?: string;
  effects: Effect[];      // every step's own effect, in order (a policy can give and then tell)
  reads?: Record<string, unknown>[];   // E10: what the policy read, as the engine recorded it
  // the first gift (else the first message's recipient) and the first message, for simple readers
  to?: string;
  item?: string;
  qty?: number;
  message?: string;
  // E10: the policy's name, branch, steps done, the shared and policy-only actions left after it, and the goods it
  // delivered, sold or spent (its own child events)
  name?: string;
  branch?: string;
  stepsOk?: number;
  stepsTotal?: number;
  allowanceLeft?: number;
  outflows?: { cause: string; item: string; qty: number }[];
  /** E11 program steps: each `for` or `while` loop the firing ran, its passes and what ended it. */
  loops?: Loop[];
}

/** One loop of a policy firing (E11): its step path, `for` or `while`, its passes, and what ended it ("done",
 *  "condition", "break", "return", "actions", "budget"...) at which step. */
export interface Loop { path: string; kind: string; passes: number; ended: string; ended_step?: string }

/** A loop in plain words: "for do[0]: 4 passes, ended by break". */
export function loopWords(l: Loop): string {
  const where = l.ended_step && l.ended_step !== l.path ? ` at ${l.ended_step}` : "";
  return `${l.kind} ${l.path}: ${l.passes} ${l.passes === 1 ? "pass" : "passes"}, ended by ${l.ended}${where}`;
}

export interface Wake {
  cause: "scheduled" | "signal" | "policy-message" | "manual-message" | "checkin" | "policy-action" | "program-error";
  policy?: string;        // the policy whose wake action woke the agent (E10)
  by?: string;            // the sender of the waking message
  signal?: string;        // the rising signal, or (program-error) the signal that broke the day before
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
  autoGifts: number;      // gifts made by give and fill steps of policies
  policyMessages: number;
  refused: number;        // refused firings
  flags: number;          // flag changes
  policyWakes: number;    // wakes by the wake policy: a signal or a message
  asleep: number;
  awake: number;
}

/** A point in a cascade: a seat's firing, a signal rise, a wake, a flag change or a manual message on one day. */
export interface Point {
  day: number;
  seat: string;
  eid?: string;
  what: string;           // "fire:<policy>", "rise:<signal>", "signal:<signal>", "wake", "flag:<flag>", "talk:<message>",
                          // "gift:<to>"
}

export interface Link {
  from: Point;
  to: Point;
  proof: "proved" | "inferred";
  note: string;
  mode?: string;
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

/** Goods that moved from one seat to another: by the seat's own action, or by one of its policies. */
export interface Flow { from: string; to: string; item: string; qty: number; by: "hand" | "policy"; policy?: string }

/** One agent's compute on one day: the engine's ledger, plus credits refunded after a failed wake and lookup spending.
 *  `spent` is the wake's effort cost only; `closing` is the true close: the ledger's closing - lookup + refunded. */
export type ComputeDay = ComputeChangedData & { refunded: number; refundLost: number; lookup: number };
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
  programs: Programs;                            // E10: the agents' programs at work (see `programsOf`)
  /** Every amount of coin the run moved this way: each sale's coin, each contributor's payout, each order's whole
   *  payout. The City sizes the gold it carries against the run's own amounts. */
  coin: { sale: number[]; payout: number[]; order: number[] };
}

const seatNode = (s: string) => `seat:${s}`;
const pointKey = (p: Point) => p.eid ?? `${p.day}|${p.seat}|${p.what}`;
export { pointKey };

const firingPoint = (f: Firing): Point => ({ day: f.day, seat: f.seat, what: `fire:${f.policy}`, eid: f.eid });

function signalPoint(e: Extract<ObserverEvent, { type: "signal_evaluated" | "signal_written" | "signal_conflict" }>): Point {
  return { day: e.day, seat: e.seat!, what: `signal:${e.data.signal.split("/").at(-1)}`, eid: e.eid };
}

function linkReads(links: Link[], reads: Record<string, unknown>[], to: Point, sources: Map<string, Point>) {
  const seen = new Set<string>();
  for (const r of reads) {
    const ref = typeof r.ref === "string" ? r.ref : "", cut = ref.indexOf("/");
    if (r.kind !== "signal" || cut < 1 || r.missing) continue;
    const day = typeof r.value_day === "number" ? r.value_day : to.day;
    const mode = String(r.mode ?? "sig");
    const fallback = { day, seat: ref.slice(0, cut), what: `signal:${ref.slice(cut + 1)}` };
    const eid = typeof r.cause_eid === "string" ? r.cause_eid : "";
    const from = sources.get(eid) ?? (eid ? { ...fallback, eid } : fallback);
    const value = r.broken ? " (broken)" : "value" in r ? ` = ${String(r.value)}` : "";
    const key = JSON.stringify([pointKey(from), mode, value]);
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ from, to, proof: "proved", mode, note: `${to.seat} read ${ref} (${mode})${value}` });
  }
}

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
  const firing = (e: Extract<ObserverEvent, { type: "policy_fired" }>, children: ObserverEvent[]): Firing => {
    const f: Firing = { day, seat: e.seat!, policy: e.data.policy, version: e.data.version, do: e.data.do,
      outcome: e.data.outcome, reason: e.data.reason, effects: [], reads: e.data.reads, eid: e.eid,
      name: e.data.name, branch: e.data.branch, stepsOk: e.data.steps_ok, stepsTotal: e.data.steps_total,
      allowanceLeft: e.data.allowance_left };
    const loops = (e.data.loops ?? []).filter((l) => typeof l.path === "string" && typeof l.passes === "number") as unknown as Loop[];
    if (loops.length) f.loops = loops;
    // each child event is its own effect: a later message never changes an earlier gift's recipient
    for (const x of children) {
      if (x.seat !== e.seat) continue;
      if (x.type === "resource_flow" && x.data.cause === "give" && x.data.qty < 0 && x.data.counterpart) {
        const gift: Effect = { kind: "gift", to: x.data.counterpart, item: x.data.item, qty: -x.data.qty, eid: x.eid };
        if (x.data.verb === "give" || x.data.verb === "fill") gift.verb = x.data.verb;
        if (x.data.request) gift.request = x.data.request;
        f.effects.push(gift);
      }
      else if (x.type === "resource_flow" && x.data.qty < 0 && ["escrow_in", "sale", "cost"].includes(x.data.cause))
        (f.outflows ??= []).push({ cause: x.data.cause, item: x.data.item, qty: -x.data.qty });
      else if (x.type === "message_queued")
        for (const to of Array.isArray(x.data.to) ? x.data.to : [x.data.to])
          f.effects.push({ kind: "message", to, message: x.data.message });
    }
    for (const x of f.effects) {
      if (x.kind === "gift" && f.item === undefined) Object.assign(f, { to: x.to, item: x.item, qty: x.qty });
      if (x.kind === "message" && f.message === undefined) f.message = x.message;
    }
    if (f.to === undefined) f.to = f.effects.find((x) => x.kind === "message")?.to;
    return f;
  };
  if (hasEids) {
    const byParent = new Map<string, ObserverEvent[]>();
    for (const e of polEvents) {
      if (e.cause_eid && (e.type === "resource_flow" || e.type === "message_queued")) {
        const list = byParent.get(e.cause_eid) ?? [];
        list.push(e);
        byParent.set(e.cause_eid, list);
      }
    }
    for (const e of polEvents)
      if (e.type === "policy_fired") out.push(firing(e, (e.eid ? byParent.get(e.eid) : undefined) ?? []));
    return out;
  }
  let effects: ObserverEvent[] = [];
  for (const e of polEvents) {
    if (e.type === "resource_flow" || e.type === "message_queued") {
      effects.push(e);
      continue;
    }
    if (e.type !== "policy_fired") continue;
    out.push(firing(e, effects));
    effects = [];
  }
  return out;
}

/** The firing that sent message `mid`, if a policy sent it. */
function sentBy(fired: Firing[] | undefined, mid: string | undefined): Firing | undefined {
  return fired?.find((f) => f.effects.some((x) => x.kind === "message" && x.message === mid));
}

export function summarize(seats: string[], snaps: Snapshot[], events: ObserverEvent[][],
  prices: Record<string, number>, switches: Record<string, unknown> = {}): Summary {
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
    policyWakes: 0, asleep: 0, awake: 0 }];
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
  const signalSources = new Map<string, Point>();
  for (const day of events)
    for (const e of day)
      if (e.eid && (e.type === "signal_evaluated" || e.type === "signal_written" || e.type === "signal_conflict"))
        signalSources.set(e.eid, signalPoint(e));
      else if (e.eid && e.type === "policy_fired")
        signalSources.set(e.eid, { day: e.day, seat: e.seat!, what: `fire:${e.data.policy}`, eid: e.eid });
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
  const sentById = new Map<string, { from: string; day: number }>();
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
      policyWakes: 0, asleep: 0, awake: 0 };
    const msgs = new Map<string, { from: string; to: string[]; phase: string; day: number }>();
    sent.push(msgs);
    const fired = firingsOf(d, ev);
    firings.push(fired);
    // every gift a policy made, one per step; a partial policy keeps the gifts of the steps that succeeded
    const moved: Flow[] = fired.filter((f) => f.outcome !== "refused").flatMap((f) => f.effects.flatMap((x) =>
      x.kind === "gift" && x.qty ? [{ from: f.seat, to: x.to, item: x.item, qty: x.qty, by: "policy" as const, policy: f.policy }] : []));
    flows.push(moved);
    const failed = new Set<string>(), asleepTried = new Set<string>();
    let tried = false;
    const gate = new Map<string, { woke: boolean; cause: string }>();
    const effort = new Map<string, string>();
    const refunds = new Map<string, { credits: number; lost: number }>(), lookups = new Map<string, number>();
    for (const e of ev) {
      if (e.type === "day_tried") {
        tried = true;
        e.data.failed.forEach((x) => failed.add(x));
        (e.data.asleep ?? []).forEach((x) => asleepTried.add(x));
      } else if (e.type === "wake_gate") {
        // exports from before the wake policy rename name its wakes rule:signal:... and rule:message:...
        gate.set(e.seat!, { ...e.data, cause: e.data.cause.replace(/^rule:/, "wake_policy:") });
      } else if (e.type === "compute_changed") {
        effort.set(e.seat!, e.data.effort);
        if (ledger[e.seat!]) ledger[e.seat!]![d] = { ...e.data, refunded: 0, refundLost: 0, lookup: 0 };
      } else if (e.type === "compute_refund") {
        refunds.set(e.seat!, e.data);
      } else if (e.type === "compute_lookup") {
        lookups.set(e.seat!, (lookups.get(e.seat!) ?? 0) + e.data.credits);
      } else if (e.type === "attempt_recorded" && e.seat && calls[e.seat]) {
        const u = e.data.usage;
        calls[e.seat]![d]!.push({ requested: e.data.requested, reported: e.data.reported, pin: e.data.pin_status,
          effort: e.data.effort, seconds: e.data.seconds, input: num(u, "input_tokens"), output: num(u, "output_tokens"),
          reasoning: num(u, "reasoning_tokens", "reasoning_output_tokens", "thinking_tokens"), accepted: e.data.accepted,
          transport: e.data.transport });
      } else if (e.type === "message_queued") {
        msgs.set(e.data.message, { from: e.seat!, to: recipientsOf(e.data.to), phase: e.phase, day: d });
        sentById.set(e.data.message, { from: e.seat!, day: d });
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
    // the day's closing balance, in any event order: the ledger's closing, less lookups, plus a failed wake's refund
    for (const s of seats) {
      const l = ledger[s]?.[d];
      const refund = refunds.get(s);
      computeLost[s]![d] = (l?.lost ?? 0) + (refund?.lost ?? 0);
      if (!l) continue;
      l.refunded = refund?.credits ?? 0;
      l.refundLost = refund?.lost ?? 0;
      l.lost = computeLost[s]![d]!;
      l.lookup = lookups.get(s) ?? 0;
      l.closing += l.refunded - l.lookup;
    }
    for (const e of ev) {
      if (e.type === "signal_written" || e.type === "signal_evaluated" || e.type === "signal_conflict") {
        const causes = e.type === "signal_evaluated" ? [] : e.data.writers ?? [];
        for (const id of new Set([...causes, e.cause_eid])) {
          const cause = id && signalSources.get(id);
          if (cause) links.push({ from: cause, to: signalPoint(e), proof: "proved", note: "Recorded signal cause" });
        }
      }
      if (e.type === "signal_evaluated") linkReads(links, e.data.reads ?? [], signalPoint(e), signalSources);
      if (e.type === "policy_evaluated")
        linkReads(links, e.data.reads, { day: d, seat: e.seat!, what: `evaluate:${e.data.policy}`, eid: e.eid }, signalSources);
    }
    for (const f of fired) {
      const from = hasPolicy(d, f.seat, f.policy) ? `pol:${f.seat}:${f.policy}` : seatNode(f.seat);
      const fire = firingPoint(f);
      linkReads(links, f.reads ?? [], fire, signalSources);
      if (f.outcome === "refused") {
        t.refused++;
        continue;
      }
      // one link per step's effect, so a gift and a message of the same policy keep their own recipients
      for (const x of f.effects) {
        if (x.kind === "message") {
          if (x.to !== "all") messages.push({ id: x.message, kind: "policy-message", from, to: seatNode(x.to), day: d,
            shown: shownDay.get(`${x.message}|${x.to}`) ?? null });
          continue;
        }
        t.autoGifts++;
        const isFill = x.verb === "fill" || (!x.verb && f.do === "fill" && f.effects[0] === x);
        add(isFill ? "fill" : "auto-gift", from, seatNode(x.to), "reference value", d,
          x.qty * (prices[x.item] ?? 1));
        links.push({ from: fire, to: { day: d, seat: x.to, what: `gift:${f.seat}`, eid: x.eid },
          proof: "proved", note: `${f.seat}/${f.policy} gave ${x.qty} ${x.item} to ${x.to}` });
        const req = x.request && sentById.get(x.request);
        if (req) {
          const sender = sentBy(firings[req.day], x.request);
          links.push({ from: sender ? firingPoint(sender) : { day: req.day, seat: req.from, what: `talk:${x.request}` },
            to: fire, proof: "proved", note: `${req.from}'s request ${x.request} was filled by ${f.policy}` });
        }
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
        } else if (g.cause.startsWith("policy:")) {                // E10: a policy's wake action, the day before
          cell = "woke-policy";
          wake = { cause: "policy-action", policy: g.cause.slice("policy:".length) };
        } else if (g.cause.startsWith("program_error:")) {         // E10: one of its signals broke the day before
          cell = "woke-error";
          wake = { cause: "program-error", signal: g.cause.slice("program_error:".length) };
        } else if (g.cause.startsWith("wake_policy:signal:")) {
          cell = "woke-signal";
          wake = { cause: "signal", signal: g.cause.slice("wake_policy:signal:".length) };
          add("wake-signal", `sig:${s}:${wake.signal}`, seatNode(s), "wakes", d, 1);
          links.push({ from: { day: d, seat: s, what: `rise:${wake.signal}` }, to: { day: d, seat: s, what: "wake" },
            proof: "proved", note: `${s}'s signal ${wake.signal} rose and woke it` });
        } else if (g.cause.startsWith("wake_policy:message:")) {
          const by = g.cause.slice("wake_policy:message:".length);
          // the waking message: sent by `by` to this seat the day before (an earlier one would have woken it
          // earlier); the engine takes the lowest id, so manual messages (actions phase) come before policy ones
          const manualOnly = snaps[d - 1]?.seats[s]?.auto?.wake_policy?.source !== "any";
          const cands = [...(sent[d - 1] ?? new Map()).entries()]
            .filter(([, m]) => m.from === by && m.to.includes(s) && (!manualOnly || m.phase !== "policies"))
            .sort((a, b) => messageNumber(a[0]) - messageNumber(b[0]));
          const [mid, m] = cands[0] ?? [undefined, undefined];
          const byPolicy = m?.phase === "policies";
          const firing = byPolicy ? sentBy(firings[d - 1], mid) : undefined;
          wake = { cause: byPolicy ? "policy-message" : "manual-message", by, message: mid, firing };
          cell = byPolicy ? "woke-policy-message" : "woke-manual-message";
          add(byPolicy ? "wake-policy" : "wake-manual",
            firing && hasPolicy(d - 1, by, firing.policy) ? `pol:${by}:${firing.policy}` : seatNode(by), seatNode(s),
            "wakes", d, 1);
          links.push({
            from: firing ? firingPoint(firing)
              : { day: d - 1, seat: by, what: `talk:${mid ?? "?"}` },
            to: { day: d, seat: s, what: "wake" }, proof: mid ? "proved" : "inferred",
            note: firing ? `${by}/${firing.policy}'s message woke ${s}` : `${by}'s message woke ${s}`,
          });
        }
      }
      if (failed.has(s)) cell = "failed";                       // the wake (and its cause) stays recorded
      if (cell === "asleep") t.asleep++;
      else if (cell !== "none") t.awake++;
      if (wake && wake.cause !== "scheduled" && wake.cause !== "checkin" && wake.cause !== "program-error") t.policyWakes++;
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
      const to = firingPoint(f);
      if (rose) links.push({ from: { day: d, seat: f.seat, what: `rise:${pol.when}` }, to, proof: "proved",
        note: `${pol.when} rose, so ${f.policy} ${what}` });
      else if (since !== undefined && val?.type === "signal_evaluated" && val.data.value)
        links.push({ from: { day: since, seat: f.seat, what: `rise:${pol.when}` }, to, proof: "proved",
          note: `${pol.when} has been true since it rose on day ${since} (level trigger), so ${f.policy} ${what}` });
      if (!f.eid && f.do === "fill" && f.to && f.outcome === "applied") {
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
  const coin: Summary["coin"] = { sale: [], payout: [], order: [] };
  events.forEach((ev) => {
    const orders = new Map<string, number>();
    for (const e of ev) {
      if (e.type !== "resource_flow" || e.data.item !== "coin" || e.data.qty <= 0) continue;
      if (e.data.cause === "sale") coin.sale.push(e.data.qty);
      if (e.data.cause === "payout") {
        coin.payout.push(e.data.qty);
        orders.set(e.data.order ?? "", (orders.get(e.data.order ?? "") ?? 0) + e.data.qty);
      }
    }
    coin.order.push(...orders.values());
  });
  return { seats, flows, ledger, calls, days, seatDays, totals, firings, links, activity: [...act.values()], messages,
    broadcasts, computeLost, programs: programsOf(seats, snaps, events, firings, switches), coin };

  /** Direct messages shown to `seat` on `day` (proved by the snapshots), with their tag and the point that sent them. */
  function shownOn(day: number, seat: string): Shown[] {
    const out: Shown[] = [];
    for (const [key, at] of shownDay) {
      const [mid, to] = key.split("|") as [string, string];
      if (at !== day || to !== seat) continue;
      const m = snaps[day]!.messages[mid]!;
      const f = sentBy(firings[m.day], mid);
      out.push({ id: mid, from: m.from, tag: m.tag,
        point: f ? firingPoint(f) : { day: m.day, seat: m.from, what: `talk:${mid}` }, policy: f?.policy });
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
      for (const x of f.outcome === "refused" ? [] : f.effects)
        if (x.kind === "gift" && x.to === b && x.item === item)
          out.push({ from: { day: d - 1, seat: f.seat, what: `fire:${f.policy}` }, proof: "inferred",
            note: `${f.seat}/${f.policy} gave ${b} ${x.qty} ${item} the day before` });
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
  const seen = new Set<Link>(), out: Link[] = [];
  let frontier = start.map(pointKey);
  for (let h = 0; h < hops && frontier.length; h++) {
    const next: string[] = [];
    for (const k of frontier) {
      for (const l of index.get(k) ?? []) {
        if (seen.has(l)) continue;
        seen.add(l);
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

// ---------------------------------------------------------------- E10: programs at work
// (docs/proposals/viewer-programs.md). Everything below is read from the snapshots' programs (`auto.machine`) and the
// day's events; the browser evaluates no expression. It only lists the literal signal references a program contains.

/** One agent's program on a day, in the engine's policy order. */
export interface ProgramView {
  signals: MachineSignal[];
  policies: (MachinePolicy & { paused: boolean })[];
  reserves: Record<string, number>;
}

const idNumber = (id: string) => Number(id.replace(/^\D+/, "")) || 0;
const tail = (ref: string) => ref.slice(ref.lastIndexOf("/") + 1);

/** The program of `seat` in a snapshot, or null when the agent has none (machines off, or an older export). */
export function programOf(snap: Snapshot | undefined, seat: string): ProgramView | null {
  const m = snap?.seats[seat]?.auto?.machine;
  if (!m || !m.signals || !m.policies) return null;
  const paused = new Set(m.paused ?? []);
  const order = (m.policy_order ?? []).filter((id) => m.policies[id]);
  for (const id of Object.keys(m.policies)) if (!order.includes(id)) order.push(id);
  return {
    signals: Object.values(m.signals).sort((a, b) => idNumber(a.id) - idNumber(b.id)),
    policies: order.map((id) => ({ ...m.policies[id]!, paused: paused.has(id) })),
    reserves: m.reserves ?? {},
  };
}

/** How many signals and policies an agent has: its program's, else its older automation's. */
export function programSize(snap: Snapshot | undefined, seat: string): { signals: number; policies: number } {
  const auto = snap?.seats[seat]?.auto;
  const m = auto?.machine;
  if (m?.policies) return { signals: Object.keys(m.signals ?? {}).length, policies: Object.keys(m.policies).length };
  return { signals: auto?.signals?.length ?? 0, policies: auto?.policies?.length ?? 0 };
}

/** A truthy settled value: true, or a number other than 0. */
export const isOn = (v: unknown) => v === true || (typeof v === "number" && v !== 0);

/** One literal signal reference in a program: `reader`'s policy or computed signal `id` reads `owner`'s signal `sid`. */
export interface SignalRead {
  owner: string;
  sid: string;
  name: string;
  kind: string;
  reader: string;
  by: "policy" | "signal";
  id: string;
  label: string;          // the reading policy's or signal's name
  negated: boolean;       // read under "not": a latch of another agent read this way is a claim
}

const SIGNAL_OPS = new Set(["sig", "prev", "rose", "sig_exists"]);

/** Literal signal references in an expression or a list of steps. A null owner is every agent (this_seat). */
function refsIn(expr: unknown, own: string, out: { owner: string | null; name: string; negated: boolean }[],
  negated = false) {
  if (!Array.isArray(expr) || !expr.length) return;
  const [op, ...args] = expr as unknown[];
  if (typeof op !== "string") {                                  // a list of steps, or of expressions
    for (const x of expr) refsIn(x, own, out, negated);
    return;
  }
  const last = args.at(-1);
  if (SIGNAL_OPS.has(op) && typeof last === "string") {
    if (args.length === 1) {
      const cut = last.indexOf("/");
      out.push(cut > 0 ? { owner: last.slice(0, cut), name: last.slice(cut + 1), negated } : { owner: own, name: last, negated });
    } else if (typeof args[0] === "string") out.push({ owner: args[0], name: last, negated });
    else if (Array.isArray(args[0]) && args[0][0] === "this_seat") out.push({ owner: null, name: last, negated });
  }
  for (const a of args) refsIn(a, own, out, op === "not" ? !negated : negated);
}

function seatNamed(raw: string, seats: string[]): string | null {
  const k = raw.replace(/^@/, "").trim().toLowerCase();
  return seats.find((s) => s.toLowerCase() === k) ?? null;
}

/** A signal of a program, by its engine ID or its name. */
export function signalNamed(p: ProgramView | null, ref: string): MachineSignal | null {
  return p?.signals.find((s) => s.id === ref) ?? p?.signals.find((s) => s.name === ref) ?? null;
}

/** Every literal signal reference in the day's programs (own and other agents'), one per reader, reference and owner. */
export function readsOf(snap: Snapshot | undefined, seats: string[]): SignalRead[] {
  const progs = new Map(seats.map((s) => [s, programOf(snap, s)] as const));
  const out = new Map<string, SignalRead>();
  const add = (reader: string, by: "policy" | "signal", id: string, label: string, expr: unknown) => {
    const refs: { owner: string | null; name: string; negated: boolean }[] = [];
    refsIn(expr, reader, refs);
    for (const r of refs) {
      const owners = r.owner === null ? seats : [seatNamed(r.owner, seats)].filter((x): x is string => !!x);
      for (const owner of owners) {
        const sig = signalNamed(progs.get(owner) ?? null, r.name);
        if (!sig) continue;
        const key = `${reader}|${by}|${id}|${owner}|${sig.id}`;
        const was = out.get(key);
        if (was) was.negated ||= r.negated;
        else out.set(key, { owner, sid: sig.id, name: sig.name, kind: sig.kind, reader, by, id, label, negated: r.negated });
      }
    }
  };
  for (const [seat, p] of progs) {
    if (!p) continue;
    for (const sig of p.signals) if (sig.kind === "computed") add(seat, "signal", sig.id, sig.name, sig.expr);
    for (const pol of p.policies) add(seat, "policy", pol.id, pol.name, [pol.when, pol.do, pol.else]);
  }
  return [...out.values()];
}

/** A step of a same-day chain: a signal settling, a signal set by hand, or a policy firing. */
export interface ChainStep {
  seat: string;
  kind: "signal" | "hand" | "firing";
  ref: string;            // "Agent-1/s2" or "Agent-3/p31"
  name: string;
  eid: string;
  value?: unknown;
  rose?: boolean;
  op?: string;            // a written signal: set, add, pulse or clear
  firing?: Firing;
}
export interface Chain { day: number; steps: ChainStep[] }
/** A signal link that lit on a day: a firing of `reader` (or a signal it fed) read these signals of `owner`. */
export interface LitLink { owner: string; reader: string; names: string[] }

/** An agent's actions on a day: by hand, and the policies' use of what the hand left and of their own allowance. */
export interface ActionUse {
  shared: number;         // the shared allowance (manual actions and policies)
  only: number;           // policy-only actions
  halls: number;          // guild hall actions (policy-only, from yesterday's staffed halls)
  manual: number;         // actions by hand, charged
  sharedByPolicy: number;
  onlyUsed: number;
  hallUsed: number;
  refusedManual: number;
  refusedPolicy: number;  // firings refused, or stopped part way
}

export interface ProgramEdit {
  day: number;
  seat: string;
  kind: "saved" | "accepted" | "refused" | "write" | "conflict" | "broken";
  text: string;
  eid?: string;
}

export interface Lookup { day: number; seat: string; targets: string[]; credits: number; steps: number }
export interface Claim { seat: string; sid: string; name: string; readers: string[] }

export interface Programs {
  machines: boolean;                             // some agent has a program
  reads: SignalRead[][];                         // index = day: every literal reference in that day's programs
  lit: LitLink[][];                              // index = day
  chains: Chain[][];                             // index = day: the three longest, longest first
  actions: Record<string, ActionUse[]>;          // index = day
  edits: ProgramEdit[][];                        // index = day
  lookups: Lookup[];
  claims: Claim[][];                             // index = day
  settle: Record<string, number>[];              // index = day: "Agent-1/s2" or "Agent-1/p3" -> the engine's settle order
  sizes: Record<string, { signals: number; policies: number }[]>;   // index = day
  readers: Record<string, string[]>[];           // index = day: owner -> the other agents whose programs read its signals
  library: LibraryNote[][];                      // index = day: the library's events (E11)
}

/** One library event (E11): an entry published, taken out or changed by its author, or imported, broken or let go by an
 *  importer (`seat`). */
export interface LibraryNote {
  day: number;
  type: "published" | "unpublished" | "imported" | "updated" | "broken" | "detached";
  seat: string;
  entry: string;
  kind: string;
  name?: string;
  author?: string;
  localId?: string;
  version?: number;
  importers?: string[];
  reason?: string;
}

/** Each library entry of a day with the agents that import it (their local ID, and whether the import is broken). */
export function libraryOf(snap: Snapshot | undefined, seats: readonly string[]): (LibraryEntry & {
  importers: { seat: string; localId: string; broken: boolean }[] })[] {
  const out = Object.values(snap?.library ?? {}).map((e) => ({ ...e, importers: [] as { seat: string; localId: string; broken: boolean }[] }));
  for (const seat of seats) {
    const m = snap?.seats[seat]?.auto?.machine;
    for (const item of [...Object.values(m?.signals ?? {}), ...Object.values(m?.policies ?? {})]) {
      const e = item.import ? out.find((x) => x.entry === item.import) : undefined;
      if (e) e.importers.push({ seat, localId: item.id, broken: !!item.import_broken });
    }
  }
  return out.sort((a, b) => a.published_day - b.published_day || (a.entry < b.entry ? -1 : 1));
}

/** A library event in plain words. */
export function libraryWords(n: LibraryNote, name: (seat: string) => string): string {
  const what = `${n.kind} ${n.name ?? n.entry}`;
  switch (n.type) {
    case "published": return `${name(n.seat)} published ${what} (${n.entry}, v${n.version})`;
    case "unpublished": return `${name(n.seat)} took ${n.entry} out of the library (${n.reason})`;
    case "imported": return `${name(n.seat)} imported ${name(n.author ?? "?")}'s ${what} as ${n.localId} (v${n.version})`;
    case "updated": return `${name(n.seat)} updated ${what} to v${n.version}${n.importers?.length
      ? `: ${n.importers.map(name).join(", ")} run${n.importers.length === 1 ? "s" : ""} it from the next day` : ""}`;
    case "broken": return `${name(n.seat)}'s ${n.localId} (${n.entry}) is broken: ${n.reason}`;
    case "detached": return `${name(n.seat)}'s ${n.localId} no longer imports ${n.entry} (${n.reason})`;
  }
}

const LIBRARY_TYPES = new Set(["library_published", "library_unpublished", "library_imported", "library_updated", "library_broken",
  "library_detached"]);

function libraryNotes(day: number, events: readonly ObserverEvent[]): LibraryNote[] {
  const out: LibraryNote[] = [];
  for (const e of events) {
    if (!LIBRARY_TYPES.has(e.type) || !e.seat) continue;
    const d = e.data as Record<string, unknown>;
    const str = (k: string) => (typeof d[k] === "string" ? d[k] as string : undefined);
    out.push({ day, type: e.type.slice("library_".length) as LibraryNote["type"], seat: e.seat, entry: str("entry") ?? "?",
      kind: str("kind") ?? "item", name: str("name"), author: str("author"), localId: str("local_id"),
      version: typeof d.version === "number" ? d.version : undefined,
      importers: Array.isArray(d.importers) ? d.importers.filter((x): x is string => typeof x === "string") : undefined, reason: str("reason") });
  }
  return out;
}

const SETTINGS: Record<string, string> = {
  machine_signals: "signals", machine_policies: "policies", machine_rules: "policies", machine_reserves: "reserves",
  machine_pause: "paused policies", machine: "program", wake_policy: "wake policy", wake_rule: "wake policy",
};

export function programsOf(seats: string[], snaps: Snapshot[], events: ObserverEvent[][], firings: Firing[][],
  switches: Record<string, unknown>): Programs {
  const days = snaps.length - 1;
  const shared = typeof switches.shared_actions === "number" ? switches.shared_actions : 4;
  const only = typeof switches.policy_actions === "number" ? switches.policy_actions : 0;
  const out: Programs = { machines: snaps.some((s) => seats.some((x) => !!s?.seats[x]?.auto?.machine)), reads: [],
    lit: [], chains: [], actions: {}, edits: [], lookups: [], claims: [], settle: [], sizes: {}, readers: [], library: [] };
  for (const s of seats) { out.actions[s] = []; out.sizes[s] = []; }
  for (let d = 0; d <= days; d++) {
    const snap = snaps[d], ev = d ? events[d] ?? [] : [];
    const reads = readsOf(snap, seats);
    out.reads.push(reads);
    for (const s of seats) out.sizes[s]!.push(programSize(snap, s));
    // claims: a latch that is on, read under "not" by another agent's policy
    const claims = new Map<string, Claim>();
    for (const r of reads) {
      if (!r.negated || r.by !== "policy" || r.owner === r.reader || r.kind !== "latch") continue;
      if (!isOn(signalNamed(programOf(snap, r.owner), r.sid)?.value)) continue;
      const k = `${r.owner}/${r.sid}`;
      const c = claims.get(k) ?? { seat: r.owner, sid: r.sid, name: r.name, readers: [] };
      if (!c.readers.includes(r.reader)) c.readers.push(r.reader);
      claims.set(k, c);
    }
    out.claims.push([...claims.values()]);
    const day = settleDay(d, ev, firings[d] ?? [], reads);
    out.lit.push(day.lit);
    out.chains.push(day.chains);
    out.settle.push(day.order);
    out.edits.push(editsOf(d, ev));
    out.library.push(libraryNotes(d, ev));
    // who actually read whose signals today: every recorded signal read of a policy or a computed signal
    const readers: Record<string, string[]> = {};
    for (const e of ev) {
      if ((e.type !== "policy_fired" && e.type !== "policy_evaluated" && e.type !== "signal_evaluated") || !e.seat) continue;
      for (const r of e.data.reads ?? []) {
        const ref = typeof r.ref === "string" ? r.ref : "", cut = ref.indexOf("/");
        if (r.kind !== "signal" || cut < 1) continue;
        const owner = ref.slice(0, cut);
        if (owner === e.seat || !seats.includes(owner)) continue;
        const list: string[] = readers[owner] ??= [];
        if (!list.includes(e.seat)) list.push(e.seat);
      }
    }
    out.readers.push(readers);
    for (const e of ev) if (e.type === "compute_lookup" && e.seat)
      out.lookups.push({ day: d, seat: e.seat, credits: e.data.credits, steps: e.data.steps,
        targets: [...new Set((e.data.targets as unknown[]).flat(2).map((t) => (typeof t === "string" ? t
          : String((t as { seat?: unknown } | null)?.seat ?? JSON.stringify(t)))))] });
    // actions: by hand (charged) from the actions phase; the policies' use from the allowance left after their firings
    for (const s of seats) {
      const halls = switches.guild_halls && d ? Object.values(snaps[d - 1]?.buildings ?? {})
        .filter((b) => b.owner === s && b.type === "guild hall" && b.level >= 1).reduce((x, b) => x + b.staffed, 0) : 0;
      let manual = 0, refusedManual = 0;
      for (const e of ev) {
        if (e.seat !== s || e.phase !== "actions") continue;
        if (e.type === "action_applied") manual++;
        else if (e.type === "action_refused") {
          refusedManual++;
          if (e.data.charged) manual++;
        }
      }
      const own = (firings[d] ?? []).filter((f) => f.seat === s);
      const left = own.map((f) => f.allowanceLeft).filter((x): x is number => typeof x === "number");
      const room = Math.max(0, shared - manual);
      const used = left.length ? Math.max(0, room + only + halls - Math.min(...left)) : 0;
      const sharedByPolicy = Math.min(used, room), onlyUsed = Math.min(used - sharedByPolicy, only);
      out.actions[s]!.push({ shared, only, halls, manual, sharedByPolicy, onlyUsed,
        hallUsed: used - sharedByPolicy - onlyUsed, refusedManual,
        refusedPolicy: own.filter((f) => f.outcome !== "applied").length });
    }
  }
  return out;
}

/** Program edits on a day: saves (accepted or refused, with the reason), signals set by hand, conflicts, broken reads. */
function editsOf(day: number, ev: ObserverEvent[]): ProgramEdit[] {
  const out: ProgramEdit[] = [];
  const broken = new Set<string>();
  const brokenRead = (seat: string, by: string, r: Record<string, unknown>, eid?: string) => {
    if (r.kind !== "signal" || !(r.broken || r.missing)) return;
    const k = `${seat}|${by}|${String(r.ref)}`;
    if (broken.has(k)) return;
    broken.add(k);
    out.push({ day, seat, kind: "broken", eid, text: `${by} read ${String(r.ref)}, which is ${r.missing ? "missing" : "broken"}${
      r.error ? ` (${String(r.error)})` : ""}` });
  };
  for (const e of ev) {
    if (!e.seat) continue;
    if (e.type === "machine_work" && e.data.stage === "save")
      out.push({ day, seat: e.seat, kind: "saved", eid: e.eid,
        text: `saved program changes (${e.data.eval_nodes} nodes checked); they apply tomorrow` });
    else if (e.type === "settings_changed" && (e.data.which in SETTINGS || e.data.which.startsWith("machine"))) {
      const what = SETTINGS[e.data.which] ?? e.data.which;
      out.push({ day, seat: e.seat, kind: e.data.accepted ? "accepted" : "refused", eid: e.eid,
        text: e.data.accepted ? `${what} saved (version ${e.data.version})${e.data.reason ? `: ${e.data.reason}` : ""}`
          : `${what} refused: ${e.data.reason}` });
    } else if (e.type === "signal_written" && e.data.writer_kind === "manual") {
      const verb = e.data.op === "clear" ? "cleared" : e.data.op === "pulse" ? "pulsed" : e.data.op === "add" ? "added to" : "set";
      out.push({ day, seat: e.seat, kind: "write", eid: e.eid,
        text: `${verb} ${e.data.name} by hand (${String(e.data.old_value)} to ${String(e.data.new_value)})` });
    } else if (e.type === "signal_conflict")
      out.push({ day, seat: e.seat, kind: "conflict", eid: e.eid,
        text: `conflicting writes to ${e.data.signal} by ${e.data.writers.length} writers: all refused` });
    else if (e.type === "signal_evaluated" && e.data.broken) {
      const k = `${e.seat}|signal|${e.data.signal}`;
      if (!broken.has(k)) {
        broken.add(k);
        out.push({ day, seat: e.seat, kind: "broken", eid: e.eid,
          text: `signal ${e.data.name ?? e.data.signal} is broken${e.data.error ? `: ${e.data.error}` : ""}` });
      }
      for (const r of e.data.reads ?? []) brokenRead(e.seat, `signal ${e.data.name ?? e.data.signal}`, r, e.eid);
    } else if (e.type === "policy_fired" || e.type === "policy_evaluated")
      for (const r of e.data.reads ?? []) brokenRead(e.seat, `policy ${e.data.name ?? e.data.policy}`, r, e.eid);
  }
  return out;
}

interface CNode extends ChainStep { idx: number }

/** The day's settling as a cause graph: a same-day read joins the signal (as it settled or was written) to the policy
 *  or computed signal that read it, and a firing joins to the signals it wrote. A read counts when it let the reader
 *  through: an "on" value, or an "off" one read under "not". From the graph: the signal links that lit (a read on a
 *  path to a firing), the three longest chains that cross agents, and the order the engine settled each node. */
function settleDay(d: number, ev: ObserverEvent[], fired: Firing[], reads: SignalRead[]) {
  const negated = new Set(reads.filter((r) => r.negated).map((r) => `${r.reader}/${r.id}|${r.owner}/${r.sid}`));
  const order: Record<string, number> = {};
  let rank = 0;
  const nodes = new Map<string, CNode>();
  const byEid = new Map(fired.map((f) => [f.eid, f]));
  ev.forEach((e, idx) => {
    if (e.phase === "policies" && (e.type === "signal_evaluated" || e.type === "signal_written"))
      order[e.data.signal] ??= ++rank;
    else if (e.type === "policy_evaluated" || e.type === "policy_fired") order[e.data.policy] ??= ++rank;
    if (!e.eid || !e.seat) return;
    const base = { eid: e.eid, idx, seat: e.seat };
    if (e.type === "signal_evaluated")
      nodes.set(e.eid, { ...base, kind: "signal", ref: e.data.signal, name: e.data.name ?? tail(e.data.signal),
        value: e.data.number ?? e.data.value, rose: e.data.rose });
    else if (e.type === "signal_written")
      nodes.set(e.eid, { ...base, kind: e.data.writer_kind === "manual" ? "hand" : "signal", ref: e.data.signal,
        name: e.data.name, value: e.data.new_value, op: e.data.op, seat: e.data.writer_seat || e.seat });
    else if (e.type === "policy_fired" && e.data.outcome !== "refused")
      nodes.set(e.eid, { ...base, kind: "firing", ref: e.data.policy, name: e.data.name ?? tail(e.data.policy),
        firing: byEid.get(e.eid) });
  });
  const into = new Map<string, string[]>(), from = new Map<string, string[]>();
  const join = (a: string, b: string) => {
    const u = nodes.get(a), v = nodes.get(b);
    if (!u || !v || u.idx >= v.idx || into.get(b)?.includes(a)) return;
    (into.get(b) ?? into.set(b, []).get(b)!).push(a);
    (from.get(a) ?? from.set(a, []).get(a)!).push(b);
  };
  for (const e of ev) {
    if (!e.eid || !nodes.has(e.eid)) continue;
    if (e.type === "policy_fired" || e.type === "signal_evaluated") {
      const me = e.type === "policy_fired" ? e.data.policy : e.data.signal;
      for (const r of e.data.reads ?? []) {
        if (r.kind !== "signal" || r.value_day !== d || typeof r.cause_eid !== "string") continue;
        const not = negated.has(`${me}|${String(r.ref)}`);
        if (not ? !isOn(r.value) : isOn(r.value)) join(r.cause_eid, e.eid);
      }
    }
    const causes = e.type === "signal_written" ? [...(e.data.writers ?? []), e.cause_eid]
      : e.type === "signal_evaluated" ? [e.cause_eid] : [];
    for (const c of causes) if (c && nodes.get(c)?.kind === "firing") join(c, e.eid);
  }
  const list = [...nodes.values()].sort((a, b) => a.idx - b.idx);
  // the longest path into each node (a tie goes to a step that crosses agents)
  const best = new Map<string, { len: number; prev: string | null }>();
  for (const v of list) {
    let b = { len: 1, prev: null as string | null };
    for (const u of into.get(v.eid) ?? []) {
      const len = best.get(u)!.len + 1;
      if (len > b.len || (len === b.len && b.prev && nodes.get(u)!.seat !== v.seat)) b = { len, prev: u };
    }
    best.set(v.eid, b);
  }
  const reach = new Set<string>();
  for (const v of [...list].reverse())
    if (v.kind === "firing" || (from.get(v.eid) ?? []).some((w) => reach.has(w))) reach.add(v.eid);
  const lit = new Map<string, LitLink>();
  for (const [b, us] of into) {
    const v = nodes.get(b)!;
    if (!reach.has(b)) continue;
    for (const a of us) {
      const u = nodes.get(a)!;
      if (u.seat === v.seat) continue;
      const k = `${u.seat}>${v.seat}`;
      const l = lit.get(k) ?? { owner: u.seat, reader: v.seat, names: [] };
      if (!l.names.includes(u.name)) l.names.push(u.name);
      lit.set(k, l);
    }
  }
  const candidates: { steps: ChainStep[]; eids: Set<string>; seats: number }[] = [];
  for (const v of list) {
    if (v.kind !== "firing" && !(into.get(v.eid) ?? []).some((u) => nodes.get(u)!.kind === "firing")) continue;
    const path: CNode[] = [];
    for (let at: string | null = v.eid; at; at = best.get(at)!.prev) path.unshift(nodes.get(at)!);
    const steps: ChainStep[] = [];
    for (const n of path) {
      const { idx: _, ...step } = n;
      const last = steps.at(-1);
      if (last && last.ref === step.ref) Object.assign(last, step.kind === "hand" ? { kind: "hand", op: step.op } : {},
        { value: step.value });
      else steps.push(step);
    }
    if (!steps.some((s) => s.kind === "firing") || !steps.some((s, i) => i > 0 && s.seat !== steps[i - 1]!.seat)) continue;
    candidates.push({ steps, eids: new Set(path.map((n) => n.eid)), seats: new Set(steps.map((s) => s.seat)).size });
  }
  candidates.sort((a, b) => b.steps.length - a.steps.length || b.seats - a.seats);
  const chains: Chain[] = [];
  const taken: Set<string>[] = [], said = new Set<string>();
  for (const c of candidates) {
    if (chains.length >= 3) break;
    const key = c.steps.map((s) => s.ref).join(">");             // a signal's settling and its write are one step
    if (said.has(key) || taken.some((t) => [...c.eids].every((x) => t.has(x)))) continue;
    said.add(key);
    taken.push(c.eids);
    chains.push({ day: d, steps: c.steps });
  }
  return { lit: [...lit.values()], chains, order };
}
