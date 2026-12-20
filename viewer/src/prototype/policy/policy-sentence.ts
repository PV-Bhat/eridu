/**
 * OpenERiDU — Plain-English Policy Sentence Builder (§4.1, §4.2)
 *
 * Pure module turning structured `PolicyRecord` (+ optional `PolicyCircuit` &
 * `PolicyExecutionEvidence`) into one plain sentence:
 *   When <plain condition> → <plain action and target> · <today's outcome>
 *
 * Rules:
 * - Prefer `circuit.trigger` and `circuit.thenBranch` when present; fall back cleanly to `whenText` / `doText`.
 * - Comparators become plain words (`<` "is below", `>` "is above", `>=` "is at least", `<=` "is at most", `==` "equals").
 * - One explicit template for every verb in the 25-verb `REAL_ACTION_VERB_NAMES` vocabulary.
 * - Humanizes domain ops (`monument`, `count_ge`, `listing_avail`, `pending`, `can_afford`, `castle_level`)
 *   and preserves specific goods, roles, and stock thresholds from `for`/`let`/`while` policies.
 * - NEVER emits raw JSON array syntax (`["..."]`) or contradictory duplicate census phrases.
 * - Zero ellipsis inside sentences; expose `moreConditions` for clauses beyond the first two.
 * - Outcome and evidence come strictly from `firedToday`, `refusedToday`, `outcomeToday`, and
 *   `PolicyExecutionEvidence` — never infer execution from end-of-day stock or predicate truth.
 */

import { agentSeatNumber, getAgentColorIdentity } from "../agent-palette";
import { isDistinctPeerSeat } from "./policy-evidence";
import {
  COMMODITY_GLYPH_MAP,
  REAL_ACTION_VERB_NAMES,
  VERB_GLYPH_MAP,
  type PolicyGlyphId,
  type RealActionVerb,
} from "./policy-glyphs";
import {
  BUILDING_ROLES,
  type ConfirmedEffect,
  type PolicyCompareOp,
  type PolicyOpNode,
  type PolicyRecord,
  type PolicyRefusalReasonCode,
  type PredicateNode,
} from "../types";

export interface PolicyClauseItem {
  text: string;
  glyphId: PolicyGlyphId;
}

export interface PolicyActionStepItem {
  text: string;
  verbGlyphId?: PolicyGlyphId;
  goodGlyphId?: PolicyGlyphId;
  targetSeat?: string;
}

export interface PolicySentence {
  when: string;
  moreConditions: number;
  whenClauses: PolicyClauseItem[];
  action: string;
  actionSteps: PolicyActionStepItem[];
  elseSteps: PolicyActionStepItem[];
  target:
    | { kind: "seat"; seat: string }
    | { kind: "citadel" | "market" | "harbor" | "self" | "none" };
  goods: string[];
  outcome: {
    kind: "fired" | "partial" | "refused" | "idle" | "paused" | "unknown";
    count: number;
    reason?: string;
  };
  evidence: { text: string; ok: boolean }[];
}

export type SeatNameResolver = (seat: string) => string;

const REAL_VERB_SET = new Set<string>(REAL_ACTION_VERB_NAMES);

/** Sealed AST ops emitted by `compileStepsRecursive` for control-flow/expressions rather than actions. */
const NON_ACTION_AST_OPS = new Set<string>([
  "range",
  "var",
  "let",
  "set",
  "if",
  "for",
  "while",
  "seq",
  "do",
  "when",
  "break",
  "continue",
  "nothing",
  "and",
  "or",
  "not",
  "<",
  "<=",
  ">",
  ">=",
  "==",
  "!=",
  "+",
  "-",
  "*",
  "/",
  "//",
  "%",
  "min",
  "max",
  "floor",
  "ceil",
  "clamp",
  "stock",
  "day",
  "coin",
  "debt",
  "wealth",
  "workers",
  "free_workers",
  "compute",
  "actions_left",
  "castle_level",
  "monument",
  "monument_count",
  "count",
  "count_ge",
  "pending",
  "houses_need",
  "house_need",
  "me",
  "sig",
  "prev",
  "rose",
  "exists",
  "default",
  "first_order",
  "best_listing",
  "listing_avail",
  "listings",
  "listing",
  "order_need",
  "trader_open",
  "can_afford",
]);

function defaultSeatName(seat: string): string {
  const num = agentSeatNumber(seat, 0);
  return getAgentColorIdentity(seat, Math.max(0, num - 1)).nickname;
}

function pluralizeWord(word: string): string {
  const w = word.trim();
  if (!w) return w;
  if (w.endsWith("y") && !/[aeiou]y$/i.test(w)) return `${w.slice(0, -1)}ies`;
  if (w.endsWith("s")) return w;
  return `${w}s`;
}

function joinNaturalList(items: readonly string[], conj: "and" | "or" = "and"): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0]!;
  if (items.length === 2) return `${items[0]} ${conj} ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, ${conj} ${items[items.length - 1]}`;
}

function isCommodityWord(word: string): boolean {
  return Boolean(COMMODITY_GLYPH_MAP[word.toLowerCase()]);
}

function humanizeMonumentName(name: string): string {
  const clean = name.trim().replace(/_/g, " ");
  if (!clean) return "the monument is built";
  if (clean.toLowerCase() === "market") return "the market monument is open";
  return `the ${clean} monument is built`;
}

function humanizePendingSubject(target: string): string {
  const clean = target.trim().replace(/_/g, " ");
  if (!clean) return "pending builds";
  if (isCommodityWord(clean)) return `pending ${clean} deliveries`;
  return `pending ${clean} builds`;
}

export function formatCompareOp(op?: PolicyCompareOp): string {
  switch (op) {
    case "<":
      return "is below";
    case ">":
      return "is above";
    case ">=":
      return "is at least";
    case "<=":
      return "is at most";
    case "==":
      return "equals";
    case "!=":
      return "does not equal";
    case "between":
      return "is between";
    default:
      return "matches";
  }
}

function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  return Math.abs(n) >= 1000 ? n.toLocaleString("en-US") : String(n);
}

function formatComparisonPhrase(
  subject: string,
  op?: PolicyCompareOp,
  threshold?: number,
  upperThreshold?: number,
): string {
  if (op === "between" && threshold !== undefined && upperThreshold !== undefined) {
    return `${subject} is between ${fmtNum(threshold)} and ${fmtNum(upperThreshold)}`;
  }
  if (op && threshold !== undefined) {
    return `${subject} ${formatCompareOp(op)} ${fmtNum(threshold)}`;
  }
  return subject;
}

function humanizeMetricName(metric: string, good?: string, role?: string): string {
  switch (metric) {
    case "coin":
      return "coin";
    case "debt":
      return "debt";
    case "wealth":
      return "wealth";
    case "workers":
      return "workers";
    case "free_workers":
      return "free workers";
    case "compute":
      return "compute";
    case "actions_left":
      return "actions left";
    case "castle_level":
      return "Citadel level";
    case "castle_need":
      return good ? `Citadel need for ${good}` : "Citadel need";
    case "monument_need":
      return good ? `monument need for ${good}` : "monument need";
    case "buildings":
      return role ? `${role} count` : "buildings";
    case "building_level":
      return role ? `${role} level` : "building level";
    case "unread_requests":
      return "unread requests";
    case "requests":
      return "open requests";
    case "messages":
      return "messages";
    case "score":
      return "score";
    default:
      return metric.replace(/_/g, " ");
  }
}

/** Recursively turn any raw S-expression AST array into readable plain English (never JSON brackets or raw op names). */
export function humanizeSExpr(
  expr: unknown,
  seatName: SeatNameResolver = defaultSeatName,
  depth = 0,
): string {
  if (depth > 8) return "";
  if (expr == null) return "";
  if (typeof expr === "number") return fmtNum(expr);
  if (typeof expr === "boolean") return expr ? "true" : "false";
  if (typeof expr === "string") {
    const trimmed = expr.trim();
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return humanizeSExpr(parsed, seatName, depth + 1);
      } catch {
        /* keep plain string below */
      }
    }
    return trimmed.replace(/_/g, " ");
  }
  if (!Array.isArray(expr) || expr.length === 0) return "";

  const [rawHead, ...args] = expr;
  if (typeof rawHead !== "string") {
    return expr.map((item) => humanizeSExpr(item, seatName, depth + 1)).filter(Boolean).join(", ");
  }
  const op = rawHead.toLowerCase();

  // Comparators with smart domain phrasing (`listing_avail(X) > 0`, `pending(X) == 0`, `count_ge(role, lvl) == 0`, `monument_count(X) == 0`)
  if (op === "<" || op === "<=" || op === ">" || op === ">=" || op === "==" || op === "!=") {
    const lhsExpr = args[0];
    const rhsExpr = args[1];
    if (Array.isArray(lhsExpr) && typeof lhsExpr[0] === "string") {
      const lOp = lhsExpr[0].toLowerCase();
      if (lOp === "listing_avail" && op === ">" && rhsExpr === 0) {
        const g = humanizeSExpr(lhsExpr[1], seatName, depth + 1) || "goods";
        return `${g} is listed on the market`;
      }
      if (lOp === "pending" && op === "==" && rhsExpr === 0) {
        const t = humanizeSExpr(lhsExpr[1], seatName, depth + 1);
        return t ? `no ${humanizePendingSubject(t)}` : "no pending builds";
      }
      if (lOp === "monument_count" && op === "==" && rhsExpr === 0) {
        const m = humanizeSExpr(lhsExpr[1], seatName, depth + 1);
        return m && m !== "target" ? `the ${m} monument is not built yet` : "the monument is not built yet";
      }
      if (lOp === "count_ge" && rhsExpr === 0 && (op === "==" || op === ">")) {
        const role = humanizeSExpr(lhsExpr[1], seatName, depth + 1) || "building";
        const lvl = lhsExpr[2] != null ? humanizeSExpr(lhsExpr[2], seatName, depth + 1) : "1";
        return op === "=="
          ? `no level-${lvl}+ ${pluralizeWord(role)}`
          : `has level-${lvl}+ ${pluralizeWord(role)}`;
      }
      if (lOp === "count" && lhsExpr[2] != null && rhsExpr === 0 && (op === "==" || op === ">")) {
        const role = humanizeSExpr(lhsExpr[1], seatName, depth + 1) || "building";
        const lvl = humanizeSExpr(lhsExpr[2], seatName, depth + 1);
        return op === "=="
          ? `no level-${lvl} ${pluralizeWord(role)}`
          : `has a level-${lvl} ${role}`;
      }
      if (lOp === "%" || lOp === "mod") {
        const aText = humanizeSExpr(lhsExpr[1], seatName, depth + 1);
        const divisor = typeof lhsExpr[2] === "number" ? lhsExpr[2] : Number(lhsExpr[2]);
        const rem = typeof rhsExpr === "number" ? rhsExpr : Number(rhsExpr);
        if (aText.toLowerCase() === "day" && Number.isFinite(divisor) && divisor > 0 && Number.isFinite(rem)) {
          if (op === "==" && rem === 0) return divisor === 1 ? "every day" : `every ${fmtNum(divisor)} days`;
          if (op === "==" && divisor === 2 && rem === 1) return "on odd days";
          if (op === "!=" && rem === 0) return divisor === 2 ? "on odd days" : `except every ${fmtNum(divisor)} days`;
          if (op === "==") return `every ${fmtNum(divisor)} days (remainder ${fmtNum(rem)})`;
        }
      }
    }
    const lhs = humanizeSExpr(lhsExpr, seatName, depth + 1);
    const rhs = humanizeSExpr(rhsExpr, seatName, depth + 1);
    if (lhs && rhs) return `${lhs} ${formatCompareOp(op as PolicyCompareOp)} ${rhs}`;
    return lhs || rhs;
  }

  // Boolean combinators
  if (op === "and" || op === "or") {
    const parts = args.map((a) => humanizeSExpr(a, seatName, depth + 1)).filter(Boolean);
    return parts.join(op === "and" ? " and " : " or ");
  }
  if (op === "not") {
    const inner = humanizeSExpr(args[0], seatName, depth + 1);
    return inner ? `not ${inner}` : "";
  }

  // Arithmetic
  if (op === "*" && args.length >= 2) {
    const a = humanizeSExpr(args[0], seatName, depth + 1);
    const b = humanizeSExpr(args[1], seatName, depth + 1);
    if (args[0] === 2 && b.startsWith("what its houses need")) return `twice ${b}`;
    if (typeof args[0] === "number" && b.startsWith("what its houses need")) return `${fmtNum(args[0])} times ${b}`;
    return `${a} times ${b}`;
  }
  if (op === "+" || op === "-" || op === "/" || op === "//") {
    const a = humanizeSExpr(args[0], seatName, depth + 1);
    const b = humanizeSExpr(args[1], seatName, depth + 1);
    const word = op === "+" ? "plus" : op === "-" ? "minus" : "divided by";
    return a && b ? `${a} ${word} ${b}` : a || b;
  }
  if (op === "%" || op === "mod") {
    const a = humanizeSExpr(args[0], seatName, depth + 1);
    const b = humanizeSExpr(args[1], seatName, depth + 1);
    return a && b ? `remainder of ${a} ÷ ${b}` : a || b;
  }
  if (op === "min" || op === "max") {
    const parts = args.map((a) => humanizeSExpr(a, seatName, depth + 1)).filter(Boolean);
    return `${op} of ${parts.join(" and ")}`;
  }

  // Domain selectors — zero leaked code identifiers
  if (op === "monument") {
    const name = humanizeSExpr(args[0], seatName, depth + 1);
    return humanizeMonumentName(name);
  }
  if (op === "monument_count") {
    const name = humanizeSExpr(args[0], seatName, depth + 1);
    return name && name !== "target" ? `${name} monument count` : "monument count";
  }
  if (op === "castle_level") return "Citadel level";
  if (op === "count_ge") {
    const role = humanizeSExpr(args[0], seatName, depth + 1) || "building";
    const lvl = args[1] != null ? humanizeSExpr(args[1], seatName, depth + 1) : "1";
    return `level-${lvl}+ ${pluralizeWord(role)}`;
  }
  if (op === "pending") {
    const target = humanizeSExpr(args[0], seatName, depth + 1);
    return humanizePendingSubject(target);
  }
  if (op === "listing_avail") {
    const g = humanizeSExpr(args[0], seatName, depth + 1) || "goods";
    return `${g} available on the market`;
  }
  if (op === "listings" || op === "listing") {
    const g = humanizeSExpr(args[args.length - 1], seatName, depth + 1) || "goods";
    return `${g} market listings`;
  }
  if (op === "stock") {
    const good = typeof args[0] === "string" ? args[0].replace(/_/g, " ") : humanizeSExpr(args[0], seatName, depth + 1);
    return good || "stock";
  }
  if (op === "houses_need" || op === "house_need") {
    const good = typeof args[0] === "string" ? args[0].replace(/_/g, " ") : "";
    return good ? `what its houses need of ${good}` : "what its houses need";
  }
  if (op === "day") return "day";
  if (op === "days_left") return "days left";
  if (op === "coin") return "coin";
  if (op === "debt") return "debt";
  if (op === "wealth") return "wealth";
  if (op === "workers") return "workers";
  if (op === "free_workers") return "free workers";
  if (op === "actions_left") return "actions left";
  if (op === "compute") return "compute";
  if (op === "me") return "self";
  if (op === "count") {
    const role = typeof args[0] === "string" ? args[0].replace(/_/g, " ") : "buildings";
    if (args[1] != null) {
      const lvl = humanizeSExpr(args[1], seatName, depth + 1);
      return `level-${lvl} ${role} count`;
    }
    return `${role} count`;
  }
  if (op === "var") {
    return typeof args[0] === "string" ? args[0].replace(/_/g, " ") : "";
  }
  if (op === "range") {
    const n = args.length === 1 ? humanizeSExpr(args[0], seatName, depth + 1) : `${humanizeSExpr(args[0], seatName, depth + 1)} to ${humanizeSExpr(args[1], seatName, depth + 1)}`;
    return n ? `repeat ${n} times` : "repeat";
  }
  if (op === "sig" || op === "prev" || op === "rose" || op === "exists") {
    if (args.length >= 2 && typeof args[0] === "string" && typeof args[1] === "string") {
      return `${seatName(args[0])}'s signal ${args[1].replace(/_/g, " ")}`;
    }
    if (typeof args[0] === "string") return `signal ${args[0].replace(/_/g, " ")}`;
    return humanizeSExpr(args[0], seatName, depth + 1);
  }
  if (op === "first_order" || op === "order_need") {
    const g = typeof args[0] === "string" ? args[0].replace(/_/g, " ") : "";
    return g ? `Citadel ${g} order` : "Citadel order";
  }
  if (op === "best_listing") {
    const g = typeof args[0] === "string" ? args[0].replace(/_/g, " ") : "";
    return g ? `best ${g} listing on the market` : "best market listing";
  }
  if (op === "trader_open") {
    const g = typeof args[0] === "string" ? args[0].replace(/_/g, " ") : "";
    return g ? `Harbor ${g} trader is open` : "Harbor trader is open";
  }
  if (op === "can_afford") {
    const target = typeof args[0] === "string" ? args[0].replace(/_/g, " ") : humanizeSExpr(args[0], seatName, depth + 1);
    const lvl = args[1] != null ? humanizeSExpr(args[1], seatName, depth + 1) : "";
    if (target && lvl) return `can afford a level-${lvl} ${target}`;
    return target ? `can afford a ${target}` : "can afford build";
  }
  if (op === "default") {
    return humanizeSExpr(args[0], seatName, depth + 1);
  }
  if (op === "if") {
    const cond = humanizeSExpr(args[0], seatName, depth + 1);
    const body = humanizeSExpr(args[1], seatName, depth + 1);
    return body ? (cond ? `${body} when ${cond}` : body) : cond;
  }
  if (op === "for" || op === "while") {
    const body = args.slice(op === "for" ? 2 : 1).map((b) => humanizeSExpr(b, seatName, depth + 1)).filter(Boolean).join(", ");
    return body || "run loop step";
  }
  if (op === "seq" || op === "do") {
    return args.map((a) => humanizeSExpr(a, seatName, depth + 1)).filter(Boolean).join(", then ");
  }

  // Generic human-readable fallback with zero JSON brackets
  const niceOp = op.replace(/_/g, " ");
  const niceArgs = args.map((a) => humanizeSExpr(a, seatName, depth + 1)).filter(Boolean);
  return niceArgs.length > 0 ? `${niceOp} ${niceArgs.join(" ")}` : niceOp;
}

function cleanPlainPhrase(raw: string, seatName: SeatNameResolver = defaultSeatName): string {
  let s = raw.trim().replace(/\s+/g, " ");
  if (!s) return "";
  // If raw string itself is a JSON S-expression array, humanize it cleanly
  if (s.startsWith("[") && s.endsWith("]")) {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) {
        s = humanizeSExpr(parsed, seatName);
      }
    } catch {
      /* continue with text cleanup */
    }
  }
  // Replace any inline JSON array fragments cleanly
  s = s.replace(/\["[^\]\n]*"(?:,[^\]\n]*)*\]/g, (match) => {
    try {
      const parsed = JSON.parse(match);
      if (Array.isArray(parsed)) return humanizeSExpr(parsed, seatName);
    } catch {
      /* ignore */
    }
    return match.replace(/[[\]"]/g, " ").replace(/,/g, " ");
  });
  // Strip any ellipsis characters that could creep in from legacy summaries
  s = s.replace(/\u2026|\.{3}/g, "");
  // Humanize functional code-like forms in whenText/doText (supports =, ==, ≥, ≤, ≠)
  s = s.replace(/\bmonument\(\s*([a-z_ -]+?)\s*\)/gi, (_m, name: string) => humanizeMonumentName(name));
  s = s.replace(/\bmonument_count\(\s*([a-z_ -]+?)\s*\)\s*(?:==|=)\s*0\b/gi, (_m, name: string) =>
    name.trim().toLowerCase() === "target" ? "the monument is not built yet" : `the ${name.trim()} monument is not built yet`,
  );
  s = s.replace(/\bcount_ge\(\s*([a-z_ -]+?)\s*,\s*(\d+)\s*\)\s*(?:==|=)\s*0\b/gi, (_m, role: string, lvl: string) =>
    `no level-${lvl}+ ${pluralizeWord(role.replace(/_/g, " "))}`,
  );
  s = s.replace(/\bcount_ge\(\s*([a-z_ -]+?)\s*,\s*(\d+)\s*\)\s*>\s*0\b/gi, (_m, role: string, lvl: string) =>
    `has level-${lvl}+ ${pluralizeWord(role.replace(/_/g, " "))}`,
  );
  s = s.replace(/\bcount_ge\(\s*([a-z_ -]+?)\s*,\s*(\d+)\s*\)/gi, (_m, role: string, lvl: string) =>
    `level-${lvl}+ ${pluralizeWord(role.replace(/_/g, " "))}`,
  );
  s = s.replace(/\bcount\(\s*([a-z_ -]+?)\s*,\s*(\d+)\s*\)\s*>\s*0\b/gi, (_m, role: string, lvl: string) =>
    `has a level-${lvl} ${role.trim().replace(/_/g, " ")}`,
  );
  s = s.replace(/\bcount\(\s*([a-z_ -]+?)\s*,\s*(\d+)\s*\)\s*(?:==|=)\s*0\b/gi, (_m, role: string, lvl: string) =>
    `no level-${lvl} ${pluralizeWord(role.trim().replace(/_/g, " "))}`,
  );
  s = s.replace(/\bcount\(\s*([a-z_ -]+?)\s*,\s*(\d+)\s*\)/gi, (_m, role: string, lvl: string) =>
    `level-${lvl} ${role.trim().replace(/_/g, " ")} count`,
  );
  s = s.replace(/\bcount\(\s*([a-z_ -]+?)\s*\)\s*>\s*0\b/gi, (_m, role: string) =>
    `has a ${role.trim().replace(/_/g, " ")}`,
  );
  s = s.replace(/\bcount\(\s*([a-z_ -]+?)\s*\)\s*(?:==|=)\s*0\b/gi, (_m, role: string) =>
    `no ${pluralizeWord(role.trim().replace(/_/g, " "))}`,
  );
  s = s.replace(/\bcount\(\s*([a-z_ -]+?)\s*\)/gi, (_m, role: string) =>
    `${role.trim().replace(/_/g, " ")} count`,
  );
  s = s.replace(/\blisting_avail\(\s*([a-z_]+)\s*\)\s*>\s*0\b/gi, "$1 is listed on the market");
  s = s.replace(/\blisting_avail\(\s*([a-z_]+)\s*\)/gi, "$1 available on the market");
  s = s.replace(/\bpending\(\s*([a-z_ -]+?)\s*\)\s*(?:==|=)\s*0\b/gi, (_m, t: string) => `no ${humanizePendingSubject(t)}`);
  s = s.replace(/\bpending\(\s*([a-z_ -]+?)\s*\)\s*>\s*0\b/gi, (_m, t: string) =>
    isCommodityWord(t.trim()) ? `pending ${t.trim()} deliveries` : `a ${t.trim().replace(/_/g, " ")} is under construction`,
  );
  s = s.replace(/\bpending\(\s*([a-z_ -]+?)\s*\)/gi, (_m, t: string) => humanizePendingSubject(t));
  s = s.replace(/\bpending\s+([a-z_]+(?:\s+[a-z_]+)?)\s*(?:==|=)\s*0\b/gi, (_m, t: string) => `no ${humanizePendingSubject(t)}`);
  s = s.replace(/\bcan_afford\(\s*([a-z_ -]+?)\s*,\s*(\d+)\s*\)/gi, (_m, r: string, l: string) => `can afford a level-${l} ${r.replace(/_/g, " ")}`);
  s = s.replace(/(?:\bday\s*%\s*(\d+)|\bmod\(\s*day\s*,\s*(\d+)\s*\)|%\s*day\s+(\d+))\s*(?:==|=)\s*0\b/gi, (_m, d1: string, d2: string, d3: string) => {
    const d = Number(d1 || d2 || d3);
    return d === 1 ? "every day" : `every ${fmtNum(d)} days`;
  });
  s = s.replace(/(?:\bday\s*%\s*2|\bmod\(\s*day\s*,\s*2\s*\)|%\s*day\s+2)\s*(?:==|=)\s*1\b/gi, "on odd days");
  s = s.replace(/(?:\bday\s*%\s*(\d+)|\bmod\(\s*day\s*,\s*(\d+)\s*\)|%\s*day\s+(\d+))\s*(?:!=|≠)\s*0\b/gi, (_m, d1: string, d2: string, d3: string) => {
    const d = Number(d1 || d2 || d3);
    return d === 2 ? "on odd days" : `except every ${fmtNum(d)} days`;
  });
  s = s.replace(/\bcan_afford\(\s*([a-z_ -]+?)\s*\)/gi, (_m, r: string) => `can afford a ${r.replace(/_/g, " ")}`);
  s = s.replace(/\bcastle_level\b/gi, "Citadel level");
  s = s.replace(/\bfree_workers\b/gi, "free workers");
  s = s.replace(/\bactions_left\b/gi, "actions left");
  // "2 × its houses' need of bread" / "2 * houses_need(bread)" -> "twice what its houses need"
  s = s.replace(
    /\b2\s*(?:×|\*|x)\s*(?:its\s+)?houses['’]?\s+need\s+of\s+([a-z_]+)/gi,
    "twice what its houses need of $1",
  );
  s = s.replace(
    /\b(\d+(?:\.\d+)?)\s*(?:×|\*|x)\s*(?:its\s+)?houses['’]?\s+need\s+of\s+([a-z_]+)/gi,
    "$1 times what its houses need of $2",
  );
  s = s.replace(
    /\b(\d+(?:\.\d+)?)\s*(?:×|\*|x)\s*houses_need\(([^)]+)\)/gi,
    (_m, n, g) => (n === "2" ? `twice what its houses need of ${g}` : `${n} times what its houses need of ${g}`),
  );
  // Comparator symbol normalization (ASCII + Unicode ≥ ≤ ≠ + single =)
  s = s.replace(/\s*(?:>=|≥)\s*/g, " is at least ");
  s = s.replace(/\s*(?:<=|≤)\s*/g, " is at most ");
  s = s.replace(/\s*(?:!=|≠)\s*/g, " does not equal ");
  s = s.replace(/\s*==\s*/g, " equals ");
  s = s.replace(/\s+=\s+/g, " equals ");
  s = s.replace(/\s*>\s*/g, " is above ");
  s = s.replace(/\s*<\s*/g, " is below ");
  // "its X" -> "X" (except inside "what its houses need")
  s = s.replace(/\bits\s+(?!houses\b)/gi, "");
  // Normalize castle -> Citadel
  s = s.replace(/\bcastle\b/gi, "Citadel");
  return s.replace(/\s+/g, " ").trim();
}

function addGood(goods: Set<string>, good?: string): void {
  if (!good) return;
  const g = good.toLowerCase();
  if (g === "wood") goods.add("timber");
  else if (g === "brick") goods.add("bricks");
  else if (COMMODITY_GLYPH_MAP[g]) goods.add(g);
}

function extractGoodsList(text: string, goods?: Set<string>): string[] {
  const found: string[] = [];
  const lower = text.toLowerCase();
  const canonicalOrder = [
    "grain",
    "bread",
    "bricks",
    "clay",
    "timber",
    "furniture",
    "flax",
    "cloth",
    "wine",
    "coin",
  ];
  for (const key of canonicalOrder) {
    const re = new RegExp(`\\b${key}\\b`, "i");
    if (re.test(lower)) {
      found.push(key);
      goods?.add(key);
    }
  }
  return found;
}

function extractRolesList(text: string): string[] {
  const found: string[] = [];
  const lower = text.toLowerCase().replace(/_/g, " ");
  for (const role of BUILDING_ROLES) {
    const re = new RegExp(`\\b${role.replace(/\s+/g, "\\s+")}\\b`, "i");
    if (re.test(lower)) found.push(role);
  }
  return found;
}

function describePredicateClause(
  node: PredicateNode,
  ownerSeat: string,
  seatName: SeatNameResolver,
  goods: Set<string>,
  rawFallback?: string,
): PolicyClauseItem {
  switch (node.kind) {
    case "always":
      return { text: "every day", glyphId: "loc-clock" };
    case "never":
      return { text: "never", glyphId: "gate-paused" };
    case "not": {
      const inner = describePredicateClause(node.child, ownerSeat, seatName, goods, rawFallback);
      return { text: `not (${inner.text})`, glyphId: "logic-not" };
    }
    case "or": {
      const parts = node.children.map((c) => describePredicateClause(c, ownerSeat, seatName, goods, rawFallback));
      return { text: parts.map((p) => p.text).join(" or "), glyphId: "logic-or" };
    }
    case "and": {
      const parts = node.children.map((c) => describePredicateClause(c, ownerSeat, seatName, goods, rawFallback));
      return { text: parts.map((p) => p.text).join(" and "), glyphId: "logic-and" };
    }
    case "stock": {
      addGood(goods, node.good);
      const glyphId = COMMODITY_GLYPH_MAP[node.good.toLowerCase()] ?? "vessel-body";
      const scopePrefix =
        node.scope && node.scope !== "stock" ? `${node.scope} ` : "";
      const seatPrefix =
        node.seat && node.seat !== ownerSeat ? `${seatName(node.seat)}'s ` : "";
      const subj = `${seatPrefix}${scopePrefix}${node.good}`.trim();
      return {
        text: formatComparisonPhrase(subj, node.op, node.threshold, node.upperThreshold),
        glyphId,
      };
    }
    case "signal": {
      const ownerPrefix =
        node.ownerSeat && node.ownerSeat !== ownerSeat ? `${seatName(node.ownerSeat)}'s ` : "";
      const sigName = `${ownerPrefix}signal ${node.signalName}`;
      if (node.broken || node.mode === "broken") {
        return { text: `${sigName} is broken`, glyphId: "sig-broken" };
      }
      if (node.mode === "rose") {
        return { text: `${sigName} rose today`, glyphId: "sig-rose" };
      }
      if (node.mode === "exists") {
        return { text: `${sigName} exists`, glyphId: "sig-exists" };
      }
      if (node.mode === "prev") {
        return {
          text:
            node.op && node.threshold !== undefined
              ? formatComparisonPhrase(`${sigName} yesterday`, node.op, node.threshold, node.upperThreshold)
              : `${sigName} was on yesterday`,
          glyphId: "sig-prev",
        };
      }
      if (node.op && node.threshold !== undefined) {
        return {
          text: formatComparisonPhrase(sigName, node.op, node.threshold, node.upperThreshold),
          glyphId: "sig-on",
        };
      }
      return { text: `${sigName} is active`, glyphId: "sig-on" };
    }
    case "order": {
      if (node.good) addGood(goods, node.good);
      const g = node.good ? `${node.good} ` : "";
      if (node.field === "open" || node.field === "any") {
        return { text: `a Citadel ${g}order is open`, glyphId: "loc-castle" };
      }
      const subj = `Citadel ${g}order ${node.field.replace(/_/g, " ")}`.replace(/\s+/g, " ");
      return {
        text: formatComparisonPhrase(subj, node.op, node.threshold, node.upperThreshold),
        glyphId: "loc-castle",
      };
    }
    case "trader": {
      if (node.good) addGood(goods, node.good);
      const g = node.good ? `${node.good} ` : "";
      if (node.field === "open" || node.field === "any") {
        return { text: `a Harbor ${g}trader is open`, glyphId: "loc-harbor" };
      }
      if (node.field === "announced") {
        return { text: `a Harbor ${g}trader is announced`, glyphId: "loc-harbor" };
      }
      const subj = `Harbor ${g}trader ${node.field.replace(/_/g, " ")}`.replace(/\s+/g, " ");
      return {
        text: formatComparisonPhrase(subj, node.op, node.threshold, node.upperThreshold),
        glyphId: "loc-harbor",
      };
    }
    case "market": {
      if (node.good) addGood(goods, node.good);
      const g = node.good ?? "goods";
      if (node.field === "has_listing" || node.field === "listed" || node.field === "listing" || node.field === "available") {
        if (node.op === ">" && node.threshold === 0) {
          return { text: `${g} is listed on the market`, glyphId: "loc-market" };
        }
        if (node.op && node.threshold !== undefined) {
          return {
            text: formatComparisonPhrase(`${g} listed on the market`, node.op, node.threshold, node.upperThreshold),
            glyphId: "loc-market",
          };
        }
        return { text: `${g} is listed on the market`, glyphId: "loc-market" };
      }
      const subj = `market ${g} ${node.field.replace(/_/g, " ")}`;
      return {
        text: formatComparisonPhrase(subj, node.op, node.threshold, node.upperThreshold),
        glyphId: "loc-market",
      };
    }
    case "clock": {
      if (node.field === "awake") return { text: "seat is awake", glyphId: "state-awake" };
      if (node.field === "mod" && node.divisor) {
        return {
          text: node.threshold ? `every ${node.divisor} days (offset ${node.threshold})` : `every ${node.divisor} days`,
          glyphId: "loc-clock",
        };
      }
      const subj = node.field === "days_left" ? "days left" : node.field.replace(/_/g, " ");
      return {
        text: formatComparisonPhrase(subj, node.op, node.threshold, node.upperThreshold),
        glyphId: "loc-clock",
      };
    }
    case "metric": {
      if (node.good) addGood(goods, node.good);
      if (node.affordRole || (node.metric === "coin" && node.role)) {
        const roleName = (node.affordRole ?? node.role ?? "building").replace(/_/g, " ");
        const lvl = node.affordLevel ?? node.threshold;
        const phrase = lvl != null ? `can afford a level-${fmtNum(lvl)} ${roleName}` : `can afford a ${roleName}`;
        return { text: phrase, glyphId: "metric-coin" };
      }
      const subj = humanizeMetricName(node.metric, node.good, node.role);
      const glyphId: PolicyGlyphId =
        node.metric === "coin"
          ? "metric-coin"
          : node.metric === "debt"
            ? "metric-debt"
            : node.metric === "workers"
              ? "metric-workers"
              : node.metric === "free_workers"
                ? "metric-free_workers"
                : node.metric === "compute"
                  ? "metric-compute"
                  : node.metric === "castle_level" || node.metric === "castle_need"
                    ? "metric-castle"
                    : "metric-buildings";
      return {
        text: formatComparisonPhrase(subj, node.op, node.threshold, node.upperThreshold),
        glyphId,
      };
    }
    case "census": {
      const role = node.role?.replace(/_/g, " ");
      if (node.censusOp === "pending") {
        const subj = role ? humanizePendingSubject(role) : "pending builds";
        if (node.op === "==" && node.threshold === 0) {
          return { text: `no ${subj}`, glyphId: "metric-buildings" };
        }
        if (node.op === ">" && node.threshold === 0) {
          return { text: role ? `a ${role} is under construction` : "a build is pending", glyphId: "metric-buildings" };
        }
        return {
          text: formatComparisonPhrase(subj, node.op, node.threshold, node.upperThreshold),
          glyphId: "metric-buildings",
        };
      }
      if (node.censusOp === "count_ge") {
        const lvl = node.minLevel != null ? `level-${fmtNum(node.minLevel)}+ ` : "";
        const subj = `${lvl}${role ? pluralizeWord(role) : "buildings"}`;
        if (node.op === "==" && node.threshold === 0) {
          return { text: `no ${subj}`, glyphId: "metric-buildings" };
        }
        if (node.op === ">" && node.threshold === 0) {
          return { text: `has ${subj}`, glyphId: "metric-buildings" };
        }
        return {
          text: formatComparisonPhrase(subj, node.op, node.threshold, node.upperThreshold),
          glyphId: "metric-buildings",
        };
      }
      if (role && node.field === "buildings") {
        const lvlPrefix = node.minLevel != null ? `level-${fmtNum(node.minLevel)} ` : "";
        if (node.op === ">" && node.threshold === 0) {
          return { text: `has a ${lvlPrefix}${role}`, glyphId: "metric-buildings" };
        }
        if (node.op === "==" && node.threshold === 0) {
          return { text: `no ${lvlPrefix}${pluralizeWord(role)}`, glyphId: "metric-buildings" };
        }
        return {
          text: formatComparisonPhrase(`${lvlPrefix}${role} count`, node.op, node.threshold, node.upperThreshold),
          glyphId: "metric-buildings",
        };
      }
      const subj = role ? `${role} ${node.field}` : node.field;
      return {
        text: formatComparisonPhrase(subj, node.op, node.threshold, node.upperThreshold),
        glyphId: "metric-buildings",
      };
    }
    case "sealed": {
      const humanized =
        Array.isArray(node.rawExpr)
          ? humanizeSExpr(node.rawExpr, seatName)
          : typeof node.rawExpr === "string" && node.rawExpr.trim()
            ? cleanPlainPhrase(node.rawExpr, seatName)
            : rawFallback && rawFallback.trim()
              ? cleanPlainPhrase(rawFallback, seatName)
              : node.rawOp && node.rawOp.trim()
                ? cleanPlainPhrase(node.rawOp, seatName)
                : "custom condition";
      extractGoodsList(humanized, goods);
      return { text: humanized || "custom condition", glyphId: "badge-sealed" };
    }
  }
}

function flattenAndClauses(
  node: PredicateNode,
  ownerSeat: string,
  seatName: SeatNameResolver,
  goods: Set<string>,
  rawFallback?: string,
): PolicyClauseItem[] {
  if (node.kind === "and") {
    const out: PolicyClauseItem[] = [];
    for (const child of node.children) {
      out.push(...flattenAndClauses(child, ownerSeat, seatName, goods, rawFallback));
    }
    return out;
  }
  return [describePredicateClause(node, ownerSeat, seatName, goods, rawFallback)];
}

function qtyGoodPhrase(qty?: number, good?: string, dynamicQty?: boolean): string {
  const g = good || "goods";
  if (qty !== undefined && Number.isFinite(qty) && qty > 0) {
    return `${fmtNum(qty)} ${g}`;
  }
  if (dynamicQty) return `available ${g}`;
  return g;
}

function resolveOpTargetLabel(op: PolicyOpNode, seatName: SeatNameResolver): string {
  if (op.targetSeat) return seatName(op.targetSeat);
  if (op.targetSeats && op.targetSeats.length > 0) {
    if (op.targetSeats.length <= 2) return op.targetSeats.map(seatName).join(" and ");
    return `${op.targetSeats.length} seats`;
  }
  switch (op.targetKind) {
    case "castle":
      return "the Citadel";
    case "harbor":
      return "the Harbor";
    case "market":
      return "the market";
    case "board":
      return "the board";
    case "broadcast":
      return "all seats";
    case "request_tray":
      return "peer requests";
    default:
      return "";
  }
}

/** Explicit template for every single verb in REAL_ACTION_VERB_NAMES (all 25 verbs). */
export function describeActionOp(
  op: PolicyOpNode,
  seatName: SeatNameResolver,
  goods: Set<string>,
): PolicyActionStepItem {
  const verb = op.verb.toLowerCase();
  if (op.good) addGood(goods, op.good);
  const verbGlyphId = VERB_GLYPH_MAP[verb as RealActionVerb];
  const goodGlyphId = op.good ? COMMODITY_GLYPH_MAP[op.good.toLowerCase()] : undefined;
  const targetSeat =
    op.targetSeat &&
    (!op.targetKind || op.targetKind === "seat" || op.targetKind === "broadcast") &&
    isDistinctPeerSeat(op.targetSeat, "")
      ? op.targetSeat
      : undefined;
  const target = resolveOpTargetLabel(op, seatName);
  const qg = qtyGoodPhrase(op.qty, op.good, op.dynamicQty);
  const role = op.targetRole ?? "building";
  const sig = op.signalName || "signal";

  let text: string;
  switch (verb as RealActionVerb) {
    case "give":
      text = target ? `send ${qg} to ${target}` : `send ${qg}`;
      break;
    case "take":
      text = target ? `draw ${qg} from ${target}` : `draw ${qg}`;
      break;
    case "fill":
      text = op.targetSeat
        ? `fill ${target}'s request for ${qg}`
        : `fill open request for ${qg}`;
      break;
    case "deliver":
      text = `deliver ${qg} to the Citadel`;
      break;
    case "sell":
      text = `sell ${qg} at the Harbor`;
      break;
    case "build":
      text = op.qty && op.qty > 1 ? `build ${fmtNum(op.qty)} ${role}s` : `build a ${role}`;
      break;
    case "upgrade":
      text = op.qty && op.qty > 1 ? `upgrade ${fmtNum(op.qty)} ${role}s` : `upgrade a ${role}`;
      break;
    case "demolish":
      text = `demolish a ${role}`;
      break;
    case "list":
      text = `list ${qg} on the market`;
      break;
    case "priority":
      text =
        op.value !== undefined
          ? `set ${role} priority to ${op.value}`
          : `adjust ${role} priority`;
      break;
    case "wake":
      text = target ? `wake ${target}` : "wake up";
      break;
    case "sleep":
      text =
        op.qty && op.qty > 0
          ? `sleep for ${fmtNum(op.qty)} ${op.qty === 1 ? "day" : "days"}`
          : "go to sleep";
      break;
    case "compute":
      text =
        op.qty && op.qty > 0
          ? `spend ${fmtNum(op.qty)} compute`
          : "adjust compute budget";
      break;
    case "post":
      text = "post an update on the board";
      break;
    case "tell":
      text = target ? `message ${target}` : "send a direct message";
      break;
    case "send":
      text = target ? `send a message to ${target}` : "send a message";
      break;
    case "broadcast":
      text = "broadcast a message to all seats";
      break;
    case "group_message":
      text = target ? `message ${target}` : "send a group message";
      break;
    case "set_signal":
      text =
        op.value !== undefined
          ? `set signal ${sig} to ${op.value}`
          : `set signal ${sig}`;
      break;
    case "add_signal":
      text =
        op.value !== undefined
          ? `add ${op.value} to signal ${sig}`
          : `increment signal ${sig}`;
      break;
    case "pulse":
      text = `pulse signal ${sig}`;
      break;
    case "clear_signal":
      text = `clear signal ${sig}`;
      break;
    case "raise_flag":
      text = `raise flag ${sig}`;
      break;
    case "clear_flag":
      text = `clear flag ${sig}`;
      break;
    case "flag":
      text =
        op.value !== undefined
          ? `set flag ${sig} to ${op.value}`
          : `set flag ${sig}`;
      break;
    default: {
      // Never emit raw JSON array syntax: humanize AST arrays cleanly; pass plain strings through unchanged
      if (Array.isArray(op.rawOp)) {
        text = humanizeSExpr(op.rawOp, seatName) || op.verb.replace(/_/g, " ");
      } else if (typeof op.rawOp === "string" && op.rawOp.trim()) {
        text = cleanPlainPhrase(op.rawOp, seatName) || op.rawOp.trim();
      } else {
        text = op.verb.replace(/_/g, " ");
      }
      extractGoodsList(text, goods);
      break;
    }
  }

  return { text, verbGlyphId, goodGlyphId, targetSeat };
}

/**
 * Recursively extract real action verbs nested inside `while`/`for`/`if` raw S-expressions
 * when `compileStepsRecursive` sealed an outer `while` node instead of descending into it.
 */
function extractRealOpsFromRawExpr(expr: unknown, out: PolicyOpNode[]): void {
  if (!Array.isArray(expr) || expr.length === 0) return;
  const head = expr[0];
  if (typeof head === "string") {
    const verb = head.toLowerCase();
    if (REAL_VERB_SET.has(verb)) {
      const args = expr.slice(1);
      const good = args.find((a): a is string => typeof a === "string" && isCommodityWord(a));
      const hasMarket = JSON.stringify(args).toLowerCase().includes("listing");
      const qtyNum = args.find((a): a is number => typeof a === "number" && Number.isFinite(a) && a > 0);
      out.push({
        stepIndex: out.length,
        verb,
        ...(good ? { good } : {}),
        ...(qtyNum != null ? { qty: qtyNum } : { dynamicQty: true }),
        ...(hasMarket ? { targetKind: "market" as const } : {}),
        rawOp: expr,
      });
      return;
    }
  }
  for (const child of expr) {
    if (Array.isArray(child)) extractRealOpsFromRawExpr(child, out);
  }
}

/**
 * Enrich generic/dynamic action steps using concrete goods, roles, and stock thresholds
 * present in `doText` (e.g. Ruby #4 Construction stock: `bricks and timber below 20 -> top up toward 30 from the market`).
 */
function enrichActionStepFromDoText(
  step: PolicyActionStepItem,
  op: PolicyOpNode,
  doText: string,
  goods: Set<string>,
): PolicyActionStepItem {
  if (!doText || !doText.trim()) return step;
  const verb = op.verb.toLowerCase();
  const doGoods = extractGoodsList(doText, goods);
  const doRoles = extractRolesList(doText);

  // 1. Market take / top-up policies (e.g. #4 Construction stock, #1 Feed, #2 Stock cloth)
  if (verb === "take" && (op.targetKind === "market" || /listing/i.test(doText))) {
    const goodsLabel = op.good
      ? op.good
      : doGoods.length > 0
        ? joinNaturalList(doGoods, "and")
        : "goods";

    // Match top-up target: `30 − its var(good)` / `30 - stock(...)` / `≥ 30`
    const targetMatch =
      /(?:≥|>=)\s*(\d+)\s*then\s*break/i.exec(doText) ??
      /\b(\d+)\s*(?:−|-)\s*(?:its\s+)?(?:var\(|stock\(|[a-z]+)/i.exec(doText);
    // Match trigger threshold: `< 20`
    const belowMatch = /<\s*(\d+)\b/.exec(doText);
    // Match houses_need multiple: `5 × its houses' need` / `5 * houses_need`
    const houseMultMatch = /(\d+)\s*(?:×|\*|x)\s*(?:its\s+)?houses['’]?\s+need/i.exec(doText);

    if (targetMatch) {
      const cap = fmtNum(Number(targetMatch[1]));
      if (belowMatch && Number(belowMatch[1]) !== Number(targetMatch[1])) {
        return {
          ...step,
          text: `top up ${goodsLabel} toward ${cap} from the market when below ${fmtNum(Number(belowMatch[1]))}`,
        };
      }
      return {
        ...step,
        text: `top up ${goodsLabel} toward ${cap} from the market`,
      };
    }
    if (houseMultMatch) {
      const mult = Number(houseMultMatch[1]);
      const multPhrase = mult === 2 ? "twice" : `${fmtNum(mult)} times`;
      return {
        ...step,
        text: `buy ${goodsLabel} from the market up to ${multPhrase} what its houses need`,
      };
    }
    if (!op.good && doGoods.length > 0) {
      return {
        ...step,
        text: `buy ${goodsLabel} from the market`,
      };
    }
  }

  // 2. Deliver dynamic goods to Citadel (e.g. #19 Civic materials)
  if (verb === "deliver" && !op.good && doGoods.length > 0) {
    return {
      ...step,
      text: `deliver ${joinNaturalList(doGoods, "and")} to the Citadel`,
    };
  }

  // 3. Build / upgrade dynamic building role (e.g. #17 Mill expansion, #22 Upgrade food, #24 Grow brickworks)
  if ((verb === "build" || verb === "upgrade") && !op.targetRole && doRoles.length > 0) {
    const roleList = joinNaturalList(doRoles.slice(0, 3), "or");
    return {
      ...step,
      text: `${verb} a ${roleList}`,
    };
  }

  return step;
}

/**
 * Filter out control-flow iterator/condition artifacts (`range`, `<`, `or`, `==`, `while`, etc.)
 * emitted into `thenBranch`/`elseBranch` by `compileStepsRecursive`, keeping real action verbs
 * first and deduplicating repeated identical steps inside loops.
 */
function buildBranchActionSteps(
  ops: readonly PolicyOpNode[],
  doText: string,
  seatName: SeatNameResolver,
  goods: Set<string>,
): { steps: PolicyActionStepItem[]; liftedConditions: PolicyClauseItem[] } {
  const realOps: PolicyOpNode[] = [];
  const otherActionOps: PolicyOpNode[] = [];
  const liftedConditions: PolicyClauseItem[] = [];

  for (const op of ops) {
    const v = op.verb.toLowerCase();
    if (!op.sealed && REAL_VERB_SET.has(v)) {
      realOps.push(op);
      continue;
    }
    if (NON_ACTION_AST_OPS.has(v)) {
      // If an outer `while`/`for`/`if` was sealed as a single node, rescue any real verbs inside it!
      if ((v === "while" || v === "for" || v === "if" || v === "seq" || v === "do") && Array.isArray(op.rawOp)) {
        extractRealOpsFromRawExpr(op.rawOp, realOps);
      }
      // Lift meaningful inner guard conditions (e.g. `["<", ["day"], 97]`, `["or", ...]`)
      // while skipping pure loop iterators like `["range", 3]` or `["var", "i"]` or `["==", ["var", "i"], 2]`
      if (
        (v === "<" || v === "<=" || v === ">" || v === ">=" || v === "and" || v === "or") &&
        Array.isArray(op.rawOp)
      ) {
        const text = humanizeSExpr(op.rawOp, seatName);
        if (text && !/\bvar\b/i.test(text) && !/^i\s/.test(text)) {
          extractGoodsList(text, goods);
          liftedConditions.push({ text, glyphId: "vessel-body" });
        }
      }
      continue;
    }
    // Genuine custom/unknown action verb (keep intact)
    otherActionOps.push(op);
  }

  const chosen = realOps.length > 0 ? realOps : otherActionOps;
  const seen = new Set<string>();
  const steps: PolicyActionStepItem[] = [];
  for (const op of chosen) {
    const baseStep = describeActionOp(op, seatName, goods);
    const step = enrichActionStepFromDoText(baseStep, op, doText, goods);
    if (!step.text || seen.has(step.text)) continue;
    seen.add(step.text);
    steps.push(step);
  }

  return { steps, liftedConditions };
}

function resolvePrimaryTarget(
  record: PolicyRecord,
  ops: readonly PolicyOpNode[],
): PolicySentence["target"] {
  for (const op of ops) {
    if (op.targetKind === "castle" || op.verb === "deliver") return { kind: "citadel" };
    if (op.targetKind === "harbor" || op.verb === "sell") return { kind: "harbor" };
    if (op.targetKind === "market" || op.verb === "list") return { kind: "market" };
    if (op.targetSeat && isDistinctPeerSeat(op.targetSeat, record.seat)) {
      return { kind: "seat", seat: op.targetSeat };
    }
  }
  for (const act of record.actions ?? []) {
    if (act.targetSeat === "castle" || act.verb === "deliver") return { kind: "citadel" };
    if (act.targetSeat === "harbor" || act.verb === "sell") return { kind: "harbor" };
    if (act.targetSeat && isDistinctPeerSeat(act.targetSeat, record.seat)) {
      return { kind: "seat", seat: act.targetSeat };
    }
  }
  for (const b of record.outwardBroadcasts ?? []) {
    const peer = b.targetSeats.find((s) => isDistinctPeerSeat(s, record.seat));
    if (peer) return { kind: "seat", seat: peer };
  }
  if (ops.length > 0 || (record.actions?.length ?? 0) > 0) return { kind: "self" };
  return { kind: "none" };
}

function formatRefusalCode(code?: PolicyRefusalReasonCode, fallback?: string): string {
  if (fallback && fallback.trim()) return fallback.trim().replace(/_/g, " ");
  switch (code) {
    case "insufficient_stock":
      return "not enough stock";
    case "quota_or_capacity":
      return "quota or capacity full";
    case "insufficient_coin":
      return "not enough coin";
    case "no_open_order":
      return "no open Citadel order";
    case "broken_import":
      return "imported library entry is broken";
    default:
      return "blocked by rules";
  }
}

function describeConfirmedEffect(effect: ConfirmedEffect, seatName: SeatNameResolver): string {
  const qg = qtyGoodPhrase(effect.qty, effect.good);
  const dest =
    effect.targetKind === "castle"
      ? "the Citadel"
      : effect.targetKind === "harbor"
        ? "the Harbor"
        : effect.toSeat
          ? seatName(effect.toSeat)
          : "";

  switch (effect.kind) {
    case "give":
      return dest ? `Sent ${qg} to ${dest}` : `Sent ${qg}`;
    case "take":
      return effect.fromSeat ? `Drew ${qg} from ${seatName(effect.fromSeat)}` : `Drew ${qg}`;
    case "fill":
      return dest ? `Filled ${dest}'s request with ${qg}` : `Filled request with ${qg}`;
    case "deliver":
      return `Delivered ${qg} to the Citadel`;
    case "sell":
      return `Sold ${qg} at the Harbor`;
    case "list":
      return `Listed ${qg} on the market`;
    case "build":
      return `Started building ${effect.targetRole ?? "a building"}`;
    case "upgrade":
      return `Started upgrading ${effect.targetRole ?? "a building"}`;
    case "demolish":
      return `Demolished ${effect.targetRole ?? "a building"}`;
    case "signal":
      return `Updated signal ${effect.signalName ?? ""}`.trim();
    case "pulse":
      return `Pulsed signal ${effect.signalName ?? ""}`.trim();
    case "flag":
      return `Updated flag ${effect.signalName ?? ""}`.trim();
    case "tell":
      return dest ? `Messaged ${dest}` : "Sent a direct message";
    case "broadcast":
      return "Broadcast a message to all seats";
    case "post":
      return "Posted an update on the board";
    case "wake":
      return dest ? `Woke ${dest}` : "Woke up";
    case "sleep":
      return "Entered sleep";
    default:
      return effect.good ? `Transferred ${qg}` : "Applied step";
  }
}

function hasLossyLegacyPredicate(node: PredicateNode): boolean {
  if (node.kind === "census" && node.field === "buildings" && !node.censusOp) return true;
  if (node.kind === "metric" && node.metric === "coin" && node.role && !node.affordRole) return true;
  if (node.kind === "and" || node.kind === "or") {
    return node.children.some(hasLossyLegacyPredicate);
  }
  if (node.kind === "not") return hasLossyLegacyPredicate(node.child);
  return false;
}

function splitWhenTextClauses(rawWhen: string, seatName: SeatNameResolver, goods: Set<string>): PolicyClauseItem[] {
  const parts = rawWhen
    .split(/\s+(?:and|&&|∧)\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.map((part) => {
    extractGoodsList(part, goods);
    const cleaned = cleanPlainPhrase(part, seatName);
    const glyphId: PolicyGlyphId =
      /\b(?:house|kiln|winery|joinery|bakery|farm|woodlot|clay pit|weavery|flax field|guild hall|pending|level-\d)\b/i.test(cleaned)
        ? "metric-buildings"
        : /\b(?:coin|afford)\b/i.test(cleaned)
          ? "metric-coin"
          : /\b(?:market|listed)\b/i.test(cleaned)
            ? "loc-market"
            : /\b(?:citadel)\b/i.test(cleaned)
              ? "loc-castle"
              : /\b(?:harbor)\b/i.test(cleaned)
                ? "loc-harbor"
                : "vessel-body";
    return { text: cleaned || part, glyphId };
  });
}

/**
 * Pure policy sentence builder (§4.2).
 * Never mutates inputs; never infers execution from end-of-day stock.
 */
export function describePolicy(
  record: PolicyRecord,
  day: number,
  seatName: SeatNameResolver = defaultSeatName,
): PolicySentence {
  const goods = new Set<string>();
  const circuit = record.circuit;

  // 1. Condition clauses ("When ...")
  // When a pre-packed .epack circuit contains legacy lossy census/can_afford nodes (missing censusOp/affordRole),
  // prefer `record.whenText` so `count(house) > 0` and `pending(house) = 0` / `count_ge(house, 2) = 0` NEVER collide!
  let whenClauses: PolicyClauseItem[] = [];
  if (circuit?.trigger && circuit.trigger.kind !== "sealed") {
    if (record.whenText && record.whenText.trim() && hasLossyLegacyPredicate(circuit.trigger)) {
      whenClauses = splitWhenTextClauses(record.whenText, seatName, goods);
    } else {
      whenClauses = flattenAndClauses(circuit.trigger, record.seat, seatName, goods, record.whenText);
    }
  } else if (circuit?.trigger && circuit.trigger.kind === "sealed") {
    const raw = (record.whenText || "").trim();
    if (raw) {
      whenClauses = splitWhenTextClauses(raw, seatName, goods);
    } else {
      whenClauses = [describePredicateClause(circuit.trigger, record.seat, seatName, goods, record.whenText)];
    }
  } else if (record.whenText && record.whenText.trim()) {
    whenClauses = splitWhenTextClauses(record.whenText, seatName, goods);
  } else {
    whenClauses = [{ text: "every day", glyphId: "loc-clock" }];
  }

  // 2. Action steps ("Do ...") — prioritize real action verbs, never let sealed loop/condition ASTs displace them
  const thenOps = circuit?.thenBranch ?? [];
  const elseOps = circuit?.elseBranch ?? [];
  const thenBuilt = buildBranchActionSteps(thenOps, record.doText ?? "", seatName, goods);
  let actionSteps = thenBuilt.steps;

  // If the top-level trigger was "every day" (always) and an inner `if` guard was lifted, show that real guard
  if (
    whenClauses.length === 1 &&
    whenClauses[0]!.text === "every day" &&
    thenBuilt.liftedConditions.length > 0
  ) {
    whenClauses = thenBuilt.liftedConditions;
  }

  if (actionSteps.length === 0 && record.actions && record.actions.length > 0) {
    actionSteps = record.actions
      .filter((a) => a.branch !== "else")
      .map((a) => {
        if (a.good) addGood(goods, a.good);
        const verb = a.verb.toLowerCase();
        const opLike: PolicyOpNode = {
          stepIndex: 0,
          verb,
          good: a.good,
          qty: a.qty,
          targetSeat: a.targetSeat && a.targetSeat !== "castle" && a.targetSeat !== "harbor" ? a.targetSeat : undefined,
          targetKind:
            a.targetSeat === "castle"
              ? "castle"
              : a.targetSeat === "harbor"
                ? "harbor"
                : undefined,
          targetRole: a.targetRole,
          rawOp: a.summary,
        };
        const baseStep = describeActionOp(opLike, seatName, goods);
        return enrichActionStepFromDoText(baseStep, opLike, record.doText ?? "", goods);
      });
  }
  if (actionSteps.length === 0 && record.doText && record.doText.trim()) {
    extractGoodsList(record.doText, goods);
    const cleaned = cleanPlainPhrase(record.doText, seatName) || record.doText.trim();
    actionSteps = [{ text: cleaned }];
  }

  const elseBuilt = buildBranchActionSteps(elseOps, record.elseText ?? "", seatName, goods);
  let elseSteps = elseBuilt.steps;
  if (elseSteps.length === 0 && record.elseText && record.elseText.trim()) {
    extractGoodsList(record.elseText, goods);
    elseSteps = [{ text: cleanPlainPhrase(record.elseText, seatName) || record.elseText.trim() }];
  }

  const headClauses = whenClauses.slice(0, 2);
  const moreConditions = Math.max(0, whenClauses.length - 2);
  const when = headClauses.map((c) => c.text).join(" and ") || "every day";

  const action =
    actionSteps.length > 0
      ? actionSteps
          .slice(0, 2)
          .map((s) => s.text)
          .join(", then ")
      : cleanPlainPhrase(record.doText || "", seatName) || "no action";

  // 3. Target
  const target = resolvePrimaryTarget(record, thenOps);

  // 4. Honest outcome mapping (§4.1)
  const dayEvidence = (circuit?.evidence ?? []).filter((ev) => ev.day === day);
  let outcome: PolicySentence["outcome"];

  if (record.paused && record.firedToday === 0 && record.refusedToday === 0) {
    outcome = { kind: "paused", count: 0 };
  } else if (record.outcomeToday === "partial") {
    const failEv = dayEvidence.find((e) => e.outcome === "partial" || e.reason || e.reasonCode);
    outcome = {
      kind: "partial",
      count: Math.max(1, record.firedToday),
      reason: failEv ? formatRefusalCode(failEv.reasonCode, failEv.reason) : record.reasonToday,
    };
  } else if (record.outcomeToday === "applied" || (record.firedToday > 0 && record.outcomeToday !== "refused")) {
    outcome = { kind: "fired", count: Math.max(1, record.firedToday) };
  } else if (record.outcomeToday === "refused" || record.refusedToday > 0) {
    const refEv = dayEvidence.find((e) => e.outcome === "refused" || e.reason || e.reasonCode);
    const reason = refEv
      ? formatRefusalCode(refEv.reasonCode, refEv.reason)
      : record.reasonToday
        ? record.reasonToday.trim()
        : undefined;
    outcome = { kind: "refused", count: Math.max(1, record.refusedToday), reason };
  } else if (record.outcomeToday === "idle") {
    outcome = { kind: "idle", count: 0 };
  } else {
    outcome = { kind: "unknown", count: 0 };
  }

  // 5. Verified execution evidence for `day` (NEVER EOD stock)
  const evidence: { text: string; ok: boolean }[] = [];
  for (const ev of dayEvidence) {
    for (const eff of ev.effects ?? []) {
      evidence.push({ text: describeConfirmedEffect(eff, seatName), ok: true });
    }
    if (ev.outcome === "refused" || ev.outcome === "partial" || ev.failedStep != null) {
      const stepPrefix = ev.failedStep != null ? `Step ${ev.failedStep + 1} failed: ` : "Refused: ";
      evidence.push({
        text: `${stepPrefix}${formatRefusalCode(ev.reasonCode, ev.reason)}`,
        ok: false,
      });
    }
  }
  if (evidence.length === 0 && outcome.kind === "refused" && outcome.reason) {
    evidence.push({ text: `Refused: ${outcome.reason}`, ok: false });
  }

  return {
    when,
    moreConditions,
    whenClauses,
    action,
    actionSteps,
    elseSteps,
    target,
    goods: Array.from(goods),
    outcome,
    evidence,
  };
}

/** Format outcome label in sentence case for collapsed/expanded badges. */
export function formatPolicyOutcomeLabel(outcome: PolicySentence["outcome"]): string {
  switch (outcome.kind) {
    case "fired":
      return outcome.count > 1 ? `Fired ×${outcome.count}` : "Fired ×1";
    case "partial":
      return "Partly fired";
    case "refused":
      return outcome.count > 1 ? `Refused ×${outcome.count}` : "Refused ×1";
    case "idle":
      return "Idle";
    case "paused":
      return "Paused";
    case "unknown":
      return "Unknown";
  }
}

/**
 * Format the honest fallback line for the expanded `Today, day N` block when
 * `sentence.evidence` has no itemized transfer/failed-step rows.
 * Never contradicts `Fired ×N` with `"No execution record for this day"`.
 */
export function formatEmptyEvidenceMessage(
  outcome: PolicySentence["outcome"],
  day: number,
): string {
  switch (outcome.kind) {
    case "fired":
      return `Fired ×${Math.max(1, outcome.count)} today (no separate transfer event recorded)`;
    case "partial":
      return "Partly fired today (no separate transfer event recorded)";
    case "refused":
      return outcome.reason
        ? `Refused ×${Math.max(1, outcome.count)} today: ${outcome.reason}`
        : `Refused ×${Math.max(1, outcome.count)} today`;
    case "idle":
      return `Did not fire on day ${day}`;
    case "paused":
      return `Paused on day ${day}`;
    case "unknown":
      return "No execution record for this day";
  }
}

/** Sentence-case humanizer for policy names (never ALL-CAPS). */
export function sentenceCasePolicyTitle(raw: string): string {
  const clean = raw
    .replace(/^p\d+[_-]?/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "Unnamed policy";
  const lower = clean.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}
