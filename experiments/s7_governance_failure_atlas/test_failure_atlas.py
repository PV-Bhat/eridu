#!/usr/bin/env python3
"""Unit and provenance verification suite for the Open Eridu Civilization Failure Mode Atlas.

Validates:
  1. JSON schema, exact deterministic SHA-256, and 199-run (+ 98-run v11 subset + 40 Stage B) coverage.
  2. Exact counts and `(run_id, day, event_id)` provenance across all 6 pathology categories,
     including direct read-only SQLite cross-verification against `runs/*/run.sqlite`.
  3. Live re-mining determinism across spotlight runs (bit-identical `deterministic_sha256` across runs).
  4. Pure-Python parser and AST helper edge cases.
  5. Strict release hygiene across all deliverables (zero em/en dashes, zero brand typos, zero local paths).
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re
import sys
import unittest

ATLAS_DIR = Path(__file__).resolve().parent
REPO_ROOT = ATLAS_DIR.parents[1]
if str(ATLAS_DIR) not in sys.path:
    sys.path.insert(0, str(ATLAS_DIR))

import failure_atlas_miner as M  # noqa: E402


CATALOG_PATH = ATLAS_DIR / "failure_catalog.json"
ATLAS_MD_PATH = ATLAS_DIR / "FAILURE_MODE_ATLAS.md"
MINER_PATH = ATLAS_DIR / "failure_atlas_miner.py"
TEST_PATH = ATLAS_DIR / "test_failure_atlas.py"


class FailureAtlasCatalogTest(unittest.TestCase):
    """Validates schema, determinism, counts, provenance, and hygiene of the failure atlas."""

    @classmethod
    def setUpClass(cls) -> None:
        if not CATALOG_PATH.is_file():
            raise AssertionError(f"Missing catalog JSON: {CATALOG_PATH.name}")
        cls.catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
        cls.cats = cls.catalog["categories"]

    def test_schema_sha256_and_corpus_coverage(self) -> None:
        self.assertEqual(self.catalog["schema_version"], M.SCHEMA_VERSION)
        stored_sha = self.catalog["deterministic_sha256"]
        self.assertRegex(stored_sha, r"^[0-9a-f]{64}$")

        # Recompute canonical SHA-256 excluding the hash field itself.
        body = {k: v for k, v in self.catalog.items() if k != "deterministic_sha256"}
        canonical = json.dumps(body, sort_keys=True, separators=(",", ":")).encode("utf-8")
        self.assertEqual(hashlib.sha256(canonical).hexdigest(), stored_sha)

        meta = self.catalog["corpus_metadata"]
        self.assertEqual(meta["runs_mined"], 199)
        self.assertEqual(meta["solo_runs_mined"], 66)
        self.assertEqual(meta["multi_agent_runs_mined"], 133)
        self.assertEqual(meta["stage_b_policyonly_runs"], 40)
        self.assertEqual(len(self.catalog["per_run_matrix"]), 199)

        v11 = meta["v11_corpus_crosscheck"]
        self.assertTrue(v11["present"])
        self.assertEqual(v11["run_count"], 98)
        self.assertEqual(v11["subset_overlap_count"], 98)
        self.assertTrue(v11["strict_subset_of_199"])

        expected_keys = {
            "cat1_overdelivery_collisions",
            "cat2_refusal_storms",
            "cat3_extractor_starvation_and_drainage",
            "cat4_day_horizon_guards",
            "cat5_debt_and_negative_ex_inv",
            "cat6_dead_signals_and_library_wall",
        }
        self.assertEqual(set(self.cats.keys()), expected_keys)

    def test_cat1_overdelivery_provenance_and_counts(self) -> None:
        c1 = self.cats["cat1_overdelivery_collisions"]
        s = c1["summary"]
        self.assertEqual(s["runs_scanned"], 199)
        self.assertEqual(s["multi_agent_runs"], 133)
        self.assertEqual(s["runs_affected"], 133)
        self.assertEqual(s["multi_agent_runs_affected"], 133)
        self.assertEqual(s["total_collision_refusals"], 9585)
        self.assertEqual(s["total_collision_clusters"], 5984)
        self.assertEqual(s["multi_agent_stampede_clusters"], 5915)
        self.assertEqual(s["severe_stampede_clusters_ge3_refused"], 810)
        self.assertEqual(s["total_excess_units_refused"], 475334)
        self.assertEqual(s["total_excess_ref_value"], 1204618)
        self.assertEqual(s["total_burned_actions"], 9585)
        self.assertEqual(s["total_partial_fill_clamps"], 1435)
        self.assertEqual(s["total_partial_clamp_excess_units"], 306341)
        self.assertEqual(s["total_commissions_settled"], 22797)
        self.assertEqual(s["total_commissions_expired"], 1212)

        # Scaling table conservation
        self.assertEqual(c1["by_team_size"]["1"]["collision_refusals"], 0)
        self.assertEqual(c1["by_team_size"]["20"]["collision_refusals"], 4301)
        self.assertEqual(c1["by_team_size"]["20"]["peak_refused_single_slot"], 15)
        self.assertEqual(sum(v["collision_refusals"] for v in c1["by_team_size"].values()), 9585)

        # Exact Day-43 spotlight provenance
        spot = c1["spotlight_astra_n20_02_day43"]
        self.assertIsNotNone(spot)
        self.assertEqual(spot["run_id"], "astra-castle-n20-02")
        self.assertEqual(spot["day"], 43)
        self.assertEqual(spot["target"], "town hall")
        self.assertEqual(spot["good"], "timber")
        self.assertEqual(spot["winning_seats"], ["Agent-14"])
        self.assertEqual(spot["trigger_eids"], ["d43:e93"])
        self.assertEqual(
            spot["refusal_eids"],
            [
                "d43:e125",
                "d43:e140",
                "d43:e156",
                "d43:e169",
                "d43:e178",
                "d43:e191",
                "d43:e206",
                "d43:e240",
            ],
        )
        self.assertEqual(spot["filled_qty"], 29)
        self.assertEqual(spot["excess_units_refused"], 232)
        self.assertEqual(spot["oversubscription_multiple"], 9.0)
        self.assertEqual(spot["completion_eid"], "d43:e2486")

        # Direct live read-only SQLite provenance check for d43:e93 and d43:e240
        db_astra = REPO_ROOT / "runs" / "astra-castle-n20-02" / "run.sqlite"
        self.assertTrue(db_astra.is_file())
        con = M.open_sqlite_ro(db_astra)
        try:
            r93 = con.execute("SELECT record FROM events WHERE round = 43 AND ordinal = 92").fetchone()
            r240 = con.execute("SELECT record FROM events WHERE round = 43 AND ordinal = 239").fetchone()
        finally:
            con.close()
        rec93 = json.loads(r93[0])
        rec240 = json.loads(r240[0])
        self.assertEqual(rec93["type"], "monument_progressed")
        self.assertEqual(rec93["seat"], "Agent-14")
        self.assertEqual(rec93["outcome"]["data"]["eid"], "d43:e93")
        self.assertEqual(rec93["outcome"]["data"]["data"]["qty"], 29)
        self.assertEqual(rec240["type"], "action_refused")
        self.assertEqual(rec240["seat"], "Agent-20")
        self.assertEqual(rec240["outcome"]["data"]["eid"], "d43:e240")
        self.assertIn("town hall", rec240["outcome"]["data"]["data"]["reason"])

    def test_cat2_refusal_storms_and_regime_gradient(self) -> None:
        c2 = self.cats["cat2_refusal_storms"]
        s = c2["summary"]
        self.assertEqual(s["total_action_refused"], 25696)
        self.assertEqual(s["charged_action_refused"], 23020)
        self.assertEqual(s["manual_storm_days_count"], 699)
        self.assertEqual(s["runs_with_manual_storm_days"], 58)
        self.assertEqual(s["total_policy_fired"], 551295)
        self.assertEqual(s["total_policy_refused"], 53463)
        self.assertEqual(s["policy_storm_days_count"], 1856)
        self.assertEqual(s["runs_with_policy_storm_days"], 56)
        self.assertEqual(s["chronic_policy_refusal_runs_ge5pct"], 96)
        self.assertEqual(sum(s["refusal_buckets"].values()), 25696)

        # Regime policy refusal gradient: decelerating >> accelerating
        reg = c2["policy_refusal_rate_by_act2_regime"]
        self.assertEqual(reg["accelerating"]["runs"], 12)
        self.assertEqual(reg["decelerating"]["runs"], 26)
        self.assertLess(reg["accelerating"]["median_policy_refusal_rate"], 0.01)
        self.assertGreater(reg["decelerating"]["median_policy_refusal_rate"], 0.08)

        # Neon Day 100 monument refusal storm spotlight
        spot = c2["spotlight_neon_n20_01_day100"]
        self.assertIsNotNone(spot)
        self.assertEqual(spot["run_id"], "neon-castle-n20-01")
        self.assertEqual(spot["day"], 100)
        self.assertEqual(spot["first_monument_progress_eid"], "d100:e95")
        self.assertEqual(spot["first_monument_eid"], "d100:e112")
        self.assertEqual(spot["last_monument_eid"], "d100:e329")
        self.assertEqual(spot["total_action_refused"], 76)
        self.assertEqual(spot["charged_action_refused"], 55)
        self.assertEqual(spot["monument_refusals"], 46)
        self.assertEqual(spot["monument_affected_agents"], 17)
        self.assertEqual(spot["monument_excess_units"], 18548)
        self.assertEqual(spot["monument_excess_ref_value"], 71988)
        self.assertEqual(spot["monument_slots"]["watchtower:bricks"], 15)
        self.assertEqual(spot["monument_slots"]["watchtower:coin"], 11)
        self.assertEqual(spot["monument_slots"]["great house:wine"], 9)

        # Clean single-seat policy ID formatting in policy storm days (no double seat prefix)
        for storm in c2["top_policy_refusal_storm_days"]:
            for pol_ref in storm["top_policies"]:
                self.assertEqual(pol_ref.count("/"), 1, f"Unexpected double prefix in {pol_ref}")

    def test_cat3_starvation_keep0_and_reversal(self) -> None:
        c3 = self.cats["cat3_extractor_starvation_and_drainage"]
        s = c3["summary"]
        self.assertEqual(s["runs_with_unbalanced_build_loops"], 151)
        self.assertEqual(s["runs_with_raw_extractor_starvation_deficit"], 154)
        self.assertEqual(s["runs_with_keep0_peer_listings"], 83)
        self.assertEqual(s["total_keep0_listing_events"], 1820)
        self.assertEqual(s["runs_with_d100_active_keep0_listings"], 49)
        self.assertEqual(s["runs_with_keep0_list_policies"], 31)
        self.assertEqual(s["runs_with_keep0_trader_or_order_drain_policies"], 57)
        self.assertEqual(s["runs_with_raw_blind_zero_keep_formula"], 3)
        self.assertEqual(s["act2_reversal_runs"], 1)

        spot = c3["spotlight_neon_solo_01_b_reversal"]
        self.assertIsNotNone(spot)
        self.assertEqual(spot["d100_score"], 142324)
        self.assertEqual(spot["d100_buildings_total"], 615)
        self.assertEqual(spot["d100_buildings_by_type"]["house"], 182)
        self.assertEqual(spot["d100_buildings_by_type"]["joinery"], 169)
        self.assertEqual(spot["d100_raw_stock"], {"grain": 32, "flax": 8, "timber": 5422, "clay": 21})
        self.assertEqual(spot["d100_build_targets_all"], ["house", "joinery"])
        self.assertEqual(
            [sale["eid"] for sale in spot["d100_trader_sales_sample"][:3]],
            ["d100:e15", "d100:e18", "d100:e21"],
        )
        aft = spot["afterlife"]
        self.assertEqual(aft["regime"], "reversal")
        self.assertEqual(aft["peak_day"], 129)
        self.assertEqual(aft["peak_score"], 256769)
        self.assertEqual(aft["last_day"], 139)
        self.assertEqual(aft["last_score"], 246836)
        self.assertEqual(aft["negative_days_count"], 10)
        self.assertEqual(aft["negative_day_range"], [130, 139])

    def test_cat4_horizon_guards_and_stalls(self) -> None:
        c4 = self.cats["cat4_day_horizon_guards"]
        s = c4["summary"]
        self.assertEqual(s["runs_with_abs_day_lockouts"], 51)
        self.assertEqual(s["runs_with_abs_day_build_lockouts"], 33)
        self.assertEqual(s["total_abs_day_lockout_clauses"], 597)
        self.assertEqual(s["total_abs_day_lockout_policies"], 332)
        self.assertEqual(s["runs_with_rel_days_left_guards"], 88)
        self.assertEqual(s["total_rel_days_left_guard_clauses"], 3858)
        self.assertEqual(s["runs_with_hard_disabled_policies"], 6)
        self.assertEqual(s["total_hard_disabled_policies"], 10)
        self.assertEqual(s["runs_with_any_horizon_guard"], 111)

        spot_n3 = c4["spotlight_neon_castle_n3_01_day94"]
        self.assertIsNotNone(spot_n3)
        self.assertEqual(spot_n3["d100_score"], 109146)
        self.assertEqual(spot_n3["abs_day_lockout_count"], 6)
        self.assertEqual(spot_n3["rel_days_left_guard_count"], 72)
        self.assertEqual([b["eid"] for b in spot_n3["d94_policy_builds"]], ["d94:e206", "d94:e209"])
        self.assertEqual(spot_n3["builds_d85_to_d100"]["98"], 0)
        self.assertEqual(spot_n3["builds_d85_to_d100"]["99"], 0)
        self.assertEqual(spot_n3["builds_d85_to_d100"]["100"], 0)
        self.assertEqual(spot_n3["afterlife"]["regime"], "stalled")
        self.assertEqual(spot_n3["afterlife"]["last_day"], 163)
        self.assertEqual(spot_n3["afterlife"]["last_score"], 199232)

        spot_t2 = c4["spotlight_terra_castle_02_stall"]
        self.assertIsNotNone(spot_t2)
        self.assertEqual(spot_t2["total_guarded_or_disabled_policies"], 37)
        self.assertEqual(spot_t2["last_build_event"]["eid"], "d74:e168")
        self.assertEqual(spot_t2["afterlife"]["regime"], "stalled")
        self.assertEqual(spot_t2["afterlife"]["last_day"], 126)
        self.assertEqual(spot_t2["afterlife"]["last_score"], 26956)

    def test_cat5_debt_and_stage_b_negative_ex_inv(self) -> None:
        c5 = self.cats["cat5_debt_and_negative_ex_inv"]
        fs = c5["frontier_199_summary"]
        self.assertEqual(fs["runs_ever_in_debt"], 49)
        self.assertEqual(fs["runs_d100_in_debt"], 8)
        self.assertEqual(fs["runs_d100_negative_ex_inv"], 6)
        self.assertEqual(fs["runs_late_negative_ex_inv_d50_to_d100"], 6)
        self.assertEqual(fs["max_peak_debt"], 45004)
        self.assertEqual(fs["total_debt_days_across_corpus"], 699)
        self.assertTrue(fs["all_accelerating_runs_d100_debt_zero"])
        self.assertTrue(fs["d100_daily_summary_parity_all_ok"])

        top_debt = c5["top_frontier_debt_trap_runs"][0]
        self.assertEqual(top_debt["run_id"], "astra-solo-02-b")
        self.assertEqual(top_debt["peak_debt"], 45004)
        self.assertEqual(top_debt["peak_debt_day"], 99)
        self.assertEqual(top_debt["debt_provenance"]["upkeep_eid"], "d99:e54959")
        self.assertEqual(top_debt["debt_provenance"]["day_committed_eid"], "d99:e122170")

        worst_ex = c5["worst_frontier_ex_inv_runs"][0]
        self.assertEqual(worst_ex["run_id"], "inkling-castle-n5-01")
        self.assertEqual(worst_ex["d100_ex_inv"], -438)

        sb = c5["stage_b_9b_policyonly"]
        self.assertTrue(sb["available"])
        self.assertEqual(sb["n_runs"], 40)
        self.assertEqual(sb["neg_d100_ex_inv_runs"], 38)
        self.assertEqual(sb["neg_d400_intact_ex_inv_runs"], 37)
        self.assertEqual(sb["cells"]["qwen35_9b_N1"]["mean_d100_ex_inv"], -88.3)
        self.assertEqual(sb["cells"]["qwen35_9b_N4"]["mean_d100_ex_inv"], -149)
        self.assertEqual(sb["cells"]["smolswarm_9b_N1"]["mean_d100_ex_inv"], -47.8)
        self.assertEqual(sb["cells"]["smolswarm_9b_N4"]["mean_d100_ex_inv"], -203)
        self.assertEqual(sb["worst_d100_ex_inv_runs"][0]["run_id"], "smol-smolswarm_9b-policyonly-n4-318")
        self.assertEqual(sb["worst_d100_ex_inv_runs"][0]["d100_ex_inv"], -365)
        self.assertEqual(sb["worst_d400_ex_inv_runs"][0]["run_id"], "smol-qwen35_9b-policyonly-n4-314")
        self.assertEqual(sb["worst_d400_ex_inv_runs"][0]["d400_intact_ex_inv"], -1294)

    def test_cat6_dead_signals_and_library_wall(self) -> None:
        c6 = self.cats["cat6_dead_signals_and_library_wall"]
        ds = c6["dead_signals_summary"]
        self.assertEqual(ds["runs_with_signals"], 167)
        self.assertEqual(ds["runs_with_dead_signals_ge5d"], 79)
        self.assertEqual(ds["total_distinct_signals_evaluated"], 4651)
        self.assertEqual(ds["always_false_dead_ge5d_total"], 221)
        self.assertEqual(ds["always_false_any_evals_total"], 231)
        self.assertEqual(ds["always_true_stuck_ge5d_total"], 175)
        self.assertEqual(ds["broken_signals_total"], 2)
        self.assertEqual(ds["dead_signal_eval_nodes_wasted"], 77530)

        top_dead = c6["top_dead_signal_runs"][0]
        self.assertEqual(top_dead["run_id"], "neon-contrib-n10-01")
        self.assertEqual(top_dead["always_false_dead_ge5d"], 16)
        self.assertEqual(top_dead["sample_dead_signals"][0]["signal"], "Agent-2/s4")
        self.assertEqual(top_dead["sample_dead_signals"][0]["first_eid"], "d2:e257")
        self.assertEqual(top_dead["sample_dead_signals"][0]["last_eid"], "d100:e163")

        lib199 = c6["library_reuse_wall_199_corpus"]
        self.assertEqual(lib199["multi_agent_runs_scanned"], 133)
        self.assertEqual(lib199["publishing_runs_count"], 9)
        self.assertEqual(lib199["published_entries_total"], 18)
        self.assertEqual(lib199["exposed_accepted_wakes_total"], 851)
        self.assertEqual(lib199["exposed_distinct_seats_total"], 53)
        self.assertEqual(lib199["foreign_import_attempts_total"], 0)
        self.assertEqual(lib199["foreign_import_events_total"], 0)

        full_wall = c6["library_reuse_wall_full_unguided_archive"]
        self.assertIsNotNone(full_wall)
        self.assertEqual(full_wall["unguided_complete_multi_agent_runs"], 149)
        self.assertEqual(full_wall["publishing_runs_count"], 17)
        self.assertEqual(full_wall["published_entries_total"], 79)
        self.assertEqual(full_wall["exposed_accepted_wakes_total"], 3244)
        self.assertEqual(full_wall["exposed_distinct_seats_total"], 160)
        self.assertEqual(full_wall["foreign_import_attempts_total"], 0)
        self.assertEqual(full_wall["foreign_import_events_total"], 0)

        ctrls = {x["run_id"]: x for x in full_wall["guided_playbook_positive_controls"]}
        self.assertEqual(ctrls["neon-gen1-n10-s101"]["library_imported_events"], 45)
        self.assertEqual(ctrls["neon-gen1-n10-s101"]["import_reply_attempts"], 8)
        self.assertEqual(ctrls["neon-gen1-n10-s101"]["sample_import_eids"][0], "d28:e25")
        self.assertEqual(ctrls["neon-gen2-n10-s101"]["library_imported_events"], 25)
        self.assertEqual(ctrls["neon-gen2-n10-s101"]["import_reply_attempts"], 7)
        self.assertEqual(ctrls["neon-gen2-n10-s101"]["sample_import_eids"][0], "d30:e34")

    def test_deterministic_remine_spotlight_subset(self) -> None:
        spotlights = [
            "astra-castle-n20-02",
            "neon-castle-n20-01",
            "neon-solo-01-b",
            "neon-castle-n3-01",
        ]
        runs_root = REPO_ROOT / "runs"
        corpus_all = M.default_corpus_all_path(REPO_ROOT)
        corpus_v11 = REPO_ROOT / "docs" / "eridu-v11-corpus.json"
        stage_b = runs_root / "stage_b_policyonly" / "stage_b_policyonly_report.json"

        run1 = M.run_miner(
            repo_root=REPO_ROOT,
            runs_root=runs_root,
            corpus_all_path=corpus_all,
            corpus_v11_path=corpus_v11,
            stage_b_report_path=stage_b,
            workers=1,
            only_runs=spotlights,
            include_archive_library_wall=False,
        )
        run2 = M.run_miner(
            repo_root=REPO_ROOT,
            runs_root=runs_root,
            corpus_all_path=corpus_all,
            corpus_v11_path=corpus_v11,
            stage_b_report_path=stage_b,
            workers=1,
            only_runs=spotlights,
            include_archive_library_wall=False,
        )
        self.assertEqual(run1["deterministic_sha256"], run2["deterministic_sha256"])
        self.assertEqual(run1["corpus_metadata"]["runs_mined"], 4)

        # Spotlights from live re-mine must match the saved 199-run failure_catalog.json bit-for-bit.
        self.assertEqual(
            run1["categories"]["cat1_overdelivery_collisions"]["spotlight_astra_n20_02_day43"],
            self.cats["cat1_overdelivery_collisions"]["spotlight_astra_n20_02_day43"],
        )
        self.assertEqual(
            run1["categories"]["cat2_refusal_storms"]["spotlight_neon_n20_01_day100"],
            self.cats["cat2_refusal_storms"]["spotlight_neon_n20_01_day100"],
        )
        self.assertEqual(
            run1["categories"]["cat3_extractor_starvation_and_drainage"]["spotlight_neon_solo_01_b_reversal"],
            self.cats["cat3_extractor_starvation_and_drainage"]["spotlight_neon_solo_01_b_reversal"],
        )
        self.assertEqual(
            run1["categories"]["cat4_day_horizon_guards"]["spotlight_neon_castle_n3_01_day94"],
            self.cats["cat4_day_horizon_guards"]["spotlight_neon_castle_n3_01_day94"],
        )

    def test_ast_and_parser_helpers(self) -> None:
        self.assertEqual(M.parse_deliver_action("deliver town hall timber 29"), ("town hall", "timber", 29))
        self.assertEqual(M.parse_deliver_action("deliver great house wine 800"), ("great house", "wine", 800))
        self.assertEqual(M.parse_deliver_action("deliver o204 bread 10"), ("o204", "bread", 10))
        self.assertIsNone(M.parse_deliver_action("build house"))
        self.assertEqual(M.classify_deliver_target("town hall"), "monument")
        self.assertEqual(M.classify_deliver_target("castle"), "castle")
        self.assertEqual(M.classify_deliver_target("o42"), "order")

        self.assertEqual(
            sorted(["d100:e101", "d100:e95", "d43:e240", "d43:e93"], key=M.eid_sort_key),
            ["d43:e93", "d43:e240", "d100:e95", "d100:e101"],
        )

        # Horizon guard collection on flipped comparisons (`94 >= day`) and build branches
        ast = ["if", [">=", 94, ["day"]], [["build", "joinery"]], []]
        guards = M._collect_horizon_guards(ast)
        self.assertEqual(len(guards), 1)
        self.assertEqual(guards[0]["op"], "<=")
        self.assertEqual(guards[0]["threshold"], 94)
        self.assertTrue(guards[0]["act2_lethal_lockout"])
        self.assertTrue(guards[0]["guards_build"])

        # Raw-blind keep=0 detector
        drain_pol = {
            "do": [
                [
                    "sell",
                    "pilgrims",
                    "bread",
                    ["if", ["==", ["days_left"], 0], 0, ["max", 0, ["-", ["house_need", "bread"], ["*", 24, ["count_ge", "bakery", 3]]]]],
                ]
            ]
        }
        res = M._detect_zero_keep_drain_patterns(drain_pol)
        self.assertTrue(res["has_days_left_zero_flush"])
        self.assertTrue(res["has_raw_blind_zero_keep"])

    def test_deliverables_hygiene(self) -> None:
        # Constructed via char codes / hex so this test file contains zero banned literal substrings.
        em_dash = chr(0x2014)
        en_dash = chr(0x2013)
        esc_em = "\\" + "u2014"
        esc_en = "\\" + "u2013"
        banned_substrings = [
            em_dash,
            en_dash,
            esc_em,
            esc_en,
            bytes.fromhex("4f70656e4552694455").decode("ascii"),
            bytes.fromhex("4f70656e4572696475").decode("ascii"),
            bytes.fromhex("23653838343662").decode("ascii"),
            bytes.fromhex("66696c653a2f2f2f").decode("ascii"),
            bytes.fromhex("433a2f55736572732f").decode("ascii"),
            bytes.fromhex("433a5c55736572735c").decode("ascii"),
        ]
        banned_patterns = [
            re.compile(r"\b" + bytes.fromhex("6475736b").decode("ascii") + r"\b", re.IGNORECASE),
            re.compile(bytes.fromhex("70727574687669").decode("ascii"), re.IGNORECASE),
            re.compile(r"\b" + bytes.fromhex("62686174").decode("ascii") + r"\b", re.IGNORECASE),
        ]

        for path in (MINER_PATH, CATALOG_PATH, ATLAS_MD_PATH, TEST_PATH):
            text = path.read_text(encoding="utf-8")
            for tok in banned_substrings:
                self.assertNotIn(tok, text, f"Forbidden token found in {path.name}")
            for pat in banned_patterns:
                self.assertIsNone(pat.search(text), f"Forbidden pattern found in {path.name}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
