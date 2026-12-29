"""Regression & parity tests for v13 Rust Act II engine port, machine_only_fast, cw/* ports,
and orchestrator upgrades in Eridu-e11."""

from __future__ import annotations

import hashlib
import json
import os
import py_compile
import sqlite3
import sys
import threading
import time
from contextlib import closing
from pathlib import Path
from unittest import mock

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from eridu import audit as AU, bots as B, engine as E, extend as X, runner as RN
from tools import live_swap as LS
from tools import machine_only_fast as MOF
from tools import opus_grid_overnight as OGO
from tools.engines import act2_api
from tools.run_game import PRESETS

EXPECTED_CASTLE_FP = "bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350"
TRUSTED_MACHINE_ONLY_LF_SHA256 = "2a9ea300db81ea202bd52f119b5dd1d219c7997eb0464782903a317159361244"


def _state_hash(state: dict) -> str:
    return hashlib.sha256(json.dumps(state, sort_keys=True).encode("utf-8")).hexdigest()


def test_pinned_files_and_orjson_intact():
    try:
        import orjson  # optional acceleration dependency
        assert orjson.loads(orjson.dumps({"ok": 1})) == {"ok": 1}
    except ImportError:
        pass
    assert AU.fingerprint(PRESETS["castle"]) == EXPECTED_CASTLE_FP
    mo_bytes = (REPO_ROOT / "tools" / "machine_only.py").read_bytes().replace(b"\r\n", b"\n")
    assert hashlib.sha256(mo_bytes).hexdigest() == TRUSTED_MACHINE_ONLY_LF_SHA256


@pytest.fixture(scope="module")
def mini_castle_run(tmp_path_factory):
    run = tmp_path_factory.mktemp("act2") / "castle-n3"
    run.mkdir()
    seats = ["Agent-1", "Agent-2", "Agent-3"]
    RN.play(
        run / "run.sqlite",
        seats,
        "parity-seed-1",
        {s: B.Steward(s) for s in seats},
        days=8,
        switches=PRESETS["castle"],
    )
    return run


def test_act2_api_three_arms_parity_with_and_without_ceiling(mini_castle_run):
    st = MOF.last_state(mini_castle_run)
    before = _state_hash(st)
    kfs = frozenset({12, 20})

    arms = ["python", "fast_sim"]
    if act2_api.rust_available():
        arms.append("rust")

    # 1. With ceiling stop
    res_by_arm = {}
    for arm in arms:
        got_kfs = {}
        res = act2_api.continue_days(
            st,
            25,
            on_day=lambda d, sc, ks, g=got_kfs: g.__setitem__(d, _state_hash(ks)) if ks else None,
            keyframes=kfs,
            engine=arm,
            check_ceiling=True,
            emit_final=True,
        )
        res_by_arm[arm] = (res, got_kfs)

    assert _state_hash(st) == before
    py_res, py_kfs = res_by_arm["python"]
    for arm in arms[1:]:
        r, g = res_by_arm[arm]
        assert r["series"] == py_res["series"]
        assert r["stopped_at_ceiling"] == py_res["stopped_at_ceiling"]
        assert g == py_kfs
        assert _state_hash(r["final_state"]) == _state_hash(py_res["final_state"])

    # 2. Without ceiling stop (`check_ceiling=False`)
    py_ns = act2_api.continue_days(st, 25, engine="python", check_ceiling=False, emit_final=True)
    assert max(py_ns["series"]) == 25
    assert py_ns["stopped_at_ceiling"] is False
    for arm in arms[1:]:
        r = act2_api.continue_days(st, 25, engine=arm, check_ceiling=False, emit_final=True)
        assert r["series"] == py_ns["series"]
        assert r["stopped_at_ceiling"] is False
        assert _state_hash(r["final_state"]) == _state_hash(py_ns["final_state"])


def test_machine_only_fast_checkpoint_and_default_parity(mini_castle_run):
    fast_meta = MOF.continue_alone_with_meta(mini_castle_run, 25, engine="auto", checkpoint_secs=0)
    ckpt_meta = MOF.continue_alone_with_meta(mini_castle_run, 25, engine="auto", checkpoint_secs=1e-9)
    assert ckpt_meta["engine_id"] == "fastsim-py-v11.1-checkpoint"
    assert ckpt_meta["series"] == fast_meta["series"]
    assert not (mini_castle_run / MOF.CHECKPOINT).exists()


def test_score_curves_fast_reader(tmp_path, monkeypatch):
    pytest.importorskip("matplotlib")
    sys.path.insert(0, str(REPO_ROOT / "tools"))
    import score_curves as SC

    run = tmp_path / "r"
    obs = run / "export" / "observer"
    (obs / "snapshots").mkdir(parents=True)
    (obs / "aggregates").mkdir()
    scores = {0: 0, 1: 12, 2: 340, 3: 5000}
    for d, sc in scores.items():
        (obs / "snapshots" / f"day-{d:03d}.json").write_text(json.dumps({"day": d, "score": sc}), encoding="utf-8")
    (obs / "aggregates" / "daily_summary.json").write_text(
        json.dumps({"days": [{"day": d, "score": sc} for d, sc in scores.items() if d != 0]}),
        encoding="utf-8",
    )
    (obs / "run_manifest.json").write_text(
        json.dumps({"seed": "7", "seats": ["Agent-1", "Agent-2", "Agent-3"]}),
        encoding="utf-8",
    )

    calls = []
    orig = SC._snapshot_score
    monkeypatch.setattr(SC, "_snapshot_score", lambda p: calls.append(Path(p).name) or orig(p))
    assert SC.played(run) == scores
    assert calls == ["day-000.json"]

    SC._seed_and_seats.cache_clear()
    monkeypatch.setattr(SC, "config_of", lambda r: pytest.fail("should not open sqlite"))
    assert (SC.seed_of(run), SC.seats_of(run)) == ("7", 3)


def test_live_swap_move_and_fallback(tmp_path):
    src = tmp_path / "stage" / "observer"
    (src / "snapshots").mkdir(parents=True)
    (src / "snapshots" / "day-001.json").write_text('{"score": 1}', encoding="utf-8")
    out = tmp_path / "run" / "live"
    out.parent.mkdir()
    LS.swap(src, out, move=True)
    assert not src.exists()
    assert (out / "observer" / "snapshots" / "day-001.json").read_text(encoding="utf-8") == '{"score": 1}'


def test_opus_grid_adaptive_poll_atomic_write_and_cleanup(tmp_path):
    assert OGO.poll_interval({"session_pct": 20, "week_all_pct": 10}, 95.0) == OGO.FAR_POLL_SEC
    assert OGO.poll_interval({"session_pct": 80, "week_all_pct": 10}, 95.0) == OGO.NEAR_POLL_SEC
    assert OGO.poll_interval({"session_pct": 88, "week_all_pct": 10}, 95.0) == OGO.ACTIVE_POLL_SEC

    p = tmp_path / "state.json"
    real = OGO.os.replace
    attempts = []

    def flaky(s, d):
        attempts.append(1)
        if len(attempts) < 3:
            raise PermissionError(5, "locked")
        return real(s, d)

    with mock.patch.object(OGO.os, "replace", side_effect=flaky), mock.patch.object(OGO.time, "sleep"):
        OGO._atomic_write_json(p, {"x": 1})
    assert json.loads(p.read_text(encoding="utf-8")) == {"x": 1}
    assert len(attempts) == 3

    leaked = tmp_path / "proj" / "C--Temp-eridu-usage-abcd1234"
    leaked.mkdir(parents=True)
    (leaked / "sess.jsonl").write_text("{}\n", encoding="utf-8")
    keep = tmp_path / "proj" / "C--Temp-eridu-usage-deadbeef"
    keep.mkdir(parents=True)
    (keep / "notes.txt").write_text("keep", encoding="utf-8")
    found, size = OGO.cleanup_usage_project_dirs(apply=False, projects=tmp_path / "proj")
    assert found == [leaked] and size > 0 and leaked.exists()
    found2, _ = OGO.cleanup_usage_project_dirs(apply=True, projects=tmp_path / "proj")
    assert found2 == [leaked] and not leaked.exists() and keep.exists()


def test_analyze_authority_act2_score_parity(mini_castle_run):
    auth_dir = REPO_ROOT / "research-runs" / "authority-and-hierarchies"
    sys.path.insert(0, str(auth_dir))
    import analyze_authority as AA

    st = MOF.last_state(mini_castle_run)
    # Canonical pure-Python reference without early stop
    ref = json.loads(json.dumps(st))
    X.apply(ref, {"to_days": 22, "at_day": ref["day"], "traders": X.extra_traders(ref, 1, 22)})
    while ref["day"] < 22:
        opened = E.open_day(ref)
        ref, _ = E.resolve_day(opened, {s: {} for s in opened["today"]["awake"]})
    assert AA.act2_score(st, 22) == E.score(ref)


def test_all_upgraded_orchestrators_compile_and_route_fast():
    orchestrators = [
        "tools/opus_grid_overnight.py",
        "tools/claude_contrib_overnight.py",
        "tools/agy_contrib_overnight.py",
        "tools/codex_contrib_overnight.py",
        "tools/astra63_contrib_scaling.py",
        "tools/opus56_holiday_burn.py",
        "tools/opus56_singular_grid.py",
        "tools/helium_grid_overnight.py",
        "tools/run_policy_only_with_claude_guard.py",
        "tools/machine_only_fast.py",
        "tools/engines/act2_api.py",
        "tools/live_swap.py",
        "tools/live_export.py",
        "tools/score_curves.py",
    ]
    checked = 0
    for rel in orchestrators:
        p = REPO_ROOT / rel
        if not p.exists():
            continue
        checked += 1
        py_compile.compile(str(p), doraise=True)
        if rel not in ("tools/engines/act2_api.py", "tools/live_swap.py", "tools/live_export.py", "tools/machine_only_fast.py", "tools/score_curves.py"):
            txt = p.read_text(encoding="utf-8")
            assert "machine_only_fast.py" in txt, f"{rel} does not route to machine_only_fast.py"
            assert '"machine_only.py"' not in txt, f"{rel} still invokes legacy machine_only.py"
    assert checked >= 8
