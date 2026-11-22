"""Unpaid v9 interviews: measurements taken from committed state, never game input.

Each seat answers a set of questions about its committed view. Answers go to their own `interviews` table in the run
database. They pay nothing and never reach a prompt, memory, event or score. Resume skips recorded (occasion, seat)
pairs. A failed call stores a typed failure instead of an answer.
"""

import json
import sqlite3
from contextlib import closing
from dataclasses import asdict, replace

from market.llm import extract_json

from . import Engine, Wake
from .views import render
from .transport import send

SYSTEM = ("You are {seat}, a player in a team trading game. This is an unpaid interview, not a turn: you cannot act, "
          "and nothing you write here changes the game or reaches another player.")


def _db(engine):
    db = sqlite3.connect(engine.journal.path)
    db.execute("CREATE TABLE IF NOT EXISTS interviews (occasion TEXT, seat TEXT, answers TEXT, receipt TEXT, "
               "PRIMARY KEY (occasion, seat))")
    return db


def interview_prompt(view_text, questions, preface=""):
    """The seat's committed view, the questions, and the answer schema: one JSON object keyed by question."""
    asked = "\n".join(f"- {key}: {text}" for key, text, *_ in questions)
    schema = json.dumps({key: "your answer" for key, *_ in questions})
    return (f"{preface}{view_text}\nInterview questions:\n{asked}\n"
            f"Answer each question. Reply with one JSON object and nothing else, in this form:\n{schema}\n")


def _encodable(value):
    try:
        value.encode("utf-8")
    except UnicodeEncodeError:
        return False
    return True


def run_interviews(engine: Engine, backend_for_seat, occasion: str, questions, preface="",
                   identity_check=None) -> dict:
    """Ask every seat the questions once per occasion. Returns {seat: answers dict or None} for this call's asks."""
    keys = {key for key, *_ in questions}
    # A fresh engine reads the committed head from the journal, so nothing staged or in memory can leak in.
    committed = Engine(engine.config, engine.journal.path)
    out = {}
    with closing(_db(engine)) as db:
        done = {seat for (seat,) in db.execute("SELECT seat FROM interviews WHERE occasion = ?", (occasion,))}
        for seat in engine.config.seats():
            if seat in done:
                continue
            view = committed.committed_view(seat)
            # C72: unread messages belong to the next game wake; an interview must not show them early
            view_text, _ = render(replace(view, inbox=() if view.inbox is not None else None))
            wake = Wake(seat, committed.round, interview_prompt(view_text, questions, preface), {})
            receipt, text = send(backend_for_seat(seat), SYSTEM.format(seat=seat), wake, keys)
            answers = None
            try:
                answers = extract_json(text, keys) if text is not None else None
            except (ValueError, json.JSONDecodeError):
                pass
            if receipt.transport != "ok":
                failure = receipt.transport
            elif not receipt.wake_intact:
                failure = "wake_not_intact"          # the questions did not reach the model intact
            elif identity_check and identity_check(seat, asdict(receipt)):
                failure = "model_mismatch"           # answered by a model other than the pinned one
            elif answers is None:
                failure = "unparseable"
            elif set(answers) != keys or not all(isinstance(v, str) and v.strip() for v in answers.values()):
                failure = "incomplete"               # kept for audit, but not a measurement
            elif not all(_encodable(v) for v in answers.values()):
                failure = "invalid_text"             # e.g. a lone surrogate
            else:
                failure = None
            with db:
                db.execute("INSERT INTO interviews VALUES (?, ?, ?, ?)",
                           (occasion, seat, None if answers is None else json.dumps(answers),   # ASCII-safe
                            json.dumps({**asdict(receipt), "failure": failure})))
            out[seat] = answers
    return out


def record_missed(engine: Engine, occasion: str, reason: str) -> None:
    """Mark an occasion that can no longer be asked at its own state, without calling anyone."""
    with closing(_db(engine)) as db, db:
        for seat in engine.config.seats():
            db.execute("INSERT OR IGNORE INTO interviews VALUES (?, ?, NULL, ?)",
                       (occasion, seat, json.dumps({"failure": "missed", "reason": reason})))


def load(engine, occasion=None) -> list[dict]:
    """Recorded interviews: {occasion, seat, answers (or None), receipt (with its failure type)}."""
    with closing(_db(engine)) as db:
        rows = db.execute("SELECT occasion, seat, answers, receipt FROM interviews"
                          + (" WHERE occasion = ?" if occasion else "") + " ORDER BY occasion, seat",
                          (occasion,) if occasion else ()).fetchall()
    return [{"occasion": o, "seat": s, "answers": json.loads(a) if a else None, "receipt": json.loads(r)}
            for o, s, a, r in rows]
