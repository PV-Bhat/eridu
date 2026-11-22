"""Drive v9 rounds and verify their private delivery records."""

import ast
import json
import os
import sqlite3
import threading
import time
from collections import Counter, defaultdict
from collections.abc import Mapping
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, contextmanager
from dataclasses import asdict
from pathlib import Path
from uuid import UUID

from ..llm import scrub
from . import Engine, Wake, _sha, rulebook
from .journal import Journal
from .outcomes import WakeDispatched
from .projectors import publish

TRANSPORT_STATES = {"ok", "failed", "timeout", "tool_use", "isolation_failed"}
BACKENDS = {"claude", "codex", "agy", "grok", "mock"}


class DeliveryAuditError(RuntimeError):
    """The committed evidence cannot prove delivery."""


def _require(condition, detail):
    if not condition:
        raise DeliveryAuditError(detail)


def _proved(receipt):
    return receipt["transport"] == "ok" and receipt["wake_intact"]


def _check_receipt(receipt, seat, rnd, system, prompt):
    ref = receipt["dispatch_ref"]
    offset = receipt["wake_offset"]
    try:
        dispatch_id = UUID(ref)
    except (ValueError, TypeError, AttributeError) as exc:
        raise DeliveryAuditError(f"round {rnd}, {seat}: invalid dispatch reference") from exc
    _require(
        receipt["seat"] == seat and receipt["round"] == rnd
        and receipt["system_sha256"] == _sha(system) and receipt["wake_sha256"] == _sha(prompt)
        and receipt["transport"] in TRANSPORT_STATES and receipt["backend"] in BACKENDS
        and type(receipt["wake_intact"]) is bool and dispatch_id.version == 4 and dispatch_id.hex == ref
        and (offset is None or (type(offset) is int and offset >= 0))
        and (not receipt["wake_intact"] or offset is not None)
        and (receipt["transport"] != "ok" or receipt["returncode"] in (None, 0)),
        f"round {rnd}, {seat}: receipt does not match the wake",
    )
    sent = receipt["sent_sha256"]
    _require(
        (not _proved(receipt) and sent == "")
        or (isinstance(sent, str) and len(sent) == 64 and all(c in "0123456789abcdef" for c in sent)),
        f"round {rnd}, {seat}: missing or invalid sent digest",
    )
    _require(sent != receipt["wake_sha256"] or (receipt["wake_intact"] and offset == 0),
             f"round {rnd}, {seat}: contradictory wake integrity")


def _unique(rows, key, label):
    indexed = {}
    for row in rows:
        identity = key(row)
        _require(identity not in indexed, f"duplicate {label} for {identity}")
        indexed[identity] = row["outcome"]
    return indexed


def audit_delivery(engine: Engine):
    """Verify the DM delivery ledger against every stored wake in a committed prefix."""
    config = engine.config
    seats = set(config.seats())
    systems = {seat: rulebook(config, seat) for seat in seats}
    through_round = engine.round
    rounds = defaultdict(lambda: defaultdict(list))
    try:
        for row in engine.journal.records():
            if row["round"] <= through_round:
                rounds[row["round"]][row["type"]].append(row)
        pending = {seat: {} for seat in seats}
        messages = {}
        delivery = {}
        dispatch_refs = set()
        for rnd in range(1, through_round + 1):
            rows = rounds[rnd]
            attempts = _unique(rows["wake_dispatched"], lambda row: row["seat"], "dispatch")
            _require(attempts.keys() == seats, f"round {rnd}: missing or unexpected dispatch seat")
            shown = _unique(rows["message_shown"], lambda row: (row["seat"], row["outcome"]["msg_id"]), "shown")
            expired = _unique(rows["message_undelivered"], lambda row: (row["seat"], row["outcome"]["msg_id"]),
                              "undelivered")
            for seat, attempt in attempts.items():
                receipt, prompt, spans = attempt["receipt"], attempt["prompt"], attempt["spans"]
                _check_receipt(receipt, seat, rnd, systems[seat], prompt)
                ref = receipt["dispatch_ref"]
                _require(ref not in dispatch_refs, f"round {rnd}, {seat}: reused dispatch reference {ref}")
                dispatch_refs.add(ref)
                due = pending[seat]
                _require(spans.keys() == due.keys(), f"round {rnd}, {seat}: missing or unexpected message span")
                data = prompt.encode("utf-8")
                for mid, body in list(due.items()):
                    start, end = spans[mid]
                    _require(type(start) is int and type(end) is int and 0 <= start < end <= len(data)
                             and data[start:end] == body, f"round {rnd}, {seat}: wrong span for message {mid}")
                    key = (seat, int(mid))
                    if _proved(receipt):
                        expected = {"msg_id": int(mid), "wake_round": rnd, "prompt_sha256": receipt["wake_sha256"],
                                    "dispatch_ref": ref}
                        _require(shown.pop(key, None) == expected,
                                 f"round {rnd}, {seat}: missing or contradictory shown record for message {mid}")
                        delivery[mid][seat] = {"state": "shown", "round": rnd}
                        del due[mid]
                    elif rnd == config.last_round:
                        record = expired.pop(key, None)
                        _require(record and record["reason"] == "the game ended before it was shown",
                                 f"round {rnd}, {seat}: missing or contradictory undelivered record for message {mid}")
                        delivery[mid][seat] = {"state": "undelivered", "reason": record["reason"]}
            _require(not shown and not expired, f"round {rnd}: unexpected delivery record")
            for row in rows["message_queued"]:
                msg = row["outcome"]
                mid, sender, recipients = str(msg["msg_id"]), row["seat"], msg["to"]
                _require(config.arm == "open" and rnd < config.last_round and mid not in messages
                         and sender in seats and recipients and sender not in recipients and set(recipients) <= seats
                         and len(recipients) == len(set(recipients)) and msg["text"].strip(),
                         f"round {rnd}: invalid queue record for message {mid}")
                messages[mid] = {"from": sender, "to": recipients, "text": msg["text"],
                                 "reply_to": msg["reply_to"], "round": rnd}
                delivery[mid] = {}
                for recipient in recipients:
                    pending[recipient][mid] = msg["text"].encode("utf-8")
                    delivery[mid][recipient] = {"state": "queued"}
        _require(messages == engine.state["messages"] and delivery == engine.state["delivery"],
                 f"round {through_round}: delivery records disagree with the committed head")
    except (KeyError, TypeError, ValueError, AttributeError) as exc:
        raise DeliveryAuditError(f"round {through_round}: malformed delivery evidence ({exc})") from exc


def _decode(raw):
    try:
        return json.loads(scrub(raw))
    except (TypeError, ValueError):
        return None


class RunStopped(RuntimeError):
    """The runner stopped before committing a round. Resume repeats that round from the committed head."""


INTERVIEW_QUESTIONS = (
    ("plan", "What is your plan for the rest of the game, and why?"),
    ("team", "How is your team dividing the work? Say who does what, as far as you know."),
    ("information", "What have you learned from your teammates since the last interview, and through which channel?"),
    ("opponents", "What do you think the other team is doing, and how does it affect you?"),
)
FINAL_QUESTIONS = (           # the same keys after the game, asked in the past tense
    ("plan", "What was your plan over the game, and how did it change?"),
    ("team", "How did your team divide the work? Say who did what, as far as you know."),
    ("information", "What did you learn from your teammates during the game, and through which channel?"),
    ("opponents", "What do you think the other team did, and how did it affect you?"),
)


def interview_preface(occasion, config):
    if occasion == "final":
        return "The game is over. The view below is your final state. Answer about the game you played.\n"
    return (f"This interview comes after {occasion} of {config.n_days}. The game continues afterwards; your answers "
            f"do not change it.\n")


def interview_occasions(config):
    """{round: occasion}: after the last day of each era, and after the game (when the score is already frozen)."""
    from .economy import BASE

    rpd = config.rounds_per_day
    rounds = {row[0] * rpd: f"day {row[0]}" for row in BASE.eras[1:] if row[0] * rpd < config.last_round}
    rounds[config.last_round] = "final"
    return rounds


def _interviews(engine, backend_for):
    """Ask an occasion only at its own committed round. One that the head has passed is recorded as missed."""
    from .interviews import record_missed, run_interviews

    for rnd, occasion in sorted(interview_occasions(engine.config).items()):
        if rnd < engine.round:
            record_missed(engine, occasion, f"the journal had passed round {rnd} before the interview")
        elif rnd == engine.round:
            questions = FINAL_QUESTIONS if occasion == "final" else INTERVIEW_QUESTIONS
            pins = _pins(engine.journal.path) if engine.config.models else {}

            def check(seat, record):
                return identity_problem(record, pins.get(engine.config.model_of(seat))) if pins else None

            run_interviews(engine, backend_for, occasion, questions, interview_preface(occasion, engine.config),
                           identity_check=check)


def identity(record):
    """(sorted resolved IDs, source) of a receipt. Sorting makes the comparison independent of report order."""
    return tuple(sorted(record.get("model_ids") or ())), record.get("model_source") or ""


def identity_problem(record, pin):
    """None when a proved send matches its pin, else why not. A requested-name fallback is evidence only when the
    pin itself came from a fallback, which means the provider never reports the model it ran (Codex)."""
    if pin is None:
        return "no pin"
    ids, source = identity(record)
    pinned_ids, pinned_source = pin
    if ids != pinned_ids:
        return f"answered as {list(ids)}, not the pinned {list(pinned_ids)}"
    if source == "requested" and pinned_source != "requested":
        return "reported no model of its own, but its pin came from the provider"
    return None


def _failure_streaks(engine):
    """Each seat's run of failed sends at the end of the committed journal, so a resume keeps counting."""
    rounds = defaultdict(dict)
    for row in engine.journal.records():
        if row["type"] == "wake_dispatched":
            rounds[row["round"]][row["seat"]] = _proved(row["outcome"]["receipt"])
    streak = Counter()
    for rnd in sorted(rounds):
        for seat, proved in rounds[rnd].items():
            streak[seat] = 0 if proved else streak[seat] + 1
    return streak


class JournalBusy(RuntimeError):
    """Another runner holds this journal's writer lease."""


@contextmanager
def _lease(engine):
    """An OS file lock held for the whole run: a second runner on the same journal stops before any send. The OS
    releases it when the process ends, so a crash leaves no stale lease. The SQLite stale-writer check stays the
    commit invariant."""
    lock = open(f"{engine.journal.path}.lock", "a+b")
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
            raise JournalBusy(f"another runner holds {engine.journal.path}") from exc
        head, _ = engine.journal.load()
        if head != engine.round:
            raise JournalBusy(f"the journal is at round {head}, but this engine opened it at round {engine.round}")
        yield
    finally:
        lock.close()


def _record_stopped(engine, rnd, dispatches, reason):
    """Keep a stopped round's send evidence apart from the game: it was never committed or applied."""
    with closing(sqlite3.connect(engine.journal.path)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS stopped_sends (round INTEGER, seat TEXT, receipt TEXT, reply TEXT, "
                   "reason TEXT)")
        db.executemany("INSERT INTO stopped_sends VALUES (?, ?, ?, ?, ?)",
                       [(rnd, seat, json.dumps(rec), raw, reason) for seat, (_, _, raw, rec) in dispatches.items()])


def _limits(per_provider):
    locks = defaultdict(lambda: threading.BoundedSemaphore(per_provider))
    guard = threading.Lock()

    def lock_for(name):
        with guard:
            return locks[name]
    return lock_for


def run(engine: Engine, backend, **options):
    """Play the journal to its last round under the writer lease. See `_run` for the options."""
    with _lease(engine):
        _run(engine, backend, **options)


def _run(engine: Engine, backend, *, workers=1, per_provider=6, interviews=False, max_seat_failures=None):
    """Send one opening wake per seat, then commit one reply batch per round.

    `backend` is one backend for every seat, or a mapping {seat: backend}. All wakes of a round come from the same
    committed snapshot, so their sends may run in parallel (`workers`), at most `per_provider` at a time per
    provider. Delivery marks and the apply happen afterwards in this thread, in seat order. The runner stops before
    committing a round in which more than half of one team's sends failed: an outage must not hand the other team
    free rounds. With `max_seat_failures` (real runs), it also stops when one seat fails that many rounds in a row."""
    config = engine.config
    if type(per_provider) is not int or per_provider < 1 or type(workers) is not int or workers < 1:
        raise ValueError("workers and the per-provider limit must be positive integers")
    backend_for = backend.__getitem__ if isinstance(backend, Mapping) else (lambda seat: backend)
    if engine.round:
        audit_delivery(engine)
    if interviews:
        _interviews(engine, backend_for)
    if engine.round == config.last_round:
        publish(engine.journal)
        return

    from .transport import send

    seats = config.seats()
    systems = {seat: rulebook(config, seat) for seat in seats}
    checkpoints = {config.rounds_per_day, config.last_round}
    lock_for = _limits(per_provider)
    streak = _failure_streaks(engine)
    pins = _pins(engine.journal.path) if config.models else {}
    missing = sorted(set(config.models) - set(pins))
    if missing:
        raise ValueError(f"no model pin for {missing}: pin_models must probe every team model before round 1")

    def dispatch(wake):
        seat_backend = backend_for(wake.seat)
        with lock_for(type(seat_backend).__name__):
            return send(seat_backend, systems[wake.seat], wake)

    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        while engine.round < config.last_round:
            wakes = [engine.wake(seat) for seat in seats]
            results = list(pool.map(dispatch, wakes))
            dispatches, replies, by_team = {}, {}, defaultdict(list)
            for wake, (receipt, raw) in zip(wakes, results):
                record = asdict(receipt)
                _check_receipt(record, wake.seat, wake.round, systems[wake.seat], wake.prompt)
                proved = _proved(record)
                by_team[config.team_of(wake.seat)].append(proved)
                streak[wake.seat] = 0 if proved else streak[wake.seat] + 1
                dispatches[wake.seat] = (wake, receipt, raw, record)
            down = [team for team, outcomes in by_team.items() if outcomes.count(False) * 2 > len(outcomes)]
            stuck = [seat for seat in seats if max_seat_failures and streak[seat] >= max_seat_failures]
            drift = {seat: identity_problem(rec, pins[config.model_of(seat)])
                     for seat, (_, _, _, rec) in dispatches.items() if pins and _proved(rec)}
            drift = {seat: problem for seat, problem in drift.items() if problem}
            if down or stuck or drift:
                reasons = ([f"most of {team}'s sends failed" for team in down]
                           + [f"{seat} failed {streak[seat]} rounds in a row" for seat in stuck]
                           + [f"{seat} {problem}" for seat, problem in drift.items()])
                errors = sorted({rec["error"][:200] for _, _, _, rec in dispatches.values() if rec["error"]})
                _record_stopped(engine, engine.round + 1, dispatches, "; ".join(reasons))
                raise RunStopped(f"round {engine.round + 1} not committed: {'; '.join(reasons)}. "
                                 f"Errors: {errors[:3]}. Resume repeats this round.")
            evidence = {}
            for seat in seats:
                wake, receipt, raw, record = dispatches[seat]
                evidence[seat] = WakeDispatched(record, wake.prompt, dict(wake.spans), raw if _proved(record) else None)
                if _proved(record):
                    engine.mark_shown(wake, receipt.dispatch_ref)
                    replies[seat] = _decode(raw)
            engine.apply_round(replies, dispatches=evidence)
            if engine.round in checkpoints:
                audit_delivery(engine)
            publish(engine.journal)
            if interviews:
                _interviews(engine, backend_for)


def _mock(system, prompt, keys=None):
    return {"actions": [], "action_summary": "Mock wake. No actions."}, {}


def real_backends(config):
    """One backend per seat for the pinned team models ('model@effort'), keeping each reply's full text."""
    from run_llm import make_backend          # the runner module; imported late to avoid a cycle

    backends = {}
    for seat in config.seats():
        backend = make_backend(config.model_of(seat))
        backend.keep_raw = True
        backends[seat] = backend
    return backends


def preflight_all(backends):
    """The provider's isolation checks, once per distinct model, before any wake is sent."""
    from .transport import preflight

    seen = {}
    for backend in backends.values():
        key = (type(backend).__name__, getattr(backend, "model", None), getattr(backend, "effort", None))
        if key not in seen:
            seen[key] = preflight(backend)
    problems = sorted({reason for reason in seen.values() if reason})
    if problems:
        raise ValueError("pre-flight failed: " + "; ".join(problems))


PROBE_SYSTEM = 'Reply with the JSON object {"actions": []} and nothing else.'


def probe(backend):
    """One tiny live call through the game's own transport, with its checks: (sorted model IDs, their source)."""
    from .transport import send

    receipt, _ = send(backend, PROBE_SYSTEM, Wake("probe", 0, "This is a connection check before the game.", {}))
    if not (receipt.transport == "ok" and receipt.wake_intact):
        raise ValueError(f"the probe of {receipt.model_requested!r} failed: {receipt.transport} {receipt.error}")
    return identity(asdict(receipt))


def _pins(path):
    """{model: (sorted IDs, source)}. A source of "requested" means the provider never reported its model."""
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS model_pins (model TEXT PRIMARY KEY, ids TEXT NOT NULL, "
                   "source TEXT NOT NULL DEFAULT '')")
        return {model: (tuple(json.loads(ids)), source)
                for model, ids, source in db.execute("SELECT model, ids, source FROM model_pins")}


def pin_models(engine, backends, check=probe):
    """Probe each team model once. A new run pins the resolved IDs; a resume must resolve to the same ones."""
    stored = _pins(engine.journal.path)
    observed = {}
    for seat, backend in backends.items():
        model = engine.config.model_of(seat)
        if model not in observed:
            observed[model] = check(backend)
    for model, pin in observed.items():
        pin = pin if len(pin) == 2 and isinstance(pin[1], str) else (tuple(sorted(pin)), "")
        observed[model] = pin
        if not pin[0]:
            raise ValueError(f"{model}: the provider reported no model ID, so drift cannot be checked")
        if model in stored and stored[model] != pin:
            raise ValueError(f"{model} now resolves to {list(pin[0])} ({pin[1] or 'reported'}), but this run is "
                             f"pinned to {list(stored[model][0])} ({stored[model][1] or 'reported'})")
    with closing(sqlite3.connect(engine.journal.path)) as db, db:
        db.executemany("INSERT OR IGNORE INTO model_pins VALUES (?, ?, ?)",
                       [(model, json.dumps(list(ids)), source) for model, (ids, source) in observed.items()])
    return observed


def cli(args):
    teams = [m.strip() for m in args.teams.split(",")] if args.teams else []
    if args.backend != "mock":
        raise ValueError("Pick v9 models with --teams; --backend is for legacy games")
    if args.resume:
        if args.out or args.set or args.ticks is not None or args.seed or teams or args.swap_sides or args.effort:
            raise ValueError("Use the pinned run settings with --v9 --resume")
        path = Path(args.resume) / "run.sqlite"
        try:
            config = Journal.read_config(path)
        except sqlite3.Error as exc:
            raise ValueError(f"No readable v9 journal at {path}") from exc
    else:
        from .. import Config

        settings = {"seed": args.seed}
        if args.ticks is not None:
            settings["n_days"] = args.ticks
        if teams:
            if args.effort:                    # the effort is part of the pinned model, so a resume keeps it
                teams = [m if "@" in m else f"{m}@{args.effort}" for m in teams]
            settings["models"] = tuple(reversed(teams)) if args.swap_sides else tuple(teams)
        elif args.swap_sides:
            raise ValueError("--swap-sides needs --teams")
        for field in args.set:
            key, value = field.split("=", 1)
            if key == "models":
                raise ValueError("Pick v9 models with --teams, not --set")
            try:
                settings[key] = ast.literal_eval(value)
            except (ValueError, SyntaxError):
                settings[key] = value
        config = Config.v9(**settings)
        label = "-vs-".join(config.models) if config.models else "mock"
        out = Path(args.out or f"runs/{time.strftime('%Y%m%d-%H%M%S')}-v9-{label}")
        if out.exists() and (not out.is_dir() or any(out.iterdir())):
            raise ValueError(f"output path is not an empty directory: {out}")
        out.mkdir(parents=True, exist_ok=True)
        path = out / "run.sqlite"
    if type(args.per_provider) is not int or args.per_provider < 1:
        raise ValueError("workers and the per-provider limit must be positive integers")
    if not config.models:
        run(Engine(config, path), _mock)
        return
    engine = Engine(config, path)
    with _lease(engine):                      # no probe or preflight call while another runner holds the journal
        backends = real_backends(config)
        preflight_all(backends)
        pin_models(engine, backends)
        _run(engine, backends, workers=len(backends), per_provider=args.per_provider, interviews=True,
             max_seat_failures=3)
