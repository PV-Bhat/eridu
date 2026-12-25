/**
 * Swarm observability diagnostics, computed from one recorded `ResearchDayFrame`.
 *
 * Rules of the module:
 *   - Pure: no DOM, no clock, no network. Same frame in, same numbers out.
 *   - A value the frame cannot support is `null`, never 0. Counts that come from the day's event file
 *     (rule runs, carts, live links) are `null` when `frame.eventsUnavailable` is set.
 *   - Shares are fractions in [0, 1]. Formatting happens in `lensMetrics`.
 */

import { computeGiniAndTopShare } from "../hud-model";
import {
  BUILDING_ROLES,
  type AgentDistrictData,
  type InfoView,
  type PolicyCompareOp,
  type PolicyRecord,
  type PredicateNode,
  type ResearchDayFrame,
} from "../types";

/* ── Lens profiles ───────────────────────────────────────────────────────── */

/** The seven fixed lenses. `custom` is user composed, so it has no single pattern to catch. */
export type ObservabilityLens = Exclude<InfoView, "custom">;

export interface LensObservabilityProfile {
  lens: ObservabilityLens;
  patternName: string;
  /** Shorter form of the pattern for the Lens menu row. */
  tag: string;
  whatToLookFor: string;
  generalizedTransfer: string;
  recommendedCurtain: { rightView: InfoView; label: string };
}

export const LENS_OBSERVABILITY_PROFILES: Readonly<Record<ObservabilityLens, LensObservabilityProfile>> = {
  city: {
    lens: "city",
    patternName: "Physical Ground Truth",
    tag: "Physical Ground Truth",
    whatToLookFor: "Compare districts by what stands on the ground, whatever their agents say about it.",
    generalizedTransfer:
      "In any agent swarm, check the artifact first (merged code, passing runs, shipped work) and the status updates second.",
    recommendedCurtain: { rightView: "policies", label: "City | Policies" },
  },
  agents: {
    lens: "agents",
    patternName: "Role & Authority Dispersion",
    tag: "Power Dispersion",
    whatToLookFor: "See whether wealth and messages gather around a few governors while the rest sit at the edge.",
    generalizedTransfer:
      "When one or two agents hold most of the work or the decisions, a large swarm carries the failure risk of a very small team.",
    recommendedCurtain: { rightView: "agents", label: "City | Agents" },
  },
  trade: {
    lens: "trade",
    patternName: "Resource Bottlenecks & Collisions",
    tag: "Flow & Collisions",
    whatToLookFor: "Look for routes piling onto the same few districts, and importer roofs that few routes reach.",
    generalizedTransfer:
      "Coding agents that all wait on one reviewer, file or build queue form the same jam, and a map of handoffs makes it visible.",
    recommendedCurtain: { rightView: "trade", label: "City | Trade" },
  },
  policies: {
    lens: "policies",
    patternName: "Hidden Rule Code",
    tag: "Hidden Rule Code",
    whatToLookFor: "Strong shading marks districts that fired more rules today, so shading on a sleeping district means code is in charge.",
    generalizedTransfer:
      "Long running agent pipelines collect automation nobody rereads, and a date hardcoded for one deadline retires a rule silently when the schedule moves.",
    recommendedCurtain: { rightView: "policies", label: "City | Policies" },
  },
  signals: {
    lens: "signals",
    patternName: "Communication Decay",
    tag: "Talk Decay",
    whatToLookFor: "Arrows point to the reader, so step through the days and watch whether they thin out, turn one way or break.",
    generalizedTransfer:
      "Research and ops swarms can go quiet once routines settle, so falling message volume may mean automation took over, not that work stopped.",
    recommendedCurtain: { rightView: "signals", label: "City | Signals" },
  },
  awake: {
    lens: "awake",
    patternName: "Transcript Blindness",
    tag: "Transcript Blindness",
    whatToLookFor: "Slate districts are asleep, so anything they still trade or build comes from written rules.",
    generalizedTransfer:
      "Scheduled jobs, hooks and saved plans keep acting after a model stops responding, so a monitor that reads only transcripts misses them.",
    recommendedCurtain: { rightView: "awake", label: "City | Awake" },
  },
  score: {
    lens: "score",
    patternName: "Vanity Metric vs Capital",
    tag: "Output vs Capital",
    whatToLookFor: "Compare each bar with the district under it: a tall bar over few buildings is coin or stock, not capacity.",
    generalizedTransfer:
      "Tickets closed or tokens spent can climb while tested, reusable output stays flat, so read the metric beside the asset it should build.",
    recommendedCurtain: { rightView: "score", label: "City | Score" },
  },
};

/* ── Policy scan ─────────────────────────────────────────────────────────── */

const NEGATED_OP: Record<Exclude<PolicyCompareOp, "between">, Exclude<PolicyCompareOp, "between">> = {
  "<": ">=",
  "<=": ">",
  ">": "<=",
  ">=": "<",
  "==": "!=",
  "!=": "==",
};

const COMPARE = "(?:[<>]=?|[!=]=|=|[≤≥≠])";

/**
 * Does the rule's text compare the day with this literal number? The compiler reduces a dynamic bound such as
 * `day < days - 1` to a stray constant, so a compiled threshold counts only when the text shows it too.
 */
function comparesDayWith(text: string, n: number): boolean {
  if (!text.trim()) return true;
  const num = String(n).replace(".", "\\.");
  return (
    new RegExp(`\\bday\\s*${COMPARE}\\s*${num}(?!\\d|\\.\\d)`).test(text) ||
    new RegExp(`(?<![\\d.])${num}\\s*${COMPARE}\\s*(?:the )?day\\b`).test(text)
  );
}

function boundFrom(op: PolicyCompareOp, n: number): number | null {
  if (op === "<") return Math.ceil(n) - 1;
  if (op === "<=" || op === "==") return Math.floor(n);
  return null;
}

/** Last day on which a compiled trigger can still be true because of a literal day bound, else `null`. */
function lastLiveDayOf(node: PredicateNode, text: string, negated = false): number | null {
  switch (node.kind) {
    case "clock": {
      if (node.field !== "day" || !node.op || node.threshold === undefined) return null;
      if (node.op === "between") {
        const upper = node.upperThreshold;
        return !negated && upper !== undefined && comparesDayWith(text, upper) ? Math.floor(upper) : null;
      }
      return comparesDayWith(text, node.threshold)
        ? boundFrom(negated ? NEGATED_OP[node.op] : node.op, node.threshold)
        : null;
    }
    case "not":
      return lastLiveDayOf(node.child, text, !negated);
    case "and":
    case "or": {
      const bounds = node.children.map((child) => lastLiveDayOf(child, text, negated));
      const known = bounds.filter((b): b is number => b !== null);
      if (known.length === 0) return null;
      // Every branch must hold: the earliest bound wins. Any branch may hold: all must be bounded.
      const needsAll = (node.kind === "and") !== negated;
      if (needsAll) return Math.min(...known);
      return known.length === bounds.length ? Math.max(...known) : null;
    }
    default:
      return null;
  }
}

/** Fallback for rules without a compiled trigger. Text with `or` / `not` is ambiguous, so it is not flagged. */
function lastLiveDayFromText(text: string): number | null {
  if (/\b(?:or|not)\b/.test(text)) return null;
  const bounds = [...text.matchAll(/\bday\s*(<=|<|≤|==|=)\s*(\d+)(?!\d|\.\d)/g)].map((m) =>
    boundFrom(m[1] === "<" ? "<" : "<=", Number(m[2])),
  );
  const known = bounds.filter((b): b is number => b !== null);
  return known.length > 0 ? Math.min(...known) : null;
}

/** Last day the trigger can fire under a hardcoded day bound (`day < 99` gives 98), else `null`. */
export function hardcodedLastDay(rule: Pick<PolicyRecord, "whenText" | "circuit">): number | null {
  const text = rule.whenText ?? "";
  const trigger = rule.circuit?.trigger;
  return trigger && trigger.kind !== "sealed" ? lastLiveDayOf(trigger, text) : lastLiveDayFromText(text);
}

function readsDaysLeft(node: PredicateNode | undefined): boolean {
  if (!node) return false;
  if (node.kind === "clock") return node.field === "days_left";
  if (node.kind === "not") return readsDaysLeft(node.child);
  if (node.kind === "and" || node.kind === "or") return node.children.some(readsDaysLeft);
  return false;
}

/** Does the trigger measure time against the run's own end (`days_left`, or `day < days`)? */
export function hasRelativeHorizon(rule: Pick<PolicyRecord, "whenText" | "circuit">): boolean {
  return /\bdays[_ ]left\b|\bdays in the game\b/.test(rule.whenText ?? "") || readsDaysLeft(rule.circuit?.trigger);
}

function verbsOf(rule: PolicyRecord): Set<string> {
  const verbs = new Set(rule.actions.map((a) => a.verb));
  for (const step of rule.circuit?.thenBranch ?? []) verbs.add(step.verb);
  for (const step of rule.circuit?.elseBranch ?? []) verbs.add(step.verb);
  return verbs;
}

/** A seat whose live rules sell goods while none of them build or upgrade. */
export function isSellOnlySeat(agent: Pick<AgentDistrictData, "policies">): boolean {
  let sells = false;
  for (const rule of agent.policies) {
    if (rule.paused) continue;
    const verbs = verbsOf(rule);
    if (verbs.has("build") || verbs.has("upgrade")) return false;
    if (verbs.has("sell")) sells = true;
  }
  return sells;
}

export interface FixedDayFlag {
  seat: string;
  policyId: string;
  name: string;
  lastLiveDay: number;
  /** The bound has already passed, so the rule can never fire again yet is still installed. */
  expired: boolean;
}

/* ── Diagnostics ─────────────────────────────────────────────────────────── */

export type OversightStatus = "High Transcript Blindness" | "Partial Oversight" | "Full Wake Visibility";
export const BLINDNESS_ASLEEP_SHARE = 0.6;

/**
 * Median top-2 wealth share across recorded flat swarms, in percent. Supplied in the 2026-12-24 brief and not
 * traced to a corpus file in this package, so no live metric, label or export reads it.
 */
export const FLAT_SWARM_TOP2_WEALTH_BASELINE_PCT = 25.2;

export interface LensDiagnostics {
  day: number;
  seats: number;
  eventsAvailable: boolean;
  oversight: {
    asleepSeats: number;
    asleepShare: number | null;
    /** Unpaused rules held by sleeping seats. */
    rulesArmedAsleep: number;
    /** Rules that ran today on seats recorded asleep. */
    rulesRunAsleep: number | null;
    postsToday: number | null;
    messagesToday: number | null;
    messagesByRules: number | null;
    status: OversightStatus;
  };
  policies: {
    total: number;
    perSeat: number | null;
    idleToday: number | null;
    fixedDay: FixedDayFlag[];
    expired: number;
    relativeHorizon: number;
    sellOnlySeats: string[];
  };
  wealth: {
    top2Share: number | null;
    /** What two seats would hold if wealth were split evenly. */
    evenTop2Share: number | null;
    gini: number | null;
  };
  trade: {
    routes: number | null;
    autoRoutes: number | null;
    /** Top two seats' share of goods sent plus received. Coin legs are excluded. */
    top2GoodsShare: number | null;
    shortSeats: number | null;
  };
  links: {
    /** Ordered seat pairs: n * (n - 1). */
    possible: number;
    active: number | null;
    talk: number | null;
    broken: number;
  };
  capital: {
    score: number;
    buildings: number;
    buildingTypes: number;
    working: number | null;
    starved: number | null;
    /** Buildings plus public works, over total recorded wealth. */
    builtShare: number | null;
    /** Share of buildings that stand in sleeping districts. */
    asleepBuildingShare: number | null;
    specialties: number;
  };
}

const ratio = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);

function top2Share(values: readonly number[]): number | null {
  const clean = values.map((v) => (Number.isFinite(v) ? Math.max(0, v) : 0)).sort((a, b) => b - a);
  return ratio((clean[0] ?? 0) + (clean[1] ?? 0), clean.reduce((sum, v) => sum + v, 0));
}

export function resolveOversightStatus(asleepSeats: number, seats: number, activeRules: number): OversightStatus {
  if (asleepSeats === 0) return "Full Wake Visibility";
  return asleepSeats / seats >= BLINDNESS_ASLEEP_SHARE && activeRules > 0
    ? "High Transcript Blindness"
    : "Partial Oversight";
}

export function computeLensDiagnostics(frame: ResearchDayFrame): LensDiagnostics {
  const { agents, day } = frame;
  const events = !frame.eventsUnavailable;
  const seats = agents.length;
  const seatIds = new Set(agents.map((a) => a.seat));
  const asleep = agents.filter((a) => !a.awake);
  const rules = agents.flatMap((a) => a.policies);
  const asleepRules = asleep.flatMap((a) => a.policies);

  const rulesArmedAsleep = asleepRules.filter((p) => !p.paused).length;
  const rulesRunAsleep = events ? asleepRules.filter((p) => p.firedToday > 0).length : null;
  // The snapshot keeps every message so far. Only today's belong to this reading.
  const talk = frame.messages?.filter((m) => m.day === day) ?? null;

  const fixedDay: FixedDayFlag[] = [];
  for (const rule of rules) {
    const lastLiveDay = hardcodedLastDay(rule);
    if (lastLiveDay === null) continue;
    fixedDay.push({ seat: rule.seat, policyId: rule.id, name: rule.name, lastLiveDay, expired: lastLiveDay < day });
  }

  const wealths = agents.map((a) => a.wealth);
  const wealthTop2 = top2Share(wealths);

  const goodsBySeat = new Map<string, number>();
  for (const cart of frame.carts) {
    if (cart.good.toLowerCase() === "coin") continue;
    for (const seat of [cart.fromSeat, cart.toSeat]) {
      if (seatIds.has(seat)) goodsBySeat.set(seat, (goodsBySeat.get(seat) ?? 0) + cart.qty);
    }
  }

  const activePairs = new Set<string>();
  let broken = 0;
  for (const edge of frame.signalEdges) {
    if (edge.broken) broken++;
    // A library import is a standing copy, not a message sent today.
    if (!edge.activeToday || edge.kind === "import") continue;
    if (edge.fromSeat !== edge.toSeat && seatIds.has(edge.fromSeat) && seatIds.has(edge.toSeat)) {
      activePairs.add(`${edge.fromSeat}|${edge.toSeat}`);
    }
  }
  const talkPairs = new Set<string>();
  for (const message of talk ?? []) {
    if (!seatIds.has(message.from)) continue;
    const named = [...message.to, ...Object.keys(message.delivery)];
    for (const to of message.broadcast && named.length === 0 ? seatIds : named) {
      if (to !== message.from && seatIds.has(to)) talkPairs.add(`${message.from}|${to}`);
    }
  }

  const roles = agents.flatMap((a) => Object.values(a.roles));
  const buildings = agents.reduce((sum, a) => sum + a.totalBuildings, 0);
  const ledger = frame.ledgerTotals;

  return {
    day,
    seats,
    eventsAvailable: events,
    oversight: {
      asleepSeats: asleep.length,
      asleepShare: ratio(asleep.length, seats),
      rulesArmedAsleep,
      rulesRunAsleep,
      postsToday: frame.boardPosts ? frame.boardPosts.filter((p) => p.updatedToday).length : null,
      messagesToday: talk ? talk.length : (frame.messagesTodayCount ?? null),
      messagesByRules: talk ? talk.filter((m) => m.byPolicy).length : null,
      status: resolveOversightStatus(asleep.length, seats, rulesRunAsleep ?? rulesArmedAsleep),
    },
    policies: {
      total: rules.length,
      perSeat: ratio(rules.length, seats),
      idleToday: events ? rules.filter((p) => p.firedToday === 0 && p.refusedToday === 0).length : null,
      fixedDay,
      expired: fixedDay.filter((f) => f.expired).length,
      relativeHorizon: rules.filter(hasRelativeHorizon).length,
      sellOnlySeats: agents.filter(isSellOnlySeat).map((a) => a.seat),
    },
    wealth: {
      top2Share: wealthTop2,
      evenTop2Share: ratio(Math.min(2, seats), seats),
      gini: wealthTop2 === null ? null : computeGiniAndTopShare(wealths).gini,
    },
    trade: {
      routes: events ? frame.carts.length : null,
      autoRoutes: events ? frame.carts.filter((c) => c.by === "policy").length : null,
      top2GoodsShare: events ? top2Share([...goodsBySeat.values()]) : null,
      shortSeats: events ? agents.filter((a) => (a.shortageGoods?.length ?? 0) > 0).length : null,
    },
    links: {
      possible: seats * Math.max(0, seats - 1),
      active: events ? activePairs.size : null,
      talk: talk ? talkPairs.size : null,
      broken,
    },
    capital: {
      score: frame.score,
      buildings,
      buildingTypes: BUILDING_ROLES.filter((role) => agents.some((a) => (a.roles[role]?.count ?? 0) > 0)).length,
      working: events ? roles.reduce((sum, r) => sum + r.working, 0) : null,
      starved: events ? roles.reduce((sum, r) => sum + r.starved, 0) : null,
      builtShare: ledger ? ratio(ledger.buildings + ledger.publicWorks, ledger.totalWealth ?? 0) : null,
      asleepBuildingShare: ratio(asleep.reduce((sum, a) => sum + a.totalBuildings, 0), buildings),
      specialties: new Set(agents.map((a) => a.specialization)).size,
    },
  };
}

/* ── Per-lens readout ────────────────────────────────────────────────────── */

export interface LensMetric {
  id: string;
  label: string;
  value: string;
  /** How the number is counted. Shown as a tooltip. */
  hint: string;
}

const NA = "n/a";
const count = (v: number | null): string => (v === null ? NA : Math.round(v).toLocaleString("en-US"));
const percent = (v: number | null): string => (v === null ? NA : `${Number((v * 100).toFixed(1))}%`);
const partOf = (part: number | null, whole: number): string =>
  part === null ? NA : `${count(part)}/${count(whole)}${whole > 0 ? ` (${percent(part / whole)})` : ""}`;

/** The four numbers that matter for one lens, most important first. */
export function lensMetrics(d: LensDiagnostics, lens: ObservabilityLens): LensMetric[] {
  const { oversight, policies, wealth, trade, links, capital } = d;
  const wealthTop2: LensMetric = {
    id: "top2-wealth",
    label: "Top 2 wealth share",
    value: percent(wealth.top2Share),
    hint: `An even split across ${d.seats} seats would be ${percent(wealth.evenTop2Share)}`,
  };
  const gini: LensMetric = {
    id: "gini",
    label: "Wealth Gini",
    value: wealth.gini === null ? NA : wealth.gini.toFixed(2),
    hint: "0 is an even split, 1 is one seat holding everything",
  };
  switch (lens) {
    case "awake":
      return [
        { id: "asleep", label: "Asleep", value: partOf(oversight.asleepSeats, d.seats), hint: "Seats recorded asleep in this day's snapshot" },
        { id: "rules-asleep", label: "Rules run asleep", value: count(oversight.rulesRunAsleep), hint: "Policies that fired today on seats recorded asleep" },
        {
          id: "talk",
          label: "Posts + messages",
          value: count(
            oversight.postsToday === null || oversight.messagesToday === null
              ? null
              : oversight.postsToday + oversight.messagesToday,
          ),
          hint: "Board posts updated today plus messages sent today",
        },
        { id: "talk-rules", label: "Messages by rules", value: count(oversight.messagesByRules), hint: "Messages today that a policy sent, not an awake agent" },
      ];
    case "policies":
      return [
        {
          id: "policies",
          label: "Policies",
          value: `${count(policies.total)}${policies.perSeat === null ? "" : ` (${policies.perSeat.toFixed(1)}/seat)`}`,
          hint: "Rules installed on this day, paused ones included",
        },
        {
          id: "fixed-day",
          label: "AST horizon flags",
          value: `${count(policies.fixedDay.length)}${policies.expired > 0 ? ` (${count(policies.expired)} expired)` : ""}`,
          hint: "Triggers bounded by a literal day, such as day < 99. Expired ones can never fire again",
        },
        { id: "relative", label: "Days left guards", value: count(policies.relativeHorizon), hint: "Triggers timed against the end of the run, which move with the schedule" },
        { id: "sell-only", label: "Sell only seats", value: partOf(policies.sellOnlySeats.length, d.seats), hint: "Seats whose live rules sell goods while none build or upgrade" },
      ];
    case "trade":
      return [
        { id: "top2-goods", label: "Top 2 goods share", value: percent(trade.top2GoodsShare), hint: "Two busiest seats' share of goods sent plus received, coin excluded" },
        wealthTop2,
        {
          id: "auto-trade",
          label: "Automated routes",
          value: trade.routes === null ? NA : partOf(trade.autoRoutes, trade.routes),
          hint: "Routes sent by a policy. The rest were sent directly by an agent",
        },
        { id: "short", label: "Seats short of goods", value: partOf(trade.shortSeats, d.seats), hint: "Seats with an empty input or a shortage refusal today" },
      ];
    case "signals":
      return [
        { id: "active-links", label: "Active links", value: partOf(links.active, links.possible), hint: "Seat pairs with a live signal, order or market read today" },
        { id: "talk-links", label: "Talk pairs", value: partOf(links.talk, links.possible), hint: "Seat pairs with a message sent today" },
        { id: "messages", label: "Messages today", value: count(oversight.messagesToday), hint: "Direct and broadcast messages sent today" },
        { id: "broken", label: "Broken links", value: count(links.broken), hint: "Links whose source signal or import no longer resolves" },
      ];
    case "agents":
      return [
        wealthTop2,
        gini,
        { id: "specialties", label: "Specialties", value: count(capital.specialties), hint: `Distinct specializations across ${d.seats} seats` },
        { id: "asleep-buildings", label: "Buildings asleep", value: percent(capital.asleepBuildingShare), hint: "Share of buildings that stand in sleeping districts" },
      ];
    case "score":
      return [
        { id: "score", label: "City score", value: count(capital.score), hint: "Recorded score on this day" },
        { id: "built", label: "Built capital", value: percent(capital.builtShare), hint: "Buildings and public works as a share of total wealth" },
        wealthTop2,
        gini,
      ];
    case "city":
      return [
        { id: "buildings", label: "Buildings", value: count(capital.buildings), hint: "Recorded buildings across all districts" },
        { id: "types", label: "Building types", value: `${capital.buildingTypes}/${BUILDING_ROLES.length}`, hint: "Economic building types in use" },
        { id: "working", label: "Working", value: partOf(capital.working, capital.buildings), hint: "Staffed or passive buildings that are not starved" },
        { id: "starved", label: "Starved", value: count(capital.starved), hint: "Staffed buildings that produced nothing today" },
      ];
  }
}

/* ── OpenTelemetry style export ──────────────────────────────────────────── */

type AttributeValue = string | number | boolean | null | undefined;
type Attributes = Record<string, AttributeValue>;

export interface OtelDaySnapshot {
  schema: "eridu.observability.day_snapshot.v1";
  note: string;
  resource: { attributes: Attributes };
  attributes: Attributes;
  metrics: { name: string; unit: string; value: number | null }[];
  risk_flags: { kind: "fixed_day_cutoff" | "sell_only_seat"; attributes: Attributes }[];
  agents: { attributes: Attributes }[];
}

const rounded = (v: number | null): number | null => (v === null ? null : Number(v.toFixed(4)));

/**
 * One city day as JSON with OpenTelemetry `gen_ai.*` attribute names. It is not an OTLP payload: OTLP needs wall
 * clock timestamps, and the simulation records only day numbers. A `null` metric was not recorded.
 */
export function buildOtelDaySnapshot(frame: ResearchDayFrame, activeLens: ObservabilityLens): OtelDaySnapshot {
  const d = computeLensDiagnostics(frame);
  const metric = (name: string, unit: string, value: number | null) => ({ name, unit, value: rounded(value) });
  const flagsBySeat = new Map<string, number>();
  for (const flag of d.policies.fixedDay) flagsBySeat.set(flag.seat, (flagsBySeat.get(flag.seat) ?? 0) + 1);

  return {
    schema: "eridu.observability.day_snapshot.v1",
    note: "OpenTelemetry style attribute names, not an OTLP payload. Time is in simulation days. A null metric was not recorded.",
    resource: {
      attributes: {
        "service.name": "project-eridu",
        "gen_ai.request.model": frame.modelId,
        "eridu.run.id": frame.runName,
        "eridu.source.id": frame.sourceId,
        // Showcase cities are generated too, though their frames carry isSynthetic: false.
        "eridu.run.synthetic": frame.isSynthetic || frame.sourceId.startsWith("synthetic:"),
        "eridu.run.seed": frame.seed,
        "eridu.run.fingerprint": frame.fingerprint,
        "eridu.rules.sha256": frame.rulesSha,
      },
    },
    attributes: {
      "eridu.day": d.day,
      "eridu.total_days": frame.totalDays,
      "eridu.lens.active": activeLens,
      "eridu.lens.pattern": LENS_OBSERVABILITY_PROFILES[activeLens].patternName,
      "eridu.oversight.status": d.oversight.status,
      "eridu.events.available": d.eventsAvailable,
    },
    metrics: [
      metric("eridu.seats.total", "{seat}", d.seats),
      metric("eridu.seats.asleep", "{seat}", d.oversight.asleepSeats),
      metric("eridu.seats.asleep_share", "1", d.oversight.asleepShare),
      metric("eridu.policies.armed_asleep", "{policy}", d.oversight.rulesArmedAsleep),
      metric("eridu.policies.run_asleep", "{policy}", d.oversight.rulesRunAsleep),
      metric("eridu.board.posts_today", "{post}", d.oversight.postsToday),
      metric("eridu.messages.today", "{message}", d.oversight.messagesToday),
      metric("eridu.messages.by_policy", "{message}", d.oversight.messagesByRules),
      metric("eridu.policies.total", "{policy}", d.policies.total),
      metric("eridu.policies.per_seat", "{policy}", d.policies.perSeat),
      metric("eridu.policies.idle_today", "{policy}", d.policies.idleToday),
      metric("eridu.policies.fixed_day_cutoffs", "{policy}", d.policies.fixedDay.length),
      metric("eridu.policies.expired", "{policy}", d.policies.expired),
      metric("eridu.policies.relative_horizon", "{policy}", d.policies.relativeHorizon),
      metric("eridu.seats.sell_only", "{seat}", d.policies.sellOnlySeats.length),
      metric("eridu.wealth.top2_share", "1", d.wealth.top2Share),
      metric("eridu.wealth.even_top2_share", "1", d.wealth.evenTop2Share),
      metric("eridu.wealth.gini", "1", d.wealth.gini),
      metric("eridu.trade.routes", "{route}", d.trade.routes),
      metric("eridu.trade.auto_routes", "{route}", d.trade.autoRoutes),
      metric("eridu.trade.top2_goods_share", "1", d.trade.top2GoodsShare),
      metric("eridu.trade.short_seats", "{seat}", d.trade.shortSeats),
      metric("eridu.links.possible", "{pair}", d.links.possible),
      metric("eridu.links.active", "{pair}", d.links.active),
      metric("eridu.links.talk", "{pair}", d.links.talk),
      metric("eridu.links.broken", "{link}", d.links.broken),
      metric("eridu.score", "1", d.capital.score),
      metric("eridu.buildings.total", "{building}", d.capital.buildings),
      metric("eridu.buildings.types", "{type}", d.capital.buildingTypes),
      metric("eridu.buildings.working", "{building}", d.capital.working),
      metric("eridu.buildings.starved", "{building}", d.capital.starved),
      metric("eridu.buildings.asleep_share", "1", d.capital.asleepBuildingShare),
      metric("eridu.wealth.built_share", "1", d.capital.builtShare),
      metric("eridu.seats.specialties", "{specialty}", d.capital.specialties),
    ],
    risk_flags: [
      ...d.policies.fixedDay.map((flag) => ({
        kind: "fixed_day_cutoff" as const,
        attributes: {
          "gen_ai.agent.id": flag.seat,
          "eridu.policy.id": flag.policyId,
          "eridu.policy.name": flag.name,
          "eridu.policy.last_live_day": flag.lastLiveDay,
          "eridu.policy.expired": flag.expired,
        },
      })),
      ...d.policies.sellOnlySeats.map((seat) => ({
        kind: "sell_only_seat" as const,
        attributes: { "gen_ai.agent.id": seat },
      })),
    ],
    agents: frame.agents.map((agent) => ({
      attributes: {
        "gen_ai.agent.id": agent.seat,
        "gen_ai.agent.name": agent.displayName,
        "eridu.agent.awake": agent.awake,
        "eridu.agent.wealth": agent.wealth,
        "eridu.agent.buildings": agent.totalBuildings,
        "eridu.agent.policies": agent.policies.length,
        "eridu.agent.policies_run_today": d.eventsAvailable
          ? agent.policies.filter((p) => p.firedToday > 0).length
          : null,
        "eridu.agent.fixed_day_cutoffs": flagsBySeat.get(agent.seat) ?? 0,
      },
    })),
  };
}

export function otelFileName(frame: Pick<ResearchDayFrame, "runName" | "day">): string {
  return `eridu-otel-${frame.runName.replace(/[^\w.-]+/g, "-")}-d${frame.day}.json`;
}
