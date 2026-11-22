import { useEffect, useMemo, useState } from "preact/hooks";
import type { ObserverEvent } from "../events.gen";
import type { Run } from "../load";
import type { Snapshot } from "../types";
import { buildNetwork, type Cell, type EdgeKind, type NetNode, type Network } from "./graph";
import "./network.css";

const EDGE_LABEL: Record<EdgeKind, string> = {
  uses: "signal drives policy", composite: "signal combines signal", watches: "watches a seat's flag or listing",
  listens: "listens for tagged messages", gives: "policy gives to", sends: "policy messages",
  "auto-gift": "automatic gift (goods moved)", "wake-message": "a message woke the sleeper",
  "wake-signal": "a rising signal woke its seat", compute: "compute sent", message: "message",
};
const GROUPS: { name: string; kinds: EdgeKind[] }[] = [
  { name: "Structure", kinds: ["uses", "composite", "watches", "listens"] },
  { name: "Automation", kinds: ["gives", "sends", "auto-gift"] },
  { name: "Wakes", kinds: ["wake-message", "wake-signal"] },
  { name: "Compute", kinds: ["compute"] },
  { name: "Talk", kinds: ["message"] },
];
const CELL_LABEL: Record<Cell, string> = {
  awake: "awake", asleep: "asleep", "woke-rule": "woken by its rule", "woke-scheduled": "woke on schedule",
  failed: "failed wake", none: "no record",
};

function useRunData(run: Run, day: number) {
  const [data, setData] = useState<{ snaps: Snapshot[]; events: ObserverEvent[][] } | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const last = run.manifest.committed_days;
      const snaps: Snapshot[] = [], events: ObserverEvent[][] = [[]];
      for (let d = 0; d <= last; d++) snaps.push(await run.snapshot(d));
      for (let d = 1; d <= last; d++) events.push(await run.dayEvents(d));
      if (live) setData({ snaps, events });
    })();
    return () => { live = false; };
  }, [run]);
  return data && day <= data.snaps.length - 1 ? data : null;
}

function curve(a: NetNode, b: NetNode, bend: number) {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const cx = mx - (dy / len) * bend, cy = my + (dx / len) * bend;
  return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

export function NetworkView({ run, day }: { run: Run; day: number }) {
  const data = useRunData(run, day);
  const [show, setShow] = useState<Set<string>>(new Set(["Structure", "Automation", "Wakes", "Compute"]));
  const [picked, setPicked] = useState<string | null>(null);
  const [onlyToday, setOnlyToday] = useState(false);
  const net: Network | null = useMemo(
    () => (data && day >= 1 ? buildNetwork(run.manifest.seats, data.snaps, data.events, day) : null),
    [data, day, run]);

  if (!run.manifest.switches?.policies && !run.manifest.switches?.sleep && !run.manifest.switches?.compute)
    return <section><p class="empty">This run has no policies, sleep or compute switched on, so there is no
      coordination network to draw. Open a run with those switches (for example ?run=viewer/fixtures/proto-run).</p></section>;
  if (day === 0) return <section><p class="empty">Day 0 has no activity. Move the day cursor forward.</p></section>;
  if (!net) return <p class="muted">Loading the network…</p>;

  const byId = new Map(net.nodes.map((n) => [n.id, n]));
  const kinds = new Set(GROUPS.filter((g) => show.has(g.name)).flatMap((g) => g.kinds));
  const edges = net.edges.filter((e) => kinds.has(e.kind) && (!onlyToday || e.today > 0 || e.refusedToday > 0
    || ["uses", "composite", "watches", "listens"].includes(e.kind)));
  const maxTotal = Math.max(1, ...edges.map((e) => e.total));
  const sel = picked ? byId.get(picked) : null;
  const related = sel ? new Set(edges.filter((e) => e.from === sel.id || e.to === sel.id).flatMap((e) => [e.from, e.to])) : null;

  return (
    <div class="net">
      <section class="net-stats">
        <span><b>{net.stats.signals}</b> signals</span>
        <span><b>{net.stats.policies}</b> policies</span>
        <span><b>{net.stats.firedToday}</b> firings today{net.stats.refusedToday ? ` (+${net.stats.refusedToday} refused)` : ""}</span>
        <span><b>{net.stats.firedTotal}</b> firings so far</span>
        <span><b>{net.stats.asleep}</b> asleep tonight</span>
        <span><b>{net.stats.wakesByRule}</b> wakes by rule so far</span>
        <span><b>{net.stats.transfersToday}</b> compute transfers today</span>
      </section>
      <section>
        <div class="net-controls">
          {GROUPS.map((g) => (
            <label><input type="checkbox" checked={show.has(g.name)} onChange={() => {
              const next = new Set(show);
              if (next.has(g.name)) next.delete(g.name); else next.add(g.name);
              setShow(next);
            }} /> {g.name}</label>
          ))}
          <label><input type="checkbox" checked={onlyToday} onChange={() => setOnlyToday(!onlyToday)} /> only today's activity</label>
          <span class="muted">Edge width grows with use so far; pulsing edges fired today.</span>
        </div>
        <svg class="net-canvas" viewBox={`0 0 ${net.width} ${net.height}`} role="img"
          aria-label={`Coordination network on day ${day}`} onClick={() => setPicked(null)}>
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" class="arrowhead" />
            </marker>
          </defs>
          {edges.map((e) => {
            const a = byId.get(e.from)!, b = byId.get(e.to)!;
            const width = ["uses", "composite", "watches", "listens"].includes(e.kind) ? 1.2 : 1 + 5 * (e.total / maxTotal);
            const dim = related && !(related.has(e.from) && related.has(e.to));
            return (
              <path d={curve(a, b, e.kind === "compute" ? -30 : 24)} class={`edge e-${e.kind}${e.today ? " live" : ""}${
                e.refusedToday && !e.today ? " refused" : ""}${dim ? " dim" : ""}`} stroke-width={width}
                marker-end={["uses", "composite"].includes(e.kind) ? undefined : "url(#arrow)"}>
                <title>{`${EDGE_LABEL[e.kind]}: ${e.from.split(":").slice(1).join("/")} → ${e.to.split(":").slice(1).join("/")}; `
                  + `so far ${e.total}, today ${e.today}${e.refusedToday ? `, refused today ${e.refusedToday}` : ""}`}</title>
              </path>
            );
          })}
          {net.nodes.map((n) => {
            const dim = related && !related.has(n.id) && n.id !== sel?.id;
            const cls = `node n-${n.kind}${n.kind === "seat" && !n.awake ? " asleep" : ""}${n.value ? " on" : ""}${
              n.rose ? " rose" : ""}${n.firedToday ? ` fired-${n.firedToday}` : ""}${sel?.id === n.id ? " picked" : ""}${dim ? " dim" : ""}`;
            return (
              <g class={cls} onClick={(ev) => { ev.stopPropagation(); setPicked(n.id); }}>
                {n.kind === "signal"
                  ? <rect x={n.x - n.r} y={n.y - n.r} width={2 * n.r} height={2 * n.r} transform={`rotate(45 ${n.x} ${n.y})`} />
                  : <circle cx={n.x} cy={n.y} r={n.r} />}
                {n.kind === "seat" && <text x={n.x} y={n.y + 4} class="seat-label">{n.label}</text>}
                {n.kind === "seat" && !n.awake && <text x={n.x + n.r + 2} y={n.y - n.r + 2} class="zzz">z</text>}
                {n.kind === "seat" && (n.flags ?? []).length > 0 &&
                  <text x={n.x} y={n.y + n.r + 13} class="flag-label">{(n.flags ?? []).join(" · ")}</text>}
                {n.kind !== "seat" && <text x={n.x} y={n.y - n.r - 4} class="mini-label">{n.label}</text>}
                <title>{[n.kind === "seat" ? n.label : `${n.seat}/${n.label}`, ...n.detail].join("\n")}</title>
              </g>
            );
          })}
        </svg>
        <div class="net-legend">
          <span><i class="lg seat" /> seat (hollow = asleep)</span>
          <span><i class="lg signal" /> signal (filled = true, ring = rose today)</span>
          <span><i class="lg policy" /> policy (green = fired, red = refused today)</span>
          {GROUPS.filter((g) => show.has(g.name)).flatMap((g) => g.kinds).map((k) => (
            <span><i class={`lg-edge e-${k}`} /> {EDGE_LABEL[k]}</span>
          ))}
        </div>
      </section>
      {sel && (
        <section class="net-detail">
          <h2>{sel.kind === "seat" ? sel.label : `${sel.seat} / ${sel.label}`} <span class="muted">({sel.kind})</span></h2>
          <ul>{sel.detail.map((d) => <li><code>{d}</code></li>)}</ul>
          <p class="muted">Connections: {edges.filter((e) => e.from === sel.id || e.to === sel.id)
            .map((e) => `${EDGE_LABEL[e.kind]} (${e.total})`).join("; ") || "none"}</p>
        </section>
      )}
      <section>
        <h2>Who slept, who woke, and why</h2>
        <div class="scroll">
          <table class="raster">
            <thead><tr><th>Seat</th>{net.raster.days.map((d) => <th class={d === day ? "cur" : ""}>{d}</th>)}</tr></thead>
            <tbody>
              {net.raster.seats.map((s) => (
                <tr>
                  <th>{s}</th>
                  {net.raster.cells[s]!.map((c, i) => (
                    <td class={`c-${c}${i + 1 === day ? " cur" : ""}`}
                      title={`${s}, day ${i + 1}: ${CELL_LABEL[c]}; policy firings ${net.raster.firings[s]![i]}`
                        + (net.raster.refusals[s]![i] ? `, refused ${net.raster.refusals[s]![i]}` : "")}>
                      {net.raster.firings[s]![i] ? net.raster.firings[s]![i] : ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div class="net-legend">
          {(["awake", "asleep", "woke-rule", "woke-scheduled", "failed"] as Cell[]).map((c) =>
            <span><i class={`lg-cell c-${c}`} /> {CELL_LABEL[c]}</span>)}
          <span class="muted">A number is how many of that seat's policies fired that day.</span>
        </div>
      </section>
    </div>
  );
}
