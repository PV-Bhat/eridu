"""Exercise the v9 entry point with the board's transport receipt contract."""

import builtins
import hashlib
import io
import json
import runpy
import sqlite3
import sys
from dataclasses import dataclass
from pathlib import Path
from types import ModuleType
from uuid import uuid4

import pytest

from market import Config
from market.v9 import Engine
from market.v9 import runner
from market.v9.journal import Journal

ENTRY = Path(__file__).resolve().parents[1] / "run_llm.py"
ROSTER = (("A", ("Fox", "Lynx")), ("B", ("Panda",)))
BODY = "Proof across UTF-8: café 🛠"
POISON = "OBSERVER-ONLY-MARKER"
OBSERVERS = ("stream.jsonl", "live.json", "summary.json")


@dataclass(frozen=True)
class Receipt:
    dispatch_ref: str
    seat: str
    round: int
    backend: str
    model_requested: str
    model_ids: tuple[str, ...]
    system_sha256: str
    wake_sha256: str
    sent_sha256: str
    wake_offset: int | None
    wake_intact: bool
    transport: str
    returncode: int | None
    seconds: float
    error: str


def _sha(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def _fake(monkeypatch, *, retry=("failed", True), terminal=False):
    calls = []
    transport_module = ModuleType("market.v9.transport")

    def send(backend, system, wake):
        assert callable(backend)
        calls.append(wake)
        reply, _ = backend(system, wake.prompt, None)
        transport, intact, raw = "ok", True, json.dumps(reply)
        if wake.round == 1 and wake.seat == "Fox":
            raw = json.dumps({"actions": [{"kind": "message", "op": "send", "to": ["Lynx"],
                                          "text": BODY, "reply_to": None}]})
        if wake.round >= 2 and wake.seat == "Lynx":
            if terminal or wake.round == 2:
                transport, intact = retry
                raw = '{"actions":[],"memory":"UNPROVED REPLY"}'
            elif wake.round == 3:
                raw = "invalid JSON after delivery"
        lead = "Mock instructions 🛠\n"
        sent = lead + wake.prompt + "\nmock suffix" if intact else "wrong wake"
        return Receipt(uuid4().hex, wake.seat, wake.round, "mock", "mock", ("mock",),
                       _sha(system), _sha(wake.prompt), _sha(sent), len(lead.encode("utf-8")) if intact else None,
                       intact, transport,
                       0 if transport == "ok" else 1, 0.0, ""), raw

    transport_module.send = send
    monkeypatch.setitem(sys.modules, transport_module.__name__, transport_module)
    return calls


def _entry(monkeypatch, path, *, resume=False):
    args = ["--v9", "--backend", "mock"]
    if resume:
        args += ["--resume", str(path)]
    else:
        args += ["--out", str(path), "--ticks", "2", "--seed", "31",
                 "--set", "rounds_per_day=2", f"roster={ROSTER!r}"]
    monkeypatch.setattr(sys, "argv", [str(ENTRY), *args])
    runpy.run_path(str(ENTRY), run_name="__main__")


def _engine(path):
    journal = path / "run.sqlite"
    return Engine(Journal.read_config(journal), journal)


def _records(path, kind):
    return [row for row in _engine(path).journal.records() if row["type"] == kind]


def test_cli_mock_dispatches_and_applies_every_reply_with_real_transport(tmp_path, monkeypatch):
    _entry(monkeypatch, tmp_path)
    dispatches = _records(tmp_path, "wake_dispatched")
    replies = _records(tmp_path, "summary_noted")
    expected = {(rnd, seat) for rnd in range(1, 5) for seat in ("Fox", "Lynx", "Panda")}
    assert len(dispatches) == len(replies) == len(expected)
    assert {(r["round"], r["seat"]) for r in dispatches} == expected
    assert all(r["outcome"]["receipt"]["transport"] == "ok" for r in dispatches)
    assert {(r["round"], r["seat"]) for r in replies} == expected
    assert all(r["outcome"]["text"] == "Mock wake. No actions." for r in replies)


def test_decode_scrubs_literal_surrogates_and_leaves_escaped_text_for_validation(tmp_path):
    raw = '{"actions":[],"memory":"literal\ud800","action_summary":"escaped\\ud800"}'
    e = Engine(Config.v9(roster=ROSTER), tmp_path / "run.sqlite")
    accepted, refused = e.apply_round({"Fox": runner._decode(raw)})
    assert accepted.outcome.text == "literal\ufffd"
    assert refused.outcome.code == "invalid_action_summary"
    assert "literal\ufffd" in e.wake("Fox").prompt


@pytest.mark.parametrize("retry", [("failed", True), ("ok", False)])
def test_entry_point_retries_and_marks_delivery_even_when_reply_decode_fails(tmp_path, monkeypatch, retry):
    calls = _fake(monkeypatch, retry=retry)
    original_wake = Engine.wake

    def wake(engine, seat):
        assert all(w.round <= engine.round for w in calls)
        return original_wake(engine, seat)

    monkeypatch.setattr(Engine, "wake", wake)
    _entry(monkeypatch, tmp_path)
    assert [(w.round, w.seat) for w in calls if BODY in w.prompt] == [(2, "Lynx"), (3, "Lynx")]
    attempts = _records(tmp_path, "wake_dispatched")
    assert len(attempts) == len(calls) == 12
    attempt = next(row["outcome"] for row in attempts if row["round"] == 3 and row["seat"] == "Lynx")
    assert attempt["receipt"]["sent_sha256"] != attempt["receipt"]["wake_sha256"]
    assert attempt["receipt"]["wake_offset"] == len("Mock instructions 🛠\n".encode("utf-8"))
    shown, = _records(tmp_path, "message_shown")
    assert (shown["round"], shown["seat"], shown["outcome"]["dispatch_ref"]) == (
        3, "Lynx", attempt["receipt"]["dispatch_ref"])
    assert [(row["round"], row["seat"], row["outcome"]["code"])
            for row in _records(tmp_path, "action_rejected")] == [(3, "Lynx", "invalid_reply")]
    assert _engine(tmp_path).delivery(1) == {"Lynx": {"state": "shown", "round": 3}}
    assert "Lynx" not in _engine(tmp_path).state["memory"]
    for name in OBSERVERS:
        data = (tmp_path / name).read_text(encoding="utf-8")
        for private in ("dispatch_ref", "wake_sha256", "sent_sha256", "system_sha256", "wake_offset", '"spans"'):
            assert private not in data


def test_resume_audits_before_sending_and_wakes_never_read_observer_files(tmp_path, monkeypatch):
    calls = _fake(monkeypatch)
    control, resumed = tmp_path / "control", tmp_path / "resumed"
    _entry(monkeypatch, control)
    audits = []
    verify = runner.audit_delivery
    publish = runner.publish

    def audit(engine):
        audits.append((engine.round, len(calls)))
        verify(engine)

    def fail_after_commit(journal):
        if journal.load()[0] == 2:
            raise RuntimeError("mock export interruption")
        publish(journal)

    monkeypatch.setattr(runner, "audit_delivery", audit)
    monkeypatch.setattr(runner, "publish", fail_after_commit)
    calls.clear()
    with pytest.raises(RuntimeError, match="mock export interruption"):
        _entry(monkeypatch, resumed)
    assert audits == [(2, 6)]
    paths = {resumed / name for name in OBSERVERS}
    for path in paths:
        path.write_text(POISON, encoding="utf-8")

    reads = []

    def guard(original):
        def checked(file, mode="r", *args, **kwargs):
            if not isinstance(file, int) and Path(file).resolve() in paths and ("r" in mode or "+" in mode):
                reads.append(file)
                raise AssertionError(f"read observer data from {file}")
            return original(file, mode, *args, **kwargs)
        return checked

    before = len(calls)
    with monkeypatch.context() as no_reads:
        no_reads.setattr(builtins, "open", guard(builtins.open))
        no_reads.setattr(io, "open", guard(io.open))
        no_reads.setattr(runner, "publish", publish)
        _entry(monkeypatch, resumed, resume=True)
        _entry(monkeypatch, resumed, resume=True)
    assert not reads
    assert all(POISON not in w.prompt for w in calls)
    assert [(w.round, w.seat) for w in calls[before:]] == [(rnd, seat) for rnd in (3, 4)
                                                        for seat in ("Fox", "Lynx", "Panda")]
    assert audits == [(2, 6), (2, 6), (4, 12), (4, 12)]
    assert len(_records(resumed, "message_queued")) == len(_records(resumed, "message_shown")) == 1
    for name in OBSERVERS:
        assert (resumed / name).read_bytes() == (control / name).read_bytes()


@pytest.mark.parametrize("kind, rnd, seat, edit, reason", [
    ("wake_dispatched", 1, "Panda", None, "missing or unexpected dispatch"),
    ("message_queued", 1, "Fox", None, "missing or unexpected message span"),
    ("message_shown", 3, "Lynx", None, "missing or contradictory shown record"),
    ("message_shown", 3, "Lynx", {"dispatch_ref": "other"}, "missing or contradictory shown record"),
    ("message_undelivered", 4, "Lynx", None, "missing or contradictory undelivered record"),
    ("wake_dispatched", 3, "Lynx", {"receipt": {"wake_offset": None}}, "receipt does not match the wake"),
    ("wake_dispatched", 2, "Lynx", {"spans": {"1": [0, 4]}}, "wrong span"),
    ("wake_dispatched", 3, "Lynx", {"spans": {}}, "missing or unexpected message span"),
    ("wake_dispatched", 3, "Panda", {"spans": {"1": [0, 4]}}, "missing or unexpected message span"),
])
def test_resume_stops_on_missing_or_contradictory_evidence(tmp_path, monkeypatch, kind, rnd, seat, edit, reason):
    calls = _fake(monkeypatch, terminal=kind == "message_undelivered")
    _entry(monkeypatch, tmp_path)
    row, = [r for r in _records(tmp_path, kind) if r["round"] == rnd and r["seat"] == seat]
    raw = {key: val for key, val in row.items() if key not in ("seq", "ordinal")}
    with sqlite3.connect(tmp_path / "run.sqlite") as db:
        if edit is None:
            db.execute("DELETE FROM events WHERE seq = ?", (row["seq"],))
        else:
            if "receipt" in edit:
                raw["outcome"]["receipt"].update(edit["receipt"])
            else:
                raw["outcome"].update(edit)
            db.execute("UPDATE events SET record = ? WHERE seq = ?", (json.dumps(raw), row["seq"]))
    with pytest.raises(SystemExit, match=reason):
        _entry(monkeypatch, tmp_path, resume=True)
    assert len(calls) == 12
