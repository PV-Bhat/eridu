"""Safe, bit-exact expression compiler for pure E-10 machine ASTs.

Compiles pure, guaranteed-non-MISSING E-10 expressions (such as StewardCastle's
chained `count_ge`/`can_afford`/`monument`/`project_needs` policies and dense
Guild Hall `for`-loop conditions) into flat Python functions with:
- Exact pre-order `ctx.nodes_used` metering
- Exact `BudgetExceeded` fallback (delegates to `fast_evaluate` whenever remaining
  budget could be exceeded inside a fused block)
- Exact `INT_BOUND` overflow checking
- Zero per-node dispatch, list allocation, or recursive Python call overhead
"""

from __future__ import annotations

from eridu import machine as M
from eridu import rules as R
from eridu import traders as T

_INT_BOUND = M.INT_BOUND
_MONUMENTS = R.MONUMENTS
_HOUSE_NEEDS = R.HOUSE_NEEDS
_HOUSE_NEEDS_MAX = R.HOUSE_NEEDS[R.HOUSE_MAX_LEVEL]
_GREAT_HOUSE_EQ = R.GREAT_HOUSE_EQUIVALENT

# Pre-computed immutable cost items: {(bt, lvl): ((good, qty), ...)}
_COST_ITEMS: dict[tuple[str, int], tuple[tuple[str, int], ...]] = {}
for _bt in R.ALL_TYPES:
    _top = R.HOUSE_MAX_LEVEL if _bt == "house" else R.MAX_LEVEL
    for _lvl in range(1, _top + 1):
        _COST_ITEMS[(_bt, _lvl)] = tuple(R.cost(_bt, _lvl).items())


def _safe_bound(v: int, op: str) -> int:
    if -_INT_BOUND <= v <= _INT_BOUND:
        return v
    raise M.EvalError(f"{op}: integer overflow ({v})")


def _safe_floordiv(a: int, b: int) -> int:
    if b == 0:
        raise M.EvalError("//: division by zero")
    r = a // b
    if -_INT_BOUND <= r <= _INT_BOUND:
        return r
    raise M.EvalError(f"//: integer overflow ({r})")


def _count_ge_l1(idx, seat: str, bt: str) -> int:
    return idx.count_built.get((seat, bt), 0) + idx.pending_build.get((seat, bt), 0)


def _count_ge_ln(idx, seat: str, bt: str, lvl: int) -> int:
    return idx.count_ge(seat, bt, lvl)


def _can_afford_fast(ctx, items: tuple) -> bool:
    s = ctx.seat_state
    stock = s["stock"]
    res = ctx.reserves
    if res:
        for g, q in items:
            held = s["coin"] if g == "coin" else stock[g]
            if held - int(res.get(g, 0)) < q:
                return False
    else:
        for g, q in items:
            held = s["coin"] if g == "coin" else stock[g]
            if held < q:
                return False
    return True


def _house_need_fast(ctx, g: str) -> int:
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


def _castle_needs_fast(state: dict, g: str, max_lvl: int) -> int:
    castle = state.get("castle")
    if not castle or castle.get("level", 0) >= max_lvl:
        return 0
    rem = castle["bill"].get(g, 0) - castle["delivered"].get(g, 0)
    return rem if rem > 0 else 0


def _monument_fast(state: dict, k: str) -> bool:
    mons = state.get("monuments")
    if not mons:
        return False
    for m in mons["built"]:
        if m["kind"] == k:
            return True
    return False


def _project_needs_fast(state: dict, k: str, g: str) -> int:
    return M._project_needs(state, k, g)


def _project_contributors_fast(state: dict, k: str) -> int:
    mons = state.get("monuments")
    if not mons:
        return 0
    proj = mons["projects"].get(k)
    return len(proj["escrow"]) if proj else 0


def _best_trader_cached(ctx, g: str, record: bool = False):
    cache = ctx.trader_cache
    if cache is not None:
        val = cache.get(g, _MISSING_CACHE)
        if val is not _MISSING_CACHE:
            if record and val is not None:
                ctx.record_read("best_trader", good=g, visit=val)
            return val
    day = ctx.day
    state = ctx.state
    visits = T.all_visits(state)
    best_key = None
    best_vid = None
    for vid, v in visits.items():
        if T.available(v, g, day) > 0:
            price = v["price"][g]
            prem = v.get("premium")
            eff = price + (1 if prem and v["sold"][g] < prem.get(g, 0) else 0)
            key = (-eff, v["close"], M._order_num(vid), vid)
            if best_key is None or key < best_key:
                best_key = key
                best_vid = vid
    if cache is not None:
        cache[g] = best_vid
    if record and best_vid is not None:
        ctx.record_read("best_trader", good=g, visit=best_vid)
    return best_vid


def _best_trader_recorded(ctx, g: str):
    return _best_trader_cached(ctx, g, record=True)


def _trader_price_cached(ctx, g: str) -> int:
    vid = _best_trader_cached(ctx, g)
    if vid is None:
        return 0
    v = T.all_visits(ctx.state)[vid]
    return M._trader_effective_price(v, g)


def _trader_avail_cached(ctx, g: str) -> int:
    vid = _best_trader_cached(ctx, g)
    if vid is None:
        return 0
    v = T.all_visits(ctx.state)[vid]
    return T.available(v, g, ctx.day)


def _first_order_cached(ctx, g: str):
    state = ctx.state
    day = ctx.day
    orders = state["orders"]
    open_oids = getattr(ctx.index, "open_orders", None)
    best_key = None
    best_id = None
    iterable = (orders[oid] for oid in open_oids) if open_oids is not None else orders.values()
    for o in iterable:
        if o["status"] == "open" and o["opened"] < day <= o["deadline"]:
            if o["basket"].get(g, 0) - o["delivered"].get(g, 0) > 0:
                oid = o["id"]
                key = (o["deadline"], int(oid[1:]))
                if best_key is None or key < best_key:
                    best_key = key
                    best_id = oid
    return best_id


def _order_needs_2(ctx, oid, g: str) -> int:
    if oid is None:
        return 0
    o = ctx.state["orders"].get(oid.strip().lower())
    if o is None or o["status"] != "open" or not o["opened"] < ctx.day <= o["deadline"]:
        return 0
    rem = o["basket"].get(g, 0) - o["delivered"].get(g, 0)
    return rem if rem > 0 else 0


_MISSING_CACHE = object()
_GLOBAL_EXPR_CACHE: dict[tuple, object] = {}
_GLOBAL_EXPR_CACHE_MAX = 8192


def _expr_cache_key(expr, shared_meta: tuple) -> tuple:
    _, sw, _, _, castle_on, _ = shared_meta
    return (castle_on, bool(sw.get("guild_halls")), repr(expr))


class _Fallback(Exception):
    pass


def _var_int(env: dict, name: str) -> int:
    v = env.get(name, _MISSING_CACHE)
    if type(v) is int:
        return v
    raise _Fallback()


class _ExprCompiler:
    """Translates a pure E-10 expression AST into Python source code with exact node metering."""

    def __init__(self, vgoods: frozenset, btypes: frozenset, castle_on: bool, castle_max_lvl: int):
        self.vgoods = vgoods
        self.btypes = btypes
        self.castle_on = castle_on
        self.castle_max_lvl = castle_max_lvl
        self.consts: dict[str, object] = {}
        self._cid = 0
        self.uses_var = False

    def _const(self, val) -> str:
        name = f"_c{self._cid}"
        self._cid += 1
        self.consts[name] = val
        return name

    def try_compile_pure(self, node) -> tuple[str, int, str] | None:
        """Compile a side-effect-free, non-MISSING, non-branching subtree.

        Returns `(py_expr, exact_node_count, result_type)` where `result_type` is
        `'int'`, `'bool'`, `'str'`, or `'opt_str'`, or `None` if not pure-compilable.
        """
        t = type(node)
        if t is int:
            return repr(node), 1, "int"
        if t is bool:
            return ("True" if node else "False"), 1, "bool"
        if t is str:
            return repr(node), 1, "str"
        if node is None:
            return "None", 1, "opt_str"
        if t is not list or not node:
            return None

        op = node[0]
        nlen = len(node)

        if op == "count_ge" and nlen == 3 and type(node[1]) is str and type(node[2]) is int:
            bt, lvl = node[1], node[2]
            if bt not in self.btypes:
                return None
            if lvl == 1:
                return f"(_cbuilt.get((_seat, {bt!r}), 0) + _pbuild.get((_seat, {bt!r}), 0))", 3, "int"
            if lvl == 2:
                return (
                    f"(_pupg.get((_seat, {bt!r}, 1), 0) + _clvl.get((_seat, {bt!r}, 2), 0)"
                    f" + _clvl.get((_seat, {bt!r}, 3), 0) + _clvl.get((_seat, {bt!r}, 4), 0))"
                ), 3, "int"
            return f"_idx.count_ge(_seat, {bt!r}, {lvl})", 3, "int"

        if op == "count" and nlen in (2, 3) and type(node[1]) is str:
            bt = node[1]
            if bt not in self.btypes:
                return None
            if nlen == 2:
                return f"_cbuilt.get((_seat, {bt!r}), 0)", 2, "int"
            if type(node[2]) is int:
                return f"_clvl.get((_seat, {bt!r}, {node[2]}), 0)", 3, "int"
            return None

        if op == "pending" and nlen == 2 and type(node[1]) is str and node[1] in self.btypes:
            return f"_idx.pending(_seat, {node[1]!r})", 2, "int"

        if op == "can_afford" and nlen in (2, 3) and type(node[1]) is str:
            bt = node[1]
            if bt not in self.btypes:
                return None
            lvl = node[2] if nlen == 3 else 1
            if type(lvl) is not int:
                return None
            top = R.HOUSE_MAX_LEVEL if (bt == "house" and self.castle_on) else R.MAX_LEVEL
            if not 1 <= lvl <= top:
                return "False", nlen, "bool"
            cname = self._const(_COST_ITEMS[(bt, lvl)])
            return f"_afford(ctx, {cname})", nlen, "bool"

        if op == "stock" and nlen == 2 and type(node[1]) is str and node[1] in self.vgoods:
            g = node[1]
            if g == "coin":
                return '_s["coin"]', 2, "int"
            return f'_stock[{g!r}]', 2, "int"

        if op == "house_need" and nlen == 2 and type(node[1]) is str and node[1] in self.vgoods:
            return f"_hneed(ctx, {node[1]!r})", 2, "int"

        if op == "var" and nlen == 2 and type(node[1]) is str:
            self.uses_var = True
            return f"_vint(_env, {node[1]!r})", 2, "int"

        if nlen == 1:
            if op == "coin":
                return '(_s["coin"] - _s["debt"])', 1, "int"
            if op == "cash":
                return '_s["coin"]', 1, "int"
            if op == "debt":
                return '_s["debt"]', 1, "int"
            if op == "workers":
                return '_s["workers"]', 1, "int"
            if op == "actions_left":
                return "ctx.actions_left", 1, "int"
            if op == "hall_actions":
                return "ctx.hall_actions", 1, "int"
            if op == "building_slots":
                return "_idx.slots_of(_seat)", 1, "int"
            if op == "free_workers":
                return 'max(0, _s["workers"] - _idx.slots_of(_seat))', 1, "int"
            if op == "castle_level":
                return 'int((_st.get("castle") or {}).get("level", 0))', 1, "int"
            if op == "day":
                return "ctx.day", 1, "int"
            if op == "days":
                return "ctx.days", 1, "int"
            if op == "days_left":
                return "(ctx.days - ctx.day)", 1, "int"
            if op == "seat_count":
                return "len(ctx.seats)", 1, "int"
            return None

        if op == "castle_needs" and nlen == 2 and type(node[1]) is str and node[1] in self.vgoods:
            return f"_cneeds(_st, {node[1]!r}, {self.castle_max_lvl})", 2, "int"

        if op == "monument" and nlen == 2 and self.castle_on and type(node[1]) is str:
            k = node[1].strip().lower()
            if k in _MONUMENTS:
                return f"_mon(_st, {k!r})", 2, "bool"
            return None

        if op == "project_needs" and nlen == 3 and self.castle_on and type(node[1]) is str and type(node[2]) is str:
            k, g = node[1].strip().lower(), node[2]
            if k in _MONUMENTS and g in self.vgoods:
                return f"_pneeds(_st, {k!r}, {g!r})", 3, "int"
            return None

        if op == "project_contributors" and nlen == 2 and self.castle_on and type(node[1]) is str:
            k = node[1].strip().lower()
            if k in _MONUMENTS:
                return f"_pcontrib(_st, {k!r})", 2, "int"
            return None

        if op == "best_trader" and nlen == 2 and type(node[1]) is str and node[1] in self.vgoods:
            return f"_btrader(ctx, {node[1]!r})", 2, "opt_str"

        if op == "trader_price" and nlen == 2 and type(node[1]) is str and node[1] in self.vgoods:
            return f"_tprice(ctx, {node[1]!r})", 2, "int"

        if op == "trader_avail" and nlen == 2 and type(node[1]) is str and node[1] in self.vgoods:
            return f"_tavail(ctx, {node[1]!r})", 2, "int"

        if op == "first_order" and nlen == 2 and type(node[1]) is str and node[1] in self.vgoods:
            return f"_forder(ctx, {node[1]!r})", 2, "opt_str"

        if op == "order_needs" and nlen == 3 and type(node[2]) is str and node[2] in self.vgoods:
            c1 = self.try_compile_pure(node[1])
            if c1 is not None and c1[2] in ("str", "opt_str"):
                return f"_oneeds2(ctx, {c1[0]}, {node[2]!r})", 2 + c1[1], "int"
            return None

        if op == "exists" and nlen == 2:
            c1 = self.try_compile_pure(node[1])
            if c1 is not None:
                return f"({c1[0]} is not None)", 1 + c1[1], "bool"
            return None

        if op == "not" and nlen == 2:
            c1 = self.try_compile_pure(node[1])
            if c1 is not None and c1[2] == "bool":
                return f"(not {c1[0]})", 1 + c1[1], "bool"
            return None

        if op in ("<", "<=", ">", ">=") and nlen == 3:
            c1 = self.try_compile_pure(node[1])
            c2 = self.try_compile_pure(node[2])
            if c1 is not None and c2 is not None and c1[2] == "int" and c2[2] == "int":
                return f"({c1[0]} {op} {c2[0]})", 1 + c1[1] + c2[1], "bool"
            return None

        if op in ("==", "!=") and nlen == 3:
            c1 = self.try_compile_pure(node[1])
            c2 = self.try_compile_pure(node[2])
            if c1 is not None and c2 is not None and c1[2] == c2[2] and c1[2] in ("int", "bool", "str"):
                return f"({c1[0]} {op} {c2[0]})", 1 + c1[1] + c2[1], "bool"
            return None

        if op in ("+", "*") and nlen >= 3:
            parts = []
            total_cost = 1
            for i in range(1, nlen):
                ci = self.try_compile_pure(node[i])
                if ci is None or ci[2] != "int":
                    return None
                parts.append(ci[0])
                total_cost += ci[1]
            acc = parts[0]
            for p in parts[1:]:
                acc = f"_bound({acc} {op} {p}, {op!r})"
            return acc, total_cost, "int"

        if op == "-" and nlen == 3:
            c1 = self.try_compile_pure(node[1])
            c2 = self.try_compile_pure(node[2])
            if c1 is not None and c2 is not None and c1[2] == "int" and c2[2] == "int":
                return f"_bound({c1[0]} - {c2[0]}, '-')", 1 + c1[1] + c2[1], "int"
            return None

        if op in ("min", "max") and nlen == 3:
            c1 = self.try_compile_pure(node[1])
            c2 = self.try_compile_pure(node[2])
            if c1 is not None and c2 is not None and c1[2] == "int" and c2[2] == "int":
                return f"{op}({c1[0]}, {c2[0]})", 1 + c1[1] + c2[1], "int"
            return None

        if op == "//" and nlen == 3:
            c1 = self.try_compile_pure(node[1])
            c2 = self.try_compile_pure(node[2])
            if c1 is not None and c2 is not None and c1[2] == "int" and c2[2] == "int":
                return f"_fdiv({c1[0]}, {c2[0]})", 1 + c1[1] + c2[1], "int"
            return None

        return None

    def compile_stmt(self, node, target: str, lines: list[str], indent: str) -> bool:
        """Emit Python statements assigning `node`'s result into `target`, with exact short-circuit metering."""
        pure = self.try_compile_pure(node)
        if pure is not None:
            py_expr, cost, _ = pure
            lines.append(f"{indent}if ctx.nodes_used + {cost} > ctx.budget:")
            lines.append(f"{indent}    return _slow(_root, ctx, ts)")
            lines.append(f"{indent}ctx.nodes_used += {cost}")
            lines.append(f"{indent}{target} = {py_expr}")
            return True

        if type(node) is not list or not node:
            return False

        op = node[0]
        nlen = len(node)

        if op == "and" and nlen >= 2:
            lines.append(f"{indent}if ctx.nodes_used >= ctx.budget:")
            lines.append(f"{indent}    return _slow(_root, ctx, ts)")
            lines.append(f"{indent}ctx.nodes_used += 1")
            lines.append(f"{indent}{target} = True")
            lines.append(f"{indent}while True:")
            bi = indent + "    "
            for i in range(1, nlen):
                sub = node[i]
                pure_sub = self.try_compile_pure(sub)
                if pure_sub is not None and pure_sub[2] == "bool":
                    py_expr, cost, _ = pure_sub
                    lines.append(f"{bi}if ctx.nodes_used + {cost} > ctx.budget:")
                    lines.append(f"{bi}    return _slow(_root, ctx, ts)")
                    lines.append(f"{bi}ctx.nodes_used += {cost}")
                    lines.append(f"{bi}{target} = {py_expr}")
                else:
                    if not self.compile_stmt(sub, target, lines, bi):
                        return False
                if i < nlen - 1:
                    lines.append(f"{bi}if not {target}:")
                    lines.append(f"{bi}    break")
            lines.append(f"{bi}break")
            return True

        if op == "or" and nlen >= 2:
            lines.append(f"{indent}if ctx.nodes_used >= ctx.budget:")
            lines.append(f"{indent}    return _slow(_root, ctx, ts)")
            lines.append(f"{indent}ctx.nodes_used += 1")
            lines.append(f"{indent}{target} = False")
            lines.append(f"{indent}while True:")
            bi = indent + "    "
            for i in range(1, nlen):
                sub = node[i]
                pure_sub = self.try_compile_pure(sub)
                if pure_sub is not None and pure_sub[2] == "bool":
                    py_expr, cost, _ = pure_sub
                    lines.append(f"{bi}if ctx.nodes_used + {cost} > ctx.budget:")
                    lines.append(f"{bi}    return _slow(_root, ctx, ts)")
                    lines.append(f"{bi}ctx.nodes_used += {cost}")
                    lines.append(f"{bi}{target} = {py_expr}")
                else:
                    if not self.compile_stmt(sub, target, lines, bi):
                        return False
                if i < nlen - 1:
                    lines.append(f"{bi}if {target}:")
                    lines.append(f"{bi}    break")
            lines.append(f"{bi}break")
            return True

        if op == "if" and nlen == 4:
            cond_pure = self.try_compile_pure(node[1])
            if cond_pure is None or cond_pure[2] != "bool":
                return False
            lines.append(f"{indent}if ctx.nodes_used + {1 + cond_pure[1]} > ctx.budget:")
            lines.append(f"{indent}    return _slow(_root, ctx, ts)")
            lines.append(f"{indent}ctx.nodes_used += {1 + cond_pure[1]}")
            lines.append(f"{indent}if {cond_pure[0]}:")
            if not self.compile_stmt(node[2], target, lines, indent + "    "):
                return False
            lines.append(f"{indent}else:")
            if not self.compile_stmt(node[3], target, lines, indent + "    "):
                return False
            return True

        return False


def compile_expr(expr, shared_meta: tuple, slow_eval):
    """Compile an E-10 AST into a fast callable `fn(ctx, ts)`, or return `None` if not pure-compilable.

    Shared across all seats and simulation runs via a bounded structural cache (`_GLOBAL_EXPR_CACHE`).
    Note: The compiled function is ONLY invoked when `not ctx.trace_reads` (when `collect_events=False`),
    guaranteeing 100% identical read traces when `collect_events=True`.
    """
    ckey = _expr_cache_key(expr, shared_meta)
    cached = _GLOBAL_EXPR_CACHE.get(ckey, _MISSING_CACHE)
    if cached is not _MISSING_CACHE:
        return cached

    _, sw, vgoods, btypes, castle_on, _ = shared_meta
    castle_max_lvl = R.castle_max_level(sw)
    compiler = _ExprCompiler(vgoods, btypes, castle_on, castle_max_lvl)

    # First check fast single-expression case
    pure = compiler.try_compile_pure(expr)
    if pure is not None:
        py_expr, cost, _ = pure
        if compiler.uses_var:
            src = (
                "def _fn(ctx, ts=None):\n"
                "    _start_nu = ctx.nodes_used\n"
                f"    if _start_nu + {cost} > ctx.budget:\n"
                "        return _slow(_root, ctx, ts)\n"
                "    _idx = ctx.index\n"
                "    _cbuilt = _idx.count_built\n"
                "    _pbuild = _idx.pending_build\n"
                "    _pupg = _idx.pending_upg\n"
                "    _clvl = _idx.count_lvl\n"
                "    _seat = ctx.seat\n"
                "    _s = ctx.seat_state\n"
                "    _stock = _s['stock']\n"
                "    _st = ctx.state\n"
                "    _env = ctx.vars\n"
                "    try:\n"
                f"        _r = {py_expr}\n"
                "    except _Fallback:\n"
                "        return _slow(_root, ctx, ts)\n"
                f"    ctx.nodes_used = _start_nu + {cost}\n"
                "    return _r\n"
            )
        else:
            src = (
                "def _fn(ctx, ts=None):\n"
                f"    if ctx.nodes_used + {cost} > ctx.budget:\n"
                "        return _slow(_root, ctx, ts)\n"
                f"    ctx.nodes_used += {cost}\n"
                "    _idx = ctx.index\n"
                "    _cbuilt = _idx.count_built\n"
                "    _pbuild = _idx.pending_build\n"
                "    _pupg = _idx.pending_upg\n"
                "    _clvl = _idx.count_lvl\n"
                "    _seat = ctx.seat\n"
                "    _s = ctx.seat_state\n"
                "    _stock = _s['stock']\n"
                "    _st = ctx.state\n"
                f"    return {py_expr}\n"
            )
    else:
        body_lines: list[str] = []
        base_ind = "        " if compiler.uses_var else "    "
        if not compiler.compile_stmt(expr, "_res", body_lines, base_ind):
            if len(_GLOBAL_EXPR_CACHE) >= _GLOBAL_EXPR_CACHE_MAX:
                _GLOBAL_EXPR_CACHE.clear()
            _GLOBAL_EXPR_CACHE[ckey] = None
            return None
        # Re-check uses_var because compile_stmt may have set it!
        if compiler.uses_var and base_ind == "    ":
            body_lines = ["    " + ln for ln in body_lines]
        fixed_lines = []
        for line in body_lines:
            if "return _slow(_root, ctx, ts)" in line:
                ind = line[: len(line) - len(line.lstrip())]
                fixed_lines.append(f"{ind}ctx.nodes_used = _start_nu")
                fixed_lines.append(line)
            else:
                fixed_lines.append(line)
        header = [
            "def _fn(ctx, ts=None):",
            "    _idx = ctx.index",
            "    _cbuilt = _idx.count_built",
            "    _pbuild = _idx.pending_build",
            "    _pupg = _idx.pending_upg",
            "    _clvl = _idx.count_lvl",
            "    _seat = ctx.seat",
            "    _s = ctx.seat_state",
            "    _stock = _s['stock']",
            "    _st = ctx.state",
            "    _start_nu = ctx.nodes_used",
        ]
        if compiler.uses_var:
            header.append("    _env = ctx.vars")
            header.append("    try:")
            footer = [
                "        return _res",
                "    except _Fallback:",
                "        ctx.nodes_used = _start_nu",
                "        return _slow(_root, ctx, ts)",
            ]
        else:
            footer = ["    return _res"]
        src = "\n".join(header + fixed_lines + footer) + "\n"

    ns = {
        "_root": expr,
        "_slow": slow_eval,
        "_cge1": _count_ge_l1,
        "_afford": _can_afford_fast,
        "_hneed": _house_need_fast,
        "_cneeds": _castle_needs_fast,
        "_mon": _monument_fast,
        "_pneeds": _project_needs_fast,
        "_pcontrib": _project_contributors_fast,
        "_btrader": _best_trader_recorded,
        "_tprice": _trader_price_cached,
        "_tavail": _trader_avail_cached,
        "_forder": _first_order_cached,
        "_oneeds2": _order_needs_2,
        "_bound": _safe_bound,
        "_fdiv": _safe_floordiv,
        "_vint": _var_int,
        "_Fallback": _Fallback,
        **compiler.consts,
    }
    exec(compile(src, "<fast_sim_expr>", "exec"), ns)
    fn = ns["_fn"]
    if len(_GLOBAL_EXPR_CACHE) >= _GLOBAL_EXPR_CACHE_MAX:
        _GLOBAL_EXPR_CACHE.clear()
    _GLOBAL_EXPR_CACHE[ckey] = fn
    return fn
