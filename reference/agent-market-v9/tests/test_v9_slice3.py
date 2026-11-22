import json
import sqlite3
import subprocess
import sys
from contextlib import closing
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import ClassVar

import pytest

from market import Config
from market.v9 import Engine, V9Config
from market.v9 import journal, projectors
from market.v9.actions import Source
from market.v9.journal import Event, Journal
from market.v9.projectors import publish

FILES = ("stream.jsonl", "live.json", "summary.json")
FIRST = {"actions": [{"kind": "status", "op": "set", "scope": "team", "text": "First"}]}
SECOND = {"actions": [
    {"kind": "status", "op": "set", "scope": "team", "text": "Second"},
    {"kind": "status", "op": "set", "scope": "global", "text": "Ready"},
]}


def artifact_bytes(directory):
    return {name: (directory / name).read_bytes() for name in FILES}


def stream_rows(directory):
    return [json.loads(line) for line in (directory / "stream.jsonl").read_bytes().splitlines()]


@dataclass(frozen=True)
class ObserverOutcome:
    event_type: ClassVar[str]
    detail: str


@dataclass(frozen=True)
class BoardPosted(ObserverOutcome):
    event_type: ClassVar[str] = "board_posted"
    post_id: int


@dataclass(frozen=True)
class BoardDeleted:
    event_type: ClassVar[str] = "board_deleted"
    post_id: int


@dataclass(frozen=True)
class WakeDispatched(ObserverOutcome):
    event_type: ClassVar[str] = "wake_dispatched"


@dataclass(frozen=True)
class NewEvent(ObserverOutcome):
    event_type: ClassVar[str] = "future_event"


@dataclass(frozen=True)
class TwoRoundConfig(V9Config):
    rounds_per_day: int = 2


def test_observer_files_keep_game_events_and_hide_private_wake_payloads(tmp_path):
    log = Journal(tmp_path / "run.sqlite", Config.v9())
    log.commit(0, {}, [
        Event(1, "Fox", Source("actions", 0), BoardPosted("Plan \u2605", 7)),
        Event(1, "Lynx", Source("actions", 0), WakeDispatched("RAW-PROMPT-MARKER")),
        Event(1, "Fox", Source("actions", 1), NewEvent("New observer record")),
    ])
    publish(log)
    rows = stream_rows(tmp_path)
    assert [(row["seq"], row["type"]) for row in rows] == [
        (1, "board_posted"), (2, "wake_dispatched"), (3, "future_event"),
    ]
    assert rows[0]["outcome"] == {"detail": "Plan \u2605", "post_id": 7}
    assert "outcome" not in rows[1]
    assert log.records()[1]["outcome"]["detail"] == "RAW-PROMPT-MARKER"
    assert rows[2]["outcome"]["detail"] == "New observer record"
    assert all(b"RAW-PROMPT-MARKER" not in data for data in artifact_bytes(tmp_path).values())
    summary = json.loads((tmp_path / "summary.json").read_bytes())
    assert summary["events"] == {row["type"]: [row] for row in rows}
    live = json.loads((tmp_path / "live.json").read_bytes())
    assert live["stream_seq"] == summary["stream_seq"] == 3
    assert live["board"] == [rows[0]]
    assert live["events"] == summary["events"]
    assert {row["projector_version"] for row in rows} == {3}

    log.commit(1, {}, [Event(2, "Fox", Source("actions", 0), BoardDeleted(7))])
    publish(log)
    assert json.loads((tmp_path / "live.json").read_bytes())["board"] == []
    assert stream_rows(tmp_path)[-1]["type"] == "board_deleted"


@pytest.mark.parametrize(("config", "expected"), [
    (Config.v9(), [(1, "morning"), (1, "afternoon"), (1, "evening"), (2, "morning")]),
    (TwoRoundConfig(), [(1, "round 1"), (1, "round 2"), (2, "round 1"), (2, "round 2")]),
])
def test_event_clock_survives_rerender_and_resume(tmp_path, config, expected):
    path = tmp_path / "run.sqlite"
    for turn in range(len(expected)):
        engine = Engine(config, path)
        assert engine.round == turn
        engine.apply_round({"Fox": FIRST})
    publish(engine.journal)
    assert [(row["day"], row["part"]) for row in stream_rows(tmp_path) if row["type"] == "status_set"] == expected
    assert [(row["day"], row["part"]) for row in engine.journal.records() if row["type"] == "status_set"] == expected


def test_publish_replaces_stream_before_snapshot_and_keeps_byte_prefix(tmp_path, monkeypatch):
    engine = Engine(Config.v9(), tmp_path / "run.sqlite")
    publish(engine.journal)
    assert (tmp_path / "stream.jsonl").read_bytes() == b""
    assert json.loads((tmp_path / "live.json").read_bytes())["stream_seq"] == 0
    engine.apply_round({"Fox": FIRST})
    publish(engine.journal)
    previous = artifact_bytes(tmp_path)
    atomic_replace = projectors.os.replace
    names = []

    def observe_replace(source, target):
        names.append(target.name)
        assert source.parent == target.parent
        if target.name == "live.json":
            assert target.read_bytes() == previous["live.json"]
            assert stream_rows(tmp_path)[-1]["seq"] == 6
        return atomic_replace(source, target)

    monkeypatch.setattr(projectors.os, "replace", observe_replace)
    engine.apply_round({"Fox": SECOND})
    publish(engine.journal)
    current = artifact_bytes(tmp_path)
    assert names == list(FILES)
    assert current["stream.jsonl"].startswith(previous["stream.jsonl"])
    live = json.loads(current["live.json"])
    assert (live["projector_version"], live["round"], live["stream_seq"]) == (3, 2, 6)
    assert live["statuses"] == {"Fox": {"team": "Second", "global": "Ready"}}
    assert live["board"] == []


def test_pin_projector_version_from_the_head(tmp_path, monkeypatch):
    config = Config.v9()
    existing_path = tmp_path / "run.sqlite"
    monkeypatch.setattr(journal, "CURRENT_PROJECTOR_VERSION", 3)
    first = Engine(config, existing_path)
    first.apply_round({"Fox": FIRST})
    publish(first.journal)
    expected = artifact_bytes(tmp_path)

    monkeypatch.setattr(journal, "CURRENT_PROJECTOR_VERSION", 99)
    publish(Engine(config, existing_path).journal)
    assert artifact_bytes(tmp_path) == expected
    future = Journal(tmp_path / "new.sqlite", config)
    with pytest.raises(ValueError, match="Unsupported projector version 99"):
        publish(future)
    assert artifact_bytes(tmp_path) == expected


def test_slice1_database_is_refused_without_updating_its_schema(tmp_path):
    path = tmp_path / "run.sqlite"
    config = Config.v9()
    settings = asdict(config)
    settings.pop("rounds_per_day", None)
    historical = {
        "type": "status_set", "day": 1, "part": "morning", "round": 1, "seat": "Fox",
        "source": {"field": "actions", "index": 0},
        "outcome": {"scope": "team", "text": "First", "audience": list(config.roster[0][1])},
    }
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("""
            CREATE TABLE head (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                round INTEGER NOT NULL, config TEXT NOT NULL, state TEXT NOT NULL
            )
        """)
        db.execute("""
            CREATE TABLE events (
                seq INTEGER PRIMARY KEY, round INTEGER NOT NULL, ordinal INTEGER NOT NULL,
                record TEXT NOT NULL, UNIQUE (round, ordinal)
            )
        """)
        db.execute("INSERT INTO head VALUES (1, 1, ?, ?)",
                   (json.dumps(settings), json.dumps({"Fox": {"team": "First"}})))
        db.execute("INSERT INTO events VALUES (1, 1, 0, ?)", (json.dumps(historical),))

    with pytest.raises(ValueError, match="predates projector pinning"):   # C31: no slice 1 journal ran a game
        Engine(config, path)
    with closing(sqlite3.connect(path)) as db:
        assert [r[1] for r in db.execute("PRAGMA table_info(head)")] == ["id", "round", "config", "state"]


CRASH = """
import json
import os
import sqlite3
import sys
from pathlib import Path

from market import Config
from market.v9 import Engine, projectors

path, point, reply = sys.argv[1:]
if point == "before_commit":
    class CrashConnection(sqlite3.Connection):
        def executemany(self, sql, parameters):
            super().executemany(sql, parameters)
            os._exit(73)

    connect = sqlite3.connect
    sqlite3.connect = lambda path: connect(path, factory=CrashConnection)
else:
    replace = os.replace

    def crash_replace(source, target):
        if target.name == "live.json" and point == "before_replace":
            os._exit(73)
        replace(source, target)
        if target.name == "live.json" and point == "after_replace":
            os._exit(73)

    projectors.os.replace = crash_replace

engine = Engine(Config.v9(), Path(path))
engine.apply_round({"Fox": json.loads(reply)})
if point == "after_commit":
    os._exit(73)
projectors.publish(engine.journal)
"""


@pytest.mark.parametrize("point", ["before_commit", "after_commit", "before_replace", "after_replace"])
def test_restart_rebuilds_identical_semantic_events_and_files(tmp_path, point):
    paths = [tmp_path / name / "run.sqlite" for name in ("control", "interrupted")]
    config = Config.v9()
    for path in paths:
        path.parent.mkdir()
        engine = Engine(config, path)
        engine.apply_round({"Fox": FIRST})
        publish(engine.journal)
    control = Engine(config, paths[0])
    control.apply_round({"Fox": SECOND})
    publish(control.journal)

    busted = paths[1]
    before = artifact_bytes(busted.parent)
    proc = subprocess.run([sys.executable, "-B", "-c", CRASH, str(busted), point, json.dumps(SECOND)],
                          cwd=Path(__file__).resolve().parents[1], capture_output=True, timeout=30)
    assert proc.returncode == 73, proc.stderr.decode(errors="replace")
    middle = artifact_bytes(busted.parent)
    if point in ("before_commit", "after_commit"):
        assert middle == before
    else:
        assert middle["stream.jsonl"] == artifact_bytes(control.journal.path.parent)["stream.jsonl"]
        assert middle["summary.json"] == before["summary.json"]
        if point == "before_replace":
            assert middle["live.json"] == before["live.json"]

    resumed = Engine(config, busted)
    if point == "before_commit":
        assert resumed.round == 1
        assert len(resumed.journal.records()) == 3
        assert resumed.status("Fox", "team") == "First"
        resumed.apply_round({"Fox": SECOND})
    else:
        assert resumed.round == 2
        assert resumed.status("Fox", "team") == "Second"
    assert resumed.journal.records() == control.journal.records()
    publish(resumed.journal)
    publish(resumed.journal)
    rows = stream_rows(busted.parent)
    assert [(row["round"], row["ordinal"]) for row in rows] == [(rnd, i) for rnd in (1, 2) for i in range(3)]
    assert artifact_bytes(busted.parent) == artifact_bytes(control.journal.path.parent)
    assert not list(busted.parent.glob(".*.tmp"))
