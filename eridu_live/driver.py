"""Live Game Driver & Day State Machine (Spec Sections 2.1, 2.2, 3.2).

Mirrors EVERY safety check in `eridu.runner.play()` (stop record, pin recovery, streaks,
MAX_TRIES, OS `_lease`), wraps backends with `envelope.enveloped`, seals decrees before the
day's first call, drives `RN._play_day` day-by-day, holds on `DAY_ABORTED`, manages the
intervention window clock (`autonomous`/`brisk`/`council`/`vigil`/`manual`), exports live
snapshots incrementally, audits at Act I completion, and runs Act II to Legacy finale.
"""

from __future__ import annotations

from collections.abc import Mapping
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import threading
import time
from typing import Any, Callable

from eridu import audit as A
from eridu import automation as AUTO
from eridu import engine as E
from eridu import rules as R
from eridu import runner as RN
from eridu import transport as TR
from eridu.journal import Journal

from . import PRESETS
from .act2 import run_act2
from .envelope import enveloped, enveloped_audit
from .export_live import IncrementalLiveExporter
from .ledger import (
    CLOCK_SECONDS,
    EventBus,
    INT_BOUND,
    LiveLedger,
    SWITCH_OVERRIDE_BOUNDS,
    VALID_CLOCKS,
    classify_condition,
)
from .scrub import SecretBlockedError, sanitize_decree_chars, scrub_decree

# Day State Machine states (Spec Section 2.1)
STATE_LOBBY = "LOBBY"
STATE_PREFLIGHT = "PREFLIGHT"
STATE_RUNNING_DAY = "RUNNING_DAY"
STATE_DAY_ABORTED = "DAY_ABORTED"
STATE_DAY_COMMITTED = "DAY_COMMITTED"
STATE_INTERVENTION_WINDOW = "INTERVENTION_WINDOW"
STATE_HELD = "HELD"
STATE_ACT1_COMPLETE = "ACT1_COMPLETE"
STATE_ACT2_RUNNING = "ACT2_RUNNING"
STATE_FINAL = "FINAL"
STATE_STOPPED = "STOPPED"

INTERVENTION_ALLOWED_STATES = frozenset({
    STATE_LOBBY,
    STATE_HELD,
    STATE_INTERVENTION_WINDOW,
    STATE_DAY_ABORTED,
})


class GameStateConflictError(RuntimeError):
    """Raised when a live intervention or economic mutation is attempted outside a paused window."""


class _RecentHistoryJournal:
    """Thin proxy over frozen `eridu.journal.Journal` so `_play_day`'s 4-day `_history` stays O(1)."""

    def __init__(self, inner: Journal):
        self._inner = inner
        self.path = inner.path
        self._min_round = 1

    def set_target_day(self, target_day: int) -> None:
        self._min_round = max(1, int(target_day) - 3)

    def load(self):
        return self._inner.load()

    def commit(self, previous_round: int, state: dict, events: list):
        return self._inner.commit(previous_round, state, events)

    def records(self):
        with closing(sqlite3.connect(self.path, timeout=30)) as db:
            rows = db.execute(
                "SELECT seq, ordinal, record FROM events WHERE round >= ? ORDER BY seq",
                (self._min_round,),
            ).fetchall()
        return tuple({**json.loads(record), "seq": seq, "ordinal": ordinal} for seq, ordinal, record in rows)


def _require_int(val: Any, name: str, lo: int, hi: int) -> int:
    if isinstance(val, bool) or not isinstance(val, int):
        raise ValueError(f"{name} must be an integer between {lo} and {hi}")
    if val < lo or val > hi:
        raise ValueError(f"{name} must be between {lo} and {hi}")
    return val


class LiveGameDriver:
    """Single-game controller driving `eridu.runner._play_day` with live state machine & SSE."""

    def __init__(
        self,
        run_dir: str | Path,
        seats: list[str],
        seed: str,
        backends: Mapping[str, Any],
        *,
        game_id: str | None = None,
        days: int = R.DAYS,
        workers: int | None = None,
        per_provider: int = 6,
        probe: Callable[[Any], tuple[tuple[str, ...], str]] | None = None,
        rate_limit_wait: float = RN.RATE_LIMIT_WAIT,
        switches: dict | None = None,
        preset: str = "castle",
        condition: str | None = None,
        guided: bool = False,
        arena: bool = False,
        directive: str | None = None,
        world_class: str = "canonical",
        clock: str | None = None,
        afterlife_to: int = 400,
        run_act2_on_finish: bool = True,
        export_live: bool = True,
        wrap_envelope: bool = True,
        personal_words: tuple[str, ...] | list[str] | None = None,
    ):
        if not isinstance(backends, Mapping) or set(backends) != set(seats):
            raise ValueError("give one backend for every seat")
        if type(days) is not int or days < 1:
            raise ValueError("days must be a whole number of at least 1")
        if probe is None and any(TR.backend_name(b) != "mock" for b in backends.values()):
            raise ValueError("real backends need a probe: their models must be pinned before day 1")

        self.run_dir = Path(run_dir)
        self.run_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = self.run_dir / "run.sqlite"
        self.live_db_path = self.run_dir / "live.sqlite"
        self.game_id = game_id or self.run_dir.name
        self.seats = E.natural_order(seats)
        self.seed = str(seed)
        self.days = days
        self.workers = max(1, workers if workers is not None else min(len(seats), 8))
        self.per_provider = per_provider
        self.probe = probe
        self.rate_limit_wait = rate_limit_wait
        self.preset = preset
        self.afterlife_to = afterlife_to
        self.run_act2_on_finish = run_act2_on_finish
        self.export_live_enabled = export_live
        self.personal_words = list(personal_words) if personal_words is not None else None

        # Match `eridu.runner.play()` backend mutations exactly
        self.backends: dict[str, Any] = dict(backends)
        for backend in self.backends.values():
            if hasattr(backend, "internal_retries"):
                backend.internal_retries = False
            if TR.backend_name(backend) != "mock":
                backend.keep_raw = True

        base_sw = switches if switches is not None else PRESETS.get(preset, {})
        self.switches = {**AUTO.SWITCHES, **base_sw}
        AUTO.check_switches(self.switches)
        self.fingerprint = RN.fingerprint(self.switches)
        self.config = {
            "seats": list(self.seats),
            "seed": self.seed,
            "days": self.days,
            "contract": RN.CONTRACT,
            "switches": self.switches,
            "models": {s: RN.model_key(b) for s, b in sorted(self.backends.items())},
        }

        self.condition = condition or classify_condition(arena=arena, guided=guided, directive=directive)
        default_clock = "autonomous" if self.condition in ("blind_standard", "custom_directive") else "brisk"
        self.clock = clock or default_clock
        if self.clock not in VALID_CLOCKS:
            raise ValueError(f"invalid clock {self.clock!r}")

        self.ledger = LiveLedger(self.live_db_path)
        self.study = self.ledger.init_study(
            condition=self.condition,
            world_class=world_class,
            directive=directive,
            clock=self.clock,
        )
        # On resume, honor the persisted study condition & clock
        self.condition = self.study["condition"]
        self.clock = self.study["clock"]

        self.bus = EventBus(self.ledger, game_id=self.game_id)
        if wrap_envelope:
            for seat, backend in self.backends.items():
                enveloped(backend, seat, self.ledger, self.bus)

        self.exporter = IncrementalLiveExporter(
            self.run_dir,
            self.config,
            self.fingerprint,
            study_fn=self._study_manifest_block,
        )

        # State machine synchronization
        self._lock = threading.RLock()
        self._cond = threading.Condition(self._lock)
        self._state_name = STATE_LOBBY
        self._held = False
        self._composer_holds = 0
        self._next_day_requested = False
        self._stop_requested = False
        self._resume_from_abort = False

        # Live runtime telemetry
        self._day = 0
        self._score = 0
        self._delta = 0
        self._awake_tomorrow: list[str] = list(self.seats)
        self._seat_status: dict[str, dict[str, Any]] = {
            s: {"status": "waiting", "day": 0} for s in self.seats
        }
        self._window_ends_at: float | None = None
        self._audit_status = "pending"
        self._audit_report: dict | None = None
        self._act2_engine_id: str | None = None
        self._act2_result: dict | None = None
        self._error: str | None = None
        self._thread: threading.Thread | None = None
        self._state: dict | None = None
        self._final_state: dict | None = None

        self.bus.subscribe(self._track_seat_event)

    def _track_seat_event(self, ev: dict) -> None:
        etype = ev["type"]
        data = ev["data"]
        seat = data.get("seat")
        if not seat or seat not in self._seat_status:
            return
        with self._lock:
            if etype == "seat.deliberating":
                self._seat_status[seat] = {"status": "deliberating", "day": data.get("day")}
            elif etype == "seat.reading":
                self._seat_status[seat] = {
                    "status": "reading",
                    "day": data.get("day"),
                    "targets": data.get("targets", []),
                }
            elif etype == "seat.replied":
                self._seat_status[seat] = {
                    "status": "replied",
                    "day": data.get("day"),
                    "actions": data.get("actions", 0),
                    "policies": data.get("policies", 0),
                    "signals": data.get("signals", 0),
                    "messages": data.get("messages", 0),
                }
            elif etype == "seat.failed":
                self._seat_status[seat] = {
                    "status": "failed",
                    "day": data.get("day"),
                    "error": data.get("error", ""),
                }

    def _study_manifest_block(self) -> dict:
        return self.ledger.study_manifest_block(
            act1_engine_id="python-v11.1",
            act2_engine_id=self._act2_engine_id,
            verification_tier="self_reported",
        )

    def _set_state(self, name: str, **extra: Any) -> None:
        with self._lock:
            self._state_name = name
            if name != STATE_INTERVENTION_WINDOW:
                self._window_ends_at = None
        self.bus.emit("game.state", state=name, day=self._day, days=self.days, clock=self.clock, **extra)

    # ---------------------------------------------------------------- controls & status

    def status_snapshot(self) -> dict[str, Any]:
        with self._lock:
            now = time.time()
            rem = max(0.0, round(self._window_ends_at - now, 2)) if self._window_ends_at else None
            all_decrees = self.ledger.list_decrees()
            return {
                "game_id": self.game_id,
                "run_id": self.run_dir.name,
                "run_base": f"runs/{self.run_dir.name}/live",
                "state": self._state_name,
                "condition": self.condition,
                "world_class": self.study["world_class"],
                "sandboxMutations": True,
                "can_mutate": self._state_name in INTERVENTION_ALLOWED_STATES and self._day < self.days,
                "preset": self.preset,
                "seed": self.seed,
                "clock": self.clock,
                "held": self._held or self._composer_holds > 0,
                "day": self._day,
                "days": self.days,
                "score": self._score,
                "delta": self._delta,
                "seats": list(self.seats),
                "models": dict(self.config["models"]),
                "awake_tomorrow": list(self._awake_tomorrow),
                "seat_status": {k: dict(v) for k, v in self._seat_status.items()},
                "window_remaining_s": rem,
                "decrees": all_decrees,
                "broadcast_directives": [d for d in all_decrees if d.get("scope") == "city"],
                "econ_mutations": self.ledger.list_econ_mutations(),
                "audit": self._audit_status,
                "reign": {"day": self.days, "score": self._score} if self._day >= self.days else None,
                "legacy": (
                    {"day": self._act2_result["last_day"], "score": self._act2_result["last_score"]}
                    if self._act2_result is not None
                    else None
                ),
                "afterlife_to": self.afterlife_to,
                "error": self._error,
            }

    def control(self, action: str, *, clock: str | None = None) -> dict[str, Any]:
        with self._cond:
            if action == "hold":
                self._held = True
                if self._state_name == STATE_INTERVENTION_WINDOW:
                    self._set_state(STATE_HELD, reason="player_hold")
            elif action == "composer_open":
                self._composer_holds += 1
                if self._state_name == STATE_INTERVENTION_WINDOW:
                    self._set_state(STATE_HELD, reason="composer_open")
            elif action == "composer_close":
                self._composer_holds = max(0, self._composer_holds - 1)
                if not self._held and self._composer_holds == 0 and self._state_name == STATE_HELD:
                    self._set_state(STATE_INTERVENTION_WINDOW)
            elif action == "resume":
                self._held = False
                self._composer_holds = 0
                if self._state_name == STATE_DAY_ABORTED:
                    self._resume_from_abort = True
                elif self._state_name == STATE_HELD:
                    self._set_state(STATE_INTERVENTION_WINDOW)
            elif action == "next_day":
                self._held = False
                self._composer_holds = 0
                self._next_day_requested = True
                if self._state_name == STATE_DAY_ABORTED:
                    self._resume_from_abort = True
            elif action == "set_clock":
                if not clock or clock not in VALID_CLOCKS:
                    raise ValueError(f"invalid clock {clock!r}")
                self.clock = clock
                self.ledger.set_clock(clock)
                self.bus.emit("game.state", state=self._state_name, day=self._day, days=self.days, clock=self.clock)
            elif action == "stop":
                self._stop_requested = True
            else:
                raise ValueError(f"unknown control action {action!r}")
            self._cond.notify_all()
        return self.status_snapshot()

    def queue_decree(
        self,
        *,
        seat: str,
        raw_text: str,
        author_kind: str = "human_ui",
        compose_seconds: float | None = None,
    ) -> dict[str, Any]:
        """Scrub (Layers 1-3) and persist a decree. Blocks secrets before persistence."""
        scrubbed = scrub_decree(raw_text, personal_words=self.personal_words)
        if scrubbed.blocked:
            raise SecretBlockedError(list(scrubbed.secret_categories))
        if scrubbed.over_limit:
            raise ValueError(f"decree exceeds 400 UTF-8 bytes ({scrubbed.byte_length} bytes)")
        if not scrubbed.cleaned:
            raise ValueError("decree text is empty after sanitization")

        with self._lock:
            written_after_day = self._day
            awake_next = seat in self._awake_tomorrow
            next_day = self._day + 1

        decree = self.ledger.queue_decree(
            seat=seat,
            written_after_day=written_after_day,
            cleaned_text=scrubbed.cleaned,
            author_kind=author_kind,
            redactions=scrubbed.redactions,
            compose_seconds=compose_seconds,
            valid_seats=self.seats,
        )
        delivery_hint = (
            f"Deliver at dawn, Day {next_day}"
            if awake_next
            else f"{seat} is asleep. Delivers when they wake."
        )
        decree["delivery_hint"] = delivery_hint
        decree["expected_delivery_day"] = next_day if awake_next else None
        self.bus.emit(
            "decree.queued",
            id=decree["id"],
            seat=seat,
            written_after_day=written_after_day,
            author_kind=author_kind,
            expected_delivery_day=decree["expected_delivery_day"],
            text=decree["text"],
        )
        return decree

    def withdraw_decree(self, did: str) -> dict[str, Any] | None:
        return self.ledger.withdraw_decree(did)

    def inject_prompt(
        self,
        *,
        target: str,
        raw_text: str,
        author_kind: str = "human_ui",
        compose_seconds: float | None = None,
    ) -> dict[str, Any]:
        """Scrub (Layers 1-3) and seal a city-wide ('ALL') or single-seat prompt addendum while paused."""
        scrubbed = scrub_decree(raw_text, personal_words=self.personal_words)
        if scrubbed.blocked:
            err = SecretBlockedError(list(scrubbed.secret_categories))
            err.preview = scrubbed.to_dict()  # type: ignore[attr-defined]
            raise err
        if scrubbed.over_limit:
            raise ValueError(f"prompt injection exceeds 400 UTF-8 bytes ({scrubbed.byte_length} bytes)")
        if not scrubbed.cleaned:
            raise ValueError("prompt injection text is empty after sanitization")

        with self._lock:
            if self._state_name not in INTERVENTION_ALLOWED_STATES:
                raise GameStateConflictError(
                    f"Game must be paused (HELD or INTERVENTION_WINDOW) to inject a prompt; current state is {self._state_name}."
                )
            if self._day >= self.days:
                raise GameStateConflictError("Game has already reached its final day; no further prompt injections allowed.")
            written_after_day = self._day
            awake_tomorrow = list(self._awake_tomorrow)
            next_day = self._day + 1

        item = self.ledger.queue_prompt_injection(
            target=target,
            written_after_day=written_after_day,
            cleaned_text=scrubbed.cleaned,
            author_kind=author_kind,
            redactions=scrubbed.redactions,
            compose_seconds=compose_seconds,
            valid_seats=self.seats,
        )
        with self._lock:
            updated_study = self.ledger.get_study()
            if updated_study is not None:
                self.study = updated_study
                self.condition = updated_study["condition"]

        if item["scope"] == "city":
            if awake_tomorrow:
                item["delivery_hint"] = f"Deliver to all awake governors at dawn, Day {next_day}"
                item["expected_delivery_day"] = next_day
            else:
                item["delivery_hint"] = "All governors are asleep tomorrow. Delivers on the next awake day."
                item["expected_delivery_day"] = None
        else:
            awake_next = item["seat"] in awake_tomorrow
            item["delivery_hint"] = (
                f"Deliver at dawn, Day {next_day}"
                if awake_next
                else f"{item['seat']} is asleep. Delivers when they wake."
            )
            item["expected_delivery_day"] = next_day if awake_next else None

        item["preview"] = scrubbed.to_dict()
        self.bus.emit(
            "prompt.injected",
            id=item["id"],
            scope=item["scope"],
            target=item["seat"],
            seat=item["seat"],
            written_after_day=written_after_day,
            expected_delivery_day=item["expected_delivery_day"],
            author_kind=item["author_kind"],
            text=item["text"],
            redactions=item["redactions"],
        )
        return item

    def _ensure_state_loaded_locked(self) -> dict:
        if self._state is not None:
            return self._state
        if self.db_path.exists():
            try:
                journal = Journal(self.db_path, self.config, self.fingerprint)
                _, loaded = journal.load()
                if isinstance(loaded, dict) and loaded.get("seats"):
                    self._state = loaded
                    if isinstance(loaded.get("switches"), dict):
                        self.switches = dict(loaded["switches"])
                    return self._state
            except Exception:
                pass
        self._state = E.new_state(self.seats, self.seed, self.days, self.switches)
        return self._state

    def _persist_head_state(self, state: dict) -> None:
        if not self.db_path.exists():
            Journal(self.db_path, self.config, self.fingerprint)
        payload = json.dumps(state, allow_nan=False)
        with closing(sqlite3.connect(self.db_path, timeout=30)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("UPDATE head SET state = ? WHERE id = 1", (payload,))

    def economy_snapshot(self) -> dict[str, Any]:
        """Return live switch values, per-seat resource balances, traders, and logged econ_mutations."""
        with self._lock:
            st = self._ensure_state_loaded_locked()
            sw = st.get("switches") or self.switches
            valid_goods = list(R.goods_for(sw))
            seats_out: dict[str, Any] = {}
            for s in st["seats"]:
                sd = st["seat"][s]
                seats_out[s] = {
                    "coin": int(sd["coin"]),
                    "debt": int(sd["debt"]),
                    "stock": {g: int(sd["stock"].get(g, 0)) for g in valid_goods},
                    "wealth": int(E.seat_wealth(st, s)),
                    "workers": int(sd.get("workers", 0)),
                    "awake": bool((sd.get("auto") or {}).get("awake", True)),
                }
            traders_out = [
                dict(v)
                for _, v in sorted(
                    (st.get("traders") or {}).items(),
                    key=lambda kv: int(str(kv[0])[1:]) if str(kv[0])[1:].isdigit() else 999999,
                )
            ]
            return {
                "game_id": self.game_id,
                "state": self._state_name,
                "can_mutate": self._state_name in INTERVENTION_ALLOWED_STATES and int(st["day"]) < int(st["days"]),
                "day": int(st["day"]),
                "days": int(st["days"]),
                "score": int(E.score(st)),
                "condition": self.condition,
                "world_class": self.study["world_class"],
                "switches": {k: sw.get(k) for k in SWITCH_OVERRIDE_BOUNDS},
                "all_switches": dict(sw),
                "switch_bounds": {k: [lo, hi] for k, (lo, hi) in SWITCH_OVERRIDE_BOUNDS.items()},
                "valid_goods": valid_goods,
                "seats": seats_out,
                "traders": traders_out,
                "econ_mutations": self.ledger.list_econ_mutations(),
            }

    def mutate_economy(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Apply a live economic mutation while paused, persist to run.sqlite + live.sqlite, and quarantine."""
        if not isinstance(payload, dict):
            raise ValueError("mutation payload must be a JSON object")
        kind = str(payload.get("kind") or "").strip()
        note = sanitize_decree_chars(str(payload.get("note") or ""))[:240]

        with self._lock:
            if self._state_name not in INTERVENTION_ALLOWED_STATES:
                raise GameStateConflictError(
                    f"Game must be paused (HELD or INTERVENTION_WINDOW) to mutate economy; current state is {self._state_name}."
                )
            st = self._ensure_state_loaded_locked()
            cur_day = int(st["day"])
            max_days = int(st["days"])
            if cur_day >= max_days:
                raise GameStateConflictError("Game has already reached its final day; no further mutations allowed.")

            sw = st.setdefault("switches", dict(self.switches))
            valid_goods = tuple(R.goods_for(sw))

            if kind == "resource_delta":
                raw_target = str(payload.get("target") or "").strip()
                if not raw_target:
                    raise ValueError("target must be 'ALL' or a valid seat name")
                if raw_target.upper() == "ALL":
                    target = "ALL"
                    target_seats = list(st["seats"])
                elif raw_target in st["seat"]:
                    target = raw_target
                    target_seats = [raw_target]
                else:
                    raise ValueError(f"unknown seat {raw_target!r}")

                field = str(payload.get("field") or payload.get("resource") or payload.get("good") or "").strip().lower()
                valid_fields = ("coin",) + valid_goods
                if field not in valid_fields:
                    raise ValueError(f"unknown resource {field!r}; valid resources are: {', '.join(valid_fields)}")
                delta = _require_int(payload.get("delta"), "delta", -INT_BOUND, INT_BOUND)

                if target == "ALL":
                    old_map: dict[str, int] = {}
                    new_map: dict[str, int] = {}
                    for s in target_seats:
                        if field == "coin":
                            old_v = int(st["seat"][s]["coin"])
                            new_v = max(0, min(INT_BOUND, old_v + delta))
                            st["seat"][s]["coin"] = new_v
                        else:
                            old_v = int(st["seat"][s]["stock"].get(field, 0))
                            new_v = max(0, min(INT_BOUND, old_v + delta))
                            st["seat"][s]["stock"][field] = new_v
                        old_map[s] = old_v
                        new_map[s] = new_v
                    old_json = json.dumps(old_map, sort_keys=True)
                    new_json = json.dumps(new_map, sort_keys=True)
                else:
                    s = target
                    if field == "coin":
                        old_v = int(st["seat"][s]["coin"])
                        new_v = max(0, min(INT_BOUND, old_v + delta))
                        st["seat"][s]["coin"] = new_v
                    else:
                        old_v = int(st["seat"][s]["stock"].get(field, 0))
                        new_v = max(0, min(INT_BOUND, old_v + delta))
                        st["seat"][s]["stock"][field] = new_v
                    old_json = json.dumps(old_v)
                    new_json = json.dumps(new_v)

            elif kind == "switch_override":
                field = str(payload.get("field") or payload.get("switch") or payload.get("name") or "").strip()
                if field not in SWITCH_OVERRIDE_BOUNDS:
                    raise ValueError(
                        f"unsupported switch {field!r}; allowed switches are: {', '.join(SWITCH_OVERRIDE_BOUNDS)}"
                    )
                lo, hi = SWITCH_OVERRIDE_BOUNDS[field]
                val = _require_int(payload.get("value"), f"switch {field}", lo, hi)
                old_v = sw.get(field)
                sw[field] = val
                self.switches[field] = val
                target = "CITY"
                old_json = json.dumps(old_v)
                new_json = json.dumps(val)

            elif kind == "spawn_trader":
                good = str(payload.get("good") or payload.get("field") or "").strip().lower()
                if good not in valid_goods:
                    raise ValueError(f"unknown trader good {good!r}; valid goods are: {', '.join(valid_goods)}")
                qty = _require_int(payload.get("qty"), "qty", 1, 500)
                reward_coin = _require_int(payload.get("reward_coin"), "reward_coin", 1, 50000)
                raw_dur = 3 if payload.get("duration") is None else payload.get("duration")
                duration = _require_int(raw_dur, "duration", 1, 10)

                open_day = cur_day + 1
                announce_day = max(1, cur_day)
                close_day = min(max_days, open_day + duration - 1)
                base_price = reward_coin // qty
                rem = reward_coin % qty

                traders = st.setdefault("traders", {})
                existing_nums: list[int] = []
                for existing_vid in traders:
                    try:
                        existing_nums.append(int(str(existing_vid)[1:]))
                    except (ValueError, IndexError):
                        pass
                vid = f"t{max(existing_nums, default=0) + 1}"
                visit: dict[str, Any] = {
                    "id": vid,
                    "announce": announce_day,
                    "min_announce": announce_day,
                    "open": open_day,
                    "close": close_day,
                    "price": {good: base_price},
                    "quota": {good: qty},
                    "sold": {good: 0},
                }
                if rem > 0:
                    visit["premium"] = {good: rem}
                traders[vid] = visit

                target = "CITY"
                field = vid
                old_json = "null"
                new_json = json.dumps(visit, sort_keys=True)

            else:
                raise ValueError(
                    f"unknown mutation kind {kind!r}; expected one of: resource_delta, switch_override, spawn_trader"
                )

            self._persist_head_state(st)
            mutation = self.ledger.record_econ_mutation(
                applied_after_day=cur_day,
                kind=kind,
                target=target,
                field=field,
                old_value=old_json,
                new_value=new_json,
                note=note,
            )
            updated_study = self.ledger.get_study()
            if updated_study is not None:
                self.study = updated_study
                self.condition = updated_study["condition"]
            self._score = int(E.score(st))
            self._awake_tomorrow = (
                list(E.open_day(st)["today"]["awake"]) if cur_day < max_days else []
            )
            if self.export_live_enabled:
                self.exporter.refresh_live_state(st, status="in progress")

            econ_snap = self.economy_snapshot()
            status_snap = self.status_snapshot()

        self.bus.emit(
            "econ.mutated",
            mutation=mutation,
            day=econ_snap["day"],
            score=econ_snap["score"],
            condition=econ_snap["condition"],
            world_class=econ_snap["world_class"],
            economy=econ_snap,
        )
        return {
            "mutation": mutation,
            "economy": econ_snap,
            "status": status_snap,
        }

    # ---------------------------------------------------------------- execution

    def start_background(self) -> threading.Thread:
        with self._lock:
            if self._thread is not None and self._thread.is_alive():
                return self._thread
            self._thread = threading.Thread(target=self._run_safe, name=f"eridu-game-{self.game_id}", daemon=True)
            self._thread.start()
            return self._thread

    def _run_safe(self) -> None:
        try:
            self.run()
        except Exception as exc:
            with self._lock:
                self._error = f"{type(exc).__name__}: {exc}"
            self._set_state(STATE_STOPPED, reason=self._error)

    def _wait_intervention_window(self) -> None:
        """Hold/countdown during INTERVENTION_WINDOW (skipping when clock is autonomous or no seat wakes)."""
        with self._cond:
            if self._stop_requested or self._next_day_requested:
                self._next_day_requested = False
                return
            if not self._awake_tomorrow and not self._held and self._composer_holds == 0:
                return
            window_s = CLOCK_SECONDS.get(self.clock)
            if window_s == 0.0 and not self._held and self._composer_holds == 0:
                return

            if self._held or self._composer_holds > 0:
                self._set_state(STATE_HELD)
            else:
                self._set_state(STATE_INTERVENTION_WINDOW)

            deadline: float | None = None
            while True:
                if self._stop_requested:
                    return
                if self._next_day_requested:
                    self._next_day_requested = False
                    return
                if self._held or self._composer_holds > 0:
                    if self._state_name != STATE_HELD:
                        self._set_state(STATE_HELD)
                    self._window_ends_at = None
                    deadline = None
                    self._cond.wait(timeout=0.5)
                    continue

                window_s = CLOCK_SECONDS.get(self.clock)
                if window_s == 0.0:
                    return
                if self._state_name != STATE_INTERVENTION_WINDOW:
                    self._set_state(STATE_INTERVENTION_WINDOW)
                if window_s is None:
                    # Manual clock: wait until next_day or stop or clock change
                    self._window_ends_at = None
                    self._cond.wait(timeout=0.5)
                    continue
                if deadline is None:
                    deadline = time.time() + window_s
                    self._window_ends_at = deadline
                rem = deadline - time.time()
                if rem <= 0:
                    self._window_ends_at = None
                    return
                self._cond.wait(timeout=min(rem, 0.25))

    def _wait_abort_hold(self, day: int, reason: str) -> bool:
        """Hold on DAY_ABORTED until player resumes or stops (Spec Section 2.1)."""
        with self._cond:
            self._resume_from_abort = False
            self._set_state(STATE_DAY_ABORTED, abort_day=day, reason=reason)
            while not self._stop_requested and not self._resume_from_abort:
                self._cond.wait(timeout=0.5)
            return not self._stop_requested

    def run(self) -> dict:
        """Execute Act I (mirroring `eridu.runner.play()`), audit, and optional Act II."""
        self._set_state(STATE_PREFLIGHT)
        raw_journal = Journal(self.db_path, self.config, self.fingerprint)
        journal = _RecentHistoryJournal(raw_journal)

        with RN._lease(self.db_path):
            # Mirror EVERY safety check at the top of `eridu.runner.play()` (lines 384-405)
            stopped = RN.stop_record(self.db_path)
            if stopped:
                self._set_state(STATE_STOPPED, reason=stopped[1])
                raise RN.RunStopped(f"this run stopped on day {stopped[0]}: {stopped[1]}")
            head, state = journal.load()
            RN._recover_pin_stop(self.db_path, head + 1)
            next_day = head + 1
            with closing(RN._db(self.db_path)) as db:
                failed = {s for (_, _, s), ok in RN._try_outcomes(db, "day = ?", (next_day,)).items() if not ok}
                last = db.execute(
                    "SELECT MAX(t) FROM (SELECT try AS t FROM tries WHERE day = ? UNION "
                    "SELECT try FROM attempts WHERE day = ? UNION SELECT try FROM aborted WHERE day = ?)",
                    (next_day, next_day, next_day),
                ).fetchone()[0]
            if failed:
                streaks = RN._streaks(self.db_path, head)
                for seat in sorted(failed):
                    if streaks[seat] + 1 >= RN.STREAK_LIMIT:
                        RN._close_interrupted(self.db_path, next_day, start=False)
                        RN._stop(self.db_path, next_day, f"{seat} would fail {streaks[seat] + 1} days in a row")
            if last and last >= RN.MAX_TRIES:
                RN._close_interrupted(self.db_path, next_day, start=False)
                RN._stop(self.db_path, next_day, f"day {next_day} was tried {RN.MAX_TRIES} times")

            model_pins = RN.pin_models(self.db_path, self.backends, self.probe) if self.probe else RN.pins(self.db_path)
            if not (head or (isinstance(state, dict) and state.get("seats"))):
                state = E.new_state(self.seats, self.seed, self.days, self.switches)

            with self._lock:
                self._state = state
                if isinstance(state.get("switches"), dict):
                    self.switches = dict(state["switches"])
                self._day = int(state["day"])
                self._score = int(E.score(state))
                self._awake_tomorrow = (
                    list(E.open_day(state)["today"]["awake"]) if state["day"] < state["days"] else []
                )
            if self.export_live_enabled:
                if head == 0:
                    self.exporter.init_day0(state)
                else:
                    self.exporter.hydrate_from_disk(head, state)

            lock_for = RN._limits(self.per_provider)
            with ThreadPoolExecutor(max_workers=self.workers) as pool:
                while state["day"] < state["days"]:
                    with self._lock:
                        if self._state is not None:
                            state = self._state
                    if self._stop_requested:
                        self._set_state(STATE_STOPPED, reason="stopped by user")
                        if self.export_live_enabled and state["day"] > 0:
                            self.exporter.finalize(state, status="stopped", stop_reason="stopped by user")
                        return state

                    prev_day = int(state["day"])
                    prev_score = int(E.score(state))
                    target_day = prev_day + 1

                    # Reuse pre-computed awake list & seal blocks BEFORE the day's first call!
                    with self._lock:
                        awake_today = list(self._awake_tomorrow)
                        asleep_today = [s for s in self.seats if s not in awake_today]
                        for s in awake_today:
                            self._seat_status[s] = {"status": "waiting", "day": target_day}
                        for s in asleep_today:
                            self._seat_status[s] = {"status": "asleep", "day": target_day}

                    _, newly_expired = self.ledger.seal_day(target_day, awake_today)
                    for exp in newly_expired:
                        self.bus.emit("decree.expired", id=exp["id"], seat=exp["seat"], day=target_day)

                    self._set_state(STATE_RUNNING_DAY, target_day=target_day, awake=awake_today)
                    journal.set_target_day(target_day)
                    try:
                        next_state = RN._play_day(
                            self.db_path,
                            journal,
                            state,
                            self.backends,
                            pool,
                            lock_for,
                            model_pins,
                            self.rate_limit_wait,
                            self.config["models"],
                        )
                    except RN.RunStopped as exc:
                        self._error = str(exc)
                        self._set_state(STATE_STOPPED, reason=str(exc))
                        if self.export_live_enabled and state["day"] > 0:
                            self.exporter.finalize(state, status="stopped", stop_reason=str(exc))
                        raise

                    if int(next_state["day"]) == prev_day:
                        # Day aborted (2+ seats failed) -> HOLD instead of burning remaining tries!
                        abort_reason = self._latest_abort_reason(target_day)
                        self.bus.emit("day.aborted", day=target_day, reason=abort_reason)
                        should_continue = self._wait_abort_hold(target_day, abort_reason)
                        if not should_continue:
                            self._set_state(STATE_STOPPED, reason="stopped after abort")
                            return state
                        continue

                    state = next_state
                    committed_day = int(state["day"])
                    cur_score = int(E.score(state))
                    delta = cur_score - prev_score

                    delivered = self.ledger.mark_day_delivered(committed_day)
                    for d_row in delivered:
                        self.bus.emit(
                            "decree.delivered",
                            id=d_row["id"],
                            seat=d_row["seat"],
                            day=committed_day,
                            text=d_row["text"],
                        )

                    awake_next = (
                        list(E.open_day(state)["today"]["awake"]) if committed_day < state["days"] else []
                    )
                    with self._lock:
                        self._state = state
                        self._day = committed_day
                        self._score = cur_score
                        self._delta = delta
                        self._awake_tomorrow = awake_next
                        for s in awake_today:
                            self._seat_status[s] = {"status": "committed", "day": committed_day}

                    if self.export_live_enabled:
                        self.exporter.export_day(
                            state,
                            status="complete" if committed_day >= state["days"] else "in progress",
                        )

                    self._set_state(STATE_DAY_COMMITTED)
                    self.bus.emit(
                        "day.committed",
                        day=committed_day,
                        days=self.days,
                        score=cur_score,
                        delta=delta,
                        awake_tomorrow=awake_next,
                        audit="pending",
                    )

                    if committed_day < state["days"]:
                        self._wait_intervention_window()

        # Act I complete -> Full audit (frozen audit for blind_standard, enveloped_audit otherwise)
        self._final_state = state
        self._set_state(STATE_ACT1_COMPLETE, reign_score=int(E.score(state)))
        if self.condition == "blind_standard":
            report = A.audit(self.db_path)
            report["enveloped"] = False
            report["status"] = "passed"
        else:
            report = enveloped_audit(self.db_path, self.live_db_path)
        with self._lock:
            self._audit_status = str(report.get("status") or "passed")
            self._audit_report = report

        if self.export_live_enabled:
            self.exporter.finalize(state, audit_report=report, status="complete")

        # Act II continuation (when enabled & preset supports automation/machines)
        act2_res = None
        if (
            self.run_act2_on_finish
            and not self._stop_requested
            and self.afterlife_to > state["day"]
            and (self.switches.get("machines") or self.switches.get("castle"))
        ):
            self._set_state(STATE_ACT2_RUNNING, from_day=int(state["day"]), to_days=int(self.afterlife_to))
            act2_res = run_act2(state, self.run_dir, to_days=self.afterlife_to, bus=self.bus)
            self.ledger.set_act2_engine_id(act2_res["engine_id"])
            with self._lock:
                self._act2_engine_id = act2_res["engine_id"]
                self._act2_result = act2_res
            if self.export_live_enabled:
                self.exporter.finalize(state, audit_report=report, status="complete")

        reign_score = int(E.score(state))
        legacy_score = int(act2_res["last_score"]) if act2_res is not None else None
        legacy_day = int(act2_res["last_day"]) if act2_res is not None else None
        self._set_state(STATE_FINAL)
        self.bus.emit(
            "game.final",
            day=int(state["day"]),
            reign={"day": int(state["day"]), "score": reign_score},
            legacy={"day": legacy_day, "score": legacy_score} if legacy_score is not None else None,
            audit=self._audit_status,
            enveloped=bool(report.get("enveloped", False)),
            study=self._study_manifest_block(),
        )
        return state

    def _latest_abort_reason(self, day: int) -> str:
        try:
            with closing(RN._db(self.db_path)) as db:
                row = db.execute(
                    "SELECT reason FROM aborted WHERE day = ? ORDER BY try DESC LIMIT 1",
                    (day,),
                ).fetchone()
                return str(row[0]) if row else "day aborted"
        except Exception:
            return "day aborted"
