"""Commit each v9 round and its checkpoint together."""

import json
import sqlite3
from contextlib import closing, contextmanager
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import ClassVar, Protocol

from . import economy
from .actions import Source, V9Config

CURRENT_PROJECTOR_VERSION = 3
DAY_PARTS = ("morning", "afternoon", "evening")


class Outcome(Protocol):
    event_type: ClassVar[str]


@dataclass(frozen=True)
class Event:
    round: int
    seat: str | None
    source: Source
    outcome: Outcome

    def record(self, rounds_per_day: int):
        day, position = divmod(self.round - 1, rounds_per_day)
        part = DAY_PARTS[position] if rounds_per_day == len(DAY_PARTS) else f"round {position + 1}"
        return {"type": self.outcome.event_type, "day": day + 1, "part": part, **asdict(self)}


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
    def read_config(cls, path: Path) -> V9Config:
        """Read the pinned settings without creating a journal on a bad resume path."""
        with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
            settings = json.loads(db.execute("SELECT config FROM head WHERE id = 1").fetchone()[0])
        settings.pop("economy_tables_sha256", None)
        return V9Config(**settings)

    def __init__(self, path: Path, config: V9Config):
        self.path = Path(path)
        settings = asdict(config)
        settings["economy_tables_sha256"] = economy.table_fingerprint()
        self._rounds_per_day = config.rounds_per_day
        if type(self._rounds_per_day) is not int or self._rounds_per_day < 1:
            raise ValueError("rounds_per_day must be a positive integer")
        config_json = json.dumps(settings, sort_keys=True)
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
            if "projector_version" not in {column[1] for column in db.execute("PRAGMA table_info(head)")}:
                raise ValueError("The v9 journal predates projector pinning. Start a new journal.")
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
            if "seed" not in stored:
                raise ValueError("The v9 journal predates the economy. Start a new journal.")
            if stored.get("economy_tables_sha256") != settings["economy_tables_sha256"]:
                raise ValueError("The v9 journal's economy tables differ or lack a fingerprint. Start a new journal.")
            if stored != json.loads(config_json):
                raise ValueError("The v9 journal uses a different config")

    def load(self):
        with closing(sqlite3.connect(self.path)) as db:
            round_number, state = db.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
        return round_number, json.loads(state)

    def commit(self, previous_round: int, state: dict, events: list[Event]):
        round_number = previous_round + 1
        if any(event.round != round_number for event in events):
            raise ValueError("Every event must belong to the round being committed")
        rows = [(round_number, ordinal, json.dumps(event.record(self._rounds_per_day), allow_nan=False))
                for ordinal, event in enumerate(events)]
        with closing(sqlite3.connect(self.path)) as db, db:
            head = db.execute("UPDATE head SET round = ?, state = ? WHERE id = 1 AND round = ?",
                              (round_number, json.dumps(state, allow_nan=False), previous_round))
            if head.rowcount != 1:
                raise StaleWriter(f"The v9 journal has advanced past round {previous_round}")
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
