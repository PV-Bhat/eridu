// The main Network view: a live, force-directed graph. Seats drift together when they work together. Toggles add
// each seat's buildings and policies as small nodes, and today's goods, messages and wakes as moving arrows.
// Everything else (signals, refusals, delivery proof, compute, cascades) is in Advanced.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { GOOD_COLOR, GoodIcon, iconUrl } from "../icons";
import type { Run } from "../load";
import { agentName as A } from "../names";
import { loadAll, type RunData } from "../story";
import { AgentMind } from "../compute";
import { Conversation } from "../talk";
import type { AutoSnapshot, Snapshot } from "../types";
import { policyWords, valueText } from "../program-words";
import { Sim, type FLink, type NodeSpec } from "./force";
import { loopWords, programOf, programSize, type ActionUse, type Chain, type Claim } from "./summary";
import "./simple.css";

type Kind = "gift" | "hand-gift" | "policy-message" | "talk" | "wake" | "compute";
interface Arrow { from: string; to: string; kind: Kind; count: number; item?: string; qty: number; policy?: string }
const LAYERS = ["Buildings", "Policies", "Programs", "Goods", "Messages", "History"] as const;
type Layer = (typeof LAYERS)[number];

const seatOf = (id: string) => (id.includes(":") ? id.split(":")[1]! : id);
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Today's arrows, one per sender, receiver, kind and good. */
function arrowsOf(data: RunData, day: number): Arrow[] {
  const { summary } = data;
  const out = new Map<string, Arrow>();
  const add = (from: string, to: string, kind: Kind, item?: string, qty = 0, policy?: string) => {
    if (from === to || !summary.seatDays[from] || !summary.seatDays[to]) return;
    const k = `${kind}|${from}|${to}|${item ?? ""}`;
    const a = out.get(k) ?? { from, to, kind, count: 0, item, qty: 0, policy };
    a.count += 1;
    a.qty += qty;
    out.set(k, a);
  };
  for (const f of summary.flows[day] ?? []) add(f.from, f.to, f.by === "policy" ? "gift" : "hand-gift", f.item, f.qty, f.policy);
  for (const f of summary.firings[day] ?? [])                   // each message step, also from a partial policy
    if (f.outcome !== "refused") for (const x of f.effects)
      if (x.kind === "message") add(f.seat, x.to, "policy-message", undefined, 0, f.policy);
  for (const m of summary.messages) if (m.day === day && m.kind === "talk") add(seatOf(m.from), seatOf(m.to), "talk");
  for (const s of summary.seats) {
    const c = summary.seatDays[s]?.[day];
    if ((c?.cell === "woke-policy-message" || c?.cell === "woke-manual-message") && c.wake?.by) add(c.wake.by, s, "wake");
  }
  for (const a of summary.activity)                              // compute credits that moved today (compute_transfer)
    if (a.kind === "compute" && (a.perDay[day] ?? 0) > 0) add(seatOf(a.from), seatOf(a.to), "compute", "compute-gift", a.perDay[day]);
  return [...out.values()];
}

/** Links used before today, per pair of seats (days used, messages sent): the network built so far. */
function pastOf(data: RunData, day: number): Map<string, number> {
  const pairs = new Map<string, number>();
  const add = (a: string, b: string, n: number) => {
    if (a === b || n <= 0) return;
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    pairs.set(k, (pairs.get(k) ?? 0) + n);
  };
  for (let d = 1; d < day; d++) for (const f of data.summary.flows[d] ?? []) add(f.from, f.to, 1);
  for (const a of data.summary.activity) {
    if (a.kind === "compute-returned" || a.kind === "auto-gift" || a.kind === "fill") continue;   // gifts: from flows
    add(seatOf(a.from), seatOf(a.to), a.perDay.slice(1, day).filter(Boolean).length);
  }
  for (const m of data.summary.messages) if (m.day < day) add(seatOf(m.from), seatOf(m.to), 1);
  return pairs;
}

const LAYER_OF: Record<Kind, Layer> = { gift: "Goods", "hand-gift": "Goods", "policy-message": "Messages", talk: "Messages", wake: "Messages",
  compute: "Goods" };

interface Model {
  specs: NodeSpec[];
  links: FLink[];
  arrows: Arrow[];
  past: [string, string, number][];
  most: number;
  buildings: { id: string; seat: string; output: string | null; house: boolean; level: number; pending: boolean; type: string }[];
  policies: { id: string; seat: string; title: string; target: string | null; fired: boolean }[];
  // Programs: signal links between agents (lit when a read led to a firing), same-day chains, claims and lookups
  sigLinks: { owner: string; reader: string; names: string[]; lit: string[]; claim: boolean }[];
  chains: { chain: Chain; hops: [string, string][] }[];
  claims: Map<string, Claim[]>;
  lookups: { from: string; to: string; credits: number }[];
}

/** The day's programs between agents, for the Programs layer. */
function programsLayer(data: RunData, day: number, seats: string[]) {
  const P = data.summary.programs;
  const pairs = new Map<string, Model["sigLinks"][number]>();
  const pair = (owner: string, reader: string) => {
    const k = `${owner}>${reader}`;
    return pairs.get(k) ?? pairs.set(k, { owner, reader, names: [], lit: [], claim: false }).get(k)!;
  };
  for (const r of P?.reads[day] ?? []) {
    if (r.owner === r.reader || !seats.includes(r.owner) || !seats.includes(r.reader)) continue;
    const l = pair(r.owner, r.reader);
    if (!l.names.includes(r.name)) l.names.push(r.name);
    if (r.negated && r.by === "policy" && r.kind === "latch") l.claim = true;
  }
  for (const x of P?.lit[day] ?? []) if (seats.includes(x.owner) && seats.includes(x.reader)) pair(x.owner, x.reader).lit = x.names;
  const chains = (P?.chains[day] ?? []).map((chain) => {
    const order = chain.steps.map((s) => s.seat).filter((s, i, a) => i === 0 || s !== a[i - 1]);
    return { chain, hops: order.slice(1).map((s, i) => [order[i]!, s] as [string, string]) };
  });
  const claims = new Map<string, Claim[]>();
  for (const c of P?.claims[day] ?? []) claims.set(c.seat, [...(claims.get(c.seat) ?? []), c]);
  const lookups = (P?.lookups ?? []).filter((l) => l.day === day).flatMap((l) =>
    l.targets.filter((t) => t !== l.seat && seats.includes(t)).map((to) => ({ from: l.seat, to, credits: l.credits })));
  return { sigLinks: [...pairs.values()], chains, claims, lookups };
}

function modelOf(run: Run, data: RunData, day: number, on: Set<Layer>): Model {
  const snap = data.snaps[day];
  const seats = run.manifest.seats;
  const rulesTable = run.manifest.rules as { extractors?: Record<string, string>; processors?: Record<string, [string, string]> };
  const specs: NodeSpec[] = [];
  const links: FLink[] = [];
  const seatR = (s: string) => Math.min(34, 15 + 4 * Math.sqrt(programSize(snap, s).policies));
  for (const s of seats) specs.push({ id: `seat:${s}`, kind: "seat", owner: s, r: seatR(s), charge: 900 });
  const past = day >= 1 ? pastOf(data, day) : new Map<string, number>();
  const most = Math.max(1, ...past.values());
  for (const [k, v] of past) {
    const [a, b] = k.split("|") as [string, string];
    links.push({ a: `seat:${a}`, b: `seat:${b}`, length: 150, strength: 0.04 + 0.3 * Math.sqrt(v / most) });
  }
  const arrows = day >= 1 ? arrowsOf(data, day) : [];
  for (const a of arrows) links.push({ a: `seat:${a.from}`, b: `seat:${a.to}`, length: 150, strength: 0.08 });

  const buildings: Model["buildings"] = [];
  if (on.has("Buildings") && snap) {
    for (const b of Object.values(snap.buildings)) {
      if (!seats.includes(b.owner)) continue;
      const output = rulesTable.extractors?.[b.type] ?? rulesTable.processors?.[b.type]?.[1] ?? null;
      const id = `bld:${b.id}`;
      buildings.push({ id, seat: b.owner, output, house: b.type === "house", level: b.level, pending: !!b.pending, type: b.type });
      specs.push({ id, kind: "building", owner: b.owner, r: 7 + 2 * Math.max(1, b.level), charge: 60 });
      links.push({ a: `seat:${b.owner}`, b: id, length: seatR(b.owner) + 26, strength: 0.6 });
    }
  }
  const policies: Model["policies"] = [];
  if (on.has("Policies") && snap) {
    const fired = new Set((data.summary.firings[day] ?? []).filter((f) => f.outcome === "applied").map((f) => `${f.seat}:${f.policy}`));
    for (const s of seats) {
      const auto = snap.seats[s]?.auto;
      for (const p of programOf(snap, s)?.policies ?? []) {         // E10: a program's policies
        const id = `pol:${s}:${p.id}`;
        const words = policyWords(p);
        const target = (p.do as unknown[]).map((x) => (Array.isArray(x) && ["give", "compute", "tell", "send"].includes(String(x[0]))
          && typeof x[1] === "string" ? x[1] : null)).find((x): x is string => !!x && seats.includes(x)) ?? null;
        const hit = fired.has(`${s}:${s}/${p.id}`) || fired.has(`${s}:${p.id}`);
        policies.push({ id, seat: s, title: `${A(s)}'s ${p.name}: when ${words.when}, ${words.do}.`, target, fired: hit });
        specs.push({ id, kind: "policy", owner: s, r: 6, charge: 45 });
        links.push({ a: `seat:${s}`, b: id, length: seatR(s) + 20, strength: 0.7 });
        if (target) links.push({ a: id, b: `seat:${target}`, length: 160, strength: 0.02 });
      }
      for (const p of auto?.policies ?? []) {
        const id = `pol:${s}:${p.id}`;
        const d = p.do as Record<string, unknown>;
        const target = typeof d.give === "string" ? d.give : typeof d.send === "string" ? d.send
          : typeof d.compute === "string" ? d.compute : null;
        const t = policyText(p, auto!);
        policies.push({ id, seat: s, title: `${A(s)}: ${t.when}, ${t.act}.`, target: target && seats.includes(target) ? target : null,
          fired: fired.has(`${s}:${p.id}`) });
        specs.push({ id, kind: "policy", owner: s, r: 6, charge: 45 });
        links.push({ a: `seat:${s}`, b: id, length: seatR(s) + 20, strength: 0.7 });
        if (target && seats.includes(target)) links.push({ a: id, b: `seat:${target}`, length: 160, strength: 0.02 });
      }
    }
  }
  const prog = on.has("Programs") && day >= 1 ? programsLayer(data, day, seats)
    : { sigLinks: [], chains: [], claims: new Map<string, Claim[]>(), lookups: [] };
  // a program that reads another agent's signal pulls the two together, gently
  for (const l of prog.sigLinks) links.push({ a: `seat:${l.owner}`, b: `seat:${l.reader}`, length: 170, strength: l.lit.length ? 0.06 : 0.025 });
  return { specs, links, arrows: arrows.filter((a) => on.has(LAYER_OF[a.kind])), past: [...past].map(([k, v]) => [...k.split("|"), v] as [string, string, number]),
    most, buildings, policies, ...prog };
}

export function LiveNetwork({ run, day }: { run: Run; day: number }) {
  const [data, setData] = useState<RunData | null>(null);
  const [on, setOn] = useState<Set<Layer>>(new Set(["Goods", "Messages", "History",
    ...(run.manifest.switches?.machines ? ["Programs" as const] : [])]));
  const [picked, setPicked] = useState<string | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);              // the key opens over the graph, like the City's
  const [hover, setHover] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const host = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const sim = useRef(new Sim());
  const view = useRef({ k: 1, x: 0, y: 0 });  // the camera; written straight to the DOM, never a render
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const fitted = useRef(false);
  const touched = useRef(false);            // the reader panned or zoomed: stop following the graph for them
  type View = { k: number; x: number; y: number };
  const drag = useRef<{ id: string | null; x: number; y: number; moved: boolean; view: View } | null>(null);
  useEffect(() => { let live = true; loadAll(run).then((d) => live && setData(d)); return () => { live = false; }; }, [run]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setPicked(null); setKeyOpen(false); } };
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, []);
  useEffect(() => {
    if (!host.current) return;
    const ro = new ResizeObserver(([e]) => e && setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(host.current);
    return () => ro.disconnect();
  }, []);

  const seats = run.manifest.seats;
  const n = seats.length;
  const model = useMemo(() => (data ? modelOf(run, data, day, on) : null), [data, day, on, run]);

  // the graph changes with the day and the layers; positions carry over
  useLayoutEffect(() => {
    if (!model) return;
    sim.current.set(model.specs, model.links, seats);
    if (!fitted.current) { sim.current.settle(); view.current = fitView(); fitted.current = true; }
    draw(performance.now());
  }, [model]);

  /** The camera that shows the whole graph. */
  const fitView = (): View => {
    const b = sim.current.bounds(), s = sizeRef.current;
    const k = Math.min(1.3, s.w / (b.x1 - b.x0 + 160), s.h / (b.y1 - b.y0 + 160));
    return { k, x: -(b.x0 + b.x1) / 2, y: -(b.y0 + b.y1) / 2 };
  };

  /** Write positions straight into the DOM: the graph moves every frame without a render. */
  const draw = (now: number) => {
    const root = svg.current;
    if (!root) return;
    const N = sim.current.nodes;
    const v = view.current, s = sizeRef.current;
    root.querySelector("[data-world]")?.setAttribute("transform",
      `translate(${s.w / 2} ${s.h / 2}) scale(${v.k.toFixed(4)}) translate(${v.x.toFixed(1)} ${v.y.toFixed(1)})`);
    root.querySelectorAll<SVGGElement>("[data-node]").forEach((el) => {
      const p = N.get(el.dataset.node!);
      if (p) el.setAttribute("transform", `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
    });
    const still = reduced();
    root.querySelectorAll<SVGElement>("[data-a]").forEach((el) => {
      const p = N.get(el.dataset.a!), q = N.get(el.dataset.b!);
      if (!p || !q) return;
      const bend = Number(el.dataset.bend ?? 0), trim = el.dataset.trim ? q.r + Number(el.dataset.trim) : 0;
      if (el.tagName === "path") { el.setAttribute("d", curve(p, q, bend, trim)); return; }
      // a moving cargo: a good or a letter travelling from sender to receiver
      const period = 2200, t = el.dataset.at ? Number(el.dataset.at)
        : still ? 0.5 : ((now / period + Number(el.dataset.phase ?? 0)) % 1);
      const m = along(p, q, bend, t);
      el.setAttribute("transform", `translate(${m.x.toFixed(1)} ${m.y.toFixed(1)})`);
    });
  };

  useEffect(() => {
    let raf = 0;
    const tick = (now: number) => {
      if (sim.current.hot) sim.current.step();
      if (!touched.current && fitted.current) {                 // follow the graph as it grows, smoothly
        const f = fitView(), v = view.current, e = 0.08;
        view.current = { k: v.k + (f.k - v.k) * e, x: v.x + (f.x - v.x) * e, y: v.y + (f.y - v.y) * e };
      }
      draw(now);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  if (!data || !model) return <div class="sn-empty" ref={host}>Reading the run…</div>;
  const snap = data.snaps[day];
  const focus = picked ?? hover;
  // the neighbourhood of the focused seat: its own nodes and every seat it touched today or before
  const near = new Set<string>();
  if (focus) {
    near.add(focus);
    for (const a of model.arrows) if (a.from === focus || a.to === focus) { near.add(a.from); near.add(a.to); }
    for (const [a, b] of model.past) if (a === focus || b === focus) { near.add(a); near.add(b); }
    for (const r of model.policies) if (r.seat === focus && r.target) near.add(r.target);
    for (const l of model.sigLinks) if (l.owner === focus || l.reader === focus) { near.add(l.owner); near.add(l.reader); }
    for (const l of model.lookups) if (l.from === focus || l.to === focus) { near.add(l.from); near.add(l.to); }
  }
  const dim = (seat: string) => (focus && !near.has(seat) ? " dim" : "");
  const toWorld = (ev: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const v = view.current;
    return { x: (ev.clientX - r.left - size.w / 2) / v.k - v.x, y: (ev.clientY - r.top - size.h / 2) / v.k - v.y };
  };
  const grab = (id: string | null) => (ev: PointerEvent) => {
    ev.stopPropagation();
    (ev.currentTarget as Element).setPointerCapture?.(ev.pointerId);
    drag.current = { id, x: ev.clientX, y: ev.clientY, moved: false, view: view.current };
  };
  const onMove = (ev: PointerEvent) => {
    const g = drag.current;
    if (!g) return;
    if (Math.abs(ev.clientX - g.x) + Math.abs(ev.clientY - g.y) > 3) g.moved = true;
    if (!g.moved) return;
    if (g.id) {
      const node = sim.current.nodes.get(g.id);
      if (node) { node.pinned = toWorld(ev); sim.current.target = 0.25; }
    } else {
      touched.current = true;
      view.current = { ...g.view, x: g.view.x + (ev.clientX - g.x) / g.view.k, y: g.view.y + (ev.clientY - g.y) / g.view.k };
    }
  };
  const onUp = () => {
    const g = drag.current;
    drag.current = null;
    if (!g) return;
    if (g.id) {
      const node = sim.current.nodes.get(g.id);
      if (node) node.pinned = undefined;                       // like Obsidian: let go and it floats back
      sim.current.target = 0;
      if (!g.moved && g.id.startsWith("seat:")) { const s = g.id.slice(5); setPicked(picked === s ? null : s); }
    } else if (!g.moved) setPicked(null);
  };
  const toggle = (l: Layer) => { const next = new Set(on); if (next.has(l)) next.delete(l); else next.add(l); setOn(next); };
  const showNames = n <= 24;
  const rings = !!(run.manifest.switches?.machines || run.manifest.switches?.policies);
  const hubs = day >= 1 ? hubsOf(data, day) : new Set<string>();

  return (
    <div class="sn live" ref={host}>
      <svg ref={svg} class="sn-ring" role="img" aria-label={`The network of agents on day ${day}`}
        onPointerDown={grab(null)} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        onWheel={(ev) => {
          ev.preventDefault();
          touched.current = true;
          const r = svg.current!.getBoundingClientRect();
          const v = view.current;
          const k = Math.min(6, Math.max(0.15, v.k * (ev.deltaY < 0 ? 1.15 : 1 / 1.15)));
          const cx = ev.clientX - r.left - size.w / 2, cy = ev.clientY - r.top - size.h / 2;
          view.current = { k, x: v.x + cx / k - cx / v.k, y: v.y + cy / k - cy / v.k };
        }}>
        <defs>
          {/* clay, lit from the top left like the icons: discs (awake, asleep) and the small plates */}
          <radialGradient id="sn-clay" cx="0.42" cy="0.38" r="0.7" fx="0.3" fy="0.24">
            <stop offset="0" stop-color="#f8ead3" /><stop offset="0.55" stop-color="#e6c49b" /><stop offset="1" stop-color="#bf8a5c" />
          </radialGradient>
          <radialGradient id="sn-clay-dim" cx="0.42" cy="0.38" r="0.7" fx="0.3" fy="0.24">
            <stop offset="0" stop-color="#ddd2c0" /><stop offset="0.6" stop-color="#c2b096" /><stop offset="1" stop-color="#998670" />
          </radialGradient>
          <radialGradient id="sn-clay-plate" cx="0.42" cy="0.38" r="0.72" fx="0.3" fy="0.25">
            <stop offset="0" stop-color="#fbf1e0" /><stop offset="0.6" stop-color="#ecd3b0" /><stop offset="1" stop-color="#c99a6c" />
          </radialGradient>
          {(["gift", "hand-gift", "policy-message", "talk", "wake", "compute", "lookup"] as const).map((k) => (
            <marker id={`sn-head-${k}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M0 0L10 5L0 10z" class={`sn-head k-${k}`} />
            </marker>
          ))}
        </defs>
        <g data-world>
          {on.has("History") && model.past.map(([a, b, v]) => (
            <path class={`sn-past${focus && !(near.has(a) && near.has(b) && (a === focus || b === focus)) ? " dim" : ""}`}
              data-a={`seat:${a}`} data-b={`seat:${b}`} stroke-width={1 + 5 * Math.sqrt(v / model.most)} />
          ))}
          {model.sigLinks.map((l) => {
            const touch = !focus || l.owner === focus || l.reader === focus;
            const bend = model.sigLinks.some((m) => m.owner === l.reader && m.reader === l.owner) ? 22 : 9;
            return (
              <g class={`sn-sig${l.lit.length ? " lit" : ""}${touch ? "" : " dim"}`}>
                <path data-a={`seat:${l.owner}`} data-b={`seat:${l.reader}`} data-bend={bend} data-trim="3">
                  <title>{`${A(l.reader)} reads ${A(l.owner)}'s ${l.names.join(", ")}${l.claim ? " (a claim: it holds back while it is on)" : ""}${
                    l.lit.length ? `. Today a policy fired on ${l.lit.join(", ")}.` : ""}`}</title>
                </path>
                {l.lit.length > 0 && <circle class="sig-dot" r={4.5} data-a={`seat:${l.owner}`} data-b={`seat:${l.reader}`} data-bend={bend} data-phase={0} />}
              </g>
            );
          })}
          {model.chains.map((c, k) => c.hops.map(([a, b], i) => {
            const bend = model.sigLinks.some((m) => m.owner === b && m.reader === a) ? 22 : 9;
            return (
              <path class={`sn-chain${focus && a !== focus && b !== focus ? " dim" : ""}`} data-a={`seat:${a}`} data-b={`seat:${b}`}
                data-bend={bend} data-trim="3" style={`animation-delay:${(i * 0.5 + k * 0.15).toFixed(2)}s`}>
                <title>{chainTitle(c.chain)}</title>
              </path>
            );
          }))}
          {model.lookups.map((l) => (
            <g class={`sn-lookup${focus && l.from !== focus && l.to !== focus ? " dim" : ""}`}>
              <path data-a={`seat:${l.from}`} data-b={`seat:${l.to}`} data-bend={-16} data-trim="6" marker-end="url(#sn-head-lookup)">
                <title>{`${A(l.from)} looked up ${A(l.to)}'s program${l.credits ? ` (${l.credits} credits for the day's lookups)` : ""}`}</title>
              </path>
              <image href={iconUrl("lookup")} x={-9} y={-9} width={18} height={18} data-a={`seat:${l.from}`} data-b={`seat:${l.to}`}
                data-bend={-16} data-at={0.5} />
            </g>
          ))}
          {model.buildings.map((b) => <path class={`sn-own${dim(b.seat)}`} data-a={`seat:${b.seat}`} data-b={b.id} />)}
          {model.policies.map((r) => <path class={`sn-own policy${dim(r.seat)}`} data-a={`seat:${r.seat}`} data-b={r.id} />)}
          {model.policies.filter((r) => r.target).map((r) => (
            <path class={`sn-aim${r.fired ? " fired" : ""}${dim(r.seat)}`} data-a={r.id} data-b={`seat:${r.target}`} data-trim="4" />
          ))}
          {model.arrows.map((a, i) => {
            const from = on.has("Policies") && a.policy && model.policies.some((r) => r.id === `pol:${a.from}:${a.policy}`)
              ? `pol:${a.from}:${a.policy}` : `seat:${a.from}`;
            const twin = model.arrows.some((b) => b.from === a.to && b.to === a.from);
            const bend = twin ? 28 : 14 + (i % 3) * 6;
            const touch = !focus || a.from === focus || a.to === focus;
            const loads = a.item ? Math.min(3, Math.max(1, Math.ceil(Math.log10(a.qty + 1)))) : 1;
            return (
              <g class={`sn-arrow k-${a.kind}${touch ? "" : " dim"}`}>
                <path data-a={from} data-b={`seat:${a.to}`} data-bend={bend} data-trim={a.kind === "wake" ? "12" : "5"}
                  marker-end={`url(#sn-head-${a.kind})`}><title>{label(a)}</title></path>
                {a.kind !== "wake" && Array.from({ length: loads }, (_, j) => (
                  <g class="load" data-a={from} data-b={`seat:${a.to}`} data-bend={bend} data-phase={j / loads}>
                    {a.kind === "compute" ? <image href={iconUrl("compute-gift")} x={-12} y={-12} width={24} height={24} />
                      : a.item ? <><circle r={13} class={a.kind === "gift" ? "plate policy" : "plate"} />
                      <image href={iconUrl(a.item)} x={-10} y={-10} width={20} height={20} /></>
                      : <Letter byPolicy={a.kind === "policy-message"} />}
                  </g>
                ))}
              </g>
            );
          })}
          {model.buildings.map((b) => (
            <g data-node={b.id} class={`sn-bld${b.pending ? " pending" : ""}${dim(b.seat)}`}>
              <title>{`${A(b.seat)}'s ${b.type}, level ${b.level}${b.pending ? " (being built)" : ""}`}</title>
              {b.house
                ? <path class="house" d={`M${-6 - b.level} ${5 + b.level}V${-1}L0 ${-7 - b.level}L${6 + b.level} ${-1}V${5 + b.level}Z`} />
                : <><rect x={-(7 + 2 * b.level)} y={-(7 + 2 * b.level)} width={2 * (7 + 2 * b.level)} height={2 * (7 + 2 * b.level)}
                    rx={3} style={b.output ? `fill:${GOOD_COLOR[b.output]}` : ""} />
                  {b.output && <image href={iconUrl(b.output)} x={-(5 + 1.5 * b.level)} y={-(5 + 1.5 * b.level)}
                    width={2 * (5 + 1.5 * b.level)} height={2 * (5 + 1.5 * b.level)} />}</>}
            </g>
          ))}
          {model.policies.map((r) => (
            <g data-node={r.id} class={`sn-policy${r.fired ? " fired" : ""}${dim(r.seat)}`} onPointerDown={grab(r.id)}>
              <title>{r.title}</title>
              {r.fired && <circle r={12} class="glow" />}
              <circle r={9} class="policy-bg" />
              <image href={iconUrl("policy")} x={-8} y={-8} width={16} height={16} />
            </g>
          ))}
          {seats.map((s) => {
            const cell = data.summary.seatDays[s]?.[day]?.cell ?? "none";
            const asleep = cell === "asleep", failed = cell === "failed";
            const woke = cell.startsWith("woke-") && cell !== "woke-scheduled" && cell !== "woke-checkin";
            const k = programSize(snap, s).policies;
            const r = sim.current.nodes.get(`seat:${s}`)?.r ?? 16;
            const acts = day >= 1 && rings ? data.summary.programs?.actions[s]?.[day] : undefined;
            const claims = model.claims.get(s) ?? [];
            const ends = model.chains.filter((c) => c.hops.at(-1)?.[1] === s);
            const cue = day >= 1 ? cuesOf(data, day, s, hubs) : { badges: [], effort: "" };
            const badges: Badge[] = [...cue.badges.slice(0, 1), ...(cue.effort ? [effortBadge(cue.effort)] : []), ...cue.badges.slice(1)];
            if (ends.length) badges.splice(Math.min(badges.length, 2), 0, { icon: "cascade", title: `the end of a same-day chain: ${chainTitle(ends[0]!.chain)}` });
            if (claims.length) badges.splice(Math.min(badges.length, 3), 0, { icon: "claim", title: claims.map((c) =>
              `holds a claim: ${c.name} is on, and ${c.readers.map(A).join(", ")} hold${c.readers.length > 1 ? "" : "s"} back`).join("; ") });
            const state = failed ? "failed-turn" : asleep ? "asleep" : woke ? "woken" : cell === "woke-checkin" ? "checkin"
              : cell === "none" ? "" : "awake";
            return (
              <g data-node={`seat:${s}`} class={`sn-seat${asleep ? " asleep" : ""}${failed ? " failed" : ""}${picked === s ? " picked" : ""}${dim(s)}`}
                tabIndex={0} role="button" aria-label={`${A(s)}: ${asleep ? "asleep" : failed ? "failed" : "awake"}, ${k} policies`}
                onPointerDown={grab(`seat:${s}`)} onKeyDown={(e) => { if (e.key === "Enter") setPicked(picked === s ? null : s); }}
                onMouseEnter={() => setHover(s)} onMouseLeave={() => setHover(null)}>
                <title>{[`${A(s)}: ${asleep ? "asleep" : failed ? "could not take its turn" : "awake"}, ${k} ${k === 1 ? "policy" : "policies"}`,
                  ...(acts ? [actionsText(acts)] : []), ...badges.map((b) => b.title)].join("\n")}</title>
                {woke && <circle class="sun-ring" r={r + r * 0.15 + 3} />}
                {acts && <ActionsRing r={r} a={acts} />}
                <circle r={r} class="disc" />
                {state ? <image class={`state s-${state}`} href={iconUrl(state)} x={-r * 0.6} y={-r * 0.6} width={r * 1.2} height={r * 1.2} />
                  : k > 0 && <text class="policies" y={6}>{k}</text>}
                {(showNames || focus === s) && <text class="name" y={r + 20}>{A(s)}</text>}
                {badges.slice(0, 2).map((b, i) => (
                  <image class="badge" href={iconUrl(b.icon)} x={i ? -r - 12 : r * 0.5 - 4} y={-r - 10} width={20} height={20} />
                ))}
              </g>
            );
          })}
        </g>
      </svg>
      <div class="sn-layers" role="group" aria-label="Show">
        {LAYERS.map((l) => (
          <button aria-pressed={on.has(l)} onClick={() => toggle(l)}>{l}</button>
        ))}
        <button class="fit" aria-pressed={false} onClick={() => { touched.current = false; }} title="Follow the whole graph again">Fit</button>
      </div>
      <div class="sn-tools">
        <button type="button" aria-expanded={keyOpen} onClick={() => setKeyOpen(!keyOpen)}>Key</button>
        {keyOpen && <Key on={on} rings={rings} onClose={() => setKeyOpen(false)} />}
      </div>
      {day < 1 && <p class="sn-day0">Day 0: nothing has happened yet. Press play.</p>}
      {picked && snap && <SeatCard seat={picked} snap={snap} data={data} day={day} arrows={arrowsOf(data, day)} onClose={() => setPicked(null)} />}
    </div>
  );
}

function curve(p: { x: number; y: number }, q: { x: number; y: number }, bend: number, trim = 0) {
  const c = control(p, q, bend);
  let ex = q.x, ey = q.y;
  if (trim) {
    const dx = q.x - c.x, dy = q.y - c.y, l = Math.hypot(dx, dy) || 1;
    ex = q.x - (dx / l) * trim;
    ey = q.y - (dy / l) * trim;
  }
  return `M${p.x.toFixed(1)} ${p.y.toFixed(1)}Q${c.x.toFixed(1)} ${c.y.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
}
/** The control point: off the straight line by `bend`, to the left of the direction, so a two-way pair parts. */
function control(p: { x: number; y: number }, q: { x: number; y: number }, bend: number) {
  const dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1;
  return { x: (p.x + q.x) / 2 - (dy / l) * bend, y: (p.y + q.y) / 2 + (dx / l) * bend };
}
function along(p: { x: number; y: number }, q: { x: number; y: number }, bend: number, t: number) {
  const c = control(p, q, bend);
  return { x: (1 - t) ** 2 * p.x + 2 * (1 - t) * t * c.x + t * t * q.x, y: (1 - t) ** 2 * p.y + 2 * (1 - t) * t * c.y + t * t * q.y };
}

function label(a: Arrow) {
  const n = a.count > 1 ? ` (${a.count} times)` : "";
  const from = A(a.from), to = A(a.to);
  if (a.kind === "gift") return `${from}'s policy sent ${to} ${a.qty} ${a.item}${n}`;
  if (a.kind === "hand-gift") return `${from} gave ${to} ${a.qty} ${a.item}${n}`;
  if (a.kind === "policy-message") return `${from}'s policy sent ${to} a message${n}`;
  if (a.kind === "talk") return `${from} wrote to ${to}${n}`;
  if (a.kind === "compute") return `${from} sent ${to} ${a.qty} compute credit${a.qty === 1 ? "" : "s"}`;
  return `${from} woke ${to}`;
}

function Moon({ x, y, r }: { x: number; y: number; r: number }) {
  const s = r * 1.2;
  return <image class="moon" href={iconUrl("asleep")} x={x - s / 2} y={y - s / 2} width={s} height={s} />;
}
/** A small icon beside an agent's disc; every badge also goes in the disc's tooltip. */
interface Badge { icon: string; title: string }

const effortBadge = (effort: string): Badge => ({ icon: effort === "low" ? "effort-low" : effort === "medium" ? "effort-medium"
  : "effort-high", title: `thought at ${effort} effort today` });

/** The agents whose signals the most other agents' programs read today (when that is more than one), ties included. */
function hubsOf(data: RunData, day: number): Set<string> {
  const readers = data.summary.programs?.readers[day] ?? {};
  const most = Math.max(0, ...Object.values(readers).map((r) => r.length));
  return new Set(most > 1 ? Object.entries(readers).filter(([, r]) => r.length === most).map(([s]) => s) : []);
}

/** An agent's day as badges, most telling first: refused, program edited, compute sent, busy hub; and its effort. */
function cuesOf(data: RunData, day: number, s: string, hubs: Set<string>): { badges: Badge[]; effort: string } {
  const { summary } = data;
  const badges: Badge[] = [];
  const edits = summary.programs?.edits[day]?.filter((e) => e.seat === s) ?? [];
  const acts = summary.programs?.actions[s]?.[day];
  const firings = (summary.firings[day] ?? []).filter((f) => f.seat === s && f.outcome !== "applied");
  const refusedEdits = edits.filter((e) => e.kind === "refused" || e.kind === "conflict");
  const refused = (acts?.refusedManual ?? 0) + firings.length + refusedEdits.length;
  if (refused) badges.push({ icon: "refused", title: `refused today: ${[
    acts?.refusedManual ? `${acts.refusedManual} action${acts.refusedManual > 1 ? "s" : ""} by hand` : "",
    ...firings.map((f) => `policy ${f.name ?? f.policy} (${f.reason})`), ...refusedEdits.map((e) => e.text)].filter(Boolean).join("; ")}` });
  const saved = edits.filter((e) => e.kind === "accepted");
  if (saved.length) badges.push({ icon: "program-edit", title: `changed its program today: ${saved.map((e) => e.text).join("; ")}` });
  const sent = summary.activity.filter((a) => a.kind === "compute" && a.from === `seat:${s}` && (a.perDay[day] ?? 0) > 0);
  if (sent.length) badges.push({ icon: "compute-gift", title: `sent compute credits today to ${sent.map((a) => `${A(a.to.slice(5))} (${a.perDay[day]})`).join(", ")}` });
  if (hubs.has(s)) badges.push({ icon: "busy-hub", title: `busy hub: ${summary.programs.readers[day]![s]!.map(A).join(", ")} read its signals today` });
  const cell = summary.seatDays[s]?.[day];
  const awake = cell && cell.cell !== "asleep" && cell.cell !== "none" && cell.cell !== "failed";
  return { badges, effort: awake ? cell.effort : "" };
}
function Letter({ byPolicy }: { byPolicy: boolean }) {
  return <image href={iconUrl(byPolicy ? "message-policy" : "message-hand")} x={-14} y={-14} width={28} height={28} />;
}

function Key({ on, rings, onClose }: { on: Set<Layer>; rings: boolean; onClose: () => void }) {
  return (
    <div class="sn-key" role="dialog" aria-label="Key" onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" class="x" aria-label="Close key" onClick={onClose}>×</button>
      <span><img src={iconUrl("awake")} width={20} height={20} alt="" />awake · bigger disc = more policies</span>
      <span><img src={iconUrl("asleep")} width={20} height={20} alt="" />asleep</span>
      <span><img src={iconUrl("woken")} width={20} height={20} alt="" />woken early (gold ring)</span>
      <span><img src={iconUrl("checkin")} width={20} height={20} alt="" />free check-in after a long sleep</span>
      <span><img src={iconUrl("failed-turn")} width={20} height={20} alt="" />its turn failed</span>
      <span><img src={iconUrl("effort-low")} width={20} height={20} alt="" /><img src={iconUrl("effort-medium")} width={20} height={20} alt="" />
        <img src={iconUrl("effort-high")} width={20} height={20} alt="" />thought at low · medium · high effort</span>
      <span><img src={iconUrl("program-edit")} width={20} height={20} alt="" />changed its program today</span>
      <span><img src={iconUrl("refused")} width={20} height={20} alt="" />an action or edit was refused</span>
      <span><img src={iconUrl("compute-gift")} width={20} height={20} alt="" />sent compute credits</span>
      <span><img src={iconUrl("busy-hub")} width={20} height={20} alt="" />busy hub: most agents read its signals</span>
      {on.has("Goods") && <span><i class="key-line k-gift" />goods sent by a policy</span>}
      {on.has("Goods") && <span><i class="key-line k-hand-gift" />goods given by hand</span>}
      {on.has("Messages") && <span><img src={iconUrl("message-policy")} width={20} height={20} alt="" />message sent by a policy</span>}
      {on.has("Messages") && <span><img src={iconUrl("message-hand")} width={20} height={20} alt="" />message written by hand</span>}
      {on.has("Messages") && <span><i class="key-line k-wake" />woke another agent</span>}
      {on.has("Policies") && <span><img src={iconUrl("policy")} width={20} height={20} alt="" />a policy (gold ring: fired today)</span>}
      {rings && <span><svg width="22" height="22" viewBox="-11 -11 22 22"><circle r={6} class="key-awake" />
        <path class="act hand" d="M0 -9A9 9 0 0 1 8.5 -3" /><path class="act pol" d="M8.6 -1.5A9 9 0 0 1 3 8.5" />
        <path class="act only" d="M1.5 8.9A9 9 0 0 1 -7 5.6" /><path class="act free" d="M-8 4A9 9 0 0 1 -1.5 -8.9" /></svg>
        actions: by hand · by policies · policy-only</span>}
      {on.has("Programs") && <span><i class="key-line sig" />reads another agent's signal</span>}
      {on.has("Programs") && <span><img src={iconUrl("signal-link")} width={20} height={20} alt="" />gold: a policy fired on it today</span>}
      {on.has("Programs") && <span><img src={iconUrl("cascade")} width={20} height={20} alt="" />end of a same-day chain</span>}
      {on.has("Programs") && <span><img src={iconUrl("claim")} width={20} height={20} alt="" />holds a claim others respect</span>}
      {on.has("Programs") && <span><img src={iconUrl("lookup")} width={20} height={20} alt="" />looked up a program</span>}
      {on.has("Buildings") && <span><svg width="22" height="16" viewBox="-11 -8 22 16"><rect x={-7} y={-7} width={14} height={14} rx={3} style={`fill:${GOOD_COLOR.grain}`} /></svg>a building, with what it makes</span>}
      {on.has("History") && <span><i class="key-line past" />worked together before</span>}
      <span class="hint">drag to move · scroll to zoom · click an agent</span>
    </div>
  );
}

/** The day's actions as a thin ring of slots: by hand, shared ones used by policies, policy-only ones; unused are faint. */
function ActionsRing({ r, a }: { r: number; a: ActionUse }) {
  const slots: string[] = [];
  for (let i = 0; i < a.shared; i++) slots.push(i < a.manual ? "hand" : i < a.manual + a.sharedByPolicy ? "pol" : "free");
  for (let i = 0; i < a.only; i++) slots.push(i < a.onlyUsed ? "only" : "free");
  for (let i = 0; i < a.halls; i++) slots.push(i < a.hallUsed ? "only" : "free");
  if (!slots.length) return null;
  const R = r + 5.5, gap = Math.min(0.12, 0.6 / slots.length), step = (2 * Math.PI) / slots.length;
  const at = (t: number) => `${(R * Math.cos(t - Math.PI / 2)).toFixed(2)} ${(R * Math.sin(t - Math.PI / 2)).toFixed(2)}`;
  return (
    <g class="acts">
      {slots.map((c, i) => <path class={`act ${c}`} d={`M${at(i * step + gap / 2)}A${R} ${R} 0 0 1 ${at((i + 1) * step - gap / 2)}`} />)}
    </g>
  );
}

function actionsText(a: ActionUse) {
  const extra = a.halls ? ` and ${a.halls} guild hall` : "";
  return `actions today: ${a.manual} by hand, ${a.sharedByPolicy} shared by policies, ${a.onlyUsed + a.hallUsed} policy-only`
    + ` (of ${a.shared} shared and ${a.only} policy-only${extra})`
    + (a.refusedManual || a.refusedPolicy ? `; refused: ${a.refusedManual} by hand, ${a.refusedPolicy} by policies` : "");
}

/** A same-day chain, step by step. */
function chainTitle(c: Chain) {
  return c.steps.map((s) => s.kind === "firing" ? `${A(s.seat)}'s policy ${s.name} fired`
    : s.kind === "hand" ? `${A(s.seat)} set ${s.name} by hand (${valueText(s.value)})`
      : `${A(s.seat)}'s ${s.name} ${s.rose ? "turned on" : `was ${valueText(s.value)}`}`).join(", then ");
}

// ---- the seat card: one seat in plain words ----

const OP: Record<string, string> = { "<": "below", "<=": "at most", ">": "above", ">=": "at least", "==": "exactly" };
type Sig = AutoSnapshot["signals"][number];

function signalText(sig: Sig | undefined, all: Sig[], depth = 0): string {
  if (!sig) return "an unknown signal";
  const g = sig.good as string | undefined, op = OP[String(sig.op)] ?? String(sig.op ?? ""), num = sig.n as number | undefined;
  switch (sig.kind) {
    case "stock": return `its ${g} is ${op} ${num}`;
    case "coin": return `its coin is ${op} ${num}`;
    case "workers": return `its workers are ${op} ${num}`;
    case "settlement": return `the settlement holds ${op} ${num} ${g}`;
    case "shortage": return `the settlement runs short of ${g}`;
    case "order": return `a castle order still needs ${op} ${num} ${g}`;
    case "listing": return `${A(String(sig.seat))} offers ${op} ${num} ${g}`;
    case "flag": return `${A(String(sig.seat))} raises "${String(sig.flag).replace(/-/g, " ")}"`;
    case "inbox": {
      const from = (sig.from as string[] | undefined) ?? [];
      return `it got ${op} ${num} "${sig.tag}"${g ? ` ${g}` : ""} messages${from.length ? ` from ${from.map(A).join(", ")}` : ""}`;
    }
    case "all": case "any": {
      if (depth > 3) return sig.kind === "all" ? "all of several signals" : "one of several signals";
      const parts = ((sig.of as string[]) ?? []).map((id) => signalText(all.find((x) => x.id === id), all, depth + 1));
      return parts.join(sig.kind === "all" ? " and " : " or ");
    }
    default: return String(sig.id);
  }
}

export function policyText(pol: AutoSnapshot["policies"][number], auto: AutoSnapshot) {
  const when = signalText(auto.signals.find((s) => s.id === pol.when), auto.signals);
  const d = pol.do as Record<string, unknown>;
  const act = typeof d.give === "string" ? `give ${A(d.give)} ${d.qty} ${d.good}`
    : d.fill !== undefined ? `fill requests for ${d.good}, up to ${d.max}`
      : typeof d.send === "string" ? `tell ${A(d.send)} "${d.tag}${d.good ? ` ${d.good}` : ""}"`
        : typeof d.compute === "string" ? `send ${A(d.compute)} ${d.credits} credits of tomorrow's grant`
        : JSON.stringify(d);
  return { when: pol.trigger === "rise" ? `As soon as ${when}` : `Whenever ${when}`, act };
}

/** An agent's program on the card: its signals with today's values, who reads them, and the policies that fired today. */
function ProgramCard({ seat, data, day }: { seat: string; data: RunData; day: number }) {
  const prog = programOf(data.snaps[day], seat);
  if (!prog) return null;
  const reads = data.summary.programs?.reads[day] ?? [];
  const fired = (data.summary.firings[day] ?? []).filter((f) => f.seat === seat && f.outcome !== "refused");
  const firedIds = new Set(fired.map((f) => f.policy.slice(f.policy.lastIndexOf("/") + 1)));
  const shown = prog.policies.filter((p) => firedIds.has(p.id)).slice(0, 8);
  const theirs = reads.filter((r) => r.reader === seat && r.owner !== seat);
  return (
    <>
      <h3><img src={iconUrl("program")} width={16} height={16} alt="" /> Program <span class="muted">{prog.signals.length} signals ·
        {" "}{prog.policies.length} policies</span></h3>
      {prog.signals.length > 0 && (
        <ul class="signals">
          {prog.signals.map((g) => {
            const readers = [...new Set(reads.filter((r) => r.owner === seat && r.sid === g.id && r.reader !== seat).map((r) => r.reader))];
            return (
              <li><img src={iconUrl(`signal-${g.kind}`)} width={16} height={16} alt={g.kind} title={g.kind} />
                <b>{g.name}</b> <span class={`val${g.broken ? " bad" : ""}`}>{g.broken ? "broken" : valueText(g.value)}</span>
                {readers.length > 0 && <span class="muted"> · read by {readers.map(A).join(", ")}</span>}</li>
            );
          })}
        </ul>
      )}
      {theirs.length > 0 && <p class="muted small">Reads {[...new Set(theirs.map((r) => `${A(r.owner)}'s ${r.name}`))].join(", ")}.</p>}
      {shown.length > 0 ? (
        <ul class="policies">
          {shown.map((p) => {
            const w = policyWords(p);
            const loops = fired.find((f) => f.policy.slice(f.policy.lastIndexOf("/") + 1) === p.id)?.loops ?? [];
            return <li class="fired"><b>{p.name}</b>{p.import && <span class="muted small"> <img src={iconUrl("library")} width={14}
              height={14} alt="library" title="imported from the library" /> from {A(p.import_author ?? p.import)}</span>}: <span class="when">when {w.when},</span> {w.do}.<b class="fired-tag">fired today</b>
              {loops.map((l) => <div class="loop muted small"><img src={iconUrl("loop")} width={14} height={14} alt="loop" /> {loopWords(l)}</div>)}</li>;
          })}
        </ul>
      ) : <p class="muted small">No policy fired today.</p>}
      <p class="muted small">Every policy in plain words: Advanced, Programs.</p>
    </>
  );
}

function SeatCard({ seat, snap, data, day, arrows, onClose }: { seat: string; snap: Snapshot; data: RunData; day: number;
  arrows: Arrow[]; onClose: () => void }) {
  const s = snap.seats[seat];
  const auto = s?.auto;
  const cell = data.summary.seatDays[seat]?.[day];
  const fired = new Set((data.summary.firings[day] ?? []).filter((f) => f.seat === seat && f.outcome === "applied").map((f) => f.policy));
  const status = !cell || cell.cell === "none" ? "" : cell.cell === "asleep" ? "Asleep"
    : cell.cell === "failed" ? "Could not take its turn"
      : cell.cell === "woke-scheduled" ? "Woke up as planned"
      : cell.cell === "woke-checkin" ? "Free check-in after 10 days asleep"
        : cell.cell === "woke-signal" ? "Woke up early: one of its own signals rose"
        : cell.cell === "woke-policy" ? "Woke up early: one of its own policies asked to wake"
        : cell.cell === "woke-error" ? `Woken early: its signal ${cell.wake?.signal ?? ""} broke the day before`
          : cell.cell.startsWith("woke-") ? `Woken early by ${cell.wake?.by ? A(cell.wake.by) : "a message"}` : "Awake";
  const stock = Object.entries(s?.stock ?? {}).filter(([, v]) => v > 0);
  const prog = programOf(snap, seat);
  const mine = arrows.filter((a) => a.from === seat || a.to === seat);
  return (
    <aside class="sn-card" onPointerDown={(e) => e.stopPropagation()} aria-label={`${A(seat)} on day ${day}`}>
      <header>
        <h2>{A(seat)}</h2>
        <button class="icon-btn close" aria-label="Close" onClick={onClose}>×</button>
      </header>
      <p class={`status${cell?.cell === "failed" ? " bad" : ""}`}>{status}</p>
      <AgentMind data={data} day={day} seat={seat} />
      <div class="holdings">
        <span><GoodIcon good="coin" size={18} /> {s?.coin ?? 0}</span>
        {stock.map(([g, v]) => <span><GoodIcon good={g} size={18} /> {v}</span>)}
      </div>
      {mine.length > 0 && (
        <>
          <h3>Today</h3>
          <ul class="today">{mine.map((a) => <li>{label(a)}</li>)}</ul>
        </>
      )}
      {prog ? <ProgramCard seat={seat} data={data} day={day} /> : <>
      <h3>Policies {auto?.policies.length ? <span class="muted">{auto.policies.length}</span> : null}</h3>
      {auto?.policies.length ? (
        <ul class="policies">
          {auto.policies.map((p) => {
            const t = policyText(p, auto);
            return <li class={fired.has(p.id) ? "fired" : ""}><span class="when">{t.when},</span> {t.act}.
              {fired.has(p.id) && <b class="fired-tag">fired today</b>}</li>;
          })}
        </ul>
      ) : <p class="muted">No policies yet: it acts only when awake.</p>}</>}
      {auto?.sleep && <p class="muted">Sleeping until {String(auto.sleep.until)}.</p>}
      <Conversation data={data} day={day} seat={seat} />
    </aside>
  );
}

