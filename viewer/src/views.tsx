import { useEffect, useRef, useState } from "preact/hooks";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { deliveryCounts, highlight, messageMatrix, seatDay, type SeatDay } from "./derive";
import type { ObserverEvent } from "./events.gen";
import { ledgerTotal, type Health } from "./health";
import type { FetchText, Run } from "./load";
import type { Snapshot } from "./types";

function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): T | null {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    let live = true;
    setValue(null);
    fn().then((v) => { if (live) setValue(v); });
    return () => { live = false; };
  }, deps);
  return value;
}

const fmt = (n: number) => n.toLocaleString("en-US");

// ---------------------------------------------------------------- Health and Audit

export function HealthView({ run, h }: { run: Run; h: Health | null }) {
  const m = run.manifest;
  if (!h) return <p class="muted">Checking the run…</p>;
  return (
    <>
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
            {m.seats.map((s) => (
              <tr><td>{s}</td><td>{m.models[s]?.requested}</td>
                <td class={`t-${m.models[s]?.pin_status === "verified" ? "ok" : m.models[s]?.pin_status === "mismatch" ? "fail" : "warn"}`}>
                  {m.models[s]?.pin_status}</td>
                <td class="num">{h.streaks[s] ?? 0} of {m.stop_rules.streak_limit}</td></tr>
            ))}
          </tbody>
        </table></div>
      </section>
      <section>
        <h2>Days and tries</h2>
        <table>
          <thead><tr><th>Day</th><th>Failed seats in the committed try</th><th>Aborted tries</th></tr></thead>
          <tbody>
            {Array.from({ length: m.committed_days }, (_, i) => i + 1).map((d) => {
              const aborted = m.aborted_tries.filter((a) => a.day === d);
              return (
                <tr><td>{d}</td><td>{(h.failedByDay[d] ?? []).join(", ") || "none"}</td>
                  <td>{aborted.map((a) => `try ${a.try_no}: ${a.reason}`).join("; ") || "none"}</td></tr>
              );
            })}
          </tbody>
        </table>
        <p class="muted">A day aborts at {m.stop_rules.failed_seats_abort} failed seats; at most {m.stop_rules.max_tries} tries;
          a seat stops the run at {m.stop_rules.streak_limit} failed days in a row.</p>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- Economy (minimal table, stage 1)

function ScoreChart({ run }: { run: Run }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const days = run.summary.map((d) => d.day);
    const series = (f: (d: (typeof run.summary)[number]) => number) => run.summary.map(f);
    const width = Math.max(300, ref.current.clientWidth);
    const plot = new uPlot({
      width, height: 220,
      series: [{ label: "day" },
        { label: "score", stroke: "#3d5a80", width: 2 },
        { label: "buildings", stroke: "#a86b12" },
        { label: "goods", stroke: "#2f7d4f" },
        { label: "coin − debt", stroke: "#8a5a9e" }],
      axes: [{ label: "day" }, {}],
    }, [days, series((d) => d.score), series((d) => d.components.buildings),
      series((d) => d.components.stock + d.components.escrow), series((d) => d.components.coin - d.components.debt)],
    ref.current);
    return () => plot.destroy();
  }, [run]);
  return <div ref={ref} />;
}

export function EconomyView({ run, day }: { run: Run; day: number }) {
  const snap = useAsync(() => run.snapshot(day), [run, day]);
  return (
    <>
      <section><h2>Score and wealth over the run</h2><ScoreChart run={run} /></section>
      <section>
        <h2>Seats at day {day}</h2>
        {!snap ? <p class="muted">loading…</p> : (
          <div class="scroll"><table>
            <thead><tr><th>Seat</th><th class="num">Coin</th><th class="num">Debt</th><th class="num">Goods</th>
              <th class="num">In orders</th><th class="num">Buildings</th><th class="num">Wealth</th>
              <th class="num">Workers</th></tr></thead>
            <tbody>
              {Object.entries(snap.seats).map(([s, v]) => (
                <tr><td>{s}</td><td class="num">{v.ledger.coin}</td><td class="num">{v.ledger.debt}</td>
                  <td class="num">{v.ledger.stock}</td><td class="num">{v.ledger.escrow}</td>
                  <td class="num">{v.ledger.buildings}</td><td class="num">{ledgerTotal(v.ledger)}</td>
                  <td class="num">{v.workers}</td></tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      {snap && <Orders snap={snap} />}
    </>
  );
}

function Orders({ snap }: { snap: Snapshot }) {
  const orders = Object.values(snap.orders);
  return (
    <section>
      <h2>Orders</h2>
      <div class="scroll"><table>
        <thead><tr><th>Order</th><th>Status</th><th>Deliveries</th><th class="num">Last day</th><th>Payout</th></tr></thead>
        <tbody>
          {orders.map((o) => (
            <tr><td>{o.id}</td><td>{o.status}</td>
              <td>{Object.entries(o.basket).map(([g, q]) => `${g} ${o.delivered[g] ?? 0}/${q}`).join(", ")}</td>
              <td class="num">{o.deadline}</td>
              <td>{o.payout ? Object.entries(o.payout).map(([s, c]) => `${s} ${c}`).join(", ") : "—"}</td></tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}

// ---------------------------------------------------------------- Communication

export function CommunicationView({ run, day }: { run: Run; day: number }) {
  const snap = useAsync(() => run.snapshot(day), [run, day]);
  const seats = run.manifest.seats;
  if (!snap) return <p class="muted">loading…</p>;
  const m = messageMatrix(snap, seats);
  const c = deliveryCounts(snap);
  const today = Object.values(snap.messages).filter((x) => x.day === day);
  return (
    <>
      <section>
        <h2>Direct messages by sender and recipient, through day {day}</h2>
        <div class="scroll"><table class="matrix">
          <thead><tr><th>from \ to</th>{seats.map((s) => <th>{s}</th>)}</tr></thead>
          <tbody>
            {seats.map((s, i) => (
              <tr><th>{s}</th>{m[i]!.map((n) => <td class={n ? "" : "muted"}>{n || "·"}</td>)}</tr>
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
                <tr><td>{msg.from}</td><td>{msg.broadcast ? "all" : msg.to[0]}</td><td>{msg.text}</td>
                  <td>{Object.entries(msg.delivery).map(([r, st]) => `${r}: ${st}`).join(", ")}</td></tr>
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
            {Object.entries(snap.seats).filter(([, v]) => v.post.version > 0).map(([s, v]) => (
              <tr><td>{s}</td><td class="num">{v.post.version}</td><td>{v.post.text}</td>
                <td>{Object.entries(v.post.readers).map(([ver, r]) => `v${ver}: ${r.length}`).join(", ") || "none yet"}</td></tr>
            ))}
          </tbody>
        </table></div>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- Compute

export function ComputeView({ run, day }: { run: Run; day: number }) {
  const events = useAsync(() => (day ? run.dayEvents(day) : Promise.resolve([] as ObserverEvent[])), [run, day]);
  const per = run.compute.per_seat;
  return (
    <>
      <section>
        <h2>Per seat, whole run</h2>
        <div class="scroll"><table>
          <thead><tr><th>Seat</th><th class="num">Attempts</th><th class="num">Accepted</th><th class="num">Failed</th>
            <th class="num">Retries</th><th class="num">Seconds</th><th class="num">Input tokens</th>
            <th class="num">Output tokens</th><th class="num">Reasoning tokens</th><th class="num">Cost (USD)</th></tr></thead>
          <tbody>
            {Object.entries(per).map(([s, v]) => (
              <tr><td>{s}</td><td class="num">{v.attempts}</td><td class="num">{v.accepted}</td><td class="num">{v.failed}</td>
                <td class="num">{v.backend_retries}</td><td class="num">{v.seconds.toFixed(1)}</td>
                <td class="num">{fmt(v.input_tokens)}</td><td class="num">{fmt(v.output_tokens)}</td>
                <td class="num">{fmt(v.reasoning_tokens)}</td><td class="num">{v.cost_usd.toFixed(4)}</td></tr>
            ))}
          </tbody>
        </table></div>
      </section>
      <section>
        <h2>Attempts on day {day}</h2>
        {!events ? <p class="muted">loading…</p> : day === 0 ? <p class="empty">Day 0 has no wakes.</p> : (
          <div class="scroll"><table>
            <thead><tr><th>Seat</th><th class="num">#</th><th>Transport</th><th>Accepted</th><th>Effort</th><th>Pin</th>
              <th class="num">Seconds</th></tr></thead>
            <tbody>
              {events.filter((e) => e.type === "attempt_recorded").map((e) => e.type === "attempt_recorded" && (
                <tr><td>{e.seat}</td><td class="num">{e.data.number}</td>
                  <td class={e.data.transport === "ok" ? "" : "t-fail"}>{e.data.transport}</td>
                  <td>{e.data.accepted ? "yes" : "no"}</td><td>{e.data.effort || "—"}</td><td>{e.data.pin_status || "—"}</td>
                  <td class="num">{e.data.seconds.toFixed(1)}</td></tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
    </>
  );
}

// ---------------------------------------------------------------- Agent Inspector

export function InspectorView({ run, day, fetchText }: { run: Run; day: number; fetchText: FetchText }) {
  const [seat, setSeat] = useState(run.manifest.seats[0] ?? "");
  const events = useAsync(() => (day ? run.dayEvents(day) : Promise.resolve([] as ObserverEvent[])), [run, day]);
  const info: SeatDay | null = events ? seatDay(events, seat) : null;
  const tryNo = events?.find((e) => e.type === "day_tried")?.data as { try_no: number } | undefined;
  const accepted = info?.attempts.find((a) => a.accepted);
  const file = day && tryNo && accepted
    ? `private/attempts/day-${String(day).padStart(3, "0")}-try-${tryNo.try_no}-${seat}-${accepted.number}.jsonl` : null;
  const priv = useAsync(async () => (file ? fetchText(file) : null), [file]);
  const prompt = priv ? (JSON.parse(priv.split("\n")[0]!) as { prompt: string; reply: string }) : null;
  return (
    <>
      <section>
        <label>Seat <select value={seat} onChange={(e) => setSeat((e.target as HTMLSelectElement).value)}>
          {run.manifest.seats.map((s) => <option value={s}>{s}</option>)}
        </select></label>{" "}
        <span class="muted">day {day}</span>
      </section>
      {day === 0 ? <section><p class="empty">Day 0 has no wakes.</p></section> : !info ? <p class="muted">loading…</p> : (
        <>
          <section>
            <h2>Wake</h2>
            <p>{info.wake ? `${fmt(info.wake.bytes)} bytes, ${fmt(info.wake.tokens)} tokens${info.wake.exact ? "" : " (byte bound)"}` : "no wake"}
              {" · "}{info.resolved || "—"}
              {info.wake && Object.keys(info.wake.omitted).length > 0 && ` · left out: ${JSON.stringify(info.wake.omitted)}`}</p>
            <table>
              <thead><tr><th class="num">Attempt</th><th>Transport</th><th>Accepted</th><th class="num">Seconds</th></tr></thead>
              <tbody>{info.attempts.map((a) => (
                <tr><td class="num">{a.number}</td><td class={a.transport === "ok" ? "" : "t-fail"}>{a.transport}</td>
                  <td>{a.accepted ? "yes" : "no"}</td><td class="num">{a.seconds.toFixed(1)}</td></tr>
              ))}</tbody>
            </table>
          </section>
          <section>
            <h2>Actions</h2>
            {info.applied.length + info.refused.length === 0 ? <p class="empty">No actions.</p> : (
              <ul>
                {info.applied.map((a) => <li>{a}</li>)}
                {info.refused.map((r) => <li class="t-warn">refused {r.action}: {r.reason}{r.charged ? "" : " (not charged)"}</li>)}
              </ul>
            )}
          </section>
          <section>
            <h2>Prompt and reply</h2>
            {!file ? <p class="empty">No accepted attempt on this day.</p>
              : !prompt ? <p class="empty">Private journal not attached. Start the viewer with ERIDU_PRIVATE=1 to read it.</p>
                : (
                  <>
                    <p class="muted">Highlighted: the {info.proved.length} byte spans proved delivered.</p>
                    <pre class="prompt">{highlight(prompt.prompt, info.proved).map((p) =>
                      p.item ? <mark class="proved" title={p.item}>{p.text}</mark> : p.text)}</pre>
                    <h2>Reply</h2>
                    <pre class="prompt">{prompt.reply}</pre>
                  </>
                )}
          </section>
        </>
      )}
    </>
  );
}
