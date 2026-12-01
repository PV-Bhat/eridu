// Pure data & spatial layout derivations for the Live Network view (zero DOM/Preact).
// Computes seat-only force graphs with top-K sparse springs (no full-clique collapse),
// Ring & Roles geometric layouts, Specialization Rings, and policy firing halos.

import { legacyPolicyText } from "../city/character-card";
import { naturalSort, type Run } from "../load";
import { agentName as A } from "../names";
import { policyWords, valueText } from "../program-words";
import type { RunData } from "../story";
import type { Snapshot } from "../types";
import type { FLink, NodeSpec } from "./force";
import { programOf, programSize, type ActionUse, type Chain, type Claim } from "./summary";

export type Kind = "gift" | "hand-gift" | "policy-message" | "talk" | "wake" | "compute";
export interface Arrow { from: string; to: string; kind: Kind; count: number; item?: string; qty: number; policy?: string }
export const LAYERS = ["Buildings", "Policies", "Programs", "Goods", "Messages", "History"] as const;
export type Layer = (typeof LAYERS)[number];
export type LayoutMode = "force" | "ring" | "roles";

export const seatOf = (id: string) => (id.includes(":") ? id.split(":")[1]! : id);

export type IndustryKey = "grain" | "flax" | "clay" | "timber" | "wine" | "guild" | "house" | "other";

export const INDUSTRY_META: Record<IndustryKey, { label: string; color: string }> = {
  grain: { label: "Grain & Bread", color: "#c9962e" },
  flax: { label: "Flax & Cloth", color: "#5f7fb8" },
  clay: { label: "Clay & Bricks", color: "#b8653f" },
  timber: { label: "Timber & Furniture", color: "#8a5a33" },
  wine: { label: "Winery", color: "#8e2449" },
  guild: { label: "Guild Hall", color: "#2d4d8c" },
  house: { label: "Houses", color: "#68824c" },
  other: { label: "Other", color: "#7b6b58" },
};

const INDUSTRY_ORDER: readonly IndustryKey[] = ["grain", "flax", "clay", "timber", "wine", "guild", "house", "other"];

export interface SpecSegment {
  key: IndustryKey;
  label: string;
  color: string;
  count: number;
  maxLevel: number;
  share: number;
}

export interface SpecializationRing {
  total: number;
  segments: SpecSegment[];
}

export interface PolicyArc {
  id: string;
  name: string;
  status: "loop" | "fired" | "refused" | "paused" | "armed";
  target: string | null;
  title: string;
}

export interface PolicyHalo {
  total: number;
  fired: number;
  loops: number;
  refused: number;
  arcs: PolicyArc[];
}

export interface SigLink {
  owner: string;
  reader: string;
  names: string[];
  lit: string[];
  claim: boolean;
}

export interface LiveModel {
  specs: NodeSpec[];
  links: FLink[];
  arrows: Arrow[];
  past: [string, string, number][];
  most: number;
  specsBySeat: Map<string, SpecializationRing>;
  halosBySeat: Map<string, PolicyHalo>;
  sigLinks: SigLink[];
  chains: { chain: Chain; hops: [string, string][] }[];
  claims: Map<string, Claim[]>;
  lookups: { from: string; to: string; credits: number }[];
}

export interface Badge { icon: string; title: string }

/** Classify a building type into an industry bucket for the Specialization Ring and Roles layout. */
export function industryOf(type: string, output: string | null): IndustryKey {
  const t = type.toLowerCase();
  if (t === "house") return "house";
  if (t.includes("guild")) return "guild";
  if (t.includes("winer") || output === "wine") return "wine";
  if (output === "grain" || output === "bread" || t.includes("farm") || t.includes("bak") || t.includes("mill")) return "grain";
  if (output === "flax" || output === "cloth" || t.includes("flax") || t.includes("weav") || t.includes("loom")) return "flax";
  if (output === "clay" || output === "bricks" || t.includes("clay") || t.includes("kiln") || t.includes("brick")) return "clay";
  if (output === "timber" || output === "furniture" || t.includes("lumber") || t.includes("join") || t.includes("wood") || t.includes("carp")) return "timber";
  return "other";
}

/** Pure derivation of one seat's building Specialization Ring (grouped by industry). */
export function specializationOf(
  snap: Snapshot | undefined,
  seat: string,
  rulesTable?: { extractors?: Record<string, string>; processors?: Record<string, [string, string]> },
): SpecializationRing {
  if (!snap) return { total: 0, segments: [] };
  const counts = new Map<IndustryKey, { count: number; maxLevel: number }>();
  let total = 0;
  for (const b of Object.values(snap.buildings)) {
    if (b.owner !== seat) continue;
    const output = rulesTable?.extractors?.[b.type] ?? rulesTable?.processors?.[b.type]?.[1] ?? null;
    const k = industryOf(b.type, output);
    const cur = counts.get(k) ?? { count: 0, maxLevel: 0 };
    cur.count += 1;
    cur.maxLevel = Math.max(cur.maxLevel, b.level);
    counts.set(k, cur);
    total += 1;
  }
  const segments: SpecSegment[] = [];
  for (const key of INDUSTRY_ORDER) {
    const c = counts.get(key);
    if (!c || c.count <= 0) continue;
    const meta = INDUSTRY_META[key];
    segments.push({ key, label: meta.label, color: meta.color, count: c.count, maxLevel: c.maxLevel, share: c.count / Math.max(1, total) });
  }
  return { total, segments };
}

/** Dominant role/industry of a seat for Roles column grouping. */
export function dominantIndustryOf(spec: SpecializationRing | undefined): IndustryKey {
  if (!spec || !spec.segments.length) return "other";
  const prod = spec.segments.filter((s) => s.key !== "house" && s.key !== "other");
  const pool = prod.length ? prod : spec.segments;
  return [...pool].sort((a, b) => b.count - a.count || b.maxLevel - a.maxLevel)[0]!.key;
}

/** Pure derivation of one seat's policy firing summary. */
export function policyHaloOf(snap: Snapshot | undefined, data: RunData, day: number, seat: string, seats: readonly string[]): PolicyHalo {
  const arcs: PolicyArc[] = [];
  const dayFirings = (data.summary.firings[day] ?? []).filter((f) => f.seat === seat);
  const byPolicy = new Map<string, (typeof dayFirings)[number]>();
  for (const f of dayFirings) {
    const tail = f.policy.includes("/") ? f.policy.slice(f.policy.lastIndexOf("/") + 1) : f.policy;
    byPolicy.set(tail, f);
    byPolicy.set(f.policy, f);
  }
  const prog = programOf(snap, seat);
  if (prog) {
    for (const p of prog.policies) {
      const f = byPolicy.get(p.id);
      const words = policyWords(p);
      const target = (p.do as unknown[])
        .map((x) => (Array.isArray(x) && ["give", "compute", "tell", "send"].includes(String(x[0])) && typeof x[1] === "string" ? x[1] : null))
        .find((x): x is string => !!x && seats.includes(x)) ?? null;
      const status: PolicyArc["status"] = f?.outcome === "refused" ? "refused"
        : f && (f.loops?.length ?? 0) > 0 ? "loop"
          : f ? "fired"
            : p.paused ? "paused" : "armed";
      arcs.push({ id: p.id, name: p.name, status, target, title: `${A(seat)}'s ${p.name}: when ${words.when}, ${words.do}.` });
    }
  } else {
    const auto = snap?.seats[seat]?.auto;
    for (const p of auto?.policies ?? []) {
      const f = byPolicy.get(p.id);
      const d = p.do as Record<string, unknown>;
      const rawTarget = typeof d.give === "string" ? d.give : typeof d.send === "string" ? d.send : typeof d.compute === "string" ? d.compute : null;
      const target = rawTarget && seats.includes(rawTarget) ? rawTarget : null;
      const t = legacyPolicyText(p, auto!);
      const status: PolicyArc["status"] = f?.outcome === "refused" ? "refused" : f ? "fired" : "armed";
      arcs.push({ id: p.id, name: p.id, status, target, title: `${A(seat)}: ${t.when}, ${t.act}.` });
    }
  }
  let fired = 0, loops = 0, refused = 0;
  for (const a of arcs) {
    if (a.status === "loop") { loops++; fired++; }
    else if (a.status === "fired") fired++;
    else if (a.status === "refused") refused++;
  }
  return { total: arcs.length, fired, loops, refused, arcs };
}

/** Today's arrows, one per sender, receiver, kind and good. */
export function arrowsOf(data: RunData, day: number): Arrow[] {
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
  for (const f of summary.firings[day] ?? [])
    if (f.outcome !== "refused") for (const x of f.effects)
      if (x.kind === "message") add(f.seat, x.to, "policy-message", undefined, 0, f.policy);
  for (const m of summary.messages) if (m.day === day && m.kind === "talk") add(seatOf(m.from), seatOf(m.to), "talk");
  for (const s of summary.seats) {
    const c = summary.seatDays[s]?.[day];
    if ((c?.cell === "woke-policy-message" || c?.cell === "woke-manual-message") && c.wake?.by) add(c.wake.by, s, "wake");
  }
  for (const a of summary.activity)
    if (a.kind === "compute" && (a.perDay[day] ?? 0) > 0) add(seatOf(a.from), seatOf(a.to), "compute", "compute-gift", a.perDay[day]);
  return [...out.values()];
}

/** Links used before today, per pair of seats (days used, messages sent). */
export function pastOf(data: RunData, day: number): Map<string, number> {
  const pairs = new Map<string, number>();
  const add = (a: string, b: string, n: number) => {
    if (a === b || n <= 0) return;
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    pairs.set(k, (pairs.get(k) ?? 0) + n);
  };
  for (let d = 1; d < day; d++) for (const f of data.summary.flows[d] ?? []) add(f.from, f.to, 1);
  for (const a of data.summary.activity) {
    if (a.kind === "compute-returned" || a.kind === "auto-gift" || a.kind === "fill") continue;
    add(seatOf(a.from), seatOf(a.to), a.perDay.slice(1, day).filter(Boolean).length);
  }
  for (const m of data.summary.messages) if (m.day < day) add(seatOf(m.from), seatOf(m.to), 1);
  return pairs;
}

const LAYER_OF: Record<Kind, Layer> = {
  gift: "Goods", "hand-gift": "Goods", "policy-message": "Messages", talk: "Messages", wake: "Messages", compute: "Goods",
};

function programsLayer(data: RunData, day: number, seats: string[]) {
  const P = data.summary.programs;
  const pairs = new Map<string, SigLink>();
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

/**
 * Build the seat-only Live Network model with top-K sparse force springs.
 * Dense full-clique History links are rendered visually when `History` is ON, but ONLY each seat's top-K strongest
 * peers exert spring pull — preventing the whole swarm from collapsing into a tight clump!
 */
export function buildLiveModel(run: Run, data: RunData, day: number, on: Set<Layer>): LiveModel {
  const snap = data.snaps[day];
  const seats = naturalSort(run.manifest.seats);
  const rulesTable = run.manifest.rules as { extractors?: Record<string, string>; processors?: Record<string, [string, string]> };
  const specs: NodeSpec[] = [];
  const n = seats.length;

  const baseLen = n <= 8 ? 310 : n <= 15 ? 275 : 245;
  const charge = n <= 10 ? 3000 : 2500;
  const seatR = (s: string) => Math.min(26, 17 + 2.0 * Math.sqrt(programSize(snap, s).policies));
  for (const s of seats) specs.push({ id: `seat:${s}`, kind: "seat", owner: s, r: seatR(s), charge });

  // Accumulate pair affinity weights (live arrows + signal links prioritized over historical ties)
  const affinity = new Map<string, { a: string; b: string; weight: number }>();
  const addWeight = (a: string, b: string, w: number) => {
    if (a === b || w <= 0) return;
    const [x, y] = a < b ? [a, b] : [b, a];
    const k = `${x}|${y}`;
    const cur = affinity.get(k);
    if (!cur) affinity.set(k, { a: x, b: y, weight: w });
    else cur.weight += w;
  };

  const past = day >= 1 ? pastOf(data, day) : new Map<string, number>();
  const most = Math.max(1, ...past.values());
  for (const [k, v] of past) {
    const [a, b] = k.split("|") as [string, string];
    addWeight(a, b, 0.35 * Math.sqrt(v / most));
  }
  const arrows = day >= 1 ? arrowsOf(data, day) : [];
  for (const a of arrows) addWeight(a.from, a.to, a.kind === "wake" ? 1.4 : 1.0);

  const specsBySeat = new Map<string, SpecializationRing>();
  if (snap) {
    for (const s of seats) specsBySeat.set(s, specializationOf(snap, s, rulesTable));
  }

  const halosBySeat = new Map<string, PolicyHalo>();
  if (on.has("Policies") && snap) {
    for (const s of seats) halosBySeat.set(s, policyHaloOf(snap, data, day, s, seats));
  }

  const prog = on.has("Programs") && day >= 1 ? programsLayer(data, day, seats)
    : { sigLinks: [], chains: [], claims: new Map<string, Claim[]>(), lookups: [] };
  for (const l of prog.sigLinks) addWeight(l.owner, l.reader, l.lit.length ? 1.3 : 0.6);

  // Top-K sparsification per seat so full-clique history never collapses the force graph into a clump
  const topK = n <= 6 ? 2 : 3;
  const bySeat = new Map<string, { pairKey: string; weight: number }[]>();
  for (const [pairKey, entry] of affinity) {
    (bySeat.get(entry.a) ?? bySeat.set(entry.a, []).get(entry.a)!).push({ pairKey, weight: entry.weight });
    (bySeat.get(entry.b) ?? bySeat.set(entry.b, []).get(entry.b)!).push({ pairKey, weight: entry.weight });
  }
  const kept = new Set<string>();
  for (const list of bySeat.values()) {
    list.sort((x, y) => y.weight - x.weight || (x.pairKey < y.pairKey ? -1 : 1));
    for (const item of list.slice(0, topK)) kept.add(item.pairKey);
  }
  const maxW = Math.max(1, ...[...kept].map((k) => affinity.get(k)!.weight));
  const links: FLink[] = [...kept].map((k) => {
    const e = affinity.get(k)!;
    return {
      a: `seat:${e.a}`,
      b: `seat:${e.b}`,
      length: baseLen,
      strength: 0.03 + 0.08 * Math.sqrt(e.weight / maxW),
    };
  });

  return {
    specs,
    links,
    arrows: arrows.filter((a) => on.has(LAYER_OF[a.kind])),
    past: [...past].map(([k, v]) => [...k.split("|"), v] as [string, string, number]),
    most,
    specsBySeat: on.has("Buildings") ? specsBySeat : new Map(),
    halosBySeat,
    ...prog,
  };
}

export interface RoleColumn { key: IndustryKey; label: string; color: string; x: number; y: number }

/**
 * Pure deterministic positions for Ring (clean geometric circle, zero overlap ever) and Roles (left-to-right columns
 * grouped by each agent's dominant industry/archetype).
 */
export function computeLayoutPositions(
  mode: Exclude<LayoutMode, "force">,
  seats: readonly string[],
  snap: Snapshot | undefined,
  rulesTable?: { extractors?: Record<string, string>; processors?: Record<string, [string, string]> },
): { positions: Map<string, { x: number; y: number }>; columns: RoleColumn[] } {
  const positions = new Map<string, { x: number; y: number }>();
  if (mode === "ring") {
    const r = Math.max(200, seats.length * 36);
    seats.forEach((s, i) => {
      const a = (2 * Math.PI * i) / Math.max(1, seats.length) - Math.PI / 2;
      positions.set(`seat:${s}`, { x: r * Math.cos(a), y: r * Math.sin(a) });
    });
    return { positions, columns: [] };
  }

  // Roles: group left-to-right by dominant industry
  const groups = new Map<IndustryKey, string[]>();
  for (const s of seats) {
    const spec = specializationOf(snap, s, rulesTable);
    const key = dominantIndustryOf(spec);
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(s);
  }
  const activeKeys = INDUSTRY_ORDER.filter((k) => (groups.get(k)?.length ?? 0) > 0);
  const colGap = 230, rowGap = 155;
  const totalW = Math.max(0, (activeKeys.length - 1) * colGap);
  const columns: RoleColumn[] = [];
  activeKeys.forEach((k, colIdx) => {
    const members = groups.get(k)!;
    const x = -totalW / 2 + colIdx * colGap;
    const totalH = (members.length - 1) * rowGap;
    const topY = -totalH / 2;
    const meta = INDUSTRY_META[k];
    columns.push({ key: k, label: meta.label, color: meta.color, x, y: topY - 68 });
    members.forEach((s, rowIdx) => {
      positions.set(`seat:${s}`, { x, y: topY + rowIdx * rowGap });
    });
  });
  return { positions, columns };
}

export function labelOfArrow(a: Arrow): string {
  const n = a.count > 1 ? ` (${a.count} times)` : "";
  const from = A(a.from), to = A(a.to);
  if (a.kind === "gift") return `${from}'s policy sent ${to} ${a.qty} ${a.item}${n}`;
  if (a.kind === "hand-gift") return `${from} gave ${to} ${a.qty} ${a.item}${n}`;
  if (a.kind === "policy-message") return `${from}'s policy sent ${to} a message${n}`;
  if (a.kind === "talk") return `${from} wrote to ${to}${n}`;
  if (a.kind === "compute") return `${from} sent ${to} ${a.qty} compute credit${a.qty === 1 ? "" : "s"}`;
  return `${from} woke ${to}`;
}

export const effortBadge = (effort: string): Badge => ({
  icon: effort === "low" ? "effort-low" : effort === "medium" ? "effort-medium" : "effort-high",
  title: `thought at ${effort} effort today`,
});

export function hubsOf(data: RunData, day: number): Set<string> {
  const readers = data.summary.programs?.readers[day] ?? {};
  const most = Math.max(0, ...Object.values(readers).map((r) => r.length));
  return new Set(most > 1 ? Object.entries(readers).filter(([, r]) => r.length === most).map(([s]) => s) : []);
}

export function cuesOf(data: RunData, day: number, s: string, hubs: Set<string>): { badges: Badge[]; effort: string } {
  const { summary } = data;
  const badges: Badge[] = [];
  const edits = summary.programs?.edits[day]?.filter((e) => e.seat === s) ?? [];
  const acts = summary.programs?.actions[s]?.[day];
  const firings = (summary.firings[day] ?? []).filter((f) => f.seat === s && f.outcome !== "applied");
  const refusedEdits = edits.filter((e) => e.kind === "refused" || e.kind === "conflict");
  const refused = (acts?.refusedManual ?? 0) + firings.length + refusedEdits.length;
  if (refused) badges.push({
    icon: "refused",
    title: `refused today: ${[
      acts?.refusedManual ? `${acts.refusedManual} action${acts.refusedManual > 1 ? "s" : ""} by hand` : "",
      ...firings.map((f) => `policy ${f.name ?? f.policy} (${f.reason})`),
      ...refusedEdits.map((e) => e.text),
    ].filter(Boolean).join("; ")}`,
  });
  const saved = edits.filter((e) => e.kind === "accepted");
  if (saved.length) badges.push({ icon: "program-edit", title: `changed its program today: ${saved.map((e) => e.text).join("; ")}` });
  const sent = summary.activity.filter((a) => a.kind === "compute" && a.from === `seat:${s}` && (a.perDay[day] ?? 0) > 0);
  if (sent.length) badges.push({ icon: "compute-gift", title: `sent compute credits today to ${sent.map((a) => `${A(a.to.slice(5))} (${a.perDay[day]})`).join(", ")}` });
  if (hubs.has(s)) badges.push({ icon: "busy-hub", title: `busy hub: ${summary.programs.readers[day]![s]!.map(A).join(", ")} read its signals today` });
  const cell = summary.seatDays[s]?.[day];
  const awake = cell && cell.cell !== "asleep" && cell.cell !== "none" && cell.cell !== "failed";
  return { badges, effort: awake ? cell.effort : "" };
}

export function actionsText(a: ActionUse): string {
  const extra = a.halls ? ` and ${a.halls} guild hall` : "";
  return `actions today: ${a.manual} by hand, ${a.sharedByPolicy} shared by policies, ${a.onlyUsed + a.hallUsed} policy-only`
    + ` (of ${a.shared} shared and ${a.only} policy-only${extra})`
    + (a.refusedManual || a.refusedPolicy ? `; refused: ${a.refusedManual} by hand, ${a.refusedPolicy} by policies` : "");
}

export function chainTitle(c: Chain): string {
  return c.steps.map((s) => s.kind === "firing" ? `${A(s.seat)}'s policy ${s.name} fired`
    : s.kind === "hand" ? `${A(s.seat)} set ${s.name} by hand (${valueText(s.value)})`
      : `${A(s.seat)}'s ${s.name} ${s.rose ? "turned on" : `was ${valueText(s.value)}`}`).join(", then ");
}
