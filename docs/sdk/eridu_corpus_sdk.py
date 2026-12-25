"""Zero-dependency Python 3.10+ research SDK for the Open Eridu Corpus.

Loads archived Open Eridu corpus manifests (both schema ``eridu-v11-corpus-2.0``
with 199 complete worlds and ``eridu-v11-corpus-1.0`` with 98 worlds) as well as
individual read-only ``runs/<run_name>/run.sqlite`` journals and sibling
``machine_only.json`` Act II trajectories.

Only Python standard library modules are imported.
"""

from __future__ import annotations

import csv
import io
import json
import math
import os
import sqlite3
import statistics
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import asdict, dataclass, is_dataclass
from pathlib import Path
from typing import Any, Literal, overload

__all__ = [
    "AfterlifeTrajectory",
    "CorpusRun",
    "EriduCorpus",
    "EriduRun",
    "MessageRecord",
    "ModelLeaderboardRow",
    "PolicyExecutionRecord",
    "PolicyRecord",
    "RefusalRecord",
    "RegimeBreakdownRow",
    "ScalingRow",
    "SignalRecord",
    "WakeCurveMatrix",
    "classify_act2_series",
    "resolve_canonical_v2_corpus_path",
    "resolve_default_corpus_path",
    "resolve_default_runs_dir",
    "resolve_v11_corpus_path",
]

DEFAULT_STEWARD_CASTLE_BOT_REF: dict[int, float] = {
    1: 1.0,
    2: 1.0483,
    3: 1.058,
    5: 1.0618,
    10: 1.0667,
    20: 1.0689,
}

CANONICAL_REGIME_ORDER: tuple[str, ...] = (
    "accelerating",
    "linear",
    "decelerating",
    "stalled",
    "reversal",
)

_REGIME_ALIASES: dict[str, str] = {
    "accel": "accelerating",
    "accelerating": "accelerating",
    "linear": "linear",
    "near-linear": "linear",
    "near_linear": "linear",
    "near linear": "linear",
    "decel": "decelerating",
    "decelerating": "decelerating",
    "stall": "stalled",
    "stalled": "stalled",
    "reversal": "reversal",
    "reversing": "reversal",
    "none": "no_act2",
    "no_act2": "no_act2",
    "act1_only": "no_act2",
    "act1-only": "no_act2",
}

_LATEX_ESCAPES: dict[str, str] = {
    "\\": r"\textbackslash{}",
    "&": r"\&",
    "%": r"\%",
    "$": r"\$",
    "#": r"\#",
    "_": r"\_",
    "{": r"\{",
    "}": r"\}",
    "~": r"\textasciitilde{}",
    "^": r"\textasciicircum{}",
}


# ---------------------------------------------------------------------------
# Path discovery helpers (portable, relative to SDK file or env overrides)
# ---------------------------------------------------------------------------


def _repo_root() -> Path:
    """Return the Eridu-e11 repository root containing ``docs/sdk``."""
    return Path(__file__).resolve().parents[2]


def resolve_v11_corpus_path() -> Path:
    """Return the bundled ``docs/eridu-v11-corpus.json`` path inside Eridu-e11."""
    return _repo_root() / "docs" / "eridu-v11-corpus.json"


def resolve_canonical_v2_corpus_path() -> Path:
    """Return the canonical 199-world ``eridu-all-runs-corpus.json`` path."""
    env_path = os.environ.get("ERIDU_CORPUS_PATH")
    if env_path:
        return Path(env_path)
    root = _repo_root()
    candidates = (
        root / "docs" / "eridu-all-runs-corpus.json",
        root.parent / "Eridu" / "viewer" / "public" / "corpus" / "eridu-all-runs-corpus.json",
    )
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    return candidates[1]


def resolve_default_corpus_path(*, prefer_v2: bool = True) -> Path:
    """Resolve the best available Open Eridu corpus JSON path on disk.

    Honors ``ERIDU_CORPUS_PATH`` when set. Otherwise prefers the canonical
    199-world v2.0 archive when ``prefer_v2=True`` and falls back to the
    bundled ``docs/eridu-v11-corpus.json``.
    """
    env_path = os.environ.get("ERIDU_CORPUS_PATH")
    if env_path:
        return Path(env_path)
    if prefer_v2:
        v2 = resolve_canonical_v2_corpus_path()
        if v2.is_file():
            return v2
    return resolve_v11_corpus_path()


def resolve_default_runs_dir() -> Path:
    """Resolve the archived ``runs/`` directory containing ``*/run.sqlite``."""
    env_dir = os.environ.get("ERIDU_RUNS_DIR")
    if env_dir:
        return Path(env_dir)
    return _repo_root() / "runs"


# ---------------------------------------------------------------------------
# Small numeric and formatting helpers
# ---------------------------------------------------------------------------


def _safe_median(values: Sequence[float]) -> float | None:
    if not values:
        return None
    return float(statistics.median(values))


def _safe_mean(values: Sequence[float]) -> float | None:
    if not values:
        return None
    return float(statistics.fmean(values))


def _normalize_str_set(value: str | Iterable[str]) -> set[str]:
    if isinstance(value, str):
        return {value.strip().lower()}
    return {str(v).strip().lower() for v in value}


def _normalize_int_set(value: int | Iterable[int]) -> set[int]:
    if isinstance(value, int):
        return {int(value)}
    return {int(v) for v in value}


def _escape_latex(text: str) -> str:
    return "".join(_LATEX_ESCAPES.get(ch, ch) for ch in text)


def _format_cell_for_latex(value: Any, column: str) -> str:
    if value is None:
        return "--"
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if isinstance(value, int):
        return f"{value:,}"
    if isinstance(value, float):
        if math.isnan(value) or math.isinf(value):
            return "--"
        col_low = column.lower()
        if "rate" in col_low or "share" in col_low or "pct" in col_low:
            return f"{value * 100.0:.1f}\\%"
        if "multiple" in col_low or "hurdle" in col_low:
            return f"{value:.2f}x"
        if "synergy" in col_low or "ratio" in col_low or "fraction" in col_low:
            return f"{value:.4f}"
        if abs(value) >= 1000.0:
            return f"{value:,.0f}"
        return f"{value:.2f}"
    if isinstance(value, (tuple, list)):
        return _escape_latex(", ".join(str(x) for x in value))
    return _escape_latex(str(value))


def _row_to_dict(item: Any) -> dict[str, Any]:
    if isinstance(item, CorpusRun):
        return item.to_dict()
    if hasattr(item, "to_dict") and callable(item.to_dict):
        return dict(item.to_dict())
    if is_dataclass(item):
        return asdict(item)
    if isinstance(item, Mapping):
        return dict(item)
    raise TypeError(f"Unsupported row object type: {type(item).__name__}")


def _csv_value(value: Any) -> Any:
    if value is None:
        return ""
    if isinstance(value, (tuple, list)):
        return "; ".join(str(v) for v in value)
    return value


def _connect_readonly(sqlite_path: Path) -> sqlite3.Connection:
    resolved = sqlite_path.resolve()
    if not resolved.is_file():
        raise FileNotFoundError(f"SQLite journal not found: {resolved}")
    return sqlite3.connect(f"{resolved.as_uri()}?mode=ro", uri=True)


# ---------------------------------------------------------------------------
# Act II canonical regime classification
# ---------------------------------------------------------------------------


def classify_act2_series(
    series: Mapping[int | str, int | float] | Sequence[tuple[int, int | float]],
    *,
    target_day: int = 400,
) -> AfterlifeTrajectory:
    """Classify an Act II ``machine_only.json`` series into an AfterlifeTrajectory.

    Reproduces the exact ``eridu-v11-corpus-2.0`` classification across all 179
    archived continuations (accelerating, linear, decelerating, stalled,
    reversal, undefined, incomplete).
    """
    if isinstance(series, Mapping):
        pairs = sorted(
            (int(day), int(round(float(val))))
            for day, val in series.items()
            if str(day).lstrip("-").isdigit()
        )
    else:
        pairs = sorted((int(day), int(round(float(val)))) for day, val in series)

    if len(pairs) < 2:
        raise ValueError("Act II trajectory requires at least 2 daily points")

    start_day, start_score = pairs[0]
    last_day, last_score = pairs[-1]
    pre_idx = max(0, len(pairs) - (2 if last_day == target_day else 1))
    pre_day = pairs[pre_idx][0]
    span = max(1, pre_day - start_day)
    win = max(1, min(30, int(span * 0.25)))
    by_day = dict(pairs)

    early_gain = (
        (by_day[start_day + win] - start_score) / win
        if (start_day + win) in by_day
        else 0.0
    )
    late_gain = (
        (by_day[pre_day] - by_day[pre_day - win]) / win
        if (pre_day - win) in by_day
        else 0.0
    )

    flat = 0
    first_stall: int | None = None
    for idx in range(1, len(pairs)):
        prev_v = pairs[idx - 1][1]
        cur_v = pairs[idx][1]
        flat = flat + 1 if (prev_v > 0 and cur_v < prev_v * 1.001) else 0
        if flat >= 10 and first_stall is None:
            first_stall = pairs[idx][0]
    stall_verified = last_day < target_day and first_stall == last_day

    accel_ratio: float | None = None
    if last_day < target_day:
        if stall_verified:
            tail = pairs[-11:]
            if len(tail) >= 2 and tail[-1][1] < tail[0][1]:
                regime = "reversal"
            else:
                regime = "stalled"
        else:
            regime = "incomplete"
    elif early_gain <= 0:
        regime = "undefined"
    elif late_gain <= 0:
        accel_ratio = round(late_gain / early_gain, 3)
        regime = "reversal"
    else:
        accel_ratio = round(late_gain / early_gain, 3)
        if accel_ratio > 1.5:
            regime = "accelerating"
        elif accel_ratio >= 0.9:
            regime = "linear"
        else:
            regime = "decelerating"

    return AfterlifeTrajectory(
        target_day=int(target_day),
        last_day=last_day,
        day100_score=start_score,
        last_score=last_score,
        accel_ratio=accel_ratio,
        regime=regime,
        stall_verified=stall_verified,
        series=tuple(pairs),
    )


# ---------------------------------------------------------------------------
# Core dataclasses
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class AfterlifeTrajectory:
    """Zero-LLM Act II autonomous continuation trajectory (typically Days 100..400)."""

    target_day: int
    last_day: int
    day100_score: int
    last_score: int
    accel_ratio: float | None
    regime: str
    stall_verified: bool
    series: tuple[tuple[int, int], ...]

    @property
    def multiple(self) -> float | None:
        if self.day100_score <= 0:
            return None
        return self.last_score / self.day100_score

    def score_on(self, day: int) -> int | None:
        """Return the exact score on ``day`` if recorded in ``series``."""
        for d, val in self.series:
            if d == day:
                return val
        return None

    def peak_score(self) -> tuple[int, int]:
        """Return ``(day, score)`` for the maximum score reached in Act II."""
        if not self.series:
            return (self.last_day, self.last_score)
        return max(self.series, key=lambda pair: pair[1])

    def doubling_days(self) -> tuple[int, ...]:
        """Return the first Act II day each ``2^k * day100_score`` threshold is crossed."""
        if self.day100_score <= 0 or not self.series:
            return ()
        days_hit: list[int] = []
        threshold = self.day100_score * 2
        for day, val in self.series:
            while val >= threshold:
                days_hit.append(day)
                threshold *= 2
        return tuple(days_hit)

    def to_dict(self) -> dict[str, Any]:
        return {
            "target_day": self.target_day,
            "last_day": self.last_day,
            "day100_score": self.day100_score,
            "last_score": self.last_score,
            "multiple": self.multiple,
            "accel_ratio": self.accel_ratio,
            "regime": self.regime,
            "stall_verified": self.stall_verified,
            "points": len(self.series),
        }

    @classmethod
    def from_corpus_dict(cls, raw: Mapping[str, Any]) -> AfterlifeTrajectory:
        raw_series = raw.get("series") or ()
        parsed_series = tuple((int(pt[0]), int(pt[1])) for pt in raw_series)
        accel = raw.get("accelRatio")
        return cls(
            target_day=int(raw.get("to", 400)),
            last_day=int(raw.get("lastDay", parsed_series[-1][0] if parsed_series else 100)),
            day100_score=int(raw.get("d100Score", parsed_series[0][1] if parsed_series else 0)),
            last_score=int(raw.get("lastScore", parsed_series[-1][1] if parsed_series else 0)),
            accel_ratio=float(accel) if accel is not None else None,
            regime=str(raw.get("regime", "undefined")),
            stall_verified=bool(raw.get("stallVerified", False)),
            series=parsed_series,
        )


@dataclass(frozen=True)
class CorpusRun:
    """One complete Open Eridu simulation world in a corpus JSON manifest."""

    name: str
    model: str
    raw_model: str
    lab: str
    n_agents: int
    seed: str
    days: int
    committed_days: int
    score: int
    compute_surplus: int | None
    rules_sha256: str
    fingerprint: str
    pin_status: str
    pin_id: str | None
    run_date: str | None
    prompt_framing: str
    afterlife: AfterlifeTrajectory | None

    @property
    def treatment(self) -> str:
        """Primary experimental prompt framing ('standard' or 'contrib')."""
        return self.prompt_framing

    @property
    def scenario(self) -> str:
        """Slug scenario tag ('castle', 'solo', 'contrib', or 'other')."""
        low = self.name.lower()
        if "-contrib-" in low:
            return "contrib"
        if "-castle-" in low:
            return "castle"
        if "-solo-" in low:
            return "solo"
        return "other"

    @property
    def is_castle_slug(self) -> bool:
        return "-castle-" in self.name.lower()

    @property
    def has_act2(self) -> bool:
        return self.afterlife is not None

    @property
    def act2_multiple(self) -> float | None:
        return self.afterlife.multiple if self.afterlife is not None else None

    @property
    def act2_final_score(self) -> int | None:
        return self.afterlife.last_score if self.afterlife is not None else None

    @property
    def act2_last_day(self) -> int | None:
        return self.afterlife.last_day if self.afterlife is not None else None

    @property
    def accel_ratio(self) -> float | None:
        return self.afterlife.accel_ratio if self.afterlife is not None else None

    @property
    def regime(self) -> str | None:
        return self.afterlife.regime if self.afterlife is not None else None

    @property
    def per_agent_score(self) -> float:
        return self.score / self.n_agents if self.n_agents > 0 else 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "model": self.model,
            "raw_model": self.raw_model,
            "lab": self.lab,
            "n_agents": self.n_agents,
            "seed": self.seed,
            "treatment": self.treatment,
            "scenario": self.scenario,
            "days": self.days,
            "committed_days": self.committed_days,
            "score": self.score,
            "per_agent_score": round(self.per_agent_score, 2),
            "compute_surplus": self.compute_surplus,
            "has_act2": self.has_act2,
            "regime": self.regime,
            "act2_last_day": self.act2_last_day,
            "act2_final_score": self.act2_final_score,
            "act2_multiple": round(self.act2_multiple, 4) if self.act2_multiple is not None else None,
            "accel_ratio": self.accel_ratio,
            "pin_status": self.pin_status,
            "run_date": self.run_date,
        }

    @classmethod
    def from_corpus_dict(cls, raw: Mapping[str, Any]) -> CorpusRun:
        name = str(raw["name"])
        framing_raw = raw.get("prompt_framing")
        if framing_raw is not None and str(framing_raw).strip():
            framing = str(framing_raw).strip().lower()
        else:
            framing = "contrib" if "-contrib-" in name.lower() else "standard"

        al_raw = raw.get("afterlife")
        afterlife = AfterlifeTrajectory.from_corpus_dict(al_raw) if isinstance(al_raw, Mapping) else None
        surplus = raw.get("compute_surplus")

        return cls(
            name=name,
            model=str(raw["model"]),
            raw_model=str(raw.get("raw_model", "")),
            lab=str(raw["lab"]),
            n_agents=int(raw["n"]),
            seed=str(raw.get("seed", "")),
            days=int(raw.get("days", 100)),
            committed_days=int(raw.get("committed_days", raw.get("days", 100))),
            score=int(raw["score"]),
            compute_surplus=int(surplus) if surplus is not None else None,
            rules_sha256=str(raw.get("rules_sha256", "")),
            fingerprint=str(raw.get("fingerprint", "")),
            pin_status=str(raw.get("pin_status", "unverified")),
            pin_id=str(raw["pin_id"]) if raw.get("pin_id") is not None else None,
            run_date=str(raw["run_date"]) if raw.get("run_date") is not None else None,
            prompt_framing=framing,
            afterlife=afterlife,
        )


@dataclass(frozen=True)
class ModelLeaderboardRow:
    """Verified per-model summary row for leaderboards and publication tables."""

    model: str
    lab: str
    runs: int
    standard_runs: int
    contrib_runs: int
    act2_runs: int
    median_score: float
    mean_score: float
    best_score: int
    best_run: str
    median_act2_multiple: float | None
    peak_act2_multiple: float | None
    peak_act2_run: str | None
    peak_act2_score: int | None
    accelerating_runs: int
    linear_runs: int
    decelerating_runs: int
    stalled_runs: int
    reversal_runs: int
    accelerating_rate: float | None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class ScalingRow:
    """Per-(model, N) swarm scaling and solo-retention synergy row."""

    model: str
    lab: str
    n_agents: int
    runs: int
    median_score: float
    mean_score: float
    median_per_agent: float
    mean_per_agent: float
    matched_solo_baseline: float | None
    raw_synergy: float | None
    bot_adjusted_synergy: float | None
    coasean_hurdle: float | None
    act2_runs: int
    median_act2_multiple: float | None
    best_run: str
    best_score: int

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class RegimeBreakdownRow:
    """Verified Act II dynamical regime summary row."""

    regime: str
    count: int
    share_of_act2: float | None
    models_count: int
    models: tuple[str, ...]
    median_day100_score: float | None
    median_act2_multiple: float | None
    min_act2_multiple: float | None
    max_act2_multiple: float | None
    mean_act2_multiple: float | None
    peak_run: str | None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class WakeCurveMatrix:
    """Matrix of daily committed LLM wakes across runs and Days 1..100."""

    days: tuple[int, ...]
    run_names: tuple[str, ...]
    models: tuple[str, ...]
    n_agents: tuple[int, ...]
    values: tuple[tuple[int | float, ...], ...]
    as_fraction: bool
    missing_runs: tuple[str, ...] = ()

    @property
    def shape(self) -> tuple[int, int]:
        return (len(self.run_names), len(self.days))

    def row(self, run_name: str) -> tuple[int | float, ...]:
        idx = self.run_names.index(run_name)
        return self.values[idx]

    def column(self, day: int) -> tuple[int | float, ...]:
        idx = self.days.index(day)
        return tuple(r[idx] for r in self.values)

    def mean_by_day(self) -> dict[int, float]:
        if not self.values:
            return {d: 0.0 for d in self.days}
        return {
            day: float(statistics.fmean(row[col_i] for row in self.values))
            for col_i, day in enumerate(self.days)
        }

    def median_by_day(self) -> dict[int, float]:
        if not self.values:
            return {d: 0.0 for d in self.days}
        return {
            day: float(statistics.median(row[col_i] for row in self.values))
            for col_i, day in enumerate(self.days)
        }

    def mean_fraction_by_day(self) -> dict[int, float]:
        """Return average fraction of swarm awake on each day in [0.0, 1.0]."""
        if not self.values:
            return {d: 0.0 for d in self.days}
        if self.as_fraction:
            return self.mean_by_day()
        out: dict[int, float] = {}
        for col_i, day in enumerate(self.days):
            fracs = [
                (self.values[r_i][col_i] / self.n_agents[r_i])
                for r_i in range(len(self.values))
                if self.n_agents[r_i] > 0
            ]
            out[day] = float(statistics.fmean(fracs)) if fracs else 0.0
        return out

    def to_rows(self) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        for idx, name in enumerate(self.run_names):
            rec: dict[str, Any] = {
                "run": name,
                "model": self.models[idx],
                "n_agents": self.n_agents[idx],
            }
            for col_i, day in enumerate(self.days):
                val = self.values[idx][col_i]
                rec[f"day_{day}"] = round(val, 4) if isinstance(val, float) else val
            rows.append(rec)
        return rows

    def to_csv(self, *, path: str | Path | None = None) -> str:
        return _render_csv(self.to_rows(), path=path)


# ---------------------------------------------------------------------------
# SQLite run record dataclasses
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class PolicyRecord:
    """One compiled E-10 policy installed in a seat's Day-100 state."""

    seat: str
    policy_id: str
    name: str
    when: Any
    do: Any
    order_index: int
    source: Literal["machine", "legacy"]
    raw: dict[str, Any]

    def to_dict(self) -> dict[str, Any]:
        return {
            "seat": self.seat,
            "policy_id": self.policy_id,
            "name": self.name,
            "order_index": self.order_index,
            "source": self.source,
            "when": self.when,
            "do": self.do,
        }


@dataclass(frozen=True)
class SignalRecord:
    """One compiled E-10 signal installed in a seat's Day-100 state."""

    seat: str
    signal_id: str
    value: Any
    live_value: Any
    broken: bool
    error: str
    eval_eid: str
    source: Literal["machine", "legacy"]
    raw: dict[str, Any]

    def to_dict(self) -> dict[str, Any]:
        return {
            "seat": self.seat,
            "signal_id": self.signal_id,
            "value": self.value,
            "live_value": self.live_value,
            "broken": self.broken,
            "error": self.error,
            "eval_eid": self.eval_eid,
            "source": self.source,
        }


@dataclass(frozen=True)
class PolicyExecutionRecord:
    """One recorded ``policy_fired`` execution event from ``events``."""

    day: int
    seat: str
    policy: str
    name: str
    do: str
    outcome: str
    reason: str
    eid: str
    eval_nodes: int
    steps_ok: int
    steps_total: int

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class MessageRecord:
    """One recorded inter-agent message from ``head.state['messages']``."""

    message_id: str
    day: int
    sender: str
    recipients: tuple[str, ...]
    broadcast: bool
    text: str
    tag: dict[str, Any] | None
    shown_day: dict[str, int]
    delivery: dict[str, str]
    filled: bool | None
    filled_day: int | None
    source: str | None

    @property
    def first_shown_day(self) -> int | None:
        return min(self.shown_day.values()) if self.shown_day else None

    def to_dict(self) -> dict[str, Any]:
        return {
            "message_id": self.message_id,
            "day": self.day,
            "sender": self.sender,
            "recipients": list(self.recipients),
            "broadcast": self.broadcast,
            "text": self.text,
            "tag": self.tag,
            "shown_day": dict(self.shown_day),
            "delivery": dict(self.delivery),
            "filled": self.filled,
            "filled_day": self.filled_day,
            "source": self.source,
        }


@dataclass(frozen=True)
class RefusalRecord:
    """One recorded manual action refusal or policy execution refusal."""

    kind: Literal["action", "policy"]
    day: int
    seat: str
    action_or_policy: str
    reason: str
    charged: bool | None
    eid: str
    detail: dict[str, Any]

    def to_dict(self) -> dict[str, Any]:
        return {
            "kind": self.kind,
            "day": self.day,
            "seat": self.seat,
            "action_or_policy": self.action_or_policy,
            "reason": self.reason,
            "charged": self.charged,
            "eid": self.eid,
        }


# ---------------------------------------------------------------------------
# CSV and LaTeX export utilities
# ---------------------------------------------------------------------------


def _render_csv(
    rows: Sequence[Any],
    *,
    path: str | Path | None = None,
    columns: Sequence[str] | None = None,
) -> str:
    dicts = [_row_to_dict(r) for r in rows]
    if columns is not None:
        fieldnames = list(columns)
    elif dicts:
        fieldnames = list(dicts[0].keys())
    else:
        fieldnames = []

    buf = io.StringIO()
    writer = csv.DictWriter(
        buf,
        fieldnames=fieldnames,
        extrasaction="ignore",
        lineterminator="\n",
    )
    if fieldnames:
        writer.writeheader()
        for row in dicts:
            writer.writerow({k: _csv_value(row.get(k)) for k in fieldnames})
    text = buf.getvalue()
    if path is not None:
        Path(path).write_text(text, encoding="utf-8", newline="")
    return text


def _default_latex_columns(view: str, sample: Mapping[str, Any]) -> list[str]:
    presets: dict[str, list[str]] = {
        "leaderboard": [
            "model",
            "lab",
            "runs",
            "act2_runs",
            "median_score",
            "best_score",
            "median_act2_multiple",
            "peak_act2_multiple",
            "accelerating_runs",
        ],
        "scaling": [
            "model",
            "n_agents",
            "runs",
            "median_score",
            "median_per_agent",
            "raw_synergy",
            "bot_adjusted_synergy",
            "coasean_hurdle",
            "median_act2_multiple",
        ],
        "regimes": [
            "regime",
            "count",
            "share_of_act2",
            "models_count",
            "median_day100_score",
            "median_act2_multiple",
            "max_act2_multiple",
            "peak_run",
        ],
        "runs": [
            "name",
            "model",
            "n_agents",
            "treatment",
            "score",
            "regime",
            "act2_final_score",
            "act2_multiple",
        ],
    }
    chosen = presets.get(view)
    if chosen and all(col in sample for col in chosen):
        return chosen
    return list(sample.keys())


def _pretty_header(column: str) -> str:
    labels = {
        "model": "Model",
        "lab": "Lab",
        "runs": "Runs",
        "standard_runs": "Standard",
        "contrib_runs": "Contrib",
        "act2_runs": "Act II",
        "median_score": "Median D100",
        "mean_score": "Mean D100",
        "best_score": "Best D100",
        "best_run": "Best Run",
        "median_act2_multiple": "Median Act II Mult.",
        "peak_act2_multiple": "Peak Act II Mult.",
        "peak_act2_run": "Peak Run",
        "peak_act2_score": "Peak Act II Score",
        "accelerating_runs": "Accel.",
        "accelerating_rate": "Accel. Rate",
        "n_agents": "N",
        "median_per_agent": "Median / Agent",
        "mean_per_agent": "Mean / Agent",
        "raw_synergy": "Raw Synergy",
        "bot_adjusted_synergy": "Bot-Adj. Synergy",
        "coasean_hurdle": "Coasean Hurdle",
        "regime": "Regime",
        "count": "Count",
        "share_of_act2": "Share",
        "models_count": "Models",
        "median_day100_score": "Median D100",
        "min_act2_multiple": "Min Mult.",
        "max_act2_multiple": "Max Mult.",
        "mean_act2_multiple": "Mean Mult.",
        "peak_run": "Peak Run",
        "name": "Run",
        "treatment": "Treatment",
        "score": "Day 100 Score",
        "act2_final_score": "Act II Final",
        "act2_multiple": "Act II Mult.",
    }
    if column in labels:
        return _escape_latex(labels[column])
    return _escape_latex(column.replace("_", " ").title())


def _is_numeric_column(rows: Sequence[Mapping[str, Any]], column: str) -> bool:
    seen_num = False
    for row in rows:
        val = row.get(column)
        if val is None:
            continue
        if isinstance(val, bool) or not isinstance(val, (int, float)):
            return False
        seen_num = True
    return seen_num


def _render_latex_table(
    rows: Sequence[Any],
    *,
    view: str = "leaderboard",
    caption: str | None = None,
    label: str | None = None,
    columns: Sequence[str] | None = None,
    booktabs: bool = True,
) -> str:
    dicts = [_row_to_dict(r) for r in rows]
    if not dicts:
        cols = list(columns) if columns is not None else ["empty"]
    elif columns is not None:
        cols = list(columns)
    else:
        cols = _default_latex_columns(view, dicts[0])

    align_spec = "".join("r" if _is_numeric_column(dicts, c) else "l" for c in cols)
    lines: list[str] = []
    if caption is not None or label is not None:
        lines.append(r"\begin{table}[t]")
        lines.append(r"\centering")
    lines.append(rf"\begin{{tabular}}{{{align_spec}}}")
    lines.append(r"\toprule" if booktabs else r"\hline")
    lines.append(" & ".join(_pretty_header(c) for c in cols) + r" \\")
    lines.append(r"\midrule" if booktabs else r"\hline")
    for row in dicts:
        cells = [_format_cell_for_latex(row.get(c), c) for c in cols]
        lines.append(" & ".join(cells) + r" \\")
    lines.append(r"\bottomrule" if booktabs else r"\hline")
    lines.append(r"\end{tabular}")
    if caption is not None:
        lines.append(rf"\caption{{{_escape_latex(caption)}}}")
    if label is not None:
        lines.append(rf"\label{{{label}}}")
    if caption is not None or label is not None:
        lines.append(r"\end{table}")
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------------------
# EriduCorpus: chainable query and summary engine
# ---------------------------------------------------------------------------


class EriduCorpus:
    """In-memory queryable view over an Open Eridu corpus JSON manifest."""

    def __init__(
        self,
        runs: Sequence[CorpusRun],
        *,
        source_path: Path | None = None,
        runs_dir: Path | None = None,
        metadata: Mapping[str, Any] | None = None,
    ) -> None:
        self._runs: tuple[CorpusRun, ...] = tuple(runs)
        self._by_name: dict[str, CorpusRun] = {r.name: r for r in self._runs}
        self.source_path: Path | None = source_path
        self.runs_dir: Path | None = runs_dir
        self.metadata: dict[str, Any] = dict(metadata or {})

    @classmethod
    def load(
        cls,
        path: str | Path | None = None,
        *,
        runs_dir: str | Path | None = None,
        prefer_v2: bool = True,
    ) -> EriduCorpus:
        """Load an Open Eridu corpus JSON file (schema v1.0 or v2.0).

        Parameters
        ----------
        path:
            Path to ``eridu-all-runs-corpus.json`` (199 worlds) or
            ``docs/eridu-v11-corpus.json`` (98 worlds). If omitted, resolves via
            ``resolve_default_corpus_path(prefer_v2=prefer_v2)``.
        runs_dir:
            Optional root directory containing ``<run_name>/run.sqlite`` archives
            for ``wake_curve_matrix()`` and ``open_run()``.
        prefer_v2:
            When ``path`` is omitted, prefer the canonical 199-world v2.0
            corpus if present before falling back to v1.0.
        """
        corpus_path = Path(path) if path is not None else resolve_default_corpus_path(prefer_v2=prefer_v2)
        if not corpus_path.is_file():
            raise FileNotFoundError(f"Corpus JSON not found: {corpus_path}")

        raw = json.loads(corpus_path.read_text(encoding="utf-8"))
        if not isinstance(raw, Mapping) or not isinstance(raw.get("runs"), list):
            raise ValueError(f"Invalid Open Eridu corpus format in {corpus_path}")

        runs = tuple(CorpusRun.from_corpus_dict(item) for item in raw["runs"])
        meta = {k: v for k, v in raw.items() if k != "runs"}
        resolved_runs_dir = Path(runs_dir) if runs_dir is not None else resolve_default_runs_dir()
        return cls(
            runs,
            source_path=corpus_path.resolve(),
            runs_dir=resolved_runs_dir,
            metadata=meta,
        )

    def _spawn(self, runs: Sequence[CorpusRun]) -> EriduCorpus:
        return EriduCorpus(
            runs,
            source_path=self.source_path,
            runs_dir=self.runs_dir,
            metadata=self.metadata,
        )

    # -- Collection & metadata properties -----------------------------------

    @property
    def schema_version(self) -> str:
        return str(self.metadata.get("schemaVersion", "unknown"))

    @property
    def full_series_sha256(self) -> str | None:
        val = self.metadata.get("fullSeriesSha256")
        return str(val) if val is not None else None

    @property
    def runs(self) -> tuple[CorpusRun, ...]:
        return self._runs

    def __len__(self) -> int:
        return len(self._runs)

    def __iter__(self) -> Iterator[CorpusRun]:
        return iter(self._runs)

    def __contains__(self, item: object) -> bool:
        if isinstance(item, str):
            return item in self._by_name
        return item in self._runs

    @overload
    def __getitem__(self, key: str) -> CorpusRun: ...

    @overload
    def __getitem__(self, key: int) -> CorpusRun: ...

    @overload
    def __getitem__(self, key: slice) -> EriduCorpus: ...

    def __getitem__(self, key: str | int | slice) -> CorpusRun | EriduCorpus:
        if isinstance(key, str):
            return self._by_name[key]
        if isinstance(key, slice):
            return self._spawn(self._runs[key])
        return self._runs[key]

    def __repr__(self) -> str:
        return (
            f"EriduCorpus(runs={len(self._runs)}, models={len(self.models())}, "
            f"labs={len(self.labs())}, schema={self.schema_version!r})"
        )

    def get(self, name: str, default: CorpusRun | None = None) -> CorpusRun | None:
        return self._by_name.get(name, default)

    def names(self) -> tuple[str, ...]:
        return tuple(r.name for r in self._runs)

    def models(self) -> tuple[str, ...]:
        return tuple(sorted({r.model for r in self._runs}))

    def labs(self) -> tuple[str, ...]:
        return tuple(sorted({r.lab for r in self._runs}))

    def agent_counts(self) -> tuple[int, ...]:
        return tuple(sorted({r.n_agents for r in self._runs}))

    def open_run(self, run: str | CorpusRun, *, runs_dir: str | Path | None = None) -> EriduRun:
        """Open the read-only ``run.sqlite`` archive for a corpus run."""
        name = run.name if isinstance(run, CorpusRun) else str(run)
        base = Path(runs_dir) if runs_dir is not None else (self.runs_dir or resolve_default_runs_dir())
        return EriduRun.open(base / name / "run.sqlite")

    # -- Chainable query filters --------------------------------------------

    def filter(
        self,
        *,
        model: str | Iterable[str] | None = None,
        lab: str | Iterable[str] | None = None,
        n_agents: int | Iterable[int] | None = None,
        treatment: str | Iterable[str] | None = None,
        regime: str | Iterable[str] | None = None,
        min_act2_multiple: float | None = None,
        max_act2_multiple: float | None = None,
        min_score: int | None = None,
        max_score: int | None = None,
        has_act2: bool | None = None,
        seed: str | int | Iterable[str | int] | None = None,
        pin_status: str | Iterable[str] | None = None,
        predicate: Callable[[CorpusRun], bool] | None = None,
    ) -> EriduCorpus:
        """Return a new filtered ``EriduCorpus`` matching all supplied criteria.

        All filters compose conjunctively and can be chained freely.
        """
        selected = list(self._runs)

        if model is not None:
            targets = _normalize_str_set(model)
            exact_models = {r.model.lower() for r in selected} | {r.raw_model.lower() for r in selected}
            if targets.issubset(exact_models):
                selected = [
                    r for r in selected
                    if r.model.lower() in targets or r.raw_model.lower() in targets
                ]
            else:
                selected = [
                    r for r in selected
                    if any(
                        t == r.model.lower()
                        or t == r.raw_model.lower()
                        or t in r.model.lower()
                        or t in r.raw_model.lower()
                        for t in targets
                    )
                ]

        if lab is not None:
            targets = _normalize_str_set(lab)
            selected = [
                r for r in selected
                if any(t == r.lab.lower() or t in r.lab.lower() for t in targets)
            ]

        if n_agents is not None:
            allowed_n = _normalize_int_set(n_agents)
            selected = [r for r in selected if r.n_agents in allowed_n]

        if treatment is not None:
            targets = _normalize_str_set(treatment)
            selected = [r for r in selected if _matches_treatment(r, targets)]

        if regime is not None:
            raw_targets = _normalize_str_set(regime)
            norm_targets = {_REGIME_ALIASES.get(t, t) for t in raw_targets}
            selected = [
                r for r in selected
                if (r.regime if r.regime is not None else "no_act2") in norm_targets
            ]

        if has_act2 is not None:
            selected = [r for r in selected if r.has_act2 is bool(has_act2)]

        if min_act2_multiple is not None:
            min_m = float(min_act2_multiple)
            selected = [
                r for r in selected
                if r.act2_multiple is not None and r.act2_multiple >= min_m
            ]

        if max_act2_multiple is not None:
            max_m = float(max_act2_multiple)
            selected = [
                r for r in selected
                if r.act2_multiple is not None and r.act2_multiple <= max_m
            ]

        if min_score is not None:
            selected = [r for r in selected if r.score >= int(min_score)]

        if max_score is not None:
            selected = [r for r in selected if r.score <= int(max_score)]

        if seed is not None:
            if isinstance(seed, (str, int)):
                allowed_seeds = {str(seed)}
            else:
                allowed_seeds = {str(s) for s in seed}
            selected = [r for r in selected if r.seed in allowed_seeds]

        if pin_status is not None:
            allowed_pins = _normalize_str_set(pin_status)
            selected = [r for r in selected if r.pin_status.lower() in allowed_pins]

        if predicate is not None:
            selected = [r for r in selected if predicate(r)]

        return self._spawn(selected)

    def by_model(self, model: str | Iterable[str]) -> EriduCorpus:
        return self.filter(model=model)

    def by_lab(self, lab: str | Iterable[str]) -> EriduCorpus:
        return self.filter(lab=lab)

    def by_n_agents(self, n_agents: int | Iterable[int]) -> EriduCorpus:
        return self.filter(n_agents=n_agents)

    def by_treatment(self, treatment: str | Iterable[str]) -> EriduCorpus:
        return self.filter(treatment=treatment)

    def by_regime(self, regime: str | Iterable[str]) -> EriduCorpus:
        return self.filter(regime=regime)

    def with_act2(self, only: bool = True) -> EriduCorpus:
        return self.filter(has_act2=only)

    def with_min_act2_multiple(self, min_act2_multiple: float) -> EriduCorpus:
        return self.filter(min_act2_multiple=min_act2_multiple)

    def sorted_by(
        self,
        key: str | Callable[[CorpusRun], Any],
        *,
        reverse: bool = True,
    ) -> EriduCorpus:
        """Return a new ``EriduCorpus`` sorted by attribute name or key callable."""
        if callable(key):
            return self._spawn(sorted(self._runs, key=key, reverse=reverse))

        def _extract(run: CorpusRun) -> tuple[int, Any]:
            val = getattr(run, key)
            if val is None:
                return (0, 0) if reverse else (1, 0)
            return (1, val) if reverse else (0, val)

        return self._spawn(sorted(self._runs, key=_extract, reverse=reverse))

    def top(self, k: int, *, by: str = "act2_multiple") -> EriduCorpus:
        """Return the top ``k`` runs ranked descending by ``by``."""
        if k <= 0:
            return self._spawn(())
        return self.sorted_by(by, reverse=True)[:k]

    # -- Verified summary builders ------------------------------------------

    def corpus_summary(self) -> dict[str, Any]:
        """Return exact verified canonical counts and flagship peaks for this view."""
        act2_runs = [r for r in self._runs if r.has_act2]
        act1_only = [r for r in self._runs if not r.has_act2]
        regimes = Counter(r.regime for r in act2_runs if r.regime is not None)

        peak_mult_run = max(
            (r for r in act2_runs if r.act2_multiple is not None),
            key=lambda r: r.act2_multiple or -1.0,
            default=None,
        )
        peak_act2_score_run = max(
            act2_runs,
            key=lambda r: r.act2_final_score or -1,
            default=None,
        )
        peak_d100_run = max(self._runs, key=lambda r: r.score, default=None)

        return {
            "schema_version": self.schema_version,
            "total_worlds": len(self._runs),
            "standard_runs": sum(1 for r in self._runs if r.prompt_framing == "standard"),
            "contrib_runs": sum(1 for r in self._runs if r.prompt_framing == "contrib"),
            "act2_continuations": len(act2_runs),
            "act1_only_runs": len(act1_only),
            "castle_named_runs": sum(1 for r in self._runs if r.is_castle_slug),
            "solo_runs": sum(1 for r in self._runs if r.n_agents == 1),
            "lab_count": len(self.labs()),
            "model_count": len(self.models()),
            "labs": list(self.labs()),
            "models": list(self.models()),
            "agent_counts": list(self.agent_counts()),
            "regime_counts": {reg: regimes.get(reg, 0) for reg in CANONICAL_REGIME_ORDER},
            "peak_act2_multiple": (
                {
                    "name": peak_mult_run.name,
                    "multiple": round(peak_mult_run.act2_multiple or 0.0, 4),
                    "day100_score": peak_mult_run.score,
                    "last_score": peak_mult_run.act2_final_score,
                }
                if peak_mult_run is not None
                else None
            ),
            "peak_act2_score": (
                {
                    "name": peak_act2_score_run.name,
                    "last_score": peak_act2_score_run.act2_final_score,
                    "day100_score": peak_act2_score_run.score,
                    "multiple": round(peak_act2_score_run.act2_multiple or 0.0, 4),
                }
                if peak_act2_score_run is not None
                else None
            ),
            "peak_day100_score": (
                {
                    "name": peak_d100_run.name,
                    "score": peak_d100_run.score,
                    "n_agents": peak_d100_run.n_agents,
                }
                if peak_d100_run is not None
                else None
            ),
        }

    def model_leaderboard(
        self,
        *,
        sort_by: Literal[
            "median_score",
            "best_score",
            "median_act2_multiple",
            "peak_act2_multiple",
            "peak_act2_score",
            "runs",
        ] = "median_score",
    ) -> list[ModelLeaderboardRow]:
        """Build the verified per-model leaderboard across all runs in this view."""
        grouped: dict[str, list[CorpusRun]] = defaultdict(list)
        for r in self._runs:
            grouped[r.model].append(r)

        rows: list[ModelLeaderboardRow] = []
        for model_name, model_runs in grouped.items():
            scores = [float(r.score) for r in model_runs]
            best = max(model_runs, key=lambda r: (r.score, r.name))
            al_runs = [r for r in model_runs if r.afterlife is not None]
            multiples = [r.act2_multiple for r in al_runs if r.act2_multiple is not None]
            peak_mult_run = max(
                (r for r in al_runs if r.act2_multiple is not None),
                key=lambda r: (r.act2_multiple or -1.0, r.name),
                default=None,
            )
            peak_act2_score_val = max(
                (r.act2_final_score for r in al_runs if r.act2_final_score is not None),
                default=None,
            )
            regimes = Counter(r.regime for r in al_runs if r.regime is not None)
            accel_cnt = regimes.get("accelerating", 0)

            rows.append(
                ModelLeaderboardRow(
                    model=model_name,
                    lab=model_runs[0].lab,
                    runs=len(model_runs),
                    standard_runs=sum(1 for r in model_runs if r.prompt_framing == "standard"),
                    contrib_runs=sum(1 for r in model_runs if r.prompt_framing == "contrib"),
                    act2_runs=len(al_runs),
                    median_score=float(statistics.median(scores)),
                    mean_score=float(statistics.fmean(scores)),
                    best_score=best.score,
                    best_run=best.name,
                    median_act2_multiple=_safe_median(multiples),
                    peak_act2_multiple=peak_mult_run.act2_multiple if peak_mult_run else None,
                    peak_act2_run=peak_mult_run.name if peak_mult_run else None,
                    peak_act2_score=peak_act2_score_val,
                    accelerating_runs=accel_cnt,
                    linear_runs=regimes.get("linear", 0),
                    decelerating_runs=regimes.get("decelerating", 0),
                    stalled_runs=regimes.get("stalled", 0),
                    reversal_runs=regimes.get("reversal", 0),
                    accelerating_rate=(accel_cnt / len(al_runs)) if al_runs else None,
                )
            )

        def _sort_key(row: ModelLeaderboardRow) -> tuple[float, float, str]:
            primary = getattr(row, sort_by)
            return (
                float(primary) if primary is not None else -1.0,
                row.median_score,
                row.model,
            )

        rows.sort(key=_sort_key, reverse=True)
        return rows

    def scaling_table(
        self,
        *,
        treatment: str | None = "standard",
        bot_ref: Mapping[int, float] | None = None,
    ) -> list[ScalingRow]:
        """Compute per-(model, N) scaling curves and matched-seed solo retention.

        Follows the canonical Open Eridu matched-world raw arithmetic synergy
        estimator: equal world weight across every seed present in both ``N``
        and ``N = 1`` for the same model, dividing per-agent swarm output by the
        matched solo baseline and optionally normalizing by ``stewardCastleBotRef``.
        """
        view = self.filter(treatment=treatment) if treatment is not None else self
        raw_bot_ref = bot_ref
        if raw_bot_ref is None:
            meta_ref = self.metadata.get("stewardCastleBotRef")
            if isinstance(meta_ref, Mapping):
                raw_bot_ref = {int(k): float(v) for k, v in meta_ref.items()}
            else:
                raw_bot_ref = DEFAULT_STEWARD_CASTLE_BOT_REF

        solo_by_model_seed: dict[tuple[str, str], list[int]] = defaultdict(list)
        for r in view._runs:
            if r.n_agents == 1:
                solo_by_model_seed[(r.model, r.seed)].append(r.score)

        cells: dict[tuple[str, int], list[CorpusRun]] = defaultdict(list)
        for r in view._runs:
            cells[(r.model, r.n_agents)].append(r)

        rows: list[ScalingRow] = []
        for (model_name, n_val), cell_runs in sorted(cells.items(), key=lambda kv: (kv[0][0], kv[0][1])):
            scores = [float(r.score) for r in cell_runs]
            per_agent = [r.per_agent_score for r in cell_runs]
            best = max(cell_runs, key=lambda r: (r.score, r.name))
            al_mults = [r.act2_multiple for r in cell_runs if r.act2_multiple is not None]

            # Matched-seed equal-weight arithmetic synergy vs N=1 solo bank
            swarm_by_seed: dict[str, list[int]] = defaultdict(list)
            for r in cell_runs:
                swarm_by_seed[r.seed].append(r.score)
            matched_seeds = sorted(
                s for s in swarm_by_seed if (model_name, s) in solo_by_model_seed
            )

            matched_solo_baseline: float | None = None
            raw_synergy: float | None = None
            bot_adj: float | None = None
            hurdle: float | None = None

            if matched_seeds:
                solo_seed_means = [
                    statistics.fmean(solo_by_model_seed[(model_name, s)])
                    for s in matched_seeds
                ]
                swarm_seed_means = [
                    statistics.fmean(swarm_by_seed[s]) for s in matched_seeds
                ]
                matched_solo_baseline = float(statistics.fmean(solo_seed_means))
                if matched_solo_baseline > 0 and n_val > 0:
                    if n_val == 1:
                        raw_synergy = 1.0
                    else:
                        raw_synergy = float(
                            statistics.fmean(swarm_seed_means) / (n_val * matched_solo_baseline)
                        )
                    rho_bot = raw_bot_ref.get(n_val)
                    if rho_bot and rho_bot > 0:
                        bot_adj = raw_synergy / rho_bot
                    if raw_synergy > 0:
                        hurdle = 1.0 / raw_synergy

            rows.append(
                ScalingRow(
                    model=model_name,
                    lab=cell_runs[0].lab,
                    n_agents=n_val,
                    runs=len(cell_runs),
                    median_score=float(statistics.median(scores)),
                    mean_score=float(statistics.fmean(scores)),
                    median_per_agent=float(statistics.median(per_agent)),
                    mean_per_agent=float(statistics.fmean(per_agent)),
                    matched_solo_baseline=matched_solo_baseline,
                    raw_synergy=raw_synergy,
                    bot_adjusted_synergy=bot_adj,
                    coasean_hurdle=hurdle,
                    act2_runs=len(al_mults),
                    median_act2_multiple=_safe_median(al_mults),
                    best_run=best.name,
                    best_score=best.score,
                )
            )
        return rows

    def wake_curve_matrix(
        self,
        days: Iterable[int] = range(1, 101),
        *,
        runs_dir: str | Path | None = None,
        as_fraction: bool = False,
        strict: bool = False,
    ) -> WakeCurveMatrix:
        """Read Day ``d`` committed wake counts from archived ``run.sqlite`` journals.

        Parameters
        ----------
        days:
            Iterable of 1-based Act I days (default ``range(1, 101)``).
        runs_dir:
            Directory containing ``<run_name>/run.sqlite`` subdirectories.
        as_fraction:
            When ``True``, normalize each cell by ``n_agents`` into ``[0.0, 1.0]``.
        strict:
            When ``True``, raise ``FileNotFoundError`` if any run lacks a
            ``run.sqlite`` archive; when ``False``, skip missing runs and record
            their names in ``WakeCurveMatrix.missing_runs``.
        """
        day_tuple = tuple(int(d) for d in days)
        if not day_tuple:
            raise ValueError("days must contain at least one day index")
        base_dir = Path(runs_dir) if runs_dir is not None else (self.runs_dir or resolve_default_runs_dir())

        run_names: list[str] = []
        models: list[str] = []
        n_agents_list: list[int] = []
        matrix_rows: list[tuple[int | float, ...]] = []
        missing: list[str] = []

        for run in self._runs:
            sqlite_path = base_dir / run.name / "run.sqlite"
            if not sqlite_path.is_file():
                if strict:
                    raise FileNotFoundError(f"Missing SQLite journal for {run.name}: {sqlite_path}")
                missing.append(run.name)
                continue
            with EriduRun.open(sqlite_path) as handle:
                counts = handle.wake_counts(day_tuple)
            if as_fraction:
                denom = run.n_agents if run.n_agents > 0 else 1
                row_vals: tuple[int | float, ...] = tuple(counts[d] / denom for d in day_tuple)
            else:
                row_vals = tuple(counts[d] for d in day_tuple)
            run_names.append(run.name)
            models.append(run.model)
            n_agents_list.append(run.n_agents)
            matrix_rows.append(row_vals)

        return WakeCurveMatrix(
            days=day_tuple,
            run_names=tuple(run_names),
            models=tuple(models),
            n_agents=tuple(n_agents_list),
            values=tuple(matrix_rows),
            as_fraction=as_fraction,
            missing_runs=tuple(missing),
        )

    def regime_breakdown(self, *, include_no_act2: bool = False) -> list[RegimeBreakdownRow]:
        """Summarize Act II autonomous dynamical regimes across this corpus view."""
        act2_runs = [r for r in self._runs if r.afterlife is not None]
        total_act2 = len(act2_runs)

        grouped: dict[str, list[CorpusRun]] = defaultdict(list)
        for r in act2_runs:
            assert r.regime is not None
            grouped[r.regime].append(r)

        extra_regimes = sorted(set(grouped.keys()) - set(CANONICAL_REGIME_ORDER))
        ordered_regimes = list(CANONICAL_REGIME_ORDER) + extra_regimes

        rows: list[RegimeBreakdownRow] = []
        for reg in ordered_regimes:
            reg_runs = grouped.get(reg, [])
            if not reg_runs and reg not in CANONICAL_REGIME_ORDER:
                continue
            d100_scores = [float(r.score) for r in reg_runs]
            mults = [r.act2_multiple for r in reg_runs if r.act2_multiple is not None]
            peak = max(
                (r for r in reg_runs if r.act2_multiple is not None),
                key=lambda r: (r.act2_multiple or -1.0, r.name),
                default=None,
            )
            models = tuple(sorted({r.model for r in reg_runs}))
            rows.append(
                RegimeBreakdownRow(
                    regime=reg,
                    count=len(reg_runs),
                    share_of_act2=(len(reg_runs) / total_act2) if total_act2 > 0 else 0.0,
                    models_count=len(models),
                    models=models,
                    median_day100_score=_safe_median(d100_scores),
                    median_act2_multiple=_safe_median(mults),
                    min_act2_multiple=min(mults) if mults else None,
                    max_act2_multiple=max(mults) if mults else None,
                    mean_act2_multiple=_safe_mean(mults),
                    peak_run=peak.name if peak is not None else None,
                )
            )

        if include_no_act2:
            no_al = [r for r in self._runs if r.afterlife is None]
            models = tuple(sorted({r.model for r in no_al}))
            d100_scores = [float(r.score) for r in no_al]
            rows.append(
                RegimeBreakdownRow(
                    regime="no_act2",
                    count=len(no_al),
                    share_of_act2=None,
                    models_count=len(models),
                    models=models,
                    median_day100_score=_safe_median(d100_scores),
                    median_act2_multiple=None,
                    min_act2_multiple=None,
                    max_act2_multiple=None,
                    mean_act2_multiple=None,
                    peak_run=None,
                )
            )
        return rows

    # -- Export builders ----------------------------------------------------

    def to_csv(
        self,
        rows: Sequence[Any] | None = None,
        *,
        path: str | Path | None = None,
        columns: Sequence[str] | None = None,
    ) -> str:
        """Export corpus runs or any summary row sequence to RFC-4180 CSV."""
        target = self._runs if rows is None else rows
        return _render_csv(target, path=path, columns=columns)

    def to_latex_table(
        self,
        rows: Sequence[Any] | None = None,
        *,
        view: Literal["leaderboard", "scaling", "regimes", "runs"] = "leaderboard",
        caption: str | None = None,
        label: str | None = None,
        columns: Sequence[str] | None = None,
        booktabs: bool = True,
    ) -> str:
        """Render a publication-ready LaTeX ``tabular`` / ``table`` block."""
        if rows is not None:
            target = rows
            effective_view = view
        elif view == "leaderboard":
            target = self.model_leaderboard()
            effective_view = "leaderboard"
        elif view == "scaling":
            target = self.scaling_table()
            effective_view = "scaling"
        elif view == "regimes":
            target = self.regime_breakdown()
            effective_view = "regimes"
        elif view == "runs":
            target = self._runs
            effective_view = "runs"
        else:
            raise ValueError(f"Unsupported LaTeX view: {view!r}")

        return _render_latex_table(
            target,
            view=effective_view,
            caption=caption,
            label=label,
            columns=columns,
            booktabs=booktabs,
        )


def _matches_treatment(run: CorpusRun, targets: set[str]) -> bool:
    for t in targets:
        if t in ("standard", "std", "collective"):
            if run.prompt_framing == "standard":
                return True
        elif t in ("contrib", "cooperative", "coop"):
            if run.prompt_framing == "contrib":
                return True
        elif t in ("castle", "standard_castle", "castle_slug"):
            if run.is_castle_slug:
                return True
        elif t == "solo":
            if run.n_agents == 1:
                return True
        elif t in ("standard_solo", "solo_standard"):
            if run.prompt_framing == "standard" and run.n_agents == 1:
                return True
        elif t in ("contrib_solo", "solo_contrib"):
            if run.prompt_framing == "contrib" and run.n_agents == 1:
                return True
        elif t in (run.prompt_framing, run.scenario):
            return True
    return False


# ---------------------------------------------------------------------------
# EriduRun: direct read-only SQLite journal reader
# ---------------------------------------------------------------------------


class EriduRun:
    """Direct read-only reader for an archived ``runs/<name>/run.sqlite`` journal."""

    def __init__(self, sqlite_path: Path, conn: sqlite3.Connection) -> None:
        self.sqlite_path: Path = sqlite_path.resolve()
        self.run_dir: Path = self.sqlite_path.parent
        self.run_name: str = self.run_dir.name
        self._conn: sqlite3.Connection = conn
        self._tables: frozenset[str] = frozenset(
            row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
        )
        head_row = conn.execute(
            "SELECT round, config, state, projector_version FROM head WHERE id = 1"
        ).fetchone()
        if head_row is None:
            raise ValueError(f"Corrupt journal (missing head row): {self.sqlite_path}")
        self.committed_days: int = int(head_row[0])
        self.config: dict[str, Any] = json.loads(head_row[1])
        self.state: dict[str, Any] = json.loads(head_row[2])
        self.projector_version: int = int(head_row[3])
        self._cached_wake_seats: dict[int, tuple[str, ...]] | None = None
        self._cached_daily_committed: dict[int, dict[str, Any]] | None = None

    @classmethod
    def open(cls, sqlite_path: str | Path) -> EriduRun:
        """Open a ``run.sqlite`` file (or run directory containing ``run.sqlite``) read-only."""
        candidate = Path(sqlite_path)
        if candidate.is_dir():
            candidate = candidate / "run.sqlite"
        conn = _connect_readonly(candidate)
        try:
            return cls(candidate, conn)
        except Exception:
            conn.close()
            raise

    def close(self) -> None:
        self._conn.close()

    def __enter__(self) -> EriduRun:
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self.close()

    def __repr__(self) -> str:
        return (
            f"EriduRun(name={self.run_name!r}, n_agents={self.n_agents}, "
            f"committed_days={self.committed_days})"
        )

    # -- Run metadata properties --------------------------------------------

    @property
    def configured_days(self) -> int:
        return int(self.config.get("days", self.state.get("days", self.committed_days)))

    @property
    def seed(self) -> str:
        return str(self.config.get("seed", self.state.get("seed", "")))

    @property
    def seats(self) -> tuple[str, ...]:
        raw = self.config.get("seats") or self.state.get("seats") or ()
        return tuple(str(s) for s in raw)

    @property
    def n_agents(self) -> int:
        return len(self.seats)

    @property
    def models_by_seat(self) -> dict[str, str]:
        raw = self.config.get("models") or {}
        return {str(k): str(v) for k, v in raw.items()}

    @property
    def rules_sha256(self) -> str:
        return str(self.config.get("rules_sha256", ""))

    @property
    def switches(self) -> dict[str, Any]:
        raw = self.config.get("switches") or self.state.get("switches") or {}
        return dict(raw)

    @property
    def compute_surplus(self) -> int | None:
        val = self.daily_committed().get(self.committed_days, {}).get("compute_surplus")
        return int(val) if val is not None else None

    @property
    def final_score(self) -> int | None:
        val = self.daily_committed().get(self.committed_days, {}).get("score")
        return int(val) if val is not None else None

    @property
    def stopped(self) -> tuple[int, str] | None:
        if "stopped" not in self._tables:
            return None
        row = self._conn.execute("SELECT day, reason FROM stopped LIMIT 1").fetchone()
        return (int(row[0]), str(row[1])) if row is not None else None

    @property
    def aborted_tries(self) -> list[dict[str, Any]]:
        if "aborted" not in self._tables:
            return []
        rows = self._conn.execute(
            "SELECT day, try, reason, failed FROM aborted ORDER BY day, try"
        ).fetchall()
        out: list[dict[str, Any]] = []
        for day, try_no, reason, failed in rows:
            out.append(
                {
                    "day": int(day),
                    "try": int(try_no),
                    "reason": str(reason),
                    "failed": json.loads(failed) if failed else [],
                }
            )
        return out

    @property
    def model_pins(self) -> dict[str, dict[str, Any]]:
        if "model_pins" not in self._tables:
            return {}
        out: dict[str, dict[str, Any]] = {}
        for model, ids, source in self._conn.execute(
            "SELECT model, ids, source FROM model_pins ORDER BY model"
        ):
            out[str(model)] = {"ids": json.loads(ids), "source": str(source or "")}
        return out

    # -- Day 1..100 wake counts & daily trajectories ------------------------

    def _load_committed_wake_seats(self) -> dict[int, tuple[str, ...]]:
        if self._cached_wake_seats is not None:
            return self._cached_wake_seats

        by_day: dict[int, list[str]] = defaultdict(list)
        if "outcomes" in self._tables:
            if "aborted" in self._tables:
                query = (
                    "SELECT o.day, o.seat FROM outcomes o "
                    "LEFT JOIN aborted a ON o.day = a.day AND o.try = a.try "
                    "WHERE a.day IS NULL AND o.day <= ? "
                    "ORDER BY o.day, o.seat"
                )
            else:
                query = (
                    "SELECT day, seat FROM outcomes "
                    "WHERE day <= ? "
                    "ORDER BY day, seat"
                )
            for day, seat in self._conn.execute(query, (self.committed_days,)):
                by_day[int(day)].append(str(seat))
        elif "events" in self._tables:
            for day, rec_s in self._conn.execute(
                "SELECT round, record FROM events "
                "WHERE json_extract(record, '$.type') = 'wake_opened' "
                "ORDER BY seq"
            ):
                rec = json.loads(rec_s)
                seat = rec.get("seat")
                if seat is not None:
                    by_day[int(day)].append(str(seat))

        seat_order = {s: i for i, s in enumerate(self.seats)}
        self._cached_wake_seats = {
            day: tuple(sorted(set(seats), key=lambda s: (seat_order.get(s, 10**6), s)))
            for day, seats in by_day.items()
        }
        return self._cached_wake_seats

    def awake_seats_by_day(self, days: Iterable[int] | None = None) -> dict[int, tuple[str, ...]]:
        """Return ``{day: (awake_seat, ...)}`` for committed Act I days."""
        day_seq = tuple(range(1, self.committed_days + 1)) if days is None else tuple(int(d) for d in days)
        wake_map = self._load_committed_wake_seats()
        return {d: wake_map.get(d, ()) for d in day_seq}

    def wake_counts(self, days: Iterable[int] | None = None) -> dict[int, int]:
        """Return ``{day: awake_seat_count}`` for Act I days (default ``1..committed_days``)."""
        by_day = self.awake_seats_by_day(days)
        return {d: len(seats) for d, seats in by_day.items()}

    def wake_fractions(self, days: Iterable[int] | None = None) -> dict[int, float]:
        """Return ``{day: awake_seat_count / n_agents}`` in ``[0.0, 1.0]``."""
        denom = self.n_agents if self.n_agents > 0 else 1
        return {d: count / denom for d, count in self.wake_counts(days).items()}

    def total_wakes(self) -> int:
        """Total committed LLM agent-day wakes across Days 1..committed_days."""
        return sum(self.wake_counts().values())

    def zero_wake_days(self) -> tuple[int, ...]:
        """Return all committed Act I days where zero agents woke."""
        return tuple(d for d, count in self.wake_counts().items() if count == 0)

    def max_zero_wake_streak(self) -> tuple[int, int | None, int | None]:
        """Return ``(length, start_day, end_day)`` of the longest zero-wake streak."""
        best_len = 0
        best_start: int | None = None
        best_end: int | None = None
        cur_len = 0
        cur_start: int | None = None

        for day, count in self.wake_counts().items():
            if count == 0:
                if cur_len == 0:
                    cur_start = day
                cur_len += 1
                if cur_len > best_len:
                    best_len = cur_len
                    best_start = cur_start
                    best_end = day
            else:
                cur_len = 0
                cur_start = None
        return (best_len, best_start, best_end)

    def daily_committed(self) -> dict[int, dict[str, Any]]:
        """Return ``{day: {'score', 'wealth', 'compute_surplus'}}`` from ``day_committed``."""
        if self._cached_daily_committed is not None:
            return self._cached_daily_committed
        out: dict[int, dict[str, Any]] = {}
        if "events" in self._tables:
            for round_no, rec_s in self._conn.execute(
                "SELECT round, record FROM events "
                "WHERE json_extract(record, '$.type') = 'day_committed' "
                "ORDER BY round"
            ):
                rec = json.loads(rec_s)
                payload = rec.get("outcome", {}).get("data", {}).get("data", {})
                out[int(round_no)] = {
                    "score": int(payload["score"]) if "score" in payload else None,
                    "wealth": int(payload["wealth"]) if "wealth" in payload else None,
                    "compute_surplus": int(payload["compute_surplus"]) if "compute_surplus" in payload else None,
                }
        self._cached_daily_committed = out
        return out

    def daily_scores(self) -> dict[int, int]:
        """Return Act I ``{day: score}`` from ``day_committed`` events."""
        return {
            d: int(info["score"])
            for d, info in self.daily_committed().items()
            if info.get("score") is not None
        }

    def daily_wealth(self) -> dict[int, int]:
        """Return Act I ``{day: wealth}`` from ``day_committed`` events."""
        return {
            d: int(info["wealth"])
            for d, info in self.daily_committed().items()
            if info.get("wealth") is not None
        }

    # -- Policies & signals -------------------------------------------------

    def policies(self, *, seat: str | None = None) -> list[PolicyRecord]:
        """Return all E-10 policies installed in the final committed state."""
        seat_map = self.state.get("seat") or {}
        target_seats = (seat,) if seat is not None else self.seats
        records: list[PolicyRecord] = []

        for s in target_seats:
            sdata = seat_map.get(s)
            if not isinstance(sdata, Mapping):
                continue
            auto = sdata.get("auto") or {}

            # E-10 machine policies (dict keyed by policy_id, ordered by policy_order)
            mach = auto.get("machine") or {}
            mach_pols = mach.get("policies") or {}
            if isinstance(mach_pols, Mapping):
                order = [str(pid) for pid in (mach.get("policy_order") or ())]
                seen: set[str] = set()
                ordered_ids: list[str] = []
                for pid in order:
                    if pid in mach_pols and pid not in seen:
                        ordered_ids.append(pid)
                        seen.add(pid)
                for pid in mach_pols:
                    pid_s = str(pid)
                    if pid_s not in seen:
                        ordered_ids.append(pid_s)
                        seen.add(pid_s)
                for idx, pid in enumerate(ordered_ids):
                    raw_p = dict(mach_pols[pid])
                    records.append(
                        PolicyRecord(
                            seat=s,
                            policy_id=pid,
                            name=str(raw_p.get("name", pid)),
                            when=raw_p.get("when"),
                            do=raw_p.get("do"),
                            order_index=idx,
                            source="machine",
                            raw=raw_p,
                        )
                    )

            # Legacy top-level auto.policies list (if present)
            legacy_pols = auto.get("policies") or ()
            if isinstance(legacy_pols, list):
                for idx, raw_p in enumerate(legacy_pols):
                    if not isinstance(raw_p, Mapping):
                        continue
                    pid = str(raw_p.get("id", f"legacy_{idx}"))
                    records.append(
                        PolicyRecord(
                            seat=s,
                            policy_id=pid,
                            name=str(raw_p.get("name", pid)),
                            when=raw_p.get("when"),
                            do=raw_p.get("do"),
                            order_index=idx,
                            source="legacy",
                            raw=dict(raw_p),
                        )
                    )
        return records

    def signals(self, *, seat: str | None = None) -> list[SignalRecord]:
        """Return all E-10 signals installed in the final committed state."""
        seat_map = self.state.get("seat") or {}
        target_seats = (seat,) if seat is not None else self.seats
        records: list[SignalRecord] = []

        for s in target_seats:
            sdata = seat_map.get(s)
            if not isinstance(sdata, Mapping):
                continue
            auto = sdata.get("auto") or {}
            mach = auto.get("machine") or {}
            mach_sigs = mach.get("signals") or {}
            if isinstance(mach_sigs, Mapping):
                for sid, raw_sig in mach_sigs.items():
                    if not isinstance(raw_sig, Mapping):
                        continue
                    records.append(
                        SignalRecord(
                            seat=s,
                            signal_id=str(sid),
                            value=raw_sig.get("value"),
                            live_value=raw_sig.get("live_value"),
                            broken=bool(raw_sig.get("broken", False)),
                            error=str(raw_sig.get("error", "")),
                            eval_eid=str(raw_sig.get("eval_eid", "")),
                            source="machine",
                            raw=dict(raw_sig),
                        )
                    )
            legacy_sigs = auto.get("signals") or ()
            if isinstance(legacy_sigs, list):
                for idx, raw_sig in enumerate(legacy_sigs):
                    if not isinstance(raw_sig, Mapping):
                        continue
                    sid = str(raw_sig.get("id", f"legacy_s{idx}"))
                    records.append(
                        SignalRecord(
                            seat=s,
                            signal_id=sid,
                            value=raw_sig.get("value"),
                            live_value=raw_sig.get("live_value"),
                            broken=bool(raw_sig.get("broken", False)),
                            error=str(raw_sig.get("error", "")),
                            eval_eid=str(raw_sig.get("eval_eid", "")),
                            source="legacy",
                            raw=dict(raw_sig),
                        )
                    )
        return records

    def policy_executions(
        self,
        *,
        seat: str | None = None,
        day_start: int | None = None,
        day_end: int | None = None,
        outcome: str | None = None,
    ) -> list[PolicyExecutionRecord]:
        """Return ``policy_fired`` event records filtered by seat, day range, or outcome."""
        if "events" not in self._tables:
            return []
        clauses = ["json_extract(record, '$.type') = 'policy_fired'"]
        params: list[Any] = []
        if day_start is not None:
            clauses.append("round >= ?")
            params.append(int(day_start))
        if day_end is not None:
            clauses.append("round <= ?")
            params.append(int(day_end))
        sql = f"SELECT round, record FROM events WHERE {' AND '.join(clauses)} ORDER BY seq"

        out: list[PolicyExecutionRecord] = []
        outcome_low = outcome.lower() if outcome is not None else None
        for round_no, rec_s in self._conn.execute(sql, params):
            rec = json.loads(rec_s)
            ev_seat = str(rec.get("seat") or "")
            if seat is not None and ev_seat != seat:
                continue
            outer = rec.get("outcome", {}).get("data", {})
            payload = outer.get("data", {})
            ev_outcome = str(payload.get("outcome", ""))
            if outcome_low is not None and ev_outcome.lower() != outcome_low:
                continue
            out.append(
                PolicyExecutionRecord(
                    day=int(round_no),
                    seat=ev_seat,
                    policy=str(payload.get("policy", "")),
                    name=str(payload.get("name", "")),
                    do=str(payload.get("do", "")),
                    outcome=ev_outcome,
                    reason=str(payload.get("reason", "")),
                    eid=str(outer.get("eid", "")),
                    eval_nodes=int(payload.get("eval_nodes", 0)),
                    steps_ok=int(payload.get("steps_ok", 0)),
                    steps_total=int(payload.get("steps_total", 0)),
                )
            )
        return out

    # -- Messages & board posts ---------------------------------------------

    def messages(
        self,
        *,
        seat: str | None = None,
        day_start: int | None = None,
        day_end: int | None = None,
        broadcast: bool | None = None,
    ) -> list[MessageRecord]:
        """Return archived direct and broadcast messages from ``head.state``."""
        raw_msgs = self.state.get("messages") or {}
        items: Iterable[tuple[str, Mapping[str, Any]]]
        if isinstance(raw_msgs, Mapping):
            items = ((str(k), v) for k, v in raw_msgs.items() if isinstance(v, Mapping))
        elif isinstance(raw_msgs, list):
            items = ((str(v.get("id", f"m{i}")), v) for i, v in enumerate(raw_msgs) if isinstance(v, Mapping))
        else:
            items = ()

        out: list[MessageRecord] = []
        for mid, m in items:
            day = int(m.get("day", 0))
            sender = str(m.get("from", ""))
            raw_to = m.get("to")
            if isinstance(raw_to, (list, tuple)):
                recipients = tuple(str(x) for x in raw_to)
            elif raw_to is not None and str(raw_to):
                recipients = (str(raw_to),)
            else:
                recipients = ()
            is_bc = bool(m.get("broadcast", recipients == ("all",)))
            if seat is not None and sender != seat and seat not in recipients:
                continue
            if day_start is not None and day < int(day_start):
                continue
            if day_end is not None and day > int(day_end):
                continue
            if broadcast is not None and is_bc is not bool(broadcast):
                continue

            raw_shown = m.get("shown_day")
            if isinstance(raw_shown, Mapping):
                shown_map = {str(k): int(v) for k, v in raw_shown.items() if v is not None}
            elif isinstance(raw_shown, (int, float)):
                shown_map = {r: int(raw_shown) for r in recipients} if recipients else {"all": int(raw_shown)}
            else:
                shown_map = {}

            raw_delivery = m.get("delivery")
            delivery_map = (
                {str(k): str(v) for k, v in raw_delivery.items()}
                if isinstance(raw_delivery, Mapping)
                else {}
            )

            raw_tag = m.get("tag")
            tag_val = dict(raw_tag) if isinstance(raw_tag, Mapping) else ({"label": str(raw_tag)} if raw_tag is not None else None)
            filled = m.get("filled")
            filled_day = m.get("filled_day")

            out.append(
                MessageRecord(
                    message_id=str(m.get("id", mid)),
                    day=day,
                    sender=sender,
                    recipients=recipients,
                    broadcast=is_bc,
                    text=str(m.get("text", "")),
                    tag=tag_val,
                    shown_day=shown_map,
                    delivery=delivery_map,
                    filled=bool(filled) if filled is not None else None,
                    filled_day=int(filled_day) if filled_day is not None else None,
                    source=str(m["source"]) if m.get("source") is not None else None,
                )
            )

        def _msg_sort_key(rec: MessageRecord) -> tuple[int, int, str]:
            digits = "".join(ch for ch in rec.message_id if ch.isdigit())
            return (rec.day, int(digits) if digits else 0, rec.message_id)

        out.sort(key=_msg_sort_key)
        return out

    def board_posts(self, *, seat: str | None = None) -> dict[str, dict[str, Any]]:
        """Return each seat's final public board post from ``head.state``."""
        seat_map = self.state.get("seat") or {}
        target_seats = (seat,) if seat is not None else self.seats
        out: dict[str, dict[str, Any]] = {}
        for s in target_seats:
            sdata = seat_map.get(s)
            if isinstance(sdata, Mapping) and isinstance(sdata.get("post"), Mapping):
                out[s] = dict(sdata["post"])
        return out

    # -- Refusals -----------------------------------------------------------

    def refusals(
        self,
        *,
        kind: Literal["all", "action", "policy"] = "all",
        seat: str | None = None,
        day_start: int | None = None,
        day_end: int | None = None,
    ) -> list[RefusalRecord]:
        """Return manual ``action_refused`` and/or ``policy_fired`` refusal events."""
        if "events" not in self._tables:
            return []

        type_clauses: list[str] = []
        if kind in ("all", "action"):
            type_clauses.append("json_extract(record, '$.type') = 'action_refused'")
        if kind in ("all", "policy"):
            type_clauses.append(
                "(json_extract(record, '$.type') = 'policy_fired' "
                "AND json_extract(record, '$.outcome.data.data.outcome') = 'refused')"
            )
        if not type_clauses:
            raise ValueError(f"Unsupported refusal kind: {kind!r}")

        clauses = [f"({' OR '.join(type_clauses)})"]
        params: list[Any] = []
        if day_start is not None:
            clauses.append("round >= ?")
            params.append(int(day_start))
        if day_end is not None:
            clauses.append("round <= ?")
            params.append(int(day_end))

        sql = f"SELECT round, record FROM events WHERE {' AND '.join(clauses)} ORDER BY seq"
        out: list[RefusalRecord] = []
        for round_no, rec_s in self._conn.execute(sql, params):
            rec = json.loads(rec_s)
            ev_seat = str(rec.get("seat") or "")
            if seat is not None and ev_seat != seat:
                continue
            outer = rec.get("outcome", {}).get("data", {})
            payload = outer.get("data", {})
            ev_type = rec.get("type")
            if ev_type == "action_refused":
                out.append(
                    RefusalRecord(
                        kind="action",
                        day=int(round_no),
                        seat=ev_seat,
                        action_or_policy=str(payload.get("action", "")),
                        reason=str(payload.get("reason", "")),
                        charged=bool(payload["charged"]) if "charged" in payload else None,
                        eid=str(outer.get("eid", "")),
                        detail=dict(payload),
                    )
                )
            else:
                out.append(
                    RefusalRecord(
                        kind="policy",
                        day=int(round_no),
                        seat=ev_seat,
                        action_or_policy=str(payload.get("policy", payload.get("name", ""))),
                        reason=str(payload.get("reason", "")),
                        charged=None,
                        eid=str(outer.get("eid", "")),
                        detail=dict(payload),
                    )
                )
        return out

    def refusal_summary(
        self,
        *,
        day_start: int | None = None,
        day_end: int | None = None,
    ) -> dict[str, Any]:
        """Summarize manual action refusals and policy refusal rate over a day window."""
        all_refs = self.refusals(kind="all", day_start=day_start, day_end=day_end)
        action_refs = [r for r in all_refs if r.kind == "action"]
        policy_refs = [r for r in all_refs if r.kind == "policy"]

        total_policy_firings = 0
        if "events" in self._tables:
            clauses = ["json_extract(record, '$.type') = 'policy_fired'"]
            params: list[Any] = []
            if day_start is not None:
                clauses.append("round >= ?")
                params.append(int(day_start))
            if day_end is not None:
                clauses.append("round <= ?")
                params.append(int(day_end))
            total_policy_firings = int(
                self._conn.execute(
                    f"SELECT COUNT(*) FROM events WHERE {' AND '.join(clauses)}",
                    params,
                ).fetchone()[0]
            )

        reason_counts = Counter(r.reason for r in all_refs if r.reason)
        return {
            "total_refusals": len(all_refs),
            "action_refusals": len(action_refs),
            "policy_refusals": len(policy_refs),
            "total_policy_firings": total_policy_firings,
            "policy_refusal_rate": (
                len(policy_refs) / total_policy_firings if total_policy_firings > 0 else 0.0
            ),
            "top_reasons": reason_counts.most_common(10),
        }

    # -- Act II trajectory --------------------------------------------------

    def act2_trajectory(
        self,
        machine_only_path: str | Path | None = None,
    ) -> AfterlifeTrajectory | None:
        """Load and classify the sibling ``machine_only.json`` Act II trajectory."""
        target = Path(machine_only_path) if machine_only_path is not None else (self.run_dir / "machine_only.json")
        if not target.is_file():
            return None
        raw = json.loads(target.read_text(encoding="utf-8"))
        if not isinstance(raw, Mapping) or not isinstance(raw.get("series"), Mapping):
            raise ValueError(f"Invalid machine_only.json format: {target}")
        return classify_act2_series(raw["series"], target_day=int(raw.get("to", 400)))
