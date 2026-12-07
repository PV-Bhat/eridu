"""Adversarial test suite for OpenEridu's zero-rubber-stamp PR submission verifier.

Covers:
  - Clean `verified_vanilla` bundle + static registry byte-for-byte SHA-256 parity
  - Clean `verified_custom_mod` bundle with full deterministic replay (`replay_verified=True`)
  - Clean `self_reported` LLM bundle (`verifiedStatus='self_reported'`, `mode='llm'`)
  - 13 distinct real adversarial attacks that MUST be REJECTED (including Opus's `mode='llm'`
    flip + 3x forged score, forged custom-mod 3x score, custom-mod `rulesSha256` mismatch,
    mid-run daily trajectory tampering, score-height ceiling violation, ArchCode DoS power bomb,
    compute-minting/missing ledger fields, canonical hash tamper, external preview URL,
    unlisted file, tampered file, forged vanilla badge, and consistently forged vanilla score).
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import shutil
import sys
import time
from typing import Any

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
if str(REPO_ROOT / "tools") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "tools"))

from openeridu.archcode import compile_archcode, compile_archcode_isolated  # noqa: E402
from openeridu.blueprint import canonical_blueprint_hash  # noqa: E402
from openeridu.modules import canonical_modular_spec_hash, compute_modular_stack_metrics  # noqa: E402
from openeridu.sim import SimulationConfig, export_submission_bundle, run_open_eridu_simulation  # noqa: E402
from build_city_registry import build_registry  # noqa: E402
from verify_submission import compute_bundle_sha256, verify_submission  # noqa: E402


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _resign_submission(bundle_dir: Path) -> None:
    """Recompute every file SHA-256 and bundleSha256 so attacks specifically test semantic checks (not just checksums)."""
    sub_path = bundle_dir / "submission.json"
    sub = json.loads(sub_path.read_text(encoding="utf-8"))
    file_hashes: dict[str, str] = {}
    for p in sorted(bundle_dir.rglob("*")):
        if p.is_dir() or p.is_symlink():
            continue
        rel = p.relative_to(bundle_dir).as_posix()
        if rel == "submission.json":
            continue
        file_hashes[rel] = _sha256(p)
    sub["files"] = file_hashes
    sub["bundleSha256"] = compute_bundle_sha256(file_hashes)
    sub_path.write_text(json.dumps(sub, indent=2, ensure_ascii=True) + "\n", encoding="utf-8")


@pytest.fixture(scope="module")
def clean_bundle(tmp_path_factory: pytest.TempPathFactory) -> Path:
    root = tmp_path_factory.mktemp("openeridu_clean_vanilla")
    slug = "verify-fixture-city-01"
    cfg = SimulationConfig(
        slug=slug,
        title="Verifier Fixture City",
        author="Test Suite",
        agents=6,
        days=60,
        seed=7,
        mode="reference",
        theme_id="golden_hour",
        custom_mods=[],
        afterlife_days=50,
    )
    res = run_open_eridu_simulation(cfg)
    bundle_dir = root / slug
    export_submission_bundle(res, bundle_dir)
    return bundle_dir


@pytest.fixture(scope="module")
def clean_custom_mod_bundle(tmp_path_factory: pytest.TempPathFactory) -> Path:
    root = tmp_path_factory.mktemp("openeridu_clean_custom")
    slug = "verify-custom-mod-02"
    cfg = SimulationConfig(
        slug=slug,
        title="Verifier Custom Mod City",
        author="Test Guild",
        agents=6,
        days=60,
        seed=9,
        mode="reference",
        theme_id="kiln_twilight",
        custom_mods=["obsidian-guild-tax-0.8x", "tall-spire-setback-curve"],
        afterlife_days=50,
    )
    res = run_open_eridu_simulation(cfg)
    bundle_dir = root / slug
    export_submission_bundle(res, bundle_dir)
    return bundle_dir


def _clone(src_bundle: Path, tmp_path: Path) -> Path:
    dst = tmp_path / src_bundle.name
    shutil.copytree(src_bundle, dst)
    return dst


def _bump_score_consistently(bundle_dir: Path, multiplier: int = 3) -> int:
    """Consistently inflate final score across manifest, submission, final snapshot, and summary row."""
    m_path = bundle_dir / "cache" / "export" / "manifest.json"
    m = json.loads(m_path.read_text(encoding="utf-8"))
    new_score = int(m["score"]) * multiplier
    days = int(m["days"])
    for rel in ("cache/export/manifest.json", "cache/export/observer/run_manifest.json"):
        p = bundle_dir / rel
        if p.is_file():
            doc = json.loads(p.read_text(encoding="utf-8"))
            doc["score"] = new_score
            p.write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")
    sub_path = bundle_dir / "submission.json"
    sub = json.loads(sub_path.read_text(encoding="utf-8"))
    sub["finalScore"] = new_score
    sub_path.write_text(json.dumps(sub, indent=2) + "\n", encoding="utf-8")
    final_snap = bundle_dir / "cache" / "export" / "observer" / "snapshots" / f"day-{days:03d}.json"
    if final_snap.is_file():
        snap = json.loads(final_snap.read_text(encoding="utf-8"))
        snap["score"] = new_score
        final_snap.write_text(json.dumps(snap, separators=(",", ":")) + "\n", encoding="utf-8")
    for rel in ("cache/export/summary.json", "cache/export/observer/aggregates/daily_summary.json"):
        sp = bundle_dir / rel
        if sp.is_file():
            sdoc = json.loads(sp.read_text(encoding="utf-8"))
            for row in sdoc.get("days") or []:
                if isinstance(row, dict) and int(row.get("day", -1)) == days:
                    row["score"] = new_score
            sp.write_text(json.dumps(sdoc, separators=(",", ":")) + "\n", encoding="utf-8")
    return new_score


# ---------------------------------------------------------------------------
# Positive Verification Proofs (Vanilla, Custom Mod Replay, Self-Reported LLM)
# ---------------------------------------------------------------------------

def test_clean_vanilla_bundle_and_registry_byte_parity_pass(clean_bundle: Path, tmp_path: Path) -> None:
    rep = verify_submission(clean_bundle)
    assert rep.valid, f"Clean vanilla bundle should pass, got errors: {rep.errors}"
    assert rep.verified_status == "verified_vanilla"
    assert rep.replay_verified is True

    sub_root = tmp_path / "submissions"
    out_root = tmp_path / "public_cities"
    shutil.copytree(clean_bundle, sub_root / clean_bundle.name)
    registry = build_registry(sub_root, out_root)
    assert registry["count"] == 1
    assert "adoptionRate" in registry["cities"][0]
    assert "scoreHeightCapMeters" in registry["cities"][0]
    pub_rep = verify_submission(out_root / clean_bundle.name)
    assert pub_rep.valid, f"Published bundle must preserve exact SHA-256 parity: {pub_rep.errors}"
    assert pub_rep.bundle_sha256 == rep.bundle_sha256


def test_clean_custom_mod_bundle_passes_full_deterministic_replay(clean_custom_mod_bundle: Path) -> None:
    rep = verify_submission(clean_custom_mod_bundle)
    assert rep.valid, f"Clean custom-mod bundle should pass full replay, got errors: {rep.errors}"
    assert rep.verified_status == "verified_custom_mod"
    assert rep.replay_verified is True
    assert rep.custom_mods == ["obsidian-guild-tax-0.8x", "tall-spire-setback-curve"]


def test_clean_self_reported_llm_bundle_passes_honestly(clean_bundle: Path, tmp_path: Path) -> None:
    b = _clone(clean_bundle, tmp_path)
    sub_path = b / "submission.json"
    sub = json.loads(sub_path.read_text(encoding="utf-8"))
    sub["mode"] = "llm"
    sub["verifiedStatus"] = "self_reported"
    sub["llmProvider"] = "openai"
    sub["llmModel"] = "gpt-4o"
    sub_path.write_text(json.dumps(sub, indent=2) + "\n", encoding="utf-8")
    sum_path = b / "cache" / "export" / "summary.json"
    sdoc = json.loads(sum_path.read_text(encoding="utf-8"))
    sdoc["mode"] = "llm"
    sum_path.write_text(json.dumps(sdoc, separators=(",", ":")) + "\n", encoding="utf-8")
    _resign_submission(b)

    rep = verify_submission(b)
    assert rep.valid, f"Honest self_reported LLM bundle should pass static/integrity checks: {rep.errors}"
    assert rep.verified_status == "self_reported"
    assert rep.mode == "llm"
    assert rep.replay_verified is False


# ---------------------------------------------------------------------------
# 13 Real Adversarial Attack Tests (EVERY SINGLE ONE MUST BE REJECTED!)
# ---------------------------------------------------------------------------

def test_attack_01_forged_vanilla_score_rejected_by_replay(clean_bundle: Path, tmp_path: Path) -> None:
    b = _clone(clean_bundle, tmp_path)
    _bump_score_consistently(b, multiplier=3)
    _resign_submission(b)
    rep = verify_submission(b)
    assert not rep.valid
    assert any("replay score mismatch" in e.lower() for e in rep.errors), rep.errors


def test_attack_02_forged_vanilla_badge_rejected(clean_bundle: Path, tmp_path: Path) -> None:
    b = _clone(clean_bundle, tmp_path)
    for rel in ("cache/export/manifest.json", "cache/export/observer/run_manifest.json"):
        p = b / rel
        if p.is_file():
            m = json.loads(p.read_text(encoding="utf-8"))
            m["rules_sha256"] = "0" * 64
            p.write_text(json.dumps(m, indent=2) + "\n", encoding="utf-8")
    sub_path = b / "submission.json"
    sub = json.loads(sub_path.read_text(encoding="utf-8"))
    sub["verifiedStatus"] = "verified_vanilla"
    sub["rulesSha256"] = "0" * 64
    sub_path.write_text(json.dumps(sub, indent=2) + "\n", encoding="utf-8")
    _resign_submission(b)
    rep = verify_submission(b)
    assert not rep.valid
    assert any("forged verified_vanilla" in e.lower() for e in rep.errors), rep.errors


def test_attack_03_tampered_file_without_resign_rejected(clean_bundle: Path, tmp_path: Path) -> None:
    b = _clone(clean_bundle, tmp_path)
    theme_path = b / "city_theme.json"
    theme = json.loads(theme_path.read_text(encoding="utf-8"))
    theme["name"] = "Tampered Theme Name"
    theme_path.write_text(json.dumps(theme, indent=2) + "\n", encoding="utf-8")
    rep = verify_submission(b)
    assert not rep.valid
    assert any("sha-256 mismatch" in e.lower() for e in rep.errors), rep.errors


def test_attack_04_unlisted_extra_file_rejected(clean_bundle: Path, tmp_path: Path) -> None:
    b = _clone(clean_bundle, tmp_path)
    (b / "sneaky_extra.txt").write_text("unlisted payload\n", encoding="utf-8")
    rep = verify_submission(b)
    assert not rep.valid
    assert any("unlisted extra file" in e.lower() for e in rep.errors), rep.errors


def test_attack_05_external_preview_url_rejected(clean_bundle: Path, tmp_path: Path) -> None:
    b = _clone(clean_bundle, tmp_path)
    bp_path = b / "blueprints.json"
    bps: list[dict[str, Any]] = json.loads(bp_path.read_text(encoding="utf-8"))
    assert len(bps) > 0
    bps[0]["spec"]["previewImageUrl"] = "https://evil.example/tracker.png"
    bp_path.write_text(json.dumps(bps, separators=(",", ":")) + "\n", encoding="utf-8")
    _resign_submission(b)
    rep = verify_submission(b, skip_replay=True)
    assert not rep.valid
    assert any("previewimageurl" in e.lower() for e in rep.errors), rep.errors


def test_attack_06_tampered_canonical_blueprint_or_primitive_hash_rejected(clean_bundle: Path, tmp_path: Path) -> None:
    b = _clone(clean_bundle, tmp_path)
    bp_path = b / "blueprints.json"
    bps: list[dict[str, Any]] = json.loads(bp_path.read_text(encoding="utf-8"))
    assert len(bps) > 0
    # Attach a real ArchCode program & compiled primitives, then silently tamper one primitive's color (same count!)
    code = 'ziggurat_tier(x=0, y=0, z=0, w=12, d=12, h=8, color="#d6c6a8", accent="#b9883c")\n'
    compiled = compile_archcode(code)
    assert compiled.valid and len(compiled.primitives) > 0
    tampered_prims = json.loads(json.dumps(compiled.primitives))
    orig_col = tampered_prims[0]["material"]["color"]
    tampered_prims[0]["material"]["color"] = "#010203" if orig_col != "#010203" else "#040506"
    bps[0]["spec"].pop("modularStack", None)
    bps[0]["spec"]["archCode"] = code
    bps[0]["spec"]["primitives"] = tampered_prims
    bps[0]["blueprintHash"] = canonical_blueprint_hash(bps[0]["spec"])
    bp_path.write_text(json.dumps(bps, separators=(",", ":")) + "\n", encoding="utf-8")
    _resign_submission(b)
    rep = verify_submission(b, skip_replay=True)
    assert not rep.valid
    assert any("canonical hash" in e.lower() for e in rep.errors), rep.errors


def test_attack_07_compute_minting_and_missing_ledger_fields_rejected(clean_bundle: Path, tmp_path: Path) -> None:
    b = _clone(clean_bundle, tmp_path)
    led_path = b / "cache" / "export" / "ledger.json"
    led = json.loads(led_path.read_text(encoding="utf-8"))
    led["events"].append({"kind": "compute_mint", "day": 10, "seat": "S00", "amount": 5000})
    led["computeRemaining"] = float(led.get("computeRemaining", 0.0)) + 5000.0
    led_path.write_text(json.dumps(led, separators=(",", ":")) + "\n", encoding="utf-8")
    sum_path = b / "cache" / "export" / "summary.json"
    sdoc = json.loads(sum_path.read_text(encoding="utf-8"))
    sdoc["computeRemaining"] = led["computeRemaining"]
    sum_path.write_text(json.dumps(sdoc, separators=(",", ":")) + "\n", encoding="utf-8")
    _resign_submission(b)
    rep = verify_submission(b, skip_replay=True)
    assert not rep.valid
    assert any("ledger" in e.lower() or "compute" in e.lower() for e in rep.errors), rep.errors


def test_attack_08_dos_archcode_power_bomb_rejected_fast_in_subprocess(clean_bundle: Path, tmp_path: Path) -> None:
    dos_code = "x = 2\nfor i in range(25):\n    x = x ** 16\n"
    t_iso = time.monotonic()
    iso_res = compile_archcode_isolated(dos_code, timeout_sec=5.0)
    iso_elapsed = time.monotonic() - t_iso
    assert not iso_res.valid
    assert iso_elapsed < 3.5, f"Isolated DoS ArchCode took too long: {iso_elapsed:.2f}s"

    b = _clone(clean_bundle, tmp_path)
    bp_path = b / "blueprints.json"
    bps: list[dict[str, Any]] = json.loads(bp_path.read_text(encoding="utf-8"))
    assert len(bps) > 0
    bps[0]["spec"].pop("modularStack", None)
    bps[0]["spec"]["archCode"] = dos_code
    bps[0]["blueprintHash"] = canonical_blueprint_hash(bps[0]["spec"])
    bp_path.write_text(json.dumps(bps, separators=(",", ":")) + "\n", encoding="utf-8")
    _resign_submission(b)
    t0 = time.monotonic()
    rep = verify_submission(b, skip_replay=True)
    elapsed = time.monotonic() - t0
    assert not rep.valid
    assert elapsed < 10.0, f"Full bundle DoS rejection took too long: {elapsed:.2f}s"
    assert any("archcode" in e.lower() for e in rep.errors), rep.errors


def test_attack_09_opus_llm_mode_flip_plus_3x_forged_score_rejected(clean_bundle: Path, tmp_path: Path) -> None:
    """Opus P0-1 attack: flip mode='llm' + 3x inflated score while claiming verified_vanilla to dodge replay!"""
    b = _clone(clean_bundle, tmp_path)
    _bump_score_consistently(b, multiplier=3)
    sub_path = b / "submission.json"
    sub = json.loads(sub_path.read_text(encoding="utf-8"))
    sub["mode"] = "llm"
    sub["verifiedStatus"] = "verified_vanilla"
    sub_path.write_text(json.dumps(sub, indent=2) + "\n", encoding="utf-8")
    _resign_submission(b)
    rep = verify_submission(b)
    assert not rep.valid
    assert any("self_reported" in e.lower() or "forged verification badge" in e.lower() for e in rep.errors), rep.errors


def test_attack_10_sol_forged_custom_mod_3x_score_rejected_by_replay(clean_custom_mod_bundle: Path, tmp_path: Path) -> None:
    """Sol P0-1 attack: consistently inflate custom-mod score 3x with valid rulesSha256 and resigned hashes!"""
    b = _clone(clean_custom_mod_bundle, tmp_path)
    _bump_score_consistently(b, multiplier=3)
    _resign_submission(b)
    rep = verify_submission(b)
    assert not rep.valid
    assert any("replay score mismatch" in e.lower() for e in rep.errors), rep.errors


def test_attack_11_custom_mod_rules_sha256_mismatch_hard_error(clean_custom_mod_bundle: Path, tmp_path: Path) -> None:
    """Opus P1-3 attack: custom-mod bundle declares a rulesSha256 that does not match compute_rules_sha256(customMods)."""
    b = _clone(clean_custom_mod_bundle, tmp_path)
    forged_sha = "a" * 64
    for rel in ("cache/export/manifest.json", "cache/export/observer/run_manifest.json"):
        p = b / rel
        if p.is_file():
            m = json.loads(p.read_text(encoding="utf-8"))
            m["rules_sha256"] = forged_sha
            p.write_text(json.dumps(m, indent=2) + "\n", encoding="utf-8")
    sub_path = b / "submission.json"
    sub = json.loads(sub_path.read_text(encoding="utf-8"))
    sub["rulesSha256"] = forged_sha
    sub_path.write_text(json.dumps(sub, indent=2) + "\n", encoding="utf-8")
    _resign_submission(b)
    rep = verify_submission(b, skip_replay=True)
    assert not rep.valid
    assert any("custom-mod rulessha256 mismatch" in e.lower() for e in rep.errors), rep.errors


def test_attack_12_mid_run_trajectory_tampering_caught_by_daily_replay(clean_bundle: Path, tmp_path: Path) -> None:
    """Mutate day-020 score (keeping final day score identical!) and assert full 1..days replay catches it."""
    b = _clone(clean_bundle, tmp_path)
    snap20_path = b / "cache" / "export" / "observer" / "snapshots" / "day-020.json"
    snap20 = json.loads(snap20_path.read_text(encoding="utf-8"))
    snap20["score"] = int(snap20["score"]) + 50_000
    snap20_path.write_text(json.dumps(snap20, separators=(",", ":")) + "\n", encoding="utf-8")
    for rel in ("cache/export/summary.json", "cache/export/observer/aggregates/daily_summary.json"):
        sp = b / rel
        if sp.is_file():
            sdoc = json.loads(sp.read_text(encoding="utf-8"))
            for row in sdoc.get("days") or []:
                if isinstance(row, dict) and int(row.get("day", -1)) == 20:
                    row["score"] = snap20["score"]
            sp.write_text(json.dumps(sdoc, separators=(",", ":")) + "\n", encoding="utf-8")
    _resign_submission(b)
    rep = verify_submission(b)
    assert not rep.valid
    assert any("daily score trajectory mismatch at day 20" in e.lower() for e in rep.errors), rep.errors


def test_attack_13_score_height_ceiling_violation_rejected(clean_bundle: Path, tmp_path: Path) -> None:
    """Stack extra floors on a modular building so it exceeds max_height_for_score(city_score) — MUST FAIL!"""
    b = _clone(clean_bundle, tmp_path)
    bp_path = b / "blueprints.json"
    bps: list[dict[str, Any]] = json.loads(bp_path.read_text(encoding="utf-8"))
    assert len(bps) > 0 and isinstance(bps[0]["spec"].get("modularStack"), dict)
    giant_stack = {
        "style": "sumerian_travertine",
        "base": "grand_stair_plinth",
        "floors": ["buttressed_nave_tier"] * 12,
        "roof": "bronze_stepped_spire",
        "accent": "corner_watch_turrets",
    }
    metrics = compute_modular_stack_metrics(giant_stack)
    bps[0]["spec"]["modularStack"] = giant_stack
    bps[0]["spec"]["tier"] = 6
    bps[0]["totalHeightMeters"] = metrics["totalHeightMeters"]
    bps[0]["canonicalModularHash"] = canonical_modular_spec_hash(giant_stack)
    bps[0]["blueprintHash"] = canonical_modular_spec_hash(giant_stack)
    bp_path.write_text(json.dumps(bps, separators=(",", ":")) + "\n", encoding="utf-8")
    _resign_submission(b)
    rep = verify_submission(b, skip_replay=True)
    assert not rep.valid
    assert any("ceiling" in e.lower() or "exceeds" in e.lower() for e in rep.errors), rep.errors


def test_attack_14_fail_closed_when_replay_skipped_or_simulator_unavailable(
    clean_bundle: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Sol P0-1: verified_vanilla / verified_custom_mod MUST fail closed if replay is skipped or simulator unavailable!"""
    import verify_submission as vs_mod

    rep_skip = verify_submission(clean_bundle, skip_replay=True)
    assert not rep_skip.valid
    assert rep_skip.replay_verified is False
    assert any("fail-closed replay" in e.lower() for e in rep_skip.errors), rep_skip.errors

    monkeypatch.setattr(vs_mod, "_sim_mod", None)
    rep_nosim = verify_submission(clean_bundle)
    assert not rep_nosim.valid
    assert rep_nosim.replay_verified is False
    assert any("simulator unavailable" in e.lower() for e in rep_nosim.errors), rep_nosim.errors


def test_attack_15_omitting_machine_only_json_rejected_by_mandatory_act2_replay(
    clean_bundle: Path, tmp_path: Path
) -> None:
    """Deleting cache/machine_only.json (and re-signing) on a bundle whose replay produces Act II MUST FAIL!"""
    b = _clone(clean_bundle, tmp_path)
    mo_path = b / "cache" / "machine_only.json"
    assert mo_path.is_file()
    mo_path.unlink()
    _resign_submission(b)
    rep = verify_submission(b)
    assert not rep.valid
    assert any("mandatory act ii" in e.lower() or "machine_only.json" in e.lower() for e in rep.errors), rep.errors


def test_attack_16_omitting_policy_transfer_requested_qty_or_clamped_rejected(
    clean_bundle: Path, tmp_path: Path
) -> None:
    """Sol P1-5: omitting requestedQty / clamped on a policy_transfer event MUST FAIL (never silently skipped)!"""
    b = _clone(clean_bundle, tmp_path)
    ev_dir = b / "cache" / "export" / "observer" / "events"
    mutated = False
    for ev_file in sorted(ev_dir.glob("day-*.jsonl")):
        lines = ev_file.read_text(encoding="utf-8").splitlines()
        out_lines: list[str] = []
        for ln in lines:
            if not ln.strip():
                continue
            obj = json.loads(ln)
            if (
                not mutated
                and obj.get("type") == "resource_flow"
                and obj.get("phase") == "policies"
                and (obj.get("data") or {}).get("eventKind") == "policy_transfer"
            ):
                obj["data"].pop("requestedQty", None)
                obj["data"].pop("clamped", None)
                mutated = True
            out_lines.append(json.dumps(obj, separators=(",", ":")))
        if mutated:
            ev_file.write_text("\n".join(out_lines) + "\n", encoding="utf-8")
            break
    assert mutated, "Fixture must contain at least one policy_transfer event"
    _resign_submission(b)
    rep = verify_submission(b, skip_replay=True)
    assert not rep.valid
    assert any("requestedqty" in e.lower() or "clamped" in e.lower() for e in rep.errors), rep.errors


def test_attack_17_tampered_landmark_adoption_or_originator_rejected_by_replay(
    clean_bundle: Path, tmp_path: Path
) -> None:
    """Sol P1-2: tampering a single landmark's originatorSeatId OR adopted flag (re-signed, identical score & tower count) MUST FAIL!"""
    # Sub-attack A: tamper originatorSeatId while keeping adoptionRate, tower count & score 100% identical!
    b1 = _clone(clean_bundle, tmp_path / "orig_tamper")
    sub1 = json.loads((b1 / "submission.json").read_text(encoding="utf-8"))
    days = int(sub1["days"])
    snap_path1 = b1 / "cache" / "export" / "observer" / "snapshots" / f"day-{days:03d}.json"
    snap1 = json.loads(snap_path1.read_text(encoding="utf-8"))
    assert len(snap1["towers"]) > 0
    orig_seat = snap1["towers"][0]["originatorSeatId"]
    snap1["towers"][0]["originatorSeatId"] = "S05" if orig_seat != "S05" else "S04"
    snap_path1.write_text(json.dumps(snap1, separators=(",", ":")) + "\n", encoding="utf-8")
    _resign_submission(b1)
    rep1 = verify_submission(b1)
    assert not rep1.valid
    assert any("landmark adoption/originator" in e.lower() for e in rep1.errors), rep1.errors

    # Sub-attack B: flip a landmark's adopted boolean AND consistently update submission/summary/ledger adoptionRate!
    b2 = _clone(clean_bundle, tmp_path / "adopt_tamper")
    snap_path2 = b2 / "cache" / "export" / "observer" / "snapshots" / f"day-{days:03d}.json"
    snap2 = json.loads(snap_path2.read_text(encoding="utf-8"))
    snap2["towers"][0]["adopted"] = not bool(snap2["towers"][0].get("adopted", False))
    new_rate = round(sum(1 for t in snap2["towers"] if t.get("adopted")) / len(snap2["towers"]), 4)
    snap_path2.write_text(json.dumps(snap2, separators=(",", ":")) + "\n", encoding="utf-8")
    for rel in ("submission.json", "cache/export/summary.json", "cache/export/ledger.json"):
        p = b2 / rel
        doc = json.loads(p.read_text(encoding="utf-8"))
        doc["adoptionRate"] = new_rate
        p.write_text(json.dumps(doc, indent=2 if rel == "submission.json" else None) + "\n", encoding="utf-8")
    _resign_submission(b2)
    rep2 = verify_submission(b2)
    assert not rep2.valid
    assert any("landmark adoption/originator" in e.lower() for e in rep2.errors), rep2.errors


def test_attack_18_mid_run_landmark_or_blueprints_attribution_tamper_rejected(
    clean_bundle: Path, tmp_path: Path
) -> None:
    """Sol P1-3: tampering a mid-run snapshot landmark's adopted flag OR blueprints.json adoptedBySeats (final day & scores identical) MUST FAIL!"""
    sub0 = json.loads((clean_bundle / "submission.json").read_text(encoding="utf-8"))
    days = int(sub0["days"])

    # Sub-attack A: tamper a mid-run snapshot (< final day) landmark's adopted boolean while keeping final snapshot identical!
    b1 = _clone(clean_bundle, tmp_path / "mid_run_landmark")
    snap_dir = b1 / "cache" / "export" / "observer" / "snapshots"
    target_day = None
    for d in range(1, days):
        sp = snap_dir / f"day-{d:03d}.json"
        if sp.is_file():
            sdoc = json.loads(sp.read_text(encoding="utf-8"))
            if isinstance(sdoc.get("towers"), list) and len(sdoc["towers"]) > 0:
                sdoc["towers"][0]["adopted"] = not bool(sdoc["towers"][0].get("adopted", False))
                sp.write_text(json.dumps(sdoc, separators=(",", ":")) + "\n", encoding="utf-8")
                target_day = d
                break
    assert target_day is not None, "Fixture must have at least one mid-run day with a standing landmark"
    _resign_submission(b1)
    rep1 = verify_submission(b1)
    assert not rep1.valid
    assert any(f"daily landmark provenance mismatch at day {target_day}" in e.lower() for e in rep1.errors), rep1.errors

    # Sub-attack B: tamper blueprints.json adoptedBySeats / adoptionCount while keeping ALL snapshots & scores identical!
    b2 = _clone(clean_bundle, tmp_path / "bp_attr_tamper")
    bp_path = b2 / "blueprints.json"
    bps = json.loads(bp_path.read_text(encoding="utf-8"))
    assert len(bps) > 0
    bps[0]["adoptedBySeats"] = ["S00", "S01", "S02"]
    bps[0]["adoptionCount"] = 3
    bp_path.write_text(json.dumps(bps, separators=(",", ":")) + "\n", encoding="utf-8")
    _resign_submission(b2)
    rep2 = verify_submission(b2)
    assert not rep2.valid
    assert any("blueprints.json attribution mismatch" in e.lower() for e in rep2.errors), rep2.errors


def test_attack_19_injected_peer_funding_ledger_event_rejected_by_replay(
    clean_bundle: Path, tmp_path: Path
) -> None:
    """OPUS P1-1 / SOL P1-3: injecting a fake peer_funding event into ledger.json (even with valid seats, balanced deltas & certified blueprintId) MUST FAIL!"""
    b = _clone(clean_bundle, tmp_path / "fake_peer_funding")
    bps = json.loads((b / "blueprints.json").read_text(encoding="utf-8"))
    bp_id = bps[0]["spec"]["id"]
    fake_ev = {
        "kind": "peer_funding",
        "day": 15,
        "fromSeat": "S01",
        "toSeat": "S00",
        "amount": 5.0,
        "donorDelta": -5.0,
        "recipientDelta": 5.0,
        "blueprintId": bp_id,
    }
    for rel, key in (("cache/export/ledger.json", "events"), ("cache/export/summary.json", "ledgerEvents")):
        p = b / rel
        doc = json.loads(p.read_text(encoding="utf-8"))
        doc[key].append(fake_ev)
        p.write_text(json.dumps(doc, separators=(",", ":")) + "\n", encoding="utf-8")
    _resign_submission(b)
    rep = verify_submission(b)
    assert not rep.valid
    assert any("ledger_events" in e.lower() or "ledger events" in e.lower() for e in rep.errors), rep.errors

    # Also verify a malformed peer_funding event (missing donorDelta/blueprintId) fails static audit even with skip_replay=True!
    b_bad = _clone(clean_bundle, tmp_path / "bad_peer_funding")
    led_p = b_bad / "cache" / "export" / "ledger.json"
    led = json.loads(led_p.read_text(encoding="utf-8"))
    led["events"].append({"kind": "peer_funding", "day": 15, "fromSeat": "S01", "toSeat": "S00", "amount": 5.0})
    led_p.write_text(json.dumps(led, separators=(",", ":")) + "\n", encoding="utf-8")
    _resign_submission(b_bad)
    rep_bad = verify_submission(b_bad, skip_replay=True)
    assert not rep_bad.valid
    assert any("peer_funding" in e.lower() for e in rep_bad.errors), rep_bad.errors


def test_attack_20_missing_mod_specs_on_custom_mod_rejected(
    clean_custom_mod_bundle: Path, tmp_path: Path
) -> None:
    """OPUS P2-3/P2-4: omitting modSpecs on a non-empty customMods submission MUST FAIL (hard error)!"""
    b = _clone(clean_custom_mod_bundle, tmp_path / "missing_mod_specs")
    sub_p = b / "submission.json"
    sub = json.loads(sub_p.read_text(encoding="utf-8"))
    sub.pop("modSpecs", None)
    sub_p.write_text(json.dumps(sub, indent=2) + "\n", encoding="utf-8")
    for rel in ("cache/export/manifest.json", "cache/export/observer/run_manifest.json"):
        p = b / rel
        if p.is_file():
            m = json.loads(p.read_text(encoding="utf-8"))
            m.pop("modSpecs", None)
            p.write_text(json.dumps(m, indent=2) + "\n", encoding="utf-8")
    _resign_submission(b)
    rep = verify_submission(b, skip_replay=True)
    assert not rep.valid
    assert any("modspecs" in e.lower() for e in rep.errors), rep.errors


def test_attack_21_unknown_custom_mod_id_rejected(
    clean_custom_mod_bundle: Path, tmp_path: Path
) -> None:
    """OPUS P2-3: declaring an unregistered custom mod ID MUST FAIL (strict CUSTOM_MOD_REGISTRY enforcement)!"""
    from openeridu.economy import compute_rules_sha256

    b = _clone(clean_custom_mod_bundle, tmp_path / "unknown_mod")
    unknown_mods = ["unregistered-secret-mod-99x"]
    try:
        fake_sha = compute_rules_sha256(unknown_mods)
    except ValueError:
        fake_sha = "b" * 64
    sub_p = b / "submission.json"
    sub = json.loads(sub_p.read_text(encoding="utf-8"))
    sub["customMods"] = unknown_mods
    sub["rulesSha256"] = fake_sha
    sub["modSpecs"] = {unknown_mods[0]: {"growthFactor": 1.0, "towerValueFactor": 1.0, "act2UpkeepFactor": 1.0, "summary": "fake"}}
    sub_p.write_text(json.dumps(sub, indent=2) + "\n", encoding="utf-8")
    for rel in ("cache/export/manifest.json", "cache/export/observer/run_manifest.json"):
        p = b / rel
        if p.is_file():
            m = json.loads(p.read_text(encoding="utf-8"))
            m["rules_sha256"] = fake_sha
            m["modSpecs"] = sub["modSpecs"]
            p.write_text(json.dumps(m, indent=2) + "\n", encoding="utf-8")
    _resign_submission(b)
    rep = verify_submission(b, skip_replay=True)
    assert not rep.valid
    assert any("unknown custom mod" in e.lower() for e in rep.errors), rep.errors


def test_attack_22_conflicting_summary_ledger_events_rejected(
    clean_bundle: Path, tmp_path: Path
) -> None:
    """SOL R7 P1-3: conflicting cache/export/summary.json.ledgerEvents vs cache/export/ledger.json.events MUST FAIL!"""
    b = _clone(clean_bundle, tmp_path / "summary_ledger_conflict")
    sum_p = b / "cache" / "export" / "summary.json"
    summary = json.loads(sum_p.read_text(encoding="utf-8"))
    existing = list(summary.get("ledgerEvents") or [])
    existing.append({"kind": "blueprint_submitted", "day": 1, "blueprintId": "forged-summary-event", "originatorSeatId": "S00", "tier": 3, "computeBurned": 0})
    summary["ledgerEvents"] = existing
    sum_p.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    _resign_submission(b)
    rep = verify_submission(b, skip_replay=True)
    assert not rep.valid
    assert any("ledger event parity mismatch" in e.lower() for e in rep.errors), rep.errors


def test_attack_23_tampered_designed_day_caught_by_replay(
    clean_bundle: Path, tmp_path: Path
) -> None:
    """SOL R7 P1-4: tampering root blueprints.json designedDay while keeping all snapshots & scores identical MUST FAIL replay!"""
    b = _clone(clean_bundle, tmp_path / "tampered_designed_day")
    bp_p = b / "blueprints.json"
    bps = json.loads(bp_p.read_text(encoding="utf-8"))
    assert len(bps) >= 1
    orig_day = int(bps[0].get("designedDay", 1))
    bps[0]["designedDay"] = orig_day + 1 if orig_day < 40 else max(1, orig_day - 1)
    bp_p.write_text(json.dumps(bps, indent=2) + "\n", encoding="utf-8")
    _resign_submission(b)
    rep = verify_submission(b)
    assert not rep.valid
    assert not rep.replay_verified
    assert any("attribution" in e.lower() for e in rep.errors), rep.errors


def test_attack_24_non_integer_designed_day_rejected(
    clean_bundle: Path, tmp_path: Path
) -> None:
    """SOL R8 P1-3: string-typed designedDay ('30') MUST FAIL strict integer parity audit (never coerced silently)!"""
    b = _clone(clean_bundle, tmp_path / "string_designed_day")
    bp_p = b / "blueprints.json"
    bps = json.loads(bp_p.read_text(encoding="utf-8"))
    assert len(bps) >= 1
    bps[0]["designedDay"] = str(bps[0].get("designedDay", 1))
    bp_p.write_text(json.dumps(bps, indent=2) + "\n", encoding="utf-8")
    _resign_submission(b)
    rep = verify_submission(b, skip_replay=True)
    assert not rep.valid
    assert any("designedday" in e.lower() and "integer" in e.lower() for e in rep.errors), rep.errors


def test_attack_25_malformed_or_empty_ledger_file_no_silent_fallback(
    clean_bundle: Path, tmp_path: Path
) -> None:
    """SOL R8 P2-1: a present cache/export/ledger.json that is empty ({}) or missing events MUST FAIL (never silently fall back to summary.json)!"""
    b = _clone(clean_bundle, tmp_path / "empty_ledger_file")
    led_p = b / "cache" / "export" / "ledger.json"
    led_p.write_text("{}\n", encoding="utf-8")
    _resign_submission(b)
    rep = verify_submission(b, skip_replay=True)
    assert not rep.valid
    assert any("ledger.json" in e.lower() for e in rep.errors), rep.errors
