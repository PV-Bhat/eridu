"""Regression tests for Sol's prototype re-review (docs/reviews/prototype-review2-sol-6.2-high.md), and for the
compute mutants that survived the first harness run."""

import copy
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from eridu import audit as AU
from eridu import automation as A
from eridu import bots as B
from eridu import engine as E
from eridu import llm
from eridu import observer as O
from eridu import runner as RN
from eridu import wake as W
from tests.test_automation import FULL, day, events_of, game

FIVE = ["Ash", "Birch", "Cedar", "Dune", "Elm"]


def compute(s, awake):
    s["day"] = 1
    d = E.Day(s)
    A.compute(s, d, awake)
    return d.events


class TestComputeMutants(unittest.TestCase):
    def test_a_seat_receives_at_most_the_inflow_cap(self):
        s = game(seats=FIVE)
        for x in FIVE[1:]:
            s["seat"][x]["auto"]["give_pending"] = {"Ash": 2}
        ev = compute(s, ["Ash"])
        self.assertEqual(sum(e["data"]["moved"] for e in events_of(ev, "compute_transfer")), A.INFLOW_CAP)

    def test_credits_over_the_cap_spill(self):
        s = game()
        s["seat"]["Ash"]["auto"]["balance"] = A.BALANCE_CAP
        ev = compute(s, [])                                       # asleep: the grant would pass the cap
        t = [e["data"] for e in events_of(ev, "compute_changed") if e["seat"] == "Ash"][0]
        self.assertEqual((t["closing"], t["lost"]), (A.BALANCE_CAP, A.GRANT))

    def test_an_awake_sender_sends_only_fresh_credits_above_the_low_price(self):
        s = game()
        a = s["seat"]["Ash"]["auto"]
        a["balance"], a["give_pending"] = 6, {"Birch": 4}
        ev = compute(s, ["Ash"])
        self.assertEqual([e["data"]["moved"] for e in events_of(ev, "compute_transfer")],
                         [A.GRANT - A.EFFORT_PRICE["low"]])

    def test_the_export_runs_the_conservation_check(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "run.sqlite"
            RN.play(path, ["S00", "S01"], 3, {s: B.Idle(s) for s in ["S00", "S01"]}, days=2, switches=FULL)
            with mock.patch.object(O, "compute_conserved", side_effect=O.ExportError("checked")):
                with self.assertRaisesRegex(O.ExportError, "checked"):
                    O.export(path, Path(tmp) / "export")

    def test_the_conservation_check_wants_every_row_and_matching_transfers(self):
        snap = {"seats": {s: {"auto": {"balance": 2, "bonus": 0}} for s in ("Ash", "Birch")}}
        row = lambda s, **k: {"type": "compute_changed", "seat": s, "data": {"opening": 2, "grant": 2, "received": 0,
                                                                             "bonus": 0, "spent": 2, "sent": 0, "lost": 0,
                                                                             "closing": 2, "effort": "medium", **k}}
        O.compute_conserved(1, snap, snap, [row("Ash"), row("Birch")])
        with self.assertRaises(O.ExportError):
            O.compute_conserved(1, snap, snap, [row("Ash")])                       # a missing row
        forged = copy.deepcopy(snap)
        forged["seats"]["Birch"]["auto"]["balance"] = 3
        with self.assertRaises(O.ExportError):                                     # received with no sender
            O.compute_conserved(1, snap, forged, [row("Ash"), row("Birch", received=1, closing=3)])


class TestFlagFiringCannotBeReset(unittest.TestCase):
    def test_retargeting_and_duplicate_references_do_not_fire_again(self):
        s = game()
        s, _ = day(s, {"Birch": {"settings": {"flags": {"raise": ["ready"]}}},
                       "Cedar": {"settings": {"flags": {"raise": ["ready"]}}},
                       "Ash": {"settings": {"signals": [
                           {"id": "b", "kind": "flag", "seat": "Birch", "flag": "ready"},
                           {"id": "c", "kind": "flag", "seat": "Cedar", "flag": "ready"},
                           {"id": "bb", "kind": "all", "of": ["b", "b2"]},
                           {"id": "b2", "kind": "flag", "seat": "Birch", "flag": "ready"}],
                           "policies": [{"id": "p", "when": "b", "do": {"give": "Birch", "good": "bread", "qty": 1}}]}}})
        fired = []
        for when in ("b", "c", "b", "bb"):
            s, ev = day(s, {"Ash": {"settings": {"policies": [
                {"id": "p", "when": when, "do": {"give": "Birch", "good": "bread", "qty": 1}}]}}})
            fired += [e["data"]["outcome"] for e in events_of(ev, "policy_fired")]
        s, ev = day(s)
        fired += [e["data"]["outcome"] for e in events_of(ev, "policy_fired")]
        self.assertEqual(fired.count("applied") + fired.count("refused"), 2)     # once on Birch's flag, once on Cedar's


class TestNoFreeTextOutsideTalk(unittest.TestCase):
    def test_thresholds_are_bounded(self):
        s = game()
        s, _ = day(s, {"Ash": {"settings": {"signals": [{"id": "x", "kind": "coin", "op": ">=", "n": 18501}]}}})
        s, _ = day(s)
        self.assertEqual(s["seat"]["Ash"]["auto"]["signals"], [])

    def test_a_policy_message_names_its_policy_by_place(self):
        s = game()
        s, _ = day(s, {"Ash": {"settings": {
            "signals": [{"id": "on", "kind": "coin", "op": ">=", "n": -1000}],
            "policies": [{"id": "EXTRA_FREE_TEXT", "when": "on", "do": {"send": "Birch", "tag": "status", "good": "bread",
                                                                        "number": 1}}]}}})
        s, _ = day(s)
        s, _ = day(s)
        self.assertNotIn("EXTRA_FREE_TEXT", W.render(E.open_day(s), "Birch").prompt)

    def test_an_adoption_alias_is_the_same_version(self):
        s = game()
        s, _ = day(s, {"Ash": {"settings": {"signals": [{"id": "on", "kind": "coin", "op": ">=", "n": 0}]}}})
        s, _ = day(s, {"Birch": {"settings": {"signals": [{"adopt": "Ash/s1@1", "id": "m"}]}}})
        s, _ = day(s, {"Birch": {"settings": {"signals": [{"adopt": "Ash/s01@000001", "id": "m"}]}}})
        s, _ = day(s)
        b = s["seat"]["Birch"]["auto"]
        self.assertEqual((b["signals_v"], b["signals"][0]["adopted"]), (1, "Ash/s1@1"))

    def test_absence_hides_tags_policy_refs_and_cleared_flags(self):
        s = game()
        s["seat"]["Ash"]["auto"]["flags"]["help"] = {"raised": False, "version": 2}
        s["messages"]["m9"] = {"id": "m9", "from": "Ash", "day": 0, "text": "t", "broadcast": False, "to": ["Birch"],
                               "due": 1, "delivery": {"Birch": "queued"}, "waits": {"Birch": 0}, "source": "policy",
                               "policy": "Ash/p1@1", "tag": {"kind": "status", "good": "bread", "number": 7}}
        s["seat"]["Ash"]["auto"]["flags"]["busy"] = {"raised": True, "version": 3}
        blind, counts = AU._blinded(s, "Cedar")
        self.assertEqual(blind["messages"]["m9"]["tag"]["number"], -987654)
        self.assertNotIn("help", blind["seat"]["Ash"]["auto"]["flags"])
        self.assertEqual(blind["seat"]["Ash"]["auto"]["flags"]["busy"], {"raised": True, "version": 987654})
        self.assertEqual(counts["flags"], 1)


class TestAuditEveryTry(unittest.TestCase):
    def rows(self, seat, effort, backend="claude", model="m"):
        return {(1, 1): [{"seat": seat, "k": 1, "accepted": False, "status": "",
                          "receipt": {"backend": backend, "effort": effort, "model_requested": model, "model_ids": []}}]}

    def test_sleepers_efforts_and_agy_names(self):
        opened = {"today": {"awake": ["Ash"], "effort": {"Ash": "low"}}}
        with mock.patch.object(AU, "_check_receipt"), mock.patch.object(AU.W, "render"):
            check = lambda rows: AU._check_tries(1, opened, rows, [], "")
            check(self.rows("Ash", "low"))
            check(self.rows("Ash", "low", "agy", "gemini-4-neon-low"))
            for rows, why in [(self.rows("Birch", "low"), "sleeping seat"), (self.rows("Ash", "high"), "effort"),
                              (self.rows("Ash", "low", "agy", "gemini-4-neon-xhigh"), "agy request"),
                              (self.rows("Ash", "low", "agy", "gemini-4-neon"), "agy request")]:
                with self.assertRaisesRegex(AU.AuditError, why):
                    check(rows)

    def test_the_runner_refuses_a_reported_agy_effort_it_did_not_buy(self):
        rec = {"backend": "agy", "model_requested": "gemini-4-neon-low", "model_ids": ["gemini-4-neon-xhigh"]}
        self.assertFalse(RN.effort_matches(rec, "low"))
        self.assertTrue(RN.effort_matches({**rec, "model_ids": ["gemini-4-neon-low"]}, "low"))
        self.assertTrue(RN.effort_matches({**rec, "model_ids": ["gemini-4-neon"]}, "low"))

    def test_a_stopped_days_tries_are_checked(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "run.sqlite"
            names = ["S00", "S01", "S02"]
            backends = {s: B.Flaky(s, {(1, "*")}, B.Idle) if s != "S02" else B.Idle(s) for s in names}
            with self.assertRaises(RN.RunStopped):
                RN.play(path, names, 3, backends, days=3, switches=FULL)
            with mock.patch.object(AU, "_check_tries", wraps=AU._check_tries) as spy:
                AU.audit(path)
            self.assertIn(1, [c.args[0] for c in spy.call_args_list])


class TestEngineEdges(unittest.TestCase):
    def test_a_failed_seat_is_refunded_once_and_its_reply_is_not_applied(self):
        opened = E.open_day(game())
        before = opened["seat"]["Ash"]["auto"]["balance"]
        after, ev = E.resolve_day(opened, {"Ash": {"actions": [["give", "Birch", "bread", 1]]}}, failed=["Ash", "Ash"])
        self.assertEqual(len(events_of(ev, "compute_refund")), 1)
        self.assertEqual(after["seat"]["Ash"]["auto"]["balance"] - before, A.EFFORT_PRICE["medium"])
        self.assertFalse([e for e in ev if e["seat"] == "Ash" and e["phase"] == "actions"])

    def test_a_refused_group_logs_no_acceptance(self):
        s = game()
        s, _ = day(s, {"Ash": {"settings": {"signals": [{"id": "on", "kind": "coin", "op": ">=", "n": 0}],
                                            "wake_policy": {"signals": ["on"]}}}})
        s, _ = day(s, {"Ash": {"settings": {"signals": [{"id": "new", "kind": "coin", "op": ">=", "n": 0}],
                                            "policies": [], "wake_policy": {"signals": ["on"]}}}})
        self.assertFalse([e for e in s["log"]["Ash"] if "accepted" in e["text"] and e["day"] == 2])

    def test_bank_bonus_is_bounded(self):
        with self.assertRaises(ValueError):
            A.check_switches({**FULL, "bank_bonus": 10 ** 9})

    def test_a_flat_sale_records_its_premium(self):
        s = E.new_state(["Ash", "Birch", "Cedar"], 5, 20, {**FULL, "traders": "flat"})
        v = s["traders"]["t0"]
        good = next(g for g, n in v["premium"].items() if n > 0)
        while s["day"] < v["open"] - 1:
            s, _ = day(s)
        s["seat"]["Ash"]["stock"][good] += 5
        s, ev = day(s, {"Ash": {"actions": [["sell", "t0", good, 2]]}})
        sale = events_of(ev, "trader_sale")[0]["data"]
        self.assertEqual(sale["coin"], sale["qty"] * sale["price"] + sale["premium"])
        self.assertGreater(sale["premium"], 0)


class TestRoundThree(unittest.TestCase):
    def test_policy_numbers_are_bounded(self):
        s = game()
        sig = [{"id": "on", "kind": "coin", "op": ">=", "n": -1000}]
        s, _ = day(s, {"Ash": {"settings": {"signals": sig, "policies": [
            {"id": "p", "when": "on", "do": {"send": "Birch", "tag": "status", "good": "bread", "number": 18501}}]}}})
        s, _ = day(s)
        self.assertEqual(s["seat"]["Ash"]["auto"]["policies"], [])

    def test_unraised_flags_and_renamed_policies_do_not_fire_again(self):
        s = game()
        sigs = [{"id": "b", "kind": "flag", "seat": "Birch", "flag": "ready"},
                {"id": "c", "kind": "flag", "seat": "Cedar", "flag": "ready"}, {"id": "e", "kind": "any", "of": ["b", "c"]}]
        give = {"give": "Birch", "good": "bread", "qty": 1}
        s["seat"]["Ash"]["stock"]["bread"] += 20
        s, _ = day(s, {"Birch": {"settings": {"flags": {"raise": ["ready"]}}},
                       "Ash": {"settings": {"signals": sigs, "policies": [{"id": "p", "when": "b", "do": give}]}}})
        fired = []
        for reply in [{"settings": {"policies": [{"id": "p", "when": "e", "do": give}]}},
                      {"settings": {"policies": [{"id": "q", "when": "e", "do": give}]}}, {}]:
            s, ev = day(s, {"Ash": reply})
            fired += events_of(ev, "policy_fired")
        self.assertEqual(len(fired), 1)                       # Birch raised once; Cedar never did; a new name is no raise
        s, _ = day(s, {"Cedar": {"settings": {"flags": {"raise": ["ready"]}}}})
        s, ev = day(s)
        self.assertEqual(len(events_of(ev, "policy_fired")), 1)   # Cedar's raise is a new raise: one firing

    def test_a_sleeping_seat_and_an_early_broadcast_are_never_marked_shown(self):
        s = game()
        s, _ = day(s, {"Birch": {"sleep": {"until": 6}}, "Ash": {"messages": [{"to": "Birch", "text": "hi"},
                                                                             {"to": "all", "text": "all"}]}})
        opened = E.open_day(s)
        E.mark_shown(opened, "Birch", opened["day"], {"messages": ["m1"]})
        self.assertEqual(opened["messages"]["m1"]["delivery"]["Birch"], "queued")
        opened["messages"]["m2"]["due"] = opened["day"] - 1
        E.mark_shown(opened, "Cedar", opened["day"], {"messages": ["m2"]})
        self.assertEqual(opened["messages"]["m2"]["delivery"]["Cedar"], "queued")

    def test_a_compute_day_needs_its_ledger_and_known_seats(self):
        snap = {"seats": {"Ash": {"auto": {"balance": 2, "bonus": 0}}}}
        with self.assertRaises(O.ExportError):
            O.compute_conserved(1, snap, snap, [], required=True)
        with self.assertRaises(O.ExportError):
            O.compute_conserved(1, snap, snap, [{"type": "compute_refund", "seat": "Zed", "data": {"credits": 1, "lost": 0}}])

    def test_the_seats_own_ledger_is_shown_before_its_definitions(self):
        s = game()
        long = lambda k: f"{'x' * 22}{k:02d}"
        sigs = [{"id": long(k), "kind": "coin", "op": ">=", "n": -1000} for k in range(8)]
        pols = [{"id": long(20 + k), "when": long(k), "do": {"give": "Birch", "good": "bread", "qty": 1}} for k in range(6)]
        s, _ = day(s, {"Ash": {"settings": {"signals": sigs, "policies": pols, "wake_policy": {"signals": [long(0)]}}}})
        for _ in range(3):
            s, _ = day(s)
        prompt = W.render(E.open_day(s), "Ash").prompt
        self.assertIn("wake policy:", prompt)
        self.assertEqual(prompt.count("compute day "), 3)


class FakeAgy(llm.AgyCLI):
    """agy answering locally: it asks for the bought effort, and the provider answers at `answers`."""
    keep_raw = True
    answers = None

    def __call__(self, system, prompt, keys=None):
        from eridu.transport import expected_payload
        got = FakeAgy.answers or self.model
        return {}, {"returncode": 0, "raw_full": "{}", "sent": expected_payload("agy", system, prompt),
                    "model_ids": [got], "model_source": "reported", "model_requested": self.model}


class TestRoundFour(unittest.TestCase):
    def test_the_runner_stops_on_an_agy_reply_at_another_effort_and_the_audit_accepts_that_stop(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "run.sqlite"
            FakeAgy.answers = "gemini-4-neon-xhigh"
            try:
                with self.assertRaises(RN.RunStopped):
                    RN.play(path, ["Ash"], 3, {"Ash": FakeAgy("gemini-4-neon", effort="medium")}, days=3, switches=FULL,
                            probe=lambda b: (("gemini-4-neon",), "reported"))
            finally:
                FakeAgy.answers = None
            AU.audit(path)                                    # a genuine stop is a valid journal

    def test_an_abandoned_attempt_is_a_checked_receipt(self):
        import sqlite3
        from contextlib import closing
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "run.sqlite"
            names = ["S00", "S01", "S02"]
            backends = {"S00": B.Flaky("S00", {(2, 1), (2, 2)}, B.Idle), "S01": B.Flaky("S01", {(2, 1), (2, 2)}, B.Idle),
                        "S02": B.Idle("S02")}
            RN.play(path, names, 3, backends, days=3, switches=FULL)
            AU.audit(path)
            with closing(sqlite3.connect(path)) as db, db:
                d, t = db.execute("SELECT day, try FROM aborted").fetchone()
                rowid, rec = db.execute("SELECT rowid, receipt FROM attempts WHERE day = ? AND try = ? AND seat = 'S02'",
                                        (d, t)).fetchone()
                rec = json.loads(rec)
                rec["round"] = 99
                db.execute("UPDATE attempts SET receipt = ? WHERE rowid = ?", (json.dumps(rec), rowid))
            with self.assertRaisesRegex(AU.AuditError, "another seat or day"):
                AU.audit(path)

    def test_attempt_numbers_and_overlapping_proofs(self):
        opened = {"today": {"awake": ["Ash"], "effort": {}}}
        rows = {(1, 1): [{"seat": "Ash", "k": k, "accepted": False, "status": "", "receipt": {"backend": "mock"}}
                         for k in (1, 2, 3)]}
        with mock.patch.object(AU, "_check_receipt"), mock.patch.object(AU.W, "render"):
            with self.assertRaisesRegex(AU.AuditError, "numbered"):
                AU._check_tries(1, opened, rows, [], "")
        s = game()
        msg = {"to": "Birch", "text": "same"}
        s, _ = day(s, {"Ash": {"messages": [msg, msg]}})
        opened = E.open_day(s)
        w = W.render(opened, "Birch")
        w.spans["message:m2"] = w.spans["message:m1"]
        with self.assertRaisesRegex(AU.AuditError, "share bytes"):
            AU._check_items(opened, "Birch", w)

    def test_a_cleared_flag_is_no_new_raise(self):
        s = game()
        sigs = [{"id": "b", "kind": "flag", "seat": "Birch", "flag": "ready"},
                {"id": "c", "kind": "flag", "seat": "Cedar", "flag": "ready"}, {"id": "e", "kind": "any", "of": ["b", "c"]}]
        s["seat"]["Ash"]["stock"]["bread"] += 20
        s, _ = day(s, {"Birch": {"settings": {"flags": {"raise": ["ready"]}}},
                       "Cedar": {"settings": {"flags": {"raise": ["ready"]}}},
                       "Ash": {"settings": {"signals": sigs, "policies": [
                           {"id": "p", "when": "e", "do": {"give": "Birch", "good": "bread", "qty": 1}}]}}})
        s, _ = day(s)
        s, _ = day(s, {"Cedar": {"settings": {"flags": {"clear": ["ready"]}}}})
        s, ev = day(s)
        self.assertEqual(events_of(ev, "policy_fired"), [])

    def test_refunds_need_a_failed_wake_and_the_price(self):
        snap = {"seats": {"Ash": {"auto": {"balance": 2, "bonus": 0}}}}
        row = {"type": "compute_changed", "seat": "Ash", "data": {"opening": 2, "grant": 2, "received": 0, "bonus": 0,
                                                                  "spent": 2, "sent": 0, "lost": 0, "closing": 2,
                                                                  "effort": "medium"}}
        bogus = {"type": "compute_refund", "seat": "Ash", "data": {"credits": 0, "lost": 999}}
        with self.assertRaises(O.ExportError):
            O.compute_conserved(1, snap, snap, [row, bogus])
        with self.assertRaises(O.ExportError):
            O.compute_conserved(1, snap, snap, [{**row, "data": {**row["data"], "grant": 102, "spent": 102}}])

    def test_every_backends_framing_fits_the_reserve(self):
        from eridu.transport import expected_payload
        for name in ("claude", "codex", "agy", "grok"):
            try:
                framed = expected_payload(name, "", "")
            except Exception:                                    # a backend without a fixed framing
                continue
            self.assertLessEqual(W.count_tokens(framed)[0], W.FRAMING_TOKENS, name)

    def test_settled_messages_are_blinded_and_thinking_tokens_kept(self):
        s = game()
        s["messages"]["m9"] = {"id": "m9", "from": "Ash", "day": 0, "text": "old", "broadcast": False, "to": ["Cedar"],
                               "due": 1, "delivery": {"Cedar": "shown"}, "waits": {"Cedar": 0}}
        blind, _ = AU._blinded(s, "Cedar")
        self.assertEqual(blind["messages"]["m9"]["text"], AU.SENTINEL)
        from eridu.transport import _usage
        self.assertEqual(_usage({"thinking_tokens": 20})["thinking_tokens"], 20)

    def test_a_broadcast_is_marked_shown_for_its_reader_only(self):
        s = game()
        s, _ = day(s, {"Ash": {"messages": [{"to": "all", "text": "hello all"}]}})
        opened = E.open_day(s)
        mid = next(iter(opened["messages"]))
        E.mark_shown(opened, "Cedar", opened["day"], {"messages": [mid]})
        self.assertEqual(opened["messages"][mid]["delivery"], {"Birch": "queued", "Cedar": "shown"})

    def test_the_catalog_shows_an_inbox_sender_filter(self):
        self.assertIn("from Cedar", W._signal_text({"id": "x", "kind": "inbox", "tag": "request", "from": ["Cedar"],
                                                    "op": ">=", "n": 0}))


class TestRoundFive(unittest.TestCase):
    def test_an_agy_copy_names_exactly_one_effort(self):
        agy = llm.AgyCLI("gemini-4-neon-high-xhigh")
        self.assertEqual(RN.at_effort(agy, "medium").model, "gemini-4-neon-high-medium")

    def test_a_flagged_mismatch_needs_its_stop(self):
        opened = {"today": {"awake": ["Ash"], "effort": {}}}
        rows = {(1, 1): [{"seat": "Ash", "k": 1, "accepted": True, "status": "mismatch", "receipt": {"backend": "mock"}}]}
        with mock.patch.object(AU, "_check_receipt"), mock.patch.object(AU.W, "render"):
            with self.assertRaisesRegex(AU.AuditError, "without the stop"):
                AU._check_tries(1, opened, rows, [], "")
            AU._check_tries(1, opened, rows, [], "", stop_day=1)

    def test_a_try_the_runner_never_plays_is_refused(self):
        import sqlite3
        from contextlib import closing
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "run.sqlite"
            RN.play(path, ["S00", "S01"], 3, {s: B.Idle(s) for s in ["S00", "S01"]}, days=2, switches=FULL)
            with closing(sqlite3.connect(path)) as db, db:
                row = list(db.execute("SELECT * FROM attempts WHERE day = 1 LIMIT 1").fetchone())
                rec = json.loads(row[4])
                rec["dispatch_ref"] = "e" * 32
                row[1], row[4] = RN.MAX_TRIES + 1, json.dumps(rec)
                db.execute(f"INSERT INTO attempts VALUES ({', '.join('?' * len(row))})", row)
            with self.assertRaisesRegex(AU.AuditError, "never plays"):
                AU.audit(path)

    def test_a_settled_messages_tag_is_blinded(self):
        s = game()
        s["messages"]["m9"] = {"id": "m9", "from": "Ash", "day": 0, "text": "old", "broadcast": False, "to": ["Cedar"],
                               "due": 1, "delivery": {"Cedar": "shown"}, "waits": {"Cedar": 0}, "source": "policy",
                               "policy": "Ash/p1@1", "tag": {"kind": "request", "good": "bread", "number": 739}}
        blind, _ = AU._blinded(s, "Cedar")
        self.assertEqual((blind["messages"]["m9"]["tag"]["number"], blind["messages"]["m9"]["policy"]), (-987654, AU.SENTINEL))

    def test_bonus_and_refunds_follow_the_rules(self):
        snap = lambda b: {"seats": {"Ash": {"auto": {"balance": b, "bonus": 0}}}}
        row = {"opening": 0, "grant": 2, "received": 0, "bonus": 9, "spent": 2, "sent": 0, "lost": 0, "closing": 9,
               "effort": "medium"}
        with self.assertRaises(O.ExportError):                  # a bonus on an awake day
            O.compute_conserved(1, snap(0), snap(9), [{"type": "compute_changed", "seat": "Ash", "data": row}])
        ok = {**row, "bonus": 0, "closing": 0}
        failed = {"type": "wake_resolved", "seat": "Ash", "data": {"status": "failed"}}
        with self.assertRaises(O.ExportError):                  # a failed, paid wake with no refund
            O.compute_conserved(1, snap(0), snap(0), [{"type": "compute_changed", "seat": "Ash", "data": ok}, failed])

    def test_a_message_proof_is_a_whole_line(self):
        s = game()
        s, _ = day(s, {"Ash": {"messages": [{"to": "Birch", "text": "hello"}]}})
        opened = E.open_day(s)
        w = W.render(opened, "Birch")
        a, b = w.spans["message:m1"]
        data = w.prompt.encode("utf-8")
        w.prompt = (data[:a] + b"prefix " + data[a:]).decode("utf-8")
        w.spans = {k: ((x + 7, y + 7) if x >= a else (x, y)) for k, (x, y) in w.spans.items()}
        with self.assertRaisesRegex(AU.AuditError, "whole line"):
            AU._check_items(opened, "Birch", w)

    def test_trader_lines_do_not_depend_on_dict_order(self):
        v = {"id": "t1", "announce": 1, "open": 6, "close": 8, "price": {"bread": 6, "timber": 3},
             "quota": {"bread": 9, "timber": 9}, "sold": {"bread": 0, "timber": 0}}
        flipped = {**v, "price": {"timber": 3, "bread": 6}}
        self.assertEqual(W.trader_line(v, 2), W.trader_line(flipped, 2))


if __name__ == "__main__":
    unittest.main()
