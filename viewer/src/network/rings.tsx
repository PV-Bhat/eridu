// Pure SVG presentation components for the decoupled Live Network view:
// Specialization Rings, Edges (with hover Edge Inspector callbacks), Seat Nodes, Role Column Headers, and Key.

import { GOOD_COLOR, iconUrl } from "../icons";
import { agentName as A } from "../names";
import type { ActionUse } from "./summary";
import {
  actionsText,
  chainTitle,
  INDUSTRY_META,
  labelOfArrow,
  type Badge,
  type Layer,
  type LiveModel,
  type PolicyHalo,
  type RoleColumn,
  type SpecializationRing,
} from "./model";

export interface EdgeTooltip {
  x: number;
  y: number;
  from: string;
  to: string;
  badge: string;
  tone: "goods" | "signal" | "message" | "wake" | "history" | "lookup";
  title: string;
  detail?: string;
}

/** Pure viewport-clamping for floating edge tooltips so they never clip off any edge even in compact Split panes. */
export function clampTooltipPos(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  tipW = 264,
  tipH = 96,
  pad = 12,
): { x: number; y: number } {
  const relX = clientX - rect.left;
  const relY = clientY - rect.top;
  const maxX = Math.max(pad, rect.width - tipW - pad);
  const maxY = Math.max(pad, rect.height - tipH - pad);
  const rawX = relX + 14 + tipW + pad <= rect.width ? relX + 14
    : relX - 14 - tipW >= pad ? relX - 14 - tipW
      : relX + 14;
  const rawY = relY - 12 + tipH + pad <= rect.height ? relY - 12
    : relY - tipH - 12 >= pad ? relY - tipH - 12
      : relY - 12;
  return {
    x: Math.max(pad, Math.min(maxX, rawX)),
    y: Math.max(pad, Math.min(maxY, rawY)),
  };
}

/** SVG arc path helper (angles in radians, 0 at 12 o'clock, clockwise). */
export function arcPath(radius: number, startAngle: number, endAngle: number): string {
  const span = endAngle - startAngle;
  if (span >= Math.PI * 2 - 0.02) {
    return `M 0 ${(-radius).toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 1 1 0 ${radius.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 1 1 0 ${(-radius).toFixed(2)}`;
  }
  const x0 = radius * Math.cos(startAngle - Math.PI / 2);
  const y0 = radius * Math.sin(startAngle - Math.PI / 2);
  const x1 = radius * Math.cos(endAngle - Math.PI / 2);
  const y1 = radius * Math.sin(endAngle - Math.PI / 2);
  const large = span > Math.PI ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export function curve(p: { x: number; y: number }, q: { x: number; y: number }, bend: number, trim = 0) {
  const c = control(p, q, bend);
  let ex = q.x, ey = q.y;
  if (trim) {
    const dx = q.x - c.x, dy = q.y - c.y, l = Math.hypot(dx, dy) || 1;
    ex = q.x - (dx / l) * trim;
    ey = q.y - (dy / l) * trim;
  }
  return `M${p.x.toFixed(1)} ${p.y.toFixed(1)}Q${c.x.toFixed(1)} ${c.y.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
}

export function control(p: { x: number; y: number }, q: { x: number; y: number }, bend: number) {
  const dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1;
  return { x: (p.x + q.x) / 2 - (dy / l) * bend, y: (p.y + q.y) / 2 + (dx / l) * bend };
}

export function along(p: { x: number; y: number }, q: { x: number; y: number }, bend: number, t: number) {
  const c = control(p, q, bend);
  return { x: (1 - t) ** 2 * p.x + 2 * (1 - t) * t * c.x + t * t * q.x, y: (1 - t) ** 2 * p.y + 2 * (1 - t) * t * c.y + t * t * q.y };
}

/** ONE crisp SVG radial donut showing a seat's building specialization by industry. */
export function SpecializationRingSvg({ radius, thickness, spec }: { radius: number; thickness: number; spec: SpecializationRing }) {
  const gap = spec.segments.length > 1 ? Math.min(0.09, 0.36 / spec.segments.length) : 0;
  let angle = 0;
  return (
    <g class="spec-ring">
      {spec.segments.map((seg) => {
        const sweep = seg.share * Math.PI * 2;
        const a0 = angle + gap / 2;
        const a1 = angle + Math.max(gap + 0.05, sweep) - gap / 2;
        angle += sweep;
        return (
          <path d={arcPath(radius, a0, Math.min(a1, angle))} stroke={seg.color} stroke-width={thickness.toFixed(2)} class="spec-seg">
            <title>{`${seg.label}: ${seg.count} building${seg.count === 1 ? "" : "s"} (max L${seg.maxLevel})`}</title>
          </path>
        );
      })}
    </g>
  );
}

function Letter({ byPolicy }: { byPolicy: boolean }) {
  return <image href={iconUrl(byPolicy ? "message-policy" : "message-hand")} x={-13} y={-13} width={26} height={26} />;
}

/** Subtle column headers rendered above agent columns when Layout === "roles". */
export function RoleColumnHeaders({ columns }: { columns: readonly RoleColumn[] }) {
  if (!columns.length) return null;
  return (
    <g class="sn-role-headers">
      {columns.map((c) => (
        <g transform={`translate(${c.x.toFixed(1)} ${c.y.toFixed(1)})`}>
          <rect x={-76} y={-13} width={152} height={24} rx={3} class="role-pill-bg" style={`stroke:${c.color}`} />
          <circle cx={-63} cy={-1} r={4.5} fill={c.color} />
          <text x={4} y={3} class="role-pill-txt">{c.label}</text>
        </g>
      ))}
    </g>
  );
}

/** All network edges (History, Signals, Chains, Lookups, Focus Aims, and Today's Goods/Messages/Wake arrows). */
export function EdgeLayers({
  model,
  on,
  focus,
  edgeFocus,
  near,
  onEdgeHover,
  onEdgeLeave,
}: {
  model: LiveModel;
  on: Set<Layer>;
  focus: string | null;
  edgeFocus: { from: string; to: string } | null;
  near: Set<string>;
  onEdgeHover: (ev: MouseEvent, tip: Omit<EdgeTooltip, "x" | "y">) => void;
  onEdgeLeave: () => void;
}) {
  const edgeTouches = (a: string, b: string) => {
    if (edgeFocus) return (a === edgeFocus.from && b === edgeFocus.to) || (a === edgeFocus.to && b === edgeFocus.from);
    if (!focus) return true;
    return a === focus || b === focus;
  };
  const focusAims = focus && on.has("Policies")
    ? (model.halosBySeat.get(focus)?.arcs ?? []).filter((a) => a.target && a.target !== focus)
    : [];

  return (
    <>
      {on.has("History") && model.past.map(([a, b, v]) => {
        const dim = (focus && !(near.has(a) && near.has(b) && (a === focus || b === focus))) || (edgeFocus && !edgeTouches(a, b));
        return (
          <g class="sn-past-wrap"
            onMouseMove={(ev) => onEdgeHover(ev, { from: a, to: b, badge: "History", tone: "history", title: `${A(a)} ↔ ${A(b)}`, detail: `${v} prior interaction${v === 1 ? "" : "s"} before today` })}
            onMouseLeave={onEdgeLeave}>
            <path class="sn-hit" data-a={`seat:${a}`} data-b={`seat:${b}`} />
            <path
              class={`sn-past${dim ? " dim" : ""}`}
              data-a={`seat:${a}`}
              data-b={`seat:${b}`}
              stroke-width={0.8 + 1.6 * Math.sqrt(v / model.most)}
            />
          </g>
        );
      })}

      {model.sigLinks.map((l) => {
        const touch = edgeTouches(l.owner, l.reader);
        const bend = model.sigLinks.some((m) => m.owner === l.reader && m.reader === l.owner) ? 30 : 12;
        const tip: Omit<EdgeTooltip, "x" | "y"> = {
          from: l.owner,
          to: l.reader,
          badge: l.lit.length ? "Signal Fired" : "Signal Link",
          tone: "signal",
          title: `${A(l.owner)} → ${A(l.reader)}`,
          detail: `Reads ${l.names.join(", ")}${l.claim ? " (claim)" : ""}${l.lit.length ? ` · Fired today on ${l.lit.join(", ")}` : ""}`,
        };
        return (
          <g class={`sn-sig${l.lit.length ? " lit" : ""}${touch ? "" : " dim"}`}
            onMouseMove={(ev) => onEdgeHover(ev, tip)} onMouseLeave={onEdgeLeave}>
            <path class="sn-hit" data-a={`seat:${l.owner}`} data-b={`seat:${l.reader}`} data-bend={bend} data-trim="18" />
            <path data-a={`seat:${l.owner}`} data-b={`seat:${l.reader}`} data-bend={bend} data-trim="18" />
            {l.lit.length > 0 && <circle class="sig-dot" r={4.5} data-a={`seat:${l.owner}`} data-b={`seat:${l.reader}`} data-bend={bend} data-phase={0} />}
          </g>
        );
      })}

      {model.chains.map((c, k) => c.hops.map(([a, b], i) => {
        const bend = model.sigLinks.some((m) => m.owner === b && m.reader === a) ? 30 : 12;
        const tip: Omit<EdgeTooltip, "x" | "y"> = {
          from: a, to: b, badge: `Chain #${i + 1}`, tone: "signal",
          title: `${A(a)} → ${A(b)}`, detail: chainTitle(c.chain),
        };
        return (
          <g onMouseMove={(ev) => onEdgeHover(ev, tip)} onMouseLeave={onEdgeLeave}>
            <path class="sn-hit" data-a={`seat:${a}`} data-b={`seat:${b}`} data-bend={bend} data-trim="18" />
            <path class={`sn-chain${edgeTouches(a, b) ? "" : " dim"}`} data-a={`seat:${a}`} data-b={`seat:${b}`}
              data-bend={bend} data-trim="18" style={`animation-delay:${(i * 0.5 + k * 0.15).toFixed(2)}s`} />
          </g>
        );
      }))}

      {model.lookups.map((l) => {
        const tip: Omit<EdgeTooltip, "x" | "y"> = {
          from: l.from, to: l.to, badge: "Lookup", tone: "lookup",
          title: `${A(l.from)} → ${A(l.to)}`,
          detail: `Inspected ${A(l.to)}'s program${l.credits ? ` (${l.credits} credits)` : ""}`,
        };
        return (
          <g class={`sn-lookup${edgeTouches(l.from, l.to) ? "" : " dim"}`}
            onMouseMove={(ev) => onEdgeHover(ev, tip)} onMouseLeave={onEdgeLeave}>
            <path class="sn-hit" data-a={`seat:${l.from}`} data-b={`seat:${l.to}`} data-bend={-22} data-trim="18" />
            <path data-a={`seat:${l.from}`} data-b={`seat:${l.to}`} data-bend={-22} data-trim="18" marker-end="url(#sn-head-lookup)" />
            <image href={iconUrl("lookup")} x={-9} y={-9} width={18} height={18} data-a={`seat:${l.from}`} data-b={`seat:${l.to}`}
              data-bend={-22} data-at={0.5} />
          </g>
        );
      })}

      {focus && focusAims.map((arc, idx) => (
        <path class={`sn-aim${arc.status === "fired" || arc.status === "loop" ? " fired" : ""}`}
          data-a={`seat:${focus}`} data-b={`seat:${arc.target!}`} data-bend={-18 - (idx % 3) * 10} data-trim="18">
          <title>{arc.title}</title>
        </path>
      ))}

      {model.arrows.map((a, i) => {
        const twin = model.arrows.some((b) => b.from === a.to && b.to === a.from);
        const bend = twin ? 38 : 18 + (i % 3) * 8;
        const touch = edgeTouches(a.from, a.to);
        const loads = a.item ? Math.min(3, Math.max(1, Math.ceil(Math.log10(a.qty + 1)))) : 1;
        const tone: EdgeTooltip["tone"] = a.kind === "wake" ? "wake"
          : a.kind === "talk" || a.kind === "policy-message" ? "message" : "goods";
        const badge = a.kind === "gift" ? "Policy Gift"
          : a.kind === "hand-gift" ? "Manual Gift"
            : a.kind === "policy-message" ? "Policy Message"
              : a.kind === "talk" ? "Direct Message"
                : a.kind === "compute" ? "Compute Credits" : "Early Wake";
        const tip: Omit<EdgeTooltip, "x" | "y"> = {
          from: a.from, to: a.to, badge, tone,
          title: `${A(a.from)} → ${A(a.to)}`,
          detail: labelOfArrow(a),
        };
        const trim = a.kind === "wake" ? "22" : "18";
        return (
          <g class={`sn-arrow k-${a.kind}${touch ? "" : " dim"}`}
            onMouseMove={(ev) => onEdgeHover(ev, tip)} onMouseLeave={onEdgeLeave}>
            <path class="sn-hit" data-a={`seat:${a.from}`} data-b={`seat:${a.to}`} data-bend={bend} data-trim={trim} />
            <path data-a={`seat:${a.from}`} data-b={`seat:${a.to}`} data-bend={bend} data-trim={trim}
              marker-end={`url(#sn-head-${a.kind})`} />
            {a.kind !== "wake" && Array.from({ length: loads }, (_, j) => (
              <g class="load" data-a={`seat:${a.from}`} data-b={`seat:${a.to}`} data-bend={bend} data-phase={j / loads}>
                {a.kind === "compute" ? <image href={iconUrl("compute-gift")} x={-11} y={-11} width={22} height={22} />
                  : a.item ? <><circle r={12} class={a.kind === "gift" ? "plate policy" : "plate"} />
                    <image href={iconUrl(a.item)} x={-9} y={-9} width={18} height={18} /></>
                    : <Letter byPolicy={a.kind === "policy-message"} />}
              </g>
            ))}
          </g>
        );
      })}
    </>
  );
}

/** One agent node: core clay disc + ONE Specialization Ring + subtle policy glow & pill + crisp label. */
export function SeatNode({
  seat,
  r,
  k,
  state,
  asleep,
  failed,
  woke,
  picked,
  focused,
  dimmed,
  showName,
  spec,
  halo,
  acts,
  badges,
  onGrab,
  onPick,
  onHover,
}: {
  seat: string;
  r: number;
  k: number;
  state: string;
  asleep: boolean;
  failed: boolean;
  woke: boolean;
  picked: boolean;
  focused: boolean;
  dimmed: boolean;
  showName: boolean;
  spec?: SpecializationRing;
  halo?: PolicyHalo;
  acts?: ActionUse;
  badges: Badge[];
  onGrab: (ev: PointerEvent) => void;
  onPick: () => void;
  onHover: (s: string | null) => void;
}) {
  const specThick = spec && spec.total > 0 ? Math.min(8.5, 4.2 + 1.6 * Math.log1p(spec.total)) : 0;
  const specR = specThick > 0 ? r + 3.5 + specThick / 2 : r;
  const outerR = specThick > 0 ? specR + specThick / 2 : r;
  const polGlow = halo && halo.total > 0
    ? (halo.refused > 0 ? "refused" : halo.loops > 0 ? "loop" : halo.fired > 0 ? "fired" : "")
    : "";

  return (
    <g
      data-node={`seat:${seat}`}
      class={`sn-seat${asleep ? " asleep" : ""}${failed ? " failed" : ""}${picked ? " picked" : ""}${focused ? " hot" : ""}${dimmed ? " dim" : ""}`}
      tabIndex={0}
      role="button"
      aria-label={`${A(seat)}: ${asleep ? "asleep" : failed ? "failed" : "awake"}, ${k} policies`}
      onPointerDown={onGrab}
      onKeyDown={(e) => { if (e.key === "Enter") onPick(); }}
      onMouseEnter={() => onHover(seat)}
      onMouseLeave={() => onHover(null)}
    >
      <title>{[
        `${A(seat)}: ${asleep ? "asleep" : failed ? "could not take its turn" : "awake"}, ${k} ${k === 1 ? "policy" : "policies"}`,
        ...(spec && spec.total > 0 ? [`buildings (${spec.total}): ${spec.segments.map((sg) => `${sg.count} ${sg.label} (L${sg.maxLevel})`).join(", ")}`] : []),
        ...(halo && halo.total > 0 ? [`policies: ${halo.fired} fired${halo.loops ? ` (${halo.loops} loops)` : ""}${halo.refused ? `, ${halo.refused} refused` : ""} of ${halo.total}`] : []),
        ...(acts ? [actionsText(acts)] : []),
        ...badges.map((b) => b.title),
      ].join("\n")}</title>

      {(polGlow || woke) && <circle class={`pol-glow ${polGlow || "woke"}`} r={outerR + 3} />}
      {spec && spec.total > 0 && <SpecializationRingSvg radius={specR} thickness={specThick} spec={spec} />}
      <circle r={r} class="disc" />
      {state ? <image class={`state s-${state}`} href={iconUrl(state)} x={-r * 0.58} y={-r * 0.58} width={r * 1.16} height={r * 1.16} />
        : k > 0 && <text class="policies" y={5}>{k}</text>}

      {halo && (halo.fired > 0 || halo.refused > 0 || (focused && halo.total > 0)) && (
        <g class={`pol-pill ${halo.refused > 0 ? "refused" : halo.loops > 0 ? "loop" : halo.fired > 0 ? "fired" : "idle"}`}
          transform={`translate(${(outerR * 0.78).toFixed(1)} ${(-outerR * 0.78).toFixed(1)})`}>
          <rect x={-13} y={-8.5} width={26} height={17} rx={8.5} />
          <text y={3.5}>{halo.refused > 0 ? `!${halo.refused}` : halo.fired > 0 ? `⚡${halo.fired}` : `${halo.total}p`}</text>
        </g>
      )}

      {(showName || focused) && <text class="name" y={outerR + 19}>{A(seat)}</text>}
      {badges.slice(0, 1).map((b) => (
        <image class="badge" href={iconUrl(b.icon)} x={-outerR - 12} y={-outerR - 8} width={18} height={18} />
      ))}
    </g>
  );
}

/** Crisp floating Edge Inspector tooltip rendered over the SVG stage. */
export function EdgeTooltipView({ tip }: { tip: EdgeTooltip }) {
  return (
    <div class={`sn-edge-tip t-${tip.tone}`} style={`left:${tip.x}px;top:${tip.y}px`} role="tooltip">
      <div class="sn-edge-tip-head">
        <span class={`et-badge t-${tip.tone}`}>{tip.badge}</span>
        <b>{tip.title}</b>
      </div>
      {tip.detail && <p>{tip.detail}</p>}
    </div>
  );
}

export function NetworkKey({ on, onClose }: { on: Set<Layer>; onClose: () => void }) {
  return (
    <div class="sn-key" role="dialog" aria-label="Key" onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" class="x" aria-label="Close key" onClick={onClose}>×</button>
      <span><img src={iconUrl("awake")} width={20} height={20} alt="" />awake · bigger disc = more policies</span>
      <span><img src={iconUrl("asleep")} width={20} height={20} alt="" />asleep</span>
      <span><img src={iconUrl("woken")} width={20} height={20} alt="" />woken early (gold glow)</span>
      <span><img src={iconUrl("failed-turn")} width={20} height={20} alt="" />its turn failed</span>
      {on.has("Buildings") && (
        <span class="spec-key-row">
          <i class="spec-swatch" style={`background:${GOOD_COLOR.grain}`} />
          <i class="spec-swatch" style={`background:${GOOD_COLOR.flax}`} />
          <i class="spec-swatch" style={`background:${GOOD_COLOR.clay}`} />
          <i class="spec-swatch" style={`background:${GOOD_COLOR.timber}`} />
          <i class="spec-swatch" style={`background:${INDUSTRY_META.wine.color}`} />
          <i class="spec-swatch" style={`background:${INDUSTRY_META.guild.color}`} />
          specialization ring (grain · flax · clay · timber · wine · guild)
        </span>
      )}
      {on.has("Policies") && <span><b class="key-pill">⚡3</b>gold glow & pill: policies fired today (red: refused)</span>}
      {on.has("Goods") && <span><i class="key-line k-gift" />goods sent by a policy</span>}
      {on.has("Goods") && <span><i class="key-line k-hand-gift" />goods given by hand</span>}
      {on.has("Messages") && <span><img src={iconUrl("message-policy")} width={20} height={20} alt="" />message sent by a policy</span>}
      {on.has("Messages") && <span><img src={iconUrl("message-hand")} width={20} height={20} alt="" />message written by hand</span>}
      {on.has("Messages") && <span><i class="key-line k-wake" />woke another agent</span>}
      {on.has("Programs") && <span><i class="key-line sig" />reads another agent's signal (gold: fired today)</span>}
      {on.has("History") && <span><i class="key-line past" />worked together before (dimmed)</span>}
      <span class="hint">hover agent/edge to inspect · Force / Ring / Roles layouts · click agent for sheet</span>
    </div>
  );
}
