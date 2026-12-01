import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { deliveryCounts, highlight, messageMatrix, seatDay, type SeatDay } from "./derive";
import type { ObserverEvent } from "./events.gen";
import { ledgerTotal, type Health, type Status } from "./health";
import { naturalCompare, naturalSort, type FetchText, type Run } from "./load";
import { loadAll, type RunData } from "./story";
import type { SeatSnapshot, Snapshot } from "./types";

function useAsync<T>(fn: () => Promise<T>, deps: unknown[], initial?: T | null): T | null {
  const [value, setValue] = useState<T | null>(initial ?? null);
  useEffect(() => {
    let live = true;
    if (initial !== undefined) setValue(initial);
    else setValue(null);
    fn().then((v) => { if (live) setValue(v); });
    return () => { live = false; };
  }, deps);
  return value;
}

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

// ---------------------------------------------------------------- Health and Audit

export function HealthView({ run, h }: { run: Run; h: Health | null }) {
  const m = run.manifest;
  const [expandDays, setExpandDays] = useState(false);
  if (!h) return <p class="muted">Checking the run…</p>;

  const seats = naturalSort(m.seats);
  const count = (s: Status) => h.items.filter((i) => i.status === s).length;
  const okCount = count("ok"), warnCount = count("warn"), unprovedCount = count("unproved"), failCount = count("fail");
  const statusLabel = h.status === "ok" ? "Verified" : h.status === "warn" ? "Warnings" : h.status === "unproved" ? "Unproved" : "Integrity Failed";

  const allDays = Array.from({ length: m.committed_days }, (_, i) => i + 1);
  const issueDays = allDays.filter((d) => (h.failedByDay[d]?.length ?? 0) > 0 || m.aborted_tries.some((a) => a.day === d));
  const shownDays = expandDays ? allDays : issueDays;

  return (
    <>
      <section class={`audit-summary status-${h.status}`}>
        <div class="audit-summary-head">
          <div class="audit-badge-wrap">
            <span class={`audit-pill s-${h.status}`}>{statusLabel}</span>
            <span class="audit-meta">
              Contract v{m.contract} · Seed <code>{m.seed}</code> · N={m.n} · {m.committed_days}/{m.days} days
            </span>
          </div>
          <div class="audit-counts">
            <span class="t-ok"><b>{okCount}</b> ok</span>
            {warnCount > 0 && <span class="t-warn"><b>{warnCount}</b> warn</span>}
            {unprovedCount > 0 && <span class="t-unproved"><b>{unprovedCount}</b> unproved</span>}
            {failCount > 0 && <span class="t-fail"><b>{failCount}</b> failed</span>}
            <span class="muted"><b>{fmt(run.delivery.proved_items)}</b> proved items</span>
          </div>
        </div>
      </section>
      <section>
        <h2>Integrity</h2>
        <table>
          <thead><tr><th>Check</th><th>Status</th><th>Detail</th></tr></thead>
          <tbody>
            {h.items.map((i) => (
              <tr><td>{i.label}</td><td class={`t-${i.status}`}>{i.status}</td><td>{i.detail}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <h2>Channels</h2>
        <div class="scroll"><table>
          <thead><tr><th>Channel</th><th class="num">Absence checks run</th><th class="num">Expected</th>
            <th class="num">Leaks</th><th>Delivery states</th></tr></thead>
          <tbody>
            {(["messages", "broadcasts", "posts", "notes"] as const).map((c) => {
              const a = run.delivery[c];
              return (
                <tr><td>{c}</td><td class="num">{fmt(a.absence_checks_run)}</td>
                  <td class="num">{fmt(a.absence_checks_expected)}</td><td class="num">{a.leaks}</td>
                  <td>{Object.entries(a.states).map(([k, v]) => `${k} ${v}`).join(", ") || "—"}</td></tr>
              );
            })}
          </tbody>
        </table></div>
        <p class="muted">{fmt(run.delivery.proved_items)} items proved by their bytes in the recipient's prompt
          ({fmt(run.delivery.span_checks)} span checks).</p>
      </section>
      <section>
        <h2>Seats, pins and streaks</h2>
        <div class="scroll"><table>
          <thead><tr><th>Seat</th><th>Requested model</th><th>Pin</th><th class="num">Failed days in a row</th></tr></thead>
          <tbody>
            {seats.map((s) => (
              <tr><td>{s}</td><td>{m.models[s]?.requested}</td>
                <td class={`t-${m.models[s]?.pin_status === "verified" ? "ok" : m.models[s]?.pin_status === "mismatch" ? "fail" : "warn"}`}>
                  {m.models[s]?.pin_status}</td>
                <td class="num">{h.streaks[s] ?? 0} of {m.stop_rules.streak_limit}</td></tr>
            ))}
          </tbody>
        </table></div>
      </section>
      <section>
        <div class="section-head">
          <h2>Days and tries</h2>
          {allDays.length > 0 && (
            <button type="button" class="chip" onClick={() => setExpandDays(!expandDays)}>
              {expandDays ? `Collapse to issues only (${issueDays.length})` : `Expand all ${allDays.length} days`}
            </button>
          )}
        </div>
        {shownDays.length === 0 ? (
          <p class="t-ok">All {allDays.length} committed days succeeded with 0 failed seats and 0 aborted tries.</p>
        ) : (
          <table>
            <thead><tr><th>Day</th><th>Failed seats in the committed try</th><th>Aborted tries</th></tr></thead>
            <tbody>
              {shownDays.map((d) => {
                const aborted = m.aborted_tries.filter((a) => a.day === d);
                const failedSeats = naturalSort(h.failedByDay[d] ?? []);
                return (
                  <tr class={failedSeats.length || aborted.length ? "row-issue" : ""}>
                    <td>{d}</td>
                    <td class={failedSeats.length ? "t-fail" : "muted"}>{failedSeats.join(", ") || "none"}</td>
                    <td class={aborted.length ? "t-warn" : "muted"}>{aborted.map((a) => `try ${a.try_no}: ${a.reason}`).join("; ") || "none"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p class="muted">A day aborts at {m.stop_rules.failed_seats_abort} failed seats; at most {m.stop_rules.max_tries} tries;
          a seat stops the run at {m.stop_rules.streak_limit} failed days in a row.</p>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- Economy

export interface EconomyKpis {
  score: number;
  perAgent: number;
  dailyGrowthPct: number | null;
  monumentsBuilt: number;
  monumentsActive: number;
  failedFiringRatePct: number | null;
  totalFirings: number;
  refusedFirings: number;
  computeSurplus: number | null;
}

export type SeatSortKey = "seat" | "coin" | "debt" | "stock" | "escrow" | "buildings" | "wealth" | "workers";
export type OrderSortKey = "id" | "status" | "deadline" | "payout";

/** Pure Economy seat-table sorting helper (natural order for seat name; numeric for metrics). */
export function sortSeatRows(
  rows: readonly [string, SeatSnapshot][],
  key: SeatSortKey,
  dir: "asc" | "desc",
): [string, SeatSnapshot][] {
  const mult = dir === "asc" ? 1 : -1;
  return [...rows].sort(([sa, a], [sb, b]) => {
    if (key === "seat") return naturalCompare(sa, sb) * mult;
    const va = key === "wealth" ? ledgerTotal(a.ledger) : key === "workers" ? a.workers : a.ledger[key];
    const vb = key === "wealth" ? ledgerTotal(b.ledger) : key === "workers" ? b.workers : b.ledger[key];
    return (va - vb) * mult || naturalCompare(sa, sb);
  });
}

/** Pure KPI derivation for the Economy top summary strip (truthful over exported facts only). */
export function economyKpis(run: Run, snap: Snapshot | null, data: RunData | null, day: number): EconomyKpis {
  const byDay = new Map(run.summary.map((d) => [d.day, d]));
  const todaySum = byDay.get(day);
  const prevSum = day > 0 ? byDay.get(day - 1) : undefined;
  const score = snap?.score ?? todaySum?.score ?? run.manifest.score ?? 0;
  const n = Math.max(1, run.manifest.n || run.manifest.seats.length || 1);
  const perAgent = score / n;

  const curW = todaySum?.score ?? snap?.score;
  const prevW = prevSum?.score;
  const dailyGrowthPct = curW !== undefined && prevW !== undefined && prevW > 0
    ? ((curW - prevW) / prevW) * 100
    : null;

  const monumentsBuilt = snap?.monuments?.built.length ?? 0;
  const monumentsActive = snap?.monuments ? Object.keys(snap.monuments.projects).length : 0;

  let totalFirings = 0, refusedFirings = 0;
  if (data) {
    const limit = Math.min(day, data.summary.firings.length - 1);
    for (let d = 1; d <= limit; d++) {
      for (const f of data.summary.firings[d] ?? []) {
        totalFirings++;
        if (f.outcome === "refused") refusedFirings++;
      }
    }
  }
  const failedFiringRatePct = totalFirings > 0 ? (refusedFirings / totalFirings) * 100 : null;
  const computeSurplus = snap?.compute_surplus ?? todaySum?.compute_surplus ?? run.manifest.compute_surplus ?? null;

  return { score, perAgent, dailyGrowthPct, monumentsBuilt, monumentsActive, failedFiringRatePct, totalFirings, refusedFirings, computeSurplus };
}

function ScoreChart({ run, logScale }: { run: Run; logScale: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const sorted = [...run.summary].sort((a, b) => a.day - b.day);
    const days = sorted.map((d) => d.day);
    const series = (f: (d: (typeof sorted)[number]) => number) => sorted.map((d) => {
      const v = f(d);
      return logScale ? (v > 0 ? v : null) : v;
    });
    const width = Math.max(300, ref.current.clientWidth);
    const hasSurplus = sorted.some((d) => d.compute_surplus !== undefined);
    const plotSeries: uPlot.Series[] = [
      { label: "Day", value: (_, v) => (v == null ? "—" : `Day ${v}`) },
      { label: "score", stroke: "#3d5a80", width: 2.2 },
      { label: "buildings", stroke: "#a86b12", width: 1.5 },
      { label: "goods", stroke: "#2f7d4f", width: 1.5 },
      { label: "coin − debt", stroke: "#8a5a9e", width: 1.5 },
    ];
    const data: uPlot.AlignedData = [
      days,
      series((d) => d.score),
      series((d) => d.components.buildings),
      series((d) => d.components.stock + d.components.escrow),
      series((d) => d.components.coin - d.components.debt),
    ];
    if (hasSurplus) {
      plotSeries.push({ label: "compute surplus", stroke: "#d97706", dash: [4, 4], width: 1.5 });
      data.push(series((d) => d.compute_surplus ?? 0));
    }
    const canLog = logScale && data.slice(1).some((arr) => (arr as (number | null)[]).some((v) => v !== null && v > 0));
    const plot = new uPlot({
      width,
      height: 240,
      scales: {
        x: { time: false },
        y: canLog ? { distr: 3, log: 10 } : { distr: 1 },
      },
      series: plotSeries,
      axes: [
        { label: "Day", incrs: [1, 2, 5, 10, 20, 25, 50], values: (_, vals) => vals.map((v) => `${Math.round(v)}`) },
        { size: 64, values: (_, vals) => vals.map((v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(v >= 1e4 ? 0 : 1)}k` : `${Math.round(v)}`)) },
      ],
    }, data, ref.current);
    return () => plot.destroy();
  }, [run, logScale]);
  return <div ref={ref} />;
}

export function EconomyView({ run, day }: { run: Run; day: number }) {
  const snap = useAsync(() => run.snapshot(day), [run, day], run.peekSnapshot(day) ?? null);
  const [data, setData] = useState<RunData | null>(null);
  const [logScale, setLogScale] = useState(false);
  const [seatSort, setSeatSort] = useState<{ key: SeatSortKey; dir: "asc" | "desc" }>({ key: "seat", dir: "asc" });
  useEffect(() => { let live = true; loadAll(run).then((d) => live && setData(d), () => undefined); return () => { live = false; }; }, [run]);

  const kpis = useMemo(() => economyKpis(run, snap, data, day), [run, snap, data, day]);
  const seatRows = useMemo(
    () => (snap ? sortSeatRows(Object.entries(snap.seats), seatSort.key, seatSort.dir) : []),
    [snap, seatSort],
  );
  const tops = useMemo(() => {
    const m = { coin: 0, stock: 0, escrow: 0, buildings: 0, wealth: 0, workers: 0 };
    for (const [, v] of seatRows) {
      m.coin = Math.max(m.coin, v.ledger.coin);
      m.stock = Math.max(m.stock, v.ledger.stock);
      m.escrow = Math.max(m.escrow, v.ledger.escrow);
      m.buildings = Math.max(m.buildings, v.ledger.buildings);
      m.wealth = Math.max(m.wealth, ledgerTotal(v.ledger));
      m.workers = Math.max(m.workers, v.workers);
    }
    return m;
  }, [seatRows]);

  const clickSeatSort = (key: SeatSortKey) => {
    setSeatSort((cur) => cur.key === key
      ? { key, dir: cur.dir === "desc" ? "asc" : "desc" }
      : { key, dir: key === "seat" ? "asc" : "desc" });
  };
  const sortMark = (key: SeatSortKey) => (seatSort.key === key ? (seatSort.dir === "asc" ? " ▴" : " ▾") : "");

  return (
    <>
      <section class="kpi-strip" aria-label="Economy summary">
        <div class="kpi-card">
          <span class="kpi-label">Score (Day {day})</span>
          <b class="kpi-val">{fmt(kpis.score)}</b>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Per-Agent</span>
          <b class="kpi-val">{fmt(kpis.perAgent)}</b>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Daily Growth</span>
          <b class={`kpi-val${kpis.dailyGrowthPct !== null ? (kpis.dailyGrowthPct >= 0 ? " t-ok" : " t-fail") : ""}`}>
            {kpis.dailyGrowthPct === null ? "—" : `${kpis.dailyGrowthPct >= 0 ? "+" : ""}${kpis.dailyGrowthPct.toFixed(1)}%`}
          </b>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Monuments</span>
          <b class="kpi-val">
            {kpis.monumentsBuilt}
            {kpis.monumentsActive > 0 && <span class="kpi-sub"> (+{kpis.monumentsActive} active)</span>}
          </b>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Failed Firing Rate</span>
          <b class={`kpi-val${(kpis.failedFiringRatePct ?? 0) > 10 ? " t-fail" : (kpis.failedFiringRatePct ?? 0) > 0 ? " t-warn" : ""}`}
            title={`${kpis.refusedFirings} refused of ${kpis.totalFirings} policy firings through day ${day}`}>
            {kpis.failedFiringRatePct === null ? "—" : `${kpis.failedFiringRatePct.toFixed(1)}%`}
          </b>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Compute Surplus</span>
          <b class="kpi-val">{kpis.computeSurplus === null ? "—" : `${fmt(kpis.computeSurplus)} cr`}</b>
        </div>
      </section>

      <section>
        <div class="section-head">
          <h2>Score and wealth over the run</h2>
          <div class="scale-toggle" role="group" aria-label="Y-axis scale">
            <button type="button" aria-pressed={!logScale} onClick={() => setLogScale(false)}>Linear</button>
            <button type="button" aria-pressed={logScale} onClick={() => setLogScale(true)}>Log</button>
          </div>
        </div>
        <ScoreChart run={run} logScale={logScale} />
      </section>

      <section>
        <h2>Seats at day {day} <span class="muted small">click any header to sort</span></h2>
        {!snap ? <p class="muted">loading…</p> : (
          <div class="scroll"><table>
            <thead><tr>
              <th class="sortable" onClick={() => clickSeatSort("seat")}>Seat{sortMark("seat")}</th>
              <th class="num sortable" onClick={() => clickSeatSort("coin")}>Coin{sortMark("coin")}</th>
              <th class="num sortable" onClick={() => clickSeatSort("debt")}>Debt{sortMark("debt")}</th>
              <th class="num sortable" onClick={() => clickSeatSort("stock")}>Goods{sortMark("stock")}</th>
              <th class="num sortable" onClick={() => clickSeatSort("escrow")}>In orders{sortMark("escrow")}</th>
              <th class="num sortable" onClick={() => clickSeatSort("buildings")}>Buildings{sortMark("buildings")}</th>
              <th class="num sortable" onClick={() => clickSeatSort("wealth")}>Wealth{sortMark("wealth")}</th>
              <th class="num sortable" onClick={() => clickSeatSort("workers")}>Workers{sortMark("workers")}</th>
            </tr></thead>
            <tbody>
              {seatRows.map(([s, v]) => {
                const w = ledgerTotal(v.ledger);
                return (
                  <tr>
                    <td><b>{s}</b></td>
                    <td class={`num${tops.coin > 0 && v.ledger.coin === tops.coin ? " top-cell" : ""}`}>{fmt(v.ledger.coin)}</td>
                    <td class="num">{fmt(v.ledger.debt)}</td>
                    <td class={`num${tops.stock > 0 && v.ledger.stock === tops.stock ? " top-cell" : ""}`}>{fmt(v.ledger.stock)}</td>
                    <td class={`num${tops.escrow > 0 && v.ledger.escrow === tops.escrow ? " top-cell" : ""}`}>{fmt(v.ledger.escrow)}</td>
                    <td class={`num${tops.buildings > 0 && v.ledger.buildings === tops.buildings ? " top-cell" : ""}`}>{fmt(v.ledger.buildings)}</td>
                    <td class={`num${tops.wealth > 0 && w === tops.wealth ? " top-cell" : ""}`}><b>{fmt(w)}</b></td>
                    <td class={`num${tops.workers > 0 && v.workers === tops.workers ? " top-cell" : ""}`}>{v.workers}</td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        )}
      </section>
      {snap && <Orders snap={snap} />}
    </>
  );
}

function Orders({ snap }: { snap: Snapshot }) {
  const [sort, setSort] = useState<{ key: OrderSortKey; dir: "asc" | "desc" }>({ key: "id", dir: "asc" });
  const payoutTotal = (p: Record<string, number> | undefined) => (p ? Object.values(p).reduce((a, b) => a + b, 0) : 0);
  const orders = useMemo(() => {
    const mult = sort.dir === "asc" ? 1 : -1;
    return [...Object.values(snap.orders)].sort((a, b) => {
      if (sort.key === "id") return naturalCompare(a.id, b.id) * mult;
      if (sort.key === "status") return a.status.localeCompare(b.status) * mult || naturalCompare(a.id, b.id);
      if (sort.key === "deadline") return (a.deadline - b.deadline) * mult || naturalCompare(a.id, b.id);
      return (payoutTotal(a.payout) - payoutTotal(b.payout)) * mult || naturalCompare(a.id, b.id);
    });
  }, [snap.orders, sort]);

  const clickSort = (key: OrderSortKey) => {
    setSort((cur) => cur.key === key
      ? { key, dir: cur.dir === "desc" ? "asc" : "desc" }
      : { key, dir: key === "id" || key === "status" ? "asc" : "desc" });
  };
  const mark = (key: OrderSortKey) => (sort.key === key ? (sort.dir === "asc" ? " ▴" : " ▾") : "");

  return (
    <section>
      <h2>Castle orders <span class="muted small">click header to sort</span></h2>
      <div class="scroll"><table>
        <thead><tr>
          <th class="sortable" onClick={() => clickSort("id")}>Order{mark("id")}</th>
          <th class="sortable" onClick={() => clickSort("status")}>Status{mark("status")}</th>
          <th>Deliveries</th>
          <th class="num sortable" onClick={() => clickSort("deadline")}>Last day{mark("deadline")}</th>
          <th class="sortable" onClick={() => clickSort("payout")}>Payout{mark("payout")}</th>
        </tr></thead>
        <tbody>
          {orders.map((o) => (
            <tr><td>{o.id}</td><td>{o.status}</td>
              <td>{Object.entries(o.basket).map(([g, q]) => `${g} ${o.delivered[g] ?? 0}/${q}`).join(", ")}</td>
              <td class="num">{o.deadline}</td>
              <td>{o.payout ? naturalSort(Object.entries(o.payout), ([s]) => s).map(([s, c]) => `${s} ${c}`).join(", ") : "—"}</td></tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}

// ---------------------------------------------------------------- Communication

export function CommunicationView({ run, day }: { run: Run; day: number }) {
  const snap = useAsync(() => run.snapshot(day), [run, day], run.peekSnapshot(day) ?? null);
  const seats = useMemo(() => naturalSort(run.manifest.seats), [run.manifest.seats]);
  if (!snap) return <p class="muted">loading…</p>;
  const m = messageMatrix(snap, seats);
  const maxMsg = Math.max(1, ...m.flat());
  const c = deliveryCounts(snap);
  const today = naturalSort(Object.values(snap.messages).filter((x) => x.day === day), (x) => x.id);
  const posts = naturalSort(Object.entries(snap.seats).filter(([, v]) => v.post.version > 0), ([s]) => s);
  return (
    <>
      <section>
        <h2>Direct messages by sender and recipient, through day {day}</h2>
        <div class="scroll"><table class="matrix">
          <thead><tr><th>from \ to</th>{seats.map((s) => <th>{s}</th>)}</tr></thead>
          <tbody>
            {seats.map((s, i) => (
              <tr>
                <th>{s}</th>
                {m[i]!.map((n, j) => {
                  const pct = n > 0 ? Math.round(14 + 68 * Math.sqrt(n / maxMsg)) : 0;
                  return (
                    <td class={n ? "heat" : "muted"} style={n ? `--heat:${pct}%` : undefined}
                      title={n ? `${s} → ${seats[j]}: ${n} direct message${n === 1 ? "" : "s"}` : `${s} → ${seats[j]}: 0`}>
                      {n || "·"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table></div>
        <p class="muted">Delivery (shown means the text was proved in the recipient's prompt): direct {c.direct.shown} shown,{" "}
          {c.direct.queued} queued, {c.direct.expired} expired, {c.direct.gameEnded} game ended; broadcasts{" "}
          {c.broadcast.shown} shown, {c.broadcast.notShown} not shown, {c.broadcast.gameEnded} game ended.</p>
      </section>
      <section>
        <h2>Messages sent on day {day}</h2>
        {today.length === 0 ? <p class="empty">None.</p> : (
          <div class="scroll"><table>
            <thead><tr><th>From</th><th>To</th><th>Text</th><th>Delivery</th></tr></thead>
            <tbody>
              {today.map((msg) => (
                <tr><td>{msg.from}</td><td>{msg.broadcast ? "all" : naturalSort(msg.to).join(", ")}</td><td>{msg.text}</td>
                  <td>{naturalSort(Object.entries(msg.delivery), ([r]) => r).map(([r, st]) => `${r}: ${st}`).join(", ")}</td></tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      <section>
        <h2>Posts at day {day}</h2>
        <div class="scroll"><table>
          <thead><tr><th>Seat</th><th class="num">Version</th><th>Text</th><th>Proved readers by version</th></tr></thead>
          <tbody>
            {posts.map(([s, v]) => (
              <tr><td>{s}</td><td class="num">{v.post.version}</td><td>{v.post.text}</td>
                <td>{Object.entries(v.post.readers).sort(([a], [b]) => naturalCompare(a, b)).map(([ver, r]) => `v${ver}: ${r.length}`).join(", ") || "none yet"}</td></tr>
            ))}
          </tbody>
        </table></div>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- Agent Inspector (Two-Column Layout)

/** Pretty-format a JSON reply string when valid JSON, otherwise return raw text. */
export function formatReplyText(raw: string): { formatted: string; isJson: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) return { formatted: "", isJson: false };
  try {
    const parsed = JSON.parse(trimmed);
    return { formatted: JSON.stringify(parsed, null, 2), isJson: true };
  } catch {
    return { formatted: raw, isJson: false };
  }
}

export function InspectorView({ run, day, fetchText, initialSeat }: {
  run: Run; day: number; fetchText: FetchText; initialSeat?: string | null;
}) {
  const seats = useMemo(() => naturalSort(run.manifest.seats), [run.manifest.seats]);
  const [seat, setSeat] = useState(initialSeat && seats.includes(initialSeat) ? initialSeat : (seats[0] ?? ""));
  useEffect(() => {
    if (initialSeat && seats.includes(initialSeat)) setSeat(initialSeat);
  }, [initialSeat, seats]);

  const events = useAsync(() => (day ? run.dayEvents(day) : Promise.resolve([] as ObserverEvent[])), [run, day]);
  const info: SeatDay | null = events ? seatDay(events, seat) : null;
  const tryNo = events?.find((e) => e.type === "day_tried")?.data as { try_no: number } | undefined;
  const accepted = info?.attempts.find((a) => a.accepted);
  const file = day && tryNo && accepted
    ? `private/attempts/day-${String(day).padStart(3, "0")}-try-${tryNo.try_no}-${seat}-${accepted.number}.jsonl` : null;
  const priv = useAsync(async () => (file ? fetchText(file) : null), [file]);
  const prompt = priv ? (JSON.parse(priv.split("\n")[0]!) as { prompt: string; reply: string }) : null;
  const replyFmt = useMemo(() => (prompt ? formatReplyText(prompt.reply) : null), [prompt]);

  return (
    <div class="inspector-layout">
      <div class="inspector-col-left">
        <section class="inspector-picker">
          <label>Agent <select value={seat} onChange={(e) => setSeat((e.target as HTMLSelectElement).value)}>
            {seats.map((s) => <option value={s}>{s}</option>)}
          </select></label>
          <span class="muted">Day {day}</span>
        </section>

        {day === 0 ? <section><p class="empty">Day 0 has no wakes.</p></section> : !info ? <p class="muted">loading…</p> : (
          <>
            <section>
              <h2>Wake & Attempts</h2>
              <p class="small">
                {info.wake ? `${fmt(info.wake.bytes)} bytes · ${fmt(info.wake.tokens)} tokens${info.wake.exact ? "" : " (byte bound)"}` : "no wake"}
                {" · "}<b>{info.resolved || "—"}</b>
              </p>
              {info.wake && Object.keys(info.wake.omitted).length > 0 && (
                <p class="small t-warn">Omitted: {JSON.stringify(info.wake.omitted)}</p>
              )}
              {info.attempts.length > 0 && (
                <table>
                  <thead><tr><th class="num">#</th><th>Transport</th><th>Accepted</th><th>Effort</th><th class="num">Sec</th></tr></thead>
                  <tbody>{info.attempts.map((a) => (
                    <tr><td class="num">{a.number}</td><td class={a.transport === "ok" ? "t-ok" : "t-fail"}>{a.transport}</td>
                      <td>{a.accepted ? "yes" : "no"}</td><td>{a.effort || "—"}</td><td class="num">{a.seconds.toFixed(1)}</td></tr>
                  ))}</tbody>
                </table>
              )}
            </section>

            <section>
              <h2>Actions & Refusals <span class="muted small">{info.applied.length} applied · {info.refused.length} refused</span></h2>
              {info.applied.length + info.refused.length === 0 ? <p class="empty">No actions on day {day}.</p> : (
                <ul class="inspector-acts">
                  {info.applied.map((a) => <li class="ins-ok">{a}</li>)}
                  {info.refused.map((r) => (
                    <li class="ins-ref"><b>REFUSED</b> {r.action}: {r.reason}{r.charged ? "" : " (not charged)"}</li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>

      <div class="inspector-col-right">
        {day === 0 ? (
          <section><p class="empty">Select day 1 or later to inspect replies and proved prompt spans.</p></section>
        ) : !info ? null : !file ? (
          <section><h2>Reply & Prompt</h2><p class="empty">No accepted attempt on day {day}.</p></section>
        ) : !prompt ? (
          <section><h2>Reply & Prompt</h2><p class="empty">Private journal not attached. Start the viewer with ERIDU_PRIVATE=1 to read it.</p></section>
        ) : (
          <>
            <section>
              <div class="section-head">
                <h2>Reply {replyFmt?.isJson && <span class="prog-pill cross">JSON</span>}</h2>
                <span class="muted small">{fmt(prompt.reply.length)} chars</span>
              </div>
              <pre class="prompt reply-pre">{replyFmt?.formatted}</pre>
            </section>
            <section>
              <details class="prompt-details">
                <summary>
                  <b>Prompt & Proved Delivery Spans</b>
                  <span class="muted small"> ({info.proved.length} proved byte span{info.proved.length === 1 ? "" : "s"})</span>
                </summary>
                <pre class="prompt">{highlight(prompt.prompt, info.proved).map((p) =>
                  p.item ? <mark class="proved" title={p.item}>{p.text}</mark> : p.text)}</pre>
              </details>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
