import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ObserverEvent } from "../events.gen";
import type { Run } from "../load";
import type { Snapshot } from "../types";
import { buildNetwork, cellText, layered, ownerOf, ROLE_TEXT, STRUCTURE, type EdgeKind, type Mode, type NetNode } from "./graph";
import { pointsOf, summarize, trace, type Cell, type Link, type Summary } from "./summary";
import "./network.css";

const EDGE_LABEL: Record<EdgeKind, string> = {
  uses: "signal drives policy", composite: "signal combines signal", watches: "watches a seat's flag or listing",
  listens: "listens for tagged messages", tether: "can wake this sleeper (armed wake rule)",
  adopted: "adopted from", "auto-gift": "policy gift (reference value)", fill: "request filled by policy (reference value)",
  "policy-message": "policy message (shown)", talk: "manual message (shown)",
  unproved: "message not shown yet, or never (queued, expired, ended)", compute: "compute credits sent",
  "compute-returned": "compute credits returned (no room)", "wake-policy": "a policy's message woke the sleeper",
  "wake-manual": "a manual message woke the sleeper", "wake-signal": "its own rising signal woke the seat",
};
const GROUPS: { name: string; kinds: EdgeKind[] }[] = [
  { name: "Structure", kinds: ["uses", "composite", "watches", "listens", "adopted"] },
  { name: "Automation", kinds: ["auto-gift", "fill", "policy-message", "unproved"] },
  { name: "Wakes", kinds: ["wake-policy", "wake-manual", "wake-signal", "tether"] },
  { name: "Compute", kinds: ["compute", "compute-returned"] },
  { name: "Talk", kinds: ["talk", "unproved"] },
];
const CELLS: Cell[] = ["awake", "asleep", "woke-scheduled", "woke-signal", "woke-policy-message", "woke-manual-message", "failed"];

interface Data { snaps: Snapshot[]; summary: Summary }
const cache = new WeakMap<Run, Promise<Data>>();

/** Every snapshot and event file, fetched in parallel once per run, and the run summary built once from them. */
function loadAll(run: Run): Promise<Data> {
  let p = cache.get(run);
  if (!p) {
    const last = run.manifest.committed_days;
    p = Promise.all([
      Promise.all(Array.from({ length: last + 1 }, (_, d) => run.snapshot(d))),
      Promise.all(Array.from({ length: last }, (_, d) => run.dayEvents(d + 1))),
    ]).then(([snaps, ev]) => {
      const events: ObserverEvent[][] = [[], ...ev];
      const summary = summarize(run.manifest.seats, snaps, events, run.manifest.reference_prices);
      run.dropEvents();                         // the summary holds what the network needs; other views refetch a day
      return { snaps, summary };
    });
    cache.set(run, p);
  }
  return p;
}

/** A quadratic curve that bends to the left of its direction (so a reverse pair bends apart), ending at the node's rim. */
function curve(a: NetNode, b: NetNode, bend: number) {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const cx = mx - (dy / len) * bend, cy = my + (dx / len) * bend;
  const ex = b.x - cx, ey = b.y - cy, el = Math.hypot(ex, ey) || 1;
  const tx = b.x - (ex / el) * (b.r + 2), ty = b.y - (ey / el) * (b.r + 2);
  return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)}`;
}
const BEND: Partial<Record<EdgeKind, number>> = { compute: 34, "compute-returned": 40, talk: 14, "wake-policy": 24,
  "wake-manual": 28, tether: 20, "policy-message": 18, "auto-gift": 10, fill: 12, adopted: 46 };

export function NetworkView({ run, day, onDay }: { run: Run; day: number; onDay: (d: number) => void }) {
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => { let live = true; loadAll(run).then((d) => live && setData(d)); return () => { live = false; }; }, [run]);
  const n = run.manifest.seats.length;
  const [mode, setMode] = useState<Mode>(n > 12 ? "overview" : "detail");
  const [show, setShow] = useState<Set<string>>(new Set(["Structure", "Automation", "Wakes", "Compute"]));
  const [picked, setPicked] = useState<string | null>(null);
  const [onlyToday, setOnlyToday] = useState(false);
  const [dir, setDir] = useState<"up" | "down">("up");
  const [view, setView] = useState<{ k: number; x: number; y: number }>({ k: 1, x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const net = useMemo(() => (data && day >= 1 && data.snaps[day]
    ? buildNetwork(run.manifest.seats, data.snaps[day]!, data.summary, day, mode) : null), [data, day, mode, run]);

  if (!run.manifest.switches?.policies && !run.manifest.switches?.sleep && !run.manifest.switches?.compute)
    return <section><p class="empty">This run has no policies, sleep or compute switched on, so there is no
      coordination network to draw. Open a run with those switches (for example ?run=viewer/fixtures/proto-run).</p></section>;
  if (day === 0) return <section><p class="empty">Day 0 has no activity. Move the day cursor forward.</p></section>;
  if (!net || !data) return <p class="muted">Loading the network…</p>;

  const byId = new Map(net.nodes.map((x) => [x.id, x]));
  const kinds = new Set(GROUPS.filter((g) => show.has(g.name)).flatMap((g) => g.kinds));
  const edges = net.edges.filter((e) => kinds.has(e.kind) && (!onlyToday || e.today > 0 || STRUCTURE.includes(e.kind as never)));
  const maxOf = new Map<string, number>();                         // one scale per unit: units never mix
  for (const e of edges) maxOf.set(e.unit, Math.max(maxOf.get(e.unit) ?? 1, e.total));
  const live = edges.filter((e) => e.today > 0).length;
  const sel = picked ? byId.get(picked) ?? byId.get(`seat:${ownerOf(picked)}`) : null;
  const pickedSeat = sel ? sel.seat : null;
  const cascade: Link[] = pickedSeat ? trace(data.summary.links, pointsOf(data.summary, pickedSeat, day), dir) : [];
  const inCascade = new Set(cascade.flatMap((l) => [l.from.seat, l.to.seat]));
  // today's cross-seat cascade steps and rule wakes, so nobody has to guess where to click
  const todays = data.summary.links.filter((l) => l.to.day === day && l.from.seat !== l.to.seat);
  const W = net.width / view.k, H = net.height / view.k;

  return (
    <div class="net">
      <section class="net-stats">
        <span><b>{net.stats.seatsAutomating}</b> of {n} seats automate</span>
        <span><b>{net.stats.signals}</b> signals · <b>{net.stats.policies}</b> policies</span>
        <span><b>{net.stats.firedToday}</b> firings applied today{net.stats.refusedToday ? `, ${net.stats.refusedToday} refused` : ""}
          {" "}({net.stats.firedSoFar} so far)</span>
        <span><b>{net.stats.asleepToday}</b> asleep today</span>
        <span><b>{net.stats.ruleWakesToday}</b> woken by a rule today ({net.stats.ruleWakesSoFar} so far)</span>
        <span><b>{net.stats.creditsMovedToday}</b> credits sent today{net.stats.creditsReturnedToday
          ? `, ${net.stats.creditsReturnedToday} returned` : ""}{net.stats.creditsLostToday ? `, ${net.stats.creditsLostToday} lost` : ""}</span>
      </section>
      <section>
        <div class="net-controls">
          <label><input type="radio" checked={mode === "detail"} onChange={() => setMode("detail")} /> signals and policies</label>
          <label><input type="radio" checked={mode === "overview"} onChange={() => setMode("overview")} /> seats only</label>
          <span class="sep" />
          {GROUPS.map((g) => (
            <label><input type="checkbox" checked={show.has(g.name)} onChange={() => {
              const next = new Set(show);
              if (next.has(g.name)) next.delete(g.name); else next.add(g.name);
              setShow(next);
            }} /> {g.name}</label>
          ))}
          <label><input type="checkbox" checked={onlyToday} onChange={() => setOnlyToday(!onlyToday)} /> only today's activity</label>
        </div>
        <p class="muted small">Width: one scale per unit (reference value, credits, wakes, messages; the tooltip says which),
          total through day {day}. Animated edges were used today; dashed edges are set up but not used yet; red dashed
          messages have no delivery proof. Click a seat to trace its cascade; scroll to zoom, drag to pan
          {view.k > 1 && <> (<button class="link" onClick={() => setView({ k: 1, x: 0, y: 0 })}>reset view</button>)</>}.</p>
        {todays.length > 0 && (
          <div class="todays">
            <b>Today's cascades and rule wakes:</b>
            {todays.map((l) => (
              <button class={`chip ${l.proof}`} onClick={() => setPicked(`seat:${l.to.seat}`)} title={`${l.note} (${l.proof})`}>
                {l.from.seat} d{l.from.day} → {l.to.seat} d{l.to.day}: {l.to.what === "wake" ? "woke" : l.to.what.split(":")[0]}
              </button>))}
          </div>
        )}
        <svg class={`net-canvas${live > 100 ? " calm" : ""}`} viewBox={`${view.x} ${view.y} ${W} ${H}`} role="img"
          aria-label={`Coordination network on day ${day}`} onClick={() => { if (!drag.current) setPicked(null); }}
          onWheel={(ev) => {
            ev.preventDefault();
            const r = (ev.currentTarget as SVGSVGElement).getBoundingClientRect();
            const fx = (ev.clientX - r.left) / r.width, fy = (ev.clientY - r.top) / r.height;
            const k = Math.min(8, Math.max(1, view.k * (ev.deltaY < 0 ? 1.2 : 1 / 1.2)));
            const w = net.width / k, h = net.height / k;
            setView({ k, x: view.x + fx * (W - w), y: view.y + fy * (H - h) });
          }}
          onMouseDown={(ev) => { drag.current = { x: ev.clientX, y: ev.clientY }; }}
          onMouseMove={(ev) => {
            if (!drag.current || !(ev.buttons & 1)) return;
            const r = (ev.currentTarget as SVGSVGElement).getBoundingClientRect();
            const dx = ((ev.clientX - drag.current.x) / r.width) * W, dy = ((ev.clientY - drag.current.y) / r.height) * H;
            if (Math.abs(dx) + Math.abs(dy) < 2) return;
            drag.current = { x: ev.clientX, y: ev.clientY };
            setView({ ...view, x: view.x - dx, y: view.y - dy });
          }}
          onMouseUp={() => { setTimeout(() => { drag.current = null; }, 0); }}>
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse"
              orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" class="arrowhead" />
            </marker>
          </defs>
          {edges.map((e) => {
            const a = byId.get(e.from)!, b = byId.get(e.to)!;
            const structure = STRUCTURE.includes(e.kind as never);
            const width = structure ? 1.2 : e.total ? 1.2 + 5 * Math.sqrt(e.total / maxOf.get(e.unit)!) : 1.2;
            const dim = sel && e.from !== sel.id && e.to !== sel.id
              && !(pickedSeat && inCascade.has(ownerOf(e.from)) && inCascade.has(ownerOf(e.to)) && e.today);
            return (
              <path d={curve(a, b, BEND[e.kind] ?? 0)} class={`edge e-${e.kind}${e.today ? " live" : ""}${
                !e.total && e.armed ? " armed" : ""}${e.inactive ? " inactive" : ""}${dim ? " dim" : ""}`}
                stroke-width={width} marker-end={["uses", "composite"].includes(e.kind) ? undefined : "url(#arrow)"}>
                <title>{`${EDGE_LABEL[e.kind]}: ${e.from.split(":").slice(1).join("/")} → ${e.to.split(":").slice(1).join("/")}`
                  + (structure ? (e.inactive ? " (inactive: not subscribed)" : "")
                    : `; ${e.total} ${e.unit} through day ${day}, ${e.today} today${e.armed ? "; set up today" : ""}`)}</title>
              </path>
            );
          })}
          {cascade.filter((l) => l.from.seat !== l.to.seat).map((l) => {
            const a = byId.get(`seat:${l.from.seat}`), b = byId.get(`seat:${l.to.seat}`);
            if (!a || !b) return null;
            const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            const mx = (a.x + b.x) / 2 + ((b.y - a.y) / len) * 15, my = (a.y + b.y) / 2 - ((b.x - a.x) / len) * 15;
            return (
              <g>
                <path d={curve(a, b, -30)} class={`edge cascade${l.proof === "inferred" ? " inferred" : ""}`} stroke-width={2.5}
                  marker-end="url(#arrow)"><title>{`day ${l.from.day} → ${l.to.day}: ${l.note} (${l.proof})`}</title></path>
                <text x={mx} y={my} class="cascade-badge">d{l.from.day}{l.to.day !== l.from.day ? `→${l.to.day}` : ""}</text>
              </g>
            );
          })}
          {net.nodes.map((x) => {
            const dim = sel && x.id !== sel.id && !edges.some((e) => (e.from === sel.id && e.to === x.id) || (e.to === sel.id && e.from === x.id))
              && !(x.kind === "seat" && inCascade.has(x.seat)) && x.seat !== sel.seat;
            const cls = `node n-${x.kind}${x.asleep ? " asleep" : ""}${x.value ? " on" : ""}${x.rose ? " rose" : ""}${
              x.firedToday ? ` fired-${x.firedToday}` : ""}${sel?.id === x.id ? " picked" : ""}${dim ? " dim" : ""}`;
            return (
              <g class={cls} onClick={(ev) => { ev.stopPropagation(); setPicked(x.id); }}>
                {(x.roles ?? []).map((r, i) => <circle cx={x.x} cy={x.y} r={x.r + 4 + 4 * i} class={`halo h-${r}`} />)}
                {x.kind === "signal"
                  ? <rect x={x.x - x.r} y={x.y - x.r} width={2 * x.r} height={2 * x.r} transform={`rotate(45 ${x.x} ${x.y})`} />
                  : <circle cx={x.x} cy={x.y} r={x.r} />}
                {x.kind === "seat" && <text x={x.x} y={x.y + 4} class="seat-label">{x.label}</text>}
                {x.kind === "seat" && x.asleep && <text x={x.x + x.r + 2} y={x.y - x.r + 2} class="zzz">z</text>}
                {x.badge && <text x={x.x} y={x.y + x.r + (x.kind === "seat" ? 12 : -10)} class="mini-label">{x.badge}</text>}
                {x.kind === "seat" && mode === "detail" && (x.flags ?? []).length > 0 &&
                  <text x={x.x} y={x.y + x.r + 13} class="flag-label">{(x.flags ?? []).join(" · ")}</text>}
                {x.kind !== "seat" && <text x={x.x} y={x.y - x.r - 4} class="mini-label">{x.label}</text>}
                <title>{[x.kind === "seat" ? x.label : `${x.seat}/${x.label}`, ...x.detail].filter(Boolean).join("\n")}</title>
              </g>
            );
          })}
        </svg>
        <div class="net-legend">
          <span><i class="lg seat" /> seat (size = hub score; hollow = asleep today{mode === "overview" ? "; label = signals·policies" : ""})</span>
          {mode === "detail" && <span><i class="lg signal" /> signal (filled = true, ring = rose today, * = any sender)</span>}
          {mode === "detail" && <span><i class="lg policy" /> policy (green = applied, red = refused today)</span>}
          {(Object.keys(ROLE_TEXT) as (keyof typeof ROLE_TEXT)[]).map((r) => <span><i class={`lg-halo h-${r}`} /> {ROLE_TEXT[r]}</span>)}
          {GROUPS.filter((g) => show.has(g.name)).flatMap((g) => g.kinds).map((k) => (
            <span><i class={`lg-edge e-${k}`} /> {EDGE_LABEL[k]}</span>
          ))}
          {pickedSeat && <span><i class="lg-edge cascade" /> cascade (dotted = inferred)</span>}
        </div>
      </section>
      {sel && pickedSeat && (
        <section class="net-detail">
          <h2>{sel.kind === "seat" ? sel.label : `${sel.seat} / ${sel.label}`} <span class="muted">({sel.kind}, day {day})</span></h2>
          <ul>{sel.detail.filter(Boolean).map((d) => <li><code>{d}</code></li>)}</ul>
          <Inspector seat={pickedSeat} snap={data.snaps[day]!} summary={data.summary} day={day} />
          <h3>Cascade{" "}
            <label><input type="radio" checked={dir === "up"} onChange={() => setDir("up")} /> what led here</label>{" "}
            <label><input type="radio" checked={dir === "down"} onChange={() => setDir("down")} /> what it led to</label>
          </h3>
          {cascade.length ? (
            <ol class="cascade-list">
              {[...cascade].sort((x, y) => x.from.day - y.from.day || x.to.day - y.to.day).map((l) => (
                <li class={l.proof}>day {l.from.day}{l.to.day !== l.from.day ? ` → ${l.to.day}` : ""}: {l.note}
                  {l.proof === "inferred" && <span class="muted"> (inferred)</span>}</li>
              ))}
            </ol>
          ) : <p class="muted">No automated cause or effect links this seat on day {day}.</p>}
        </section>
      )}
      <section>
        <h2>Automation and talk, day by day</h2>
        <Timeline run={run} summary={data.summary} day={day} picked={pickedSeat}
          onPick={(s, d) => { setPicked(`seat:${s}`); onDay(d); }} onDay={onDay} />
      </section>
    </div>
  );
}

/** The selected seat's automation as layers: inputs, signals by depth, policies and their targets. */
function Inspector({ seat, snap, summary, day }: { seat: string; snap: Snapshot; summary: Summary; day: number }) {
  const g = layered(seat, snap, summary, day);
  if (!g.nodes.length) return <p class="muted">{seat} has no signals or policies on day {day}.</p>;
  const used = [...new Set(g.nodes.map((x) => x.col))].sort((a, b) => a - b);
  const colX = new Map(used.map((c, i) => [c, 20 + i * 150]));
  const pos = new Map(g.nodes.map((x) => [x.id, { x: colX.get(x.col)!, y: 34 + x.row * 30 }]));
  const h = 50 + Math.max(...g.nodes.map((x) => x.row)) * 30;
  return (
    <svg class="inspector" viewBox={`0 0 ${20 + used.length * 150} ${h}`} role="img" aria-label={`${seat}'s automation`}>
      {used.map((c) => <text x={colX.get(c)} y={14} class="mini-label left">{g.cols[c]}</text>)}
      {g.edges.map((e) => {
        const a = pos.get(e.from), b = pos.get(e.to);
        if (!a || !b) return null;
        const mx = (a.x + 110 + b.x) / 2;
        return <path d={`M ${a.x + 110} ${a.y} C ${mx} ${a.y} ${mx} ${b.y} ${b.x} ${b.y}`} class={`edge e-${e.kind}`} stroke-width={1.4} />;
      })}
      {g.nodes.map((x) => {
        const p = pos.get(x.id)!;
        return (
          <g class={`ins ins-${x.kind}${x.on ? " on" : ""}${x.rose ? " rose" : ""}${x.fired ? ` fired-${x.fired}` : ""}`}>
            <rect x={p.x} y={p.y - 10} width={110} height={20} rx={x.kind === "policy" ? 10 : 3} />
            <text x={p.x + 6} y={p.y + 4}>{x.label.length > 16 ? `${x.label.slice(0, 15)}…` : x.label}</text>
            <title>{x.title}</title>
          </g>
        );
      })}
    </svg>
  );
}

/** A day-aligned sparkband (talk against automation, complexity, sleep) over a canvas raster of every seat's day. */
function Timeline({ run, summary, day, picked, onPick, onDay }: { run: Run; summary: Summary; day: number;
  picked: string | null; onPick: (s: string, d: number) => void; onDay: (d: number) => void }) {
  const [order, setOrder] = useState<"seat" | "sleep" | "automation">("seat");
  const [hover, setHover] = useState<string>("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const D = summary.days, L = 70;
  const cw = Math.max(6, Math.min(26, Math.floor(900 / Math.max(1, D))));
  const rh = summary.seats.length > 20 ? 9 : 18;
  const seats = useMemo(() => {
    const s = [...summary.seats];
    const sum = (x: string, f: (d: number) => number) => { let t = 0; for (let d = 1; d <= D; d++) t += f(d); return t; };
    if (order === "sleep") s.sort((a, b) => sum(b, (d) => +(summary.seatDays[b]![d]!.cell === "asleep"))
      - sum(a, (d) => +(summary.seatDays[a]![d]!.cell === "asleep")));
    if (order === "automation") s.sort((a, b) => sum(b, (d) => summary.seatDays[b]![d]!.fired)
      - sum(a, (d) => summary.seatDays[a]![d]!.fired));
    return s;
  }, [summary, order, D]);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const css = getComputedStyle(c);
    const color = (k: Cell) => css.getPropertyValue(`--c-${k}`).trim() || "#888";
    const ratio = window.devicePixelRatio || 1;
    c.width = (L + D * cw) * ratio;
    c.height = seats.length * rh * ratio;
    c.style.width = `${L + D * cw}px`;
    c.style.height = `${seats.length * rh}px`;
    const g = c.getContext("2d")!;
    g.scale(ratio, ratio);
    g.font = `${Math.min(11, rh - 1)}px system-ui, sans-serif`;
    g.textBaseline = "middle";
    seats.forEach((s, i) => {
      g.fillStyle = s === picked ? css.getPropertyValue("--ink") : css.getPropertyValue("--muted");
      g.fillText(s, 2, i * rh + rh / 2);
      for (let d = 1; d <= D; d++) {
        const sd = summary.seatDays[s]![d]!, x = L + (d - 1) * cw, y = i * rh;
        if (sd.cell !== "none") {
          g.fillStyle = color(sd.cell);
          g.fillRect(x + 1, y + 1, cw - 2, rh - 2);
        }
        if (sd.fired) {                                            // applied firings: a white dot, bigger for more
          g.fillStyle = "#fff";
          g.beginPath();
          g.arc(x + cw / 2, y + rh / 2, Math.min(rh, cw) * (0.12 + 0.06 * Math.min(4, sd.fired)), 0, 2 * Math.PI);
          g.fill();
        }
        if (sd.refused) {                                          // refused firings: a red corner
          g.fillStyle = css.getPropertyValue("--fail");
          g.beginPath();
          g.moveTo(x + cw - 1, y + 1); g.lineTo(x + cw - 1, y + Math.min(7, rh - 2)); g.lineTo(x + cw - Math.min(7, cw - 2), y + 1);
          g.fill();
        }
      }
    });
    g.strokeStyle = css.getPropertyValue("--ink");
    g.lineWidth = 2;
    g.strokeRect(L + (day - 1) * cw, 0, cw, seats.length * rh);
  }, [seats, summary, day, picked, cw, rh, D]);

  const cell = (ev: MouseEvent) => {
    const r = (ev.target as HTMLCanvasElement).getBoundingClientRect();
    const d = Math.floor((ev.clientX - r.left - L) / cw) + 1, i = Math.floor((ev.clientY - r.top) / rh);
    return d >= 1 && d <= D && i >= 0 && i < seats.length ? { d, s: seats[i]! } : null;
  };
  return (
    <div class="timeline">
      <Sparkband run={run} summary={summary} day={day} L={L} cw={cw} onDay={onDay} />
      <div class="net-controls">
        <span class="muted">Sort seats by</span>
        {(["seat", "sleep", "automation"] as const).map((o) => (
          <label><input type="radio" checked={order === o} onChange={() => setOrder(o)} /> {o === "seat" ? "name" : o === "sleep" ? "days asleep" : "firings"}</label>))}
      </div>
      <canvas ref={canvas} class="raster-canvas" aria-label="Each seat's day: awake, asleep, how it woke, and its policy firings"
        onMouseMove={(ev) => {
          const c = cell(ev);
          if (!c) return setHover("");
          const sd = summary.seatDays[c.s]![c.d]!;
          const w = sd.wake;
          setHover(`${c.s}, day ${c.d}: ${cellText(sd.cell)}${w?.by ? ` (by ${w.by}${w.firing ? `'s policy ${w.firing.policy}` : ""})` : ""}${
            w?.signal ? ` (signal ${w.signal})` : ""}${sd.effort ? `; ran at ${sd.effort}` : ""}; firings ${sd.fired}${
            sd.refused ? `, refused ${sd.refused}` : ""}${sd.lost ? `; ${sd.lost} credits lost` : ""}`);
        }}
        onMouseLeave={() => setHover("")} onClick={(ev) => { const c = cell(ev); if (c) onPick(c.s, c.d); }} />
      <p class="muted small hover-line">{hover || "Point at a cell for details; click it to open that seat on that day."}</p>
      <div class="net-legend">
        {CELLS.map((c) => <span><i class={`lg-cell c-${c}`} /> {cellText(c)}</span>)}
        <span>white dot: policy firings applied (bigger = more)</span>
        <span>red corner: a firing was refused</span>
      </div>
    </div>
  );
}

function Sparkband({ run, summary, day, L, cw, onDay }: { run: Run; summary: Summary; day: number; L: number; cw: number;
  onDay: (d: number) => void }) {
  const D = summary.days, H = 34;
  const rows: { label: string; title: string; draw: (y: number) => preact.JSX.Element[] }[] = [];
  const bars = (vals: number[], max: number, y: number, cls: string, off = 0, w = cw - 2) =>
    vals.slice(1).map((v, i) => {
      const h = max ? (v / max) * (H - 4) : 0;
      return <rect x={L + i * cw + 1 + off} y={y + H - 2 - h} width={Math.max(1, w)} height={h} class={cls} />;
    });
  const talk = summary.totals.map((t) => t.talk + t.manualGifts);
  const auto = summary.totals.map((t) => t.autoGifts + t.policyMessages + t.flags + t.ruleWakes);
  const top = Math.max(1, ...talk, ...auto);
  rows.push({ label: "talk / auto", title: "Manual coordination (messages, posts, manual gifts) against automated coordination "
    + "(applied gifts, policy messages, flag changes, rule wakes)", draw: (y) => [
    ...bars(talk, top, y, "sb-talk", 0, cw / 2 - 1), ...bars(auto, top, y, "sb-auto", cw / 2, cw / 2 - 1)] });
  const share = summary.totals.map((t, i) => (talk[i]! + auto[i]! ? auto[i]! / (talk[i]! + auto[i]!) : 0));
  rows.push({ label: "auto share", title: "Automated share of all coordination acts", draw: (y) => [
    <polyline class="sb-line" points={share.slice(1).map((v, i) => `${L + i * cw + cw / 2},${y + H - 2 - v * (H - 4)}`).join(" ")} />] });
  const cx = run.summary.map((s) => s.automation);
  if (cx.some(Boolean)) {
    const most = Math.max(1, ...cx.map((a) => (a ? a.signals + a.policies : 0)));
    rows.push({ label: "complexity", title: "Signals by composite depth (1, 2, 3; stacked) and policies (line), whole settlement",
      draw: (y) => [
        ...cx.flatMap((a, i) => {
          if (!a) return [];
          let base = 0;
          return ["1", "2", "3"].map((k) => {
            const h = ((a.depth[k] ?? 0) / most) * (H - 4);
            base += h;
            return <rect x={L + i * cw + 1} y={y + H - 2 - base} width={cw - 2} height={h} class={`sb-depth d${k}`} />;
          });
        }),
        <polyline class="sb-line pol" points={cx.map((a, i) => `${L + i * cw + cw / 2},${y + H - 2 - ((a?.policies ?? 0) / most) * (H - 4)}`).join(" ")} />,
      ] });
  }
  const asleep = summary.totals.map((t) => (t.asleep + t.awake ? t.asleep / (t.asleep + t.awake) : 0));
  rows.push({ label: "asleep", title: "Share of seats asleep", draw: (y) => bars(asleep, 1, y, "sb-asleep") });
  return (
    <svg class="sparkband" width={L + D * cw} height={rows.length * (H + 4) + 14} role="img" aria-label="Automation against talk over time"
      onClick={(ev) => {
        const d = Math.floor((ev.clientX - (ev.currentTarget as SVGSVGElement).getBoundingClientRect().left - L) / cw) + 1;
        if (d >= 1 && d <= D) onDay(d);
      }}>
      {rows.map((r, k) => (
        <g>
          <text x={0} y={k * (H + 4) + H / 2 + 4} class="mini-label left"><title>{r.title}</title>{r.label}</text>
          <line x1={L} x2={L + D * cw} y1={k * (H + 4) + H - 2} y2={k * (H + 4) + H - 2} class="sb-axis" />
          {r.draw(k * (H + 4))}
        </g>
      ))}
      <rect x={L + (day - 1) * cw} y={0} width={cw} height={rows.length * (H + 4)} class="sb-cur" />
      {Array.from({ length: D }, (_, i) => (i + 1) % 5 === 0 || i === 0
        ? <text x={L + i * cw + cw / 2} y={rows.length * (H + 4) + 10} class="mini-label">{i + 1}</text> : null)}
    </svg>
  );
}
