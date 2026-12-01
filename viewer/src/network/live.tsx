// Modular Live Network shell: orchestrates Force | Ring | Roles layouts, camera pan/zoom,
// hover spotlight focus, floating Edge Inspector tooltips, and clicking agents to open CharacterCard.
// Pure graph/ring/layout math lives in `./model.ts`; SVG rendering lives in `./rings.tsx`.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { CharacterCard, legacyPolicyText, seatSwatch } from "../city/character-card";
import { naturalSort, type Run } from "../load";
import { loadAll, type RunData } from "../story";
import type { AutoSnapshot } from "../types";
import { Sim } from "./force";
import {
  buildLiveModel,
  chainTitle,
  computeLayoutPositions,
  cuesOf,
  effortBadge,
  hubsOf,
  INDUSTRY_META,
  LAYERS,
  policyHaloOf,
  specializationOf,
  type Badge,
  type Layer,
  type LayoutMode,
  type RoleColumn,
} from "./model";
import { along, clampTooltipPos, curve, EdgeLayers, EdgeTooltipView, NetworkKey, RoleColumnHeaders, SeatNode, type EdgeTooltip } from "./rings";
import { programSize } from "./summary";
import "./simple.css";

export { buildLiveModel, clampTooltipPos, computeLayoutPositions, INDUSTRY_META, policyHaloOf, specializationOf };
export const HOVER_HYSTERESIS_MS = 100;
export function policyText(pol: AutoSnapshot["policies"][number], auto: AutoSnapshot) {
  return legacyPolicyText(pol, auto);
}

const LAYOUT_MODES: readonly { id: LayoutMode; label: string; title: string }[] = [
  { id: "force", label: "Force", title: "Sparse top-K force layout with hard node separation" },
  { id: "ring", label: "Ring", title: "Clean geometric circle — zero overlap ever" },
  { id: "roles", label: "Roles", title: "Grouped left-to-right by dominant industry" },
];

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function LiveNetwork({ run, day, data: externalData, compact }: { run: Run; day: number; data?: RunData | null; compact?: boolean }) {
  const [loadedData, setLoadedData] = useState<RunData | null>(externalData ?? null);
  const data = externalData ?? loadedData;
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("force");
  const [on, setOn] = useState<Set<Layer>>(new Set([
    "Buildings", "Policies", "Goods", "Messages", "History",
    ...(run.manifest.switches?.machines ? ["Programs" as const] : []),
  ]));
  const [picked, setPicked] = useState<string | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [edgeTip, setEdgeTip] = useState<EdgeTooltip | null>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const host = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const sim = useRef(new Sim({ minSeatDist: 155 }));
  const modeRef = useRef<LayoutMode>(layoutMode);
  modeRef.current = layoutMode;
  const view = useRef({ k: 1, x: 0, y: 0 });
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const fitted = useRef(false);
  const touched = useRef(false);
  const geomDirty = useRef(true);
  type View = { k: number; x: number; y: number };
  const drag = useRef<{ id: string | null; x: number; y: number; moved: boolean; view: View } | null>(null);
  const hoverTimer = useRef<number | null>(null);
  const edgeTimer = useRef<number | null>(null);
  const clearHoverTimers = () => {
    if (hoverTimer.current !== null) { clearTimeout(hoverTimer.current); hoverTimer.current = null; }
    if (edgeTimer.current !== null) { clearTimeout(edgeTimer.current); edgeTimer.current = null; }
  };
  useEffect(() => clearHoverTimers, []);

  useEffect(() => {
    if (externalData) { setLoadedData(externalData); return; }
    let live = true;
    loadAll(run).then((d) => live && setLoadedData(d));
    return () => { live = false; };
  }, [run, externalData]);

  useEffect(() => {
    fitted.current = false;
    touched.current = false;
    setPicked(null);
    setEdgeTip(null);
  }, [run]);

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

  const seats = useMemo(() => naturalSort(run.manifest.seats), [run.manifest.seats]);
  const n = seats.length;
  const rulesTable = run.manifest.rules as { extractors?: Record<string, string>; processors?: Record<string, [string, string]> };
  const model = useMemo(() => (data ? buildLiveModel(run, data, day, on) : null), [data, day, on, run]);

  const roleColumns = useMemo<RoleColumn[]>(() => {
    if (layoutMode !== "roles" || !data) return [];
    return computeLayoutPositions("roles", seats, data.snaps[day], rulesTable).columns;
  }, [layoutMode, seats, data, day, rulesTable]);

  const fitView = (): View => {
    const b = sim.current.bounds(), s = sizeRef.current;
    const extraTop = modeRef.current === "roles" ? 70 : 0;
    const spanW = Math.max(140, b.x1 - b.x0 + 180);
    const spanH = Math.max(140, b.y1 - b.y0 + 180 + extraTop);
    const k = Math.min(1.55, (s.w * 0.88) / spanW, (s.h * 0.84) / spanH);
    return { k: Math.max(0.22, k), x: -(b.x0 + b.x1) / 2, y: -(b.y0 + b.y1 - extraTop * 0.4) / 2 };
  };

  useLayoutEffect(() => {
    if (!model || !data) return;
    sim.current.set(model.specs, model.links, seats);
    if (layoutMode === "force") {
      if (!fitted.current) { sim.current.settle(360); view.current = fitView(); fitted.current = true; }
    } else {
      const { positions } = computeLayoutPositions(layoutMode, seats, data.snaps[day], rulesTable);
      for (const [id, pt] of positions) {
        const node = sim.current.nodes.get(id);
        if (node) { node.x = pt.x; node.y = pt.y; node.vx = 0; node.vy = 0; }
      }
      sim.current.alpha = 0;
      if (!touched.current || !fitted.current) { view.current = fitView(); fitted.current = true; }
    }
    geomDirty.current = true;
    draw(performance.now());
  }, [model, layoutMode]);

  const draw = (now: number) => {
    const root = svg.current;
    if (!root) return;
    const N = sim.current.nodes;
    const v = view.current, s = sizeRef.current;
    root.querySelector("[data-world]")?.setAttribute("transform",
      `translate(${s.w / 2} ${s.h / 2}) scale(${v.k.toFixed(4)}) translate(${v.x.toFixed(1)} ${v.y.toFixed(1)})`);
    const updateGeom = geomDirty.current;
    if (updateGeom) {
      geomDirty.current = false;
      root.querySelectorAll<SVGGElement>("[data-node]").forEach((el) => {
        const p = N.get(el.dataset.node!);
        if (p) el.setAttribute("transform", `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
      });
    }
    const still = reduced();
    root.querySelectorAll<SVGElement>("[data-a]").forEach((el) => {
      const isPath = el.tagName === "path";
      if (isPath && !updateGeom && el.hasAttribute("d")) return;
      const p = N.get(el.dataset.a!), q = N.get(el.dataset.b!);
      if (!p || !q) return;
      const bend = Number(el.dataset.bend ?? 0), trim = el.dataset.trim ? q.r + Number(el.dataset.trim) : 0;
      if (isPath) { el.setAttribute("d", curve(p, q, bend, trim)); return; }
      const period = 2100, t = el.dataset.at ? Number(el.dataset.at)
        : still ? 0.5 : ((now / period + Number(el.dataset.phase ?? 0)) % 1);
      const m = along(p, q, bend, t);
      el.setAttribute("transform", `translate(${m.x.toFixed(1)} ${m.y.toFixed(1)})`);
    });
  };

  useEffect(() => {
    let raf = 0;
    const tick = (now: number) => {
      if (modeRef.current === "force" && sim.current.hot) {
        sim.current.step();
        geomDirty.current = true;
      }
      if (!touched.current && fitted.current) {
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
  const edgeFocus = edgeTip ? { from: edgeTip.from, to: edgeTip.to } : null;

  // Spotlight neighborhood: agent's exact supply, message, and signal peers (or hovered edge's two endpoints)
  const near = new Set<string>();
  if (edgeFocus) {
    near.add(edgeFocus.from);
    near.add(edgeFocus.to);
  } else if (focus) {
    near.add(focus);
    for (const a of model.arrows) if (a.from === focus || a.to === focus) { near.add(a.from); near.add(a.to); }
    for (const [a, b] of model.past) if (a === focus || b === focus) { near.add(a); near.add(b); }
    const h = model.halosBySeat.get(focus);
    if (h) for (const arc of h.arcs) if (arc.target) near.add(arc.target);
    for (const l of model.sigLinks) if (l.owner === focus || l.reader === focus) { near.add(l.owner); near.add(l.reader); }
    for (const l of model.lookups) if (l.from === focus || l.to === focus) { near.add(l.from); near.add(l.to); }
  }
  const hasSpotlight = !!(focus || edgeFocus);

  const toWorld = (ev: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const v = view.current;
    return { x: (ev.clientX - r.left - size.w / 2) / v.k - v.x, y: (ev.clientY - r.top - size.h / 2) / v.k - v.y };
  };
  const grab = (id: string | null) => (ev: PointerEvent) => {
    ev.stopPropagation();
    clearHoverTimers();
    setEdgeTip(null);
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
      if (node) {
        const pt = toWorld(ev);
        if (layoutMode === "force") { node.pinned = pt; sim.current.target = 0.25; }
        else { node.x = pt.x; node.y = pt.y; }
        geomDirty.current = true;
      }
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
      if (node) node.pinned = undefined;
      sim.current.target = 0;
      if (!g.moved && g.id.startsWith("seat:")) { const s = g.id.slice(5); setPicked(picked === s ? null : s); }
    } else if (!g.moved) setPicked(null);
  };

  // Brief exit hysteresis (~100ms) keeps the 15%-dimming spotlight rock-steady while crossing small gaps between nodes & edges.
  const onSeatHover = (s: string | null) => {
    if (drag.current?.moved) return;
    if (s !== null) {
      clearHoverTimers();
      setEdgeTip(null);
      setHover(s);
    } else {
      if (hoverTimer.current !== null) clearTimeout(hoverTimer.current);
      hoverTimer.current = window.setTimeout(() => { hoverTimer.current = null; setHover(null); }, HOVER_HYSTERESIS_MS);
    }
  };
  const onEdgeHover = (ev: MouseEvent, tip: Omit<EdgeTooltip, "x" | "y">) => {
    if (drag.current?.moved) return;
    const rect = host.current?.getBoundingClientRect();
    if (!rect) return;
    clearHoverTimers();
    setHover(null);
    const { x, y } = clampTooltipPos(ev.clientX, ev.clientY, rect);
    setEdgeTip({ ...tip, x, y });
  };
  const onEdgeLeave = () => {
    if (edgeTimer.current !== null) clearTimeout(edgeTimer.current);
    edgeTimer.current = window.setTimeout(() => { edgeTimer.current = null; setEdgeTip(null); }, HOVER_HYSTERESIS_MS);
  };
  const toggle = (l: Layer) => { const next = new Set(on); if (next.has(l)) next.delete(l); else next.add(l); setOn(next); };
  const switchLayout = (m: LayoutMode) => {
    touched.current = false;
    if (m === "force") fitted.current = false;
    setLayoutMode(m);
  };
  const showNames = n <= 32;
  const hubs = day >= 1 ? hubsOf(data, day) : new Set<string>();

  return (
    <div class={`sn live${compact ? " compact" : ""}`} ref={host}>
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
          {layoutMode === "roles" && <RoleColumnHeaders columns={roleColumns} />}
          <EdgeLayers
            model={model}
            on={on}
            focus={focus}
            edgeFocus={edgeFocus}
            near={near}
            onEdgeHover={onEdgeHover}
            onEdgeLeave={onEdgeLeave}
          />
          {seats.map((s) => {
            const cell = data.summary.seatDays[s]?.[day]?.cell ?? "none";
            const asleep = cell === "asleep", failed = cell === "failed";
            const woke = cell.startsWith("woke-") && cell !== "woke-scheduled" && cell !== "woke-checkin";
            const k = programSize(snap, s).policies;
            const r = sim.current.nodes.get(`seat:${s}`)?.r ?? 18;
            const acts = day >= 1 ? data.summary.programs?.actions[s]?.[day] : undefined;
            const claims = model.claims.get(s) ?? [];
            const ends = model.chains.filter((c) => c.hops.at(-1)?.[1] === s);
            const cue = day >= 1 ? cuesOf(data, day, s, hubs) : { badges: [], effort: "" };
            const badges: Badge[] = [...cue.badges.slice(0, 1), ...(cue.effort ? [effortBadge(cue.effort)] : []), ...cue.badges.slice(1)];
            if (ends.length) badges.splice(Math.min(badges.length, 2), 0, { icon: "cascade", title: `the end of a same-day chain: ${chainTitle(ends[0]!.chain)}` });
            if (claims.length) badges.splice(Math.min(badges.length, 3), 0, { icon: "claim", title: claims.map((c) =>
              `holds a claim: ${c.name} is on, and ${c.readers.join(", ")} hold back`).join("; ") });
            const state = failed ? "failed-turn" : asleep ? "asleep" : woke ? "woken" : cell === "woke-checkin" ? "checkin"
              : cell === "none" ? "" : "awake";
            return (
              <SeatNode
                seat={s}
                r={r}
                k={k}
                state={state}
                asleep={asleep}
                failed={failed}
                woke={woke}
                picked={picked === s}
                focused={focus === s}
                dimmed={hasSpotlight && !near.has(s)}
                showName={showNames}
                spec={model.specsBySeat.get(s)}
                halo={model.halosBySeat.get(s)}
                acts={acts}
                badges={badges}
                onGrab={grab(`seat:${s}`)}
                onPick={() => setPicked(picked === s ? null : s)}
                onHover={onSeatHover}
              />
            );
          })}
        </g>
      </svg>

      {edgeTip && <EdgeTooltipView tip={edgeTip} />}

      {/* Decoupled Network Toolbar: Layout Selector (Force | Ring | Roles) + Layer Toggles */}
      <div class="sn-toolbar">
        <div class="sn-layout-pick" role="group" aria-label="Layout">
          {LAYOUT_MODES.map((m) => (
            <button type="button" aria-pressed={layoutMode === m.id} title={m.title} onClick={() => switchLayout(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
        <div class="sn-layers" role="group" aria-label="Show">
          {LAYERS.map((l) => (
            <button aria-pressed={on.has(l)} onClick={() => toggle(l)}>{l}</button>
          ))}
          <button class="fit" aria-pressed={false} onClick={() => { touched.current = false; }} title="Fit graph cleanly">Fit</button>
        </div>
      </div>

      <div class="sn-tools">
        <button type="button" aria-expanded={keyOpen} onClick={() => setKeyOpen(!keyOpen)}>Key</button>
        {keyOpen && <NetworkKey on={on} onClose={() => setKeyOpen(false)} />}
      </div>
      {day < 1 && <p class="sn-day0">Day 0: nothing has happened yet. Press play.</p>}
      {picked && snap && (
        <CharacterCard
          seat={picked}
          day={day}
          snapshot={snap}
          prevSnapshot={data.snaps[day - 1]}
          data={data}
          swatch={parseInt(seatSwatch(picked).slice(1), 16)}
          onClose={() => setPicked(null)}
          onPickSeat={(s) => setPicked(s)}
        />
      )}
    </div>
  );
}
