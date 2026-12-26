"""Comprehensive parity & regression tests for Project ERiDU v13 engines (Lead 2).

Covers:
  - Canonical castle fingerprint preservation (`eridu/` untouched)
  - `tools.engines.act2_api.continue_days` across all 3 arms (`python`, `fast_sim`, `rust`)
  - Per-day sorted-JSON SHA-256 state hash parity & exact score parity against canonical `eridu.engine`
  - Ceiling-stop parity (`neon-solo-01-b` Day 100 -> Day 139), keyframe callbacks, input immutability
  - Native Rust VM (`vm_fuzz`) adversarial expression parity vs `eridu.machine.evaluate`
  - Native Rust live exporter (`eridu-export`) snapshot wealth/score parity vs `eridu.observer.snapshot`
"""

from __future__ import annotations

import copy
import hashlib
import json
import os
import pathlib
import sqlite3
import subprocess
import sys

import pytest

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
E11_RUNS = pathlib.Path(r"C:\Users\astro\Desktop\Eridu-e11\runs")

if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from eridu import audit as AU
from eridu import automation as A
from eridu import engine as E
from eridu import machine as M
from eridu import observer as O
from tools.engines import act2_api

EXPECTED_CASTLE_FP = "bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350"
VM_FUZZ_BIN = REPO_ROOT / "rust" / "target" / "release" / ("vm_fuzz.exe" if os.name == "nt" else "vm_fuzz")
EXPORT_BIN = REPO_ROOT / "rust" / "target" / "release" / ("eridu-export.exe" if os.name == "nt" else "eridu-export")


def _state_hash(state: dict) -> str:
    return hashlib.sha256(json.dumps(state, sort_keys=True).encode("utf-8")).hexdigest()


def _load_fixture_head(name: str) -> dict:
    db = E11_RUNS / name / "run.sqlite"
    if not db.is_file():
        pytest.skip(f"reference fixture not found: {db}")
    con = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
    _, raw = con.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
    con.close()
    return json.loads(raw)


def test_castle_fingerprint_unchanged():
    st = _load_fixture_head("neon-solo-01-b")
    assert AU.fingerprint(st["switches"]) == EXPECTED_CASTLE_FP


def test_act2_api_validation_and_fallback():
    st_ref = _load_fixture_head("neon-solo-01-b")
    st = E.new_state(["Agent-1", "Agent-2"], seed=42, days=5, switches=st_ref["switches"])
    with pytest.raises(ValueError, match="already at day"):
        act2_api.continue_days(st, 0)
    with pytest.raises(ValueError, match="unknown engine"):
        act2_api.continue_days(st, 10, engine="bogus-engine")

    # Non-machines state must fall back cleanly to fastsim-py-v11.1 even when engine="auto"
    st_plain = E.new_state(["Agent-1", "Agent-2"], seed=42, days=3, switches={})
    snap_before = _state_hash(st_plain)
    res = act2_api.continue_days(st_plain, 6, engine="auto")
    assert res["engine_id"] == "fastsim-py-v11.1"
    assert _state_hash(st_plain) == snap_before


@pytest.mark.skipif(not act2_api.rust_available(), reason="native eridu_act2 binary not built")
def test_neon_solo_three_arm_bit_exact_parity():
    """All 3 arms (python, fast_sim, rust) produce identical series, ceiling stop, and keyframe SHA-256 hashes."""
    st = _load_fixture_head("neon-solo-01-b")
    before_hash = _state_hash(st)
    kfs = frozenset({101, 105, 139})

    results = {}
    kf_hashes = {}
    for arm in ("python", "fast_sim", "rust"):
        seen_days = []
        arm_kfs = {}

        def _cb(day: int, score: int, kf_state: dict | None) -> None:
            seen_days.append((day, score))
            if kf_state is not None:
                arm_kfs[day] = _state_hash(kf_state)

        res = act2_api.continue_days(st, 400, on_day=_cb, keyframes=kfs, engine=arm)
        results[arm] = res
        kf_hashes[arm] = arm_kfs
        assert [d for d, _ in seen_days] == list(range(101, max(res["series"]) + 1))
        assert all(res["series"][d] == sc for d, sc in seen_days)

    assert _state_hash(st) == before_hash, "continue_days mutated caller state"
    assert results["python"]["engine_id"] == "python-v11.1"
    assert results["fast_sim"]["engine_id"] == "fastsim-py-v11.1"
    assert results["rust"]["engine_id"] == "rust-parity-v13"

    for arm in ("fast_sim", "rust"):
        assert results[arm]["stopped_at_ceiling"] is True
        assert results[arm]["series"] == results["python"]["series"]
        assert kf_hashes[arm] == kf_hashes["python"]


@pytest.mark.skipif(not act2_api.rust_available(), reason="native eridu_act2 binary not built")
@pytest.mark.parametrize("fixture", ["hydrogen-castle-n20-01", "sol-castle-n20-01"])
def test_n20_fixtures_rust_vs_canonical_and_machine_only(fixture: str):
    """Verify exact Day 101-102 canonical state hash AND 300-day machine_only.json score parity."""
    st = _load_fixture_head(fixture)
    kfs = frozenset({101, 102})

    # Same to_days=102 for exact sorted-JSON keyframe SHA-256 state hash comparison vs canonical eridu.engine
    py_kfs: dict[int, str] = {}
    py_res = act2_api.continue_days(
        st, 102, on_day=lambda d, sc, ks: py_kfs.__setitem__(d, _state_hash(ks)) if ks else None,
        keyframes=kfs, engine="python",
    )
    rs102_kfs: dict[int, str] = {}
    rs102_res = act2_api.continue_days(
        st, 102, on_day=lambda d, sc, ks: rs102_kfs.__setitem__(d, _state_hash(ks)) if ks else None,
        keyframes=kfs, engine="auto",
    )
    assert rs102_res["engine_id"] == "rust-parity-v13"
    assert rs102_kfs == py_kfs
    assert rs102_res["series"] == py_res["series"]

    # Full 300-day continuation parity vs canonical machine_only.json
    rs_res = act2_api.continue_days(st, 400, engine="auto")
    assert rs_res["engine_id"] == "rust-parity-v13"
    mo_path = E11_RUNS / fixture / "machine_only.json"
    if mo_path.is_file():
        ref = {int(k): int(v) for k, v in json.loads(mo_path.read_text(encoding="utf-8"))["series"].items()}
        assert rs_res["series"] == ref


@pytest.mark.skipif(not VM_FUZZ_BIN.is_file(), reason="vm_fuzz binary not built")
def test_rust_vm_adversarial_parity(tmp_path: pathlib.Path):
    """Differential check of Rust VM against canonical eridu.machine.evaluate on tricky edge cases."""
    from bench.v13.fuzz_vm import ADVERSARIAL_EXPRS, _encode_py_val, _py_read_signal

    st = _load_fixture_head("neon-solo-01-b")
    seat = st["seats"][0]
    cases = [{"seat": seat, "expr": ex, "actions_left": 5, "hall_actions": 2} for ex in ADVERSARIAL_EXPRS]
    in_path = tmp_path / "vm_cases.json"
    in_path.write_text(json.dumps({"state": st, "cases": cases}), encoding="utf-8")
    proc = subprocess.run([str(VM_FUZZ_BIN), str(in_path)], capture_output=True, text=True, check=True)
    rs_rows = json.loads(proc.stdout)["results"]

    read_sig = _py_read_signal(st)
    for c, rr in zip(cases, rs_rows):
        ctx = M.EvalContext(
            state=st, seat=seat, read_signal=read_sig,
            budget=M.seat_node_budget(st), actions_left=5, hall_actions=2,
        )
        try:
            v = _encode_py_val(M.evaluate(c["expr"], ctx))
            assert rr["status"] == "ok", f"expr={c['expr']!r} expected ok, got {rr}"
            assert type(v) is type(rr["value"]) and v == rr["value"], f"expr={c['expr']!r} py={v!r} rs={rr['value']!r}"
        except M.BudgetExceeded:
            assert rr["status"] == "budget"
        except M.EvalError:
            assert rr["status"] == "eval_error"
        assert rr["nodes_used"] == ctx.nodes_used, f"expr={c['expr']!r} nodes py={ctx.nodes_used} rs={rr['nodes_used']}"


@pytest.mark.skipif(not EXPORT_BIN.is_file(), reason="eridu-export binary not built")
def test_rust_exporter_snapshot_parity(tmp_path: pathlib.Path):
    """Verify native Rust exporter produces exact wealth, score, and building counts vs eridu.observer.snapshot."""
    st = _load_fixture_head("neon-solo-01-b")
    ref = O.snapshot(st)
    in_p = tmp_path / "state.json"
    out_p = tmp_path / "snap.json"
    in_p.write_text(json.dumps(st), encoding="utf-8")
    subprocess.run([str(EXPORT_BIN), str(in_p), str(out_p), "--runs", "1"], capture_output=True, text=True, check=True)
    got = json.loads(out_p.read_text(encoding="utf-8"))
    assert got["wealth"] == ref["wealth"]
    assert got["score"] == ref["score"]
    assert len(got["buildings"]) == len(ref["buildings"])
    for seat in st["seats"]:
        assert got["seats"][seat]["wealth"] == ref["seats"][seat]["wealth"]


@pytest.mark.skipif(not act2_api.rust_available(), reason="native eridu_act2 binary not built")
def test_rust_auto_runtime_crash_falls_back_to_fastsim_and_explicit_rust_fails_loudly(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
):
    """When engine='auto', a Rust binary crash logs one warning and falls back cleanly to fastsim-py-v11.1.
    When engine='rust' explicitly, the crash MUST raise loudly.
    """
    st = _load_fixture_head("neon-solo-01-b")
    ref = act2_api.continue_days(st, 115, engine="python")

    def _boom(*_args, **_kwargs):
        raise RuntimeError("simulated eridu_act2 segfault (exit 139)")

    monkeypatch.setattr(act2_api, "_exec_rust_act2", _boom)

    caplog.clear()
    with caplog.at_level("WARNING", logger="tools.engines.act2_api"):
        res_auto = act2_api.continue_days(st, 115, engine="auto")

    assert res_auto["engine_id"] == "fastsim-py-v11.1"
    assert res_auto["series"] == ref["series"]
    warn_msgs = [r.getMessage() for r in caplog.records if r.levelname == "WARNING"]
    assert len(warn_msgs) == 1
    assert "falling back" in warn_msgs[0].lower()

    with pytest.raises(RuntimeError, match="simulated eridu_act2 segfault"):
        act2_api.continue_days(st, 115, engine="rust")


@pytest.mark.skipif(not act2_api.rust_available(), reason="native eridu_act2 binary not built")
@pytest.mark.parametrize(
    "fixture",
    [
        "astra-castle-n20-02",
        "sol-castle-n20-01",
        "hydrogen-castle-n20-01",
        "astra-castle-n3-02",
        "neon-solo-01-b",
    ],
)
def test_all_five_canonical_fixtures_rust_zero_delta_parity(fixture: str):
    """All 5 benchmark fixtures match canonical machine_only.json to 0 delta on rust-parity-v13."""
    st = _load_fixture_head(fixture)
    mo_path = E11_RUNS / fixture / "machine_only.json"
    if not mo_path.is_file():
        pytest.skip(f"reference machine_only.json not found: {mo_path}")
    ref = {int(k): int(v) for k, v in json.loads(mo_path.read_text(encoding="utf-8"))["series"].items()}
    res = act2_api.continue_days(st, 400, engine="auto")
    assert res["engine_id"] == "rust-parity-v13"
    assert res["series"] == ref
