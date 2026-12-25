"""E10 policy language: typed prefix-list JSON expressions, iterative validation, and deterministic metered evaluation.

Everything here is pure and deterministic. Validation and evaluation use explicit stacks (no Python recursion), so
deeply nested replies can never trigger RecursionError. Arithmetic results are bounded to IEEE-754 safe integers
(`INT_BOUND = 2^53 - 1`) to protect JSON/SQLite/viewer interchange against exponential counter blowup.

The settlement's daily evaluation budget (`NODE_BUDGET_PER_DAY`, divided evenly among the seats in the game via
`seat_node_budget`) is measured on this machine by `tools/bench_machines.py` so worst-case full-day policy evaluation
stays around 500 ms/day at any seat count and keeps audit replay fast.
"""

from bisect import bisect_left
import json
import re
from dataclasses import dataclass, field
from collections import deque
from copy import deepcopy

from . import automation as A
from . import rules as R
from . import traders as T

# Technical serialization bound (JavaScript Number.MAX_SAFE_INTEGER): protects JSON and viewer interchange.
INT_BOUND = (1 << 53) - 1

# Measured on this machine via `tools/bench_machines.py` on the FULL engine path (open_day + SCC signal graph +
# resolve_day + policies + tracing + JSON serialization):
#   - 500 ms/day target (~260k nodes/s full path) -> 130,000 total nodes/day divided evenly among the N seats:
#     6,500 nodes/seat at N=20, 26,000 nodes/seat at N=5 (4x as much).
NODE_BUDGET_PER_DAY = 130_000
MAX_EXPR_NODES = NODE_BUDGET_PER_DAY


def seat_node_budget(state_or_n):
    """Per-seat daily evaluation node budget: `NODE_BUDGET_PER_DAY // N` (at least 1)."""
    n = len(state_or_n["seats"]) if isinstance(state_or_n, dict) else int(state_or_n)
    return max(1, NODE_BUDGET_PER_DAY // max(1, n))


# E10 in-turn machine lookup pricing: first 2 agent machines inspected in a wake are free,
# then 1 credit per additional agent machine inspected in that wake.
FREE_LOOKUPS_PER_WAKE = 2
LOOKUP_COST = 1


def normalize_lookup_targets(targets):
    """Deduplicate non-empty target seat names in one lookup step while preserving order."""
    out, seen = [], set()
    for raw in targets:
        if not isinstance(raw, str):
            continue
        cleaned = raw.strip()
        key = cleaned.lstrip("@").casefold()
        if key and key not in seen:
            seen.add(key)
            out.append(cleaned)
    return out


def lookup_targets(state, reader, targets):
    """The machines one lookup step actually inspects: known seats other than the reader, in canonical spelling,
    each once. Unknown names and the reader's own seat (already in its wake) are shown as such and never priced."""
    if not valid_lookup_targets(targets):
        return []
    seat_map = {s.casefold(): s for s in state["seats"]}
    out = []
    for raw in normalize_lookup_targets(targets):
        seat = seat_map.get(raw.lstrip("@").casefold())
        if seat is not None and seat != reader and seat not in out:
            out.append(seat)
    return out


def valid_lookup_targets(targets):
    return (isinstance(targets, list) and bool(targets)
            and all(isinstance(target, str) and target.strip() for target in targets))


def lookup_step_cost(already_read, step_targets):
    """Compute credits owed for one lookup step given `already_read` machine reads already done in this wake."""
    n = len(normalize_lookup_targets(step_targets))
    paid_before = max(0, already_read - FREE_LOOKUPS_PER_WAKE)
    paid_after = max(0, already_read + n - FREE_LOOKUPS_PER_WAKE)
    return (paid_after - paid_before) * LOOKUP_COST


def check_lookup(state, seat, raw, reads, credits):
    """Return the step's targets, cost and refusal, if any."""
    targets = lookup_targets(state, seat, raw)
    if not targets:
        return targets, 0, ('"read" must list one or more other agents by name '
                            f'(got {json.dumps(raw)[:80]})')
    cost = lookup_step_cost(reads, targets)
    refusal = (f"not enough compute credits (first {FREE_LOOKUPS_PER_WAKE} machine lookups per wake are free, "
               f"then {LOOKUP_COST} credit per additional machine)") if cost > credits else ""
    return targets, cost, refusal


def lookup_total_cost(steps_targets):
    """Total compute credits owed across all completed lookup steps in one wake."""
    total_reads = sum(len(normalize_lookup_targets(step)) for step in steps_targets)
    return max(0, total_reads - FREE_LOOKUPS_PER_WAKE) * LOOKUP_COST

MISSING = object()            # sentinel for a missing/deleted signal reference (3-valued Kleene propagation)


class InvalidExpr(Exception):
    """Static validation error in an expression."""


class BudgetExceeded(Exception):
    """Seat exceeded its per-day evaluation node budget."""


class EvalError(Exception):
    """Deterministic runtime evaluation error (e.g. division by zero, type mismatch, integer overflow)."""


class InvalidMachine(Exception):
    """Validation error in a signal or policy machine definition/patch."""


class InvalidWrite(Exception):
    """Refused write to a signal (not owner, not writable, bad type, or overflow)."""


SIGNAL_KINDS = ("computed", "latch", "pulse", "counter")
SIG_NAME_RE = re.compile(r"[A-Za-z0-9_-]{1,120}")
SIG_ID_RE = re.compile(r"s([1-9][0-9]*)")
POLICY_ID_RE = re.compile(r"p([1-9][0-9]*)")

ECON_VERBS = {"build", "upgrade", "demolish", "give", "take", "deliver", "sell", "fill"}
MARKET_FREE_VERBS = frozenset({"give", "take", "fill"})
POLICY_ACTION_ARITY = {
    # economic actions (spend 1 action slot)
    "build": (1, 1),
    "upgrade": (1, 1),
    "demolish": (1, 1),
    "give": (3, 3),
    "take": (3, 3),
    "deliver": (3, 3),
    "sell": (3, 3),
    "fill": (2, 2),
    # free / coordination / signal / wake-sleep actions (0 action slots)
    "list": (2, 3),
    "priority": (1, 1),
    "flag": (2, 2),
    "raise_flag": (1, 1),
    "clear_flag": (1, 1),
    "send": (4, 4),
    "tell": (2, 2),
    "broadcast": (1, 1),
    "group_message": (2, 2),
    "post": (1, 1),
    "compute": (2, 2),
    "set_signal": (2, 2),
    "add_signal": (2, 2),
    "pulse": (1, 1),
    "clear_signal": (1, 1),
    "wake": (0, 1),
    "sleep": (0, 1),
}
PROGRAM_VERBS = {"if", "for", "while", "let", "try", "break", "return"}
FOR_SOURCES = {
    "range": (1, 1),
    "buildings": (1, 2),
    "orders": (1, 1),
    "agents": (1, 1),
    "listings": (1, 1),
}


# Operator arity table: op -> (min_args, max_args or None for variadic)
OPS = {
    # logic & control
    "and": (1, None),
    "or": (1, None),
    "not": (1, 1),
    "if": (3, 3),
    "exists": (1, 1),
    "default": (2, 2),
    # comparisons
    "<": (2, 2),
    "<=": (2, 2),
    ">": (2, 2),
    ">=": (2, 2),
    "==": (2, 2),
    "!=": (2, 2),
    # arithmetic
    "+": (2, None),
    "-": (1, 2),
    "*": (2, None),
    "//": (2, 2),
    "%": (2, 2),
    "min": (1, None),
    "max": (1, None),
    "abs": (1, 1),
    "clamp": (3, 3),
    # time & identity
    "day": (0, 0),
    "days": (0, 0),
    "days_left": (0, 0),
    "me": (0, 0),
    "seat_count": (0, 0),
    "this_seat": (0, 0),
    # own state
    "stock": (1, 1),
    "coin": (0, 0),
    "cash": (0, 0),
    "debt": (0, 0),
    "workers": (0, 0),
    "free_workers": (0, 0),
    "actions_left": (0, 0),
    "hall_actions": (0, 0),
    "compute": (0, 0),
    "house_need": (1, 1),
    "reserve": (1, 1),
    "count": (1, 2),
    "count_ge": (2, 2),
    "pending": (1, 1),
    "building_slots": (0, 0),
    "can_afford": (1, 2),
    # settlement totals
    "settlement": (1, 1),
    "shortage": (0, 0),
    "wealth": (0, 0),
    "score": (0, 0),
    # castle & monuments
    "castle_level": (0, 0),
    "castle_needs": (1, 1),
    "monument": (1, 1),
    "monument_count": (1, 1),
    "project_needs": (2, 2),
    "project_contributors": (1, 1),
    "project_contributed": (1, 2),
    # listings
    "listing": (2, 2),
    "best_listing": (1, 1),
    "listing_avail": (1, 1),
    # castle orders
    "first_order": (1, 1),
    "order_needs": (1, 2),
    "order_deadline": (1, 1),
    # traders
    "trader_open": (0, 1),
    "best_trader": (1, 1),
    "trader_price": (1, 2),
    "trader_avail": (1, 2),
    "trader_announced": (1, 1),
    "trader_opens_in": (1, 1),
    # flags
    "flag": (2, 2),
    # messages / inbox (private to evaluating seat)
    "has_request": (2, 2),
    "request_qty": (2, 2),
    "request_from": (1, 1),
    "inbox": (2, 2),
    "inbox_from": (3, 3),
    # signals (own or cross-agent)
    "sig": (1, 2),
    "prev": (1, 2),
    "rose": (1, 2),
    "sig_exists": (1, 2),
    # your program's refused firings (yesterday and earlier; the owner, 2026-11-24), optionally of one reason
    "refused": (2, 3),
    "refused_all": (1, 2),
    # seat selectors
    "first_seat": (1, 1),
    "count_seats": (1, 1),
    # policy firing variables
    "var": (1, 1),
}

_SHORT_CIRCUIT = {"and", "or", "if", "default"}
_SEAT_LOOPS = {"first_seat", "count_seats"}
_SIGNAL_READS = {"sig", "prev", "rose", "sig_exists"}
_CURRENT_SIGNAL_READS = {"sig", "rose"}
_GOOD_ARG_POS = {
    "stock": 0, "house_need": 0, "reserve": 0, "settlement": 0, "castle_needs": 0, "project_needs": 1,
    "listing": 1, "best_listing": 0, "listing_avail": 0,
    "first_order": 0, "best_trader": 0, "trader_announced": 0, "trader_opens_in": 0,
    "has_request": 1, "request_qty": 1, "request_from": 0, "inbox": 1, "inbox_from": 2,
}
_BTYPE_OPS = {"count", "count_ge", "pending", "can_afford"}
_MONUMENT_OPS = frozenset({"monument", "monument_count", "project_needs", "project_contributors", "project_contributed"})
_VALID_GOODS = set(R.TRADABLE)
_VALID_TAGS = set(A.TAGS)
_VALID_FLAGS = A.flag_vocabulary()
_NUM_RE = re.compile(r"\d+")


def _is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def _check_int(v, op):
    if not _is_int(v):
        raise EvalError(f"{op}: expected integer, got {type(v).__name__}")
    return v


def _check_bool(v, op):
    if not isinstance(v, bool):
        raise EvalError(f"{op}: expected boolean, got {type(v).__name__}")
    return v


def _check_str(v, op):
    if not isinstance(v, str):
        raise EvalError(f"{op}: expected string, got {type(v).__name__}")
    return v


def _bound(v, op):
    if v < -INT_BOUND or v > INT_BOUND:
        raise EvalError(f"{op}: integer {v} exceeds serialization bound +/-{INT_BOUND}")
    return v


def _copy_json(value):
    """Iterative deep copy for plain JSON containers (avoids Python recursion limits on deep expressions)."""
    kind = type(value)
    if kind is str or kind is int or kind is bool or value is None:
        return value
    if kind is dict:
        root = {}
        stack = [(root, value)]
    elif kind is list:
        root = [None] * len(value)
        stack = [(root, value)]
    else:
        return deepcopy(value)
    while stack:
        dst, src = stack.pop()
        if type(src) is dict:
            for k, v in src.items():
                vk = type(v)
                if vk is str or vk is int or vk is bool or v is None:
                    dst[k] = v
                elif vk is dict:
                    child = {}
                    dst[k] = child
                    stack.append((child, v))
                elif vk is list:
                    child = [None] * len(v)
                    dst[k] = child
                    stack.append((child, v))
                else:
                    dst[k] = deepcopy(v)
        else:
            for i, v in enumerate(src):
                vk = type(v)
                if vk is str or vk is int or vk is bool or v is None:
                    dst[i] = v
                elif vk is dict:
                    child = {}
                    dst[i] = child
                    stack.append((child, v))
                elif vk is list:
                    child = [None] * len(v)
                    dst[i] = child
                    stack.append((child, v))
                else:
                    dst[i] = deepcopy(v)
    return root


def _valid_goods(switches=None):
    return set(R.tradable_for(switches))


def _building_types(switches=None):
    types = set(R.TYPES)
    if (switches or {}).get("guild_halls"):
        types.add(R.GUILD_HALL)
    if (switches or {}).get("castle"):
        types.add(R.WINERY)
    return types


def validate_expr(expr, switches=None, max_nodes=None, charge=None, defined_vars=None, allow_this_seat=False):
    """Iteratively validate an expression AST. Returns the total node count or raises InvalidExpr."""
    limit = MAX_EXPR_NODES if max_nodes is None else max_nodes
    castle_on = bool((switches or {}).get("castle"))
    btypes = _building_types(switches)
    vgoods = _valid_goods(switches)
    vflags = A.flag_vocabulary(switches)
    stack = [("node", expr)]
    nodes = 0
    loop_depth = 1 if allow_this_seat else 0
    while stack:
        tag, item = stack.pop()
        if tag == "exit_loop":
            loop_depth -= 1
            continue
        if charge:
            charge(1)
        nodes += 1
        if nodes > limit:
            raise InvalidExpr(f"expression exceeds {limit} nodes")
        if item is None or isinstance(item, bool):
            continue
        if _is_int(item):
            if item < -INT_BOUND or item > INT_BOUND:
                raise InvalidExpr(f"integer literal {item} exceeds serialization bound +/-{INT_BOUND}")
            continue
        if isinstance(item, str):
            continue
        if not isinstance(item, list):
            raise InvalidExpr(f"unsupported expression value of type {type(item).__name__}")
        if not item or not isinstance(item[0], str):
            raise InvalidExpr("expression list must start with an operator name")
        op = item[0]
        arity = OPS.get(op)
        if arity is None or (op in _MONUMENT_OPS and not castle_on):
            raise InvalidExpr(f"unknown operator {op!r}")
        args = item[1:]
        lo, hi = arity
        if len(args) < lo or (hi is not None and len(args) > hi):
            span = f"{lo}" if hi == lo else f"at least {lo}" if hi is None else f"{lo} to {hi}"
            raise InvalidExpr(f"{op} takes {span} argument(s), got {len(args)}")
        if op == "this_seat" and loop_depth == 0:
            raise InvalidExpr("this_seat can only be used inside first_seat, count_seats or agents")
        if op == "var":
            vname = args[0]
            if not isinstance(vname, str) or not vname.strip():
                raise InvalidExpr("var needs a non-empty literal variable name")
            if defined_vars is None:
                raise InvalidExpr(f"var {vname!r} can only be used in policy do/else steps (not in signals, when, or signal writes)")
            if vname not in defined_vars:
                raise InvalidExpr(f"var {vname!r} is read before it is set")
            continue
        allowed_seat_exprs = (["this_seat"], ["me"]) if castle_on else (["this_seat"],)
        if op in _SIGNAL_READS and (not isinstance(args[-1], str)
                                   or (len(args) == 2 and not isinstance(args[0], str)
                                       and args[0] not in allowed_seat_exprs)):
            seat_hint = 'a literal seat, ["me"] or ["this_seat"]' if castle_on else 'a literal seat or ["this_seat"]'
            raise InvalidExpr(f'{op} needs a literal signal ID or name and {seat_hint}. '
                              f'Put if around the reads, e.g. ["if", condition, ["{op}", "a"], ["{op}", "b"]]')
        # Fast-fail checks on literal string arguments
        gpos = _GOOD_ARG_POS.get(op)
        if gpos is not None and isinstance(args[gpos], str) and args[gpos] not in vgoods:
            raise InvalidExpr(f"{op}: unknown good {args[gpos]!r}")
        if op in ("order_needs", "trader_price", "trader_avail"):
            garg = args[0] if len(args) == 1 else args[1]
            if isinstance(garg, str) and garg not in vgoods:
                raise InvalidExpr(f"{op}: unknown good {garg!r}")
        if op == "trader_open" and len(args) == 1 and isinstance(args[0], str) and args[0] not in vgoods:
            raise InvalidExpr(f"{op}: unknown good {args[0]!r}")
        if op in ("monument", "monument_count", "project_needs", "project_contributors"):
            if isinstance(args[0], str) and args[0] not in R.MONUMENTS:
                raise InvalidExpr(f"{op}: unknown monument {args[0]!r}")
        if op == "project_contributed":
            karg = args[0] if len(args) == 1 else args[1]
            if isinstance(karg, str) and karg not in R.MONUMENTS:
                raise InvalidExpr(f"{op}: unknown monument {karg!r}")
        if op in _BTYPE_OPS and isinstance(args[0], str) and args[0] not in btypes:
            raise InvalidExpr(f"{op}: unknown building type {args[0]!r}")
        if op == "flag" and isinstance(args[1], str) and args[1] not in vflags:
            raise InvalidExpr(f"{op}: unknown flag {args[1]!r}")
        if op == "inbox" and isinstance(args[0], str) and args[0] not in _VALID_TAGS:
            raise InvalidExpr(f"{op}: unknown tag {args[0]!r}")
        if op == "inbox_from" and isinstance(args[1], str) and args[1] not in _VALID_TAGS:
            raise InvalidExpr(f"{op}: unknown tag {args[1]!r}")
        if op in ("refused", "refused_all"):
            days_arg, why = (args[1], args[2:]) if op == "refused" else (args[0], args[1:])
            if _is_int(days_arg) and days_arg < 1:
                raise InvalidExpr(f"{op}: days must be at least 1")
            if why and why[0] not in REFUSAL_REASONS:
                raise InvalidExpr(f"{op}: the reason must be one of {', '.join(map(json.dumps, REFUSAL_REASONS))} "
                                  f"as literal text, got {_short(why[0])}")
        if op in _SEAT_LOOPS:
            loop_depth += 1
            stack.append(("exit_loop", None))
        for arg in reversed(args):
            stack.append(("node", arg))
    return nodes


# ---------------------------------------------------------------- static types (checked at save)
# The evaluator's own checks, stated ahead of time (the owner, 2026-11-24). A value is one of four types; an
# expression's type is the set of types it can give. A save is refused only when an argument's possible types and the
# types its operator accepts never meet: then the step fails every time it runs with a value. A missing or broken
# signal is not a type (it propagates as missing, which the evaluator never type-checks), so it never refuses a save.

T_BOOL, T_INT, T_STR, T_NULL = "boolean", "integer", "string", "null"
_TYPE_ORDER = (T_BOOL, T_INT, T_STR, T_NULL)
ANY_TYPE = frozenset(_TYPE_ORDER)
_TB, _TI, _TS = frozenset({T_BOOL}), frozenset({T_INT}), frozenset({T_STR})
_TSN = frozenset({T_STR, T_NULL})
_TBI = frozenset({T_BOOL, T_INT})              # what a computed signal holds when it is not broken
_ONE_GOOD = ((_TS,), None)
# op -> (accepted types per argument position, accepted types for any further arguments, result types)
_OP_TYPES = {
    "and": ((), _TB, _TB), "or": ((), _TB, _TB), "not": ((_TB,), None, _TB), "exists": ((ANY_TYPE,), None, _TB),
    "<": ((_TI, _TI), None, _TB), "<=": ((_TI, _TI), None, _TB), ">": ((_TI, _TI), None, _TB),
    ">=": ((_TI, _TI), None, _TB), "==": ((ANY_TYPE, ANY_TYPE), None, _TB), "!=": ((ANY_TYPE, ANY_TYPE), None, _TB),
    **{op: ((), _TI, _TI) for op in ("+", "-", "*", "//", "%", "min", "max", "abs", "clamp")},
    **{op: ((), None, _TI) for op in ("day", "days", "days_left", "seat_count", "coin", "cash", "debt", "workers",
                                     "free_workers", "actions_left", "hall_actions", "compute", "building_slots",
                                     "shortage", "wealth", "score", "castle_level")},
    "me": ((), None, _TS), "this_seat": ((), None, _TS),
    **{op: (*_ONE_GOOD, _TI) for op in ("stock", "house_need", "reserve", "settlement", "castle_needs", "pending",
                                        "listing_avail", "trader_opens_in")},
    **{op: (*_ONE_GOOD, _TSN) for op in ("best_listing", "first_order", "best_trader", "request_from")},
    **{op: (*_ONE_GOOD, _TB) for op in ("trader_open", "trader_announced")},
    "count": ((_TS, _TI), None, _TI), "count_ge": ((_TS, _TI), None, _TI), "can_afford": ((_TS, _TI), None, _TB),
    "monument": ((_TS,), None, _TB), "monument_count": ((_TS,), None, _TI), "project_needs": ((_TS, _TS), None, _TI),
    "project_contributors": ((_TS,), None, _TI),
    "listing": ((_TSN, _TS), None, _TI), "order_deadline": ((_TSN,), None, _TI),
    "flag": ((_TSN, _TS), None, _TB), "has_request": ((_TSN, _TS), None, _TB), "request_qty": ((_TSN, _TS), None, _TI),
    "inbox": ((_TS, _TS), None, _TI), "inbox_from": ((_TSN, _TS, _TS), None, _TI),
    "first_seat": ((_TB,), None, _TSN), "count_seats": ((_TB,), None, _TI),
    "refused": ((_TS, _TI, _TS), None, _TI), "refused_all": ((_TI, _TS), None, _TI),
}
_ORDER_OR_VISIT = {"order_needs", "trader_price", "trader_avail"}     # (good) or (order/visit or null, good)
# Policy action arguments, as the policy runner checks them (priority, flag names and signal refs are literals).
_ACTION_TYPES = {
    "build": (_TS,), "upgrade": (_TS,), "demolish": (_TS,), "give": (_TS, _TS, _TI), "take": (_TS, _TS, _TI),
    "deliver": (_TS, _TS, _TI), "sell": (_TS, _TS, _TI), "fill": (_TS, _TI), "list": (_TS, _TI, _TI),
    "send": (_TS, _TS, _TS, _TI), "tell": (_TS, _TS), "broadcast": (_TS,), "post": (_TS,), "compute": (_TS, _TI),
    "wake": (_TS,), "sleep": (frozenset({T_STR, T_INT}),),
}


def type_words(types):
    words = {T_BOOL: "a boolean", T_INT: "an integer", T_STR: "a string", T_NULL: "null"}
    return " or ".join(words[t] for t in _TYPE_ORDER if t in types)


def _short(expr):
    text = json.dumps(expr, separators=(",", ":"))
    return text if len(text) <= 60 else text[:57] + "..."


def _literal_type(v):
    return _TB if isinstance(v, bool) else _TI if _is_int(v) else _TS if isinstance(v, str) else frozenset({T_NULL})


def _check_arg(op, i, arg, found, accepted):
    if not found & accepted:
        raise InvalidExpr(f"{op}: argument {i + 1} must be {type_words(accepted)}, but {_short(arg)} gives "
                          f"{type_words(found)}")


def infer_type(expr, read, charge=None, var_types=None):
    """The set of types `expr` can give, or InvalidExpr naming the operator whose argument can never have a type it
    accepts. `read(op, args)` gives the types of a signal read. Run after validate_expr (the shape is known good)."""
    stack, out = [(expr, False)], []
    while stack:
        node, done = stack.pop()
        if not done:
            if charge:
                charge(1)
            if not isinstance(node, list):
                out.append(_literal_type(node))
                continue
            if node[0] in _SIGNAL_READS:
                out.append(read(node[0], node[1:]))
                continue
            if node[0] == "var":
                vname = node[1]
                if var_types is None or vname not in var_types:
                    raise InvalidExpr(f"var {vname!r} is read before it is set")
                out.append(var_types[vname])
                continue
            stack.append((node, True))
            stack.extend((arg, False) for arg in reversed(node[1:]))
            continue
        op, args = node[0], node[1:]
        found = out[len(out) - len(args):]
        del out[len(out) - len(args):]
        if op == "if":
            _check_arg(op, 0, args[0], found[0], _TB)
            out.append(found[1] | found[2])
            continue
        if op == "default":
            out.append((found[0] - {T_NULL}) | found[1])
            continue
        if op in _ORDER_OR_VISIT:
            fixed, rest, result = ((_TS,) if len(args) == 1 else (_TSN, _TS)), None, _TI
        elif op == "project_contributed":
            fixed, rest, result = ((_TS,) if len(args) == 1 else (_TSN, _TS)), None, _TB
        else:
            fixed, rest, result = _OP_TYPES[op]
        for i, (arg, types) in enumerate(zip(args, found)):
            _check_arg(op, i, arg, types, fixed[i] if i < len(fixed) else rest)
        out.append(result)
    return out[0]


class _TypeEnv:
    """Signal read types for one agent's save: its own signals as they will be tomorrow, bare author reads in
    imported items from the author's committed (or staged) definitions, and explicit cross-agent reads as
    boolean-or-integer so cross-agent checks never depend on random turn order while still catching string errors."""

    MAX_DEPTH = 40           # computed signals read through computed signals; deeper reads count as boolean/integer

    def __init__(self, state, seat, own_signals, own_ids=None, charge=None, machines=None):
        self.state, self.seat, self.charge = state, seat, charge
        self.seat_map = {s.casefold(): s for s in state["seats"]}
        self.own_signals = own_signals
        self.own_ids = own_ids if own_ids is not None else {sig["name"]: sid for sid, sig in own_signals.items()}
        self.machines = machines
        self._other_ids = {}
        self.memo, self.active, self.depth = {}, set(), 0

    def _signals_of(self, owner):
        if owner == self.seat:
            return self.own_signals, self.own_ids
        if self.machines is not None:
            sigs = self.machines[owner]["signals"]
        else:
            sigs = self.state["seat"][owner]["auto"]["machine"]["signals"]
        ids = self._other_ids.get(owner)
        if ids is None:
            ids = {sig["name"]: sid for sid, sig in sigs.items()}
            self._other_ids[owner] = ids
        return sigs, ids

    def reader(self, default_seat, eval_seat=None):
        me = self.seat if eval_seat is None else eval_seat

        def read(op, args):
            if op in ("rose", "sig_exists"):
                return _TB
            is_bare = False
            if len(args) == 2:
                if args[0] == ["me"]:
                    owner, name = me, args[1]
                elif not isinstance(args[0], str):
                    return _TBI                     # ["this_seat"]: any agent's signal holds a boolean or integer
                else:
                    owner, name = args
            else:
                if "/" in args[0]:
                    owner, name = args[0].split("/", 1)
                else:
                    owner, name = default_seat, args[0]
                    is_bare = True
            return self.signal(owner, name, op, eval_seat=me, default_seat=default_seat, is_bare=is_bare)
        return read

    def signal(self, owner_raw, name, op, eval_seat=None, default_seat=None, is_bare=False):
        me = self.seat if eval_seat is None else eval_seat
        owner = self.seat_map.get(owner_raw.strip().lstrip("@").casefold())
        if owner is None:
            return ANY_TYPE                         # unknown seat: reads as missing, never a type error
        if owner != self.seat and owner != me and not (is_bare and owner == default_seat):
            return _TBI                             # explicit cross-agent read: bool or int, independent of turn order
        sigs, ids = self._signals_of(owner)
        sid = name if name in sigs else ids.get(name)
        if sid is None:
            return ANY_TYPE                         # missing signal: reads as missing, never a type error
        sig = sigs[sid]
        if sig.get("import_broken"):
            return ANY_TYPE
        kind = sig["kind"]
        if kind in ("latch", "pulse"):
            return _TB
        if kind == "counter":
            return _TI
        if op == "prev":
            return _TBI                             # a new computed signal's first prev is false
        return self.computed(owner, sid, sig)

    def computed(self, owner, sid, sig):
        key = (owner, sid)
        if key in self.memo:
            return self.memo[key]
        if key in self.active or self.depth >= self.MAX_DEPTH:
            return _TBI
        self.active.add(key)
        self.depth += 1
        try:
            types = infer_type(sig["expr"], self.reader(sig.get("import_author") or owner, eval_seat=owner),
                               self.charge) & _TBI
        except InvalidExpr:
            types = frozenset()
        finally:
            self.active.discard(key)
            self.depth -= 1
        self.memo[key] = types or ANY_TYPE          # an always-broken signal reads as missing
        return self.memo[key]


def _check_author_deps(state, seat, author, exprs, entry, label, own_signals=None, machines=None):
    """Verify every required author signal read (sig/prev/rose, directly or through author's computed signals)
    exists and is not a broken import. Raises InvalidMachine naming `label` and the missing/broken signal."""
    seat_map = {s.casefold(): s for s in state["seats"]}
    sig_cache = {}

    def signals_of(owner):
        cached = sig_cache.get(owner)
        if cached is not None:
            return cached
        if owner == seat and own_signals is not None:
            sigs = own_signals
        elif machines is not None:
            sigs = machines[owner]["signals"]
        else:
            sigs = state["seat"][owner]["auto"]["machine"]["signals"]
        ids = {sig["name"]: sid for sid, sig in sigs.items()}
        sig_cache[owner] = (sigs, ids)
        return sigs, ids

    visited = set()
    work = [(e, seat, author, author) for e in exprs]
    while work:
        root_expr, cur_eval, cur_default, target_owner = work.pop()
        estack = [root_expr]
        while estack:
            node = estack.pop()
            if not isinstance(node, list) or not node:
                continue
            op, args = node[0], node[1:]
            if op in ("sig", "prev", "rose") and args and isinstance(args[-1], str):
                name = args[-1]
                dep_owner = None
                if len(args) == 1:
                    if "/" in name:
                        raw_o, name = name.split("/", 1)
                        resolved = seat_map.get(raw_o.strip().lstrip("@").casefold())
                        if resolved == target_owner:
                            dep_owner = resolved
                    else:
                        dep_owner = cur_default
                elif args[0] == ["me"]:
                    if cur_eval != seat:
                        dep_owner = cur_eval
                elif isinstance(args[0], str):
                    resolved = seat_map.get(args[0].strip().lstrip("@").casefold())
                    if resolved == target_owner:
                        dep_owner = resolved
                if dep_owner is not None:
                    sigs, ids = signals_of(dep_owner)
                    sid = name if name in sigs else ids.get(name)
                    if sid is None:
                        raise InvalidMachine(f"{label}: author signal {dep_owner}/{name} is missing")
                    dep_sig = sigs[sid]
                    if dep_sig.get("import_broken"):
                        raise InvalidMachine(f"{label}: author signal {dep_owner}/{dep_sig['name']} is broken")
                    key = (dep_owner, sid)
                    if dep_sig["kind"] == "computed" and key not in visited:
                        visited.add(key)
                        nxt_default = dep_sig.get("import_author") or dep_owner
                        work.append((dep_sig["expr"], dep_owner, nxt_default, nxt_default))
            estack.extend(arg for arg in reversed(args) if isinstance(arg, list))


def _own_ref(raw_owner, seat):
    return isinstance(raw_owner, str) and raw_owner.strip().lstrip("@").casefold() == seat.casefold()


def check_types(state, seat, changes, charge=None):
    """Refuse a save whose new or changed signals and policies, or own ones that read or write a signal this save
    changes (directly or through other own computed signals), hold a step that can never get a value of the type it
    needs or writes a signal incompatibly. Raises InvalidMachine with the first reason and the count of the others."""
    m = state["seat"][seat]["auto"]["machine"]
    pending = {**(m["pending_patch"] or {}), **changes}
    view_m = {**m, "signals": dict(m["signals"]), "policies": dict(m["policies"]),
              "policy_order": list(m["policy_order"])}
    view = {"seat": {seat: {"auto": {"machine": view_m}}}}
    if pending.get("signals"):
        apply_signal_patch(view, seat, pending["signals"])
    if pending.get("policies"):
        apply_policies_patch(view, seat, pending["policies"])
    signals, policies = view_m["signals"], view_m["policies"]
    sig_ids = {sig["name"]: sid for sid, sig in signals.items()}
    pol_ids = {p["name"]: pid for pid, p in policies.items()}
    sig_sets = (changes.get("signals") or {}).get("set", ())
    pol_sets = (changes.get("policies") or {}).get("set", ())
    saved_sigs = ({sig_ids[item["name"]] for item in sig_sets if item["name"] in sig_ids}
                  | {item["target"] for item in sig_sets if item["target"] in signals})
    saved_pols = ({pol_ids[item["name"]] for item in pol_sets if item["name"] in pol_ids}
                  | {item["target"] for item in pol_sets if item["target"] in policies})
    removed_sigs = set((changes.get("signals") or {}).get("remove", ()))
    removed_names = ({m["signals"][sid]["name"] for sid in removed_sigs if sid in m["signals"]}
                     | removed_sigs)
    _check_types_on(state, seat, view_m, saved_sigs, saved_pols, removed_names, charge)


def _check_types_on(state, seat, view_m, saved_sigs, saved_pols, removed_names=(), charge=None):
    """Type-check `saved_sigs` and `saved_pols` (plus own signals/policies affected by them) on `view_m`."""
    used = 0
    signals, policies = view_m["signals"], view_m["policies"]
    step_count = sum(_count_steps(pol[b]) for pol in policies.values() for b in ("do", "else"))
    exprs = (sum(sig["kind"] == "computed" for sig in signals.values()) + len(policies)
             + sum(len(_step_exprs(step)) for pol in policies.values() for b in ("do", "else") for step in pol[b]))
    limit = max(1, (len(signals) + len(policies) + step_count + exprs) * (3 + 3 * seat_node_budget(state)))

    def bill(n):
        nonlocal used
        if charge:
            charge(n)
        used += n
        if used > limit:
            raise InvalidMachine(f"save check exceeded its type-check allowance of {limit:,} nodes")

    sig_ids = {sig["name"]: sid for sid, sig in signals.items()}
    removed_names = set(removed_names)

    def own_target(raw_owner, name):
        if not _own_ref(raw_owner, seat):
            return None
        return name if name in signals else sig_ids.get(name)

    def own_reads(exprs_list, default_seat=seat):
        out = set()
        for e in exprs_list:
            for o, n in signal_references(e, default_seat, {"sig", "prev"}, charge=bill, me_seat=seat):
                sid = own_target(o, n)
                if sid is not None:
                    out.add(sid)
        return out

    # The signals whose type this save may change: the saved ones, then own computed signals that read them
    # (extracted once and propagated over a reverse adjacency list in O(V + E)).
    changed = set(saved_sigs)
    if changed:
        dependents = {}
        for sid, sig in signals.items():
            if sig["kind"] == "computed" and sid not in changed and not sig.get("import_broken"):
                for dep in own_reads([sig["expr"]], sig.get("import_author") or seat):
                    dependents.setdefault(dep, []).append(sid)
        if dependents:
            work = deque(sorted(changed, key=_sig_num))
            while work:
                src = work.popleft()
                bill(1)
                for dst in dependents.get(src, ()):
                    bill(1)
                    if dst not in changed:
                        changed.add(dst)
                        work.append(dst)

    env = _TypeEnv(state, seat, signals, sig_ids, bill)
    errors = []
    read_note = " (it reads a signal this save changes)"
    write_note = " (it writes a signal this save changes)"
    for sid in sorted(signals, key=_sig_num):
        if sid not in changed:
            continue
        sig = signals[sid]
        if sig["kind"] != "computed" or (sig.get("import_broken") and sid not in saved_sigs):
            continue
        note = "" if sid in saved_sigs else read_note
        imp = sig.get("import")
        sig_label = f"computed signal {sig['name']!r}" + (f" (import {imp})" if imp else "")
        if imp and sid in saved_sigs:
            try:
                _check_author_deps(state, seat, sig["import_author"], [sig["expr"]], imp, sig_label,
                                   own_signals=signals)
            except InvalidMachine as why:
                env.memo.setdefault((seat, sid), ANY_TYPE)
                errors.append(f"{why}{note}")
                continue
        sig_read = env.reader(sig.get("import_author") or seat)
        try:
            types = infer_type(sig["expr"], sig_read, bill)
        except InvalidExpr as why:
            env.memo.setdefault((seat, sid), ANY_TYPE)
            errors.append(f"{sig_label}: {why}{note}")
            continue
        env.memo.setdefault((seat, sid), (types & _TBI) or ANY_TYPE)
        if not types & _TBI:
            errors.append(f"{sig_label}: its expression gives {type_words(types)}, "
                          f"never a boolean or an integer{note}")
    for pid in view_m["policy_order"]:
        pol = policies.get(pid)
        if pol is None:
            continue
        if pol.get("import_broken") and pid not in saved_pols:
            continue
        imp = pol.get("import")
        pol_default_seat = pol.get("import_author") or seat
        if pid in saved_pols:
            note = ""
        elif not changed and not (imp and removed_names):
            continue
        else:
            exprs = [pol["when"]] + [e for b in ("do", "else") for step in pol[b] for e in _step_exprs(step)]
            reads_changed = bool(changed and (own_reads(exprs, pol_default_seat) & changed))
            writes_changed = False
            if not reads_changed:
                for b in ("do", "else"):
                    for step in pol[b]:
                        if step[0].strip().lower() in WRITE_OPS:
                            bill(1)
                            ref = step[1]
                            o, n = ref.split("/", 1) if "/" in ref else (seat, ref)
                            if (changed and own_target(o, n) in changed) or (
                                imp and _own_ref(o, seat) and n in removed_names
                            ):
                                writes_changed = True
                                break
                    if writes_changed:
                        break
            if not (reads_changed or writes_changed):
                continue
            note = read_note if reads_changed else write_note
        label = f"policy {pol['name']!r}" + (f" (import {imp})" if imp else "")
        if imp and pid in saved_pols:
            pol_exprs = [pol["when"]] + [e for b in ("do", "else") for step in pol[b] for e in _step_exprs(step)]
            try:
                _check_author_deps(state, seat, pol["import_author"], pol_exprs, imp, label, own_signals=signals)
            except InvalidMachine as why:
                errors.append(f"{why}{note}")
                continue
        pol_read = env.reader(pol_default_seat)
        try:
            types = infer_type(pol["when"], pol_read, bill)
            if not types & _TB:
                raise InvalidExpr(f"the condition must be a boolean, but {_short(pol['when'])} gives "
                                  f"{type_words(types)}")
        except InvalidExpr as why:
            errors.append(f"{label} when: {why}{note}")
            continue
        err = None
        for branch in ("do", "else"):
            err = _check_step_list(pol[branch], branch, pol_read, signals, sig_ids, seat, bill, import_entry=imp)
            if err is not None:
                break
        if err is not None:
            where, why = err
            errors.append(f"{label} {where}: {why}{note}")
    if errors:
        more = len(errors) - 1
        raise InvalidMachine(errors[0] + (f" (this save has {more} more type error{'s' if more > 1 else ''})"
                                          if more else ""))


def _has_program_steps(steps):
    return any(isinstance(s, list) and s and isinstance(s[0], str) and s[0].strip().lower() in PROGRAM_VERBS
               for s in steps)


def _count_steps(steps):
    """Total step count across a step list and any nested control blocks (iterative)."""
    total = 0
    stack = list(steps)
    while stack:
        cur = stack.pop()
        total += 1
        if not isinstance(cur, list) or not cur or not isinstance(cur[0], str):
            continue
        verb, args = cur[0].strip().lower(), cur[1:]
        if verb == "if":
            if len(args) >= 2 and isinstance(args[1], list):
                stack.extend(args[1])
            if len(args) >= 3 and isinstance(args[2], list):
                stack.extend(args[2])
        elif verb == "for" and len(args) >= 3 and isinstance(args[2], list):
            stack.extend(args[2])
        elif verb == "while" and len(args) >= 2 and isinstance(args[1], list):
            stack.extend(args[1])
        elif verb == "try" and args and isinstance(args[0], list):
            stack.extend(args[0])
    return total


def _step_exprs(step):
    """All expressions in one policy step and any nested control blocks (iterative)."""
    out = []
    stack = [step]
    while stack:
        cur = stack.pop()
        if not isinstance(cur, list) or not cur or not isinstance(cur[0], str):
            continue
        verb, args = cur[0].strip().lower(), cur[1:]
        if verb == "if":
            if args:
                out.append(args[0])
            if len(args) >= 3 and isinstance(args[2], list):
                stack.extend(reversed(args[2]))
            if len(args) >= 2 and isinstance(args[1], list):
                stack.extend(reversed(args[1]))
        elif verb == "for":
            if len(args) >= 2 and isinstance(args[1], list):
                out.extend(args[1][1:])
            if len(args) >= 3 and isinstance(args[2], list):
                stack.extend(reversed(args[2]))
        elif verb == "while":
            if args:
                out.append(args[0])
            if len(args) >= 2 and isinstance(args[1], list):
                stack.extend(reversed(args[1]))
        elif verb == "let":
            if len(args) >= 2:
                out.append(args[1])
        elif verb == "try":
            if args and isinstance(args[0], list):
                stack.extend(reversed(args[0]))
        elif verb in ("break", "return", "priority", "raise_flag", "clear_flag"):
            continue
        elif verb == "group_message":
            out.extend(args[0])
            out.append(args[1])
        elif verb in ("flag", *WRITE_OPS):
            out.extend(args[1:])
        else:
            out.extend(args)
    return out


def _check_step_list(steps, branch, read, signals, sig_ids, seat, charge, import_entry=None):
    """Iteratively type-check a policy step list with definite-assignment variable types and loop widening.
    Returns None when valid, or (step_path, error_message) for the first type error."""
    loop_widen = {}
    while True:
        widened = False
        first_err = None

        def note_err(path, msg):
            nonlocal first_err
            if first_err is None:
                first_err = (path, str(msg))

        def safe_infer(expr, path, var_types):
            try:
                return infer_type(expr, read, charge, var_types)
            except InvalidExpr as why:
                note_err(path, why)
                return ANY_TYPE

        stack = [("block", steps, 0, branch, {}, False)]
        results = []
        active_scopes = []  # [outer_keys_set, shadowed_var_or_None, writes_dict]
        while stack:
            frame = stack.pop()
            tag = frame[0]
            if tag == "if_merge":
                else_env, else_term = results.pop()
                then_env, then_term = results.pop()
                if then_term and not else_term:
                    results.append((else_env, False))
                elif else_term and not then_term:
                    results.append((then_env, False))
                else:
                    merged = {k: then_env[k] | else_env[k] for k in then_env.keys() & else_env.keys()}
                    results.append((merged, then_term and else_term))
                continue
            if tag == "loop_exit":
                _, loop_path, entry_env, shadow_name = frame
                results.pop()
                _, _, writes = active_scopes.pop()
                post_env = dict(entry_env)
                for k, wt in writes.items():
                    if k in entry_env and k != shadow_name:
                        if not wt <= entry_env[k]:
                            loop_widen.setdefault(loop_path, {})[k] = entry_env[k] | wt
                            widened = True
                        post_env[k] = entry_env[k] | wt
                results.append((post_env, False))
                continue
            if tag == "try_exit":
                _, outer_env = frame
                results.pop()
                _, _, writes = active_scopes.pop()
                post_env = dict(outer_env)
                for k, wt in writes.items():
                    if k in outer_env:
                        post_env[k] = outer_env[k] | wt
                results.append((post_env, False))
                continue
            if tag == "block_resume":
                _, step_list, next_idx, base_path, prev_term = frame
                sub_env, sub_term = results.pop()
                stack.append(("block", step_list, next_idx, base_path, sub_env, prev_term or sub_term))
                continue
            # tag == "block"
            _, step_list, idx, base_path, env, terminated = frame
            if idx >= len(step_list):
                results.append((env, terminated))
                continue
            step = step_list[idx]
            step_path = f"{base_path} step {idx}"
            if charge:
                charge(1)
            verb, args = step[0].strip().lower(), step[1:]
            if verb == "let":
                name = args[0]
                t = safe_infer(args[1], f"{step_path}, let", env)
                for sc_keys, sc_shadow, sc_writes in reversed(active_scopes):
                    if sc_shadow == name:
                        break
                    if name in sc_keys:
                        sc_writes[name] = sc_writes.get(name, frozenset()) | t
                stack.append(("block", step_list, idx + 1, base_path, {**env, name: t}, terminated))
            elif verb == "if":
                c_t = safe_infer(args[0], f"{step_path}, if condition", env)
                if not c_t & _TB:
                    note_err(f"{step_path}, if condition",
                             f"if: condition must be a boolean, but {_short(args[0])} gives {type_words(c_t)}")
                else_steps = args[2] if len(args) == 3 else []
                stack.append(("block_resume", step_list, idx + 1, base_path, terminated))
                stack.append(("if_merge",))
                stack.append(("block", else_steps, 0, f"{step_path}, if else", dict(env), False))
                stack.append(("block", args[1], 0, f"{step_path}, if then", dict(env), False))
            elif verb == "for":
                name, source, body = args
                src_kind, src_args = source[0].strip().lower(), source[1:]
                src_path = f"{step_path}, for source"
                if src_kind == "range":
                    t0 = safe_infer(src_args[0], src_path, env)
                    if not t0 & _TI:
                        note_err(src_path, f"range: argument 1 must be an integer, but {_short(src_args[0])} gives {type_words(t0)}")
                    item_type = _TI
                elif src_kind == "buildings":
                    t0 = safe_infer(src_args[0], src_path, env)
                    if not t0 & _TS:
                        note_err(src_path, f"buildings: argument 1 must be a string, but {_short(src_args[0])} gives {type_words(t0)}")
                    if len(src_args) == 2:
                        t1 = safe_infer(src_args[1], src_path, env)
                        if not t1 & _TI:
                            note_err(src_path, f"buildings: argument 2 must be an integer, but {_short(src_args[1])} gives {type_words(t1)}")
                    item_type = _TS
                elif src_kind in ("orders", "listings"):
                    t0 = safe_infer(src_args[0], src_path, env)
                    if not t0 & _TS:
                        note_err(src_path, f"{src_kind}: argument 1 must be a string, but {_short(src_args[0])} gives {type_words(t0)}")
                    item_type = _TS
                else:  # agents
                    t0 = safe_infer(src_args[0], src_path, env)
                    if not t0 & _TB:
                        note_err(src_path, f"agents: argument 1 must be a boolean, but {_short(src_args[0])} gives {type_words(t0)}")
                    item_type = _TS
                entry_env = dict(env)
                for k, wt in loop_widen.get(step_path, {}).items():
                    if k in entry_env and k != name:
                        entry_env[k] = entry_env[k] | wt
                body_env = {**entry_env, name: item_type}
                active_scopes.append([set(entry_env.keys()), name, {}])
                stack.append(("block_resume", step_list, idx + 1, base_path, terminated))
                stack.append(("loop_exit", step_path, entry_env, name))
                stack.append(("block", body, 0, f"{step_path}, for body", body_env, False))
            elif verb == "while":
                entry_env = dict(env)
                for k, wt in loop_widen.get(step_path, {}).items():
                    if k in entry_env:
                        entry_env[k] = entry_env[k] | wt
                c_t = safe_infer(args[0], f"{step_path}, while condition", entry_env)
                if not c_t & _TB:
                    note_err(f"{step_path}, while condition",
                             f"while: condition must be a boolean, but {_short(args[0])} gives {type_words(c_t)}")
                active_scopes.append([set(entry_env.keys()), None, {}])
                stack.append(("block_resume", step_list, idx + 1, base_path, terminated))
                stack.append(("loop_exit", step_path, entry_env, None))
                stack.append(("block", args[1], 0, f"{step_path}, while body", dict(entry_env), False))
            elif verb == "try":
                active_scopes.append([set(env.keys()), None, {}])
                stack.append(("block_resume", step_list, idx + 1, base_path, terminated))
                stack.append(("try_exit", dict(env)))
                stack.append(("block", args[0], 0, f"{step_path}, try body", dict(env), False))
            elif verb in ("break", "return"):
                stack.append(("block", step_list, idx + 1, base_path, env, True))
            else:
                try:
                    _check_step(step, read, signals, sig_ids, seat, charge, env, import_entry=import_entry)
                except InvalidExpr as why:
                    note_err(step_path, why)
                stack.append(("block", step_list, idx + 1, base_path, env, terminated))
        if not widened:
            return first_err


def _check_step(step, read, signals, sig_ids, seat, charge, var_types=None, import_entry=None):
    verb, args = step[0].strip().lower(), step[1:]
    if verb in ("priority", "raise_flag", "clear_flag"):
        return
    if verb == "group_message":
        for rec in args[0]:
            _check_arg(verb, 0, rec, infer_type(rec, read, charge, var_types), _TS)
        _check_arg(verb, 1, args[1], infer_type(args[1], read, charge, var_types), _TS)
        return
    if verb == "flag":
        _check_arg(verb, 1, args[1], infer_type(args[1], read, charge, var_types), _TB)
        return
    if verb in WRITE_OPS:
        owner, name = args[0].split("/", 1) if "/" in args[0] else (seat, args[0])
        if not _own_ref(owner, seat):
            raise InvalidExpr(f"{verb}: cannot write another agent's signal {args[0]!r} (writes are owner-only)")
        found = infer_type(args[1], read, charge) if len(args) >= 2 else None
        sid = name if name in signals else sig_ids.get(name)
        if sid is None or signals[sid].get("import_broken"):
            if import_entry:
                why = "which is a broken import" if sid is not None else "which you do not have"
                raise InvalidExpr(f"{verb}: imported policy from {import_entry} writes signal {args[0]!r}, {why}")
            return
        kind = signals[sid]["kind"]
        if kind == "computed":
            raise InvalidExpr(f"{verb}: computed signal {args[0]!r} cannot be written")
        if verb == "clear_signal":
            return
        if verb == "pulse":
            if kind != "pulse":
                raise InvalidExpr(f"pulse: signal {args[0]!r} is a {kind}, not a pulse")
            return
        if verb == "add_signal":
            if kind != "counter":
                raise InvalidExpr(f"add_signal: signal {args[0]!r} is a {kind}, not a counter")
            _check_arg(verb, 1, args[1], found, _TI)
            return
        if kind == "latch":
            _check_arg(verb, 1, args[1], found, _TB)
        elif kind == "counter":
            _check_arg(verb, 1, args[1], found, _TI)
        else:
            raise InvalidExpr(f"set_signal: signal {args[0]!r} is a {kind}, not a latch or counter")
        return
    accepted = _ACTION_TYPES[verb]
    for i, arg in enumerate(args):
        _check_arg(verb, i, arg, infer_type(arg, read, charge, var_types), accepted[i])


def signal_references(expr, default_seat, ops=_SIGNAL_READS, charge=None, me_seat=None):
    """Collect literal references from every branch. A null owner stands for this_seat."""
    me = default_seat if me_seat is None else me_seat
    refs = {}
    stack = [expr]
    while stack:
        item = stack.pop()
        if not isinstance(item, list) or not item:
            if charge:
                charge(1)
            continue
        op, args = item[0], item[1:]
        if charge:
            charge(1 + sum(1 for arg in args if not isinstance(arg, list)))
        if op in ops and args and isinstance(args[-1], str):
            name = args[-1]
            if len(args) == 1:
                owner, name = name.split("/", 1) if "/" in name else (default_seat, name)
                refs[(owner, name)] = None
            elif isinstance(args[0], str):
                refs[(args[0], name)] = None
            elif args[0] == ["me"]:
                refs[(me, name)] = None
            elif args[0] == ["this_seat"]:
                refs[(None, name)] = None
        stack.extend(arg for arg in reversed(args) if isinstance(arg, list))
    return [list(ref) for ref in refs]


def _current_refs(sig, seat):
    if "reads_today" in sig:
        return sig["reads_today"]
    return signal_references(sig["expr"], sig.get("import_author") or seat, _CURRENT_SIGNAL_READS, me_seat=seat)


def _candidate_owners(owner, seats):
    return seats if owner is None else (owner,)


def _dependency_cost(refs, seats):
    return 1 + sum(len(seats) if owner is None else 1 for owner, _ in refs)


@dataclass
class EvalContext:
    """Runtime state and metering context for evaluating expressions for one seat."""
    state: dict
    seat: str
    budget: int = None
    nodes_used: int = 0
    actions_left: int = 0
    hall_actions: int = 0
    reserves: dict = field(default_factory=dict)
    read_signal: object = None
    reads: list = field(default_factory=list)
    trace_reads: bool = False
    vars: dict = field(default_factory=dict)
    signal_owner: str = None
    _seat_map: dict = field(default_factory=dict, repr=False)

    def __post_init__(self):
        if self.budget is None:
            self.budget = seat_node_budget(self.state)
        if not self._seat_map:
            self._seat_map = {s.casefold(): s for s in self.state["seats"]}

    def resolve_seat_name(self, name):
        if not isinstance(name, str):
            return None
        key = name.strip().lstrip("@").casefold()
        return self._seat_map.get(key)

    def record_read(self, kind, **info):
        if self.trace_reads:
            self.reads.append({"kind": kind, **info})


# ---------------------------------------------------------------- state read helpers

def _order_num(oid):
    m = _NUM_RE.search(oid)
    return int(m.group(0)) if m else 0


def _deliverable_orders(state):
    day = state["day"]
    return [o for o in state["orders"].values()
            if o["status"] == "open" and o["opened"] < day <= o["deadline"]]


def _first_order(state, good):
    matches = [o for o in _deliverable_orders(state)
               if o["basket"].get(good, 0) - o["delivered"].get(good, 0) > 0]
    if not matches:
        return None
    matches.sort(key=lambda o: (o["deadline"], _order_num(o["id"])))
    return matches[0]["id"]


def _trader_effective_price(visit, good):
    """Effective live price of the next unit (includes +1 premium on flat visits while premium units remain)."""
    price = visit["price"][good]
    premium = visit.get("premium", {}).get(good, 0)
    sold = visit["sold"][good]
    return price + (1 if sold < premium else 0)


def _best_trader(state, good):
    day = state["day"]
    best = None
    for vid, v in T.all_visits(state).items():
        if T.available(v, good, day) > 0:
            eff = _trader_effective_price(v, good)
            key = (-eff, v["close"], _order_num(vid), vid)
            if best is None or key < best[0]:
                best = (key, vid)
    return best[1] if best else None


def _listing_available(state, seller, good):
    s = state["seat"].get(seller)
    if s is None:
        return 0
    listing = s["listings"].get(good)
    if not listing:
        return 0
    held = s["coin"] if good == "coin" else s["stock"].get(good, 0)
    return min(listing["remaining"], max(0, held - listing["keep"]))


def _arrived_messages(state, seat, tag=None, good=None, sender="any", unfilled_only=False):
    """Messages addressed to `seat` that have arrived (`due <= day`) and are not expired.

    Under E10, machines can inspect messages that arrived even while sleeping, independent of prompt display proofs.
    """
    day = state["day"]
    out = []
    for mid, m in state["messages"].items():
        if seat not in m["to"] or m["due"] > day:
            continue
        if m["delivery"].get(seat) == "expired":
            continue
        if m["broadcast"] and m["due"] != day:
            continue
        t = m.get("tag")
        if tag is not None:
            if not t or t["kind"] != tag:
                continue
            if good is not None and t["good"] != good:
                continue
        if unfilled_only and m.get("filled"):
            continue
        if sender != "any":
            if m["from"] != sender:
                continue
        else:
            if tag == "request" and m["from"] == seat:
                continue
        out.append(m)
    out.sort(key=lambda m: _order_num(m["id"]))
    return out


def _castle_level(state):
    return int((state.get("castle") or {}).get("level", 0))


def _castle_needs(state, good):
    castle = state.get("castle")
    max_lvl = R.castle_max_level(state.get("switches"))
    if not castle or castle.get("level", 0) >= max_lvl:
        return 0
    bill = castle.get("bill") or {}
    delivered = castle.get("delivered") or {}
    return max(0, bill.get(good, 0) - delivered.get(good, 0))


def _monument_count(state, kind):
    mons = state.get("monuments")
    if not mons:
        return 0
    return sum(1 for m in mons.get("built", ()) if m["kind"] == kind)


def _has_monument(state, kind):
    return _monument_count(state, kind) > 0


def _project_needs(state, kind, good):
    mons = state.get("monuments")
    if not mons or kind not in R.MONUMENTS:
        return 0
    spec = R.MONUMENTS[kind]
    if _castle_level(state) < spec["castle_level"]:
        return 0
    built_n = _monument_count(state, kind)
    if not spec["repeatable"] and built_n >= 1:
        return 0
    proj = mons.get("projects", {}).get(kind)
    if proj is not None:
        return max(0, proj["bill"].get(good, 0) - proj["delivered"].get(good, 0))
    return R.monument_bill(kind, len(state["seats"]), built_n).get(good, 0)


def _seat_wealth(state, seat):
    s = state["seat"][seat]
    goods = sum(q * R.PRICE[g] for g, q in s["stock"].items())
    escrow = sum(q * R.PRICE[g] for o in state["orders"].values() if o["status"] == "open"
                 for g, q in o["escrow"].get(seat, {}).items())
    castle = state.get("castle")
    if castle:
        escrow += sum(q * R.PRICE[g] for g, q in castle.get("escrow", {}).get(seat, {}).items())
    mons = state.get("monuments")
    if mons:
        for proj in mons.get("projects", {}).values():
            escrow += sum(q * R.PRICE[g] for g, q in proj.get("escrow", {}).get(seat, {}).items())
    buildings = sum(sum(q * R.PRICE[g] for g, q in b["paid"].items())
                    for b in state["buildings"].values() if b["owner"] == seat)
    return s["coin"] - s["debt"] + goods + escrow + buildings


def _total_wealth(state):
    total = sum(_seat_wealth(state, seat) for seat in state["seats"])
    castle = state.get("castle")
    if castle:
        total += int(castle.get("book_value", 0))
    mons = state.get("monuments")
    if mons:
        total += sum(int(m.get("book_value", 0)) for m in mons.get("built", ()))
    return total


def _score(state):
    w = _total_wealth(state) - state["start_wealth"]
    sw = state.get("switches") or {}
    if sw.get("thrift") and sw.get("compute_price"):
        w -= int(sw["compute_price"]) * state.get("compute_charged", 0)
    return w


def _eval_eager(op, args, ctx, this_seat):
    """Evaluate a single eager operator given its already-evaluated argument values."""
    state, seat = ctx.state, ctx.seat
    s = state["seat"][seat]
    vgoods = _valid_goods(state.get("switches"))

    # Missing propagation for most operators (except exists and explicit sig_exists)
    if op == "exists":
        v = args[0]
        return v is not None and v is not MISSING

    if op == "var":
        name = _check_str(args[0], op)
        if name not in ctx.vars:
            raise EvalError(f"var: unknown variable {name!r}")
        return ctx.vars[name]

    if op == "sig_exists":
        if any(a is MISSING for a in args):
            return False
        if len(args) == 1:
            if not isinstance(args[0], str):
                return False
            ref = args[0]
            owner, name = (ref.split("/", 1) if "/" in ref else (ctx.signal_owner or seat, ref))
        else:
            if not isinstance(args[0], str) or not isinstance(args[1], str):
                return False
            owner, name = args[0], args[1]
        owner = ctx.resolve_seat_name(owner)
        if owner is None or ctx.read_signal is None:
            return False
        val = ctx.read_signal(owner, name, "exists", ctx)
        return bool(val)

    if any(a is MISSING for a in args):
        if op == "rose":
            return False
        return MISSING

    # Logic
    if op == "not":
        return not _check_bool(args[0], op)

    # Comparisons
    if op in ("<", "<=", ">", ">="):
        a, b = _check_int(args[0], op), _check_int(args[1], op)
        if op == "<":
            return a < b
        if op == "<=":
            return a <= b
        if op == ">":
            return a > b
        return a >= b

    if op in ("==", "!="):
        a, b = args[0], args[1]
        eq = (type(a) is type(b)) and (a == b)
        return eq if op == "==" else not eq

    # Arithmetic
    if op == "+":
        acc = 0
        for a in args:
            acc = _bound(acc + _check_int(a, op), op)
        return acc
    if op == "-":
        if len(args) == 1:
            return _bound(-_check_int(args[0], op), op)
        return _bound(_check_int(args[0], op) - _check_int(args[1], op), op)
    if op == "*":
        acc = 1
        for a in args:
            acc = _bound(acc * _check_int(a, op), op)
        return acc
    if op == "//":
        a, b = _check_int(args[0], op), _check_int(args[1], op)
        if b == 0:
            raise EvalError("//: division by zero")
        return _bound(a // b, op)
    if op == "%":
        a, b = _check_int(args[0], op), _check_int(args[1], op)
        if b == 0:
            raise EvalError("%: modulo by zero")
        return _bound(a % b, op)
    if op == "min":
        vals = [_check_int(a, op) for a in args]
        return min(vals)
    if op == "max":
        vals = [_check_int(a, op) for a in args]
        return max(vals)
    if op == "abs":
        return _bound(abs(_check_int(args[0], op)), op)
    if op == "clamp":
        x, lo, hi = _check_int(args[0], op), _check_int(args[1], op), _check_int(args[2], op)
        if lo > hi:
            raise EvalError("clamp: low bound exceeds high bound")
        return min(hi, max(lo, x))

    # Time & identity
    if op == "day":
        return state["day"]
    if op == "days":
        return state["days"]
    if op == "days_left":
        return state["days"] - state["day"]
    if op == "me":
        return seat
    if op == "seat_count":
        return len(state["seats"])
    if op == "this_seat":
        if this_seat is None:
            raise EvalError("this_seat used outside seat selector")
        return this_seat

    # Own state
    if op == "stock":
        g = _check_str(args[0], op)
        if g not in vgoods:
            raise EvalError(f"stock: unknown good {g!r}")
        return s["coin"] if g == "coin" else s["stock"][g]
    if op == "coin":
        return s["coin"] - s["debt"]
    if op == "cash":
        return s["coin"]
    if op == "debt":
        return s["debt"]
    if op == "workers":
        return s["workers"]
    if op == "free_workers":
        slots = sum(R.SLOTS[b["level"]] for b in state["buildings"].values()
                    if b["owner"] == seat and b["type"] != "house" and b["level"] >= 1)
        return max(0, s["workers"] - slots)
    if op == "actions_left":
        return ctx.actions_left
    if op == "hall_actions":
        return ctx.hall_actions
    if op == "compute":
        return s["auto"]["balance"] + s["auto"]["bonus"]
    if op == "house_need":
        g = _check_str(args[0], op)
        if g not in vgoods:
            raise EvalError(f"house_need: unknown good {g!r}")
        need = sum(R.HOUSE_NEEDS[b["level"]].get(g, 0) for b in state["buildings"].values()
                   if b["owner"] == seat and b["type"] == "house" and b["level"] >= 1)
        mons = state.get("monuments")
        if mons:
            gh = sum(1 for m in mons.get("built", ()) if m["kind"] == "great house" and m.get("owner") == seat)
            need += gh * R.GREAT_HOUSE_EQUIVALENT * R.HOUSE_NEEDS[R.HOUSE_MAX_LEVEL].get(g, 0)
        return need
    if op == "reserve":
        g = _check_str(args[0], op)
        if g not in vgoods:
            raise EvalError(f"reserve: unknown good {g!r}")
        return int(ctx.reserves.get(g, 0))
    if op == "count":
        bt = _check_str(args[0], op)
        if bt not in _building_types(state.get("switches")):
            raise EvalError(f"count: unknown building type {bt!r}")
        if len(args) == 1:
            return sum(1 for b in state["buildings"].values()
                       if b["owner"] == seat and b["type"] == bt and b["level"] >= 1)
        lvl = _check_int(args[1], op)
        return sum(1 for b in state["buildings"].values()
                   if b["owner"] == seat and b["type"] == bt and b["level"] == lvl)
    if op == "count_ge":
        bt = _check_str(args[0], op)
        if bt not in _building_types(state.get("switches")):
            raise EvalError(f"count_ge: unknown building type {bt!r}")
        lvl = _check_int(args[1], op)
        return sum(1 for b in state["buildings"].values()
                   if b["owner"] == seat and b["type"] == bt
                   and (b["level"] >= lvl or (b["pending"] == "upgrade" and b["level"] + 1 >= lvl)
                        or (lvl == 1 and b["pending"] == "build")))
    if op == "pending":
        bt = _check_str(args[0], op)
        if bt not in _building_types(state.get("switches")):
            raise EvalError(f"pending: unknown building type {bt!r}")
        return sum(1 for b in state["buildings"].values()
                   if b["owner"] == seat and b["type"] == bt and b["pending"] is not None)
    if op == "building_slots":
        return sum(R.SLOTS[b["level"]] for b in state["buildings"].values()
                   if b["owner"] == seat and b["type"] != "house" and b["level"] >= 1)
    if op == "can_afford":
        bt = _check_str(args[0], op)
        if bt not in _building_types(state.get("switches")):
            raise EvalError(f"can_afford: unknown building type {bt!r}")
        lvl = _check_int(args[1], op) if len(args) == 2 else 1
        top = R.max_level_for(bt, state.get("switches"))
        if not 1 <= lvl <= top:
            return False
        price = R.cost(bt, lvl)
        for g, q in price.items():
            held = s["coin"] if g == "coin" else s["stock"][g]
            if held - int(ctx.reserves.get(g, 0)) < q:
                return False
        return True

    # Settlement totals
    if op == "settlement":
        g = _check_str(args[0], op)
        if g not in vgoods:
            raise EvalError(f"settlement: unknown good {g!r}")
        if g == "coin":
            return sum(state["seat"][x]["coin"] - state["seat"][x]["debt"] for x in state["seats"])
        return sum(state["seat"][x]["stock"][g] for x in state["seats"])
    if op == "shortage":
        short = sum(1 for b in state["buildings"].values()
                    if b["type"] == "house" and b["level"] > 0 and (b["active"] or 0) < b["level"])
        mons = state.get("monuments")
        if mons:
            for m in mons.get("built", ()):
                if m["kind"] == "great house":
                    short += sum(1 for a in m.get("active", (0,) * R.GREAT_HOUSE_EQUIVALENT) if a < R.HOUSE_MAX_LEVEL)
        return short
    if op == "wealth":
        return _total_wealth(state)
    if op == "score":
        return _score(state)

    # Castle & monuments
    if op == "castle_level":
        return _castle_level(state)
    if op == "castle_needs":
        g = _check_str(args[0], op)
        if g not in vgoods:
            raise EvalError(f"castle_needs: unknown good {g!r}")
        return _castle_needs(state, g)
    if op in _MONUMENT_OPS and not A.on(state, "castle"):
        raise EvalError(f"unknown operator {op!r}")
    if op == "monument":
        k = _check_str(args[0], op).strip().lower()
        if k not in R.MONUMENTS:
            raise EvalError(f"monument: unknown monument {k!r}")
        return _has_monument(state, k)
    if op == "monument_count":
        k = _check_str(args[0], op).strip().lower()
        if k not in R.MONUMENTS:
            raise EvalError(f"monument_count: unknown monument {k!r}")
        return _monument_count(state, k)
    if op == "project_needs":
        k = _check_str(args[0], op).strip().lower()
        g = _check_str(args[1], op)
        if k not in R.MONUMENTS:
            raise EvalError(f"project_needs: unknown monument {k!r}")
        if g not in vgoods:
            raise EvalError(f"project_needs: unknown good {g!r}")
        return _project_needs(state, k, g)
    if op == "project_contributors":
        k = _check_str(args[0], op).strip().lower()
        if k not in R.MONUMENTS:
            raise EvalError(f"project_contributors: unknown monument {k!r}")
        proj = (state.get("monuments") or {}).get("projects", {}).get(k)
        return len(proj["escrow"]) if proj else 0
    if op == "project_contributed":
        if len(args) == 1:
            target = seat
            k = _check_str(args[0], op).strip().lower()
        else:
            if args[0] is None:
                return False
            target = ctx.resolve_seat_name(_check_str(args[0], op))
            k = _check_str(args[1], op).strip().lower()
        if k not in R.MONUMENTS:
            raise EvalError(f"project_contributed: unknown monument {k!r}")
        if target is None:
            return False
        proj = (state.get("monuments") or {}).get("projects", {}).get(k)
        return bool(proj and target in proj["escrow"])

    # Listings
    if op == "listing":
        target = ctx.resolve_seat_name(_check_str(args[0], op)) if args[0] is not None else None
        g = _check_str(args[1], op)
        if g not in vgoods:
            raise EvalError(f"listing: unknown good {g!r}")
        if target is None:
            return 0
        avail = _listing_available(state, target, g)
        ctx.record_read("listing", seat=target, good=g, value=avail)
        return avail
    if op == "best_listing":
        g = _check_str(args[0], op)
        if g not in vgoods:
            raise EvalError(f"best_listing: unknown good {g!r}")
        best_seat, best_qty = None, 0
        for other in state["seats"]:
            if other == seat:
                continue
            q = _listing_available(state, other, g)
            if q > best_qty:
                best_seat, best_qty = other, q
        ctx.record_read("best_listing", good=g, seat=best_seat, value=best_qty)
        return best_seat
    if op == "listing_avail":
        g = _check_str(args[0], op)
        if g not in vgoods:
            raise EvalError(f"listing_avail: unknown good {g!r}")
        return sum(_listing_available(state, other, g) for other in state["seats"] if other != seat)

    # Castle orders
    if op == "first_order":
        g = _check_str(args[0], op)
        if g not in vgoods:
            raise EvalError(f"first_order: unknown good {g!r}")
        oid = _first_order(state, g)
        ctx.record_read("first_order", good=g, order=oid)
        return oid
    if op == "order_needs":
        if len(args) == 1:
            g = _check_str(args[0], op)
            if g not in vgoods:
                raise EvalError(f"order_needs: unknown good {g!r}")
            return sum(max(0, o["basket"].get(g, 0) - o["delivered"].get(g, 0))
                       for o in _deliverable_orders(state))
        oid, g = args[0], _check_str(args[1], op)
        if g not in vgoods:
            raise EvalError(f"order_needs: unknown good {g!r}")
        if oid is None:
            return 0
        oid = _check_str(oid, op).strip().lower()
        o = state["orders"].get(oid)
        if o is None or o["status"] != "open" or not o["opened"] < state["day"] <= o["deadline"]:
            return 0
        return max(0, o["basket"].get(g, 0) - o["delivered"].get(g, 0))
    if op == "order_deadline":
        if args[0] is None:
            return 0
        oid = _check_str(args[0], op).strip().lower()
        o = state["orders"].get(oid)
        if o is None or o["status"] != "open":
            return 0
        return o["deadline"]

    # Traders (and standing monument buyers such as the tavern)
    if op == "trader_open":
        day = state["day"]
        visits = T.all_visits(state)
        if len(args) == 0:
            val = any(T.available(v, g, day) > 0
                      for v in visits.values() for g in v["quota"])
            ctx.record_read("trader_open", value=val)
            return val
        g = _check_str(args[0], op)
        if g not in vgoods:
            raise EvalError(f"trader_open: unknown good {g!r}")
        val = any(T.available(v, g, day) > 0 for v in visits.values())
        ctx.record_read("trader_open", good=g, value=val)
        return val
    if op == "best_trader":
        g = _check_str(args[0], op)
        if g not in vgoods:
            raise EvalError(f"best_trader: unknown good {g!r}")
        vid = _best_trader(state, g)
        ctx.record_read("best_trader", good=g, visit=vid)
        return vid
    if op == "trader_price":
        day = state["day"]
        visits = T.all_visits(state)
        if len(args) == 1:
            g = _check_str(args[0], op)
            if g not in vgoods:
                raise EvalError(f"trader_price: unknown good {g!r}")
            vid = _best_trader(state, g)
            if vid is None:
                return 0
            return _trader_effective_price(visits[vid], g)
        vid, g = args[0], _check_str(args[1], op)
        if g not in vgoods:
            raise EvalError(f"trader_price: unknown good {g!r}")
        if vid is None:
            return 0
        v = visits.get(_check_str(vid, op).strip().lower())
        if v is None or T.available(v, g, day) <= 0:
            return 0
        return _trader_effective_price(v, g)
    if op == "trader_avail":
        day = state["day"]
        visits = T.all_visits(state)
        if len(args) == 1:
            g = _check_str(args[0], op)
            if g not in vgoods:
                raise EvalError(f"trader_avail: unknown good {g!r}")
            vid = _best_trader(state, g)
            return T.available(visits[vid], g, day) if vid else 0
        vid, g = args[0], _check_str(args[1], op)
        if g not in vgoods:
            raise EvalError(f"trader_avail: unknown good {g!r}")
        if vid is None:
            return 0
        v = visits.get(_check_str(vid, op).strip().lower())
        return T.available(v, g, day) if v else 0
    if op == "trader_announced":
        g = _check_str(args[0], op)
        if g not in vgoods:
            raise EvalError(f"trader_announced: unknown good {g!r}")
        day = state["day"]
        return any(T.visible(v, day, state) and g in v["quota"]
                   and (v["sold"][g] < v["quota"][g] or v.get("reopens") is not None)
                   for v in T.all_visits(state).values())
    if op == "trader_opens_in":
        g = _check_str(args[0], op)
        if g not in vgoods:
            raise EvalError(f"trader_opens_in: unknown good {g!r}")
        day = state["day"]
        if _best_trader(state, g) is not None:
            return 0
        waits = []
        for v in T.all_visits(state).values():
            if not (T.visible(v, day, state) and g in v["quota"]):
                continue
            if v["open"] > day:
                waits.append(v["open"] - day)
            elif v.get("reopens") is not None and v["reopens"] > day:
                waits.append(v["reopens"] - day)
        return min(waits) if waits else -1

    # Flags
    if op == "flag":
        if args[0] is None:
            return False
        target = ctx.resolve_seat_name(_check_str(args[0], op))
        fname = _check_str(args[1], op)
        if fname not in A.flag_vocabulary(state.get("switches")):
            raise EvalError(f"flag: unknown flag {fname!r}")
        if target is None:
            return False
        f = state["seat"][target]["auto"]["flags"].get(fname)
        val = bool(f and f["raised"])
        ctx.record_read("flag", seat=target, flag=fname, value=val)
        return val

    # Messages / Inbox
    if op == "has_request":
        who_raw = args[0]
        g = _check_str(args[1], op)
        if g not in vgoods:
            raise EvalError(f"has_request: unknown good {g!r}")
        if who_raw is None:
            return False
        who_str = _check_str(who_raw, op)
        sender = "any" if who_str.casefold() == "any" else ctx.resolve_seat_name(who_str)
        if sender is None:
            return False
        msgs = _arrived_messages(state, seat, tag="request", good=g, sender=sender, unfilled_only=True)
        ctx.record_read("request", sender=sender, good=g, message=msgs[0]["id"] if msgs else None, value=bool(msgs))
        return bool(msgs)
    if op == "request_qty":
        who_raw = args[0]
        g = _check_str(args[1], op)
        if g not in vgoods:
            raise EvalError(f"request_qty: unknown good {g!r}")
        if who_raw is None:
            return 0
        who_str = _check_str(who_raw, op)
        sender = "any" if who_str.casefold() == "any" else ctx.resolve_seat_name(who_str)
        if sender is None:
            return 0
        msgs = _arrived_messages(state, seat, tag="request", good=g, sender=sender, unfilled_only=True)
        qty = msgs[0]["tag"]["number"] if msgs else 0
        ctx.record_read("request", sender=sender, good=g, message=msgs[0]["id"] if msgs else None, value=qty)
        return qty
    if op == "request_from":
        g = _check_str(args[0], op)
        if g not in vgoods:
            raise EvalError(f"request_from: unknown good {g!r}")
        msgs = _arrived_messages(state, seat, tag="request", good=g, sender="any", unfilled_only=True)
        who = msgs[0]["from"] if msgs else None
        ctx.record_read("request", good=g, message=msgs[0]["id"] if msgs else None, seat=who)
        return who
    if op == "inbox":
        tag = _check_str(args[0], op)
        g = _check_str(args[1], op)
        if tag not in _VALID_TAGS:
            raise EvalError(f"inbox: unknown tag {tag!r}")
        if g not in vgoods:
            raise EvalError(f"inbox: unknown good {g!r}")
        msgs = _arrived_messages(state, seat, tag=tag, good=g, sender="any", unfilled_only=(tag == "request"))
        ctx.record_read("inbox", tag=tag, good=g, count=len(msgs))
        return len(msgs)
    if op == "inbox_from":
        who_raw = args[0]
        tag = _check_str(args[1], op)
        g = _check_str(args[2], op)
        if tag not in _VALID_TAGS:
            raise EvalError(f"inbox_from: unknown tag {tag!r}")
        if g not in vgoods:
            raise EvalError(f"inbox_from: unknown good {g!r}")
        if who_raw is None:
            return 0
        who_str = _check_str(who_raw, op)
        sender = "any" if who_str.casefold() == "any" else ctx.resolve_seat_name(who_str)
        if sender is None:
            return 0
        msgs = _arrived_messages(state, seat, tag=tag, good=g, sender=sender, unfilled_only=(tag == "request"))
        ctx.record_read("inbox", sender=sender, tag=tag, good=g, count=len(msgs))
        return len(msgs)

    # Your program's refused firings, from yesterday back (E10, the owner, 2026-11-24): never today, so no same-day loop
    if op in ("refused", "refused_all"):
        days_arg, why = (args[1], args[2:]) if op == "refused" else (args[0], args[1:])
        n = _check_int(days_arg, op)
        if n < 1:
            raise EvalError(f"{op}: days must be at least 1")
        why = _check_str(why[0], op) if why else None
        if why is not None and why not in REFUSAL_REASONS:
            raise EvalError(f"{op}: unknown reason {why!r}")
        m = s["auto"]["machine"]
        fails = m.get("refused", {})
        by_reason = m.get("refused_by_reason", {})
        if op == "refused":
            ref = _check_str(args[0], op)
            pid = ref if ref in m["policies"] or ref in fails else next(
                (k for k, p in m["policies"].items() if p["name"] == ref), None)
            if pid is None:
                raise EvalError(f"refused: no policy {ref!r} in your program")
            lists = [fails.get(pid, ()) if why is None else by_reason.get(pid, {}).get(why, ())]
        else:
            lists = fails.values() if why is None else [cats.get(why, ()) for cats in by_reason.values()]
        day = state["day"]
        start = day - n
        return sum(bisect_left(days, day) - bisect_left(days, start) for days in lists)

    # Signals
    if op in ("sig", "prev", "rose"):
        if len(args) == 1:
            if args[0] is None:
                return False if op == "rose" else MISSING
            ref = _check_str(args[0], op)
            owner, name = (ref.split("/", 1) if "/" in ref else (ctx.signal_owner or seat, ref))
        else:
            if args[0] is None or args[1] is None:
                return False if op == "rose" else MISSING
            owner, name = _check_str(args[0], op), _check_str(args[1], op)
        owner = ctx.resolve_seat_name(owner)
        if owner is None or ctx.read_signal is None:
            ctx.record_read("signal", ref=name, mode=op, broken=True, error="unknown signal owner")
            return False if op == "rose" else MISSING
        val = ctx.read_signal(owner, name, op, ctx)
        if val is MISSING and op == "rose":
            return False
        return val

    raise EvalError(f"unknown operator {op!r}")


def evaluate(expr, ctx, this_seat=None):
    """Evaluate with an explicit stack. Charge one node for each visited expression."""
    frames = [("eval", expr)]
    values = []
    seats = ctx.state["seats"]
    while frames:
        frame = frames.pop()
        tag = frame[0]

        if tag == "eval":
            if ctx.nodes_used >= ctx.budget:                # charge before running: never above the budget
                raise BudgetExceeded(f"exceeded evaluation budget of {ctx.budget} nodes")
            ctx.nodes_used += 1
            node = frame[1]
            if not isinstance(node, list):
                values.append(node)
                continue
            op = node[0]
            args = node[1:]
            if op == "and":
                frames.append(("and", args, 1, False))
                frames.append(("eval", args[0]))
            elif op == "or":
                frames.append(("or", args, 1, False))
                frames.append(("eval", args[0]))
            elif op == "if":
                frames.append(("if", args[1], args[2]))
                frames.append(("eval", args[0]))
            elif op == "default":
                frames.append(("default", args[1]))
                frames.append(("eval", args[0]))
            elif op in _SEAT_LOOPS:
                if not seats:
                    values.append(None if op == "first_seat" else 0)
                else:
                    saved = this_seat
                    this_seat = seats[0]
                    frames.append(("seat_loop", op, args[0], 0, 0, saved))
                    frames.append(("eval", args[0]))
            else:
                frames.append(("apply", op, len(args)))
                for arg in reversed(args):
                    frames.append(("eval", arg))

        elif tag == "apply":
            _, op, argc = frame
            if argc:
                arg_vals = values[-argc:]
                del values[-argc:]
            else:
                arg_vals = []

            values.append(_eval_eager(op, arg_vals, ctx, this_seat))

        elif tag == "and":
            _, args, idx, had_missing = frame
            v = values.pop()
            if v is MISSING:
                had_missing = True
            else:
                if not _check_bool(v, "and"):
                    values.append(False)
                    continue
            if idx < len(args):
                frames.append(("and", args, idx + 1, had_missing))
                frames.append(("eval", args[idx]))
            else:
                values.append(MISSING if had_missing else True)

        elif tag == "or":
            _, args, idx, had_missing = frame
            v = values.pop()
            if v is MISSING:
                had_missing = True
            else:
                if _check_bool(v, "or"):
                    values.append(True)
                    continue
            if idx < len(args):
                frames.append(("or", args, idx + 1, had_missing))
                frames.append(("eval", args[idx]))
            else:
                values.append(MISSING if had_missing else False)

        elif tag == "if":
            _, then_e, else_e = frame
            cond = values.pop()
            if cond is MISSING:
                values.append(MISSING)
            else:
                frames.append(("eval", then_e if _check_bool(cond, "if") else else_e))

        elif tag == "default":
            _, fallback = frame
            v = values.pop()
            if v is None or v is MISSING:
                frames.append(("eval", fallback))
            else:
                values.append(v)

        elif tag == "seat_loop":
            _, op, body, idx, count, saved = frame
            v = values.pop()
            if v is not MISSING:
                _check_bool(v, op)
            matched = (v is True)
            if op == "first_seat":
                if matched:
                    this_seat = saved
                    values.append(seats[idx])
                    continue
                nxt = idx + 1
                if nxt < len(seats):
                    this_seat = seats[nxt]
                    frames.append(("seat_loop", op, body, nxt, 0, saved))
                    frames.append(("eval", body))
                else:
                    this_seat = saved
                    values.append(None)
            else:                                        # count_seats
                if matched:
                    count += 1
                nxt = idx + 1
                if nxt < len(seats):
                    this_seat = seats[nxt]
                    frames.append(("seat_loop", op, body, nxt, count, saved))
                    frames.append(("eval", body))
                else:
                    this_seat = saved
                    values.append(count)

    return values[0]


# ---------------------------------------------------------------- M3: signal networks

def new_machine():
    """Fresh E10 machine state for one seat (only created when switch `machines` is on)."""
    return {
        "next_sig": 1,
        "next_policy": 1,
        "signals": {},
        "policies": {},
        "policy_order": [],
        "reserves": {},
        "paused": [],
        "pending_patch": None,
        "wake_pending": None,
        "nodes_used": 0,
        "nodes_used_yesterday": 0,
        "budget_hit": False,
        "budget_hit_yesterday": False,
        "history": {},
    }


def _sig_num(sid):
    m = SIG_ID_RE.fullmatch(sid)
    return int(m.group(1)) if m else 0


def public_signal_ref(owner, sid):
    return f"{owner}/{sid}"


def resolve_signal(state, owner, ref):
    """Resolve `ref` (stable engine ID like 's1' or public signal name) on `owner`. Returns (sid, sig) or (None, None)."""
    if not isinstance(ref, str) or owner not in state["seat"]:
        return None, None
    m = state["seat"][owner]["auto"].get("machine")
    if not m:
        return None, None
    sigs = m["signals"]
    if ref in sigs:
        return ref, sigs[ref]
    for sid, sig in sigs.items():
        if sig["name"] == ref:
            return sid, sig
    return None, None


def _patch_identity(item, active, live, names, kind):
    raw_id, name = item.get("id"), item.get("name")
    if raw_id is None:
        return None, name
    if not isinstance(raw_id, str):
        raise InvalidMachine(f"invalid {kind} id {raw_id!r}")
    if raw_id in active and raw_id in live:
        return raw_id, name
    id_re = SIG_ID_RE if kind == "signal" else POLICY_ID_RE
    if id_re.fullmatch(raw_id):
        return None, name
    if raw_id in names:
        return names[raw_id], name
    return None, raw_id if name is None else name


def _check_nesting(obj, max_depth, max_nodes):
    """Return True if container (list/dict) nesting depth of `obj` exceeds `max_depth` (iterative, node-capped)."""
    if max_depth is None or not isinstance(obj, (list, dict)):
        return False
    seen = 0
    stack = [(obj, 1)]
    while stack:
        cur, depth = stack.pop()
        if depth > max_depth:
            return True
        seen += 1
        if seen > max_nodes:
            return False
        if isinstance(cur, list):
            for item in cur:
                if isinstance(item, (list, dict)):
                    stack.append((item, depth + 1))
        elif isinstance(cur, dict):
            for item in cur.values():
                if isinstance(item, (list, dict)):
                    stack.append((item, depth + 1))
    return False


def _resolve_library_import(state, raw_ref, expected_kind):
    """Validate and resolve a library import reference like 'Agent-2/p7' or 'Agent-2/s3'."""
    sw = state.get("switches") or {}
    if not sw.get("castle"):
        raise InvalidMachine("the library is switched off")
    if _castle_level(state) < 2:
        raise InvalidMachine("the library unlocks at castle level 2")
    if not isinstance(raw_ref, str) or "/" not in raw_ref:
        raise InvalidMachine(f"invalid library import {raw_ref!r}; use 'Agent/id'")
    author_raw, item_id = raw_ref.split("/", 1)
    seat_map = {s.casefold(): s for s in state["seats"]}
    author = seat_map.get(author_raw.strip().lstrip("@").casefold())
    if author is None or not item_id:
        raise InvalidMachine(f"unknown library entry {raw_ref!r}")
    entry = f"{author}/{item_id}"
    lib = state.get("library") or {}
    info = lib.get(entry)
    if info is None:
        raise InvalidMachine(f"library entry {entry} is not published")
    if info["kind"] != expected_kind:
        where = "signals.set" if info["kind"] == "signal" else "policies.set"
        raise InvalidMachine(f"library entry {entry} is a {info['kind']}, not a {expected_kind}; import it in {where}")
    table = "signals" if expected_kind == "signal" else "policies"
    author_rec = state["seat"][author]["auto"]["machine"][table].get(item_id)
    if author_rec is None:
        raise InvalidMachine(f"library entry {entry} is no longer available")
    return entry, author, info, author_rec


def _default_import_name(author_name, target_id, id_re, live, names):
    """Use the author's public name for an unnamed import if it is valid and free locally; else the local ID."""
    if (isinstance(author_name, str) and SIG_NAME_RE.fullmatch(author_name)
            and not id_re.fullmatch(author_name) and author_name not in live and author_name not in names):
        return author_name
    return target_id


def validate_publish_patch(state, seat, patch):
    """Validate `settings.machine.publish`: `{"set": [ids_or_names], "remove": [ids_or_names]}`."""
    sw = state.get("switches") or {}
    if not sw.get("castle"):
        raise InvalidMachine("the library is switched off")
    if _castle_level(state) < 2:
        raise InvalidMachine("the library unlocks at castle level 2")
    if not isinstance(patch, dict):
        raise InvalidMachine('publish patch must be an object {"set": [...], "remove": [...]}')
    extra = set(patch) - {"set", "remove"}
    if extra:
        raise InvalidMachine(f"unknown keys in publish patch: {sorted(extra)}")
    m = state["seat"][seat]["auto"].get("machine")
    if not m:
        raise InvalidMachine("machines are switched off")
    # Project this seat's machine including any signals/policies saved in the same reply.
    proj_m = {**m, "signals": dict(m["signals"]), "policies": dict(m["policies"]),
              "policy_order": list(m["policy_order"])}
    pending = m.get("pending_patch") or {}
    if pending.get("signals") or pending.get("policies"):
        view = {"seat": {seat: {"auto": {"machine": proj_m}}}}
        if pending.get("signals"):
            apply_signal_patch(view, seat, pending["signals"])
        if pending.get("policies"):
            apply_policies_patch(view, seat, pending["policies"])
    sigs, pols = proj_m["signals"], proj_m["policies"]
    sig_names = {s["name"]: sid for sid, s in sigs.items()}
    pol_names = {p["name"]: pid for pid, p in pols.items()}
    lib = state.get("library") or {}
    published = {info["id"] for info in lib.values() if info["author"] == seat}
    prev_pub = pending.get("publish") or {}
    for rid in prev_pub.get("remove", ()):
        published.discard(rid)
    for sid in prev_pub.get("set", ()):
        published.add(sid)

    def resolve_own(raw_ref, for_remove=False):
        if not isinstance(raw_ref, str) or not raw_ref:
            raise InvalidMachine("publish entries must be non-empty signal or policy ids or names")
        ref = raw_ref
        if "/" in ref:
            owner_raw, rest = ref.split("/", 1)
            if not _own_ref(owner_raw, seat):
                raise InvalidMachine(f"cannot {'unpublish' if for_remove else 'publish'} {raw_ref!r}: "
                                     "only your own signals and policies")
            ref = rest
        if ref in sigs:
            return "signal", ref, sigs[ref]
        if ref in pols:
            return "policy", ref, pols[ref]
        if for_remove and ref in published:
            return ("signal" if ref.startswith("s") else "policy"), ref, None
        sid, pid = sig_names.get(ref), pol_names.get(ref)
        if sid is not None and pid is not None:
            raise InvalidMachine(f"ambiguous name {raw_ref!r} matches both signal {sid} and policy {pid}; "
                                 "use its engine ID")
        if sid is not None:
            return "signal", sid, sigs[sid]
        if pid is not None:
            return "policy", pid, pols[pid]
        if for_remove:
            matches = [info["id"] for info in lib.values() if info["author"] == seat and info["name"] == ref]
            if len(matches) == 1:
                return ("signal" if matches[0].startswith("s") else "policy"), matches[0], None
            if len(matches) > 1:
                raise InvalidMachine(f"ambiguous name {raw_ref!r} matches multiple published entries; use its engine ID")
        raise InvalidMachine(f"cannot {'unpublish' if for_remove else 'publish'} unknown signal or policy {raw_ref!r}")

    raw_remove = patch.get("remove", [])
    if raw_remove is None:
        raw_remove = []
    if not isinstance(raw_remove, list):
        raise InvalidMachine("publish.remove must be a list of signal or policy ids or names")
    removes = []
    for ref in raw_remove:
        _, item_id, _ = resolve_own(ref, for_remove=True)
        if item_id not in published:
            raise InvalidMachine(f"cannot unpublish {ref!r}: not in the library")
        published.discard(item_id)
        if item_id not in removes:
            removes.append(item_id)

    raw_set = patch.get("set", [])
    if raw_set is None:
        raw_set = []
    if not isinstance(raw_set, list):
        raise InvalidMachine("publish.set must be a list of signal or policy ids or names")
    sets = []
    for ref in raw_set:
        kind, item_id, rec = resolve_own(ref, for_remove=False)
        if rec.get("import"):
            raise InvalidMachine(f"cannot publish imported {kind} {ref!r}; only your own signals and policies "
                                 "can be published")
        published.add(item_id)
        if item_id in removes:
            removes.remove(item_id)
        if item_id not in sets:
            sets.append(item_id)
    return {"remove": removes, "set": sets}


def validate_signal_patch(state, seat, patch, charge=None, max_depth=R.MAX_PROGRAM_DEPTH):
    """Validate a signals patch `{"set": [...], "remove": [...]}` against `seat`'s current (or pending) machine.

    Returns a normalized copy of the patch or raises InvalidMachine.
    """
    if not isinstance(patch, dict):
        raise InvalidMachine('signals patch must be an object {"set": [...], "remove": [...]}')
    extra = set(patch) - {"set", "remove"}
    if extra:
        raise InvalidMachine(f"unknown keys in signals patch: {sorted(extra)}")
    m = state["seat"][seat]["auto"].get("machine")
    if not m:
        raise InvalidMachine("machines are switched off")
    sw = state.get("switches") or {}
    # Simulate current live signals to check name collisions accurately
    live = dict(m["signals"])
    names = {v["name"]: sid for sid, v in live.items()}
    next_sig = m["next_sig"]

    raw_remove = patch.get("remove", [])
    if raw_remove is None:
        raw_remove = []
    if not isinstance(raw_remove, list):
        raise InvalidMachine("signals.remove must be a list of signal ids or names")
    removes = []
    for ref in raw_remove:
        if not isinstance(ref, str) or not ref:
            raise InvalidMachine("signals.remove entries must be non-empty strings")
        sid = ref if ref in live else names.get(ref)
        if sid is None:
            raise InvalidMachine(f"cannot remove unknown signal {ref!r}")
        del names[live.pop(sid)["name"]]
        removes.append(sid)

    raw_set = patch.get("set", [])
    if raw_set is None:
        raw_set = []
    if not isinstance(raw_set, list):
        raise InvalidMachine("signals.set must be a list of signal definitions")
    sets = []
    for item in raw_set:
        if not isinstance(item, dict):
            raise InvalidMachine("each entry in signals.set must be an object")
        is_import = "import" in item
        if is_import:
            bad_keys = sorted(set(item) - {"import", "id", "name"})
            if bad_keys:
                raise InvalidMachine(f"imported signal cannot set {bad_keys}; use only 'import', optional 'id' and 'name'")
            entry, author, _, author_rec = _resolve_library_import(state, item["import"], "signal")
            kind = author_rec["kind"]
        else:
            entry = author = author_rec = None
            kind = item.get("kind")
            if kind not in SIGNAL_KINDS:
                raise InvalidMachine(f"signal kind must be one of {SIGNAL_KINDS}, got {kind!r}")
        raw_id, raw_name = _patch_identity(item, m["signals"], live, names, "signal")
        if raw_name is not None and (not isinstance(raw_name, str) or not SIG_NAME_RE.fullmatch(raw_name)):
            raise InvalidMachine(f"invalid signal name {raw_name!r}: use 1-120 ASCII letters, digits, '-' or '_'")
        # Find target existing signal by id, else by name
        target_sid = raw_id if raw_id is not None else (names.get(raw_name) if raw_name is not None else None)
        if target_sid is None:
            target_sid = f"s{next_sig}"
            next_sig += 1
            if target_sid in names:
                raise InvalidMachine(f"signal id {target_sid!r} collides with existing signal {names[target_sid]}")
            is_new = True
        else:
            is_new = False
        if raw_name is not None and SIG_ID_RE.fullmatch(raw_name) and (is_new or live[target_sid]["name"] != raw_name):
            raise InvalidMachine(f"signal name {raw_name!r} is reserved for engine IDs")
        if raw_name is not None:
            name = raw_name
        elif not is_new:
            name = live[target_sid]["name"]
        elif is_import:
            name = _default_import_name(author_rec["name"], target_sid, SIG_ID_RE, live, names)
        else:
            name = target_sid
        # Check name uniqueness against other live signals (both names and IDs)
        collision = name if name in live else names.get(name)
        if collision is not None and collision != target_sid:
            raise InvalidMachine(f"signal name {name!r} collides with existing signal {collision}")
        if not is_new:
            names.pop(live[target_sid]["name"])
        names[name] = target_sid
        norm = {"target": None if is_new else target_sid, "name": name, "kind": kind}
        sig_label = f"computed signal {name!r}" + (f" (import {entry})" if is_import else "")
        src_item = author_rec if is_import else item
        if is_import:
            norm.update({"import": entry, "import_author": author, "import_version": author_rec["version"]})
        if kind == "computed":
            if "expr" not in src_item:
                raise InvalidMachine(f"{sig_label} needs an 'expr'")
            expr = _copy_json(src_item["expr"]) if is_import else src_item["expr"]
            seat_limit = seat_node_budget(state)
            if _check_nesting(expr, max_depth, seat_limit):
                raise InvalidMachine(
                    f"{sig_label}: nesting exceeds the limit of {max_depth} levels"
                )
            try:
                validate_expr(expr, sw, max_nodes=seat_limit, charge=charge)
            except InvalidExpr as why:
                raise InvalidMachine(f"{sig_label}: {why}") from None
            norm["expr"] = expr
            norm["reads_today"] = signal_references(expr, author if is_import else seat, _CURRENT_SIGNAL_READS, me_seat=seat)
            if "initial" in src_item:
                init = src_item["initial"]
                if not (isinstance(init, bool) or (_is_int(init) and -INT_BOUND <= init <= INT_BOUND)):
                    raise InvalidMachine(f"{sig_label}: initial must be a boolean or integer")
                norm["initial"] = init
        elif kind == "latch":
            init = src_item.get("initial", False)
            if not isinstance(init, bool):
                raise InvalidMachine(f"latch signal {name!r}: initial must be a boolean")
            norm["initial"] = init
        elif kind == "pulse":
            norm["initial"] = False
        elif kind == "counter":
            init = src_item.get("initial", 0)
            if not _is_int(init) or not -INT_BOUND <= init <= INT_BOUND:
                raise InvalidMachine(f"counter signal {name!r}: initial must be an integer within +/-{INT_BOUND}")
            norm["initial"] = init
        live[target_sid] = norm
        sets.append(norm)
    graph_cost = sum(_dependency_cost(_current_refs(sig, seat), state["seats"]) for sig in live.values()
                     if sig["kind"] == "computed" and not sig.get("import_broken"))
    if graph_cost > seat_node_budget(state):
        imp_entries = [item["import"] for item in sets if "import" in item]
        suffix = f" (including import {', '.join(imp_entries)})" if imp_entries else ""
        raise InvalidMachine(f"signal dependencies exceed your daily evaluation budget{suffix}")
    return {"remove": removes, "set": sets}


def apply_signal_patch(state, seat, patch, imported_out=None):
    """Apply a validated signal patch to `seat`'s machine (at morning activation)."""
    m = state["seat"][seat]["auto"]["machine"]
    sigs = m["signals"]
    for sid in patch.get("remove", ()):
        sigs.pop(sid, None)
    for item in patch.get("set", ()):
        sid = item["target"]
        if sid is None:
            sid = f"s{m['next_sig']}"
            m["next_sig"] += 1
        old = sigs.get(sid, {})
        kind = item["kind"]
        if old.get("kind") == kind and not old.get("import_broken") and not old.get("fresh"):
            rec = dict(old)
        else:
            value = item.get("initial") if kind != "computed" else None
            rec = dict(value=value, live_value=value, prev_value=None, next_value=value,
                       fresh=True, rose=False, cycle_fallback=False, broken=False, error="",
                       eval_eid="", prev_eid="", last_write_day=0, last_write_eid="", pulse_day=0)
        rec.update(id=sid, name=item["name"], kind=kind, version=old.get("version", 0) + 1)
        if "import" in item:
            is_new_imp = old.get("import") != item["import"] or old.get("import_broken")
            rec.update({"import": item["import"], "import_author": item["import_author"],
                        "import_version": item["import_version"], "import_broken": False, "import_error": ""})
            rec.pop("import_broken_version", None)
            if imported_out is not None and is_new_imp:
                imported_out.append((sid, rec))
        else:
            for k in ("import", "import_author", "import_version", "import_broken",
                      "import_error", "import_broken_version"):
                rec.pop(k, None)
        if kind == "computed":
            rec.update(expr=item["expr"], reads_today=_current_refs(item, seat))
        else:
            rec.pop("expr", None)
            rec.pop("reads_today", None)
        if "initial" in item:
            rec["initial"] = item["initial"]
        else:
            rec.pop("initial", None)
        sigs[sid] = rec


WRITE_OPS = {"set_signal": "set", "add_signal": "add", "pulse": "pulse", "clear_signal": "clear"}
WRITE_CONFLICT = "conflicting writes"


def write_signal(d, writer_seat, owner, ref, op, value=None, writer_kind="manual", writer_ref="", cause_eid="",
                 phase="actions", step_index=None):
    if writer_seat != owner:
        raise InvalidWrite("writes are owner-only")
    sid, sig = resolve_signal(d.state, owner, ref)
    if sig is None:
        raise InvalidWrite(f"unknown signal {ref!r}")
    if sig.get("import_broken"):
        raise InvalidWrite(f"imported signal {ref!r} ({sig.get('import', '')}) is broken")
    kind = sig["kind"]
    if op in ("clear", "pulse") and value is not None:
        raise InvalidWrite(f"{op} takes no value")
    if kind == "computed":
        raise InvalidWrite("computed signals cannot be written")
    if op == "clear":
        result = 0 if kind == "counter" else False
    elif kind == "pulse" and op == "pulse":
        result = True
    elif kind == "latch" and op == "set" and isinstance(value, bool):
        result = value
    elif kind == "counter" and op in ("add", "set") and _is_int(value):
        result = value
        if op == "set" and abs(value) > INT_BOUND:
            raise InvalidWrite("counter exceeds safe integer bound")
    else:
        raise InvalidWrite(f"invalid {kind} write: {op!r}, {value!r}")
    sig.setdefault("writes", []).append((op, value, result, writer_kind, writer_ref, cause_eid, step_index))


def _combined_write(sig):
    writes = sig.get("writes", [])
    start = sig["start_value"]
    if not writes:
        return start, ""
    op, arg, value = writes[0][:3]
    if any(w[0] != op or (op != "add" and w[1] != arg) for w in writes):
        return start, WRITE_CONFLICT
    if op == "add":
        value = start + sum(w[1] for w in writes)
        if abs(value) > INT_BOUND:
            return start, "counter exceeds safe integer bound"
    return value, ""


def components(nodes, deps):
    """Iterative Tarjan. Walking input edges emits dependencies first."""
    # Iterative Tarjan's SCC algorithm
    index_counter = 0
    indices = [-1] * len(nodes)
    lowlink = [-1] * len(nodes)
    on_stack = [False] * len(nodes)
    tarjan_stack = []
    sccs = []

    for start in range(len(nodes)):
        if indices[start] != -1:
            continue
        call_stack = [(start, 0)]
        indices[start] = lowlink[start] = index_counter
        index_counter += 1
        tarjan_stack.append(start)
        on_stack[start] = True

        while call_stack:
            u, ni = call_stack[-1]
            nbrs = deps[u]
            if ni < len(nbrs):
                call_stack[-1] = (u, ni + 1)
                v = nbrs[ni]
                if indices[v] == -1:
                    indices[v] = lowlink[v] = index_counter
                    index_counter += 1
                    tarjan_stack.append(v)
                    on_stack[v] = True
                    call_stack.append((v, 0))
                elif on_stack[v]:
                    if indices[v] < lowlink[u]:
                        lowlink[u] = indices[v]
            else:
                call_stack.pop()
                if call_stack:
                    parent = call_stack[-1][0]
                    if lowlink[u] < lowlink[parent]:
                        lowlink[parent] = lowlink[u]
                if lowlink[u] == indices[u]:
                    comp = []
                    while True:
                        w = tarjan_stack.pop()
                        on_stack[w] = False
                        comp.append(w)
                        if w == u:
                            break
                    comp.sort()
                    sccs.append(comp)

    return [[nodes[i] for i in comp] for comp in sccs]


def _truthy(val):
    return val is True or (_is_int(val) and val > 0)


def make_live_signal_reader(state, reader_seat, names=None):
    def read(owner, name, mode, ctx):
        if names is None:
            sid, sig = resolve_signal(state, owner, name)
        else:
            sid = names.get(owner, {}).get(name)
            sig = state["seat"][owner]["auto"]["machine"]["signals"].get(sid)
        ref = f"{owner}/{sid or name}"
        yesterday = mode == "prev"
        absent = sig is None or bool(sig.get("import_broken"))
        if mode == "exists":
            value = not absent
        elif absent:
            value = MISSING
        elif yesterday:
            value = sig["prev_value"]
        elif mode == "rose":
            value = sig["rose"]
        else:
            value = sig["value"]
        cause = sig["prev_eid" if yesterday else "eval_eid"] if sig else ""
        if value is None or value is MISSING:
            err = ((sig.get("import_error") or sig.get("error")) if sig else None) or "missing signal value"
            ctx.record_read("signal", ref=ref, mode=mode, broken=True, error=err, cause_eid=cause)
            return MISSING
        ctx.record_read("signal", ref=ref, mode=mode, value=value, value_day=state["day"] - yesterday, cause_eid=cause)
        return value
    return read


def begin_day(state):
    for owner in state["seats"]:
        m = state["seat"][owner]["auto"]["machine"]
        m["nodes_used_yesterday"], m["nodes_used"] = m["nodes_used"], 0
        m["budget_hit_yesterday"], m["budget_hit"] = m["budget_hit"], False
        m["paused"] = []
        for policy in m["policies"].values():
            if "writes" not in policy:
                policy["writes"] = write_indices(policy)
        for sig in m["signals"].values():
            yesterday = sig["value"]
            sig["yesterday"] = {"value": yesterday, "prev_value": sig["prev_value"], "rose": sig["rose"]}
            if sig.get("import_broken"):
                sig.update(prev_value=None, prev_eid=sig["eval_eid"], rose=False,
                           start_value=None, value=None, live_value=None, next_value=None)
                continue
            if sig["fresh"] and yesterday is None:
                yesterday = sig.get("initial", False)
            sig.update(prev_value=yesterday, prev_eid=sig["eval_eid"], rose=False,
                       start_value=False if sig["kind"] == "pulse" else yesterday)
            if sig["kind"] != "computed":
                sig["value"] = sig["live_value"] = sig["start_value"]
    note_wake(state)


def write_indices(policy):
    return {branch: [i for i, step in enumerate(policy[branch]) if step[0].strip().lower() in WRITE_OPS]
            for branch in ("do", "else")}


def graph(state, machines, count_work, collect_cycles=False):
    """Static linking and stratified negation (Datalog/Esterel). prev has no edge today."""
    owners = {s.casefold(): s for s in machines}
    records = {(s, key): rec for s in sorted(machines) for table in ("signals", "policies")
               for key, rec in sorted(machines[s][table].items(), key=lambda item: item[1]["name"])
               if table == "signals" or (not rec.get("import_broken") and any(rec["writes"].values()))}
    nodes = list(records)
    write_steps = sum(len(indices) for (_, key), rec in records.items() if key.startswith("p")
                      for indices in rec["writes"].values())
    # Each record and write step can cost two visits, including the SCC pass. Each can
    # carry one expression capped at a seat's daily share. An expression node can cost
    # one visit plus three per seat candidate (link, number propagation, SCC edge).
    # Size this for the whole prospective graph, including untaken branches and other seats.
    remaining = (len(nodes) + write_steps) * (2 + seat_node_budget(state) * (1 + 3 * len(machines)))

    def charge(n):
        nonlocal remaining
        spent = min(n, remaining)
        remaining -= spent
        count_work(spent)
        if spent < n:
            raise InvalidMachine("save check exceeded its linking allowance")

    ids = {node: i for i, node in enumerate(nodes)}
    names = {(s, rec["name"]): key for (s, key), rec in records.items() if key.startswith("s")}
    names.update({node: node[1] for node in nodes if node[1].startswith("s")})
    deps = [dict() for node in nodes]
    number_users = [[] for node in nodes]
    numeric = {i for i, rec in enumerate(records.values())
               if not rec.get("import_broken") and (
                   rec.get("kind") == "counter"
                   or (rec.get("kind") == "computed" and _is_int(rec.get("initial")))
               )}
    boolean_ops = {"and", "or", "not", "<", "<=", ">", ">=", "==", "!=", "exists", "can_afford",
                   "flag", "has_request", "trader_open", "trader_announced", "sig_exists", "rose",
                   "monument", "project_contributed"}
    text_ops = {"me", "this_seat", "first_seat", "first_order", "best_trader", "best_listing", "request_from"}
    def edge(src, dst, negative):
        incoming = deps[ids[dst]]
        i = ids[src]
        incoming[i] = negative or incoming.get(i, False)

    for node, rec in records.items():
        charge(1)
        seat, key = node
        default_seat = rec.get("import_author") or seat
        todo = []
        if key.startswith("p"):
            todo.append((rec["when"], False, False))
            for branch in ("do", "else"):
                for idx in rec["writes"][branch]:
                    step = rec[branch][idx]
                    charge(1)
                    verb = step[0].strip().lower()
                    target = step[1]
                    owner, name = target.split("/", 1) if "/" in target else (seat, target)
                    sid = names.get((seat, name))
                    if (sid and owners.get(owner.strip().lstrip("@").casefold()) == seat
                            and not records[seat, sid].get("import_broken")):
                        positive = verb == "pulse" or (verb == "set_signal" and step[2] is True)
                        edge(node, (seat, sid), branch == "else" or not positive)
                    todo.extend((arg, True, False) for arg in step[2:])
        elif rec["kind"] == "computed" and not rec.get("import_broken"):
            todo.append((rec["expr"], False, True))
        while todo:
            expr, neg, result = todo.pop()
            charge(1)
            if not isinstance(expr, list):
                if result and _is_int(expr):
                    numeric.add(ids[node])
                continue
            op, args = expr[0], expr[1:]
            if op in _SIGNAL_READS:
                if op == "sig_exists":
                    continue
                if len(args) == 2:
                    owner, name = args
                else:
                    owner, name = args[0].split("/", 1) if "/" in args[0] else (default_seat, args[0])
                if owner == ["this_seat"]:
                    candidates = machines
                elif owner == ["me"]:
                    candidates = (seat,)
                else:
                    candidates = (owners.get(owner.strip().lstrip("@").casefold()),)
                for candidate in candidates:
                    charge(1)
                    sid = names.get((candidate, name))
                    if sid and not records[candidate, sid].get("import_broken"):
                        if result and op in ("sig", "prev"):
                            number_users[ids[candidate, sid]].append(ids[node])
                        if op != "prev":
                            edge((candidate, sid), node, neg or op == "rose")
            else:
                if result and op not in boolean_ops | text_ops | {"if", "default"}:
                    numeric.add(ids[node])
                for i, arg in enumerate(args):
                    positive = op in ("and", "or") or (op == "if" and i > 0)
                    todo.append((arg, neg or not positive, result and (op == "default" or (op == "if" and i > 0))))
    # Lustre number feedback: aliases and value branches inherit the source type.
    work = deque(sorted(numeric))
    while work:
        for target in number_users[work.popleft()]:
            charge(1)
            if target not in numeric:
                numeric.add(target)
                work.append(target)
    charge(len(nodes) + sum(map(len, deps)))
    ordered = components(nodes, [list(row) for row in deps])
    plan = []
    bad_cycles = []
    for comp in ordered:
        members = {ids[node] for node in comp}
        local = {i: [] for i in members}
        cycle_reason = None
        for dst in comp:
            incoming = deps[ids[dst]]
            for src, negative in incoming.items():
                if src in members:
                    if negative or ids[dst] in numeric:
                        labels = ", ".join(
                            f"{s}/{records[s, k]['name']} (import {records[s, k]['import']})"
                            if records[s, k].get("import") else f"{s}/{records[s, k]['name']}"
                            for s, k in comp
                        )
                        cycle_reason = f"same-day loop through {labels}; use prev"
                        if not collect_cycles:
                            raise InvalidMachine(cycle_reason)
                        break
                    local[src].append(list(dst))
            if cycle_reason is not None:
                break
        if cycle_reason is not None:
            bad_cycles.append((comp, cycle_reason))
        else:
            plan.append([[list(node), local[ids[node]]] for node in comp])
    links = {s: {} for s in machines}
    for (s, name), sid in names.items():
        links[s][name] = sid
    result = {"components": plan, "names": links}
    return (result, bad_cycles) if collect_cycles else result


def save_patch(d, seat, raw):
    state = d.state
    work = 0

    def charge(n):
        nonlocal work
        work += n

    try:
        # Validation already caps each expression and action list at the daily share.
        # Both validation and linking contribute to this edit's own work meter.
        changes = {key: validate(state, seat, raw[key], charge) for key, validate in
                   (("signals", validate_signal_patch), ("policies", validate_policies_patch)) if key in raw}
        check_types(state, seat, changes, charge)
        _link_patch(state, seat, changes, charge)
        m = state["seat"][seat]["auto"]["machine"]
        for key, kind, prefix, next_id in (("signals", "signal", "s", m["next_sig"]),
                                           ("policies", "policy", "p", m["next_policy"])):
            if key not in changes:
                continue
            for given, item in zip(raw[key].get("set") or (), changes[key]["set"]):
                target = item["target"]
                if target is None:
                    target = f"{prefix}{next_id}"
                    next_id += 1
                if given.get("id") is not None and (item["target"] is None or given["id"] != target):
                    d.log(seat, f"{kind} {item['name']} uses engine ID {target}")
    finally:
        d.event("actions", "machine_work", seat, stage="save", eval_nodes=work)


def _link_patch(state, seat, changes, charge):
    m = state["seat"][seat]["auto"]["machine"]
    pending = {**(m["pending_patch"] or {}), **changes}
    norm = changes.get("policies")
    if "signals" not in changes and not any(any(r["writes"].values()) for r in norm["set"]):
        changed = set(norm["remove"]) | {r["target"] for r in norm["set"]}
        if not any(any(m["policies"][pid]["writes"].values()) for pid in changed if pid in m["policies"]):
            # Policies without outputs are sinks. They always form the last stratum.
            m["pending_patch"] = pending
            return
    machines = {}
    for owner in state["seats"]:
        active = state["seat"][owner]["auto"]["machine"]
        patch = pending if owner == seat else active["pending_patch"]
        if patch:
            active = {**active, "signals": dict(active["signals"]),
                      "policies": dict(active["policies"]), "policy_order": list(active["policy_order"])}
            view = {"seat": {owner: {"auto": {"machine": active}}}}
            if "signals" in patch:
                apply_signal_patch(view, owner, patch["signals"])
            if "policies" in patch:
                apply_policies_patch(view, owner, patch["policies"])
        machines[owner] = active
    state["pending_machine_plan"] = graph(state, machines, charge)
    m["pending_patch"] = pending


def _id_num(item_id):
    return int(item_id[1:]) if len(item_id) > 1 and item_id[1:].isdigit() else 0


def _format_import_err(entry, why):
    msg = str(why)
    return (msg if entry in msg else f"{entry}: {msg}")[:200]


def _stage_import_candidate(state, seat, kind, local_id, rec, info, author_rec):
    """Build a statically validated staged candidate record for one imported signal or policy.
    Raises InvalidMachine / InvalidExpr if syntax, nesting, or part-1 step rules fail."""
    entry, author = info["entry"], info["author"]
    sw = state.get("switches") or {}
    seat_limit = seat_node_budget(state)
    if kind == "signal":
        cand_kind = author_rec["kind"]
        sig_label = f"computed signal {rec['name']!r} (import {entry})"
        cand = {
            **rec,
            "id": local_id, "name": rec["name"], "kind": cand_kind,
            "import": entry, "import_author": author, "import_version": info["version"],
            "import_broken": False, "import_error": "",
        }
        cand.pop("import_broken_version", None)
        if cand_kind == "computed":
            expr = _copy_json(author_rec["expr"])
            if _check_nesting(expr, R.MAX_PROGRAM_DEPTH, seat_limit):
                raise InvalidMachine(f"{sig_label}: nesting exceeds the limit of {R.MAX_PROGRAM_DEPTH} levels")
            try:
                validate_expr(expr, sw, max_nodes=seat_limit)
            except InvalidExpr as why:
                raise InvalidMachine(f"{sig_label}: {why}") from None
            cand["expr"] = expr
            cand["reads_today"] = signal_references(expr, author, _CURRENT_SIGNAL_READS, me_seat=seat)
        else:
            cand.pop("expr", None)
            cand.pop("reads_today", None)
        if "initial" in author_rec:
            cand["initial"] = author_rec["initial"]
        else:
            cand.pop("initial", None)
        return cand
    # kind == "policy"
    when = _copy_json(author_rec["when"])
    do = _copy_json(author_rec["do"])
    els = _copy_json(author_rec.get("else", []))
    label = f"policy {rec['name']!r} (import {entry})"
    if _check_nesting(when, R.MAX_PROGRAM_DEPTH, seat_limit):
        raise InvalidMachine(f"{label} when: nesting exceeds the limit of {R.MAX_PROGRAM_DEPTH} levels")
    try:
        validate_expr(when, sw, max_nodes=seat_limit)
    except InvalidExpr as why:
        raise InvalidMachine(f"{label} when: {why}") from None
    if _check_nesting(do, R.MAX_PROGRAM_DEPTH, seat_limit):
        raise InvalidMachine(f"{label} do: nesting exceeds the limit of {R.MAX_PROGRAM_DEPTH} levels")
    try:
        validate_action_list(do, sw, allow_empty=False, max_nodes=seat_limit, branch="do", policy_label=label)
    except InvalidMachine as why:
        raise InvalidMachine(str(why) if entry in str(why) else f"{label}: {why}") from None
    if _check_nesting(els, R.MAX_PROGRAM_DEPTH, seat_limit):
        raise InvalidMachine(f"{label} else: nesting exceeds the limit of {R.MAX_PROGRAM_DEPTH} levels")
    try:
        validate_action_list(els, sw, allow_empty=True, max_nodes=seat_limit, branch="else", policy_label=label)
    except InvalidMachine as why:
        raise InvalidMachine(str(why) if entry in str(why) else f"{label}: {why}") from None
    cand = {
        "id": local_id, "name": rec["name"], "version": rec["version"],
        "when": when, "do": do, "else": els,
        "import": entry, "import_author": author, "import_version": info["version"],
        "import_broken": False, "import_error": "",
    }
    cand["writes"] = write_indices(cand)
    return cand


def _seat_import_type_errors(state, seat, staged, active_imp_sigs, active_imp_pols, skip_keys, changed_imports):
    """Return {(seat, kind, local_id): reason} for any active staged import on `seat` that fails type or write checks
    (including own signals/policies on `seat` made invalid by an imported signal's type or kind)."""
    sm = staged[seat]
    signals, policies = sm["signals"], sm["policies"]
    sig_ids = {sig["name"]: sid for sid, sig in signals.items()}
    env = _TypeEnv(state, seat, signals, sig_ids, charge=None, machines=staged)
    errs = {}

    def own_target(raw_owner, name):
        if not _own_ref(raw_owner, seat):
            return None
        return name if name in signals else sig_ids.get(name)

    def own_reads(exprs_list, default_seat=seat):
        out = set()
        for e in exprs_list:
            for o, n in signal_references(e, default_seat, {"sig", "prev"}, me_seat=seat):
                sid = own_target(o, n)
                if sid is not None:
                    out.add(sid)
        return out

    def pick_blame(cands):
        ordered = sorted(cands, key=_sig_num)
        changed = [sid for sid in ordered if (seat, "signal", sid) in changed_imports]
        return changed or ordered

    valid_imp_sigs = []
    for sid in active_imp_sigs:
        if (seat, "signal", sid) in skip_keys:
            continue
        sig = signals[sid]
        entry = sig["import"]
        if sig["kind"] == "computed":
            sig_label = f"computed signal {sig['name']!r} (import {entry})"
            try:
                types = infer_type(sig["expr"], env.reader(sig["import_author"]), None)
            except InvalidExpr as why:
                env.memo.setdefault((seat, sid), ANY_TYPE)
                errs[(seat, "signal", sid)] = _format_import_err(entry, f"{sig_label}: {why}")
                continue
            env.memo.setdefault((seat, sid), (types & _TBI) or ANY_TYPE)
            if not types & _TBI:
                errs[(seat, "signal", sid)] = _format_import_err(
                    entry, f"{sig_label}: its expression gives {type_words(types)}, never a boolean or an integer"
                )
                continue
        valid_imp_sigs.append(sid)

    if valid_imp_sigs:
        valid_imp_set = set(valid_imp_sigs)
        dependents = {}
        for sid, sig in signals.items():
            if sig["kind"] == "computed" and "import" not in sig:
                for dep in own_reads([sig["expr"]], seat):
                    dependents.setdefault(dep, []).append(sid)
        sources = {sid: {sid} for sid in valid_imp_sigs}
        work = deque(sorted(sources, key=_sig_num))
        while work:
            src = work.popleft()
            src_imps = sources[src]
            for dst in dependents.get(src, ()):
                dst_imps = sources.setdefault(dst, set())
                if not src_imps <= dst_imps:
                    dst_imps.update(src_imps)
                    work.append(dst)

        for osid in sorted(signals, key=_sig_num):
            osig = signals[osid]
            if "import" in osig or osig["kind"] != "computed" or osid not in sources:
                continue
            try:
                types = infer_type(osig["expr"], env.reader(seat), None)
            except InvalidExpr as why:
                env.memo.setdefault((seat, osid), ANY_TYPE)
                for bsid in pick_blame(sources[osid]):
                    entry = signals[bsid]["import"]
                    errs.setdefault((seat, "signal", bsid),
                                    _format_import_err(entry, f"computed signal {osig['name']!r}: {why}"))
                continue
            env.memo.setdefault((seat, osid), (types & _TBI) or ANY_TYPE)
            if not types & _TBI:
                for bsid in pick_blame(sources[osid]):
                    entry = signals[bsid]["import"]
                    errs.setdefault((seat, "signal", bsid), _format_import_err(
                        entry,
                        f"computed signal {osig['name']!r}: its expression gives {type_words(types)}, "
                        f"never a boolean or an integer"
                    ))

        for pid in sm["policy_order"]:
            pol = policies.get(pid)
            if pol is None or "import" in pol:
                continue
            when_imps = {imp for dep in own_reads([pol["when"]], seat) for imp in sources.get(dep, ())}
            branch_read_imps = {}
            branch_write_imps = {}
            for branch in ("do", "else"):
                b_exprs = [e for step in pol[branch] for e in _step_exprs(step)]
                branch_read_imps[branch] = {imp for dep in own_reads(b_exprs, seat) for imp in sources.get(dep, ())}
                w_imps = set()
                for step in pol[branch]:
                    if step[0].strip().lower() in WRITE_OPS:
                        ref = step[1]
                        o, n = ref.split("/", 1) if "/" in ref else (seat, ref)
                        tsid = own_target(o, n)
                        if tsid in valid_imp_set:
                            w_imps.add(tsid)
                branch_write_imps[branch] = w_imps
            if not (when_imps or branch_read_imps["do"] or branch_read_imps["else"]
                    or branch_write_imps["do"] or branch_write_imps["else"]):
                continue
            pol_read = env.reader(seat)
            label = f"policy {pol['name']!r}"
            if when_imps:
                try:
                    types = infer_type(pol["when"], pol_read, None)
                    if not types & _TB:
                        raise InvalidExpr(f"the condition must be a boolean, but {_short(pol['when'])} gives "
                                          f"{type_words(types)}")
                except InvalidExpr as why:
                    for bsid in pick_blame(when_imps):
                        entry = signals[bsid]["import"]
                        errs.setdefault((seat, "signal", bsid), _format_import_err(entry, f"{label} when: {why}"))
                    continue
            for branch in ("do", "else"):
                b_imps = branch_read_imps[branch] | branch_write_imps[branch]
                if not b_imps:
                    continue
                err = _check_step_list(pol[branch], branch, pol_read, signals, sig_ids, seat, None)
                if err is not None:
                    where, why = err
                    for bsid in pick_blame(b_imps):
                        entry = signals[bsid]["import"]
                        errs.setdefault((seat, "signal", bsid), _format_import_err(entry, f"{label} {where}: {why}"))
                    break

    for pid in active_imp_pols:
        if (seat, "policy", pid) in skip_keys:
            continue
        pol = policies[pid]
        entry = pol["import"]
        label = f"policy {pol['name']!r} (import {entry})"
        pol_read = env.reader(pol["import_author"])
        try:
            types = infer_type(pol["when"], pol_read, None)
            if not types & _TB:
                raise InvalidExpr(f"the condition must be a boolean, but {_short(pol['when'])} gives "
                                  f"{type_words(types)}")
        except InvalidExpr as why:
            errs[(seat, "policy", pid)] = _format_import_err(entry, f"{label} when: {why}")
            continue
        for branch in ("do", "else"):
            err = _check_step_list(pol[branch], branch, pol_read, signals, sig_ids, seat, None, import_entry=entry)
            if err is not None:
                where, why = err
                errs[(seat, "policy", pid)] = _format_import_err(entry, f"{label} {where}: {why}")
                break

    return errs


def _activate_library(state, d, publish_patches, patched_seats=(), newly_imported=()):
    """Apply pending publish/unpublish patches, stage all morning library updates and import changes together,
    check the resulting programs as one set (breaking conflicting changed imports symmetrically with no seat-position
    advantage), commit updates/breaks, emit lineage events, and rebuild the machine plan if anything changed."""
    lib = state.get("library")
    if lib is None:
        return
    patched_seats = set(patched_seats)
    newly_imported = set(newly_imported)
    has_any_import = any(
        "import" in rec
        for s in state["seats"]
        for table in ("signals", "policies")
        for rec in state["seat"][s]["auto"]["machine"][table].values()
    )
    if not lib and not publish_patches and not has_any_import:
        return

    lib_changed = False
    for seat in state["seats"]:
        pub = publish_patches.get(seat)
        if not pub:
            continue
        m = state["seat"][seat]["auto"]["machine"]
        for item_id in pub.get("remove", ()):
            entry = f"{seat}/{item_id}"
            info = lib.pop(entry, None)
            if info is not None:
                d.event("open", "library_unpublished", seat, entry=entry, kind=info["kind"], reason="removed")
                lib_changed = True
        for item_id in pub.get("set", ()):
            kind = "signal" if item_id.startswith("s") else "policy"
            table = "signals" if kind == "signal" else "policies"
            rec = m[table].get(item_id)
            if rec is None or rec.get("import"):
                continue
            entry = f"{seat}/{item_id}"
            if entry not in lib:
                lib[entry] = {"entry": entry, "author": seat, "id": item_id, "kind": kind,
                              "name": rec["name"], "version": rec["version"],
                              "published_day": d.day, "updated_day": d.day}
                d.event("open", "library_published", seat, entry=entry, kind=kind, name=rec["name"],
                        version=rec["version"])
                lib_changed = True

    updated_entries = []
    for entry in sorted(list(lib)):
        info = lib[entry]
        author, item_id, kind = info["author"], info["id"], info["kind"]
        table = "signals" if kind == "signal" else "policies"
        rec = state["seat"][author]["auto"]["machine"][table].get(item_id)
        if rec is None or rec.get("import"):
            lib.pop(entry)
            d.event("open", "library_unpublished", author, entry=entry, kind=kind, reason="deleted")
            lib_changed = True
        elif rec["version"] != info["version"]:
            info["version"] = rec["version"]
            info["name"] = rec["name"]
            info["updated_day"] = d.day
            updated_entries.append(entry)
            lib_changed = True

    synced_importers = {}
    final_plan = None
    if has_any_import:
        # Stage every seat's machine and all candidate import updates together before checking.
        staged = {}
        for s in state["seats"]:
            m = state["seat"][s]["auto"]["machine"]
            staged[s] = {
                **m,
                "signals": {k: dict(v) for k, v in m["signals"].items()},
                "policies": {k: dict(v) for k, v in m["policies"].items()},
                "policy_order": list(m["policy_order"]),
            }

        orig = {}
        changed_imports = set()
        broken_reasons = {}  # (seat, kind, local_id) -> (broken_version_or_None, reason)

        for seat in state["seats"]:
            m = state["seat"][seat]["auto"]["machine"]
            for kind, table in (("signal", "signals"), ("policy", "policies")):
                ids = sorted(m["signals"], key=_sig_num) if kind == "signal" else list(m["policy_order"])
                for local_id in ids:
                    rec = m[table].get(local_id)
                    if rec is None or "import" not in rec:
                        continue
                    key = (seat, kind, local_id)
                    orig[key] = rec
                    entry, author = rec["import"], rec["import_author"]
                    info = lib.get(entry)
                    was_broken = bool(rec.get("import_broken"))
                    if (key in newly_imported or info is None or rec.get("import_version") != info["version"]
                            or was_broken or author in patched_seats):
                        changed_imports.add(key)
                    if info is None:
                        author_item_id = entry.split("/", 1)[1]
                        author_still_has = author_item_id in state["seat"][author]["auto"]["machine"][table]
                        reason = f"library entry {entry} was {'removed' if author_still_has else 'deleted'}"
                        broken_reasons[key] = (None, reason)
                        staged[seat][table][local_id]["import_broken"] = True
                    else:
                        author_rec = state["seat"][author]["auto"]["machine"][table].get(info["id"])
                        try:
                            cand = _stage_import_candidate(state, seat, kind, local_id, rec, info, author_rec)
                            staged[seat][table][local_id] = cand
                        except (InvalidMachine, InvalidExpr) as why:
                            broken_reasons[key] = (info["version"], _format_import_err(entry, why))
                            staged[seat][table][local_id]["import_broken"] = True

        seat_limit = seat_node_budget(state)
        while True:
            newly_failed = {}

            # 1. Required author signal dependencies for every active staged import
            for seat in state["seats"]:
                sm = staged[seat]
                for kind, table in (("signal", "signals"), ("policy", "policies")):
                    ids = sorted(sm["signals"], key=_sig_num) if kind == "signal" else list(sm["policy_order"])
                    for local_id in ids:
                        rec = sm[table].get(local_id)
                        if rec is None or "import" not in rec or rec.get("import_broken"):
                            continue
                        entry, author = rec["import"], rec["import_author"]
                        exprs = (
                            [rec["expr"]] if kind == "signal" and rec["kind"] == "computed"
                            else ([rec["when"]]
                                  + [e for b in ("do", "else") for step in rec[b] for e in _step_exprs(step)])
                            if kind == "policy" else ()
                        )
                        if not exprs:
                            continue
                        label = (f"computed signal {rec['name']!r} (import {entry})" if kind == "signal"
                                 else f"policy {rec['name']!r} (import {entry})")
                        try:
                            _check_author_deps(state, seat, author, exprs, entry, label, machines=staged)
                        except InvalidMachine as why:
                            newly_failed[(seat, kind, local_id)] = _format_import_err(entry, why)

            # 2. Per-seat dependency budget & static type/write checks on staged programs
            for seat in state["seats"]:
                sm = staged[seat]
                active_imp_sigs = [
                    sid for sid in sorted(sm["signals"], key=_sig_num)
                    if "import" in sm["signals"][sid] and not sm["signals"][sid].get("import_broken")
                    and (seat, "signal", sid) not in newly_failed
                ]
                active_imp_pols = [
                    pid for pid in sm["policy_order"]
                    if pid in sm["policies"] and "import" in sm["policies"][pid]
                    and not sm["policies"][pid].get("import_broken")
                    and (seat, "policy", pid) not in newly_failed
                ]
                if not active_imp_sigs and not active_imp_pols:
                    continue
                graph_cost = sum(
                    _dependency_cost(_current_refs(sig, seat), state["seats"])
                    for sid, sig in sm["signals"].items()
                    if sig["kind"] == "computed" and not sig.get("import_broken")
                    and (seat, "signal", sid) not in newly_failed
                )
                if graph_cost > seat_limit:
                    imp_computed = [sid for sid in active_imp_sigs if sm["signals"][sid]["kind"] == "computed"]
                    cand_drop = [sid for sid in imp_computed if (seat, "signal", sid) in changed_imports] or imp_computed
                    cand_drop.sort(
                        key=lambda sid: (-_dependency_cost(_current_refs(sm["signals"][sid], seat), state["seats"]),
                                         _sig_num(sid))
                    )
                    for sid in cand_drop:
                        if graph_cost <= seat_limit:
                            break
                        entry = sm["signals"][sid]["import"]
                        newly_failed[(seat, "signal", sid)] = (
                            f"signal dependencies exceed your daily evaluation budget (import {entry})"
                        )
                        graph_cost -= _dependency_cost(_current_refs(sm["signals"][sid], seat), state["seats"])

                errs = _seat_import_type_errors(state, seat, staged, active_imp_sigs, active_imp_pols,
                                                newly_failed, changed_imports)
                for key, reason in errs.items():
                    newly_failed.setdefault(key, reason)

            if newly_failed:
                for (seat, kind, local_id), reason in newly_failed.items():
                    table = "signals" if kind == "signal" else "policies"
                    rec = staged[seat][table][local_id]
                    entry = rec["import"]
                    ver = lib[entry]["version"] if entry in lib else None
                    broken_reasons[(seat, kind, local_id)] = (ver, reason)
                    rec["import_broken"] = True
                continue

            # 3. Global cross-agent signal graph check across all staged machines together
            final_plan, bad_cycles = graph(state, staged, lambda _: None, collect_cycles=True)
            if not bad_cycles:
                break
            # Fair, deterministic conflict rule (never favours a seat by position):
            # In each illegal cycle, if any active imports changed today, break all of those changed imports
            # together; otherwise break all active imports in that cycle together.
            cycle_broken = False
            for comp, reason in bad_cycles:
                imp_nodes = []
                for s, k in comp:
                    kind = "signal" if k.startswith("s") else "policy"
                    table = "signals" if kind == "signal" else "policies"
                    rec = staged[s][table].get(k)
                    if rec is not None and "import" in rec and not rec.get("import_broken"):
                        imp_nodes.append((s, kind, k))
                if not imp_nodes:
                    continue
                recovering = [n for n in imp_nodes if orig[n].get("import_broken")]
                changed_in_cycle = [n for n in imp_nodes if n in changed_imports]
                victims = recovering or changed_in_cycle or imp_nodes
                for s, kind, k in victims:
                    table = "signals" if kind == "signal" else "policies"
                    rec = staged[s][table][k]
                    entry = rec["import"]
                    ver = lib[entry]["version"] if entry in lib else None
                    broken_reasons[(s, kind, k)] = (ver, _format_import_err(entry, reason))
                    rec["import_broken"] = True
                    cycle_broken = True
            if not cycle_broken:
                raise InvalidMachine(bad_cycles[0][1])

        # Commit staged results back to live state and emit library_broken / collect synced_importers
        for seat in state["seats"]:
            m = state["seat"][seat]["auto"]["machine"]
            for kind, table in (("signal", "signals"), ("policy", "policies")):
                ids = sorted(m["signals"], key=_sig_num) if kind == "signal" else list(m["policy_order"])
                for local_id in ids:
                    key = (seat, kind, local_id)
                    orig_rec = orig.get(key)
                    if orig_rec is None:
                        continue
                    entry, author = orig_rec["import"], orig_rec["import_author"]
                    was_broken = bool(orig_rec.get("import_broken"))
                    old_imp_ver = orig_rec.get("import_version")
                    old_brk_ver = orig_rec.get("import_broken_version")
                    if key in broken_reasons:
                        new_brk_ver, reason = broken_reasons[key]
                        reason = reason[:200]
                        should_emit = (not was_broken) or (old_brk_ver != new_brk_ver)
                        rec = m[table][local_id]
                        rec["import_broken"] = True
                        rec["import_error"] = reason
                        rec["import_broken_version"] = new_brk_ver
                        if new_brk_ver is not None:
                            rec["import_version"] = new_brk_ver
                        if should_emit:
                            rec["version"] = rec.get("version", 0) + 1
                            if kind == "signal":
                                rec.update(broken=True, error=reason, value=None, live_value=None,
                                           next_value=None, prev_value=None, rose=False)
                            d.event("open", "library_broken", seat, entry=entry, author=author, local_id=local_id,
                                    name=rec["name"], kind=kind, reason=reason)
                            _note_import_problem(m, local_id, rec["name"], d.day, entry, reason)
                            lib_changed = True
                        elif kind == "signal":
                            rec.update(broken=True, error=reason, value=None, live_value=None,
                                       next_value=None, prev_value=None, rose=False)
                    else:
                        info = lib[entry]
                        staged_rec = staged[seat][table][local_id]
                        if was_broken or old_imp_ver != info["version"]:
                            if kind == "signal":
                                cand_kind = staged_rec["kind"]
                                if orig_rec.get("kind") == cand_kind and not was_broken:
                                    updated = dict(orig_rec)
                                else:
                                    value = staged_rec.get("initial") if cand_kind != "computed" else None
                                    updated = dict(
                                        value=value, live_value=value, prev_value=None, next_value=value,
                                        fresh=True, rose=False, cycle_fallback=False, broken=False, error="",
                                        eval_eid="", prev_eid="", last_write_day=0, last_write_eid="", pulse_day=0,
                                    )
                                updated.update(
                                    id=local_id, name=orig_rec["name"], kind=cand_kind,
                                    version=orig_rec["version"] + 1,
                                    import_version=info["version"], import_broken=False, import_error="",
                                )
                                updated["import"] = entry
                                updated["import_author"] = author
                                updated.pop("import_broken_version", None)
                                if cand_kind == "computed":
                                    updated["expr"] = staged_rec["expr"]
                                    updated["reads_today"] = staged_rec["reads_today"]
                                else:
                                    updated.pop("expr", None)
                                    updated.pop("reads_today", None)
                                if "initial" in staged_rec:
                                    updated["initial"] = staged_rec["initial"]
                                else:
                                    updated.pop("initial", None)
                                m["signals"][local_id] = updated
                            else:
                                m["policies"][local_id] = {
                                    "id": local_id, "name": orig_rec["name"], "version": orig_rec["version"] + 1,
                                    "when": staged_rec["when"], "do": staged_rec["do"], "else": staged_rec["else"],
                                    "writes": staged_rec["writes"],
                                    "import": entry, "import_author": author, "import_version": info["version"],
                                    "import_broken": False, "import_error": "",
                                }
                            importers = synced_importers.setdefault(entry, [])
                            if seat not in importers:
                                importers.append(seat)
                            lib_changed = True

    for entry in sorted(set(updated_entries) | set(synced_importers)):
        info = lib[entry]
        d.event("open", "library_updated", info["author"], entry=entry, kind=info["kind"], name=info["name"],
                version=info["version"], importers=synced_importers.get(entry, []))
    if lib_changed:
        state["machine_plan"] = (
            final_plan if final_plan is not None
            else graph(state, {s: state["seat"][s]["auto"]["machine"] for s in state["seats"]}, lambda _: None)
        )


def _emit_import_lineage(d, seat, kind, before_imps, after_table, newly_imported):
    """Emit library_detached and library_imported events from the final per-local-ID changes of a patch."""
    all_ids = sorted(set(before_imps) | {lid for lid, rec in after_table.items() if "import" in rec}, key=_id_num)
    for lid in all_ids:
        old = before_imps.get(lid)
        rec = after_table.get(lid)
        new_imp = rec.get("import") if rec is not None else None
        if old is not None:
            old_entry, old_author, old_broken, old_name = old
            if new_imp is None:
                reason = "removed" if rec is None else "overwritten"
                d.event("open", "library_detached", seat, entry=old_entry, author=old_author,
                        local_id=lid, name=old_name, kind=kind, reason=reason)
                continue
            if new_imp != old_entry:
                d.event("open", "library_detached", seat, entry=old_entry, author=old_author,
                        local_id=lid, name=old_name, kind=kind, reason="replaced")
                d.event("open", "library_imported", seat, entry=new_imp, author=rec["import_author"],
                        local_id=lid, name=rec["name"], kind=kind, version=rec["import_version"])
                newly_imported.add((seat, kind, lid))
                continue
            if old_broken and not rec.get("import_broken"):
                d.event("open", "library_imported", seat, entry=new_imp, author=rec["import_author"],
                        local_id=lid, name=rec["name"], kind=kind, version=rec["import_version"])
                newly_imported.add((seat, kind, lid))
        elif new_imp is not None:
            d.event("open", "library_imported", seat, entry=new_imp, author=rec["import_author"],
                    local_id=lid, name=rec["name"], kind=kind, version=rec["import_version"])
            newly_imported.add((seat, kind, lid))


def activate(state, d):
    """Morning activation of pending machine patches (signals, policies, reserves, publish) for every seat in fixed seat order."""
    if not A.on(state, "machines"):
        return
    if "pending_machine_plan" in state:
        state["machine_plan"] = state.pop("pending_machine_plan")
    publish_patches = {}
    patched_seats = set()
    newly_imported = set()
    for seat in state["seats"]:
        m = state["seat"][seat]["auto"].get("machine")
        if not m or not m["pending_patch"]:
            continue
        patch = m["pending_patch"]
        m["pending_patch"] = None
        if "signals" in patch:
            patched_seats.add(seat)
            before_sigs = {
                sid: (rec["import"], rec["import_author"], bool(rec.get("import_broken")), rec["name"])
                for sid, rec in m["signals"].items()
                if "import" in rec
            }
            apply_signal_patch(state, seat, patch["signals"])
            d.event("open", "settings_changed", seat, which="machine_signals",
                    version=m["next_sig"] - 1, accepted=True, reason="")
            _emit_import_lineage(d, seat, "signal", before_sigs, m["signals"], newly_imported)
        if "policies" in patch:
            patched_seats.add(seat)
            before_pols = {
                pid: (rec["import"], rec["import_author"], bool(rec.get("import_broken")), rec["name"])
                for pid, rec in m["policies"].items()
                if "import" in rec
            }
            apply_policies_patch(state, seat, patch["policies"])
            d.event("open", "settings_changed", seat, which="machine_policies",
                    version=m["next_policy"] - 1, accepted=True, reason="")
            _emit_import_lineage(d, seat, "policy", before_pols, m["policies"], newly_imported)
        if "reserves" in patch:
            for g, q in patch["reserves"].items():
                if q == 0:
                    m["reserves"].pop(g, None)
                else:
                    m["reserves"][g] = q
            d.event("open", "settings_changed", seat, which="machine_reserves",
                    version=d.day, accepted=True, reason="")
        if "publish" in patch:
            publish_patches[seat] = patch["publish"]
    if state.get("library") is not None:
        _activate_library(state, d, publish_patches, patched_seats, newly_imported)


# ---------------------------------------------------------------- M4: machine policies

def public_policy_ref(owner, pid):
    return f"{owner}/{pid}"


def resolve_policy(state, owner, ref):
    if not isinstance(ref, str) or owner not in state["seat"]:
        return None, None
    m = state["seat"][owner]["auto"].get("machine")
    if not m:
        return None, None
    policies = m["policies"]
    if ref in policies:
        return ref, policies[ref]
    for pid, policy in policies.items():
        if policy["name"] == ref:
            return pid, policy
    return None, None


def validate_action_list(steps, switches=None, allow_empty=False, max_nodes=None, charge=None,
                         branch="do", policy_label=""):
    """Iteratively validate a `do` or `else` list of policy steps (including if/for/while/let/try/break/return)."""
    limit = MAX_EXPR_NODES if max_nodes is None else max_nodes

    def err_nested(path, msg):
        prefix = f"{policy_label} {path}" if policy_label else path
        return InvalidMachine(f"{prefix}: {msg}")

    def err_step(depth, idx, step_path, msg):
        if depth == 0:
            return InvalidMachine(f"step {idx}: {msg}")
        return err_nested(step_path, msg)

    if not isinstance(steps, list):
        raise InvalidMachine("action list must be a list")
    if not allow_empty and not steps:
        raise InvalidMachine("policy 'do' must contain at least one action")
    if len(steps) > limit:
        raise InvalidMachine(f"action list exceeds {limit} steps")
    btypes = _building_types(switches)
    vgoods = _valid_goods(switches)
    vflags = A.flag_vocabulary(switches)
    total_steps = 0
    stack = [("block", steps, 0, branch, 0, 0, frozenset(), False)]
    results = []
    while stack:
        frame = stack.pop()
        tag = frame[0]
        if tag == "if_merge":
            else_def, else_term = results.pop()
            then_def, then_term = results.pop()
            if then_term and not else_term:
                results.append((else_def, False))
            elif else_term and not then_term:
                results.append((then_def, False))
            else:
                results.append((then_def & else_def, then_term and else_term))
            continue
        if tag == "restore_scope":
            _, outer_def, outer_term = frame
            results.pop()
            results.append((outer_def, outer_term))
            continue
        if tag == "block_resume":
            _, step_list, next_idx, base_path, depth, loop_depth, prev_term = frame
            sub_def, sub_term = results.pop()
            stack.append(("block", step_list, next_idx, base_path, depth, loop_depth, sub_def, prev_term or sub_term))
            continue
        _, step_list, idx, base_path, depth, loop_depth, defined, terminated = frame
        if idx >= len(step_list):
            results.append((defined, terminated))
            continue
        step = step_list[idx]
        step_path = f"{base_path} step {idx}"
        if charge:
            charge(1)
        total_steps += 1
        if total_steps > limit:
            raise err_step(depth, idx, step_path, f"action list exceeds {limit} steps")
        if not isinstance(step, list) or not step or not isinstance(step[0], str):
            raise err_step(depth, idx, step_path, "action must be a non-empty list starting with a verb")
        verb = step[0].strip().lower()
        args = step[1:]
        if verb == "if":
            if len(args) not in (2, 3):
                raise err_nested(step_path, f"if takes 2..3 argument(s), got {len(args)}")
            try:
                validate_expr(args[0], switches, max_nodes=limit, charge=charge, defined_vars=defined)
            except InvalidExpr as why:
                raise err_nested(f"{step_path}, if condition", str(why)) from None
            if not isinstance(args[1], list):
                raise err_nested(f"{step_path}, if then", "if then branch must be a list of steps")
            else_steps = args[2] if len(args) == 3 else []
            if not isinstance(else_steps, list):
                raise err_nested(f"{step_path}, if else", "if else branch must be a list of steps")
            stack.append(("block_resume", step_list, idx + 1, base_path, depth, loop_depth, terminated))
            stack.append(("if_merge",))
            stack.append(("block", else_steps, 0, f"{step_path}, if else", depth + 1, loop_depth, defined, False))
            stack.append(("block", args[1], 0, f"{step_path}, if then", depth + 1, loop_depth, defined, False))
            continue
        if verb == "for":
            if len(args) != 3:
                raise err_nested(step_path, f"for takes 3 argument(s), got {len(args)}")
            name, source, body = args
            if not isinstance(name, str) or not name.strip():
                raise err_nested(step_path, "for variable name must be non-empty text")
            src_path = f"{step_path}, for source"
            if not isinstance(source, list) or not source or not isinstance(source[0], str):
                raise err_nested(src_path, "for source must be a non-empty list starting with range, buildings, orders, agents or listings")
            src_kind = source[0].strip().lower()
            src_arity = FOR_SOURCES.get(src_kind)
            if src_arity is None:
                raise err_nested(src_path, f"unknown for source {src_kind!r}")
            src_args = source[1:]
            slo, shi = src_arity
            if not slo <= len(src_args) <= shi:
                raise err_nested(src_path, f"{src_kind} takes {slo}..{shi} argument(s), got {len(src_args)}")
            if src_kind == "agents":
                try:
                    validate_expr(src_args[0], switches, max_nodes=limit, charge=charge,
                                  defined_vars=defined, allow_this_seat=True)
                except InvalidExpr as why:
                    raise err_nested(src_path, str(why)) from None
            else:
                for j, sarg in enumerate(src_args):
                    try:
                        validate_expr(sarg, switches, max_nodes=limit, charge=charge, defined_vars=defined)
                    except InvalidExpr as why:
                        raise err_nested(src_path, f"arg {j}: {why}") from None
                if src_kind == "buildings" and isinstance(src_args[0], str) and src_args[0].strip().lower() not in btypes:
                    raise err_nested(src_path, f"buildings: unknown building type {src_args[0]!r}")
                if src_kind in ("orders", "listings") and isinstance(src_args[0], str) and src_args[0].strip().lower() not in vgoods:
                    raise err_nested(src_path, f"{src_kind}: unknown good {src_args[0]!r}")
            if not isinstance(body, list):
                raise err_nested(f"{step_path}, for body", "for body must be a list of steps")
            stack.append(("block_resume", step_list, idx + 1, base_path, depth, loop_depth, terminated))
            stack.append(("restore_scope", defined, False))
            stack.append(("block", body, 0, f"{step_path}, for body", depth + 1, loop_depth + 1, defined | {name}, False))
            continue
        if verb == "while":
            if len(args) != 2:
                raise err_nested(step_path, f"while takes 2 argument(s), got {len(args)}")
            try:
                validate_expr(args[0], switches, max_nodes=limit, charge=charge, defined_vars=defined)
            except InvalidExpr as why:
                raise err_nested(f"{step_path}, while condition", str(why)) from None
            if not isinstance(args[1], list):
                raise err_nested(f"{step_path}, while body", "while body must be a list of steps")
            stack.append(("block_resume", step_list, idx + 1, base_path, depth, loop_depth, terminated))
            stack.append(("restore_scope", defined, False))
            stack.append(("block", args[1], 0, f"{step_path}, while body", depth + 1, loop_depth + 1, defined, False))
            continue
        if verb == "let":
            if len(args) != 2:
                raise err_nested(step_path, f"let takes 2 argument(s), got {len(args)}")
            name, expr = args
            if not isinstance(name, str) or not name.strip():
                raise err_nested(step_path, "let variable name must be non-empty text")
            try:
                validate_expr(expr, switches, max_nodes=limit, charge=charge, defined_vars=defined)
            except InvalidExpr as why:
                raise err_nested(f"{step_path}, let", str(why)) from None
            stack.append(("block", step_list, idx + 1, base_path, depth, loop_depth, defined | {name}, terminated))
            continue
        if verb == "try":
            if len(args) != 1:
                raise err_nested(step_path, f"try takes 1 argument(s), got {len(args)}")
            if not isinstance(args[0], list):
                raise err_nested(f"{step_path}, try body", "try body must be a list of steps")
            stack.append(("block_resume", step_list, idx + 1, base_path, depth, loop_depth, terminated))
            stack.append(("restore_scope", defined, False))
            stack.append(("block", args[0], 0, f"{step_path}, try body", depth + 1, loop_depth, defined, False))
            continue
        if verb == "break":
            if args:
                raise err_nested(step_path, f"break takes 0 argument(s), got {len(args)}")
            if loop_depth == 0:
                raise err_nested(step_path, "break can only be used inside for or while")
            stack.append(("block", step_list, idx + 1, base_path, depth, loop_depth, defined, True))
            continue
        if verb == "return":
            if args:
                raise err_nested(step_path, f"return takes 0 argument(s), got {len(args)}")
            stack.append(("block", step_list, idx + 1, base_path, depth, loop_depth, defined, True))
            continue
        arity = POLICY_ACTION_ARITY.get(verb)
        if arity is None:
            raise err_step(depth, idx, step_path, f"unknown policy action {verb!r}")
        lo, hi = arity
        if not lo <= len(args) <= hi:
            raise err_step(depth, idx, step_path, f"{verb} takes {lo}..{hi} argument(s), got {len(args)}")
        if verb in WRITE_OPS and depth > 0:
            raise err_nested(step_path, f"{verb} is only allowed at the top level of do/else, not inside if, for, while or try")
        if verb in WRITE_OPS and depth == 0 and terminated:
            raise err_nested(step_path, f"{verb} cannot follow return (signal writes take effect in the settle before steps run)")
        if verb == "priority":
            items = args[0]
            if not isinstance(items, list) or not all(isinstance(x, str) and x.strip() for x in items):
                raise err_step(depth, idx, step_path, "priority takes a list of building IDs or building types")
        elif verb in ("sleep", "wake") and not (switches or {}).get("sleep"):
            raise err_step(depth, idx, step_path, f"sleep is switched off in this game, so policies cannot use {verb}: "
                           "every agent wakes every day")
        elif verb == "group_message":
            if not (switches or {}).get("groups"):
                raise err_step(depth, idx, step_path, "group messages are switched off in this game")
            if not isinstance(args[0], list) or not args[0]:
                raise err_step(depth, idx, step_path, "group_message takes a non-empty list of agent expressions and text")
            for j, rec_expr in enumerate(args[0]):
                try:
                    validate_expr(rec_expr, switches, max_nodes=limit, charge=charge, defined_vars=defined)
                except InvalidExpr as why:
                    raise err_step(depth, idx, step_path, f"recipient {j}: {why}") from None
            try:
                validate_expr(args[1], switches, max_nodes=limit, charge=charge, defined_vars=defined)
            except InvalidExpr as why:
                raise err_step(depth, idx, step_path, f"text: {why}") from None
        elif verb in ("flag", "raise_flag", "clear_flag"):
            if not isinstance(args[0], str) or args[0] not in vflags:
                raise err_step(depth, idx, step_path, f"unknown flag {args[0]!r}")
            if verb == "flag":
                try:
                    validate_expr(args[1], switches, max_nodes=limit, charge=charge, defined_vars=defined)
                except InvalidExpr as why:
                    raise err_step(depth, idx, step_path, str(why)) from None
        else:
            expr_vars = None if verb in WRITE_OPS else defined
            for j, arg in enumerate(args):
                try:
                    validate_expr(arg, switches, max_nodes=limit, charge=charge, defined_vars=expr_vars)
                except InvalidExpr as why:
                    raise err_step(depth, idx, step_path, f"arg {j}: {why}") from None
            if verb in WRITE_OPS and not isinstance(args[0], str):
                raise err_step(depth, idx, step_path, f"{verb} needs a literal signal name or ID")
            # Fast-fail literal checks
            if verb == "build" and isinstance(args[0], str) and args[0].strip().lower() not in btypes:
                raise err_step(depth, idx, step_path, f"unknown building type {args[0]!r}")
            if verb == "send" and isinstance(args[1], str) and args[1] not in _VALID_TAGS:
                raise err_step(depth, idx, step_path, f"unknown tag {args[1]!r}")
        stack.append(("block", step_list, idx + 1, base_path, depth, loop_depth, defined, terminated))


def validate_policies_patch(state, seat, patch, charge=None, max_depth=R.MAX_PROGRAM_DEPTH):
    """Validate `settings.machine.policies`: `{"set": [...], "remove": [...], "order": [...]}`."""
    if not isinstance(patch, dict):
        raise InvalidMachine('policies patch must be an object {"set": [...], "remove": [...], "order": [...]}')
    extra = set(patch) - {"set", "remove", "order"}
    if extra:
        raise InvalidMachine(f"unknown keys in policies patch: {sorted(extra)}")
    m = state["seat"][seat]["auto"].get("machine")
    if not m:
        raise InvalidMachine("machines are switched off")
    sw = state.get("switches") or {}
    live = dict(m["policies"])
    names = {v["name"]: pid for pid, v in live.items()}
    next_policy = m["next_policy"]

    raw_remove = patch.get("remove", []) or []
    if not isinstance(raw_remove, list):
        raise InvalidMachine("policies.remove must be a list of policy ids or names")
    removes = []
    for ref in raw_remove:
        if not isinstance(ref, str) or not ref:
            raise InvalidMachine("policies.remove entries must be non-empty strings")
        pid = ref if ref in live else names.get(ref)
        if pid is None:
            raise InvalidMachine(f"cannot remove unknown policy {ref!r}")
        del names[live.pop(pid)["name"]]
        removes.append(pid)

    raw_set = patch.get("set", []) or []
    if not isinstance(raw_set, list):
        raise InvalidMachine("policies.set must be a list of policy definitions")
    sets = []
    for item in raw_set:
        if not isinstance(item, dict):
            raise InvalidMachine("each entry in policies.set must be an object")
        is_import = "import" in item
        if is_import:
            bad_keys = sorted(set(item) - {"import", "id", "name"})
            if bad_keys:
                raise InvalidMachine(f"imported policy cannot set {bad_keys}; use only 'import', optional 'id' and 'name'")
            entry, author, _, author_rec = _resolve_library_import(state, item["import"], "policy")
        else:
            entry = author = author_rec = None
        raw_id, raw_name = _patch_identity(item, m["policies"], live, names, "policy")
        if raw_name is not None and (not isinstance(raw_name, str) or not SIG_NAME_RE.fullmatch(raw_name)):
            raise InvalidMachine(f"invalid policy name {raw_name!r}")
        target_pid = raw_id if raw_id is not None else (names.get(raw_name) if raw_name is not None else None)
        if target_pid is None:
            target_pid = f"p{next_policy}"
            next_policy += 1
            if target_pid in names:
                raise InvalidMachine(f"policy id {target_pid!r} collides with existing policy {names[target_pid]}")
            is_new = True
        else:
            is_new = False
        if raw_name is not None and POLICY_ID_RE.fullmatch(raw_name) and (is_new or live[target_pid]["name"] != raw_name):
            raise InvalidMachine(f"policy name {raw_name!r} is reserved for engine IDs")
        if raw_name is not None:
            name = raw_name
        elif not is_new:
            name = live[target_pid]["name"]
        elif is_import:
            name = _default_import_name(author_rec["name"], target_pid, POLICY_ID_RE, live, names)
        else:
            name = target_pid
        collision = name if name in live else names.get(name)
        if collision is not None and collision != target_pid:
            raise InvalidMachine(f"policy name {name!r} collides with existing policy {collision}")
        if not is_new:
            names.pop(live[target_pid]["name"])
        names[name] = target_pid
        src_item = author_rec if is_import else item
        when = _copy_json(src_item.get("when", True)) if is_import else src_item.get("when", True)
        seat_limit = seat_node_budget(state)
        label = f"policy {name!r}" + (f" (import {entry})" if is_import else "")
        if _check_nesting(when, max_depth, seat_limit):
            raise InvalidMachine(f"{label} when: nesting exceeds the limit of {max_depth} levels")
        try:
            validate_expr(when, sw, max_nodes=seat_limit, charge=charge)
        except InvalidExpr as why:
            raise InvalidMachine(f"{label} when: {why}") from None
        do = _copy_json(src_item.get("do")) if is_import else src_item.get("do")
        if _check_nesting(do, max_depth, seat_limit):
            raise InvalidMachine(f"{label} do: nesting exceeds the limit of {max_depth} levels")
        try:
            validate_action_list(do, sw, allow_empty=False, max_nodes=seat_limit, charge=charge,
                                 branch="do", policy_label=label)
        except InvalidMachine as why:
            if is_import and entry not in str(why):
                raise InvalidMachine(f"{label}: {why}") from None
            raise
        els = _copy_json(src_item.get("else", [])) if is_import else src_item.get("else", [])
        if els is None:
            els = []
        if _check_nesting(els, max_depth, seat_limit):
            raise InvalidMachine(f"{label} else: nesting exceeds the limit of {max_depth} levels")
        try:
            validate_action_list(els, sw, allow_empty=True, max_nodes=seat_limit, charge=charge,
                                 branch="else", policy_label=label)
        except InvalidMachine as why:
            if is_import and entry not in str(why):
                raise InvalidMachine(f"{label}: {why}") from None
            raise
        live[target_pid] = {"id": target_pid, "name": name}
        record = {"target": None if is_new else target_pid, "name": name, "when": when, "do": do, "else": els}
        if is_import:
            record.update({"import": entry, "import_author": author, "import_version": author_rec["version"]})
        record["writes"] = write_indices(record)
        sets.append(record)

    raw_order = patch.get("order")
    norm_order = None
    if raw_order is not None:
        if not isinstance(raw_order, list) or not all(isinstance(x, str) for x in raw_order):
            raise InvalidMachine("policies.order must be a list of policy ids or names")
        norm_order = []
        for ref in raw_order:
            pid = ref if ref in live else names.get(ref)
            if pid is None:
                raise InvalidMachine(f"policies.order names unknown policy {ref!r}")
            if pid not in norm_order:
                norm_order.append(pid)
    return {"remove": removes, "set": sets, "order": norm_order}


def apply_policies_patch(state, seat, patch, imported_out=None):
    m = state["seat"][seat]["auto"]["machine"]
    policies, order = m["policies"], m["policy_order"]
    for pid in patch.get("remove", ()):
        policies.pop(pid, None)
        if pid in order:
            order.remove(pid)
    for item in patch.get("set", ()):
        pid = item["target"]
        if pid is None:
            pid = f"p{m['next_policy']}"
            m["next_policy"] += 1
            order.append(pid)
        old = policies.get(pid, {})
        record = {k: v for k, v in item.items() if k != "target"}
        if "writes" not in record:
            record["writes"] = write_indices(record)
        if "import" in record:
            is_new_imp = old.get("import") != record["import"] or old.get("import_broken")
            record.setdefault("import_broken", False)
            record.setdefault("import_error", "")
        else:
            is_new_imp = False
        rec = {**record, "id": pid, "version": old.get("version", 0) + 1}
        policies[pid] = rec
        if imported_out is not None and is_new_imp:
            imported_out.append((pid, rec))
    if patch.get("order") is not None:
        listed = [pid for pid in patch["order"] if pid in policies]
        m["policy_order"] = listed + [pid for pid in order if pid not in listed]


def validate_reserves(raw, switches=None):
    if not isinstance(raw, dict):
        raise InvalidMachine("reserves must be an object {good: quantity}")
    allowed = _valid_goods(switches)
    out = {}
    for g, q in raw.items():
        if not isinstance(g, str) or g not in allowed:
            raise InvalidMachine(f"unknown good {g!r} in reserves")
        if not _is_int(q) or not 0 <= q <= R.MAX_QTY:
            raise InvalidMachine(f"reserve for {g}: expected integer from 0 to {R.MAX_QTY:,}")
        out[g] = q
    return out


def apply_pause(d, seat, raw):
    """Same-day pause: applies immediately in actions phase before policies run today."""
    state = d.state
    m = state["seat"][seat]["auto"]["machine"]
    if not isinstance(raw, list) or not all(isinstance(x, str) for x in raw):
        raise InvalidMachine("pause must be a list of policy ids or names")
    paused = list(m["paused"])
    for ref in raw:
        pid, _ = resolve_policy(state, seat, ref)
        if pid is None:
            raise InvalidMachine(f"pause names unknown policy {ref!r}")
        if pid not in paused:
            paused.append(pid)
    m["paused"] = paused
    d.event("actions", "settings_changed", seat, which="machine_pause", version=d.day, accepted=True,
            reason=",".join(paused)[:200])


def hall_actions_of(state, seat):
    """Policy-only extra actions for `seat` today from yesterday's guild hall staffing (0 when guild_halls is off)."""
    if not A.on(state, "guild_halls"):
        return 0
    return int(state.get("today", {}).get("hall_actions", {}).get(seat, 0))


def _record_policy_history(m, pid, day, entry, name=None, first=None):
    hist = m["history"].setdefault(pid, [])
    hist.append({"day": day, **entry})
    m["history"][pid] = [h for h in hist if h["day"] > day - 3][-6:]
    if entry["outcome"] in FAILED_OUTCOMES:
        _note_problem(m, pid, name or pid, day, entry, first)


# E10 (the owner, 2026-11-24): refused firings are kept for the whole game (["refused", ...] reads them) and, since the
# agent's last wake, as problems grouped by policy and reason (the top of "Your machine").
FAILED_OUTCOMES = ("refused", "partial", "skipped")
_DIGITS = re.compile(r"\d+")
# Why a firing failed, for ["refused", policy, days, reason] (the owner, 2026-11-24), read from the engine's own
# refusal texts. "taken": an order's or the castle's need was already filled, or the trader's quota bought ("needs no
# more", "buys no more", "castle level 1 is already complete"); "no_actions": no actions left; "cannot_afford": not
# enough goods or coin for a build, upgrade, gift, delivery or sale, or only by crossing your reserves; "listing": the
# listing to take from is missing or empty; "broken": a condition or argument read a missing or broken signal;
# "other": everything else (evaluation budget, bad arguments, closed orders and traders, write errors, ...).
REFUSAL_REASONS = ("taken", "no_actions", "cannot_afford", "listing", "broken", "other")
_REASON_TEXTS = (
    ("taken", re.compile(
        r"^(?:o\d+|castle level \d+|[a-z_ ]+ project) needs no more \S+$"
        r"|^(?:t\d+|tavern|pilgrims) buys no more \S+ today$"
        r"|^castle level \d+ is already complete$"
        r"|^[a-z_ ]+ is already built$"
    )),
    ("no_actions", re.compile(r"^no actions left$")),
    ("cannot_afford", re.compile(r"^not enough to (build|upgrade) |^you have less than |^you have no "
                                 r"|would cross your reserves$")),
    ("listing", re.compile(r"^\S+ has no listing for \S+$|^\S+'s \S+ listing has nothing available$")),
    ("broken", re.compile(r"depends on a missing or broken signal$")),
)


def refusal_reason(reason):
    """The REFUSAL_REASONS category of a failed firing's reason text."""
    return next((cat for cat, pattern in _REASON_TEXTS if pattern.search(reason or "")), "other")


def _note_problem(m, pid, name, day, entry, first):
    days = m.setdefault("refused", {}).setdefault(pid, [])
    if not days or days[-1] != day:
        days.append(day)
    # one sorted day list per policy and reason, kept like the total's (one entry a day, for the whole game)
    why = m.setdefault("refused_by_reason", {}).setdefault(pid, {}).setdefault(refusal_reason(entry.get("reason")), [])
    if not why or why[-1] != day:
        why.append(day)
    step = entry.get("failed_step")
    reason = (f"step {step}: " if step is not None else "") + (entry.get("reason") or entry["outcome"])
    key = _DIGITS.sub("#", reason)
    problems = m.setdefault("problems", {"groups": [], "budget": []})
    group = next((g for g in problems["groups"] if g["pid"] == pid and g["key"] == key), None)
    if group is None:
        group = {"pid": pid, "key": key, "days": [], "first": {}}
        problems["groups"].append(group)
    group.update(name=name, reason=reason)
    if not group["days"] or group["days"][-1] != day:
        group["days"].append(day)
    if first:
        group["first"][first] = group["first"].get(first, 0) + 1


def _note_import_problem(m, local_id, name, day, entry, reason):
    """Record a broken library import in `m["problems"]["groups"]`, naming the entry and reason."""
    key = f"import:{entry}"
    problems = m.setdefault("problems", {"groups": [], "budget": []})
    group = next((g for g in problems["groups"] if g["pid"] == local_id and g["key"] == key), None)
    if group is None:
        group = {"pid": local_id, "key": key, "kind": "import", "entry": entry, "days": [], "first": {}}
        problems["groups"].append(group)
    group.update(name=name, reason=reason)
    if not group["days"] or group["days"][-1] != day:
        group["days"].append(day)


def _got_there_first(d, seat, verb, args, reason):
    """Who took what this step needed earlier today: an order's or the castle's last need, or a trader's last
    purchases. The engine knows it from today's events; otherwise None."""
    if not args or len(args) < 2 or not isinstance(args[0], str) or not isinstance(args[1], str):
        return None
    target, good = args[0].strip().lower(), args[1].strip().lower()
    if verb == "deliver" and "needs no more" in reason:
        if target == "castle":
            kind, where = "castle_progressed", None
        elif A.on(d.state, "castle") and target in R.MONUMENTS:
            kind, where = "monument_progressed", target
        else:
            kind, where = "commission_progressed", (target if target.startswith("o") else f"o{target}")
    elif verb == "sell" and "buys no more" in reason:
        kind, where = "trader_sale", target
    else:
        return None
    for e in reversed(d.events):
        x = e["data"]
        if e["type"] != kind or x.get("good") != good:
            continue
        if where is None or x.get("order", x.get("visit", x.get("kind"))) == where:
            return None if e["seat"] in (None, seat) else e["seat"]
    return None


def note_wake(state):
    """At the open, after the wake gate: an awake seat's wake shows the problems gathered since its last wake."""
    for seat in state["seats"]:
        a = state["seat"][seat]["auto"]
        m = a["machine"]
        if a.get("awake"):
            m["problems_shown"] = {"since": m.get("woke_day"),
                                   **(m.pop("problems", None) or {"groups": [], "budget": []})}
            m["woke_day"] = state["day"]


def restore_wake(state, seat):
    """Undo note_wake when `seat`'s wake failed so problems gathered before today are not lost."""
    m = state["seat"][seat]["auto"].get("machine")
    if not m or "problems_shown" not in m:
        return
    shown = m.pop("problems_shown")
    if shown.get("since") is None:
        m.pop("woke_day", None)
    else:
        m["woke_day"] = shown["since"]
    if shown.get("groups") or shown.get("budget"):
        m["problems"] = {"groups": shown.get("groups", []), "budget": shown.get("budget", [])}


def _context(state, seat, m, allowances, reader, signal_owner=None):
    left, halls = allowances[seat]
    return EvalContext(state, seat, budget=seat_node_budget(state) - m["nodes_used"],
                       actions_left=left, hall_actions=halls, reserves=m["reserves"],
                       read_signal=reader, trace_reads=True, signal_owner=signal_owner)


def _settle(d, allowances):
    """Evaluate strata in order. Positive components use a least-fixed-point worklist."""
    state = d.state
    machines = {s: state["seat"][s]["auto"]["machine"] for s in state["seats"]}
    plan = state.get("machine_plan", {})
    reader = make_live_signal_reader(state, None, plan.get("names", {}))
    queued = {}
    decided = set()
    firing_nodes = {}

    def stage_writes(node, indices, ctx):
        seat, _ = node
        parent, steps, _ = queued[node]
        data = parent["data"]
        prior = ctx.nodes_used
        for idx in indices:
            step = steps[idx]
            verb = step[0].strip().lower()
            ref = step[1]
            owner, name = ref.split("/", 1) if "/" in ref else (seat, ref)
            try:
                if ctx.nodes_used >= ctx.budget:
                    raise BudgetExceeded("daily evaluation budget exceeded")
                ctx.nodes_used += 1
                arg = evaluate(step[2], ctx) if len(step) > 2 else None
                if arg is MISSING:
                    raise EvalError("signal write value depends on a missing or broken signal")
                write_signal(d, seat, ctx.resolve_seat_name(owner), name, WRITE_OPS[verb], arg,
                             "policy", data["policy"], parent["eid"], step_index=idx)
                data["steps_ok"] += 1
            except (EvalError, InvalidWrite, BudgetExceeded) as why:
                machines[seat]["budget_hit"] |= isinstance(why, BudgetExceeded)
                queued[node] = parent, steps, idx
                data.update(failed_step=idx, reason=str(why))
                break
        spent = ctx.nodes_used - prior
        machines[seat]["nodes_used"] += spent
        data["eval_nodes"] += spent
        data["reads"].extend(ctx.reads)

    def attempt(node, final):
        seat, key = node
        m = machines[seat]
        is_policy = key.startswith("p")
        rec = m["policies" if is_policy else "signals"][key]
        if rec.get("import_broken"):
            err = (rec.get("import_error") or f"import {rec.get('import', '')} is broken")[:200]
            if is_policy:
                d.event("policies", "policy_evaluated", seat, policy=f"{seat}/{key}", name=rec["name"],
                        version=rec["version"], matched=False, reason=err, eval_nodes=0, reads=[])
                hist = m["history"].setdefault(key, [])
                hist.append({"day": d.day, "outcome": "broken", "reason": err})
                m["history"][key] = [h for h in hist if h["day"] > d.day - 3][-6:]
                _note_import_problem(m, key, rec["name"], d.day, rec["import"], err)
                decided.add(node)
                return False
            before = rec["value"]
            rec.update(value=None, live_value=None, next_value=None, broken=True, error=err,
                       rose=False, cycle_fallback=False)
            rec["eval_eid"] = d.event("policies", "signal_evaluated", seat, signal=f"{seat}/{key}",
                                      name=rec["name"], kind=rec["kind"], version=rec["version"],
                                      value=False, number=None, rose=False, prev_value=rec["prev_value"],
                                      broken=True, error=err, eval_nodes=0, reads=[])
            _note_import_problem(m, key, rec["name"], d.day, rec["import"], err)
            decided.add(node)
            return before is not None
        ctx = _context(state, seat, m, allowances, reader, signal_owner=rec.get("import_author"))
        if is_policy and key in m["paused"]:
            _record_policy_history(m, key, d.day, {"outcome": "paused", "reason": "paused today"})
            decided.add(node)
            return False
        err = ""
        value = None
        try:
            if ctx.budget <= 0:
                raise BudgetExceeded("daily evaluation budget exceeded")
            ctx.nodes_used += 1
            if is_policy:
                value = evaluate(rec["when"], ctx)
                if value is MISSING:
                    raise EvalError("condition depends on a missing or broken signal")
                _check_bool(value, "when")
            elif rec["kind"] == "computed":
                value = evaluate(rec["expr"], ctx)
                if not isinstance(value, bool) and not _is_int(value):
                    raise EvalError("computed signal needs a boolean or integer; value missing or invalid")
            else:
                value, refusal = _combined_write(rec)
                if refusal != WRITE_CONFLICT:
                    err = refusal
        except BudgetExceeded as why:
            m["budget_hit"] = True
            err = str(why)
        except EvalError as why:
            err = str(why)
        m["nodes_used"] += ctx.nodes_used
        if is_policy and m["budget_hit"] and err:
            d.event("policies", "policy_evaluated", seat, policy=f"{seat}/{key}", name=rec["name"],
                    version=rec["version"], matched=False, reason=err, eval_nodes=ctx.nodes_used, reads=ctx.reads)
            _record_policy_history(m, key, d.day, {"outcome": "skipped", "reason": err}, rec["name"])
            decided.add(node)
            return False
        if not is_policy:
            before = rec["value"]
            if err and rec["kind"] != "computed":
                value = _combined_write(rec)[0]
            broken = bool(err and rec["kind"] == "computed")
            value = None if broken else value
            rec.update(value=value, live_value=value, next_value=value, broken=broken, error=err,
                       rose=_truthy(value) and not _truthy(rec["prev_value"]), cycle_fallback=False)
            writes = rec.get("writes")
            cause = writes[0][5] if writes else rec["prev_eid"] if rec["kind"] != "computed" else None
            rec["eval_eid"] = d.event("policies", "signal_evaluated", seat, signal=f"{seat}/{key}",
                                      name=rec["name"], kind=rec["kind"], version=rec["version"],
                                      value=_truthy(value), number=value if _is_int(value) else None,
                                      rose=rec["rose"], prev_value=rec["prev_value"], broken=broken,
                                      error=err, eval_nodes=ctx.nodes_used, reads=ctx.reads,
                                      cause_eid=cause or None)
            if (broken and m["budget_hit"]) or (not final and rec["kind"] == "computed" and value is True):
                decided.add(node)
            return before != value
        if (err or not value) and not final and not m["budget_hit"]:
            d.event("policies", "policy_evaluated", seat, policy=f"{seat}/{key}", name=rec["name"],
                    version=rec["version"], matched=False, eval_nodes=ctx.nodes_used, reads=ctx.reads)
            return False
        decided.add(node)
        branch = "do" if value or err else "else"
        steps = rec[branch]
        pub = f"{seat}/{key}"
        if not steps and not err:
            d.event("policies", "policy_evaluated", seat, policy=pub, name=rec["name"], version=rec["version"],
                    matched=False, eval_nodes=ctx.nodes_used, reads=ctx.reads)
            return False
        eid = d.event("policies", "policy_fired", seat, policy=pub, name=rec["name"], version=rec["version"],
                      trigger="expr", do=steps[0][0] if steps else "none", branch=branch,
                      outcome="refused" if err else "applied", failed_step=None, reason=err,
                      allowance_left=ctx.actions_left, outflow_value=0, steps_ok=0, steps_total=len(steps),
                      eval_nodes=ctx.nodes_used, reads=[])
        parent = d.events[-1]
        firing_nodes[eid] = node
        stop = 0 if err else len(steps)
        queued[node] = parent, steps, stop
        if err:
            parent["data"]["reads"].extend(ctx.reads)
        else:
            stage_writes(node, rec["writes"][branch], ctx)
        return True

    for comp in plan.get("components", ()):
        successors = {tuple(n): [tuple(child) for child in children] for n, children in comp}
        loop = any(successors.values())
        if loop:
            for seat, key in successors:
                sig = machines[seat]["signals"].get(key)
                if sig:
                    # Writable nodes include manual writes and writers from earlier strata.
                    sig["value"] = False if sig["kind"] == "computed" else _combined_write(sig)[0]
        work = deque(successors)
        pending = set(work)
        while work:
            node = work.popleft()
            pending.remove(node)
            if node not in decided and attempt(node, not loop):
                for nxt in successors[node]:
                    if nxt not in pending and nxt not in decided:
                        pending.add(nxt)
                        work.append(nxt)
        for node in successors:
            seat, key = node
            if key.startswith("p"):
                if node not in decided:
                    attempt(node, True)
                continue
            sig = machines[seat]["signals"][key]
            sig["fresh"] = False
            writes = sig.get("writes")
            if not writes:
                continue
            val, refusal = _combined_write(sig)
            del sig["writes"]
            op, _, _, kind, ref, cause, _ = writes[0]
            causes = list(dict.fromkeys(w[5] for w in writes if w[5]))
            if refusal:
                if refusal == WRITE_CONFLICT:
                    sig["eval_eid"] = d.event("policies", "signal_conflict", seat, signal=f"{seat}/{key}",
                            writers=[w[5] or w[3] for w in writes], operations=[[w[0], w[1]] for w in writes])
                elif any(w[3] == "manual" for w in writes):
                    d.log(seat, f"refused machine write: {refusal}")
                for _, _, _, _, _, writer, idx in writes:
                    if writer in firing_nodes:
                        policy_node = firing_nodes[writer]
                        parent, steps, stop = queued[policy_node]
                        queued[policy_node] = parent, steps, min(stop, idx)
                        data = parent["data"]
                        data["steps_ok"] -= 1
                        if data["failed_step"] is None or idx < data["failed_step"]:
                            data.update(failed_step=idx, reason=f"{refusal} to {seat}/{key}" if refusal == WRITE_CONFLICT else refusal)
            else:
                eid = d.event("policies", "signal_written", seat, cause_eid=cause or None,
                              signal=f"{seat}/{key}", name=sig["name"], kind=sig["kind"], op=op, writers=causes,
                              old_value=sig["start_value"], new_value=val, writer_seat=seat,
                              writer_kind=kind, writer_ref=ref)
                sig.update(eval_eid=eid, last_write_eid=eid, last_write_day=d.day)
    for seat in sorted(machines):
        policies = machines[seat]["policies"]
        for key in sorted(policies, key=lambda k: policies[k]["name"]):
            if policies[key].get("import_broken") or not any(policies[key]["writes"].values()):
                attempt((seat, key), True)
    note_breaks(state, d.day)
    return queued, reader


def note_breaks(state, day):
    """E10 (the owner, 2026-11-24): the computed signals that broke today, once per breakage. A signal that stays
    broken is noted only on its first day; one that is fixed (or redefined) and breaks again is noted again. The
    wake gate wakes a sleeping owner at the next open, and that wake shows each break."""
    for seat in state["seats"]:
        m = state["seat"][seat]["auto"]["machine"]
        broke = []
        for sid in sorted(m["signals"], key=_sig_num):
            sig = m["signals"][sid]
            if not sig["broken"]:
                sig.pop("broken_v", None)
            elif sig.get("broken_v") != sig["version"]:
                sig["broken_v"] = sig["version"]
                broke.append({"signal": sid, "name": sig["name"], "version": sig["version"], "day": day,
                              "error": sig["error"], "eid": sig["eval_eid"]})
        if broke or m.get("broke"):
            m["broke"] = broke


def _eval_action_args(verb, step, ctx):
    if verb == "priority":
        return [step[1]]
    if verb == "group_message":
        recs = [evaluate(r, ctx) for r in step[1]]
        txt = evaluate(step[2], ctx)
        if any(v is MISSING for v in recs) or txt is MISSING:
            raise EvalError("action argument depends on a missing or broken signal")
        return [recs, txt]
    if verb in ("raise_flag", "clear_flag"):
        return [step[1]]
    if verb == "flag":
        eval_args = [step[1], evaluate(step[2], ctx)]
    else:
        eval_args = [evaluate(arg, ctx) for arg in step[1:]]
    if any(v is MISSING for v in eval_args):
        raise EvalError("action argument depends on a missing or broken signal")
    return eval_args


def _exec_policy_action(d, seat, turn, verb, eval_args, pub_policy, policy_eid, reserves,
                        exec_action, exec_list, exec_priority, exec_flag, exec_send, exec_message,
                        exec_post, resolve_seat_fn):
    """Execute one evaluated policy action (economic or free). Returns outflow value added."""
    state = d.state
    day = d.day
    a = state["seat"][seat]["auto"]
    m = a["machine"]
    vgoods = _valid_goods(state.get("switches"))
    outflow = 0
    if verb in ECON_VERBS:
        if verb == "fill":
            good = _check_str(eval_args[0], "fill")
            max_q = _check_int(eval_args[1], "fill")
            if good not in vgoods or max_q < 1:
                raise EvalError("fill expects a good and positive max quantity")
            reqs = _arrived_messages(state, seat, tag="request", good=good, sender="any", unfilled_only=True)
            eligible = [req for req in reqs if 0 < req["tag"]["number"] <= max_q]
            if not eligible:
                raise EvalError(f"no eligible request for {good} up to {max_q}")
            req = eligible[0]
            qty = req["tag"]["number"]
            exec_action(d, seat, ["give", req["from"], good, qty], turn,
                        phase="policies", cause_eid=policy_eid, reserves=reserves, fill_msg_id=req["id"])
            outflow += qty * R.PRICE[good]
        else:
            if any(v is None for v in eval_args):
                raise EvalError(f"{verb}: target or argument evaluated to null")
            exec_action(d, seat, [verb, *eval_args], turn,
                        phase="policies", cause_eid=policy_eid, reserves=reserves)
            if verb == "give" and isinstance(eval_args[1], str) and _is_int(eval_args[2]):
                outflow += eval_args[2] * R.PRICE.get(eval_args[1], 0)
        return outflow
    if verb == "list":
        good = _check_str(eval_args[0], "list")
        qty = _check_int(eval_args[1], "list")
        keep = _check_int(eval_args[2], "list") if len(eval_args) == 3 else 0
        exec_list(d, seat, good, qty, keep, phase="policies", cause_eid=policy_eid)
    elif verb == "priority":
        exec_priority(d, seat, eval_args[0], phase="policies", cause_eid=policy_eid)
    elif verb in ("flag", "raise_flag", "clear_flag"):
        up = True if verb == "raise_flag" else False if verb == "clear_flag" else _check_bool(eval_args[1], "flag")
        exec_flag(d, seat, eval_args[0], up)
    elif verb == "send":
        to_raw = eval_args[0]
        if to_raw is None:
            raise EvalError("send: recipient evaluated to null")
        to = resolve_seat_fn(state, _check_str(to_raw, "send"))
        tag = _check_str(eval_args[1], "send")
        good = _check_str(eval_args[2], "send")
        num = _check_int(eval_args[3], "send")
        if tag not in _VALID_TAGS:
            raise EvalError(f"unknown tag {tag!r}")
        if good not in vgoods:
            raise EvalError(f"unknown good {good!r}")
        if num < 0 or num > R.MAX_QTY:
            raise EvalError(f"send number must be 0..{R.MAX_QTY}")
        exec_send(d, seat, to, tag, good, num, pub_policy, cause_eid=policy_eid)
    elif verb == "tell":
        if eval_args[0] is None or eval_args[1] is None:
            raise EvalError("tell: recipient and text must be strings")
        exec_message(d, seat, _check_str(eval_args[0], "tell"), _check_str(eval_args[1], "tell"),
                     pub_policy, phase="policies", cause_eid=policy_eid)
    elif verb == "broadcast":
        if eval_args[0] is None:
            raise EvalError("broadcast: text must be a string")
        exec_message(d, seat, "all", _check_str(eval_args[0], "broadcast"),
                     pub_policy, phase="policies", cause_eid=policy_eid)
    elif verb == "group_message":
        recs, txt = eval_args
        if any(not isinstance(r, str) for r in recs) or not isinstance(txt, str):
            raise EvalError("group_message: recipients and text must be strings")
        exec_message(d, seat, recs, txt, pub_policy, phase="policies", cause_eid=policy_eid)
    elif verb == "post":
        if eval_args[0] is None:
            raise EvalError("post: text must be a string")
        exec_post(d, seat, _check_str(eval_args[0], "post"), phase="policies", cause_eid=policy_eid)
    elif verb == "compute":
        if not A.on(state, "thrift"):
            raise EvalError("compute policies need thrift, which is switched off")
        to_raw = eval_args[0]
        if to_raw is None:
            raise EvalError("compute: recipient evaluated to null")
        to = resolve_seat_fn(state, _check_str(to_raw, "compute"), sender=seat)
        hi = INT_BOUND if A.on(state, "value_first") else A.GRANT
        credits = _check_int(eval_args[1], "compute")
        if not 1 <= credits <= hi:
            raise EvalError(f"compute credits must be 1..{hi}")
        a["give_policy"][to] = a["give_policy"].get(to, 0) + credits
    elif verb == "wake":
        effort = None
        if eval_args:
            effort = _check_str(eval_args[0], "wake")
            if effort not in A.EFFORT_PRICE:
                raise EvalError(f"wake effort must be one of {list(A.EFFORT_PRICE)}")
        a["sleep_pending"] = None
        m["wake_pending"] = {"effort": effort, "cause_eid": policy_eid, "policy": pub_policy}
        d.event("policies", "wake_scheduled", seat, cause_eid=policy_eid, policy=pub_policy, effort=effort or "")
    elif verb == "sleep":
        until = eval_args[0] if eval_args else "wake_policy"
        if until == "wake_policy":
            pass
        elif _is_int(until) and day + 1 < until <= state["days"]:
            pass
        else:
            raise EvalError('sleep expects "wake_policy" or a day from day+2 to days')
        sleep = a["sleep_pending"] or a["sleep"]
        if m["wake_pending"] is None and (sleep is None or (sleep["until"] == "wake_policy" and until != "wake_policy")):
            a["sleep_pending"] = {"until": until}
    return outflow


def _eval_for_source(source, ctx):
    """Evaluate a `for` loop source once against live state. Returns ('range', [0, limit]) or ('list', [0, items])."""
    kind = source[0].strip().lower()
    sargs = source[1:]
    state, seat = ctx.state, ctx.seat
    vgoods = _valid_goods(state.get("switches"))
    if kind == "range":
        v = evaluate(sargs[0], ctx)
        if v is MISSING:
            raise EvalError("for range depends on a missing or broken signal")
        n = _check_int(v, "range")
        return "range", [0, max(0, n)]
    if kind == "buildings":
        bt_v = evaluate(sargs[0], ctx)
        if bt_v is MISSING:
            raise EvalError("for buildings depends on a missing or broken signal")
        bt = _check_str(bt_v, "buildings").strip().lower()
        if bt not in _building_types(state.get("switches")):
            raise EvalError(f"buildings: unknown building type {bt!r}")
        has_lvl = len(sargs) == 2
        lvl = None
        if has_lvl:
            lvl_v = evaluate(sargs[1], ctx)
            if lvl_v is MISSING:
                raise EvalError("for buildings level depends on a missing or broken signal")
            lvl = _check_int(lvl_v, "buildings")
        items = [b["id"] for b in state["buildings"].values()
                 if b["owner"] == seat and b["type"] == bt
                 and (b["level"] == lvl if has_lvl else b["level"] >= 1)]
        items.sort(key=_order_num)
        return "list", [0, items]
    if kind == "orders":
        g_v = evaluate(sargs[0], ctx)
        if g_v is MISSING:
            raise EvalError("for orders depends on a missing or broken signal")
        g = _check_str(g_v, "orders").strip().lower()
        if g not in vgoods:
            raise EvalError(f"orders: unknown good {g!r}")
        matches = [o for o in _deliverable_orders(state)
                   if o["basket"].get(g, 0) - o["delivered"].get(g, 0) > 0]
        matches.sort(key=lambda o: (o["deadline"], _order_num(o["id"])))
        items = [o["id"] for o in matches]
        ctx.record_read("orders", good=g, orders=items)
        return "list", [0, items]
    if kind == "agents":
        cond = sargs[0]
        items = []
        for other in state["seats"]:
            v = evaluate(cond, ctx, this_seat=other)
            if v is not MISSING:
                _check_bool(v, "agents")
            if v is True:
                items.append(other)
        return "list", [0, items]
    if kind == "listings":
        g_v = evaluate(sargs[0], ctx)
        if g_v is MISSING:
            raise EvalError("for listings depends on a missing or broken signal")
        g = _check_str(g_v, "listings").strip().lower()
        if g not in vgoods:
            raise EvalError(f"listings: unknown good {g!r}")
        items = [other for other in state["seats"]
                 if other != seat and _listing_available(state, other, g) > 0]
        ctx.record_read("listings", good=g, seats=items)
        return "list", [0, items]
    raise EvalError(f"unknown for source {kind!r}")


def run_policies(d, used, exec_action, exec_list, exec_priority, exec_flag, exec_send, exec_message, exec_post,
                 resolve_seat_fn):
    """Settle against the post-manual economy before executing the seeded action queue."""
    state = d.state
    if not A.on(state, "machines"):
        return
    day = d.day
    allowances = {}
    for seat in state["seats"]:
        halls = hall_actions_of(state, seat)
        allowances[seat] = (max(0, A.shared_actions(state) - used.get(seat, 0)) + A.policy_actions(state) + halls,
                            halls)
    queued, reader = _settle(d, allowances)
    # Fixed-list policies keep today's snapshot inputs for queued argument expressions.
    # Policies with program steps (if/for/while/let/try/break/return) read live state when each step is reached.
    snapshot = dict(state)
    if any(stop and not _has_program_steps(steps[:stop]) for _, steps, stop in queued.values()):
        snapshot.update({k: deepcopy(state[k]) for k in ("orders", "traders", "buildings", "messages", "castle", "monuments")
                         if k in state})
        snapshot["seat"] = {s: {**v, "stock": dict(v["stock"]), "listings": deepcopy(v["listings"]),
                                "auto": {**v["auto"], "flags": deepcopy(v["auto"]["flags"])}}
                            for s, v in state["seat"].items()}
    market_up = _has_monument(state, "market")

    def econ_cost(verb):
        if verb not in ECON_VERBS:
            return 0
        if market_up and verb in MARKET_FREE_VERBS:
            return 0
        return 1

    for turn, seat in enumerate(state["today"]["order"]):
        a = state["seat"][seat]["auto"]
        m = a["machine"]
        actions_left, hall_extra = allowances[seat]
        had = actions_left
        asked = sum(1 for pid in m["policy_order"] if (seat, pid) in queued
                    and not _has_program_steps(queued[seat, pid][1][:queued[seat, pid][2]])
                    for step in queued[seat, pid][1][:queued[seat, pid][2]]
                    if econ_cost(step[0].strip().lower()))
        no_actions = []
        reserves = m["reserves"]
        for pid in m["policy_order"]:
            if (seat, pid) not in queued:
                continue
            parent_ev, steps, stop = queued[seat, pid]
            data = parent_ev["data"]
            pub_policy, policy_eid = data["policy"], parent_ev["eid"]
            steps_ok, reason, failed_step = data["steps_ok"], data["reason"], data["failed_step"]
            outflow_val = 0
            first = None
            is_program = stop > 0 and _has_program_steps(steps[:stop])
            sig_owner = m["policies"][pid].get("import_author")
            if not is_program:
                ctx = _context(snapshot, seat, m, allowances, reader, signal_owner=sig_owner)
                for idx in range(stop):
                    step = steps[idx]
                    verb = step[0].strip().lower()
                    if verb in WRITE_OPS:
                        continue
                    step_cost = econ_cost(verb)
                    if step_cost and actions_left <= 0:
                        failed_step, reason = idx, "no actions left"
                        no_actions.append(pid)
                        break
                    eval_args = None
                    try:
                        # Meter every action step dispatch, charged before it runs (prevents unmetered 0-arg step loops)
                        if ctx.nodes_used >= ctx.budget:
                            raise BudgetExceeded(f"exceeded evaluation budget of {ctx.budget} nodes")
                        ctx.nodes_used += 1
                        if step_cost:
                            # Charge economic action slot as soon as the step is attempted (even if args fail on MISSING)
                            actions_left -= step_cost
                        eval_args = _eval_action_args(verb, step, ctx)
                        outflow_val += _exec_policy_action(
                            d, seat, turn, verb, eval_args, pub_policy, policy_eid, reserves,
                            exec_action, exec_list, exec_priority, exec_flag, exec_send, exec_message,
                            exec_post, resolve_seat_fn)
                        steps_ok += 1
                    except BudgetExceeded as why:
                        m["budget_hit"] = True
                        failed_step, reason = idx, str(why)[:200]
                        break
                    except Exception as why:
                        # Catch Refused, EvalError, InvalidWrite, A.Invalid cleanly and stop policy at first refusal
                        failed_step, reason = idx, str(why)[:200]
                        first = _got_there_first(d, seat, verb, eval_args, reason)
                        break

                m["nodes_used"] += ctx.nodes_used
                outcome = "applied" if not reason else ("partial" if steps_ok > 0 else "refused")
                parent_ev["data"].update(
                    outcome=outcome, failed_step=failed_step, reason=reason,
                    allowance_left=actions_left, outflow_value=outflow_val,
                    steps_ok=steps_ok, eval_nodes=data["eval_nodes"] + ctx.nodes_used, reads=data["reads"] + ctx.reads,
                )
                _record_policy_history(m, pid, day, {"branch": data["branch"], "outcome": outcome, "reason": reason,
                                                   "steps_ok": steps_ok, "steps_total": data["steps_total"],
                                                   "failed_step": failed_step}, m["policies"][pid]["name"], first)
                continue

            # Program steps: iterative execution against live state
            ctx = EvalContext(state, seat, budget=seat_node_budget(state) - m["nodes_used"],
                              actions_left=actions_left, hall_actions=hall_extra, reserves=reserves,
                              read_signal=reader, trace_reads=True, vars={}, signal_owner=sig_owner)
            env = ctx.vars
            loops_by_path = {}
            steps_attempted = steps_ok
            refusals = []
            hit_no_actions = False
            frames = [("seq", steps[:stop], 0, data["branch"], None)]

            def close_loop(frame, ended, ended_step):
                if frame[0] == "for_loop":
                    _, lpath, vname, had_prev, prev_val, _, _, _, passes, _ = frame
                    if had_prev:
                        env[vname] = prev_val
                    else:
                        env.pop(vname, None)
                    lkind = "for"
                else:
                    _, lpath, _, _, passes, _ = frame
                    lkind = "while"
                rec = loops_by_path.get(lpath)
                if rec is None:
                    loops_by_path[lpath] = {"path": lpath, "kind": lkind, "passes": passes,
                                            "ended": ended, "ended_step": ended_step}
                else:
                    rec["passes"] += passes
                    rec["ended"] = ended
                    rec["ended_step"] = ended_step

            def abort_all_loops(ended, ended_step):
                while frames:
                    f = frames.pop()
                    if f[0] in ("for_loop", "while_loop"):
                        close_loop(f, ended, ended_step)

            def handle_refusal(cur_top, step_path, msg, first_seat, is_no_actions=False):
                nonlocal hit_no_actions
                refusals.append((cur_top, msg, first_seat))
                if is_no_actions:
                    if not hit_no_actions:
                        hit_no_actions = True
                        no_actions.append(pid)
                    outer_loop_i = next((i for i, f in enumerate(frames) if f[0] in ("for_loop", "while_loop")), None)
                    if outer_loop_i is not None:
                        had_inner_try = any(f[0] == "try" for f in frames[outer_loop_i:])
                        while len(frames) > outer_loop_i:
                            f = frames.pop()
                            if f[0] in ("for_loop", "while_loop"):
                                close_loop(f, "actions", step_path)
                        if had_inner_try:
                            return
                        if any(f[0] == "try" for f in frames):
                            while frames:
                                if frames.pop()[0] == "try":
                                    break
                        else:
                            frames.clear()
                        return
                while frames:
                    f = frames.pop()
                    if f[0] in ("for_loop", "while_loop"):
                        close_loop(f, "refusal", step_path)
                    elif f[0] == "try":
                        return

            while frames:
                frame = frames.pop()
                tag = frame[0]
                if tag == "try":
                    continue
                if tag == "for_loop":
                    _, lpath, vname, had_prev, prev_val, ksrc, sstate, body, passes, top_i = frame
                    if ksrc == "range":
                        cur, lim = sstate
                        if cur >= lim:
                            close_loop(frame, "condition", lpath)
                            continue
                        item = cur
                        nxt_state = [cur + 1, lim]
                    else:
                        lidx, items = sstate
                        if lidx >= len(items):
                            close_loop(frame, "condition", lpath)
                            continue
                        item = items[lidx]
                        nxt_state = [lidx + 1, items]
                    if ctx.nodes_used >= ctx.budget:
                        m["budget_hit"] = True
                        close_loop(frame, "budget", lpath)
                        abort_all_loops("budget", lpath)
                        refusals.append((top_i, f"exceeded evaluation budget of {ctx.budget} nodes"[:200], None))
                        break
                    ctx.nodes_used += 1
                    env[vname] = item
                    frames.append(("for_loop", lpath, vname, had_prev, prev_val, ksrc, nxt_state, body, passes + 1, top_i))
                    frames.append(("seq", body, 0, f"{lpath}.for.body", top_i))
                    continue
                if tag == "while_loop":
                    _, lpath, cond, body, passes, top_i = frame
                    ctx.actions_left = actions_left
                    cpath = f"{lpath}.while.cond"
                    try:
                        if ctx.nodes_used >= ctx.budget:
                            raise BudgetExceeded(f"exceeded evaluation budget of {ctx.budget} nodes")
                        ctx.nodes_used += 1
                        cv = evaluate(cond, ctx)
                        if cv is MISSING:
                            raise EvalError("while condition depends on a missing or broken signal")
                        cond_ok = _check_bool(cv, "while")
                    except BudgetExceeded as why:
                        m["budget_hit"] = True
                        close_loop(frame, "budget", cpath)
                        abort_all_loops("budget", cpath)
                        refusals.append((top_i, str(why)[:200], None))
                        break
                    except Exception as why:
                        close_loop(frame, "refusal", cpath)
                        handle_refusal(top_i, cpath, str(why)[:200], None)
                        continue
                    if not cond_ok:
                        close_loop(frame, "condition", lpath)
                        continue
                    frames.append(("while_loop", lpath, cond, body, passes + 1, top_i))
                    frames.append(("seq", body, 0, f"{lpath}.while.body", top_i))
                    continue

                # tag == "seq"
                _, step_list, idx, base_path, top_i = frame
                if idx >= len(step_list):
                    continue
                step = step_list[idx]
                step_path = f"{base_path}[{idx}]"
                cur_top = idx if top_i is None else top_i
                frames.append(("seq", step_list, idx + 1, base_path, top_i))
                verb = step[0].strip().lower()
                if verb in WRITE_OPS:
                    continue
                ctx.actions_left = actions_left
                if ctx.nodes_used >= ctx.budget:
                    m["budget_hit"] = True
                    abort_all_loops("budget", step_path)
                    refusals.append((cur_top, f"exceeded evaluation budget of {ctx.budget} nodes"[:200], None))
                    break
                ctx.nodes_used += 1
                if verb == "let":
                    try:
                        env[step[1]] = evaluate(step[2], ctx)
                    except BudgetExceeded as why:
                        m["budget_hit"] = True
                        abort_all_loops("budget", f"{step_path}.let")
                        refusals.append((cur_top, str(why)[:200], None))
                        break
                    except Exception as why:
                        handle_refusal(cur_top, f"{step_path}.let", str(why)[:200], None)
                    continue
                if verb == "if":
                    cpath = f"{step_path}.if.cond"
                    try:
                        cv = evaluate(step[1], ctx)
                        if cv is MISSING:
                            raise EvalError("if condition depends on a missing or broken signal")
                        cond_ok = _check_bool(cv, "if")
                    except BudgetExceeded as why:
                        m["budget_hit"] = True
                        abort_all_loops("budget", cpath)
                        refusals.append((cur_top, str(why)[:200], None))
                        break
                    except Exception as why:
                        handle_refusal(cur_top, cpath, str(why)[:200], None)
                        continue
                    if cond_ok:
                        frames.append(("seq", step[2], 0, f"{step_path}.if.then", cur_top))
                    elif len(step) == 4:
                        frames.append(("seq", step[3], 0, f"{step_path}.if.else", cur_top))
                    continue
                if verb == "for":
                    spath = f"{step_path}.for.source"
                    try:
                        ksrc, sstate = _eval_for_source(step[2], ctx)
                    except BudgetExceeded as why:
                        m["budget_hit"] = True
                        abort_all_loops("budget", spath)
                        refusals.append((cur_top, str(why)[:200], None))
                        break
                    except Exception as why:
                        handle_refusal(cur_top, spath, str(why)[:200], None)
                        continue
                    vname = step[1]
                    frames.append(("for_loop", step_path, vname, vname in env, env.get(vname),
                                   ksrc, sstate, step[3], 0, cur_top))
                    continue
                if verb == "while":
                    frames.append(("while_loop", step_path, step[1], step[2], 0, cur_top))
                    continue
                if verb == "try":
                    frames.append(("try", step_path, cur_top))
                    frames.append(("seq", step[1], 0, f"{step_path}.try.body", cur_top))
                    continue
                if verb == "break":
                    while frames:
                        f = frames.pop()
                        if f[0] in ("for_loop", "while_loop"):
                            close_loop(f, "break", step_path)
                            break
                    continue
                if verb == "return":
                    abort_all_loops("return", step_path)
                    break

                # Plain action verb inside a program
                steps_attempted += 1
                step_cost = econ_cost(verb)
                if step_cost:
                    asked += 1
                    if actions_left <= 0:
                        handle_refusal(cur_top, step_path, "no actions left", None, is_no_actions=True)
                        continue
                    actions_left -= step_cost
                eval_args = None
                try:
                    eval_args = _eval_action_args(verb, step, ctx)
                    outflow_val += _exec_policy_action(
                        d, seat, turn, verb, eval_args, pub_policy, policy_eid, reserves,
                        exec_action, exec_list, exec_priority, exec_flag, exec_send, exec_message,
                        exec_post, resolve_seat_fn)
                    steps_ok += 1
                except BudgetExceeded as why:
                    m["budget_hit"] = True
                    abort_all_loops("budget", step_path)
                    refusals.append((cur_top, str(why)[:200], None))
                    break
                except Exception as why:
                    msg = str(why)[:200]
                    first_seat = _got_there_first(d, seat, verb, eval_args, msg)
                    handle_refusal(cur_top, step_path, msg, first_seat)

            m["nodes_used"] += ctx.nodes_used
            if data["reason"]:
                refusals.append((data["failed_step"], data["reason"], None))
            if refusals:
                failed_step, reason, first = refusals[0]
            outcome = "applied" if not reason else ("partial" if steps_ok > 0 else "refused")
            loops = list(loops_by_path.values())
            update = dict(
                outcome=outcome, failed_step=failed_step, reason=reason,
                allowance_left=actions_left, outflow_value=outflow_val,
                steps_ok=steps_ok, steps_total=steps_attempted,
                eval_nodes=data["eval_nodes"] + ctx.nodes_used, reads=data["reads"] + ctx.reads,
            )
            if loops:
                update["loops"] = loops
            parent_ev["data"].update(update)
            hist_entry = {"branch": data["branch"], "outcome": outcome, "reason": reason,
                          "steps_ok": steps_ok, "steps_total": steps_attempted,
                          "failed_step": failed_step}
            if loops:
                hist_entry["loops"] = loops
            _record_policy_history(m, pid, day, hist_entry, m["policies"][pid]["name"], first)
            for r_step, r_reason, r_first in refusals[1:]:
                _note_problem(m, pid, m["policies"][pid]["name"], day,
                              {"outcome": outcome, "reason": r_reason, "failed_step": r_step}, r_first)
        if no_actions:                                     # E10: what the program asked for on a day it ran out
            m.setdefault("problems", {"groups": [], "budget": []})["budget"].append(
                {"day": day, "policies": no_actions, "asked": asked, "had": had})


# ---------------------------------------------------------------- M5: introspection helpers for wake & observer

def library_importers(state):
    """Return `{entry: [seats...]}` of seats holding an active (non-broken) import of each library entry, in seat order."""
    out = {entry: [] for entry in (state.get("library") or {})}
    if not out:
        return out
    for seat in state["seats"]:
        m = state["seat"][seat]["auto"].get("machine")
        if not m:
            continue
        for table in ("signals", "policies"):
            for rec in m[table].values():
                entry = rec.get("import")
                if entry in out and not rec.get("import_broken") and seat not in out[entry]:
                    out[entry].append(seat)
    return out


def _policy_signal_refs(policy, seat):
    """Collect signal references from a policy's conditions and actions (including nested program steps)."""
    if policy.get("import_broken"):
        return []
    default_seat = policy.get("import_author") or seat
    refs = signal_references(policy["when"], default_seat, me_seat=seat)
    for branch in ("do", "else"):
        for step in policy.get(branch, ()):
            for expr in _step_exprs(step):
                refs.extend(signal_references(expr, default_seat, me_seat=seat))
    return refs



def external_refs_of_seat(state, seat):
    """Return sorted unique `(owner, ref_name, resolved_sid_or_None)` referenced by `seat`'s machine on other seats."""
    m = state["seat"][seat]["auto"].get("machine")
    if not m:
        return []
    seat_map = {s.casefold(): s for s in state["seats"]}
    seen = set()
    out = []
    all_refs = []
    for sid in sorted(m["signals"], key=_sig_num):
        sig = m["signals"][sid]
        if sig["kind"] == "computed" and not sig.get("import_broken"):
            all_refs.extend(signal_references(sig["expr"], sig.get("import_author") or seat, me_seat=seat))
    for pid in m["policy_order"]:
        policy = m["policies"].get(pid)
        if policy:
            all_refs.extend(_policy_signal_refs(policy, seat))
    for raw_owner, raw_name in all_refs:
        for candidate in _candidate_owners(raw_owner, state["seats"]):
            owner = seat_map.get(candidate.strip().lstrip("@").casefold())
            if owner is None or owner == seat:
                continue
            tsid, _ = resolve_signal(state, owner, raw_name)
            if tsid is None and raw_owner is None:
                continue
            key = (owner, tsid if tsid is not None else raw_name)
            if key not in seen:
                seen.add(key)
                out.append((owner, raw_name, tsid))
    out.sort(key=lambda x: (state["seats"].index(x[0]), _sig_num(x[2]) if x[2] else 999999, x[1]))
    return out


def reader_index(state):
    """{(owner, sid): [public refs of every computed signal and policy that statically reads it]}, built in one pass.

    A wake shows "read by" for each of the seat's signals; building this once per wake keeps rendering linear in the
    settlement's machine size instead of quadratic."""
    seat_map = {s.casefold(): s for s in state["seats"]}
    idx = {}

    def add(refs, pub):
        for raw_owner, name in refs:
            for candidate in _candidate_owners(raw_owner, state["seats"]):
                owner = seat_map.get(candidate.strip().lstrip("@").casefold())
                if owner is None:
                    continue
                tsid, _ = resolve_signal(state, owner, name)
                if tsid is not None:
                    idx.setdefault((owner, tsid), {})[pub] = None

    for s in state["seats"]:
        m = state["seat"][s]["auto"].get("machine")
        if not m:
            continue
        for other_sid in sorted(m["signals"], key=_sig_num):
            sig = m["signals"][other_sid]
            if sig["kind"] == "computed" and not sig.get("import_broken"):
                add(signal_references(sig["expr"], sig.get("import_author") or s, me_seat=s), f"{s}/{other_sid}")
        for pid in m["policy_order"]:
            policy = m["policies"].get(pid)
            if policy:
                add(_policy_signal_refs(policy, s), f"{s}/{pid}")
    return {key: list(readers) for key, readers in idx.items()}


def downstream_readers(state, owner, sid, index=None):
    """Return the public refs (`Seat/sK` or `Seat/pK`) across all seats that statically read `owner/sid`."""
    m_own = state["seat"][owner]["auto"].get("machine")
    if not m_own or sid not in m_own["signals"]:
        return []
    return list((index if index is not None else reader_index(state)).get((owner, sid), []))
