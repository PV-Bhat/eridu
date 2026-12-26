"""Bit-exact accelerated ERiDU settlement engine (in-place + O(1) BuildingIndex).

NEVER modifies any file in `eridu/`. All game rules, validation, RNG seeding,
event ID numbering, and JSON state representation match canonical `eridu.engine`
100% identically.
"""

from __future__ import annotations

from eridu import automation as A
from eridu import engine as E
from eridu import machine as M
from eridu import rules as R
from eridu import traders as T

from .index import BuildingIndex, _bnum
from .machine_fast import (
    fast_score,
    fast_seat_wealth,
    fast_total_wealth,
    make_shared_meta,
    run_policies_fast,
)

Refused = E.Refused
_SLOTS = R.SLOTS
_RATE = R.RATE
_UPKEEP = R.UPKEEP
_EXTRACTORS = R.EXTRACTORS
_PROCESSORS = R.PROCESSORS
_HOUSE_NEEDS = R.HOUSE_NEEDS
_HOUSE_TAX = R.HOUSE_TAX
_HOUSE_WORKERS = R.HOUSE_WORKERS
_PRICE = R.PRICE
_CONTESTED_KINDS = frozenset({"castle_progressed", "monument_progressed", "commission_progressed", "trader_sale"})

# Pre-computed immutable cost tables (tuples of (good, qty)) and read-only dicts
_COST_ITEMS: dict[tuple[str, int], tuple[tuple[str, int], ...]] = {}
for _bt in R.ALL_TYPES:
    _top = R.HOUSE_MAX_LEVEL if _bt == "house" else R.MAX_LEVEL
    for _lvl in range(1, _top + 1):
        _COST_ITEMS[(_bt, _lvl)] = tuple(R.cost(_bt, _lvl).items())


class FastDay:
    """Drop-in replacement for `eridu.engine.Day` with optional zero-allocation event fast path.

    Always maintains exact `_next_eid` numbering and `_last_contested` tracking so every
    state field (`eval_eid`, `prev_eid`, `last_write_eid`, `wake_pending`, `problems`)
    is 100% identical to canonical `eridu.engine` even when `collect_events=False`.
    """

    __slots__ = (
        "state",
        "day",
        "events",
        "used",
        "sent",
        "broadcasts",
        "groups",
        "_machines",
        "_next_eid",
        "collect_events",
        "_last_contested",
    )

    def __init__(self, state: dict, *, collect_events: bool = False):
        self.state = state
        self.day = state["day"]
        self.events = []
        self.used = {}
        self.sent = {}
        self.broadcasts = {}
        self.groups = {}
        self._machines = bool((state.get("switches") or {}).get("machines"))
        self._next_eid = 1
        self.collect_events = collect_events
        self._last_contested: dict[tuple[str, str | None, str], str | None] = {}

    def _record_contested(self, kind: str, seat, data: dict) -> None:
        good = data.get("good")
        if good is None:
            return
        if kind == "castle_progressed":
            self._last_contested[(kind, None, good)] = seat
        elif kind == "monument_progressed":
            self._last_contested[(kind, data.get("kind"), good)] = seat
        elif kind == "commission_progressed":
            self._last_contested[(kind, data.get("order"), good)] = seat
        elif kind == "trader_sale":
            self._last_contested[(kind, data.get("visit"), good)] = seat

    def last_contested(self, kind: str, where, good: str):
        return self._last_contested.get((kind, where, good))

    def event(self, phase: str, kind: str, seat=None, /, *, cause_eid=None, **data):
        eid = None
        if self._machines:
            n = self._next_eid
            self._next_eid = n + 1
            eid = f"d{self.day}:e{n}"
        if kind in _CONTESTED_KINDS:
            self._record_contested(kind, seat, data)
        if self.collect_events:
            ev = {"day": self.day, "phase": phase, "type": kind, "seat": seat, "data": data}
            if eid is not None:
                ev["eid"] = eid
                if cause_eid:
                    ev["cause_eid"] = cause_eid
            self.events.append(ev)
        return eid

    def event_policy_fired(self, seat, **data):
        """Emit a `policy_fired` event and return its mutable parent dict."""
        eid = None
        if self._machines:
            n = self._next_eid
            self._next_eid = n + 1
            eid = f"d{self.day}:e{n}"
        if self.collect_events:
            ev = {"day": self.day, "phase": "policies", "type": "policy_fired", "seat": seat, "data": data}
            if eid is not None:
                ev["eid"] = eid
            self.events.append(ev)
            return ev
        return {"eid": eid, "data": data}

    def bump_event(self) -> None:
        """Advance `_next_eid` for a non-contested event whose eid is not read (collect_events=False only)."""
        if self._machines:
            self._next_eid += 1

    def flow(self, phase: str, seat, item: str, qty: int, cause: str, cause_eid=None, **extra):
        if qty:
            if not self.collect_events:
                if self._machines:
                    n = self._next_eid
                    self._next_eid = n + 1
                    return f"d{self.day}:e{n}"
                return None
            return self.event(phase, "resource_flow", seat, cause_eid=cause_eid, item=item, qty=qty, cause=cause, **extra)
        return None

    def bump_flow(self, qty: int) -> None:
        """Ultra-fast `flow` when `collect_events=False` and return value is unused."""
        if qty and self._machines:
            self._next_eid += 1

    def log(self, seat: str, text: str, kind: str = "own") -> None:
        self.state["log"][seat].append({"day": self.day, "kind": kind, "text": text})


def _pay_fast(d: FastDay, seat: str, goods: dict, cause: str, phase: str = "actions", cause_eid=None) -> None:
    s = d.state["seat"][seat]
    stock = s["stock"]
    if d.collect_events:
        for g, q in goods.items():
            if g == "coin":
                s["coin"] -= q
            else:
                stock[g] -= q
            d.flow(phase, seat, g, -q, cause, cause_eid=cause_eid)
    else:
        for g, q in goods.items():
            if g == "coin":
                s["coin"] -= q
            else:
                stock[g] -= q
            d.bump_flow(-q)


def _move_fast(d: FastDay, src: str, dst: str, good: str, qty: int, cause: str, phase: str = "actions",
               cause_eid=None, **details) -> None:
    state = d.state
    if good == "coin":
        state["seat"][src]["coin"] -= qty
        E.receive_coin(state["seat"][dst], qty)
    else:
        state["seat"][src]["stock"][good] -= qty
        state["seat"][dst]["stock"][good] += qty
    if d.collect_events:
        d.flow(phase, src, good, -qty, cause, cause_eid=cause_eid, counterpart=dst, **details)
        d.flow(phase, dst, good, qty, cause, cause_eid=cause_eid, counterpart=src, **details)
    else:
        d.bump_flow(-qty)
        d.bump_flow(qty)


def _target_fast(state: dict, index: BuildingIndex, seat: str, target):
    """O(1) replacement for `eridu.engine._target` using `BuildingIndex.first_non_pending`."""
    if type(target) is not str:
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
        found = index.first_non_pending(seat, kind, lvl)
        if found is not None:
            return found
    raise Refused(f"no building of yours matches {t!r} with no action pending today")


def _policy_priority_fast(d: FastDay, seat: str, items, phase: str = "policies", cause_eid=None) -> None:
    """O(P) replacement for `eridu.engine._policy_priority` (eliminates O(P^2) list membership scans)."""
    state = d.state
    s = state["seat"][seat]
    prio = s["priority"]
    if not prio:
        return
    buildings = state["buildings"]
    prio_set = set(prio)
    listed = []
    listed_set = set()
    by_type = None

    for raw in items:
        key = raw.strip().lower()
        if key in prio_set:
            if key not in listed_set:
                listed.append(key)
                listed_set.add(key)
        else:
            if by_type is None:
                by_type = {}
                for bid in prio:
                    bt = buildings[bid]["type"]
                    lst = by_type.get(bt)
                    if lst is None:
                        by_type[bt] = [bid]
                    else:
                        lst.append(bid)
            bucket = by_type.get(key)
            if bucket:
                # Bucket by level 3, 2, 1 and sort each by _bnum (identical to key=(-level, _bnum))
                if len(bucket) > 1:
                    bucket.sort(key=lambda bid: (-buildings[bid]["level"], _bnum(bid)))
                for bid in bucket:
                    if bid not in listed_set:
                        listed.append(bid)
                        listed_set.add(bid)

    if len(listed) == len(prio):
        s["priority"] = listed
    else:
        s["priority"] = listed + [b for b in prio if b not in listed_set]


def _apply_settings_fast(d: FastDay, seat: str, settings) -> None:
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
            prio = s["priority"]
            prio_set = set(prio)
            listed = []
            listed_set = set()
            for raw in ids:
                bid = raw.strip().lower() if isinstance(raw, str) else None
                if bid in prio_set and bid not in listed_set:
                    listed.append(bid)
                    listed_set.add(bid)
                else:
                    d.log(seat, f"refused priority entry {raw!r}: not one of your production buildings")
            s["priority"] = listed + [b for b in prio if b not in listed_set]
    if "list" in settings:
        entries = settings["list"]
        for entry in entries if isinstance(entries, list) else [entries]:
            try:
                if not isinstance(entry, (list, tuple)) or len(entry) not in (2, 3):
                    raise Refused("use [good, quantity] or [good, quantity, keep]")
                good, qty = E._good(entry[0], state), E._qty(entry[1], allow_zero=True)
                keep = E._qty(entry[2], allow_zero=True) if len(entry) == 3 else 0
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
                name = E.resolve_seat(state, raw, sender=seat)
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
        E._set_note(d, seat, settings["note"])
    E._auto_settings(d, seat, settings)


class FastEngine:
    """Bit-exact in-place ERiDU settlement engine with out-of-band `BuildingIndex`."""

    def __init__(self, state: dict, *, collect_events: bool = False):
        self.state = state
        self.collect_events = collect_events
        self.index = BuildingIndex.from_state(state)
        self.shared_meta = make_shared_meta(state)
        self.compile_cache: dict = {}
        self._open_next_eid = 1

    def _policy_priority_indexed(self, d: FastDay, seat: str, items, phase: str = "policies", cause_eid=None) -> None:
        """Zero-sort O(P) replacement for `eridu.engine._policy_priority` using `BuildingIndex`."""
        state = d.state
        s = state["seat"][seat]
        prio = s["priority"]
        if not prio:
            return
        idx = self.index
        prio_set = set(prio)
        listed = []
        listed_set = set()
        for raw in items:
            key = raw.strip().lower()
            if key in prio_set:
                if key not in listed_set:
                    listed.append(key)
                    listed_set.add(key)
            elif key != "house":
                # All non-house buildings with level >= 1 are in prio, already ordered by _bnum per level!
                for lvl in (3, 2, 1):
                    bucket = idx.by_seat_type_lvl.get((seat, key, lvl))
                    if bucket:
                        ordered = idx._ensure_ordered((seat, key, lvl))
                        for bid in ordered:
                            if bid not in listed_set:
                                listed.append(bid)
                                listed_set.add(bid)
        if len(listed) == len(prio):
            s["priority"] = listed
        else:
            s["priority"] = listed + [b for b in prio if b not in listed_set]

    @classmethod
    def new(cls, seats, seed, days: int = R.DAYS, switches=None, *, collect_events: bool = False) -> "FastEngine":
        state = E.new_state(seats, seed, days=days, switches=switches)
        return cls(state, collect_events=collect_events)

    def wealth(self) -> int:
        return fast_total_wealth(self.state, self.index)

    def score(self) -> int:
        return fast_score(self.state, self.index)

    def seat_wealth(self, seat: str) -> int:
        return fast_seat_wealth(self.state, seat, self.index)

    def mark_shown(self, seat: str, day: int, shown: dict) -> None:
        state = self.state
        if seat not in state["seat"] or "today" not in state or day != state["day"]:
            return
        if seat not in state["today"].get("awake", state["seats"]):
            return
        for mid in shown.get("messages", ()):
            msg = state["messages"].get(mid)
            if msg and msg["delivery"].get(seat) == "queued" and (
                msg["due"] == day if msg["broadcast"] else msg["due"] <= day
            ):
                msg["delivery"][seat] = "shown"
                msg.setdefault("shown_day", {})[seat] = day
                if not msg["broadcast"]:
                    self.index.inbox_waiting[seat] -= 1
        for author, version in shown.get("posts", ()):
            post = state["seat"].get(author, {}).get("post")
            allowed = author == seat or author in state["seat"][seat]["subscribe"]
            if post and allowed and post["version"] == version >= 1 and post["day"] < day:
                readers = post["readers"].setdefault(str(version), [])
                if seat not in readers:
                    readers.append(seat)

    # -------------------------------------------------------- open_day

    def open_day(self) -> dict:
        state = self.state
        if state["day"] >= state["days"]:
            raise ValueError("the game is over")
        if "today" in state:
            raise ValueError("this snapshot is already open: resolve it before opening the next day")
        idx = self.index
        state["day"] += 1
        day = state["day"]
        order = E.seat_order(state, day)
        state["today"] = {"order": order, "events": [], "turn": {}}
        sw = state.get("switches") or {}
        if sw.get("guild_halls"):
            state["today"]["hall_actions"] = {seat: idx.hall_actions_of(seat) for seat in state["seats"]}
        mons = state.get("monuments")
        if mons is not None:
            mons["daily"] = {}
        d = FastDay(state, collect_events=self.collect_events)
        d.event("open", "day_started", order=order)

        has_gh = bool(mons and mons.get("built"))
        for seat in state["seats"]:
            s = state["seat"][seat]
            tax, workers_h = idx.house_tax_and_workers(seat)
            if has_gh:
                gh_active = E.great_house_active_levels(state, seat)
                if gh_active:
                    tax += sum(_HOUSE_TAX[a] for a in gh_active)
                    workers_h += sum(_HOUSE_WORKERS[a] for a in gh_active)
            repaid = E.receive_coin(s, tax)
            if d.collect_events:
                d.flow("open", seat, "coin", tax, "tax", repaid_debt=repaid)
            else:
                d.bump_flow(tax)
            workers = workers_h if workers_h > R.SUBSISTENCE else R.SUBSISTENCE
            s["workers"] = workers
            if d.collect_events:
                d.event("open", "population_changed", seat, workers=workers)
            else:
                d.bump_event()

        traders = state.get("traders")
        if traders:
            for vid in sorted(traders, key=lambda v: int(v[1:])):
                v = traders[vid]
                if T.effective_announce(v, state) == day and day <= v["close"]:
                    d.event("open", "trader_announced", None, visit=vid, open=v["open"], close=v["close"],
                            price=dict(v["price"]), quota=dict(v["quota"]), premium=dict(v.get("premium", {})))
                if v["open"] == day:
                    d.event("open", "trader_opened", None, visit=vid)

        A.activate(state, d)
        if sw.get("machines"):
            M.activate(state, d)
        else:
            A.signal_pass(state, d)
        awake = A.wake_gate(state, d)
        if sw.get("machines"):
            M.begin_day(state)
        state["today"]["awake"] = awake
        state["today"]["effort"] = A.compute(state, d, awake)
        state["today"]["events"] = d.events
        self._open_next_eid = d._next_eid
        return state

    # -------------------------------------------------------- action & messages

    def _action_fast(self, d: FastDay, seat: str, act, turn: int, phase: str = "actions",
                     cause_eid=None, reserves=None, fill_msg_id=None):
        state = d.state
        s = state["seat"][seat]
        day = d.day
        idx = self.index
        if not isinstance(act, (list, tuple)) or not act or type(act[0]) is not str:
            raise Refused("an action is a list that starts with its name")
        verb = act[0].strip().lower()
        args = act[1:]

        def need(n: int) -> None:
            if len(args) != n:
                raise Refused(f"{verb} takes {n} argument{'s' if n != 1 else ''}")

        if verb == "build":
            need(1)
            raw_bt = args[0]
            if type(raw_bt) is not str:
                raise Refused(f"unknown building type {raw_bt!r}")
            kind = raw_bt.strip().lower()
            if kind not in self.shared_meta[3]:
                raise Refused(f"unknown building type {raw_bt!r}")
            if kind == R.GUILD_HALL and (state.get("castle") or {}).get("level", 0) < 1:
                raise Refused("guild halls unlock at castle level 1")
            if kind == R.WINERY and (state.get("castle") or {}).get("level", 0) < 2:
                raise Refused("wineries unlock at castle level 2")
            cost_items = _COST_ITEMS[(kind, 1)]
            stock = s["stock"]
            for g, q in cost_items:
                if (s["coin"] if g == "coin" else stock[g]) < q:
                    raise Refused(f"not enough to build a {kind}: it needs {E._fmt(dict(cost_items))}")
            if reserves:
                for g, q in cost_items:
                    if (s["coin"] if g == "coin" else stock[g]) - int(reserves.get(g, 0)) < q:
                        raise Refused(f"building a {kind} would cross your reserves")
            if d.collect_events:
                for g, q in cost_items:
                    if g == "coin":
                        s["coin"] -= q
                    else:
                        stock[g] -= q
                    d.flow(phase, seat, g, -q, "cost", cause_eid=cause_eid)
            else:
                machines = d._machines
                for g, q in cost_items:
                    if g == "coin":
                        s["coin"] -= q
                    else:
                        stock[g] -= q
                    if q and machines:
                        d._next_eid += 1
            bid = f"b{state['next_building']}"
            state["next_building"] += 1
            paid = dict(cost_items)
            b = {"id": bid, "owner": seat, "type": kind, "level": 0, "pending": "build",
                 "paid": paid, "active": 0 if kind == "house" else None, "staffed": 0}
            state["buildings"][bid] = b
            idx.on_build(b, paid)
            if d.collect_events:
                d.event(phase, "building_placed", seat, cause_eid=cause_eid, building=bid, building_type=kind)
            else:
                if d._machines:
                    d._next_eid += 1
            return f"build {kind} -> {bid}, ready tomorrow"

        if verb == "upgrade":
            need(1)
            b = _target_fast(state, idx, seat, args[0])
            top = R.max_level_for(b["type"], state.get("switches"))
            if b["level"] >= top:
                raise Refused(f"{b['id']} is already at level {top}")
            if b["type"] == "house" and b["level"] + 1 == R.HOUSE_MAX_LEVEL and not E.has_monument(state, "church"):
                raise Refused("level-4 houses unlock when the church is built")
            price = R.cost(b["type"], b["level"] + 1)
            if not E._has(s, price):
                raise Refused(f"not enough to upgrade {b['id']}: it needs {E._fmt(price)}")
            if reserves and not E._has_with_reserve(s, price, reserves):
                raise Refused(f"upgrading {b['id']} would cross your reserves")
            _pay_fast(d, seat, price, "cost", phase=phase, cause_eid=cause_eid)
            paid = b["paid"]
            for g, q in price.items():
                paid[g] = paid.get(g, 0) + q
            b["pending"] = "upgrade"
            idx.on_upgrade_start(b, price)
            if d.collect_events:
                d.event(phase, "building_state_changed", seat, cause_eid=cause_eid, building=b["id"],
                        state="upgrading", level=b["level"])
            else:
                d.bump_event()
            return f"upgrade {b['id']} to L{b['level'] + 1}, ready tomorrow"

        if verb == "demolish":
            need(1)
            b = _target_fast(state, idx, seat, args[0])
            refund = {g: b["paid"][g] // 2 for g in R.goods_for(state["switches"]) if b["paid"].get(g, 0) // 2}
            for g, q in refund.items():
                s["stock"][g] += q
                if d.collect_events:
                    d.flow(phase, seat, g, q, "refund", cause_eid=cause_eid)
                else:
                    d.bump_flow(q)
            del state["buildings"][b["id"]]
            bv = idx.on_demolish(b)
            if b["id"] in s["priority"]:
                s["priority"].remove(b["id"])
            if d.collect_events:
                d.event(phase, "building_state_changed", seat, cause_eid=cause_eid, building=b["id"],
                        state="demolished", book_value=bv)
            else:
                d.bump_event()
            return f"demolish {b['id']}, got back {E._fmt(refund) or 'nothing'}"

        if verb in ("give", "take"):
            need(3)
            other = E.resolve_seat(state, args[0], sender=seat)
            good, qty = E._good(args[1], state), E._qty(args[2])
            if verb == "give":
                src, dst, fill = seat, other, qty
                if not E._has(s, {good: qty}):
                    raise Refused(f"you have less than {qty} {good}")
                if reserves and not E._has_with_reserve(s, {good: qty}, reserves):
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
            _move_fast(d, src, dst, good, fill, verb, phase=phase, cause_eid=cause_eid, **details)
            if verb == "take":
                d.log(other, f"{seat} took {fill} {good} from your listing", kind="in")
                return f"take {fill} {good} from {other}" + (f" (asked {qty})" if fill < qty else "")
            if req is not None:
                req["filled"] = True
                req["filled_day"] = day
                if req["delivery"].get(seat) == "queued":
                    req["delivery"][seat] = "policy_filled"
                    if not req["broadcast"]:
                        idx.inbox_waiting[seat] -= 1
            d.log(other, f"{seat} gave you {fill} {good}", kind="in")
            return f"give {fill} {good} to {other}"

        if verb == "sell":
            need(3)
            vid = str(args[0]).strip().lower()
            standing = T.standing_visits(state)
            is_standing = vid in standing
            visit = standing[vid] if is_standing else state.get("traders", {}).get(vid)
            good, qty = E._good(args[1], state), E._qty(args[2])
            if visit is None and vid in state["orders"]:
                raise Refused(f'{vid} is an order, not a trader: deliver to it with ["deliver", "{vid}", good, qty]')
            if visit is None or not visit["open"] <= day <= visit["close"]:
                raise Refused(f"no trader {args[0]!r} is buying today")
            if good not in visit["quota"]:
                raise Refused(f"{vid} does not buy {good}")
            held = s["stock"][good] if good != "coin" else 0
            if reserves:
                held = max(0, held - int(reserves.get(good, 0)))
            avail = T.available(visit, good, day)
            fill = min(qty, held, avail)
            if fill == 0:
                raise Refused(f"{vid} buys no more {good} today" if avail == 0 else f"you have no spare {good}")
            price, coin = visit["price"][good], T.revenue(visit, good, fill)
            s["stock"][good] -= fill
            if is_standing:
                daily = state["monuments"].setdefault("daily", {}).setdefault(vid, {})
                daily[good] = daily.get(good, 0) + fill
            else:
                visit["sold"][good] += fill
            E.receive_coin(s, coin)
            if d.collect_events:
                d.flow(phase, seat, good, -fill, "sale", cause_eid=cause_eid, visit=vid)
                d.flow(phase, seat, "coin", coin, "sale", cause_eid=cause_eid, visit=vid)
            else:
                d.bump_flow(-fill)
                d.bump_flow(coin)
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
                good, qty = E._good(args[1], state), E._qty(args[2])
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
                if d.collect_events:
                    d.flow(phase, seat, good, -fill, "escrow_in", cause_eid=cause_eid, order="castle")
                else:
                    d.bump_flow(-fill)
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
                built_n = E.monument_count(state, target)
                if not spec["repeatable"] and built_n >= 1:
                    raise Refused(f"{target} is already built")
                good, qty = E._good(args[1], state), E._qty(args[2])
                projects = state["monuments"]["projects"]
                proj = projects.get(target)
                bill = proj["bill"] if proj is not None else R.monument_bill(target, len(state["seats"]), built_n)
                if good not in bill:
                    raise Refused(f"{target} project does not need {good}")
                delivered = proj["delivered"] if proj is not None else {}
                escrow = proj["escrow"] if proj is not None else {}
                still = bill[good] - delivered.get(good, 0)
                cap_qty, cap_reason = R.monument_delivery_cap(
                    target, bill, delivered, escrow, seat, good, len(state["seats"])
                )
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
                if d.collect_events:
                    d.flow(phase, seat, good, -fill, "escrow_in", cause_eid=cause_eid, order=target)
                else:
                    d.bump_flow(-fill)
                proj["delivered"][good] = proj["delivered"].get(good, 0) + fill
                mine = proj["escrow"].setdefault(seat, {})
                mine[good] = mine.get(good, 0) + fill
                if seat not in proj["contributors"]:
                    proj["contributors"] = [x for x in state["seats"] if x in proj["escrow"]]
                d.event(phase, "monument_progressed", seat, cause_eid=cause_eid, kind=target, good=good, qty=fill)
                return f"deliver {fill} {good} to {target}" + (f" (asked {qty})" if fill < qty else "")
            order = E._order(state, args[0])
            good, qty = E._good(args[1], state), E._qty(args[2])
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
            if d.collect_events:
                d.flow(phase, seat, good, -fill, "escrow_in", cause_eid=cause_eid, order=order["id"])
            else:
                d.bump_flow(-fill)
            order["delivered"][good] = order["delivered"].get(good, 0) + fill
            mine = order["escrow"].setdefault(seat, {})
            mine[good] = mine.get(good, 0) + fill
            order["first"].setdefault(seat, [day, turn])
            d.event(phase, "commission_progressed", seat, cause_eid=cause_eid, order=order["id"], good=good, qty=fill)
            return f"deliver {fill} {good} to {order['id']}" + (f" (asked {qty})" if fill < qty else "")

        raise Refused(f"unknown action {verb!r}")

    def _register_message(self, mid: str, msg: dict) -> None:
        idx = self.index
        idx.active_messages.add(mid)
        if not msg["broadcast"]:
            for r in msg["to"]:
                idx.inbox_waiting[r] = idx.inbox_waiting.get(r, 0) + 1

    def _messages_fast(self, d: FastDay, seat: str, messages) -> None:
        state = d.state
        if not isinstance(messages, list):
            d.log(seat, "refused messages: they must be a list")
            return
        sent = broadcasts = groups = 0
        idx = self.index

        def charge():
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
                if E._bytes(text) > R.MESSAGE_BYTES:
                    raise Refused(f"{E._bytes(text)} bytes, the limit is {R.MESSAGE_BYTES}")
                kind, recipients = E._recipients(state, seat, to)
                if kind == "all" and broadcasts >= R.BROADCASTS_PER_WAKE:
                    raise Refused(f"at most {R.BROADCASTS_PER_WAKE} message to all a day")
                if kind == "group" and groups >= R.GROUPS_PER_DAY:
                    raise Refused(f"at most {R.GROUPS_PER_DAY} group message a day")
                tag = msg.get("tag")
                if tag is not None:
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
                full = [] if kind == "all" else [r for r in recipients if idx.inbox_waiting[r] >= R.PENDING_INBOX]
                if full and len(full) == len(recipients):
                    charge()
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
            rec = {
                "id": mid, "from": seat, "day": d.day, "text": text, "broadcast": kind == "all",
                "to": delivered, "due": d.day + 1, "source": "manual",
                "delivery": {r: "queued" for r in delivered}, "waits": {r: 0 for r in delivered},
                **({"group": True} if kind == "group" else {}), **({"tag": tag} if tag else {}),
            }
            state["messages"][mid] = rec
            self._register_message(mid, rec)
            if full:
                d.log(seat, f"message {mid}: {', '.join(full)} did not receive it (inbox full, {R.PENDING_INBOX} waiting)")
            d.event("actions", "message_queued", seat, message=mid,
                    to="all" if kind == "all" else delivered if kind == "group" else delivered[0],
                    bytes=E._bytes(text))

    def _policy_send_fast(self, d: FastDay, seat: str, do: dict) -> None:
        state = d.state
        to = do["send"]
        if self.index.inbox_waiting[to] >= R.PENDING_INBOX:
            raise A.Invalid(f"{to}'s inbox is full")
        mid = f"m{state['next_message']}"
        state["next_message"] += 1
        a = state["seat"][seat]["auto"]
        text = f"[policy] {do['tag']} {do['good']} {do['number']}"
        rec = {
            "id": mid, "from": seat, "day": d.day, "text": text, "broadcast": False, "to": [to],
            "due": d.day + 1, "source": "policy",
            "policy": A.public_ref(seat, "policies", next((k for k, p in enumerate(a["policies"])
                                                           if p["id"] == do.get("_pid")), 0), a["policies_v"]),
            "delivery": {to: "queued"}, "waits": {to: 0},
            "tag": {"kind": do["tag"], "good": do["good"], "number": do["number"]},
        }
        state["messages"][mid] = rec
        self._register_message(mid, rec)
        d.event("policies", "message_queued", seat, message=mid, to=to, bytes=E._bytes(text))

    def _machine_policy_send_fast(self, d: FastDay, seat: str, to: str, tag: str, good: str, number: int,
                                  pub_policy: str, cause_eid=None) -> None:
        state = d.state
        if d.sent.get(seat, 0) >= R.MESSAGES_PER_WAKE:
            raise Refused(f"at most {R.MESSAGES_PER_WAKE} messages a day")
        if self.index.inbox_waiting[to] >= R.PENDING_INBOX:
            d.sent[seat] = d.sent.get(seat, 0) + 1
            raise Refused(f"{to}'s inbox is full ({R.PENDING_INBOX} waiting)")
        d.sent[seat] = d.sent.get(seat, 0) + 1
        mid = f"m{state['next_message']}"
        state["next_message"] += 1
        text = f"[policy] {tag} {good} {number}"
        rec = {
            "id": mid, "from": seat, "day": d.day, "text": text, "broadcast": False, "to": [to],
            "due": d.day + 1, "source": "policy", "policy": pub_policy,
            "delivery": {to: "queued"}, "waits": {to: 0},
            "tag": {"kind": tag, "good": good, "number": number},
        }
        state["messages"][mid] = rec
        self._register_message(mid, rec)
        d.event("policies", "message_queued", seat, cause_eid=cause_eid, message=mid, to=to, bytes=E._bytes(text))

    def _policy_message_fast(self, d: FastDay, seat: str, to, text: str, pub_policy: str,
                             phase: str = "policies", cause_eid=None) -> None:
        state = d.state
        if d.sent.get(seat, 0) >= R.MESSAGES_PER_WAKE:
            raise Refused(f"at most {R.MESSAGES_PER_WAKE} messages a day")
        if not isinstance(text, str) or not text.strip():
            raise Refused("a message needs text")
        if E._bytes(text) > R.MESSAGE_BYTES:
            raise Refused(f"{E._bytes(text)} bytes, the limit is {R.MESSAGE_BYTES}")
        kind, recipients = E._recipients(state, seat, to)
        if kind == "all" and d.broadcasts.get(seat, 0) >= R.BROADCASTS_PER_WAKE:
            raise Refused(f"at most {R.BROADCASTS_PER_WAKE} message to all a day")
        if kind == "group" and d.groups.get(seat, 0) >= R.GROUPS_PER_DAY:
            raise Refused(f"at most {R.GROUPS_PER_DAY} group message a day")
        idx = self.index
        full = [] if kind == "all" else [r for r in recipients if idx.inbox_waiting[r] >= R.PENDING_INBOX]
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
        rec = {
            "id": mid, "from": seat, "day": d.day, "text": text, "broadcast": kind == "all",
            "to": delivered, "due": d.day + 1, "source": "policy", "policy": pub_policy,
            "delivery": {r: "queued" for r in delivered}, "waits": {r: 0 for r in delivered},
            **({"group": True} if kind == "group" else {}),
        }
        state["messages"][mid] = rec
        self._register_message(mid, rec)
        if full:
            d.log(seat, f"message {mid}: {', '.join(full)} did not receive it (inbox full, {R.PENDING_INBOX} waiting)")
        d.event(phase, "message_queued", seat, cause_eid=cause_eid, message=mid,
                to="all" if kind == "all" else delivered if kind == "group" else delivered[0], bytes=E._bytes(text))

    def _apply_reply_fast(self, d: FastDay, seat: str, reply, turn: int, lookup_usage=None) -> None:
        if reply is None:
            return
        if not isinstance(reply, dict):
            d.log(seat, "your reply could not be read as one JSON object, so it counted as an empty reply",
                  kind="notice")
            d.event("actions", "reply_invalid", seat)
            return
        try:
            reply = E.scrub(reply)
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
        if "note" in reply and "note" not in settings:
            settings = dict(settings)
            settings["note"] = reply["note"]
        if settings:
            _apply_settings_fast(d, seat, settings)
        actions = reply.get("actions", [])
        if actions is None:
            d.log(seat, "refused actions: it was null; send a list or leave it out")
            actions = []
        if not isinstance(actions, list):
            d.log(seat, "refused actions: they must be a list")
            actions = []
        shared = A.shared_actions(d.state)
        market_up = E.has_monument(d.state, "market")
        E._auto_reply(d, seat, reply)
        used_count = 0
        for act in actions:
            verb = act[0].strip().lower() if isinstance(act, (list, tuple)) and act and isinstance(act[0], str) else ""
            free = market_up and verb in ("give", "take")
            if not free and used_count >= shared:
                d.log(seat, f"refused {act!r}: no actions left (the allowance is {shared} a day)")
                d.event("actions", "action_refused", seat, action=E._short(act), reason="no allowance", charged=False)
                continue
            if not free:
                used_count += 1
            try:
                done = self._action_fast(d, seat, act, turn)
                d.log(seat, done)
                d.event("actions", "action_applied", seat, action=E._short(act), result=done)
            except Refused as why:
                d.log(seat, f"refused {E._short(act)}: {why}")
                d.event("actions", "action_refused", seat, action=E._short(act), reason=str(why), charged=not free)
        d.used[seat] = used_count
        if "messages" in reply:
            self._messages_fast(d, seat, reply["messages"])
        if "post" in reply:
            E._post(d, seat, reply["post"])
        if "read" in reply and A.on(d.state, "machines"):
            if lookup_usage is None:
                a = d.state["seat"][seat]["auto"]
                lookup_usage = (0, a["balance"] + a["bonus"] if A.on(d.state, "compute") else 0)
            _, _, refusal = M.check_lookup(d.state, seat, reply["read"], *lookup_usage)
            d.log(seat, f"refused lookup: {refusal or 'request it during your wake'}")

    # -------------------------------------------------------- production, consumption, close

    def _production_fast(self, d: FastDay) -> None:
        state = d.state
        buildings = state["buildings"]
        collect = d.collect_events
        machines = d._machines
        seats_map = state["seat"]

        if not collect:
            eid_delta = 0
            for seat in state["seats"]:
                s = seats_map[seat]
                left = s["workers"]
                stock = s["stock"]
                coin = s["coin"]
                debt = s["debt"]
                staffed = []
                for bid in s["priority"]:
                    b = buildings[bid]
                    if left <= 0:
                        b["staffed"] = 0
                        continue
                    lvl = b["level"]
                    sl = _SLOTS[lvl]
                    st = sl if sl <= left else left
                    b["staffed"] = st
                    left -= st
                    staffed.append(b)
                    up = _UPKEEP[lvl]
                    if coin >= up:
                        coin -= up
                    else:
                        debt += up - coin
                        coin = 0
                    eid_delta += 1  # upkeep flow (up >= 1 always)
                s["coin"] = coin
                s["debt"] = debt
                eid_delta += 1  # staffing event

                for b in staffed:
                    good = _EXTRACTORS.get(b["type"])
                    if good is not None:
                        made = b["staffed"] * _RATE[b["level"]]
                        stock[good] += made
                        eid_delta += 1  # production flow (made >= 1 always)

                for b in staffed:
                    proc = _PROCESSORS.get(b["type"])
                    if proc is not None:
                        inputs, dst = proc
                        made = b["staffed"] * _RATE[b["level"]]
                        if len(inputs) == 1:
                            src0 = inputs[0]
                            av = stock[src0]
                            if av < made:
                                made = av
                            if made:
                                stock[src0] = av - made
                                stock[dst] += made
                                eid_delta += 2  # processing + production
                        else:
                            for src in inputs:
                                av = stock[src]
                                if av < made:
                                    made = av
                            if made:
                                for src in inputs:
                                    stock[src] -= made
                                stock[dst] += made
                                eid_delta += len(inputs) + 1
            if machines:
                d._next_eid += eid_delta
            return

        for seat in state["seats"]:
            s = seats_map[seat]
            left = s["workers"]
            stock = s["stock"]
            staffed = []
            for bid in s["priority"]:
                b = buildings[bid]
                lvl = b["level"]
                sl = _SLOTS[lvl]
                st = sl if sl <= left else left
                b["staffed"] = st
                if st:
                    left -= st
                    staffed.append(b)
                    up = _UPKEEP[lvl]
                    coin = s["coin"]
                    if coin >= up:
                        s["coin"] = coin - up
                    else:
                        s["coin"] = 0
                        s["debt"] += up - coin
                    d.flow("production", seat, "coin", -up, "upkeep", building=bid)

            d.event("production", "staffing", seat, workers=s["workers"], idle=left,
                    buildings={b["id"]: b["staffed"] for b in staffed})

            for b in staffed:
                bt = b["type"]
                good = _EXTRACTORS.get(bt)
                if good is not None:
                    made = b["staffed"] * _RATE[b["level"]]
                    stock[good] += made
                    d.flow("production", seat, good, made, "production", building=b["id"])

            for b in staffed:
                bt = b["type"]
                proc = _PROCESSORS.get(bt)
                if proc is not None:
                    inputs, dst = proc
                    made = b["staffed"] * _RATE[b["level"]]
                    for src in inputs:
                        av = stock[src]
                        if av < made:
                            made = av
                    if made:
                        for src in inputs:
                            stock[src] -= made
                            d.flow("production", seat, src, -made, "processing", building=b["id"])
                        stock[dst] += made
                        d.flow("production", seat, dst, made, "production", building=b["id"])

    def _consumption_fast(self, d: FastDay) -> None:
        state = d.state
        idx = self.index
        collect = d.collect_events
        seats_map = state["seat"]
        mons = state.get("monuments")
        has_gh_any = bool(mons and mons.get("built"))

        for seat in state["seats"]:
            s = seats_map[seat]
            stock = s["stock"]

            # Level 4 houses first (exact (-4, 0, _bnum) order)
            for h in idx.ordered_houses_at(seat, 4):
                active = 0
                for lvl in (4, 3, 2, 1):
                    needs = _HOUSE_NEEDS[lvl]
                    ok = True
                    for g, q in needs.items():
                        if stock[g] < q:
                            ok = False
                            break
                    if ok:
                        for g, q in needs.items():
                            stock[g] -= q
                            if collect:
                                d.flow("consumption", seat, g, -q, "consumption", building=h["id"])
                            else:
                                d.bump_flow(-q)
                        active = lvl
                        break
                old_a = h["active"]
                if active != old_a:
                    if collect:
                        d.event("consumption", "building_state_changed", seat, building=h["id"],
                                state="active_level", active=active)
                    else:
                        d.bump_event()
                    h["active"] = active
                    idx.on_house_active_change(h, old_a, active)

            # Great house slots next (exact (-4, 1, idx*2 + slot) order)
            if has_gh_any:
                for m in E.great_houses_of(state, seat):
                    act_list = m.setdefault("active", [0] * R.GREAT_HOUSE_EQUIVALENT)
                    for slot in range(R.GREAT_HOUSE_EQUIVALENT):
                        active = 0
                        for lvl in (4, 3, 2, 1):
                            needs = _HOUSE_NEEDS[lvl]
                            ok = True
                            for g, q in needs.items():
                                if stock[g] < q:
                                    ok = False
                                    break
                            if ok:
                                for g, q in needs.items():
                                    stock[g] -= q
                                    if collect:
                                        d.flow("consumption", seat, g, -q, "consumption", building="great house")
                                    else:
                                        d.bump_flow(-q)
                                active = lvl
                                break
                        act_list[slot] = active

            # Level 3, 2, 1 houses in exact (-level, 0, _bnum) order
            for built_lvl in (3, 2):
                for h in idx.ordered_houses_at(seat, built_lvl):
                    active = 0
                    for lvl in range(built_lvl, 0, -1):
                        needs = _HOUSE_NEEDS[lvl]
                        ok = True
                        for g, q in needs.items():
                            if stock[g] < q:
                                ok = False
                                break
                        if ok:
                            for g, q in needs.items():
                                stock[g] -= q
                                if collect:
                                    d.flow("consumption", seat, g, -q, "consumption", building=h["id"])
                                else:
                                    d.bump_flow(-q)
                            active = lvl
                            break
                    old_a = h["active"]
                    if active != old_a:
                        if collect:
                            d.event("consumption", "building_state_changed", seat, building=h["id"],
                                    state="active_level", active=active)
                        else:
                            d.bump_event()
                        h["active"] = active
                        idx.on_house_active_change(h, old_a, active)

            # Level 1 houses (the vast majority in compounding cities — tight specialized loop!)
            bread = stock["bread"]
            if not collect:
                eid_delta = 0
                for h in idx.ordered_houses_at(seat, 1):
                    if bread >= 1:
                        bread -= 1
                        eid_delta += 1
                        active = 1
                    else:
                        active = 0
                    old_a = h["active"]
                    if active != old_a:
                        eid_delta += 1
                        h["active"] = active
                        idx.on_house_active_change(h, old_a, active)
                if d._machines and eid_delta:
                    d._next_eid += eid_delta
            else:
                for h in idx.ordered_houses_at(seat, 1):
                    if bread >= 1:
                        bread -= 1
                        d.flow("consumption", seat, "bread", -1, "consumption", building=h["id"])
                        active = 1
                    else:
                        active = 0
                    old_a = h["active"]
                    if active != old_a:
                        d.event("consumption", "building_state_changed", seat, building=h["id"],
                                state="active_level", active=active)
                        h["active"] = active
                        idx.on_house_active_change(h, old_a, active)
            stock["bread"] = bread

    def _open_orders_fast(self, d: FastDay) -> None:
        state = self.state
        idx = self.index
        want = R.open_orders(len(state["seats"]))
        while len(idx.open_orders) < want:
            oid = f"o{state['next_order']}"
            state["next_order"] += 1
            state["orders"][oid] = {
                "id": oid, "opened": state["day"], "deadline": state["day"] + R.ORDER_WINDOW,
                "basket": dict(R.ORDER_BASKET), "delivered": {}, "escrow": {}, "first": {},
                "status": "open",
            }
            idx.open_orders.add(oid)
            d.event("close", "commission_opened", None, order=oid, deadline=state["day"] + R.ORDER_WINDOW,
                    basket=dict(R.ORDER_BASKET))

    def _close_messages_fast(self, d: FastDay, last: bool) -> None:
        state, day = d.state, d.day
        idx = self.index
        msgs = state["messages"]
        if idx.active_messages:
            done_mids = []
            for mid in sorted(idx.active_messages, key=lambda m: int(m[1:])):
                msg = msgs[mid]
                still_queued = False
                for r in msg["to"]:
                    if msg["delivery"][r] != "queued":
                        continue
                    if msg["broadcast"] and day >= msg["due"]:
                        msg["delivery"][r] = "not shown"
                        continue
                    waits = msg.setdefault("waits", {}).get(r, 0)
                    if not msg["broadcast"] and msg["due"] <= day and state["seat"][r]["auto"]["awake"]:
                        waits += 1
                        msg["waits"][r] = waits
                    if not msg["broadcast"] and waits >= R.MESSAGE_EXPIRY_WAKES:
                        msg["delivery"][r] = "expired"
                        idx.inbox_waiting[r] -= 1
                        d.event("close", "message_expired", msg["from"], message=mid, recipient=r)
                        state["seat"][msg["from"]]["notices"].append(
                            {"day": day, "kind": "expired", "message": mid, "recipient": r}
                        )
                    elif last:
                        msg["delivery"][r] = "game ended"
                        if not msg["broadcast"]:
                            idx.inbox_waiting[r] -= 1
                    else:
                        still_queued = True
                if msg["broadcast"] and day == msg["due"]:
                    reach = sum(st == "shown" for st in msg["delivery"].values())
                    state["seat"][msg["from"]]["notices"].append(
                        {"day": day, "kind": "reach", "message": mid, "shown": reach, "of": len(msg["delivery"])}
                    )
                if not still_queued and (not msg["broadcast"] or day >= msg["due"]):
                    done_mids.append(mid)
            for mid in done_mids:
                idx.active_messages.discard(mid)
        cutoff = day - 3
        for seat in state["seats"]:
            notices = state["seat"][seat]["notices"]
            if notices:
                state["seat"][seat]["notices"] = [n for n in notices if n["day"] > cutoff]

    def _close_fast(self, d: FastDay) -> None:
        state, day = d.state, d.day
        idx = self.index
        collect = d.collect_events

        # Finalize ONLY pending buildings in _bnum order (O(K log K) instead of O(B log B)!)
        if idx.pending_bids:
            pending_list = sorted(idx.pending_bids.items(), key=lambda kv: _bnum(kv[0]))
            idx.pending_bids.clear()
            seats_map = state["seat"]
            for bid, b in pending_list:
                pend = b["pending"]
                if pend == "build":
                    b["level"] = 1
                    b["pending"] = None
                    if b["type"] != "house":
                        seats_map[b["owner"]]["priority"].append(bid)
                    idx.on_close_build(b)
                    if collect:
                        d.event("close", "building_state_changed", b["owner"], building=bid, state="active", level=1)
                    else:
                        d.bump_event()
                elif pend == "upgrade":
                    old_lvl = b["level"]
                    new_lvl = old_lvl + 1
                    b["level"] = new_lvl
                    b["pending"] = None
                    idx.on_close_upgrade(b, old_lvl, new_lvl)
                    if collect:
                        d.event("close", "building_state_changed", b["owner"], building=bid, state="active",
                                level=new_lvl)
                    else:
                        d.bump_event()

        last = day == state["days"]
        traders = state.get("traders")
        if traders:
            for vid in sorted(traders, key=lambda v: int(v[1:])):
                if traders[vid]["close"] == day:
                    d.event("close", "trader_closed", None, visit=vid, sold=dict(traders[vid]["sold"]))

        # Orders: iterate ONLY open_orders (O(open) instead of O(total_orders)!)
        if idx.open_orders:
            open_sorted = sorted(idx.open_orders, key=lambda o: int(o[1:]))
            orders = state["orders"]
            for oid in open_sorted:
                order = orders[oid]
                if order["status"] == "open" and order["delivered"] == order["basket"]:
                    E._settle(d, order)
                    idx.open_orders.discard(oid)
            for oid in open_sorted:
                order = orders[oid]
                if order["status"] == "open" and (order["deadline"] <= day or last):
                    E._expire(d, order)
                    idx.open_orders.discard(oid)

        if not last:
            self._open_orders_fast(d)
        E._close_castle(d, last)
        E._close_monuments(d, last)
        self._close_messages_fast(d, last)

        cutoff = day - 3
        log_map = state["log"]
        for seat in state["seats"]:
            lines = log_map[seat]
            if lines:
                log_map[seat] = [line for line in lines if line["day"] > cutoff]

        if collect:
            w = fast_total_wealth(state, idx)
            sc = w - state["start_wealth"] - E.compute_cost(state)
            surplus = E.compute_surplus(state)
            d.event("close", "day_committed", None, wealth=w, score=sc,
                    **({"compute_surplus": surplus} if surplus is not None else {}))
        else:
            d.bump_event()

    # -------------------------------------------------------- resolve_day

    def resolve_day(self, replies: dict, on_phase=None, failed=(), lookups=None):
        state = self.state
        if self.index.active_messages:
            self.index.sync_inbox_waiting(state)
        seen = on_phase or (lambda name, st: None)
        today = state.pop("today")
        d = FastDay(state, collect_events=self.collect_events)
        if self.collect_events:
            d.events = list(today["events"])
        d._next_eid = self._open_next_eid
        failed = sorted(set(failed))
        awake = set(today.get("awake", today["order"]))
        sw = state.get("switches") or {}
        machines_on = bool(sw.get("machines"))

        lookup_events = []
        if lookups:
            if not machines_on:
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
                cost = M.lookup_total_cost(targets)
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

        for seat in failed:
            t = state["seat"][seat]["auto"]
            if machines_on and seat in awake:
                M.restore_wake(state, seat)
            cost = A.EFFORT_PRICE.get((today.get("effort") or {}).get(seat) or "", 0)
            if cost and not t.get("free_wake"):
                state["compute_charged"] = state.get("compute_charged", 0) - cost
                if sw.get("value_first"):
                    back = cost
                else:
                    back = max(0, min(cost, A.BALANCE_CAP - t["bonus"] - t["balance"]))
                t["balance"] += back
                if t["ledger"] and t["ledger"][-1]["day"] == state["day"]:
                    t["ledger"][-1] = {**t["ledger"][-1], "refund": back, "closing": t["balance"] + t["bonus"]}
                d.event("open", "compute_refund", seat, credits=back, lost=cost - back)

        if on_phase is not None:
            seen("open", state)
            seen("signals", state)

        for seat, steps, cost, targets in lookup_events:
            d.event("actions", "compute_lookup", seat, steps=steps, credits=cost, targets=targets)

        lookup_usage = {}
        if machines_on and replies:
            failed_set = set(failed)
            for seat in awake - failed_set:
                reply = replies.get(seat)
                if isinstance(reply, dict) and "read" in reply:
                    a = state["seat"][seat]["auto"]
                    credits = a["balance"] + a["bonus"] if sw.get("compute") else 0
                    reads = sum(map(len, (lookups or {}).get(seat, {}).get("targets", ())))
                    lookup_usage[seat] = (reads, credits)

        failed_set = set(failed)
        for turn, seat in enumerate(today["order"]):
            rep = replies.get(seat) if seat in awake and seat not in failed_set else None
            if rep is not None:
                self._apply_reply_fast(d, seat, rep, turn, lookup_usage=lookup_usage.get(seat))

        if on_phase is not None:
            seen("actions", state)

        state["today"] = today
        if machines_on:
            run_policies_fast(
                d, d.used, self.index, self.shared_meta, self.compile_cache,
                self._action_fast, E._policy_list, self._policy_priority_indexed, E._policy_flag,
                self._machine_policy_send_fast, self._policy_message_fast, E._post, E.resolve_seat,
            )
        else:
            A.run_policies(
                d, d.used, d.sent,
                lambda *a: E._policy_move(d, *a),
                lambda *a: self._policy_send_fast(d, *a),
            )
        state.pop("today")

        if on_phase is not None:
            seen("policies", state)
        self._production_fast(d)
        if on_phase is not None:
            seen("production", state)
        if state["day"] < state["days"]:
            self._consumption_fast(d)
        if on_phase is not None:
            seen("consumption", state)
        self._close_fast(d)
        if on_phase is not None:
            seen("close", state)
        return state, d.events
