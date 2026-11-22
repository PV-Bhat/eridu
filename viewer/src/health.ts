// Health and Audit, and the integrity strip (docs/viewer-design.md, sections B and C).
// Rule: a check that did not run is "unproved", never "ok". Each item says why.

import type { ObserverEvent } from "./events.gen";
import type { Run } from "./load";
import type { Ledger, Snapshot } from "./types";

export type Status = "ok" | "warn" | "fail" | "unproved";

export interface Item {
  key: string;
  label: string;
  status: Status;
  detail: string;
}

const RANK: Record<Status, number> = { ok: 0, warn: 1, unproved: 2, fail: 3 };

export function worst(items: Item[]): Status {
  return items.reduce<Status>((w, i) => (RANK[i.status] > RANK[w] ? i.status : w), "ok");
}

export function ledgerTotal(l: Ledger): number {
  return l.coin - l.debt + l.stock + l.escrow + l.buildings;
}

/** The view's own wealth figure for a day, recomputed from the snapshot it displays: the fourth reconciliation
 *  leg (engine = snapshot = aggregate = view). */
export function viewWealth(snap: Snapshot): number {
  return Object.values(snap.seats).reduce((sum, s) => sum + ledgerTotal(s.ledger), 0);
}

export interface Health {
  items: Item[];
  status: Status;
  streaks: Record<string, number>;
  failedByDay: Record<number, string[]>;
  maxPromptBytes: number;
  tokensExact: boolean;
}

export async function health(run: Run): Promise<Health> {
  const m = run.manifest;
  const items: Item[] = [];
  const events: ObserverEvent[] = [];
  for (let day = 1; day <= m.committed_days; day++) events.push(...(await run.dayEvents(day)));
  for (const a of m.aborted_tries) events.push(...(await run.abortedEvents(a.day, a.try_no)));

  items.push({
    key: "contract", label: "Event contract",
    status: run.breaks.length ? "fail" : "ok",
    detail: run.breaks.length ? `${run.breaks.length} events break the contract (first: ${run.breaks[0]!.problems[0]})`
      : `every event matches contract ${m.contract}`,
  });

  items.push({
    key: "run", label: "Run status",
    status: m.status === "complete" ? "ok" : m.status === "stopped" ? "fail" : "warn",
    detail: m.status === "stopped" ? `stopped after day ${m.committed_days}: ${m.stop_reason}`
      : `${m.status}, ${m.committed_days} of ${m.days} days committed`,
  });

  for (const name of ["messages", "broadcasts", "posts", "notes"] as const) {
    const c = run.delivery[name];
    const ran = c.absence_checks_run, expected = c.absence_checks_expected;
    const status: Status = c.leaks ? "fail" : ran < expected ? "unproved" : "ok";
    items.push({
      key: `channel:${name}`, label: `Channel: ${name}`, status,
      detail: c.leaks ? `${c.leaks} leaks` : ran < expected
        ? `only ${ran} of ${expected} absence checks ran: absence is not proved`
        : `${expected} absence checks ran, no leaks; delivery states ${JSON.stringify(c.states)}`,
    });
  }

  const pins = Object.entries(m.models);
  const mismatched = pins.filter(([, p]) => p.pin_status === "mismatch").map(([s]) => s);
  const unverified = pins.filter(([, p]) => p.pin_status === "unverified").map(([s]) => s);
  items.push({
    key: "pins", label: "Model pins",
    status: mismatched.length ? "fail" : unverified.length ? "warn" : "ok",
    detail: mismatched.length ? `answered as another model: ${mismatched.join(", ")}`
      : unverified.length ? `${unverified.length} seats report only the requested model name, so identity is not verified`
        : "every accepted reply matched its pin",
  });

  const failedByDay: Record<number, string[]> = {};
  const streaks: Record<string, number> = Object.fromEntries(m.seats.map((s) => [s, 0]));
  const failedOnAnyTry = new Map<number, Set<string>>();
  for (const e of events) {
    if (e.type === "day_tried" || e.type === "day_aborted") {
      const set = failedOnAnyTry.get(e.day) ?? new Set<string>();
      e.data.failed.forEach((s) => set.add(s));
      failedOnAnyTry.set(e.day, set);
      if (e.type === "day_tried") failedByDay[e.day] = e.data.failed;
    }
  }
  for (let day = 1; day <= m.committed_days; day++) {
    const failed = failedOnAnyTry.get(day) ?? new Set<string>();
    for (const s of m.seats) streaks[s] = failed.has(s) ? streaks[s]! + 1 : 0;
  }
  const worstStreak = Math.max(0, ...Object.values(streaks));
  const maxFailed = Math.max(0, ...Object.values(failedByDay).map((f) => f.length));
  items.push({
    key: "stop", label: "Stop rules",
    status: m.aborted_tries.length || worstStreak >= m.stop_rules.streak_limit - 1 || maxFailed > 0 ? "warn" : "ok",
    detail: `${m.aborted_tries.length} aborted tries; most failed seats in a committed day ${maxFailed} ` +
      `(a day aborts at ${m.stop_rules.failed_seats_abort}); longest current streak ${worstStreak} of ` +
      `${m.stop_rules.streak_limit}`,
  });

  let maxBytes = 0, cap = 0, exact = true, retries = 0, failedAttempts = 0;
  for (const e of events) {
    if (e.type === "wake_opened") {
      maxBytes = Math.max(maxBytes, e.data.prompt_bytes);
      cap = e.data.byte_cap;
      exact &&= e.data.tokens_exact;
    }
    if (e.type === "attempt_recorded") {
      retries += e.data.backend_retries + (e.data.number > 1 ? 1 : 0);
      if (e.data.transport !== "ok") failedAttempts += 1;
    }
  }
  items.push({
    key: "prompt", label: "Prompt headroom",
    status: maxBytes > cap ? "fail" : !exact ? "warn" : "ok",
    detail: `largest wake ${maxBytes} of ${cap} bytes` + (exact ? "" : "; tokens counted as bytes (no tokenizer)"),
  });
  items.push({
    key: "attempts", label: "Adapter attempts",
    status: failedAttempts ? "warn" : "ok",
    detail: `${failedAttempts} failed attempts, ${retries} retries`,
  });

  const mismatches: string[] = [];
  for (const d of run.summary) {
    const snap = await run.snapshot(d.day);
    const view = viewWealth(snap);
    if (view !== snap.wealth || view !== ledgerTotal(d.components) || d.wealth !== snap.wealth)
      mismatches.push(`day ${d.day}: view ${view}, snapshot ${snap.wealth}, aggregate ${ledgerTotal(d.components)}`);
  }
  items.push({
    key: "reconcile", label: "Reconciliation",
    status: mismatches.length ? "fail" : run.summary.length ? "ok" : "unproved",
    detail: mismatches.length ? mismatches.slice(0, 3).join("; ")
      : `snapshot = aggregate = view on ${run.summary.length} days (the engine check ran at export)`,
  });

  return { items, status: worst(items), streaks, failedByDay, maxPromptBytes: maxBytes, tokensExact: exact };
}
