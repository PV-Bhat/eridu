"""Unit tests for scale-invariant relative classification in `tools/trajectory_genomics.py`."""

from __future__ import annotations

from tools.trajectory_genomics import _classify_relative_knockouts


def test_scale_invariant_relative_classification_fixes_n20_low_score_bug():
    """Regression test for C-26: an N=20 run with V=58,363 must NOT classify +5.90%V (+3,442) as silent."""
    wakes = [
        {"day": 64, "seat": "Agent-1", "dV_proj": 3442},   # +5.8976%V -> exon (>= +3.0%V)
        {"day": 2, "seat": "Agent-11", "dV_proj": 1052},   # +1.8025%V -> moderate_other (1-5%V)
        {"day": 10, "seat": "Agent-3", "dV_proj": 350},    # +0.5997%V -> moderate_other (>0.5%V)
        {"day": 12, "seat": "Agent-4", "dV_proj": 100},    # +0.1713%V -> silent (<=0.5%V, 0.1-1%V)
        {"day": 15, "seat": "Agent-5", "dV_proj": 0},      #  0.0000%V -> silent (<0.1%V)
        {"day": 18, "seat": "Agent-6", "dV_proj": -900},   # -1.5421%V -> deleterious (<=-1.5%V)
    ]

    cls, exon_thresh = _classify_relative_knockouts(wakes, replay_score=58363)

    assert cls["threshold_mode"] == "scale_invariant_relative"
    assert abs(exon_thresh - 0.03 * 58363) < 1e-6
    assert cls["exons"] == 1
    assert cls["deleterious"] == 1
    assert cls["silent"] == 2
    assert cls["moderate_other"] == 2

    assert wakes[0]["category"] == "exon"
    assert wakes[1]["category"] == "moderate_other"
    assert wakes[2]["category"] == "moderate_other"
    assert wakes[3]["category"] == "silent"
    assert wakes[4]["category"] == "silent"
    assert wakes[5]["category"] == "deleterious"

    rp = cls["relative_percentiles"]
    assert rp["counts"]["gt_0_5"] == 4
    assert rp["counts"]["1_to_5"] == 2  # +1.80% and -1.54%
    assert rp["counts"]["ge_5"] == 1    # +5.90%
    assert rp["counts"]["lt_0_1"] == 1  # 0.00%
    assert rp["pct_gt_0_5"] == round(100.0 * 4 / 6, 2)
    assert rp["pct_1_to_5"] == round(100.0 * 2 / 6, 2)
    assert rp["pct_ge_5"] == round(100.0 * 1 / 6, 2)
    assert rp["median_abs_pct"] is not None
    assert rp["p90_abs_pct"] is not None


def test_zero_score_dust_floor_protection():
    """When replay_score <= 0, a <= 1 coin dust floor keeps dust silent while larger deltas classify cleanly."""
    wakes = [
        {"day": 1, "seat": "Agent-1", "dV_proj": 0},
        {"day": 2, "seat": "Agent-1", "dV_proj": 1},
        {"day": 3, "seat": "Agent-1", "dV_proj": -1},
        {"day": 4, "seat": "Agent-1", "dV_proj": 5},
        {"day": 5, "seat": "Agent-1", "dV_proj": -5},
    ]
    cls, exon_thresh = _classify_relative_knockouts(wakes, replay_score=0)
    assert exon_thresh == 2.0
    assert cls["silent"] == 3      # 0, +1, -1 within <= 1 coin dust floor
    assert cls["exons"] == 1       # +5
    assert cls["deleterious"] == 1  # -5
    assert cls["relative_percentiles"]["reference_score"] == 0
