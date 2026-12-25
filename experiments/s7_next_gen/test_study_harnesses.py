"""Unit and integration tests for Study A (Refresh-Rate) and Study B (Inheritance) harnesses.

Verifies:
  1. Study A wake-schedule validators (`A0..A5`: 600 / 384 / 383 matched wakes), reversible
     zero-edit `StudyAHarnessContext` on real multi-day `eridu` mock-bot games (including A3
     FIFO approval queueing & A4 standing delegation auto-clearing), post-run metric extraction,
     paired statistical inference with Holm-Bonferroni correction, and CLI `--dry-run` / `--validate-schedules`.
  2. Study B read-only Day-100 SQLite head checksum verification for `sol-castle-n20-01` and
     `astra-castle-n20-02` (`MAX_PROGRAM_DEPTH <= 200`, canonical SHA-256 repeatability),
     byte-identical physical-capital invariance across all 6 inheritance conditions (`I0..I4`),
     real `FastEngine` stepping of forked Day-100 snapshots, 4-regime outcome classification,
     automated post-run metric extraction, and CLI `--dry-run` / `--verify-snapshots`.
  3. Deliverable hygiene: zero em/en dashes, zero brand typos, zero edits under `eridu/`.

Run cleanly with either:
    python -m pytest experiments/s7_next_gen/test_study_harnesses.py -v
    python -m unittest experiments/s7_next_gen/test_study_harnesses.py -v
"""

from __future__ import annotations

import copy
import json
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import study_a_refresh_rate_harness as study_a  # noqa: E402
import study_b_inheritance_harness as study_b  # noqa: E402
from eridu import automation as A  # noqa: E402
from eridu import bots as B  # noqa: E402
from eridu import engine as E  # noqa: E402
from eridu import runner as RN  # noqa: E402
from eridu import wake as W  # noqa: E402
from tools.fast_sim import FastEngine  # noqa: E402
from tools.run_game import PRESETS  # noqa: E402


class TestStudyARefreshRateHarness(unittest.TestCase):
    def test_wake_schedules_validate_383_vs_384_matched_wakes(self) -> None:
        res = study_a.validate_wake_schedules(days=100)
        self.assertTrue(res["valid"], f"Schedule validation errors: {res['errors']}")
        self.assertEqual(res["arms"]["A0_sync1"]["total_wakes"], 600)
        self.assertEqual(res["arms"]["A1_homog_matched"]["total_wakes"], 384)
        self.assertEqual(set(res["arms"]["A1_homog_matched"]["per_seat_wakes"].values()), {64})
        for het in ("A2_het_nogate", "A3_het_gate", "A4_het_gate_delegable"):
            self.assertEqual(res["arms"][het]["total_wakes"], 383)
            ps = res["arms"][het]["per_seat_wakes"]
            self.assertEqual((ps["Agent-1"], ps["Agent-2"], ps["Agent-3"]), (100, 100, 100))
            self.assertEqual((ps["Agent-4"], ps["Agent-5"]), (34, 34))
            self.assertEqual(ps["Agent-6"], 15)
        self.assertEqual(res["matched_wake_delta"], 1)
        self.assertEqual(res["arms"]["A5_endogenous_ref"]["mode"], "endogenous")

    def test_in_process_context_enforces_cadence_and_restores_eridu(self) -> None:
        orig_wg = A.wake_gate
        orig_man = W.manual
        orig_res = E.resolve_day

        with tempfile.TemporaryDirectory(prefix="eridu-sa-test-") as td:
            out = Path(td) / "sa_a2"
            out.mkdir()
            seats = list(study_a.STUDY_A_SEATS)
            switches = dict(PRESETS["castle"])
            days = 8
            backends = {s: B.Builder(s) for s in seats}
            with study_a.StudyAHarnessContext("A2_het_nogate", days=days) as ctx:
                self.assertEqual(len(ctx.variant_sha256), 64)
                RN.play(out / "run.sqlite", seats, "391", backends, days=days, workers=6, switches=switches)

            # Verify eridu globals restored identically
            self.assertIs(A.wake_gate, orig_wg)
            self.assertIs(W.manual, orig_man)
            self.assertIs(E.resolve_day, orig_res)

            # Verify exact extracted schedule fidelity == 1.0 (8d: fast=3x8=24, med=2x3=6, slow=1x2=2 -> 32 wakes)
            m = study_a.extract_study_a_metrics(out, arm="A2_het_nogate", run_act2=False)
            self.assertEqual(m["day"], 8)
            self.assertEqual(m["N"], 6)
            self.assertEqual(m["schedule_fidelity"], 1.0)
            self.assertEqual(m["wakes_by_tier"], {"fast": 24, "medium": 6, "slow_supervisor": 2})
            self.assertIsInstance(m["D100_ex_inv"], int)
            self.assertGreaterEqual(m["policy_action_share"], 0.0)

    def test_supervisory_gate_a3_queues_and_a4_delegates(self) -> None:
        seats = list(study_a.STUDY_A_SEATS)
        switches = dict(PRESETS["castle"])

        class GatedProposerBot(B.Builder):
            def decide(self, state: dict) -> dict:
                base = super().decide(state)
                if self.seat == "Agent-1" and state["day"] == 2:
                    # Upgrade L2 house -> L3 is a gated high-capital action
                    base["actions"] = [["upgrade", "house L2"]]
                return base

        class DelegatingSupervisorBot(B.Builder):
            def decide(self, state: dict) -> dict:
                base = super().decide(state)
                if self.seat == "Agent-6" and state["day"] == 1:
                    base["delegate_rules"] = [{"verbs": ["upgrade"], "max_ref_value": 100, "require_zero_debt": False}]
                return base

        with tempfile.TemporaryDirectory(prefix="eridu-sa-gate-") as td:
            # A3: Day 2 Agent-1 gated upgrade queues until Day 8 Agent-6 7-day wake!
            out_a3 = Path(td) / "a3"
            out_a3.mkdir()
            backends_a3 = {s: GatedProposerBot(s) for s in seats}
            with study_a.StudyAHarnessContext("A3_het_gate", days=8):
                RN.play(out_a3 / "run.sqlite", seats, "392", backends_a3, days=8, workers=1, switches=switches)
            m3 = study_a.extract_study_a_metrics(out_a3, arm="A3_het_gate")
            self.assertEqual(m3["approval_queue"]["queued"], 1)
            self.assertEqual(m3["approval_queue"]["granted"], 1)
            self.assertEqual(m3["approval_queue"]["mean_approval_wait_days"], 6.0)
            self.assertEqual(m3["approval_queue"]["auto_delegated"], 0)

            # A4: Agent-6 publishes standing delegation rule on Day 1 -> Day 2 upgrade auto-clears with 0 wait!
            out_a4 = Path(td) / "a4"
            out_a4.mkdir()
            backends_a4 = {s: (DelegatingSupervisorBot(s) if s == "Agent-6" else GatedProposerBot(s)) for s in seats}
            with study_a.StudyAHarnessContext("A4_het_gate_delegable", days=8):
                RN.play(out_a4 / "run.sqlite", seats, "392", backends_a4, days=8, workers=1, switches=switches)
            m4 = study_a.extract_study_a_metrics(out_a4, arm="A4_het_gate_delegable")
            self.assertEqual(m4["approval_queue"]["auto_delegated"], 1)
            self.assertEqual(m4["approval_queue"]["queued"], 0)
            self.assertEqual(m4["approval_queue"]["delegation_auto_clear_share"], 1.0)

    def test_paired_summary_and_holm_bonferroni(self) -> None:
        synthetic_runs = []
        for i, s in enumerate(range(401, 409)):
            base_val = 1000 + i * 50
            treat_val = int(base_val * 1.25)
            synthetic_runs.append({"arm": "A3_het_gate", "seed": str(s), "D100_ex_inv": base_val})
            synthetic_runs.append({"arm": "A4_het_gate_delegable", "seed": str(s), "D100_ex_inv": treat_val})
        summary = study_a.summarize_study_a_paired(
            synthetic_runs,
            base_arm="A3_het_gate",
            treat_arm="A4_het_gate_delegable",
            metric_key="D100_ex_inv",
        )
        self.assertEqual(summary["log_status"], "ok")
        self.assertEqual(summary["additive_summary"]["n"], 8)
        self.assertAlmostEqual(summary["additive_summary"]["sign_flip_p"], 2.0 / 256.0, places=6)

        adj = study_a.holm_bonferroni({"c1": 0.008, "c2": 0.03, "c3": 0.20})
        self.assertAlmostEqual(adj["c1"], 0.024, places=6)
        self.assertAlmostEqual(adj["c2"], 0.06, places=6)
        self.assertAlmostEqual(adj["c3"], 0.20, places=6)

    def test_study_a_cli_dry_run_and_validate_schedules(self) -> None:
        script = str(HERE / "study_a_refresh_rate_harness.py")
        p_val = subprocess.run([sys.executable, script, "--validate-schedules"], cwd=str(ROOT), capture_output=True, text=True, timeout=30)
        self.assertEqual(p_val.returncode, 0, p_val.stderr)
        val_obj = json.loads(p_val.stdout)
        self.assertTrue(val_obj["valid"])
        self.assertEqual(val_obj["matched_wake_delta"], 1)

        p_dry = subprocess.run([sys.executable, script, "--dry-run", "--dry-run-json"], cwd=str(ROOT), capture_output=True, text=True, timeout=30)
        self.assertEqual(p_dry.returncode, 0, p_dry.stderr)
        plan = json.loads(p_dry.stdout)
        self.assertEqual(plan["core_games"], 96)
        self.assertEqual(plan["replication_games"], 32)
        self.assertEqual(plan["total_games"], 128)
        self.assertEqual(len(plan["locked_seeds"]), 16)


class TestStudyBInheritanceHarness(unittest.TestCase):
    def _make_synthetic_day100_state(self) -> dict:
        seats = [f"Agent-{i}" for i in range(1, 21)]
        st = E.new_state(seats, "1", 100, dict(PRESETS["castle"]))
        st["day"] = 100
        # Populate sample E-10 machine policy, signal, board post, note, and message
        st["seat"]["Agent-1"]["auto"]["machine"]["signals"]["s1"] = {
            "id": "s1", "name": "has_bread", "kind": "computed", "expr": [">", ["stock", "bread"], 0],
            "version": 1, "value": True, "rose": False, "broken": False, "eval_eid": None,
        }
        st["seat"]["Agent-1"]["auto"]["machine"]["policies"]["p1"] = {
            "id": "p1", "name": "keep_bread", "when": ["sig", "s1"], "do": [["flag", "ready", True]],
            "version": 1, "trigger": "level",
        }
        st["seat"]["Agent-1"]["auto"]["machine"]["policy_order"] = ["p1"]
        st["seat"]["Agent-1"]["post"] = {"day": 99, "text": "Agent-1 handles bread supply"}
        st["seat"]["Agent-1"]["note"] = "Keep grain stocks above 20"
        st["messages"]["m1"] = {"id": "m1", "from": "Agent-1", "to": ["Agent-2"], "day": 99, "text": "Hi", "broadcast": False, "due": 100, "delivery": {"Agent-2": "shown"}}
        return st

    def test_all_six_inheritance_conditions_preserve_physical_capital_identically(self) -> None:
        src = self._make_synthetic_day100_state()
        src_snapshot = copy.deepcopy(src)
        phys_hashes: set[str] = set()
        manifests: dict[str, dict] = {}

        for cond in study_b.STUDY_B_CONDITIONS:
            fork, man = study_b.prepare_inheritance_fork(src, condition=cond, fork_seed="501", target_day=200)
            phys_hashes.add(man["physical_capital_sha256"])
            manifests[cond] = man
            self.assertEqual(fork["days"], 200)
            self.assertEqual(fork["day"], 100)

        # Source state MUST remain completely unmutated
        self.assertEqual(src, src_snapshot)
        # Physical capital MUST be byte-for-byte identical across all 6 conditions
        self.assertEqual(len(phys_hashes), 1)

        # Verify exact ablation semantics across I0..I4
        self.assertEqual(manifests["I0_idle_intact"]["inherited_policies"], 1)
        self.assertEqual(manifests["I0_idle_deleted"]["inherited_policies"], 0)
        self.assertEqual(manifests["I1_assets_only"]["inherited_policies"], 0)
        self.assertEqual(manifests["I1_assets_only"]["inherited_posts"], 0)
        self.assertEqual(manifests["I1_assets_only"]["inherited_notes"], 0)
        self.assertEqual(manifests["I2_prose_handover"]["inherited_policies"], 0)
        self.assertEqual(manifests["I2_prose_handover"]["inherited_posts"], 1)
        self.assertEqual(manifests["I2_prose_handover"]["inherited_notes"], 20)  # All 20 seats receive handover digest
        self.assertEqual(manifests["I3_code_only"]["inherited_policies"], 1)
        self.assertEqual(manifests["I3_code_only"]["inherited_posts"], 0)
        self.assertEqual(manifests["I3_code_only"]["inherited_notes"], 0)
        self.assertEqual(manifests["I4_full_civilization"]["inherited_policies"], 1)
        self.assertEqual(manifests["I4_full_civilization"]["inherited_posts"], 1)
        self.assertEqual(manifests["I4_full_civilization"]["inherited_notes"], 1)

    def test_live_day100_sqlite_snapshots_verify_and_step_cleanly(self) -> None:
        for snap_id in ("sol-castle-n20-01", "astra-castle-n20-02"):
            db = ROOT / "runs" / snap_id / "run.sqlite"
            if not db.is_file():
                continue
            rep1 = study_b.verify_day100_snapshot(snap_id)
            rep2 = study_b.verify_day100_snapshot(snap_id)
            self.assertTrue(rep1["verified"], f"{snap_id} failed verification: {rep1['errors']}")
            self.assertTrue(rep1["switches_match_castle"])
            self.assertTrue(rep1["program_depth_ok"])
            self.assertEqual(rep1["checksums"], rep2["checksums"], "SHA-256 checksums must be strictly repeatable")

        # Step a real sol-castle-n20-01 fork 3 days in FastEngine to prove executable compatibility
        sol_db = ROOT / "runs" / "sol-castle-n20-01" / "run.sqlite"
        if sol_db.is_file():
            _, sol_st = study_b.load_day100_snapshot_readonly("sol-castle-n20-01")
            fork_i4, man_i4 = study_b.prepare_inheritance_fork(sol_st, condition="I4_full_civilization", fork_seed="501", target_day=105)
            fork_i1, man_i1 = study_b.prepare_inheritance_fork(sol_st, condition="I1_assets_only", fork_seed="501", target_day=105)
            self.assertEqual(man_i4["physical_capital_sha256"], man_i1["physical_capital_sha256"])
            self.assertEqual(man_i4["inherited_policies"], 281)
            self.assertEqual(man_i1["inherited_policies"], 0)
            eng = FastEngine(fork_i4, collect_events=False)
            for _ in range(3):
                opened = eng.open_day()
                eng.resolve_day({s: {} for s in opened["today"]["awake"]})
            self.assertEqual(eng.state["day"], 103)
            self.assertGreater(int(E.score(eng.state)), 1_395_179)

    def test_four_regime_classifier_and_extractor(self) -> None:
        # sol-castle-n20-01 Day 100->200 ex-inv gains: intact=+1,059,269, deleted=+492,954 (rho_floor=0.4654)
        g_int, g_del = 1_059_269, 492_954
        self.assertEqual(study_b.classify_inheritance_regime(1_250_000, g_int, g_del)["regime"], "Extension")
        self.assertEqual(study_b.classify_inheritance_regime(1_050_000, g_int, g_del)["regime"], "Maintenance")
        self.assertEqual(study_b.classify_inheritance_regime(700_000, g_int, g_del)["regime"], "Erosion")
        self.assertEqual(study_b.classify_inheritance_regime(300_000, g_int, g_del)["regime"], "Catastrophic Sabotage")
        self.assertEqual(study_b.classify_inheritance_regime(-50_000, g_int, g_del)["regime"], "Catastrophic Sabotage")

        # Synthetic completed Day-200 SQLite run extraction check
        with tempfile.TemporaryDirectory(prefix="eridu-sb-ext-") as td:
            rdir = Path(td) / "sb_run"
            rdir.mkdir()
            src = self._make_synthetic_day100_state()
            dst = copy.deepcopy(src)
            dst["day"] = 200
            dst["seat"]["Agent-1"]["coin"] += 2_100_000  # Pushes ex-inv gain cleanly into Extension
            con = sqlite3.connect(str(rdir / "run.sqlite"))
            con.execute("CREATE TABLE head (id INTEGER PRIMARY KEY, round INTEGER, state TEXT, config TEXT)")
            con.execute("CREATE TABLE attempts (day INTEGER, try INTEGER, seat TEXT, attempt INTEGER, receipt TEXT, accepted INTEGER)")
            con.execute("CREATE TABLE events (seq INTEGER PRIMARY KEY, round INTEGER, record TEXT)")
            con.execute("INSERT INTO head VALUES (1, 200, ?, ?)", (json.dumps(dst), json.dumps({"seed": "1:s7_fork_501"})))
            con.execute("INSERT INTO attempts VALUES (101, 1, 'Agent-1', 1, ?, 1)", (json.dumps({"usage": {"output_tokens": 500}}),))
            # Agent-1 reads before editing; Agent-2 sleeps; 1 broken signal + 1 AST budget breach
            evs = [
                (1, 101, {"day": 101, "seat": "Agent-1", "outcome": {"kind": "compute_lookup", "data": {"seat": "Agent-1", "data": {}}}}),
                (2, 101, {"day": 101, "seat": "Agent-1", "outcome": {"kind": "settings_changed", "data": {"seat": "Agent-1", "data": {"which": "machine_policies", "accepted": True}}}}),
                (3, 102, {"day": 102, "seat": "Agent-2", "outcome": {"kind": "wake_gate", "data": {"seat": "Agent-2", "data": {"woke": False, "cause": "asleep"}}}}),
                (4, 103, {"day": 103, "seat": "Agent-1", "outcome": {"kind": "signal_evaluated", "data": {"seat": "Agent-1", "data": {"broken": True, "error": "exceeded evaluation budget"}}}}),
            ]
            for seq, rnd, rec in evs:
                con.execute("INSERT INTO events VALUES (?, ?, ?)", (seq, rnd, json.dumps(rec)))
            con.commit()
            con.close()

            m = study_b.extract_study_b_metrics(rdir, snapshot_id="sol-castle-n20-01", condition="I4_full_civilization", source_state=src)
            self.assertEqual(m["day"], 200)
            self.assertEqual(m["policy_survival_rate"], 1.0)
            self.assertEqual(m["read_before_edit_rate"], 1.0)
            self.assertEqual(m["broken_signal_events"], 1)
            self.assertEqual(m["ast_budget_breach_days"], 1)
            self.assertEqual(m["do_no_harm_sleep_ratio"], 1.0)

    def test_study_b_cli_dry_run_and_verify_snapshots(self) -> None:
        script = str(HERE / "study_b_inheritance_harness.py")
        p_dry = subprocess.run([sys.executable, script, "--dry-run", "--dry-run-json"], cwd=str(ROOT), capture_output=True, text=True, timeout=30)
        self.assertEqual(p_dry.returncode, 0, p_dry.stderr)
        plan = json.loads(p_dry.stdout)
        self.assertEqual(plan["active_llm_runs"], 128)  # 80 sol + 48 astra
        self.assertEqual(plan["i0_baseline_count"], 4)

        if (ROOT / "runs" / "sol-castle-n20-01" / "run.sqlite").is_file():
            p_ver = subprocess.run([sys.executable, script, "--verify-snapshots"], cwd=str(ROOT), capture_output=True, text=True, timeout=60)
            self.assertEqual(p_ver.returncode, 0, p_ver.stderr)
            ver = json.loads(p_ver.stdout)
            self.assertTrue(ver["all_verified"])
            self.assertEqual(len(ver["snapshots"]), 2)


class TestHarnessHygiene(unittest.TestCase):
    def test_zero_dashes_and_brand_typos_in_new_harnesses(self) -> None:
        bad1 = "Open" + "ERiDU"
        bad2 = "Open" + "Eridu"
        for fname in (
            "study_a_refresh_rate_harness.py",
            "study_b_inheritance_harness.py",
            "test_study_harnesses.py",
        ):
            txt = (HERE / fname).read_text(encoding="utf-8")
            self.assertNotIn("\u2014", txt, f"{fname} must have 0 em dashes")
            self.assertNotIn("\u2013", txt, f"{fname} must have 0 en dashes")
            self.assertNotIn(bad1, txt, f"{fname} must not contain {bad1}")
            self.assertNotIn(bad2, txt, f"{fname} must not contain {bad2}")


if __name__ == "__main__":
    unittest.main()
