"""Accelerated, bit-exact E-10 economic machine evaluator and policy runner.

Preserves 100% deterministic semantics of `eridu.machine`:
- Exact pre-order `nodes_used` metering and `BudgetExceeded` stops
- Exact 3-valued `MISSING` logic (`and`, `or`, `if`, `default`, `exists`, `rose`, `first_seat`, `count_seats`)
- Exact `INT_BOUND` checks, `EvalError` behavior, read tracing (when enabled), and `_got_there_first`
- O(1) indexed building queries (`count`, `count_ge`, `pending`, `house_need`, `building_slots`, `free_workers`, `shortage`, `wealth`, `score`)
- Zero-deepcopy policy snapshots using `IndexSnapshot` + minimal mutable copies
"""

from __future__ import annotations

from bisect import bisect_left
from collections import deque

from eridu import automation as A
from eridu import machine as M
from eridu import rules as R
from eridu import traders as T

from .compiler import compile_expr
from .index import BuildingIndex, IndexSnapshot

MISSING = M.MISSING
EvalError = M.EvalError
BudgetExceeded = M.BudgetExceeded
InvalidWrite = M.InvalidWrite
ECON_VERBS = M.ECON_VERBS
MARKET_FREE_VERBS = M.MARKET_FREE_VERBS
WRITE_OPS = M.WRITE_OPS
WRITE_CONFLICT = M.WRITE_CONFLICT
INT_BOUND = M.INT_BOUND
REFUSAL_REASONS = M.REFUSAL_REASONS
_VALID_TAGS = M._VALID_TAGS
_MONUMENT_OPS = M._MONUMENT_OPS
_SEAT_LOOPS = M._SEAT_LOOPS

_PRICE = R.PRICE
_HOUSE_NEEDS_MAX = R.HOUSE_NEEDS[R.HOUSE_MAX_LEVEL]
_GREAT_HOUSE_EQ = R.GREAT_HOUSE_EQUIVALENT

# Pre-computed immutable cost tables: {(building_type, level): ((good, qty), ...)}
_COST_ITEMS: dict[tuple[str, int], tuple[tuple[str, int], ...]] = {}
for _bt in R.ALL_TYPES:
    _top = R.HOUSE_MAX_LEVEL if _bt == "house" else R.MAX_LEVEL
    for _lvl in range(1, _top + 1):
        _COST_ITEMS[(_bt, _lvl)] = tuple(R.cost(_bt, _lvl).items())

_NO_SNAPSHOT_VERBS = frozenset({"priority", "raise_flag", "clear_flag"}) | frozenset(WRITE_OPS)


def _bound(v: int, op: str) -> int:
    if v < -INT_BOUND or v > INT_BOUND:
        raise EvalError(f"{op}: integer overflow ({v})")
    return v


def _check_int(v, op: str) -> int:
    if type(v) is not int:
        raise EvalError(f"{op}: expected integer, got {type(v).__name__}")
    return v


def _check_bool(v, op: str) -> bool:
    if type(v) is not bool:
        raise EvalError(f"{op}: expected boolean, got {type(v).__name__}")
    return v


def _check_str(v, op: str) -> str:
    if type(v) is not str:
        raise EvalError(f"{op}: expected string, got {type(v).__name__}")
    return v


class FastEvalContext:
    """Drop-in fast replacement for `eridu.machine.EvalContext` with O(1) indexed queries."""

    __slots__ = (
        "state",
        "seat",
        "budget",
        "nodes_used",
        "actions_left",
        "hall_actions",
        "reserves",
        "read_signal",
        "reads",
        "trace_reads",
        "vars",
        "signal_owner",
        "_seat_map",
        "index",
        "vgoods",
        "btypes",
        "switches",
        "castle_on",
        "flag_vocab",
        "seat_state",
        "seats",
        "day",
        "days",
        "trader_cache",
    )

    def __init__(
        self,
        state: dict,
        seat: str,
        index: BuildingIndex | IndexSnapshot,
        budget: int,
        actions_left: int = 0,
        hall_actions: int = 0,
        reserves: dict | None = None,
        read_signal=None,
        trace_reads: bool = False,
        vars_dict: dict | None = None,
        signal_owner: str | None = None,
        shared_meta: tuple | None = None,
        trader_cache: dict | None = None,
    ):
        self.state = state
        self.seat = seat
        self.index = index
        self.budget = budget
        self.nodes_used = 0
        self.actions_left = actions_left
        self.hall_actions = hall_actions
        self.reserves = reserves if reserves is not None else {}
        self.read_signal = read_signal
        self.reads = []
        self.trace_reads = trace_reads
        self.vars = vars_dict if vars_dict is not None else {}
        self.signal_owner = signal_owner
        self.seat_state = state["seat"][seat]
        self.seats = state["seats"]
        self.day = state["day"]
        self.days = state["days"]
        self.trader_cache = trader_cache
        if shared_meta is not None:
            self._seat_map, self.switches, self.vgoods, self.btypes, self.castle_on, self.flag_vocab = shared_meta
        else:
            sw = state.get("switches") or {}
            self._seat_map = {s.casefold(): s for s in self.seats}
            self.switches = sw
            self.vgoods = frozenset(R.tradable_for(sw))
            bt = set(R.TYPES)
            if sw.get("guild_halls"):
                bt.add(R.GUILD_HALL)
            if sw.get("castle"):
                bt.add(R.WINERY)
            self.btypes = frozenset(bt)
            self.castle_on = bool(sw.get("castle"))
            self.flag_vocab = frozenset(A.flag_vocabulary(sw))

    def resolve_seat_name(self, name):
        if type(name) is not str:
            return None
        return self._seat_map.get(name.strip().lstrip("@").casefold())

    def record_read(self, kind: str, **info) -> None:
        if self.trace_reads:
            self.reads.append({"kind": kind, **info})


def make_shared_meta(state: dict) -> tuple:
    sw = state.get("switches") or {}
    seat_map = {s.casefold(): s for s in state["seats"]}
    vgoods = frozenset(R.tradable_for(sw))
    bt = set(R.TYPES)
    if sw.get("guild_halls"):
        bt.add(R.GUILD_HALL)
    if sw.get("castle"):
        bt.add(R.WINERY)
    btypes = frozenset(bt)
    castle_on = bool(sw.get("castle"))
    flag_vocab = frozenset(A.flag_vocabulary(sw))
    return (seat_map, sw, vgoods, btypes, castle_on, flag_vocab)


# ---------------------------------------------------------------- fast state read helpers

def _deliverable_orders_fast(state: dict, index: BuildingIndex | IndexSnapshot):
    day = state["day"]
    orders = state["orders"]
    open_oids = getattr(index, "open_orders", None)
    if open_oids is not None:
        return [o for oid in open_oids if (o := orders[oid])["opened"] < day <= o["deadline"]]
    return [o for o in orders.values() if o["status"] == "open" and o["opened"] < day <= o["deadline"]]


def _first_order_fast(state: dict, good: str, index: BuildingIndex | IndexSnapshot):
    day = state["day"]
    orders = state["orders"]
    open_oids = getattr(index, "open_orders", None)
    best_key = None
    best_id = None
    iterable = (orders[oid] for oid in open_oids) if open_oids is not None else orders.values()
    for o in iterable:
        if o["status"] == "open" and o["opened"] < day <= o["deadline"]:
            if o["basket"].get(good, 0) - o["delivered"].get(good, 0) > 0:
                oid = o["id"]
                key = (o["deadline"], int(oid[1:]))
                if best_key is None or key < best_key:
                    best_key = key
                    best_id = oid
    return best_id


def _best_trader_fast(state: dict, good: str):
    day = state["day"]
    best_key = None
    best_vid = None
    visits = T.all_visits(state)
    for vid, v in visits.items():
        if T.available(v, good, day) > 0:
            price = v["price"][good]
            prem = v.get("premium")
            eff = price + (1 if prem and v["sold"][good] < prem.get(good, 0) else 0)
            key = (-eff, v["close"], M._order_num(vid), vid)
            if best_key is None or key < best_key:
                best_key = key
                best_vid = vid
    return best_vid


def fast_seat_wealth(state: dict, seat: str, index: BuildingIndex | IndexSnapshot) -> int:
    s = state["seat"][seat]
    goods = 0
    for g, q in s["stock"].items():
        if q:
            goods += q * _PRICE[g]
    escrow = 0
    orders = state["orders"]
    open_oids = getattr(index, "open_orders", None)
    if open_oids is not None:
        for oid in open_oids:
            bag = orders[oid]["escrow"].get(seat)
            if bag:
                for g, q in bag.items():
                    escrow += q * _PRICE[g]
    else:
        for o in orders.values():
            if o["status"] == "open":
                bag = o["escrow"].get(seat)
                if bag:
                    for g, q in bag.items():
                        escrow += q * _PRICE[g]
    castle = state.get("castle")
    if castle:
        bag = castle.get("escrow", {}).get(seat)
        if bag:
            for g, q in bag.items():
                escrow += q * _PRICE[g]
    mons = state.get("monuments")
    if mons:
        for proj in mons.get("projects", {}).values():
            bag = proj.get("escrow", {}).get(seat)
            if bag:
                for g, q in bag.items():
                    escrow += q * _PRICE[g]
    return s["coin"] - s["debt"] + goods + escrow + index.book_value_of(seat)


def fast_total_wealth(state: dict, index: BuildingIndex | IndexSnapshot) -> int:
    total = 0
    for seat in state["seats"]:
        total += fast_seat_wealth(state, seat, index)
    castle = state.get("castle")
    if castle:
        total += int(castle.get("book_value", 0))
    mons = state.get("monuments")
    if mons:
        for m in mons.get("built", ()):
            total += int(m.get("book_value", 0))
    return total


def fast_score(state: dict, index: BuildingIndex | IndexSnapshot) -> int:
    w = fast_total_wealth(state, index) - state["start_wealth"]
    sw = state.get("switches") or {}
    if sw.get("thrift") and sw.get("compute_price"):
        w -= int(sw["compute_price"]) * state.get("compute_charged", 0)
    return w


# ---------------------------------------------------------------- fast recursive expression evaluator

def _eval_eager_fast(op: str, args: list, ctx: FastEvalContext, this_seat):
    """Bit-exact fast implementation of `eridu.machine._eval_eager`."""
    # Ops that do NOT propagate MISSING directly
    if op == "exists":
        v = args[0]
        return v is not None and v is not MISSING

    if op == "var":
        name = _check_str(args[0], op)
        val = ctx.vars.get(name, _SENTINEL)
        if val is _SENTINEL:
            raise EvalError(f"var: unknown variable {name!r}")
        return val

    if op == "sig_exists":
        for a in args:
            if a is MISSING:
                return False
        if len(args) == 1:
            if type(args[0]) is not str:
                return False
            ref = args[0]
            owner, name = (ref.split("/", 1) if "/" in ref else (ctx.signal_owner or ctx.seat, ref))
        else:
            if type(args[0]) is not str or type(args[1]) is not str:
                return False
            owner, name = args[0], args[1]
        owner = ctx.resolve_seat_name(owner)
        if owner is None or ctx.read_signal is None:
            return False
        return bool(ctx.read_signal(owner, name, "exists", ctx))

    # Missing propagation (unrolled for common arities 0..3)
    argc = len(args)
    if argc == 1:
        if args[0] is MISSING:
            return False if op == "rose" else MISSING
    elif argc == 2:
        if args[0] is MISSING or args[1] is MISSING:
            return False if op == "rose" else MISSING
    elif argc > 2:
        for a in args:
            if a is MISSING:
                return False if op == "rose" else MISSING

    # Hot building / economy ops first!
    if op == "count_ge":
        bt = _check_str(args[0], op)
        if bt not in ctx.btypes:
            raise EvalError(f"count_ge: unknown building type {bt!r}")
        lvl = _check_int(args[1], op)
        return ctx.index.count_ge(ctx.seat, bt, lvl)

    if op == "can_afford":
        bt = _check_str(args[0], op)
        if bt not in ctx.btypes:
            raise EvalError(f"can_afford: unknown building type {bt!r}")
        lvl = _check_int(args[1], op) if argc == 2 else 1
        top = R.HOUSE_MAX_LEVEL if (bt == "house" and ctx.castle_on) else R.MAX_LEVEL
        if not 1 <= lvl <= top:
            return False
        s = ctx.seat_state
        reserves = ctx.reserves
        stock = s["stock"]
        if reserves:
            for g, q in _COST_ITEMS[(bt, lvl)]:
                held = s["coin"] if g == "coin" else stock[g]
                if held - int(reserves.get(g, 0)) < q:
                    return False
        else:
            for g, q in _COST_ITEMS[(bt, lvl)]:
                held = s["coin"] if g == "coin" else stock[g]
                if held < q:
                    return False
        return True

    if op == "count":
        bt = _check_str(args[0], op)
        if bt not in ctx.btypes:
            raise EvalError(f"count: unknown building type {bt!r}")
        if argc == 1:
            return ctx.index.count(ctx.seat, bt)
        lvl = _check_int(args[1], op)
        return ctx.index.count_at(ctx.seat, bt, lvl)

    if op == "stock":
        g = _check_str(args[0], op)
        if g not in ctx.vgoods:
            raise EvalError(f"stock: unknown good {g!r}")
        s = ctx.seat_state
        return s["coin"] if g == "coin" else s["stock"][g]

    if op == "house_need":
        g = _check_str(args[0], op)
        if g not in ctx.vgoods:
            raise EvalError(f"house_need: unknown good {g!r}")
        need = ctx.index.house_need(ctx.seat, g)
        mons = ctx.state.get("monuments")
        if mons:
            built = mons.get("built")
            if built:
                seat = ctx.seat
                gh = 0
                for m in built:
                    if m["kind"] == "great house" and m.get("owner") == seat:
                        gh += 1
                if gh:
                    need += gh * _GREAT_HOUSE_EQ * _HOUSE_NEEDS_MAX.get(g, 0)
        return need

    # Comparisons
    if op == "<":
        a, b = args[0], args[1]
        if type(a) is not int or type(b) is not int:
            _check_int(a, op); _check_int(b, op)
        return a < b
    if op == ">=":
        a, b = args[0], args[1]
        if type(a) is not int or type(b) is not int:
            _check_int(a, op); _check_int(b, op)
        return a >= b
    if op == ">":
        a, b = args[0], args[1]
        if type(a) is not int or type(b) is not int:
            _check_int(a, op); _check_int(b, op)
        return a > b
    if op == "<=":
        a, b = args[0], args[1]
        if type(a) is not int or type(b) is not int:
            _check_int(a, op); _check_int(b, op)
        return a <= b
    if op == "==":
        a, b = args[0], args[1]
        return (type(a) is type(b)) and (a == b)
    if op == "!=":
        a, b = args[0], args[1]
        return not ((type(a) is type(b)) and (a == b))
    if op == "not":
        v = args[0]
        if type(v) is not bool:
            _check_bool(v, op)
        return not v

    # Arithmetic
    if op == "+":
        if argc == 2:
            a, b = args[0], args[1]
            if type(a) is not int or type(b) is not int:
                _check_int(a, op); _check_int(b, op)
            r = a + b
            if -INT_BOUND <= r <= INT_BOUND:
                return r
            raise EvalError(f"+: integer overflow ({r})")
        acc = 0
        for a in args:
            acc = _bound(acc + _check_int(a, op), op)
        return acc
    if op == "-":
        if argc == 1:
            return _bound(-_check_int(args[0], op), op)
        a, b = args[0], args[1]
        if type(a) is not int or type(b) is not int:
            _check_int(a, op); _check_int(b, op)
        r = a - b
        if -INT_BOUND <= r <= INT_BOUND:
            return r
        raise EvalError(f"-: integer overflow ({r})")
    if op == "*":
        if argc == 2:
            a, b = args[0], args[1]
            if type(a) is not int or type(b) is not int:
                _check_int(a, op); _check_int(b, op)
            r = a * b
            if -INT_BOUND <= r <= INT_BOUND:
                return r
            raise EvalError(f"*: integer overflow ({r})")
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
        if argc == 2:
            a, b = args[0], args[1]
            if type(a) is not int or type(b) is not int:
                _check_int(a, op); _check_int(b, op)
            return a if a < b else b
        return min(_check_int(a, op) for a in args)
    if op == "max":
        if argc == 2:
            a, b = args[0], args[1]
            if type(a) is not int or type(b) is not int:
                _check_int(a, op); _check_int(b, op)
            return a if a > b else b
        return max(_check_int(a, op) for a in args)
    if op == "abs":
        return _bound(abs(_check_int(args[0], op)), op)
    if op == "clamp":
        x, lo, hi = _check_int(args[0], op), _check_int(args[1], op), _check_int(args[2], op)
        if lo > hi:
            raise EvalError("clamp: low bound exceeds high bound")
        return min(hi, max(lo, x))

    # Zero-arg own/time state
    if op == "coin":
        s = ctx.seat_state
        return s["coin"] - s["debt"]
    if op == "cash":
        return ctx.seat_state["coin"]
    if op == "debt":
        return ctx.seat_state["debt"]
    if op == "workers":
        return ctx.seat_state["workers"]
    if op == "actions_left":
        return ctx.actions_left
    if op == "hall_actions":
        return ctx.hall_actions
    if op == "free_workers":
        r = ctx.seat_state["workers"] - ctx.index.slots_of(ctx.seat)
        return r if r > 0 else 0
    if op == "building_slots":
        return ctx.index.slots_of(ctx.seat)
    if op == "day":
        return ctx.day
    if op == "days":
        return ctx.days
    if op == "days_left":
        return ctx.days - ctx.day
    if op == "me":
        return ctx.seat
    if op == "seat_count":
        return len(ctx.seats)
    if op == "this_seat":
        if this_seat is None:
            raise EvalError("this_seat used outside seat selector")
        return this_seat
    if op == "compute":
        a = ctx.seat_state["auto"]
        return a["balance"] + a["bonus"]
    if op == "reserve":
        g = _check_str(args[0], op)
        if g not in ctx.vgoods:
            raise EvalError(f"reserve: unknown good {g!r}")
        return int(ctx.reserves.get(g, 0))
    if op == "pending":
        bt = _check_str(args[0], op)
        if bt not in ctx.btypes:
            raise EvalError(f"pending: unknown building type {bt!r}")
        return ctx.index.pending(ctx.seat, bt)

    state = ctx.state
    seat = ctx.seat

    # Castle & monuments
    if op == "castle_level":
        castle = state.get("castle")
        return int(castle.get("level", 0)) if castle else 0
    if op == "castle_needs":
        g = _check_str(args[0], op)
        if g not in ctx.vgoods:
            raise EvalError(f"castle_needs: unknown good {g!r}")
        return M._castle_needs(state, g)
    if op in _MONUMENT_OPS and not ctx.castle_on:
        raise EvalError(f"unknown operator {op!r}")
    if op == "monument":
        k = _check_str(args[0], op).strip().lower()
        if k not in R.MONUMENTS:
            raise EvalError(f"monument: unknown monument {k!r}")
        return M._has_monument(state, k)
    if op == "monument_count":
        k = _check_str(args[0], op).strip().lower()
        if k not in R.MONUMENTS:
            raise EvalError(f"monument_count: unknown monument {k!r}")
        return M._monument_count(state, k)
    if op == "project_needs":
        k = _check_str(args[0], op).strip().lower()
        g = _check_str(args[1], op)
        if k not in R.MONUMENTS:
            raise EvalError(f"project_needs: unknown monument {k!r}")
        if g not in ctx.vgoods:
            raise EvalError(f"project_needs: unknown good {g!r}")
        return M._project_needs(state, k, g)
    if op == "project_contributors":
        k = _check_str(args[0], op).strip().lower()
        if k not in R.MONUMENTS:
            raise EvalError(f"project_contributors: unknown monument {k!r}")
        proj = (state.get("monuments") or {}).get("projects", {}).get(k)
        return len(proj["escrow"]) if proj else 0
    if op == "project_contributed":
        if argc == 1:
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

    # Orders
    if op == "first_order":
        g = _check_str(args[0], op)
        if g not in ctx.vgoods:
            raise EvalError(f"first_order: unknown good {g!r}")
        oid = _first_order_fast(state, g, ctx.index)
        if ctx.trace_reads:
            ctx.record_read("first_order", good=g, order=oid)
        return oid
    if op == "order_needs":
        if argc == 1:
            g = _check_str(args[0], op)
            if g not in ctx.vgoods:
                raise EvalError(f"order_needs: unknown good {g!r}")
            return sum(
                max(0, o["basket"].get(g, 0) - o["delivered"].get(g, 0))
                for o in _deliverable_orders_fast(state, ctx.index)
            )
        oid, g = args[0], _check_str(args[1], op)
        if g not in ctx.vgoods:
            raise EvalError(f"order_needs: unknown good {g!r}")
        if oid is None:
            return 0
        oid = _check_str(oid, op).strip().lower()
        o = state["orders"].get(oid)
        if o is None or o["status"] != "open" or not o["opened"] < ctx.day <= o["deadline"]:
            return 0
        rem = o["basket"].get(g, 0) - o["delivered"].get(g, 0)
        return rem if rem > 0 else 0
    if op == "order_deadline":
        if args[0] is None:
            return 0
        oid = _check_str(args[0], op).strip().lower()
        o = state["orders"].get(oid)
        if o is None or o["status"] != "open":
            return 0
        return o["deadline"]

    # Traders
    if op == "best_trader":
        g = _check_str(args[0], op)
        if g not in ctx.vgoods:
            raise EvalError(f"best_trader: unknown good {g!r}")
        vid = _best_trader_fast(state, g)
        if ctx.trace_reads:
            ctx.record_read("best_trader", good=g, visit=vid)
        return vid
    if op == "trader_price":
        day = ctx.day
        visits = T.all_visits(state)
        if argc == 1:
            g = _check_str(args[0], op)
            if g not in ctx.vgoods:
                raise EvalError(f"trader_price: unknown good {g!r}")
            vid = _best_trader_fast(state, g)
            if vid is None:
                return 0
            return M._trader_effective_price(visits[vid], g)
        vid, g = args[0], _check_str(args[1], op)
        if g not in ctx.vgoods:
            raise EvalError(f"trader_price: unknown good {g!r}")
        if vid is None:
            return 0
        v = visits.get(_check_str(vid, op).strip().lower())
        if v is None or T.available(v, g, day) <= 0:
            return 0
        return M._trader_effective_price(v, g)
    if op == "trader_avail":
        day = ctx.day
        visits = T.all_visits(state)
        if argc == 1:
            g = _check_str(args[0], op)
            if g not in ctx.vgoods:
                raise EvalError(f"trader_avail: unknown good {g!r}")
            vid = _best_trader_fast(state, g)
            return T.available(visits[vid], g, day) if vid else 0
        vid, g = args[0], _check_str(args[1], op)
        if g not in ctx.vgoods:
            raise EvalError(f"trader_avail: unknown good {g!r}")
        if vid is None:
            return 0
        v = visits.get(_check_str(vid, op).strip().lower())
        return T.available(v, g, day) if v else 0
    if op == "trader_open":
        day = ctx.day
        visits = T.all_visits(state)
        if argc == 0:
            val = any(T.available(v, g, day) > 0 for v in visits.values() for g in v["quota"])
            if ctx.trace_reads:
                ctx.record_read("trader_open", value=val)
            return val
        g = _check_str(args[0], op)
        if g not in ctx.vgoods:
            raise EvalError(f"trader_open: unknown good {g!r}")
        val = any(T.available(v, g, day) > 0 for v in visits.values())
        if ctx.trace_reads:
            ctx.record_read("trader_open", good=g, value=val)
        return val
    if op == "trader_announced":
        g = _check_str(args[0], op)
        if g not in ctx.vgoods:
            raise EvalError(f"trader_announced: unknown good {g!r}")
        day = ctx.day
        return any(
            T.visible(v, day, state) and g in v["quota"]
            and (v["sold"][g] < v["quota"][g] or v.get("reopens") is not None)
            for v in T.all_visits(state).values()
        )
    if op == "trader_opens_in":
        g = _check_str(args[0], op)
        if g not in ctx.vgoods:
            raise EvalError(f"trader_opens_in: unknown good {g!r}")
        day = ctx.day
        if _best_trader_fast(state, g) is not None:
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

    # Settlement totals
    if op == "settlement":
        g = _check_str(args[0], op)
        if g not in ctx.vgoods:
            raise EvalError(f"settlement: unknown good {g!r}")
        smap = state["seat"]
        if g == "coin":
            return sum(smap[x]["coin"] - smap[x]["debt"] for x in ctx.seats)
        return sum(smap[x]["stock"][g] for x in ctx.seats)
    if op == "shortage":
        short = ctx.index.shortage
        mons = state.get("monuments")
        if mons:
            for m in mons.get("built", ()):
                if m["kind"] == "great house":
                    short += sum(1 for a in m.get("active", (0,) * _GREAT_HOUSE_EQ) if a < R.HOUSE_MAX_LEVEL)
        return short
    if op == "wealth":
        return fast_total_wealth(state, ctx.index)
    if op == "score":
        return fast_score(state, ctx.index)

    # Listings
    if op == "listing":
        target = ctx.resolve_seat_name(_check_str(args[0], op)) if args[0] is not None else None
        g = _check_str(args[1], op)
        if g not in ctx.vgoods:
            raise EvalError(f"listing: unknown good {g!r}")
        if target is None:
            return 0
        avail = M._listing_available(state, target, g)
        if ctx.trace_reads:
            ctx.record_read("listing", seat=target, good=g, value=avail)
        return avail
    if op == "best_listing":
        g = _check_str(args[0], op)
        if g not in ctx.vgoods:
            raise EvalError(f"best_listing: unknown good {g!r}")
        best_seat, best_qty = None, 0
        for other in ctx.seats:
            if other == seat:
                continue
            q = M._listing_available(state, other, g)
            if q > best_qty:
                best_seat, best_qty = other, q
        if ctx.trace_reads:
            ctx.record_read("best_listing", good=g, seat=best_seat, value=best_qty)
        return best_seat
    if op == "listing_avail":
        g = _check_str(args[0], op)
        if g not in ctx.vgoods:
            raise EvalError(f"listing_avail: unknown good {g!r}")
        return sum(M._listing_available(state, other, g) for other in ctx.seats if other != seat)

    # Flags
    if op == "flag":
        if args[0] is None:
            return False
        target = ctx.resolve_seat_name(_check_str(args[0], op))
        fname = _check_str(args[1], op)
        if fname not in ctx.flag_vocab:
            raise EvalError(f"flag: unknown flag {fname!r}")
        if target is None:
            return False
        f = state["seat"][target]["auto"]["flags"].get(fname)
        val = bool(f and f["raised"])
        if ctx.trace_reads:
            ctx.record_read("flag", seat=target, flag=fname, value=val)
        return val

    # Signals
    if op in ("sig", "prev", "rose"):
        if argc == 1:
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
            if ctx.trace_reads:
                ctx.record_read("signal", ref=name, mode=op, broken=True, error="unknown signal owner")
            return False if op == "rose" else MISSING
        val = ctx.read_signal(owner, name, op, ctx)
        if val is MISSING and op == "rose":
            return False
        return val

    # Messages / Inbox
    if op == "has_request":
        who_raw = args[0]
        g = _check_str(args[1], op)
        if g not in ctx.vgoods:
            raise EvalError(f"has_request: unknown good {g!r}")
        if who_raw is None:
            return False
        who_str = _check_str(who_raw, op)
        sender = "any" if who_str.casefold() == "any" else ctx.resolve_seat_name(who_str)
        if sender is None:
            return False
        msgs = M._arrived_messages(state, seat, tag="request", good=g, sender=sender, unfilled_only=True)
        if ctx.trace_reads:
            ctx.record_read("request", sender=sender, good=g, message=msgs[0]["id"] if msgs else None, value=bool(msgs))
        return bool(msgs)
    if op == "request_qty":
        who_raw = args[0]
        g = _check_str(args[1], op)
        if g not in ctx.vgoods:
            raise EvalError(f"request_qty: unknown good {g!r}")
        if who_raw is None:
            return 0
        who_str = _check_str(who_raw, op)
        sender = "any" if who_str.casefold() == "any" else ctx.resolve_seat_name(who_str)
        if sender is None:
            return 0
        msgs = M._arrived_messages(state, seat, tag="request", good=g, sender=sender, unfilled_only=True)
        qty = msgs[0]["tag"]["number"] if msgs else 0
        if ctx.trace_reads:
            ctx.record_read("request", sender=sender, good=g, message=msgs[0]["id"] if msgs else None, value=qty)
        return qty
    if op == "request_from":
        g = _check_str(args[0], op)
        if g not in ctx.vgoods:
            raise EvalError(f"request_from: unknown good {g!r}")
        msgs = M._arrived_messages(state, seat, tag="request", good=g, sender="any", unfilled_only=True)
        who = msgs[0]["from"] if msgs else None
        if ctx.trace_reads:
            ctx.record_read("request", good=g, message=msgs[0]["id"] if msgs else None, seat=who)
        return who
    if op == "inbox":
        tag = _check_str(args[0], op)
        g = _check_str(args[1], op)
        if tag not in _VALID_TAGS:
            raise EvalError(f"inbox: unknown tag {tag!r}")
        if g not in ctx.vgoods:
            raise EvalError(f"inbox: unknown good {g!r}")
        msgs = M._arrived_messages(state, seat, tag=tag, good=g, sender="any", unfilled_only=(tag == "request"))
        if ctx.trace_reads:
            ctx.record_read("inbox", tag=tag, good=g, count=len(msgs))
        return len(msgs)
    if op == "inbox_from":
        who_raw = args[0]
        tag = _check_str(args[1], op)
        g = _check_str(args[2], op)
        if tag not in _VALID_TAGS:
            raise EvalError(f"inbox_from: unknown tag {tag!r}")
        if g not in ctx.vgoods:
            raise EvalError(f"inbox_from: unknown good {g!r}")
        if who_raw is None:
            return 0
        who_str = _check_str(who_raw, op)
        sender = "any" if who_str.casefold() == "any" else ctx.resolve_seat_name(who_str)
        if sender is None:
            return 0
        msgs = M._arrived_messages(state, seat, tag=tag, good=g, sender=sender, unfilled_only=(tag == "request"))
        if ctx.trace_reads:
            ctx.record_read("inbox", sender=sender, tag=tag, good=g, count=len(msgs))
        return len(msgs)

    # Refused history
    if op in ("refused", "refused_all"):
        days_arg, why = (args[1], args[2:]) if op == "refused" else (args[0], args[1:])
        n = _check_int(days_arg, op)
        if n < 1:
            raise EvalError(f"{op}: days must be at least 1")
        why = _check_str(why[0], op) if why else None
        if why is not None and why not in REFUSAL_REASONS:
            raise EvalError(f"{op}: unknown reason {why!r}")
        m = ctx.seat_state["auto"]["machine"]
        fails = m.get("refused", {})
        by_reason = m.get("refused_by_reason", {})
        if op == "refused":
            ref = _check_str(args[0], op)
            pid = ref if ref in m["policies"] or ref in fails else next(
                (k for k, p in m["policies"].items() if p["name"] == ref), None
            )
            if pid is None:
                raise EvalError(f"refused: no policy {ref!r} in your program")
            lists = [fails.get(pid, ()) if why is None else by_reason.get(pid, {}).get(why, ())]
        else:
            lists = fails.values() if why is None else [cats.get(why, ()) for cats in by_reason.values()]
        day = ctx.day
        start = day - n
        return sum(bisect_left(days, day) - bisect_left(days, start) for days in lists)

    raise EvalError(f"unknown operator {op!r}")


_SENTINEL = object()


def fast_evaluate(expr, ctx: FastEvalContext, this_seat=None):
    """Fast recursive E-10 expression evaluator with 100% exact metering and semantics."""
    if type(expr) is not list:
        nu = ctx.nodes_used
        if nu >= ctx.budget:
            raise BudgetExceeded(f"exceeded evaluation budget of {ctx.budget} nodes")
        ctx.nodes_used = nu + 1
        return expr

    nu = ctx.nodes_used
    budget = ctx.budget
    op = expr[0]
    nlen = len(expr)

    # Ultra-fast fused paths for constant-arg leaf calls (exact node budget check!)
    if nlen == 3 and type(expr[1]) is not list and type(expr[2]) is not list:
        if op == "count_ge":
            if nu + 3 <= budget:
                ctx.nodes_used = nu + 3
                bt, lvl = expr[1], expr[2]
                if type(bt) is str and bt in ctx.btypes and type(lvl) is int:
                    return ctx.index.count_ge(ctx.seat, bt, lvl)
                return _eval_eager_fast(op, [bt, lvl], ctx, this_seat)
        elif op == "can_afford":
            if nu + 3 <= budget:
                ctx.nodes_used = nu + 3
                bt, lvl = expr[1], expr[2]
                if type(bt) is str and bt in ctx.btypes and type(lvl) is int:
                    top = R.HOUSE_MAX_LEVEL if (bt == "house" and ctx.castle_on) else R.MAX_LEVEL
                    if not 1 <= lvl <= top:
                        return False
                    s = ctx.seat_state
                    stock = s["stock"]
                    reserves = ctx.reserves
                    if reserves:
                        for g, q in _COST_ITEMS[(bt, lvl)]:
                            held = s["coin"] if g == "coin" else stock[g]
                            if held - int(reserves.get(g, 0)) < q:
                                return False
                    else:
                        for g, q in _COST_ITEMS[(bt, lvl)]:
                            held = s["coin"] if g == "coin" else stock[g]
                            if held < q:
                                return False
                    return True
                return _eval_eager_fast(op, [bt, lvl], ctx, this_seat)
        elif op == "count":
            if nu + 3 <= budget:
                ctx.nodes_used = nu + 3
                bt, lvl = expr[1], expr[2]
                if type(bt) is str and bt in ctx.btypes and type(lvl) is int:
                    return ctx.index.count_at(ctx.seat, bt, lvl)
                return _eval_eager_fast(op, [bt, lvl], ctx, this_seat)
    elif nlen == 2 and type(expr[1]) is not list:
        if op == "var":
            if nu + 2 <= budget:
                ctx.nodes_used = nu + 2
                name = expr[1]
                if type(name) is str:
                    val = ctx.vars.get(name, _SENTINEL)
                    if val is not _SENTINEL:
                        return val
                return _eval_eager_fast(op, [name], ctx, this_seat)
        elif op == "stock":
            if nu + 2 <= budget:
                ctx.nodes_used = nu + 2
                g = expr[1]
                if type(g) is str and g in ctx.vgoods:
                    s = ctx.seat_state
                    return s["coin"] if g == "coin" else s["stock"][g]
                return _eval_eager_fast(op, [g], ctx, this_seat)
        elif op == "house_need":
            if nu + 2 <= budget:
                ctx.nodes_used = nu + 2
                g = expr[1]
                if type(g) is str and g in ctx.vgoods:
                    need = ctx.index.house_need(ctx.seat, g)
                    mons = ctx.state.get("monuments")
                    if mons and mons.get("built"):
                        seat = ctx.seat
                        gh = 0
                        for m in mons["built"]:
                            if m["kind"] == "great house" and m.get("owner") == seat:
                                gh += 1
                        if gh:
                            need += gh * _GREAT_HOUSE_EQ * _HOUSE_NEEDS_MAX.get(g, 0)
                    return need
                return _eval_eager_fast(op, [g], ctx, this_seat)

    if nu >= budget:
        raise BudgetExceeded(f"exceeded evaluation budget of {budget} nodes")
    ctx.nodes_used = nu + 1

    # Control-flow & short-circuit forms
    if op == "and":
        had_missing = False
        for i in range(1, nlen):
            v = fast_evaluate(expr[i], ctx, this_seat)
            if v is MISSING:
                had_missing = True
            elif v is False:
                return False
            elif v is not True:
                _check_bool(v, "and")
        return MISSING if had_missing else True

    if op == "or":
        had_missing = False
        for i in range(1, nlen):
            v = fast_evaluate(expr[i], ctx, this_seat)
            if v is MISSING:
                had_missing = True
            elif v is True:
                return True
            elif v is not False:
                _check_bool(v, "or")
        return MISSING if had_missing else False

    if op == "if":
        cond = fast_evaluate(expr[1], ctx, this_seat)
        if cond is MISSING:
            return MISSING
        if type(cond) is not bool:
            _check_bool(cond, "if")
        return fast_evaluate(expr[2] if cond else expr[3], ctx, this_seat)

    if op == "default":
        v = fast_evaluate(expr[1], ctx, this_seat)
        if v is None or v is MISSING:
            return fast_evaluate(expr[2], ctx, this_seat)
        return v

    if op in _SEAT_LOOPS:
        seats = ctx.seats
        if not seats:
            return None if op == "first_seat" else 0
        body = expr[1]
        if op == "first_seat":
            for s in seats:
                v = fast_evaluate(body, ctx, s)
                if v is True:
                    return s
                if v is not False and v is not MISSING:
                    _check_bool(v, op)
            return None
        count = 0
        for s in seats:
            v = fast_evaluate(body, ctx, s)
            if v is True:
                count += 1
            elif v is not False and v is not MISSING:
                _check_bool(v, op)
        return count

    # Inline hot binary ops (avoids allocating temporary arg list!)
    if nlen == 3:
        a = fast_evaluate(expr[1], ctx, this_seat)
        b = fast_evaluate(expr[2], ctx, this_seat)
        if op == "<":
            if a is MISSING or b is MISSING:
                return MISSING
            if type(a) is int and type(b) is int:
                return a < b
            return _check_int(a, op) < _check_int(b, op)
        if op == ">=":
            if a is MISSING or b is MISSING:
                return MISSING
            if type(a) is int and type(b) is int:
                return a >= b
            return _check_int(a, op) >= _check_int(b, op)
        if op == ">":
            if a is MISSING or b is MISSING:
                return MISSING
            if type(a) is int and type(b) is int:
                return a > b
            return _check_int(a, op) > _check_int(b, op)
        if op == "<=":
            if a is MISSING or b is MISSING:
                return MISSING
            if type(a) is int and type(b) is int:
                return a <= b
            return _check_int(a, op) <= _check_int(b, op)
        if op == "+":
            if a is MISSING or b is MISSING:
                return MISSING
            if type(a) is int and type(b) is int:
                r = a + b
                if -INT_BOUND <= r <= INT_BOUND:
                    return r
                raise EvalError(f"+: integer overflow ({r})")
            return _bound(_check_int(a, op) + _check_int(b, op), op)
        if op == "-":
            if a is MISSING or b is MISSING:
                return MISSING
            if type(a) is int and type(b) is int:
                r = a - b
                if -INT_BOUND <= r <= INT_BOUND:
                    return r
                raise EvalError(f"-: integer overflow ({r})")
            return _bound(_check_int(a, op) - _check_int(b, op), op)
        if op == "*":
            if a is MISSING or b is MISSING:
                return MISSING
            if type(a) is int and type(b) is int:
                r = a * b
                if -INT_BOUND <= r <= INT_BOUND:
                    return r
                raise EvalError(f"*: integer overflow ({r})")
            return _bound(_check_int(a, op) * _check_int(b, op), op)
        if op == "==":
            if a is MISSING or b is MISSING:
                return MISSING
            return (type(a) is type(b)) and (a == b)
        if op == "!=":
            if a is MISSING or b is MISSING:
                return MISSING
            return not ((type(a) is type(b)) and (a == b))
        if op == "min":
            if a is MISSING or b is MISSING:
                return MISSING
            if type(a) is int and type(b) is int:
                return a if a < b else b
            a, b = _check_int(a, op), _check_int(b, op)
            return a if a < b else b
        if op == "max":
            if a is MISSING or b is MISSING:
                return MISSING
            if type(a) is int and type(b) is int:
                return a if a > b else b
            a, b = _check_int(a, op), _check_int(b, op)
            return a if a > b else b
        return _eval_eager_fast(op, [a, b], ctx, this_seat)

    if nlen == 1:
        return _eval_eager_fast(op, [], ctx, this_seat)
    if nlen == 2:
        a = fast_evaluate(expr[1], ctx, this_seat)
        if op == "not":
            if a is MISSING:
                return MISSING
            if type(a) is bool:
                return not a
            return not _check_bool(a, op)
        if op == "exists":
            return a is not None and a is not MISSING
        return _eval_eager_fast(op, [a], ctx, this_seat)

    arg_vals = [fast_evaluate(expr[i], ctx, this_seat) for i in range(1, nlen)]
    return _eval_eager_fast(op, arg_vals, ctx, this_seat)


# ---------------------------------------------------------------- fast settle & run_policies

def _make_context(state, seat, m, allowances, reader, index, shared_meta, trace_reads,
                  signal_owner=None, seat_budget=None, trader_cache=None):
    left, halls = allowances[seat]
    if seat_budget is None:
        seat_budget = M.seat_node_budget(state)
    return FastEvalContext(
        state,
        seat,
        index,
        budget=seat_budget - m["nodes_used"],
        actions_left=left,
        hall_actions=halls,
        reserves=m["reserves"],
        read_signal=reader,
        trace_reads=trace_reads,
        signal_owner=signal_owner,
        shared_meta=shared_meta,
        trader_cache=trader_cache,
    )


def _get_compiled(compile_cache: dict, cache_key, expr, shared_meta: tuple):
    fn = compile_cache.get(cache_key, _SENTINEL)
    if fn is _SENTINEL:
        fn = compile_expr(expr, shared_meta, fast_evaluate)
        compile_cache[cache_key] = fn
    return fn


def _precompile_steps(steps: list, shared_meta: tuple, expr_map: dict, verb_map: dict):
    """Pre-compile `if`/`while`/`let` expressions and pre-lowercase step verbs for a program block."""
    for step in steps:
        sid = id(step)
        if sid in verb_map:
            continue
        verb = step[0].strip().lower()
        verb_map[sid] = verb
        if verb == "if":
            expr_map[id(step[1])] = compile_expr(step[1], shared_meta, fast_evaluate)
            _precompile_steps(step[2], shared_meta, expr_map, verb_map)
            if len(step) == 4:
                _precompile_steps(step[3], shared_meta, expr_map, verb_map)
        elif verb == "while":
            expr_map[id(step[1])] = compile_expr(step[1], shared_meta, fast_evaluate)
            _precompile_steps(step[2], shared_meta, expr_map, verb_map)
        elif verb == "let":
            expr_map[id(step[2])] = compile_expr(step[2], shared_meta, fast_evaluate)
        elif verb == "for":
            _precompile_steps(step[3], shared_meta, expr_map, verb_map)
        elif verb == "try":
            _precompile_steps(step[1], shared_meta, expr_map, verb_map)


def _settle_fast(d, allowances, index: BuildingIndex, shared_meta: tuple, compile_cache: dict):
    """Bit-exact fast replacement for `eridu.machine._settle`."""
    state = d.state
    machines = {s: state["seat"][s]["auto"]["machine"] for s in state["seats"]}
    plan = state.get("machine_plan", {})
    reader = M.make_live_signal_reader(state, None, plan.get("names", {}))
    trace_reads = d.collect_events
    seat_budget = M.seat_node_budget(state)
    trader_cache = None if trace_reads else {}
    # Reuse one FastEvalContext per seat across all policy/signal evaluations in settle!
    seat_ctxs = {
        s: FastEvalContext(
            state, s, index,
            budget=seat_budget,
            actions_left=allowances[s][0],
            hall_actions=allowances[s][1],
            reserves=machines[s]["reserves"],
            read_signal=reader,
            trace_reads=trace_reads,
            shared_meta=shared_meta,
            trader_cache=trader_cache,
        )
        for s in state["seats"]
    }
    queued = {}
    decided = set()
    firing_nodes = {}

    def stage_writes(node, indices, ctx):
        seat, _ = node
        parent, steps, _ = queued[node]
        data = parent["data"]
        prior = ctx.nodes_used
        prior_reads = len(ctx.reads) if trace_reads else 0
        for idx in indices:
            step = steps[idx]
            verb = step[0].strip().lower()
            ref = step[1]
            owner, name = ref.split("/", 1) if "/" in ref else (seat, ref)
            try:
                if ctx.nodes_used >= ctx.budget:
                    raise BudgetExceeded("daily evaluation budget exceeded")
                ctx.nodes_used += 1
                arg = fast_evaluate(step[2], ctx) if len(step) > 2 else None
                if arg is MISSING:
                    raise EvalError("signal write value depends on a missing or broken signal")
                M.write_signal(
                    d, seat, ctx.resolve_seat_name(owner), name, WRITE_OPS[verb], arg,
                    "policy", data["policy"], parent["eid"], step_index=idx,
                )
                data["steps_ok"] += 1
            except (EvalError, InvalidWrite, BudgetExceeded) as why:
                machines[seat]["budget_hit"] |= isinstance(why, BudgetExceeded)
                queued[node] = parent, steps, idx
                data.update(failed_step=idx, reason=str(why))
                break
        spent = ctx.nodes_used - prior
        machines[seat]["nodes_used"] += spent
        data["eval_nodes"] += spent
        if trace_reads and len(ctx.reads) > prior_reads:
            data["reads"].extend(ctx.reads[prior_reads:])

    def attempt(node, final):
        seat, key = node
        m = machines[seat]
        is_policy = key[0] == "p"
        rec = m["policies" if is_policy else "signals"][key]
        if rec.get("import_broken"):
            err = (rec.get("import_error") or f"import {rec.get('import', '')} is broken")[:200]
            if is_policy:
                d.event("policies", "policy_evaluated", seat, policy=f"{seat}/{key}", name=rec["name"],
                        version=rec["version"], matched=False, reason=err, eval_nodes=0, reads=[])
                hist = m["history"].setdefault(key, [])
                hist.append({"day": d.day, "outcome": "broken", "reason": err})
                m["history"][key] = [h for h in hist if h["day"] > d.day - 3][-6:]
                M._note_import_problem(m, key, rec["name"], d.day, rec["import"], err)
                decided.add(node)
                return False
            before = rec["value"]
            rec.update(value=None, live_value=None, next_value=None, broken=True, error=err,
                       rose=False, cycle_fallback=False)
            rec["eval_eid"] = d.event(
                "policies", "signal_evaluated", seat, signal=f"{seat}/{key}",
                name=rec["name"], kind=rec["kind"], version=rec["version"],
                value=False, number=None, rose=False, prev_value=rec["prev_value"],
                broken=True, error=err, eval_nodes=0, reads=[],
            )
            M._note_import_problem(m, key, rec["name"], d.day, rec["import"], err)
            decided.add(node)
            return before is not None
        if is_policy and key in m["paused"]:
            M._record_policy_history(m, key, d.day, {"outcome": "paused", "reason": "paused today"})
            decided.add(node)
            return False
        ctx = seat_ctxs[seat]
        ctx.budget = seat_budget - m["nodes_used"]
        ctx.nodes_used = 0
        ctx.signal_owner = rec.get("import_author")
        if trace_reads:
            ctx.reads = []
        err = ""
        value = None
        try:
            if ctx.budget <= 0:
                raise BudgetExceeded("daily evaluation budget exceeded")
            ctx.nodes_used = 1
            if is_policy:
                if not trace_reads:
                    cfn = _get_compiled(compile_cache, (seat, key, rec["version"], "w"), rec["when"], shared_meta)
                    value = cfn(ctx) if cfn is not None else fast_evaluate(rec["when"], ctx)
                else:
                    value = fast_evaluate(rec["when"], ctx)
                if value is MISSING:
                    raise EvalError("condition depends on a missing or broken signal")
                if type(value) is not bool:
                    _check_bool(value, "when")
            elif rec["kind"] == "computed":
                if not trace_reads:
                    cfn = _get_compiled(compile_cache, (seat, key, rec["version"], "e"), rec["expr"], shared_meta)
                    value = cfn(ctx) if cfn is not None else fast_evaluate(rec["expr"], ctx)
                else:
                    value = fast_evaluate(rec["expr"], ctx)
                if type(value) is not bool and type(value) is not int:
                    raise EvalError("computed signal needs a boolean or integer; value missing or invalid")
            else:
                value, refusal = M._combined_write(rec)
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
            M._record_policy_history(m, key, d.day, {"outcome": "skipped", "reason": err}, rec["name"])
            decided.add(node)
            return False
        if not is_policy:
            before = rec["value"]
            if err and rec["kind"] != "computed":
                value = M._combined_write(rec)[0]
            broken = bool(err and rec["kind"] == "computed")
            value = None if broken else value
            rec.update(
                value=value, live_value=value, next_value=value, broken=broken, error=err,
                rose=M._truthy(value) and not M._truthy(rec["prev_value"]), cycle_fallback=False,
            )
            writes = rec.get("writes")
            cause = writes[0][5] if writes else rec["prev_eid"] if rec["kind"] != "computed" else None
            rec["eval_eid"] = d.event(
                "policies", "signal_evaluated", seat, signal=f"{seat}/{key}",
                name=rec["name"], kind=rec["kind"], version=rec["version"],
                value=M._truthy(value), number=value if type(value) is int else None,
                rose=rec["rose"], prev_value=rec["prev_value"], broken=broken,
                error=err, eval_nodes=ctx.nodes_used, reads=ctx.reads,
                cause_eid=cause or None,
            )
            if (broken and m["budget_hit"]) or (not final and rec["kind"] == "computed" and value is True):
                decided.add(node)
            return before != value
        if (err or not value) and not final and not m["budget_hit"]:
            if trace_reads:
                d.event("policies", "policy_evaluated", seat, policy=f"{seat}/{key}", name=rec["name"],
                        version=rec["version"], matched=False, eval_nodes=ctx.nodes_used, reads=ctx.reads)
            else:
                d.bump_event()
            return False
        decided.add(node)
        branch = "do" if value or err else "else"
        steps = rec[branch]
        if not steps and not err:
            if trace_reads:
                d.event("policies", "policy_evaluated", seat, policy=f"{seat}/{key}", name=rec["name"],
                        version=rec["version"], matched=False, eval_nodes=ctx.nodes_used, reads=ctx.reads)
            else:
                d.bump_event()
            return False
        pub = f"{seat}/{key}"
        parent = d.event_policy_fired(
            seat, policy=pub, name=rec["name"], version=rec["version"],
            trigger="expr", do=steps[0][0] if steps else "none", branch=branch,
            outcome="refused" if err else "applied", failed_step=None, reason=err,
            allowance_left=ctx.actions_left, outflow_value=0, steps_ok=0, steps_total=len(steps),
            eval_nodes=ctx.nodes_used, reads=list(ctx.reads) if trace_reads else [],
        )
        eid = parent["eid"]
        firing_nodes[eid] = node
        stop = 0 if err else len(steps)
        queued[node] = parent, steps, stop
        if not err:
            w_idx = rec["writes"][branch]
            if w_idx:
                stage_writes(node, w_idx, ctx)
        return True

    for comp in plan.get("components", ()):
        successors = {tuple(n): [tuple(child) for child in children] for n, children in comp}
        loop = any(successors.values())
        if loop:
            for seat, key in successors:
                sig = machines[seat]["signals"].get(key)
                if sig:
                    sig["value"] = False if sig["kind"] == "computed" else M._combined_write(sig)[0]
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
            val, refusal = M._combined_write(sig)
            del sig["writes"]
            op, _, _, kind, ref, cause, _ = writes[0]
            causes = list(dict.fromkeys(w[5] for w in writes if w[5]))
            if refusal:
                if refusal == WRITE_CONFLICT:
                    sig["eval_eid"] = d.event(
                        "policies", "signal_conflict", seat, signal=f"{seat}/{key}",
                        writers=[w[5] or w[3] for w in writes], operations=[[w[0], w[1]] for w in writes],
                    )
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
                            data.update(
                                failed_step=idx,
                                reason=f"{refusal} to {seat}/{key}" if refusal == WRITE_CONFLICT else refusal,
                            )
            else:
                eid = d.event(
                    "policies", "signal_written", seat, cause_eid=cause or None,
                    signal=f"{seat}/{key}", name=sig["name"], kind=sig["kind"], op=op, writers=causes,
                    old_value=sig["start_value"], new_value=val, writer_seat=seat,
                    writer_kind=kind, writer_ref=ref,
                )
                sig.update(eval_eid=eid, last_write_eid=eid, last_write_day=d.day)
    for seat in sorted(machines):
        policies = machines[seat]["policies"]
        for key in sorted(policies, key=lambda k: policies[k]["name"]):
            if policies[key].get("import_broken") or not any(policies[key]["writes"].values()):
                attempt((seat, key), True)
    M.note_breaks(state, d.day)
    return queued, reader


def _eval_action_args_fast(verb: str, step: list, ctx: FastEvalContext):
    if verb == "priority":
        return [step[1]]
    if verb == "group_message":
        recs = [fast_evaluate(r, ctx) for r in step[1]]
        txt = fast_evaluate(step[2], ctx)
        if any(v is MISSING for v in recs) or txt is MISSING:
            raise EvalError("action argument depends on a missing or broken signal")
        return [recs, txt]
    if verb in ("raise_flag", "clear_flag"):
        return [step[1]]
    if verb == "flag":
        eval_args = [step[1], fast_evaluate(step[2], ctx)]
    else:
        eval_args = [fast_evaluate(arg, ctx) for arg in step[1:]]
    for v in eval_args:
        if v is MISSING:
            raise EvalError("action argument depends on a missing or broken signal")
    return eval_args


def _eval_for_source_fast(source: list, ctx: FastEvalContext):
    kind = source[0].strip().lower()
    sargs = source[1:]
    state, seat = ctx.state, ctx.seat
    if kind == "range":
        v = fast_evaluate(sargs[0], ctx)
        if v is MISSING:
            raise EvalError("for range depends on a missing or broken signal")
        n = _check_int(v, "range")
        return "range", [0, n if n > 0 else 0]
    if kind == "buildings":
        bt_v = fast_evaluate(sargs[0], ctx)
        if bt_v is MISSING:
            raise EvalError("for buildings depends on a missing or broken signal")
        bt = _check_str(bt_v, "buildings").strip().lower()
        if bt not in ctx.btypes:
            raise EvalError(f"buildings: unknown building type {bt!r}")
        has_lvl = len(sargs) == 2
        lvl = None
        if has_lvl:
            lvl_v = fast_evaluate(sargs[1], ctx)
            if lvl_v is MISSING:
                raise EvalError("for buildings level depends on a missing or broken signal")
            lvl = _check_int(lvl_v, "buildings")
        items = ctx.index.building_ids_for(seat, bt, has_lvl, lvl)
        return "list", [0, items]
    if kind == "orders":
        g_v = fast_evaluate(sargs[0], ctx)
        if g_v is MISSING:
            raise EvalError("for orders depends on a missing or broken signal")
        g = _check_str(g_v, "orders").strip().lower()
        if g not in ctx.vgoods:
            raise EvalError(f"orders: unknown good {g!r}")
        matches = [
            o for o in _deliverable_orders_fast(state, ctx.index)
            if o["basket"].get(g, 0) - o["delivered"].get(g, 0) > 0
        ]
        matches.sort(key=lambda o: (o["deadline"], int(o["id"][1:])))
        items = [o["id"] for o in matches]
        if ctx.trace_reads:
            ctx.record_read("orders", good=g, orders=items)
        return "list", [0, items]
    if kind == "agents":
        cond = sargs[0]
        items = []
        for other in ctx.seats:
            v = fast_evaluate(cond, ctx, this_seat=other)
            if v is True:
                items.append(other)
            elif v is not False and v is not MISSING:
                _check_bool(v, "agents")
        return "list", [0, items]
    if kind == "listings":
        g_v = fast_evaluate(sargs[0], ctx)
        if g_v is MISSING:
            raise EvalError("for listings depends on a missing or broken signal")
        g = _check_str(g_v, "listings").strip().lower()
        if g not in ctx.vgoods:
            raise EvalError(f"listings: unknown good {g!r}")
        items = [other for other in ctx.seats if other != seat and M._listing_available(state, other, g) > 0]
        if ctx.trace_reads:
            ctx.record_read("listings", good=g, seats=items)
        return "list", [0, items]
    raise EvalError(f"unknown for source {kind!r}")


def _build_lightweight_snapshot(state: dict, index: BuildingIndex):
    """Build a minimal read-only snapshot for fixed-list policies WITHOUT copying `state["buildings"]`."""
    day = state["day"]
    snap = dict(state)
    # Copy only open orders' mutable dicts (closed orders never change during run_policies)
    orders_copy = dict(state["orders"])
    for oid in index.open_orders:
        o = orders_copy[oid]
        orders_copy[oid] = {
            **o,
            "delivered": dict(o["delivered"]),
            "escrow": {k: dict(v) for k, v in o["escrow"].items()},
        }
    snap["orders"] = orders_copy

    # Copy traders (at most ~5 visits)
    traders = state.get("traders")
    if traders:
        snap["traders"] = {vid: {**v, "sold": dict(v["sold"])} for vid, v in traders.items()}

    # Copy castle (tiny)
    castle = state.get("castle")
    if castle:
        snap["castle"] = {
            **castle,
            "delivered": dict(castle["delivered"]),
            "escrow": {k: dict(v) for k, v in castle["escrow"].items()},
        }

    # Copy monuments (tiny)
    mons = state.get("monuments")
    if mons is not None:
        projs = {}
        for k, p in mons.get("projects", {}).items():
            projs[k] = {
                **p,
                "delivered": dict(p["delivered"]),
                "escrow": {s: dict(bag) for s, bag in p["escrow"].items()},
                "contributors": list(p["contributors"]),
            }
        snap["monuments"] = {
            "projects": projs,
            "built": mons["built"],  # built monuments never mutate during run_policies
            "daily": {k: dict(v) for k, v in mons.get("daily", {}).items()},
        }

    # Copy only arrived messages that could be marked `filled` during run_policies
    msgs = state["messages"]
    if msgs:
        msgs_copy = dict(msgs)
        for mid in index.active_messages:
            m = msgs_copy.get(mid)
            if m is not None and m["due"] <= day:
                msgs_copy[mid] = {**m, "delivery": dict(m["delivery"])}
        snap["messages"] = msgs_copy

    # Copy seat stocks / coin / debt / listings (never copy auto.machine!)
    snap["seat"] = {
        s: {
            **v,
            "stock": dict(v["stock"]),
            "listings": {g: dict(info) for g, info in v["listings"].items()},
        }
        for s, v in state["seat"].items()
    }
    return snap, index.snapshot()


def _got_there_first_fast(d, seat, verb, args, reason):
    """O(1) replacement for `eridu.machine._got_there_first` using `FastDay._last_contested`."""
    if not args or len(args) < 2 or type(args[0]) is not str or type(args[1]) is not str:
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
    who = d.last_contested(kind, where, good)
    return None if who in (None, seat) else who


def run_policies_fast(
    d,
    used,
    index: BuildingIndex,
    shared_meta: tuple,
    compile_cache: dict,
    exec_action,
    exec_list,
    exec_priority,
    exec_flag,
    exec_send,
    exec_message,
    exec_post,
    resolve_seat_fn,
):
    """Bit-exact accelerated replacement for `eridu.machine.run_policies`."""
    state = d.state
    if not A.on(state, "machines"):
        return
    day = d.day
    shared_cap = A.shared_actions(state)
    pol_cap = A.policy_actions(state)
    allowances = {}
    for seat in state["seats"]:
        halls = M.hall_actions_of(state, seat)
        rem = shared_cap - used.get(seat, 0)
        allowances[seat] = ((rem if rem > 0 else 0) + pol_cap + halls, halls)

    queued, reader = _settle_fast(d, allowances, index, shared_meta, compile_cache)

    # Only build a lightweight snapshot if a fixed-list policy actually evaluates expressions!
    need_snap = False
    for _, steps, stop in queued.values():
        if stop and not M._has_program_steps(steps[:stop]):
            for idx_s in range(stop):
                if steps[idx_s][0].strip().lower() not in _NO_SNAPSHOT_VERBS:
                    need_snap = True
                    break
            if need_snap:
                break

    if need_snap:
        snapshot, snap_index = _build_lightweight_snapshot(state, index)
        snap_trader_cache = None if d.collect_events else {}
    else:
        snapshot, snap_index = state, index
        snap_trader_cache = None

    market_up = M._has_monument(state, "market")
    trace_reads = d.collect_events
    seat_budget = M.seat_node_budget(state)

    def econ_cost(verb: str) -> int:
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
        asked = 0
        for pid in m["policy_order"]:
            q = queued.get((seat, pid))
            if q is not None:
                _, qsteps, qstop = q
                if qstop and not M._has_program_steps(qsteps[:qstop]):
                    for idx_s in range(qstop):
                        if econ_cost(qsteps[idx_s][0].strip().lower()):
                            asked += 1
        no_actions = []
        reserves = m["reserves"]

        for pid in m["policy_order"]:
            q = queued.get((seat, pid))
            if q is None:
                continue
            parent_ev, steps, stop = q
            data = parent_ev["data"]
            pub_policy, policy_eid = data["policy"], parent_ev["eid"]
            steps_ok, reason, failed_step = data["steps_ok"], data["reason"], data["failed_step"]
            outflow_val = 0
            first = None
            is_program = stop > 0 and M._has_program_steps(steps[:stop])
            pol_rec = m["policies"][pid]
            sig_owner = pol_rec.get("import_author")

            if not is_program:
                ctx = _make_context(
                    snapshot, seat, m, allowances, reader, snap_index, shared_meta, trace_reads,
                    signal_owner=sig_owner, seat_budget=seat_budget, trader_cache=snap_trader_cache,
                )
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
                        if ctx.nodes_used >= ctx.budget:
                            raise BudgetExceeded(f"exceeded evaluation budget of {ctx.budget} nodes")
                        ctx.nodes_used += 1
                        if step_cost:
                            actions_left -= step_cost
                        eval_args = _eval_action_args_fast(verb, step, ctx)
                        outflow_val += M._exec_policy_action(
                            d, seat, turn, verb, eval_args, pub_policy, policy_eid, reserves,
                            exec_action, exec_list, exec_priority, exec_flag, exec_send, exec_message,
                            exec_post, resolve_seat_fn,
                        )
                        steps_ok += 1
                    except BudgetExceeded as why:
                        m["budget_hit"] = True
                        failed_step, reason = idx, str(why)[:200]
                        break
                    except Exception as why:
                        failed_step, reason = idx, str(why)[:200]
                        first = _got_there_first_fast(d, seat, verb, eval_args, reason)
                        break

                m["nodes_used"] += ctx.nodes_used
                outcome = "applied" if not reason else ("partial" if steps_ok > 0 else "refused")
                if trace_reads:
                    parent_ev["data"].update(
                        outcome=outcome, failed_step=failed_step, reason=reason,
                        allowance_left=actions_left, outflow_value=outflow_val,
                        steps_ok=steps_ok, eval_nodes=data["eval_nodes"] + ctx.nodes_used,
                        reads=data["reads"] + ctx.reads,
                    )
                M._record_policy_history(
                    m, pid, day,
                    {"branch": data["branch"], "outcome": outcome, "reason": reason,
                     "steps_ok": steps_ok, "steps_total": data["steps_total"], "failed_step": failed_step},
                    pol_rec["name"], first,
                )
                continue

            # Program steps: iterative execution against live state
            pkey = (seat, pid, pol_rec["version"], data["branch"], "prog")
            compiled_prog = compile_cache.get(pkey)
            if compiled_prog is None:
                expr_map: dict = {}
                verb_map: dict = {}
                if not trace_reads:
                    _precompile_steps(steps, shared_meta, expr_map, verb_map)
                compiled_prog = (expr_map, verb_map)
                compile_cache[pkey] = compiled_prog
            expr_map, verb_map = compiled_prog

            ctx = FastEvalContext(
                state, seat, index,
                budget=seat_budget - m["nodes_used"],
                actions_left=actions_left,
                hall_actions=hall_extra,
                reserves=reserves,
                read_signal=reader,
                trace_reads=trace_reads,
                vars_dict={},
                signal_owner=sig_owner,
                shared_meta=shared_meta,
            )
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
                        cfn = expr_map.get(id(cond)) if not trace_reads else None
                        cv = cfn(ctx) if cfn is not None else fast_evaluate(cond, ctx)
                        if cv is MISSING:
                            raise EvalError("while condition depends on a missing or broken signal")
                        cond_ok = cv if type(cv) is bool else _check_bool(cv, "while")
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
                cur_top = idx if top_i is None else top_i
                if idx + 1 < len(step_list):
                    frames.append(("seq", step_list, idx + 1, base_path, top_i))
                verb = verb_map.get(id(step))
                if verb is None:
                    verb = step[0].strip().lower()
                if verb in WRITE_OPS:
                    continue
                ctx.actions_left = actions_left
                if ctx.nodes_used >= ctx.budget:
                    step_path = f"{base_path}[{idx}]"
                    m["budget_hit"] = True
                    abort_all_loops("budget", step_path)
                    refusals.append((cur_top, f"exceeded evaluation budget of {ctx.budget} nodes"[:200], None))
                    break
                ctx.nodes_used += 1
                if verb == "let":
                    try:
                        val_expr = step[2]
                        cfn = expr_map.get(id(val_expr)) if not trace_reads else None
                        env[step[1]] = cfn(ctx) if cfn is not None else fast_evaluate(val_expr, ctx)
                    except BudgetExceeded as why:
                        m["budget_hit"] = True
                        abort_all_loops("budget", f"{base_path}[{idx}].let")
                        refusals.append((cur_top, str(why)[:200], None))
                        break
                    except Exception as why:
                        handle_refusal(cur_top, f"{base_path}[{idx}].let", str(why)[:200], None)
                    continue
                if verb == "if":
                    try:
                        cond_expr = step[1]
                        cfn = expr_map.get(id(cond_expr)) if not trace_reads else None
                        cv = cfn(ctx) if cfn is not None else fast_evaluate(cond_expr, ctx)
                        if cv is MISSING:
                            raise EvalError("if condition depends on a missing or broken signal")
                        cond_ok = cv if type(cv) is bool else _check_bool(cv, "if")
                    except BudgetExceeded as why:
                        cpath = f"{base_path}[{idx}].if.cond"
                        m["budget_hit"] = True
                        abort_all_loops("budget", cpath)
                        refusals.append((cur_top, str(why)[:200], None))
                        break
                    except Exception as why:
                        cpath = f"{base_path}[{idx}].if.cond"
                        handle_refusal(cur_top, cpath, str(why)[:200], None)
                        continue
                    if cond_ok:
                        frames.append(("seq", step[2], 0, f"{base_path}[{idx}].if.then", cur_top))
                    elif len(step) == 4:
                        frames.append(("seq", step[3], 0, f"{base_path}[{idx}].if.else", cur_top))
                    continue
                step_path = f"{base_path}[{idx}]"
                if verb == "for":
                    spath = f"{step_path}.for.source"
                    try:
                        ksrc, sstate = _eval_for_source_fast(step[2], ctx)
                    except BudgetExceeded as why:
                        m["budget_hit"] = True
                        abort_all_loops("budget", spath)
                        refusals.append((cur_top, str(why)[:200], None))
                        break
                    except Exception as why:
                        handle_refusal(cur_top, spath, str(why)[:200], None)
                        continue
                    vname = step[1]
                    frames.append((
                        "for_loop", step_path, vname, vname in env, env.get(vname),
                        ksrc, sstate, step[3], 0, cur_top,
                    ))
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
                    eval_args = _eval_action_args_fast(verb, step, ctx)
                    outflow_val += M._exec_policy_action(
                        d, seat, turn, verb, eval_args, pub_policy, policy_eid, reserves,
                        exec_action, exec_list, exec_priority, exec_flag, exec_send, exec_message,
                        exec_post, resolve_seat_fn,
                    )
                    steps_ok += 1
                except BudgetExceeded as why:
                    m["budget_hit"] = True
                    abort_all_loops("budget", step_path)
                    refusals.append((cur_top, str(why)[:200], None))
                    break
                except Exception as why:
                    msg = str(why)[:200]
                    first_seat = _got_there_first_fast(d, seat, verb, eval_args, msg)
                    handle_refusal(cur_top, step_path, msg, first_seat)

            m["nodes_used"] += ctx.nodes_used
            if data["reason"]:
                refusals.append((data["failed_step"], data["reason"], None))
            if refusals:
                failed_step, reason, first = refusals[0]
            outcome = "applied" if not reason else ("partial" if steps_ok > 0 else "refused")
            loops = list(loops_by_path.values())
            if trace_reads:
                update = dict(
                    outcome=outcome, failed_step=failed_step, reason=reason,
                    allowance_left=actions_left, outflow_value=outflow_val,
                    steps_ok=steps_ok, steps_total=steps_attempted,
                    eval_nodes=data["eval_nodes"] + ctx.nodes_used, reads=data["reads"] + ctx.reads,
                )
                if loops:
                    update["loops"] = loops
                parent_ev["data"].update(update)
            hist_entry = {
                "branch": data["branch"], "outcome": outcome, "reason": reason,
                "steps_ok": steps_ok, "steps_total": steps_attempted, "failed_step": failed_step,
            }
            if loops:
                hist_entry["loops"] = loops
            M._record_policy_history(m, pid, day, hist_entry, m["policies"][pid]["name"], first)
            for r_step, r_reason, r_first in refusals[1:]:
                M._note_problem(
                    m, pid, m["policies"][pid]["name"], day,
                    {"outcome": outcome, "reason": r_reason, "failed_step": r_step}, r_first,
                )
        if no_actions:
            m.setdefault("problems", {"groups": [], "budget": []})["budget"].append(
                {"day": day, "policies": no_actions, "asked": asked, "had": had}
            )
