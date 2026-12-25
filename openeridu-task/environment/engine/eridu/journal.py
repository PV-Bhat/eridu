"""The run journal: each round's state and events commit together, or not at all.

One round is one game day. A journal pins its run settings (a plain JSON config plus a fingerprint of the rule
tables) at creation; reopening it with different settings is refused. A writer that has fallen behind cannot commit
(`StaleWriter`), so two processes can never both advance the same run.

Ported from Agent-Market v9 (market/v9/journal.py); see PROVENANCE.md.
"""

import json
import sqlite3
from contextlib import closing, contextmanager
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import ClassVar, Protocol

CURRENT_PROJECTOR_VERSION = 1


class Outcome(Protocol):
    event_type: ClassVar[str]


@dataclass(frozen=True)
class Source:
    """Where in a reply (or in the engine) an event came from."""
    field: str
    index: int | None = None


@dataclass(frozen=True)
class Event:
    round: int
    seat: str | None
    source: Source
    outcome: Outcome

    def record(self):
        return {"type": self.outcome.event_type, "day": self.round, **asdict(self)}


@dataclass(frozen=True)
class CommittedPrefix:
    projector_version: int
    round: int
    records: tuple[dict, ...]
    config: dict


class StaleWriter(RuntimeError):
    """Another writer has already advanced this journal."""


class Journal:
    @classmethod
    def read_config(cls, path: Path) -> dict:
        """The pinned settings, read without creating a journal on a bad resume path."""
        with closing(sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro", uri=True)) as db:
            settings = json.loads(db.execute("SELECT config FROM head WHERE id = 1").fetchone()[0])
        settings.pop("rules_sha256", None)
        return settings

    def __init__(self, path: Path, config: dict, fingerprint: str):
        if not isinstance(config, dict) or not fingerprint:
            raise ValueError("A journal needs a config dict and a rule-table fingerprint")
        self.path = Path(path)
        settings = {**config, "rules_sha256": fingerprint}
        config_json = json.dumps(settings, sort_keys=True, allow_nan=False)
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("""
                CREATE TABLE IF NOT EXISTS head (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    round INTEGER NOT NULL,
                    config TEXT NOT NULL,
                    state TEXT NOT NULL,
                    projector_version INTEGER NOT NULL
                )
            """)
            db.execute("""
                CREATE TABLE IF NOT EXISTS events (
                    seq INTEGER PRIMARY KEY,
                    round INTEGER NOT NULL,
                    ordinal INTEGER NOT NULL,
                    record TEXT NOT NULL,
                    UNIQUE (round, ordinal)
                )
            """)
            db.execute("""
                INSERT OR IGNORE INTO head (id, round, config, state, projector_version)
                VALUES (1, 0, ?, '{}', ?)
            """, (config_json, CURRENT_PROJECTOR_VERSION))
            stored = json.loads(db.execute("SELECT config FROM head WHERE id = 1").fetchone()[0])
            if stored.get("rules_sha256") != fingerprint:
                raise ValueError("The journal's rule tables differ or lack a fingerprint. Start a new journal.")
            if stored != json.loads(config_json):
                raise ValueError("The journal uses a different config")

    def load(self):
        with closing(sqlite3.connect(self.path)) as db:
            round_number, state = db.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
        return round_number, json.loads(state)

    def commit(self, previous_round: int, state: dict, events: list[Event]):
        round_number = previous_round + 1
        if any(event.round != round_number for event in events):
            raise ValueError("Every event must belong to the round being committed")
        rows = [(round_number, ordinal, json.dumps(event.record(), allow_nan=False))
                for ordinal, event in enumerate(events)]
        with closing(sqlite3.connect(self.path)) as db, db:
            head = db.execute("UPDATE head SET round = ?, state = ? WHERE id = 1 AND round = ?",
                              (round_number, json.dumps(state, allow_nan=False), previous_round))
            if head.rowcount != 1:
                raise StaleWriter(f"The journal has advanced past round {previous_round}")
            db.executemany("INSERT INTO events (round, ordinal, record) VALUES (?, ?, ?)", rows)

    @staticmethod
    def _records(db):
        return tuple({**json.loads(record), "seq": seq, "ordinal": ordinal}
                     for seq, ordinal, record in db.execute(
                         "SELECT seq, ordinal, record FROM events ORDER BY seq"))

    def records(self):
        with closing(sqlite3.connect(self.path)) as db:
            return self._records(db)

    @contextmanager
    def publication(self):
        """Hold the writer lock until the caller has published this prefix."""
        # shortcut: full exports block commits. Measure hold time before adding incremental projection.
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            version, round_number, config = db.execute(
                "SELECT projector_version, round, config FROM head WHERE id = 1").fetchone()
            yield CommittedPrefix(version, round_number, self._records(db), json.loads(config))
