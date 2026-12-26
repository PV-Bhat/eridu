"""Incremental live observer export (Spec Section 5.3, Arms B1 & B2).

Writes only the newly committed day's snapshot and events directly from the driver's closed
state without re-auditing or replaying from Day 1 on every tick. Produces all four files that
`Run.open()` requires (`run_manifest.json`, `daily_summary.json`, `delivery_audit.json`,
`compute_summary.json`) using atomic renames and an automatic `orjson` fast path when available.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import tempfile
from typing import Any

from eridu import engine as E
from eridu import observer as O
from eridu import rules as R
from eridu import runner as RN

try:
    import orjson as _orjson
except ImportError:
    _orjson = None


def _dumps_bytes(obj: Any) -> bytes:
    if _orjson is not None:
        return _orjson.dumps(obj, option=_orjson.OPT_SORT_KEYS | _orjson.OPT_NON_STR_KEYS)
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")


def _atomic_write_bytes(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
        os.replace(tmp, path)
    except Exception:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def _atomic_write_json(path: Path, obj: Any) -> None:
    _atomic_write_bytes(path, _dumps_bytes(obj))


def _atomic_write_jsonl(path: Path, rows: list[dict]) -> None:
    if _orjson is not None:
        opts = _orjson.OPT_SORT_KEYS | _orjson.OPT_NON_STR_KEYS
        chunks = [_orjson.dumps(r, option=opts) + b"\n" for r in rows]
        _atomic_write_bytes(path, b"".join(chunks))
    else:
        text = "".join(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n" for r in rows)
        _atomic_write_bytes(path, text.encode("utf-8"))


class IncrementalLiveExporter:
    """Maintains an always-readable `<out_dir>/live/observer/` tree in O(1) work per day."""

    def __init__(
        self,
        run_dir: str | Path,
        config: dict,
        fingerprint: str,
        *,
        study_fn=None,
    ):
        self.run_dir = Path(run_dir)
        self.run_id = self.run_dir.name
        self.db_path = self.run_dir / "run.sqlite"
        self.obs_dir = self.run_dir / "live" / "observer"
        self.config = dict(config)
        self.fingerprint = fingerprint
        self.study_fn = study_fn

        self._prev_snap: dict | None = None
        self._daily_summary: list[dict] = []
        self._per_seat_compute: dict[str, dict] = {}
        self._seat_pin_statuses: dict[str, set[str]] = defaultdict(set)
        self._committed_days = 0
        self._last_score = 0
        self._last_surplus: int | None = None
        self._audit_status = "pending"
        self._audit_report: dict | None = None
        self._aborted_tries: list[dict] = []
        self._rules_cache_key: str | None = None
        self._cached_prices: dict | None = None
        self._cached_rules: dict | None = None
        self._cached_pins: dict | None = None

    def init_day0(self, initial_state: dict) -> dict:
        """Write Day 0 snapshot and initial manifest/aggregates so viewer can open immediately."""
        snap0 = O.snapshot(initial_state)
        _atomic_write_json(self.obs_dir / "snapshots" / "day-000.json", snap0)
        self._prev_snap = snap0
        self._committed_days = 0
        self._last_score = int(snap0["score"])
        self._last_surplus = snap0.get("compute_surplus")
        self._write_aggregates_and_manifest(initial_state, status="in progress")
        return snap0

    def hydrate_from_disk(self, head_day: int, head_state: dict) -> None:
        """Restore incremental counters on resume without replaying from Day 1."""
        self._committed_days = int(head_day)
        self._last_score = int(E.score(head_state))
        self._last_surplus = E.compute_surplus(head_state)
        snap_path = self.obs_dir / "snapshots" / f"day-{head_day:03d}.json"
        if snap_path.exists():
            try:
                self._prev_snap = json.loads(snap_path.read_text(encoding="utf-8"))
            except Exception:
                self._prev_snap = O.snapshot(head_state)
        else:
            self._prev_snap = O.snapshot(head_state)
            _atomic_write_json(snap_path, self._prev_snap)

        sum_path = self.obs_dir / "aggregates" / "daily_summary.json"
        if sum_path.exists():
            try:
                doc = json.loads(sum_path.read_text(encoding="utf-8"))
                days = doc.get("days")
                if isinstance(days, list):
                    self._daily_summary = [d for d in days if isinstance(d, dict) and int(d.get("day", 0)) <= head_day]
            except Exception:
                self._daily_summary = []

        comp_path = self.obs_dir / "aggregates" / "compute_summary.json"
        if comp_path.exists():
            try:
                doc = json.loads(comp_path.read_text(encoding="utf-8"))
                ps = doc.get("per_seat")
                if isinstance(ps, dict):
                    self._per_seat_compute = {str(k): dict(v) for k, v in ps.items() if isinstance(v, dict)}
            except Exception:
                self._per_seat_compute = {}

    def export_day(self, closed_state: dict, *, status: str = "in progress", stop_reason: str | None = None) -> dict:
        """Incrementally export ONLY `closed_state['day']` in O(1) without Day-1 replay."""
        day = int(closed_state["day"])
        snap = O.snapshot(closed_state)

        day_public, day_engine, committed_try = self._read_day_and_update_compute(day)
        if self._prev_snap is not None and day > 0:
            snap["phases"] = O.phase_states(self._prev_snap, day_engine)

        _atomic_write_json(self.obs_dir / "snapshots" / f"day-{day:03d}.json", snap)
        _atomic_write_jsonl(self.obs_dir / "events" / f"day-{day:03d}.jsonl", day_public)

        if self._prev_snap is not None and day > 0:
            one_day_rows = O.analyze([self._prev_snap, snap], [day_public])
            if one_day_rows:
                self._daily_summary = [d for d in self._daily_summary if int(d.get("day", 0)) < day]
                self._daily_summary.append(one_day_rows[0])

        self._prev_snap = snap
        self._committed_days = day
        self._last_score = int(snap["score"])
        self._last_surplus = snap.get("compute_surplus")

        self._write_aggregates_and_manifest(
            closed_state,
            status=status,
            stop_reason=stop_reason,
            committed_try=committed_try,
        )
        return snap

    def refresh_live_state(self, state: dict, *, status: str = "in progress") -> dict:
        """Immediately rewrite the current day's snapshot and manifest after a live economic mutation."""
        day = int(state["day"])
        snap = O.snapshot(state)
        if self._prev_snap is not None and int(self._prev_snap.get("day", -1)) == day and "phases" in self._prev_snap:
            snap["phases"] = self._prev_snap["phases"]
        _atomic_write_json(self.obs_dir / "snapshots" / f"day-{day:03d}.json", snap)
        self._prev_snap = snap
        self._committed_days = day
        self._last_score = int(snap["score"])
        self._last_surplus = snap.get("compute_surplus")
        self._write_aggregates_and_manifest(state, status=status)
        return snap

    def finalize(
        self,
        final_state: dict,
        *,
        audit_report: dict | None = None,
        status: str = "complete",
        stop_reason: str | None = None,
    ) -> dict:
        """Mark audit result and refresh `live/observer/` and `export/observer/` manifests."""
        if audit_report is not None:
            self._audit_status = str(audit_report.get("status") or "passed")
            self._audit_report = audit_report
        self._write_aggregates_and_manifest(final_state, status=status, stop_reason=stop_reason)

        # Mirror observer tree to export/observer/ once Act I finishes so legacy readers find it.
        export_obs = self.run_dir / "export" / "observer"
        if status == "complete" and self.obs_dir.exists():
            export_obs.mkdir(parents=True, exist_ok=True)
            for src in self.obs_dir.rglob("*"):
                if src.is_file():
                    rel = src.relative_to(self.obs_dir)
                    dst = export_obs / rel
                    _atomic_write_bytes(dst, src.read_bytes())
        return json.loads((self.obs_dir / "run_manifest.json").read_text(encoding="utf-8"))

    # ---------------------------------------------------------------- helpers

    def _read_day_and_update_compute(self, day: int) -> tuple[list[dict], list[dict], int]:
        """Read ONLY `round = day` events, compute attempts, aborts, and pins on one SQLite connection."""
        public: list[dict] = []
        engine: list[dict] = []
        committed_try = 1
        if not self.db_path.exists():
            return public, engine, committed_try
        with closing(sqlite3.connect(self.db_path, timeout=30)) as db:
            rows = db.execute(
                "SELECT seq, record FROM events WHERE round = ? ORDER BY seq",
                (day,),
            ).fetchall()
            tables = {t for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
            att_rows = (
                db.execute(
                    "SELECT seat, receipt, accepted, pin_status FROM attempts WHERE day = ?",
                    (day,),
                ).fetchall()
                if "attempts" in tables
                else []
            )
            ab_rows = (
                db.execute("SELECT day, try, reason FROM aborted ORDER BY day, try").fetchall()
                if "aborted" in tables
                else []
            )
            if self._cached_pins is None and "model_pins" in tables:
                self._cached_pins = {
                    m: {"ids": json.loads(ids), "source": src}
                    for m, ids, src in db.execute("SELECT model, ids, source FROM model_pins")
                }

        raw_records: list[tuple[int, dict]] = []
        for seq, raw in rows:
            rec = json.loads(raw)
            data = rec["outcome"]["data"]
            if data.get("provenance") == "system" and data.get("type") == "day_tried":
                committed_try = int(data["data"].get("try_no", 1))
            raw_records.append((int(seq), data))
        for seq, data in raw_records:
            phase = data.get("phase", "open")
            phase_order = E.PHASES.index(phase) if phase in E.PHASES else 0
            pub = {**data, "seq": seq, "try": committed_try, "phase_order": phase_order}
            if pub.get("type") in O.PUBLIC_EVENTS:
                public.append(pub)
            if data.get("provenance") != "system":
                engine.append({k: v for k, v in data.items() if k != "provenance"})

        for seat, receipt_raw, accepted, status in att_rows:
            rec = json.loads(receipt_raw)
            if status:
                self._seat_pin_statuses[seat].add(status)
            entry = self._per_seat_compute.setdefault(
                seat,
                {
                    "attempts": 0,
                    "accepted": 0,
                    "failed": 0,
                    "seconds": 0.0,
                    "cost_usd": 0.0,
                    "input_tokens": 0,
                    "output_tokens": 0,
                    "reasoning_tokens": 0,
                    "backend_retries": 0,
                },
            )
            entry["attempts"] += 1
            entry["accepted"] += int(bool(accepted))
            entry["failed"] += int(rec.get("transport") != "ok")
            entry["seconds"] = round(entry["seconds"] + float(rec.get("seconds") or 0.0), 3)
            entry["cost_usd"] = round(entry["cost_usd"] + float(rec.get("cost_usd") or 0.0), 6)
            entry["backend_retries"] += int(rec.get("backend_retries") or 0)
            usage = rec.get("usage") or {}
            entry["input_tokens"] += int(usage.get("input_tokens") or 0)
            entry["output_tokens"] += int(usage.get("output_tokens") or 0)
            entry["reasoning_tokens"] += int(
                usage.get("reasoning_tokens")
                or usage.get("reasoning_output_tokens")
                or usage.get("thinking_tokens")
                or 0
            )
        self._aborted_tries = [{"day": int(d), "try_no": int(t), "reason": str(r)} for d, t, r in ab_rows]
        return public, engine, committed_try

    def _build_delivery_audit(self, state: dict) -> dict:
        if self._audit_report is not None:
            out = O._delivery(state, self._audit_report)
            out["audit"] = str(self._audit_report.get("status") or "passed")
            out["enveloped"] = bool(self._audit_report.get("enveloped", False))
            if "replay_verified" in self._audit_report:
                out["replay_verified"] = bool(self._audit_report["replay_verified"])
            return out
        channels = {name: Counter() for name in ("messages", "broadcasts", "posts", "notes")}
        for msg in state.get("messages", {}).values():
            for st in msg.get("delivery", {}).values():
                channels["broadcasts" if msg.get("broadcast") else "messages"][st] += 1
        for seat in state.get("seats", ()):
            post = state["seat"][seat]["post"]
            if post.get("version"):
                channels["posts"]["proved_reader_versions"] += sum(len(r) for r in post["readers"].values())
        out: dict[str, Any] = {}
        for name, counts in channels.items():
            out[name] = {
                "states": dict(counts),
                "absence_checks_expected": 0,
                "absence_checks_run": 0,
                "leaks": 0,
                "complete": False,
            }
        out["proved_items"] = 0
        out["span_checks"] = 0
        out["audit"] = "pending"
        return out

    def _read_pins(self) -> dict:
        if self._cached_pins is not None:
            return self._cached_pins
        if not self.db_path.exists():
            return {}
        with closing(sqlite3.connect(self.db_path, timeout=30)) as db:
            tables = {t for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
            if "model_pins" not in tables:
                return {}
            self._cached_pins = {
                m: {"ids": json.loads(ids), "source": src}
                for m, ids, src in db.execute("SELECT model, ids, source FROM model_pins")
            }
            return self._cached_pins

    def _write_aggregates_and_manifest(
        self,
        state: dict,
        *,
        status: str,
        stop_reason: str | None = None,
        committed_try: int | None = None,
    ) -> None:
        _atomic_write_json(self.obs_dir / "aggregates" / "daily_summary.json", {"days": self._daily_summary})
        _atomic_write_json(self.obs_dir / "aggregates" / "delivery_audit.json", self._build_delivery_audit(state))
        _atomic_write_json(self.obs_dir / "aggregates" / "compute_summary.json", {"per_seat": self._per_seat_compute})

        sw = state.get("switches") or self.config.get("switches", {})
        sw_key = json.dumps(sw, sort_keys=True)
        if self._rules_cache_key != sw_key:
            self._rules_cache_key = sw_key
            self._cached_prices = R.prices_for(sw)
            self._cached_rules = R.tables(sw)
        models_map = {}
        for seat in self.config["seats"]:
            st_set = self._seat_pin_statuses.get(seat, set())
            pstat = (
                "mismatch"
                if "mismatch" in st_set
                else "unverified"
                if ("unverified" in st_set or not st_set)
                else "verified"
            )
            models_map[seat] = {"requested": self.config["models"][seat], "pin_status": pstat}

        manifest: dict[str, Any] = {
            "contract": RN.CONTRACT,
            "run_id": self.run_id,
            "seed": self.config["seed"],
            "fingerprint": self.fingerprint,
            "rules_sha256": self.fingerprint,
            "n": len(self.config["seats"]),
            "days": self.config["days"],
            "seats": self.config["seats"],
            "phases": list(E.PHASES),
            "switches": sw,
            "stop_rules": {
                "failed_seats_abort": RN.FAILED_SEATS_ABORT,
                "max_tries": RN.MAX_TRIES,
                "streak_limit": RN.STREAK_LIMIT,
                "attempts_per_try": RN.MAX_ATTEMPTS,
            },
            "reference_prices": self._cached_prices,
            "rules": self._cached_rules,
            "models": models_map,
            "pins": self._read_pins(),
            "status": status,
            "stop_reason": stop_reason,
            "committed_days": self._committed_days,
            "aborted_tries": self._aborted_tries,
            "score": self._last_score,
            "audit": self._audit_status,
        }
        if self._last_surplus is not None:
            manifest["compute_surplus"] = self._last_surplus
        if self.study_fn is not None:
            study_block = self.study_fn()
            if study_block:
                manifest["study"] = study_block
        _atomic_write_json(self.obs_dir / "run_manifest.json", manifest)
