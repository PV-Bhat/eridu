"""O(1) incremental indexes over ERiDU state for bit-exact fast simulation.

All indexes are maintained out-of-band (never stored inside `state`), so the
underlying `state` dict remains 100% pure canonical JSON identical to `eridu.engine`.
"""

from __future__ import annotations

from eridu import rules as R

_HOUSE_NEEDS = R.HOUSE_NEEDS
_HOUSE_TAX = R.HOUSE_TAX
_HOUSE_WORKERS = R.HOUSE_WORKERS
_SLOTS = R.SLOTS
_PRICE = R.PRICE
_GUILD_HALL = R.GUILD_HALL


def _bnum(bid: str) -> int:
    return int(bid[1:])


class IndexSnapshot:
    """Lightweight O(N) snapshot of building aggregates for fixed-list policy argument evaluation.

    Replaces `copy.deepcopy(state["buildings"])` in `run_policies`, dropping snapshot cost
    from O(B) (tens of thousands of dicts) to O(N) (tiny counter dicts).
    """

    __slots__ = (
        "count_lvl",
        "count_built",
        "pending_build",
        "pending_upg",
        "pending_total",
        "slots",
        "book_value",
        "shortage",
    )

    def __init__(
        self,
        count_lvl: dict,
        count_built: dict,
        pending_build: dict,
        pending_upg: dict,
        pending_total: dict,
        slots: dict,
        book_value: dict,
        shortage: int,
    ):
        self.count_lvl = count_lvl
        self.count_built = count_built
        self.pending_build = pending_build
        self.pending_upg = pending_upg
        self.pending_total = pending_total
        self.slots = slots
        self.book_value = book_value
        self.shortage = shortage

    def count(self, seat: str, bt: str) -> int:
        return self.count_built.get((seat, bt), 0)

    def count_at(self, seat: str, bt: str, lvl: int) -> int:
        return self.count_lvl.get((seat, bt, lvl), 0)

    def count_ge(self, seat: str, bt: str, lvl: int) -> int:
        if lvl <= 0:
            return self.count_built.get((seat, bt), 0) + self.count_lvl.get((seat, bt, 0), 0)
        if lvl == 1:
            return self.count_built.get((seat, bt), 0) + self.pending_build.get((seat, bt), 0)
        cl = self.count_lvl
        total = self.pending_upg.get((seat, bt, lvl - 1), 0)
        if lvl <= 4:
            for l in range(lvl, 5):
                total += cl.get((seat, bt, l), 0)
        return total

    def pending(self, seat: str, bt: str) -> int:
        return self.pending_total.get((seat, bt), 0)

    def slots_of(self, seat: str) -> int:
        return self.slots[seat]

    def house_need(self, seat: str, good: str) -> int:
        cl = self.count_lvl
        total = 0
        c1 = cl.get((seat, "house", 1), 0)
        if c1:
            total += c1 * _HOUSE_NEEDS[1].get(good, 0)
        c2 = cl.get((seat, "house", 2), 0)
        if c2:
            total += c2 * _HOUSE_NEEDS[2].get(good, 0)
        c3 = cl.get((seat, "house", 3), 0)
        if c3:
            total += c3 * _HOUSE_NEEDS[3].get(good, 0)
        c4 = cl.get((seat, "house", 4), 0)
        if c4:
            total += c4 * _HOUSE_NEEDS[4].get(good, 0)
        return total

    def book_value_of(self, seat: str) -> int:
        return self.book_value[seat]


class BuildingIndex:
    """Out-of-band O(1) incremental index over `state["buildings"]`, open orders, and active messages."""

    __slots__ = (
        "seats",
        "count_lvl",
        "count_built",
        "pending_build",
        "pending_upg",
        "pending_total",
        "slots",
        "book_value",
        "shortage",
        "house_active_counts",
        "guild_halls",
        "by_seat_type_lvl",
        "last_bnum",
        "dirty_order",
        "pending_bids",
        "open_orders",
        "active_messages",
        "inbox_waiting",
    )

    def __init__(self, seats):
        self.seats = tuple(seats)
        self.count_lvl: dict[tuple[str, str, int], int] = {}
        self.count_built: dict[tuple[str, str], int] = {}
        self.pending_build: dict[tuple[str, str], int] = {}
        self.pending_upg: dict[tuple[str, str, int], int] = {}
        self.pending_total: dict[tuple[str, str], int] = {}
        self.slots: dict[str, int] = {s: 0 for s in self.seats}
        self.book_value: dict[str, int] = {s: 0 for s in self.seats}
        self.shortage: int = 0
        # Non-pending houses per seat, bucketed by active level 0..4
        self.house_active_counts: dict[str, list[int]] = {s: [0, 0, 0, 0, 0] for s in self.seats}
        # Built guild halls (level >= 1) per seat: {bid: building}
        self.guild_halls: dict[str, dict[str, dict]] = {s: {} for s in self.seats}
        # {(seat, bt, lvl): {bid: building}} (kept in _bnum order lazily via dirty_order)
        self.by_seat_type_lvl: dict[tuple[str, str, int], dict[str, dict]] = {}
        self.last_bnum: dict[tuple[str, str, int], int] = {}
        self.dirty_order: set[tuple[str, str, int]] = set()
        # {bid: building} for all buildings with pending is not None
        self.pending_bids: dict[str, dict] = {}
        # Open order IDs
        self.open_orders: set[str] = set()
        # Message IDs that still have any queued delivery (or broadcast not yet closed)
        self.active_messages: set[str] = set()
        # Direct/group waiting message count per seat
        self.inbox_waiting: dict[str, int] = {s: 0 for s in self.seats}

    @classmethod
    def from_state(cls, state: dict) -> "BuildingIndex":
        idx = cls(state["seats"])
        for bid, b in state["buildings"].items():
            idx._insert_existing(bid, b)
        for oid, o in state["orders"].items():
            if o["status"] == "open":
                idx.open_orders.add(oid)
        for mid, m in state["messages"].items():
            has_queued = False
            for r, st in m["delivery"].items():
                if st == "queued":
                    has_queued = True
                    if not m["broadcast"]:
                        idx.inbox_waiting[r] = idx.inbox_waiting.get(r, 0) + 1
            if has_queued or (m["broadcast"] and m["due"] >= state["day"]):
                idx.active_messages.add(mid)
        return idx

    def _insert_bucket(self, key: tuple[str, str, int], bid: str, b: dict) -> None:
        bucket = self.by_seat_type_lvl.get(key)
        bnum = _bnum(bid)
        if bucket is None:
            self.by_seat_type_lvl[key] = {bid: b}
            self.last_bnum[key] = bnum
        else:
            bucket[bid] = b
            prev = self.last_bnum.get(key, -1)
            if bnum < prev:
                self.dirty_order.add(key)
            else:
                self.last_bnum[key] = bnum

    def _remove_bucket(self, key: tuple[str, str, int], bid: str) -> None:
        bucket = self.by_seat_type_lvl.get(key)
        if bucket is not None:
            bucket.pop(bid, None)
            if not bucket:
                self.dirty_order.discard(key)
                self.last_bnum.pop(key, None)

    def _ensure_ordered(self, key: tuple[str, str, int]) -> dict[str, dict]:
        bucket = self.by_seat_type_lvl.get(key)
        if not bucket:
            return {}
        if key in self.dirty_order:
            ordered = dict(sorted(bucket.items(), key=lambda kv: _bnum(kv[0])))
            self.by_seat_type_lvl[key] = ordered
            self.dirty_order.discard(key)
            last_bid = next(reversed(ordered))
            self.last_bnum[key] = _bnum(last_bid)
            return ordered
        return bucket

    def _insert_existing(self, bid: str, b: dict) -> None:
        seat = b["owner"]
        bt = b["type"]
        lvl = b["level"]
        pend = b["pending"]
        k_st = (seat, bt)
        k_stl = (seat, bt, lvl)

        self.count_lvl[k_stl] = self.count_lvl.get(k_stl, 0) + 1
        if lvl >= 1:
            self.count_built[k_st] = self.count_built.get(k_st, 0) + 1
            if bt != "house":
                self.slots[seat] += _SLOTS[lvl]
            if bt == _GUILD_HALL:
                self.guild_halls[seat][bid] = b
        self._insert_bucket(k_stl, bid, b)

        bv = sum(q * _PRICE[g] for g, q in b["paid"].items())
        self.book_value[seat] += bv

        if pend is not None:
            self.pending_bids[bid] = b
            self.pending_total[k_st] = self.pending_total.get(k_st, 0) + 1
            if pend == "build":
                self.pending_build[k_st] = self.pending_build.get(k_st, 0) + 1
            elif pend == "upgrade":
                self.pending_upg[k_stl] = self.pending_upg.get(k_stl, 0) + 1

        if bt == "house":
            active = b["active"] or 0
            if not pend:
                self.house_active_counts[seat][active] += 1
            if lvl > 0 and active < lvl:
                self.shortage += 1

    # -------------------------------------------------------- incremental mutations

    def on_build(self, b: dict, price: dict) -> None:
        """Called right after `_new_building` + setting `paid = dict(price)`."""
        bid = b["id"]
        seat = b["owner"]
        bt = b["type"]
        k_st = (seat, bt)
        k_stl = (seat, bt, 0)

        self.count_lvl[k_stl] = self.count_lvl.get(k_stl, 0) + 1
        self.pending_build[k_st] = self.pending_build.get(k_st, 0) + 1
        self.pending_total[k_st] = self.pending_total.get(k_st, 0) + 1
        self._insert_bucket(k_stl, bid, b)
        self.pending_bids[bid] = b

        bv = 0
        for g, q in price.items():
            bv += q * _PRICE[g]
        self.book_value[seat] += bv

    def on_upgrade_start(self, b: dict, price: dict) -> None:
        """Called right after setting `b["pending"] = "upgrade"` and adding `price` to `paid`."""
        bid = b["id"]
        seat = b["owner"]
        bt = b["type"]
        lvl = b["level"]
        k_st = (seat, bt)
        k_stl = (seat, bt, lvl)

        self.pending_upg[k_stl] = self.pending_upg.get(k_stl, 0) + 1
        self.pending_total[k_st] = self.pending_total.get(k_st, 0) + 1
        self.pending_bids[bid] = b

        bv = 0
        for g, q in price.items():
            bv += q * _PRICE[g]
        self.book_value[seat] += bv

        if bt == "house":
            self.house_active_counts[seat][b["active"] or 0] -= 1

    def on_demolish(self, b: dict) -> int:
        """Called right after deleting `b` from `state["buildings"]`. Returns `book_value(b)`."""
        bid = b["id"]
        seat = b["owner"]
        bt = b["type"]
        lvl = b["level"]
        k_st = (seat, bt)
        k_stl = (seat, bt, lvl)

        self.count_lvl[k_stl] -= 1
        if lvl >= 1:
            self.count_built[k_st] -= 1
            if bt != "house":
                self.slots[seat] -= _SLOTS[lvl]
            if bt == _GUILD_HALL:
                self.guild_halls[seat].pop(bid, None)
        self._remove_bucket(k_stl, bid)

        bv = 0
        for g, q in b["paid"].items():
            bv += q * _PRICE[g]
        self.book_value[seat] -= bv

        # `_target` guarantees demolished buildings have `pending is None`
        if bt == "house":
            active = b["active"] or 0
            self.house_active_counts[seat][active] -= 1
            if lvl > 0 and active < lvl:
                self.shortage -= 1
        return bv

    def on_close_build(self, b: dict) -> None:
        """Called at `_close` when `b` transitions `pending='build', level=0 -> pending=None, level=1`."""
        bid = b["id"]
        seat = b["owner"]
        bt = b["type"]
        k_st = (seat, bt)
        k_old = (seat, bt, 0)
        k_new = (seat, bt, 1)

        self.count_lvl[k_old] -= 1
        self.count_lvl[k_new] = self.count_lvl.get(k_new, 0) + 1
        self.count_built[k_st] = self.count_built.get(k_st, 0) + 1
        self.pending_build[k_st] -= 1
        self.pending_total[k_st] -= 1
        self._remove_bucket(k_old, bid)
        self._insert_bucket(k_new, bid, b)

        if bt == "house":
            active = b["active"] or 0
            self.house_active_counts[seat][active] += 1
            if active < 1:
                self.shortage += 1
        else:
            self.slots[seat] += _SLOTS[1]
            if bt == _GUILD_HALL:
                self.guild_halls[seat][bid] = b

    def on_close_upgrade(self, b: dict, old_lvl: int, new_lvl: int) -> None:
        """Called at `_close` when `b` transitions `pending='upgrade', old_lvl -> pending=None, new_lvl`."""
        bid = b["id"]
        seat = b["owner"]
        bt = b["type"]
        k_st = (seat, bt)
        k_old = (seat, bt, old_lvl)
        k_new = (seat, bt, new_lvl)

        self.count_lvl[k_old] -= 1
        self.count_lvl[k_new] = self.count_lvl.get(k_new, 0) + 1
        self.pending_upg[k_old] -= 1
        self.pending_total[k_st] -= 1
        self._remove_bucket(k_old, bid)
        self._insert_bucket(k_new, bid, b)

        if bt == "house":
            active = b["active"] or 0
            self.house_active_counts[seat][active] += 1
            was_short = old_lvl > 0 and active < old_lvl
            now_short = new_lvl > 0 and active < new_lvl
            if now_short != was_short:
                self.shortage += 1 if now_short else -1
        else:
            self.slots[seat] += _SLOTS[new_lvl] - _SLOTS[old_lvl]

    def on_house_active_change(self, b: dict, old_active: int, new_active: int) -> None:
        """Called during `_consumption` when a house's `active` changes."""
        if old_active == new_active:
            return
        seat = b["owner"]
        lvl = b["level"]
        if not b["pending"]:
            counts = self.house_active_counts[seat]
            counts[old_active] -= 1
            counts[new_active] += 1
        if lvl > 0:
            was_short = old_active < lvl
            now_short = new_active < lvl
            if now_short != was_short:
                self.shortage += 1 if now_short else -1

    # -------------------------------------------------------- O(1) / O(K) queries

    def count(self, seat: str, bt: str) -> int:
        return self.count_built.get((seat, bt), 0)

    def count_at(self, seat: str, bt: str, lvl: int) -> int:
        return self.count_lvl.get((seat, bt, lvl), 0)

    def count_ge(self, seat: str, bt: str, lvl: int) -> int:
        if lvl <= 0:
            return self.count_built.get((seat, bt), 0) + self.count_lvl.get((seat, bt, 0), 0)
        if lvl == 1:
            return self.count_built.get((seat, bt), 0) + self.pending_build.get((seat, bt), 0)
        cl = self.count_lvl
        total = self.pending_upg.get((seat, bt, lvl - 1), 0)
        if lvl <= 4:
            for l in range(lvl, 5):
                total += cl.get((seat, bt, l), 0)
        return total

    def pending(self, seat: str, bt: str) -> int:
        return self.pending_total.get((seat, bt), 0)

    def slots_of(self, seat: str) -> int:
        return self.slots[seat]

    def house_need(self, seat: str, good: str) -> int:
        cl = self.count_lvl
        total = 0
        c1 = cl.get((seat, "house", 1), 0)
        if c1:
            total += c1 * _HOUSE_NEEDS[1].get(good, 0)
        c2 = cl.get((seat, "house", 2), 0)
        if c2:
            total += c2 * _HOUSE_NEEDS[2].get(good, 0)
        c3 = cl.get((seat, "house", 3), 0)
        if c3:
            total += c3 * _HOUSE_NEEDS[3].get(good, 0)
        c4 = cl.get((seat, "house", 4), 0)
        if c4:
            total += c4 * _HOUSE_NEEDS[4].get(good, 0)
        return total

    def book_value_of(self, seat: str) -> int:
        return self.book_value[seat]

    def house_tax_and_workers(self, seat: str) -> tuple[int, int]:
        c0, c1, c2, c3, c4 = self.house_active_counts[seat]
        tax = c1 * _HOUSE_TAX[1] + c2 * _HOUSE_TAX[2] + c3 * _HOUSE_TAX[3] + c4 * _HOUSE_TAX[4]
        workers = c1 * _HOUSE_WORKERS[1] + c2 * _HOUSE_WORKERS[2] + c3 * _HOUSE_WORKERS[3] + c4 * _HOUSE_WORKERS[4]
        return tax, workers

    def hall_actions_of(self, seat: str) -> int:
        ghs = self.guild_halls[seat]
        if not ghs:
            return 0
        total = 0
        for b in ghs.values():
            total += b["staffed"]
        return total

    def first_non_pending(self, seat: str, bt: str, lvl: int) -> dict | None:
        ordered = self._ensure_ordered((seat, bt, lvl))
        for b in ordered.values():
            if not b["pending"]:
                return b
        return None

    def ordered_houses_at(self, seat: str, lvl: int):
        return self._ensure_ordered((seat, "house", lvl)).values()

    def building_ids_for(self, seat: str, bt: str, has_lvl: bool, lvl: int | None) -> list[str]:
        if has_lvl:
            ordered = self._ensure_ordered((seat, bt, lvl))
            return list(ordered.keys())
        # level >= 1 across levels 1..4
        items: list[str] = []
        non_empty = 0
        for l in (1, 2, 3, 4):
            bucket = self.by_seat_type_lvl.get((seat, bt, l))
            if bucket:
                non_empty += 1
                if non_empty == 1:
                    ordered = self._ensure_ordered((seat, bt, l))
                    items = list(ordered.keys())
                else:
                    items.extend(bucket.keys())
        if non_empty > 1:
            items.sort(key=_bnum)
        return items

    def sync_inbox_waiting(self, state: dict) -> None:
        """Reconcile `inbox_waiting` with `state['messages']` over `active_messages`.

        Protects bit-exact parity if a caller mutates message delivery status via canonical
        `eridu.engine.mark_shown(opened, ...)` instead of `FastEngine.mark_shown(...)`.
        """
        msgs = state["messages"]
        iw = self.inbox_waiting
        for s in self.seats:
            iw[s] = 0
        for mid in self.active_messages:
            m = msgs[mid]
            if not m["broadcast"]:
                for r, st in m["delivery"].items():
                    if st == "queued":
                        iw[r] = iw.get(r, 0) + 1

    def snapshot(self) -> IndexSnapshot:
        return IndexSnapshot(
            dict(self.count_lvl),
            dict(self.count_built),
            dict(self.pending_build),
            dict(self.pending_upg),
            dict(self.pending_total),
            dict(self.slots),
            dict(self.book_value),
            self.shortage,
        )
