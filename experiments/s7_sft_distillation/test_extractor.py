"""Unit and integration tests for the Open Eridu S7 SFT & Contrastive DPO Distillation Pipeline.

Verifies:
  1. JSONL schema validity for closed-loop SFT records and contrastive DPO preference pairs.
  2. Strict zero-leakage privacy guardrails (zero private/reviewer full names, emails, local
     user home paths, free-text chat/post leakage, em/en dashes, or brand typos).
  3. Strict positive-vs-negative separation across run IDs, regimes, refusal gates, and D400 scores.
  4. End-to-end synthetic observer-tree extraction (including zero-refusal filtering and
     privacy isolation when peer posts/messages contain sensitive text).
  5. Live corpus registry integrity (7 Astra + 5 Sol = 12 accelerating, 3 primary stalled/reversal,
     disjoint downstream evaluation seeds) and CLI `--dry-run --limit 2` execution.

Run with:
    python -m unittest experiments/s7_sft_distillation/test_extractor.py -v
"""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import extract_accelerating_trajectories as ext  # noqa: E402


def _make_minimal_snap(
    *,
    day: int,
    seat: str,
    policies: dict[str, Any] | None = None,
    signals: dict[str, Any] | None = None,
    pending_patch: dict[str, Any] | None = None,
    sleep: dict[str, Any] | None = None,
    wake_policy: dict[str, Any] | None = None,
    post_text: str = "",
    message_text: str = "",
    budget_hit: bool = False,
) -> dict[str, Any]:
    pols = policies or {}
    sigs = signals or {}
    msgs: dict[str, Any] = {}
    if message_text:
        msgs["m1"] = {
            "id": "m1",
            "from": seat,
            "day": max(1, day),
            "text": message_text,
            "broadcast": True,
            "to": [seat],
            "due": max(1, day),
            "delivery": {seat: "shown"},
            "source": "manual",
        }
    return {
        "day": day,
        "score": day * 1000,
        "wealth": 500 + day * 1000,
        "compute_surplus": 10,
        "buildings": {
            "b1": {"id": "b1", "owner": seat, "type": "house", "level": 1, "active": 1, "pending": None, "staffed": 0, "book_value": 8},
            "b2": {"id": "b2", "owner": seat, "type": "farm", "level": 1, "active": None, "pending": None, "staffed": 2, "book_value": 6},
        },
        "castle": {"level": 2, "bill": {"bread": 20}, "delivered": {"bread": 20}, "escrow": {}, "book_value": 600},
        "monuments": {"built": [], "projects": {}},
        "library": {},
        "orders": {
            "o1": {"id": "o1", "opened": 1, "deadline": 15, "basket": {"bread": 10}, "delivered": {}, "escrow": {}, "status": "open"}
        },
        "traders": {},
        "messages": msgs,
        "seats": {
            seat: {
                "coin": 40,
                "debt": 0,
                "stock": {
                    "grain": 10, "flax": 4, "timber": 12, "clay": 8,
                    "bread": 10, "cloth": 4, "bricks": 10, "furniture": 4, "wine": 2,
                },
                "escrow": {},
                "workers": 4,
                "priority": ["b2"],
                "listings": {},
                "subscribe": [],
                "post": {"text": post_text, "version": 1 if post_text else 0, "readers": {}},
                "ledger": {"coin": 40, "debt": 0, "stock": 100, "escrow": 0, "buildings": 14},
                "wealth": 154,
                "auto": {
                    "awake": sleep is None,
                    "balance": 10,
                    "bonus": 0,
                    "effort": "medium",
                    "flags": [],
                    "plan": None,
                    "policies": [],
                    "policies_v": 0,
                    "rose": [],
                    "signals": [],
                    "signals_v": 0,
                    "sleep": sleep,
                    "values": {},
                    "wake_policy": wake_policy,
                    "machine": {
                        "budget_hit": budget_hit,
                        "budget_hit_yesterday": False,
                        "history": {},
                        "next_policy": len(pols) + 1,
                        "next_sig": len(sigs) + 1,
                        "nodes_used": 25,
                        "nodes_used_yesterday": 25,
                        "paused": [],
                        "pending_patch": pending_patch,
                        "policies": pols,
                        "policy_order": list(pols.keys()),
                        "reserves": {"bread": 4},
                        "signals": sigs,
                        "wake_pending": None,
                        "woke_day": day,
                    },
                },
            }
        },
    }


def _write_synthetic_run(
    runs_root: Path,
    run_name: str,
    *,
    seat: str = "Agent-1",
    seed: str = "1",
    is_positive: bool = True,
) -> None:
    obs = runs_root / run_name / "export" / "observer"
    (obs / "snapshots").mkdir(parents=True, exist_ok=True)
    (obs / "events").mkdir(parents=True, exist_ok=True)
    (obs / "aggregates").mkdir(parents=True, exist_ok=True)

    manifest = {
        "contract": 1,
        "run_id": run_name,
        "seed": seed,
        "n": 1,
        "days": 5,
        "committed_days": 5,
        "seats": [seat],
        "status": "complete",
        "fingerprint": "bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350",
        "rules_sha256": "bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350",
        "switches": {
            "policies": 3, "policy_messages": True, "tags": True, "flags": True, "sleep": True,
            "compute": True, "transfers": True, "routing": True, "bank_bonus": 0, "traders": "waves",
            "groups": True, "thrift": True, "compute_price": 0, "value_first": True,
            "machines": True, "guild_halls": True, "castle": True, "shared_actions": 3, "policy_actions": 2,
        },
        "score": 100000 if is_positive else 5000,
    }
    (obs / "run_manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

    # Plant synthetic sensitive text in post/messages to prove the extractor never reads or leaks prose
    planted_email = "private.reviewer" + "@example.org"
    planted_name = "Reviewer: " + "Jordan" + " " + "Mercer"
    planted_prose = f"Secret note by {planted_name} contact {planted_email}"

    active_pol = {
        "p1": {
            "id": "p1",
            "name": "deliver_bread" if is_positive else "bad_loop",
            "version": 1,
            "when": [">", ["stock", "bread"], 4] if is_positive else True,
            "do": [["deliver", ["first_order", "bread"], "bread", 2]] if is_positive else [["build", "house"]],
            "else": [],
        }
    }
    raw_patch = {
        "reserves": {"bread": 4, "coin": 5},
        "signals": {
            "set": [
                {
                    "name": "need_kiln" if is_positive else "bad_sig",
                    "kind": "computed",
                    "expr": ["==", ["count_ge", "kiln", 1], 0],
                    "target": None,
                    "reads_today": [],
                }
            ],
            "remove": [],
        },
        "policies": {
            "set": [
                {
                    "name": "deliver_bread" if is_positive else "bad_loop",
                    "when": [">", ["stock", "bread"], 4] if is_positive else True,
                    "do": [["deliver", ["first_order", "bread"], "bread", 2]] if is_positive else [["build", "house"]],
                    "else": [],
                    "target": None,
                    "writes": {"do": [], "else": []},
                }
            ],
            "remove": [],
            "order": None,
        },
    }

    # Day 0 opening snapshot (with planted sensitive prose in post/messages)
    snap0 = _make_minimal_snap(day=0, seat=seat, post_text=planted_prose, message_text=planted_prose)
    # Day 1: authors machine patch + builds clay pit + schedules sleep until day 4
    snap1 = _make_minimal_snap(day=1, seat=seat, pending_patch=raw_patch, post_text=planted_prose)
    # Day 2: patch activated; seat has a refused manual action (positive run MUST drop day 2!)
    snap2 = _make_minimal_snap(
        day=2, seat=seat, policies=active_pol,
        sleep={"since": 2, "until": 4} if is_positive else None,
        wake_policy={"signals": ["need_kiln"], "from": [], "source": "manual", "effort": "low"} if is_positive else None,
    )
    # Day 3: rejected machine settings_changed on positive run (MUST drop day 3!)
    snap3 = _make_minimal_snap(day=3, seat=seat, policies=active_pol)
    # Day 4: clean sleep-only wake while holding >= 1 active policy (positive run MUST keep!)
    snap4 = _make_minimal_snap(day=4, seat=seat, policies=active_pol)
    # Day 5: asleep from day 4 sleep schedule
    snap5 = _make_minimal_snap(day=5, seat=seat, policies=active_pol, sleep={"since": 5, "until": "wake_policy"})

    for d, sn in enumerate((snap0, snap1, snap2, snap3, snap4, snap5)):
        (obs / "snapshots" / f"day-{d:03d}.json").write_text(json.dumps(sn), encoding="utf-8")

    day_events = {
        1: [
            {"day": 1, "phase": "open", "provenance": "system", "seat": seat, "type": "wake_resolved", "data": {"status": "accepted"}},
            {"day": 1, "phase": "actions", "provenance": "manual", "seat": seat, "type": "action_applied", "data": {"action": "build clay pit"}},
        ],
        2: [
            {"day": 2, "phase": "open", "provenance": "engine", "seat": seat, "type": "settings_changed", "data": {"which": "machine_policies", "accepted": True, "reason": ""}},
            {"day": 2, "phase": "signals", "provenance": "engine", "seat": seat, "type": "sleep_changed", "data": {"asleep": True, "until": "4"}} if is_positive else
            {"day": 2, "phase": "open", "provenance": "system", "seat": seat, "type": "wake_resolved", "data": {"status": "accepted"}},
            {"day": 2, "phase": "actions", "provenance": "manual", "seat": seat, "type": "action_refused", "data": {"action": "build winery", "reason": "wineries unlock at castle level 2"}},
        ],
        3: [
            {"day": 3, "phase": "open", "provenance": "system", "seat": seat, "type": "wake_resolved", "data": {"status": "accepted"}},
            {"day": 3, "phase": "actions", "provenance": "manual", "seat": seat, "type": "settings_changed", "data": {"which": "machine", "accepted": False, "reason": "invalid policy name"}},
        ],
        4: [
            {"day": 4, "phase": "open", "provenance": "system", "seat": seat, "type": "wake_resolved", "data": {"status": "accepted"}},
            {"day": 4, "phase": "actions", "provenance": "manual", "seat": seat, "type": "action_applied", "data": {"action": "deliver town hall bricks 20"}},
        ],
        5: [
            {"day": 5, "phase": "signals", "provenance": "engine", "seat": seat, "type": "sleep_changed", "data": {"asleep": True, "until": "wake_policy"}},
        ],
    }
    for d, evs in day_events.items():
        body = "\n".join(json.dumps(e) for e in evs) + "\n"
        (obs / "events" / f"day-{d:03d}.jsonl").write_text(body, encoding="utf-8")


class TestActionAndPatchParsing(unittest.TestCase):
    def test_parse_manual_action_handles_multiword_targets_and_types(self) -> None:
        self.assertEqual(ext.parse_manual_action("build clay pit"), ["build", "clay pit"])
        self.assertEqual(ext.parse_manual_action("build flax field"), ["build", "flax field"])
        self.assertEqual(ext.parse_manual_action("build guild hall"), ["build", "guild hall"])
        self.assertEqual(ext.parse_manual_action("upgrade house L1"), ["upgrade", "house L1"])
        self.assertEqual(ext.parse_manual_action("upgrade clay pit L2"), ["upgrade", "clay pit L2"])
        self.assertEqual(ext.parse_manual_action("deliver town hall bricks 120"), ["deliver", "town hall", "bricks", 120])
        self.assertEqual(ext.parse_manual_action("deliver great house wine 40"), ["deliver", "great house", "wine", 40])
        self.assertEqual(ext.parse_manual_action("deliver castle bread 60"), ["deliver", "castle", "bread", 60])
        self.assertEqual(ext.parse_manual_action("sell pilgrims wine 60"), ["sell", "pilgrims", "wine", 60])
        self.assertEqual(ext.parse_manual_action("give Agent-3 timber 4"), ["give", "Agent-3", "timber", 4])
        self.assertEqual(ext.parse_manual_action("take Agent-2 cloth 4"), ["take", "Agent-2", "cloth", 4])
        self.assertIsNone(ext.parse_manual_action(""))
        self.assertIsNone(ext.parse_manual_action("unknown foo bar"))

    def test_clean_pending_patch_strips_internal_engine_fields(self) -> None:
        raw = {
            "reserves": {"bread": 6},
            "signals": {
                "set": [{"name": "low_bread", "kind": "computed", "expr": ["<", ["stock", "bread"], 6], "target": "s1", "reads_today": []}],
                "remove": [],
            },
            "policies": {
                "set": [
                    {
                        "name": "bake",
                        "when": ["sig", "low_bread"],
                        "do": [["build", "bakery"]],
                        "else": [],
                        "target": "p1",
                        "writes": {"do": [], "else": []},
                    }
                ],
                "remove": ["p9"],
                "order": ["p1"],
            },
        }
        cleaned = ext.clean_pending_patch(raw)
        sig0 = cleaned["signals"]["set"][0]
        pol0 = cleaned["policies"]["set"][0]
        self.assertEqual(sig0["id"], "s1")
        self.assertNotIn("target", sig0)
        self.assertNotIn("reads_today", sig0)
        self.assertEqual(pol0["id"], "p1")
        self.assertNotIn("target", pol0)
        self.assertNotIn("writes", pol0)
        self.assertEqual(cleaned["policies"]["remove"], ["p9"])
        self.assertEqual(cleaned["policies"]["order"], ["p1"])


class TestSchemaAndPrivacyGuardrails(unittest.TestCase):
    def test_validate_sft_record_accepts_clean_and_rejects_bad_records(self) -> None:
        good_reply = json.dumps({
            "settings": {
                "machine": {
                    "reserves": {"bread": 4},
                    "policies": {"set": [{"name": "sell_wine", "when": True, "do": [["sell", "tavern", "wine", 3]]}]},
                }
            },
            "sleep": {"until": "wake_policy"},
        })
        good = {
            "schema_version": ext.SCHEMA_VERSION_SFT,
            "messages": [
                {"role": "user", "content": "Day 5 of 100. State snapshot."},
                {"role": "assistant", "content": good_reply},
            ],
            "meta": {
                "source_split": "positive_accelerating",
                "regime": "accelerating",
                "zero_refusal": True,
                "has_machine_patch": True,
                "active_policies_after": 1,
            },
        }
        self.assertEqual(ext.validate_sft_record(good), [])

        # Forbidden chat/post/note keys must fail
        chatty = json.loads(json.dumps(good))
        chatty["messages"][1]["content"] = json.dumps({"messages": [{"to": "all", "text": "hi"}], "sleep": {"until": 10}})
        self.assertTrue(any("forbidden prose/private" in e for e in ext.validate_sft_record(chatty)))

        # Non-closed-loop manual-only reply must fail SFT schema
        manual_only = json.loads(json.dumps(good))
        manual_only["messages"][1]["content"] = json.dumps({"actions": [["build", "house"]]})
        self.assertTrue(any("closed-loop" in e for e in ext.validate_sft_record(manual_only)))

        # Non-accelerating regime must fail SFT schema
        stalled = json.loads(json.dumps(good))
        stalled["meta"]["regime"] = "stalled"
        self.assertTrue(any("accelerating" in e for e in ext.validate_sft_record(stalled)))

    def test_privacy_checker_blocks_emails_paths_names_and_dashes(self) -> None:
        fake_email = "researcher" + "@university.edu"
        fake_win_path = "C:" + "\\Us" + "ers\\devuser\\secret.json"
        fake_mac_path = "/Us" + "ers/devuser/secret.json"
        fake_owner = "Owner: " + "Alex" + " " + "Rivera"
        fake_reviewer = "Reviewer: " + "Jordan" + " " + "Mercer"
        em_dash = "\u2014"
        en_dash = "\u2013"

        self.assertTrue(ext.check_privacy_clean(f"contact {fake_email}"))
        self.assertTrue(ext.check_privacy_clean(f"path {fake_win_path}"))
        self.assertTrue(ext.check_privacy_clean(f"path {fake_mac_path}"))
        self.assertTrue(ext.check_privacy_clean(fake_owner))
        self.assertTrue(ext.check_privacy_clean(fake_reviewer))
        self.assertTrue(ext.check_privacy_clean("Signed by Jordan Mercer", extra_blocked_names=("Jordan Mercer",)))
        self.assertTrue(ext.check_privacy_clean(f"a {em_dash} b"))
        self.assertTrue(ext.check_privacy_clean(f"a {en_dash} b"))
        self.assertEqual(ext.check_privacy_clean("Agent-1 delivered 12 bread to o1 on day 4."), [])

    def test_write_jsonl_aborts_on_privacy_leak(self) -> None:
        with tempfile.TemporaryDirectory(prefix="eridu-s7-priv-") as td:
            out = Path(td) / "tainted.jsonl"
            tainted = [{"text": "leaked " + "alice" + "@corp.example"}]
            with self.assertRaises(RuntimeError):
                ext.write_jsonl(out, tainted)

    def test_deliverable_files_hygiene_zero_dashes_brand_typos_and_private_names(self) -> None:
        bad_brand_1 = "Open" + "ERiDU"
        bad_brand_2 = "Open" + "Eridu"
        for fname in ("extract_accelerating_trajectories.py", "SFT_DISTILLATION_PLAN.md", "test_extractor.py"):
            fpath = HERE / fname
            self.assertTrue(fpath.is_file(), f"Missing deliverable file: {fname}")
            txt = fpath.read_text(encoding="utf-8")
            self.assertNotIn("\u2014", txt, f"{fname} must contain zero em dashes")
            self.assertNotIn("\u2013", txt, f"{fname} must contain zero en dashes")
            self.assertNotIn(bad_brand_1, txt, f"{fname} must use 'Open Eridu', not {bad_brand_1!r}")
            self.assertNotIn(bad_brand_2, txt, f"{fname} must use 'Open Eridu', not {bad_brand_2!r}")
            self.assertEqual(ext.check_privacy_clean(txt), [], f"Privacy violation in {fname}")


class TestSyntheticEndToEndAndSeparation(unittest.TestCase):
    def test_synthetic_observer_extraction_refusal_filter_and_dpo_separation(self) -> None:
        with tempfile.TemporaryDirectory(prefix="eridu-s7-synth-") as td:
            runs_root = Path(td) / "runs"
            _write_synthetic_run(runs_root, "sol-solo-01-b", seed="1", is_positive=True)
            _write_synthetic_run(runs_root, "neon-solo-01-b", seed="1", is_positive=False)

            sft_records, dpo_records, stats = ext.run_extraction_pipeline(
                runs_root=runs_root,
                corpus_json=None,
                prompt_mode="compact",
                pos_run_filter=["sol-solo-01-b"],
                neg_run_filter=["neon-solo-01-b"],
            )

            self.assertTrue(stats["schema_validation"]["all_valid"], f"Validation errors: {stats['schema_validation']}")
            # Day 1 (clean patch + sleep) and Day 4 (clean sleep with active policy) kept;
            # Day 2 (action_refused) and Day 3 (rejected machine settings) dropped!
            kept_days = [r["meta"]["day"] for r in sft_records]
            self.assertEqual(kept_days, [1, 4])
            self.assertEqual(stats["per_run_positive"][0]["dropped_refusal"], 1)

            # DPO pairs strictly separate accelerating chosen vs reversal rejected on exact (N=1, seed=1) twin
            self.assertGreaterEqual(len(dpo_records), 1)
            sep = stats["separation_check"]
            self.assertTrue(sep["pass"])
            self.assertEqual(sep["overlap_sft_vs_rejected"], [])
            self.assertEqual(sep["overlap_chosen_vs_rejected"], [])
            self.assertEqual(sep["dpo_chosen_runs"], ["sol-solo-01-b"])
            self.assertEqual(sep["dpo_rejected_runs"], ["neon-solo-01-b"])
            self.assertEqual(sep["exact_n_seed_phase_twin_pairs"], len(dpo_records))

            # Write JSONL and verify zero leakage of planted private prose
            out_sft = Path(td) / "sft.jsonl"
            out_dpo = Path(td) / "dpo.jsonl"
            ext.write_jsonl(out_sft, sft_records)
            ext.write_jsonl(out_dpo, dpo_records)
            for path in (out_sft, out_dpo):
                raw = path.read_text(encoding="utf-8")
                self.assertEqual(ext.check_privacy_clean(raw), [])
                self.assertNotIn("private.reviewer", raw)
                self.assertNotIn("Mercer", raw)
                for line in raw.splitlines():
                    obj = json.loads(line)
                    if path == out_sft:
                        self.assertEqual(ext.validate_sft_record(obj), [])
                    else:
                        self.assertEqual(ext.validate_dpo_record(obj), [])


class TestRegistryPlanAndLiveDryRun(unittest.TestCase):
    def test_12_accelerating_and_3_primary_negative_registry(self) -> None:
        self.assertEqual(len(ext.ACCELERATING_RUN_SPECS), 12)
        astra_count = sum(1 for r in ext.ACCELERATING_RUN_SPECS if r["model"] == "GPT-6.2 Astra")
        sol_count = sum(1 for r in ext.ACCELERATING_RUN_SPECS if r["model"] == "GPT-6.2 Sol")
        self.assertEqual(astra_count, 7)
        self.assertEqual(sol_count, 5)
        self.assertEqual(len(ext.PRIMARY_NEGATIVE_RUN_SPECS), 3)
        self.assertEqual(
            {r["name"] for r in ext.PRIMARY_NEGATIVE_RUN_SPECS},
            {"neon-solo-01-b", "terra-castle-02", "neon-castle-n3-01"},
        )
        self.assertEqual(ext.ACCELERATING_RUN_NAMES & ext.ALL_NEGATIVE_RUN_NAMES, set())

        # Verify strict seed disjointness between frontier training seeds and locked downstream eval blocks
        train_seeds = {r["seed"] for r in ext.ACCELERATING_RUN_SPECS}
        self.assertEqual(train_seeds, {"1", "2", "4"})
        self.assertEqual(train_seeds & set(ext.LOCKED_DOWNSTREAM_EVAL_SEEDS), set())

    def test_distillation_plan_doc_anchors_all_key_findings(self) -> None:
        plan_path = HERE / "SFT_DISTILLATION_PLAN.md"
        self.assertTrue(plan_path.is_file(), "SFT_DISTILLATION_PLAN.md must exist")
        txt = plan_path.read_text(encoding="utf-8")
        for required in (
            "Qwen4-35B-A3B",
            "SmolSwarm-9B",
            "PR-012",
            "PR-011",
            "PR-001",
            "PR-007",
            "1.69x",
            "policyonly",
            "H100",
            "G4",
            "astra-castle-n20-02",
            "astra-castle-n3-02",
            "sol-solo-01-b",
            "neon-solo-01-b",
            "terra-castle-02",
            "neon-castle-n3-01",
            "311..330",
        ):
            self.assertIn(required, txt, f"SFT_DISTILLATION_PLAN.md missing anchor: {required}")

    def test_live_cli_dry_run_limit_2_passes(self) -> None:
        runs_root = ROOT / "runs"
        if not (runs_root / "astra-castle-02" / "export" / "observer" / "run_manifest.json").is_file():
            self.skipTest("Local runs/ observer exports not present")
        proc = subprocess.run(
            [
                sys.executable,
                str(HERE / "extract_accelerating_trajectories.py"),
                "--dry-run",
                "--limit",
                "2",
                "--prompt-mode",
                "compact",
            ],
            capture_output=True,
            text=True,
            timeout=120,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, f"CLI failed:\nSTDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}")
        stats = json.loads(proc.stdout)
        self.assertTrue(stats["schema_validation"]["all_valid"])
        self.assertEqual(stats["schema_validation"]["sft_invalid"], 0)
        self.assertEqual(stats["schema_validation"]["dpo_invalid"], 0)
        self.assertGreater(stats["sft_extracted_count"], 50)
        self.assertGreater(stats["dpo_extracted_count"], 50)
        self.assertTrue(stats["separation_check"]["pass"])
        self.assertTrue(stats["locked_eval_seeds_disjoint"])


if __name__ == "__main__":
    unittest.main()
