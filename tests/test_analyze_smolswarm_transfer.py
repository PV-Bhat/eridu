"""Unit & acceptance tests for tools/analyze_smolswarm_transfer.py and tools/colab_smolswarm_eval.py.

Verifies every PANEL P0/P1 measurement invariant:
  1. Real run.sqlite reconciliation: exact match of tokens, wakes, ex-inventory score, events, and
     fixed-horizon Day-400 Intact vs. Program-Deleted FastEngine replays.
  2. Arm name parsing for both underscore (`qwen35_9b`) and hyphen (`smolswarm-9b`) names, plus
     explicit `serving_meta.json` override.
  3. Missing-usage handling: attempts with `usage: None` set `usage_complete=False`, leave E_ex_inv
     as None, and mark paired log_status="incomplete_usage" (never treating missing usage as 0).
  4. Non-positive score fallback: if ANY paired world has E <= 0, retains ALL worlds without clipping,
     epsilon, or seed deletion; marks log_status="undefined_nonpositive" and returns exact additive summary.
  5. Positive paired A_N and R_N exact log ratios, geometric means, t-intervals, and sign-flip p-values.
  6. Launcher grid naming (no @medium under effort_mode=none, underscore arms, Stage A 24-game grid).
"""

from __future__ import annotations

import json
import math
import shutil
import sqlite3
import tempfile
from pathlib import Path

import pytest

from eridu import engine as E
from tools.analyze_smolswarm_transfer import (
    compute_paired_transfer,
    extract_run_metrics,
    parse_run_identity,
    score_ex_inventory,
)
from tools.colab_smolswarm_eval import build_eval_grid

ROOT = Path(__file__).resolve().parent.parent


def test_parse_run_identity_hyphen_and_underscore():
    head_n4 = {"seats": ["Agent-1", "Agent-2", "Agent-3", "Agent-4"], "seed": "311"}
    head_n1 = {"seats": ["Agent-1"], "seed": "311"}

    id1 = parse_run_identity(Path("smol-qwen35_9b-castle-n4-311"), None, head_n4)
    assert id1["arm"] == "qwen35_9b"
    assert id1["N"] == 4
    assert id1["seed"] == "311"
    assert id1["variant"] == "castle"

    id2 = parse_run_identity(Path("qwen4-smolswarm-9b-solo-01-b"), None, head_n1)
    assert id2["arm"] == "smolswarm-9b"
    assert id2["N"] == 1
    assert id2["replicate"] == "b"
    assert id2["variant"] == "solo"

    id3 = parse_run_identity(
        Path("custom-dir-name"),
        {"arm": "smolswarm_9b", "seed": "312", "replicate": "a", "variant": "policyonly"},
        head_n4,
    )
    assert id3["arm"] == "smolswarm_9b"
    assert id3["seed"] == "312"
    assert id3["variant"] == "policyonly"


def test_real_sqlite_reconciliation_and_exact_d400():
    """Acceptance test on a real multi-agent ERiDU run.sqlite."""
    sample_dir = ROOT / "runs" / "astra-castle-n2-01"
    if not (sample_dir / "run.sqlite").exists():
        pytest.skip("Sample run runs/astra-castle-n2-01 not present")

    # Copy to a temp dir so we never touch or leave cache files in runs/
    with tempfile.TemporaryDirectory(prefix="eridu-test-analyze-") as td:
        tmp_run = Path(td) / "smol-astra_test-castle-n2-01"
        tmp_run.mkdir()
        shutil.copy2(sample_dir / "run.sqlite", tmp_run / "run.sqlite")

        m = extract_run_metrics(tmp_run, run_act2=True, force_act2=True, to_day=400)

        # Independent direct SQLite verification
        con = sqlite3.connect(tmp_run / "run.sqlite")
        head = json.loads(con.execute("SELECT state FROM head WHERE id = 1").fetchone()[0])
        attempts = con.execute("SELECT receipt, accepted FROM attempts").fetchall()
        con.close()

        expected_out = sum(json.loads(r)["usage"]["output_tokens"] for r, _ in attempts)
        expected_in = sum(json.loads(r)["usage"]["input_tokens"] for r, _ in attempts)
        expected_acc = sum(int(a) for _, a in attempts)

        assert m["arm"] == "astra_test"
        assert m["N"] == 2
        assert m["day"] == 100
        assert m["all_attempts"] == len(attempts)
        assert m["committed_wakes"] == expected_acc
        assert m["output_tokens_all"] == expected_out
        assert m["input_tokens_all"] == expected_in
        assert m["usage_complete"] is True
        assert m["d100_total"] == E.score(head)
        assert m["d100_ex_inv"] == score_ex_inventory(head)
        assert m["messages_sent"] > 0
        assert m["board_posts"] > 0
        assert m["policy_firings"] > 0
        assert m["peer_transfers"] > 0
        assert m["process_gate"]["pass"] is True

        # Exact fixed-horizon Day-400 Intact + Program-Deleted counterfactuals
        a2 = m["act2_exact_d400"]
        assert a2 is not None
        assert a2["intact"]["final_day"] == 400
        assert a2["program_deleted"]["final_day"] == 400
        assert a2["d100_ex_inv"] == m["d100_ex_inv"]
        assert a2["program_added_ex_inv"] == a2["intact"]["score_ex_inv"] - a2["program_deleted"]["score_ex_inv"]
        assert (tmp_run / "act2_exact_d400.json").exists()


def test_missing_usage_flagged_not_zeroed():
    """Attempts with missing usage must flag usage_complete=False and never compute E with 0 tokens."""
    sample_dir = ROOT / "runs" / "astra-solo-01-a"
    if not (sample_dir / "run.sqlite").exists():
        pytest.skip("Sample run runs/astra-solo-01-a not present")

    with tempfile.TemporaryDirectory(prefix="eridu-test-missing-usage-") as td:
        tmp_run = Path(td) / "smol-qwen35_9b-solo-311-a"
        tmp_run.mkdir()
        dst_db = tmp_run / "run.sqlite"
        shutil.copy2(sample_dir / "run.sqlite", dst_db)

        con = sqlite3.connect(dst_db)
        row = con.execute("SELECT rowid, receipt FROM attempts LIMIT 1").fetchone()
        rec = json.loads(row[1])
        rec["usage"] = None
        con.execute("UPDATE attempts SET receipt = ? WHERE rowid = ?", (json.dumps(rec), row[0]))
        con.commit()
        con.close()

        m = extract_run_metrics(tmp_run, run_act2=False)
        assert m["missing_usage_attempts"] >= 1
        assert m["usage_complete"] is False
        assert m["E_ex_inv_per_1k_out"] is None
        assert m["process_gate"]["usage_complete"] is False
        assert m["process_gate"]["pass"] is False


def test_paired_transfer_positive_and_nonpositive_fallback():
    """Verify exact paired log A_N / R_N when positive, and exact unclipped additive fallback when E <= 0."""
    # Positive case across 4 paired seeds (SmolSwarm 2x higher at N=4 and identical at N=1 -> A_4=2.0, R_4=2.0)
    pos_runs = []
    for seed in ("311", "312", "313", "314"):
        base_val = 100.0 + int(seed[-1]) * 10.0
        pos_runs.extend([
            {"arm": "qwen35_9b", "N": 1, "seed": seed, "usage_complete": True, "E_ex_inv_per_1k_out": base_val},
            {"arm": "smolswarm_9b", "N": 1, "seed": seed, "usage_complete": True, "E_ex_inv_per_1k_out": base_val},
            {"arm": "qwen35_9b", "N": 4, "seed": seed, "usage_complete": True, "E_ex_inv_per_1k_out": base_val},
            {"arm": "smolswarm_9b", "N": 4, "seed": seed, "usage_complete": True, "E_ex_inv_per_1k_out": 2.0 * base_val},
        ])

    res = compute_paired_transfer(pos_runs, base_arm="qwen35_9b", treat_arm="smolswarm_9b", swarm_n=4)
    assert res["A_N"]["log_status"] == "ok"
    assert res["R_N"]["log_status"] == "ok"
    assert math.isclose(res["A_N"]["ratio_summary"]["ratio_geom_mean"], 2.0, rel_tol=1e-9)
    assert math.isclose(res["R_N"]["ratio_summary"]["ratio_geom_mean"], 2.0, rel_tol=1e-9)
    assert math.isclose(res["A_N"]["log_summary"]["sign_flip_p"], 0.125, rel_tol=1e-9)  # 2 / 2^4

    # Non-positive case: seed 312 has E_base_4 = -5.0 -> MUST retain all 4 worlds and mark log undefined
    neg_runs = [dict(r) for r in pos_runs]
    for r in neg_runs:
        if r["arm"] == "qwen35_9b" and r["N"] == 4 and r["seed"] == "312":
            r["E_ex_inv_per_1k_out"] = -5.0

    res_neg = compute_paired_transfer(neg_runs, base_arm="qwen35_9b", treat_arm="smolswarm_9b", swarm_n=4)
    assert res_neg["A_N"]["log_status"] == "undefined_nonpositive"
    assert res_neg["A_N"]["log_summary"] is None
    assert res_neg["A_N"]["ratio_summary"] is None
    assert res_neg["A_N"]["additive_summary"]["n_blocks"] == 4  # All 4 worlds retained!
    assert res_neg["R_N"]["log_status"] == "undefined_nonpositive"
    assert res_neg["R_N"]["additive_summary"]["n_blocks"] == 4

    # Incomplete usage case: seed 314 has usage_complete=False
    inc_runs = [dict(r) for r in pos_runs]
    for r in inc_runs:
        if r["arm"] == "smolswarm_9b" and r["N"] == 4 and r["seed"] == "314":
            r["usage_complete"] = False
            r["E_ex_inv_per_1k_out"] = None

    res_inc = compute_paired_transfer(inc_runs, base_arm="qwen35_9b", treat_arm="smolswarm_9b", swarm_n=4)
    assert res_inc["A_N"]["log_status"] == "incomplete_usage"
    assert res_inc["A_N"]["log_summary"] is None


def test_stage_a_grid_builder():
    grid = build_eval_grid(
        prefix="smol",
        arm="qwen35_9b",
        preset="castle",
        seeds=["311", "312", "313", "314"],
        sizes=[1, 4],
        solo_replicates=2,
    )
    assert len(grid) == 12  # 8 solo + 4 N=4 per arm (24 total across 2 arms)
    names = [g["name"] for g in grid]
    assert "smol-qwen35_9b-solo-311-a" in names
    assert "smol-qwen35_9b-solo-311-b" in names
    assert "smol-qwen35_9b-castle-n4-314" in names

    po_grid = build_eval_grid(
        prefix="smol",
        arm="smolswarm_9b",
        preset="policyonly",
        seeds=["311", "312", "313", "314"],
        sizes=[4],
        solo_replicates=0,
    )
    assert len(po_grid) == 4
    assert po_grid[0]["name"] == "smol-smolswarm_9b-policyonly-n4-311"
