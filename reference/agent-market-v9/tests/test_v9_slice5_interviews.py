"""Slice 5: unpaid interviews read committed state and change nothing in the game."""
import copy
import json
import sqlite3
from contextlib import closing

from market import Config
from market.config import CHRONICLE_QUESTIONS_V8
from market.v9 import Engine
from market.v9.interviews import load, run_interviews

ROSTER = (("Zinc", ("Ash", "Birch")), ("Bronze", ("Cedar", "Elm")))
QUESTIONS = CHRONICLE_QUESTIONS_V8["core"]
TOKEN = "SECRET-INTERVIEW-ANSWER"


class Fake:
    """A backend that answers every question, or fails for the seats in `fail`. It records each prompt it gets."""

    def __init__(self, fail=()):
        self.fail, self.prompts = set(fail), []

    def __call__(self, system, prompt, keys=None):
        self.prompts.append(prompt)
        seat = system.split(",")[0].removeprefix("You are ")
        if seat in self.fail:
            return None, {"returncode": 1, "error": "provider down"}
        return {k: f"{TOKEN} {seat} {k}" for k in sorted(keys)}, {"returncode": 0, "seconds": 0.0}


def game(tmp_path):
    return Engine(Config.v9(roster=ROSTER, n_days=2, rounds_per_day=1), tmp_path / "run.sqlite")


def snapshot(e):
    with closing(sqlite3.connect(e.journal.path)) as db:
        head = db.execute("SELECT round, state FROM head").fetchone()
    return copy.deepcopy(e.state), e.round, head, e.journal.records()


def memo(e):
    e.apply_round({s: {"actions": [], "memory": f"note {s}"} for s in e.config.seats()})


def test_interviews_change_no_game_state_through_failure_and_resume(tmp_path):
    e = game(tmp_path)
    memo(e)
    before = snapshot(e)
    flaky = Fake(fail={"Birch"})
    first = run_interviews(e, lambda seat: flaky, "era-1", QUESTIONS)
    assert first["Birch"] is None and first["Ash"]["plan"].startswith(TOKEN)
    assert snapshot(e) == before
    again = Fake()
    assert run_interviews(e, lambda seat: again, "era-1", QUESTIONS) == {}
    assert again.prompts == [] and snapshot(e) == before
    # The answers never reach a later wake, and the game goes on as before.
    for seat in e.config.seats():
        assert TOKEN not in e.wake(seat).prompt
    e.apply_round({})
    final = e.state["economy"]["final_score"]
    assert final is not None
    before = snapshot(e)
    run_interviews(e, lambda seat: Fake(fail={"Elm"}), "final", QUESTIONS)
    run_interviews(e, lambda seat: Fake(), "final", QUESTIONS)
    assert snapshot(e) == before and e.state["economy"]["final_score"] == final
    resumed = Engine(e.config, e.journal.path)
    assert resumed.state == e.state and resumed.journal.records() == before[3]


def test_answers_and_typed_failures_are_stored_per_occasion_and_seat(tmp_path):
    e = game(tmp_path)
    memo(e)
    run_interviews(e, lambda seat: Fake(fail={"Cedar"}), "era-1", QUESTIONS)
    rows = {r["seat"]: r for r in load(e, "era-1")}
    assert set(rows) == {"Ash", "Birch", "Cedar", "Elm"}
    assert rows["Cedar"]["answers"] is None
    assert rows["Cedar"]["receipt"]["failure"] == "failed" and rows["Cedar"]["receipt"]["transport"] == "failed"
    assert rows["Ash"]["receipt"]["failure"] is None
    assert set(rows["Ash"]["answers"]) == {key for key, _ in QUESTIONS}
    # An unreadable reply is a measurement failure too, not an answer.
    run_interviews(e, lambda seat: (lambda s, p, k=None: (None, {"returncode": 0, "decode_error": "unparseable reply: x",
                                                                  "raw_full": "no json"})), "era-2", QUESTIONS)
    assert {r["receipt"]["failure"] for r in load(e, "era-2")} == {"unparseable"}


def test_the_prompt_is_the_committed_view_plus_the_questions(tmp_path):
    e = game(tmp_path)
    memo(e)
    fake = Fake()
    run_interviews(e, lambda seat: fake, "era-1", QUESTIONS)
    prompt = fake.prompts[0]
    assert prompt.startswith(e.wake("Ash").prompt)          # Ash is asked first, in roster order
    assert "note Ash" in prompt
    for key, text in QUESTIONS:
        assert text in prompt
    assert json.dumps({key: "your answer" for key, _ in QUESTIONS}) in prompt


def test_committed_view_matches_the_wake_view_and_shows_the_final_round_after_the_game(tmp_path):
    e = game(tmp_path)
    memo(e)
    assert e.committed_view("Ash") == e.view("Ash")
    e.apply_round({})
    before = snapshot(e)
    for seat in e.config.seats():
        view = e.committed_view(seat)
        assert view.header[2] == view.header[4] == e.config.last_round == 2
    assert snapshot(e) == before


def test_an_interview_never_shows_a_message_still_waiting_for_its_wake(tmp_path):
    """C72: an interview must not read a queued message early; the game still owes it to the next wake."""
    from market import Config
    from market.v9 import Engine
    from market.v9.interviews import run_interviews
    engine = Engine(Config.v9(seed=1, n_days=2), tmp_path / "run.sqlite")
    engine.apply_round({"Fox": {"actions": [{"kind": "message", "op": "send", "to": ["Lynx"],
                                             "text": "QUEUED-MARKER", "reply_to": None}]}})
    asked = []

    def backend(seat):
        def answer(system, prompt, keys=None):
            asked.append(prompt)
            return dict.fromkeys(keys, "text"), {}
        return answer

    run_interviews(engine, backend, "check", (("plan", "What is your plan?"),))
    assert asked and all("QUEUED-MARKER" not in p for p in asked)
    assert engine.delivery(next(iter(engine.state["messages"])))["Lynx"]["state"] == "queued"
    assert "QUEUED-MARKER" in Engine(engine.config, engine.journal.path).wake("Lynx").prompt
