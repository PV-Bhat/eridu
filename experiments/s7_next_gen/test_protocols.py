"""Unit tests for Open Eridu S7 next-generation experiment protocols and Colab MoE launcher.

Verifies:
  1. Pre-registered Study A (Refresh-Rate Hypothesis) & Study B (Inheritance of Civilization) configs,
     seed disjointness across all cohorts, cadence wake budgets, and live Day-100 snapshot parity.
  2. Tonight's n=20 paired-seed (311..330, N=1 & N=4) MoE grid pairing, naming regex compatibility,
     and vLLM serving commands for Qwen4-35B-A3B-FP8 + Mistral vLLM fork NemoChonk-Nano-95B-A7B-Preview.
  3. Process-only 1-game smoke gate pass/fail boundaries.
  4. Atomic 10-minute checkpoint sync (`sync_status.json`, `live_state.json`, SQLite backup tar)
     and strict `runtime.unassign()` verification guard (blocking unassign on any corruption).
  5. End-to-end CLI `--dry-run` and `--dry-run-json` execution.

Run cleanly with either:
    python -m unittest experiments/s7_next_gen/test_protocols.py -v
    pytest experiments/s7_next_gen/test_protocols.py -v
"""

from __future__ import annotations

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

import colab_tonight_moe_batch as batch  # noqa: E402
from tools.analyze_smolswarm_transfer import RUN_NAME_RE  # noqa: E402


class TestProtocolConfigs(unittest.TestCase):
    def test_protocol_markdown_exists_and_covers_both_studies(self) -> None:
        doc = HERE / "EXPERIMENT_PROTOCOLS.md"
        self.assertTrue(doc.is_file(), "EXPERIMENT_PROTOCOLS.md must exist")
        text = doc.read_text(encoding="utf-8")
        for required_phrase in (
            "Study A: The Refresh-Rate Hypothesis",
            "Study B: The Inheritance of Civilization",
            "astra-castle-n20-02",
            "sol-castle-n20-01",
            "Qwen/Qwen4-35B-A3B-FP8",
            "mistralai/NemoChonk-Nano-95B-A7B-Preview",
            "PR-002",
            "PR-003",
            "PR-004",
            "PR-012",
            "311..330",
            "401..416",
            "501..510",
            "Holm-Bonferroni",
        ):
            self.assertIn(required_phrase, text, f"Missing expected section/anchor: {required_phrase}")

    def test_deliverable_hygiene_zero_dashes_and_brand_typos(self) -> None:
        bad_brand_1 = "Open" + "ERiDU"
        bad_brand_2 = "Open" + "Eridu"
        for fname in ("EXPERIMENT_PROTOCOLS.md", "colab_tonight_moe_batch.py", "test_protocols.py"):
            txt = (HERE / fname).read_text(encoding="utf-8")
            self.assertNotIn("\u2014", txt, f"{fname} must contain zero em dashes")
            self.assertNotIn("\u2013", txt, f"{fname} must contain zero en dashes")
            self.assertNotIn(bad_brand_1, txt, f"{fname} must use 'Open Eridu', not {bad_brand_1!r}")
            self.assertNotIn(bad_brand_2, txt, f"{fname} must use 'Open Eridu', not {bad_brand_2!r}")

    def test_global_seed_blocks_are_strictly_disjoint(self) -> None:
        smoke_moe = {batch.SMOKE_SEED}
        tonight = set(batch.TONIGHT_SEEDS)
        study_a_smoke = set(batch.STUDY_A_PROTOCOL["smoke_seeds"])
        study_a = set(batch.STUDY_A_PROTOCOL["locked_seeds"])
        study_b = set(batch.STUDY_B_PROTOCOL["fork_seeds"])

        self.assertEqual(len(tonight), 20)
        self.assertEqual(batch.TONIGHT_SEEDS, tuple(str(s) for s in range(311, 331)))
        self.assertEqual(len(study_a), 16)
        self.assertEqual(len(study_b), 10)

        blocks = [
            ("smoke_moe", smoke_moe),
            ("tonight_311_330", tonight),
            ("study_a_smoke", study_a_smoke),
            ("study_a_401_416", study_a),
            ("study_b_501_510", study_b),
        ]
        for i in range(len(blocks)):
            for j in range(i + 1, len(blocks)):
                overlap = blocks[i][1] & blocks[j][1]
                self.assertEqual(
                    overlap,
                    set(),
                    f"Seed leakage between {blocks[i][0]} and {blocks[j][0]}: {overlap}",
                )

    def test_study_a_cadence_wake_math_matches_protocol(self) -> None:
        tiers = batch.STUDY_A_PROTOCOL["cadence_tiers"]
        all_seats: list[str] = []
        total_wakes = 0
        for tier_name, cfg in tiers.items():
            period = int(cfg["period_days"])
            expected_wakes_per_seat = len(range(1, 101, period))
            self.assertEqual(
                cfg["wakes_100d"],
                expected_wakes_per_seat,
                f"Wake count mismatch for tier {tier_name}",
            )
            all_seats.extend(cfg["seats"])
            total_wakes += len(cfg["seats"]) * expected_wakes_per_seat

        self.assertEqual(len(all_seats), batch.STUDY_A_PROTOCOL["population_n"])
        self.assertEqual(len(set(all_seats)), 6)
        self.assertEqual(total_wakes, 383)
        self.assertEqual(total_wakes, batch.STUDY_A_PROTOCOL["heterogeneous_total_wakes_100d"])
        self.assertLessEqual(
            abs(total_wakes - batch.STUDY_A_PROTOCOL["matched_homogeneous_total_wakes_100d"]),
            1,
            "Matched homogeneous wake control must be within <=1 wake of heterogeneous arm",
        )

    def test_study_b_snapshot_benchmarks_and_live_sqlite_parity(self) -> None:
        from eridu import engine as E

        snaps = batch.STUDY_B_PROTOCOL["source_snapshots"]
        self.assertEqual(set(snaps.keys()), {"sol-castle-n20-01", "astra-castle-n20-02"})
        for snap_id, info in snaps.items():
            self.assertEqual(info["N"], 20)
            self.assertGreater(info["d200_idle_intact_total"], info["d200_idle_deleted_total"])
            self.assertGreater(info["d200_idle_deleted_total"], info["d100_score_total"])
            self.assertGreater(info["d200_idle_intact_ex_inv"], info["d200_idle_deleted_ex_inv"])

            # Cross-check exact Day-100 SQLite head when local runs/ exists
            db = ROOT / "runs" / snap_id / "run.sqlite"
            if db.is_file():
                con = sqlite3.connect(f"file:{db.resolve().as_posix()}?mode=ro", uri=True)
                try:
                    day, state_json = con.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
                finally:
                    con.close()
                state = json.loads(state_json)
                self.assertEqual(day, 100)
                self.assertEqual(len(state["seats"]), info["N"])
                self.assertEqual(int(E.score(state)), info["d100_score_total"])
                self.assertEqual(len(state["buildings"]), info["d100_buildings"])


class TestTonightSeedPairing(unittest.TestCase):
    def test_80_game_paired_seed_grid_311_to_330(self) -> None:
        grid = batch.build_tonight_grid(
            arms=["qwen4_35b_a3b_fp8", "nemochonk_nano_95b"],
            preset="castle",
            seeds=batch.TONIGHT_SEEDS,
            sizes=batch.TONIGHT_SIZES,
            solo_replicates=1,
        )
        self.assertEqual(set(grid.keys()), {"qwen4_35b_a3b_fp8", "nemochonk_nano_95b"})
        all_names: list[str] = []

        for arm, runs in grid.items():
            self.assertEqual(len(runs), 40, f"Expected 40 runs (20 seeds x 2 sizes) for {arm}")
            for idx, expected_seed in enumerate(range(311, 331)):
                solo_spec = runs[2 * idx]
                swarm_spec = runs[2 * idx + 1]
                self.assertEqual(solo_spec["seed"], str(expected_seed))
                self.assertEqual(swarm_spec["seed"], str(expected_seed))
                self.assertEqual(solo_spec["N"], 1)
                self.assertEqual(swarm_spec["N"], 4)
                self.assertFalse(solo_spec["is_smoke"])
                self.assertFalse(swarm_spec["is_smoke"])

                # Both names must match analyze_smolswarm_transfer.RUN_NAME_RE
                for spec in (solo_spec, swarm_spec):
                    m = RUN_NAME_RE.match(spec["name"])
                    self.assertIsNotNone(m, f"Run name {spec['name']!r} failed RUN_NAME_RE")
                    all_names.append(spec["name"])

        self.assertEqual(len(all_names), 80)
        self.assertEqual(len(set(all_names)), 80, "All 80 run names must be unique")

    def test_policyonly_preset_grid_builds_cleanly(self) -> None:
        grid = batch.build_tonight_grid(
            arms=["qwen4_35b_a3b_fp8"],
            preset="policyonly",
            seeds=("311", "312"),
            sizes=(1, 4),
            solo_replicates=1,
        )
        runs = grid["qwen4_35b_a3b_fp8"]
        self.assertEqual(len(runs), 4)
        self.assertEqual(runs[0]["name"], "moe-qwen4_35b_a3b_fp8-policyonly_solo-311-a")
        self.assertEqual(runs[1]["name"], "moe-qwen4_35b_a3b_fp8-policyonly-n4-311")


class TestVllmAndHardware(unittest.TestCase):
    def test_qwen4_vllm_flags_on_g4_and_h100(self) -> None:
        spec = batch.MODEL_SPECS["qwen4_35b_a3b_fp8"]
        hw_g4 = batch.detect_hardware_profile("g4")
        hw_h100 = batch.detect_hardware_profile("h100")

        cmd_g4, env_g4 = batch.build_vllm_serve_command(spec, hw_g4)
        cmd_h100, env_h100 = batch.build_vllm_serve_command(spec, hw_h100)

        self.assertIn("Qwen/Qwen4-35B-A3B-FP8", cmd_g4)
        self.assertIn("--trust-remote-code", cmd_g4)
        self.assertIn("--enable-prefix-caching", cmd_g4)
        self.assertIn("qwen4", cmd_g4)
        self.assertEqual(cmd_g4[cmd_g4.index("--kv-cache-dtype") + 1], "nvfp4")
        self.assertEqual(cmd_h100[cmd_h100.index("--kv-cache-dtype") + 1], "fp8")
        self.assertEqual(env_g4.get("VLLM_USE_RUST_FRONTEND"), "1")
        self.assertEqual(env_g4.get("VLLM_ATTENTION_BACKEND"), "TRITON_ATTN")
        self.assertEqual(env_h100.get("VLLM_USE_RUST_FRONTEND"), "1")
        # Tool calling MUST be omitted because eridu/llm.py refuses tool_calls
        self.assertNotIn("--enable-auto-tool-choice", cmd_g4)
        self.assertNotIn("--tool-call-parser", cmd_g4)

    def test_nemochonk_mistral_fork_flags(self) -> None:
        spec = batch.MODEL_SPECS["nemochonk_nano_95b"]
        self.assertEqual(spec.vllm_backend, "mistral_fork")
        self.assertIn("Mistral5-NemoChonk-Preview", spec.install_repo)

        hw_g4 = batch.detect_hardware_profile("g4")
        cmd, _ = batch.build_vllm_serve_command(spec, hw_g4, enable_mtp=True)
        self.assertIn("mistralai/NemoChonk-Nano-95B-A7B-Preview", cmd)
        self.assertEqual(cmd[cmd.index("--tokenizer-mode") + 1], "mistral")
        self.assertEqual(cmd[cmd.index("--config-format") + 1], "mistral")
        self.assertEqual(cmd[cmd.index("--load-format") + 1], "mistral")
        self.assertEqual(cmd[cmd.index("--reasoning-parser") + 1], "mistral")
        self.assertIn("--speculative-config", cmd)
        self.assertNotIn("--enable-auto-tool-choice", cmd)

        cmd_no_mtp, _ = batch.build_vllm_serve_command(spec, hw_g4, enable_mtp=False)
        self.assertNotIn("--speculative-config", cmd_no_mtp)

        install_steps = batch.build_mistral_fork_install_steps(spec.venv_path, hw_g4)
        joined = "\n".join(" ".join(step) for step in install_steps)
        self.assertIn("Mistral5-NemoChonk-Preview", joined)
        self.assertIn(batch.TIKTOKEN_PIN, joined)

    def test_hardware_validation_guards_undersized_gpus(self) -> None:
        hw_l4 = batch.HardwareProfile("l4_24gb", "NVIDIA L4", 24.0, 64.0, "8.9", False, False)
        hw_low_ram = batch.HardwareProfile("h100_80gb", "NVIDIA H100", 80.0, 16.0, "9.0", False, True)
        hw_g4 = batch.detect_hardware_profile("g4")
        hw_h100 = batch.detect_hardware_profile("h100")

        self.assertTrue(batch.validate_hardware_for_spec(batch.MODEL_SPECS["qwen4_35b_a3b_fp8"], hw_l4))
        self.assertTrue(batch.validate_hardware_for_spec(batch.MODEL_SPECS["qwen4_35b_a3b_fp8"], hw_low_ram))
        self.assertEqual(batch.validate_hardware_for_spec(batch.MODEL_SPECS["qwen4_35b_a3b_fp8"], hw_g4), [])
        self.assertEqual(batch.validate_hardware_for_spec(batch.MODEL_SPECS["nemochonk_nano_95b"], hw_h100), [])


class TestSmokeGate(unittest.TestCase):
    def _passing_metrics(self) -> dict:
        return {
            "day": 10,
            "accepted_rate": 0.98,
            "timeout_errors": 0,
            "usage_complete": True,
            "max_input_tokens": 22000,
            "max_model_len": 65536,
            "model_ids_seen": ["Qwen/Qwen4-35B-A3B-FP8"],
            "active_policies": 4,
        }

    def test_smoke_gate_passes_valid_run(self) -> None:
        ok, rep = batch.evaluate_smoke_gate(
            self._passing_metrics(),
            expected_days=10,
            expected_model_id="Qwen/Qwen4-35B-A3B-FP8",
            audit_ok=True,
        )
        self.assertTrue(ok)
        self.assertTrue(all(rep["checks"].values()))

    def test_smoke_gate_blocks_each_failure_mode(self) -> None:
        for field, bad_val in (
            ("day", 9),
            ("accepted_rate", 0.91),
            ("timeout_errors", 1),
            ("usage_complete", False),
            ("max_input_tokens", 60000),
            ("model_ids_seen", ["wrong-model"]),
            ("model_ids_seen", ["Qwen/Qwen4-35B-A3B-FP8", "drifted-model"]),
            ("active_policies", 0),
        ):
            m = self._passing_metrics()
            m[field] = bad_val
            ok, _ = batch.evaluate_smoke_gate(
                m,
                expected_days=10,
                expected_model_id="Qwen/Qwen4-35B-A3B-FP8",
                audit_ok=True,
            )
            self.assertFalse(ok, f"Smoke gate must reject {field}={bad_val!r}")

        ok_aud, _ = batch.evaluate_smoke_gate(
            self._passing_metrics(),
            expected_days=10,
            expected_model_id="Qwen/Qwen4-35B-A3B-FP8",
            audit_ok=False,
        )
        self.assertFalse(ok_aud, "Smoke gate must reject audit_ok=False")


class TestCheckpointAndUnassignGuard(unittest.TestCase):
    def _make_fake_run(self, runs_root: Path, run_name: str, arm: str, n: int, seed: str) -> None:
        rdir = runs_root / run_name
        (rdir / "export" / "observer").mkdir(parents=True, exist_ok=True)
        con = sqlite3.connect(str(rdir / "run.sqlite"))
        con.execute("CREATE TABLE head (id INTEGER PRIMARY KEY, round INTEGER, state TEXT, config TEXT)")
        con.execute("INSERT INTO head VALUES (1, 100, '{}', '{}')")
        con.commit()
        con.close()
        batch.atomic_write_json(
            rdir / "export" / "observer" / "run_manifest.json",
            {"status": "complete", "committed_days": 100},
        )
        batch.atomic_write_json(
            rdir / "serving_meta.json",
            {"run": run_name, "arm": arm, "N": n, "seed": seed, "d100_total": 4200, "d100_ex_inv": 1800, "gate_pass": True},
        )
        batch.atomic_write_json(
            rdir / "act2_exact_d400.json",
            {
                "d100_total": 4200,
                "d100_ex_inv": 1800,
                "intact": {"score_total": 24000},
                "program_deleted": {"score_total": 9000},
            },
        )

    def test_atomic_checkpoint_sync_and_guarded_unassign(self) -> None:
        with tempfile.TemporaryDirectory(prefix="eridu-s7-test-") as td:
            base = Path(td)
            runs_root = base / "runs"
            backup_dir = base / "drive_backup"
            status_path = base / "sync_status.json"
            live_state_path = base / "live_state.json"
            report_path = base / "final_report.json"
            tar_path = base / "final_checkpoint.tar.gz"
            sha_path = base / "final_checkpoint.tar.gz.sha256"

            grid = batch.build_tonight_grid(
                arms=["qwen4_35b_a3b_fp8"],
                preset="castle",
                seeds=("311",),
                sizes=(1, 4),
            )["qwen4_35b_a3b_fp8"]
            for spec in grid:
                self._make_fake_run(runs_root, spec["name"], spec["arm"], spec["N"], spec["seed"])

            batch.atomic_write_json(
                report_path,
                {"n_runs": len(grid), "runs": [{"run": s["name"], "d100_total": 4200} for s in grid]},
            )

            syncer = batch.CheckpointSyncLoop(
                runs_root=runs_root,
                expected_specs=grid,
                status_path=status_path,
                checkpoint_tar=tar_path,
                checkpoint_sha=sha_path,
                report_path=report_path,
                backup_dir=backup_dir,
                live_state_path=live_state_path,
                interval_sec=600,
                auto_unassign_armed=True,
            )
            syncer.set_state(active_arm="qwen4_35b_a3b_fp8", phase="final_verification", has_final_report=True)
            payload = syncer.sync_once(write_tar=True)

            # Verify sync_status.json & live_state.json contents and zero .tmp leftovers
            self.assertEqual(payload["dashboard_url"], "http://127.0.0.1:4176/")
            self.assertEqual(payload["done_count_est"], 2)
            self.assertTrue(payload["done_all"])
            self.assertEqual(len(payload["paired_seeds"]), 1)
            self.assertEqual(payload["paired_seeds"][0]["gate"], "BOTH DONE")
            self.assertFalse(list(base.glob("*.tmp.*")))

            live_obj = json.loads(live_state_path.read_text(encoding="utf-8"))
            self.assertIn("colab_s7_moe", live_obj)
            self.assertEqual(live_obj["colab_s7_moe"]["completed_count"], 2)

            # 1. Valid verification -> unassign hook MUST execute
            expected_names = [s["name"] for s in grid]
            ok, details = batch.verify_final_artifacts(
                tar_path=tar_path,
                sha_path=sha_path,
                report_path=report_path,
                status_path=status_path,
                expected_completed_runs=expected_names,
                backup_dir=backup_dir,
            )
            self.assertTrue(ok, f"Expected verification PASS, got errors: {details.get('errors')}")

            unassigned_called: list[bool] = []
            res_ok = batch.maybe_unassign_colab_runtime(
                ok,
                details,
                auto_unassign=True,
                dry_run=False,
                unassign_fn=lambda: unassigned_called.append(True),
            )
            self.assertTrue(res_ok["unassigned"])
            self.assertEqual(len(unassigned_called), 1)

            # 2. Dry-run and disabled flag MUST NOT unassign
            res_dry = batch.maybe_unassign_colab_runtime(
                True, details, auto_unassign=True, dry_run=True, unassign_fn=lambda: unassigned_called.append(True)
            )
            self.assertFalse(res_dry["unassigned"])
            res_off = batch.maybe_unassign_colab_runtime(
                True, details, auto_unassign=False, dry_run=False, unassign_fn=lambda: unassigned_called.append(True)
            )
            self.assertFalse(res_off["unassigned"])
            self.assertEqual(len(unassigned_called), 1)

            # 3. Corrupted OR empty SHA-256 MUST fail verification cleanly (no IndexError) and BLOCK runtime.unassign()
            sha_path.write_text("   \n", encoding="utf-8")
            ok_empty_sha, empty_details = batch.verify_final_artifacts(
                tar_path=tar_path,
                sha_path=sha_path,
                report_path=report_path,
                status_path=status_path,
                expected_completed_runs=expected_names,
                backup_dir=backup_dir,
            )
            self.assertFalse(ok_empty_sha)
            self.assertTrue(any("empty SHA-256" in e for e in empty_details["errors"]))

            sha_path.write_text("0" * 64 + "  final_checkpoint.tar.gz\n", encoding="utf-8")
            ok_bad_sha, bad_details = batch.verify_final_artifacts(
                tar_path=tar_path,
                sha_path=sha_path,
                report_path=report_path,
                status_path=status_path,
                expected_completed_runs=expected_names,
                backup_dir=backup_dir,
            )
            self.assertFalse(ok_bad_sha)
            res_blocked = batch.maybe_unassign_colab_runtime(
                ok_bad_sha,
                bad_details,
                auto_unassign=True,
                dry_run=False,
                unassign_fn=lambda: unassigned_called.append(True),
            )
            self.assertFalse(res_blocked["unassigned"])
            self.assertEqual(res_blocked["action"], "blocked_verification_failed")
            self.assertEqual(len(unassigned_called), 1, "Unassign hook must NEVER fire when verification fails")

            # 4. Missing persistent backup sync_status.json MUST fail verification
            (backup_dir / status_path.name).unlink()
            ok_no_b_st, no_b_st_details = batch.verify_final_artifacts(
                tar_path=tar_path,
                sha_path=sha_path,
                report_path=report_path,
                status_path=status_path,
                expected_completed_runs=expected_names,
                backup_dir=backup_dir,
            )
            self.assertFalse(ok_no_b_st)
            self.assertTrue(any("sync_status.json" in e for e in no_b_st_details["errors"]))

            # 4. Missing completed run in report JSON MUST fail verification
            batch.atomic_write_json(report_path, {"n_runs": 1, "runs": [{"run": expected_names[0]}]})
            ok_missing, miss_details = batch.verify_final_artifacts(
                tar_path=tar_path,
                sha_path=sha_path,
                report_path=report_path,
                status_path=status_path,
                expected_completed_runs=expected_names,
                backup_dir=backup_dir,
            )
            self.assertFalse(ok_missing)
            self.assertTrue(any("missing" in e for e in miss_details["errors"]))


class TestCliDryRun(unittest.TestCase):
    def test_cli_dry_run_text_and_json(self) -> None:
        script = str(HERE / "colab_tonight_moe_batch.py")
        p_txt = subprocess.run(
            [sys.executable, script, "--dry-run", "--gpu-tier", "g4"],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        self.assertEqual(p_txt.returncode, 0, f"dry-run failed: {p_txt.stderr}")
        self.assertIn("Qwen/Qwen4-35B-A3B-FP8", p_txt.stdout)
        self.assertIn("mistralai/NemoChonk-Nano-95B-A7B-Preview", p_txt.stdout)
        self.assertIn("--config-format mistral --load-format mistral", p_txt.stdout)
        self.assertIn("http://127.0.0.1:4176/", p_txt.stdout)
        self.assertIn("every 600s", p_txt.stdout)
        self.assertIn("runtime.unassign()", p_txt.stdout)

        p_json = subprocess.run(
            [sys.executable, script, "--dry-run", "--dry-run-json", "--gpu-tier", "h100"],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        self.assertEqual(p_json.returncode, 0, f"dry-run-json failed: {p_json.stderr}")
        plan = json.loads(p_json.stdout)
        self.assertEqual(plan["total_grid_games"], 80)
        self.assertEqual(plan["total_smoke_games"], 2)
        self.assertEqual(plan["seeds"], [str(s) for s in range(311, 331)])
        self.assertEqual(plan["sizes"], [1, 4])
        self.assertEqual(plan["sync_interval_sec"], 600)
        self.assertTrue(plan["auto_unassign"])
        self.assertEqual(plan["hardware"]["tier"], "h100_80gb")
        self.assertEqual(len(plan["arms"]), 2)
        for arm_plan in plan["arms"]:
            self.assertEqual(arm_plan["grid_count"], 40)
            self.assertEqual(arm_plan["smoke_spec"]["seed"], "309")
            self.assertEqual(arm_plan["hw_warnings"], [])


if __name__ == "__main__":
    unittest.main()
