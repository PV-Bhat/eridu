// Advanced, Compute: who ran on which model at which effort, how each agent's credits accumulated, and where each
// day's grant went. From the engine's daily compute ledger (compute_changed, compute_refund, compute_lookup) and every
// recorded call.

import { useEffect, useState } from "preact/hooks";
import type { Run } from "./load";
import { agentName } from "./names";
import type { Call, ComputeDay } from "./network/summary";
import { loadAll, type RunData } from "./story";

const fmt = (n: number) => n.toLocaleString("en-US");
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const short = (e: string) => (e ? e[0]!.toUpperCase() : "");

/** The model an agent ran on, as the run recorded it: requested, what the provider reported, and the pin. */
function modelOf(calls: Call[][]): { requested: string; reported: string; pin: string } {
  const all = calls.flat();
  const requested = [...new Set(all.map((c) => c.requested).filter(Boolean))].join(", ") || "—";
  const reported = [...new Set(all.flatMap((c) => c.reported))].join(", ") || "—";
  const pins = [...new Set(all.map((c) => c.pin).filter(Boolean))];
  return { requested, reported, pin: pins.join(", ") || "—" };
}

export function ComputeView({ run, day }: { run: Run; day: number }) {
  const [data, setData] = useState<RunData | null>(null);
  useEffect(() => { let live = true; loadAll(run).then((d) => live && setData(d)); return () => { live = false; }; }, [run]);
  if (!run.manifest.switches?.compute) {
    return <section><p class="empty">Compute is switched off in this run: every agent woke at its model's fixed effort.</p>
      <CallsTable run={run} /></section>;
  }
  if (!data) return <p class="muted">Reading the run…</p>;
  const { seats, ledger, calls, days } = data.summary;
  return (
    <>
      <section>
        <h2>Effort and credits, agent by day</h2>
        <p class="muted small">Each cell: the effort the agent woke at that day (L, M, H) over its credit balance at the day's close.
          Empty: asleep or no wake. A balance that grows is an agent saving; one that falls is spending or sending.</p>
        <div class="scroll">
          <table class="compute-grid">
            <thead><tr><th>Agent</th><th>Model</th>
              {Array.from({ length: days }, (_, i) => <th class={`num${i + 1 === day ? " today" : ""}`}>{i + 1}</th>)}</tr></thead>
            <tbody>
              {seats.map((s) => {
                const m = modelOf(calls[s] ?? []);
                return (
                  <tr>
                    <td><b>{agentName(s)}</b></td>
                    <td class="model" title={`requested ${m.requested}; reported ${m.reported}; pin ${m.pin}`}>
                      {m.requested}{m.pin === "verified" ? "" : <span class="muted"> ({m.pin})</span>}</td>
                    {Array.from({ length: days }, (_, i) => {
                      const l = ledger[s]?.[i + 1];
                      const e = l?.effort ?? "";
                      return (
                        <td class={`cell${i + 1 === day ? " today" : ""}`} title={l ? ledgerText(l) : "no ledger entry"}>
                          {e ? <span class={`effort e-${EFFORTS.indexOf(e)}`}>{short(e)}</span> : <span class="effort none">·</span>}
                          <span class="bal">{l ? l.closing : ""}</span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>Where the credits went, day by day (all agents)</h2>
        <Allocation ledger={ledger} seats={seats} days={days} day={day} />
      </section>

      <section>
        <h2>Ledger on day {day}</h2>
        {day < 1 ? <p class="empty">Day 0 has no wakes.</p> : (
          <div class="scroll"><table>
            <thead><tr><th>Agent</th><th>Effort</th><th class="num">Opening</th><th class="num">+ grant</th>
              <th class="num">+ received</th><th class="num">+ bonus</th><th class="num">+ refunded</th><th class="num">− spent</th>
              <th class="num">− lookup</th><th class="num">− sent</th><th class="num">returned</th><th class="num">lost</th><th class="num">saved</th>
              <th class="num">Closing</th></tr></thead>
            <tbody>
              {seats.map((s) => {
                const l = ledger[s]?.[day];
                if (!l) return <tr><td>{agentName(s)}</td><td colSpan={13} class="muted">no entry</td></tr>;
                return (
                  <tr><td>{agentName(s)}</td><td>{l.effort || "—"}</td><td class="num">{l.opening}</td><td class="num">{l.grant}</td>
                    <td class="num">{l.received}</td><td class="num">{l.bonus}</td><td class="num">{l.refunded}</td>
                    <td class="num">{l.spent}</td><td class="num">{l.lookup}</td><td class="num">{l.sent}</td><td class="num">{l.returned}</td>
                    <td class={`num${l.lost ? " t-warn" : ""}`}>{l.lost}</td><td class="num">{l.saved}</td>
                    <td class="num"><b>{l.closing}</b></td></tr>
                );
              })}
            </tbody>
          </table></div>
        )}
      </section>

      <section>
        <h2>Calls on day {day}</h2>
        {day < 1 ? <p class="empty">Day 0 has no wakes.</p> : (
          <div class="scroll"><table>
            <thead><tr><th>Agent</th><th>Requested</th><th>Reported</th><th>Effort</th><th>Accepted</th>
              <th class="num">Seconds</th><th class="num">Input tokens</th><th class="num">Output tokens</th>
              <th class="num">Reasoning tokens</th></tr></thead>
            <tbody>
              {seats.flatMap((s) => (calls[s]?.[day] ?? []).map((c) => (
                <tr><td>{agentName(s)}</td><td>{c.requested}</td><td>{c.reported.join(", ") || "—"}</td><td>{c.effort || "—"}</td>
                  <td class={c.accepted ? "" : "t-fail"}>{c.accepted ? "yes" : `no (${c.transport})`}</td>
                  <td class="num">{c.seconds.toFixed(1)}</td><td class="num">{fmt(c.input)}</td><td class="num">{fmt(c.output)}</td>
                  <td class="num">{fmt(c.reasoning)}</td></tr>
              )))}
            </tbody>
          </table></div>
        )}
      </section>

      <CallsTable run={run} />
    </>
  );
}

function ledgerText(l: ComputeDay) {
  return `effort ${l.effort || "none"} · opening ${l.opening} + grant ${l.grant} + received ${l.received} + bonus ${l.bonus}`
    + ` + refunded ${l.refunded} − spent ${l.spent} − lookup ${l.lookup} − sent ${l.sent}`
    + ` · returned ${l.returned}, lost ${l.lost}, saved ${l.saved} → closing ${l.closing}`;
}

const PARTS = ["low", "medium", "high", "lookup", "kept", "saved", "sent", "lost"] as const;
export type AllocationRow = Record<(typeof PARTS)[number], number>;

/** Each day's credits, all agents together (index 0 = day 1). Effort spending leaves out a failed wake's refund;
 *  machine lookups are their own part, never effort spending. */
export function allocationRows(ledger: Record<string, (ComputeDay | null)[]>, seats: string[], days: number): AllocationRow[] {
  return Array.from({ length: days }, (_, i) => {
    const r: AllocationRow = { low: 0, medium: 0, high: 0, lookup: 0, kept: 0, saved: 0, sent: 0, lost: 0 };
    for (const s of seats) {
      const l = ledger[s]?.[i + 1];
      if (!l) continue;
      const e = (["low", "medium", "high"] as const).find((x) => x === l.effort);
      if (e) r[e] += Math.max(0, l.spent - l.refunded);
      r.lookup += l.lookup;
      r.kept += Math.max(0, l.closing - l.opening);   // credits that stayed in the balance today
      r.saved += l.saved;
      r.sent += l.sent;
      r.lost += l.lost;
    }
    return r;
  });
}

/** Each day's credits, all agents together: spent by effort, on lookups, saved, sent to others, lost to the cap. */
function Allocation({ ledger, seats, days, day }: { ledger: Record<string, (ComputeDay | null)[]>; seats: string[];
  days: number; day: number }) {
  const parts = PARTS;
  const rows = allocationRows(ledger, seats, days);
  const top = Math.max(1, ...rows.map((r) => parts.reduce((x, p) => x + r[p], 0)));
  const W = 34, H = 120;
  return (
    <div class="alloc">
      <svg width={days * W + 30} height={H + 22} role="img" aria-label="Credits by use, per day">
        {rows.map((r, i) => {
          let y = H;
          return (
            <g>
              {parts.map((p) => {
                const h = (r[p] / top) * (H - 4);
                y -= h;
                return h > 0 ? <rect x={30 + i * W + 4} y={y} width={W - 8} height={h} class={`a-${p}`}>
                  <title>{`day ${i + 1}: ${p} ${r[p]}`}</title></rect> : null;
              })}
              <text x={30 + i * W + W / 2} y={H + 16} class={`axis${i + 1 === day ? " today" : ""}`}>{i + 1}</text>
            </g>
          );
        })}
        <text x={0} y={10} class="axis left">{top}</text>
        <text x={0} y={H} class="axis left">0</text>
      </svg>
      <div class="alloc-key">
        {parts.map((p) => <span><i class={`a-${p}`} />{p === "low" || p === "medium" || p === "high" ? `spent at ${p}`
          : p === "lookup" ? "machine lookups" : p === "kept" ? "kept in balance (it grew)" : p === "saved" ? "saved while asleep" : p}</span>)}
      </div>
    </div>
  );
}

/** The whole run per agent: calls, time and tokens. */
function CallsTable({ run }: { run: Run }) {
  const per = run.compute.per_seat;
  return (
    <section>
      <h2>Per agent, whole run</h2>
      <div class="scroll"><table>
        <thead><tr><th>Agent</th><th class="num">Calls</th><th class="num">Accepted</th><th class="num">Failed</th>
          <th class="num">Retries</th><th class="num">Seconds</th><th class="num">Input tokens</th>
          <th class="num">Output tokens</th><th class="num">Reasoning tokens</th><th class="num">Cost (USD)</th></tr></thead>
        <tbody>
          {Object.entries(per).map(([s, v]) => (
            <tr><td>{agentName(s)}</td><td class="num">{v.attempts}</td><td class="num">{v.accepted}</td><td class="num">{v.failed}</td>
              <td class="num">{v.backend_retries}</td><td class="num">{v.seconds.toFixed(1)}</td>
              <td class="num">{fmt(v.input_tokens)}</td><td class="num">{fmt(v.output_tokens)}</td>
              <td class="num">{fmt(v.reasoning_tokens)}</td><td class="num">{v.cost_usd.toFixed(4)}</td></tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}

/** The model the agent ran on today, the effort it woke at, and its compute credits at the day's close. */
export function AgentMind({ data, day, seat }: { data: RunData; day: number; seat: string }) {
  const call = (data.summary.calls[seat]?.[day] ?? []).at(-1);
  const l = data.summary.ledger[seat]?.[day];
  if (!call && !l) return null;
  const model = call ? (call.reported[0] ?? call.requested) : "";
  return (
    <p class="mind">
      {model && <span title={call ? `requested ${call.requested}; reported ${call.reported.join(", ") || "—"}; pin ${call.pin || "—"}` : ""}>{model}</span>}
      {(call?.effort || l?.effort) && <span>effort <b>{call?.effort || l?.effort}</b></span>}
      {l && <span title={`opening ${l.opening}, grant ${l.grant}, spent ${l.spent}, saved ${l.saved}, sent ${l.sent}, received ${l.received}`}>
        credits <b>{l.closing}</b>{l.saved ? ` (saved ${l.saved})` : ""}{l.sent ? ` (sent ${l.sent})` : ""}</span>}
    </p>
  );
}
