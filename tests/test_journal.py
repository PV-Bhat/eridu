"""The journal: atomic round commits, pinned settings, and refusal of a stale writer."""
import sqlite3
from dataclasses import dataclass
from typing import ClassVar

import pytest

from eridu.journal import Event, Journal, Source, StaleWriter


@dataclass(frozen=True)
class Noted:
    note: str
    event_type: ClassVar[str] = "noted"


def _event(rnd, note="x"):
    return Event(rnd, "Fox", Source("actions", 0), Noted(note))


CONFIG = {"seed": 1, "agents": 3}


def test_a_round_commits_its_state_and_events_together(tmp_path):
    journal = Journal(tmp_path / "run.sqlite", CONFIG, "tables-v1")
    assert journal.load() == (0, {})
    journal.commit(0, {"gems": 5}, [_event(1, "a"), _event(1, "b")])
    assert journal.load() == (1, {"gems": 5})
    rows = journal.records()
    assert [(r["day"], r["outcome"]["note"], r["ordinal"]) for r in rows] == [(1, "a", 0), (1, "b", 1)]
    assert rows[0]["type"] == "noted" and rows[0]["source"] == {"field": "actions", "index": 0}


def test_a_stale_writer_cannot_commit_and_changes_nothing(tmp_path):
    first = Journal(tmp_path / "run.sqlite", CONFIG, "tables-v1")
    second = Journal(tmp_path / "run.sqlite", CONFIG, "tables-v1")
    first.commit(0, {"by": "first"}, [_event(1)])
    with pytest.raises(StaleWriter, match="advanced past round 0"):
        second.commit(0, {"by": "second"}, [_event(1, "late")])
    assert first.load() == (1, {"by": "first"}) and len(first.records()) == 1


def test_a_failed_commit_rolls_back_the_head_and_the_events(tmp_path):
    journal = Journal(tmp_path / "run.sqlite", CONFIG, "tables-v1")
    with pytest.raises(ValueError):                              # NaN is refused while serializing the state
        journal.commit(0, {"bad": float("nan")}, [_event(1)])
    with sqlite3.connect(journal.path) as db:                    # an event insert that fails after the head update
        db.execute("CREATE TRIGGER fail BEFORE INSERT ON events WHEN NEW.ordinal = 1 BEGIN "
                   "SELECT RAISE(ABORT, 'injected'); END")
    with pytest.raises(sqlite3.IntegrityError, match="injected"):
        journal.commit(0, {"partial": True}, [_event(1, "a"), _event(1, "b")])
    assert journal.load() == (0, {}) and journal.records() == ()


def test_events_must_belong_to_the_round_being_committed(tmp_path):
    journal = Journal(tmp_path / "run.sqlite", CONFIG, "tables-v1")
    with pytest.raises(ValueError, match="belong to the round"):
        journal.commit(0, {}, [_event(2)])
    assert journal.load() == (0, {})


@pytest.mark.parametrize("config, fingerprint, message", [
    ({"seed": 2, "agents": 3}, "tables-v1", "different config"),
    (CONFIG, "tables-v2", "rule tables differ"),
])
def test_reopening_with_other_settings_is_refused(tmp_path, config, fingerprint, message):
    Journal(tmp_path / "run.sqlite", CONFIG, "tables-v1")
    with pytest.raises(ValueError, match=message):
        Journal(tmp_path / "run.sqlite", config, fingerprint)


def test_settings_are_pinned_and_readable_without_creating_a_journal(tmp_path):
    Journal(tmp_path / "run.sqlite", CONFIG, "tables-v1")
    assert Journal.read_config(tmp_path / "run.sqlite") == CONFIG
    with pytest.raises(sqlite3.OperationalError):
        Journal.read_config(tmp_path / "missing.sqlite")
    assert not (tmp_path / "missing.sqlite").exists()


def test_a_journal_needs_a_config_and_a_fingerprint(tmp_path):
    with pytest.raises(ValueError):
        Journal(tmp_path / "run.sqlite", CONFIG, "")
    with pytest.raises(ValueError):
        Journal(tmp_path / "run.sqlite", ["not", "a", "dict"], "tables-v1")


def test_a_publication_sees_one_committed_prefix_and_blocks_commits_while_held(tmp_path):
    journal = Journal(tmp_path / "run.sqlite", CONFIG, "tables-v1")
    journal.commit(0, {"day": 1}, [_event(1)])
    writer = Journal(tmp_path / "run.sqlite", CONFIG, "tables-v1")
    with journal.publication() as prefix:
        assert prefix.round == 1 and len(prefix.records) == 1 and prefix.config["seed"] == 1
        with pytest.raises(sqlite3.OperationalError, match="locked"):
            with sqlite3.connect(writer.path, timeout=0.2) as db:      # the writer lock is held
                db.execute("UPDATE head SET round = round WHERE id = 1")
    writer.commit(1, {"day": 2}, [_event(2)])                        # released afterwards
    assert writer.load()[0] == 2
