// A program's expressions and steps in plain words, for the agent card and Advanced, Programs. Words only: nothing here
// evaluates an expression.

import { agentName as A } from "./names";
import type { MachinePolicy } from "./types";

const INFIX: Record<string, string> = { "<": "<", "<=": "≤", ">": ">", ">=": "≥", "==": "=", "!=": "≠", "+": "+",
  "-": "−", "*": "×", "//": "÷", "%": "mod" };
const NAMED: Record<string, string> = { coin: "its coin", cash: "its cash", debt: "its debt", workers: "its workers",
  free_workers: "its free workers", compute: "its credits", actions_left: "its actions left", hall_actions: "its guild hall actions",
  day: "the day", days: "the days in the game", days_left: "the days left", me: "itself", seat_count: "the number of agents",
  this_seat: "that agent", shortage: "the settlement's shortage", wealth: "the settlement's wealth", score: "the score",
  castle_level: "the castle's level", building_slots: "its free building slots", trader_open: "a trader is open" };

const grouped = (e: unknown) => Array.isArray(e) && typeof e[0] === "string" && (e[0] === "and" || e[0] === "or" || e[0] in INFIX);

function inner(e: unknown): string {
  const s = exprText(e);
  return grouped(e) ? `(${s})` : s;
}

function owner(x: unknown): string {
  if (typeof x === "string") return A(x.replace(/^@/, ""));
  return Array.isArray(x) && x[0] === "this_seat" ? "each agent" : inner(x);
}

/** An expression in words: ["and", ["sig", "Agent-2", "duty"], [">", ["stock", "bread"], 6]] reads
 *  "Agent-2's duty and its bread > 6". */
export function exprText(e: unknown): string {
  if (e === true) return "always";
  if (e === false) return "never";
  if (e === null || e === undefined) return "nothing";
  if (typeof e === "number") return String(e);
  if (typeof e === "string") return e;
  if (!Array.isArray(e) || !e.length) return JSON.stringify(e);
  const [op, ...a] = e as [unknown, ...unknown[]];
  if (typeof op !== "string") return e.map(exprText).join("; ");
  const sigName = (args: unknown[]) => args.length === 1 ? String(args[0]) : `${owner(args[0])}'s ${String(args[1])}`;
  switch (op) {
    case "and": return a.map(inner).join(" and ");
    case "or": return a.map(inner).join(" or ");
    case "not": return `not ${inner(a[0])}`;
    case "if": return `if ${exprText(a[0])} then ${exprText(a[1])} else ${exprText(a[2])}`;
    case "default": return `${inner(a[0])}, or ${inner(a[1])} if missing`;
    case "exists": return `${inner(a[0])} exists`;
    case "sig": return sigName(a);
    case "prev": return `yesterday's ${sigName(a)}`;
    case "rose": return `${sigName(a)} turned on`;
    case "sig_exists": return `${sigName(a)} exists`;
    case "stock": return `its ${exprText(a[0])}`;
    case "count_seats": return `the number of agents where ${exprText(a[0])}`;
    case "first_seat": return `the first agent where ${exprText(a[0])}`;
    case "first_order": return `the first order needing ${exprText(a[0])}`;
    case "order_needs": return `what ${exprText(a[0])} still needs${a[1] !== undefined ? ` of ${exprText(a[1])}` : ""}`;
    case "best_trader": return `the best trader for ${exprText(a[0])}`;
    case "best_listing": return `the best listing of ${exprText(a[0])}`;
    case "house_need": return `its houses' need of ${exprText(a[0])}`;
    case "settlement": return `the settlement's ${exprText(a[0])}`;
    case "min": case "max": return `the ${op === "min" ? "least" : "most"} of ${a.map(inner).join(", ")}`;
    case "abs": return `|${exprText(a[0])}|`;
  }
  if (op in INFIX) return a.length === 1 ? `${INFIX[op]}${inner(a[0])}` : a.map(inner).join(` ${INFIX[op]} `);
  if (op in NAMED && !a.length) return NAMED[op]!;
  return `${op.replace(/_/g, " ")}(${a.map(exprText).join(", ")})`;
}

/** One step of a policy in words: ["give", "Agent-1", "bread", 3] reads "give Agent-1 3 bread". */
export function stepText(step: unknown): string {
  if (!Array.isArray(step) || typeof step[0] !== "string") return exprText(step);
  const [verb, ...a] = step as [string, ...unknown[]];
  const t = exprText;
  switch (verb) {
    case "give": return `give ${owner(a[0])} ${t(a[2])} ${t(a[1])}`;
    case "take": return `take ${t(a[2])} ${t(a[1])} from ${owner(a[0])}`;
    case "deliver": return `deliver ${t(a[2])} ${t(a[1])} to ${t(a[0])}`;
    case "sell": return `sell ${t(a[2])} ${t(a[1])} to ${t(a[0])}`;
    case "fill": return `fill requests for ${t(a[0])}, up to ${t(a[1])}`;
    case "build": case "upgrade": case "demolish": return `${verb} ${t(a[0])}`;
    case "list": return `list ${t(a[0])} at ${t(a[1])}${a[2] !== undefined ? `, keeping ${t(a[2])}` : ""}`;
    case "priority": return "set its work order";
    case "post": return `post "${t(a[0])}"`;
    case "tell": return `tell ${owner(a[0])} "${t(a[1])}"`;
    case "send": return `send ${owner(a[0])} a ${t(a[1])} ${t(a[2])} message`;
    case "broadcast": return `tell everyone "${t(a[0])}"`;
    case "group_message": return `tell a group "${t(a[1])}"`;
    case "compute": return `send ${owner(a[0])} ${t(a[1])} credits`;
    case "set_signal": return `set ${t(a[0])} to ${t(a[1])}`;
    case "add_signal": return `add ${t(a[1])} to ${t(a[0])}`;
    case "pulse": return `pulse ${t(a[0])}`;
    case "clear_signal": return `clear ${t(a[0])}`;
    case "wake": return `wake${a[0] !== undefined ? ` at ${t(a[0])} effort` : ""}`;
    case "sleep": return `sleep until ${a[0] !== undefined && a[0] !== "wake_policy" ? `day ${t(a[0])}` : "its wake policy"}`;
    case "raise_flag": return `raise the flag ${t(a[0])}`;
    case "clear_flag": return `clear the flag ${t(a[0])}`;
    case "flag": return `set the flag ${t(a[0])} to ${t(a[1])}`;
  }
  return `${verb.replace(/_/g, " ")} ${a.map(t).join(" ")}`;
}

/** A policy in words: when, do and else. */
export function policyWords(p: Pick<MachinePolicy, "when" | "do" | "else">) {
  const steps = (s: unknown[] | undefined) => (s ?? []).map(stepText).join("; ");
  return { when: exprText(p.when), do: steps(p.do) || "nothing", else: steps(p.else) };
}

/** A settled signal value in words. */
export function valueText(v: unknown): string {
  if (v === true) return "on";
  if (v === false) return "off";
  if (v === null || v === undefined) return "–";
  return typeof v === "number" ? String(v) : JSON.stringify(v);
}
