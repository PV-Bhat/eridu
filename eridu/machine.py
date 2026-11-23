"""E10 rule language: typed prefix-list JSON expressions, iterative validation, and deterministic metered evaluation.

Everything here is pure and deterministic. Validation and evaluation use explicit stacks (no Python recursion), so
deeply nested replies can never trigger RecursionError. Arithmetic results are bounded to IEEE-754 safe integers
(`INT_BOUND = 2^53 - 1`) to protect JSON/SQLite/viewer interchange against exponential counter blowup.

The settlement's daily evaluation budget (`NODE_BUDGET_PER_DAY`, divided evenly among the seats in the game via
`seat_node_budget`) is measured on this machine by `tools/bench_machines.py` so worst-case full-day rule evaluation
stays around 500 ms/day at any seat count and keeps audit replay fast.
"""

import re
from dataclasses import dataclass, field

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
    seat_map = {s.casefold(): s for s in state["seats"]}
    out = []
    for raw in normalize_lookup_targets(targets if isinstance(targets, list) else []):
        seat = seat_map.get(raw.lstrip("@").casefold())
        if seat is not None and seat != reader and seat not in out:
            out.append(seat)
    return out


def lookup_step_cost(already_read, step_targets):
    """Compute credits owed for one lookup step given `already_read` machine reads already done in this wake."""
    n = len(normalize_lookup_targets(step_targets))
    paid_before = max(0, already_read - FREE_LOOKUPS_PER_WAKE)
    paid_after = max(0, already_read + n - FREE_LOOKUPS_PER_WAKE)
    return (paid_after - paid_before) * LOOKUP_COST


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
RULE_ID_RE = re.compile(r"r([1-9][0-9]*)")

ECON_VERBS = {"build", "upgrade", "demolish", "give", "take", "deliver", "sell", "fill"}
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
    # castle
    "castle_level": (0, 0),
    "castle_needs": (1, 1),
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
    # seat selectors
    "first_seat": (1, 1),
    "count_seats": (1, 1),
}

_SHORT_CIRCUIT = {"and", "or", "if", "default"}
_SEAT_LOOPS = {"first_seat", "count_seats"}
_GOOD_ARG_POS = {
    "stock": 0, "house_need": 0, "reserve": 0, "settlement": 0, "castle_needs": 0,
    "listing": 1, "best_listing": 0, "listing_avail": 0,
    "first_order": 0, "best_trader": 0, "trader_announced": 0, "trader_opens_in": 0,
    "has_request": 1, "request_qty": 1, "request_from": 0, "inbox": 1, "inbox_from": 2,
}
_BTYPE_OPS = {"count", "count_ge", "pending", "can_afford"}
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


def _building_types(switches=None):
    types = set(R.TYPES)
    if (switches or {}).get("guild_halls"):
        types.add("guild hall")
    return types


def validate_expr(expr, switches=None, max_nodes=None):
    """Iteratively validate an expression AST. Returns the total node count or raises InvalidExpr."""
    limit = MAX_EXPR_NODES if max_nodes is None else max_nodes
    btypes = _building_types(switches)
    stack = [("node", expr)]
    nodes = 0
    loop_depth = 0
    while stack:
        tag, item = stack.pop()
        if tag == "exit_loop":
            loop_depth -= 1
            continue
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
        if arity is None:
            raise InvalidExpr(f"unknown operator {op!r}")
        args = item[1:]
        lo, hi = arity
        if len(args) < lo or (hi is not None and len(args) > hi):
            span = f"{lo}" if hi == lo else f"at least {lo}" if hi is None else f"{lo} to {hi}"
            raise InvalidExpr(f"{op} takes {span} argument(s), got {len(args)}")
        if op == "this_seat" and loop_depth == 0:
            raise InvalidExpr("this_seat can only be used inside first_seat or count_seats")
        # Fast-fail checks on literal string arguments
        gpos = _GOOD_ARG_POS.get(op)
        if gpos is not None and isinstance(args[gpos], str) and args[gpos] not in _VALID_GOODS:
            raise InvalidExpr(f"{op}: unknown good {args[gpos]!r}")
        if op in ("order_needs", "trader_price", "trader_avail"):
            garg = args[0] if len(args) == 1 else args[1]
            if isinstance(garg, str) and garg not in _VALID_GOODS:
                raise InvalidExpr(f"{op}: unknown good {garg!r}")
        if op == "trader_open" and len(args) == 1 and isinstance(args[0], str) and args[0] not in _VALID_GOODS:
            raise InvalidExpr(f"{op}: unknown good {args[0]!r}")
        if op in _BTYPE_OPS and isinstance(args[0], str) and args[0] not in btypes:
            raise InvalidExpr(f"{op}: unknown building type {args[0]!r}")
        if op == "flag" and isinstance(args[1], str) and args[1] not in _VALID_FLAGS:
            raise InvalidExpr(f"{op}: unknown flag {args[1]!r}")
        if op == "inbox" and isinstance(args[0], str) and args[0] not in _VALID_TAGS:
            raise InvalidExpr(f"{op}: unknown tag {args[0]!r}")
        if op == "inbox_from" and isinstance(args[1], str) and args[1] not in _VALID_TAGS:
            raise InvalidExpr(f"{op}: unknown tag {args[1]!r}")
        if op in _SEAT_LOOPS:
            loop_depth += 1
            stack.append(("exit_loop", None))
        for arg in reversed(args):
            stack.append(("node", arg))
    return nodes


def static_signal_refs(expr, default_seat):
    """Iteratively extract statically named signal references from an expression for dependency graphing.

    Returns a list of tuples `(ref, explicit_prev)` where `ref` is either `"Seat/id_or_name"` or `"id_or_name"`.
    Dynamic signal refs (where the argument is a computed subexpression) are skipped here and resolved at eval time.
    """
    refs = []
    stack = [expr]
    while stack:
        item = stack.pop()
        if not isinstance(item, list) or not item:
            continue
        op = item[0]
        args = item[1:]
        if op in ("sig", "prev", "rose"):
            explicit_prev = op == "prev"
            if len(args) == 1 and isinstance(args[0], str):
                ref = args[0] if "/" in args[0] else f"{default_seat}/{args[0]}"
                refs.append((ref, explicit_prev))
            elif len(args) == 2 and isinstance(args[0], str) and isinstance(args[1], str):
                refs.append((f"{args[0]}/{args[1]}", explicit_prev))
        for arg in reversed(args):
            if isinstance(arg, list):
                stack.append(arg)
    return refs


# Operators whose value can be a seat name: a dynamic owner built from one of them may be any seat.
_SEAT_VALUED_OPS = {"me", "this_seat", "first_seat", "best_listing", "request_from"}


def _string_literals(expr):
    """Every string literal argument inside `expr` (operator names excluded), iteratively."""
    if isinstance(expr, str):
        return [expr]
    out, stack = [], [expr]
    while stack:
        item = stack.pop()
        if isinstance(item, list) and item:
            for arg in item[1:]:
                if isinstance(arg, str):
                    out.append(arg)
                elif isinstance(arg, list):
                    stack.append(arg)
    return out


def _has_seat_valued_op(expr):
    stack = [expr]
    while stack:
        item = stack.pop()
        if isinstance(item, list) and item:
            if item[0] in _SEAT_VALUED_OPS:
                return True
            stack.extend(a for a in item[1:] if isinstance(a, list))
    return False


def signal_read_candidates(expr, default_seat, seats):
    """Every `(owner, name)` a computed expression may read today with `sig` or `rose` (not `prev`).

    Static references give one candidate. A dynamic reference gives every target its text allows: the string
    literals inside the reference (for example both branches of an `if`), and every seat when the owner comes from a
    seat-valued operator such as `this_seat`. The day's dependency graph uses these candidates, so a dynamic read is
    ordered (or classed as a cycle) before any value is computed. A target outside the candidates reads yesterday.
    """
    out, stack = [], [expr]
    while stack:
        item = stack.pop()
        if not isinstance(item, list) or not item:
            continue
        op, args = item[0], item[1:]
        if op in ("sig", "rose"):
            if len(args) == 1:
                for ref in _string_literals(args[0]):
                    out.append(tuple(ref.split("/", 1)) if "/" in ref else (default_seat, ref))
            elif len(args) == 2:
                o_arg, n_arg = args
                owners = list(_string_literals(o_arg))
                if isinstance(o_arg, list) and _has_seat_valued_op(o_arg):
                    owners += list(seats)
                for o in dict.fromkeys(owners):
                    for n in dict.fromkeys(_string_literals(n_arg)):
                        out.append((o, n))
        for arg in args:
            if isinstance(arg, list):
                stack.append(arg)
    return out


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
    read_signal: object = None          # optional callable for unit tests without full signal_env
    signal_env: dict = None             # iterative morning/live signal environment (zero Python recursion)
    reads: list = field(default_factory=list)
    trace_reads: bool = False
    _seat_map: dict = field(default_factory=dict, repr=False)

    def __post_init__(self):
        if self.budget is None:
            self.budget = seat_node_budget(self.state)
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
    for vid, v in state.get("traders", {}).items():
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
    if not castle or castle.get("level", 0) >= 1:
        return 0
    bill = castle.get("bill") or {}
    delivered = castle.get("delivered") or {}
    return max(0, bill.get(good, 0) - delivered.get(good, 0))


def _seat_wealth(state, seat):
    s = state["seat"][seat]
    goods = sum(q * R.PRICE[g] for g, q in s["stock"].items())
    escrow = sum(q * R.PRICE[g] for o in state["orders"].values() if o["status"] == "open"
                 for g, q in o["escrow"].get(seat, {}).items())
    castle = state.get("castle")
    if castle and castle.get("level", 0) == 0:
        escrow += sum(q * R.PRICE[g] for g, q in castle.get("escrow", {}).get(seat, {}).items())
    buildings = sum(sum(q * R.PRICE[g] for g, q in b["paid"].items())
                    for b in state["buildings"].values() if b["owner"] == seat)
    return s["coin"] - s["debt"] + goods + escrow + buildings


def _total_wealth(state):
    total = sum(_seat_wealth(state, seat) for seat in state["seats"])
    castle = state.get("castle")
    if castle:
        total += int(castle.get("book_value", 0))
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

    # Missing propagation for most operators (except exists and explicit sig_exists)
    if op == "exists":
        v = args[0]
        return v is not None and v is not MISSING

    if op == "sig_exists":
        if any(a is MISSING for a in args):
            return False
        if len(args) == 1:
            if not isinstance(args[0], str):
                return False
            ref = args[0]
            owner, name = (ref.split("/", 1) if "/" in ref else (seat, ref))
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
        if g not in _VALID_GOODS:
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
        if g not in _VALID_GOODS:
            raise EvalError(f"house_need: unknown good {g!r}")
        return sum(R.HOUSE_NEEDS[b["level"]].get(g, 0) for b in state["buildings"].values()
                   if b["owner"] == seat and b["type"] == "house" and b["level"] >= 1)
    if op == "reserve":
        g = _check_str(args[0], op)
        if g not in _VALID_GOODS:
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
        if not 1 <= lvl <= R.MAX_LEVEL:
            return False
        price = R.cost("processor" if bt == "guild hall" else bt, lvl) if bt == "guild hall" else R.cost(bt, lvl)
        for g, q in price.items():
            held = s["coin"] if g == "coin" else s["stock"][g]
            if held - int(ctx.reserves.get(g, 0)) < q:
                return False
        return True

    # Settlement totals
    if op == "settlement":
        g = _check_str(args[0], op)
        if g not in _VALID_GOODS:
            raise EvalError(f"settlement: unknown good {g!r}")
        if g == "coin":
            return sum(state["seat"][x]["coin"] - state["seat"][x]["debt"] for x in state["seats"])
        return sum(state["seat"][x]["stock"][g] for x in state["seats"])
    if op == "shortage":
        return sum(1 for b in state["buildings"].values()
                   if b["type"] == "house" and b["level"] > 0 and (b["active"] or 0) < b["level"])
    if op == "wealth":
        return _total_wealth(state)
    if op == "score":
        return _score(state)

    # Castle
    if op == "castle_level":
        return _castle_level(state)
    if op == "castle_needs":
        g = _check_str(args[0], op)
        if g not in _VALID_GOODS:
            raise EvalError(f"castle_needs: unknown good {g!r}")
        return _castle_needs(state, g)

    # Listings
    if op == "listing":
        target = ctx.resolve_seat_name(_check_str(args[0], op)) if args[0] is not None else None
        g = _check_str(args[1], op)
        if g not in _VALID_GOODS:
            raise EvalError(f"listing: unknown good {g!r}")
        if target is None:
            return 0
        avail = _listing_available(state, target, g)
        ctx.record_read("listing", seat=target, good=g, value=avail)
        return avail
    if op == "best_listing":
        g = _check_str(args[0], op)
        if g not in _VALID_GOODS:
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
        if g not in _VALID_GOODS:
            raise EvalError(f"listing_avail: unknown good {g!r}")
        return sum(_listing_available(state, other, g) for other in state["seats"] if other != seat)

    # Castle orders
    if op == "first_order":
        g = _check_str(args[0], op)
        if g not in _VALID_GOODS:
            raise EvalError(f"first_order: unknown good {g!r}")
        oid = _first_order(state, g)
        ctx.record_read("first_order", good=g, order=oid)
        return oid
    if op == "order_needs":
        if len(args) == 1:
            g = _check_str(args[0], op)
            if g not in _VALID_GOODS:
                raise EvalError(f"order_needs: unknown good {g!r}")
            return sum(max(0, o["basket"].get(g, 0) - o["delivered"].get(g, 0))
                       for o in _deliverable_orders(state))
        oid, g = args[0], _check_str(args[1], op)
        if g not in _VALID_GOODS:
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

    # Traders
    if op == "trader_open":
        day = state["day"]
        if len(args) == 0:
            val = any(T.available(v, g, day) > 0
                      for v in state.get("traders", {}).values() for g in v["quota"])
            ctx.record_read("trader_open", value=val)
            return val
        g = _check_str(args[0], op)
        if g not in _VALID_GOODS:
            raise EvalError(f"trader_open: unknown good {g!r}")
        val = any(T.available(v, g, day) > 0 for v in state.get("traders", {}).values())
        ctx.record_read("trader_open", good=g, value=val)
        return val
    if op == "best_trader":
        g = _check_str(args[0], op)
        if g not in _VALID_GOODS:
            raise EvalError(f"best_trader: unknown good {g!r}")
        vid = _best_trader(state, g)
        ctx.record_read("best_trader", good=g, visit=vid)
        return vid
    if op == "trader_price":
        day = state["day"]
        if len(args) == 1:
            g = _check_str(args[0], op)
            if g not in _VALID_GOODS:
                raise EvalError(f"trader_price: unknown good {g!r}")
            vid = _best_trader(state, g)
            if vid is None:
                return 0
            return _trader_effective_price(state["traders"][vid], g)
        vid, g = args[0], _check_str(args[1], op)
        if g not in _VALID_GOODS:
            raise EvalError(f"trader_price: unknown good {g!r}")
        if vid is None:
            return 0
        v = state.get("traders", {}).get(_check_str(vid, op).strip().lower())
        if v is None or T.available(v, g, day) <= 0:
            return 0
        return _trader_effective_price(v, g)
    if op == "trader_avail":
        day = state["day"]
        if len(args) == 1:
            g = _check_str(args[0], op)
            if g not in _VALID_GOODS:
                raise EvalError(f"trader_avail: unknown good {g!r}")
            vid = _best_trader(state, g)
            return T.available(state["traders"][vid], g, day) if vid else 0
        vid, g = args[0], _check_str(args[1], op)
        if g not in _VALID_GOODS:
            raise EvalError(f"trader_avail: unknown good {g!r}")
        if vid is None:
            return 0
        v = state.get("traders", {}).get(_check_str(vid, op).strip().lower())
        return T.available(v, g, day) if v else 0
    if op == "trader_announced":
        g = _check_str(args[0], op)
        if g not in _VALID_GOODS:
            raise EvalError(f"trader_announced: unknown good {g!r}")
        day = state["day"]
        return any(T.visible(v, day) and g in v["quota"] and v["sold"][g] < v["quota"][g]
                   for v in state.get("traders", {}).values())
    if op == "trader_opens_in":
        g = _check_str(args[0], op)
        if g not in _VALID_GOODS:
            raise EvalError(f"trader_opens_in: unknown good {g!r}")
        day = state["day"]
        if _best_trader(state, g) is not None:
            return 0
        waits = [v["open"] - day for v in state.get("traders", {}).values()
                 if T.visible(v, day) and v["open"] > day and g in v["quota"]]
        return min(waits) if waits else -1

    # Flags
    if op == "flag":
        if args[0] is None:
            return False
        target = ctx.resolve_seat_name(_check_str(args[0], op))
        fname = _check_str(args[1], op)
        if fname not in _VALID_FLAGS:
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
        if g not in _VALID_GOODS:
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
        if g not in _VALID_GOODS:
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
        if g not in _VALID_GOODS:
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
        if g not in _VALID_GOODS:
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
        if g not in _VALID_GOODS:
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

    # Signals
    if op in ("sig", "prev", "rose"):
        if len(args) == 1:
            if args[0] is None:
                return False if op == "rose" else MISSING
            ref = _check_str(args[0], op)
            owner, name = (ref.split("/", 1) if "/" in ref else (seat, ref))
        else:
            if args[0] is None or args[1] is None:
                return False if op == "rose" else MISSING
            owner, name = _check_str(args[0], op), _check_str(args[1], op)
        owner = ctx.resolve_seat_name(owner)
        if owner is None or ctx.read_signal is None:
            return False if op == "rose" else MISSING
        val = ctx.read_signal(owner, name, op, ctx)
        if val is MISSING and op == "rose":
            return False
        return val

    raise EvalError(f"unknown operator {op!r}")


def _finalize_morning_signal(env, tkey, val, err, budget_hit, reads_log, spent, cycle_used):
    """Commit one computed signal's morning evaluation result and emit `signal_evaluated`."""
    state, d, day = env["state"], env["d"], env["state"]["day"]
    seat, sid = tkey
    m = state["seat"][seat]["auto"]["machine"]
    sig = m["signals"][sid]
    prev_val = env["old_values"][tkey]
    sig["prev_value"] = prev_val
    sig["prev_eid"] = env["old_eids"][tkey]
    if budget_hit:
        m["budget_hit"] = True
    if err is None:
        if val is MISSING:
            err = "referenced signal is missing or broken"
        elif not (isinstance(val, bool) or _is_int(val)):
            err = f"signal expression must evaluate to bool or int, got {type(val).__name__}"
    if err is not None:
        sig["value"] = None
        sig["live_value"] = None
        sig["broken"] = True
        sig["error"] = str(err)[:200]
        sig["cycle_fallback"] = bool(cycle_used)
        sig["rose"] = False
        sig["fresh"] = False
        bval, num = False, None
    else:
        sig["value"] = val
        sig["live_value"] = val
        sig["broken"] = False
        sig["error"] = ""
        sig["cycle_fallback"] = bool(cycle_used)
        sig["rose"] = False if sig["fresh"] else (_truthy(val) and not _truthy(prev_val))
        sig["fresh"] = False
        bval = val if isinstance(val, bool) else (val > 0)
        num = None if isinstance(val, bool) else val
    m["nodes_used"] += spent
    pub = public_signal_ref(seat, sid)
    eid = d.event("signals", "signal_evaluated", seat,
                  signal=pub, name=sig["name"], kind="computed", version=sig["version"],
                  value=bval, number=num, rose=sig["rose"], prev_value=prev_val,
                  cycle_fallback=sig["cycle_fallback"], broken=sig["broken"], error=sig["error"],
                  eval_nodes=spent, reads=reads_log)
    sig["eval_eid"] = eid or ""
    env["evaluated_today"].add(tkey)
    return sig


def evaluate(expr, ctx):
    """Iteratively evaluate a validated expression under `ctx` (zero Python recursion, including across signal chains).

    Charges 1 node per visited AST node against `ctx.budget` (raising `BudgetExceeded` on overflow).
    Short-circuits `and`, `or`, `if`, and `default`. Supports `first_seat`, `count_seats`, and cross-agent
    computed signal chains iteratively on the explicit `frames` stack.
    """
    frames = [("eval", expr)]
    values = []
    this_seat = None
    state = ctx.state
    seats = state["seats"]
    day = state["day"]
    env = ctx.signal_env
    cur_sig = env.get("root_sig") if env else None
    active_sigs = {cur_sig} if cur_sig is not None else set()
    cycle_used = False
    orig = (ctx.seat, ctx.reserves, ctx.actions_left, ctx.hall_actions)

    def _unwind_to_signal_frame(err_msg, is_budget=False):
        """Unwind `frames` and `values` to the nearest enclosing live signal call, restoring the selector binding and
        the caller's seat context on every frame it pops. Returns True if the error was absorbed as MISSING."""
        nonlocal cur_sig, this_seat
        while frames:
            f = frames.pop()
            ftag = f[0]
            if ftag == "seat_loop":
                this_seat = f[5]                             # the binding outside this loop
            elif ftag == "exit_live_sig":
                _, tkey, pub_t, saved_sig, saved_seat, saved_reserves, saved_this, saved_acts, saved_hall, val_depth = f
                active_sigs.discard(tkey)
                cur_sig = saved_sig
                this_seat = saved_this
                ctx.seat, ctx.reserves, ctx.actions_left, ctx.hall_actions = (
                    saved_seat, saved_reserves, saved_acts, saved_hall)
                del values[val_depth:]
                if is_budget:
                    return False                             # BudgetExceeded aborts the caller's evaluation
                ctx.record_read("signal", ref=pub_t, mode="live_sig", broken=True)
                values.append(MISSING)
                return True
        return False

    try:
        while frames:
            frame = frames.pop()
            tag = frame[0]

            if tag == "eval":
                if ctx.nodes_used >= ctx.budget:                # charge before running: never above the budget
                    if not _unwind_to_signal_frame(f"exceeded evaluation budget of {ctx.budget} nodes", is_budget=True):
                        raise BudgetExceeded(f"exceeded evaluation budget of {ctx.budget} nodes")
                    continue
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

                if env is not None and op in ("sig", "prev", "rose", "sig_exists"):
                    try:
                        # Parse (owner, name)
                        if any(a is MISSING for a in arg_vals):
                            if op == "sig_exists":
                                ctx.record_read("signal", ref="missing", mode="exists", value=False)
                                values.append(False)
                            elif op == "rose":
                                values.append(False)
                            else:
                                values.append(MISSING)
                            continue
                        if len(arg_vals) == 1:
                            if arg_vals[0] is None:
                                if op == "sig_exists":
                                    ctx.record_read("signal", ref="null", mode="exists", value=False)
                                    values.append(False)
                                elif op == "rose":
                                    values.append(False)
                                else:
                                    values.append(MISSING)
                                continue
                            ref = _check_str(arg_vals[0], op)
                            owner_raw, name = (ref.split("/", 1) if "/" in ref else (ctx.seat, ref))
                        else:
                            if arg_vals[0] is None or arg_vals[1] is None:
                                if op == "sig_exists":
                                    ctx.record_read("signal", ref="null", mode="exists", value=False)
                                    values.append(False)
                                elif op == "rose":
                                    values.append(False)
                                else:
                                    values.append(MISSING)
                                continue
                            owner_raw, name = _check_str(arg_vals[0], op), _check_str(arg_vals[1], op)
                        owner = ctx.resolve_seat_name(owner_raw)
                        tsid, tsig = resolve_signal(state, owner, name) if owner is not None else (None, None)

                        if op == "sig_exists":
                            ref_str = public_signal_ref(owner, tsid) if tsig is not None else f"{owner or owner_raw}/{name}"
                            ctx.record_read("signal", ref=ref_str, mode="exists", value=tsig is not None)
                            values.append(tsig is not None)
                            continue
                        if tsig is None:
                            ctx.record_read("signal", ref=f"{owner or owner_raw}/{name}", mode=op, missing=True)
                            values.append(False if op == "rose" else MISSING)
                            continue

                        tkey = (owner, tsid)
                        pub_t = public_signal_ref(owner, tsid)
                        is_morning = env["mode"] == "morning"

                        if op == "prev":
                            val = env["old_values"].get(tkey)
                            if val is None:
                                val = tsig.get("initial", False)
                            ctx.record_read("signal", ref=pub_t, mode="prev", value=val, value_day=day - 1,
                                            cause_eid=env["old_eids"].get(tkey, ""))
                            values.append(val)
                            continue

                        # One rule in both phases (morning pass and live policies): inside a computed signal's
                        # expression, a computed target is read TODAY only along an edge of the day's dependency
                        # graph that leaves the reader's cycle. A same-cycle edge, or a run-time target the graph
                        # could not foresee, reads YESTERDAY's value. No nested morning evaluation ever runs.
                        computed = tsig["kind"] == "computed"
                        fallback = False
                        if computed:
                            if cur_sig is not None:
                                n2s = env["node_to_scc"]
                                same_cycle = (cur_sig in n2s and tkey in n2s and n2s[cur_sig] == n2s[tkey]
                                              and n2s[tkey] in env["cyclic_sccs"])
                                fallback = (same_cycle or tkey not in env["deps"].get(cur_sig, ())
                                            or tkey in active_sigs)
                            elif tkey in active_sigs:
                                fallback = True
                            if is_morning and not fallback and tkey not in env["evaluated_today"]:
                                fallback = True                  # defensive: the schedule runs every dependency first

                        if op == "rose":
                            if fallback:
                                cycle_used = True
                                rval = bool(env["old_rose"].get(tkey, False))
                                ctx.record_read("signal", ref=pub_t, mode="rose", value=rval, value_day=day - 1,
                                                cause_eid=env["old_eids"].get(tkey, ""))
                            else:
                                rval = bool(tsig["rose"])
                                ctx.record_read("signal", ref=pub_t, mode="rose", value=rval, value_day=day,
                                                cause_eid=tsig["eval_eid"])
                            values.append(rval)
                            continue

                        # op == "sig"
                        if not computed:
                            if is_morning:
                                val = tsig["value"]
                                ceid = tsig["eval_eid"]
                            elif owner == env["reader_seat"]:
                                val = tsig["live_value"]
                                ceid = tsig["last_write_eid"] if tsig["last_write_day"] == day else tsig["eval_eid"]
                            else:
                                val = tsig["value"]
                                ceid = tsig["eval_eid"]
                            ctx.record_read("signal", ref=pub_t, mode="sig", value=val, value_day=day, cause_eid=ceid)
                            values.append(val)
                            continue

                        if fallback:
                            cycle_used = True
                            val = env["old_values"].get(tkey)
                            if val is None:
                                val = tsig.get("initial", False)
                            ctx.record_read("signal", ref=pub_t, mode="cycle_prev", value=val, value_day=day - 1,
                                            cause_eid=env["old_eids"].get(tkey, ""))
                            values.append(val)
                            continue

                        if is_morning:                           # a graph dependency: already evaluated today
                            if tsig["broken"]:
                                ctx.record_read("signal", ref=pub_t, mode="sig", broken=True,
                                                cause_eid=tsig["eval_eid"])
                                values.append(MISSING)
                            else:
                                ctx.record_read("signal", ref=pub_t, mode="sig", value=tsig["value"],
                                                value_day=day, cause_eid=tsig["eval_eid"])
                                values.append(tsig["value"])
                            continue

                        # Live policy evaluation of a computed signal: iterative, metered on the reader's shared
                        # counter, and run in the OWNER's context (its stock, reserves and remaining actions).
                        om = state["seat"][owner]["auto"]["machine"]
                        frames.append(("exit_live_sig", tkey, pub_t, cur_sig, ctx.seat, ctx.reserves, this_seat,
                                       ctx.actions_left, ctx.hall_actions, len(values)))
                        active_sigs.add(tkey)
                        cur_sig = tkey
                        this_seat = None
                        ctx.seat = owner
                        ctx.reserves = om["reserves"]
                        acts = (env.get("seat_actions") or {}).get(owner)
                        ctx.actions_left, ctx.hall_actions = acts if acts else (0, 0)
                        frames.append(("eval", tsig["expr"]))
                        continue
                    except EvalError as why:
                        if not _unwind_to_signal_frame(str(why), is_budget=False):
                            raise
                        continue

                try:
                    values.append(_eval_eager(op, arg_vals, ctx, this_seat))
                except EvalError as why:
                    if not _unwind_to_signal_frame(str(why), is_budget=False):
                        raise

            elif tag == "exit_live_sig":
                _, tkey, pub_t, saved_sig, saved_seat, saved_reserves, saved_this, saved_acts, saved_hall, _ = frame
                active_sigs.discard(tkey)
                cur_sig = saved_sig
                this_seat = saved_this
                ctx.seat, ctx.reserves, ctx.actions_left, ctx.hall_actions = (
                    saved_seat, saved_reserves, saved_acts, saved_hall)
                val = values.pop()
                if val is MISSING or not (isinstance(val, bool) or _is_int(val)):
                    ctx.record_read("signal", ref=pub_t, mode="live_sig", broken=True)
                    values.append(MISSING)
                else:
                    ctx.record_read("signal", ref=pub_t, mode="live_sig", value=val, value_day=day)
                    values.append(val)

            elif tag == "and":
                _, args, idx, had_missing = frame
                v = values.pop()
                if v is MISSING:
                    had_missing = True
                else:
                    try:
                        if not _check_bool(v, "and"):
                            values.append(False)
                            continue
                    except EvalError as why:
                        if not _unwind_to_signal_frame(str(why), is_budget=False):
                            raise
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
                    try:
                        if _check_bool(v, "or"):
                            values.append(True)
                            continue
                    except EvalError as why:
                        if not _unwind_to_signal_frame(str(why), is_budget=False):
                            raise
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
                    try:
                        frames.append(("eval", then_e if _check_bool(cond, "if") else else_e))
                    except EvalError as why:
                        if not _unwind_to_signal_frame(str(why), is_budget=False):
                            raise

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
                    try:
                        _check_bool(v, op)
                    except EvalError as why:
                        this_seat = saved
                        if not _unwind_to_signal_frame(str(why), is_budget=False):
                            raise
                        continue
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
    finally:
        ctx.seat, ctx.reserves, ctx.actions_left, ctx.hall_actions = orig
        if env is not None and env["mode"] == "morning":
            env["root_cycle_used"] = cycle_used


# ---------------------------------------------------------------- M3: signal networks

def new_machine():
    """Fresh E10 machine state for one seat (only created when switch `machines` is on)."""
    return {
        "next_sig": 1,
        "next_rule": 1,
        "signals": {},
        "rules": {},
        "rule_order": [],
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


def validate_signal_patch(state, seat, patch):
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
    live = {sid: {"id": sid, "name": sig["name"], "kind": sig["kind"]} for sid, sig in m["signals"].items()}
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
        sid = ref if ref in live else next((k for k, v in live.items() if v["name"] == ref), None)
        if sid is None:
            raise InvalidMachine(f"cannot remove unknown signal {ref!r}")
        del live[sid]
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
        kind = item.get("kind")
        if kind not in SIGNAL_KINDS:
            raise InvalidMachine(f"signal kind must be one of {SIGNAL_KINDS}, got {kind!r}")
        raw_id = item.get("id")
        raw_name = item.get("name")
        if raw_id is not None and (not isinstance(raw_id, str) or not SIG_ID_RE.fullmatch(raw_id)):
            raise InvalidMachine(f"invalid signal id {raw_id!r}")
        if raw_name is not None and (not isinstance(raw_name, str) or not SIG_NAME_RE.fullmatch(raw_name)):
            raise InvalidMachine(f"invalid signal name {raw_name!r}: use 1-120 ASCII letters, digits, '-' or '_'")
        # Find target existing signal by id, else by name
        target_sid = None
        if raw_id is not None:
            if raw_id not in live:
                raise InvalidMachine(f"unknown signal id {raw_id!r} (omit id to create a new signal)")
            target_sid = raw_id
        elif raw_name is not None:
            target_sid = next((k for k, v in live.items() if v["name"] == raw_name), None)
        if target_sid is None:
            target_sid = f"s{next_sig}"
            next_sig += 1
            is_new = True
        else:
            is_new = False
        name = raw_name if raw_name is not None else (live[target_sid]["name"] if not is_new else target_sid)
        # Check name uniqueness against other live signals (both names and IDs)
        for other_sid, other in live.items():
            if other_sid == target_sid:
                continue
            if other["name"] == name or other_sid == name:
                raise InvalidMachine(f"signal name {name!r} collides with existing signal {other_sid} ({other['name']})")
        norm = {"target": None if is_new else target_sid, "name": name, "kind": kind}
        if kind == "computed":
            if "expr" not in item:
                raise InvalidMachine(f"computed signal {name!r} needs an 'expr'")
            try:
                validate_expr(item["expr"], sw, max_nodes=seat_node_budget(state))
            except InvalidExpr as why:
                raise InvalidMachine(f"computed signal {name!r}: {why}") from None
            norm["expr"] = item["expr"]
            if "initial" in item:
                init = item["initial"]
                if not (isinstance(init, bool) or (_is_int(init) and -INT_BOUND <= init <= INT_BOUND)):
                    raise InvalidMachine(f"computed signal {name!r}: initial must be a boolean or integer")
                norm["initial"] = init
        elif kind == "latch":
            init = item.get("initial", False)
            if not isinstance(init, bool):
                raise InvalidMachine(f"latch signal {name!r}: initial must be a boolean")
            norm["initial"] = init
        elif kind == "pulse":
            norm["initial"] = False
        elif kind == "counter":
            init = item.get("initial", 0)
            if not _is_int(init) or not -INT_BOUND <= init <= INT_BOUND:
                raise InvalidMachine(f"counter signal {name!r}: initial must be an integer within +/-{INT_BOUND}")
            norm["initial"] = init
        live[target_sid] = {"id": target_sid, "name": name, "kind": kind}
        sets.append(norm)
    return {"remove": removes, "set": sets}


def apply_signal_patch(state, seat, patch):
    """Apply a validated signal patch to `seat`'s machine (at morning activation)."""
    m = state["seat"][seat]["auto"]["machine"]
    sigs = m["signals"]
    for sid in patch.get("remove", ()):
        sigs.pop(sid, None)
    for item in patch.get("set", ()):
        target = item["target"]
        kind = item["kind"]
        if target is not None and target in sigs:
            old = sigs[target]
            same_kind = old["kind"] == kind
            old["name"] = item["name"]
            old["version"] += 1
            if kind == "computed":
                old["kind"] = "computed"
                old["expr"] = item["expr"]
                if "initial" in item:
                    old["initial"] = item["initial"]
                else:
                    old.pop("initial", None)
                if not same_kind:
                    old.update(value=None, prev_value=None, live_value=None, next_value=None,
                               pulse_day=0, rose=False, fresh=True, cycle_fallback=False, broken=False, error="")
            elif same_kind:
                # Preserve runtime state of untouched/edited writable signals!
                old["initial"] = item["initial"]
            else:
                init = item["initial"]
                old.update(kind=kind, initial=init, value=init, prev_value=None, live_value=init,
                           next_value=init, pulse_day=0, rose=False, fresh=True, cycle_fallback=False,
                           broken=False, error="", last_write_day=0, last_write_eid="")
                old.pop("expr", None)
        else:
            sid = f"s{m['next_sig']}"
            m["next_sig"] += 1
            if kind == "computed":
                rec = {
                    "id": sid, "name": item["name"], "kind": "computed", "version": 1, "expr": item["expr"],
                    "value": None, "prev_value": None, "live_value": None, "next_value": None,
                    "pulse_day": 0, "rose": False, "fresh": True, "cycle_fallback": False,
                    "broken": False, "error": "", "last_write_day": 0, "last_write_eid": "",
                    "eval_eid": "", "prev_eid": "",
                }
                if "initial" in item:
                    rec["initial"] = item["initial"]
            else:
                init = item["initial"]
                rec = {
                    "id": sid, "name": item["name"], "kind": kind, "version": 1, "initial": init,
                    "value": init, "prev_value": None, "live_value": init, "next_value": init,
                    "pulse_day": 0, "rose": False, "fresh": True, "cycle_fallback": False,
                    "broken": False, "error": "", "last_write_day": 0, "last_write_eid": "",
                    "eval_eid": "", "prev_eid": "",
                }
            sigs[sid] = rec


def write_signal(d, writer_seat, owner, ref, op, value=None, writer_kind="manual", writer_ref="", cause_eid="",
                 phase="actions"):
    """Owner-only write to a latch, pulse, or counter. Visible immediately to owner's later rules; visible to other
    seats next morning. Emits `signal_written` with causal fields and returns its eid."""
    state = d.state
    if writer_seat != owner:
        raise InvalidWrite(f"{writer_seat} cannot write {owner}'s signal {ref!r} (writes are owner-only)")
    sid, sig = resolve_signal(state, owner, ref)
    if sig is None:
        raise InvalidWrite(f"unknown signal {ref!r}")
    kind = sig["kind"]
    if kind == "computed":
        raise InvalidWrite(f"signal {owner}/{sid} ({sig['name']}) is computed and cannot be written")
    old_val = sig["live_value"]
    if kind == "latch":
        if op == "set":
            if not isinstance(value, bool):
                raise InvalidWrite(f"latch {sig['name']}: set expects boolean")
            new_val = value
        elif op == "clear":
            new_val = False
        else:
            raise InvalidWrite(f"latch {sig['name']}: unsupported write op {op!r} (use set or clear)")
        sig["live_value"] = new_val
        sig["next_value"] = new_val
    elif kind == "pulse":
        if op == "pulse":
            new_val = True
            sig["pulse_day"] = d.day + 1
            sig["live_value"] = True
            sig["next_value"] = True
        elif op == "clear":
            new_val = False
            sig["pulse_day"] = 0
            sig["live_value"] = False
            sig["next_value"] = False
        else:
            raise InvalidWrite(f"pulse {sig['name']}: unsupported write op {op!r} (use pulse or clear)")
    elif kind == "counter":
        if op == "set":
            if not _is_int(value) or not -INT_BOUND <= value <= INT_BOUND:
                raise InvalidWrite(f"counter {sig['name']}: set expects integer within +/-{INT_BOUND}")
            new_val = value
        elif op == "add":
            if not _is_int(value):
                raise InvalidWrite(f"counter {sig['name']}: add expects integer")
            new_val = int(old_val) + value
            if not -INT_BOUND <= new_val <= INT_BOUND:
                raise InvalidWrite(f"counter {sig['name']}: result {new_val} exceeds +/-{INT_BOUND}")
        elif op == "clear":
            new_val = 0
        else:
            raise InvalidWrite(f"counter {sig['name']}: unsupported write op {op!r} (use set, add or clear)")
        sig["live_value"] = new_val
        sig["next_value"] = new_val
    else:
        raise InvalidWrite(f"unsupported signal kind {kind!r}")

    pub = public_signal_ref(owner, sid)
    eid = d.event(phase, "signal_written", owner, cause_eid=cause_eid or None,
                  signal=pub, name=sig["name"], kind=kind, op=op,
                  old_value=old_val, new_value=new_val,
                  writer_seat=writer_seat, writer_kind=writer_kind, writer_ref=writer_ref)
    sig["last_write_day"] = d.day
    sig["last_write_eid"] = eid or ""
    return eid


def _signal_schedule(state):
    """Iterative Tarjan SCC + deterministic Kahn topological sort over all computed signals across all seats.

    Returns (ordered_sccs, cyclic_sccs, node_to_scc, deps) where each node is `(seat, sid)` and `deps[u]` lists every
    computed node `u` may read today (static and dynamic candidates, see `signal_read_candidates`).
    Dependencies come BEFORE dependents. Every edge inside a cyclic SCC reads yesterday's value.
    """
    seat_idx = {s: i for i, s in enumerate(state["seats"])}
    nodes = []
    node_set = set()
    for seat in state["seats"]:
        m = state["seat"][seat]["auto"].get("machine")
        if not m:
            continue
        for sid in sorted(m["signals"], key=_sig_num):
            if m["signals"][sid]["kind"] == "computed":
                key = (seat, sid)
                nodes.append(key)
                node_set.add(key)

    def sort_key(n):
        return (seat_idx[n[0]], _sig_num(n[1]))

    nodes.sort(key=sort_key)
    # deps[u] = sorted list of computed nodes v that u directly reads (non-prev)
    deps = {u: [] for u in nodes}
    seat_map = {s.casefold(): s for s in state["seats"]}
    for seat, sid in nodes:
        expr = state["seat"][seat]["auto"]["machine"]["signals"][sid]["expr"]
        seen_v = set()
        for raw_owner, raw_name in signal_read_candidates(expr, seat, state["seats"]):
            owner = seat_map.get(raw_owner.strip().lstrip("@").casefold())
            if owner is None:
                continue
            tsid, _ = resolve_signal(state, owner, raw_name)
            if tsid is not None and (owner, tsid) in node_set and (owner, tsid) not in seen_v:
                seen_v.add((owner, tsid))
                deps[(seat, sid)].append((owner, tsid))
        deps[(seat, sid)].sort(key=sort_key)

    # Iterative Tarjan's SCC algorithm
    index_counter = 0
    indices = {}
    lowlink = {}
    on_stack = set()
    tarjan_stack = []
    sccs = []

    for start in nodes:
        if start in indices:
            continue
        call_stack = [(start, 0)]
        indices[start] = lowlink[start] = index_counter
        index_counter += 1
        tarjan_stack.append(start)
        on_stack.add(start)

        while call_stack:
            u, ni = call_stack[-1]
            nbrs = deps[u]
            if ni < len(nbrs):
                call_stack[-1] = (u, ni + 1)
                v = nbrs[ni]
                if v not in indices:
                    indices[v] = lowlink[v] = index_counter
                    index_counter += 1
                    tarjan_stack.append(v)
                    on_stack.add(v)
                    call_stack.append((v, 0))
                elif v in on_stack:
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
                        on_stack.remove(w)
                        comp.append(w)
                        if w == u:
                            break
                    comp.sort(key=sort_key)
                    sccs.append(comp)

    # Map nodes -> scc id, determine cyclic SCCs, and run deterministic Kahn topo sort (deps before dependents)
    node_to_scc = {}
    for ci, comp in enumerate(sccs):
        for n in comp:
            node_to_scc[n] = ci

    cyclic = set()
    for ci, comp in enumerate(sccs):
        if len(comp) >= 2:
            cyclic.add(ci)
        elif len(comp) == 1 and comp[0] in deps[comp[0]]:
            cyclic.add(ci)

    # Condensed DAG: edge dep_scc -> user_scc (so dep_scc must be evaluated BEFORE user_scc)
    out_edges = {ci: set() for ci in range(len(sccs))}
    indeg = {ci: 0 for ci in range(len(sccs))}
    for u, vs in deps.items():
        cu = node_to_scc[u]
        for v in vs:
            cv = node_to_scc[v]
            if cu != cv and cu not in out_edges[cv]:
                out_edges[cv].add(cu)
                indeg[cu] += 1

    scc_key = {ci: sort_key(sccs[ci][0]) for ci in range(len(sccs))}
    ready = sorted((ci for ci, deg in indeg.items() if deg == 0), key=lambda ci: scc_key[ci])
    ordered = []
    while ready:
        ci = ready.pop(0)
        ordered.append(ci)
        for nxt in sorted(out_edges[ci], key=lambda x: scc_key[x]):
            indeg[nxt] -= 1
            if indeg[nxt] == 0:
                ready.append(nxt)
                ready.sort(key=lambda x: scc_key[x])

    return [sccs[ci] for ci in ordered], {ci for ci in cyclic}, node_to_scc, deps


def _truthy(val):
    if isinstance(val, bool):
        return val
    if _is_int(val):
        return val > 0
    return False


def signal_pass(state, d):
    """Morning signal evaluation pass for E10 machines (phase 'signals').

    1. Advances all writable signals (latch, pulse, counter) to their morning committed values.
    2. Evaluates all computed signals across all seats in condensed SCC topological order:
       - Acyclic chains resolve same-day across agents.
       - Any edge inside a cyclic SCC reads yesterday's value (`cycle_fallback=True`).
       - Explicit `prev` reads always read yesterday's value.
       - Deleted/missing external signals return `MISSING` and mark the reader `broken=True`.
    """
    if not A.on(state, "machines"):
        return
    day = state["day"]
    for seat in state["seats"]:
        m = state["seat"][seat]["auto"].get("machine")
        if m:
            m["nodes_used_yesterday"] = m["nodes_used"]
            m["budget_hit_yesterday"] = m["budget_hit"]
            m["nodes_used"] = 0
            m["budget_hit"] = False
            m["paused"] = []

    evaluated_today = set()
    old_values = {}
    old_rose = {}
    old_eids = {}

    # Snapshot previous committed values before advancing anything
    for seat in state["seats"]:
        m = state["seat"][seat]["auto"].get("machine")
        if not m:
            continue
        for sid, sig in m["signals"].items():
            old_values[(seat, sid)] = sig["value"]
            old_rose[(seat, sid)] = sig["rose"]
            old_eids[(seat, sid)] = sig["eval_eid"]

    # Step A: Advance writable signals (latch, pulse, counter)
    for seat in state["seats"]:
        m = state["seat"][seat]["auto"].get("machine")
        if not m:
            continue
        for sid in sorted(m["signals"], key=_sig_num):
            sig = m["signals"][sid]
            kind = sig["kind"]
            if kind == "computed":
                continue
            prev_val = old_values[(seat, sid)]
            sig["prev_value"] = prev_val
            sig["prev_eid"] = old_eids[(seat, sid)]
            sig["cycle_fallback"] = False
            sig["broken"] = False
            sig["error"] = ""
            if kind == "pulse":
                fired = sig["pulse_day"] == day
                sig["value"] = fired
                sig["live_value"] = fired
                sig["next_value"] = False
                sig["rose"] = fired                           # a pulse rises every day it fires
                sig["fresh"] = False
                bval, num = fired, None
            elif kind == "latch":
                val = bool(sig["next_value"])
                sig["value"] = val
                sig["live_value"] = val
                sig["rose"] = False if sig["fresh"] else (val and not bool(prev_val))
                sig["fresh"] = False
                bval, num = val, None
            else:                                             # counter
                val = int(sig["next_value"])
                sig["value"] = val
                sig["live_value"] = val
                sig["rose"] = False if sig["fresh"] else (_truthy(val) and not _truthy(prev_val))
                sig["fresh"] = False
                bval, num = val > 0, val
            pub = public_signal_ref(seat, sid)
            cause = sig["last_write_eid"] if sig["last_write_day"] == day - 1 else None
            eid = d.event("signals", "signal_evaluated", seat, cause_eid=cause,
                          signal=pub, name=sig["name"], kind=kind, version=sig["version"],
                          value=bval, number=num, rose=sig["rose"], prev_value=prev_val,
                          cycle_fallback=False, broken=False, error="", eval_nodes=0, reads=[])
            sig["eval_eid"] = eid or ""
            evaluated_today.add((seat, sid))

    # Step B & C: Evaluate computed signals in SCC topological order. Dynamic references are already edges of the
    # graph, so no signal is ever evaluated on demand inside another one (one budget meter per seat).
    ordered_sccs, cyclic_sccs, node_to_scc, deps = _signal_schedule(state)
    # Persist the morning graph on `today` so live policy reads apply the exact same read rule (#4)
    if "today" in state:
        state["today"]["signal_graph"] = {
            "node_to_scc": {f"{s}/{sid}": ci for (s, sid), ci in node_to_scc.items()},
            "cyclic_sccs": sorted(cyclic_sccs),
            "deps": {f"{s}/{sid}": [f"{o}/{t}" for o, t in vs] for (s, sid), vs in deps.items()},
            "old_values": {f"{s}/{sid}": v for (s, sid), v in old_values.items()},
            "old_rose": {f"{s}/{sid}": v for (s, sid), v in old_rose.items()},
            "old_eids": {f"{s}/{sid}": v for (s, sid), v in old_eids.items()},
        }
    morning_env = {
        "mode": "morning", "state": state, "d": d,
        "node_to_scc": node_to_scc, "cyclic_sccs": cyclic_sccs, "deps": deps,
        "old_values": old_values, "old_rose": old_rose, "old_eids": old_eids,
        "evaluated_today": evaluated_today, "root_sig": None, "root_cycle_used": False,
    }
    for comp in ordered_sccs:
        for seat, sid in comp:
            tkey = (seat, sid)
            m = state["seat"][seat]["auto"]["machine"]
            sig = m["signals"][sid]
            morning_env["root_sig"] = tkey
            morning_env["root_cycle_used"] = False
            remaining = max(0, seat_node_budget(state) - m["nodes_used"])
            ctx = EvalContext(state, seat, budget=remaining, reserves=m["reserves"],
                              signal_env=morning_env, trace_reads=True)
            val, err, bhit = None, None, False
            try:
                val = evaluate(sig["expr"], ctx)
            except BudgetExceeded as why:
                err, bhit = str(why), True
            except EvalError as why:
                err = str(why)
            _finalize_morning_signal(morning_env, tkey, val, err, bhit, ctx.reads,
                                     ctx.nodes_used, morning_env["root_cycle_used"])


def make_live_signal_env(state, reader_seat, seat_actions=None):
    """Build the iterative live signal environment for `policies` phase, reusing the morning graph.

    `seat_actions` maps each seat to `(actions_left, hall_actions)` so a signal read live is evaluated with its
    owner's remaining actions, never the reader's."""
    sg = (state.get("today") or {}).get("signal_graph")
    if sg is not None:
        node_to_scc = {tuple(k.split("/", 1)): ci for k, ci in sg["node_to_scc"].items()}
        cyclic_sccs = set(sg["cyclic_sccs"])
        deps = {tuple(k.split("/", 1)): {tuple(v.split("/", 1)) for v in vs} for k, vs in sg["deps"].items()}
        old_values = {tuple(k.split("/", 1)): v for k, v in sg["old_values"].items()}
        old_rose = {tuple(k.split("/", 1)): v for k, v in sg["old_rose"].items()}
        old_eids = {tuple(k.split("/", 1)): v for k, v in sg["old_eids"].items()}
    else:
        _, cyclic_sccs, node_to_scc, dep_lists = _signal_schedule(state)
        deps = {k: set(vs) for k, vs in dep_lists.items()}
        old_values, old_rose, old_eids = {}, {}, {}
        for s in state["seats"]:
            m = state["seat"][s]["auto"].get("machine")
            if not m:
                continue
            for sid, sig in m["signals"].items():
                old_values[(s, sid)] = sig["prev_value"]
                old_rose[(s, sid)] = sig.get("prev_rose", False)
                old_eids[(s, sid)] = sig["prev_eid"]
    return {
        "mode": "live", "state": state, "reader_seat": reader_seat,
        "node_to_scc": node_to_scc, "cyclic_sccs": cyclic_sccs, "deps": deps,
        "old_values": old_values, "old_rose": old_rose, "old_eids": old_eids,
        "evaluated_today": set(), "root_sig": None, "seat_actions": seat_actions,
    }


def make_live_signal_reader(state, reader_seat):
    """Backward-compatible wrapper returning a live signal reader helper (iterative under the hood)."""
    env = make_live_signal_env(state, reader_seat)

    def read_sig(owner, name, mode, ctx):
        sub = EvalContext(state, reader_seat, budget=max(0, ctx.budget - ctx.nodes_used),
                          reserves=ctx.reserves, signal_env=env, trace_reads=ctx.trace_reads)
        val = evaluate([mode, owner, name], sub)
        ctx.nodes_used += sub.nodes_used
        if ctx.trace_reads:
            ctx.reads.extend(sub.reads)
        return val

    return read_sig


def activate(state, d):
    """Morning activation of pending machine patches (signals, rules, reserves) for every seat in fixed seat order."""
    if not A.on(state, "machines"):
        return
    for seat in state["seats"]:
        m = state["seat"][seat]["auto"].get("machine")
        if not m or not m["pending_patch"]:
            continue
        patch = m["pending_patch"]
        m["pending_patch"] = None
        if "signals" in patch:
            apply_signal_patch(state, seat, patch["signals"])
            d.event("open", "settings_changed", seat, which="machine_signals",
                    version=m["next_sig"] - 1, accepted=True, reason="")
        if "rules" in patch:
            apply_rules_patch(state, seat, patch["rules"])
            d.event("open", "settings_changed", seat, which="machine_rules",
                    version=m["next_rule"] - 1, accepted=True, reason="")
        if "reserves" in patch:
            for g, q in patch["reserves"].items():
                if q == 0:
                    m["reserves"].pop(g, None)
                else:
                    m["reserves"][g] = q
            d.event("open", "settings_changed", seat, which="machine_reserves",
                    version=d.day, accepted=True, reason="")


# ---------------------------------------------------------------- M4: machine policies

def public_rule_ref(owner, rid):
    return f"{owner}/{rid}"


def resolve_rule(state, owner, ref):
    if not isinstance(ref, str) or owner not in state["seat"]:
        return None, None
    m = state["seat"][owner]["auto"].get("machine")
    if not m:
        return None, None
    rules = m["rules"]
    if ref in rules:
        return ref, rules[ref]
    for rid, rule in rules.items():
        if rule["name"] == ref:
            return rid, rule
    return None, None


def validate_action_list(steps, switches=None, allow_empty=False, max_nodes=None):
    """Validate a `do` or `else` list of policy actions."""
    limit = MAX_EXPR_NODES if max_nodes is None else max_nodes
    if not isinstance(steps, list):
        raise InvalidMachine("action list must be a list")
    if not allow_empty and not steps:
        raise InvalidMachine("rule 'do' must contain at least one action")
    if len(steps) > limit:
        raise InvalidMachine(f"action list exceeds {limit} steps")
    btypes = _building_types(switches)
    for i, step in enumerate(steps):
        if not isinstance(step, list) or not step or not isinstance(step[0], str):
            raise InvalidMachine(f"step {i}: action must be a non-empty list starting with a verb")
        verb = step[0].strip().lower()
        arity = POLICY_ACTION_ARITY.get(verb)
        if arity is None:
            raise InvalidMachine(f"step {i}: unknown policy action {verb!r}")
        args = step[1:]
        lo, hi = arity
        if not lo <= len(args) <= hi:
            raise InvalidMachine(f"step {i}: {verb} takes {lo}..{hi} argument(s), got {len(args)}")
        if verb == "priority":
            items = args[0]
            if not isinstance(items, list) or not all(isinstance(x, str) and x.strip() for x in items):
                raise InvalidMachine(f"step {i}: priority takes a list of building IDs or building types")
            continue
        if verb == "group_message":
            if not isinstance(args[0], list) or not args[0]:
                raise InvalidMachine(f"step {i}: group_message takes a non-empty list of seat expressions and text")
            for j, rec_expr in enumerate(args[0]):
                try:
                    validate_expr(rec_expr, switches, max_nodes=limit)
                except InvalidExpr as why:
                    raise InvalidMachine(f"step {i} recipient {j}: {why}") from None
            try:
                validate_expr(args[1], switches, max_nodes=limit)
            except InvalidExpr as why:
                raise InvalidMachine(f"step {i} text: {why}") from None
            continue
        if verb in ("flag", "raise_flag", "clear_flag"):
            if not isinstance(args[0], str) or args[0] not in _VALID_FLAGS:
                raise InvalidMachine(f"step {i}: unknown flag {args[0]!r}")
            if verb == "flag":
                try:
                    validate_expr(args[1], switches, max_nodes=limit)
                except InvalidExpr as why:
                    raise InvalidMachine(f"step {i}: {why}") from None
            continue
        for j, arg in enumerate(args):
            try:
                validate_expr(arg, switches, max_nodes=limit)
            except InvalidExpr as why:
                raise InvalidMachine(f"step {i} arg {j}: {why}") from None
        # Fast-fail literal checks
        if verb == "build" and isinstance(args[0], str) and args[0].strip().lower() not in btypes:
            raise InvalidMachine(f"step {i}: unknown building type {args[0]!r}")
        if verb == "send" and isinstance(args[1], str) and args[1] not in _VALID_TAGS:
            raise InvalidMachine(f"step {i}: unknown tag {args[1]!r}")


def validate_rules_patch(state, seat, patch):
    """Validate `settings.machine.rules`: `{"set": [...], "remove": [...], "order": [...]}`."""
    if not isinstance(patch, dict):
        raise InvalidMachine('rules patch must be an object {"set": [...], "remove": [...], "order": [...]}')
    extra = set(patch) - {"set", "remove", "order"}
    if extra:
        raise InvalidMachine(f"unknown keys in rules patch: {sorted(extra)}")
    m = state["seat"][seat]["auto"].get("machine")
    if not m:
        raise InvalidMachine("machines are switched off")
    sw = state.get("switches") or {}
    live = {rid: {"id": rid, "name": r["name"]} for rid, r in m["rules"].items()}
    order = list(m["rule_order"])
    next_rule = m["next_rule"]

    raw_remove = patch.get("remove", []) or []
    if not isinstance(raw_remove, list):
        raise InvalidMachine("rules.remove must be a list of rule ids or names")
    removes = []
    for ref in raw_remove:
        if not isinstance(ref, str) or not ref:
            raise InvalidMachine("rules.remove entries must be non-empty strings")
        rid = ref if ref in live else next((k for k, v in live.items() if v["name"] == ref), None)
        if rid is None:
            raise InvalidMachine(f"cannot remove unknown rule {ref!r}")
        del live[rid]
        if rid in order:
            order.remove(rid)
        removes.append(rid)

    raw_set = patch.get("set", []) or []
    if not isinstance(raw_set, list):
        raise InvalidMachine("rules.set must be a list of rule definitions")
    sets = []
    for item in raw_set:
        if not isinstance(item, dict):
            raise InvalidMachine("each entry in rules.set must be an object")
        raw_id = item.get("id")
        raw_name = item.get("name")
        if raw_id is not None and (not isinstance(raw_id, str) or not RULE_ID_RE.fullmatch(raw_id)):
            raise InvalidMachine(f"invalid rule id {raw_id!r}")
        if raw_name is not None and (not isinstance(raw_name, str) or not SIG_NAME_RE.fullmatch(raw_name)):
            raise InvalidMachine(f"invalid rule name {raw_name!r}")
        target_rid = None
        if raw_id is not None:
            if raw_id not in live:
                raise InvalidMachine(f"unknown rule id {raw_id!r} (omit id to create a new rule)")
            target_rid = raw_id
        elif raw_name is not None:
            target_rid = next((k for k, v in live.items() if v["name"] == raw_name), None)
        if target_rid is None:
            target_rid = f"r{next_rule}"
            next_rule += 1
            is_new = True
        else:
            is_new = False
        name = raw_name if raw_name is not None else (live[target_rid]["name"] if not is_new else target_rid)
        for other_rid, other in live.items():
            if other_rid == target_rid:
                continue
            if other["name"] == name or other_rid == name:
                raise InvalidMachine(f"rule name {name!r} collides with existing rule {other_rid} ({other['name']})")
        when = item.get("when", True)
        seat_limit = seat_node_budget(state)
        try:
            validate_expr(when, sw, max_nodes=seat_limit)
        except InvalidExpr as why:
            raise InvalidMachine(f"rule {name!r} when: {why}") from None
        do = item.get("do")
        validate_action_list(do, sw, allow_empty=False, max_nodes=seat_limit)
        els = item.get("else", [])
        if els is None:
            els = []
        validate_action_list(els, sw, allow_empty=True, max_nodes=seat_limit)
        live[target_rid] = {"id": target_rid, "name": name}
        if target_rid not in order:
            order.append(target_rid)
        sets.append({"target": None if is_new else target_rid, "name": name, "when": when, "do": do, "else": els})

    raw_order = patch.get("order")
    norm_order = None
    if raw_order is not None:
        if not isinstance(raw_order, list) or not all(isinstance(x, str) for x in raw_order):
            raise InvalidMachine("rules.order must be a list of rule ids or names")
        norm_order = []
        for ref in raw_order:
            rid = ref if ref in live else next((k for k, v in live.items() if v["name"] == ref), None)
            if rid is None:
                raise InvalidMachine(f"rules.order names unknown rule {ref!r}")
            if rid not in norm_order:
                norm_order.append(rid)
    return {"remove": removes, "set": sets, "order": norm_order}


def apply_rules_patch(state, seat, patch):
    m = state["seat"][seat]["auto"]["machine"]
    rules, order = m["rules"], m["rule_order"]
    for rid in patch.get("remove", ()):
        rules.pop(rid, None)
        if rid in order:
            order.remove(rid)
    for item in patch.get("set", ()):
        target = item["target"]
        if target is not None and target in rules:
            r = rules[target]
            r["name"] = item["name"]
            r["version"] += 1
            r["when"] = item["when"]
            r["do"] = item["do"]
            r["else"] = item["else"]
        else:
            rid = f"r{m['next_rule']}"
            m["next_rule"] += 1
            rules[rid] = {"id": rid, "name": item["name"], "version": 1,
                          "when": item["when"], "do": item["do"], "else": item["else"]}
            order.append(rid)
    if patch.get("order") is not None:
        listed = [rid for rid in patch["order"] if rid in rules]
        m["rule_order"] = listed + [rid for rid in order if rid not in listed]


def validate_reserves(raw):
    if not isinstance(raw, dict):
        raise InvalidMachine("reserves must be an object {good: quantity}")
    out = {}
    for g, q in raw.items():
        if not isinstance(g, str) or g not in _VALID_GOODS:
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
        raise InvalidMachine("pause must be a list of rule ids or names")
    paused = list(m["paused"])
    for ref in raw:
        rid, _ = resolve_rule(state, seat, ref)
        if rid is None:
            raise InvalidMachine(f"pause names unknown rule {ref!r}")
        if rid not in paused:
            paused.append(rid)
    m["paused"] = paused
    d.event("actions", "settings_changed", seat, which="machine_pause", version=d.day, accepted=True,
            reason=",".join(paused)[:200])


def hall_actions_of(state, seat):
    """Policy-only extra actions for `seat` today from yesterday's guild hall staffing (0 when guild_halls is off)."""
    if not A.on(state, "guild_halls"):
        return 0
    return int(state.get("today", {}).get("hall_actions", {}).get(seat, 0))


def _record_rule_history(m, rid, day, entry):
    hist = m["history"].setdefault(rid, [])
    hist.append({"day": day, **entry})
    m["history"][rid] = [h for h in hist if h["day"] > day - 3][-6:]


def run_policies(d, used, exec_action, exec_list, exec_priority, exec_flag, exec_send, exec_message, exec_post,
                 resolve_seat_fn):
    """Execute E10 machine policies in seeded seat order (`state['today']['order']`) with live state reads.

    Each rule evaluates `when` live; if True runs `do`, if False runs `else` (if non-empty).
    Stops a rule at its first refusal (leaving the successful prefix intact).
    """
    state = d.state
    if not A.on(state, "machines"):
        return
    day = state["day"]
    # Every seat's (actions_left, hall_actions), kept current as rules run: a signal evaluated live for a reader
    # sees its OWNER's remaining actions.
    seat_actions = {}
    for s in state["seats"]:
        h = hall_actions_of(state, s)
        seat_actions[s] = (max(0, R.ACTIONS_PER_DAY - used.get(s, 0)) + h, h)
    for turn, seat in enumerate(state["today"]["order"]):
        a = state["seat"][seat]["auto"]
        m = a.get("machine")
        if not m or not m["rule_order"]:
            continue
        hall_extra = hall_actions_of(state, seat)
        actions_left = max(0, R.ACTIONS_PER_DAY - used.get(seat, 0)) + hall_extra
        reserves = m["reserves"]
        live_env = make_live_signal_env(state, seat, seat_actions)

        for rid in list(m["rule_order"]):
            rule = m["rules"].get(rid)
            if rule is None:
                continue
            pub_rule = public_rule_ref(seat, rid)
            if rid in m["paused"]:
                _record_rule_history(m, rid, day, {"outcome": "paused", "reason": "paused today"})
                continue
            if m["budget_hit"]:
                _record_rule_history(m, rid, day, {"outcome": "skipped", "reason": "evaluation budget exceeded"})
                continue

            remaining = max(0, seat_node_budget(state) - m["nodes_used"])
            ctx = EvalContext(state, seat, budget=remaining, actions_left=actions_left, hall_actions=hall_extra,
                              reserves=reserves, signal_env=live_env, trace_reads=True)
            try:
                cond = evaluate(rule["when"], ctx)
                if cond is MISSING:
                    raise EvalError("condition depends on a missing or broken signal")
                if not isinstance(cond, bool):
                    raise EvalError(f"when must evaluate to boolean, got {type(cond).__name__}")
            except BudgetExceeded as why:
                m["nodes_used"] += ctx.nodes_used
                m["budget_hit"] = True
                d.event("policies", "policy_fired", seat,
                        policy=pub_rule, name=rule["name"], version=rule["version"], trigger="expr",
                        do="none", branch="do", outcome="refused", failed_step=None, reason=str(why)[:200],
                        allowance_left=actions_left, outflow_value=0, steps_ok=0, steps_total=len(rule["do"]),
                        eval_nodes=ctx.nodes_used, reads=ctx.reads)
                _record_rule_history(m, rid, day, {"outcome": "refused", "reason": str(why)[:200]})
                continue
            except EvalError as why:
                m["nodes_used"] += ctx.nodes_used
                d.event("policies", "policy_fired", seat,
                        policy=pub_rule, name=rule["name"], version=rule["version"], trigger="expr",
                        do="none", branch="do", outcome="refused", failed_step=None, reason=str(why)[:200],
                        allowance_left=actions_left, outflow_value=0, steps_ok=0, steps_total=len(rule["do"]),
                        eval_nodes=ctx.nodes_used, reads=ctx.reads)
                _record_rule_history(m, rid, day, {"outcome": "refused", "reason": str(why)[:200]})
                continue

            branch = "do" if cond else "else"
            steps = rule[branch]
            if not steps:
                m["nodes_used"] += ctx.nodes_used
                if ctx.reads:
                    d.event("policies", "policy_evaluated", seat,
                            policy=pub_rule, name=rule["name"], version=rule["version"],
                            matched=False, eval_nodes=ctx.nodes_used, reads=ctx.reads)
                continue

            # Emit parent `policy_fired` event before child events so chronological ordering has parent -> children,
            # then finalize outcome/stats on that same event dict once all steps finish.
            first_verb = steps[0][0].strip().lower()
            rule_eid = d.event("policies", "policy_fired", seat,
                               policy=pub_rule, name=rule["name"], version=rule["version"], trigger="expr",
                               do=first_verb, branch=branch, outcome="applied", failed_step=None, reason="",
                               allowance_left=actions_left, outflow_value=0, steps_ok=0, steps_total=len(steps),
                               eval_nodes=0, reads=[])
            parent_ev = d.events[-1]

            steps_ok = 0
            failed_step = None
            reason = ""
            outflow_val = 0

            for idx, step in enumerate(steps):
                verb = step[0].strip().lower()
                is_econ = verb in ECON_VERBS
                if is_econ and actions_left <= 0:
                    failed_step, reason = idx, "no actions left"
                    break
                ctx.actions_left = actions_left
                try:
                    # Meter every action step dispatch, charged before it runs (prevents unmetered 0-arg step loops)
                    if ctx.nodes_used >= ctx.budget:
                        raise BudgetExceeded(f"exceeded evaluation budget of {ctx.budget} nodes")
                    ctx.nodes_used += 1
                    if is_econ:
                        # Charge economic action slot as soon as the step is attempted (even if args fail on MISSING)
                        actions_left -= 1
                        seat_actions[seat] = (actions_left, hall_extra)
                    # Evaluate arguments (except priority list and flag name literal)
                    if verb == "priority":
                        eval_args = [step[1]]
                    elif verb == "group_message":
                        recs = [evaluate(r, ctx) for r in step[1]]
                        txt = evaluate(step[2], ctx)
                        if any(v is MISSING for v in recs) or txt is MISSING:
                            raise EvalError("action argument depends on a missing or broken signal")
                        eval_args = [recs, txt]
                    elif verb in ("raise_flag", "clear_flag"):
                        eval_args = [step[1]]
                    elif verb == "flag":
                        eval_args = [step[1], evaluate(step[2], ctx)]
                    else:
                        eval_args = [evaluate(arg, ctx) for arg in step[1:]]
                    if any(v is MISSING for v in eval_args):
                        raise EvalError("action argument depends on a missing or broken signal")

                    if is_econ:
                        if verb == "fill":
                            good = _check_str(eval_args[0], "fill")
                            max_q = _check_int(eval_args[1], "fill")
                            if good not in _VALID_GOODS or max_q < 1:
                                raise EvalError("fill expects a good and positive max quantity")
                            reqs = _arrived_messages(state, seat, tag="request", good=good, sender="any",
                                                     unfilled_only=True)
                            eligible = [req for req in reqs if 0 < req["tag"]["number"] <= max_q]
                            if not eligible:
                                raise EvalError(f"no eligible request for {good} up to {max_q}")
                            req = eligible[0]
                            qty = req["tag"]["number"]
                            exec_action(d, seat, ["give", req["from"], good, qty], turn,
                                        phase="policies", cause_eid=rule_eid, reserves=reserves,
                                        fill_msg_id=req["id"])
                            outflow_val += qty * R.PRICE[good]
                        else:
                            if any(v is None for v in eval_args):
                                raise EvalError(f"{verb}: target or argument evaluated to null")
                            exec_action(d, seat, [verb, *eval_args], turn,
                                        phase="policies", cause_eid=rule_eid, reserves=reserves)
                            if verb == "give" and isinstance(eval_args[1], str) and _is_int(eval_args[2]):
                                outflow_val += eval_args[2] * R.PRICE.get(eval_args[1], 0)
                    else:
                        # Free / coordination / signal / wake-sleep actions
                        if verb == "list":
                            good = _check_str(eval_args[0], "list")
                            qty = _check_int(eval_args[1], "list")
                            keep = _check_int(eval_args[2], "list") if len(eval_args) == 3 else 0
                            exec_list(d, seat, good, qty, keep, phase="policies", cause_eid=rule_eid)
                        elif verb == "priority":
                            exec_priority(d, seat, eval_args[0], phase="policies", cause_eid=rule_eid)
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
                            if good not in _VALID_GOODS:
                                raise EvalError(f"unknown good {good!r}")
                            if num < 0 or num > R.MAX_QTY:
                                raise EvalError(f"send number must be 0..{R.MAX_QTY}")
                            exec_send(d, seat, to, tag, good, num, pub_rule, cause_eid=rule_eid)
                        elif verb == "tell":
                            if eval_args[0] is None or eval_args[1] is None:
                                raise EvalError("tell: recipient and text must be strings")
                            exec_message(d, seat, _check_str(eval_args[0], "tell"), _check_str(eval_args[1], "tell"),
                                         pub_rule, phase="policies", cause_eid=rule_eid)
                        elif verb == "broadcast":
                            if eval_args[0] is None:
                                raise EvalError("broadcast: text must be a string")
                            exec_message(d, seat, "all", _check_str(eval_args[0], "broadcast"),
                                         pub_rule, phase="policies", cause_eid=rule_eid)
                        elif verb == "group_message":
                            recs, txt = eval_args
                            if any(not isinstance(r, str) for r in recs) or not isinstance(txt, str):
                                raise EvalError("group_message: recipients and text must be strings")
                            exec_message(d, seat, recs, txt, pub_rule, phase="policies", cause_eid=rule_eid)
                        elif verb == "post":
                            if eval_args[0] is None:
                                raise EvalError("post: text must be a string")
                            exec_post(d, seat, _check_str(eval_args[0], "post"), phase="policies", cause_eid=rule_eid)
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
                        elif verb in ("set_signal", "add_signal", "pulse", "clear_signal"):
                            ref = _check_str(eval_args[0], verb)
                            owner, name = (ref.split("/", 1) if "/" in ref else (seat, ref))
                            owner = resolve_seat_fn(state, owner) if owner != seat else seat
                            op_name = {"set_signal": "set", "add_signal": "add", "pulse": "pulse",
                                       "clear_signal": "clear"}[verb]
                            val = eval_args[1] if len(eval_args) == 2 else None
                            write_signal(d, seat, owner, name, op_name, val,
                                         writer_kind="policy", writer_ref=pub_rule, cause_eid=rule_eid,
                                         phase="policies")
                        elif verb == "wake":
                            effort = None
                            if eval_args:
                                effort = _check_str(eval_args[0], "wake")
                                if effort not in A.EFFORT_PRICE:
                                    raise EvalError(f"wake effort must be one of {list(A.EFFORT_PRICE)}")
                            a["sleep_pending"] = None
                            m["wake_pending"] = {"effort": effort, "cause_eid": rule_eid, "rule": pub_rule}
                            d.event("policies", "wake_scheduled", seat, cause_eid=rule_eid,
                                    rule=pub_rule, effort=effort or "")
                        elif verb == "sleep":
                            until = eval_args[0] if eval_args else "rule"
                            if until == "rule":
                                pass
                            elif _is_int(until) and day + 1 < until <= state["days"]:
                                pass
                            else:
                                raise EvalError('sleep expects "rule" or a day from day+2 to days')
                            m["wake_pending"] = None
                            a["sleep_pending"] = {"until": until}
                    steps_ok += 1
                except BudgetExceeded as why:
                    m["budget_hit"] = True
                    failed_step, reason = idx, str(why)[:200]
                    break
                except Exception as why:
                    # Catch Refused, EvalError, InvalidWrite, A.Invalid cleanly and stop rule at first refusal
                    failed_step, reason = idx, str(why)[:200]
                    break

            m["nodes_used"] += ctx.nodes_used
            outcome = "applied" if failed_step is None else ("partial" if steps_ok > 0 else "refused")
            parent_ev["data"].update(
                outcome=outcome, failed_step=failed_step, reason=reason,
                allowance_left=actions_left, outflow_value=outflow_val,
                steps_ok=steps_ok, eval_nodes=ctx.nodes_used, reads=ctx.reads,
            )
            _record_rule_history(m, rid, day, {"branch": branch, "outcome": outcome, "reason": reason,
                                               "steps_ok": steps_ok, "steps_total": len(steps)})


# ---------------------------------------------------------------- M5: introspection helpers for wake & observer

def _rule_signal_refs(rule, seat):
    """Extract all static signal references from a rule's when, do, and else expressions."""
    refs = list(static_signal_refs(rule["when"], seat))
    for branch in ("do", "else"):
        for step in rule.get(branch, ()):
            verb = step[0].strip().lower()
            if verb == "priority":
                continue
            if verb == "group_message":
                for rec_expr in step[1]:
                    refs.extend(static_signal_refs(rec_expr, seat))
                refs.extend(static_signal_refs(step[2], seat))
                continue
            start = 2 if verb == "flag" else (len(step) if verb in ("raise_flag", "clear_flag") else 1)
            for arg in step[start:]:
                refs.extend(static_signal_refs(arg, seat))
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
        if sig["kind"] == "computed":
            all_refs.extend(static_signal_refs(sig["expr"], seat))
    for rid in m["rule_order"]:
        rule = m["rules"].get(rid)
        if rule:
            all_refs.extend(_rule_signal_refs(rule, seat))
    for ref, _ in all_refs:
        raw_owner, raw_name = ref.split("/", 1)
        owner = seat_map.get(raw_owner.strip().lstrip("@").casefold())
        if owner is None or owner == seat:
            continue
        tsid, _ = resolve_signal(state, owner, raw_name)
        key = (owner, tsid if tsid is not None else raw_name)
        if key not in seen:
            seen.add(key)
            out.append((owner, raw_name, tsid))
    out.sort(key=lambda x: (state["seats"].index(x[0]), _sig_num(x[2]) if x[2] else 999999, x[1]))
    return out


def reader_index(state):
    """{(owner, sid): [public refs of every computed signal and rule that statically reads it]}, built in one pass.

    A wake shows "read by" for each of the seat's signals; building this once per wake keeps rendering linear in the
    settlement's machine size instead of quadratic."""
    seat_map = {s.casefold(): s for s in state["seats"]}
    idx = {}

    def add(refs, pub):
        for ref, _ in refs:
            ro, rn = ref.split("/", 1)
            owner = seat_map.get(ro.strip().lstrip("@").casefold())
            if owner is None:
                continue
            tsid, _ = resolve_signal(state, owner, rn)
            if tsid is None:
                continue
            readers = idx.setdefault((owner, tsid), [])
            if pub not in readers:
                readers.append(pub)

    for s in state["seats"]:
        m = state["seat"][s]["auto"].get("machine")
        if not m:
            continue
        for other_sid in sorted(m["signals"], key=_sig_num):
            sig = m["signals"][other_sid]
            if sig["kind"] == "computed":
                add(static_signal_refs(sig["expr"], s), f"{s}/{other_sid}")
        for rid in m["rule_order"]:
            rule = m["rules"].get(rid)
            if rule:
                add(_rule_signal_refs(rule, s), f"{s}/{rid}")
    return idx


def downstream_readers(state, owner, sid, index=None):
    """Return the public refs (`Seat/sK` or `Seat/rK`) across all seats that statically read `owner/sid`."""
    m_own = state["seat"][owner]["auto"].get("machine")
    if not m_own or sid not in m_own["signals"]:
        return []
    return list((index if index is not None else reader_index(state)).get((owner, sid), []))
