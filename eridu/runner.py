"""Run an Eridu game: one wake per seat per day, with a receipt per send attempt, proofs and stop rules
(build plan C2; docs/economy-spec.md, section 4).

The journal's run.sqlite holds the public record (head state and events) and, in private tables, every attempt with
its prompt and reply text, aborted tries and model pins. The observer export later copies only allowlisted public
fields out of it.

Stop rules:
- A day is not committed when 2 or more seats fail. It is retried at most twice; a third abort stops the run.
- A seat's failure on any try of a day counts once toward its streak. A run stops before committing a day that would
  make any seat fail 3 days in a row.
- A run stops when an accepted reply answers as a different model than its pin.
"""

import hashlib
import json
import os
import sqlite3
import threading
from collections import defaultdict
from collections.abc import Mapping
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, contextmanager
from dataclasses import asdict, dataclass

from . import engine as E
from . import rules as R
from . import wake as W
from .journal import Event, Journal, Source
from .llm import extract_json, scrub
from .transport import Wake as SendWake
from .transport import send

MAX_ATTEMPTS = 2          # sends per seat per try: the first and one retry
MAX_TRIES = 3             # an aborted day is retried at most twice
FAILED_SEATS_ABORT = 2    # this many failed seats abort a day, at every N
STREAK_LIMIT = 3
REPLY_KEYS = {"actions", "settings", "messages", "post", "note"}
CONTRACT = 1


@dataclass(frozen=True)
class Fact:
    """One journal outcome: an engine or runner event, stored whole."""
    kind: str
    data: dict

    @property
    def event_type(self):
        return self.kind


class RunStopped(RuntimeError):
    """The run stopped before committing a day. Calling `play` again resumes from the committed head."""


class JournalBusy(RuntimeError):
    """Another runner holds this journal's writer lease."""


def fingerprint():
    """The rule tables and the exact manual: a run can never mix two versions of either."""
    manual = hashlib.sha256(W.manual().encode("utf-8")).hexdigest()
    return hashlib.sha256(f"{R.fingerprint()}:{manual}:{CONTRACT}".encode()).hexdigest()


def _sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


# ---------------------------------------------------------------- private tables

def _db(path):
    db = sqlite3.connect(path)
    db.execute("CREATE TABLE IF NOT EXISTS attempts (day INTEGER, try INTEGER, seat TEXT, attempt INTEGER, "
               "receipt TEXT, prompt TEXT, spans TEXT, shown TEXT, reply TEXT, accepted INTEGER, pin_status TEXT, "
               "PRIMARY KEY (day, try, seat, attempt))")
    db.execute("CREATE TABLE IF NOT EXISTS aborted (day INTEGER, try INTEGER, reason TEXT, failed TEXT, "
               "PRIMARY KEY (day, try))")
    db.execute("CREATE TABLE IF NOT EXISTS model_pins (model TEXT PRIMARY KEY, ids TEXT NOT NULL, source TEXT)")
    return db


def _next_try(path, day):
    with closing(_db(path)) as db:
        row = db.execute("SELECT MAX(try) FROM attempts WHERE day = ?", (day,)).fetchone()
    return (row[0] or 0) + 1


def pins(path):
    with closing(_db(path)) as db:
        return {m: (tuple(json.loads(ids)), src) for m, ids, src in db.execute("SELECT * FROM model_pins")}


@contextmanager
def _lease(path):
    """An OS file lock for the whole run, taken before any probe or send (C2). The OS releases it if the process
    dies, so a crash leaves no stale lease. The journal's stale-writer check stays the commit invariant."""
    lock = open(f"{path}.lock", "a+b")
    try:
        try:
            if os.name == "nt":
                import msvcrt
                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise JournalBusy(f"another runner holds {path}") from exc
        yield
    finally:
        lock.close()


# ---------------------------------------------------------------- identity

def identity(receipt):
    return tuple(sorted(receipt.get("model_ids") or ())), receipt.get("model_source") or ""


def pin_status(receipt, pin):
    """verified, unverified (the provider reports only the requested name), or mismatch."""
    if pin is None:
        return "unverified"
    ids, source = identity(receipt)
    if ids != pin[0]:
        return "mismatch"
    return "unverified" if source == "requested" or pin[1] == "requested" else "verified"


def pin_models(path, backends, probe):
    """Probe each distinct model once, before day 1, and pin it. A resume must resolve to the same pins."""
    stored, seen = pins(path), {}
    for backend in backends.values():
        key = f"{getattr(backend, 'model', 'bot')}@{getattr(backend, 'effort', None) or ''}"
        if key not in seen:
            seen[key] = probe(backend)
    for key, pin in seen.items():
        if not pin[0]:
            raise ValueError(f"{key}: the provider reported no model ID, so drift cannot be checked")
        if key in stored and stored[key] != pin:
            raise ValueError(f"{key} now resolves to {pin}, but this run is pinned to {stored[key]}")
    with closing(_db(path)) as db, db:
        db.executemany("INSERT OR IGNORE INTO model_pins VALUES (?, ?, ?)",
                       [(k, json.dumps(list(ids)), src) for k, (ids, src) in seen.items()])
    return seen


def _model_key(backend):
    return f"{getattr(backend, 'model', 'bot')}@{getattr(backend, 'effort', None) or ''}"


# ---------------------------------------------------------------- replies

def decode(raw):
    """A reply object, or the string "unparseable". An empty object is a valid reply."""
    if raw is None:
        return None
    text = raw.strip()
    if text.startswith("```"):
        text = text.strip("`").removeprefix("json").strip()
    try:
        obj = json.loads(text)
        if isinstance(obj, dict):
            return scrub(obj)
    except ValueError:
        pass
    try:
        return scrub(extract_json(raw, REPLY_KEYS))
    except ValueError:
        return "unparseable"


# ---------------------------------------------------------------- the run

def _history(journal, day):
    return [r["outcome"]["data"] for r in journal.records()
            if r["day"] > day - 4 and r["outcome"]["kind"] in ("resource_flow", "message_queued")]


def _streaks(path, committed_day):
    """Each seat's run of failed days at the committed head. A seat fails a day when it failed on any try of that day
    (no attempt of that try was accepted); it counts once however many tries failed (spec C2)."""
    with closing(_db(path)) as db:
        rows = db.execute("SELECT day, seat, MIN(ok) FROM (SELECT day, try, seat, MAX(accepted) AS ok FROM attempts "
                          "WHERE day <= ? GROUP BY day, try, seat) GROUP BY day, seat ORDER BY day",
                          (committed_day,)).fetchall()
    by_day = defaultdict(dict)
    for day, seat, ok in rows:
        by_day[day][seat] = bool(ok)
    streak = defaultdict(int)
    for day in sorted(by_day):
        for seat, ok in by_day[day].items():
            streak[seat] = 0 if ok else streak[seat] + 1
    return streak


def _limits(per_provider):
    locks, guard = defaultdict(lambda: threading.BoundedSemaphore(per_provider)), threading.Lock()

    def lock_for(name):
        with guard:
            return locks[name]
    return lock_for


def play(path, seats, seed, backends, *, days=R.DAYS, workers=1, per_provider=6, probe=None):
    """Play the journal at `path` to its last day, or resume it. `backends` is {seat: backend}. With `probe`
    (real runs), every model is pinned before day 1 and checked on every accepted reply."""
    if not isinstance(backends, Mapping) or set(backends) != set(seats):
        raise ValueError("give one backend for every seat")
    if not W.count_tokens("x")[1]:
        raise ValueError(f"the {R.TOKENIZER} tokenizer is needed for the token ceiling: pip install tiktoken")
    config = {"seats": sorted(seats), "seed": str(seed), "days": int(days), "contract": CONTRACT,
              "models": {s: _model_key(b) for s, b in sorted(backends.items())}}
    journal = Journal(path, config, fingerprint())
    with _lease(path):
        model_pins = pin_models(path, backends, probe) if probe else pins(path)
        head, state = journal.load()
        state = state if head else E.new_state(seats, seed, days)
        lock_for = _limits(per_provider)
        with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
            while state["day"] < state["days"]:
                state = _play_day(path, journal, state, backends, pool, lock_for, model_pins)
    return state


def _attempts(backend, system, wake, lock_for):
    out = []
    for _ in range(MAX_ATTEMPTS):
        with lock_for(type(backend).__name__):
            receipt, raw = send(backend, system, SendWake(wake.seat, wake.day, wake.prompt, dict(wake.spans)))
        out.append((asdict(receipt), raw))
        if receipt.transport == "ok" and receipt.wake_intact:
            break
    return out


def _play_day(path, journal, state, backends, pool, lock_for, model_pins):
    day, seats = state["day"] + 1, state["seats"]
    try_no = _next_try(path, day)
    if try_no > MAX_TRIES:
        raise RunStopped(f"day {day} aborted {MAX_TRIES} times")
    opened = E.open_day(state)
    history = _history(journal, day)
    system = W.manual()
    wakes = {seat: W.render(opened, seat, history) for seat in seats}
    for seat in seats:
        observe = getattr(backends[seat], "observe", None)
        if observe:
            observe(opened, history)
    results = dict(zip(seats, pool.map(lambda s: _attempts(backends[s], system, wakes[s], lock_for), seats)))

    accepted, rows, drift = {}, [], []
    for seat in seats:
        pin = model_pins.get(_model_key(backends[seat]))
        for k, (receipt, raw) in enumerate(results[seat], 1):
            proved = receipt["transport"] == "ok" and receipt["wake_intact"]
            status = pin_status(receipt, pin) if proved else ""
            take = proved and seat not in accepted
            if take:
                accepted[seat] = (k, receipt, raw, status)
                if status == "mismatch":
                    drift.append(f"{seat} answered as {list(identity(receipt)[0])}, not its pin {list(pin[0])}")
            rows.append((day, try_no, seat, k, json.dumps(receipt), wakes[seat].prompt,
                         json.dumps(wakes[seat].spans), json.dumps(wakes[seat].shown), raw, int(take), status))
    failed = [s for s in seats if s not in accepted]
    with closing(_db(path)) as db, db:
        db.executemany("INSERT INTO attempts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", rows)

    streak = _streaks(path, state["day"])
    reasons = []
    if len(failed) >= FAILED_SEATS_ABORT:
        reasons.append(f"{len(failed)} seats failed ({', '.join(failed)})")
    reasons += [f"{s} would fail {streak[s] + 1} days in a row" for s in failed if streak[s] + 1 >= STREAK_LIMIT]
    reasons += drift
    if reasons:
        reason = "; ".join(reasons)
        with closing(_db(path)) as db, db:
            db.execute("INSERT INTO aborted VALUES (?, ?, ?, ?)", (day, try_no, reason, json.dumps(failed)))
        if drift or any("days in a row" in r for r in reasons) or try_no >= MAX_TRIES:
            raise RunStopped(f"day {day} try {try_no} not committed: {reason}")
        return state

    replies = {}
    for seat in seats:
        if seat in accepted:
            E.mark_shown(opened, seat, day, wakes[seat].shown)
            replies[seat] = decode(accepted[seat][2])
        else:
            replies[seat] = None
    closed, events = E.resolve_day(opened, replies)
    events += _runner_events(day, try_no, seats, wakes, results, accepted, replies, model_pins, backends, system)
    records = []
    for e in events:
        e.setdefault("provenance", "manual" if e["phase"] == "actions" and e["seat"] else "engine")
        records.append(Event(day, e["seat"], Source(e["provenance"]), Fact(e["type"], e)))
    journal.commit(state["day"], closed, records)
    return closed


def _runner_events(day, try_no, seats, wakes, results, accepted, replies, model_pins, backends, system):
    out = []

    def ev(kind, seat=None, **data):
        out.append({"day": day, "phase": "open", "type": kind, "seat": seat, "data": data, "provenance": "system"})

    for seat in seats:
        w = wakes[seat]
        total = system + w.prompt
        tokens, exact = W.count_tokens(total)
        ev("wake_opened", seat, prompt_bytes=len(total.encode("utf-8")), byte_cap=R.WAKE_BYTES, tokens=tokens,
           tokens_exact=exact, token_cap=R.WAKE_TOKENS, omitted=w.omitted, try_no=try_no)
        pin = model_pins.get(_model_key(backends[seat]))
        for k, (receipt, _) in enumerate(results[seat], 1):
            ids, source = identity(receipt)
            ev("attempt_recorded", seat, attempt=receipt["dispatch_ref"], try_no=try_no, number=k,
               requested=receipt["model_requested"], reported=list(ids), identity_source=source,
               pin_status=pin_status(receipt, pin) if receipt["transport"] == "ok" else "",
               effort=receipt["effort"], usage=receipt["usage"], cost_usd=receipt["cost_usd"],
               seconds=receipt["seconds"], transport=receipt["transport"], launched=receipt["launched"],
               backend_retries=receipt["backend_retries"], wake_intact=receipt["wake_intact"],
               accepted=seat in accepted and accepted[seat][0] == k)
        if seat in accepted:
            k, receipt = accepted[seat][0], accepted[seat][1]
            ev("wake_resolved", seat, status="accepted", attempt=receipt["dispatch_ref"],
               reply="unparseable" if replies[seat] == "unparseable" else "parsed")
            for key, (a, b) in sorted(w.spans.items()):
                ev("channel_delivery_checked", seat, item=key, attempt=receipt["dispatch_ref"],
                   prompt_sha256=_sha(w.prompt), start=a, end=b,
                   snippet_sha256=hashlib.sha256(w.prompt.encode("utf-8")[a:b]).hexdigest(), status="proved")
        else:
            ev("wake_resolved", seat, status="failed", attempts=len(results[seat]))
    ev("day_tried", None, try_no=try_no, failed=[s for s in seats if s not in accepted])
    return out
