"""Sidecar SQLite ledger (`runs/<id>/live.sqlite`) and resumable SSE EventBus.

Keeps `run.sqlite` schema 100% untouched while recording study condition, scrubbed decrees,
sealed prompt blocks, auto-idles, and the monotonic SSE event feed.
Raw unscrubbed decree text is NEVER written to disk.
"""

from __future__ import annotations

from contextlib import closing
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sqlite3
import threading
from typing import Any, Callable

VALID_CONDITIONS = ("blind_standard", "custom_directive", "human_guided", "agent_arena", "human_sandbox")
VALID_CLOCKS = ("autonomous", "brisk", "council", "vigil", "manual")
CLOCK_SECONDS: dict[str, float | None] = {
    "autonomous": 0.0,
    "brisk": 15.0,
    "council": 60.0,
    "vigil": 600.0,
    "manual": None,
}
DECREES_PER_DAY = 3
DECREE_MAX_BYTES = 400
DECREE_EXPIRE_DAYS = 3
VALID_AUTHOR_KINDS = ("human_ui", "agent_relay")
VALID_INTERVENTION_SCOPES = ("seat", "city")
VALID_MUTATION_KINDS = ("resource_delta", "switch_override", "spawn_trader")
INT_BOUND = 1_000_000
SWITCH_OVERRIDE_BOUNDS: dict[str, tuple[int, int]] = {
    "bank_bonus": (0, 5000),
    "compute_price": (0, 5000),
    "shared_actions": (1, 20),
    "policy_actions": (0, 20),
}


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def classify_condition(*, arena: bool = False, guided: bool = False, directive: str | None = None) -> str:
    """Spec Section 4.1 precedence: arena > guided > directive > blind."""
    if arena:
        return "agent_arena"
    if guided:
        return "human_guided"
    if directive and directive.strip():
        return "custom_directive"
    return "blind_standard"


def format_sealed_block(
    day: int,
    seat: str,
    *,
    directive: str | None = None,
    city_directives: list[dict] | tuple[dict, ...] | None = None,
    decree: dict | None = None,
) -> str:
    """Format the exact text appended AFTER the frozen wake prompt (Spec Section 2.5)."""
    parts: list[str] = []
    if directive and directive.strip():
        parts.append(
            "\n\n## DIRECTIVE\n"
            "Fixed before Day 1. It changes no rules or holdings.\n"
            f"{directive.strip()}"
        )
    for cd in (city_directives or ()):
        parts.append(
            "\n\n## CITY DIRECTIVE\n"
            f"From the human player to ALL governors, sealed before Day {day}. It changes no rules or holdings.\n"
            "You may follow, adapt or ignore it.\n"
            f"[{cd['id']}] {cd['text']}"
        )
    if decree is not None:
        parts.append(
            "\n\n## HUMAN DECREE\n"
            f"From the human player to {seat}, sealed before Day {day}. It changes no rules or holdings.\n"
            "You may follow, adapt or ignore it.\n"
            f"[{decree['id']}] {decree['text']}"
        )
    return "".join(parts)


class LiveLedger:
    """Thread-safe wrapper around `runs/<id>/live.sqlite`."""

    def __init__(self, path: str | Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.path, timeout=30)
        db.row_factory = sqlite3.Row
        return db

    def _init_schema(self) -> None:
        with self._lock, closing(self._connect()) as db, db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute(
                """
                CREATE TABLE IF NOT EXISTS study (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    condition TEXT NOT NULL,
                    world_class TEXT NOT NULL,
                    directive TEXT,
                    directive_sha256 TEXT,
                    clock TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    act2_engine_id TEXT
                )
                """
            )
            study_cols = {r["name"] for r in db.execute("PRAGMA table_info(study)").fetchall()}
            if "act2_engine_id" not in study_cols:
                db.execute("ALTER TABLE study ADD COLUMN act2_engine_id TEXT")
            db.execute(
                """
                CREATE TABLE IF NOT EXISTS interventions (
                    id TEXT PRIMARY KEY,
                    seat TEXT NOT NULL,
                    scope TEXT NOT NULL DEFAULT 'seat',
                    written_after_day INTEGER NOT NULL,
                    text TEXT NOT NULL,
                    text_sha256 TEXT NOT NULL,
                    author_kind TEXT NOT NULL,
                    status TEXT NOT NULL,
                    delivered_day INTEGER,
                    compose_seconds REAL,
                    redactions TEXT NOT NULL
                )
                """
            )
            cols = {r["name"] for r in db.execute("PRAGMA table_info(interventions)").fetchall()}
            if "scope" not in cols:
                db.execute("ALTER TABLE interventions ADD COLUMN scope TEXT NOT NULL DEFAULT 'seat'")
            db.execute(
                """
                CREATE TABLE IF NOT EXISTS econ_mutations (
                    id TEXT PRIMARY KEY,
                    applied_after_day INTEGER NOT NULL,
                    kind TEXT NOT NULL,
                    target TEXT NOT NULL,
                    field TEXT NOT NULL,
                    old_value TEXT NOT NULL,
                    new_value TEXT NOT NULL,
                    note TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
            db.execute(
                """
                CREATE TABLE IF NOT EXISTS sealed_blocks (
                    day INTEGER,
                    seat TEXT,
                    block TEXT NOT NULL,
                    sha256 TEXT NOT NULL,
                    PRIMARY KEY (day, seat)
                )
                """
            )
            db.execute(
                """
                CREATE TABLE IF NOT EXISTS auto_idles (
                    day INTEGER,
                    seat TEXT,
                    reason TEXT,
                    PRIMARY KEY (day, seat)
                )
                """
            )
            db.execute(
                """
                CREATE TABLE IF NOT EXISTS feed (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT,
                    type TEXT NOT NULL,
                    data TEXT NOT NULL
                )
                """
            )

    def init_study(
        self,
        *,
        condition: str,
        world_class: str = "canonical",
        directive: str | None = None,
        clock: str = "brisk",
    ) -> dict:
        if condition not in VALID_CONDITIONS:
            raise ValueError(f"invalid study condition {condition!r}")
        if clock not in VALID_CLOCKS:
            raise ValueError(f"invalid clock {clock!r}")
        dir_text = directive.strip() if isinstance(directive, str) and directive.strip() else None
        dir_sha = sha256_text(dir_text) if dir_text else None
        with self._lock, closing(self._connect()) as db, db:
            row = db.execute("SELECT * FROM study WHERE id = 1").fetchone()
            if row is not None:
                return dict(row)
            db.execute(
                "INSERT INTO study (id, condition, world_class, directive, directive_sha256, clock, created_at) "
                "VALUES (1, ?, ?, ?, ?, ?, ?)",
                (condition, world_class, dir_text, dir_sha, clock, utc_now_iso()),
            )
            return dict(db.execute("SELECT * FROM study WHERE id = 1").fetchone())

    def get_study(self) -> dict | None:
        with self._lock, closing(self._connect()) as db:
            row = db.execute("SELECT * FROM study WHERE id = 1").fetchone()
            return dict(row) if row is not None else None

    def set_clock(self, clock: str) -> None:
        if clock not in VALID_CLOCKS:
            raise ValueError(f"invalid clock {clock!r}")
        with self._lock, closing(self._connect()) as db, db:
            db.execute("UPDATE study SET clock = ? WHERE id = 1", (clock,))

    def set_act2_engine_id(self, engine_id: str | None) -> None:
        with self._lock, closing(self._connect()) as db, db:
            db.execute("UPDATE study SET act2_engine_id = ? WHERE id = 1", (engine_id,))

    def update_study(self, *, condition: str | None = None, world_class: str | None = None) -> dict:
        if condition is not None and condition not in VALID_CONDITIONS:
            raise ValueError(f"invalid study condition {condition!r}")
        with self._lock, closing(self._connect()) as db, db:
            row = db.execute("SELECT * FROM study WHERE id = 1").fetchone()
            if row is None:
                raise ValueError("study metadata not initialized")
            new_cond = condition if condition is not None else row["condition"]
            new_wc = world_class if world_class is not None else row["world_class"]
            db.execute(
                "UPDATE study SET condition = ?, world_class = ? WHERE id = 1",
                (new_cond, new_wc),
            )
            return dict(db.execute("SELECT * FROM study WHERE id = 1").fetchone())

    # ---------------------------------------------------------------- decrees / interventions

    def queue_decree(
        self,
        *,
        seat: str,
        written_after_day: int,
        cleaned_text: str,
        author_kind: str,
        redactions: list[dict] | tuple[dict, ...] = (),
        compose_seconds: float | None = None,
        valid_seats: Iterable[str] | None = None,
    ) -> dict:
        """Persist an already-scrubbed decree under all Spec 2.2 / 4.1 rules."""
        if author_kind not in VALID_AUTHOR_KINDS:
            raise ValueError(f"invalid author_kind {author_kind!r}")
        if valid_seats is not None and seat not in set(valid_seats):
            raise ValueError(f"unknown seat {seat!r}")
        if not cleaned_text or not cleaned_text.strip():
            raise ValueError("decree text cannot be empty")
        if len(cleaned_text.encode("utf-8")) > DECREE_MAX_BYTES:
            raise ValueError(f"decree exceeds {DECREE_MAX_BYTES} UTF-8 bytes")

        with self._lock, closing(self._connect()) as db, db:
            study = db.execute("SELECT condition FROM study WHERE id = 1").fetchone()
            if study is None:
                raise ValueError("study metadata not initialized")
            if study["condition"] not in ("human_guided", "agent_arena", "human_sandbox"):
                raise PermissionError(f"decrees are disabled in {study['condition']} condition")

            day_count = db.execute(
                "SELECT COUNT(*) FROM interventions WHERE scope = 'seat' AND written_after_day = ? AND status != 'withdrawn'",
                (written_after_day,),
            ).fetchone()[0]
            if day_count >= DECREES_PER_DAY:
                raise ValueError(f"decree budget reached ({DECREES_PER_DAY} per day)")

            seat_same_day = db.execute(
                "SELECT COUNT(*) FROM interventions WHERE scope = 'seat' AND seat = ? AND status IN ('queued', 'sealed')",
                (seat,),
            ).fetchone()[0]
            if seat_same_day >= 1:
                raise ValueError(f"{seat} already has a pending decree queued")

            total = db.execute("SELECT COUNT(*) FROM interventions").fetchone()[0]
            did = f"d{total + 1:04d}"
            text_sha = sha256_text(cleaned_text)
            red_json = json.dumps(list(redactions), sort_keys=True)
            db.execute(
                "INSERT INTO interventions (id, seat, scope, written_after_day, text, text_sha256, author_kind, status, "
                "delivered_day, compose_seconds, redactions) VALUES (?, ?, 'seat', ?, ?, ?, ?, 'queued', NULL, ?, ?)",
                (did, seat, int(written_after_day), cleaned_text, text_sha, author_kind, compose_seconds, red_json),
            )
            row = db.execute("SELECT * FROM interventions WHERE id = ?", (did,)).fetchone()
            return self._row_to_decree(row)

    def queue_prompt_injection(
        self,
        *,
        target: str,
        written_after_day: int,
        cleaned_text: str,
        author_kind: str = "human_ui",
        redactions: list[dict] | tuple[dict, ...] = (),
        compose_seconds: float | None = None,
        valid_seats: Any = None,
    ) -> dict:
        """Persist an already-scrubbed prompt injection targeting 'ALL' (city broadcast) or a single seat."""
        if author_kind not in VALID_AUTHOR_KINDS:
            raise ValueError(f"invalid author_kind {author_kind!r}")
        norm_target = (target or "").strip()
        if not norm_target:
            raise ValueError("target must be 'ALL' or a valid seat name")
        is_city = norm_target.upper() == "ALL"
        seat = "ALL" if is_city else norm_target
        scope = "city" if is_city else "seat"
        if not is_city and valid_seats is not None and seat not in set(valid_seats):
            raise ValueError(f"unknown seat {seat!r}")
        if not cleaned_text or not cleaned_text.strip():
            raise ValueError("prompt injection text cannot be empty")
        if len(cleaned_text.encode("utf-8")) > DECREE_MAX_BYTES:
            raise ValueError(f"prompt injection exceeds {DECREE_MAX_BYTES} UTF-8 bytes")

        with self._lock, closing(self._connect()) as db, db:
            study = db.execute("SELECT condition FROM study WHERE id = 1").fetchone()
            if study is None:
                raise ValueError("study metadata not initialized")
            if study["condition"] == "blind_standard":
                db.execute("UPDATE study SET condition = 'human_guided' WHERE id = 1")

            if is_city:
                city_day_count = db.execute(
                    "SELECT COUNT(*) FROM interventions WHERE scope = 'city' AND written_after_day = ? AND status != 'withdrawn'",
                    (written_after_day,),
                ).fetchone()[0]
                if city_day_count >= DECREES_PER_DAY:
                    raise ValueError(f"city broadcast budget reached ({DECREES_PER_DAY} per day)")
            else:
                day_count = db.execute(
                    "SELECT COUNT(*) FROM interventions WHERE scope = 'seat' AND written_after_day = ? AND status != 'withdrawn'",
                    (written_after_day,),
                ).fetchone()[0]
                if day_count >= DECREES_PER_DAY:
                    raise ValueError(f"decree budget reached ({DECREES_PER_DAY} per day)")
                seat_pending = db.execute(
                    "SELECT COUNT(*) FROM interventions WHERE scope = 'seat' AND seat = ? AND status IN ('queued', 'sealed')",
                    (seat,),
                ).fetchone()[0]
                if seat_pending >= 1:
                    raise ValueError(f"{seat} already has a pending decree queued")

            total = db.execute("SELECT COUNT(*) FROM interventions").fetchone()[0]
            did = f"d{total + 1:04d}"
            text_sha = sha256_text(cleaned_text)
            red_json = json.dumps(list(redactions), sort_keys=True)
            db.execute(
                "INSERT INTO interventions (id, seat, scope, written_after_day, text, text_sha256, author_kind, status, "
                "delivered_day, compose_seconds, redactions) VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', NULL, ?, ?)",
                (did, seat, scope, int(written_after_day), cleaned_text, text_sha, author_kind, compose_seconds, red_json),
            )
            row = db.execute("SELECT * FROM interventions WHERE id = ?", (did,)).fetchone()
            return self._row_to_decree(row)

    def list_broadcast_directives(self) -> list[dict]:
        with self._lock, closing(self._connect()) as db:
            rows = db.execute("SELECT * FROM interventions WHERE scope = 'city' ORDER BY id").fetchall()
            return [self._row_to_decree(r) for r in rows]

    def withdraw_decree(self, did: str) -> dict | None:
        """Withdraw a queued decree before it has been sealed into a day."""
        with self._lock, closing(self._connect()) as db, db:
            row = db.execute("SELECT * FROM interventions WHERE id = ?", (did,)).fetchone()
            if row is None:
                return None
            if row["status"] != "queued":
                raise ValueError(f"decree {did} cannot be withdrawn once status is {row['status']!r}")
            db.execute("UPDATE interventions SET status = 'withdrawn' WHERE id = ?", (did,))
            updated = db.execute("SELECT * FROM interventions WHERE id = ?", (did,)).fetchone()
            return self._row_to_decree(updated)

    def list_decrees(self, *, seat: str | None = None) -> list[dict]:
        with self._lock, closing(self._connect()) as db:
            if seat is not None:
                rows = db.execute("SELECT * FROM interventions WHERE seat = ? ORDER BY id", (seat,)).fetchall()
            else:
                rows = db.execute("SELECT * FROM interventions ORDER BY id").fetchall()
            return [self._row_to_decree(r) for r in rows]

    @staticmethod
    def _row_to_decree(row: sqlite3.Row) -> dict:
        d = dict(row)
        d.setdefault("scope", "city" if d.get("seat") == "ALL" else "seat")
        d["target"] = d["seat"]
        try:
            d["redactions"] = json.loads(d["redactions"])
        except Exception:
            d["redactions"] = []
        return d

    # ---------------------------------------------------------------- sealing & expiration

    def seal_day(self, day: int, awake_seats: list[str]) -> tuple[dict[str, str], list[dict]]:
        """Seal blocks for `awake_seats` before Day `day`'s first call.

        Idempotent: if `(day, seat)` is already sealed (retry or crash recovery), returns the
        exact stored bytes untouched. Also expires decrees undelivered for > DECREE_EXPIRE_DAYS.
        Returns `(sealed_by_seat, newly_expired_decrees)`.
        """
        expired_out: list[dict] = []
        sealed_out: dict[str, str] = {}
        with self._lock, closing(self._connect()) as db, db:
            study = db.execute("SELECT * FROM study WHERE id = 1").fetchone()
            directive = study["directive"] if study is not None else None

            # Expire queued decrees written more than DECREE_EXPIRE_DAYS days ago
            exp_rows = db.execute(
                "SELECT * FROM interventions WHERE status = 'queued' AND (? - written_after_day) > ?",
                (day, DECREE_EXPIRE_DAYS),
            ).fetchall()
            for r in exp_rows:
                db.execute("UPDATE interventions SET status = 'expired' WHERE id = ?", (r["id"],))
                expired_out.append(self._row_to_decree(db.execute("SELECT * FROM interventions WHERE id = ?", (r["id"],)).fetchone()))

            city_rows = (
                db.execute(
                    "SELECT * FROM interventions WHERE scope = 'city' AND ("
                    "(status = 'queued' AND written_after_day < ?) OR (status = 'sealed' AND delivered_day = ?)"
                    ") ORDER BY id",
                    (day, day),
                ).fetchall()
                if awake_seats
                else []
            )
            city_directives = [self._row_to_decree(r) for r in city_rows]
            newly_sealed_any = False

            for seat in awake_seats:
                existing = db.execute(
                    "SELECT block FROM sealed_blocks WHERE day = ? AND seat = ?",
                    (day, seat),
                ).fetchone()
                if existing is not None:
                    sealed_out[seat] = existing["block"]
                    continue

                newly_sealed_any = True
                decree_row = db.execute(
                    "SELECT * FROM interventions WHERE scope = 'seat' AND seat = ? AND status = 'queued' AND written_after_day < ? "
                    "ORDER BY id LIMIT 1",
                    (seat, day),
                ).fetchone()
                decree = self._row_to_decree(decree_row) if decree_row is not None else None
                block = format_sealed_block(
                    day,
                    seat,
                    directive=directive,
                    city_directives=city_directives,
                    decree=decree,
                )
                db.execute(
                    "INSERT INTO sealed_blocks (day, seat, block, sha256) VALUES (?, ?, ?, ?)",
                    (day, seat, block, sha256_text(block)),
                )
                if decree is not None:
                    db.execute(
                        "UPDATE interventions SET status = 'sealed', delivered_day = ? WHERE id = ?",
                        (day, decree["id"]),
                    )
                sealed_out[seat] = block

            if newly_sealed_any and city_directives:
                for cd in city_directives:
                    if cd["status"] == "queued":
                        db.execute(
                            "UPDATE interventions SET status = 'sealed', delivered_day = ? WHERE id = ?",
                            (day, cd["id"]),
                        )
        return sealed_out, expired_out

    def mark_day_delivered(self, day: int) -> list[dict]:
        """Transition sealed decrees for `day` to `delivered` upon day commit."""
        with self._lock, closing(self._connect()) as db, db:
            rows = db.execute(
                "SELECT id FROM interventions WHERE status = 'sealed' AND delivered_day = ? ORDER BY id",
                (day,),
            ).fetchall()
            ids = [r["id"] for r in rows]
            if ids:
                db.executemany("UPDATE interventions SET status = 'delivered' WHERE id = ?", [(i,) for i in ids])
            out = [
                self._row_to_decree(db.execute("SELECT * FROM interventions WHERE id = ?", (i,)).fetchone())
                for i in ids
            ]
        return out

    def sealed_block(self, day: int, seat: str) -> str:
        with self._lock, closing(self._connect()) as db:
            row = db.execute("SELECT block FROM sealed_blocks WHERE day = ? AND seat = ?", (day, seat)).fetchone()
            return row["block"] if row is not None else ""

    def all_sealed_blocks(self) -> list[dict]:
        with self._lock, closing(self._connect()) as db:
            return [dict(r) for r in db.execute("SELECT * FROM sealed_blocks ORDER BY day, seat")]

    # ---------------------------------------------------------------- econ_mutations

    def record_econ_mutation(
        self,
        *,
        applied_after_day: int,
        kind: str,
        target: str,
        field: str,
        old_value: str,
        new_value: str,
        note: str = "",
    ) -> dict:
        """Persist an economic sandbox mutation and quarantine the run to custom / human_sandbox."""
        if kind not in VALID_MUTATION_KINDS:
            raise ValueError(f"invalid mutation kind {kind!r}")
        with self._lock, closing(self._connect()) as db, db:
            study = db.execute("SELECT * FROM study WHERE id = 1").fetchone()
            if study is None:
                raise ValueError("study metadata not initialized")
            total = db.execute("SELECT COUNT(*) FROM econ_mutations").fetchone()[0]
            mid = f"m{total + 1:04d}"
            created = utc_now_iso()
            db.execute(
                "INSERT INTO econ_mutations (id, applied_after_day, kind, target, field, old_value, new_value, note, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (mid, int(applied_after_day), kind, str(target), str(field), str(old_value), str(new_value), str(note), created),
            )
            db.execute(
                "UPDATE study SET world_class = 'custom', condition = 'human_sandbox' WHERE id = 1"
            )
            row = db.execute("SELECT * FROM econ_mutations WHERE id = ?", (mid,)).fetchone()
            return dict(row)

    def list_econ_mutations(self) -> list[dict]:
        with self._lock, closing(self._connect()) as db:
            rows = db.execute("SELECT * FROM econ_mutations ORDER BY id").fetchall()
            return [dict(r) for r in rows]

    # ---------------------------------------------------------------- auto_idles

    def record_auto_idle(self, day: int, seat: str, reason: str) -> None:
        with self._lock, closing(self._connect()) as db, db:
            db.execute(
                "INSERT OR REPLACE INTO auto_idles (day, seat, reason) VALUES (?, ?, ?)",
                (day, seat, reason),
            )

    def auto_idles(self) -> list[dict]:
        with self._lock, closing(self._connect()) as db:
            return [dict(r) for r in db.execute("SELECT * FROM auto_idles ORDER BY day, seat")]

    # ---------------------------------------------------------------- feed

    def append_feed(self, event_type: str, data: dict[str, Any]) -> int:
        payload = json.dumps(data, ensure_ascii=False, sort_keys=True)
        with self._lock, closing(self._connect()) as db, db:
            cur = db.execute("INSERT INTO feed (type, data) VALUES (?, ?)", (event_type, payload))
            return int(cur.lastrowid)

    def feed_since(self, last_seq: int = 0) -> list[dict]:
        with self._lock, closing(self._connect()) as db:
            rows = db.execute(
                "SELECT seq, type, data FROM feed WHERE seq > ? ORDER BY seq",
                (int(last_seq),),
            ).fetchall()
            return [{"seq": int(r["seq"]), "type": r["type"], "data": json.loads(r["data"])} for r in rows]

    # ---------------------------------------------------------------- study summary for manifest

    def study_manifest_block(
        self,
        *,
        act1_engine_id: str = "python-v11.1",
        act2_engine_id: str | None = None,
        verification_tier: str = "self_reported",
    ) -> dict:
        with self._lock, closing(self._connect()) as db:
            study = db.execute("SELECT * FROM study WHERE id = 1").fetchone()
            if study is None:
                return {}
            delivered = db.execute(
                "SELECT id, seat, scope, delivered_day, text_sha256, author_kind, compose_seconds "
                "FROM interventions WHERE status = 'delivered' ORDER BY id"
            ).fetchall()
            auto_idle_count = db.execute("SELECT COUNT(*) FROM auto_idles").fetchone()[0]
            mut_rows = db.execute("SELECT * FROM econ_mutations ORDER BY id").fetchall()
        canonical_interventions = [
            {
                "id": r["id"],
                "seat": r["seat"],
                "scope": r["scope"],
                "delivered_day": r["delivered_day"],
                "text_sha256": r["text_sha256"],
                "author_kind": r["author_kind"],
            }
            for r in delivered
        ]
        intervention_sha = (
            sha256_text(json.dumps(canonical_interventions, sort_keys=True)) if canonical_interventions else None
        )
        econ_mutations = [dict(r) for r in mut_rows]
        econ_mut_sha = (
            sha256_text(json.dumps(econ_mutations, sort_keys=True)) if econ_mutations else None
        )
        is_sandbox = bool(econ_mutations) or study["condition"] == "human_sandbox"
        effective_tier = "custom_sandbox" if is_sandbox else verification_tier
        effective_world_class = "custom" if is_sandbox else study["world_class"]
        effective_condition = "human_sandbox" if is_sandbox else study["condition"]
        human_attention = round(sum(float(r["compose_seconds"] or 0.0) for r in delivered), 2)
        agent_relay = sum(1 for r in delivered if r["author_kind"] == "agent_relay")
        effective_act2_engine = act2_engine_id if act2_engine_id is not None else study["act2_engine_id"]
        return {
            "condition": effective_condition,
            "world_class": effective_world_class,
            "clock": study["clock"],
            "directive_sha256": study["directive_sha256"],
            "intervention_sha256": intervention_sha,
            "decrees_delivered": len(delivered),
            "econ_mutations": len(econ_mutations),
            "econ_mutations_sha256": econ_mut_sha,
            "human_attention_s": human_attention,
            "agent_relay_decrees": agent_relay,
            "auto_idles": int(auto_idle_count),
            "act1_engine_id": act1_engine_id,
            "act2_engine_id": effective_act2_engine,
            "verification_tier": effective_tier,
        }


class EventBus:
    """Thread-safe fan-out bus backed by `LiveLedger.feed` for resumable SSE (`Last-Event-ID`)."""

    def __init__(self, ledger: LiveLedger | None = None, game_id: str = ""):
        self.ledger = ledger
        self.game_id = game_id
        self._lock = threading.Lock()
        self._cond = threading.Condition(self._lock)
        self._memory_feed: list[dict] = []
        self._listeners: list[Callable[[dict], None]] = []

    def emit(self, event_type: str, **data: Any) -> dict:
        payload = {"game": self.game_id, **data} if self.game_id and "game" not in data else dict(data)
        with self._lock:
            if self.ledger is not None:
                seq = self.ledger.append_feed(event_type, payload)
            else:
                seq = len(self._memory_feed) + 1
            ev = {"seq": seq, "type": event_type, "data": payload}
            self._memory_feed.append(ev)
            listeners = list(self._listeners)
            self._cond.notify_all()
        for fn in listeners:
            try:
                fn(ev)
            except Exception:
                pass
        return ev

    def subscribe(self, fn: Callable[[dict], None]) -> Callable[[], None]:
        with self._lock:
            self._listeners.append(fn)

        def unsub() -> None:
            with self._lock:
                try:
                    self._listeners.remove(fn)
                except ValueError:
                    pass

        return unsub

    def since(self, last_seq: int = 0) -> list[dict]:
        if self.ledger is not None:
            return self.ledger.feed_since(last_seq)
        with self._lock:
            return [e for e in self._memory_feed if e["seq"] > last_seq]

    def wait_for_events(self, last_seq: int, timeout: float = 15.0) -> list[dict]:
        events = self.since(last_seq)
        if events:
            return events
        with self._cond:
            events = self.since(last_seq)
            if events:
                return events
            self._cond.wait(timeout=timeout)
            return self.since(last_seq)
