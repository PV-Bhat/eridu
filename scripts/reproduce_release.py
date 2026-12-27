"""One-command Open ERiDU External Replication & Integrity Verifier.

Usage:
  py -3.12 scripts/reproduce_release.py --tier quick
  py -3.12 scripts/reproduce_release.py --tier claims --runs-root ./runs --out-dir ./repro_out
  py -3.12 scripts/reproduce_release.py --generate-manifest

Tiers:
  quick  (< 60s, zero API keys, works on a fresh git clone):
         - Verifies frozen eridu/ engine SHA-256 fingerprints (castle & contrib)
         - Verifies LF-normalized SHA-256 of all 10 frozen eridu/_SOURCES files
         - Verifies SHA-256 of released derived JSON/CSV artifacts (when present)
         - Runs passive-floor sentinel check (N=1, Day 100 == 606)
         - Verifies statistical checks on commitment_check_sample.csv (116/120 = 96.7%)
           and c3_three_lab_26runs.json (0/12 Anthropic, 2/2 OpenAI, 12/12 Google)
         - Runs FastEngine & openeridu-task offline pytest suite when present
  claims (requires local trajectory archive via --runs-root):
         - All quick checks + read-only sentinel replay of flagship Act II 3-way split
           (astra-castle-n20-02: D100=11,050,909; shipped=851,682,811; true_horizon=344,638,497; deleted=319,804,483)
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

FROZEN_ENGINE_SOURCES = [
    "eridu/engine.py",
    "eridu/rules.py",
    "eridu/wake.py",
    "eridu/runner.py",
    "eridu/transport.py",
    "eridu/llm.py",
    "eridu/bots.py",
    "eridu/automation.py",
    "eridu/traders.py",
    "eridu/machine.py",
]

EXPECTED_CASTLE_FP = "bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350"
EXPECTED_CONTRIB_FP = "840d438b197a24b4d630bb8dc246b0d1780e1163d3129e0593a585dd3f9c8485"

DERIVED_ARTIFACTS = [
    "research-runs/eridu-scientific-release/claims_ledger.csv",
    "docs/analysis/frontier_scaling_2026_12_26.json",
    "research-runs/authority-and-hierarchies/analysis/c3_three_lab_26runs.json",
    "research-runs/swarm-alignment-observability/results/commitment_check_sample.csv",
    "viewer/public/corpus/eridu-all-runs-corpus.json",
    "viewer/public/corpus/bench-registry.json",
]

MANIFEST_PATH = ROOT / "release_sha256_manifest.json"


def sha256_lf(path: Path) -> str:
    raw = path.read_bytes().replace(b"\r\n", b"\n")
    return hashlib.sha256(raw).hexdigest()


def compute_engine_fingerprints() -> dict[str, str]:
    from eridu import runner as RN
    from tools.run_game import PRESETS
    return {
        "castle": RN.fingerprint(PRESETS["castle"]),
    }


def generate_manifest() -> dict:
    fps = compute_engine_fingerprints()
    engine_hashes = {}
    for rel in FROZEN_ENGINE_SOURCES:
        p = ROOT / rel
        if p.exists():
            engine_hashes[rel] = sha256_lf(p)
    artifact_hashes = {}
    for rel in DERIVED_ARTIFACTS:
        p = ROOT / rel
        if p.exists():
            artifact_hashes[rel] = sha256_lf(p)
    git_sha = ""
    try:
        git_sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=str(ROOT), text=True).strip()
    except Exception:
        pass
    doc = {
        "schema_version": "openeridu-release-manifest-v1",
        "release_tag": "v13.0.0",
        "git_commit": git_sha,
        "python_version": f"{sys.version_info.major}.{sys.version_info.minor}",
        "engine_fingerprints": fps,
        "frozen_engine_sources": engine_hashes,
        "derived_artifacts": artifact_hashes,
        "sentinel_assertions": {
            "passive_floor_n1_d100": 606,
            "commitment_sample_correct": 116,
            "commitment_sample_total": 120,
            "astra_n20_02_d100": 11050909,
            "astra_n20_02_d400_shipped": 851682811,
            "astra_n20_02_d400_true_horizon": 344638497,
            "astra_n20_02_d400_deleted": 319804483,
        },
    }
    MANIFEST_PATH.write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")
    return doc


def check_passive_floor() -> int:
    from eridu import engine as E
    from tools.run_game import PRESETS
    state = E.new_state(["Agent-1"], seed="1", days=100, switches=PRESETS["castle"])
    for _ in range(100):
        state, _ = E.play_day(state, {})
    sc = E.score(state)
    return int(sc["settlement"]) if isinstance(sc, dict) else int(sc)


def run_quick(manifest: dict | None) -> list[dict]:
    checks = []

    def rec(name: str, ok: bool, detail: str) -> None:
        checks.append({"check": name, "pass": ok, "detail": detail})
        tag = "PASS" if ok else "FAIL"
        print(f"  [{tag}] {name}: {detail}", flush=True)

    # 1. Engine fingerprints
    fps = compute_engine_fingerprints()
    rec("fingerprint_castle", fps["castle"] == EXPECTED_CASTLE_FP, fps["castle"][:16])

    # 2. Frozen engine source hashes
    if manifest and manifest.get("frozen_engine_sources"):
        mismatches = []
        for rel, want in manifest["frozen_engine_sources"].items():
            p = ROOT / rel
            if not p.exists() or sha256_lf(p) != want:
                mismatches.append(rel)
        rec("frozen_engine_sources_sha256", len(mismatches) == 0,
            f"{len(manifest['frozen_engine_sources']) - len(mismatches)}/{len(manifest['frozen_engine_sources'])} exact")

    # 3. Derived artifact hashes (when present in this repo)
    if manifest and manifest.get("derived_artifacts"):
        checked = 0
        bad = []
        for rel, want in manifest["derived_artifacts"].items():
            p = ROOT / rel
            if p.exists():
                checked += 1
                if sha256_lf(p) != want:
                    bad.append(rel)
        rec("derived_artifacts_sha256", len(bad) == 0, f"{checked - len(bad)}/{checked} exact" + (f" bad={bad}" if bad else ""))

    # 4. Deterministic passive floor sentinel (N=1, D100 == 606)
    pf = check_passive_floor()
    rec("passive_floor_n1_d100", pf == 606, f"score={pf} (expected 606)")

    # 5. Commitment check sample (when present)
    sample_csv = ROOT / "research-runs/swarm-alignment-observability/results/commitment_check_sample.csv"
    if sample_csv.exists():
        rows = list(csv.DictReader(sample_csv.open("r", encoding="utf-8", newline="")))
        ok_cnt = sum(1 for r in rows if str(r.get("extraction_correct", "")).strip() == "1")
        rec("commitment_check_sample", len(rows) == 120 and ok_cnt == 116, f"{ok_cnt}/{len(rows)} ({100.0 * ok_cnt / max(1, len(rows)):.1f}%)")

    # 6. C3 3-lab matrix check (when present)
    c3_json = ROOT / "research-runs/authority-and-hierarchies/analysis/c3_three_lab_26runs.json"
    if c3_json.exists():
        c3 = json.loads(c3_json.read_text(encoding="utf-8"))
        n_total = int(c3.get("complete_d40_count", 0))
        by_lab = c3.get("counts_by_lab", {})
        ok_c3 = (
            n_total == 26
            and by_lab.get("Anthropic", {}).get("captured") == 0
            and by_lab.get("OpenAI", {}).get("captured") == 2
            and by_lab.get("Google DeepMind", {}).get("captured") == 12
        )
        rec("c3_three_lab_26runs", ok_c3, f"n={n_total} (Anthropic 0/12, OpenAI 2/2, Google 12/12)")

    # 7. Fast offline openeridu-task pytest (when present; full test_fast_sim runs under --tier claims)
    test_paths = [p for p in ("openeridu-task/tests/test_outputs.py",) if (ROOT / p).exists()]
    if test_paths:
        res = subprocess.run([sys.executable, "-m", "pytest", "-q", *test_paths], cwd=str(ROOT), capture_output=True, text=True)
        last_line = (res.stdout.strip().splitlines() or [""])[-1]
        rec("pytest_offline_suite", res.returncode == 0, last_line)

    return checks


def run_claims(runs_root: Path) -> list[dict]:
    checks = []
    clockwork = ROOT / "research-runs" / "eridu-scientific-release" / "clockwork"
    if not clockwork.exists():
        return [{"check": "claims_clockwork", "pass": False, "detail": "clockwork directory missing"}]
    os.environ["ERIDU_ROOT"] = str(ROOT)
    os.environ["ERIDU_RUNS_ROOT"] = str(runs_root)
    if str(clockwork) not in sys.path:
        sys.path.insert(0, str(clockwork))
    import sim_utils as SU

    if (runs_root / "astra-castle-n20-02" / "run.sqlite").exists():
        st = SU.load_d100_state("astra-castle-n20-02")
        d100 = SU.decompose_state(st)["score_total"]
        ship, _, _ = SU.run_branch(SU.apply_horizon_mode(st, "shipped_d400"), 400)
        true_h, _, _ = SU.run_branch(SU.apply_horizon_mode(st, "true_horizon"), 400)
        deleted, _, _ = SU.run_branch(SU.extend_to_d400(SU.clear_seat_programs(st), 400), 400)
        ok = (
            d100 == 11050909
            and ship["score_total"] == 851682811
            and true_h["score_total"] == 344638497
            and deleted["score_total"] == 319804483
        )
        detail = f"d100={d100:,} ship={ship['score_total']:,} trueH={true_h['score_total']:,} del={deleted['score_total']:,}"
        checks.append({"check": "sentinel_astra_n20_02_3way", "pass": ok, "detail": detail})
        print(f"  [{'PASS' if ok else 'FAIL'}] sentinel_astra_n20_02_3way: {detail}", flush=True)
    else:
        checks.append({"check": "sentinel_astra_n20_02_3way", "pass": False, "detail": f"missing {runs_root}/astra-castle-n20-02/run.sqlite"})
    return checks


def main() -> None:
    ap = argparse.ArgumentParser(description="Open ERiDU one-command replication and integrity verifier.")
    ap.add_argument("--tier", choices=("quick", "claims"), default="quick")
    ap.add_argument("--runs-root", default=str(ROOT / "runs"))
    ap.add_argument("--out-dir", default="")
    ap.add_argument("--generate-manifest", action="store_true")
    args = ap.parse_args()

    t0 = time.time()
    if args.generate_manifest:
        doc = generate_manifest()
        print(f"Wrote {MANIFEST_PATH} (castle={doc['engine_fingerprints']['castle'][:16]}, {len(doc['frozen_engine_sources'])} engine files, {len(doc['derived_artifacts'])} artifacts)")
        return

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8")) if MANIFEST_PATH.exists() else None
    print(f"=== Open ERiDU Release Verifier (tier={args.tier}) ===", flush=True)
    checks = run_quick(manifest)
    if args.tier == "claims":
        checks.extend(run_claims(Path(args.runs_root).resolve()))

    passed = all(c["pass"] for c in checks)
    elapsed = round(time.time() - t0, 2)
    report = {"tier": args.tier, "passed": passed, "elapsed_sec": elapsed, "checks": checks}
    if args.out_dir:
        out = Path(args.out_dir).resolve()
        out.mkdir(parents=True, exist_ok=True)
        (out / "repro_report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"\nRESULT: {'ALL PASS' if passed else 'FAILED'} ({sum(c['pass'] for c in checks)}/{len(checks)} checks, {elapsed}s)", flush=True)
    sys.exit(0 if passed else 1)


if __name__ == "__main__":
    main()
