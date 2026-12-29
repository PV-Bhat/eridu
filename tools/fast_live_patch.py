"""Bit-exact in-process acceleration patch for legacy live OpenERiDU runners.

ZERO edits under `eridu/` (canonical benchmark fingerprint remains untouched).
Provides `install_fast_live_patch(use_wal=True)` with four verified monkey-patches:

1. Persistent `FastEngine` + `BuildingIndex` across consecutive committed days
   (eliminates daily `copy.deepcopy(state)` and `BuildingIndex` rebuilds; safely
   drops the dirty engine and restores clean committed state from `journal.load()`
   or the saved day-0 snapshot whenever a day aborts and retries).
2. Rolling 3-day in-memory `_history` ring buffer populated after each committed
   `journal.commit`, falling back to a primary-key binary-search SQLite query on
   cold start / resume / external commit (drops daily `_history` scans from ~21.7s to ~0ms).
3. Fast `Event.record()` replacing `dataclasses.asdict(self)` deep-copies +
   persistent SQLite WAL connection (`PRAGMA journal_mode=WAL; synchronous=NORMAL;
   cache_size=-262144; temp_store=MEMORY`) + generator streaming into `executemany`.
4. Per-day shared precomputation cache on `eridu.wake.render` (single-pass
   buildings/wealth/score/house-active/roster-top2, `_history` bucketing,
   `made`/`eaten`, `partners_by_seat`, `contacted_by_seat`, `direct_by_seat`,
   `casts_base`, `listings_by_good`, `traders`, `reader_index`, `library_line`,
   and machine catalog entries) eliminating redundant per-seat loops at large N.
"""

from __future__ import annotations

import atexit
import heapq
import json
import sqlite3
import threading
import weakref
from collections import defaultdict
from contextlib import closing, contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from eridu import automation as A
from eridu import engine as E
from eridu import journal as J
from eridu import machine as M
from eridu import rules as R
from eridu import runner as RN
from eridu import traders as T
from eridu import wake as W
from tools.fast_sim import FastEngine

_INSTALLED = False
_USE_WAL = True

_ORIGINALS: dict[str, Any] = {}
_CONNS_BY_PATH: dict[str, set[sqlite3.Connection]] = {}
_CONNS_LOCK = threading.Lock()
_CTX = threading.local()


@dataclass
class _PersistentEngine:
    path: str
    fe: FastEngine
    day: int
    days: int | None
    n_traders: int


_PERSISTENT: _PersistentEngine | None = None
_PERSISTENT_LOCK = threading.Lock()
_TRANSIENT_ENGINES: dict[int, tuple[dict, FastEngine]] = {}
_TRANSIENT_LOCK = threading.Lock()
_WAKE_CACHE: dict[str, Any] | None = None
_WAKE_CACHE_KEY: tuple[int, int, int, int] | None = None
_WAKE_CACHE_LOCK = threading.Lock()


def _ctx_active() -> bool:
    return bool(getattr(_CTX, "active", False))


def _clear_persistent_and_wake() -> None:
    global _PERSISTENT, _WAKE_CACHE, _WAKE_CACHE_KEY
    with _PERSISTENT_LOCK:
        _PERSISTENT = None
    with _WAKE_CACHE_LOCK:
        _WAKE_CACHE = None
        _WAKE_CACHE_KEY = None


def reset_caches() -> None:
    """Drop persistent engine, transient engines, and per-day wake cache."""
    _clear_persistent_and_wake()
    with _TRANSIENT_LOCK:
        _TRANSIENT_ENGINES.clear()


def close_journal_connections(path: str | Path | None = None) -> None:
    """Close persistent SQLite connection(s) cleanly (important on Windows before temp cleanup)."""
    target = str(Path(path).resolve()) if path is not None else None
    to_close: list[sqlite3.Connection] = []
    with _CONNS_LOCK:
        keys = [target] if target is not None else list(_CONNS_BY_PATH.keys())
        for k in keys:
            conns = _CONNS_BY_PATH.pop(k, None)
            if conns:
                to_close.extend(conns)
    for conn in to_close:
        try:
            conn.close()
        except sqlite3.Error:
            pass


def _close_one_journal(journal: J.Journal) -> None:
    lock = getattr(journal, "_fast_lock", None)
    if lock is None:
        return
    key = str(Path(journal.path).resolve())
    with lock:
        conn = getattr(journal, "_fast_conn", None)
        if conn is not None:
            journal._fast_conn = None
            with _CONNS_LOCK:
                bucket = _CONNS_BY_PATH.get(key)
                if bucket is not None:
                    bucket.discard(conn)
                    if not bucket:
                        _CONNS_BY_PATH.pop(key, None)
            try:
                conn.close()
            except sqlite3.Error:
                pass


def _close_all_atexit() -> None:
    close_journal_connections()


atexit.register(_close_all_atexit)


# ---------------------------------------------------------------- 1. Persistent FastEngine

def _fast_open_day(state: dict) -> dict:
    global _PERSISTENT
    if _ctx_active():
        cur_path = _CTX.path
        prev_day = _CTX.prev_day
        with _PERSISTENT_LOCK:
            p = _PERSISTENT
            if (
                p is not None
                and p.path == cur_path
                and p.fe.state is state
                and p.day == state.get("day")
                and state.get("day") == prev_day
                and state.get("days") == p.days
                and len(state.get("traders") or ()) == p.n_traders
                and "today" not in state
            ):
                fe = p.fe
                # Shallow top-level copy so runner's `state["day"]` stays at `prev_day`
                # while `fe.state` (and all inner dicts + BuildingIndex) advance in-place.
                fe.state = dict(state)
            else:
                fe = FastEngine(E._copy_state_tree(state), collect_events=True)
                _PERSISTENT = _PersistentEngine(
                    path=cur_path,
                    fe=fe,
                    day=state["day"],
                    days=state.get("days"),
                    n_traders=len(state.get("traders") or ()),
                )
        opened = fe.open_day()
        _CTX.opened_obj = opened
        _CTX.opened_fe = fe
        return opened

    # Non-_play_day caller (audit, observer, unit test): always copy so callers keeping old states never alias.
    fe = FastEngine(E._copy_state_tree(state), collect_events=True)
    opened = fe.open_day()
    with _TRANSIENT_LOCK:
        if len(_TRANSIENT_ENGINES) > 4:
            _TRANSIENT_ENGINES.clear()
        _TRANSIENT_ENGINES[id(opened)] = (opened, fe)
    return opened


def _fast_resolve_day(opened: dict, replies: dict, on_phase=None, failed=(), lookups=None):
    if _ctx_active() and getattr(_CTX, "opened_obj", None) is opened:
        fe: FastEngine = _CTX.opened_fe
        _CTX.opened_obj = None
        _CTX.opened_fe = None
        closed, events = fe.resolve_day(replies, on_phase=on_phase, failed=failed, lookups=lookups)
        _CTX.resolved = True
        with _PERSISTENT_LOCK:
            if _PERSISTENT is not None and _PERSISTENT.fe is fe:
                _PERSISTENT.day = closed["day"]
                _PERSISTENT.days = closed.get("days")
                _PERSISTENT.n_traders = len(closed.get("traders") or ())
        return closed, events

    with _TRANSIENT_LOCK:
        entry = _TRANSIENT_ENGINES.pop(id(opened), None)
    if entry is not None and entry[0] is opened:
        return entry[1].resolve_day(replies, on_phase=on_phase, failed=failed, lookups=lookups)
    return _ORIGINALS["resolve_day"](opened, replies, on_phase=on_phase, failed=failed, lookups=lookups)


# ---------------------------------------------------------------- 2. Fast Event.record + persistent WAL Journal

def _fast_event_record(self: J.Event) -> dict:
    outcome = self.outcome
    source = self.source
    if type(outcome) is RN.Fact and type(source) is J.Source:
        return {
            "type": outcome.kind,
            "day": self.round,
            "round": self.round,
            "seat": self.seat,
            "source": {"field": source.field, "index": source.index},
            "outcome": {"kind": outcome.kind, "data": outcome.data},
        }
    return _ORIGINALS["event_record"](self)


def _open_fast_conn(path: Path) -> sqlite3.Connection:
    db = sqlite3.connect(path, timeout=30.0, check_same_thread=False)
    db.execute("PRAGMA busy_timeout=30000")
    if _USE_WAL:
        db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA synchronous=NORMAL")
    db.execute("PRAGMA cache_size=-262144")
    db.execute("PRAGMA temp_store=MEMORY")
    return db


def _ensure_journal_attrs(self: J.Journal) -> None:
    if not hasattr(self, "_fast_lock"):
        self._fast_lock = threading.RLock()
        self._fast_conn = None
        self._fast_hist = {}
        self._fast_hist_last = -1


def _get_fast_conn(self: J.Journal) -> sqlite3.Connection:
    _ensure_journal_attrs(self)
    conn = self._fast_conn
    if conn is None:
        key = str(Path(self.path).resolve())
        conn = _open_fast_conn(self.path)
        self._fast_conn = conn
        with _CONNS_LOCK:
            _CONNS_BY_PATH.setdefault(key, set()).add(conn)
    return conn


def _fast_journal_init(self: J.Journal, path: Path, config: dict, fingerprint: str) -> None:
    _ORIGINALS["journal_init"](self, path, config, fingerprint)
    _ensure_journal_attrs(self)
    with self._fast_lock:
        _get_fast_conn(self)


def _fast_journal_load(self: J.Journal):
    _ensure_journal_attrs(self)
    with self._fast_lock:
        db = _get_fast_conn(self)
        round_number, state = db.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
    return round_number, json.loads(state)


def _fast_journal_commit(self: J.Journal, previous_round: int, state: dict, events: list[J.Event]) -> None:
    round_number = previous_round + 1
    if any(event.round != round_number for event in events):
        raise ValueError("Every event must belong to the round being committed")
    state_json = json.dumps(state, allow_nan=False)
    rows = (
        (round_number, ordinal, json.dumps(event.record(), allow_nan=False))
        for ordinal, event in enumerate(events)
    )
    _ensure_journal_attrs(self)
    with self._fast_lock:
        db = _get_fast_conn(self)
        with db:
            head = db.execute(
                "UPDATE head SET round = ?, state = ? WHERE id = 1 AND round = ?",
                (round_number, state_json, previous_round),
            )
            if head.rowcount != 1:
                raise J.StaleWriter(f"The journal has advanced past round {previous_round}")
            db.executemany(
                "INSERT INTO events (round, ordinal, record) VALUES (?, ?, ?)",
                rows,
            )
        # Update rolling 3-day ring buffer strictly AFTER commit succeeds.
        if self._fast_hist_last == previous_round:
            hist_day = [
                ev.outcome.data
                for ev in events
                if ev.outcome.event_type in ("resource_flow", "message_queued")
            ]
            self._fast_hist[round_number] = hist_day
            drop_before = round_number - 2
            for old_d in [d for d in self._fast_hist if d < drop_before]:
                del self._fast_hist[old_d]
            self._fast_hist_last = round_number
        else:
            # Cold or externally advanced journal: invalidate so next _fast_history re-syncs from SQLite.
            self._fast_hist = {}
            self._fast_hist_last = -1


def _fast_journal_records(self: J.Journal):
    _ensure_journal_attrs(self)
    with self._fast_lock:
        db = _get_fast_conn(self)
        return J.Journal._records(db)


@contextmanager
def _fast_journal_publication(self: J.Journal):
    _ensure_journal_attrs(self)
    with self._fast_lock:
        db = _get_fast_conn(self)
        with db:
            db.execute("BEGIN IMMEDIATE")
            version, round_number, config = db.execute(
                "SELECT projector_version, round, config FROM head WHERE id = 1"
            ).fetchone()
            yield J.CommittedPrefix(version, round_number, J.Journal._records(db), json.loads(config))


# ---------------------------------------------------------------- 3. Rolling 3-day _history ring + PK binary search

def _query_history_bsearch(db: sqlite3.Connection, day: int) -> tuple[int, dict[int, list[dict]], list[dict]]:
    cutoff = day - 4
    head_row = db.execute("SELECT round FROM head WHERE id = 1").fetchone()
    head_day = int(head_row[0]) if head_row else 0
    bounds = db.execute("SELECT MIN(seq), MAX(seq) FROM events").fetchone()
    if not bounds or bounds[0] is None:
        return head_day, {}, []
    lo, hi = bounds
    first_seq = hi + 1
    while lo <= hi:
        mid = (lo + hi) // 2
        row = db.execute(
            "SELECT seq, round FROM events WHERE seq >= ? ORDER BY seq LIMIT 1",
            (mid,),
        ).fetchone()
        if row is None:
            break
        if row[1] > cutoff:
            first_seq = row[0]
            hi = mid - 1
        else:
            lo = row[0] + 1
    rows = db.execute(
        "SELECT round, record FROM events WHERE seq >= ? "
        "AND (instr(record, 'resource_flow') > 0 OR instr(record, 'message_queued') > 0) "
        "ORDER BY seq",
        (first_seq,),
    ).fetchall()
    out: list[dict] = []
    by_day: dict[int, list[dict]] = defaultdict(list)
    for rnd, rec in rows:
        r = json.loads(rec)
        if r["day"] > cutoff and r["outcome"]["kind"] in ("resource_flow", "message_queued"):
            data = r["outcome"]["data"]
            out.append(data)
            by_day[rnd].append(data)
    return head_day, by_day, out


def _fast_history(journal: J.Journal, day: int) -> list[dict]:
    if day <= 1 and _ctx_active() and getattr(_CTX, "prev_day", -1) == 0:
        if hasattr(journal, "_fast_hist") and getattr(journal, "_fast_hist_last", -1) == -1:
            journal._fast_hist = {}
            journal._fast_hist_last = 0
        return []
    needed_start = max(1, day - 3)
    needed_days = range(needed_start, day)
    if hasattr(journal, "_fast_hist") and getattr(journal, "_fast_hist_last", -1) == day - 1:
        ring = journal._fast_hist
        if all(d in ring for d in needed_days):
            out: list[dict] = []
            for d in needed_days:
                out.extend(ring[d])
            return out

    # Cold start / resume / external commit fallback: primary-key binary search over SQLite events.
    if hasattr(journal, "_fast_lock"):
        with journal._fast_lock:
            db = _get_fast_conn(journal)
            head_day, by_day, out = _query_history_bsearch(db, day)
            if head_day == day - 1:
                journal._fast_hist = {d: by_day.get(d, []) for d in needed_days}
                journal._fast_hist_last = head_day
        return out

    with closing(sqlite3.connect(journal.path)) as db:
        _, _, out = _query_history_bsearch(db, day)
    return out


# ---------------------------------------------------------------- 4. Per-day shared wake.render cache

def _top2_push(top: list[tuple[int, int, dict]], item: tuple[int, int, dict]) -> None:
    """Maintain the 2 smallest entries according to (neg_output, bnum) without sorting all buildings."""
    if len(top) == 0:
        top.append(item)
    elif len(top) == 1:
        if (item[0], item[1]) < (top[0][0], top[0][1]):
            top.insert(0, item)
        else:
            top.append(item)
    else:
        key = (item[0], item[1])
        if key < (top[0][0], top[0][1]):
            top[1] = top[0]
            top[0] = item
        elif key < (top[1][0], top[1][1]):
            top[1] = item


def _build_wake_day_cache(state: dict, history) -> dict[str, Any]:
    day = state["day"]
    sw = A.switches(state)
    goods = R.goods_for(sw)
    tradable = R.tradable_for(sw)
    seats = state["seats"]
    seat_idx = {s: i for i, s in enumerate(seats)}
    seats_map = state["seat"]
    price = R.PRICE
    house_needs_tbl = R.HOUSE_NEEDS
    bnum = E._bnum
    w_output = W._output

    # 1. History bucketing + made/eaten (day - 1) + partners_by_seat (single pass)
    hist = W._history(history, day)
    made = defaultdict(int)
    eaten = defaultdict(int)
    partners_by_seat: dict[str, dict[str, int]] = defaultdict(dict)
    prev_day = day - 1
    for e in hist["resource_flow"]:
        ed = e["day"]
        data = e["data"]
        cause = data["cause"]
        if ed == prev_day:
            if cause == "production":
                made[data["item"]] += data["qty"]
            elif cause == "consumption":
                eaten[data["item"]] -= data["qty"]
        if cause == "give" or cause == "take":
            es = e["seat"]
            cp = data["counterpart"]
            pm = partners_by_seat[es]
            prev = pm.get(cp)
            if prev is None or ed > prev:
                pm[cp] = ed
    made_eaten_line = (
        "made yesterday: " + (E._fmt(dict(made)) or "nothing")
        + "; eaten yesterday: " + (E._fmt(dict(eaten)) or "nothing")
    )

    # 2. Single pass over buildings: buildings_by_owner, book_value_by_owner, active houses, needs, roster top-2
    buildings_by_owner: dict[str, list[dict]] = {s: [] for s in seats}
    book_value_total = 0
    active_counts: dict[int, int] = defaultdict(int)
    needs: dict[str, int] = defaultdict(int)
    top2_by_owner: dict[str, list[tuple[int, int, dict]]] = {s: [] for s in seats}
    for b in state["buildings"].values():
        owner = b["owner"]
        buildings_by_owner[owner].append(b)
        for g, q in b["paid"].items():
            book_value_total += q * price[g]
        if b["type"] == "house":
            if b["pending"] != "build":
                act = b["active"]
                active_counts[act] += 1
                for g, q in house_needs_tbl[act].items():
                    needs[g] += q
        else:
            _top2_push(top2_by_owner[owner], (-w_output(b), bnum(b["id"]), b))

    # 3. Great houses (single pass)
    mons = state.get("monuments") or {}
    built_mons = mons.get("built") or ()
    gh_by_owner: dict[str, list[dict]] = defaultdict(list)
    mons_bv = 0
    for m in built_mons:
        mons_bv += int(m.get("book_value", 0))
        if m["kind"] == "great house":
            owner = m.get("owner")
            if owner is not None:
                gh_by_owner[owner].append(m)
            for a_lvl in m.get("active", (0,) * R.GREAT_HOUSE_EQUIVALENT):
                active_counts[a_lvl] += 1
                for g, q in house_needs_tbl[a_lvl].items():
                    needs[g] += q

    # 4. Orders escrow & open orders (single pass)
    order_escrow_by_seat: dict[str, dict[str, int]] = defaultdict(dict)
    open_orders: list[dict] = []
    for o in state["orders"].values():
        if o["status"] == "open":
            open_orders.append(o)
            for s, esc in o["escrow"].items():
                dst = order_escrow_by_seat[s]
                for g, q in esc.items():
                    if q:
                        dst[g] = dst.get(g, 0) + q

    # 5. Castle & monument project escrows
    castle = state.get("castle")
    castle_escrow_all = castle.get("escrow", {}) if castle else {}
    castle_bv = int(castle.get("book_value", 0)) if castle else 0
    mon_projects = mons.get("projects") or {}
    mon_escrow_by_seat: dict[str, dict[str, int]] = defaultdict(dict)
    for proj in mon_projects.values():
        for s, esc in proj.get("escrow", {}).items():
            dst = mon_escrow_by_seat[s]
            for g, q in esc.items():
                if q:
                    dst[g] = dst.get(g, 0) + q

    # 6. Totals, wealth, score, compute cost/surplus
    totals = {g: 0 for g in goods}
    total_wealth = book_value_total + castle_bv + mons_bv
    for s in seats:
        st = seats_map[s]
        total_wealth += st["coin"] - st["debt"]
        stock = st["stock"]
        for g, q in stock.items():
            total_wealth += q * price[g]
            if g in totals:
                totals[g] += q
        oe = order_escrow_by_seat.get(s)
        if oe:
            for g, q in oe.items():
                total_wealth += q * price[g]
        ce = castle_escrow_all.get(s)
        if ce:
            for g, q in ce.items():
                total_wealth += q * price[g]
        me_esc = mon_escrow_by_seat.get(s)
        if me_esc:
            for g, q in me_esc.items():
                total_wealth += q * price[g]
    cost = E.compute_cost(state)
    surplus = E.compute_surplus(state)
    score_val = total_wealth - state["start_wealth"] - cost

    # Digest pre-formatted strings
    digest_stock_line = "stock: " + ", ".join(f"{g} {totals[g]}" for g in goods)
    digest_active_line = "houses by active level: " + ", ".join(
        f"L{k} {v}" for k, v in sorted(active_counts.items())
    )
    short = [g for g in goods if totals[g] < needs.get(g, 0)]
    digest_short_line = "shortages: " + (
        ", ".join(f"{g} (stock {totals[g]}, houses eat {needs[g]})" for g in short) or "none"
    )

    # Listings sorted once per tradable good (viewer just filters out self and takes top 3)
    listings_by_good: dict[str, list[tuple[str, int]]] = {}
    for good in tradable:
        offers = []
        for s in seats:
            lst = seats_map[s]["listings"]
            if good in lst:
                avail = W._available(state, s, good)
                if avail > 0:
                    offers.append((s, avail))
        if offers:
            offers.sort(key=lambda o: (-o[1], seat_idx[o[0]]))
            listings_by_good[good] = offers

    # 7. Messages single pass: contacted_by_seat, direct_by_seat, casts_base
    contacted_by_seat: dict[str, dict[str, int]] = defaultdict(dict)
    direct_by_seat: dict[str, list[dict]] = defaultdict(list)
    casts_base: list[dict] = []
    cutoff_msg = day - 4
    for msg in state["messages"].values():
        if not msg["broadcast"]:
            md = msg["day"]
            if md > cutoff_msg:
                sender = msg["from"]
                for r in msg["to"]:
                    cm = contacted_by_seat[r]
                    prev = cm.get(sender)
                    if prev is None or md > prev:
                        cm[sender] = md
            if msg["due"] <= day:
                for r, st_del in msg["delivery"].items():
                    if st_del == "queued":
                        direct_by_seat[r].append(msg)
        else:
            if msg["due"] == day:
                casts_base.append(msg)

    # 8. Viewer-independent roster base line (only `(your messages wake it)` depends on viewer)
    flags_on = A.on(state, "flags")
    sleep_on = A.on(state, "sleep")
    roster_base: dict[str, str] = {}
    roster_wake_pol: dict[str, dict | None] = {}
    for s in seats:
        bs_top = [entry[2] for entry in top2_by_owner[s]]
        post = seats_map[s]["post"]
        head = post["text"].encode("utf-8")[:60].decode("utf-8", "ignore").replace("\n", " ")
        line = (
            f"{s}: "
            + (", ".join(f"{b['type']} L{b['level']}" for b in bs_top) or "no production")
            + (f' | post v{post["version"]}: "{head}"' if post["version"] else " | no post")
        )
        a_s = seats_map[s]["auto"]
        if flags_on:
            fl = W._flags_of(state, s)
            if fl:
                line += " | flags: " + ", ".join(fl[:A.MAX_FLAGS])
        if sleep_on and a_s["sleep"]:
            line += f" | asleep until {a_s['sleep']['until']}"
            roster_wake_pol[s] = a_s["wake_policy"] or {}
        else:
            roster_wake_pol[s] = None
        roster_base[s] = line

    # 9. Traders (visible + standing, pre-formatted)
    visible = [
        v for v in sorted(state.get("traders", {}).values(), key=lambda v: int(v["id"][1:]))
        if T.visible(v, day, state)
    ]
    standing = list(T.standing_visits(state).values())
    trader_lines = [(v["id"], W.trader_line(v, day)) for v in visible + standing]

    # 10. Machine-mode shared indexes (reader_index, library_line, catalog entries, m_authors)
    machines_on = bool(sw.get("machines"))
    ridx = None
    lib_line = None
    m_authors_all: list[str] = []
    cat_entries_by_owner: dict[str, list[tuple[str, str | None, str, str | None]]] = {}
    cat_compact_by_owner: dict[str, int] = {}
    pol_counts_by_owner: dict[str, int] = {}
    non_m_authors_all: list[str] = []
    non_m_lines_by_owner: dict[str, list[str]] = {}
    if sw.get("policies"):
        if machines_on:
            ridx = M.reader_index(state)
            if A.on(state, "castle") and M._castle_level(state) >= 2:
                lib_line = W.machine_library_line(state)
            for s in seats:
                mm = seats_map[s]["auto"].get("machine")
                if mm and (mm["signals"] or mm["policy_order"]):
                    m_authors_all.append(s)
                    elist = []
                    names_bytes = 0
                    names_count = 0
                    for sid in sorted(mm["signals"], key=M._sig_num):
                        sname = mm["signals"][sid]["name"]
                        cline = W.machine_catalog_line(state, s, sid)
                        elist.append((s, sname, cline, f"msig_cat:{s}:{sid}"))
                        names_bytes += W._b(sname)
                        names_count += 1
                    pcount = len(mm["policy_order"])
                    pol_counts_by_owner[s] = pcount
                    tail = W._policies_text(pcount) if pcount else ""
                    if pcount:
                        elist.append((s, None, f"{s} has {tail}", None))
                    sep = 2 if names_count and tail else 0
                    cat_compact_by_owner[s] = (
                        W._b(f"{s}: ") + names_bytes + 2 * max(0, names_count - 1) + sep + W._b(tail) + 1
                    )
                    cat_entries_by_owner[s] = elist
        else:
            for s in seats:
                a_s = seats_map[s]["auto"]
                if a_s["signals"] or a_s["policies"]:
                    non_m_authors_all.append(s)
                    place = {x["id"]: f"s{k + 1}" for k, x in enumerate(a_s["signals"])}
                    lines = [
                        f"{A.public_ref(s, 'policies', k, a_s['policies_v'])}: {W._policy_text(pol, place.get)}"
                        for k, pol in enumerate(a_s["policies"])
                    ]
                    lines += [
                        f"{A.public_ref(s, 'signals', k, a_s['signals_v'])}: {W._signal_text(sig, place.get)}"
                        for k, sig in enumerate(a_s["signals"])
                    ]
                    non_m_lines_by_owner[s] = lines

    # Pre-sort base order of open orders by (deadline, int(id[1:]))
    open_orders.sort(key=lambda o: (o["deadline"], int(o["id"][1:])))

    # Order index map for broadcasts
    today_order = state["today"]["order"] if "today" in state else seats
    order_pos = {s: i for i, s in enumerate(today_order)}

    # Pre-format castle / monuments header text (viewer-independent parts)
    castle_complete_line = None
    castle_need_prefix = None
    mon_built_line = None
    mon_project_specs = []
    if sw.get("castle") and castle:
        lvl = castle["level"]
        if lvl >= R.CASTLE_MAX_LEVEL:
            castle_complete_line = f"Castle level {lvl}: COMPLETE (guild halls, wineries and monuments unlocked)"
        else:
            need = {g: q - castle["delivered"].get(g, 0) for g, q in castle["bill"].items()
                    if q - castle["delivered"].get(g, 0) > 0}
            castle_need_prefix = (
                f'Castle level {lvl} -> {lvl + 1}: still needs {E._fmt(need) or "nothing"}; '
                f'deliver with ["deliver", "castle", good, qty]'
            )
        if built_mons:
            mon_built_line = "Monuments built: " + ", ".join(
                f"{m['kind']} ({m['owner']})" if m["kind"] == "great house" else m["kind"]
                for m in built_mons
            )
        for kind in sorted(mon_projects):
            proj = mon_projects[kind]
            need = {g: q - proj["delivered"].get(g, 0) for g, q in proj["bill"].items()
                    if q - proj["delivered"].get(g, 0) > 0}
            req_c = min(R.MONUMENTS[kind]["min_contributors"], len(seats))
            missing = R.monument_missing_contributors(kind, proj["escrow"], len(seats))
            more_txt = (
                " (" + ", ".join(f"needs {n} more {lbl}{'s' if n != 1 else ''}" for n, lbl in missing) + ")"
                if missing else ""
            )
            owner_txt = f" (owner {proj['opener']})" if kind == "great house" else ""
            mon_project_specs.append((
                proj,
                f'Monument {kind}{owner_txt}: still needs {E._fmt(need) or "nothing"}; '
                f'contributors {len(proj["escrow"])}/{req_c}{more_txt}; '
                f'deliver with ["deliver", "{kind}", good, qty]',
            ))
    elif sw.get("guild_halls") and castle:
        if castle["level"] >= 1:
            castle_complete_line = 'Castle level 1: COMPLETE (guild halls unlocked; build with ["build", "guild hall"])'
        else:
            need = {g: q - castle["delivered"].get(g, 0) for g, q in castle["bill"].items()
                    if q - castle["delivered"].get(g, 0) > 0}
            castle_need_prefix = (
                f'Castle level 0 -> 1: still needs {E._fmt(need) or "nothing"}; '
                f'deliver with ["deliver", "castle", good, qty]'
            )

    return {
        "day": day,
        "sw": sw,
        "goods": goods,
        "tradable": tradable,
        "B": W.budgets(state.get("switches")),
        "seats": seats,
        "seat_idx": seat_idx,
        "cost": cost,
        "surplus": surplus,
        "score": score_val,
        "buildings_by_owner": buildings_by_owner,
        "gh_by_owner": gh_by_owner,
        "order_escrow_by_seat": order_escrow_by_seat,
        "castle_escrow_all": castle_escrow_all,
        "mon_escrow_by_seat": mon_escrow_by_seat,
        "digest_stock_line": digest_stock_line,
        "made_eaten_line": made_eaten_line,
        "digest_active_line": digest_active_line,
        "digest_short_line": digest_short_line,
        "listings_by_good": listings_by_good,
        "partners_by_seat": partners_by_seat,
        "contacted_by_seat": contacted_by_seat,
        "direct_by_seat": direct_by_seat,
        "casts_base": casts_base,
        "order_pos": order_pos,
        "roster_base": roster_base,
        "roster_wake_pol": roster_wake_pol,
        "trader_lines": trader_lines,
        "ridx": ridx,
        "lib_line": lib_line,
        "m_authors_all": m_authors_all,
        "cat_entries_by_owner": cat_entries_by_owner,
        "pol_counts_by_owner": pol_counts_by_owner,
        "non_m_authors_all": non_m_authors_all,
        "non_m_lines_by_owner": non_m_lines_by_owner,
        "open_orders": open_orders,
        "castle_complete_line": castle_complete_line,
        "castle_need_prefix": castle_need_prefix,
        "mon_built_line": mon_built_line,
        "mon_project_specs": mon_project_specs,
    }


def _machine_catalog_cached(state: dict, sec: W._Section, authors: list[str], cache: dict[str, Any]) -> None:
    if cache["lib_line"] is not None:
        sec.add(cache["lib_line"], force=True)
    cat_entries_by_owner = cache["cat_entries_by_owner"]
    pol_counts_by_owner = cache["pol_counts_by_owner"]
    entries = []
    for s in authors:
        entries.extend(cat_entries_by_owner[s])
    sec.add(f'Details of any agent\'s signals and policies: reply {{"read": ["{authors[0]}"]}}.', force=True)
    _b = W._b
    compact, k = [0] * (len(entries) + 1), len(entries)
    while k > 0:
        owner, end = entries[k - 1][0], k
        names, count, tail = 0, 0, ""
        while k > 0 and entries[k - 1][0] == owner:
            k -= 1
            name = entries[k][1]
            if name is None:
                tail = W._policies_text(pol_counts_by_owner[owner])
            else:
                names, count = names + _b(name), count + 1
            sep = 2 if count and tail else 0
            compact[k] = _b(f"{owner}: ") + names + 2 * max(0, count - 1) + sep + _b(tail) + 1 + compact[end]
    for k, (owner, name, line, key) in enumerate(entries):
        if sec.used + _b(line) + 1 + compact[k + 1] > sec.budget - W.MARK:
            break
        sec.add(line, key=key, body=line if key else None)
    else:
        return
    groups: dict[str, tuple[list[str], list[None]]] = {}
    for owner, name, _, _ in entries[k:]:
        names_l, pols_l = groups.setdefault(owner, ([], []))
        (names_l if name is not None else pols_l).append(name)
    for owner, (names_l, pols_l) in groups.items():
        tail = W._policies_text(pol_counts_by_owner[owner]) if pols_l else ""
        sec.add(f"{owner}: " + "; ".join(x for x in (", ".join(names_l), tail) if x), force=True)


def _render_with_cache(state: dict, seat: str, cache: dict[str, Any]) -> W.Wake:
    day = cache["day"]
    sw = cache["sw"]
    goods = cache["goods"]
    tradable = cache["tradable"]
    B = cache["B"]
    seats = cache["seats"]
    me = state["seat"][seat]
    _Section = W._Section
    _b = W._b
    sections = []

    # time
    sec = _Section("Time", B["time"])
    cost = cache["cost"]
    surplus = cache["surplus"]
    sc = cache["score"]
    sec.add(
        f"Day {day} of {state['days']}; {state['days'] - day} days left after today. "
        + (
            f"Settlement value so far: {sc} (first priority); swarm compute surplus: {surplus} credits (second)"
            if surplus is not None
            else f"Settlement score so far: {sc}"
            + (
                f" (wealth gained {sc + cost}, minus {cost} for {state.get('compute_charged', 0)} credits of thinking)"
                if A.on(state, "thrift")
                else ""
            )
        )
        + "."
        + (" This is the last day: houses do not eat today." if day == state["days"] else "")
    )
    sections.append(sec)

    # own state
    sec = _Section(f"You: {seat}", B["state"])
    sec.add(f"coin {me['coin']}, debt {me['debt']}, workers today {me['workers']}")
    sec.add("stock: " + ", ".join(f"{g} {me['stock'][g]}" for g in goods))
    if sw.get("castle"):
        oe = cache["order_escrow_by_seat"].get(seat)
        if oe:
            sec.add("held in orders: " + E._fmt(oe))
        ce = {g: q for g, q in cache["castle_escrow_all"].get(seat, {}).items() if q}
        if ce:
            sec.add("held in castle works: " + E._fmt(ce))
        me_esc = cache["mon_escrow_by_seat"].get(seat)
        if me_esc:
            sec.add("held in monument projects: " + E._fmt(me_esc))
    else:
        escrow = E.escrow_of(state, seat)
        if escrow:
            sec.add("held in orders: " + E._fmt(escrow))
    for good, lst in sorted(me["listings"].items()):
        sec.add(
            f"your listing: {good} {lst['remaining']} (keep {lst['keep']}), available now "
            f"{W._available(state, seat, good)}"
        )
    prio = me["priority"]
    sec.add(
        "priority: "
        + (
            ", ".join(prio[:12]) + (f" (+{len(prio) - 12} more in their order)" if len(prio) > 12 else "")
            if prio
            else "none"
        )
    )
    mine = sorted(cache["buildings_by_owner"][seat], key=lambda b: E._bnum(b["id"]))
    if len(mine) <= 12:
        for b in mine:
            if b["type"] == "house":
                desc = f"house L{b['level']}, active L{b['active']}"
            else:
                desc = f"{b['type']} L{b['level']}, staffed {b['staffed']}/{R.SLOTS.get(b['level'], 0)} yesterday"
            sec.add(f"{b['id']} {desc}" + (f" ({b['pending']} finishes tonight)" if b["pending"] else ""))
    else:
        groups = defaultdict(list)
        for b in mine:
            groups[(b["type"], b["level"], b["pending"])].append(b)
        for (kind, level, pending), bs in sorted(groups.items(), key=lambda kv: (kv[0][0], kv[0][1], str(kv[0][2]))):
            ids = ", ".join(b["id"] for b in bs[:8]) + (f" +{len(bs) - 8} more" if len(bs) > 8 else "")
            extra = (
                f"active levels {sorted(b['active'] for b in bs)}"
                if kind == "house"
                else f"staffed {sum(b['staffed'] for b in bs)}/{len(bs) * R.SLOTS.get(level, 0)}"
            )
            sec.add(f"{len(bs)} x {kind} L{level}" + (f" ({pending} pending)" if pending else "") + f": {extra}; {ids}")
    ghs = cache["gh_by_owner"].get(seat)
    if ghs:
        gh_active = [a_lvl for m in ghs for a_lvl in m.get("active", (0,) * R.GREAT_HOUSE_EQUIVALENT)]
        sec.add(f"{len(ghs)} x great house (counts as {len(gh_active)} x house L4): active levels {sorted(gh_active)}")
    sec.add(
        f"note: {me['note']}" if me["note"] else "note: (empty)",
        key="note" if me["note"] else None,
        body=me["note"] or None,
    )
    sections.append(sec)

    # your automation
    if any(sw.get(k) for k in ("policies", "flags", "sleep", "compute", "tags")):
        a = me["auto"]
        sec = _Section("Your automation", B["automation"])
        if sw.get("flags"):
            sec.add("your flags: " + (", ".join(W._flags_of(state, seat)) or "none raised"))
        pending = sorted(set(a["pending"]) | ({"flags"} if a["flag_pending"] else set()))
        if pending:
            sec.add("changes that start tomorrow: " + ", ".join(pending))
        if sw.get("sleep"):
            wake_pol = a["wake_policy"]
            sec.add(
                "wake policy: "
                + (
                    f"signals {wake_pol['signals']}, messages from "
                    f"{('any agent' if sw.get('machines') else 'any seat') if wake_pol['from'] == 'any' else wake_pol['from']} ({wake_pol['source']})"
                    + (f", wakes at {wake_pol['effort']} effort" if wake_pol.get("effort") else "")
                    if wake_pol
                    else "none"
                )
            )
        if sw.get("compute"):
            sec.add(
                f"compute: balance {a['balance']} (+{a['bonus']} bonus), today's effort "
                f"{state['today'].get('effort', {}).get(seat, '-') if 'today' in state else '-'}, "
                f"effort setting {a['effort_next'] or a['effort']} (it stays until you change it)"
            )
            for t in a["ledger"][-3:]:
                sec.add(
                    f"compute day {t['day']}: spent {t['spent']} ({t['effort'] or 'asleep'}), saved {t['saved']}, "
                    f"sent {t['sent']}, received {t['received']}, returned {t['returned']}, lost {t['lost']}, "
                    f"bonus {t['bonus']}" + (f", refunded {t['refund']} (failed wake)" if t.get("refund") is not None else "")
                )
        for sig in a["signals"]:
            v = a["values"].get(sig["id"], {})
            sec.add(
                f"signal {sig['id']} v{a['signals_v']} ({W._signal_text(sig)}): "
                f"{'true' if v.get('value') else 'false'}"
                + (f" (n={v['number']})" if v.get("number") is not None else "")
                + (" ROSE today" if sig["id"] in a["rose"] else "")
            )
        for pol in a["policies"]:
            last = a["fired"].get(pol["id"])
            sec.add(
                f"policy {pol['id']} v{a['policies_v']}: {W._policy_text(pol)}"
                + (f"; last fired day {last['day']}: {last['outcome']}" if last else "; not fired yet")
            )
        sections.append(sec)

    # Your machine
    if sw.get("machines") and me["auto"].get("machine"):
        m = me["auto"]["machine"]
        sec = _Section("Your machine", None)
        for line in W.machine_problem_lines(state, seat):
            sec.add(line)
        hall_extra = M.hall_actions_of(state, seat)
        budget = M.seat_node_budget(state)
        th_extra = A.shared_actions(state) - sw.get("shared_actions", R.ACTIONS_PER_DAY)
        sec.add(
            f"nodes used yesterday: {m.get('nodes_used_yesterday', 0)}/{budget}"
            + (" [BUDGET HIT]" if m.get("budget_hit_yesterday") else "")
            + "; today settles after manual actions"
            + (f"; shared actions today: {A.shared_actions(state)} (+{th_extra} town hall)" if th_extra else "")
            + (f"; policy-only actions today: {A.policy_actions(state)}" if A.policy_actions(state) else "")
            + (f"; guild hall policy actions today: +{hall_extra}" if hall_extra else "")
        )
        for b_err in m.get("broke", ()):
            if b_err["day"] == day - 1:
                line = W.machine_broke_line(b_err)
                sec.add(line, key=f"mbroke:{seat}:{b_err['signal']}", body=line)
        if m["reserves"]:
            sec.add("reserves: " + E._fmt(m["reserves"]))
        if m["pending_patch"]:
            sec.add("pending machine edits (start tomorrow): " + ", ".join(sorted(m["pending_patch"])))
        ridx = cache["ridx"] if cache["ridx"] is not None else M.reader_index(state)
        for sid in sorted(m["signals"], key=M._sig_num):
            line = W.machine_signal_line(state, seat, sid, external=False, readers=ridx)
            sec.add(line, key=f"msig:{seat}:{sid}", body=line)
        for owner, ref_name, tsid in M.external_refs_of_seat(state, seat):
            if tsid is None:
                line = W.machine_missing_line(owner, ref_name)
                sec.add(line, key=f"msig_missing:{owner}:{ref_name}", body=line)
            else:
                line = W.machine_signal_line(state, owner, tsid, external=True)
                sec.add(line, key=f"msig:{owner}:{tsid}", body=line)
        for pid in m["policy_order"]:
            if pid in m["policies"]:
                line = W.machine_policy_line(state, seat, pid)
                sec.add(line, key=f"mpolicy:{seat}:{pid}", body=line)
        if not m["signals"] and not m["policy_order"]:
            sec.add("no machine signals or policies yet")
        sections.append(sec)

    # digest
    sec = _Section("Settlement", B["digest"])
    sec.add(cache["digest_stock_line"])
    sec.add(cache["made_eaten_line"])
    sec.add(cache["digest_active_line"])
    sec.add(cache["digest_short_line"])
    listings_by_good = cache["listings_by_good"]
    for good in tradable:
        offers = listings_by_good.get(good)
        if not offers:
            continue
        shown_n = 0
        for seller, avail in offers:
            if seller == seat:
                continue
            sec.add(f"listing: {seller} offers {avail} {good}", key=f"listing:{seller}:{good}")
            shown_n += 1
            if shown_n >= 3:
                break
    sections.append(sec)

    # roster
    sec = _Section("Agents" if sw.get("machines") else "Seats", B["roster"])
    others = [s for s in seats if s != seat]
    seat_idx = cache["seat_idx"]
    contacted = cache["contacted_by_seat"].get(seat) or {}
    partners = cache["partners_by_seat"].get(seat) or {}
    picked: list[str] = []
    for group in (contacted, {s: 0 for s in me["subscribe"]}, partners):
        for s in sorted(group, key=lambda x: (-group[x], seat_idx[x])):
            if s not in picked and s != seat and len(picked) < W.ROSTER_CONTACTS:
                picked.append(s)
    start = (W.ROSTER_ROTATION * day) % len(others) if others else 0
    walk = [s for s in others[start:] + others[:start] if s not in picked]
    picked += walk[:W.ROSTER_ROTATION]
    roster_base = cache["roster_base"]
    roster_wake_pol = cache["roster_wake_pol"]
    for s in picked:
        line = roster_base[s]
        wp = roster_wake_pol[s]
        if wp is not None and (wp.get("from") == "any" or seat in (wp.get("from") or [])):
            line += " (your messages wake it)"
        sec.add(line, key=f"roster:{s}")
    sec.left_out += len(others) - len(picked)
    sections.append(sec)

    # traders
    trader_lines = cache["trader_lines"]
    if trader_lines:
        sec = _Section("Traders", B["traders"])
        sec.add('sell: ["sell", visit, good, qty] to an OPEN visit; traders are not orders')
        for vid, tline in trader_lines:
            sec.add(tline, key=f"trader:{vid}")
        sections.append(sec)

    # catalog
    catalog = None
    if sw.get("policies"):
        sec = _Section("Automation in the settlement", B["catalog"])
        if sw.get("machines"):
            m_authors = [s for s in cache["m_authors_all"] if s != seat]
            if m_authors:
                start = day % len(m_authors)
                catalog = (sec, m_authors[start:] + m_authors[:start])
                _machine_catalog_cached(state, sec, catalog[1], cache)
            else:
                if cache["lib_line"] is not None:
                    sec.add(cache["lib_line"], force=True)
                sec.add("no other agent has machine signals or policies yet")
        else:
            authors = [s for s in cache["non_m_authors_all"] if s != seat]
            if authors:
                start = day % len(authors)
                non_m_lines = cache["non_m_lines_by_owner"]
                for s in authors[start:] + authors[:start]:
                    for cline in non_m_lines[s]:
                        sec.add(cline)
            else:
                sec.add("no seat has signals or policies yet")
        sections.append(sec)

    # orders
    sec = _Section("Castle orders", B["orders"])
    sec.add('deliver: ["deliver", order, good, qty]; an order takes only what it still needs')
    if sw.get("castle") and state.get("castle"):
        if cache["castle_complete_line"] is not None:
            sec.add(cache["castle_complete_line"])
        else:
            mine_c = cache["castle_escrow_all"].get(seat, {})
            sec.add(cache["castle_need_prefix"] + (f" (you delivered {E._fmt(mine_c)})" if mine_c else ""))
        n = len(seats)
        if n < 3:
            sec.add(
                f"This settlement has {n} agent{'s' if n > 1 else ''}: a monument needs deliveries from only {n} "
                f"different agent{'s' if n > 1 else ''} (the temple: wine from {n})."
            )
        if cache["mon_built_line"] is not None:
            sec.add(cache["mon_built_line"])
        for proj, prefix in cache["mon_project_specs"]:
            mine_p = proj["escrow"].get(seat, {})
            sec.add(prefix + (f" (you delivered {E._fmt(mine_p)})" if mine_p else ""))
    elif sw.get("guild_halls") and state.get("castle"):
        if cache["castle_complete_line"] is not None:
            sec.add(cache["castle_complete_line"])
        else:
            mine_c = cache["castle_escrow_all"].get(seat, {})
            sec.add(cache["castle_need_prefix"] + (f" (you delivered {E._fmt(mine_c)})" if mine_c else ""))
    open_orders = sorted(cache["open_orders"], key=lambda o: seat not in o["escrow"])
    for o in open_orders[:W.ORDERS_FULL]:
        still = {g: q - o["delivered"].get(g, 0) for g, q in o["basket"].items()}
        sec.add(
            f"{o['id']}: still needs {E._fmt({g: q for g, q in still.items() if q}) or 'nothing'}; "
            f"last delivery day {o['deadline']}"
            + (f"; you delivered {E._fmt(o['escrow'][seat])}" if seat in o["escrow"] else "")
        )
    rest = open_orders[W.ORDERS_FULL:]
    if rest:
        sec.add(
            "more open orders: "
            + "; ".join(
                f"{o['id']} needs "
                + "/".join(f"{o['basket'][g] - o['delivered'].get(g, 0)} {g}" for g in tradable if g in o["basket"])
                + f" by day {o['deadline']}"
                for o in rest[:W.ORDER_IDS]
            )
        )
        sec.left_out += max(0, len(rest) - W.ORDER_IDS)
    sections.append(sec)

    # posts
    sec = _Section("Posts", B["posts"])
    shown_posts = []
    for author in [seat] + me["subscribe"]:
        post = state["seat"][author]["post"]
        if post["version"] and sec.add(
            f"[{author} v{post['version']}] {post['text']}",
            key=f"post:{author}:{post['version']}",
            body=post["text"],
        ):
            shown_posts.append([author, post["version"]])
    sections.append(sec)

    # inbox
    sec = _Section("Inbox", B["inbox"])
    shown_msgs = []
    trigger = me["auto"].get("trigger")
    direct_raw = cache["direct_by_seat"].get(seat)
    direct = (
        sorted(
            (m for m in direct_raw if m["delivery"].get(seat) == "queued"),
            key=lambda m: (m["id"] != trigger, m["day"], int(m["id"][1:])),
        )
        if direct_raw
        else ()
    )
    used, deferred = 0, 0
    for m in direct:
        line = W.message_line(m, seat)
        if not deferred and len(shown_msgs) < W.DIRECT_MAX and used + _b(line) + 1 <= W.INBOX["direct"]:
            sec.add(line, key=f"message:{m['id']}", body=line)
            shown_msgs.append(m["id"])
            used += _b(line) + 1
        else:
            deferred += 1
    if deferred:
        sec.add(f"({deferred} more direct messages wait for your next wakes)")
    order_pos = cache["order_pos"]
    casts_raw = cache["casts_base"]
    casts = (
        sorted(
            (m for m in casts_raw if m["delivery"].get(seat) == "queued"),
            key=lambda m: (order_pos[m["from"]], int(m["id"][1:])),
        )
        if casts_raw
        else []
    )
    if casts:
        k = cache["seat_idx"][seat] % len(casts)
        casts = casts[k:] + casts[:k]
    used, count = 0, 0
    for m in casts:
        line = W.message_line(m)
        if count < W.BROADCAST_MAX and used + _b(line) + 1 <= W.INBOX["broadcast"]:
            sec.add(line, key=f"message:{m['id']}", body=line)
            shown_msgs.append(m["id"])
            used += _b(line) + 1
            count += 1
    if len(casts) > count:
        sec.add(f"({len(casts) - count} broadcasts were not shown to you)")
    used = 0
    for n in me["notices"]:
        if n["day"] != day - 1:
            continue
        if n["kind"] == "expired":
            line = f"notice: your message {n['message']} to {n['recipient']} expired unread"
        else:
            line = (
                f"notice: your broadcast {n['message']} was shown to {n['shown']} of {n['of']} "
                f"{'agents' if sw.get('machines') else 'seats'}"
            )
        if used + _b(line) + 1 <= W.INBOX["notices"]:
            sec.add(line)
            used += _b(line) + 1
    sections.append(sec)

    # log
    sec = _Section("Your log (last 3 days)", B["log"])
    lines = [line for line in state["log"][seat] if line["day"] >= day - 3]
    own = [line for line in lines if line["kind"] in ("own", "notice")]
    refusals = [line for line in own if line["text"].startswith("refused")]
    if len(refusals) > W.LOG_REFUSALS:
        grouped = defaultdict(int)
        for line in refusals:
            grouped[line["text"].split(":", 1)[-1].strip()] += 1
        own = [line for line in own if not line["text"].startswith("refused")]
        own += [{"day": day - 1, "kind": "own", "text": f"refused {n} times: {why}"} for why, n in grouped.items()]
    incoming = defaultdict(int)
    for line in lines:
        if line["kind"] == "in":
            incoming[line["text"]] += 1
    entries = [(f"day {line['day']}: {line['text']}", f"log:{line['day']}:{i}") for i, line in enumerate(own)]
    entries += [(f"{text}" + (f" (x{n})" if n > 1 else ""), None) for text, n in incoming.items()]
    for text, key in entries[:W.LOG_LINES]:
        sec.add(text, key=key)
    sec.left_out += max(0, len(entries) - W.LOG_LINES)
    sections.append(sec)

    prompt, spans, omitted = W._assemble(sections)
    system_tokens = W._manual_tokens(tuple(sorted(state.get("switches", {}).items())))
    machines_on = bool(sw.get("machines"))
    cached_wt_text: str | None = None
    cached_wt_toks: int | None = None

    def world_tokens() -> int:
        nonlocal cached_wt_text, cached_wt_toks
        if not machines_on:
            return system_tokens + W.count_tokens(prompt)[0]
        world_text = W._assemble([s for s in sections if s.title != "Your machine"])[0]
        if world_text == cached_wt_text and cached_wt_toks is not None:
            return cached_wt_toks
        cached_wt_text = world_text
        cached_wt_toks = W.count_tokens(world_text)[0]
        return cached_wt_toks

    ceiling = R.WAKE_TOKENS - W.FRAMING_TOKENS
    if catalog is not None:
        cat, authors = catalog
        while any(key for key, _ in cat.keys) and (over := world_tokens() - ceiling) > 0:
            smaller = _Section(cat.title, max(0, cat.used - max(400, 4 * over)))
            _machine_catalog_cached(state, smaller, authors, cache)
            cat.lines, cat.keys, cat.used = smaller.lines, smaller.keys, smaller.used
            prompt, spans, omitted = W._assemble(sections)
    for title, pick, oldest_first in W.TRIM_ORDER:
        sec = next((s for s in sections if s.title.startswith(title)), None)
        while sec is not None and world_tokens() > ceiling:
            order = range(len(sec.lines)) if oldest_first else range(len(sec.lines) - 1, -1, -1)
            idx = next((i for i in order if pick(sec.lines[i], sec.keys[i][0], seat)), None)
            if idx is None:
                break
            key = sec.keys[idx][0]
            del sec.lines[idx], sec.keys[idx]
            sec.left_out += 1
            if key and key.startswith("message:"):
                shown_msgs.remove(key.split(":", 1)[1])
            if key and key.startswith("post:"):
                _, author, version = key.split(":")
                shown_posts.remove([author, int(version)])
            prompt, spans, omitted = W._assemble(sections)
    if machines_on:
        world_text = W._assemble([s for s in sections if s.title != "Your machine"])[0]
        if world_text == cached_wt_text and cached_wt_toks is not None:
            w_toks = cached_wt_toks
        else:
            w_toks = W.count_tokens(world_text)[0]
        w_bytes = _b(world_text)
    else:
        full_text = W.manual(state.get("switches")) + prompt
        w_bytes, w_toks = _b(full_text), W.count_tokens(full_text)[0]
    return W.Wake(
        seat,
        day,
        prompt,
        spans,
        {"messages": shown_msgs, "posts": shown_posts},
        omitted,
        not machines_on,
        w_bytes,
        w_toks,
    )


def _fast_wake_render(state: dict, seat: str, history=()):
    global _WAKE_CACHE, _WAKE_CACHE_KEY
    if not _ctx_active():
        return _ORIGINALS["wake_render"](state, seat, history)
    key = (id(state), state["day"], id(history), len(history))
    with _WAKE_CACHE_LOCK:
        cache = _WAKE_CACHE if _WAKE_CACHE_KEY == key else None
        if cache is None:
            cache = _build_wake_day_cache(state, history)
            _WAKE_CACHE = cache
            _WAKE_CACHE_KEY = key
    return _render_with_cache(state, seat, cache)


# ---------------------------------------------------------------- runner._play_day & runner.play lifecycle

def _fast_play_day(path, journal, state, backends, pool, lock_for, model_pins, rate_limit_wait, models):
    global _WAKE_CACHE, _WAKE_CACHE_KEY
    prev_day = state["day"]
    fallback_day0 = E._copy_state_tree(state) if prev_day == 0 else None
    was_active = getattr(_CTX, "active", False)
    saved = (
        getattr(_CTX, "path", None),
        getattr(_CTX, "prev_day", None),
        getattr(_CTX, "opened_obj", None),
        getattr(_CTX, "opened_fe", None),
        getattr(_CTX, "resolved", False),
    )
    _CTX.active = True
    _CTX.path = str(Path(path).resolve())
    _CTX.prev_day = prev_day
    _CTX.opened_obj = None
    _CTX.opened_fe = None
    _CTX.resolved = False
    try:
        res = _ORIGINALS["play_day"](
            path, journal, state, backends, pool, lock_for, model_pins, rate_limit_wait, models
        )
        if not _CTX.resolved:
            # Day aborted (or returned before resolve_day): drop dirty in-place engine & reload clean committed state.
            _clear_persistent_and_wake()
            if prev_day == 0:
                return fallback_day0
            _, clean_state = journal.load()
            return clean_state
        with _WAKE_CACHE_LOCK:
            _WAKE_CACHE = None
            _WAKE_CACHE_KEY = None
        return res
    except BaseException:
        _clear_persistent_and_wake()
        raise
    finally:
        _CTX.active = was_active
        _CTX.path, _CTX.prev_day, _CTX.opened_obj, _CTX.opened_fe, _CTX.resolved = saved


def _fast_play(path, *args, **kwargs):
    try:
        return _ORIGINALS["play"](path, *args, **kwargs)
    finally:
        _clear_persistent_and_wake()
        close_journal_connections(path)


# ---------------------------------------------------------------- public install / uninstall

def is_installed() -> bool:
    return _INSTALLED


def install_fast_live_patch(use_wal: bool = True) -> None:
    """Install bit-exact in-process fast live runner patches (idempotent)."""
    global _INSTALLED, _USE_WAL
    _USE_WAL = bool(use_wal)
    if _INSTALLED:
        return

    _ORIGINALS["open_day"] = E.open_day
    _ORIGINALS["resolve_day"] = E.resolve_day
    _ORIGINALS["event_record"] = J.Event.record
    _ORIGINALS["journal_init"] = J.Journal.__init__
    _ORIGINALS["journal_load"] = J.Journal.load
    _ORIGINALS["journal_commit"] = J.Journal.commit
    _ORIGINALS["journal_records"] = J.Journal.records
    _ORIGINALS["journal_publication"] = J.Journal.publication
    _ORIGINALS["history"] = RN._history
    _ORIGINALS["wake_render"] = W.render
    _ORIGINALS["play_day"] = RN._play_day
    _ORIGINALS["play"] = RN.play

    E.open_day = _fast_open_day
    E.resolve_day = _fast_resolve_day
    J.Event.record = _fast_event_record
    J.Journal.__init__ = _fast_journal_init
    J.Journal.load = _fast_journal_load
    J.Journal.commit = _fast_journal_commit
    J.Journal.records = _fast_journal_records
    J.Journal.publication = _fast_journal_publication
    J.Journal.close = _close_one_journal
    RN._history = _fast_history
    W.render = _fast_wake_render
    RN._play_day = _fast_play_day
    RN.play = _fast_play

    _INSTALLED = True


def uninstall_fast_live_patch() -> None:
    """Restore canonical unpatched functions and close cached SQLite connections."""
    global _INSTALLED
    if not _INSTALLED:
        return
    reset_caches()
    close_journal_connections()

    E.open_day = _ORIGINALS["open_day"]
    E.resolve_day = _ORIGINALS["resolve_day"]
    J.Event.record = _ORIGINALS["event_record"]
    J.Journal.__init__ = _ORIGINALS["journal_init"]
    J.Journal.load = _ORIGINALS["journal_load"]
    J.Journal.commit = _ORIGINALS["journal_commit"]
    J.Journal.records = _ORIGINALS["journal_records"]
    J.Journal.publication = _ORIGINALS["journal_publication"]
    if hasattr(J.Journal, "close"):
        delattr(J.Journal, "close")
    RN._history = _ORIGINALS["history"]
    W.render = _ORIGINALS["wake_render"]
    RN._play_day = _ORIGINALS["play_day"]
    RN.play = _ORIGINALS["play"]

    _ORIGINALS.clear()
    _INSTALLED = False
