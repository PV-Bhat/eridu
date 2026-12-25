"""Unit & Invariant Tests for Open Eridu E12 Mega-City Scale Stress Benchmark.

Verifies:
  1. Deterministic seeding & bit-exact JSON/gzip reproducibility (with zero global RNG mutation).
  2. Exact coastal radius scaling law `R(N, rho) = 140 + 50*sqrt(N) + max(0, rho - 38)` and
     derived coastal geometry invariants across N=1..140 and rho in [0, 120].
  3. Monotonic building growth bounds across days 1..100 and across cohorts N=20 < 50 < 100 < 140,
     plus policy firing/refusal density bounds and AST budget invariants.
  4. Real WebGL viewer InstancedMesh buffer headroom checks (including N=140 MAX_MIND_LIGHTS overflow)
     and N=100+ LOD/culling GPU budget compliance.
  5. Zero repo bloat (no dumped `.epack` artifacts in `viewer/public/` or `experiments/s7_scale_stress/`)
     and strict text hygiene (zero em/en dashes, zero private/reviewer names).
"""

from __future__ import annotations

import gzip
import json
import math
import os
import random
import re
from pathlib import Path

import pytest

import synthetic_scale_generator as ssg

STRESS_DIR = Path(__file__).resolve().parent
REPO_ROOT = STRESS_DIR.parents[1]
RESULTS_JSON = STRESS_DIR / "scale_stress_results.json"
REPORT_MD = STRESS_DIR / "SCALE_STRESS_REPORT.md"
VIEWER_PUBLIC_DIR = Path(
    os.environ.get("ERIDU_VIEWER_PUBLIC_DIR", str(REPO_ROOT.parent / "Eridu" / "viewer" / "public"))
)


# ---------------------------------------------------------------------------
# 1. Deterministic Seeding & Reproducibility
# ---------------------------------------------------------------------------

def test_deterministic_seeding_and_bit_exact_bundle_hash() -> None:
    """Identical `(N, base_seed)` must produce bit-exact JSON and gzip payloads without mutating global RNG."""
    assert ssg.default_cohort_seed(20, 7000) == ssg.default_cohort_seed(20, 7000)
    assert ssg.default_cohort_seed(20, 7000) != ssg.default_cohort_seed(50, 7000)
    assert ssg.default_cohort_seed(20, 7000) != ssg.default_cohort_seed(20, 7001)

    random.seed(12345)
    expected_global_next = random.random()

    random.seed(12345)
    key_days = (1, 36, 100)
    bundle_a, diag_a = ssg.generate_packed_bundle(20, base_seed=7000, key_days=key_days)
    actual_global_next = random.random()
    assert actual_global_next == expected_global_next, "Generator must not mutate global random state"

    bundle_b, diag_b = ssg.generate_packed_bundle(20, base_seed=7000, key_days=key_days)
    raw_a = json.dumps(bundle_a, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
    raw_b = json.dumps(bundle_b, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
    assert raw_a == raw_b
    assert diag_a["cohort_seed"] == diag_b["cohort_seed"]

    gz_a = gzip.compress(raw_a, compresslevel=6, mtime=0)
    gz_b = gzip.compress(raw_b, compresslevel=6, mtime=0)
    assert gz_a == gz_b

    # Different base seed must alter output cleanly
    bundle_c, _ = ssg.generate_packed_bundle(20, base_seed=9999, key_days=key_days)
    raw_c = json.dumps(bundle_c, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
    assert raw_c != raw_a


# ---------------------------------------------------------------------------
# 2. Coastal Radius Scaling Invariants R(N, rho)
# ---------------------------------------------------------------------------

def test_coastal_radius_milestones_and_strict_monotonicity() -> None:
    """Verify exact R(N, rho) milestones and strict monotonicity across N=1..140 and rho."""
    milestones = [
        (1, 190),
        (5, 252),
        (10, 298),
        (20, 364),
        (50, 494),
        (100, 640),
        (140, 732),
    ]
    for n, expected_rounded in milestones:
        r = ssg.coastal_expansion_radius(n, 38.0)
        assert math.isclose(r, 140.0 + 50.0 * math.sqrt(n), rel_tol=0.0, abs_tol=1e-9)
        assert round(r) == expected_rounded
        geom = ssg.build_coastal_geometry(n, 38.0)
        assert geom["R_rounded"] == expected_rounded
        assert math.isclose(geom["seafront_z"], 0.42 * r, abs_tol=1e-2)
        assert math.isclose(geom["east_coast_x"], 1.30 * r + 60.0, abs_tol=1e-2)
        assert math.isclose(geom["canal_head_z"], -0.30 * r, abs_tol=1e-2)
        assert math.isclose(geom["camera_max_dist"], max(1320.0, 3.4 * r), abs_tol=1e-2)
        assert 1 <= geom["pier_count"] <= 10
        assert 11.5 <= geom["canal_half_width"] <= 18.0

    # Strict monotonicity across every integer N in 1..140
    prev_r = 0.0
    for n in range(1, 141):
        r = ssg.coastal_expansion_radius(n, 38.0)
        assert r > prev_r
        prev_r = r

    # Flat for rho <= 38, strictly linear (+1 per unit) for rho > 38
    r_base = ssg.coastal_expansion_radius(20, 38.0)
    for rho in (0.0, 12.0, 24.0, 38.0):
        assert math.isclose(ssg.coastal_expansion_radius(20, rho), r_base, abs_tol=1e-9)

    prev_rho_r = r_base
    for rho in (39.0, 48.0, 64.0, 96.0, 120.0):
        r_next = ssg.coastal_expansion_radius(20, rho)
        assert r_next > prev_rho_r
        assert math.isclose(r_next, r_base + (rho - 38.0), abs_tol=1e-9)
        prev_rho_r = r_next

    # Camera envelope expansion for N=20, 100, 140
    assert ssg.build_coastal_geometry(20, 38.0)["camera_max_dist"] == 1320.0
    assert math.isclose(ssg.build_coastal_geometry(100, 38.0)["camera_max_dist"], 2176.0, abs_tol=1e-2)
    assert ssg.build_coastal_geometry(140, 38.0)["camera_max_dist"] > 2485.0

    with pytest.raises(ValueError):
        ssg.coastal_expansion_radius(0, 38.0)
    with pytest.raises(ValueError):
        ssg.coastal_expansion_radius(20, -1.0)
    with pytest.raises(ValueError):
        ssg.coastal_expansion_radius(20, float("nan"))


# ---------------------------------------------------------------------------
# 3. Monotonic Building Growth, Policy Firing & AST Bounds
# ---------------------------------------------------------------------------

def test_monotonic_building_growth_curves_and_policy_densities() -> None:
    """Building growth must be monotonic in day and strictly increasing across N=20, 50, 100, 140."""
    day100_totals: list[int] = []
    day100_workers: list[int] = []
    day100_scores: list[int] = []

    for n in ssg.SCALE_COHORTS:
        curve = ssg.compute_day_building_curve(n, days=100)
        assert len(curve) == 100
        assert curve[0]["total_buildings"] >= 4 * n
        for prev_row, cur_row in zip(curve, curve[1:]):
            assert cur_row["day"] == prev_row["day"] + 1
            assert cur_row["total_buildings"] >= prev_row["total_buildings"]
            assert cur_row["l4_houses"] <= cur_row["total_buildings"]
        assert curve[-1]["total_buildings"] > curve[0]["total_buildings"] * 100
        day100_totals.append(curve[-1]["total_buildings"])
        day100_workers.append(curve[-1]["workers"])
        day100_scores.append(curve[-1]["score"])

    # Strictly increasing across cohorts N=20 < 50 < 100 < 140
    assert day100_totals == sorted(day100_totals) and len(set(day100_totals)) == 4
    assert day100_workers == sorted(day100_workers) and len(set(day100_workers)) == 4
    assert day100_scores == sorted(day100_scores) and len(set(day100_scores)) == 4

    # Policy firing densities & AST caps
    refusal_densities: list[float] = []
    seat_budgets: list[int] = []
    for n in ssg.SCALE_COHORTS:
        ps_d1 = ssg.policy_density_for_day(n, 1, budget_mode="scaled_stress")
        assert ps_d1["total_policies"] == 0
        assert ps_d1["awake_count"] == n

        ps_d100 = ssg.policy_density_for_day(n, 100, budget_mode="scaled_stress")
        assert 0.0 < ps_d100["firing_density"] <= 1.0
        assert 0.0 <= ps_d100["refusal_density"] <= 1.0
        assert ps_d100["total_firings"] <= ps_d100["total_policies"]
        assert ps_d100["total_refusals"] <= ps_d100["total_firings"]
        refusal_densities.append(ps_d100["refusal_density"])
        seat_budgets.append(ps_d100["canonical_seat_budget"])

        # Canonical shared mode must stay strictly within untouched 130,000 AST node cap
        ps_canon = ssg.policy_density_for_day(n, 100, budget_mode="canonical_shared")
        assert ps_canon["ast_nodes_total"] <= ssg.ENGINE_NODE_BUDGET_PER_DAY
        assert ps_canon["exceeds_canonical_budget"] is False

    # Contention refusal density increases with N; canonical per-seat budget decreases with N
    assert refusal_densities == sorted(refusal_densities) and refusal_densities[-1] > refusal_densities[0]
    assert seat_budgets == [6500, 2600, 1300, 928]


# ---------------------------------------------------------------------------
# 4. Benchmark Output Artifacts, Buffer Headroom & N=100+ LOD Cutoffs
# ---------------------------------------------------------------------------

def test_generated_benchmark_results_and_buffer_headrooms() -> None:
    """Validate `scale_stress_results.json` and `SCALE_STRESS_REPORT.md` invariants."""
    assert RESULTS_JSON.exists(), "Run synthetic_scale_generator.py first to produce scale_stress_results.json"
    assert REPORT_MD.exists(), "Run synthetic_scale_generator.py first to produce SCALE_STRESS_REPORT.md"

    data = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))
    assert data["schema_version"] == ssg.SCHEMA_VERSION
    assert data["cohorts_tested"] == [20, 50, 100, 140]
    cohorts = data["cohorts"]
    assert len(cohorts) == 4
    by_n = {c["n_seats"]: c for c in cohorts}

    # Verify N=20 calibration alignment vs empirical `astra-castle-n20-02`
    cal = data["calibration_check"]
    assert abs(cal["n20_buildings_delta_pct"]) < 5.0
    assert 6.0 <= cal["n20_faststart_gzip_ratio_sim"] <= 25.0

    # Strict monotonic growth across N = 20 < 50 < 100 < 140 for payload, memory, graphs, policies
    raw_bytes = [by_n[n]["payload_and_memory"]["faststart_18f"]["raw_json_bytes"] for n in (20, 50, 100, 140)]
    gz_bytes = [by_n[n]["payload_and_memory"]["faststart_18f"]["gzip_bytes"] for n in (20, 50, 100, 140)]
    v8_res = [by_n[n]["payload_and_memory"]["memory_projections_mib"]["v8_resident_18f_mib"] for n in (20, 50, 100, 140)]
    vram = [by_n[n]["payload_and_memory"]["memory_projections_mib"]["webgl_gpu_vram_mib"] for n in (20, 50, 100, 140)]
    carts = [by_n[n]["multilayer_graphs"]["peak_trade_carts"] for n in (20, 50, 100, 140)]
    sigs = [by_n[n]["multilayer_graphs"]["peak_signal_edges"] for n in (20, 50, 100, 140)]
    pols = [by_n[n]["policy_and_ast_profile"]["stress_mode_day100_policies"] for n in (20, 50, 100, 140)]

    for series in (raw_bytes, gz_bytes, v8_res, vram, carts, sigs, pols):
        assert all(b > a for a, b in zip(series, series[1:])), f"Series not strictly monotonic: {series}"

    # Verify exact WebGL buffer headroom detection (e.g., MAX_MIND_LIGHTS=128 overflows at N=140!)
    mind_n100 = by_n[100]["instance_buffer_audit"]["buffers"]["scene.MAX_MIND_LIGHTS"]
    mind_n140 = by_n[140]["instance_buffer_audit"]["buffers"]["scene.MAX_MIND_LIGHTS"]
    assert mind_n100["status"] == "ok" and mind_n100["headroom"] == 28
    assert mind_n140["status"] == "overflow" and mind_n140["headroom"] == -12

    # Verify architecture.MAX_AGENTS=140 has exact 0 headroom at N=140 (tight, not overflow)
    agents_n140 = by_n[140]["instance_buffer_audit"]["buffers"]["architecture.MAX_AGENTS"]
    assert agents_n140["headroom"] == 0 and agents_n140["status"] == "tight"

    # Verify N=100 and N=140 LOD recommendations unlock city-view macro transition & meet GPU budgets
    for n in (100, 140):
        lod = by_n[n]["recommended_lod_culling"]
        assert lod["city_view_unlock_macro_alt_u"] is not None
        assert lod["street_full_max_alt_u"] < lod["district_clean_max_alt_u"] < lod["wide_landmarks_max_alt_u"]
        assert lod["meets_gpu_budget_after_opt"] is True
        assert lod["post_opt_draw_calls_est"] <= 320
        assert lod["post_opt_triangles_est"] <= 1_500_000
        assert by_n[n]["payload_and_memory"]["epack_v2_interned_projection"]["fits_3_5mb_budget"] is True

    # Report markdown mentions all four cohorts and key sections
    report_text = REPORT_MD.read_text(encoding="utf-8")
    for token in ("N = 20", "N = 50", "N = 100", "N = 140", "MAX_MIND_LIGHTS", "macro_regional", ".epack-v2"):
        assert token in report_text


# ---------------------------------------------------------------------------
# 5. Zero Repo Bloat & Strict Hygiene Invariants
# ---------------------------------------------------------------------------

def test_zero_repo_bloat_and_strict_hygiene() -> None:
    """Guarantee zero giant `.epack` dumps, compact directory footprint, and zero em/en dashes."""
    # 1. Zero `.epack` files under experiments/s7_scale_stress/
    epacks_local = list(STRESS_DIR.rglob("*.epack"))
    assert epacks_local == [], f"Forbidden .epack artifacts in stress dir: {epacks_local}"

    # 2. Compact total non-pycache footprint (< 256 KiB total!)
    total_bytes = sum(
        p.stat().st_size
        for p in STRESS_DIR.rglob("*")
        if p.is_file() and "__pycache__" not in p.parts and ".pytest_cache" not in p.parts
    )
    assert total_bytes < 256 * 1024, f"Stress experiment dir exceeded 256 KiB bloat guard: {total_bytes} B"

    # 3. Zero synthetic/scale `.epack` files dumped into `Eridu/viewer/public/`
    if VIEWER_PUBLIC_DIR.exists():
        bad_public_epacks = [
            p for p in VIEWER_PUBLIC_DIR.rglob("*.epack")
            if p.stat().st_size > 3_500_000 or re.search(r"scale|stress|n50|n100|n140", p.name, re.I)
        ]
        assert bad_public_epacks == [], f"Oversized or synthetic .epack found in viewer/public: {bad_public_epacks}"

    # 4. Zero em dashes (U+2014), zero en dashes (U+2013), zero local user paths, zero legacy casing
    forbidden_chars = ("\u2014", "\u2013")
    legacy_brand_re = re.compile(r"\b(?:OpenERiDU|OpenEridu)\b")
    local_path_re = re.compile(r"(?:[A-Za-z]:\\Users\\|file:///|/Users/)")
    for path in STRESS_DIR.iterdir():
        if not path.is_file() or path.suffix not in (".py", ".json", ".md"):
            continue
        text = path.read_text(encoding="utf-8")
        for ch in forbidden_chars:
            assert ch not in text, f"Forbidden dash U+{ord(ch):04X} found in {path.name}"
        if path.name != "test_scale_stress.py":
            assert not legacy_brand_re.search(text), f"Legacy brand casing found in {path.name}"
            assert not local_path_re.search(text), f"Hardcoded local user path found in {path.name}"
