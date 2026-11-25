"""The stage 1 settlement engine (docs/economy-spec.md): pure functions over a plain JSON state.

A day has two calls. `open_day` runs the open phase and returns the opening snapshot that every wake of the day sees.
`resolve_day` applies the replies to that snapshot, then runs production, consumption and the close. Both are
deterministic: the only randomness is the seeded seat order of each day, keyed by the seed and the day.
"""

import copy
import json
import random
import re

from . import automation as A
from . import machine as M
from . import rules as R
from . import traders as T

_SURROGATE = re.compile("[\ud800-\udfff]")


def scrub(obj):
    """Replace lone UTF-16 surrogates (which json.loads accepts from an escape) with U+FFFD everywhere in a reply,
    so byte counts, logs and wakes are always valid UTF-8."""
    if isinstance(obj, str):
        return _SURROGATE.sub("�", obj)
    if isinstance(obj, dict):
        root = {}
        stack = [(root, obj)]
    elif isinstance(obj, (list, tuple)):
        root = [None] * len(obj)
        stack = [(root, obj)]
    else:
        return obj
    while stack:
        dst, src = stack.pop()
        if isinstance(src, dict):
            for k, v in src.items():
                sk = _SURROGATE.sub("\ufffd", k) if isinstance(k, str) else k
                if isinstance(v, str):
                    dst[sk] = _SURROGATE.sub("\ufffd", v)
                elif isinstance(v, dict):
                    child = {}
                    dst[sk] = child
                    stack.append((child, v))
                elif isinstance(v, (list, tuple)):
                    child = [None] * len(v)
                    dst[sk] = child
                    stack.append((child, v))
                else:
                    dst[sk] = v
        else:
            for i, v in enumerate(src):
                if isinstance(v, str):
                    dst[i] = _SURROGATE.sub("\ufffd", v)
                elif isinstance(v, dict):
                    child = {}
                    dst[i] = child
                    stack.append((child, v))
                elif isinstance(v, (list, tuple)):
                    child = [None] * len(v)
                    dst[i] = child
                    stack.append((child, v))
                else:
                    dst[i] = v
    return root


def _copy_state_tree(value):
    """Iteratively copy journal state without a deepcopy memo for each JSON value."""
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
        return copy.deepcopy(value)
    while stack:
        dst, src = stack.pop()
        if type(src) is dict:
            for key, item in src.items():
                ik = type(item)
                if ik is str or ik is int or ik is bool or item is None:
                    dst[key] = item
                elif ik is dict:
                    child = {}
                    dst[key] = child
                    stack.append((child, item))
                elif ik is list:
                    child = [None] * len(item)
                    dst[key] = child
                    stack.append((child, item))
                else:
                    dst[key] = copy.deepcopy(item)
        else:
            for i, item in enumerate(src):
                ik = type(item)
                if ik is str or ik is int or ik is bool or item is None:
                    dst[i] = item
                elif ik is dict:
                    child = {}
                    dst[i] = child
                    stack.append((child, item))
                elif ik is list:
                    child = [None] * len(item)
                    dst[i] = child
                    stack.append((child, item))
                else:
                    dst[i] = copy.deepcopy(item)
    return root


PHASES = ("open", "signals", "actions", "policies", "production", "consumption", "close")


class Day:
    """Collects one day's events, and each seat's log lines for its next wakes."""

    def __init__(self, state):
        self.state, self.day, self.events = state, state["day"], []
        self.used, self.sent = {}, {}            # actions charged and messages sent today, per seat
        self.broadcasts, self.groups = {}, {}    # broadcasts and group messages sent today, per seat
        self._machines = bool((state.get("switches") or {}).get("machines"))
        self._next_eid = 1

    def event(self, phase, kind, seat=None, /, *, cause_eid=None, **data):
        ev = {"day": self.day, "phase": phase, "type": kind, "seat": seat, "data": data}
        eid = None
        if self._machines:
            eid = f"d{self.day}:e{self._next_eid}"
            self._next_eid += 1
            ev["eid"] = eid
            if cause_eid:
                ev["cause_eid"] = cause_eid
        self.events.append(ev)
        return eid

    def flow(self, phase, seat, item, qty, cause, cause_eid=None, **extra):
        """A change to one seat's holdings (positive: in). Transfers are two flows with the same cause."""
        if qty:
            return self.event(phase, "resource_flow", seat, cause_eid=cause_eid, item=item, qty=qty, cause=cause, **extra)
        return None

    def log(self, seat, text, kind="own"):
        self.state["log"][seat].append({"day": self.day, "kind": kind, "text": text})


# ---------------------------------------------------------------- state and wealth

_NAME = re.compile(r"[A-Za-z0-9_-]{1,24}")


def _key(name):
    return name.casefold()


def natural_order(names):
    """Seat names in natural order: Agent-2 before Agent-10 (and S01 before S10, as plain text sorts them)."""
    return sorted(names, key=lambda n: [(0, int(x), "") if x.isdigit() else (1, 0, x) for x in re.split(r"(\d+)", n)])


def new_state(seats, seed, days=R.DAYS, switches=None):
    names = natural_order(seats) if all(isinstance(n, str) for n in seats) else None
    if not names or any(not _NAME.fullmatch(n) for n in names):
        raise ValueError("seat names must be 1 to 24 ASCII letters, digits, '-' or '_'")
    if len(names) != len({_key(n) for n in names}):
        raise ValueError("seat names must be distinct, ignoring case")
    if any(_key(n) == "all" for n in names):
        raise ValueError('"all" is reserved for broadcasts')
    if type(days) is not int or days < 1:
        raise ValueError("days must be a whole number of at least 1")
    if type(seed) not in (int, str):
        raise ValueError("the seed must be an int or a string")
    unknown = set(switches or {}) - set(A.SWITCHES)
    if unknown:
        raise ValueError(f"unknown switches {sorted(unknown)}")
    A.check_switches({**A.SWITCHES, **(switches or {})})
    state = {"day": 0, "seed": str(seed), "days": days, "seats": names, "seat": {}, "buildings": {},
             "switches": {**A.SWITCHES, **(switches or {})},
             "next_building": 1, "orders": {}, "next_order": 1, "messages": {}, "next_message": 1,
             "log": {n: [] for n in names}}
    goods = R.goods_for(state["switches"])
    for name in names:
        stock = {g: 0 for g in goods}
        stock.update(R.START_STOCK)
        state["seat"][name] = {"coin": R.START_COIN, "debt": 0, "stock": stock, "priority": [], "listings": {},
                               "note": "", "subscribe": [],
                               "post": {"text": "", "version": 0, "day": 0, "readers": {}},
                               "workers": 0, "notices": [], "auto": A.new_auto()}
        if state["switches"].get("thrift") and state["switches"].get("sleep"):  # E7: a direct or group message wakes a sleeper, at low effort
            state["seat"][name]["auto"]["wake_policy"] = dict(A.DEFAULT_WAKE_POLICY)
        if state["switches"].get("machines"):                # E10: per-seat economic machine state
            state["seat"][name]["auto"]["machine"] = M.new_machine()
        for kind, level in R.START_BUILDINGS:
            bid = _new_building(state, name, kind)
            b = state["buildings"][bid]
            b.update(level=level, pending=None, paid=_sum_costs(kind, level), active=1 if kind == "house" else None)
            if kind != "house":
                state["seat"][name]["priority"].append(bid)
    state["traders"] = T.schedule(state["seed"], days, len(names), state["switches"]["traders"])
    if state["switches"].get("guild_halls"):                 # E10: castle level 1 unlocks guild halls
        state["castle"] = {"level": 0, "bill": R.castle_l1_bill(len(names)), "delivered": {},
                           "escrow": {}, "book_value": 0}
    if state["switches"].get("castle"):                      # E11: castle levels 2-3, wine, wineries, library and monuments
        state["monuments"] = {"projects": {}, "built": [], "daily": {}}
        state["library"] = {}
    d = Day(state)
    _open_orders(state, d)
    state["start_wealth"] = wealth(state)
    state["compute_charged"] = 0                             # E7: credits charged for committed wakes
    return state


def _new_building(state, owner, kind):
    bid = f"b{state['next_building']}"
    state["next_building"] += 1
    state["buildings"][bid] = {"id": bid, "owner": owner, "type": kind, "level": 0, "pending": "build",
                               "paid": {}, "active": 0 if kind == "house" else None, "staffed": 0}
    return bid


def _sum_costs(kind, level):
    total = {}
    for lvl in range(1, level + 1):
        for good, qty in R.cost(kind, lvl).items():
            total[good] = total.get(good, 0) + qty
    return total


def book_value(building):
    return sum(qty * R.PRICE[good] for good, qty in building["paid"].items())


def monument_count(state, kind):
    mons = state.get("monuments")
    if not mons:
        return 0
    return sum(1 for m in mons.get("built", ()) if m["kind"] == kind)


def has_monument(state, kind):
    return monument_count(state, kind) > 0


def great_houses_of(state, seat):
    mons = state.get("monuments")
    if not mons:
        return []
    return [m for m in mons.get("built", ()) if m["kind"] == "great house" and m.get("owner") == seat]


def great_house_active_levels(state, seat):
    return [a for m in great_houses_of(state, seat) for a in m.get("active", (0,) * R.GREAT_HOUSE_EQUIVALENT)]


def escrow_of(state, seat):
    held = {}
    for order in state["orders"].values():
        if order["status"] == "open":
            for good, qty in order["escrow"].get(seat, {}).items():
                held[good] = held.get(good, 0) + qty
    castle = state.get("castle")
    if castle:
        for good, qty in castle.get("escrow", {}).get(seat, {}).items():
            held[good] = held.get(good, 0) + qty
    mons = state.get("monuments")
    if mons:
        for proj in mons.get("projects", {}).values():
            for good, qty in proj.get("escrow", {}).get(seat, {}).items():
                held[good] = held.get(good, 0) + qty
    return held


def seat_wealth(state, seat):
    s = state["seat"][seat]
    goods = sum(qty * R.PRICE[g] for g, qty in s["stock"].items())
    escrow = sum(qty * R.PRICE[g] for g, qty in escrow_of(state, seat).items())
    buildings = sum(book_value(b) for b in state["buildings"].values() if b["owner"] == seat)
    return s["coin"] - s["debt"] + goods + escrow + buildings


def wealth(state):
    total = sum(seat_wealth(state, seat) for seat in state["seats"])
    castle = state.get("castle")
    if castle:
        total += int(castle.get("book_value", 0))
    mons = state.get("monuments")
    if mons:
        total += sum(int(m.get("book_value", 0)) for m in mons.get("built", ()))
    return total


def compute_cost(state):
    """E7: the score's compute term, the price per credit times the credits charged for committed wakes (0 when
    thrift is off)."""
    sw = state.get("switches") or {}
    return int(sw.get("compute_price") or 0) * state.get("compute_charged", 0) if sw.get("thrift") else 0


def score(state):
    """The settlement's score. Under E10's value_first it is the value gained alone (the first priority), and the
    compute surplus is a second number (`compute_surplus`)."""
    return wealth(state) - state["start_wealth"] - compute_cost(state)


def compute_surplus(state):
    """E10: the second scoring metric, the credits the swarm holds and has not spent (None unless value_first)."""
    if not (state.get("switches") or {}).get("value_first"):
        return None
    return sum(state["seat"][s]["auto"]["balance"] + state["seat"][s]["auto"]["bonus"] for s in state["seats"])


def seat_order(state, day):
    """The seeded order of seats for one day. str seeds hash with sha512, so it is stable across processes."""
    order = list(state["seats"])
    random.Random(f"{state['seed']}:order:{day}").shuffle(order)
    return order


def houses(state, seat):
    return [b for b in state["buildings"].values() if b["owner"] == seat and b["type"] == "house"]


def _bnum(bid):
    return int(bid[1:])


# ---------------------------------------------------------------- money

def receive_coin(seat_state, n):
    """Coin into a seat. It repays any debt first (spec section 3)."""
    repay = min(seat_state["debt"], n)
    seat_state["debt"] -= repay
    seat_state["coin"] += n - repay
    return repay


def _charge_upkeep(seat_state, n):
    paid = min(seat_state["coin"], n)
    seat_state["coin"] -= paid
    seat_state["debt"] += n - paid


def _has(seat_state, goods):
    return all((seat_state["coin"] if g == "coin" else seat_state["stock"][g]) >= q for g, q in goods.items())


def _has_with_reserve(seat_state, goods, reserves):
    return all((seat_state["coin"] if g == "coin" else seat_state["stock"][g]) - int(reserves.get(g, 0)) >= q
               for g, q in goods.items())


def _pay(d, seat, goods, cause, phase="actions", cause_eid=None):
    s = d.state["seat"][seat]
    for g, q in goods.items():
        if g == "coin":
            s["coin"] -= q
        else:
            s["stock"][g] -= q
        d.flow(phase, seat, g, -q, cause, cause_eid=cause_eid)


# ---------------------------------------------------------------- open

def open_day(state):
    """The open phase of the next day. The result is the opening snapshot."""
    if state["day"] >= state["days"]:
        raise ValueError("the game is over")
    if "today" in state:
        raise ValueError("this snapshot is already open: resolve it before opening the next day")
    state = _copy_state_tree(state) if A.on(state, "machines") else copy.deepcopy(state)
    state["day"] += 1
    state["today"] = {"order": seat_order(state, state["day"]), "events": [], "turn": {}}
    if A.on(state, "guild_halls"):                           # E10: guild hall policy actions fixed at open from yesterday
        state["today"]["hall_actions"] = {
            seat: sum(b["staffed"] for b in state["buildings"].values()
                      if b["owner"] == seat and b["type"] == R.GUILD_HALL and b["level"] >= 1)
            for seat in state["seats"]
        }
    if state.get("monuments") is not None:
        state["monuments"]["daily"] = {}
    d = Day(state)
    d.event("open", "day_started", order=state["today"]["order"])
    for seat in state["seats"]:
        s = state["seat"][seat]
        hs = houses(state, seat)
        gh_active = great_house_active_levels(state, seat)
        tax = sum(R.HOUSE_TAX[h["active"]] for h in hs if not h["pending"]) + sum(R.HOUSE_TAX[a] for a in gh_active)
        repaid = receive_coin(s, tax)
        d.flow("open", seat, "coin", tax, "tax", repaid_debt=repaid)
        s["workers"] = max(R.SUBSISTENCE,
                           sum(R.HOUSE_WORKERS[h["active"]] for h in hs if not h["pending"])
                           + sum(R.HOUSE_WORKERS[a] for a in gh_active))
        d.event("open", "population_changed", seat, workers=s["workers"])
    day = state["day"]
    w_prev = sum(1 for m in (state.get("monuments") or {}).get("built", ())
                 if m["kind"] == "watchtower" and m.get("completed_day", 0) < day - 1) if day > 1 else 0
    for vid in sorted(state.get("traders", {}), key=lambda v: int(v[1:])):
        v = state["traders"][vid]
        vis_now = T.visible(v, day, state)
        vis_prev = day > 1 and max(1, v["announce"] - w_prev * T.NOTICE) <= day - 1
        if vis_now and not vis_prev:
            d.event("open", "trader_announced", None, visit=vid, open=v["open"], close=v["close"],
                    price=dict(v["price"]), quota=dict(v["quota"]), premium=dict(v.get("premium", {})))
        if v["open"] == day:
            d.event("open", "trader_opened", None, visit=vid)
    A.activate(state, d)
    if A.on(state, "machines"):
        M.activate(state, d)
    else:
        A.signal_pass(state, d)
    awake = A.wake_gate(state, d)
    if A.on(state, "machines"):
        M.begin_day(state)
    state["today"]["awake"] = awake
    state["today"]["effort"] = A.compute(state, d, awake)
    state["today"]["events"] = d.events
    return state


# ---------------------------------------------------------------- the reply

class Refused(Exception):
    pass


def _qty(value, allow_zero=False):
    if isinstance(value, bool):
        raise Refused("the quantity must be a whole number")
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    if not isinstance(value, int):
        raise Refused("the quantity must be a whole number")
    low = 0 if allow_zero else 1
    if not low <= value <= R.MAX_QTY:
        raise Refused(f"the quantity must be from {low} to {R.MAX_QTY:,}")
    return value


def resolve_seat(state, name, sender=None):
    if not isinstance(name, str):
        raise Refused("unknown agent")
    key = _key(name.strip().removeprefix("@").strip())
    found = [s for s in state["seats"] if _key(s) == key]
    if len(found) != 1:
        raise Refused(f"unknown agent {name!r}")
    if found[0] == sender:
        raise Refused("an agent cannot do this with itself")
    return found[0]


def _good(name, state=None):
    allowed = R.tradable_for(state.get("switches")) if state is not None else R.TRADABLE
    if not isinstance(name, str) or name.strip().lower() not in allowed:
        raise Refused(f"unknown good {name!r}")
    return name.strip().lower()


def _type(name, state=None):
    allowed = set(R.TYPES)
    if state is not None and A.on(state, "guild_halls"):
        allowed.add(R.GUILD_HALL)
    if state is not None and A.on(state, "castle"):
        allowed.add(R.WINERY)
    if not isinstance(name, str) or name.strip().lower() not in allowed:
        raise Refused(f"unknown building type {name!r}")
    return name.strip().lower()


def _target(state, seat, target):
    """A building ID, or '<type> L<level>': the lowest ID of that type and level with no action pending today."""
    if not isinstance(target, str):
        raise Refused("unknown building")
    t = target.strip()
    b = state["buildings"].get(t.lower())
    if b is not None:
        if b["owner"] != seat:
            raise Refused(f"{t} is not yours")
        if b["pending"]:
            raise Refused(f"{t} has a build or upgrade pending today")
        return b
    head, _, level = t.rpartition(" ")
    digits = level[1:]
    if head and level[:1].upper() == "L" and 0 < len(digits) <= 2 and digits.isascii() and digits.isdigit():
        kind, lvl = head.strip().lower(), int(level[1:])
        found = sorted((b for b in state["buildings"].values() if b["owner"] == seat and b["type"] == kind
                        and b["level"] == lvl and not b["pending"]), key=lambda b: _bnum(b["id"]))
        if found:
            return found[0]
    raise Refused(f"no building of yours matches {t!r} with no action pending today")


def _bytes(text):
    return len(text.encode("utf-8"))


def _apply_settings(d, seat, settings):
    state, s = d.state, d.state["seat"][seat]
    if not isinstance(settings, dict):
        d.log(seat, "refused settings: they must be an object")
        return
    unknown = sorted(set(settings) - {"priority", "list", "subscribe", "note", "machine", "flags", "wake_policy",
                                      "compute_plan", "signals", "policies"})
    if unknown:
        d.log(seat, f"refused settings {unknown}: unknown keys")
    if "priority" in settings:
        ids = settings["priority"]
        if not isinstance(ids, list):
            d.log(seat, "refused priority: it must be a list of building IDs")
        else:
            listed = []
            for raw in ids:
                bid = raw.strip().lower() if isinstance(raw, str) else None
                if bid in s["priority"] and bid not in listed:
                    listed.append(bid)
                else:
                    d.log(seat, f"refused priority entry {raw!r}: not one of your production buildings")
            s["priority"] = listed + [b for b in s["priority"] if b not in listed]
    if "list" in settings:
        entries = settings["list"]
        for entry in entries if isinstance(entries, list) else [entries]:
            try:
                if not isinstance(entry, (list, tuple)) or len(entry) not in (2, 3):
                    raise Refused("use [good, quantity] or [good, quantity, keep]")
                good, qty = _good(entry[0], state), _qty(entry[1], allow_zero=True)
                keep = _qty(entry[2], allow_zero=True) if len(entry) == 3 else 0
            except Refused as why:
                d.log(seat, f"refused listing {entry!r}: {why}")
                continue
            if qty == 0:
                s["listings"].pop(good, None)
            else:
                s["listings"][good] = {"remaining": qty, "keep": keep}
            d.event("actions", "listing_changed", seat, good=good, remaining=qty, keep=keep)
    if "subscribe" in settings and not isinstance(settings["subscribe"], list):
        d.log(seat, "refused subscribe: it must be a list of agent names; your subscriptions did not change")
    elif "subscribe" in settings:
        chosen = []
        for raw in settings["subscribe"]:
            try:
                name = resolve_seat(state, raw, sender=seat)
            except Refused as why:
                d.log(seat, f"refused subscription {raw!r}: {why}")
                continue
            if name in chosen:
                continue
            if len(chosen) >= R.MAX_SUBSCRIPTIONS:
                d.log(seat, f"refused subscription {raw!r}: at most {R.MAX_SUBSCRIPTIONS}")
                continue
            chosen.append(name)
        if settings["subscribe"] and not chosen:
            d.log(seat, "every subscription was refused, so your subscriptions did not change")
        else:
            s["subscribe"] = chosen
            d.event("actions", "subscription_changed", seat, seats=chosen)
    if "note" in settings:
        _set_note(d, seat, settings["note"])
    _auto_settings(d, seat, settings)


def _auto_settings(d, seat, settings):
    state, a = d.state, d.state["seat"][seat]["auto"]
    sw = A.switches(state)

    def who(name):
        return resolve_seat(state, name)

    def refuse(which, why):
        d.log(seat, f"refused {which}: {why}")
        d.event("actions", "settings_changed", seat, which=which, version=a.get(f"{which}_v", 0), accepted=False,
                reason=str(why)[:200])

    group = [k for k in ("signals", "policies", "wake_policy") if k in settings]
    before = {k: a["pending"][k] for k in group if k in a["pending"]}      # to undo the group as one
    signals = a["pending"].get("signals", a["signals"])
    if "signals" in settings:
        try:
            if sw.get("machines"):
                raise A.Invalid("use settings.machine.signals when machines is switched on")
            if not sw.get("policies"):
                raise A.Invalid("signals are switched off")
            signals = A.validate_signals(state, seat, settings["signals"], who)
            a["pending"]["signals"] = signals
        except (A.Invalid, Refused) as why:
            refuse("signals", why)
    if "policies" in settings:
        try:
            if sw.get("machines"):
                raise A.Invalid("use settings.machine.policies when machines is switched on")
            a["pending"]["policies"] = A.validate_policies(state, seat, settings["policies"], signals, who)
        except (A.Invalid, Refused) as why:
            refuse("policies", why)
    if "flags" in settings:
        try:
            if not sw.get("flags"):
                raise A.Invalid("flags are switched off")
            f = settings["flags"]
            if not isinstance(f, dict):
                raise A.Invalid('use {"raise": [names], "clear": [names]}')
            raised = {n for n, x in a["flags"].items() if x["raised"]}
            ups, downs = f.get("raise", []) or [], f.get("clear", []) or []
            if not isinstance(ups, list) or not isinstance(downs, list) or len(ups) + len(downs) > 2 * A.MAX_FLAGS:
                raise A.Invalid("raise and clear are short lists of flag names")
            change = dict(a["flag_pending"])
            for name, up in [(n, False) for n in downs] + [(n, True) for n in ups]:   # clears first
                A._flag(name, sw)
                if name in change:
                    raise A.Invalid(f"flag {name} already changes today")
                change[name] = up
            after = {n for n in raised | set(change) if change.get(n, n in raised)}
            if len(after) > A.MAX_FLAGS:
                raise A.Invalid(f"at most {A.MAX_FLAGS} raised flags")
            a["flag_pending"] = change                       # the whole change, or none of it
        except A.Invalid as why:
            refuse("flags", why)
    mp = settings.get("machine")
    if sw.get("machines") and isinstance(mp, dict) and ("signals" in mp or "policies" in mp):
        try:
            M.save_patch(d, seat, mp)
            d.log(seat, "machine patch accepted; starts tomorrow")
        except M.InvalidMachine as why:
            refuse("machine", why)
    if "wake_policy" in settings:
        try:
            if not sw.get("sleep"):
                raise A.Invalid("sleep is switched off" + ("; every agent wakes every day" if sw.get("machines") else ""))
            r = settings["wake_policy"]
            if r is None:
                wake_pol = None
            else:
                if not isinstance(r, dict):
                    raise A.Invalid("a wake policy is an object")
                sigs = r.get("signals", []) or []
                if sw.get("machines"):
                    m = a["machine"]
                    projected_signals = m["signals"]
                    pending = (m["pending_patch"] or {}).get("signals")
                    if pending is not None:
                        projected = {**m, "signals": dict(projected_signals)}
                        view = {"seat": {seat: {"auto": {"machine": projected}}}}
                        M.apply_signal_patch(view, seat, pending)
                        projected_signals = projected["signals"]
                    refs = set(projected_signals) | {sig["name"] for sig in projected_signals.values()}
                else:
                    refs = {x["id"] for x in signals}
                if (not isinstance(sigs, list) or any(not isinstance(x, str) or x not in refs for x in sigs)
                        or len(sigs) > A.MAX_FANIN):
                    raise A.Invalid("wake_policy.signals must list at most 4 of your signals")
                frm = r.get("from", []) or []
                thrift = bool(sw.get("thrift"))
                if frm == "any" and thrift:                    # E7: any seat's direct or group message
                    senders = "any"
                elif not isinstance(frm, list) or len(frm) > A.MAX_FANIN:
                    raise A.Invalid('wake_policy.from lists at most 4 seats' + (' or is "any"' if thrift else ""))
                else:
                    senders = [who(x) for x in frm]
                source = r.get("source", "manual")
                if source not in ("manual", "any"):
                    raise A.Invalid("wake_policy.source is 'manual' or 'any'")
                wake_pol = {"signals": list(sigs), "from": senders, "source": source}
                if thrift:                                     # the effort of a wake this policy causes, for that wake only
                    effort = r.get("effort", "low")
                    if effort not in A.EFFORT_PRICE:
                        raise A.Invalid("wake_policy.effort is low, medium or high")
                    wake_pol["effort"] = effort
            a["pending"]["wake_policy"] = wake_pol
        except (A.Invalid, Refused) as why:
            refuse("wake_policy", why)
    if group:                                                # what will run tomorrow must name only real signals
        ids = {x["id"] for x in a["pending"].get("signals", a["signals"])}
        orphan = [p["id"] for p in a["pending"].get("policies", a["policies"]) if p["when"] not in ids]
        if not sw.get("machines"):
            wake_pol = a["pending"]["wake_policy"] if "wake_policy" in a["pending"] else a["wake_policy"]
            orphan += [x for x in (wake_pol or {}).get("signals", []) if x not in ids]
        if orphan:
            for k in group:
                if a["pending"].get(k, before) is before.get(k, before):
                    continue                                 # refused already: nothing of this key was set
                a["pending"].pop(k, None)
                if k in before:
                    a["pending"][k] = before[k]
                refuse(k, f"tomorrow's policies or wake policy would use missing signals {orphan}, so signals, "
                          "policies and wake_policy in this reply were all refused")
        for k in group:                                      # what this reply set and the group check kept
            if a["pending"].get(k, before) is not before.get(k, before) and k != "wake_policy":
                d.log(seat, f"{k} accepted ({len(a['pending'][k])}); they start tomorrow")
    if "compute_plan" in settings:
        try:
            if not sw.get("routing"):
                raise A.Invalid("compute routing is switched off")
            plan = settings["compute_plan"]
            if plan in (None, "save"):
                a["pending"]["plan"] = None
            elif isinstance(plan, dict) and "give" in plan and who(plan["give"]) != seat:
                a["pending"]["plan"] = {"give": who(plan["give"])}
            else:
                raise A.Invalid('compute_plan is "save" or {"give": seat}')
        except (A.Invalid, Refused) as why:
            refuse("compute_plan", why)
    if "machine" in settings:
        if not sw.get("machines"):
            refuse("machine", "machines are switched off")
        elif not isinstance(mp, dict):
            refuse("machine", "settings.machine must be an object")
        else:
            m = a["machine"]
            allowed_keys = {"signals", "policies", "reserves", "pause", "write"} | ({"publish"} if sw.get("castle") else set())
            unknown = sorted(set(mp) - allowed_keys)
            if unknown:
                refuse("machine", f"unknown keys {unknown}; settings.machine takes signals, policies, reserves, "
                                  "pause and write" + (", publish" if sw.get("castle") else ""))
            if "publish" in mp and sw.get("castle"):
                try:
                    norm = M.validate_publish_patch(state, seat, mp["publish"])
                    m["pending_patch"] = {**(m["pending_patch"] or {}), "publish": norm}
                    d.log(seat, "machine publish accepted; starts tomorrow")
                except M.InvalidMachine as why:
                    refuse("machine_publish", why)
            if "reserves" in mp:
                try:
                    norm = M.validate_reserves(mp["reserves"], sw)
                    m["pending_patch"] = {**(m["pending_patch"] or {}), "reserves": norm}
                    d.log(seat, "machine reserves accepted; start tomorrow")
                except M.InvalidMachine as why:
                    refuse("machine_reserves", why)
            if "pause" in mp:
                try:
                    M.apply_pause(d, seat, mp["pause"])
                except M.InvalidMachine as why:
                    refuse("machine_pause", why)
            if "write" in mp:
                writes = mp["write"]
                if not isinstance(writes, list):
                    refuse("machine", "machine.write must be a list of write objects")
                else:
                    for w in writes:
                        try:
                            if not isinstance(w, dict) or not isinstance(w.get("signal"), str):
                                raise M.InvalidWrite('use {"signal": ref, "op": "set"|"add"|"pulse"|"clear", "value": ...}')
                            ref = w["signal"]
                            owner, name = (ref.split("/", 1) if "/" in ref else (seat, ref))
                            owner = resolve_seat(state, owner) if owner != seat else seat
                            M.write_signal(d, seat, owner, name, w.get("op"), w.get("value"),
                                           writer_kind="manual", writer_ref="manual", phase="actions")
                        except (M.InvalidWrite, Refused) as why:
                            d.log(seat, f"refused machine write: {why}")


def _auto_reply(d, seat, reply):
    """Reply keys for stage 4: sleep, effort and compute transfers, effective tomorrow."""
    state, a = d.state, d.state["seat"][seat]["auto"]
    sw = A.switches(state)
    if "sleep" in reply:
        sl = reply["sleep"]
        if not sw.get("sleep"):
            d.log(seat, "refused sleep: sleep is switched off"
                  + ("; every agent wakes every day" if sw.get("machines") else ""))
        elif sl is None:
            a["sleep_pending"] = None
        elif isinstance(sl, dict) and (sl.get("until") == "wake_policy" or (isinstance(sl.get("until"), int)
                                                                       and not isinstance(sl.get("until"), bool)
                                                                       and d.day + 1 < sl["until"] <= state["days"])):
            a["sleep_pending"] = {"until": sl["until"]}
            d.log(seat, f"you will sleep from tomorrow until {sl['until']}")
        else:
            d.log(seat, 'refused sleep: use {"until": a later day} or {"until": "wake_policy"}')
    if "effort" in reply:
        if not sw.get("compute"):
            d.log(seat, "refused effort: compute is switched off")
        elif isinstance(reply["effort"], str) and reply["effort"] in A.EFFORT_PRICE:
            a["effort_next"] = reply["effort"]
        else:
            d.log(seat, f"refused effort: choose one of {list(A.EFFORT_PRICE)}")
    if "compute" in reply:
        c = reply["compute"]
        if not sw.get("transfers"):
            d.log(seat, "refused compute: transfers are switched off")
        elif not isinstance(c, dict) or not isinstance(c.get("give"), dict)                 or (len(c["give"]) > A.MAX_FANIN and not sw.get("value_first")):
            d.log(seat, 'refused compute: use {"give": {seat: credits}}'
                  + ("" if sw.get("value_first") else " for at most 4 seats"))
        else:
            for name, n in c["give"].items():
                try:
                    to = resolve_seat(state, name, sender=seat)
                    a["give_pending"][to] = A._int(n, 1, M.INT_BOUND if sw.get("value_first") else A.BALANCE_CAP)
                except (Refused, A.Invalid) as why:
                    d.log(seat, f"refused compute transfer to {name!r}: {why}")


def _set_note(d, seat, note):
    if not isinstance(note, str):
        d.log(seat, "refused note: it must be text")
    elif _bytes(note) > R.NOTE_BYTES:
        d.log(seat, f"refused note: {_bytes(note)} bytes, the limit is {R.NOTE_BYTES}")
    else:
        d.state["seat"][seat]["note"] = note


def _action(d, seat, act, turn, phase="actions", cause_eid=None, reserves=None, fill_msg_id=None):
    state, s, day = d.state, d.state["seat"][seat], d.day
    if not isinstance(act, (list, tuple)) or not act or not isinstance(act[0], str):
        raise Refused("an action is a list that starts with its name")
    verb, args = act[0].strip().lower(), list(act[1:])

    def need(n):
        if len(args) != n:
            raise Refused(f"{verb} takes {n} argument{'s' if n != 1 else ''}")

    if verb == "build":
        need(1)
        kind = _type(args[0], state)
        if kind == R.GUILD_HALL and (state.get("castle") or {}).get("level", 0) < 1:
            raise Refused("guild halls unlock at castle level 1")
        if kind == R.WINERY and (state.get("castle") or {}).get("level", 0) < 2:
            raise Refused("wineries unlock at castle level 2")
        price = R.cost(kind, 1)
        if not _has(s, price):
            raise Refused(f"not enough to build a {kind}: it needs {_fmt(price)}")
        if reserves and not _has_with_reserve(s, price, reserves):
            raise Refused(f"building a {kind} would cross your reserves")
        _pay(d, seat, price, "cost", phase=phase, cause_eid=cause_eid)
        bid = _new_building(state, seat, kind)
        state["buildings"][bid]["paid"] = dict(price)
        d.event(phase, "building_placed", seat, cause_eid=cause_eid, building=bid, building_type=kind)
        return f"build {kind} -> {bid}, ready tomorrow"
    if verb == "upgrade":
        need(1)
        b = _target(state, seat, args[0])
        top = R.max_level_for(b["type"], state.get("switches"))
        if b["level"] >= top:
            raise Refused(f"{b['id']} is already at level {top}")
        if b["type"] == "house" and b["level"] + 1 == R.HOUSE_MAX_LEVEL and not has_monument(state, "church"):
            raise Refused("level-4 houses unlock when the church is built")
        price = R.cost(b["type"], b["level"] + 1)
        if not _has(s, price):
            raise Refused(f"not enough to upgrade {b['id']}: it needs {_fmt(price)}")
        if reserves and not _has_with_reserve(s, price, reserves):
            raise Refused(f"upgrading {b['id']} would cross your reserves")
        _pay(d, seat, price, "cost", phase=phase, cause_eid=cause_eid)
        for g, q in price.items():
            b["paid"][g] = b["paid"].get(g, 0) + q
        b["pending"] = "upgrade"
        d.event(phase, "building_state_changed", seat, cause_eid=cause_eid, building=b["id"], state="upgrading",
                level=b["level"])
        return f"upgrade {b['id']} to L{b['level'] + 1}, ready tomorrow"
    if verb == "demolish":
        need(1)
        b = _target(state, seat, args[0])
        refund = {g: b["paid"][g] // 2 for g in R.goods_for(state["switches"]) if b["paid"].get(g, 0) // 2}
        for g, q in refund.items():
            s["stock"][g] += q
            d.flow(phase, seat, g, q, "refund", cause_eid=cause_eid)
        del state["buildings"][b["id"]]
        if b["id"] in s["priority"]:
            s["priority"].remove(b["id"])
        d.event(phase, "building_state_changed", seat, cause_eid=cause_eid, building=b["id"], state="demolished",
                book_value=book_value(b))
        return f"demolish {b['id']}, got back {_fmt(refund) or 'nothing'}"
    if verb in ("give", "take"):
        need(3)
        other = resolve_seat(state, args[0], sender=seat)
        good, qty = _good(args[1], state), _qty(args[2])
        if verb == "give":
            src, dst, fill = seat, other, qty
            if not _has(s, {good: qty}):
                raise Refused(f"you have less than {qty} {good}")
            if reserves and not _has_with_reserve(s, {good: qty}, reserves):
                raise Refused(f"giving {qty} {good} would cross your reserves")
        else:
            listing = state["seat"][other]["listings"].get(good)
            if not listing:
                raise Refused(f"{other} has no listing for {good}")
            held = state["seat"][other]["coin"] if good == "coin" else state["seat"][other]["stock"][good]
            fill = min(qty, listing["remaining"], max(0, held - listing["keep"]))
            if fill == 0:
                raise Refused(f"{other}'s {good} listing has nothing available")
            src, dst = other, seat
            listing["remaining"] -= fill
            if listing["remaining"] == 0:
                del state["seat"][other]["listings"][good]
        req = None
        details = {}
        if phase == "policies" and A.on(state, "machines"):
            details["verb"] = "fill" if fill_msg_id is not None else verb
            if fill_msg_id is not None:
                req = state["messages"].get(fill_msg_id)
            elif verb == "give":
                reqs = M._arrived_messages(state, seat, tag="request", good=good, sender=dst, unfilled_only=True)
                req = next((r for r in reqs if 0 < r["tag"]["number"] <= fill), None)
            if req is not None:
                details["request"] = req["id"]
        _move(d, src, dst, good, fill, verb, phase=phase, cause_eid=cause_eid, **details)
        if verb == "take":
            d.log(other, f"{seat} took {fill} {good} from your listing", kind="in")
            return f"take {fill} {good} from {other}" + (f" (asked {qty})" if fill < qty else "")
        if req is not None:
            req["filled"] = True
            req["filled_day"] = day
            if req["delivery"].get(seat) == "queued":
                req["delivery"][seat] = "policy_filled"
        d.log(other, f"{seat} gave you {fill} {good}", kind="in")
        return f"give {fill} {good} to {other}"
    if verb == "sell":
        need(3)
        vid = str(args[0]).strip().lower()
        standing = T.standing_visits(state)
        is_standing = vid in standing
        visit = standing[vid] if is_standing else state.get("traders", {}).get(vid)
        good, qty = _good(args[1], state), _qty(args[2])
        if visit is None and vid in state["orders"]:
            raise Refused(f'{vid} is an order, not a trader: deliver to it with ["deliver", "{vid}", good, qty]')
        if visit is None or not visit["open"] <= day <= visit["close"]:
            raise Refused(f"no trader {args[0]!r} is buying today")
        if good not in visit["quota"]:
            raise Refused(f"{vid} does not buy {good}")
        held = s["stock"][good] if good != "coin" else 0
        if reserves:
            held = max(0, held - int(reserves.get(good, 0)))
        fill = min(qty, held, T.available(visit, good, day))
        if fill == 0:
            raise Refused(f"{vid} buys no more {good} today" if T.available(visit, good, day) == 0
                          else f"you have no spare {good}")
        price, coin = visit["price"][good], T.revenue(visit, good, fill)
        s["stock"][good] -= fill
        if is_standing:
            daily = state["monuments"].setdefault("daily", {}).setdefault(vid, {})
            daily[good] = daily.get(good, 0) + fill
        else:
            visit["sold"][good] += fill
        receive_coin(s, coin)
        d.flow(phase, seat, good, -fill, "sale", cause_eid=cause_eid, visit=vid)
        d.flow(phase, seat, "coin", coin, "sale", cause_eid=cause_eid, visit=vid)
        d.event(phase, "trader_sale", seat, cause_eid=cause_eid, visit=vid, good=good, qty=fill, price=price,
                coin=coin, premium=coin - fill * price)
        return f"sell {fill} {good} to {vid} for {coin} coin" + (f" (asked {qty})" if fill < qty else "")
    if verb == "deliver":
        need(3)
        target = args[0].strip().lower() if isinstance(args[0], str) else ""
        if target == "castle":
            if not A.on(state, "guild_halls") or not state.get("castle"):
                raise Refused("castle works are switched off")
            castle = state["castle"]
            max_lvl = R.castle_max_level(state.get("switches"))
            if castle["level"] >= max_lvl:
                raise Refused(f"castle level {max_lvl} is already complete")
            nxt = castle["level"] + 1
            good, qty = _good(args[1], state), _qty(args[2])
            if good not in castle["bill"]:
                raise Refused(f"castle level {nxt} does not need {good}")
            still = castle["bill"][good] - castle["delivered"].get(good, 0)
            held = s["coin"] if good == "coin" else s["stock"][good]
            if reserves:
                held = max(0, held - int(reserves.get(good, 0)))
            fill = min(qty, held, still)
            if fill == 0:
                raise Refused(f"castle level {nxt} needs no more {good}" if still == 0 else f"you have no {good}")
            if good == "coin":
                s["coin"] -= fill
            else:
                s["stock"][good] -= fill
            d.flow(phase, seat, good, -fill, "escrow_in", cause_eid=cause_eid, order="castle")
            castle["delivered"][good] = castle["delivered"].get(good, 0) + fill
            mine = castle["escrow"].setdefault(seat, {})
            mine[good] = mine.get(good, 0) + fill
            ev_extra = {"level": nxt} if A.on(state, "castle") else {}
            d.event(phase, "castle_progressed", seat, cause_eid=cause_eid, good=good, qty=fill, **ev_extra)
            return f"deliver {fill} {good} to castle" + (f" (asked {qty})" if fill < qty else "")
        if A.on(state, "castle") and target in R.MONUMENTS:
            if state.get("monuments") is None:
                raise Refused("monuments are switched off")
            spec = R.MONUMENTS[target]
            if (state.get("castle") or {}).get("level", 0) < spec["castle_level"]:
                raise Refused(f"{target} unlocks at castle level {spec['castle_level']}")
            built_n = monument_count(state, target)
            if not spec["repeatable"] and built_n >= 1:
                raise Refused(f"{target} is already built")
            good, qty = _good(args[1], state), _qty(args[2])
            projects = state["monuments"]["projects"]
            proj = projects.get(target)
            bill = proj["bill"] if proj is not None else R.monument_bill(target, len(state["seats"]), built_n)
            if good not in bill:
                raise Refused(f"{target} project does not need {good}")
            delivered = proj["delivered"] if proj is not None else {}
            escrow = proj["escrow"] if proj is not None else {}
            still = bill[good] - delivered.get(good, 0)
            cap_qty, cap_reason = R.monument_delivery_cap(target, bill, delivered, escrow, seat, good)
            held = s["coin"] if good == "coin" else s["stock"][good]
            if reserves:
                held = max(0, held - int(reserves.get(good, 0)))
            fill = min(qty, held, cap_qty)
            if fill == 0:
                if still == 0:
                    raise Refused(f"{target} project needs no more {good}")
                if cap_qty == 0 and cap_reason:
                    raise Refused(cap_reason)
                raise Refused(f"you have no {good}")
            if proj is None:
                proj = {"kind": target, "opened_day": day, "opener": seat, "bill": bill,
                        "delivered": {}, "escrow": {}, "contributors": []}
                projects[target] = proj
                d.event(phase, "monument_opened", seat, cause_eid=cause_eid, kind=target, bill=dict(bill))
            if good == "coin":
                s["coin"] -= fill
            else:
                s["stock"][good] -= fill
            d.flow(phase, seat, good, -fill, "escrow_in", cause_eid=cause_eid, order=target)
            proj["delivered"][good] = proj["delivered"].get(good, 0) + fill
            mine = proj["escrow"].setdefault(seat, {})
            mine[good] = mine.get(good, 0) + fill
            if seat not in proj["contributors"]:
                proj["contributors"] = [x for x in state["seats"] if x in proj["escrow"]]
            d.event(phase, "monument_progressed", seat, cause_eid=cause_eid, kind=target, good=good, qty=fill)
            return f"deliver {fill} {good} to {target}" + (f" (asked {qty})" if fill < qty else "")
        order = _order(state, args[0])
        good, qty = _good(args[1], state), _qty(args[2])
        if good not in order["basket"]:
            raise Refused(f"{order['id']} does not need {good}")
        still = order["basket"][good] - order["delivered"].get(good, 0)
        held = s["stock"][good] if good != "coin" else 0
        if reserves:
            held = max(0, held - int(reserves.get(good, 0)))
        fill = min(qty, held, still)
        if fill == 0:
            raise Refused(f"{order['id']} needs no more {good}" if still == 0 else f"you have no {good}")
        s["stock"][good] -= fill
        d.flow(phase, seat, good, -fill, "escrow_in", cause_eid=cause_eid, order=order["id"])
        order["delivered"][good] = order["delivered"].get(good, 0) + fill
        mine = order["escrow"].setdefault(seat, {})
        mine[good] = mine.get(good, 0) + fill
        order["first"].setdefault(seat, [day, turn])
        d.event(phase, "commission_progressed", seat, cause_eid=cause_eid, order=order["id"], good=good, qty=fill)
        return f"deliver {fill} {good} to {order['id']}" + (f" (asked {qty})" if fill < qty else "")
    raise Refused(f"unknown action {verb!r}")


def _order(state, ref):
    key = str(ref).strip().lower()
    if key in state.get("traders", {}):
        raise Refused(f'{key} is a trader, not an order: sell to it with ["sell", "{key}", good, qty]')
    key = key if key.startswith("o") else f"o{key}"
    order = state["orders"].get(key)
    if order is None or order["status"] != "open":
        raise Refused(f"no open order {ref!r}")
    if not order["opened"] < state["day"] <= order["deadline"]:
        raise Refused(f"{order['id']} takes deliveries on days {order['opened'] + 1} to {order['deadline']}")
    return order


def _move(d, src, dst, good, qty, cause, phase="actions", cause_eid=None, **details):
    state = d.state
    if good == "coin":
        state["seat"][src]["coin"] -= qty
        receive_coin(state["seat"][dst], qty)
    else:
        state["seat"][src]["stock"][good] -= qty
        state["seat"][dst]["stock"][good] += qty
    d.flow(phase, src, good, -qty, cause, cause_eid=cause_eid, counterpart=dst, **details)
    d.flow(phase, dst, good, qty, cause, cause_eid=cause_eid, counterpart=src, **details)


def _fmt(goods):
    """Goods in the fixed goods order (never dict order: equal states must render equal bytes)."""
    return ", ".join(f"{goods[g]} {g}" for g in R.TRADABLE if g in goods)


def group_size_max(state):
    """E6: a group names 2 to min(GROUP_MAX, N - 2) agents, so it is never everyone but the sender (a broadcast)."""
    return min(R.GROUP_MAX, len(state["seats"]) - 2)


def _waiting(state, seat):
    """Direct and group messages waiting in a seat's inbox (broadcasts never wait)."""
    return sum(1 for m in state["messages"].values() if not m["broadcast"] and m["delivery"].get(seat) == "queued")


def _recipients(state, seat, to):
    """The recipients a message names, checked whole before any inbox is looked at: ("all", seats), ("direct",
    [seat]) or ("group", seats in seat order). A bad or repeated name refuses the whole message."""
    if isinstance(to, str) and to.strip().lstrip("@").lower() == "all":
        return "all", [s for s in state["seats"] if s != seat]
    if isinstance(to, list):
        if not A.on(state, "groups"):
            raise Refused("group messages are switched off: send to one seat or to \"all\"")
        if not all(isinstance(x, str) for x in to):
            raise Refused("a group lists seat names")
        names = [resolve_seat(state, x, sender=seat) for x in to]
        if len(set(names)) != len(names):
            raise Refused("a group names each seat once")
        top = group_size_max(state)
        if top < 2:
            raise Refused(f"group messages need at least 4 seats in the game; there are {len(state['seats'])}")
        if not 2 <= len(names) <= top:
            raise Refused(f"a group names 2 to {top} seats")
        return "group", [s for s in state["seats"] if s in names]
    return "direct", [resolve_seat(state, to)]


def _messages(d, seat, messages):
    state = d.state
    if not isinstance(messages, list):
        d.log(seat, "refused messages: they must be a list")
        return
    sent = broadcasts = groups = 0

    def charge():                                            # a valid attempt uses one of the day's messages
        nonlocal sent
        sent += 1
        d.sent[seat] = d.sent.get(seat, 0) + 1

    for msg in messages:
        try:
            if sent >= R.MESSAGES_PER_WAKE:
                raise Refused(f"at most {R.MESSAGES_PER_WAKE} messages a day")
            if not isinstance(msg, dict):
                raise Refused('a message is {"to": ..., "text": ...}')
            text, to = msg.get("text"), msg.get("to")
            if not isinstance(text, str) or not text.strip():
                raise Refused("a message needs text")
            if _bytes(text) > R.MESSAGE_BYTES:
                raise Refused(f"{_bytes(text)} bytes, the limit is {R.MESSAGE_BYTES}")
            kind, recipients = _recipients(state, seat, to)
            if kind == "all" and broadcasts >= R.BROADCASTS_PER_WAKE:
                raise Refused(f"at most {R.BROADCASTS_PER_WAKE} message to all a day")
            if kind == "group" and groups >= R.GROUPS_PER_DAY:
                raise Refused(f"at most {R.GROUPS_PER_DAY} group message a day")
            tag = msg.get("tag")
            if tag is not None:                              # checked before any inbox: a bad tag costs nothing
                if not A.on(state, "tags"):
                    raise Refused("tags are switched off")
                if kind == "all" or not isinstance(tag, dict) or tag.get("kind") not in A.TAGS:
                    raise Refused('a tag goes on a direct or group message: {"kind": request|offer|status|alert, '
                                  '"good": good, "number": n}')
                if kind == "group" and tag["kind"] == "request":
                    raise Refused("a request goes to one seat: a group message may carry offer, status or alert")
                try:
                    tag = {"kind": tag["kind"], "good": A._good(tag.get("good"), switches=state.get("switches")),
                           "number": A._int(tag.get("number"))}
                except A.Invalid as why:
                    raise Refused(f"bad tag: {why}") from None
            full = [] if kind == "all" else [r for r in recipients if _waiting(state, r) >= R.PENDING_INBOX]
            if full and len(full) == len(recipients):
                charge()                                     # the attempt uses the quota (no free probing)
                raise Refused(f"{', '.join(full)}'s inbox already holds {R.PENDING_INBOX} waiting messages; "
                              "the attempt used one of your messages")
        except Refused as why:
            d.log(seat, f"refused message: {why}")
            continue
        charge()
        if kind == "all":
            broadcasts += 1
            d.broadcasts[seat] = d.broadcasts.get(seat, 0) + 1
        if kind == "group":
            groups += 1
            d.groups[seat] = d.groups.get(seat, 0) + 1
        delivered = [r for r in recipients if r not in full]
        mid = f"m{state['next_message']}"
        state["next_message"] += 1
        state["messages"][mid] = {"id": mid, "from": seat, "day": d.day, "text": text, "broadcast": kind == "all",
                                  "to": delivered, "due": d.day + 1, "source": "manual",
                                  "delivery": {r: "queued" for r in delivered}, "waits": {r: 0 for r in delivered},
                                  **({"group": True} if kind == "group" else {}), **({"tag": tag} if tag else {})}
        if full:
            d.log(seat, f"message {mid}: {', '.join(full)} did not receive it (inbox full, {R.PENDING_INBOX} waiting)")
        d.event("actions", "message_queued", seat, message=mid,
                to="all" if kind == "all" else delivered if kind == "group" else delivered[0], bytes=_bytes(text))


def _post(d, seat, text, phase="actions", cause_eid=None):
    s = d.state["seat"][seat]
    if not isinstance(text, str) or not text.strip():
        if phase == "policies":
            raise Refused("a post must be non-empty text")
        d.log(seat, "refused post: it must be non-empty text")
    elif _bytes(text) > R.POST_BYTES:
        if phase == "policies":
            raise Refused(f"post is {_bytes(text)} bytes, the limit is {R.POST_BYTES}")
        d.log(seat, f"refused post: {_bytes(text)} bytes, the limit is {R.POST_BYTES}")
    elif text != s["post"]["text"]:                      # the same text again is not a rewrite
        s["post"] = {"text": text, "version": s["post"]["version"] + 1, "day": d.day,
                     "readers": s["post"].get("readers", {})}
        d.event(phase, "post_published", seat, cause_eid=cause_eid, version=s["post"]["version"], bytes=_bytes(text))


def apply_reply(d, seat, reply, turn, lookup_usage=None):
    """One seat's turn in the action phase: settings, then actions, then messages and the post."""
    if reply is None:
        return
    if not isinstance(reply, dict):
        d.log(seat, "your reply could not be read as one JSON object, so it counted as an empty reply",
              kind="notice")
        d.event("actions", "reply_invalid", seat)
        return
    try:
        reply = scrub(reply)
    except RecursionError:
        d.log(seat, "your reply was nested too deeply to read, so it counted as an empty reply", kind="notice")
        d.event("actions", "reply_invalid", seat)
        return
    settings = reply.get("settings", {})
    if settings is None:
        d.log(seat, "refused settings: it was null; send an object or leave it out")
        settings = {}
    if not isinstance(settings, dict):
        d.log(seat, "refused settings: they must be an object")
        settings = {}
    settings = dict(settings)
    if "note" in reply and "note" not in settings:
        settings["note"] = reply["note"]
    _apply_settings(d, seat, settings)
    actions = reply.get("actions", [])
    if actions is None:
        d.log(seat, "refused actions: it was null; send a list or leave it out")
        actions = []
    if not isinstance(actions, list):
        d.log(seat, "refused actions: they must be a list")
        actions = []
    shared = A.shared_actions(d.state)
    market_up = has_monument(d.state, "market")
    _auto_reply(d, seat, reply)
    used_count = 0
    for act in actions:
        verb = act[0].strip().lower() if isinstance(act, (list, tuple)) and act and isinstance(act[0], str) else ""
        free = market_up and verb in ("give", "take")
        if not free and used_count >= shared:
            d.log(seat, f"refused {act!r}: no actions left (the allowance is {shared} a day)")
            d.event("actions", "action_refused", seat, action=_short(act), reason="no allowance", charged=False)
            continue
        if not free:
            used_count += 1
        try:
            done = _action(d, seat, act, turn)
            d.log(seat, done)
            d.event("actions", "action_applied", seat, action=_short(act), result=done)
        except Refused as why:
            d.log(seat, f"refused {_short(act)}: {why}")
            d.event("actions", "action_refused", seat, action=_short(act), reason=str(why), charged=not free)
    d.used[seat] = used_count
    if "messages" in reply:
        _messages(d, seat, reply["messages"])
    if "post" in reply:
        _post(d, seat, reply["post"])
    if "read" in reply and A.on(d.state, "machines"):
        if lookup_usage is None:
            a = d.state["seat"][seat]["auto"]
            lookup_usage = (0, a["balance"] + a["bonus"] if A.on(d.state, "compute") else 0)
        _, _, refusal = M.check_lookup(d.state, seat, reply["read"], *lookup_usage)
        d.log(seat, f"refused lookup: {refusal or 'request it during your wake'}")


def _short(act):
    text = " ".join(str(a) for a in act) if isinstance(act, (list, tuple)) else repr(act)
    return text[:120]


# ---------------------------------------------------------------- production, consumption, close

def _production(d):
    state = d.state
    for seat in state["seats"]:
        s, left = state["seat"][seat], state["seat"][seat]["workers"]
        staffed = []
        for bid in s["priority"]:
            b = state["buildings"][bid]
            b["staffed"] = min(R.SLOTS[b["level"]], left)
            left -= b["staffed"]
            if b["staffed"]:
                staffed.append(b)
                _charge_upkeep(s, R.UPKEEP[b["level"]])
                d.flow("production", seat, "coin", -R.UPKEEP[b["level"]], "upkeep", building=bid)
        d.event("production", "staffing", seat, workers=s["workers"], idle=left,
                buildings={b["id"]: b["staffed"] for b in staffed})
        for b in staffed:
            if b["type"] in R.EXTRACTORS:
                good, made = R.EXTRACTORS[b["type"]], b["staffed"] * R.RATE[b["level"]]
                s["stock"][good] += made
                d.flow("production", seat, good, made, "production", building=b["id"])
        for b in staffed:
            if b["type"] in R.PROCESSORS:
                inputs, dst = R.PROCESSORS[b["type"]]
                made = min([b["staffed"] * R.RATE[b["level"]], *(s["stock"][src] for src in inputs)])
                for src in inputs:
                    s["stock"][src] -= made
                    d.flow("production", seat, src, -made, "processing", building=b["id"])
                s["stock"][dst] += made
                d.flow("production", seat, dst, made, "production", building=b["id"])


def _consumption(d):
    state = d.state
    for seat in state["seats"]:
        s = state["seat"][seat]
        consumers = [(-h["level"], 0, _bnum(h["id"]), h, None)
                     for h in houses(state, seat) if not h["pending"] or h["pending"] == "upgrade"]
        for idx, m in enumerate(great_houses_of(state, seat)):
            m.setdefault("active", [0] * R.GREAT_HOUSE_EQUIVALENT)
            for slot in range(R.GREAT_HOUSE_EQUIVALENT):
                consumers.append((-R.HOUSE_MAX_LEVEL, 1, idx * R.GREAT_HOUSE_EQUIVALENT + slot, m, slot))
        consumers.sort(key=lambda item: (item[0], item[1], item[2]))
        for neg_lvl, _, _, obj, slot in consumers:
            built_lvl = -neg_lvl
            active = 0
            for lvl in range(built_lvl, 0, -1):
                needs = R.HOUSE_NEEDS[lvl]
                if all(s["stock"][g] >= q for g, q in needs.items()):
                    for g, q in needs.items():
                        s["stock"][g] -= q
                        d.flow("consumption", seat, g, -q, "consumption",
                               building=obj["id"] if slot is None else "great house")
                    active = lvl
                    break
            if slot is None:
                if active != obj["active"]:
                    d.event("consumption", "building_state_changed", seat, building=obj["id"], state="active_level",
                            active=active)
                obj["active"] = active
            else:
                obj["active"][slot] = active


def _open_orders(state, d):
    want = R.open_orders(len(state["seats"]))
    while sum(o["status"] == "open" for o in state["orders"].values()) < want:
        oid = f"o{state['next_order']}"
        state["next_order"] += 1
        state["orders"][oid] = {"id": oid, "opened": state["day"], "deadline": state["day"] + R.ORDER_WINDOW,
                                "basket": dict(R.ORDER_BASKET), "delivered": {}, "escrow": {}, "first": {},
                                "status": "open"}
        d.event("close", "commission_opened", None, order=oid, deadline=state["day"] + R.ORDER_WINDOW,
                basket=dict(R.ORDER_BASKET))


def _escrow_rows(state, order):
    """(seat, good, qty) in fixed seat order and fixed goods order, never in dict order (a JSON round trip may
    reorder keys, and the ledger sequence must not change)."""
    return [(seat, g, order["escrow"][seat][g]) for seat in state["seats"] if seat in order["escrow"]
            for g in R.goods_for(state["switches"]) if order["escrow"][seat].get(g)]


def _settle(d, order):
    state = d.state
    contributors = [seat for seat in state["seats"] if seat in order["escrow"]]
    value = {seat: sum(q * R.PRICE[g] for g, q in order["escrow"][seat].items()) for seat in contributors}
    total = sum(value.values())
    pay = {seat: R.ORDER_PAYOUT * value[seat] // total for seat in contributors}
    rest = R.ORDER_PAYOUT - sum(pay.values())
    for seat in sorted(contributors, key=lambda s: tuple(order["first"][s])):
        if rest == 0:
            break
        pay[seat] += 1
        rest -= 1
    for seat, g, q in _escrow_rows(state, order):
        d.flow("close", seat, g, -q, "settled_escrow", order=order["id"])
    for seat in contributors:
        coin = pay[seat]
        receive_coin(state["seat"][seat], coin)
        d.flow("close", seat, "coin", coin, "payout", order=order["id"])
        d.log(seat, f"{order['id']} completed: you got {coin} coin", kind="in")
    order["status"], order["payout"] = "settled", pay
    d.event("close", "commission_closed", None, order=order["id"], status="settled", payout=pay)


def _expire(d, order):
    state = d.state
    for seat, g, q in _escrow_rows(state, order):
        state["seat"][seat]["stock"][g] += q
        d.flow("close", seat, g, q, "escrow_out", order=order["id"])
    for seat in state["seats"]:
        if seat in order["escrow"]:
            d.log(seat, f"{order['id']} expired: your delivered goods came back", kind="in")
    order["status"] = "expired"
    d.event("close", "commission_closed", None, order=order["id"], status="expired")


def _close(d):
    state, day = d.state, d.day
    for bid in sorted(state["buildings"], key=_bnum):
        b = state["buildings"][bid]
        if b["pending"] == "build":
            b.update(level=1, pending=None)
            if b["type"] != "house":
                state["seat"][b["owner"]]["priority"].append(bid)
            d.event("close", "building_state_changed", b["owner"], building=bid, state="active", level=1)
        elif b["pending"] == "upgrade":
            b.update(level=b["level"] + 1, pending=None)
            d.event("close", "building_state_changed", b["owner"], building=bid, state="active", level=b["level"])
    last = day == state["days"]
    for vid in sorted(state.get("traders", {}), key=lambda v: int(v[1:])):
        if state["traders"][vid]["close"] == day:
            d.event("close", "trader_closed", None, visit=vid, sold=dict(state["traders"][vid]["sold"]))
    for oid in sorted(state["orders"], key=lambda o: int(o[1:])):
        order = state["orders"][oid]
        if order["status"] == "open" and order["delivered"] == order["basket"]:
            _settle(d, order)
    for oid in sorted(state["orders"], key=lambda o: int(o[1:])):
        order = state["orders"][oid]
        if order["status"] == "open" and (order["deadline"] <= day or last):
            _expire(d, order)
    if not last:
        _open_orders(state, d)
    _close_castle(d, last)
    _close_monuments(d, last)
    _close_messages(d, last)
    for seat in state["seats"]:
        state["log"][seat] = [line for line in state["log"][seat] if line["day"] > day - 3]
    surplus = compute_surplus(state)
    d.event("close", "day_committed", None, wealth=wealth(state), score=score(state),
            **({"compute_surplus": surplus} if surplus is not None else {}))


def _close_castle(d, last):
    """Settle the open castle level when its bill is met, or refund unfinished works on the last day."""
    state = d.state
    castle = state.get("castle")
    if not castle:
        return
    max_lvl = R.castle_max_level(state.get("switches"))
    if castle["level"] >= max_lvl:
        return
    tradable = R.tradable_for(state.get("switches"))
    complete = all(castle["delivered"].get(g, 0) >= q for g, q in castle["bill"].items())
    if complete:
        nxt = castle["level"] + 1
        for seat in state["seats"]:
            for g in tradable:
                q = castle["escrow"].get(seat, {}).get(g, 0)
                if q:
                    d.flow("close", seat, g, -q, "settled_escrow", order="castle")
        bv = sum(q * R.PRICE[g] for g, q in castle["bill"].items())
        total_bv = int(castle.get("book_value", 0)) + bv
        next_bill = R.castle_bill(nxt + 1, len(state["seats"])) if nxt < max_lvl else castle["bill"]
        castle.update(level=nxt, book_value=total_bv, bill=next_bill, delivered={}, escrow={})
        d.event("close", "castle_completed", None, level=nxt, book_value=total_bv)
    elif last and castle["escrow"]:
        for seat in state["seats"]:
            for g in tradable:
                q = castle["escrow"].get(seat, {}).get(g, 0)
                if not q:
                    continue
                if g == "coin":
                    receive_coin(state["seat"][seat], q)
                else:
                    state["seat"][seat]["stock"][g] += q
                d.flow("close", seat, g, q, "escrow_out", order="castle")
        castle["delivered"], castle["escrow"] = {}, {}
        d.event("close", "castle_refunded", None)


def _close_monuments(d, last):
    """Settle open monument projects whose bill and contributor rules are met, or refund on the last day."""
    state = d.state
    mons = state.get("monuments")
    if not mons:
        return
    tradable = R.tradable_for(state.get("switches"))
    projects = mons["projects"]
    for kind in sorted(list(projects)):
        proj = projects[kind]
        bill_met = all(proj["delivered"].get(g, 0) >= q for g, q in proj["bill"].items())
        contributors = [seat for seat in state["seats"] if seat in proj["escrow"]]
        if bill_met and not R.monument_missing_contributors(kind, proj["escrow"]):
            for seat in state["seats"]:
                for g in tradable:
                    q = proj["escrow"].get(seat, {}).get(g, 0)
                    if q:
                        d.flow("close", seat, g, -q, "settled_escrow", order=kind)
            bv = R.monument_book_value(proj["bill"])
            entry = {
                "kind": kind, "completed_day": d.day, "book_value": bv,
                "contributors": contributors, "owner": proj["opener"],
            }
            if kind == "great house":
                entry["active"] = [0] * R.GREAT_HOUSE_EQUIVALENT
            mons["built"].append(entry)
            del projects[kind]
            d.event("close", "monument_completed", None, kind=kind, book_value=bv,
                    contributors=contributors, owner=proj["opener"])
            for seat in contributors:
                d.log(seat, f"{kind} completed (book value {bv})", kind="in")
        elif last and proj["escrow"]:
            for seat in state["seats"]:
                for g in tradable:
                    q = proj["escrow"].get(seat, {}).get(g, 0)
                    if not q:
                        continue
                    if g == "coin":
                        receive_coin(state["seat"][seat], q)
                    else:
                        state["seat"][seat]["stock"][g] += q
                    d.flow("close", seat, g, q, "escrow_out", order=kind)
            del projects[kind]
            d.event("close", "monument_refunded", None, kind=kind)
            for seat in contributors:
                d.log(seat, f"{kind} project unfinished: your delivered goods came back", kind="in")


def _close_messages(d, last):
    """Expire direct messages that stayed undelivered for 3 wakes; drop broadcasts that their wake did not show.
    At the final close, whatever is still queued is marked "game ended": it had no more wakes to reach."""
    state, day = d.state, d.day
    for mid in sorted(state["messages"], key=lambda m: int(m[1:])):
        msg = state["messages"][mid]
        for r in msg["to"]:
            if msg["delivery"][r] != "queued":
                continue
            if msg["broadcast"] and day >= msg["due"]:
                msg["delivery"][r] = "not shown"
                continue
            waits = msg.setdefault("waits", {}).get(r, 0)
            if not msg["broadcast"] and msg["due"] <= day and state["seat"][r]["auto"]["awake"]:
                waits += 1                                 # expiry counts the recipient's wakes, not days
                msg["waits"][r] = waits
            if not msg["broadcast"] and waits >= R.MESSAGE_EXPIRY_WAKES:
                msg["delivery"][r] = "expired"
                d.event("close", "message_expired", msg["from"], message=mid, recipient=r)
                state["seat"][msg["from"]]["notices"].append({"day": day, "kind": "expired", "message": mid,
                                                              "recipient": r})
            elif last:
                msg["delivery"][r] = "game ended"
        if msg["broadcast"] and day == msg["due"]:
            reach = sum(st == "shown" for st in msg["delivery"].values())
            state["seat"][msg["from"]]["notices"].append({"day": day, "kind": "reach", "message": mid,
                                                          "shown": reach, "of": len(msg["delivery"])})
    for seat in state["seats"]:
        notices = state["seat"][seat]["notices"]
        state["seat"][seat]["notices"] = [n for n in notices if n["day"] > day - 3]


def resolve_day(opened, replies, on_phase=None, failed=(), lookups=None):
    """Apply each seat's reply (None for a missed wake) to the opening snapshot, then finish the day.
    Returns (closed state, events). The input is not changed. `on_phase(name, state)`, when given, sees the state
    after each phase (read only), so the export can reconcile its phase states with the engine."""
    seen = on_phase or (lambda name, state: None)
    state = _copy_state_tree(opened) if A.on(opened, "machines") else copy.deepcopy(opened)
    today = state.pop("today")
    d = Day(state)
    d.events = list(today["events"])
    d._next_eid = len(d.events) + 1
    failed = sorted(set(failed))
    awake = set(today.get("awake", today["order"]))
    # E10 lookups settle FIRST, against the balance after the effort charge (a failed wake's refund never pays for a
    # lookup), so the refund's room under the cap is computed from the balance the lookup left (#9).
    lookup_events = []
    if lookups:
        if not A.on(state, "machines"):
            raise ValueError("lookups require machines to be switched on")
        for seat in sorted(lookups):
            if seat not in awake:
                raise ValueError(f"lookup supplied for sleeping or unknown seat {seat!r}")
            info = lookups[seat]
            if not isinstance(info, dict):
                raise ValueError(f"lookup info for {seat} must be a dict with steps and targets")
            steps = info.get("steps")
            targets = info.get("targets")
            if isinstance(steps, bool) or not isinstance(steps, int) or steps < 1:
                raise ValueError(f"lookup steps for {seat} must be a positive integer, got {steps!r}")
            if (not isinstance(targets, list) or len(targets) != steps
                    or any(not isinstance(st, list) or not st or M.lookup_targets(state, seat, st) != st
                           for st in targets)):
                raise ValueError(f"lookup targets for {seat} must be {steps} list(s) of known other seats")
            t = state["seat"][seat]["auto"]
            cost = M.lookup_total_cost(targets)              # E10: 2 free machines/wake, then 1 credit per machine
            avail = t["balance"] + t["bonus"]
            if cost > avail:
                raise ValueError(f"{seat} cannot afford {cost} lookup credit(s) (balance {avail})")
            if cost > 0:
                from_bonus = min(t["bonus"], cost)
                t["bonus"] -= from_bonus
                t["balance"] -= cost - from_bonus
                state["compute_charged"] = state.get("compute_charged", 0) + cost
                if t["ledger"] and t["ledger"][-1]["day"] == state["day"]:
                    t["ledger"][-1] = {**t["ledger"][-1], "lookup": cost, "closing": t["balance"] + t["bonus"]}
            lookup_events.append((seat, steps, cost, targets))
    for seat in failed:                                      # a failed wake's compute comes back, with no bonus
        t = state["seat"][seat]["auto"]
        if A.on(state, "machines") and seat in awake:
            M.restore_wake(state, seat)
        cost = A.EFFORT_PRICE.get((today.get("effort") or {}).get(seat) or "", 0)
        if cost and not t.get("free_wake"):
            state["compute_charged"] = state.get("compute_charged", 0) - cost        # E7: a failed wake is not charged
            if A.on(state, "value_first"):
                back = cost                                                              # E10: no balance cap
            else:
                back = max(0, min(cost, A.BALANCE_CAP - t["bonus"] - t["balance"]))     # the rest would pass the cap
            t["balance"] += back
            if t["ledger"] and t["ledger"][-1]["day"] == state["day"]:
                t["ledger"][-1] = {**t["ledger"][-1], "refund": back, "closing": t["balance"] + t["bonus"]}
            d.event("open", "compute_refund", seat, credits=back, lost=cost - back)
    seen("open", state)
    seen("signals", state)
    for seat, steps, cost, targets in lookup_events:
        d.event("actions", "compute_lookup", seat, steps=steps, credits=cost, targets=targets)
    lookup_usage = {}
    if A.on(state, "machines"):
        for seat in awake - set(failed):
            reply = replies.get(seat)
            if isinstance(reply, dict) and "read" in reply:
                a = state["seat"][seat]["auto"]
                credits = a["balance"] + a["bonus"] if A.on(state, "compute") else 0
                reads = sum(map(len, (lookups or {}).get(seat, {}).get("targets", ())))
                lookup_usage[seat] = (reads, credits)
    for turn, seat in enumerate(today["order"]):
        apply_reply(d, seat, replies.get(seat) if seat in awake and seat not in failed else None, turn,
                    lookup_usage=lookup_usage.get(seat))
    seen("actions", state)
    state["today"] = today                                  # the policy phase reads today's order and values
    if A.on(state, "machines"):
        M.run_policies(d, d.used, _action, _policy_list, _policy_priority, _policy_flag,
                       _machine_policy_send, _policy_message, _post, resolve_seat)
    else:
        A.run_policies(d, d.used, d.sent, lambda *a: _policy_move(d, *a), lambda *a: _policy_send(d, *a))
    state.pop("today")
    seen("policies", state)
    _production(d)
    seen("production", state)
    if state["day"] < state["days"]:
        _consumption(d)
    seen("consumption", state)
    _close(d)
    seen("close", state)
    return state, d.events


def _policy_move(d, src, dst, good, qty):
    s = d.state["seat"][src]
    if not _has(s, {good: qty}):
        raise A.Invalid(f"less than {qty} {good} in stock")
    _move(d, src, dst, good, qty, "give", phase="policies")
    d.log(dst, f"{src}'s policy gave you {qty} {good}", kind="in")


def _policy_send(d, seat, do):
    state = d.state
    to = do["send"]
    waiting = sum(1 for m in state["messages"].values()
                  if not m["broadcast"] and m["delivery"].get(to) == "queued")
    if waiting >= R.PENDING_INBOX:
        raise A.Invalid(f"{to}'s inbox is full")
    mid = f"m{state['next_message']}"
    state["next_message"] += 1
    a = state["seat"][seat]["auto"]
    text = f"[policy] {do['tag']} {do['good']} {do['number']}"
    state["messages"][mid] = {"id": mid, "from": seat, "day": d.day, "text": text, "broadcast": False, "to": [to],
                              "due": d.day + 1, "source": "policy", "policy": A.public_ref(seat, "policies", next((k for k, p in enumerate(a["policies"])
                                                                      if p["id"] == do.get("_pid")), 0), a["policies_v"]),
                              "delivery": {to: "queued"}, "waits": {to: 0},
                              "tag": {"kind": do["tag"], "good": do["good"], "number": do["number"]}}
    d.event("policies", "message_queued", seat, message=mid, to=to, bytes=_bytes(text))


def _policy_list(d, seat, good, qty, keep, phase="policies", cause_eid=None):
    good, qty, keep = _good(good, d.state), _qty(qty, allow_zero=True), _qty(keep, allow_zero=True)
    s = d.state["seat"][seat]
    if qty == 0:
        s["listings"].pop(good, None)
    else:
        s["listings"][good] = {"remaining": qty, "keep": keep}
    d.event(phase, "listing_changed", seat, cause_eid=cause_eid, good=good, remaining=qty, keep=keep)


def _policy_priority(d, seat, items, phase="policies", cause_eid=None):
    """Priority by building ID or building type (expanding each type to owned non-house buildings, highest level first)."""
    state, s = d.state, d.state["seat"][seat]
    listed = []
    for raw in items:
        key = raw.strip().lower()
        if key in s["priority"]:
            if key not in listed:
                listed.append(key)
        else:
            matches = sorted(
                (bid for bid in s["priority"] if state["buildings"][bid]["type"] == key),
                key=lambda bid: (-state["buildings"][bid]["level"], _bnum(bid)),
            )
            for bid in matches:
                if bid not in listed:
                    listed.append(bid)
    s["priority"] = listed + [b for b in s["priority"] if b not in listed]


def _policy_flag(d, seat, flag_name, up):
    if not A.on(d.state, "flags"):
        raise Refused("flags are switched off")
    A._flag(flag_name, A.switches(d.state))
    a = d.state["seat"][seat]["auto"]
    raised = {n for n, x in a["flags"].items() if x["raised"]}
    change = dict(a["flag_pending"])
    change[flag_name] = bool(up)
    after = {n for n in raised | set(change) if change.get(n, n in raised)}
    if len(after) > A.MAX_FLAGS:
        raise Refused(f"at most {A.MAX_FLAGS} raised flags")
    a["flag_pending"] = change


def _machine_policy_send(d, seat, to, tag, good, number, pub_policy, cause_eid=None):
    """A tagged machine message: one of the seat's shared daily messages, like `tell` and the manual messages."""
    state = d.state
    if d.sent.get(seat, 0) >= R.MESSAGES_PER_WAKE:
        raise Refused(f"at most {R.MESSAGES_PER_WAKE} messages a day")
    if _waiting(state, to) >= R.PENDING_INBOX:
        d.sent[seat] = d.sent.get(seat, 0) + 1               # the attempt uses the quota (no free probing)
        raise Refused(f"{to}'s inbox is full ({R.PENDING_INBOX} waiting)")
    d.sent[seat] = d.sent.get(seat, 0) + 1
    mid = f"m{state['next_message']}"
    state["next_message"] += 1
    text = f"[policy] {tag} {good} {number}"
    state["messages"][mid] = {"id": mid, "from": seat, "day": d.day, "text": text, "broadcast": False, "to": [to],
                              "due": d.day + 1, "source": "policy", "policy": pub_policy,
                              "delivery": {to: "queued"}, "waits": {to: 0},
                              "tag": {"kind": tag, "good": good, "number": number}}
    d.event("policies", "message_queued", seat, cause_eid=cause_eid, message=mid, to=to, bytes=_bytes(text))


def _policy_message(d, seat, to, text, pub_policy, phase="policies", cause_eid=None):
    """Send a free-text direct, group, or broadcast message from a machine policy using the shared quotas & checks."""
    state = d.state
    if d.sent.get(seat, 0) >= R.MESSAGES_PER_WAKE:
        raise Refused(f"at most {R.MESSAGES_PER_WAKE} messages a day")
    if not isinstance(text, str) or not text.strip():
        raise Refused("a message needs text")
    if _bytes(text) > R.MESSAGE_BYTES:
        raise Refused(f"{_bytes(text)} bytes, the limit is {R.MESSAGE_BYTES}")
    kind, recipients = _recipients(state, seat, to)
    if kind == "all" and d.broadcasts.get(seat, 0) >= R.BROADCASTS_PER_WAKE:
        raise Refused(f"at most {R.BROADCASTS_PER_WAKE} message to all a day")
    if kind == "group" and d.groups.get(seat, 0) >= R.GROUPS_PER_DAY:
        raise Refused(f"at most {R.GROUPS_PER_DAY} group message a day")
    full = [] if kind == "all" else [r for r in recipients if _waiting(state, r) >= R.PENDING_INBOX]
    if full and len(full) == len(recipients):
        d.sent[seat] = d.sent.get(seat, 0) + 1
        raise Refused(f"{', '.join(full)}'s inbox already holds {R.PENDING_INBOX} waiting messages")
    d.sent[seat] = d.sent.get(seat, 0) + 1
    if kind == "all":
        d.broadcasts[seat] = d.broadcasts.get(seat, 0) + 1
    if kind == "group":
        d.groups[seat] = d.groups.get(seat, 0) + 1
    delivered = [r for r in recipients if r not in full]
    mid = f"m{state['next_message']}"
    state["next_message"] += 1
    state["messages"][mid] = {"id": mid, "from": seat, "day": d.day, "text": text, "broadcast": kind == "all",
                              "to": delivered, "due": d.day + 1, "source": "policy", "policy": pub_policy,
                              "delivery": {r: "queued" for r in delivered}, "waits": {r: 0 for r in delivered},
                              **({"group": True} if kind == "group" else {})}
    if full:
        d.log(seat, f"message {mid}: {', '.join(full)} did not receive it (inbox full, {R.PENDING_INBOX} waiting)")
    d.event(phase, "message_queued", seat, cause_eid=cause_eid, message=mid,
            to="all" if kind == "all" else delivered if kind == "group" else delivered[0], bytes=_bytes(text))


def mark_shown(state, seat, day, shown):
    """Record what a proved wake showed: {"messages": [ids], "posts": [[author, version], ...]}. Only a queued,
    due message to this seat, or a post version published before today, can be marked; anything else is ignored,
    so a stale or wrong receipt can never create a delivery."""
    if seat not in state["seat"] or "today" not in state or day != state["day"]:
        return
    if seat not in state["today"].get("awake", state["seats"]):
        return                                                 # a sleeping seat was shown nothing
    for mid in shown.get("messages", ()):
        msg = state["messages"].get(mid)
        if msg and msg["delivery"].get(seat) == "queued" and (msg["due"] == day if msg["broadcast"] else msg["due"] <= day):
            msg["delivery"][seat] = "shown"
            msg.setdefault("shown_day", {})[seat] = day
    for author, version in shown.get("posts", ()):
        post = state["seat"].get(author, {}).get("post")
        allowed = author == seat or author in state["seat"][seat]["subscribe"]
        if post and allowed and post["version"] == version >= 1 and post["day"] < day:
            readers = post["readers"].setdefault(str(version), [])
            if seat not in readers:
                readers.append(seat)


def play_day(state, replies, shown=None):
    """Open, (optionally) mark what each wake showed, and resolve one day. For tests and bots."""
    opened = open_day(state)
    for seat, items in (shown or {}).items():
        mark_shown(opened, seat, opened["day"], items)
    return resolve_day(opened, replies)
