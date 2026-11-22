"""The v9 runner for real models: parallel sends, per-provider limits, the stop rules, interviews, pinned models and
the pre-flight. Everything here uses fake backends; no model is called."""
import functools
import json
import re
import threading
import time

import pytest

from market import Config
from market.v9 import Engine, runner
from market.v9.bots import BotBackend
from market.v9.interviews import load
from market.v9.runner import RunStopped, interview_occasions, run

ROSTER = (("Team A", ("Fox", "Lynx", "Otter")), ("Team B", ("Koala", "Panda", "Seal")))


def _engine(tmp_path, name="run.sqlite", **settings):
    config = Config.v9(roster=ROSTER, **settings)
    return Engine(config, tmp_path / name)


def _game_record(engine):
    """Everything a game decides, without the per-send references and timings."""
    rows = []
    for row in engine.journal.records():
        if row["type"] == "wake_dispatched":
            receipt = row["outcome"]["receipt"]
            rows.append((row["round"], row["seat"], "dispatch", receipt["transport"], row["outcome"]["prompt"]))
        elif row["type"] == "message_shown":
            rows.append((row["round"], row["seat"], "shown", row["outcome"]["msg_id"]))
        else:
            rows.append((row["round"], row["seat"], row["type"], json.dumps(row["outcome"], sort_keys=True)))
    return rows, engine.state


def test_parallel_sends_decide_exactly_what_serial_sends_decide(tmp_path):
    policies = {s: "fuzz" if s in ("Fox", "Koala") else "matched-generalist" for _, m in ROSTER for s in m}
    outcomes = []
    for workers, sub in ((1, "serial"), (6, "parallel")):
        (tmp_path / sub).mkdir()
        engine = _engine(tmp_path / sub, seed=4, n_days=4)
        run(engine, BotBackend(engine, policies), workers=workers)
        outcomes.append(_game_record(engine))
    assert outcomes[0] == outcomes[1]
    assert any(r[2] == "message_queued" for r in outcomes[0][0])       # fuzz exercised the delivery path


class Slow:
    """A fake provider that records how many of its calls overlap."""
    def __init__(self, shared):
        self.shared = shared

    def __call__(self, system, prompt, keys=None):
        with self.shared["lock"]:
            self.shared["now"] += 1
            self.shared["peak"] = max(self.shared["peak"], self.shared["now"])
        time.sleep(0.05)
        with self.shared["lock"]:
            self.shared["now"] -= 1
        return {"actions": []}, {}


@pytest.mark.parametrize("per_provider, low, high", [(2, 2, 2), (6, 3, 6)])
def test_sends_run_in_parallel_up_to_the_per_provider_limit(tmp_path, per_provider, low, high):
    shared = {"lock": threading.Lock(), "now": 0, "peak": 0}
    engine = _engine(tmp_path, seed=1, n_days=1)
    backend = Slow(shared)
    run(engine, {seat: backend for seat in engine.config.seats()}, workers=6, per_provider=per_provider)
    assert low <= shared["peak"] <= high


class Flaky:
    """Fails the seats in `down` for the rounds in `rounds`; otherwise replies with no actions."""
    def __init__(self, down, rounds):
        self.down, self.rounds = set(down), set(rounds)

    def __call__(self, system, prompt, keys=None):
        seat = system.split("\n", 1)[0].removeprefix("You are ").rsplit(" on ", 1)[0]
        rnd = int(re.search(r"\(round (\d+) of \d+\)", prompt).group(1))
        if seat in self.down and (not self.rounds or rnd in self.rounds):
            return None, {"error": "simulated outage", "returncode": 1}
        return {"actions": []}, {"returncode": 0}


def test_a_team_outage_stops_before_the_round_commits_and_resume_repeats_it(tmp_path):
    engine = _engine(tmp_path, seed=2, n_days=2)
    with pytest.raises(RunStopped, match="round 2 not committed: most of Team B's sends failed"):
        run(engine, Flaky({"Koala", "Panda"}, {2}))
    resumed = Engine(engine.config, engine.journal.path)
    assert resumed.round == 1                                  # no free round for Team A
    run(resumed, Flaky(set(), set()))
    assert resumed.round == resumed.config.last_round
    rounds = [row["round"] for row in resumed.journal.records() if row["type"] == "wake_dispatched"]
    assert rounds.count(2) == len(resumed.config.seats())      # the repeated round committed once


def test_a_minority_of_failures_commits_the_round(tmp_path):
    engine = _engine(tmp_path, seed=2, n_days=1)
    run(engine, Flaky({"Koala"}, set()))
    failed = [row["seat"] for row in engine.journal.records()
              if row["type"] == "wake_dispatched" and row["outcome"]["receipt"]["transport"] != "ok"]
    assert engine.round == engine.config.last_round and set(failed) == {"Koala"}


def test_a_seat_that_keeps_failing_stops_the_run_and_the_streak_survives_resume(tmp_path):
    engine = _engine(tmp_path, seed=2, n_days=3)
    flaky = Flaky({"Koala"}, set())

    def dies_in_round_3(system, prompt, keys=None):
        if "(round 3 of" in prompt:
            raise KeyboardInterrupt                            # the process dies after two committed failures
        return flaky(system, prompt, keys)

    with pytest.raises(KeyboardInterrupt):
        run(engine, dies_in_round_3, max_seat_failures=3)
    assert engine.round == 2
    # The resumed run counts the two committed failures and stops on the third, which it never commits.
    resumed = Engine(engine.config, engine.journal.path)
    with pytest.raises(RunStopped, match="round 3 not committed: Koala failed 3 rounds in a row"):
        run(resumed, flaky, max_seat_failures=3)
    assert Engine(engine.config, engine.journal.path).round == 2


class Interviewee:
    def __init__(self):
        self.asked = []

    def __call__(self, system, prompt, keys=None):
        if "Interview questions" in prompt:
            self.asked.append(prompt)
            return {key: f"answer to {key}" for key in keys}, {}
        return {"actions": []}, {}


def test_interviews_run_after_each_era_and_the_game_and_resume_finishes_them(tmp_path, monkeypatch):
    engine = _engine(tmp_path, seed=3, n_days=6)
    assert interview_occasions(engine.config) == {15: "day 5", 18: "final"}
    backend = Interviewee()
    calls = {"n": 0}
    real = runner._interviews

    def crash_once(engine, backend_for):
        if engine.round == 15 and not calls["n"]:
            calls["n"] = 1
            raise KeyboardInterrupt                            # the process dies after the commit, before interviews
        real(engine, backend_for)

    monkeypatch.setattr(runner, "_interviews", crash_once)
    with pytest.raises(KeyboardInterrupt):
        run(engine, backend, interviews=True)
    assert engine.round == 15 and not load(engine)
    resumed = Engine(engine.config, engine.journal.path)
    run(resumed, backend, interviews=True)
    recorded = load(resumed)
    assert {(r["occasion"], r["seat"]) for r in recorded} == {
        (o, s) for o in ("day 5", "final") for s in engine.config.seats()}
    assert all(r["answers"] == {k: f"answer to {k}" for k, *_ in runner.INTERVIEW_QUESTIONS} for r in recorded)
    assert len(backend.asked) == 2 * len(engine.config.seats())   # no occasion asked twice
    # Each interview sees the committed state of its own occasion, not a later round.
    seats = len(engine.config.seats())
    assert all("(round 16 of 18)" in prompt for prompt in backend.asked[:seats])
    assert all("(round 18 of 18)" in prompt for prompt in backend.asked[seats:])
    # Mid-game interviews say the game goes on; the final one says it is over and asks in the past tense.
    assert all(p.startswith("This interview comes after day 5 of 6. The game continues") and "rest of the game" in p
               for p in backend.asked[:seats])
    assert all(p.startswith("The game is over.") and "What was your plan over the game" in p
               and "rest of the game" not in p for p in backend.asked[seats:])
    assert {k for k, *_ in runner.FINAL_QUESTIONS} == {k for k, *_ in runner.INTERVIEW_QUESTIONS}


def test_the_cli_pins_team_models_and_refuses_new_ones_on_resume(tmp_path, monkeypatch):
    import argparse
    sent = []
    monkeypatch.setattr(runner, "pin_models", functools.partial(runner.pin_models, check=lambda b: (("x",), "")))
    monkeypatch.setattr(runner, "real_backends", lambda config: {
        s: (lambda system, prompt, keys=None, s=s: (sent.append((s, config.model_of(s))) or ({"actions": []}, {"model_ids": ["x"]})))
        for s in config.seats()})
    monkeypatch.setattr(runner, "preflight_all", lambda backends: None)

    def args(**kw):
        base = dict(backend="mock", teams=None, swap_sides=False, resume=None, out=None, set=[], ticks=1, seed=5,
                    effort=None, per_provider=6)
        return argparse.Namespace(**{**base, **kw})

    out = tmp_path / "run"
    runner.cli(args(teams="gpt-6.1-terra,claude-x", swap_sides=True, out=str(out),
                    set=[f"roster={ROSTER!r}"]))
    config = Engine(Config.v9(roster=ROSTER, seed=5, n_days=1, models=("claude-x", "gpt-6.1-terra")),
                    out / "run.sqlite").config
    assert config.models == ("claude-x", "gpt-6.1-terra")
    assert {m for s, m in sent if s == "Fox"} == {"claude-x"} and {m for s, m in sent if s == "Koala"} == {"gpt-6.1-terra"}
    with pytest.raises(ValueError, match="pinned run settings"):
        runner.cli(args(resume=str(out), teams="other,other", ticks=None, seed=0))
    with pytest.raises(ValueError, match="--swap-sides needs --teams"):
        runner.cli(args(swap_sides=True, out=str(tmp_path / "x")))


def test_a_failed_preflight_sends_nothing_and_commits_nothing(tmp_path, monkeypatch):
    import argparse
    from market.v9 import transport
    sends = []
    monkeypatch.setattr(transport, "preflight", lambda backend: "isolation check failed")
    monkeypatch.setattr(transport, "send", lambda *a, **k: sends.append(a))
    out = tmp_path / "run"
    with pytest.raises(ValueError, match="pre-flight failed: isolation check failed"):
        runner.cli(argparse.Namespace(backend="mock", teams="gpt-6.1-terra,gpt-6.1-terra", swap_sides=False,
                                      resume=None, out=str(out), set=[], ticks=1, seed=1, effort=None, per_provider=6))
    assert not sends
    assert not (out / "run.sqlite").exists() or Engine(
        Config.v9(seed=1, n_days=1, models=("gpt-6.1-terra", "gpt-6.1-terra")), out / "run.sqlite").round == 0


def test_real_backends_keep_the_full_reply_and_pick_the_provider_by_model():
    from market.llm import ClaudeCLI, CodexCLI
    config = Config.v9(roster=ROSTER, models=("gpt-6.1-terra@low", "claude-opus-5-5"))
    backends = runner.real_backends(config)
    assert isinstance(backends["Fox"], CodexCLI) and backends["Fox"].effort == "low"
    assert isinstance(backends["Koala"], ClaudeCLI)
    assert all(b.keep_raw for b in backends.values())
    assert len({id(b) for b in backends.values()}) == len(backends)


def test_the_journal_keeps_each_proved_reply_and_observers_never_see_it(tmp_path):
    """A refused action can be audited from the reply the model actually sent. The reply stays journal-only."""
    engine = _engine(tmp_path, seed=6, n_days=1)
    marker = "REPLY-TEXT-MARKER"

    def backend(system, prompt, keys=None):
        return {"actions": [{"kind": "message", "op": "send", "to": "Nobody", "text": marker, "reply_to": None}]}, {}

    run(engine, backend)
    replies = [row["outcome"]["reply"] for row in engine.journal.records() if row["type"] == "wake_dispatched"]
    assert replies and all(marker in reply and json.loads(reply)["actions"][0]["to"] == "Nobody" for reply in replies)
    assert any(row["type"] == "action_rejected" for row in engine.journal.records())
    for name in ("stream.jsonl", "live.json", "summary.json"):
        assert marker not in (tmp_path / name).read_text(encoding="utf-8")


@pytest.mark.parametrize("answer, failure", [
    ({"plan": 9}, "incomplete"),                                           # C48: one numeric answer
    ({"plan": "a", "team": "b", "information": "c", "opponents": "  "}, "incomplete"),
    ({"plan": "a", "team": "b", "information": "c", "opponents": "d"}, None),
])
def test_an_interview_counts_only_when_every_question_has_a_text_answer(tmp_path, answer, failure):
    engine = _engine(tmp_path, seed=3, n_days=1)

    def backend(system, prompt, keys=None):
        return (answer if "Interview questions" in prompt else {"actions": []}), {}

    run(engine, backend, interviews=True)
    assert {r["receipt"]["failure"] for r in load(engine)} == {failure}


def test_an_occasion_the_head_has_passed_is_recorded_missed_not_asked_late(tmp_path):
    """C47: a run that played past day 5 without interviews must not ask the day-5 questions at a later state."""
    engine = _engine(tmp_path, seed=3, n_days=6)
    stop = {"at": 16}

    def until_16(system, prompt, keys=None):
        if f"(round {stop['at'] + 1} of" in prompt:
            raise KeyboardInterrupt
        return {"actions": []}, {}

    with pytest.raises(KeyboardInterrupt):
        run(engine, until_16)
    assert engine.round == 16
    backend = Interviewee()
    run(Engine(engine.config, engine.journal.path), backend, interviews=True)
    recorded = {(r["occasion"], r["seat"]): r["receipt"]["failure"] for r in load(engine)}
    assert {f for (o, _), f in recorded.items() if o == "day 5"} == {"missed"}
    assert {f for (o, _), f in recorded.items() if o == "final"} == {None}
    assert all("(round 18 of 18)" in p for p in backend.asked)          # only the final occasion was asked


@pytest.mark.parametrize("workers, per_provider", [(2, 0), (2, -1), (0, 6)])
def test_nonpositive_limits_are_refused_before_any_send(tmp_path, workers, per_provider):
    engine = _engine(tmp_path, seed=1, n_days=1)
    sent, raised = [], []

    def attempt():                     # in a thread: a zero limit used to deadlock every sender (C46)
        try:
            run(engine, lambda *a, **k: sent.append(a) or ({"actions": []}, {}), workers=workers,
                per_provider=per_provider)
        except ValueError as exc:
            raised.append(str(exc))

    worker = threading.Thread(target=attempt, daemon=True)
    worker.start()
    worker.join(10)
    assert not worker.is_alive(), "the run hung instead of refusing the limit"
    assert raised and "positive integers" in raised[0]
    assert not sent and engine.round == 0


def test_models_cannot_be_chosen_through_set(tmp_path, monkeypatch):
    """C51: only --teams picks real models; a --set override must never reach the backend factory."""
    import argparse
    called = []
    monkeypatch.setattr(runner, "real_backends", lambda *a, **k: called.append(a))
    args = argparse.Namespace(backend="mock", teams=None, swap_sides=False, resume=None, out=str(tmp_path / "r"),
                              set=["models=('gpt-6.1-terra', 'gpt-6.1-terra')"], ticks=1, seed=1, effort=None,
                              per_provider=6)
    with pytest.raises(ValueError, match="--teams, not --set"):
        runner.cli(args)
    assert not called


def test_a_second_runner_on_the_same_journal_stops_before_any_send(tmp_path):
    """C44: two resumes of one journal must not both call the models."""
    from market.v9.runner import JournalBusy
    first = _engine(tmp_path, seed=1, n_days=1)
    second = Engine(first.config, first.journal.path)
    started, go, sent = threading.Event(), threading.Event(), []

    def slow(system, prompt, keys=None):
        started.set()
        go.wait(5)
        return {"actions": []}, {}

    worker = threading.Thread(target=run, args=(first, slow))
    worker.start()
    assert started.wait(5)
    with pytest.raises(JournalBusy, match="another runner holds"):
        run(second, lambda *a, **k: sent.append(a) or ({"actions": []}, {}))
    go.set()
    worker.join(10)
    assert not sent and first.round == first.config.last_round


def test_an_engine_opened_before_another_commit_is_refused(tmp_path):
    from market.v9.runner import JournalBusy
    stale = _engine(tmp_path, seed=1, n_days=2)
    fresh = Engine(stale.config, stale.journal.path)

    def one_round(system, prompt, keys=None):
        if "(round 2 of" in prompt:
            raise KeyboardInterrupt
        return {"actions": []}, {}

    with pytest.raises(KeyboardInterrupt):
        run(fresh, one_round)
    with pytest.raises(JournalBusy, match="at round 1, but this engine opened it at round 0"):
        run(stale, lambda *a, **k: ({"actions": []}, {}))


def test_a_stopped_round_keeps_its_send_evidence_outside_the_game(tmp_path):
    """C45: the sends of a round that was never committed stay countable, and nothing of them reaches the game."""
    import sqlite3
    engine = _engine(tmp_path, seed=2, n_days=1)
    with pytest.raises(RunStopped):
        run(engine, Flaky({"Koala", "Panda"}, {1}))
    with sqlite3.connect(engine.journal.path) as db:
        rows = db.execute("SELECT round, seat, receipt, reason FROM stopped_sends").fetchall()
    assert {(r, s) for r, s, _, _ in rows} == {(1, s) for s in engine.config.seats()}
    assert {json.loads(rec)["transport"] for _, s, rec, _ in rows if s in ("Koala", "Panda")} == {"failed"}
    assert all("most of Team B's sends failed" in reason for *_, reason in rows)
    assert Engine(engine.config, engine.journal.path).round == 0 and not engine.journal.records()


def test_model_ids_are_pinned_by_a_probe_and_a_resume_that_resolves_differently_is_refused(tmp_path):
    """C43 and C49: the probe pins what each team model resolves to; a different resolution stops a resume."""
    engine = _engine(tmp_path, seed=1, n_days=1, models=("terra@low", "terra@low"))
    backends = {seat: object() for seat in engine.config.seats()}
    calls = []

    def snapshot(ids):
        return lambda backend: calls.append(backend) or ids

    assert runner.pin_models(engine, backends, check=snapshot(("terra-snap-1",))) == {"terra@low": (("terra-snap-1",), "")}
    assert len(calls) == 1                                            # one probe per distinct model
    runner.pin_models(engine, backends, check=snapshot(("terra-snap-1",)))   # an unchanged resume passes
    with pytest.raises(ValueError, match=r"now resolves to \['terra-snap-2'\]"):
        runner.pin_models(engine, backends, check=snapshot(("terra-snap-2",)))
    with pytest.raises(ValueError, match="reported no model ID"):
        runner.pin_models(_engine(tmp_path, "other.sqlite", seed=1, n_days=1, models=("x", "x")), backends,
                          check=snapshot(()))


def test_a_send_that_resolves_to_another_model_stops_the_round(tmp_path):
    engine = _engine(tmp_path, seed=1, n_days=2, models=("terra", "terra"))
    runner.pin_models(engine, {s: None for s in engine.config.seats()}, check=lambda b: ("snap-1",))

    def drifting(system, prompt, keys=None):
        ids = ["snap-2"] if "(round 2 of" in prompt and "You are Koala" in system else ["snap-1"]
        return {"actions": []}, {"model_ids": ids}

    with pytest.raises(RunStopped, match="round 2 not committed: Koala answered as"):
        run(engine, drifting)
    assert Engine(engine.config, engine.journal.path).round == 1


def test_effort_is_part_of_the_pinned_model_and_cannot_change_on_resume(tmp_path, monkeypatch):
    import argparse
    monkeypatch.setattr(runner, "preflight_all", lambda backends: None)
    monkeypatch.setattr(runner, "pin_models", functools.partial(runner.pin_models, check=lambda b: (("x",), "")))
    seen = []
    monkeypatch.setattr(runner, "real_backends", lambda config: seen.append(config.models) or {
        s: (lambda system, prompt, keys=None: ({"actions": []}, {"model_ids": ["x"]})) for s in config.seats()})

    def args(**kw):
        base = dict(backend="mock", teams=None, swap_sides=False, resume=None, out=None, set=[], ticks=1, seed=5,
                    effort=None, per_provider=6)
        return argparse.Namespace(**{**base, **kw})

    out = tmp_path / "run"
    runner.cli(args(teams="terra,terra@high", effort="low", out=str(out)))
    assert seen == [("terra@low", "terra@high")]                      # a seat's own effort wins
    with pytest.raises(ValueError, match="pinned run settings"):
        runner.cli(args(resume=str(out), effort="high", ticks=None, seed=0))
