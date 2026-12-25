"""Stages 3 and 4: signals, policies, tags, flags, sleep and compute (docs/mechanics-stage3-4.md, draft 2).

Everything here is declarative data, evaluated deterministically by the engine. Inputs are frozen (the opening state
and yesterday's committed facts), and every change a reply makes takes effect the next day. Each mechanism is behind a
switch in `state["switches"]`; with every switch off, the stage 1 game is unchanged.

The open of a day runs, in order: activation of yesterday's settings, the signal pass (every seat, asleep or not),
the wake gate, then the compute ledger (fresh grants, routing of fresh grants only, inflow admission, wake charges).
"""

import json
import re

from . import rules as R

SWITCHES = {"policies": 0, "policy_messages": False, "tags": False, "flags": False, "sleep": False,
            "compute": False, "transfers": False, "routing": False, "bank_bonus": 0, "traders": "off",
            "groups": False, "thrift": False, "compute_price": 0, "value_first": False,
            "machines": False, "guild_halls": False, "castle": False,
            "shared_actions": R.ACTIONS_PER_DAY, "policy_actions": 0}

ID = re.compile(r"[A-Za-z0-9_-]{1,24}")
FLAG_WORDS = ("busy", "help", "ready")
FLAG_PREFIXES = ("need", "have", "supplier")
OPS = {"<": lambda a, b: a < b, "<=": lambda a, b: a <= b, ">": lambda a, b: a > b, ">=": lambda a, b: a >= b,
       "==": lambda a, b: a == b}
KINDS = ("stock", "coin", "workers", "settlement", "shortage", "listing", "order", "inbox", "flag", "all", "any")
TAGS = ("request", "offer", "status", "alert")
MAX_SIGNALS, MAX_POLICIES, MAX_FLAGS, MAX_DEPTH, MAX_FANIN = 8, 6, 4, 3, 4
POLICY_OUTFLOW = 40               # gross reference value a seat's automatic gifts may move in a day
POLICY_MESSAGES = 2
EFFORT_PRICE = {"low": 1, "medium": 2, "high": 4}
GRANT = 2                         # medium every day is affordable; high needs saving or transfers
BALANCE_CAP = 2 * EFFORT_PRICE["high"]
INFLOW_CAP = 2 * GRANT
# E7 (thrift): structures that make value with less thought
CHECKIN_DAYS = 10                 # a seat asleep this many days in a row gets one free low-effort wake
POLICY_WAKE_COOLDOWN = 2          # after a policy message woke a seat, policy messages cannot wake it for 2 days
MAX_COMPUTE_PRICE = 4             # the score's price per credit spent is a whole number from 0 to 4
DEFAULT_WAKE_POLICY = {"signals": [], "from": "any", "source": "any", "effort": "low"}


class Invalid(Exception):
    pass


DEPENDS = {"policy_messages": ("policies>=3", "tags"), "tags": ("policies>=1",), "flags": ("policies>=1",),
           "transfers": ("compute",), "routing": ("compute", "sleep"), "bank_bonus": ("compute", "sleep"),
           "thrift": ("compute", "sleep", "transfers", "policies>=3"), "compute_price": ("thrift",),
           "value_first": ("thrift",), "machines": ("policies>=3", "sleep", "tags"), "policy_actions": ("machines",),
           "guild_halls": ("machines",), "castle": ("guild_halls",)}


def check_switches(sw):
    """Refuse a switch set whose pieces depend on switches that are off, and unknown trader modes."""
    if sw.get("traders") not in ("off", "flat", "waves"):
        raise ValueError("traders is off, flat or waves")
    if not isinstance(sw.get("policies"), int) or not 0 <= sw["policies"] <= 3:
        raise ValueError("policies is 0 (off), 1 (signals), 2 (adoption) or 3 (actions)")
    if isinstance(sw.get("bank_bonus"), bool) or not isinstance(sw.get("bank_bonus"), int) \
            or not 0 <= sw["bank_bonus"] <= GRANT:
        raise ValueError(f"bank_bonus is a whole number of credits from 0 (off) to {GRANT}")
    if not isinstance(sw.get("groups", False), bool):
        raise ValueError("groups is true or false")
    if not isinstance(sw.get("thrift", False), bool):
        raise ValueError("thrift is true or false")
    if not isinstance(sw.get("value_first", False), bool):
        raise ValueError("value_first is true or false")
    if not isinstance(sw.get("machines", False), bool):
        raise ValueError("machines is true or false")
    if not isinstance(sw.get("guild_halls", False), bool):
        raise ValueError("guild_halls is true or false")
    if not isinstance(sw.get("castle", False), bool):
        raise ValueError("castle is true or false")
    shared = sw.get("shared_actions", R.ACTIONS_PER_DAY)
    if isinstance(shared, bool) or not isinstance(shared, int) or shared < 1:
        raise ValueError("shared_actions is a whole number of at least 1")
    only = sw.get("policy_actions", 0)
    if isinstance(only, bool) or not isinstance(only, int) or only < 0:
        raise ValueError("policy_actions is a whole number of at least 0")
    if sw.get("value_first") and sw.get("compute_price"):
        raise ValueError("value_first scores compute as a second number, so compute_price must be 0")
    price = sw.get("compute_price", 0)
    if isinstance(price, bool) or not isinstance(price, int) or not 0 <= price <= MAX_COMPUTE_PRICE:
        raise ValueError(f"compute_price is a whole number of reference value from 0 to {MAX_COMPUTE_PRICE}")
    for name, needs in DEPENDS.items():
        if not sw.get(name):
            continue
        for need in needs:
            if need == "sleep" and name in ("thrift", "machines") and sw.get("machines"):
                continue                       # E10 (the owner, 2026-11-24): machines and thrift may run with no sleep
            ok = sw.get("policies", 0) >= int(need[-1]) if need.startswith("policies>=") else bool(sw.get(need))
            if not ok:
                raise ValueError(f"switch {name} needs {need}")


def flag_vocabulary(switches=None):
    """The finite public vocabulary of flags: a flag carries no free text (no covert channel)."""
    return set(FLAG_WORDS) | {f"{p}-{g}" for p in FLAG_PREFIXES for g in R.tradable_for(switches)}


def switches(state):
    return state.get("switches") or SWITCHES


def shared_actions(state):
    """Actions a day that manual actions and policies share (E10: the owner's 3 shared + 2 policy-only, 2026-11-24).
    A completed town hall adds +1 shared action per agent from the day after it completes."""
    base = switches(state).get("shared_actions", R.ACTIONS_PER_DAY)
    mons = state.get("monuments")
    if mons and any(m["kind"] == "town hall" and m.get("completed_day", 0) < state.get("day", 0)
                    for m in mons.get("built", ())):
        base += R.TOWN_HALL_ACTIONS
    return base


def policy_actions(state):
    """Actions a day that only policies can use, before any guild hall actions."""
    return switches(state).get("policy_actions", 0)


def on(state, name):
    return bool(switches(state).get(name))


def new_auto():
    return {"signals": [], "signals_v": 0, "policies": [], "policies_v": 0, "pending": {}, "values": {},
            "rose": [], "fresh": False, "flags": {}, "flag_pending": {}, "wake_policy": None, "sleep": None,
            "sleep_pending": None, "awake": True, "fired": {}, "effort": "medium", "effort_next": None,
            "balance": 0, "bonus": 0, "give_pending": {}, "plan": None, "ledger": [], "flag_fired": [],
            "give_policy": {}, "wake_effort": None, "trigger": None, "policy_wake_day": None, "free_wake": False}


def table(switches=None):
    """The stage 3 and 4 rule values, for the fingerprint."""
    return {"kinds": list(KINDS), "tags": list(TAGS), "flags": sorted(flag_vocabulary(switches)),
            "max_signals": MAX_SIGNALS, "threshold": THRESHOLD, "max_policies": MAX_POLICIES, "max_flags": MAX_FLAGS, "depth": MAX_DEPTH,
            "fanin": MAX_FANIN, "outflow": POLICY_OUTFLOW, "policy_messages": POLICY_MESSAGES,
            "effort_price": dict(EFFORT_PRICE), "grant": GRANT, "balance_cap": BALANCE_CAP, "inflow_cap": INFLOW_CAP,
            "checkin_days": CHECKIN_DAYS, "policy_wake_cooldown": POLICY_WAKE_COOLDOWN,
            "max_compute_price": MAX_COMPUTE_PRICE, "default_wake_policy": dict(DEFAULT_WAKE_POLICY),
            "switches": dict(SWITCHES)}


# ---------------------------------------------------------------- validation of settings

THRESHOLD = 1_000          # signal thresholds are at most this far from 0: the catalog shows them to every seat


def _int(v, low=0, high=R.MAX_QTY):
    if isinstance(v, bool) or not isinstance(v, int) or not low <= v <= high:
        raise Invalid(f"expected a whole number from {low} to {high}")
    return v


def _good(v, coin=True, switches=None):
    allowed = R.tradable_for(switches) if coin else R.goods_for(switches)
    if not isinstance(v, str) or v not in allowed:
        raise Invalid(f"unknown good {v!r}")
    return v


def _op(v):
    if not isinstance(v, str) or v not in OPS:
        raise Invalid(f"unknown operator {v!r}")
    return v


def _flag(name, switches=None):
    if not isinstance(name, str) or name not in flag_vocabulary(switches):
        raise Invalid(f"unknown flag {name!r}: flags are busy, help, ready, need-<good>, have-<good>, "
                      "supplier-<good>")
    return name


def validate_signals(state, seat, raw, resolve_seat):
    if not isinstance(raw, list) or len(raw) > MAX_SIGNALS:
        raise Invalid(f"signals must be a list of at most {MAX_SIGNALS}")
    sw = switches(state)
    out, ids = [], set()
    for sig in raw:
        if not isinstance(sig, dict):
            raise Invalid("each signal is an object")
        adopted = None
        if "adopt" in sig:
            found, adopted = _adopt(state, sig["adopt"], "signals")
            sig = {**found, "id": sig.get("id")}
        sid, kind = sig.get("id"), sig.get("kind")
        if not isinstance(sid, str) or not ID.fullmatch(sid) or sid in ids:
            raise Invalid(f"signal id {sid!r} is missing, malformed or repeated")
        if kind not in KINDS:
            raise Invalid(f"signal {sid}: unknown kind {kind!r}")
        clean = {"id": sid, "kind": kind}
        if kind in ("stock", "settlement", "order"):
            clean.update(good=_good(sig.get("good"), coin=False, switches=sw), op=_op(sig.get("op")), n=_int(sig.get("n"), 0, THRESHOLD))
        elif kind == "coin":                               # coin minus debt can be negative: a signed threshold
            clean.update(op=_op(sig.get("op")), n=_int(sig.get("n"), -THRESHOLD, THRESHOLD))
        elif kind == "workers":
            clean.update(op=_op(sig.get("op")), n=_int(sig.get("n"), 0, THRESHOLD))
        elif kind == "shortage":
            clean.update(good=_good(sig.get("good"), coin=False, switches=sw))
        elif kind == "listing":
            who = resolve_seat(sig.get("seat"))
            if who not in state["seat"][seat]["subscribe"]:
                raise Invalid(f"signal {sid}: a listing signal reads only a seat you subscribe to")
            clean.update(seat=who, good=_good(sig.get("good"), switches=sw), op=_op(sig.get("op")), n=_int(sig.get("n"), 0, THRESHOLD))
        elif kind == "inbox":
            if not on(state, "tags"):
                raise Invalid("inbox signals need tags, which are switched off")
            if sig.get("tag") not in TAGS:
                raise Invalid(f"signal {sid}: unknown tag {sig.get('tag')!r}")
            frm = sig.get("from") or []
            if not isinstance(frm, list) or len(frm) > MAX_FANIN:
                raise Invalid(f"signal {sid}: 'from' lists at most {MAX_FANIN} seats")
            clean.update(tag=sig["tag"], good=_good(sig["good"], switches=sw) if sig.get("good") is not None else None,
                         **{"from": sorted({resolve_seat(s) for s in frm})}, op=_op(sig.get("op")),
                         n=_int(sig.get("n"), 0, THRESHOLD))
        elif kind == "flag":
            if not on(state, "flags"):
                raise Invalid("flag signals need flags, which are switched off")
            clean.update(seat=resolve_seat(sig.get("seat")), flag=_flag(sig.get("flag"), sw))
        else:
            of = sig.get("of")
            if (not isinstance(of, list) or not all(isinstance(x, str) for x in of) or not 2 <= len(of) <= MAX_FANIN
                    or len(set(of)) != len(of)):
                raise Invalid(f"signal {sid}: 'of' lists 2 to {MAX_FANIN} different signal ids")
            clean["of"] = list(of)
        if adopted:
            clean["adopted"] = adopted                     # provenance comes only from a real adoption
        ids.add(sid)
        out.append(clean)
    by_id = {s["id"]: s for s in out}

    def depth(sid, seen):
        if sid in seen:
            raise Invalid(f"signals form a cycle through {sid}")
        s = by_id.get(sid)
        if s is None:
            raise Invalid(f"unknown signal {sid!r} in a composite")
        if s["kind"] not in ("all", "any"):
            return 1
        return 1 + max(depth(x, seen | {sid}) for x in s["of"])

    for s in out:
        if depth(s["id"], set()) > MAX_DEPTH:
            raise Invalid(f"signal {s['id']} nests deeper than {MAX_DEPTH}")
    return out


def public_ref(seat, kind, k, version):
    """How other seats see and adopt an item: by its place in the list ('Agent-4/s2@4', 'Agent-4/p1@2'), never by its id.
    Ids are free text, so showing them to other seats would be a talk channel outside the message cap."""
    return f"{seat}/{'s' if kind == 'signals' else 'p'}{k + 1}@{version}"


def _adopt(state, ref, kind):
    """'<seat>/s<k>@<version>' or '<seat>/p<k>@<version>' (as the catalog shows it): a copy of that seat's
    committed item, only at its current version. Composite signals cannot be adopted (their parts are another
    seat's signals). The copy keeps no id: the adopter names it."""
    if switches(state).get("policies", 0) < 2:
        raise Invalid("adoption is switched off")
    letter = "s" if kind == "signals" else "p"
    m = re.fullmatch(r"([A-Za-z0-9_-]{1,24})/%s(\d{1,2})@(\d{1,6})" % letter, ref) if isinstance(ref, str) else None
    if not m:
        raise Invalid(f"adopt with '<seat>/{letter}<number>@<version>', as the catalog shows it")
    seat, k, version = m.group(1), int(m.group(2)), int(m.group(3))
    auto = state["seat"].get(seat, {}).get("auto")
    if not auto or auto[f"{kind}_v"] != version:
        raise Invalid(f"{ref} is not a current version")
    if not 1 <= k <= len(auto[kind]):
        raise Invalid(f"{ref} does not exist")
    found = {key: v for key, v in auto[kind][k - 1].items() if key not in ("id", "adopted", "when")}
    if kind == "signals" and found["kind"] in ("all", "any"):
        raise Invalid("composite signals cannot be adopted")
    return found, public_ref(seat, kind, k - 1, version)          # one spelling per item: no free versions


def validate_policies(state, seat, raw, signals, resolve_seat):
    sw = switches(state)
    if sw.get("policies", 0) < 3:
        raise Invalid("policy actions are switched off")
    if not isinstance(raw, list) or len(raw) > MAX_POLICIES:
        raise Invalid(f"policies must be a list of at most {MAX_POLICIES}")
    sids = {s["id"] for s in signals}
    out, ids = [], set()
    for pol in raw:
        if not isinstance(pol, dict):
            raise Invalid("each policy is an object")
        adopted = None
        if "adopt" in pol:
            found, adopted = _adopt(state, pol["adopt"], "policies")
            pol = {**found, "id": pol.get("id"), "when": pol.get("when")}    # 'when' names one of your own signals
        pid = pol.get("id")
        if not isinstance(pid, str) or not ID.fullmatch(pid) or pid in ids:
            raise Invalid(f"policy id {pid!r} is missing, malformed or repeated")
        if not isinstance(pol.get("when"), str) or pol["when"] not in sids:
            raise Invalid(f"policy {pid}: 'when' must name one of your signals")
        trigger = pol.get("trigger", "level")
        if trigger not in ("level", "rise"):
            raise Invalid(f"policy {pid}: trigger is 'level' or 'rise'")
        do = pol.get("do")
        if not isinstance(do, dict):
            raise Invalid(f"policy {pid}: 'do' is one action object")
        if "give" in do:
            act = {"give": resolve_seat(do["give"]), "good": _good(do.get("good"), switches=sw),
                   "qty": _int(do.get("qty"), 1, POLICY_OUTFLOW)}
            if act["give"] == seat:
                raise Invalid(f"policy {pid}: cannot give to yourself")
        elif do.get("fill") == "request":
            if not on(state, "tags"):
                raise Invalid("request filling needs tags, which are switched off")
            act = {"fill": "request", "good": _good(do.get("good"), switches=sw), "max": _int(do.get("max"), 1, POLICY_OUTFLOW)}
        elif "send" in do:
            if not on(state, "policy_messages"):
                raise Invalid("policy messages are switched off")
            if do.get("tag") not in TAGS:
                raise Invalid(f"policy {pid}: unknown tag")
            act = {"send": resolve_seat(do["send"]), "tag": do["tag"], "good": _good(do.get("good"), switches=sw),
                   "number": _int(do.get("number"), 0, THRESHOLD)}
            if act["send"] == seat:
                raise Invalid(f"policy {pid}: cannot message yourself")
        elif "compute" in do:                               # E7: queues a transfer from tomorrow's fresh grant
            if not on(state, "thrift"):
                raise Invalid("compute policies need thrift, which is switched off")
            act = {"compute": resolve_seat(do["compute"]),
                   "credits": _int(do.get("credits"), 1, ((1 << 53) - 1) if on(state, "value_first") else GRANT)}
            if act["compute"] == seat:
                raise Invalid(f"policy {pid}: cannot send compute to yourself")
        else:
            raise Invalid(f"policy {pid}: unknown action (give, fill request, send{', or compute' if on(state, 'thrift') else ''})")
        ids.add(pid)
        out.append({"id": pid, "when": pol["when"], "trigger": trigger, "do": act,
                    **({"adopted": adopted} if adopted else {})})
    return out


# ---------------------------------------------------------------- the open: activation, signals, wake gate, compute

def activate(state, d):
    """Apply what yesterday's replies set: signals, policies, flags, wake policies, sleep and effort."""
    day = state["day"]
    for seat in state["seats"]:
        a = state["seat"][seat]["auto"]
        for kind in ("signals", "policies"):
            if kind in a["pending"]:
                new = a["pending"].pop(kind)
                if new != a[kind]:                             # a no-op edit keeps the version and the edge baseline
                    a[kind] = new
                    a[f"{kind}_v"] += 1
                    if kind == "signals":
                        a["fresh"] = True                       # the first sample of a new version never rises
                    d.event("signals", "settings_changed", seat, which=kind, version=a[f"{kind}_v"], accepted=True,
                            reason="")
        if "wake_policy" in a["pending"]:
            a["wake_policy"] = a["pending"].pop("wake_policy")
        if "plan" in a["pending"]:
            a["plan"] = a["pending"].pop("plan")
        for name, raised in sorted(a["flag_pending"].items()):
            f = a["flags"].setdefault(name, {"raised": False, "version": 0})
            if f["raised"] != raised:
                f.update(raised=raised, version=f["version"] + 1)
                d.event("signals", "flag_changed", seat, flag=name, raised=raised, version=f["version"])
        a["flag_pending"] = {}
        sleep, pending = a["sleep"], a["sleep_pending"]
        if pending is not None:
            a["sleep_pending"] = None
            # Keep any wake date already set, including one due this morning.
            if sleep is None or (sleep["until"] == "wake_policy" and pending["until"] != "wake_policy"):
                since = sleep["since"] if sleep is not None else day
                a["sleep"] = {**pending, "since": since}
                d.event("signals", "sleep_changed", seat, asleep=True, until=str(pending["until"]))
        if a["effort_next"]:
            a["effort"], a["effort_next"] = a["effort_next"], None


def _value(state, seat, sig, values):
    s, k = state["seat"][seat], sig["kind"]
    if k in ("all", "any"):
        parts = [values[x]["value"] for x in sig["of"]]
        return (all(parts) if k == "all" else any(parts)), None
    if k == "shortage":                                        # the digest's shortage rule, stock only (no escrow)
        need = sum(R.HOUSE_NEEDS[b["active"]].get(sig["good"], 0) for b in state["buildings"].values()
                   if b["type"] == "house" and b["pending"] != "build")
        total = sum(state["seat"][x]["stock"][sig["good"]] for x in state["seats"])
        return total < need, total
    if k == "flag":
        f = state["seat"][sig["seat"]]["auto"]["flags"].get(sig["flag"])
        return bool(f and f["raised"]), None
    if k == "stock":
        n = s["stock"][sig["good"]]
    elif k == "coin":
        n = s["coin"] - s["debt"]
    elif k == "workers":
        n = s["workers"]
    elif k == "settlement":                                    # stock held by seats, not escrow
        n = sum(state["seat"][x]["stock"][sig["good"]] for x in state["seats"])
    elif k == "listing" and sig["seat"] not in s["subscribe"]:    # unsubscribed since: reads nothing
        n = 0
    elif k == "listing":                                       # an absent listing offers 0
        other = state["seat"][sig["seat"]]
        listing = other["listings"].get(sig["good"])
        held = other["coin"] if sig["good"] == "coin" else other["stock"][sig["good"]]
        n = min(listing["remaining"], max(0, held - listing["keep"])) if listing else 0
    elif k == "order":                                         # no open order needs it: 0
        n = max([o["basket"].get(sig["good"], 0) - o["delivered"].get(sig["good"], 0)
                 for o in state["orders"].values() if o["status"] == "open"] or [0])
    else:
        n = len(shown_yesterday(state, seat, sig["tag"], sig.get("good"), sig.get("from")))
    return OPS[sig["op"]](n, sig["n"]), n


def shown_yesterday(state, seat, tag, good=None, senders=None, unfilled=False):
    """Tagged direct messages shown to `seat` on day d−1, in message order. A day with no successful wake gives
    none; a deferred message counts on the day it is finally shown."""
    out = []
    for mid in sorted(state["messages"], key=lambda m: int(m[1:])):
        m = state["messages"][mid]
        t = m.get("tag")
        if (not m["broadcast"] and t and t["kind"] == tag and (good is None or t["good"] == good)
                and (not senders or m["from"] in senders) and m.get("shown_day", {}).get(seat) == state["day"] - 1
                and not (unfilled and m.get("filled"))):
            out.append(m)
    return out


def signal_pass(state, d):
    """Every seat, every day (asleep or not), so edges are tracked through sleep."""
    if not switches(state).get("policies"):
        return
    for seat in state["seats"]:
        a = state["seat"][seat]["auto"]
        values, rose, fresh = {}, [], a["fresh"]
        pending = list(a["signals"])
        while pending:                                         # leaves first: composites read evaluated parts
            ready = [s for s in pending if s["kind"] not in ("all", "any") or all(x in values for x in s["of"])]
            for sig in ready:
                value, n = _value(state, seat, sig, values)
                values[sig["id"]] = {"value": value, "number": n}
                was = a["values"].get(sig["id"], {}).get("value", False)
                up = value and not was and not fresh
                if up:
                    rose.append(sig["id"])
                d.event("signals", "signal_evaluated", seat, signal=sig["id"], version=a["signals_v"], value=value,
                        number=n, rose=up)
                pending.remove(sig)
            if not ready:
                break
        a["values"], a["rose"], a["fresh"] = values, rose, False


def wake_gate(state, d):
    """Which seats wake today: at most once each. The gate reads only frozen inputs; the cause precedence is
    scheduled, then (E10) a policy's wake action, then a rising signal, then an arrival, then (E10) a signal of the
    seat's that broke the day before, then (E7) the free check-in. Under thrift a wake-policy wake runs at
    the wake policy's effort (low by default) for that wake only, and the message that woke a seat is its trigger, which
    the wake must show."""
    day, awake = state["day"], []
    thrift = on(state, "thrift")
    machines = on(state, "machines")
    for seat in state["seats"]:
        a = state["seat"][seat]["auto"]
        a["wake_effort"], a["trigger"], a["free_wake"] = None, None, False
        sleep = a["sleep"] if on(state, "sleep") else None
        wp = None
        if machines and a.get("machine"):
            wp = a["machine"].get("wake_pending")
            a["machine"]["wake_pending"] = None
        if not sleep:
            awake.append(seat)
            a["awake"] = True
            if wp and wp.get("effort"):
                a["wake_effort"] = wp["effort"]
            continue
        cause, effort, trigger, cause_eid = None, None, None, None
        if isinstance(sleep["until"], int) and sleep["until"] <= day:
            cause = "scheduled"
        if cause is None and wp is not None:
            cause, effort, cause_eid = f"policy:{wp['policy']}", wp.get("effort"), wp.get("cause_eid")
        wake_pol = a["wake_policy"] or {}
        policy_effort = wake_pol.get("effort", "low") if thrift else None
        if cause is None:
            cause = next((f"wake_policy:signal:{sid}" for sid in wake_pol.get("signals", []) if sid in a["rose"]), None)
            if cause is None and machines and a.get("machine"):
                msigs = a["machine"]["signals"]
                for ref in wake_pol.get("signals", []):
                    sig = msigs.get(ref) or next((x for x in msigs.values() if x["name"] == ref), None)
                    if sig and sig["rose"]:
                        cause = f"wake_policy:signal:{seat}/{sig['id']}"
                        cause_eid = sig["eval_eid"] or None
                        break
            effort = policy_effort if cause else None
        if cause is None and wake_pol.get("from"):
            for mid in sorted(state["messages"], key=lambda m: int(m[1:])):
                m = state["messages"][mid]
                if (m["broadcast"] or m["delivery"].get(seat) != "queued" or m["from"] == seat
                        or (wake_pol["from"] != "any" and m["from"] not in wake_pol["from"])
                        or m["day"] < sleep["since"] or m["due"] > day
                        or (wake_pol.get("source") != "any" and m.get("source", "manual") != "manual")):
                    continue
                by_policy = m.get("source") == "policy"
                if thrift and not machines and by_policy and a["policy_wake_day"] is not None \
                        and day - a["policy_wake_day"] <= POLICY_WAKE_COOLDOWN:
                    continue                                   # no daily ping-pong between policies
                cause, effort, trigger = f"wake_policy:message:{m['from']}", policy_effort, mid   # sent after the sleep began
                if by_policy:
                    a["policy_wake_day"] = day
                break
        if cause is None and machines and a.get("machine"):    # E10: a signal of yours broke yesterday
            msigs = a["machine"]["signals"]
            for b in a["machine"].get("broke", ()):
                sig = msigs.get(b["signal"])
                if b["day"] == day - 1 and sig is not None and sig["version"] == b["version"]:
                    cause, effort, cause_eid = f"program_error:{seat}/{b['signal']}", policy_effort, b["eid"] or None
                    break
        if cause is None and thrift and day - sleep["since"] >= CHECKIN_DAYS:
            cause, effort = "checkin", "low"                   # one free low-effort look after ten days asleep
        if cause:
            a["sleep"], a["awake"] = None, True
            a["wake_effort"], a["trigger"], a["free_wake"] = effort, trigger, cause == "checkin"
            awake.append(seat)
            d.event("signals", "wake_gate", seat, cause_eid=cause_eid, woke=True, cause=cause)
        else:
            a["awake"] = False
            d.event("signals", "wake_gate", seat, woke=False, cause="asleep")
    return awake


def compute(state, d, awake):
    """The day's compute ledger, after the wake gate and before any call: fresh grants, routing of fresh grants only,
    inflow admission (the inflow cap and the receiver's bank room), and wake charges. Received, banked and bonus
    credits are never sent on. Returns {seat: effort} for the awake seats."""
    if not on(state, "compute"):
        return {seat: None for seat in awake}
    seats = state["seats"]
    ledger = {s: {"grant": GRANT, "spent": 0, "effort": "", "saved": 0, "sent": 0, "received": 0, "returned": 0,
                  "lost": 0, "bonus": 0, "opening": state["seat"][s]["auto"]["balance"]
                  + state["seat"][s]["auto"]["bonus"]} for s in seats}
    fresh = {s: GRANT for s in seats}
    offers = []                                                # (sender, receiver, credits), in fixed seat order
    thrift = on(state, "thrift")
    value_first = on(state, "value_first")                     # E10: compute accumulates and moves without caps
    for s in seats:
        a = state["seat"][s]["auto"]
        plan = a["plan"] if on(state, "routing") else None
        if thrift:                                             # E7: a seat's own transfer, then its compute policy,
            free = s in awake and a["free_wake"]                                 # then its plan
            held = fresh[s] + (a["balance"] if value_first else 0)              # E10: saved credits move too
            budget = held - (EFFORT_PRICE["low"] if s in awake and not free else 0)
            for pending in (a["give_pending"] if on(state, "transfers") else {}, a["give_policy"]):
                for to, n in sorted(pending.items()):
                    n = min(n, budget)
                    if n > 0:
                        offers.append((s, to, n))
                        budget -= n
            if s not in awake and isinstance(plan, dict) and min(budget, fresh[s]) > 0:
                offers.append((s, plan["give"], min(budget, fresh[s])))     # a plan routes the day's grant only
        elif s not in awake and isinstance(plan, dict):
            offers.append((s, plan["give"], fresh[s]))
        elif a["give_pending"] and on(state, "transfers"):
            keep = EFFORT_PRICE["low"] if s in awake else 0
            budget = fresh[s] - keep
            for to, n in sorted(a["give_pending"].items()):
                n = min(n, budget)
                if n > 0:
                    offers.append((s, to, n))
                    budget -= n
        a["give_pending"], a["give_policy"] = {}, {}
    inflow = {s: 0 for s in seats}
    for sender, to, n in offers:
        # bank room from what the receiver holds now: its balance already includes earlier receipts today, and its
        # fresh grant is already net of what it sent. Later sends by the receiver only add room (conservative).
        r = state["seat"][to]["auto"]
        if value_first:
            moved = n
        else:
            room_bank = BALANCE_CAP - (r["balance"] + r["bonus"] + fresh[to])
            moved = max(0, min(n, INFLOW_CAP - inflow[to], room_bank))
        from_fresh = min(moved, fresh[sender])                 # E10: fresh grant first, then saved credits
        fresh[sender] -= from_fresh
        state["seat"][sender]["auto"]["balance"] -= moved - from_fresh
        ledger[sender]["sent"] += moved
        ledger[sender]["returned"] += n - moved
        ledger[to]["received"] += moved
        inflow[to] += moved
        state["seat"][to]["auto"]["balance"] += moved
        d.event("signals", "compute_transfer", sender, to=to, asked=n, moved=moved)
    efforts = {}
    for s in seats:
        a, t = state["seat"][s]["auto"], ledger[s]
        a["balance"] += fresh[s]
        if s in awake and a["free_wake"]:                      # E7: the free check-in costs nothing
            effort, cost = "low", 0
            t.update(spent=0, effort="low")
            efforts[s] = effort
        elif s in awake:
            cap = a["wake_effort"] or a["effort"]              # a wake policy's effort holds for that wake only
            affordable = [e for e in ("high", "medium", "low")
                          if EFFORT_PRICE[e] <= EFFORT_PRICE[cap] and EFFORT_PRICE[e] <= a["balance"] + a["bonus"]]
            effort = affordable[0] if affordable else "low"
            cost = EFFORT_PRICE[effort]
            from_bonus = min(a["bonus"], cost)
            a["bonus"] -= from_bonus
            a["balance"] -= cost - from_bonus
            t.update(spent=cost, effort=effort)
            efforts[s] = effort
            state["compute_charged"] = state.get("compute_charged", 0) + cost     # the score's compute term
        else:
            t["saved"] = fresh[s]
            bonus = int(switches(state).get("bank_bonus") or 0) if fresh[s] == GRANT else 0
            a["bonus"] += bonus
            t["bonus"] = bonus
        over = 0 if value_first else a["balance"] + a["bonus"] - BALANCE_CAP
        if over > 0:                                           # only unused own issuance (and bonus) can spill
            cut = min(a["bonus"], over)
            a["bonus"] -= cut
            a["balance"] -= over - cut
            t["lost"] = over
        t["closing"] = a["balance"] + a["bonus"]
        d.event("signals", "compute_changed", s, **t)
        a["ledger"] = (a["ledger"] + [{"day": state["day"], **t}])[-3:]
    return efforts


# ---------------------------------------------------------------- phase 4: policies

def flag_versions(state, signals, sid):
    """The raised flags that signal `sid` reads, through its composites, with their versions: [[seat, flag, version],
    ...]. Empty when none of them is raised."""
    by_id, out = {s["id"]: s for s in signals}, []

    def walk(x):
        s = by_id.get(x)
        if s is None:
            return
        if s["kind"] == "flag":
            f = state["seat"][s["seat"]]["auto"]["flags"].get(s["flag"])
            if f and f["raised"] and [s["seat"], s["flag"], f["version"]] not in out:
                out.append([s["seat"], s["flag"], f["version"]])
        for y in s.get("of", ()):
            walk(y)

    walk(sid)
    return sorted(out)


def _current(state, entry):
    """A remembered firing still matters only while its flag version is the flag's current raised version."""
    f = state["seat"][entry[0]]["auto"]["flags"].get(entry[1])
    return bool(f and f["raised"] and f["version"] == entry[2])


def run_policies(d, used, sent_today, move, send_message):
    """Seats in the day's seeded order, each seat's policies in their listed order. A firing attempt uses one of the
    seat's remaining action slots (4 minus its manual attempts), applied or refused; a policy whose trigger is false
    or that finds no slot left does not fire."""
    state = d.state
    if switches(state).get("policies", 0) < 3:
        return
    for seat in state["today"]["order"]:
        a = state["seat"][seat]["auto"]
        left = max(0, shared_actions(state) - used.get(seat, 0))
        outflow, pmsgs, dedup, computed = 0, 0, set(), False
        for pol in a["policies"]:
            value = a["values"].get(pol["when"], {}).get("value", False)
            routes = "compute" in pol["do"]                    # E7: compute uses no action slot
            if not (value if pol["trigger"] == "level" else pol["when"] in a["rose"]) or (left <= 0 and not routes):
                continue
            flags = flag_versions(state, a["signals"], pol["when"])
            action = json.dumps(pol["do"], sort_keys=True)
            if flags and all([*f, action] in a["flag_fired"] for f in flags):
                continue                                       # E4: one firing of an action on each raise of a flag
            a["flag_fired"] = [x for x in a["flag_fired"] if _current(state, x)] + [[*f, action] for f in flags
                                                                                    if [*f, action] not in a["flag_fired"]]
            if not routes:
                left -= 1
            do = pol["do"]
            base = {"policy": pol["id"], "version": a["policies_v"], "trigger": pol["trigger"],
                    "do": next(iter(do))}
            try:
                if "give" in do:
                    value_out = do["qty"] * R.PRICE[do["good"]]
                    if outflow + value_out > POLICY_OUTFLOW:
                        raise Invalid(f"over the daily automatic outflow of {POLICY_OUTFLOW}")
                    move(seat, do["give"], do["good"], do["qty"])
                    outflow += value_out
                elif "fill" in do:                             # one exact, single-use gift: the oldest open request
                    reqs = [m for m in shown_yesterday(state, seat, "request", do["good"], unfilled=True)
                            if 0 < m["tag"]["number"] <= do["max"] and m["from"] != seat]
                    if not reqs:
                        raise Invalid("no eligible request")
                    m = reqs[0]
                    value_out = m["tag"]["number"] * R.PRICE[do["good"]]
                    if outflow + value_out > POLICY_OUTFLOW:
                        raise Invalid(f"over the daily automatic outflow of {POLICY_OUTFLOW}")
                    move(seat, m["from"], do["good"], m["tag"]["number"])
                    m["filled"] = True
                    outflow += value_out
                elif "compute" in do:                          # queued: tomorrow's fresh grant, the routing ledger's caps
                    if computed:
                        raise Invalid("at most one compute policy fires a day")
                    computed = True
                    a["give_policy"] = {do["compute"]: do["credits"]}
                else:
                    key = (do["send"], do["tag"], do["good"])
                    if pmsgs >= POLICY_MESSAGES or key in dedup or sent_today.get(seat, 0) >= R.MESSAGES_PER_WAKE:
                        raise Invalid("over the policy or daily message cap")
                    pmsgs += 1                                 # quotas are reserved before delivery is tried
                    dedup.add(key)
                    sent_today[seat] = sent_today.get(seat, 0) + 1
                    send_message(seat, {**do, "_pid": pol["id"]})
                d.event("policies", "policy_fired", seat, **base, outcome="applied", reason="", allowance_left=left,
                        outflow_value=outflow)
                a["fired"][pol["id"]] = {"day": state["day"], "outcome": "applied"}
            except Invalid as why:
                d.event("policies", "policy_fired", seat, **base, outcome="refused", reason=str(why)[:200],
                        allowance_left=left, outflow_value=outflow)
                a["fired"][pol["id"]] = {"day": state["day"], "outcome": f"refused: {why}"}
