"""External agent arena seat backends and strict per-seat token isolation (Spec Section 3.6).

`SeatBackend` is an in-process callable (`transport.backend_name()` == `"mock"`) that blocks
until the bound external agent calls `submit_turn(seat_token, wake_id, reply)` or the
`auto_idle` timeout (default 5 minutes) elapses.

Security guarantees:
- Each seat issues a unique cryptographic `seat_token`.
- A seat token can read/submit ONLY its own seat's wakes (cross-seat requests are rejected).
- Race between `submit_turn` and `auto_idle` timeout is resolved atomically under one lock.
"""

from __future__ import annotations

import json
import secrets
import threading
import time
from typing import Any

from eridu import runner as RN

from .ledger import LiveLedger

MAX_AWAIT_SECONDS = 45.0
DEFAULT_TURN_TIMEOUT_S = 300.0  # 5 minutes


class SeatAuthError(PermissionError):
    """401: missing/invalid/revoked seat token."""


class SeatForbiddenError(PermissionError):
    """403: seat token attempting to access another seat or game."""


class SeatBackend:
    """Blocking backend for one external arena seat."""

    model = "arena-agent"
    effort = None

    def __init__(
        self,
        seat: str,
        *,
        turn_timeout_s: float = DEFAULT_TURN_TIMEOUT_S,
        ledger: LiveLedger | None = None,
    ):
        self.seat = seat
        self.turn_timeout_s = float(turn_timeout_s)
        self.ledger = ledger
        self.agent_label: str = "unclaimed"
        self._lock = threading.Lock()
        self._cond = threading.Condition(self._lock)
        self._closed = False

        # Active wake state
        self._day: int = 0
        self._wake_id: str | None = None
        self._prompt: str | None = None
        self._system: str | None = None
        self._wake_state: str = "idle"  # idle | pending | submitted | auto_idle
        self._submitted_reply: dict | None = None
        self._submitted_raw: str | None = None

    def observe(self, opened: dict, history: Any) -> None:
        with self._lock:
            self._day = int(opened["day"])

    def close(self) -> None:
        with self._cond:
            self._closed = True
            if self._wake_state == "pending":
                self._wake_state = "auto_idle"
                self._submitted_reply = {}
                self._submitted_raw = "{}"
            self._cond.notify_all()

    def __call__(self, system: str, prompt: str, keys: Any = None):
        with self._cond:
            if self._closed:
                return {}, {"model_ids": [self.model], "model_source": "requested", "sent": prompt}
            wake_id = f"w-{self._day}-{secrets.token_hex(6)}"
            self._wake_id = wake_id
            self._system = system
            self._prompt = prompt
            self._wake_state = "pending"
            self._submitted_reply = None
            self._submitted_raw = None
            self._cond.notify_all()

            deadline = time.monotonic() + self.turn_timeout_s
            while self._wake_state == "pending" and not self._closed:
                rem = deadline - time.monotonic()
                if rem <= 0:
                    # Atomically claim auto_idle inside the lock so any racing submit_turn sees stale_wake!
                    self._wake_state = "auto_idle"
                    self._submitted_reply = {}
                    self._submitted_raw = "{}"
                    break
                self._cond.wait(timeout=min(rem, 0.25))

            state = self._wake_state
            reply = self._submitted_reply if self._submitted_reply is not None else {}
            raw = self._submitted_raw if self._submitted_raw is not None else json.dumps(reply)
            day = self._day
            # Clear prompt so next poll sees waiting until next wake arrives
            self._wake_id = None
            self._prompt = None
            self._wake_state = "idle"
            self._cond.notify_all()

        if state == "auto_idle" and self.ledger is not None:
            self.ledger.record_auto_idle(day, self.seat, f"turn timeout ({int(self.turn_timeout_s)}s)")
        return reply, {
            "model_ids": [self.agent_label if self.agent_label != "unclaimed" else self.model],
            "model_source": "requested",
            "raw_full": raw,
            "sent": prompt,
        }

    def await_wake(self, wait_s: float = 30.0) -> dict[str, Any]:
        capped = max(0.0, min(float(wait_s), MAX_AWAIT_SECONDS))
        deadline = time.monotonic() + capped
        with self._cond:
            while True:
                if self._closed:
                    return {"status": "game_over"}
                if self._wake_state == "pending" and self._wake_id and self._prompt is not None:
                    return {
                        "status": "wake",
                        "wake_id": self._wake_id,
                        "day": self._day,
                        "seat": self.seat,
                        "prompt": self._prompt,
                    }
                rem = deadline - time.monotonic()
                if rem <= 0:
                    return {"status": "waiting"}
                self._cond.wait(timeout=min(rem, 0.25))

    def submit_turn(self, wake_id: str, reply: Any) -> dict[str, Any]:
        raw_str = json.dumps(reply, ensure_ascii=False) if isinstance(reply, dict) else str(reply)
        decoded = RN.decode(raw_str, machines=True)
        if not isinstance(decoded, dict):
            return {"status": "unparseable", "error": "reply must decode to a single valid JSON object"}

        with self._cond:
            if self._closed or self._wake_state != "pending" or self._wake_id != wake_id:
                return {"status": "stale_wake", "error": "wake is already closed, expired, or does not match"}
            self._wake_state = "submitted"
            self._submitted_reply = decoded
            self._submitted_raw = raw_str
            self._cond.notify_all()
            return {"status": "accepted", "wake_id": wake_id, "day": self._day}


class SeatRegistry:
    """Manages per-seat tokens and enforces strict cross-seat isolation for an arena game."""

    def __init__(self, game_id: str, seats: list[str], manual_text: str, backends: dict[str, SeatBackend]):
        self.game_id = game_id
        self.seats = list(seats)
        self.manual_text = manual_text
        self.backends = dict(backends)
        self._lock = threading.Lock()
        self._tokens: dict[str, str] = {}  # token -> seat
        self._seat_to_token: dict[str, str] = {}  # seat -> token
        self._revoked: set[str] = set()

    def join_seat(self, *, seat: str | None = None, agent_label: str = "external-agent") -> dict[str, Any]:
        with self._lock:
            target = seat
            if target is not None:
                if target not in self.backends:
                    raise ValueError(f"unknown seat {target!r}")
                if target in self._seat_to_token:
                    raise ValueError(f"seat {target!r} is already claimed")
            else:
                target = next((s for s in self.seats if s not in self._seat_to_token), None)
                if target is None:
                    raise ValueError("all seats in this game are already claimed")

            token = f"st_{secrets.token_urlsafe(24)}"
            self._tokens[token] = target
            self._seat_to_token[target] = token
            self.backends[target].agent_label = str(agent_label or "external-agent")[:64]
            return {
                "seat_token": token,
                "seat": target,
                "game_id": self.game_id,
                "manual": self.manual_text,
            }

    def resolve_seat(self, seat_token: str, *, requested_seat: str | None = None) -> tuple[str, SeatBackend]:
        if not seat_token or not isinstance(seat_token, str):
            raise SeatAuthError("missing seat token")
        with self._lock:
            if seat_token in self._revoked:
                raise SeatAuthError("seat token has been revoked")
            bound_seat = self._tokens.get(seat_token)
            if bound_seat is None:
                raise SeatAuthError("invalid seat token")
            if requested_seat is not None and requested_seat != bound_seat:
                raise SeatForbiddenError("seat token cannot access another seat")
            return bound_seat, self.backends[bound_seat]

    def revoke_all(self) -> None:
        with self._lock:
            for tok in list(self._tokens):
                self._revoked.add(tok)
            self._tokens.clear()
            self._seat_to_token.clear()
        for b in self.backends.values():
            b.close()

    def await_wake(self, seat_token: str, wait_s: float = 30.0, *, requested_seat: str | None = None) -> dict[str, Any]:
        _, backend = self.resolve_seat(seat_token, requested_seat=requested_seat)
        return backend.await_wake(wait_s=wait_s)

    def submit_turn(
        self,
        seat_token: str,
        wake_id: str,
        reply: Any,
        *,
        requested_seat: str | None = None,
    ) -> dict[str, Any]:
        _, backend = self.resolve_seat(seat_token, requested_seat=requested_seat)
        return backend.submit_turn(wake_id, reply)
