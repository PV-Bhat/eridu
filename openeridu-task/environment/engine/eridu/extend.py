"""Continue a finished game past its last day (the owner's request, 2026-11-23).

    python tools/run_game.py --out runs/x --days 30 --extend ...    # the same model, seats, seed and preset

An extension is recorded in the journal's `extensions` table, in one transaction with the new game length in the
head's config and state. It is allowed on a game that did not stop, while its runner is not running (the lease), and
only to a longer game. Two cases:
- a finished game (the head is on the last day): its last day was played as the last day (open orders expired, houses
  did not eat, every wake said so), and after the seam wakes say "Day 21 of 30";
- a game in progress (the owner's choice, 2026-11-23: lengthen sol-thrift-02 from 20 to 50 days on day 9): no day was
  played as the last; the wakes before the seam said "of 20" and the wakes after it say "of 50".

The extension adds trader waves for the new days: the same schedule rule (traders.py) for a game as long as the
extension, from the seed `<seed>:ext<k>`, moved past the old last day and numbered after the existing visits. The
audit replays the seam and checks the recorded waves against this rule.

This module is not in the rule fingerprint: an extension changes no rule. A journal can be continued only by the
code that wrote it (the fingerprint), so continue a run from its recorded commit.
"""

import json
import sqlite3
from contextlib import closing

from . import traders as T
from .runner import _lease, stop_record


def extra_traders(state, k, to_days):
    """The trader visits that extension `k` adds to a game that ends on state["days"] and now ends on `to_days`."""
    old, mode = state["days"], state["switches"]["traders"]
    if mode == "off":
        return {}
    if mode != "waves":
        raise ValueError(f"an extension adds trader waves only to a game with traders 'waves' or 'off', not {mode!r}")
    after = max((int(v[1:]) for v in state["traders"]), default=0)
    added = {}
    for v in T.schedule(f"{state['seed']}:ext{k}", to_days - old, len(state["seats"]), "waves").values():
        vid = f"t{after + int(v['id'][1:])}"
        added[vid] = {**v, "id": vid, "announce": v["announce"] + old, "open": v["open"] + old,
                      "close": v["close"] + old}
    return added


def apply(state, ext):
    """The state after the extension `ext` (a row of the extensions table)."""
    state["days"] = ext["to_days"]
    first_day = ext["at_day"] + 1
    added = json.loads(json.dumps(ext["traders"]))
    for v in added.values():
        if first_day > 1:
            v["min_announce"] = first_day
    state["traders"].update(added)
    return state


def extensions(db):
    """The journal's extensions, in order (an empty list when it has none)."""
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'extensions'").fetchone():
        return []
    return [{"k": k, "at_day": at, "from_days": f, "to_days": t, "traders": json.loads(tr), "tries_before": before}
            for k, at, f, t, tr, before in db.execute("SELECT k, at_day, from_days, to_days, traders, tries_before "
                                                      "FROM extensions ORDER BY k")]


def extend(path, to_days):
    """Lengthen the finished game at `path` to `to_days` days. Returns the recorded extension."""
    if type(to_days) is not int:
        raise ValueError("the new game length must be a whole number of days")
    with _lease(path):
        stopped = stop_record(path)
        if stopped:
            raise ValueError(f"this run stopped on day {stopped[0]}: a stopped run cannot be continued")
        with closing(sqlite3.connect(path, timeout=30)) as db, db:
            head_day, state_json, config_json = db.execute("SELECT round, state, config FROM head WHERE id = 1"
                                                           ).fetchone()
            state, config = json.loads(state_json), json.loads(config_json)
            if head_day > config["days"] or state["day"] != head_day or "today" in state:
                raise ValueError(f"the journal's head (day {head_day} of {config['days']}) cannot be extended")
            if to_days <= state["days"]:
                raise ValueError(f"the game already has {state['days']} days: an extension makes it longer")
            db.execute("CREATE TABLE IF NOT EXISTS extensions (k INTEGER PRIMARY KEY, at_day INTEGER NOT NULL, "
                       "from_days INTEGER NOT NULL, to_days INTEGER NOT NULL, traders TEXT NOT NULL, "
                       "tries_before INTEGER NOT NULL)")
            # Tries of the next day already made (a runner stopped during that day): their wakes showed the old
            # length, and the audit checks them against it.
            has_attempts = db.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'attempts'").fetchone()
            before = (db.execute("SELECT COALESCE(MAX(try), 0) FROM attempts WHERE day = ?", (head_day + 1,)).fetchone()[0]
                      if has_attempts else 0)
            k = len(extensions(db)) + 1
            ext = {"k": k, "at_day": head_day, "from_days": state["days"], "to_days": to_days,
                   "traders": extra_traders(state, k, to_days)}
            apply(state, ext)
            config["days"] = to_days
            db.execute("INSERT INTO extensions VALUES (?, ?, ?, ?, ?, ?)",
                       (k, head_day, ext["from_days"], to_days, json.dumps(ext["traders"], sort_keys=True), before))
            changed = db.execute("UPDATE head SET state = ?, config = ? WHERE id = 1 AND round = ?",
                                 (json.dumps(state, allow_nan=False), json.dumps(config, sort_keys=True), head_day))
            if changed.rowcount != 1:
                raise ValueError("the journal advanced while it was being extended")
    return ext
