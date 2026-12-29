/**
 * OpenERiDU Sprint 3 — Pure Zero-Text Policy Circuit Compiler (`policy/policy-compiler.ts`)
 *
 * Strictly DOM-free and Three.js-free.
 * Compiles raw `MachinePolicy` S-expression arrays (`when`, `do`, `else`) directly into
 * canonical `PolicyCircuit` trees (`PredicateNode` + `PolicyOpNode[]`).
 *
 * Binding Honesty Rules:
 *   1. NEVER parses `whenText` / `doText` / `elseText` prose — compiles raw arrays ONLY.
 *   2. NEVER populates `evalValue` from snapshot end-of-day stock.
 *   3. Maps `fill` strictly to `targetKind: "request_tray"` (NEVER `"castle"`).
 *   4. Preserves ALL recipients on `broadcast` / `group_message` (zero 6-recipient cap).
 *   5. Normalizes owner-qualified policy IDs (`"Agent-1/p17"` -> `"p17"`).
 */

import type { MachinePolicy } from "../../types";
import {
  BUILDING_ROLES,
  type BuildingRole,
  type PolicyCircuit,
  type PolicyCompareOp,
  type PolicyOpNode,
  type PolicyTargetKind,
  type PredicateNode,
} from "../types";

const VALID_ROLES = new Set<string>(BUILDING_ROLES);

export const REAL_ACTION_VERBS = new Set<string>([
  "give",
  "take",
  "fill",
  "deliver",
  "sell",
  "build",
  "upgrade",
  "demolish",
  "list",
  "priority",
  "wake",
  "sleep",
  "compute",
  "post",
  "tell",
  "send",
  "broadcast",
  "group_message",
  "set_signal",
  "add_signal",
  "pulse",
  "clear_signal",
  "raise_flag",
  "clear_flag",
  "flag",
]);

const CONTROL_FLOW_VERBS = new Set<string>(["for", "foreach", "let", "when", "if", "block"]);

const COMPARE_OPS = new Set<PolicyCompareOp>([">", ">=", "<", "<=", "==", "!="]);

const FLIP_COMPARE: Record<Exclude<PolicyCompareOp, "between">, Exclude<PolicyCompareOp, "between">> = {
  ">": "<",
  ">=": "<=",
  "<": ">",
  "<=": ">=",
  "==": "==",
  "!=": "!=",
};

/** Normalize owner-qualified policy IDs (`"Agent-1/p17"`, `"S04/p17"`) to bare `"p17"`. */
export function normalizePolicyId(raw: string | undefined | null): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const slash = trimmed.lastIndexOf("/");
  if (slash >= 0 && slash < trimmed.length - 1) {
    return trimmed.slice(slash + 1).trim();
  }
  return trimmed;
}

/** Normalize an agent reference (`"@Agent-1"`, `"Agent-1"`, `"S00"`, `"me"`) into canonical seat ID. */
export function normalizeSeatRef(
  raw: unknown,
  seats: readonly string[],
  selfSeat: string,
): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().replace(/^@/, "");
  if (!s) return null;
  if (s === "me" || s === selfSeat) return selfSeat;
  if (seats.includes(s)) return s;
  const m = /^Agent-(\d+)$/i.exec(s);
  if (m) {
    const idx = Number(m[1]) - 1;
    if (idx >= 0 && idx < seats.length) return seats[idx]!;
    const padded = `S${String(idx).padStart(2, "0")}`;
    if (seats.includes(padded)) return padded;
  }
  const sm = /^S(\d+)$/i.exec(s);
  if (sm) {
    const idx = Number(sm[1]);
    if (idx >= 0 && idx < seats.length) return seats[idx]!;
  }
  return null;
}

/** Parse either `["sig", "Agent-20/cloth_needed"]` or `["sig", "Agent-20", "cloth_needed"]`. */
export function parseQualifiedSignalRef(
  rawArg1: unknown,
  rawArg2: unknown,
  selfSeat: string,
  seats: readonly string[],
): { ownerSeat: string; signalName: string } | null {
  if (typeof rawArg2 === "string" && rawArg2.trim()) {
    const resolved = normalizeSeatRef(rawArg1, seats, selfSeat);
    return { ownerSeat: resolved ?? selfSeat, signalName: rawArg2.trim() };
  }
  if (typeof rawArg1 === "string" && rawArg1.trim()) {
    const text = rawArg1.trim();
    const slash = text.indexOf("/");
    const colon = slash < 0 ? text.indexOf(":") : -1;
    const sep = slash >= 0 ? slash : colon;
    if (sep > 0 && sep < text.length - 1) {
      const lhs = text.slice(0, sep);
      const rhs = text.slice(sep + 1).trim();
      const resolved = normalizeSeatRef(lhs, seats, selfSeat);
      if (resolved && rhs) return { ownerSeat: resolved, signalName: rhs };
    }
    return { ownerSeat: selfSeat, signalName: text };
  }
  return null;
}

/** Parse a building role even when suffixed with level/selector like `"woodlot L2"` or `"clay pit L3"`. */
export function parseBuildingRole(raw: unknown): BuildingRole | undefined {
  if (typeof raw !== "string") return undefined;
  const clean = raw.trim().toLowerCase().replace(/\s+l\d+$/i, "").trim();
  if (VALID_ROLES.has(clean)) return clean as BuildingRole;
  return undefined;
}

/** Evaluate pure numeric literal expressions (constants & constant arithmetic). Returns `null` if non-constant. */
function evalStaticNumber(expr: unknown): number | null {
  if (typeof expr === "number" && Number.isFinite(expr)) return expr;
  if (!Array.isArray(expr) || expr.length === 0) return null;
  const [op, ...args] = expr;
  if (typeof op !== "string") return null;
  if (op === "+" || op === "-" || op === "*" || op === "//" || op === "%" || op === "min" || op === "max") {
    const vals: number[] = [];
    for (const a of args) {
      const v = evalStaticNumber(a);
      if (v === null) return null;
      vals.push(v);
    }
    if (vals.length === 0) return null;
    if (op === "+") return vals.reduce((acc, x) => acc + x, 0);
    if (op === "-") return vals.length === 1 ? -vals[0]! : vals.slice(1).reduce((acc, x) => acc - x, vals[0]!);
    if (op === "*") return vals.reduce((acc, x) => acc * x, 1);
    if (op === "//" && vals.length >= 2 && vals[1] !== 0) return Math.trunc(vals[0]! / vals[1]!);
    if (op === "%" && vals.length >= 2 && vals[1] !== 0) return vals[0]! % vals[1]!;
    if (op === "min") return Math.min(...vals);
    if (op === "max") return Math.max(...vals);
  }
  if (op === "abs" && args.length === 1) {
    const v = evalStaticNumber(args[0]);
    return v !== null ? Math.abs(v) : null;
  }
  return null;
}

/** Extract a representative constant hint when an arithmetic threshold mixes a constant with a dynamic term (e.g. `max(15, ...)` or `house_need + 6`). */
function extractHintNumber(expr: unknown): number {
  const exact = evalStaticNumber(expr);
  if (exact !== null) return exact;
  if (!Array.isArray(expr) || expr.length < 2) return 0;
  for (let i = 1; i < expr.length; i++) {
    const sub = evalStaticNumber(expr[i]);
    if (sub !== null) return sub;
  }
  return 0;
}

interface CompileContext {
  ownerSeat: string;
  seats: readonly string[];
}

type SubjectPredicate =
  | Extract<PredicateNode, { kind: "stock" }>
  | Extract<PredicateNode, { kind: "signal" }>
  | Extract<PredicateNode, { kind: "order" }>
  | Extract<PredicateNode, { kind: "trader" }>
  | Extract<PredicateNode, { kind: "market" }>
  | Extract<PredicateNode, { kind: "clock" }>
  | Extract<PredicateNode, { kind: "metric" }>
  | Extract<PredicateNode, { kind: "census" }>;

/** Lower a value-producing expression into a structured predicate subject (without final comparison op/threshold). */
function lowerSubject(expr: unknown, ctx: CompileContext): SubjectPredicate | null {
  if (!Array.isArray(expr) || expr.length === 0) return null;
  const [op, ...args] = expr;
  if (typeof op !== "string") return null;

  switch (op) {
    case "stock": {
      const good = typeof args[0] === "string" ? args[0] : "coin";
      const seat = args.length >= 2 ? normalizeSeatRef(args[1], ctx.seats, ctx.ownerSeat) ?? undefined : undefined;
      return { kind: "stock", good, op: ">", threshold: 0, scope: "stock", ...(seat ? { seat } : {}) };
    }
    case "escrow": {
      const good = typeof args[0] === "string" ? args[0] : "coin";
      return { kind: "stock", good, op: ">", threshold: 0, scope: "escrow" };
    }
    case "reserve":
    case "house_need": {
      const good = typeof args[0] === "string" ? args[0] : "bread";
      return { kind: "stock", good, op: ">", threshold: 0, scope: "reserve" };
    }
    case "settlement": {
      const good = typeof args[0] === "string" ? args[0] : "bread";
      return { kind: "stock", good, op: ">", threshold: 0, scope: "net" };
    }
    case "sig":
    case "prev":
    case "rose":
    case "sig_exists": {
      const parsed = parseQualifiedSignalRef(args[0], args.length >= 2 ? args[1] : undefined, ctx.ownerSeat, ctx.seats);
      if (!parsed) return null;
      const mode = op === "sig_exists" ? "exists" : op;
      return {
        kind: "signal",
        ownerSeat: parsed.ownerSeat,
        signalName: parsed.signalName,
        mode,
      };
    }
    case "flag":
    case "has_flag": {
      const parsed = parseQualifiedSignalRef(args[0], args.length >= 2 ? args[1] : undefined, ctx.ownerSeat, ctx.seats);
      if (!parsed) return null;
      return {
        kind: "signal",
        ownerSeat: parsed.ownerSeat,
        signalName: parsed.signalName,
        mode: "flag",
      };
    }
    case "first_order":
    case "orders": {
      const good = typeof args[0] === "string" ? args[0] : undefined;
      return { kind: "order", field: "open", ...(good ? { good } : {}) };
    }
    case "order_needs": {
      const good =
        typeof args[1] === "string"
          ? args[1]
          : typeof args[0] === "string"
            ? args[0]
            : undefined;
      return { kind: "order", field: "need", ...(good ? { good } : {}) };
    }
    case "order_deadline": {
      const inner = Array.isArray(args[0]) ? args[0] : null;
      const good = inner && typeof inner[1] === "string" ? inner[1] : typeof args[0] === "string" ? args[0] : undefined;
      return { kind: "order", field: "deadline", ...(good ? { good } : {}) };
    }
    case "order_remaining": {
      const good = typeof args[0] === "string" ? args[0] : undefined;
      return { kind: "order", field: "remaining", ...(good ? { good } : {}) };
    }
    case "trader_open": {
      const good = typeof args[0] === "string" ? args[0] : undefined;
      return { kind: "trader", field: "open", ...(good ? { good } : {}) };
    }
    case "best_trader": {
      const good = typeof args[0] === "string" ? args[0] : undefined;
      return { kind: "trader", field: "open", ...(good ? { good } : {}) };
    }
    case "trader_price": {
      const good = typeof args[0] === "string" ? args[0] : undefined;
      return { kind: "trader", field: "price", ...(good ? { good } : {}) };
    }
    case "trader_avail":
    case "trader_quota": {
      const good = typeof args[0] === "string" ? args[0] : undefined;
      return { kind: "trader", field: "remaining", ...(good ? { good } : {}) };
    }
    case "trader_premium": {
      const good = typeof args[0] === "string" ? args[0] : undefined;
      return { kind: "trader", field: "premium", ...(good ? { good } : {}) };
    }
    case "best_listing": {
      const good = typeof args[0] === "string" ? args[0] : undefined;
      return { kind: "market", field: "has_listing", ...(good ? { good } : {}) };
    }
    case "listing_avail": {
      const good = typeof args[0] === "string" ? args[0] : undefined;
      return { kind: "market", field: "available", ...(good ? { good } : {}) };
    }
    case "listing": {
      const seat = normalizeSeatRef(args[0], ctx.seats, ctx.ownerSeat) ?? undefined;
      const good = typeof args[1] === "string" ? args[1] : typeof args[0] === "string" && !seat ? args[0] : undefined;
      return { kind: "market", field: "listing", ...(good ? { good } : {}), ...(seat ? { seat } : {}) };
    }
    case "day":
      return { kind: "clock", field: "day" };
    case "days":
    case "days_left":
      return { kind: "clock", field: "days_left" };
    case "awake":
      return { kind: "clock", field: "awake" };
    case "sleep_days":
      return { kind: "clock", field: "sleep_days" };
    case "coin":
    case "cash":
      return { kind: "metric", metric: "coin" };
    case "debt":
      return { kind: "metric", metric: "debt" };
    case "wealth":
      return { kind: "metric", metric: "wealth" };
    case "score":
      return { kind: "metric", metric: "score" };
    case "workers":
      return { kind: "metric", metric: "workers" };
    case "free_workers":
      return { kind: "metric", metric: "free_workers" };
    case "compute":
    case "actions_left":
    case "hall_actions":
      return { kind: "metric", metric: "compute" };
    case "castle_level":
      return { kind: "metric", metric: "castle_level" };
    case "castle_needs": {
      const good = typeof args[0] === "string" ? args[0] : undefined;
      return { kind: "metric", metric: "castle_need", ...(good ? { good } : {}) };
    }
    case "monument_needs":
    case "project_needs":
    case "project_contributed": {
      const good = typeof args[1] === "string" ? args[1] : typeof args[0] === "string" ? args[0] : undefined;
      return { kind: "metric", metric: "monument_need", ...(good ? { good } : {}) };
    }
    case "building_slots":
      return { kind: "metric", metric: "buildings" };
    case "can_afford": {
      const role = parseBuildingRole(args[0]);
      const lvl = evalStaticNumber(args[1]);
      return {
        kind: "metric",
        metric: "coin",
        ...(role ? { role, affordRole: role } : {}),
        ...(lvl !== null ? { affordLevel: lvl, threshold: lvl, op: ">=" } : {}),
      };
    }
    case "request":
    case "requests":
    case "unread_requests":
    case "has_request": {
      const good = typeof args[0] === "string" ? args[0] : undefined;
      return { kind: "metric", metric: "unread_requests", ...(good ? { good } : {}) };
    }
    case "refused_all":
    case "messages":
      return { kind: "metric", metric: "messages" };
    case "count":
    case "count_ge":
    case "pending": {
      const role = parseBuildingRole(args[0]);
      const lvl = evalStaticNumber(args[1]);
      return {
        kind: "census",
        field: "buildings",
        censusOp: op as "count" | "count_ge" | "pending",
        ...(role ? { role } : {}),
        ...(lvl !== null ? { minLevel: lvl, threshold: lvl } : {}),
      };
    }
    case "count_seats":
    case "seat_count":
    case "first_seat":
      return { kind: "census", field: "seats" };
    case "default":
      return lowerSubject(args[0], ctx);
    case "%": {
      const inner = lowerSubject(args[0], ctx);
      const div = evalStaticNumber(args[1]);
      if (inner?.kind === "clock") {
        return { kind: "clock", field: "mod", ...(div !== null ? { divisor: div } : {}) };
      }
      if (inner) return inner;
      if (div !== null) return { kind: "clock", field: "mod", divisor: div };
      return null;
    }
    case "+":
    case "-":
    case "*":
    case "//":
    case "min":
    case "max":
    case "abs": {
      // Lower composite arithmetic expressions by picking their primary domain sensor
      // (e.g. `["+", ["stock", "cloth"], ["listing_avail", "cloth"]]` -> `stock(cloth, scope: "net")`).
      let primary: SubjectPredicate | null = null;
      let hasMarketAdd = false;
      for (const child of args) {
        const sub = lowerSubject(child, ctx);
        if (!sub) continue;
        if (sub.kind === "stock" && (!primary || primary.kind !== "stock")) {
          primary = sub;
        } else if (sub.kind === "market") {
          hasMarketAdd = true;
          if (!primary) primary = sub;
        } else if (!primary) {
          primary = sub;
        }
      }
      if (primary && primary.kind === "stock" && hasMarketAdd) {
        return { ...primary, scope: "net" };
      }
      return primary;
    }
    case "if": {
      return lowerSubject(args[1], ctx) ?? lowerSubject(args[2], ctx) ?? lowerSubject(args[0], ctx);
    }
    default:
      return null;
  }
}

/** Attach comparison operator + numeric threshold cleanly to a lowered subject. */
function applyComparison(
  subject: SubjectPredicate,
  op: Exclude<PolicyCompareOp, "between">,
  threshold: number,
): PredicateNode {
  if (subject.kind === "stock") {
    return { ...subject, op, threshold };
  }
  return { ...subject, op, threshold };
}

/** Merge `[">=", X, lo]` and `["<=", X, hi]` (same subject) inside an `and` into a `between` predicate. */
function tryMergeBetween(a: PredicateNode, b: PredicateNode): PredicateNode | null {
  if (a.kind !== b.kind) return null;
  if (a.kind !== "stock" && a.kind !== "metric" && a.kind !== "clock" && a.kind !== "census" && a.kind !== "order" && a.kind !== "trader" && a.kind !== "market") {
    return null;
  }
  const sameSubject =
    (a.kind === "stock" && b.kind === "stock" && a.good === b.good && a.seat === b.seat && a.scope === b.scope) ||
    (a.kind === "metric" && b.kind === "metric" && a.metric === b.metric && a.good === b.good && a.role === b.role) ||
    (a.kind === "clock" && b.kind === "clock" && a.field === b.field && a.divisor === b.divisor) ||
    (a.kind === "census" && b.kind === "census" && a.field === b.field && a.role === b.role && a.censusOp === b.censusOp && a.minLevel === b.minLevel) ||
    (a.kind === "order" && b.kind === "order" && a.field === b.field && a.good === b.good) ||
    (a.kind === "trader" && b.kind === "trader" && a.field === b.field && a.good === b.good) ||
    (a.kind === "market" && b.kind === "market" && a.field === b.field && a.good === b.good);
  if (!sameSubject) return null;
  const aOp = a.op;
  const bOp = b.op;
  const aT = a.threshold;
  const bT = b.threshold;
  if (aT === undefined || bT === undefined || !aOp || !bOp) return null;
  const isLower = (o: PolicyCompareOp) => o === ">" || o === ">=";
  const isUpper = (o: PolicyCompareOp) => o === "<" || o === "<=";
  if (isLower(aOp) && isUpper(bOp) && aT <= bT) {
    return { ...a, op: "between", threshold: aT, upperThreshold: bT };
  }
  if (isLower(bOp) && isUpper(aOp) && bT <= aT) {
    return { ...b, op: "between", threshold: bT, upperThreshold: aT };
  }
  return null;
}

/** Compile any raw `when` S-expression into a structured zero-text `PredicateNode`. */
export function compilePredicate(expr: unknown, ctx: CompileContext): PredicateNode {
  if (expr === true) return { kind: "always" };
  if (expr === false) return { kind: "never" };
  if (expr === null || expr === undefined) {
    return { kind: "sealed", reason: "empty", rawExpr: expr };
  }
  if (!Array.isArray(expr) || expr.length === 0) {
    return { kind: "sealed", rawOp: typeof expr, rawExpr: expr, reason: "unsupported" };
  }
  const [op, ...args] = expr;
  if (typeof op !== "string") {
    return { kind: "sealed", rawOp: "non_string_op", rawExpr: expr, reason: "unsupported" };
  }

  // Boolean combinators
  if (op === "and" || op === "or") {
    const compiled: PredicateNode[] = [];
    for (const child of args) {
      const node = compilePredicate(child, ctx);
      // Flatten nested identical combinators for cleaner circuit trees
      if (node.kind === op) compiled.push(...node.children);
      else compiled.push(node);
    }
    if (compiled.length === 0) return op === "and" ? { kind: "always" } : { kind: "never" };
    if (compiled.length === 1) return compiled[0]!;
    // Collapse `[lo <= X, X <= hi]` pairs inside `and` into a two-stop `between` vessel!
    if (op === "and" && compiled.length >= 2) {
      const merged: PredicateNode[] = [];
      const used = new Set<number>();
      for (let i = 0; i < compiled.length; i++) {
        if (used.has(i)) continue;
        let combined: PredicateNode | null = null;
        for (let j = i + 1; j < compiled.length; j++) {
          if (used.has(j)) continue;
          const m = tryMergeBetween(compiled[i]!, compiled[j]!);
          if (m) {
            combined = m;
            used.add(j);
            break;
          }
        }
        merged.push(combined ?? compiled[i]!);
      }
      if (merged.length === 1) return merged[0]!;
      return { kind: "and", children: merged };
    }
    return { kind: op, children: compiled };
  }

  if (op === "not") {
    return { kind: "not", child: compilePredicate(args[0], ctx) };
  }

  if (op === "default") {
    return compilePredicate(args[0], ctx);
  }

  if (op === "exists") {
    const sub = lowerSubject(args[0], ctx);
    if (sub) return sub;
    return { kind: "sealed", rawOp: "exists", rawExpr: expr, reason: "unsupported" };
  }

  if (op === "if") {
    // Boolean `if` expression: `if C then T else E` -> compile condition when branches are boolean/numeric
    if (args[1] === true || args[2] === false) {
      return compilePredicate(args[0], ctx);
    }
    const sub = lowerSubject(expr, ctx);
    if (sub) return sub;
    return compilePredicate(args[0], ctx);
  }

  // Binary comparison operators (`>`, `>=`, `<`, `<=`, `==`, `!=`)
  if (COMPARE_OPS.has(op as PolicyCompareOp) && args.length >= 2) {
    const cmp = op as Exclude<PolicyCompareOp, "between">;
    const lhs = args[0];
    const rhs = args[1];
    const lhsNum = evalStaticNumber(lhs);
    const rhsNum = evalStaticNumber(rhs);

    // Case 1: `[cmp, subject, literalNumber]`
    if (rhsNum !== null) {
      const sub = lowerSubject(lhs, ctx);
      if (sub) return applyComparison(sub, cmp, rhsNum);
    }
    // Case 2: `[cmp, literalNumber, subject]` -> flip comparison direction
    if (lhsNum !== null) {
      const sub = lowerSubject(rhs, ctx);
      if (sub) return applyComparison(sub, FLIP_COMPARE[cmp], lhsNum);
    }
    // Case 3: `[cmp, subject, string/boolean/seat]` (e.g. `["==", ["first_order", "furniture"], "o24"]` or `["!=", ["best_listing", "timber"], ["me"]]`)
    const lhsSub = lowerSubject(lhs, ctx);
    if (lhsSub) {
      if (typeof rhs === "boolean") {
        const wantTrue = (cmp === "==" && rhs) || (cmp === "!=" && !rhs);
        return wantTrue ? lhsSub : { kind: "not", child: lhsSub };
      }
      if (rhs === null) {
        return cmp === "!=" ? lhsSub : { kind: "not", child: lhsSub };
      }
      if (typeof rhs === "string") {
        // e.g. `first_order("furniture") == "o24"` -> order open/need check for that good
        if (lhsSub.kind === "order" || lhsSub.kind === "trader" || lhsSub.kind === "market") {
          return cmp === "!=" ? { kind: "not", child: lhsSub } : lhsSub;
        }
        return { ...lhsSub, op: cmp };
      }
      if (Array.isArray(rhs) && rhs[0] === "me") {
        return cmp === "!=" ? lhsSub : { kind: "not", child: lhsSub };
      }
      // Case 4: `[cmp, subject, dynamicExpr]` (e.g. `stock(cloth) >= 2 * (house_need(cloth) + 1)`)
      const hint = extractHintNumber(rhs);
      return applyComparison(lhsSub, cmp, hint);
    }
    const rhsSub = lowerSubject(rhs, ctx);
    if (rhsSub) {
      const hint = extractHintNumber(lhs);
      return applyComparison(rhsSub, FLIP_COMPARE[cmp], hint);
    }
    // Both sides pure constant numbers
    if (lhsNum !== null && rhsNum !== null) {
      const res =
        cmp === ">"
          ? lhsNum > rhsNum
          : cmp === ">="
            ? lhsNum >= rhsNum
            : cmp === "<"
              ? lhsNum < rhsNum
              : cmp === "<="
                ? lhsNum <= rhsNum
                : cmp === "=="
                  ? lhsNum === rhsNum
                  : lhsNum !== rhsNum;
      return { kind: res ? "always" : "never" };
    }
    return { kind: "sealed", rawOp: op, rawExpr: expr, reason: "unsupported" };
  }

  // Standalone truthy subject (`sig`, `can_afford`, `trader_open`, `count`, `first_order`, etc.)
  const subject = lowerSubject(expr, ctx);
  if (subject) return subject;

  return { kind: "sealed", rawOp: op, rawExpr: expr, reason: "unsupported" };
}

/** Lower a single raw action step (or control-flow wrapper) into zero-text `PolicyOpNode[]`. */
function compileStepsRecursive(
  steps: readonly unknown[] | undefined,
  ctx: CompileContext,
  out: PolicyOpNode[],
): void {
  if (!Array.isArray(steps)) return;
  for (const step of steps) {
    if (!Array.isArray(step) || typeof step[0] !== "string") continue;
    const [verb, ...a] = step as [string, ...unknown[]];

    if (CONTROL_FLOW_VERBS.has(verb)) {
      for (const child of a) {
        if (Array.isArray(child) && child.length > 0) {
          if (typeof child[0] === "string") {
            compileStepsRecursive([child], ctx, out);
          } else {
            compileStepsRecursive(child, ctx, out);
          }
        }
      }
      continue;
    }

    const stepIndex = out.length;
    if (!REAL_ACTION_VERBS.has(verb)) {
      out.push({
        stepIndex,
        verb,
        sealed: true,
        rawOp: step,
      });
      continue;
    }

    const node: PolicyOpNode = {
      stepIndex,
      verb,
      rawOp: step,
    };

    const setQty = (rawQty: unknown) => {
      const staticVal = evalStaticNumber(rawQty);
      if (staticVal !== null) {
        node.qty = staticVal;
      } else if (rawQty !== undefined && rawQty !== null) {
        node.dynamicQty = true;
      }
    };

    if (verb === "give") {
      node.targetKind = "seat";
      const ref = normalizeSeatRef(a[0], ctx.seats, ctx.ownerSeat);
      if (ref) node.targetSeat = ref;
      if (typeof a[1] === "string") node.good = a[1];
      setQty(a[2]);
    } else if (verb === "take") {
      const ref = normalizeSeatRef(a[0], ctx.seats, ctx.ownerSeat);
      if (ref) {
        node.targetKind = "seat";
        node.targetSeat = ref;
      } else {
        node.targetKind = "market";
      }
      if (typeof a[1] === "string") node.good = a[1];
      setQty(a[2]);
    } else if (verb === "fill") {
      // BINDING R2 RULING: `fill` resolves an arrived peer request -> request tray, NEVER Castle!
      node.targetKind = "request_tray";
      if (typeof a[0] === "string") node.good = a[0];
      setQty(a[1]);
    } else if (verb === "deliver") {
      node.targetKind = "castle";
      node.targetSeat = "castle";
      if (typeof a[1] === "string") node.good = a[1];
      setQty(a[2]);
    } else if (verb === "sell") {
      node.targetKind = "harbor";
      node.targetSeat = "harbor";
      if (typeof a[1] === "string") node.good = a[1];
      setQty(a[2]);
    } else if (verb === "list") {
      node.targetKind = "market";
      if (typeof a[0] === "string") node.good = a[0];
      setQty(a[1]);
    } else if (verb === "build" || verb === "upgrade" || verb === "demolish") {
      node.targetKind = "self";
      node.targetSeat = ctx.ownerSeat;
      const role = parseBuildingRole(a[0]);
      if (role) node.targetRole = role;
    } else if (verb === "priority") {
      node.targetKind = "self";
      node.targetSeat = ctx.ownerSeat;
    } else if (verb === "wake" || verb === "sleep") {
      node.targetKind = "self";
      node.targetSeat = ctx.ownerSeat;
      if (typeof a[0] === "string" || typeof a[0] === "number") node.value = a[0];
    } else if (verb === "compute") {
      node.targetKind = "seat";
      const ref = normalizeSeatRef(a[0], ctx.seats, ctx.ownerSeat);
      if (ref) node.targetSeat = ref;
      node.good = "coin";
      setQty(a[1]);
    } else if (verb === "post") {
      node.targetKind = "board";
    } else if (verb === "tell" || verb === "send") {
      node.targetKind = "seat";
      const ref = normalizeSeatRef(a[0], ctx.seats, ctx.ownerSeat);
      if (ref) node.targetSeat = ref;
      if (verb === "send" && typeof a[2] === "string") node.good = a[2];
      if (verb === "send") setQty(a[3]);
    } else if (verb === "broadcast") {
      node.targetKind = "broadcast";
      // Binding R2 ruling: NO 6-recipient cap — include every other seat!
      node.targetSeats = ctx.seats.filter((s) => s !== ctx.ownerSeat);
    } else if (verb === "group_message") {
      node.targetKind = "broadcast";
      if (Array.isArray(a[0])) {
        const resolved: string[] = [];
        for (const r of a[0]) {
          const seat = normalizeSeatRef(r, ctx.seats, ctx.ownerSeat);
          if (seat && seat !== ctx.ownerSeat && !resolved.includes(seat)) resolved.push(seat);
        }
        node.targetSeats = resolved;
      }
    } else if (
      verb === "set_signal" ||
      verb === "add_signal" ||
      verb === "pulse" ||
      verb === "clear_signal" ||
      verb === "raise_flag" ||
      verb === "clear_flag" ||
      verb === "flag"
    ) {
      node.targetKind = "self";
      node.targetSeat = ctx.ownerSeat;
      if (typeof a[0] === "string") node.signalName = a[0];
      if (
        typeof a[1] === "number" ||
        typeof a[1] === "boolean" ||
        typeof a[1] === "string"
      ) {
        node.value = a[1];
      }
    }

    out.push(node);
  }
}

/** Count `(total, sealed)` nodes across a `PredicateNode` tree for honest `glyphCoverage` reporting. */
function countPredicateNodes(node: PredicateNode): { total: number; sealed: number } {
  if (node.kind === "and" || node.kind === "or") {
    let total = 1;
    let sealed = 0;
    for (const c of node.children) {
      const sub = countPredicateNodes(c);
      total += sub.total;
      sealed += sub.sealed;
    }
    return { total, sealed };
  }
  if (node.kind === "not") {
    const sub = countPredicateNodes(node.child);
    return { total: 1 + sub.total, sealed: sub.sealed };
  }
  if (node.kind === "sealed") {
    return { total: 1, sealed: 1 };
  }
  return { total: 1, sealed: 0 };
}

/** Compute deterministic fraction in `[0, 1]` of compiled circuit nodes represented by non-sealed glyphs. */
export function computeCircuitGlyphCoverage(
  trigger: PredicateNode,
  thenBranch: readonly PolicyOpNode[],
  elseBranch: readonly PolicyOpNode[],
): number {
  const pred = countPredicateNodes(trigger);
  let total = pred.total;
  let sealed = pred.sealed;
  for (const op of thenBranch) {
    total += 1;
    if (op.sealed) sealed += 1;
  }
  for (const op of elseBranch) {
    total += 1;
    if (op.sealed) sealed += 1;
  }
  if (total === 0) return 0;
  return Math.max(0, Math.min(1, (total - sealed) / total));
}

export interface CompilePolicyInput {
  ownerSeat: string;
  policyId: string;
  orderIndex: number;
  policy: Partial<MachinePolicy> | null | undefined;
  seats: readonly string[];
  paused: boolean;
  isLoop?: boolean;
  firingHistory?: number[];
}

/** Compile a raw `MachinePolicy` into a zero-text `PolicyCircuit` (evidence attached separately by `policy-evidence.ts`). */
export function compilePolicyCircuit(input: CompilePolicyInput): PolicyCircuit {
  const { ownerSeat, orderIndex, policy, seats, paused } = input;
  const policyId = normalizePolicyId(input.policyId || policy?.id || "");
  const ctx: CompileContext = { ownerSeat, seats };

  const hasRawStructure = Boolean(
    policy && (policy.when !== undefined || Array.isArray(policy.do) || Array.isArray(policy.else)),
  );

  const trigger: PredicateNode = hasRawStructure
    ? compilePredicate(policy?.when, ctx)
    : { kind: "sealed", reason: "legacy" };

  const thenBranch: PolicyOpNode[] = [];
  const elseBranch: PolicyOpNode[] = [];
  if (hasRawStructure) {
    compileStepsRecursive(policy?.do, ctx, thenBranch);
    compileStepsRecursive(policy?.else, ctx, elseBranch);
  }

  let importedFrom: PolicyCircuit["importedFrom"];
  if (policy?.import) {
    const authorRef =
      normalizeSeatRef(policy.import_author ?? policy.import.split("/")[0], seats, ownerSeat) ??
      (typeof policy.import_author === "string" ? policy.import_author : ownerSeat);
    importedFrom = {
      authorSeat: authorRef,
      entryRef: policy.import,
      ...(typeof policy.import_version === "number" ? { version: policy.import_version } : {}),
      ...(policy.import_broken ? { broken: true } : {}),
    };
  }

  // Detect self-looping policies when not explicitly provided (writes a signal read by its own trigger)
  let isLoop = Boolean(input.isLoop);
  if (!isLoop && (thenBranch.length > 0 || elseBranch.length > 0)) {
    const writtenSignals = new Set<string>();
    for (const op of [...thenBranch, ...elseBranch]) {
      if (op.signalName) writtenSignals.add(op.signalName);
    }
    if (writtenSignals.size > 0) {
      const readsOwn = (n: PredicateNode): boolean => {
        if (n.kind === "signal") return n.ownerSeat === ownerSeat && writtenSignals.has(n.signalName);
        if (n.kind === "not") return readsOwn(n.child);
        if (n.kind === "and" || n.kind === "or") return n.children.some(readsOwn);
        return false;
      };
      isLoop = readsOwn(trigger);
    }
  }

  const glyphCoverage = hasRawStructure
    ? computeCircuitGlyphCoverage(trigger, thenBranch, elseBranch)
    : 0;

  return {
    schemaVersion: 1,
    ownerSeat,
    policyId,
    version: typeof policy?.version === "number" && Number.isFinite(policy.version) ? policy.version : 1,
    orderIndex,
    trigger,
    thenBranch,
    elseBranch,
    ...(importedFrom ? { importedFrom } : {}),
    paused,
    ...(isLoop ? { isLoop: true } : {}),
    ...(!hasRawStructure ? { incompleteStructure: true } : {}),
    evidence: [],
    firingHistory: input.firingHistory ? [...input.firingHistory] : [],
    glyphCoverage,
  };
}

/** Map a `PolicyTargetKind` to legacy `PolicyActionItem.targetSeat` without misclassifying `fill` as `"castle"`. */
export function resolveLegacyTargetSeat(
  op: PolicyOpNode,
  ownerSeat: string,
): string | undefined {
  if (op.targetKind === "castle") return "castle";
  if (op.targetKind === "harbor") return "harbor";
  if (op.targetKind === "request_tray") return undefined; // NEVER "castle"!
  if (op.targetKind === "self") return ownerSeat;
  return op.targetSeat;
}
