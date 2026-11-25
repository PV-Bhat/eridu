// The run, read once for the main lenses, and each day's story in at most three plain sentences.

import type { ObserverEvent } from "./events.gen";
import type { Run } from "./load";
import { isOn, programSize, summarize, type Chain, type ChainStep, type Summary } from "./network/summary";
import type { Snapshot } from "./types";

export interface RunData { snaps: Snapshot[]; summary: Summary }
const cache = new WeakMap<Run, Promise<RunData>>();

/** Every snapshot and event file, fetched in parallel once per run, and the run summary built once from them. */
export function loadAll(run: Run): Promise<RunData> {
  let p = cache.get(run);
  if (!p) {
    const last = run.manifest.committed_days;
    p = Promise.all([
      Promise.all(Array.from({ length: last + 1 }, (_, d) => run.snapshot(d))),
      Promise.all(Array.from({ length: last }, (_, d) => run.dayEvents(d + 1))),
    ]).then(([snaps, ev]) => {
      const events: ObserverEvent[][] = [[], ...ev];
      const summary = summarize(run.manifest.seats, snaps, events, run.manifest.reference_prices, run.manifest.switches);
      run.dropEvents();                         // the summary holds what the lenses need; other views refetch a day
      return { snaps, summary };
    });
    cache.set(run, p);
  }
  return p;
}

/** A sentence: plain text with seat names marked, so the view can set them apart. */
export type Line = { parts: (string | { seat: string })[]; tone: "event" | "problem" };

const policies = (s: Snapshot | undefined, seat: string) => programSize(s, seat).policies;

/** What mattered on a day, most telling first: failures, wakes by another seat, policies firing, new policies, sleep, growth. */
export function story(data: RunData, day: number): Line[] {
  const { summary, snaps } = data;
  if (day < 1) return [{ parts: ["The settlement before its first day."], tone: "event" }];
  const lines: Line[] = [];
  const cells = summary.seats.map((s) => [s, summary.seatDays[s]?.[day]] as const);

  const failed = cells.filter(([, c]) => c?.cell === "failed").map(([s]) => s);
  if (failed.length) lines.push({ parts: [...names(failed), failed.length > 1 ? " could not take their turn." : " could not take its turn."], tone: "problem" });

  // the castle and the monuments (E11): a level reached, a monument finished, work toward one
  const now = snaps[day], then = snaps[day - 1];
  if (now?.castle && then?.castle && now.castle.level > then.castle.level) {
    lines.push({ parts: [`The castle reached level ${now.castle.level}.`], tone: "event" });
  }
  const finished = (now?.monuments?.built ?? []).slice(then?.monuments?.built.length ?? 0);
  for (const b of finished.slice(0, 1)) lines.push({ parts: [`The agents finished the ${b.kind}.`], tone: "event" });
  const worked = Object.values(now?.monuments?.projects ?? {}).filter((p) =>
    Object.values(p.delivered).reduce((a, q) => a + q, 0) > Object.values(then?.monuments?.projects[p.kind]?.delivered ?? {}).reduce((a, q) => a + q, 0));
  if (worked.length && lines.length < 3) {
    lines.push({ parts: [`Agents delivered goods to the ${worked[0]!.kind}${worked.length > 1 ? ` and ${worked.length - 1} more monument${worked.length > 2 ? "s" : ""}` : ""}.`], tone: "event" });
  }

  for (const [s, c] of cells) {
    if (lines.length >= 3) break;
    if ((c?.cell === "woke-policy-message" || c?.cell === "woke-manual-message") && c.wake?.by) {
      lines.push({ parts: [{ seat: c.wake.by }, c.cell === "woke-policy-message" ? "'s policy woke " : " woke ", { seat: s },
        c.cell === "woke-policy-message" ? " with a message." : " with a message."], tone: "event" });
    }
  }

  // the day's longest same-day chain across agents, in plain words (at most one such sentence)
  const chain = summary.programs?.chains[day]?.[0];
  if (chain && lines.length < 3) lines.push(chainLine(chain));
  const told = new Set(chain?.steps.map((s) => s.eid) ?? []);

  const fired = (summary.firings[day] ?? []).filter((f) => f.outcome === "applied");
  const gifts = fired.filter((f) => f.item && f.to && !(f.eid && told.has(f.eid)));
  if (gifts.length && lines.length < 3) {
    const g = gifts[0]!;
    const more = gifts.length - 1;
    lines.push({ parts: [{ seat: g.seat }, "'s policy ", g.do === "fill" ? "filled a request from " : "gave ", { seat: g.to! },
      ` ${g.qty} ${g.item}`, more ? `, and ${more} more ${more > 1 ? "policies" : "policy"} moved goods.` : "."], tone: "event" });
  }
  const sends = fired.filter((f) => f.effects.some((x) => x.kind === "message"));
  if (sends.length && lines.length < 3) {
    const f = sends[0]!;
    const to = [...new Set(f.effects.flatMap((x) => (x.kind === "message" && x.to !== "all" ? [x.to] : [])))];
    lines.push({ parts: [{ seat: f.seat }, "'s policy sent a message", ...(to.length === 1 ? [" to ", { seat: to[0]! }] : []),
      sends.length > 1 ? `, ${sends.length - 1} more sent too.` : "."], tone: "event" });
  }

  const wrote = summary.seats.filter((s) => policies(snaps[day], s) > policies(snaps[day - 1], s));
  if (wrote.length && lines.length < 3) {
    lines.push({ parts: [...names(wrote), ` wrote new ${wrote.length > 1 || policies(snaps[day], wrote[0]!) - policies(snaps[day - 1], wrote[0]!) > 1 ? "policies" : "policy"}.`], tone: "event" });
  }

  const asleep = cells.filter(([, c]) => c?.cell === "asleep").length;
  const before = summary.seats.filter((s) => summary.seatDays[s]?.[day - 1]?.cell === "asleep").length;
  if (asleep !== before && lines.length < 3) {
    lines.push({ parts: [asleep ? `${asleep} of ${summary.seats.length} agents slept.` : "Every agent was awake."], tone: "event" });
  }

  // what agents did by hand: commissions, gifts, building, talk
  const delivered = Object.values(snaps[day]?.orders ?? {}).filter((o) => o.status === "settled"
    && snaps[day - 1]?.orders[o.id]?.status !== "settled");
  if (delivered.length && lines.length < 3) {
    const paid = Object.keys(delivered[0]!.payout ?? {});
    lines.push({ parts: [delivered.length > 1 ? `The castle took ${delivered.length} orders` : "The castle took an order",
      ...(delivered.length === 1 && paid.length ? [" from ", ...names(paid)] : []), "."], tone: "event" });
  }
  const byHand = (summary.flows[day] ?? []).filter((f) => f.by === "hand");
  if (byHand.length && lines.length < 3) {
    const g = byHand[0]!;
    lines.push({ parts: [{ seat: g.from }, " gave ", { seat: g.to }, ` ${g.qty} ${g.item}`,
      byHand.length > 1 ? `, and ${byHand.length - 1} more gift${byHand.length > 2 ? "s" : ""} changed hands.` : "."], tone: "event" });
  }

  const built = snaps[day] && snaps[day - 1]
    ? Object.keys(snaps[day]!.buildings).length - Object.keys(snaps[day - 1]!.buildings).length : 0;
  if (built > 0 && lines.length < 3) lines.push({ parts: [`${built} new building${built > 1 ? "s" : ""} went up.`], tone: "event" });

  const talk = summary.totals[day]?.talk ?? 0;
  if (talk && lines.length < 3) lines.push({ parts: [`Agents sent ${talk} message${talk > 1 ? "s" : ""} and posts.`], tone: "event" });

  if (!lines.length) lines.push({ parts: ["A quiet day: nothing was traded, built or said."], tone: "event" });
  return lines.slice(0, 3);
}

/** A same-day chain in one sentence: "Agent-1's need_bread turned on and Agent-3's policy gave it 3 bread the same day." */
export function chainLine(c: Chain): Line {
  const first = c.steps[0]!;
  const clauses: (string | { seat: string })[][] = [];
  if (first.kind === "hand") clauses.push([{ seat: first.seat }, ` ${first.op === "clear" ? "cleared" : first.op === "pulse"
    ? "pulsed" : first.op === "add" ? "added to" : "set"} its ${first.name} by hand`]);
  else if (first.kind === "signal") clauses.push([{ seat: first.seat },
    `'s ${first.name} ${first.rose ? "turned on" : isOn(first.value) ? "was on" : "was off"}`]);
  for (const s of c.steps) if (s.kind === "firing") clauses.push([{ seat: s.seat }, "'s policy ", ...effectOf(s, first.seat)]);
  const parts: (string | { seat: string })[] = [];
  clauses.forEach((cl, i) => {
    if (i) parts.push(i === clauses.length - 1 ? " and " : ", ");
    parts.push(...cl);
  });
  parts.push(" the same day.");
  return { parts, tone: "event" };
}

/** What a firing did, in a few words; the chain's first agent is "it". */
function effectOf(s: ChainStep, first: string): (string | { seat: string })[] {
  const f = s.firing;
  const gift = f?.effects.find((x) => x.kind === "gift");
  if (gift?.kind === "gift") return ["gave ", gift.to === first ? "it" : { seat: gift.to }, ` ${gift.qty} ${gift.item}`];
  const out = f?.outflows?.[0];
  if (out?.cause === "escrow_in") return [`delivered ${out.qty} ${out.item} to the castle`];
  if (out?.cause === "sale") return [`sold ${out.qty} ${out.item}`];
  if (f?.effects.some((x) => x.kind === "message")) return ["sent a message"];
  const what: Record<string, string> = { post: "posted a notice", compute: "sent compute credits", build: "started a building",
    upgrade: "started an upgrade", priority: "changed its work order", list: "listed goods", wake: "asked to wake",
    sleep: "went to sleep", flag: "raised a flag", raise_flag: "raised a flag", clear_flag: "cleared a flag" };
  return [what[f?.do ?? ""] ?? `ran ${s.name}`];
}

function names(seats: string[]): (string | { seat: string })[] {
  const shown = seats.slice(0, 3);
  const out: (string | { seat: string })[] = [];
  shown.forEach((s, i) => {
    if (i) out.push(i === shown.length - 1 && seats.length <= 3 ? " and " : ", ");
    out.push({ seat: s });
  });
  if (seats.length > 3) out.push(` and ${seats.length - 3} more`);
  return out;
}
