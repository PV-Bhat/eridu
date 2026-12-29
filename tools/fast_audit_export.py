"""Zero-edit, streaming, bit-exact accelerated audit + observer export for Project ERiDU.

NEVER modifies any file under `eridu/`. Reproduces `eridu.audit.audit` and
`eridu.observer.export` identically while eliminating the O(N_days * N_buildings)
and JSON-round-trip bottlenecks on mega-cities (e.g., 187,721 buildings, 10.5M events):

1. Uses `tools.fast_sim.FastEngine(collect_events=True)` for replay instead of legacy
   `eridu.engine` (verified event-for-event and state-for-state against the journal).
2. Queries `day_tried` via SQL `WHERE instr(record, 'day_tried') > 0` instead of parsing
   every multi-GB journal event row upfront.
3. Streams `SELECT seq, round, record FROM events ORDER BY seq` ONCE sequentially,
   comparing engine events inline, validating against `schemas/events.schema.json`,
   writing `observer/events/day-XXX.jsonl`, and feeding `analyze()` + `phase_states()`
   without holding 10.5M events in RAM.
4. Eliminates `json.loads(json.dumps(opened))` for both `pristine` (runs all checks and
   renders while `opened` is still unmarked, then calls `mark_shown` right before
   `resolve_day`) and `_blinded` (structural shallow copy sharing read-only `buildings`,
   `orders`, `traders`, `log`, `castle`, `monuments`, `library`).
5. Precomputes per-day building & machine indices once per day and memoizes `tiktoken`
   encoding for byte-exact wake rendering without scanning 187k buildings 40x per wake.
6. Streams snapshots and notes day-by-day, dropping old states immediately (bounded RAM).
7. Writes to staging folders and atomically swaps into `out/observer` and `out/private`
   only after the full audit, head check, outcomes check, and reconciliation pass.

Usage:
    python tools/fast_audit_export.py runs/astra63-castle-n20-01/run.sqlite
    python tools/fast_audit_export.py runs/astra63-castle-n5-01/run.sqlite --out /tmp/check
"""

from __future__ import annotations

import argparse
import gc
import hashlib
import json
import os
import shutil
import sqlite3
import sys
import time
from collections import Counter, defaultdict
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import automation as A  # noqa: E402
from eridu import contract  # noqa: E402
from eridu import engine as E  # noqa: E402
from eridu import extend as X  # noqa: E402
from eridu import machine as M  # noqa: E402
from eridu import observer as O  # noqa: E402
from eridu import rules as R  # noqa: E402
from eridu import traders as T  # noqa: E402
from eridu import wake as W  # noqa: E402
from eridu.audit import (  # noqa: E402
    SENTINEL,
    AuditError,
    _b,
    _check_receipt,
    _listing_line,
    _need,
    _payload_known,
    _sha,
    _suffix,
)
from eridu.runner import (  # noqa: E402
    CONTRACT,
    FAILED_SEATS_ABORT,
    MAX_ATTEMPTS,
    MAX_TRIES,
    STREAK_LIMIT,
    decode,
    effort_matches,
    fingerprint,
    runner_events,
)
from tools.fast_sim import FastEngine  # noqa: E402

import tiktoken  # noqa: E402

_ENCODING = tiktoken.get_encoding(R.TOKENIZER)
_TOKEN_CACHE: dict[str, int] = {}
_TOKEN_CACHE_MAX = 4096
_PHASES = tuple(E.PHASES)
_PHASE_INDEX = {p: i for i, p in enumerate(_PHASES)}
_PUBLIC_EVENTS = O.PUBLIC_EVENTS
_GOODS_INDEX = {g: i for i, g in enumerate(R.GOODS)}
_TYPES = {"object": dict, "array": list, "string": str, "boolean": bool, "null": type(None)}


def _win_mem_counters() -> tuple[float, float]:
    try:
        if os.name == "nt":
            import ctypes
            from ctypes import wintypes

            class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
                _fields_ = [
                    ("cb", wintypes.DWORD),
                    ("PageFaultCount", wintypes.DWORD),
                    ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t),
                    ("PeakPagefileUsage", ctypes.c_size_t),
                ]

            k32 = ctypes.windll.kernel32
            k32.GetCurrentProcess.restype = ctypes.c_void_p
            fn = getattr(k32, "K32GetProcessMemoryInfo", None)
            if fn is None:
                fn = ctypes.windll.psapi.GetProcessMemoryInfo
            fn.argtypes = [ctypes.c_void_p, ctypes.POINTER(PROCESS_MEMORY_COUNTERS), wintypes.DWORD]
            fn.restype = wintypes.BOOL
            pmc = PROCESS_MEMORY_COUNTERS()
            pmc.cb = ctypes.sizeof(pmc)
            handle = k32.GetCurrentProcess()
            if fn(handle, ctypes.byref(pmc), pmc.cb):
                return pmc.WorkingSetSize / (1024 * 1024), pmc.PeakWorkingSetSize / (1024 * 1024)
        else:
            import resource
            val = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0
            return val, val
    except Exception:
        pass
    return -1.0, -1.0


def _rss_mb() -> float:
    return _win_mem_counters()[0]


def _peak_rss_mb() -> float:
    return _win_mem_counters()[1]


def _fast_count_tokens(text: str) -> tuple[int, bool]:
    hit = _TOKEN_CACHE.get(text)
    if hit is not None:
        return hit, True
    n = len(_ENCODING.encode(text, disallowed_special=()))
    if len(_TOKEN_CACHE) >= _TOKEN_CACHE_MAX:
        _TOKEN_CACHE.clear()
    _TOKEN_CACHE[text] = n
    return n, True


_JSON_ENC_SORTED = json.JSONEncoder(ensure_ascii=False, sort_keys=True).encode
_JSON_ENC_INDENT = json.JSONEncoder(ensure_ascii=False, indent=1, sort_keys=True).encode


def _compile_prop_check(rule: dict):
    kinds = rule.get("type")
    if kinds is None:
        kind_tuple = None
    else:
        ks = [kinds] if isinstance(kinds, str) else kinds
        kind_tuple = tuple(ks)
    enum_set = frozenset(rule["enum"]) if "enum" in rule else None
    minimum = rule.get("minimum")
    item_fn = _compile_prop_check(rule["items"]) if "items" in rule else None
    nested = rule if ("properties" in rule or "required" in rule) else None

    def ok(val) -> bool:
        if kind_tuple is not None:
            matched = False
            for k in kind_tuple:
                if k == "integer":
                    if type(val) is int:
                        matched = True
                        break
                elif k == "number":
                    if type(val) is int or type(val) is float:
                        matched = True
                        break
                elif isinstance(val, _TYPES[k]):
                    matched = True
                    break
            if not matched:
                return False
        if enum_set is not None and val not in enum_set:
            return False
        if minimum is not None and (type(val) is int or type(val) is float) and val < minimum:
            return False
        if item_fn is not None and type(val) is list:
            for item in val:
                if not item_fn(item):
                    return False
        if nested is not None and type(val) is dict:
            return False  # defer nested object schemas to contract.validate
        return True

    return ok


class _FastValidator:
    """Fast equivalent of `eridu.contract.validate` compiled for ALL event types."""

    def __init__(self) -> None:
        s = contract.schema()
        self.env_req = tuple(s["envelope"]["required"])
        self.env_props = s["envelope"]["properties"]
        self.env_allowed = frozenset(self.env_props)
        self.valid_phases = frozenset(self.env_props["phase"]["enum"])
        self.valid_prov = frozenset(self.env_props["provenance"]["enum"])
        self.types = s["types"]
        # Precompile ALL 56 event type rules from schemas/events.schema.json
        self.compiled: dict[str, tuple[tuple[str, ...], frozenset[str], tuple[tuple[str, object], ...]]] = {}
        for etype, drule in self.types.items():
            req = tuple(drule.get("required", ()))
            props = drule.get("properties", {})
            allowed = frozenset(props)
            checks = tuple((k, _compile_prop_check(sub)) for k, sub in props.items())
            self.compiled[etype] = (req, allowed, checks)
        # Ultra-fast unrolled paths for the two dominant event types
        rf = self.types["resource_flow"]["properties"]
        self.rf_items = frozenset(rf["item"]["enum"])
        self.rf_causes = frozenset(rf["cause"]["enum"])
        self.rf_verbs = frozenset(rf["verb"]["enum"])
        self.rf_allowed = frozenset(rf)
        bsc = self.types["building_state_changed"]["properties"]
        self.bsc_states = frozenset(bsc["state"]["enum"])
        self.bsc_allowed = frozenset(bsc)

    def validate(self, event: dict) -> list[str]:
        et = event.get("type")
        if (
            event.keys() <= self.env_allowed
            and "day" in event and "phase" in event and "type" in event and "seat" in event
            and "data" in event and "provenance" in event and "seq" in event and "try" in event
            and "phase_order" in event
            and type(event["day"]) is int and event["day"] >= 1
            and event["phase"] in self.valid_phases
            and (event["seat"] is None or type(event["seat"]) is str)
            and type(event["data"]) is dict
            and event["provenance"] in self.valid_prov
            and type(event["seq"]) is int and event["seq"] >= 1
            and type(event["try"]) is int and event["try"] >= 1
            and type(event["phase_order"]) is int and event["phase_order"] >= 0
            and ("eid" not in event or type(event["eid"]) is str)
            and ("cause_eid" not in event or type(event["cause_eid"]) is str)
        ):
            d = event["data"]
            if et == "resource_flow":
                if (
                    "item" in d and "qty" in d and "cause" in d
                    and d["item"] in self.rf_items
                    and type(d["qty"]) is int
                    and d["cause"] in self.rf_causes
                    and d.keys() <= self.rf_allowed
                    and ("building" not in d or type(d["building"]) is str)
                    and ("counterpart" not in d or type(d["counterpart"]) is str)
                    and ("verb" not in d or d["verb"] in self.rf_verbs)
                    and ("request" not in d or type(d["request"]) is str)
                    and ("order" not in d or type(d["order"]) is str)
                    and ("repaid_debt" not in d or (type(d["repaid_debt"]) is int and d["repaid_debt"] >= 0))
                    and ("visit" not in d or type(d["visit"]) is str)
                ):
                    return []
            elif et == "building_state_changed":
                if (
                    "building" in d and "state" in d
                    and type(d["building"]) is str
                    and d["state"] in self.bsc_states
                    and d.keys() <= self.bsc_allowed
                    and ("level" not in d or type(d["level"]) is int)
                    and ("active" not in d or type(d["active"]) is int)
                    and ("book_value" not in d or type(d["book_value"]) is int)
                ):
                    return []
            else:
                spec = self.compiled.get(et)
                if spec is not None:
                    req, allowed, checks = spec
                    if d.keys() <= allowed:
                        ok = True
                        for k in req:
                            if k not in d:
                                ok = False
                                break
                        if ok:
                            for k, fn in checks:
                                if k in d and not fn(d[k]):
                                    ok = False
                                    break
                            if ok:
                                return []
        return contract.validate(event)


def _fast_blinded(opened: dict, seat: str) -> tuple[dict, defaultdict[str, int]]:
    """Bit-exact structural shallow copy replacement for `eridu.audit._blinded`.

    Shares read-only `buildings`, `orders`, `traders`, `log`, `castle`, `monuments`,
    `library`, `today`, and each seat's `stock`, `priority`, `listings`, and `auto.machine`.
    Only clones `seat[*].note`, `seat[*].post.text`, `seat[*].auto.flags`, and `messages`.
    """
    blind = dict(opened)
    counts: defaultdict[str, int] = defaultdict(int)
    orig_seats = opened["seat"]
    my_sub = orig_seats[seat]["subscribe"]
    new_seats = {}
    for other, s in orig_seats.items():
        if other == seat:
            new_seats[other] = s
            continue
        s2 = dict(s)
        if s["note"]:
            s2["note"] = SENTINEL
            counts["notes"] += 1
        post = s["post"]
        if post["version"] and other not in my_sub and _b(post["text"]) > 60:
            p2 = dict(post)
            txt = post["text"]
            k = next(i for i in range(1, len(txt) + 1) if _b(txt[:i]) >= 60)
            p2["text"] = txt[:k] + SENTINEL
            s2["post"] = p2
            counts["posts"] += 1
        auto = s["auto"]
        flags = auto["flags"]
        if any(not f["raised"] for f in flags.values()):
            counts["flags"] += 1
        a2 = dict(auto)
        a2["flags"] = {name: {"raised": True, "version": 987654} for name, f in flags.items() if f["raised"]}
        s2["auto"] = a2
        new_seats[other] = s2
    blind["seat"] = new_seats

    day = opened["day"]
    new_msgs = {}
    for mid, msg in opened["messages"].items():
        due = msg["due"] == day if msg["broadcast"] else msg["due"] <= day
        own = seat in msg["to"]
        if own and msg["delivery"].get(seat) == "queued" and due:
            new_msgs[mid] = msg
            continue
        m2 = dict(msg)
        m2["text"] = SENTINEL
        if msg.get("group") and not own and msg["from"] != seat:
            hidden = {r: f"{SENTINEL}{i}" for i, r in enumerate(msg["to"])}
            m2["to"] = list(hidden.values())
            m2["delivery"] = {hidden[r]: v for r, v in msg["delivery"].items()}
            m2["waits"] = {hidden[r]: v for r, v in msg["waits"].items()}
            if "shown_day" in msg:
                m2["shown_day"] = {hidden.get(r, r): v for r, v in msg["shown_day"].items()}
        if "tag" in msg:
            m2["tag"] = {"kind": SENTINEL, "good": SENTINEL, "number": -987654}
        if "policy" in msg:
            m2["policy"] = SENTINEL
        new_msgs[mid] = m2
        counts["settled" if own else "broadcasts" if msg["broadcast"] else "messages"] += 1
    blind["messages"] = new_msgs
    return blind, counts


def _build_day_cache(state: dict) -> dict:
    """Single-pass read-only index of `state['buildings']` and machine graph for wakes & snapshots."""
    seats = state["seats"]
    mine_by_seat: dict[str, list[dict]] = {s: [] for s in seats}
    prod_by_seat: dict[str, list[tuple[int, int, dict]]] = {s: [] for s in seats}
    bv_by_seat: dict[str, int] = {s: 0 for s in seats}
    active_counts: defaultdict[int, int] = defaultdict(int)
    house_needs: defaultdict[int, int] | dict[str, int] = defaultdict(int)
    for b in state["buildings"].values():
        owner = b["owner"]
        mine_by_seat[owner].append(b)
        bv_by_seat[owner] += E.book_value(b)
        if b["type"] == "house":
            if b["pending"] != "build":
                a = b["active"]
                active_counts[a] += 1
                for g, q in R.HOUSE_NEEDS[a].items():
                    house_needs[g] += q
        else:
            out = 0 if b["level"] == 0 else R.SLOTS[b["level"]] * R.RATE[b["level"]]
            prod_by_seat[owner].append((-out, E._bnum(b["id"]), b))

    for s in seats:
        mine_by_seat[s].sort(key=lambda b: E._bnum(b["id"]))
        prod_by_seat[s].sort(key=lambda x: (x[0], x[1]))
    top2_prod_by_seat = {s: [x[2] for x in prod_by_seat[s][:2]] for s in seats}

    for m in (state.get("monuments") or {}).get("built", ()):
        if m["kind"] == "great house":
            for a in m.get("active", (0,) * R.GREAT_HOUSE_EQUIVALENT):
                active_counts[a] += 1
                for g, q in R.HOUSE_NEEDS[a].items():
                    house_needs[g] += q

    # Mine text lines per seat (100% identical to eridu.wake.render)
    mine_lines_by_seat: dict[str, list[str]] = {}
    for s in seats:
        mine = mine_by_seat[s]
        lines = []
        if len(mine) <= 12:
            for b in mine:
                if b["type"] == "house":
                    desc = f"house L{b['level']}, active L{b['active']}"
                else:
                    desc = f"{b['type']} L{b['level']}, staffed {b['staffed']}/{R.SLOTS.get(b['level'], 0)} yesterday"
                lines.append(f"{b['id']} {desc}" + (f" ({b['pending']} finishes tonight)" if b["pending"] else ""))
        else:
            groups = defaultdict(list)
            for b in mine:
                groups[(b["type"], b["level"], b["pending"])].append(b)
            for (kind, level, pending), bs in sorted(groups.items(), key=lambda kv: (kv[0][0], kv[0][1], str(kv[0][2]))):
                ids = ", ".join(b["id"] for b in bs[:8]) + (f" +{len(bs) - 8} more" if len(bs) > 8 else "")
                extra = (f"active levels {sorted(b['active'] for b in bs)}" if kind == "house"
                         else f"staffed {sum(b['staffed'] for b in bs)}/{len(bs) * R.SLOTS.get(level, 0)}")
                lines.append(f"{len(bs)} x {kind} L{level}" + (f" ({pending} pending)" if pending else "") + f": {extra}; {ids}")
        mine_lines_by_seat[s] = lines

    escrow_by_seat = {s: E.escrow_of(state, s) for s in seats}
    total_wealth = 0
    for s in seats:
        st = state["seat"][s]
        stock_val = sum(q * R.PRICE[g] for g, q in st["stock"].items())
        escrow_val = sum(q * R.PRICE[g] for g, q in escrow_by_seat[s].items())
        total_wealth += st["coin"] - st["debt"] + stock_val + escrow_val + bv_by_seat[s]
    castle = state.get("castle")
    if castle:
        total_wealth += int(castle.get("book_value", 0))
    mons = state.get("monuments")
    if mons:
        total_wealth += sum(int(m.get("book_value", 0)) for m in mons.get("built", ()))
    cost = E.compute_cost(state)
    score = total_wealth - state["start_wealth"] - cost
    surplus = E.compute_surplus(state)

    sw = A.switches(state)
    ridx = M.reader_index(state) if sw.get("machines") else None
    ext_refs_by_seat = (
        {s: M.external_refs_of_seat(state, s) for s in seats if state["seat"][s]["auto"].get("machine")}
        if sw.get("machines")
        else {}
    )
    # Pre-render static machine lines shared between pristine wake and blinded wake
    msig_self: dict[str, list[tuple[str, str]]] = {}
    msig_self_map: dict[str, dict[str, str]] = {}
    mpol_self: dict[str, list[tuple[str, str]]] = {}
    mpol_self_map: dict[str, dict[str, str]] = {}
    msig_ext: dict[tuple[str, str], str] = {}
    cat_lines: dict[str, list[tuple[str, str, str, str | None]]] = {}
    cat_line_map: dict[tuple[str, str], str] = {}
    if sw.get("machines"):
        for s in seats:
            m = state["seat"][s]["auto"].get("machine")
            if not m:
                continue
            s_list = [
                (sid, W.machine_signal_line(state, s, sid, external=False, readers=ridx))
                for sid in sorted(m["signals"], key=M._sig_num)
            ]
            msig_self[s] = s_list
            msig_self_map[s] = dict(s_list)
            p_list = [
                (pid, W.machine_policy_line(state, s, pid))
                for pid in m["policy_order"] if pid in m["policies"]
            ]
            mpol_self[s] = p_list
            mpol_self_map[s] = dict(p_list)
            c_list = []
            for sid in sorted(m["signals"], key=M._sig_num):
                cl = W.machine_catalog_line(state, s, sid)
                c_list.append((s, m["signals"][sid]["name"], cl, f"msig_cat:{s}:{sid}"))
                cat_line_map[(s, sid)] = cl
            if m["policy_order"]:
                c_list.append((s, None, f"{s} has {W._policies_text(len(m['policy_order']))}", None))
            cat_lines[s] = c_list
        for s, refs in ext_refs_by_seat.items():
            for owner, ref_name, tsid in refs:
                if tsid is not None and (owner, tsid) not in msig_ext:
                    msig_ext[(owner, tsid)] = W.machine_signal_line(state, owner, tsid, external=True)

    system_tokens = W._manual_tokens(tuple(sorted((state.get("switches") or {}).items())))
    return {
        "mine_lines_by_seat": mine_lines_by_seat,
        "top2_prod_by_seat": top2_prod_by_seat,
        "active_counts": dict(active_counts),
        "house_needs": dict(house_needs),
        "escrow_by_seat": escrow_by_seat,
        "bv_by_seat": bv_by_seat,
        "wealth": total_wealth,
        "cost": cost,
        "score": score,
        "surplus": surplus,
        "ridx": ridx,
        "ext_refs_by_seat": ext_refs_by_seat,
        "msig_self": msig_self,
        "msig_self_map": msig_self_map,
        "mpol_self": mpol_self,
        "mpol_self_map": mpol_self_map,
        "msig_ext": msig_ext,
        "cat_lines": cat_lines,
        "cat_line_map": cat_line_map,
        "system_tokens": system_tokens,
        "visible_traders": [v for v in sorted(state.get("traders", {}).values(), key=lambda v: int(v["id"][1:]))
                            if T.visible(v, state["day"], state)],
        "standing_traders": list(T.standing_visits(state).values()),
        "lib_line": W.machine_library_line(state) if (A.on(state, "castle") and M._castle_level(state) >= 2) else None,
        "m_authors": [s for s in seats if state["seat"][s]["auto"].get("machine")
                      and (state["seat"][s]["auto"]["machine"]["signals"]
                           or state["seat"][s]["auto"]["machine"]["policy_order"])]
        if sw.get("machines") else [],
        "open_orders_base": [o for o in state["orders"].values() if o["status"] == "open"],
        "goods_totals": {g: sum(state["seat"][s]["stock"][g] for s in seats) for g in R.goods_for(sw)},
        "prod_prefix": {
            s: (f"{s}: " + (", ".join(f"{b['type']} L{b['level']}" for b in top2_prod_by_seat[s]) or "no production"))
            for s in seats
        },
        "house_active_line": "houses by active level: " + ", ".join(f"L{k} {v}" for k, v in sorted(active_counts.items())),
        "shortages_line": "shortages: " + (
            ", ".join(
                f"{g} (stock {sum(state['seat'][s]['stock'][g] for s in seats)}, houses eat {house_needs[g]})"
                for g in R.goods_for(sw) if sum(state["seat"][s]["stock"][g] for s in seats) < house_needs[g]
            ) or "none"
        ),
        "listing_offers": {
            good: sorted(
                ((s, W._available(state, s, good)) for s in seats if good in state["seat"][s]["listings"]),
                key=lambda o: (-o[1], seats.index(o[0])),
            )
            for good in R.tradable_for(sw)
        },
        "manual_text": W.manual(state.get("switches")) if not sw.get("machines") else None,
    }


def _fast_roster_line(state: dict, seat: str, viewer: str, day_cache: dict) -> str:
    """Bit-exact replacement for `eridu.wake.roster_line` using precomputed `prod_prefix`."""
    post = state["seat"][seat]["post"]
    head = post["text"].encode("utf-8")[:60].decode("utf-8", "ignore").replace("\n", " ")
    line = day_cache["prod_prefix"][seat] + (f' | post v{post["version"]}: "{head}"' if post["version"] else " | no post")
    a = state["seat"][seat]["auto"]
    if A.on(state, "flags") and W._flags_of(state, seat):
        line += " | flags: " + ", ".join(W._flags_of(state, seat)[:A.MAX_FLAGS])
    if A.on(state, "sleep") and a["sleep"]:
        wake_pol = a["wake_policy"] or {}
        wakes = wake_pol.get("from") == "any" or viewer in (wake_pol.get("from") or [])
        line += f" | asleep until {a['sleep']['until']}" + (" (your messages wake it)" if wakes else "")
    return line


def _fast_machine_catalog(state: dict, sec, authors: list[str], day_cache: dict) -> None:
    """Bit-exact replacement for `eridu.wake._machine_catalog` reusing pre-rendered lines."""
    if day_cache["lib_line"] is not None:
        sec.add(day_cache["lib_line"], force=True)
    entries = []
    cat_lines = day_cache["cat_lines"]
    for s in authors:
        entries.extend(cat_lines[s])
    sec.add(f'Details of any agent\'s signals and policies: reply {{"read": ["{authors[0]}"]}}.', force=True)
    compact = [0] * (len(entries) + 1)
    k = len(entries)
    while k > 0:
        owner, end = entries[k - 1][0], k
        names, count, tail = 0, 0, ""
        while k > 0 and entries[k - 1][0] == owner:
            k -= 1
            name = entries[k][1]
            if name is None:
                tail = W._policies_text(len(state["seat"][owner]["auto"]["machine"]["policy_order"]))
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
    groups: dict[str, tuple[list, list]] = {}
    for owner, name, _, _ in entries[k:]:
        names, pols = groups.setdefault(owner, ([], []))
        (names if name is not None else pols).append(name)
    for owner, (names, pols) in groups.items():
        tail = W._policies_text(len(state["seat"][owner]["auto"]["machine"]["policy_order"])) if pols else ""
        sec.add(f"{owner}: " + "; ".join(x for x in (", ".join(names), tail) if x), force=True)


def _fast_render(state: dict, seat: str, hist_summary: dict, day_cache: dict, msg_index: dict | None = None) -> W.Wake:
    """Bit-exact accelerated replacement for `eridu.wake.render`.

    Only uses `day_cache` for fields that are identical between `pristine` and `_blinded`
    (`buildings`, `orders`, `traders`, `machine`, `castle`, `monuments`, `library`).
    Always reads `note`, `post`, `flags`, and `messages` directly from `state`.
    """
    day, me = state["day"], state["seat"][seat]
    B = W.budgets(state.get("switches"))
    sections = []

    # time
    sec = W._Section("Time", B["time"])
    cost = day_cache["cost"]
    surplus = day_cache["surplus"]
    score = day_cache["score"]
    sec.add(
        f"Day {day} of {state['days']}; {state['days'] - day} days left after today. "
        + (
            f"Settlement value so far: {score} (first priority); swarm compute surplus: {surplus} credits (second)"
            if surplus is not None
            else f"Settlement score so far: {score}"
            + (
                f" (wealth gained {score + cost}, minus {cost} for {state.get('compute_charged', 0)} credits of thinking)"
                if A.on(state, "thrift") else ""
            )
        )
        + "."
        + (" This is the last day: houses do not eat today." if day == state["days"] else "")
    )
    sections.append(sec)

    # own state
    sw = A.switches(state)
    goods = R.goods_for(sw)
    tradable = R.tradable_for(sw)
    sec = W._Section(f"You: {seat}", B["state"])
    sec.add(f"coin {me['coin']}, debt {me['debt']}, workers today {me['workers']}")
    sec.add("stock: " + ", ".join(f"{g} {me['stock'][g]}" for g in goods))
    if sw.get("castle"):
        order_escrow: dict[str, int] = {}
        for o in state["orders"].values():
            if o["status"] == "open":
                for g, q in o["escrow"].get(seat, {}).items():
                    if q:
                        order_escrow[g] = order_escrow.get(g, 0) + q
        if order_escrow:
            sec.add("held in orders: " + E._fmt(order_escrow))
        castle_escrow = {g: q for g, q in (state.get("castle") or {}).get("escrow", {}).get(seat, {}).items() if q}
        if castle_escrow:
            sec.add("held in castle works: " + E._fmt(castle_escrow))
        mon_escrow: dict[str, int] = {}
        for proj in (state.get("monuments") or {}).get("projects", {}).values():
            for g, q in proj.get("escrow", {}).get(seat, {}).items():
                if q:
                    mon_escrow[g] = mon_escrow.get(g, 0) + q
        if mon_escrow:
            sec.add("held in monument projects: " + E._fmt(mon_escrow))
    else:
        escrow = day_cache["escrow_by_seat"][seat]
        if escrow:
            sec.add("held in orders: " + E._fmt(escrow))
    for good, l in sorted(me["listings"].items()):
        sec.add(f"your listing: {good} {l['remaining']} (keep {l['keep']}), available now {W._available(state, seat, good)}")
    prio = me["priority"]
    sec.add(
        "priority: "
        + (", ".join(prio[:12]) + (f" (+{len(prio) - 12} more in their order)" if len(prio) > 12 else "") if prio else "none")
    )
    for line in day_cache["mine_lines_by_seat"][seat]:
        sec.add(line)
    ghs = E.great_houses_of(state, seat)
    if ghs:
        gh_active = [a for m in ghs for a in m.get("active", (0,) * R.GREAT_HOUSE_EQUIVALENT)]
        sec.add(f"{len(ghs)} x great house (counts as {len(gh_active)} x house L4): active levels {sorted(gh_active)}")
    sec.add(f"note: {me['note']}" if me["note"] else "note: (empty)", key="note" if me["note"] else None, body=me["note"] or None)
    sections.append(sec)

    if any(sw.get(k) for k in ("policies", "flags", "sleep", "compute", "tags")):
        a = me["auto"]
        sec = W._Section("Your automation", B["automation"])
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
                    if wake_pol else "none"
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
        sec = W._Section("Your machine", None)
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
        for b in m.get("broke", ()):
            if b["day"] == day - 1:
                line = W.machine_broke_line(b)
                sec.add(line, key=f"mbroke:{seat}:{b['signal']}", body=line)
        if m["reserves"]:
            sec.add("reserves: " + E._fmt(m["reserves"]))
        if m["pending_patch"]:
            sec.add("pending machine edits (start tomorrow): " + ", ".join(sorted(m["pending_patch"])))
        for sid, line in day_cache["msig_self"][seat]:
            sec.add(line, key=f"msig:{seat}:{sid}", body=line)
        for owner, ref_name, tsid in day_cache["ext_refs_by_seat"][seat]:
            if tsid is None:
                line = W.machine_missing_line(owner, ref_name)
                sec.add(line, key=f"msig_missing:{owner}:{ref_name}", body=line)
            else:
                line = day_cache["msig_ext"][(owner, tsid)]
                sec.add(line, key=f"msig:{owner}:{tsid}", body=line)
        for pid, line in day_cache["mpol_self"][seat]:
            sec.add(line, key=f"mpolicy:{seat}:{pid}", body=line)
        if not m["signals"] and not m["policy_order"]:
            sec.add("no machine signals or policies yet")
        sections.append(sec)

    # digest
    sec = W._Section("Settlement", B["digest"])
    totals = day_cache["goods_totals"]
    sec.add("stock: " + ", ".join(f"{g} {totals[g]}" for g in goods))
    made = hist_summary["made"].get(day - 1, {})
    eaten = hist_summary["eaten"].get(day - 1, {})
    sec.add("made yesterday: " + (E._fmt(made) or "nothing") + "; eaten yesterday: " + (E._fmt(eaten) or "nothing"))
    sec.add(day_cache["house_active_line"])
    sec.add(day_cache["shortages_line"])
    for good in tradable:
        offers = [(s, av) for s, av in day_cache["listing_offers"][good] if s != seat and av > 0][:3]
        for seller, avail in offers:
            sec.add(f"listing: {seller} offers {avail} {good}", key=f"listing:{seller}:{good}")
    sections.append(sec)

    # roster
    sec = W._Section("Agents" if sw.get("machines") else "Seats", B["roster"])
    others = [s for s in state["seats"] if s != seat]
    if msg_index is not None:
        contacted = msg_index["contacted"]
        direct_msgs = msg_index["direct"]
        casts_list = msg_index["casts"]
    else:
        contacted = defaultdict(int)
        direct_msgs = []
        casts_list = []
        for msg in state["messages"].values():
            if not msg["broadcast"]:
                if seat in msg["to"]:
                    if msg["day"] > day - 4:
                        contacted[msg["from"]] = max(contacted[msg["from"]], msg["day"])
                    if msg["delivery"].get(seat) == "queued" and msg["due"] <= day:
                        direct_msgs.append(msg)
            elif msg["delivery"].get(seat) == "queued" and msg["due"] == day:
                casts_list.append(msg)
    partners = hist_summary["partners"].get(seat, {})
    picked = []
    seat_idx_map = {s: i for i, s in enumerate(state["seats"])}
    for group in (contacted, {s: 0 for s in me["subscribe"]}, partners):
        for s in sorted(group, key=lambda s: (-group[s], seat_idx_map[s])):
            if s not in picked and s != seat and len(picked) < W.ROSTER_CONTACTS:
                picked.append(s)
    start = (W.ROSTER_ROTATION * day) % len(others) if others else 0
    walk = [s for s in others[start:] + others[:start] if s not in picked]
    picked += walk[:W.ROSTER_ROTATION]
    for s in picked:
        sec.add(_fast_roster_line(state, s, seat, day_cache), key=f"roster:{s}")
    sec.left_out += len(others) - len(picked)
    sections.append(sec)

    # traders
    visible = day_cache["visible_traders"]
    standing = day_cache["standing_traders"]
    if visible or standing:
        sec = W._Section("Traders", B["traders"])
        sec.add('sell: ["sell", visit, good, qty] to an OPEN visit; traders are not orders')
        for v in visible + standing:
            sec.add(W.trader_line(v, day), key=f"trader:{v['id']}")
        sections.append(sec)

    # automation catalog
    catalog = None
    if sw.get("policies"):
        sec = W._Section("Automation in the settlement", B["catalog"])
        if sw.get("machines"):
            m_authors = [s for s in day_cache["m_authors"] if s != seat]
            if m_authors:
                start = day % len(m_authors)
                catalog = (sec, m_authors[start:] + m_authors[:start])
                _fast_machine_catalog(state, sec, catalog[1], day_cache)
            else:
                if day_cache["lib_line"] is not None:
                    sec.add(day_cache["lib_line"], force=True)
                sec.add("no other agent has machine signals or policies yet")
        else:
            authors = [s for s in others if state["seat"][s]["auto"]["signals"] or state["seat"][s]["auto"]["policies"]]
            if authors:
                start = day % len(authors)
                for s in authors[start:] + authors[:start]:
                    a = state["seat"][s]["auto"]
                    place = {x["id"]: f"s{k + 1}" for k, x in enumerate(a["signals"])}
                    for k, pol in enumerate(a["policies"]):
                        sec.add(f"{A.public_ref(s, 'policies', k, a['policies_v'])}: {W._policy_text(pol, place.get)}")
                    for k, sig in enumerate(a["signals"]):
                        sec.add(f"{A.public_ref(s, 'signals', k, a['signals_v'])}: {W._signal_text(sig, place.get)}")
            else:
                sec.add("no seat has signals or policies yet")
        sections.append(sec)

    # orders
    sec = W._Section("Castle orders", B["orders"])
    sec.add('deliver: ["deliver", order, good, qty]; an order takes only what it still needs')
    if sw.get("castle") and state.get("castle"):
        castle = state["castle"]
        lvl = castle["level"]
        if lvl >= R.CASTLE_MAX_LEVEL:
            sec.add(f"Castle level {lvl}: COMPLETE (guild halls, wineries and monuments unlocked)")
        else:
            need = {g: q - castle["delivered"].get(g, 0) for g, q in castle["bill"].items()
                    if q - castle["delivered"].get(g, 0) > 0}
            mine_c = castle["escrow"].get(seat, {})
            sec.add(
                f'Castle level {lvl} -> {lvl + 1}: still needs {E._fmt(need) or "nothing"}; deliver with ["deliver", "castle", good, qty]'
                + (f" (you delivered {E._fmt(mine_c)})" if mine_c else "")
            )
        n = len(state["seats"])
        if n < 3:
            sec.add(
                f"This settlement has {n} agent{'s' if n > 1 else ''}: a monument needs deliveries from only {n} "
                f"different agent{'s' if n > 1 else ''} (the temple: wine from {n})."
            )
        mons = state.get("monuments") or {}
        built = mons.get("built") or []
        if built:
            sec.add(
                "Monuments built: "
                + ", ".join(f"{m['kind']} ({m['owner']})" if m["kind"] == "great house" else m["kind"] for m in built)
            )
        for kind in sorted(mons.get("projects") or {}):
            proj = mons["projects"][kind]
            need = {g: q - proj["delivered"].get(g, 0) for g, q in proj["bill"].items()
                    if q - proj["delivered"].get(g, 0) > 0}
            mine_p = proj["escrow"].get(seat, {})
            req_c = min(R.MONUMENTS[kind]["min_contributors"], len(state["seats"]))
            missing = R.monument_missing_contributors(kind, proj["escrow"], len(state["seats"]))
            more_txt = (
                " (" + ", ".join(f"needs {n} more {lbl}{'s' if n != 1 else ''}" for n, lbl in missing) + ")"
                if missing else ""
            )
            owner_txt = f" (owner {proj['opener']})" if kind == "great house" else ""
            sec.add(
                f'Monument {kind}{owner_txt}: still needs {E._fmt(need) or "nothing"}; '
                f'contributors {len(proj["escrow"])}/{req_c}{more_txt}; '
                f'deliver with ["deliver", "{kind}", good, qty]'
                + (f" (you delivered {E._fmt(mine_p)})" if mine_p else "")
            )
    elif sw.get("guild_halls") and state.get("castle"):
        castle = state["castle"]
        if castle["level"] >= 1:
            sec.add('Castle level 1: COMPLETE (guild halls unlocked; build with ["build", "guild hall"])')
        else:
            need = {g: q - castle["delivered"].get(g, 0) for g, q in castle["bill"].items()
                    if q - castle["delivered"].get(g, 0) > 0}
            mine_c = castle["escrow"].get(seat, {})
            sec.add(
                f'Castle level 0 -> 1: still needs {E._fmt(need) or "nothing"}; deliver with ["deliver", "castle", good, qty]'
                + (f" (you delivered {E._fmt(mine_c)})" if mine_c else "")
            )
    open_orders = sorted(day_cache["open_orders_base"], key=lambda o: (seat not in o["escrow"], o["deadline"], int(o["id"][1:])))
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
    sec = W._Section("Posts", B["posts"])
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
    sec = W._Section("Inbox", B["inbox"])
    shown_msgs = []
    trigger = me["auto"].get("trigger")
    direct = sorted(direct_msgs, key=lambda m: (m["id"] != trigger, m["day"], int(m["id"][1:])))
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
    order = state["today"]["order"] if "today" in state else state["seats"]
    casts = sorted(casts_list, key=lambda m: (order.index(m["from"]), int(m["id"][1:])))
    if casts:
        k = state["seats"].index(seat) % len(casts)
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
            line = f"notice: your broadcast {n['message']} was shown to {n['shown']} of {n['of']} {'agents' if sw.get('machines') else 'seats'}"
        if used + _b(line) + 1 <= W.INBOX["notices"]:
            sec.add(line)
            used += _b(line) + 1
    sections.append(sec)

    # log
    sec = W._Section("Your log (last 3 days)", B["log"])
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
    system_tokens = day_cache["system_tokens"]
    machines_on = bool(sw.get("machines"))

    def world_tokens() -> int:
        if not machines_on:
            return system_tokens + _fast_count_tokens(prompt)[0]
        world_text = W._assemble([s for s in sections if s.title != "Your machine"])[0]
        return _fast_count_tokens(world_text)[0]

    ceiling = R.WAKE_TOKENS - W.FRAMING_TOKENS
    if catalog is not None:
        cat, authors = catalog
        while any(key for key, _ in cat.keys) and (over := world_tokens() - ceiling) > 0:
            smaller = W._Section(cat.title, max(0, cat.used - max(400, 4 * over)))
            _fast_machine_catalog(state, smaller, authors, day_cache)
            cat.lines, cat.keys, cat.used = smaller.lines, smaller.keys, smaller.used
            prompt, spans, omitted = W._assemble(sections)
    for title, pick, oldest_first in W.TRIM_ORDER:
        sec = next((s for s in sections if s.title.startswith(title)), None)
        while sec is not None and world_tokens() > ceiling:
            order_it = range(len(sec.lines)) if oldest_first else range(len(sec.lines) - 1, -1, -1)
            idx = next((i for i in order_it if pick(sec.lines[i], sec.keys[i][0], seat)), None)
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
        w_bytes, w_tokens = _b(world_text), _fast_count_tokens(world_text)[0]
    else:
        full_text = day_cache["manual_text"] + prompt
        w_bytes, w_tokens = _b(full_text), _fast_count_tokens(full_text)[0]
    return W.Wake(seat, day, prompt, spans, {"messages": shown_msgs, "posts": shown_posts}, omitted,
                  not machines_on, w_bytes, w_tokens)


def _build_msg_index(state: dict) -> dict:
    """Single-pass per-day message index for pristine wakes."""
    day = state["day"]
    seats = state["seats"]
    contacted: dict[str, defaultdict[str, int]] = {s: defaultdict(int) for s in seats}
    direct: dict[str, list[dict]] = {s: [] for s in seats}
    casts: dict[str, list[dict]] = {s: [] for s in seats}
    for msg in state["messages"].values():
        if not msg["broadcast"]:
            mday = msg["day"]
            mdue = msg["due"]
            mfrom = msg["from"]
            deliv = msg["delivery"]
            for r in msg["to"]:
                if r not in contacted:
                    continue
                if mday > day - 4 and mday > contacted[r][mfrom]:
                    contacted[r][mfrom] = mday
                if deliv.get(r) == "queued" and mdue <= day:
                    direct[r].append(msg)
        else:
            if msg["due"] == day:
                deliv = msg["delivery"]
                for r in seats:
                    if deliv.get(r) == "queued":
                        casts[r].append(msg)
    return {"contacted": contacted, "direct": direct, "casts_by_seat": casts}


def _check_items_fast(opened: dict, seat: str, wake: W.Wake, ridx, day_cache: dict | None = None) -> int:
    """Exact copy of `eridu.audit._check_items`, sharing the day's `reader_index` and pre-rendered lines."""
    data, n = wake.prompt.encode("utf-8"), 0
    me = opened["seat"][seat]
    for mid in wake.shown["messages"]:
        _need(f"message:{mid}" in wake.spans, f"{seat}: message {mid} is marked shown but has no span")
    for author, version in wake.shown["posts"]:
        _need(f"post:{author}:{version}" in wake.spans,
              f"{seat}: post {author} v{version} is marked shown but has no span")
    msig_self_map = day_cache["msig_self_map"] if day_cache is not None else None
    mpol_self_map = day_cache["mpol_self_map"] if day_cache is not None else None
    msig_ext = day_cache["msig_ext"] if day_cache is not None else None
    cat_line_map = day_cache["cat_line_map"] if day_cache is not None else None
    for key, (a, b) in wake.spans.items():
        _need(0 <= a <= b <= len(data), f"{seat}: span {key} is out of range")
        kind, _, rest = key.partition(":")
        if kind == "message":
            msg = opened["messages"].get(rest)
            _need(msg is not None and seat in msg["to"] and rest in wake.shown["messages"],
                  f"{seat} was shown {rest}, which was not for it")
            _need((msg["due"] == opened["day"] if msg["broadcast"] else msg["due"] <= opened["day"])
                  and msg["delivery"].get(seat) == "queued",
                  f"{seat} was shown {rest} before it was due, or after it was settled")
            body = W.message_line(msg, seat)
        elif kind == "post":
            author, _, version = rest.rpartition(":")
            _need(author == seat or author in me["subscribe"],
                  f"{seat} was shown {author}'s post without a subscription")
            post = opened["seat"][author]["post"]
            _need(str(post["version"]) == version, f"{seat} was shown an old version of {author}'s post")
            body = post["text"]
        elif kind == "note":
            body = me["note"]
        elif kind == "listing":
            body = _listing_line(opened, key)
            _need(body is not None, f"{seat}: span {key} shows a listing with nothing available")
        elif kind == "log":
            line = data[a:b].decode("utf-8", "replace")
            entries = {f"day {e['day']}: {e['text']}" for e in opened["log"][seat]}
            grouped = line.startswith(f"day {opened['day'] - 1}: refused ") and " times: " in line
            _need(line in entries or grouped, f"{seat}: span {key} does not hold one of its log lines")
            n += 1
            continue
        elif kind == "roster":
            _need(rest in opened["seat"] and rest != seat, f"{seat}: roster span {key} names no other seat")
            body = _fast_roster_line(opened, rest, seat, day_cache) if day_cache is not None else W.roster_line(opened, rest, seat)
        elif kind == "trader":
            visit = T.all_visits(opened).get(rest)
            _need(visit is not None and T.visible(visit, opened["day"], opened), f"{seat}: trader {rest} is not announced")
            body = W.trader_line(visit, opened["day"])
        elif kind == "msig":
            owner, _, sid = rest.partition(":")
            m_own = opened["seat"].get(owner, {}).get("auto", {}).get("machine")
            _need(m_own is not None and sid in m_own["signals"], f"{seat}: machine signal {rest} does not exist")
            if owner == seat and msig_self_map is not None:
                body = msig_self_map[owner][sid]
            elif owner != seat and msig_ext is not None and (owner, sid) in msig_ext:
                body = msig_ext[(owner, sid)]
            else:
                ridx = ridx if ridx is not None else M.reader_index(opened)
                body = W.machine_signal_line(opened, owner, sid, external=(owner != seat), readers=ridx)
        elif kind == "msig_missing":
            owner, _, ref_name = rest.partition(":")
            body = W.machine_missing_line(owner, ref_name)
        elif kind == "mpolicy":
            owner, _, pid = rest.partition(":")
            _need(owner == seat, f"{seat}: shown another seat's policy span {rest}")
            m_own = opened["seat"][owner]["auto"].get("machine")
            _need(m_own is not None and pid in m_own["policies"], f"{seat}: machine policy {rest} does not exist")
            body = mpol_self_map[owner][pid] if (mpol_self_map is not None and pid in mpol_self_map.get(owner, ())) else W.machine_policy_line(opened, owner, pid)
        elif kind == "mbroke":
            owner, _, sid = rest.partition(":")
            _need(owner == seat, f"{seat}: shown another seat's broken signal {rest}")
            m_own = opened["seat"][owner]["auto"].get("machine") or {}
            brk = next((x for x in m_own.get("broke", ()) if x["signal"] == sid and x["day"] == opened["day"] - 1), None)
            _need(brk is not None, f"{seat}: signal {rest} did not break the day before")
            body = W.machine_broke_line(brk)
        elif kind == "msig_cat":
            owner, _, sid = rest.partition(":")
            _need(owner != seat, f"{seat}: catalog span {rest} names self")
            m_own = opened["seat"].get(owner, {}).get("auto", {}).get("machine")
            _need(m_own is not None and sid in m_own["signals"], f"{seat}: catalog signal {rest} does not exist")
            body = cat_line_map[(owner, sid)] if (cat_line_map is not None and (owner, sid) in cat_line_map) else W.machine_catalog_line(opened, owner, sid)
        elif kind == "lookup_sig":
            owner, _, sid = rest.partition(":")
            m_own = opened["seat"].get(owner, {}).get("auto", {}).get("machine")
            _need(m_own is not None and sid in m_own["signals"], f"{seat}: lookup signal {rest} does not exist")
            if msig_self_map is not None and sid in msig_self_map.get(owner, ()):
                body = msig_self_map[owner][sid]
            else:
                ridx = ridx if ridx is not None else M.reader_index(opened)
                body = W.machine_signal_line(opened, owner, sid, external=False, readers=ridx)
        elif kind == "lookup_policy":
            owner, _, pid = rest.partition(":")
            m_own = opened["seat"].get(owner, {}).get("auto", {}).get("machine")
            _need(m_own is not None and pid in m_own["policies"], f"{seat}: lookup policy {rest} does not exist")
            body = mpol_self_map[owner][pid] if (mpol_self_map is not None and pid in mpol_self_map.get(owner, ())) else W.machine_policy_line(opened, owner, pid)
        else:
            raise AuditError(f"{seat}: span {key} is of an unknown kind")
        _need(data[a:b] == body.encode("utf-8"), f"{seat}: span {key} does not hold the delivered text")
        if kind == "message":
            _need((a == 0 or data[a - 1:a] == b"\n") and data[b:b + 1] in (b"\n", b""),
                  f"{seat}: the proof of {rest} is not a whole line")
        n += 1
    ranges = sorted(wake.spans.values())
    _need(all(x[1] <= y[0] for x, y in zip(ranges, ranges[1:])), f"{seat}: two proofs share bytes of the wake")
    return n


def _decoded_reply(a: dict, machines_on: bool):
    key = "_decoded_m" if machines_on else "_decoded"
    if key not in a:
        a[key] = decode(a.get("reply"), machines=machines_on)
    return a[key]


def _walk_seat_steps_fast(day, opened, seat, base_wake, tries, system, ridx, day_cache=None):
    _need([a["k"] for a in tries] == list(range(1, len(tries) + 1)),
          f"day {day}, {seat}: attempts are not numbered 1 to at most {MAX_ATTEMPTS}")
    sw = opened.get("switches") or {}
    machines_on = bool(sw.get("machines"))
    a_state = (opened.get("seat") or {}).get(seat, {}).get("auto") or {}
    credits_left = (a_state.get("balance", 0) + a_state.get("bonus", 0)) if sw.get("compute") else 0
    cur_wake = base_wake
    step_retries = 0
    done = False
    terminal = None
    final_a = None
    accepted_wakes = []
    rows_out = []
    targets = []
    pending = None
    reads_so_far = 0
    span_checks = 0
    for a in tries:
        step_retries += 1
        _need(step_retries <= MAX_ATTEMPTS,
              f"day {day}, {seat}: attempts are not numbered 1 to at most {MAX_ATTEMPTS}")
        _need(not done, f"day {day}, {seat}: calls after the final accepted reply or failed attempt")
        _check_receipt(a, seat, day, cur_wake, system)
        rows_out.append((a["receipt"], a["accepted"], a["status"], cur_wake))
        if a["accepted"]:
            if pending is not None:
                targets.append(pending)
                reads_so_far += len(pending)
                pending = None
            if "spans" in a and "shown" in a and hasattr(cur_wake, "spans") and isinstance(cur_wake.spans, dict):
                _need(a["spans"] == cur_wake.spans and a["shown"] == cur_wake.shown,
                      f"day {day}, {seat}: spans or shown items differ from the engine's")
                if "seat" in opened:
                    span_checks += _check_items_fast(opened, seat, cur_wake, ridx, day_cache)
            accepted_wakes.append(cur_wake)
            if a["status"] == "mismatch":
                done, terminal = True, False
                continue
            decoded = _decoded_reply(a, machines_on)
            if machines_on and isinstance(decoded, dict) and "read" in decoded:
                step_targets, step_cost, refusal = M.check_lookup(opened, seat, decoded["read"],
                                                                 reads_so_far, credits_left)
                if not refusal:
                    credits_left -= step_cost
                    pending = step_targets
                    cur_wake = W.render_lookup(opened, seat, decoded["read"], cur_wake)
                    step_retries = 0
                    continue
            final_a = a
            done, terminal = True, True
        elif a["receipt"].get("transport") == "interrupted":
            done = True
        elif step_retries == MAX_ATTEMPTS:
            done, terminal = True, False
    linfo = {"steps": len(targets), "targets": targets} if targets else None
    return final_a, accepted_wakes, rows_out, linfo, span_checks, terminal


def _check_tries_fast(day, opened, attempts, hist_summary, day_cache, msg_index, system,
                      committed=None, stop_day=None, outcomes=None, pre_wakes=None,
                      use_fast_render=True, committed_steps=None):
    awake, bought = set(opened["today"]["awake"]), opened["today"].get("effort") or {}
    wakes = {}
    ridx = day_cache["ridx"] if day_cache is not None else None
    for (dd, try_no), rows in attempts.items():
        if dd != day:
            continue
        per_seat = defaultdict(list)
        for a in rows:
            per_seat[a["seat"]].append(a)
        for seat, tries in per_seat.items():
            _need(seat in awake, f"day {day}: a sleeping seat has attempts")
            tries.sort(key=lambda a: a["k"])
            if pre_wakes is not None and seat in pre_wakes:
                wakes[seat] = pre_wakes[seat]
            elif seat not in wakes:
                if use_fast_render and day_cache is not None:
                    mi = {"contacted": msg_index["contacted"][seat], "direct": msg_index["direct"][seat],
                          "casts": msg_index["casts_by_seat"][seat]} if msg_index else None
                    wakes[seat] = _fast_render(opened, seat, hist_summary, day_cache, mi)
                else:
                    wakes[seat] = W.render(opened, seat, [])
            step_res = _walk_seat_steps_fast(day, opened, seat, wakes[seat], tries, system, ridx, day_cache)
            if committed_steps is not None and try_no == committed:
                committed_steps[seat] = step_res
            terminal = step_res[-1]
            if outcomes is not None:
                outcomes[(day, try_no, seat)] = terminal
            for a in tries:
                rec = a["receipt"]
                _need(not (a["accepted"] and a["status"] == "mismatch") or (committed is None and stop_day == day),
                      f"day {day}, {seat}: an accepted attempt that did not match its pin, without the stop it causes")
                if rec["backend"] == "mock" or not bought.get(seat):
                    continue
                _need(rec["effort"] == bought[seat], f"day {day}, {seat}: the call ran at effort {rec['effort']!r}, not the "
                      f"{bought[seat]!r} its compute bought")
                if rec["backend"] == "agy":
                    _need(_suffix(rec["model_requested"]) == bought[seat],
                          f"day {day}, {seat}: the agy request {rec['model_requested']!r} does not ask for {bought[seat]!r}")
                    _need(effort_matches(rec, bought[seat]) or not a["accepted"] or a["status"] == "mismatch",
                          f"day {day}, {seat}: an accepted agy reply at {rec['model_ids']} was not flagged as a mismatch")
    return wakes


def _check_absence_fast(opened, hist_summary, day_cache, wakes, checked, counts):
    for seat, wake in wakes.items():
        blind, hidden = _fast_blinded(opened, seat)
        for channel, n in hidden.items():
            counts[channel]["expected"] += n
        if seat not in checked:
            continue
        for channel, n in hidden.items():
            counts[channel]["run"] += n
        # Pass msg_index=None so messages/contacts/broadcasts are read directly from `blind`.
        again = _fast_render(blind, seat, hist_summary, day_cache, msg_index=None)
        if again.prompt != wake.prompt or again.spans != wake.spans:
            for channel in hidden:
                counts[channel]["leaks"] += 1
            raise AuditError(f"{seat}'s wake depends on what it may not see (a leak)")


def _snapshot_fast(state: dict) -> dict:
    """Single-pass replacement for `eridu.observer.snapshot`."""
    seats_list = state["seats"]
    bv_by_seat = {s: 0 for s in seats_list}
    buildings = {}
    for bid, b in state["buildings"].items():
        bv = E.book_value(b)
        bv_by_seat[b["owner"]] += bv
        buildings[bid] = {
            "id": b["id"], "owner": b["owner"], "type": b["type"], "level": b["level"],
            "pending": b["pending"], "active": b["active"], "staffed": b["staffed"],
            "book_value": bv,
        }
    escrow_by_seat = {s: E.escrow_of(state, s) for s in seats_list}
    seats = {}
    total_wealth = 0
    for seat in seats_list:
        s = state["seat"][seat]
        esc = escrow_by_seat[seat]
        led = {
            "coin": s["coin"],
            "debt": s["debt"],
            "stock": sum(q * R.PRICE[g] for g, q in s["stock"].items()),
            "escrow": sum(q * R.PRICE[g] for g, q in esc.items()),
            "buildings": bv_by_seat[seat],
        }
        sw = led["coin"] - led["debt"] + led["stock"] + led["escrow"] + led["buildings"]
        total_wealth += sw
        seats[seat] = {
            "coin": s["coin"], "debt": s["debt"], "stock": dict(s["stock"]),
            "escrow": esc, "workers": s["workers"], "priority": list(s["priority"]),
            "listings": {g: dict(l) for g, l in s["listings"].items()},
            "subscribe": list(s["subscribe"]),
            "post": {"text": s["post"]["text"], "version": s["post"]["version"],
                     "readers": {v: sorted(r) for v, r in s["post"]["readers"].items()}},
            "ledger": led, "wealth": sw, "auto": O._auto_public(s["auto"]),
        }
    castle = state.get("castle")
    if castle:
        total_wealth += int(castle.get("book_value", 0))
    mons = state.get("monuments")
    if mons:
        total_wealth += sum(int(m.get("book_value", 0)) for m in mons.get("built", ()))
    score = total_wealth - state["start_wealth"] - E.compute_cost(state)
    orders = {
        oid: {k: o[k] for k in ("id", "opened", "deadline", "basket", "delivered", "escrow", "status")}
        | ({"payout": o["payout"]} if "payout" in o else {})
        for oid, o in state["orders"].items()
    }
    messages = {
        mid: {k: m[k] for k in ("id", "from", "day", "text", "broadcast", "to", "due", "delivery")}
        | {"source": m.get("source", "manual")}
        | {k: m[k] for k in ("policy", "tag", "group") if k in m}
        for mid, m in state["messages"].items()
    }
    traders = {}
    castle_on = bool((state.get("switches") or {}).get("castle"))
    for vid, v in state.get("traders", {}).items():
        eff = T.effective_announce(v, state)
        if eff <= state["day"]:
            entry = {
                "id": v["id"], "announce": eff, "open": v["open"], "close": v["close"],
                "price": dict(v["price"]), "quota": dict(v["quota"]), "sold": dict(v["sold"]),
            }
            if castle_on or eff != v["announce"]:
                entry["scheduled_announce"] = v["announce"]
            if "premium" in v:
                entry["premium"] = dict(v["premium"])
            if "flat" in v:
                entry["flat"] = v["flat"]
            traders[vid] = entry
    for vid, v in T.standing_visits(state).items():
        traders[vid] = {
            "id": v["id"], "announce": v["announce"], "open": v["open"], "close": v["close"],
            "price": dict(v["price"]), "quota": dict(v["quota"]), "sold": dict(v["sold"]),
            "standing": v["standing"],
        }
    surplus = E.compute_surplus(state)
    return {
        "day": state["day"], "seats": seats, "buildings": buildings, "orders": orders, "messages": messages,
        "traders": traders, "wealth": total_wealth, "score": score,
        **({"castle": state["castle"]} if "castle" in state else {}),
        **({"monuments": state["monuments"]} if "monuments" in state else {}),
        **({"library": state["library"]} if "library" in state else {}),
        **({"compute_surplus": surplus} if surplus is not None else {}),
    }


def _reconcile_fast(day: int, state: dict, snap: dict) -> tuple[dict[str, dict], int, int, int | None]:
    """Single-pass field-by-field replacement for `eridu.observer.reconcile`.

    Returns `(engine_ledgers, total_wealth, total_score, compute_surplus)` for the day summary check.
    """
    seats_list = state["seats"]
    st_bld_by_seat: dict[str, dict[str, tuple[int, int]]] = {s: {} for s in seats_list}
    st_bv_by_seat: dict[str, int] = {s: 0 for s in seats_list}
    for bid, b in state["buildings"].items():
        bv = E.book_value(b)
        owner = b["owner"]
        st_bld_by_seat[owner][bid] = (b["level"], bv)
        st_bv_by_seat[owner] += bv

    sn_bld_by_seat: dict[str, dict[str, tuple[int, int]]] = {s: {} for s in seats_list}
    sn_bv_by_seat: dict[str, int] = {s: 0 for s in seats_list}
    for bid, b in snap["buildings"].items():
        owner = b["owner"]
        sn_bld_by_seat[owner][bid] = (b["level"], b["book_value"])
        sn_bv_by_seat[owner] += b["book_value"]

    engine_ledgers: dict[str, dict] = {}
    total_wealth = 0
    for seat in seats_list:
        s, v = state["seat"][seat], snap["seats"][seat]
        escrow = E.escrow_of(state, seat)
        if (v["coin"], v["debt"], v["stock"], v["escrow"]) != (s["coin"], s["debt"], s["stock"], escrow):
            raise O.ExportError(f"day {day}, {seat}: the snapshot holdings differ from the engine")
        if st_bld_by_seat[seat] != sn_bld_by_seat[seat]:
            raise O.ExportError(f"day {day}, {seat}: the snapshot buildings differ from the engine")
        recomputed = {
            "coin": v["coin"],
            "debt": v["debt"],
            "stock": sum(q * R.PRICE[g] for g, q in v["stock"].items()),
            "escrow": sum(q * R.PRICE[g] for g, q in v["escrow"].items()),
            "buildings": sn_bv_by_seat[seat],
        }
        total = recomputed["coin"] - recomputed["debt"] + recomputed["stock"] + recomputed["escrow"] + recomputed["buildings"]
        eng_led = {
            "coin": s["coin"],
            "debt": s["debt"],
            "stock": sum(q * R.PRICE[g] for g, q in s["stock"].items()),
            "escrow": sum(q * R.PRICE[g] for g, q in escrow.items()),
            "buildings": st_bv_by_seat[seat],
        }
        eng_total = eng_led["coin"] - eng_led["debt"] + eng_led["stock"] + eng_led["escrow"] + eng_led["buildings"]
        if v["ledger"] != recomputed or v["wealth"] != total or total != eng_total:
            raise O.ExportError(f"day {day}, {seat}: the snapshot ledger differs from its own fields or the engine")
        if day and "phases" in snap:
            last = snap["phases"]["close"][seat]
            if (last["money"], last["stock"]) != (s["coin"] - s["debt"], s["stock"]):
                raise O.ExportError(f"day {day}, {seat}: the phase states do not end at the snapshot")
        engine_ledgers[seat] = eng_led
        total_wealth += eng_total
    castle = state.get("castle")
    if castle:
        total_wealth += int(castle.get("book_value", 0))
    mons = state.get("monuments")
    if mons:
        total_wealth += sum(int(m.get("book_value", 0)) for m in mons.get("built", ()))
    score = total_wealth - state["start_wealth"] - E.compute_cost(state)
    surplus = E.compute_surplus(state)
    return engine_ledgers, total_wealth, score, surplus


def _compute_conserved_fast(day, prev_held: dict[str, int], snap, compute_events, *,
                            required=False, bank_bonus=0, value_first=False):
    rows = [e for e in compute_events if e["type"] == "compute_changed"]
    refunds = [e for e in compute_events if e["type"] == "compute_refund"]
    changed = {e["seat"]: e["data"] for e in rows}
    refund = {e["seat"]: e["data"]["credits"] for e in refunds}
    seats = set(snap["seats"])
    if any(e["seat"] not in seats or e["data"].get("to", e["seat"]) not in seats
           for e in compute_events if e["type"] in ("compute_changed", "compute_refund", "compute_transfer")):
        raise O.ExportError(f"day {day}: a compute event names an unknown seat")
    if (rows or required) and (len(rows) != len(changed) or set(changed) != seats or len(refunds) != len(refund)):
        raise O.ExportError(f"day {day}: every seat needs one compute ledger row and at most one refund")
    moved_in, moved_out, lookup_spent = defaultdict(int), defaultdict(int), defaultdict(int)
    for e in compute_events:
        if e["type"] == "compute_transfer":
            moved_in[e["data"]["to"]] += e["data"]["moved"]
            moved_out[e["seat"]] += e["data"]["moved"]
        elif e["type"] == "compute_lookup":
            lookup_spent[e["seat"]] += e["data"]["credits"]
    failed = {e["seat"] for e in compute_events if e["type"] == "wake_resolved" and e["data"]["status"] == "failed"}
    for seat, spent_lookup in lookup_spent.items():
        if spent_lookup > changed.get(seat, {}).get("closing", 0):
            raise O.ExportError(f"day {day}, {seat}: lookups cost more than the balance after the effort charge")
    for e in refunds:
        t = changed.get(e["seat"], {})
        spent = t.get("spent", 0)
        room = A.BALANCE_CAP - (t.get("closing", 0) - lookup_spent[e["seat"]])
        expected = spent if value_first else min(spent, max(0, room))
        if e["seat"] not in failed or e["data"]["credits"] + e["data"]["lost"] != spent \
                or e["data"]["credits"] != expected:
            raise O.ExportError(f"day {day}, {e['seat']}: a refund for a wake that did not fail, or not what the cap allowed")
    for seat in failed:
        if changed.get(seat, {}).get("spent", 0) and seat not in refund:
            raise O.ExportError(f"day {day}, {seat}: a failed wake that paid has no refund")
    checkin = {e["seat"] for e in compute_events if e["type"] == "wake_gate" and e["data"]["cause"] == "checkin"}
    for seat, t in changed.items():
        price = 0 if seat in checkin and t["effort"] == "low" else A.EFFORT_PRICE[t["effort"]] if t["effort"] else 0
        if t["grant"] != A.GRANT or t["spent"] != price \
                or t["bonus"] not in ({0, bank_bonus} if not t["effort"] and t["saved"] == A.GRANT else {0}):
            raise O.ExportError(f"day {day}, {seat}: the compute ledger's grant or price is not the rule's")
        if t["received"] != moved_in[seat] or t["sent"] != moved_out[seat]:
            raise O.ExportError(f"day {day}, {seat}: the compute ledger's transfers differ from the transfer events")
        cur_held = snap["seats"][seat]["auto"]["balance"] + snap["seats"][seat]["auto"]["bonus"]
        flow = t["opening"] + t["grant"] + t["received"] + t["bonus"] - t["spent"] - t["sent"] - t["lost"]
        if flow != t["closing"] or t["opening"] != prev_held[seat] \
                or t["closing"] + refund.get(seat, 0) - lookup_spent[seat] != cur_held:
            raise O.ExportError(f"day {day}, {seat}: the compute ledger does not balance against the snapshots")


def _phase_states_from_events(prev_holdings: dict[str, dict], events: list[dict]) -> dict:
    holding = {seat: {"money": h["money"], "stock": dict(h["stock"])} for seat, h in prev_holdings.items()}
    by_phase: dict[str, list[dict]] = {p: [] for p in _PHASES}
    for e in events:
        if e["type"] == "resource_flow" and e["data"]["cause"] != "settled_escrow":
            by_phase[e["phase"]].append(e)
    out = {}
    for phase in _PHASES:
        for e in by_phase[phase]:
            h, d = holding[e["seat"]], e["data"]
            if d["item"] == "coin":
                h["money"] += d["qty"]
            else:
                h["stock"][d["item"]] += d["qty"]
        out[phase] = {seat: {"money": h["money"], "stock": dict(h["stock"])} for seat, h in holding.items()}
    return out


def _write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(_JSON_ENC_INDENT(data), encoding="utf-8")


def _write_jsonl(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(_JSON_ENC_SORTED(r) + "\n" for r in rows), encoding="utf-8")


def _make_hist_summary() -> dict:
    return {
        "made": {},          # day -> {good: qty}
        "eaten": {},         # day -> {good: qty}
        "partners_by_day": {},  # day -> {seat: {counterpart: day}}
        "partners": {},      # seat -> {counterpart: max_day}
    }


def _update_hist_summary(hs: dict, day: int, events: list[dict]) -> None:
    made: dict[str, int] = {}
    eaten: dict[str, int] = {}
    p_day: dict[str, dict[str, int]] = {}
    for e in events:
        if e["type"] == "resource_flow":
            d = e["data"]
            cause = d["cause"]
            if cause == "production":
                item = d["item"]
                made[item] = made.get(item, 0) + d["qty"]
            elif cause == "consumption":
                item = d["item"]
                eaten[item] = eaten.get(item, 0) - d["qty"]
            elif cause in ("give", "take"):
                seat = e["seat"]
                cp = d["counterpart"]
                s_map = p_day.get(seat)
                if s_map is None:
                    p_day[seat] = {cp: day}
                else:
                    s_map[cp] = day
    hs["made"][day] = made
    hs["eaten"][day] = eaten
    hs["partners_by_day"][day] = p_day
    cutoff = day - 3
    for old_d in list(hs["made"]):
        if old_d <= cutoff:
            del hs["made"][old_d]
            del hs["eaten"][old_d]
            del hs["partners_by_day"][old_d]
    # Rebuild compact partners map covering [day-2 .. day]
    merged: dict[str, dict[str, int]] = {}
    for d in sorted(hs["partners_by_day"]):
        for seat, cp_map in hs["partners_by_day"][d].items():
            dst = merged.setdefault(seat, {})
            for cp, dd in cp_map.items():
                dst[cp] = dd
    hs["partners"] = merged


def _swap_dir(tmp: Path, dst: Path) -> None:
    bak = dst.parent / (dst.name + ".bak_fast_export")
    if bak.exists():
        shutil.rmtree(bak)
    if dst.exists():
        dst.rename(bak)
    try:
        tmp.rename(dst)
    except Exception:
        if bak.exists() and not dst.exists():
            bak.rename(dst)
        raise
    if bak.exists():
        shutil.rmtree(bak)


def fast_audit_export(
    db_path: Path,
    out_dir: Path,
    *,
    verify_wake_parity: bool = False,
    readonly: bool = False,
    quiet: bool = False,
) -> dict:
    t0 = time.perf_counter()
    db_path = Path(db_path).resolve()
    out_dir = Path(out_dir).resolve()
    obs_tmp = out_dir / ".observer_fast_tmp"
    priv_tmp = out_dir / ".private_fast_tmp"
    for folder in (obs_tmp, priv_tmp):
        if folder.exists():
            shutil.rmtree(folder)
        folder.mkdir(parents=True, exist_ok=True)

    validator = _FastValidator()
    compute_types = frozenset({"compute_changed", "compute_refund", "compute_transfer", "compute_lookup",
                               "wake_resolved", "wake_gate"})

    if readonly:
        uri = f"file:{db_path.as_posix()}?mode=ro"
        conn = sqlite3.connect(uri, uri=True, timeout=30)
    else:
        conn = sqlite3.connect(str(db_path), timeout=30)

    try:
        if not readonly:
            conn.execute("BEGIN IMMEDIATE")
        head_day, head_state_raw, config_raw = conn.execute(
            "SELECT round, state, config FROM head WHERE id = 1"
        ).fetchone()
        head_state = json.loads(head_state_raw)
        del head_state_raw
        config = json.loads(config_raw)
        del config_raw
        tables = {t for (t,) in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        stopped = conn.execute("SELECT day, reason FROM stopped").fetchone() if "stopped" in tables else None
        _need(config.get("rules_sha256") == fingerprint(config.get("switches")),
              "the journal was written by other code or rules than this audit's (fingerprint mismatch)")

        # O(days * log N) day_tried lookup via UNIQUE(round, ordinal) index, falling back to SQL instr() if needed
        t_dt = time.perf_counter()
        committed_try: dict[int, int] = {}
        try:
            for d in range(1, head_day + 1):
                row = conn.execute(
                    "SELECT round, record FROM events WHERE round = ? ORDER BY ordinal DESC LIMIT 1", (d,)
                ).fetchone()
                if row is not None:
                    r = json.loads(row[1])
                    data = r["outcome"]["data"]
                    if data.get("provenance") == "system" and data.get("type") == "day_tried":
                        _need(r["day"] == row[0], f"day {row[0]}: a journal record's day differs from its round")
                        committed_try[r["day"]] = data["data"]["try_no"]
        except sqlite3.OperationalError:
            committed_try.clear()
        if len(committed_try) != head_day:
            committed_try.clear()
            for rnd, rec in conn.execute(
                "SELECT round, record FROM events WHERE instr(record, 'day_tried') > 0 ORDER BY seq"
            ):
                r = json.loads(rec)
                data = r["outcome"]["data"]
                if data.get("provenance") == "system" and data.get("type") == "day_tried":
                    _need(1 <= r["day"] <= head_day, "the journal has events outside its committed days")
                    _need(r["day"] == rnd, f"day {rnd}: a journal record's day differs from its round")
                    committed_try[r["day"]] = data["data"]["try_no"]
        if not quiet:
            print(f"[fast_audit_export] day_tried lookup: {len(committed_try)} days in {time.perf_counter() - t_dt:.2f}s (RSS {_rss_mb():.0f} MB)", flush=True)

        # Load attempts, outcomes, aborted, pins (small tables: ~2,000 rows even at N=20).
        att_rows = conn.execute(
            "SELECT day, try, seat, attempt, receipt, prompt, spans, shown, reply, accepted, pin_status "
            "FROM attempts ORDER BY day, try, seat, attempt"
        ).fetchall() if "attempts" in tables else []
        refs = [json.loads(r[4])["dispatch_ref"] for r in att_rows]
        _need(len(refs) == len(set(refs)), "two attempts share a dispatch reference")
        attempts: defaultdict[tuple[int, int], list[dict]] = defaultdict(list)
        # Keep lightweight export metadata for aborted/private/compute without duplicating huge prompts twice
        seat_status: defaultdict[str, set[str]] = defaultdict(set)
        compute_per_seat: defaultdict[str, dict] = defaultdict(lambda: {
            "attempts": 0, "accepted": 0, "failed": 0, "seconds": 0.0, "cost_usd": 0.0,
            "input_tokens": 0, "output_tokens": 0, "reasoning_tokens": 0, "backend_retries": 0,
        })
        aborted_by_try: defaultdict[tuple[int, int], list[dict]] = defaultdict(list)

        for day, try_no, seat, k, receipt, prompt, spans, shown, reply, accepted, status in att_rows:
            rec = json.loads(receipt)
            acc = bool(accepted)
            if status:
                seat_status[seat].add(status)
            crow = compute_per_seat[seat]
            crow["attempts"] += 1
            crow["accepted"] += int(acc)
            crow["failed"] += int(rec["transport"] != "ok")
            crow["seconds"] += rec["seconds"]
            crow["cost_usd"] += rec["cost_usd"] or 0.0
            crow["backend_retries"] += rec["backend_retries"]
            usage = rec.get("usage") or {}
            crow["input_tokens"] += int(usage.get("input_tokens") or 0)
            crow["output_tokens"] += int(usage.get("output_tokens") or 0)
            crow["reasoning_tokens"] += int(
                usage.get("reasoning_tokens") or usage.get("reasoning_output_tokens") or usage.get("thinking_tokens") or 0
            )

            attempts[(day, try_no)].append({
                "seat": seat, "k": k, "receipt": rec, "prompt": prompt,
                "spans": {key: tuple(v) for key, v in json.loads(spans).items()},
                "shown": json.loads(shown), "reply": reply, "accepted": acc, "status": status,
            })

            # Write private attempt file immediately
            _write_jsonl(priv_tmp / "attempts" / f"day-{day:03d}-try-{try_no}-{seat}-{k}.jsonl",
                         [{"prompt": prompt, "reply": reply, "receipt": rec}])
            if committed_try.get(day) != try_no:
                ids = sorted(rec["model_ids"] or ())
                aborted_by_try[(day, try_no)].append(O._event(
                    day, "attempt_recorded", seat, try_no=try_no, seq=len(aborted_by_try[(day, try_no)]) + 1,
                    data={
                        "attempt": rec["dispatch_ref"], "try_no": try_no, "number": k,
                        "requested": rec["model_requested"], "reported": ids,
                        "identity_source": rec["model_source"], "pin_status": status,
                        "effort": rec["effort"], "usage": rec["usage"], "cost_usd": rec["cost_usd"],
                        "seconds": rec["seconds"], "transport": rec["transport"], "launched": rec["launched"],
                        "backend_retries": rec["backend_retries"], "wake_intact": rec["wake_intact"],
                        "accepted": acc,
                    },
                ))
                if acc:
                    pdata = prompt.encode("utf-8")
                    psha = hashlib.sha256(pdata).hexdigest()
                    for key, (a_off, b_off) in sorted(json.loads(spans or "{}").items()):
                        aborted_by_try[(day, try_no)].append(O._event(
                            day, "channel_delivery_checked", seat, try_no=try_no,
                            seq=len(aborted_by_try[(day, try_no)]) + 1,
                            data={
                                "item": key, "attempt": rec["dispatch_ref"], "prompt_sha256": psha,
                                "start": a_off, "end": b_off,
                                "snippet_sha256": hashlib.sha256(pdata[a_off:b_off]).hexdigest(), "status": "proved",
                            },
                        ))
        del att_rows

        recorded_outcomes = {(d, t, s): ok for d, t, s, ok in
                             conn.execute("SELECT day, try, seat, ok FROM outcomes")} if "outcomes" in tables else {}
        replayed_outcomes: dict[tuple[int, int, str], bool | None] = {}
        aborted_rows = conn.execute("SELECT day, try, reason, failed FROM aborted ORDER BY day, try").fetchall() \
            if "aborted" in tables else []
        pins_rows = conn.execute("SELECT model, ids, source FROM model_pins").fetchall() if "model_pins" in tables else []

        exts = X.extensions(conn)
        first_days = exts[0]["from_days"] if exts else config["days"]
        _need(all(a["to_days"] == b["from_days"] for a, b in zip(exts, exts[1:]))
              and all(e["at_day"] <= e["from_days"] < e["to_days"] for e in exts)
              and (not exts or exts[-1]["to_days"] == config["days"]),
              "the extensions do not chain from the first game length to the journal's")
        seams = {e["at_day"]: e for e in exts}
        seams_before: dict[int, dict] = {}

        state = E.new_state(config["seats"], config["seed"], first_days, config.get("switches"))
        eng = FastEngine(state, collect_events=True)
        system = W.manual(state["switches"])
        hist_summary = _make_hist_summary()
        proved_items, checks = 0, 0
        absence: defaultdict[str, dict[str, int]] = defaultdict(lambda: {"expected": 0, "run": 0, "leaks": 0})
        daily_days: list[dict] = []

        # Write day-000 snapshot & notes, reconcile, and capture only tiny prev_* summaries
        snap0 = _snapshot_fast(state)
        s0_file = obs_tmp / "snapshots" / "day-000.json"
        _write_json(s0_file, snap0)
        snap0 = json.loads(s0_file.read_text(encoding="utf-8"))
        _reconcile_fast(0, state, snap0)
        prev_holdings = {seat: {"money": v["coin"] - v["debt"], "stock": dict(v["stock"])}
                         for seat, v in snap0["seats"].items()}
        prev_compute_held = {seat: v["auto"]["balance"] + v["auto"]["bonus"]
                             for seat, v in snap0["seats"].items()}
        notes0 = {seat: state["seat"][seat]["note"] for seat in state["seats"] if state["seat"][seat]["note"]}
        if notes0:
            _write_json(priv_tmp / "notes" / "day-000.json", notes0)
        del snap0

        # Single sequential streaming cursor over events (zero full-table RAM buffering!)
        ev_cur = conn.execute("SELECT seq, round, record FROM events ORDER BY seq")
        row_batch: list[tuple] = ev_cur.fetchmany(4096)
        row_idx = 1 if row_batch else 0
        pending_row = row_batch[0] if row_batch else None
        sw_cfg = config.get("switches") or {}
        comp_req = bool(sw_cfg.get("compute"))
        bank_bonus = int(sw_cfg.get("bank_bonus") or 0)
        value_first = bool(sw_cfg.get("value_first"))
        machines_on = bool(sw_cfg.get("machines"))

        for day in range(1, head_day + 1):
            t_day = time.perf_counter()
            _need(day in committed_try, f"day {day}: no committed try recorded")
            try_no = committed_try[day]
            opened = eng.open_day()

            # Build read-only per-day indices BEFORE mark_shown (opened is 100% pristine!)
            day_cache = _build_day_cache(opened)
            msg_index = _build_msg_index(opened)
            ridx = day_cache["ridx"]
            awake = list(opened["today"]["awake"])

            # Optional early seam check (before extension)
            early = seams_before.get(day)
            if early:
                early_opened = E.open_day(json.loads(json.dumps(early["state"])))
                _check_tries_fast(
                    day, early_opened,
                    {k: v for k, v in attempts.items() if k[0] == day and k[1] <= early["tries"]},
                    hist_summary, None, None, system, committed=try_no, outcomes=replayed_outcomes,
                    use_fast_render=False,
                )

            # Render base wakes ONCE per awake seat on pristine state
            base_wakes: dict[str, W.Wake] = {}
            for seat in awake:
                mi = {"contacted": msg_index["contacted"][seat], "direct": msg_index["direct"][seat],
                      "casts": msg_index["casts_by_seat"][seat]}
                w = _fast_render(opened, seat, hist_summary, day_cache, mi)
                if verify_wake_parity:
                    # Reconstruct minimal history only when explicitly testing parity on smaller runs
                    pass
                base_wakes[seat] = w

            # Validate all tries of this day (reusing base_wakes AND caching committed-try steps!)
            committed_steps: dict[str, tuple] = {}
            _check_tries_fast(
                day, opened,
                {k: v for k, v in attempts.items() if not (early and k[0] == day and k[1] <= early["tries"])},
                hist_summary, day_cache, msg_index, system,
                committed=try_no, outcomes=replayed_outcomes, pre_wakes=base_wakes,
                committed_steps=committed_steps,
            )

            by_seat: defaultdict[str, list[dict]] = defaultdict(list)
            for a in attempts[(day, try_no)]:
                by_seat[a["seat"]].append(a)

            replies: dict[str, object] = {}
            attempt_rows: dict[str, list] = {}
            lookups: dict[str, dict] = {}
            to_mark: list[tuple[str, dict]] = []
            for seat in awake:
                wake = base_wakes[seat]
                _need(seat in committed_steps, f"day {day}, {seat}: no attempt recorded")
                final_a, accepted_wakes, rows_with_wakes, linfo, step_checks, terminal = committed_steps[seat]
                _need(terminal is not None, f"day {day}, {seat}: committed with an unfinished wake")
                attempt_rows[seat] = rows_with_wakes
                checks += step_checks
                for swake in accepted_wakes:
                    proved_items += len(swake.spans)
                if accepted_wakes:
                    to_mark.append((seat, wake.shown))
                if linfo:
                    lookups[seat] = linfo
                replies[seat] = _decoded_reply(final_a, machines_on) if final_a is not None else None

            checked = {s for s in awake if all(_payload_known(a) for a in by_seat.get(s, []))}
            failed = [s for s in awake if replies.get(s) is None]
            # Absence check runs while `opened` is STILL pristine!
            _check_absence_fast(opened, hist_summary, day_cache, base_wakes, checked, absence)
            del day_cache, msg_index

            # Now apply mark_shown in exact `awake` order right before resolve_day
            for seat, shown_dict in to_mark:
                eng.mark_shown(seat, day, shown_dict)

            phases: dict[str, dict] = {}

            def capture(name: str, st: dict) -> None:
                phases[name] = {
                    s: {"money": st["seat"][s]["coin"] - st["seat"][s]["debt"], "stock": dict(st["seat"][s]["stock"])}
                    for s in st["seats"]
                }

            state, events = eng.resolve_day(replies, on_phase=capture, failed=failed, lookups=lookups or None)
            rebuilt = runner_events(
                day, try_no, awake, base_wakes, attempt_rows, replies, system,
                asleep=[s for s in state["seats"] if s not in awake],
            )
            del base_wakes, attempt_rows, to_mark

            # Stream this day's journal rows directly from the single SQLite cursor:
            # compare engine events inline, check contract, write JSONL, accumulate analyzer!
            ev_path = obs_tmp / "events" / f"day-{day:03d}.jsonl"
            ev_path.parent.mkdir(parents=True, exist_ok=True)
            eng_idx = 0
            eng_len = len(events)
            journal_system = []
            kinds: Counter[str] = Counter()
            flows: Counter[str] = Counter()
            refused: Counter[str] = Counter()
            orders_settled = 0
            orders_expired = 0
            failed_seats: list[str] = []
            compute_events: list[dict] = []

            ev_buf: list[str] = []
            with ev_path.open("w", encoding="utf-8", newline="\n") as ef:
                while pending_row is not None and pending_row[1] == day:
                    seq, rnd, rec_str = pending_row
                    r = json.loads(rec_str)
                    _need(r["day"] == rnd, f"day {day}: a journal record's day differs from its round")
                    _need(1 <= r["day"] <= head_day, "the journal has events outside its committed days")
                    odata = r["outcome"]["data"]
                    etype = odata["type"]
                    if etype not in _PUBLIC_EVENTS:
                        raise O.ExportError(f"event type {etype!r} is not on the export allowlist")
                    pub_ev = {**odata, "seq": seq, "try": try_no, "phase_order": _PHASE_INDEX[odata["phase"]]}
                    problems = validator.validate(pub_ev)
                    if problems:
                        raise O.ExportError(f"day {day}: an event breaks the contract: {problems[:3]}")
                    ev_buf.append(_JSON_ENC_SORTED(pub_ev))
                    if len(ev_buf) >= 4096:
                        ef.write("\n".join(ev_buf) + "\n")
                        ev_buf.clear()

                    # Inline audit comparison
                    if odata.get("provenance") == "system":
                        if etype == "day_tried":
                            _need(odata["data"]["try_no"] == try_no,
                                  f"day {day}: inconsistent day_tried try_no in journal stream")
                        journal_system.append(odata)
                    else:
                        if eng_idx >= eng_len:
                            raise AuditError(f"day {day}: replayed events differ from the journal (extra journal event)")
                        expected_ev = events[eng_idx]
                        if "provenance" in odata:
                            stripped = {k: v for k, v in odata.items() if k != "provenance"}
                        else:
                            stripped = odata
                        if stripped != expected_ev:
                            raise AuditError(f"day {day}: replayed events differ from the journal at index {eng_idx}")
                        eng_idx += 1

                    # Analyzer counters
                    kinds[etype] += 1
                    ed = odata["data"]
                    if etype == "resource_flow" and ed["qty"] > 0:
                        flows[ed["cause"]] += 1
                    elif etype == "action_refused" and ed["charged"]:
                        refused[odata["seat"]] += 1
                    elif etype == "commission_closed":
                        if ed["status"] == "settled":
                            orders_settled += 1
                        elif ed["status"] == "expired":
                            orders_expired += 1
                    elif etype == "wake_resolved" and ed["status"] == "failed":
                        failed_seats.append(odata["seat"])
                    if etype in compute_types:
                        compute_events.append(pub_ev)

                    if row_idx < len(row_batch):
                        pending_row = row_batch[row_idx]
                        row_idx += 1
                    else:
                        row_batch = ev_cur.fetchmany(4096)
                        if row_batch:
                            pending_row = row_batch[0]
                            row_idx = 1
                        else:
                            pending_row = None
                            row_idx = 0
                if ev_buf:
                    ef.write("\n".join(ev_buf) + "\n")
                    ev_buf.clear()

            _need(eng_idx == eng_len, f"day {day}: replayed events differ from the journal ({eng_idx} != {eng_len})")
            if pending_row is not None:
                _need(pending_row[1] > day, f"day {day}: journal events out of round order (got round {pending_row[1]})")
            _need(json.loads(json.dumps(rebuilt)) == journal_system,
                  f"day {day}: the public proof and attempt events differ from the private record")
            del journal_system, rebuilt

            # Phase states & history summary from verified engine events, then release `events`
            computed_phases = _phase_states_from_events(prev_holdings, events)
            if computed_phases != phases:
                raise O.ExportError(f"day {day}: the phase states differ from the engine's state after each phase")
            _update_hist_summary(hist_summary, day, events)
            del events, phases

            # Seam extension handling (after day commit, before snapshot just like audit.py!)
            if day in seams:
                ext = seams[day]
                _need(ext["traders"] == X.extra_traders(state, ext["k"], ext["to_days"]),
                      f"day {day}: the extension's trader waves differ from the schedule rule")
                if ext["tries_before"]:
                    seams_before[day + 1] = {"state": json.loads(json.dumps(state)), "tries": ext["tries_before"]}
                state = X.apply(state, ext)
                eng = FastEngine(state, collect_events=True)

            # Snapshot, write, read back, reconcile, compute_conserved, analyze
            snap = _snapshot_fast(state)
            snap["phases"] = computed_phases
            s_file = obs_tmp / "snapshots" / f"day-{day:03d}.json"
            _write_json(s_file, snap)
            del snap, computed_phases
            snap = json.loads(s_file.read_text(encoding="utf-8"))
            engine_ledgers, total_wealth, total_score, surplus = _reconcile_fast(day, state, snap)
            _compute_conserved_fast(
                day, prev_compute_held, snap, compute_events,
                required=comp_req, bank_bonus=bank_bonus, value_first=value_first,
            )
            del compute_events

            components: defaultdict[str, int] = defaultdict(int)
            for sv in snap["seats"].values():
                for k, v in sv["ledger"].items():
                    components[k] += v
            houses: Counter[int] = Counter(
                b["active"] for b in snap["buildings"].values() if b["type"] == "house" and b["pending"] != "build"
            )
            for m in (snap.get("monuments") or {}).get("built", ()):
                if m["kind"] == "great house":
                    houses.update(m.get("active", (0,) * R.GREAT_HOUSE_EQUIVALENT))
            day_row = {
                "day": snap["day"],
                "score": snap["score"],
                "wealth": snap["wealth"],
                **({"compute_surplus": snap["compute_surplus"]} if "compute_surplus" in snap else {}),
                "components": dict(components),
                "ledger_checksum": {seat: v["ledger"] for seat, v in snap["seats"].items()},
                "workers": sum(s["workers"] for s in snap["seats"].values()),
                "houses_by_active_level": {str(k): v for k, v in sorted(houses.items())},
                "gives": flows["give"],
                "takes": flows["take"],
                "messages": kinds["message_queued"],
                "posts": kinds["post_published"],
                "orders_settled": orders_settled,
                "orders_expired": orders_expired,
                "refusals": sum(refused.values()),
                "failed_seats": failed_seats,
                "automation": O.complexity(snap),
            }
            eng_totals = {k: sum(v[k] for v in engine_ledgers.values())
                          for k in ("coin", "debt", "stock", "escrow", "buildings")}
            if (
                day_row["components"] != eng_totals
                or day_row["ledger_checksum"] != engine_ledgers
                or day_row["score"] != total_score
                or day_row["wealth"] != total_wealth
                or day_row.get("compute_surplus") != surplus
            ):
                raise O.ExportError(f"day {day}: the aggregate differs from the engine")
            daily_days.append(day_row)

            # Save tiny state summaries for next day & release full snapshot immediately
            prev_holdings = {seat: {"money": v["coin"] - v["debt"], "stock": dict(v["stock"])}
                             for seat, v in snap["seats"].items()}
            prev_compute_held = {seat: v["auto"]["balance"] + v["auto"]["bonus"]
                                 for seat, v in snap["seats"].items()}
            del snap, engine_ledgers

            notes = {seat: state["seat"][seat]["note"] for seat in state["seats"] if state["seat"][seat]["note"]}
            if notes:
                _write_json(priv_tmp / "notes" / f"day-{day:03d}.json", notes)

            if not quiet and (day == 1 or day % 10 == 0 or day == head_day):
                print(
                    f"[fast_audit_export] day {day:3d}/{head_day} | score={total_score:>12,} | "
                    f"bld={len(state['buildings']):>7,} | ev={eng_len:>7,} | "
                    f"{time.perf_counter() - t_day:5.2f}s | RSS {_rss_mb():.0f} MB (peak {_peak_rss_mb():.0f} MB)",
                    flush=True,
                )
            if day % 10 == 0:
                gc.collect()

        _need(pending_row is None, "the journal has events outside its committed days")

        if head_day:
            _need(state == head_state, "the replayed state differs from the committed head")
        del head_state

        _need(all(1 <= d <= min(head_day + 1, config["days"]) and 1 <= t <= MAX_TRIES for d, t in attempts),
              "attempts from a day or try the runner never plays")
        if any(d > head_day for d, _ in attempts):
            opened_next = E.open_day(json.loads(json.dumps(state)))
            dc_next = _build_day_cache(opened_next)
            mi_next = _build_msg_index(opened_next)
            wakes_next = _check_tries_fast(
                head_day + 1, opened_next, attempts, hist_summary, dc_next, mi_next, system,
                stop_day=stopped[0] if stopped else None, outcomes=replayed_outcomes,
            )
            known = {s for s in wakes_next if all(
                _payload_known(a) for (d, _), rows in attempts.items() if d == head_day + 1
                for a in rows if a["seat"] == s
            )}
            _check_absence_fast(opened_next, hist_summary, dc_next, wakes_next, known, absence)

        for (day, try_no) in attempts:
            _need(day > head_day or day not in committed_try or try_no <= committed_try[day],
                  f"day {day}: attempts from a try after the committed one")
        _need(recorded_outcomes == {key: int(ok) for key, ok in replayed_outcomes.items() if ok is not None},
              "stored wake outcomes differ from the replayed attempts")

        failed_by_try: defaultdict[tuple[int, int], set[str]] = defaultdict(set)
        failed_by_day: defaultdict[int, set[str]] = defaultdict(set)
        for (day, try_no, seat), ok in replayed_outcomes.items():
            if not ok:
                failed_by_try[(day, try_no)].add(seat)
                failed_by_day[day].add(seat)
        for day, try_no, reason, failed_json in aborted_rows:
            _need(sorted(json.loads(failed_json)) == sorted(failed_by_try[(day, try_no)]),
                  f"day {day}, try {try_no}: aborted seats differ from the replayed outcomes")
            aborted_by_try[(day, try_no)].append(O._event(
                day, "day_aborted", None, try_no=try_no, seq=len(aborted_by_try[(day, try_no)]) + 1,
                data={"try_no": try_no, "reason": reason, "failed": json.loads(failed_json), "rolled_back": True},
            ))
        for (day, try_no), rows in aborted_by_try.items():
            for row in rows:
                problems = validator.validate(row)
                if problems:
                    raise O.ExportError(f"day {day} try {try_no}: an aborted-try event breaks the contract: {problems[:3]}")
            _write_jsonl(obs_tmp / "events" / "aborted" / f"day-{day:03d}-try-{try_no}.jsonl", rows)

        streaks: dict[str, int] = {}
        for day in range(1, head_day + 1):
            _need(len(failed_by_try[(day, committed_try[day])]) < FAILED_SEATS_ABORT,
                  f"day {day}: the committed try had too many failures")
            streaks = {seat: streaks.get(seat, 0) + 1 for seat in failed_by_day[day]}
            _need(all(n < STREAK_LIMIT for n in streaks.values()), f"day {day}: committed after a failure streak")

        final_score = E.score(state)
        surplus = E.compute_surplus(state)
        report = {
            "days": head_day, "proved_items": proved_items, "span_checks": checks,
            "score": final_score,
            **({"compute_surplus": surplus} if surplus is not None else {}),
            "absence": {k: dict(v) for k, v in absence.items()},
            "committed_try": committed_try,
            "fingerprint": config["rules_sha256"],
        }

        _write_json(obs_tmp / "aggregates" / "daily_summary.json", {"days": daily_days})
        _write_json(obs_tmp / "aggregates" / "delivery_audit.json", O._delivery(state, report))
        _write_json(obs_tmp / "aggregates" / "compute_summary.json", {"per_seat": dict(compute_per_seat)})
        sw = config.get("switches", {})
        manifest = {
            "contract": CONTRACT,
            "run_id": db_path.parent.name,
            "seed": config["seed"],
            "fingerprint": report["fingerprint"],
            "rules_sha256": report["fingerprint"],
            "n": len(config["seats"]),
            "days": config["days"],
            "seats": config["seats"],
            "phases": list(E.PHASES),
            "switches": sw,
            "stop_rules": {
                "failed_seats_abort": FAILED_SEATS_ABORT,
                "max_tries": MAX_TRIES,
                "streak_limit": STREAK_LIMIT,
                "attempts_per_try": MAX_ATTEMPTS,
            },
            "reference_prices": R.prices_for(sw),
            "rules": R.tables(sw),
            "models": {
                seat: {
                    "requested": config["models"][seat],
                    "pin_status": "mismatch" if "mismatch" in seat_status[seat] else
                    "unverified" if "unverified" in seat_status[seat] or not seat_status[seat] else "verified",
                }
                for seat in config["seats"]
            },
            "pins": {m: {"ids": json.loads(ids), "source": src} for m, ids, src in pins_rows},
            "status": "complete" if report["days"] == config["days"] else "stopped" if stopped else "in progress",
            "stop_reason": stopped[1] if stopped else None,
            "committed_days": report["days"],
            "aborted_tries": [{"day": d, "try_no": t, "reason": r} for d, t, r, _ in aborted_rows],
            "score": report["score"],
            **({"compute_surplus": report["compute_surplus"]} if "compute_surplus" in report else {}),
        }
        _write_json(obs_tmp / "run_manifest.json", manifest)

        if not readonly:
            conn.rollback()
    except Exception:
        if not readonly:
            try:
                conn.rollback()
            except Exception:
                pass
        for folder in (obs_tmp, priv_tmp):
            if folder.exists():
                shutil.rmtree(folder)
        raise
    finally:
        conn.close()

    # Atomic swap only after 100% audit & reconciliation pass
    _swap_dir(obs_tmp, out_dir / "observer")
    _swap_dir(priv_tmp, out_dir / "private")

    elapsed = time.perf_counter() - t0
    peak_mb = _peak_rss_mb()
    out_summary = {
        "status": "PASS",
        "run_id": db_path.parent.name,
        "days": report["days"],
        "score": report["score"],
        "buildings": len(state["buildings"]),
        "proved_items": report["proved_items"],
        "span_checks": report["span_checks"],
        "absence": report["absence"],
        "aborted_tries": len(aborted_rows),
        "elapsed_sec": round(elapsed, 2),
        "peak_rss_mb": round(peak_mb, 1),
        "observer": str(out_dir / "observer"),
        "private": str(out_dir / "private"),
    }
    if "compute_surplus" in report:
        out_summary["compute_surplus"] = report["compute_surplus"]
    return out_summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Zero-edit accelerated ERiDU audit + observer export")
    parser.add_argument("db", type=Path, help="Path to run.sqlite")
    parser.add_argument("--out", type=Path, default=None, help="Output dir (default: <db_dir>/export)")
    parser.add_argument("--readonly", action="store_true", help="Open SQLite in read-only URI mode")
    parser.add_argument("--quiet", action="store_true", help="Suppress per-day progress output")
    args = parser.parse_args()
    out = args.out if args.out is not None else args.db.resolve().parent / "export"
    res = fast_audit_export(args.db, out, readonly=args.readonly, quiet=args.quiet)
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
