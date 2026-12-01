// Advanced, Compute: who ran on which model at which effort, how each agent's credits accumulated, daily Score Gained
// vs Wakes & Credits chart, color legend, and click-to-inspect matrix cells.

import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { naturalSort, type Run } from "./load";
import { agentName } from "./names";
import type { Call, ComputeDay } from "./network/summary";
import { loadAll, type RunData } from "./story";

const fmt = (n: number) => n.toLocaleString("en-US");
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const short = (e: string) => (e ? e[0]!.toUpperCase() : "");

function modelOf(calls: Call[][]): { requested: string; reported: string; pin: string } {
  const all = calls.flat();
  const requested = [...new Set(all.map((c) => c.requested).filter(Boolean))].join(", ") || "—";
  const reported = [...new Set(all.flatMap((c) => c.reported))].join(", ") || "—";
  const pins = [...new Set(all.map((c) => c.pin).filter(Boolean))];
  return { requested, reported, pin: pins.join(", ") || "—" };
}

export interface ComputeEfficiency {
  totalWakes: number;
  avgSleepPct: number | null;
  totalTokens: number;
  scorePer1kTokens: number | null;
}

/** Pure top-level efficiency summary for the Compute tab. */
export function computeEfficiency(run: Run, data: RunData | null): ComputeEfficiency {
  const per = Object.values(run.compute.per_seat);
  const totalTokens = per.reduce((acc, v) => acc + v.input_tokens + v.output_tokens + v.reasoning_tokens, 0);
  const totalWakesFromCompute = per.reduce((acc, v) => acc + v.accepted, 0);

  let awakeSlots = 0, asleepSlots = 0;
  if (data) {
    for (let d = 1; d <= data.summary.days; d++) {
      const t = data.summary.totals[d];
      if (!t) continue;
      awakeSlots += t.awake;
      asleepSlots += t.asleep;
    }
  }
  const totalSlots = awakeSlots + asleepSlots;
  const avgSleepPct = totalSlots > 0 ? (asleepSlots / totalSlots) * 100 : null;
  const totalWakes = data ? awakeSlots : totalWakesFromCompute;
  const score = run.summary.at(-1)?.score ?? run.manifest.score ?? 0;
  const scorePer1kTokens = totalTokens > 0 ? (score / totalTokens) * 1000 : null;

  return { totalWakes, avgSleepPct, totalTokens, scorePer1kTokens };
}

export interface DailyEfficiencySeries {
  days: number[];
  scoreGained: number[];
  wakes: number[];
  creditsSpent: number[];
}

/** Pure daily series for the Score Gained vs. Wakes & Credits Spent uPlot chart. */
export function dailyEfficiencySeries(run: Run, data: RunData): DailyEfficiencySeries {
  const days: number[] = [];
  const scoreGained: number[] = [];
  const wakes: number[] = [];
  const creditsSpent: number[] = [];
  const byDay = new Map(run.summary.map((d) => [d.day, d.score]));
  const seats = data.summary.seats;
  for (let d = 1; d <= data.summary.days; d++) {
    days.push(d);
    const cur = byDay.get(d) ?? 0;
    const prev = byDay.get(d - 1) ?? 0;
    scoreGained.push(cur - prev);
    wakes.push(data.summary.totals[d]?.awake ?? 0);
    let spent = 0;
    for (const s of seats) {
      const l = data.summary.ledger[s]?.[d];
      if (l) spent += Math.max(0, l.spent - l.refunded - l.refundLost) + l.lookup;
    }
    creditsSpent.push(spent);
  }
  return { days, scoreGained, wakes, creditsSpent };
}

function EfficiencyChart({ run, data }: { run: Run; data: RunData }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const s = dailyEfficiencySeries(run, data);
    if (!s.days.length) return;
    const width = Math.max(300, ref.current.clientWidth);
    const plot = new uPlot({
      width,
      height: 210,
      scales: {
        x: { time: false },
        score: {},
        count: {},
      },
      series: [
        { label: "Day", value: (_, v) => (v == null ? "—" : `Day ${v}`) },
        { label: "score gained", scale: "score", stroke: "#2d4d8c", width: 2.2 },
        { label: "wakes", scale: "count", stroke: "#5d7a35", width: 1.8 },
        { label: "credits spent", scale: "count", stroke: "#bf5530", dash: [4, 3], width: 1.8 },
      ],
      axes: [
        { label: "Day", incrs: [1, 2, 5, 10, 20, 25], values: (_, vals) => vals.map((v) => `${Math.round(v)}`) },
        { scale: "score", size: 60, label: "Score Δ", values: (_, vals) => vals.map((v) => (Math.abs(v) >= 1e3 ? `${(v / 1e3).toFixed(1)}k` : `${Math.round(v)}`)) },
        { scale: "count", side: 1, size: 52, label: "Wakes / Credits", grid: { show: false }, values: (_, vals) => vals.map((v) => `${Math.round(v)}`) },
      ],
    }, [s.days, s.scoreGained, s.wakes, s.creditsSpent], ref.current);
    return () => plot.destroy();
  }, [run, data]);
  return <div ref={ref} />;
}

function EfficiencyBar({ run, data }: { run: Run; data: RunData | null }) {
  const eff = useMemo(() => computeEfficiency(run, data), [run, data]);
  return (
    <section class="kpi-strip" aria-label="Compute efficiency">
      <div class="kpi-card">
        <span class="kpi-label">Total Wakes</span>
        <b class="kpi-val">{fmt(eff.totalWakes)}</b>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Avg Sleep %</span>
        <b class="kpi-val">{eff.avgSleepPct === null ? "—" : `${eff.avgSleepPct.toFixed(1)}%`}</b>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Total Tokens</span>
        <b class="kpi-val">{eff.totalTokens >= 1e6 ? `${(eff.totalTokens / 1e6).toFixed(2)}M` : fmt(eff.totalTokens)}</b>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Score / 1k Tokens</span>
        <b class="kpi-val">{eff.scorePer1kTokens === null ? "—" : eff.scorePer1kTokens.toFixed(2)}</b>
      </div>
    </section>
  );
}

export function ComputeView({ run, day, onDay, onInspect }: {
  run: Run; day: number; onDay?: (d: number) => void; onInspect?: (seat: string, d: number) => void;
}) {
  const [data, setData] = useState<RunData | null>(null);
  useEffect(() => { let live = true; loadAll(run).then((d) => live && setData(d)); return () => { live = false; }; }, [run]);
  if (!run.manifest.switches?.compute) {
    return (
      <>
        <EfficiencyBar run={run} data={data} />
        {data && (
          <section>
            <h2>Daily Score Gained vs. Wakes</h2>
            <EfficiencyChart run={run} data={data} />
          </section>
        )}
        <section>
          <p class="empty">Compute is switched off in this run: every agent woke at its model's fixed effort.</p>
          <CallsTable run={run} />
        </section>
      </>
    );
  }
  if (!data) return <p class="muted">Reading the run…</p>;
  const { ledger, calls, days, seatDays } = data.summary;
  const seats = naturalSort(data.summary.seats);
  const handleCellClick = (seat: string, d: number) => {
    if (onInspect) onInspect(seat, d);
    else onDay?.(d);
  };

  return (
    <>
      <EfficiencyBar run={run} data={data} />

      <section>
        <h2>Daily Score Gained vs. Wakes & Credits Spent</h2>
        <p class="muted small">Compare daily economic progress (left axis) against total swarm wakes and compute credits burned (right axis).</p>
        <EfficiencyChart run={run} data={data} />
      </section>

      <section>
        <div class="section-head">
          <h2>Effort and credits, agent by day</h2>
          <div class="compute-legend" aria-label="Wake matrix legend">
            <span><i class="effort e-0">L</i>low</span>
            <span><i class="effort e-1">M</i>medium</span>
            <span><i class="effort e-2">H</i>high</span>
            <span><i class="effort none">·</i>asleep</span>
            <span><i class="leg-box early" />early wake</span>
            <span><i class="leg-box failed" />failed</span>
          </div>
        </div>
        <p class="muted small">Click any cell to jump to that day and inspect that agent. Balance below each badge is closing credits.</p>
        <div class="scroll sticky-scroll">
          <table class="compute-grid">
            <thead><tr><th class="sticky-col">Agent</th><th>Model</th>
              {Array.from({ length: days }, (_, i) => (
                <th class={`num${i + 1 === day ? " today" : ""}`}>
                  {onDay ? <a class="day-link" onClick={() => onDay(i + 1)}>{i + 1}</a> : i + 1}
                </th>
              ))}</tr></thead>
            <tbody>
              {seats.map((s) => {
                const m = modelOf(calls[s] ?? []);
                return (
                  <tr>
                    <td class="sticky-col"><b>{agentName(s)}</b></td>
                    <td class="model" title={`requested ${m.requested}; reported ${m.reported}; pin ${m.pin}`}>
                      {m.requested}{m.pin === "verified" ? "" : <span class="muted"> ({m.pin})</span>}</td>
                    {Array.from({ length: days }, (_, i) => {
                      const d = i + 1;
                      const l = ledger[s]?.[d];
                      const sd = seatDays[s]?.[d];
                      const e = l?.effort ?? "";
                      const early = !!sd?.cell.startsWith("woke-") && sd.cell !== "woke-scheduled" && sd.cell !== "woke-checkin";
                      const failed = sd?.cell === "failed";
                      return (
                        <td
                          class={`cell clickable${d === day ? " today" : ""}${early ? " cell-early" : ""}${failed ? " cell-failed" : ""}`}
                          title={`${agentName(s)} day ${d}${sd?.cell ? ` (${sd.cell})` : ""} · ${l ? ledgerText(l) : "no ledger entry"} — click to inspect`}
                          onClick={() => handleCellClick(s, d)}
                        >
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

export function allocationRows(ledger: Record<string, (ComputeDay | null)[]>, seats: string[], days: number): AllocationRow[] {
  return Array.from({ length: days }, (_, i) => {
    const r: AllocationRow = { low: 0, medium: 0, high: 0, lookup: 0, kept: 0, saved: 0, sent: 0, lost: 0 };
    for (const s of seats) {
      const l = ledger[s]?.[i + 1];
      if (!l) continue;
      const e = (["low", "medium", "high"] as const).find((x) => x === l.effort);
      if (e) r[e] += Math.max(0, l.spent - l.refunded - l.refundLost);
      r.lookup += l.lookup;
      r.kept += Math.max(0, l.closing - l.opening);
      r.saved += l.saved;
      r.sent += l.sent;
      r.lost += l.lost;
    }
    return r;
  });
}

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

function CallsTable({ run }: { run: Run }) {
  const rows = naturalSort(Object.entries(run.compute.per_seat), ([s]) => s);
  return (
    <section>
      <h2>Per agent, whole run</h2>
      <div class="scroll"><table>
        <thead><tr><th>Agent</th><th class="num">Calls</th><th class="num">Accepted</th><th class="num">Failed</th>
          <th class="num">Retries</th><th class="num">Seconds</th><th class="num">Input tokens</th>
          <th class="num">Output tokens</th><th class="num">Reasoning tokens</th><th class="num">Cost (USD)</th></tr></thead>
        <tbody>
          {rows.map(([s, v]) => (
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
