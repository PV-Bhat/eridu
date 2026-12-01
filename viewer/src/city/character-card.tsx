// MMO-RPG Agent Character Sheet: opens when clicking an agent in City (meeple/pawn or district label) or Network.
// Strictly truthful: renders exported observer/ facts only (snapshot, summary, events), zero invented mechanics.

import { useMemo, useState } from "preact/hooks";
import type { ObserverEvent } from "../events.gen";
import { ledgerTotal } from "../health";
import { GoodIcon, iconUrl, signalIcon } from "../icons";
import { naturalSort } from "../load";
import { agentName } from "../names";
import { isOn, loopWords, programOf, signalNamed, type Firing } from "../network/summary";
import { policyWords, valueText } from "../program-words";
import type { RunData } from "../story";
import { agentBubbles, type BubbleItem } from "../talk";
import type { AutoSnapshot, Snapshot } from "../types";
import { typeName } from "./looks";
import "./character-card.css";

const ALL_GOODS = ["grain", "flax", "timber", "clay", "bread", "cloth", "bricks", "furniture", "wine"] as const;
const FALLBACK_SWATCHES = [0xc04b38, 0x39629c, 0x527d3b, 0xc99628, 0x8a4f7d, 0xb86d35] as const;

type Tab = "inventory" | "actions" | "wakes" | "talk" | "signals";

export interface CharacterBuilding {
  owner: string;
  type: string;
  level: number;
  pending: string | null;
  staffed: number;
}

export interface CharacterCardProps {
  seat: string;
  day: number;
  snapshot: Snapshot;
  prevSnapshot?: Snapshot | null;
  data: RunData | null;
  events?: readonly ObserverEvent[];
  /** Current phase-accurate stock when opened from City; falls back to snapshot seat stock. */
  stock?: Record<string, number>;
  /** Current phase-accurate money (coin - debt) when opened from City; falls back to snapshot coin - debt. */
  money?: number | null;
  /** Roof swatch hex (0xrrggbb) from City layout; falls back to deterministic palette color. */
  swatch?: number;
  /** Current phase-accurate buildings when opened from City; falls back to snapshot.buildings. */
  buildings?: Iterable<CharacterBuilding>;
  asleep?: boolean;
  woken?: boolean;
  failed?: boolean;
  onClose: () => void;
  /** Optional callback to jump to another agent's card when clicking a peer tag. */
  onPickSeat?: (seat: string) => void;
}

const cssHex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

export function seatSwatch(seat: string, swatch?: number): string {
  if (swatch !== undefined) return cssHex(swatch);
  let h = 0;
  for (let i = 0; i < seat.length; i++) h = (h * 31 + seat.charCodeAt(i)) >>> 0;
  return cssHex(FALLBACK_SWATCHES[h % FALLBACK_SWATCHES.length]!);
}

/** Deterministic RPG archetype title purely derived from an agent's current buildings. */
export function archetypeOf(buildings: readonly { type: string; level: number }[]): string {
  if (!buildings.length) return "Unsettled Pioneer";
  const scores: Record<string, { count: number; maxLevel: number }> = {};
  const add = (k: string, lvl: number) => {
    const cur = scores[k] ?? (scores[k] = { count: 0, maxLevel: 0 });
    cur.count += 1;
    cur.maxLevel = Math.max(cur.maxLevel, lvl);
  };
  for (const b of buildings) {
    const t = b.type.toLowerCase();
    if (t.includes("guild")) add("guild", b.level);
    else if (t.includes("winer")) add("wine", b.level);
    else if (t.includes("farm") || t.includes("bak") || t.includes("mill")) add("grain", b.level);
    else if (t.includes("flax") || t.includes("weav") || t.includes("loom")) add("flax", b.level);
    else if (t.includes("clay") || t.includes("kiln") || t.includes("brick")) add("clay", b.level);
    else if (t.includes("lumber") || t.includes("join") || t.includes("wood")) add("timber", b.level);
    else if (t === "house") add("house", b.level);
    else add("other", b.level);
  }
  const guild = scores.guild;
  if (guild && (guild.count >= 2 || guild.maxLevel >= 3)) return guild.maxLevel >= 3 ? "Grand Guildmaster" : "Guild Architect";

  const prod = (["wine", "grain", "flax", "clay", "timber"] as const)
    .map((k) => ({ k, ...(scores[k] ?? { count: 0, maxLevel: 0 }) }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count || b.maxLevel - a.maxLevel);

  const top = prod[0];
  if (top) {
    const master = top.maxLevel >= 3;
    switch (top.k) {
      case "wine": return master ? "Master Vintner" : "Vintner";
      case "grain": return master ? "Master Baker" : "Grain Steward";
      case "flax": return master ? "Master Weaver" : "Clothier";
      case "clay": return master ? "Master Mason" : "Brickmaker";
      case "timber": return master ? "Timber Baron" : "Master Joiner";
    }
  }
  if (guild && guild.count > 0) return "Guild Architect";
  if (scores.house && scores.house.count > 0) return "Homesteader";
  return "Merchant Artisan";
}

export type ActionChangeKind =
  | "built"
  | "upgraded"
  | "removed"
  | "transfer"
  | "policy-new"
  | "policy-edit"
  | "policy-del"
  | "message"
  | "refused"
  | "other";

export const CHANGE_BADGE: Record<ActionChangeKind, { label: string; cls: string }> = {
  built: { label: "+ BUILT", cls: "chg-built" },
  upgraded: { label: "↑ UPGRADED", cls: "chg-upgraded" },
  removed: { label: "× REMOVED", cls: "chg-removed" },
  transfer: { label: "→ SENT / SOLD", cls: "chg-transfer" },
  "policy-new": { label: "★ NEW POLICY", cls: "chg-pol-new" },
  "policy-edit": { label: "✎ EDITED POLICY", cls: "chg-pol-edit" },
  "policy-del": { label: "× REMOVED POLICY", cls: "chg-pol-del" },
  message: { label: "✉ MESSAGE", cls: "chg-msg" },
  refused: { label: "! REFUSED", cls: "chg-refused" },
  other: { label: "• ACTION", cls: "chg-other" },
};

/** Classify an action or edit description into a crisp RPG change badge. */
export function classifyActionChange(text: string, isRefusal = false, verb?: string): ActionChangeKind {
  if (isRefusal) return "refused";
  const v = (verb ?? "").toLowerCase();
  const t = text.toLowerCase();
  if (v === "build" || /\bbuilt\b|\bstarted\b.*\bbuilding\b|\bplaced\b/.test(t)) return "built";
  if (v === "upgrade" || /\bupgrad/.test(t)) return "upgraded";
  if (v === "demolish" || /\bdemolish|\btore down\b/.test(t)) return "removed";
  if (v === "give" || v === "fill" || v === "sell" || v === "deliver" || v === "take" || v === "compute"
    || /\bgave\b|\bsold\b|\bdeliver|\bfilled\b|\bsent\b.*\bcredit|\btook\b/.test(t)) return "transfer";
  if (/\badded\b.*\b(policy|signal)|\bnew (policy|signal)|\bimported\b|\bpublished\b/.test(t)) return "policy-new";
  if (/\bdeleted\b|\bremoved\b.*\b(policy|signal)|\bdetached\b/.test(t)) return "policy-del";
  if (/\b(edited|updated|patched|paused|resumed|saved|wrote|set|cleared|pulsed)\b.*\b(policy|signal|program|reserve|wake)/.test(t)) return "policy-edit";
  if (v === "tell" || v === "send" || v === "broadcast" || v === "post" || /\bmessag|\bposted\b|\btold\b|\bbroadcast/.test(t)) return "message";
  return "other";
}

const OP: Record<string, string> = { "<": "below", "<=": "at most", ">": "above", ">=": "at least", "==": "exactly" };
type LegacySig = AutoSnapshot["signals"][number];

function legacySignalText(sig: LegacySig | undefined, all: LegacySig[], depth = 0): string {
  if (!sig) return "an unknown signal";
  const g = sig.good as string | undefined, op = OP[String(sig.op)] ?? String(sig.op ?? ""), num = sig.n as number | undefined;
  switch (sig.kind) {
    case "stock": return `its ${g} is ${op} ${num}`;
    case "coin": return `its coin is ${op} ${num}`;
    case "workers": return `its workers are ${op} ${num}`;
    case "settlement": return `the settlement holds ${op} ${num} ${g}`;
    case "shortage": return `the settlement runs short of ${g}`;
    case "order": return `a castle order still needs ${op} ${num} ${g}`;
    case "listing": return `${agentName(String(sig.seat))} offers ${op} ${num} ${g}`;
    case "flag": return `${agentName(String(sig.seat))} raises "${String(sig.flag).replace(/-/g, " ")}"`;
    case "inbox": {
      const from = (sig.from as string[] | undefined) ?? [];
      return `it got ${op} ${num} "${sig.tag}"${g ? ` ${g}` : ""} messages${from.length ? ` from ${from.map(agentName).join(", ")}` : ""}`;
    }
    case "all": case "any": {
      if (depth > 3) return sig.kind === "all" ? "all of several signals" : "one of several signals";
      const parts = ((sig.of as string[]) ?? []).map((id) => legacySignalText(all.find((x) => x.id === id), all, depth + 1));
      return parts.join(sig.kind === "all" ? " and " : " or ");
    }
    default: return String(sig.id);
  }
}

export function legacyPolicyText(pol: AutoSnapshot["policies"][number], auto: AutoSnapshot) {
  const when = legacySignalText(auto.signals.find((s) => s.id === pol.when), auto.signals);
  const d = pol.do as Record<string, unknown>;
  const act = typeof d.give === "string" ? `give ${agentName(d.give)} ${d.qty} ${d.good}`
    : d.fill !== undefined ? `fill requests for ${d.good}, up to ${d.max}`
      : typeof d.send === "string" ? `tell ${agentName(d.send)} "${d.tag}${d.good ? ` ${d.good}` : ""}"`
        : typeof d.compute === "string" ? `send ${agentName(d.compute)} ${d.credits} credits of tomorrow's grant`
          : JSON.stringify(d);
  return { when: pol.trigger === "rise" ? `As soon as ${when}` : `Whenever ${when}`, act };
}

/** Ornate RPG Shield/Crest Portrait with roof-colored Meeple, layered aura, and effort sigil. */
function MeepleCrest({ color, status, effortCode, effort }: { color: string; status: "awake" | "asleep" | "woken" | "failed"; effortCode: string; effort: string }) {
  const gradId = `cc-crest-${color.slice(1)}`;
  return (
    <div class={`cc-crest s-${status}`} title={status === "failed" ? "turn failed" : status === "woken" ? "woken early" : status}>
      <svg viewBox="0 0 72 76" width="60" height="64" aria-hidden="true">
        <defs>
          <radialGradient id={gradId} cx="0.38" cy="0.3" r="0.72">
            <stop offset="0" stop-color={color} stop-opacity="0.46" />
            <stop offset="0.7" stop-color={color} stop-opacity="0.16" />
            <stop offset="1" stop-color="#1d1914" stop-opacity="0.22" />
          </radialGradient>
        </defs>
        {/* Outer shield frame */}
        <path
          d="M8 10 L36 3 L64 10 L64 42 C64 56 50 67 36 72 C22 67 8 56 8 42 Z"
          class="cc-shield-outer"
          fill={`url(#${gradId})`}
        />
        {/* Inner filigree border */}
        <path
          d="M12 13 L36 7 L60 13 L60 41 C60 53 48 63 36 67 C24 63 12 53 12 41 Z"
          class="cc-shield-inner"
          stroke={color}
        />
        {/* Layered tabletop Meeple */}
        <g class="cc-meeple-body">
          <path
            d="M36 16 C40.5 16 43.5 19 43.5 23 C43.5 25.8 42 28 40 29.2 L51 34.5 C52.6 35.4 53 37.8 51.2 39.2 L44.8 41.5 L49.6 52.2 C50.3 53.8 49.1 55 47.3 55 L39.8 55 L36 47.5 L32.2 55 L24.7 55 C22.9 55 21.7 53.8 22.4 52.2 L27.2 41.5 L20.8 39.2 C19 37.8 19.4 35.4 21 34.5 L32 29.2 C30 28 28.5 25.8 28.5 23 C28.5 19 31.5 16 36 16 Z"
            fill={color}
            stroke="rgba(30,22,15,0.85)"
            stroke-width="2"
            stroke-linejoin="round"
          />
          <path
            d="M36 18 C32.8 18 30.8 20 30.8 22.8 C30.8 24.5 31.5 26 32.8 27 L24.2 35.5 L29.8 38.2 L26 51.5 L30.8 51.5 L35.2 43.5 L36 43.5 Z"
            fill="rgba(255,255,255,0.24)"
          />
        </g>
      </svg>
      {effortCode && (
        <span class={`cc-crest-effort e-${effort.toLowerCase()}`} title={`Effort: ${effort}`}>{effortCode}</span>
      )}
      {status === "asleep" && <img class="cc-status-badge" src={iconUrl("asleep")} width={18} height={18} alt="asleep" />}
      {status === "woken" && <img class="cc-status-badge" src={iconUrl("woken")} width={18} height={18} alt="woken early" />}
      {status === "failed" && <img class="cc-status-badge" src={iconUrl("failed-turn")} width={18} height={18} alt="failed" />}
    </div>
  );
}

export interface ActionEntry {
  day: number;
  source: "hand" | "auto";
  sourceLabel: string;
  change: ActionChangeKind;
  detail: string;
  reason?: string;
  loops?: string[];
  loopCount?: number;
}

function buildActionTimeline(seat: string, day: number, data: RunData | null, events?: readonly ObserverEvent[]): ActionEntry[] {
  const out: ActionEntry[] = [];
  const startDay = Math.max(1, day - 6);

  // Today's exact manual actions and refusals from events if provided
  if (events && day >= 1) {
    for (const e of events) {
      if (e.seat !== seat) continue;
      if (e.type === "action_applied") {
        const text = e.data.result;
        out.push({
          day,
          source: "hand",
          sourceLabel: "HAND",
          change: classifyActionChange(text, false),
          detail: text,
        });
      } else if (e.type === "action_refused") {
        out.push({
          day,
          source: "hand",
          sourceLabel: "HAND",
          change: "refused",
          detail: e.data.action,
          reason: `${e.data.reason}${e.data.charged ? "" : " (not charged)"}`,
        });
      }
    }
  }

  if (data) {
    for (let d = day; d >= startDay; d--) {
      // Policy firings on day d
      for (const f of (data.summary.firings[d] ?? []).filter((x) => x.seat === seat)) {
        out.push(firingEntry(f));
      }
      // Program edits (show on earlier days or when today's events weren't passed, plus always show program edits clearly)
      for (const ed of data.summary.programs?.edits[d] ?? []) {
        if (ed.seat !== seat) continue;
        const isRef = ed.kind === "refused" || ed.kind === "conflict" || ed.kind === "broken";
        const chg = isRef ? "refused" : classifyActionChange(ed.text, false);
        const finalChg = chg === "other" ? (ed.kind === "accepted" || ed.kind === "saved" ? "policy-edit" : chg) : chg;
        out.push({
          day: d,
          source: "hand",
          sourceLabel: "HAND",
          change: finalChg,
          detail: ed.text,
          ...(isRef ? { reason: `program ${ed.kind}` } : {}),
        });
      }
      // Manual flows when events aren't passed (e.g. earlier days or Network view)
      if (!events || d !== day) {
        for (const fl of data.summary.flows[d] ?? []) {
          if (fl.by === "hand" && fl.from === seat) {
            out.push({
              day: d,
              source: "hand",
              sourceLabel: "HAND",
              change: "transfer",
              detail: `Gave ${fmt(fl.qty)} ${fl.item} → ${agentName(fl.to)}`,
            });
          }
        }
      }
    }
  }

  return out.sort((a, b) => b.day - a.day || (a.change === "refused" ? -1 : b.change === "refused" ? 1 : 0));
}

function firingEntry(f: Firing): ActionEntry {
  const name = f.name ?? f.policy.slice(f.policy.lastIndexOf("/") + 1);
  const parts: string[] = [];
  for (const eff of f.effects) {
    if (eff.kind === "gift") parts.push(`${eff.verb === "fill" ? "filled" : "gave"} ${fmt(eff.qty)} ${eff.item} → ${agentName(eff.to)}`);
    else parts.push(`messaged ${eff.to === "all" ? "everyone" : agentName(eff.to)}`);
  }
  for (const o of f.outflows ?? []) parts.push(`${o.cause.replace("_", " ")} ${fmt(o.qty)} ${o.item}`);
  if (!parts.length) {
    const steps = f.stepsTotal !== undefined ? `${f.stepsOk ?? 0}/${f.stepsTotal} steps` : f.do;
    parts.push(`${f.outcome} (${steps})`);
  }
  const detail = parts.join(" · ");
  const isRef = f.outcome === "refused";
  const totalPasses = f.loops?.reduce((acc, l) => acc + l.passes, 0) ?? 0;
  return {
    day: f.day,
    source: "auto",
    sourceLabel: `AUTO · ${name}${f.branch === "else" ? " (else)" : ""}`,
    change: classifyActionChange(detail, isRef, f.do),
    detail,
    ...(f.reason ? { reason: f.reason } : {}),
    ...(f.loops?.length ? { loops: f.loops.map(loopWords), loopCount: totalPasses } : {}),
  };
}

interface WakeRow {
  day: number;
  cell: string;
  asleep: boolean;
  failed: boolean;
  early: boolean;
  effort: string;
  effortCode: string;
  causeLabel: string;
  closing: number | null;
  delta: number | null;
  saved: number;
  spent: number;
}

function buildWakeHistory(seat: string, day: number, data: RunData | null): WakeRow[] {
  if (!data || day < 1) return [];
  const rows: WakeRow[] = [];
  const seatDays = data.summary.seatDays[seat] ?? [];
  const ledger = data.summary.ledger[seat] ?? [];
  for (let d = 1; d <= day; d++) {
    const sd = seatDays[d];
    const l = ledger[d];
    const cell = sd?.cell ?? "none";
    const asleep = cell === "asleep";
    const failed = cell === "failed";
    const early = cell.startsWith("woke-") && cell !== "woke-scheduled" && cell !== "woke-checkin";
    const effort = sd?.effort || l?.effort || "";
    const effortCode = effort ? (effort.toLowerCase() === "xhigh" ? "XH" : effort[0]!.toUpperCase()) : "";
    const w = sd?.wake;
    const causeLabel = failed ? "Turn failed"
      : asleep ? "Asleep"
        : !w ? "Awake"
          : w.cause === "scheduled" ? "Scheduled wake"
            : w.cause === "checkin" ? "Free 10-day check-in"
              : w.cause === "signal" ? `Signal: ${w.signal?.split("/").at(-1) ?? "rose"}`
                : w.cause === "policy-message" ? `${agentName(w.by ?? "?")}'s policy message`
                  : w.cause === "manual-message" ? `Message from ${agentName(w.by ?? "?")}`
                    : w.cause === "policy-action" ? `Policy wake (${w.policy?.split("/").at(-1) ?? "policy"})`
                      : `Signal broke (${w.signal?.split("/").at(-1) ?? "?"})`;
    const closing = l ? l.closing : null;
    const delta = l ? l.closing - l.opening : null;
    rows.push({ day: d, cell, asleep, failed, early, effort, effortCode, causeLabel, closing, delta, saved: l?.saved ?? 0, spent: l?.spent ?? 0 });
  }
  return rows;
}

export function CharacterCard(props: CharacterCardProps) {
  const { seat, day, snapshot, prevSnapshot, data, events, onClose, onPickSeat } = props;
  const [tab, setTab] = useState<Tab>("inventory");
  const seatSnap = snapshot.seats[seat];
  const color = seatSwatch(seat, props.swatch);

  const cell = data?.summary.seatDays[seat]?.[day];
  const asleep = props.asleep ?? (cell?.cell === "asleep" || (seatSnap?.auto ? seatSnap.auto.awake === false || seatSnap.auto.sleep !== null : false));
  const failed = props.failed ?? (cell?.cell === "failed");
  const woken = props.woken ?? (!!cell?.cell.startsWith("woke-") && cell.cell !== "woke-scheduled" && cell.cell !== "woke-checkin");
  const status: "awake" | "asleep" | "woken" | "failed" = failed ? "failed" : asleep ? "asleep" : woken ? "woken" : "awake";

  const call = (data?.summary.calls[seat]?.[day] ?? []).at(-1);
  const ledgerDay = data?.summary.ledger[seat]?.[day];
  const model = call ? (call.reported[0] ?? call.requested) : "";
  const effort = call?.effort || ledgerDay?.effort || seatSnap?.auto?.effort || "";
  const effortCode = effort ? (effort.toLowerCase() === "xhigh" ? "XH" : effort[0]!.toUpperCase()) : "";
  const credits = ledgerDay?.closing ?? seatSnap?.auto?.balance ?? null;
  const wealth = seatSnap ? ledgerTotal(seatSnap.ledger) : null;
  const cityWealth = Math.max(1, snapshot.wealth || Object.values(snapshot.seats).reduce((a, s) => a + ledgerTotal(s.ledger), 0));
  const wealthShare = wealth !== null ? Math.min(100, Math.max(0, (wealth / cityWealth) * 100)) : 0;
  const workers = seatSnap?.workers ?? null;

  const actUse = day >= 1 ? data?.summary.programs?.actions[seat]?.[day] : undefined;
  const stock = props.stock ?? seatSnap?.stock ?? {};
  const money = props.money !== undefined ? props.money : seatSnap ? seatSnap.coin - seatSnap.debt : null;

  // Group buildings by type with count, max level, staffed, and pending count
  const ownedBuildings = useMemo(() => {
    const src = props.buildings ? [...props.buildings] : Object.values(snapshot.buildings);
    return src.filter((b) => b.owner === seat);
  }, [props.buildings, snapshot.buildings, seat]);

  const archetype = useMemo(() => archetypeOf(ownedBuildings), [ownedBuildings]);
  const totalStaffed = useMemo(() => ownedBuildings.reduce((acc, b) => acc + b.staffed, 0), [ownedBuildings]);
  const workerUtilPct = workers && workers > 0 ? Math.min(100, (totalStaffed / workers) * 100) : 0;

  const buildingSummary = useMemo(() => {
    const map = new Map<string, { type: string; count: number; maxLevel: number; pending: number; staffed: number }>();
    for (const b of ownedBuildings) {
      const cur = map.get(b.type) ?? { type: b.type, count: 0, maxLevel: 0, pending: 0, staffed: 0 };
      cur.count += 1;
      cur.maxLevel = Math.max(cur.maxLevel, b.level);
      if (b.pending) cur.pending += 1;
      cur.staffed += b.staffed;
      map.set(b.type, cur);
    }
    return naturalSort([...map.values()], (x) => typeName(x.type));
  }, [ownedBuildings]);

  const prog = programOf(snapshot, seat);
  const prevProg = programOf(prevSnapshot ?? data?.snaps[day - 1], seat);
  const reserves = prog?.reserves ?? {};

  const actions = useMemo(() => buildActionTimeline(seat, day, data, events), [seat, day, data, events]);
  const todayActions = useMemo(() => actions.filter((a) => a.day === day), [actions, day]);
  const recentActions = useMemo(() => actions.filter((a) => a.day < day), [actions, day]);

  const wakeHistory = useMemo(() => buildWakeHistory(seat, day, data), [seat, day, data]);
  const wakeStats = useMemo(() => {
    const total = wakeHistory.length;
    const asleepN = wakeHistory.filter((w) => w.asleep).length;
    const earlyN = wakeHistory.filter((w) => w.early).length;
    const awakeN = total - asleepN;
    return { total, awakeN, asleepN, earlyN, sleepPct: total > 0 ? (asleepN / total) * 100 : 0 };
  }, [wakeHistory]);

  const bubbles = useMemo<BubbleItem[]>(() => (data ? agentBubbles(data, day, seat, 50) : []), [data, day, seat]);

  // Signals & Policies data
  const reads = data?.summary.programs?.reads[day] ?? [];
  const todayFirings = (data?.summary.firings[day] ?? []).filter((f) => f.seat === seat);
  const firingByPolicy = new Map<string, Firing>();
  for (const f of todayFirings) {
    const tail = f.policy.includes("/") ? f.policy.slice(f.policy.lastIndexOf("/") + 1) : f.policy;
    firingByPolicy.set(tail, f);
    firingByPolicy.set(f.policy, f);
  }
  const externalReceivers = useMemo(() => {
    const seen = new Map<string, { owner: string; sid: string; name: string; kind: string; negated: boolean; readers: string[] }>();
    for (const r of reads) {
      if (r.reader !== seat || r.owner === seat) continue;
      const k = `${r.owner}/${r.sid}`;
      const cur = seen.get(k) ?? { owner: r.owner, sid: r.sid, name: r.name, kind: r.kind, negated: r.negated, readers: [] };
      cur.negated ||= r.negated;
      if (!cur.readers.includes(r.label)) cur.readers.push(r.label);
      seen.set(k, cur);
    }
    return naturalSort([...seen.values()], (x) => `${x.owner}/${x.name}`);
  }, [reads, seat]);

  const statusText = failed ? "Turn failed" : asleep ? "Asleep" : woken ? "Woken early" : "Awake";
  const refusalCount = todayActions.filter((a) => a.change === "refused").length;
  const maxCreditsInCity = useMemo(() => {
    if (!data) return Math.max(10, credits ?? 10);
    let m = Math.max(10, credits ?? 10);
    for (const s of data.summary.seats) {
      const c = data.summary.ledger[s]?.[day]?.closing ?? 0;
      if (c > m) m = c;
    }
    return m;
  }, [data, day, credits]);

  const renderActionItem = (a: ActionEntry) => {
    const chg = CHANGE_BADGE[a.change];
    return (
      <li class={`cc-act src-${a.source} ${chg.cls}`}>
        <div class="cc-act-badges">
          <span class={`cc-src-pill src-${a.source}`}>{a.sourceLabel}</span>
          <span class={`cc-chg-pill ${chg.cls}`}>{chg.label}</span>
          {a.loopCount !== undefined && a.loopCount > 0 && (
            <span class="cc-loop-pill" title={a.loops?.join("; ")}>↻ {a.loopCount}×</span>
          )}
          {a.day < day && <span class="cc-day-chip">D{a.day}</span>}
        </div>
        <p class="cc-act-detail">{a.detail}</p>
        {a.reason && <div class="cc-act-reason">Reason: {a.reason}</div>}
        {a.loops && a.loops.length > 0 && (
          <div class="cc-loops">
            {a.loops.map((l) => (
              <span class="cc-loop-chip"><img src={iconUrl("loop")} width={11} height={11} alt="" /> {l}</span>
            ))}
          </div>
        )}
      </li>
    );
  };

  return (
    <aside class="char-card" data-seat={seat} aria-label={`Character sheet of ${agentName(seat)}`}
      onPointerDown={(e) => e.stopPropagation()}>
      {/* Rich Framed Portrait Header */}
      <header class="cc-head" style={`--cc-accent:${color}`}>
        <MeepleCrest color={color} status={status} effortCode={effortCode} effort={effort} />
        <div class="cc-id">
          <div class="cc-title-row">
            <h2>{agentName(seat)}</h2>
            <span class={`cc-status s-${status}`}>{statusText}</span>
          </div>
          <div class="cc-archetype">
            <span class="cc-arch-title">{archetype}</span>
            <span class="cc-arch-sub">· {ownedBuildings.length} bldgs</span>
          </div>
          {model && (
            <div class="cc-model" title={call ? `requested ${call.requested} · reported ${call.reported.join(", ") || "—"} · pin ${call.pin || "—"}` : model}>
              {model}
            </div>
          )}
        </div>
        <button type="button" class="cc-close" aria-label="Close" onClick={onClose}>×</button>
      </header>

      {/* RPG Stat Gauges */}
      <div class="cc-gauges">
        <div class="cc-gauge" title={`Wealth: ${wealth === null ? "—" : fmt(wealth)} (${wealthShare.toFixed(1)}% of city)`}>
          <div class="cc-gauge-top"><small>Wealth</small><b>{wealth === null ? "—" : fmt(wealth)}</b></div>
          <div class="cc-bar"><i class="fill-wealth" style={`width:${wealthShare.toFixed(1)}%`} /></div>
        </div>
        <div class="cc-gauge" title="Coin minus debt">
          <div class="cc-gauge-top"><small>Coin</small><b class={(money ?? 0) < 0 ? "bad" : ""}>{money === null ? "—" : fmt(money)}</b></div>
          <div class="cc-bar"><i class="fill-coin" style={`width:${money && wealth ? Math.min(100, Math.max(0, (money / Math.max(1, wealth)) * 100)).toFixed(1) : 0}%`} /></div>
        </div>
        <div class="cc-gauge" title={`Staffed ${totalStaffed} of ${workers ?? 0} workers`}>
          <div class="cc-gauge-top"><small>Workers</small><b>{workers === null ? "—" : `${totalStaffed}/${workers}`}</b></div>
          <div class="cc-bar"><i class="fill-work" style={`width:${workerUtilPct.toFixed(1)}%`} /></div>
        </div>
        <div class="cc-gauge" title={ledgerDay ? `open ${ledgerDay.opening} + grant ${ledgerDay.grant} − spent ${ledgerDay.spent} · saved ${ledgerDay.saved}` : "Compute credits"}>
          <div class="cc-gauge-top"><small>Credits</small><b>{credits === null ? "—" : fmt(credits)}</b></div>
          <div class="cc-bar"><i class="fill-cred" style={`width:${credits !== null ? Math.min(100, (credits / Math.max(1, maxCreditsInCity)) * 100).toFixed(1) : 0}%`} /></div>
        </div>
      </div>

      {/* Action Meter + Mini Wake Rhythm Strip */}
      {(actUse || wakeHistory.length > 0) && (
        <div class="cc-meters">
          {actUse && (
            <div class="cc-actbar" title={`Manual: ${actUse.manual}, Shared policy: ${actUse.sharedByPolicy}, Policy-only: ${actUse.onlyUsed}, Guild hall: ${actUse.hallUsed}/${actUse.halls}`}>
              <div class="cc-actbar-track">
                {actUse.manual > 0 && <i class="seg-manual" style={`flex:${actUse.manual}`} />}
                {actUse.sharedByPolicy > 0 && <i class="seg-shared" style={`flex:${actUse.sharedByPolicy}`} />}
                {actUse.onlyUsed > 0 && <i class="seg-only" style={`flex:${actUse.onlyUsed}`} />}
                {actUse.hallUsed > 0 && <i class="seg-hall" style={`flex:${actUse.hallUsed}`} />}
                {Math.max(0, actUse.shared + actUse.only + actUse.halls - actUse.manual - actUse.sharedByPolicy - actUse.onlyUsed - actUse.hallUsed) > 0 && (
                  <i class="seg-free" style={`flex:${Math.max(0, actUse.shared + actUse.only + actUse.halls - actUse.manual - actUse.sharedByPolicy - actUse.onlyUsed - actUse.hallUsed)}`} />
                )}
              </div>
              <div class="cc-actbar-meta">
                <span><i class="dot seg-manual" /><b>{actUse.manual}</b> hand</span>
                <span><i class="dot seg-shared" /><b>{actUse.sharedByPolicy}</b> shared</span>
                <span><i class="dot seg-only" /><b>{actUse.onlyUsed + actUse.hallUsed}</b> auto</span>
                {(actUse.refusedManual + actUse.refusedPolicy) > 0 && (
                  <span class="bad"><b>{actUse.refusedManual + actUse.refusedPolicy}</b> refused</span>
                )}
              </div>
            </div>
          )}
          {wakeHistory.length > 0 && (
            <button type="button" class="cc-rhythm-mini" onClick={() => setTab("wakes")} title="Wake rhythm (last 14 days) — click for full Wake History">
              <span class="cc-rhythm-lbl">Wakes</span>
              <span class="cc-rhythm-dots">
                {wakeHistory.slice(-14).map((w) => (
                  <i class={`rw${w.asleep ? " asleep" : ""}${w.early ? " early" : ""}${w.failed ? " failed" : ""}${w.effort ? ` e-${w.effort.toLowerCase()}` : ""}`}>
                    {w.failed ? "!" : w.asleep ? "·" : (w.effortCode || "A")}
                  </i>
                ))}
              </span>
            </button>
          )}
        </div>
      )}

      {/* 5 RPG Sheet Tabs */}
      <nav class="cc-tabs" role="tablist" aria-label="Agent sections">
        <button type="button" role="tab" aria-selected={tab === "inventory"} onClick={() => setTab("inventory")}>Inventory</button>
        <button type="button" role="tab" aria-selected={tab === "actions"} onClick={() => setTab("actions")}>
          Actions{refusalCount > 0 && <em class="cc-dot-bad" title={`${refusalCount} refused today`} />}
        </button>
        <button type="button" role="tab" aria-selected={tab === "wakes"} onClick={() => setTab("wakes")}>Wakes</button>
        <button type="button" role="tab" aria-selected={tab === "talk"} onClick={() => setTab("talk")}>
          Talk{bubbles.length > 0 && <span class="cc-tab-n">{bubbles.length}</span>}
        </button>
        <button type="button" role="tab" aria-selected={tab === "signals"} onClick={() => setTab("signals")}>Signals</button>
      </nav>

      {/* Tab Panels */}
      <div class="cc-body">
        {tab === "inventory" && (
          <div class="cc-panel">
            <div class="cc-subhead">Goods & Coin <span class="muted">day {day}</span></div>
            <div class="cc-inv-grid">
              <div class={`cc-slot${(money ?? 0) === 0 ? " zero" : " coin-slot"}`} title="Coin minus debt">
                <GoodIcon good="coin" size={20} title="coin" />
                <b>{money === null ? "?" : fmt(money)}</b>
                <small>coin</small>
              </div>
              {ALL_GOODS.map((g) => {
                const qty = stock[g] ?? 0;
                return (
                  <div class={`cc-slot${qty <= 0 ? " zero" : ""}`} title={`${g}: ${fmt(qty)}`}>
                    <GoodIcon good={g} size={20} title={g} />
                    <b>{fmt(qty)}</b>
                    <small>{g}</small>
                  </div>
                );
              })}
            </div>

            <div class="cc-subhead">Buildings <span class="muted">{ownedBuildings.length} total</span></div>
            {buildingSummary.length === 0 ? (
              <p class="cc-empty">No buildings yet.</p>
            ) : (
              <div class="cc-blds">
                {buildingSummary.map((b) => (
                  <span class={`cc-bld-badge${b.pending ? " pending" : ""}`}
                    title={`${typeName(b.type)}: ${b.count} (max L${b.maxLevel}, ${b.staffed} staffed${b.pending ? `, ${b.pending} upgrading` : ""})`}>
                    <span class="b-name">{typeName(b.type)}</span>
                    <b class="b-cnt">×{b.count}</b>
                    <span class="b-lvl">L{b.maxLevel}</span>
                  </span>
                ))}
              </div>
            )}

            {Object.keys(reserves).length > 0 && (
              <>
                <div class="cc-subhead">Program Reserves</div>
                <div class="cc-reserves">
                  {naturalSort(Object.entries(reserves), ([g]) => g).map(([g, q]) => (
                    <span class="cc-reserve-chip">
                      <GoodIcon good={g} size={14} title={g} />
                      <b>{fmt(q)}</b> {g}
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {tab === "actions" && (
          <div class="cc-panel">
            <div class="cc-subhead">Today — Day {day} <span class="muted">{todayActions.length} event{todayActions.length === 1 ? "" : "s"}</span></div>
            {todayActions.length === 0 ? (
              <p class="cc-empty">No actions recorded on day {day}.</p>
            ) : (
              <ol class="cc-timeline today-list">{todayActions.map(renderActionItem)}</ol>
            )}

            <div class="cc-subhead">Recent Days <span class="muted">{recentActions.length}</span></div>
            {recentActions.length === 0 ? (
              <p class="cc-empty">No actions in the previous 6 days.</p>
            ) : (
              <ol class="cc-timeline">{recentActions.map(renderActionItem)}</ol>
            )}
          </div>
        )}

        {tab === "wakes" && (
          <div class="cc-panel">
            <div class="cc-wake-kpis">
              <span><small>Awake</small><b>{wakeStats.awakeN}d</b></span>
              <span><small>Sleep</small><b>{wakeStats.sleepPct.toFixed(0)}%</b></span>
              <span><small>Early</small><b>{wakeStats.earlyN}</b></span>
              <span><small>Credits</small><b>{credits === null ? "—" : fmt(credits)}</b></span>
            </div>

            <div class="cc-subhead">Day-by-Day Rhythm <span class="muted">D1 – D{day}</span></div>
            {wakeHistory.length === 0 ? (
              <p class="cc-empty">No wakes yet on day 0.</p>
            ) : (
              <>
                <div class="cc-wake-grid">
                  {wakeHistory.map((w) => (
                    <div
                      class={`cc-wcell${w.asleep ? " asleep" : ""}${w.early ? " early" : ""}${w.failed ? " failed" : ""}${w.effort ? ` e-${w.effort.toLowerCase()}` : ""}${w.day === day ? " today" : ""}`}
                      title={`Day ${w.day}: ${w.causeLabel}${w.effort ? ` (${w.effort} effort)` : ""}${w.closing !== null ? ` · credits ${w.closing} (${w.delta! >= 0 ? "+" : ""}${w.delta})` : ""}`}
                    >
                      <small>{w.day}</small>
                      <b>{w.failed ? "!" : w.asleep ? "☾" : (w.effortCode || "A")}</b>
                    </div>
                  ))}
                </div>

                <div class="cc-subhead">Wake Log <span class="muted">newest first</span></div>
                <ol class="cc-wake-log">
                  {[...wakeHistory].reverse().slice(0, 20).map((w) => (
                    <li class={`cc-wrow${w.asleep ? " asleep" : ""}${w.early ? " early" : ""}${w.failed ? " failed" : ""}`}>
                      <span class="w-day">D{w.day}</span>
                      <span class={`w-eff${w.effort ? ` e-${w.effort.toLowerCase()}` : ""}`}>
                        {w.failed ? "FAIL" : w.asleep ? "ZZZ" : (w.effortCode || "ON")}
                      </span>
                      <span class="w-cause">{w.causeLabel}</span>
                      {w.delta !== null && (
                        <span class={`w-delta${w.delta > 0 ? " pos" : w.delta < 0 ? " neg" : ""}`} title={`closing ${w.closing} credits`}>
                          {w.delta > 0 ? `+${w.delta}` : w.delta}cr
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
        )}

        {tab === "talk" && (
          <div class="cc-panel">
            <div class="cc-subhead">Messages & Posts <span class="muted">through day {day}</span></div>
            {bubbles.length === 0 ? (
              <p class="cc-empty">No messages or board posts yet.</p>
            ) : (
              <div class="cc-chat">
                {bubbles.map((b) => (
                  <div class={`cc-bubble dir-${b.direction} kind-${b.kind}${b.byPolicy ? " by-policy" : ""}`}>
                    <div class="cc-bubble-meta">
                      {b.direction === "in" ? (
                        <button type="button" class="cc-peer-link" disabled={!onPickSeat} onClick={() => onPickSeat?.(b.from)}>
                          {agentName(b.from)}
                        </button>
                      ) : (
                        <span class="cc-dir-label">{b.kind === "post" ? `Board (${b.toLabel})` : `→ ${b.toLabel}`}</span>
                      )}
                      {b.byPolicy && <span class="cc-tag-policy">policy</span>}
                      <span class="cc-day-stamp">D{b.day}</span>
                      <span class={`cc-proof p-${b.delivery}`} title={b.deliveryDetail}>
                        {b.delivery === "proved" ? "✓ proved" : b.delivery === "partial" ? b.deliveryDetail : b.delivery === "queued" ? "queued" : b.delivery === "post" ? "post" : b.deliveryDetail}
                      </span>
                    </div>
                    <p>{b.text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "signals" && (
          <div class="cc-panel">
            {prog ? (
              <>
                <div class="cc-subhead">Beacons (Owned Signals) <span class="muted">{prog.signals.length}</span></div>
                {prog.signals.length === 0 ? <p class="cc-empty">No signals defined.</p> : (
                  <ul class="cc-sig-list">
                    {prog.signals.map((g) => {
                      const extReaders = [...new Set(reads.filter((r) => r.owner === seat && r.sid === g.id && r.reader !== seat).map((r) => r.reader))];
                      const on = isOn(g.value);
                      const prevVal = g.yesterday?.value ?? signalNamed(prevProg, g.id)?.value;
                      return (
                        <li class={`cc-sig${on ? " on" : ""}${g.broken ? " broken" : ""}`}>
                          <img src={signalIcon(g.kind)} width={15} height={15} alt={g.kind} title={g.kind} />
                          <div class="cc-sig-main">
                            <div class="cc-sig-row">
                              <b>{g.name}</b>
                              <span class={`cc-val${on ? " on" : ""}${g.broken ? " bad" : ""}`}>
                                {g.broken ? "broken" : valueText(g.value)}
                              </span>
                              {prevVal !== undefined && !g.broken && <span class="muted small">was {valueText(prevVal)}</span>}
                            </div>
                            {extReaders.length > 0 && (
                              <div class="cc-readers">
                                read by {naturalSort(extReaders).map((r) => (
                                  <button type="button" class="cc-peer-chip" disabled={!onPickSeat} onClick={() => onPickSeat?.(r)}>
                                    {agentName(r)}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <div class="cc-subhead">Receivers (External Signals Read) <span class="muted">{externalReceivers.length}</span></div>
                {externalReceivers.length === 0 ? <p class="cc-empty">Reads no external signals.</p> : (
                  <ul class="cc-sig-list">
                    {externalReceivers.map((r) => {
                      const ownerSig = signalNamed(programOf(snapshot, r.owner), r.sid);
                      const on = ownerSig ? isOn(ownerSig.value) : false;
                      return (
                        <li class={`cc-sig${on ? " on" : ""}`}>
                          <img src={signalIcon(r.kind)} width={15} height={15} alt={r.kind} title={r.kind} />
                          <div class="cc-sig-main">
                            <div class="cc-sig-row">
                              <button type="button" class="cc-peer-link" disabled={!onPickSeat} onClick={() => onPickSeat?.(r.owner)}>
                                {agentName(r.owner)}
                              </button>
                              <b>/{r.name}</b>
                              {ownerSig && <span class={`cc-val${on ? " on" : ""}`}>{valueText(ownerSig.value)}</span>}
                              {r.negated && <span class="cc-tag-claim">not / claim</span>}
                            </div>
                            <div class="muted small">used by {r.readers.join(", ")}</div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <div class="cc-subhead">Policies <span class="muted">{prog.policies.length}</span></div>
                {prog.policies.length === 0 ? <p class="cc-empty">No policies defined.</p> : (
                  <ul class="cc-pol-list">
                    {prog.policies.map((p) => {
                      const w = policyWords(p);
                      const f = firingByPolicy.get(p.id);
                      const st = p.paused ? "paused" : f?.outcome === "refused" ? "refused" : f ? "fired" : "armed";
                      return (
                        <li class={`cc-pol st-${st}`}>
                          <div class="cc-pol-top">
                            <b>{p.name}</b>
                            <span class={`cc-pol-badge st-${st}`}>
                              {st === "fired" ? (f?.outcome === "partial" ? "PARTIAL" : "FIRED") : st.toUpperCase()}
                            </span>
                          </div>
                          <div class="cc-pol-words"><span class="muted">when</span> {w.when} <span class="muted">→</span> {w.do}</div>
                          {f?.reason && <div class="cc-pol-reason">{f.reason}</div>}
                          {f?.loops && f.loops.length > 0 && (
                            <div class="cc-loops">
                              {f.loops.map((l) => (
                                <span class="cc-loop-chip"><img src={iconUrl("loop")} width={12} height={12} alt="" /> {loopWords(l)}</span>
                              ))}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            ) : seatSnap?.auto ? (
              <>
                <div class="cc-subhead">Policies <span class="muted">{seatSnap.auto.policies.length}</span></div>
                {seatSnap.auto.policies.length === 0 ? <p class="cc-empty">No policies yet: acts only when awake.</p> : (
                  <ul class="cc-pol-list">
                    {seatSnap.auto.policies.map((p) => {
                      const t = legacyPolicyText(p, seatSnap.auto!);
                      const f = firingByPolicy.get(p.id);
                      const st = f?.outcome === "refused" ? "refused" : f ? "fired" : "armed";
                      return (
                        <li class={`cc-pol st-${st}`}>
                          <div class="cc-pol-top">
                            <b>{p.id}</b>
                            <span class={`cc-pol-badge st-${st}`}>{st.toUpperCase()}</span>
                          </div>
                          <div class="cc-pol-words"><span class="muted">{t.when},</span> {t.act}.</div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            ) : (
              <p class="cc-empty">Automation is disabled in this run.</p>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
