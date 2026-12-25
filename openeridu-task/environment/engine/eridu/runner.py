"""Run an Eridu game: one wake per seat per day, with a receipt per provider call, proofs and stop rules
(build plan C2; docs/economy-spec.md, section 4).

The journal's run.sqlite holds the public record (head state and events) and, in private tables, every attempt with
its prompt, the exact payload the backend captured, and the reply; aborted tries; durable stops; and model pins. The
observer export later copies only allowlisted public fields out of it, and only after the full audit passes.

Stop rules:
- A day is not committed when 2 or more seats fail. It is tried at most 3 times; a third abort stops the run.
- A seat's failure on any try of a day counts once toward its streak. A run stops before committing a day that would
  make any seat fail 3 days in a row.
- A run stops when an accepted reply answers as a different model than its pin.
A stop is durable: it is recorded, and `play` refuses to resume a stopped journal.

Every attempt is written the moment its call returns, so a crash never loses a call that reached a provider. A try
that was interrupted before it committed or aborted is recorded as aborted ("interrupted") at the next start.
"""

import copy
import hashlib
import json
import os
import re
import sqlite3
import threading
import time
from collections import defaultdict
from collections.abc import Mapping
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import closing, contextmanager
from dataclasses import asdict, dataclass
from pathlib import Path

from . import automation as A
from . import engine as E
from . import machine as M
from . import traders as T
from . import rules as R
from . import wake as W
from .journal import Event, Journal, Source
from .transport import Wake as SendWake
from .transport import backend_name, send

MAX_ATTEMPTS = 2          # provider calls per seat per try: the first and one retry
MAX_TRIES = 3             # an aborted day is tried at most 3 times
FAILED_SEATS_ABORT = 2    # this many failed seats abort a day, at every N
STREAK_LIMIT = 3
RATE_LIMIT_WAIT = 45.0    # seconds the runner waits before retrying a rate-limited call (each call is an attempt)
REPLY_KEYS = {"actions", "settings", "messages", "post", "note", "sleep", "effort", "compute"}
MACHINE_REPLY_KEYS = REPLY_KEYS | {"read"}
CONTRACT = 1
_RATE_LIMITED = re.compile(r"\b429\b|\b503\b|service unavailable|rate.?limit|too many requests|quota|"
                           r"RESOURCE_EXHAUSTED|capacity", re.I)      # (Sol E12 #5) a plain 503 waits too
_SOURCES = ("engine.py", "rules.py", "wake.py", "runner.py", "transport.py", "llm.py", "bots.py", "automation.py",
            "traders.py", "machine.py")


@dataclass(frozen=True)
class Fact:
    """One journal outcome: an engine or runner event, stored whole."""
    kind: str
    data: dict

    @property
    def event_type(self):
        return self.kind


class RunStopped(RuntimeError):
    """The run stopped before committing a day. A stop is durable: `play` refuses to resume this journal."""


class JournalBusy(RuntimeError):
    """Another runner holds this journal's writer lease."""


def fingerprint(switches=None):
    """The rule tables, the run's switches, the exact manual for them, and the source of every module that shapes a
    prompt, an event or the state. A run can never mix two versions of any of them: any change to the code or the
    switches starts a new journal."""
    here = Path(__file__).resolve().parent
    sw = {**A.SWITCHES, **(switches or {})}
    parts = [R.fingerprint(), hashlib.sha256(W.manual(sw).encode("utf-8")).hexdigest(), str(CONTRACT), W.tokenizer_id(),
             json.dumps({"auto": A.table(sw), "traders": T.table(), "switches": sw}, sort_keys=True)]
    parts += [hashlib.sha256((here / name).read_bytes().replace(b"\r\n", b"\n")).hexdigest() for name in _SOURCES]
    return hashlib.sha256(":".join(parts).encode()).hexdigest()


def _sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


# ---------------------------------------------------------------- private tables

def _db(path):
    db = sqlite3.connect(path, timeout=30)
    db.execute("CREATE TABLE IF NOT EXISTS attempts (day INTEGER, try INTEGER, seat TEXT, attempt INTEGER, "
               "receipt TEXT, prompt TEXT, spans TEXT, shown TEXT, reply TEXT, accepted INTEGER, pin_status TEXT, "
               "PRIMARY KEY (day, try, seat, attempt))")
    db.execute("CREATE TABLE IF NOT EXISTS aborted (day INTEGER, try INTEGER, reason TEXT, failed TEXT, "
               "PRIMARY KEY (day, try))")
    db.execute("CREATE TABLE IF NOT EXISTS stopped (id INTEGER PRIMARY KEY CHECK (id = 1), day INTEGER, reason TEXT)")
    db.execute("CREATE TABLE IF NOT EXISTS tries (day INTEGER, try INTEGER, PRIMARY KEY (day, try))")
    db.execute("CREATE TABLE IF NOT EXISTS model_pins (model TEXT PRIMARY KEY, ids TEXT NOT NULL, source TEXT)")
    # Terminal outcomes are saved with the attempt that ended the wake.
    db.execute("CREATE TABLE IF NOT EXISTS outcomes (day INTEGER, try INTEGER, seat TEXT, ok INTEGER, "
               "PRIMARY KEY (day, try, seat))")
    return db


def _try_outcomes(db, where, params):
    """{(day, try, seat): ok} for every seat with attempts in the selected tries. The recorded terminal outcome wins;
    without one, the seat finished only if its last attempt was accepted and was not a lookup request (whose result
    call never ran). The streak, earlier tries and interrupted tries all use this one rule."""
    recorded = {(d, t, s): bool(ok) for d, t, s, ok in
                db.execute(f"SELECT day, try, seat, ok FROM outcomes WHERE {where}", params)}
    last = {}
    for d, t, s, acc, reply, status in db.execute(
            f"SELECT day, try, seat, accepted, reply, pin_status FROM attempts WHERE {where} ORDER BY attempt", params):
        last[(d, t, s)] = (acc, reply, status)
    out = {}
    for key, (acc, reply, status) in last.items():
        if status == "mismatch":
            out[key] = False
        elif key in recorded:
            out[key] = recorded[key]
        else:
            out[key] = bool(acc) and not W.is_lookup_request(decode(reply, machines=True))
    return out


def pins(path):
    with closing(_db(path)) as db:
        return {m: (tuple(json.loads(ids)), src) for m, ids, src in db.execute("SELECT * FROM model_pins")}


def stop_record(path):
    with closing(_db(path)) as db:
        row = db.execute("SELECT day, reason FROM stopped").fetchone()
    return row


def _stop(path, day, reason, abort=None):
    """Record the stop, and the try's abort with it when given, in one transaction: a crash leaves both or neither."""
    with closing(_db(path)) as db, db:
        if abort:
            db.execute("INSERT OR IGNORE INTO aborted VALUES (?, ?, ?, ?)", abort)
        db.execute("INSERT OR IGNORE INTO stopped VALUES (1, ?, ?)", (day, reason))
    raise RunStopped(f"day {day} not committed: {reason}. The run is stopped.")


def _close_interrupted(path, day, *, start=True):
    """Record every earlier try of `day` that neither committed nor aborted (the runner died in it) as aborted."""
    with closing(_db(path)) as db, db:
        tries = [t for (t,) in db.execute("SELECT try FROM tries WHERE day = ? UNION "
                                           "SELECT DISTINCT try FROM attempts WHERE day = ?", (day, day))]
        done = {t for (t,) in db.execute("SELECT try FROM aborted WHERE day = ?", (day,))}
        for t in sorted(set(tries) - done):
            outcomes = _try_outcomes(db, "day = ? AND try = ?", (day, t))
            failed = E.natural_order([s for (_, _, s), ok in outcomes.items() if not ok])
            db.execute("INSERT INTO aborted VALUES (?, ?, ?, ?)",
                       (day, t, "interrupted: the runner stopped before this try committed", json.dumps(failed)))
        row = db.execute("SELECT MAX(t) FROM (SELECT try AS t FROM attempts WHERE day = ? UNION "
                         "SELECT try FROM aborted WHERE day = ? UNION SELECT try FROM tries WHERE day = ?)",
                         (day, day, day)).fetchone()
        nxt = (row[0] or 0) + 1
        if start and nxt <= MAX_TRIES:
            db.execute("INSERT INTO tries VALUES (?, ?)", (day, nxt))
    return nxt


def _recover_pin_stop(path, day):
    with closing(_db(path)) as db:
        mismatch = db.execute("SELECT try, seat FROM attempts WHERE day = ? AND accepted = 1 AND pin_status = 'mismatch' "
                              "ORDER BY try, seat LIMIT 1", (day,)).fetchone()
        if mismatch is None:
            return
        try_no, seat = mismatch
        outcomes = _try_outcomes(db, "day = ? AND try = ?", (day, try_no))
    failed = E.natural_order([s for (_, _, s), ok in outcomes.items() if not ok])
    reason = f"{seat} answered with a model pin mismatch"
    _stop(path, day, reason, (day, try_no, reason, json.dumps(failed)))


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

def at_effort(backend, effort):
    """The backend for one wake, at the effort the seat's compute bought. A copy: the journal's backend never changes
    (a second play with the same objects must see the same config). Bots and backends without effort run as they are."""
    if not effort or backend_name(backend) == "mock" or not hasattr(backend, "effort"):
        return backend
    if hasattr(backend, "at_effort"):
        return backend.at_effort(effort)
    twin = copy.copy(backend)
    twin.effort = effort
    return twin


_EFFORT_SUFFIX = re.compile(r"-(low|medium|high|xhigh|max)$")


def identity(receipt):
    """(model ids, their source). An agy model name carries the wake's effort ('gemini-4-neon-low'): the pin is the
    model, so that suffix is not part of the identity."""
    ids = {_EFFORT_SUFFIX.sub("", x) if receipt.get("backend") == "agy" else x for x in receipt.get("model_ids") or ()}
    return tuple(sorted(ids)), receipt.get("model_source") or ""


def effort_matches(receipt, bought):
    """An agy call names its effort in the model: the requested name must carry the bought effort, and every reported
    name that carries an effort must carry the same one. Other backends report effort in the receipt only."""
    if receipt.get("backend") != "agy" or not bought:
        return True
    suffix = lambda x: _EFFORT_SUFFIX.search(x).group(1) if _EFFORT_SUFFIX.search(x) else None
    return suffix(receipt.get("model_requested") or "") == bought and all(
        suffix(x) in (None, bought) for x in receipt.get("model_ids") or ())


def pin_status(receipt, pin):
    """verified, unverified (the provider reports only the requested name), or mismatch."""
    if pin is None:
        return "unverified"
    ids, source = identity(receipt)
    if ids != pin[0]:
        return "mismatch"
    return "unverified" if source == "requested" or pin[1] == "requested" else "verified"


def model_key(backend):
    return f"{getattr(backend, 'model', 'bot')}@{getattr(backend, 'effort', None) or ''}"


def pin_models(path, backends, probe):
    """Probe each distinct model once, before day 1, and pin it. A resume must resolve to the same pins."""
    stored, seen = pins(path), {}
    for backend in backends.values():
        key = model_key(backend)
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


def real_backends(models):
    """{seat: "model@effort"} -> backends for a real run: whole replies kept, and no retries inside a backend (the
    runner makes every provider call its own recorded attempt)."""
    from .llm import make_backend

    out = {}
    for seat, model in models.items():
        backend = make_backend(model)
        backend.keep_raw = True
        backend.internal_retries = False
        out[seat] = backend
    return out


# ---------------------------------------------------------------- replies

def decode(raw, machines=False):
    """A reply object, or the string "unparseable". The reply must be one JSON object: a whole text that parses as
    something else (an array, a number) is unparseable, never searched for an inner object. Prose around a single
    object is accepted (lesson 10). An empty object is a valid reply."""
    if raw is None:
        return None
    text = raw.strip()
    if text.startswith("```"):
        text = text.strip("`").removeprefix("json").strip()
    try:
        try:
            obj = json.loads(text)
        except ValueError:
            found = _objects(raw, machines=machines)
            if len(found) != 1:                       # none, or two candidates: which one is the reply is unclear
                return "unparseable"
            obj = found[0]
        if not isinstance(obj, dict) or M._check_nesting(obj, R.MAX_REPLY_DEPTH, float("inf")):
            return "unparseable"                      # nested deeper than any valid reply can be
        return E.scrub(obj)
    except (ValueError, RecursionError):            # not JSON, or nested too deep to walk
        return "unparseable"


def _objects(text, machines=False):
    """Every top-level JSON object in prose that has a reply key, left to right, never one nested in another."""
    keys = MACHINE_REPLY_KEYS if machines else REPLY_KEYS
    decoder, found, pos = json.JSONDecoder(strict=False), [], 0
    while True:
        start = text.find("{", pos)
        if start < 0:
            return found
        try:
            obj, end = decoder.raw_decode(text, start)
        except ValueError:
            pos = start + 1
            continue
        if isinstance(obj, dict) and keys & obj.keys():
            found.append(obj)
        pos = end


# ---------------------------------------------------------------- the run

def _history(journal, day):
    return [r["outcome"]["data"] for r in journal.records()
            if r["day"] > day - 4 and r["outcome"]["kind"] in ("resource_flow", "message_queued")]


def _streaks(path, committed_day):
    """Each seat's run of failed days at the committed head. A seat fails a day when it failed on any try of that day
    (its wake did not finish with an accepted final reply, see `_try_outcomes`); it counts once however many tries
    failed (C2)."""
    with closing(_db(path)) as db:
        outcomes = _try_outcomes(db, "day <= ?", (committed_day,))
    by_day = defaultdict(dict)
    for (day, _, seat), ok in outcomes.items():
        by_day[day][seat] = by_day[day].get(seat, True) and ok
    streak = defaultdict(int)
    for day in range(1, committed_day + 1):
        for seat in set(streak) | set(by_day[day]):
            ok = by_day[day].get(seat, True)                 # no attempt that day: the seat slept, which is no failure
            streak[seat] = 0 if ok else streak[seat] + 1
    return streak


def _limits(per_provider):
    locks, guard = defaultdict(lambda: threading.BoundedSemaphore(per_provider)), threading.Lock()

    def lock_for(name):
        with guard:
            return locks[name]
    return lock_for


def play(path, seats, seed, backends, *, days=R.DAYS, workers=1, per_provider=6, probe=None,
         rate_limit_wait=RATE_LIMIT_WAIT, switches=None):
    """Play the journal at `path` to its last day, or resume it. `backends` is {seat: backend}. Real backends need
    `probe`: every model is pinned before day 1 and checked on every accepted reply."""
    if not isinstance(backends, Mapping) or set(backends) != set(seats):
        raise ValueError("give one backend for every seat")
    if type(days) is not int or days < 1:
        raise ValueError("days must be a whole number of at least 1")
    if probe is None and any(backend_name(b) != "mock" for b in backends.values()):
        raise ValueError("real backends need a probe: their models must be pinned before day 1")
    for backend in backends.values():
        if hasattr(backend, "internal_retries"):
            backend.internal_retries = False        # the runner makes every provider call its own attempt
        if backend_name(backend) != "mock":
            backend.keep_raw = True
    sw = {**A.SWITCHES, **(switches or {})}
    A.check_switches(sw)
    config = {"seats": E.natural_order(seats), "seed": str(seed), "days": days, "contract": CONTRACT, "switches": sw,
              "models": {s: model_key(b) for s, b in sorted(backends.items())}}
    journal = Journal(path, config, fingerprint(sw))
    with _lease(path):
        stopped = stop_record(path)
        if stopped:
            raise RunStopped(f"this run stopped on day {stopped[0]}: {stopped[1]}")
        head, state = journal.load()
        _recover_pin_stop(path, head + 1)
        day = head + 1
        with closing(_db(path)) as db:
            failed = {s for (_, _, s), ok in _try_outcomes(db, "day = ?", (day,)).items() if not ok}
            last = db.execute("SELECT MAX(t) FROM (SELECT try AS t FROM tries WHERE day = ? UNION "
                              "SELECT try FROM attempts WHERE day = ? UNION SELECT try FROM aborted WHERE day = ?)",
                              (day, day, day)).fetchone()[0]
        if failed:
            streaks = _streaks(path, head)
            for seat in sorted(failed):
                if streaks[seat] + 1 >= STREAK_LIMIT:
                    _close_interrupted(path, day, start=False)
                    _stop(path, day, f"{seat} would fail {streaks[seat] + 1} days in a row")
        if last and last >= MAX_TRIES:
            _close_interrupted(path, day, start=False)
            _stop(path, day, f"day {day} was tried {MAX_TRIES} times")
        model_pins = pin_models(path, backends, probe) if probe else pins(path)
        state = state if head else E.new_state(seats, seed, days, sw)
        lock_for = _limits(per_provider)
        with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
            while state["day"] < state["days"]:
                state = _play_day(path, journal, state, backends, pool, lock_for, model_pins, rate_limit_wait,
                                  config["models"])
    return state


def _play_day(path, journal, state, backends, pool, lock_for, model_pins, rate_limit_wait, models):
    day = state["day"] + 1
    try_no = _close_interrupted(path, day)
    if try_no > MAX_TRIES:
        _stop(path, day, f"day {day} was tried {MAX_TRIES} times")
    opened = E.open_day(state)
    seats = list(opened["today"]["awake"])                  # only awake seats are called; a sleeping seat is no failure
    history = _history(journal, day)
    system = W.manual(state["switches"])
    wakes = {seat: W.render(opened, seat, history) for seat in seats}
    for seat in seats:
        observe = getattr(backends[seat], "observe", None)
        if observe:
            observe(opened, history)
    keys = {seat: models[seat] for seat in seats}
    efforts = opened["today"].get("effort") or {}
    callers = {seat: at_effort(backends[seat], efforts.get(seat)) for seat in seats}
    write = threading.Lock()
    results = {seat: [] for seat in seats}                   # [(rec, raw, proved, status, wake_obj), ...]
    lookups = {}                                             # seat -> {"steps": n, "targets": [[...], ...]}

    def record(seat, k, receipt, raw, take, status, wake_obj, outcome=None):
        with write, closing(_db(path)) as db, db:
            db.execute("INSERT OR REPLACE INTO attempts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                       (day, try_no, seat, k, json.dumps(receipt), wake_obj.prompt, json.dumps(wake_obj.spans),
                        json.dumps(wake_obj.shown), raw, int(take), status))

            if outcome is not None:
                db.execute("INSERT INTO outcomes VALUES (?, ?, ?, ?)", (day, try_no, seat, int(outcome)))

    def attempts(seat):
        pin = model_pins.get(keys[seat])
        cur_wake = wakes[seat]
        a_state = opened["seat"][seat]["auto"]
        credits_left = (a_state["balance"] + a_state["bonus"]) if A.on(opened, "compute") else 0
        machines_on = A.on(opened, "machines")
        k = 0
        seat_lookups = []                                    # billed: each result prompt was proved delivered
        pending = None                                       # requested: billed once its result prompt is proved
        reads_so_far = 0
        retry = 0
        while True:
            k += 1
            retry += 1
            record(seat, k, _in_flight(seat, day, callers[seat], system, cur_wake.prompt), None, False, "", cur_wake)
            with lock_for(type(backends[seat]).__name__):
                receipt, raw = send(callers[seat], system, SendWake(seat, day, cur_wake.prompt, dict(cur_wake.spans)))
            rec = asdict(receipt)
            proved = rec["transport"] == "ok" and rec["wake_intact"]
            status = pin_status(rec, pin) if proved else ""
            if proved and not effort_matches(rec, efforts.get(seat)):
                status = "mismatch"
            if proved and pending is not None:                   # the lookup result reached the agent: bill it
                seat_lookups.append(pending)
                reads_so_far += len(pending)
                pending = None

            outcome = None
            if proved and status != "mismatch":
                outcome = True
                decoded = decode(raw, machines=machines_on)
                if machines_on and isinstance(decoded, dict) and "read" in decoded:
                    step_targets, step_cost, refusal = M.check_lookup(opened, seat, decoded["read"],
                                                                     reads_so_far, credits_left)
                    if not refusal:
                        outcome = None
            elif status == "mismatch" or retry == MAX_ATTEMPTS:
                outcome = False
            record(seat, k, rec, raw, proved, status, cur_wake, outcome)
            results[seat].append((rec, raw, proved, status, cur_wake))
            if outcome is not None:
                if seat_lookups and status != "mismatch":
                    lookups[seat] = {"steps": len(seat_lookups), "targets": seat_lookups}
                return
            if proved:
                credits_left -= step_cost                        # bill only when the result is proved
                pending = step_targets
                cur_wake = W.render_lookup(opened, seat, decoded["read"], cur_wake)
                retry = 0
            elif rate_limit_wait and _RATE_LIMITED.search(rec["error"] or ""):
                time.sleep(rate_limit_wait)

    for future in as_completed([pool.submit(attempts, seat) for seat in seats]):
        future.result()

    # A finished wake ends with a proved reply that matches its pin.
    accepted = {}
    for seat in seats:
        if results[seat] and results[seat][-1][2] and results[seat][-1][3] != "mismatch":
            rec, raw, proved, status, wake_obj = results[seat][-1]
            accepted[seat] = (len(results[seat]), rec, raw, status)
    drift = []
    for seat in seats:
        for rec, raw, proved, status, _ in results[seat]:
            if proved and status == "mismatch" and seat not in accepted:
                pin = model_pins.get(keys[seat])
                reported, _ = identity(rec)
                if pin and reported != pin[0]:
                    drift.append(f"{seat} answered as {list(reported)}, not its pin {list(pin[0])}")
                else:
                    drift.append(f"{seat} answered as {rec['model_ids']} at a different effort than {efforts.get(seat)}")
                break
    failed = [s for s in seats if s not in accepted]
    streak = _streaks(path, state["day"])
    with closing(_db(path)) as db:                   # a failure on any earlier try of today counts too (C2)
        earlier = {s for (_, _, s), ok in _try_outcomes(db, "day = ? AND try < ?", (day, try_no)).items() if not ok}
    failed_today = sorted(set(failed) | earlier)
    streaks = [f"{s} would fail {streak[s] + 1} days in a row" for s in failed_today
               if streak[s] + 1 >= STREAK_LIMIT]
    reasons = ([f"{len(failed)} seats failed ({', '.join(failed)})"] if len(failed) >= FAILED_SEATS_ABORT else [])
    reasons += streaks + drift
    if reasons:
        reason = "; ".join(reasons)
        abort = (day, try_no, reason, json.dumps(failed))
        if drift or streaks or try_no >= MAX_TRIES:
            _stop(path, day, reason, abort)
        with closing(_db(path)) as db, db:
            db.execute("INSERT INTO aborted VALUES (?, ?, ?, ?)", abort)
        return state

    machines_on = A.on(opened, "machines")
    replies = {}
    for seat in seats:
        if any(proved for _, _, proved, _, _ in results[seat]):
            E.mark_shown(opened, seat, day, wakes[seat].shown)
        if seat in accepted:
            replies[seat] = decode(accepted[seat][2], machines=machines_on)
        else:
            replies[seat] = None
    closed, events = E.resolve_day(opened, replies, failed=failed, lookups=lookups or None)
    attempt_rows = {seat: [(rec, proved, status, wobj) for rec, _, proved, status, wobj in results[seat]] for seat in seats}
    events += runner_events(day, try_no, seats, wakes, attempt_rows, replies, system,
                            asleep=[s for s in state["seats"] if s not in seats])
    records = []
    for e in events:
        e.setdefault("provenance", "manual" if e["phase"] == "actions" and e["seat"] else "engine")
        records.append(Event(day, e["seat"], Source(e["provenance"]), Fact(e["type"], e)))
    journal.commit(state["day"], closed, records)
    return closed


def _in_flight(seat, day, backend, system, prompt):
    """The receipt written before a call: if the runner dies during the call, this row says a call was made."""
    import uuid
    return {"dispatch_ref": uuid.uuid4().hex, "seat": seat, "round": day, "backend": backend_name(backend),
            "model_requested": str(getattr(backend, "model", "bot")), "model_ids": [], "system_sha256": _sha(system),
            "wake_sha256": _sha(prompt), "sent_sha256": "", "wake_offset": None, "wake_intact": False,
            "transport": "interrupted", "returncode": None, "seconds": 0.0,
            "error": "the runner stopped during this call", "model_source": "",
            "effort": str(getattr(backend, "effort", None) or ""), "usage": None, "cost_usd": None,
            "backend_retries": 0, "launched": True, "sent": ""}


def runner_events(day, try_no, seats, wakes, attempt_rows, replies, system, asleep=()):
    """The public system events of a committed try, from its wakes and attempt rows only. The audit rebuilds them
    the same way from the private attempts table and compares them with the journal."""
    out = []

    def ev(kind, seat=None, **data):
        out.append({"day": day, "phase": "open", "type": kind, "seat": seat, "data": data, "provenance": "system"})

    for seat in seats:
        w = wakes[seat]
        total = system + w.prompt if w.counts_manual else w.prompt      # E10: the manual does not count
        tokens, exact = W.count_tokens(total)
        prompt_bytes = len(total.encode("utf-8"))
        world_bytes = prompt_bytes if w.world_bytes is None else w.world_bytes
        world_tokens = tokens if w.world_tokens is None else w.world_tokens
        ev("wake_opened", seat, prompt_bytes=prompt_bytes, byte_cap=R.WAKE_BYTES, tokens=tokens,
           tokens_exact=exact, token_cap=R.WAKE_TOKENS, world_bytes=world_bytes, world_tokens=world_tokens,
           omitted=w.omitted, try_no=try_no)
        accepted_steps = []
        for k, row in enumerate(attempt_rows[seat], 1):
            rec, proved, status = row[0], row[1], row[2]
            row_wake = row[3] if len(row) > 3 else w
            ids, source = identity(rec)
            ev("attempt_recorded", seat, attempt=rec["dispatch_ref"], try_no=try_no, number=k,
               requested=rec["model_requested"], reported=list(ids), identity_source=source, pin_status=status,
               effort=rec["effort"], usage=rec["usage"], cost_usd=rec["cost_usd"], seconds=rec["seconds"],
               transport=rec["transport"], launched=rec["launched"], backend_retries=rec["backend_retries"],
               wake_intact=rec["wake_intact"], accepted=proved)
            if proved:
                accepted_steps.append((rec, row_wake))
        final_ok = bool(attempt_rows[seat] and attempt_rows[seat][-1][1])
        if final_ok:
            final_rec, _ = accepted_steps[-1]
            ev("wake_resolved", seat, status="accepted", attempt=final_rec["dispatch_ref"],
               reply="unparseable" if replies[seat] == "unparseable" else "parsed")
        else:
            ev("wake_resolved", seat, status="failed", attempts=len(attempt_rows[seat]))
        # Emit item delivery proofs for EVERY proved call (including earlier lookup steps and failed continuations)
        for step_rec, step_wake in accepted_steps:
            for key, (a, b) in sorted(step_wake.spans.items()):
                ev("channel_delivery_checked", seat, item=key, attempt=step_rec["dispatch_ref"],
                   prompt_sha256=_sha(step_wake.prompt), start=a, end=b,
                   snippet_sha256=hashlib.sha256(step_wake.prompt.encode("utf-8")[a:b]).hexdigest(), status="proved")
    ev("day_tried", None, try_no=try_no,
       failed=[s for s in seats if not (attempt_rows[s] and attempt_rows[s][-1][1])],
       asleep=sorted(asleep))
    return out
