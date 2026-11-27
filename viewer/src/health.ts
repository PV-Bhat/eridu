// Health and Audit, and the integrity strip (docs/viewer-design.md, sections B and C).
// Principle: a check that did not run is "unproved", never "ok". Each item says why.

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
 *  leg (engine = snapshot = aggregate = view). Every seat's ledger, plus what the settlement owns together: the
 *  castle's book value (E10 guild_halls) and each finished monument's (E11 castle). */
export function viewWealth(snap: Snapshot): number {
  return Object.values(snap.seats).reduce((sum, s) => sum + ledgerTotal(s.ledger), 0) + (snap.castle?.book_value ?? 0)
    + (snap.monuments?.built ?? []).reduce((sum, m) => sum + m.book_value, 0);
}

export interface Health {
  items: Item[];
  status: Status;
  streaks: Record<string, number>;
  failedByDay: Record<number, string[]>;
  maxPromptBytes: number;
  tokensExact: boolean;
}

const LEDGER_KEYS = ["coin", "debt", "stock", "escrow", "buildings"] as const;

export async function health(run: Run): Promise<Health> {
  const m = run.manifest;
  const items: Item[] = [];
  const events: ObserverEvent[] = [];
  const days = await Promise.all(Array.from({ length: m.committed_days }, (_, d) => run.dayEvents(d + 1)));
  const aborted = await Promise.all(m.aborted_tries.map((a) => run.abortedEvents(a.day, a.try_no)));
  for (const list of [...days, ...aborted]) events.push(...list);
  const count = (type: string) => events.filter((e) => e.type === type).length;

  items.push({
    key: "contract", label: "Event contract",
    status: run.breaks.length ? "fail" : run.missing.length ? "unproved" : "ok",
    detail: run.breaks.length ? `${run.breaks.length} events break the contract (first: ${run.breaks[0]!.problems[0]})`
      : run.missing.length ? `${run.missing.length} event files are missing (first: ${run.missing[0]})`
        : `every event of ${m.committed_days} days matches contract ${m.contract}`,
  });

  items.push({
    key: "run", label: "Run status",
    status: m.status === "complete" ? "ok" : m.status === "stopped" ? "fail" : "warn",
    detail: m.status === "stopped" ? `stopped after day ${m.committed_days}: ${m.stop_reason}`
      : `${m.status}, ${m.committed_days} of ${m.days} days committed`,
  });

  for (const name of ["messages", "broadcasts", "posts", "notes"] as const) {
    const c = run.delivery?.[name];
    const ran = c?.absence_checks_run, expected = c?.absence_checks_expected;
    const known = c !== undefined && typeof ran === "number" && typeof expected === "number"
      && typeof c.leaks === "number";
    const status: Status = !known ? "unproved" : c.leaks ? "fail" : ran! < expected! ? "unproved" : "ok";
    items.push({
      key: `channel:${name}`, label: `Channel: ${name}`, status,
      detail: !known ? "the delivery audit has no absence counts for this channel"
        : c.leaks ? `${c.leaks} leaks` : ran! < expected!
          ? `only ${ran} of ${expected} absence checks ran: absence is not proved`
          : `${expected} absence checks ran, no leaks; delivery states ${JSON.stringify(c.states)}`,
    });
  }

  const statuses = m.seats.map((s) => m.models?.[s]?.pin_status);
  const mismatched = m.seats.filter((_, i) => statuses[i] === "mismatch");
  const unverified = m.seats.filter((_, i) => statuses[i] === "unverified");
  const unknown = m.seats.filter((_, i) => !["verified", "unverified", "mismatch"].includes(statuses[i] ?? ""));
  items.push({
    key: "pins", label: "Model pins",
    status: mismatched.length ? "fail" : unknown.length ? "unproved" : unverified.length ? "warn" : "ok",
    detail: mismatched.length ? `answered as another model: ${mismatched.join(", ")}`
      : unknown.length ? `no pin status for ${unknown.join(", ")}`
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
  const triedDays = Object.keys(failedByDay).length;
  items.push({
    key: "stop", label: "Stop rules",
    status: triedDays < m.committed_days ? "unproved"
      : m.aborted_tries.length || worstStreak >= m.stop_rules.streak_limit - 1 || maxFailed > 0 ? "warn" : "ok",
    detail: triedDays < m.committed_days ? `only ${triedDays} of ${m.committed_days} days record their try`
      : `${m.aborted_tries.length} aborted tries; most failed seats in a committed day ${maxFailed} ` +
        `(a day aborts at ${m.stop_rules.failed_seats_abort}); longest current streak ${worstStreak} of ` +
        `${m.stop_rules.streak_limit}`,
  });

  let maxBytes = 0, byteCap = 0, maxTokens = 0, tokenCap = 0, exact = true, retries = 0, failedAttempts = 0;
  // E11: the wake's size without the agent's own machine, which is what the caps apply to when programs are on
  let worldBytes = 0, worldTokens = 0, sized = true;
  for (const e of events) {
    if (e.type === "wake_opened") {
      maxBytes = Math.max(maxBytes, e.data.prompt_bytes);
      maxTokens = Math.max(maxTokens, e.data.tokens);
      if (e.data.world_bytes === undefined || e.data.world_tokens === undefined) sized = false;
      worldBytes = Math.max(worldBytes, e.data.world_bytes ?? 0);
      worldTokens = Math.max(worldTokens, e.data.world_tokens ?? 0);
      byteCap = e.data.byte_cap;
      tokenCap = e.data.token_cap;
      exact &&= e.data.tokens_exact;
    }
    if (e.type === "attempt_recorded") {
      retries += e.data.backend_retries + (e.data.number > 1 ? 1 : 0);
      if (e.data.transport !== "ok") failedAttempts += 1;
    }
  }
  // A sleeping seat has no wake: each committed day expects one wake per seat that was not asleep (day_tried).
  const asleep = events.filter((e) => e.type === "day_tried").reduce(
    (n, e) => n + (e.type === "day_tried" ? ((e.data as { asleep?: string[] }).asleep ?? []).length : 0), 0);
  const wakes = count("wake_opened"), expectedWakes = m.committed_days * m.seats.length - asleep;
  // E10: with programs on, the caps hold for the wake without the agent's own machine ("Your machine" grows as needed
  // outside them), but `prompt_bytes` and `tokens` measure the whole wake. E11 exports record the wake's size without
  // the machine (`world_bytes`, `world_tokens`; the whole wake when programs are off): the caps are checked on that.
  // An older export cannot show it: a larger wake there is unproved, not failed.
  const wakeRules = m.rules?.wake as { machines_count_manual?: boolean } | undefined;
  const machineFree = !!m.switches?.machines && wakeRules?.machines_count_manual === false;
  const proved = sized && wakes > 0;
  const [bytes, toks] = proved ? [worldBytes, worldTokens] : [maxBytes, maxTokens];
  const over = bytes > byteCap || toks > tokenCap;
  const whole = proved && (maxBytes !== worldBytes || maxTokens !== worldTokens)
    ? ` (with the agent's own machine: ${maxBytes} bytes and ${maxTokens} tokens, outside the caps)` : "";
  items.push({
    key: "prompt", label: "Prompt headroom",
    status: wakes < expectedWakes ? "unproved" : over ? (machineFree && !proved ? "unproved" : "fail") : !exact ? "warn" : "ok",
    detail: wakes < expectedWakes ? `only ${wakes} of ${expectedWakes} wakes record their size`
      : `largest wake ${bytes} of ${byteCap} bytes and ${toks} of ${tokenCap} tokens${whole}`
        + (over && machineFree && !proved ? "; with programs on, the caps leave out the agent's own machine, and the export does not "
          + "record the wake's size without it" : "")
        + (exact ? "" : "; tokens counted as bytes (no tokenizer)"),
  });
  const attempts = count("attempt_recorded");
  items.push({
    key: "attempts", label: "Adapter attempts",
    status: attempts < expectedWakes ? "unproved" : failedAttempts ? "warn" : "ok",
    detail: attempts < expectedWakes ? `only ${attempts} attempts recorded for ${expectedWakes} wakes`
      : `${attempts} attempts, ${failedAttempts} failed, ${retries} retries`,
  });

  const mismatches: string[] = [];
  for (let day = 1; day <= m.committed_days; day++) {
    const d = run.summary.find((x) => x.day === day);
    const snap = await run.snapshot(day);
    if (!d) {
      mismatches.push(`day ${day}: no summary`);
      continue;
    }
    const view = viewWealth(snap);
    if (view !== snap.wealth || d.wealth !== snap.wealth) mismatches.push(`day ${day}: wealth`);
    for (const key of LEDGER_KEYS) {
      const total = Object.values(snap.seats).reduce((sum, s) => sum + s.ledger[key], 0);
      if (d.components[key] !== total) mismatches.push(`day ${day}: ${key}`);
    }
    for (const [seat, s] of Object.entries(snap.seats)) {
      const sum = d.ledger_checksum?.[seat];
      if (!sum || LEDGER_KEYS.some((k) => sum[k] !== s.ledger[k])) mismatches.push(`day ${day}: ${seat}'s checksum`);
    }
  }
  items.push({
    key: "reconcile", label: "Reconciliation",
    status: mismatches.length ? "fail" : m.committed_days ? "ok" : "unproved",
    detail: mismatches.length ? mismatches.slice(0, 3).join("; ")
      : `snapshot = aggregate = view, every seat and component, on ${m.committed_days} days (the engine check ran at export)`,
  });

  return { items, status: worst(items), streaks, failedByDay, maxPromptBytes: maxBytes, tokensExact: exact };
}
