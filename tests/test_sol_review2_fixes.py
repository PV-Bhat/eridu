"""Regression tests for Sol's second review (docs/reviews/e10-build-sol-2.md): the ten new findings and the original
findings it marked as partly fixed or untested."""

import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from eridu import bots as B
from eridu import engine as E
from eridu import machine as M
from eridu import observer as O
from eridu import rules as R
from eridu import runner as RN
from eridu import wake as W
from eridu.audit import audit
from tools.run_game import PRESETS

SEATS = [f"Agent-{i}" for i in range(1, 5)]
SW_M = dict(PRESETS["machines"])
META = {"model_ids": ["bot"], "model_source": "requested"}


def game(switches=SW_M, days=12, seed=5):
    return E.new_state(SEATS, seed, days=days, switches=switches)


def play_day(state, replies=None):
    return E.play_day(state, replies or {})


def sig_of(state, seat, name):
    return M.resolve_signal(state, seat, name)[1]


def written(events, seat, name):
    return [e["data"]["new_value"] for e in events
            if e["type"] == "signal_written" and e["seat"] == seat and e["data"]["name"] == name]


def big_sum(n):
    """An expression of n + 1 nodes whose value is n."""
    return ["+"] + [1] * n


class TestBudgetAndContext(unittest.TestCase):
    def test_new1_dynamic_chains_share_one_seat_meter_and_never_exceed_the_allowance(self):
        """New #1: dynamically chained signals on one seat may not get fresh allowances."""
        s = game()
        budget = M.seat_node_budget(s)
        self.assertEqual(budget, 32_500)
        big = big_sum(15_000)
        s, _ = play_day(s, {"Agent-1": {"settings": {"machine": {"signals": {"set": [
            {"name": "a", "kind": "computed", "expr": ["+", ["if", True, ["sig", "b"], ["sig", "b"]], big]},
            {"name": "b", "kind": "computed", "expr": ["+", ["if", True, ["sig", "c"], ["sig", "c"]], big]},
            {"name": "c", "kind": "computed", "expr": big},
        ]}}}}})
        s, ev = play_day(s)
        m = s["seat"]["Agent-1"]["auto"]["machine"]
        self.assertLessEqual(m["nodes_used"], budget)
        self.assertTrue(m["budget_hit"])
        self.assertEqual(sig_of(s, "Agent-1", "c")["value"], 15_000)
        self.assertEqual(sig_of(s, "Agent-1", "b")["value"], 30_000)          # the dynamic read is same-day
        self.assertTrue(sig_of(s, "Agent-1", "a")["broken"])                   # over the allowance: not computed
        spent = sum(e["data"]["eval_nodes"] for e in ev
                    if e["type"] == "signal_evaluated" and e["seat"] == "Agent-1")
        self.assertLessEqual(spent, budget)

    def test_new2_failed_nested_signal_restores_the_selector_binding(self):
        """New #2a: a nested signal failing inside its own count_seats must not leak its candidate."""
        s = game()
        s, _ = play_day(s, {
            "Agent-2": {"settings": {"machine": {"signals": {"set": [{
                "name": "bad", "kind": "computed",
                "expr": ["count_seats", ["==", ["//", 1, ["if", ["==", ["this_seat"], "Agent-4"], 0, 1]], 1]],
            }]}}}},
            "Agent-1": {"settings": {"machine": {
                "signals": {"set": [{"name": "seen", "kind": "counter", "initial": -1}]},
                "rules": {"set": [{"name": "count", "when": True, "do": [["set_signal", "seen", [
                    "count_seats", ["default", ["sig", "Agent-2/bad"], ["==", ["this_seat"], "Agent-4"]]]]]}]},
            }}},
        })
        s, ev = play_day(s)
        self.assertEqual(written(ev, "Agent-1", "seen"), [1])

    def test_new2_live_signal_reads_its_owners_remaining_actions(self):
        """New #2b: Agent-1 reading Agent-2's ["actions_left"] signal sees Agent-2's actions, not its own."""
        s = game()
        s, _ = play_day(s, {
            "Agent-2": {"settings": {"machine": {"signals": {"set": [
                {"name": "acts", "kind": "computed", "expr": ["actions_left"]}]}}}},
            "Agent-1": {"settings": {"machine": {
                "signals": {"set": [{"name": "seen_acts", "kind": "counter", "initial": -1}]},
                "rules": {"set": [{"name": "peek", "when": True,
                                   "do": [["set_signal", "seen_acts", ["sig", "Agent-2/acts"]]]}]},
            }}},
        })
        s, ev = play_day(s, {"Agent-2": {"actions": [["build", "no such building"]] * R.ACTIONS_PER_DAY}})
        self.assertEqual(written(ev, "Agent-1", "seen_acts"), [0])


class TestOneCycleRule(unittest.TestCase):
    def _dynamic_cycle(self, order):
        defs = {
            "a": {"name": "a", "kind": "computed", "initial": 0,
                  "expr": ["+", ["if", True, ["sig", "b"], ["sig", "b"]], 1]},
            "b": {"name": "b", "kind": "computed", "initial": 0,
                  "expr": ["+", ["if", True, ["sig", "a"], ["sig", "a"]], 10]},
        }
        s = game()
        s, _ = play_day(s, {"Agent-1": {"settings": {"machine": {"signals": {"set": [defs[k] for k in order]}}}}})
        s, _ = play_day(s)
        first = (sig_of(s, "Agent-1", "a")["value"], sig_of(s, "Agent-1", "b")["value"])
        s, _ = play_day(s)
        second = (sig_of(s, "Agent-1", "a")["value"], sig_of(s, "Agent-1", "b")["value"])
        return first, second

    def test_new3_dynamic_cycle_follows_the_cycle_rule_in_any_definition_order(self):
        """New #3a: a reads b and b reads a through `if`: (1, 10) then (11, 11), whatever the definition order."""
        self.assertEqual(self._dynamic_cycle(["a", "b"]), ((1, 10), (11, 11)))
        self.assertEqual(self._dynamic_cycle(["b", "a"]), ((1, 10), (11, 11)))

    def test_new3_rose_inside_a_cycle_reads_the_same_in_the_morning_and_in_policies(self):
        """New #3b: a static cycle whose internal edge uses `rose`: policies read the morning's value every day."""
        s = game(days=12)
        s, _ = play_day(s, {"Agent-1": {"settings": {"machine": {
            "signals": {"set": [
                {"name": "a", "kind": "computed", "expr": ["rose", "b"]},
                {"name": "b", "kind": "computed",
                 "expr": ["and", ["not", ["prev", "b"]], ["or", ["sig", "a"], True]]},
                {"name": "seen_a", "kind": "latch"},
            ]},
            "rules": {"set": [{"name": "watch", "when": True, "do": [["set_signal", "seen_a", ["sig", "a"]]]}]},
        }}}})
        diverged = False
        for _ in range(7):
            s, ev = play_day(s)
            morning_a = next(e["data"]["value"] for e in ev
                             if e["type"] == "signal_evaluated" and e["data"]["name"] == "a")
            self.assertEqual(written(ev, "Agent-1", "seen_a"), [morning_a])
            diverged |= sig_of(s, "Agent-1", "b")["rose"] != morning_a
        self.assertTrue(diverged)            # some day today's rose differs from the cycle value: the test bites

    def test_original5_this_seat_reference_is_same_day_without_a_cycle(self):
        """Original #5: a reference chosen through this_seat reads today's value (no lag)."""
        s = game()
        replies = {seat: {"settings": {"machine": {"signals": {"set": [
            {"name": "need", "kind": "computed", "expr": [">=", ["day"], 3]}]}}}} for seat in SEATS[1:]}
        replies["Agent-1"] = {"settings": {"machine": {"signals": {"set": [{
            "name": "count", "kind": "computed",
            "expr": ["count_seats", ["default", ["sig", ["this_seat"], "need"], False]]}]}}}}
        s, _ = play_day(s, replies)
        s, _ = play_day(s)
        self.assertEqual(sig_of(s, "Agent-1", "count")["value"], 0)           # day 2: no seat needs yet
        s, ev = play_day(s)
        self.assertEqual(sig_of(s, "Agent-1", "count")["value"], 3)           # day 3: same-day, not yesterday's 0
        reads = next(e["data"]["reads"] for e in ev
                     if e["type"] == "signal_evaluated" and e["data"]["name"] == "count")
        self.assertFalse(any(r.get("mode") == "cycle_prev" for r in reads))


class TestMessagesAndCompute(unittest.TestCase):
    def test_new6_tagged_sends_share_the_daily_message_quota(self):
        """New #6 / original #13: manual messages, tagged sends and tells share one daily quota of 3."""
        s = game()
        rules = [{"name": f"send{i}", "when": True, "do": [["send", "Agent-3", "offer", "bread", 1]]} for i in range(6)]
        rules.append({"name": "tell", "when": True, "do": [["tell", "Agent-3", "hello"]]})
        s, _ = play_day(s, {"Agent-1": {"settings": {"machine": {"rules": {"set": rules}}}}})
        s, _ = play_day(s, {"Agent-1": {"messages": [{"to": "Agent-2", "text": f"hi {i}"} for i in range(3)]}})
        self.assertEqual(sum(1 for m in s["messages"].values() if m["from"] == "Agent-1" and m["day"] == 2), 3)
        s, ev = play_day(s)                                    # no manual messages: policies get the 3
        self.assertEqual(sum(1 for m in s["messages"].values() if m["from"] == "Agent-1" and m["day"] == 3), 3)

    def test_original18_machine_and_legacy_compute_policies_move_past_the_goods_limit(self):
        """Original #18: under value_first, compute policies are bounded by the balance, not by R.MAX_QTY."""
        big = R.MAX_QTY + 10
        s = game()
        s["seat"]["Agent-1"]["auto"]["balance"] = big + 50
        s, _ = play_day(s, {"Agent-1": {"settings": {"machine": {"rules": {"set": [
            {"name": "fund", "when": True, "do": [["compute", "Agent-3", big]]}]}}}}})
        s, _ = play_day(s)
        s, ev = play_day(s)
        moves = [e["data"] for e in ev if e["type"] == "compute_transfer" and e["seat"] == "Agent-1"]
        self.assertEqual(moves[0]["moved"], big)

        legacy = game({**SW_M, "machines": False})
        legacy["seat"]["Agent-1"]["auto"]["balance"] = big + 50
        legacy, _ = play_day(legacy, {"Agent-1": {"settings": {
            "signals": [{"id": "on", "kind": "coin", "op": ">=", "n": 0}],
            "policies": [{"id": "fund", "when": "on", "do": {"compute": "Agent-3", "credits": big}}]}}})
        legacy, _ = play_day(legacy)
        legacy, ev = play_day(legacy)
        moves = [e["data"] for e in ev if e["type"] == "compute_transfer" and e["seat"] == "Agent-1"]
        self.assertEqual(moves[0]["moved"], big)

    def test_new5_lookups_settle_before_the_refund(self):
        """New #5 / original #9: a failed wake's refund never pays for a lookup, and the refund's cap room comes after
        the lookup charge."""
        capped = {**SW_M, "value_first": False}
        three = {"steps": 1, "targets": [["Agent-2", "Agent-3", "Agent-4"]]}         # 2 free + 1 paid
        opened = E.open_day(game(capped))
        opened["today"]["effort"]["Agent-1"] = "medium"
        opened["seat"]["Agent-1"]["auto"]["balance"], opened["seat"]["Agent-1"]["auto"]["bonus"] = 0, 0
        with self.assertRaises(ValueError):                  # 0 after effort: the refund may not fund the lookup
            E.resolve_day(opened, {}, failed=["Agent-1"], lookups={"Agent-1": three})

        opened = E.open_day(game(capped))
        opened["today"]["effort"]["Agent-1"] = "medium"
        opened["seat"]["Agent-1"]["auto"]["balance"], opened["seat"]["Agent-1"]["auto"]["bonus"] = 8, 0
        state, ev = E.resolve_day(opened, {}, failed=["Agent-1"], lookups={"Agent-1": three})
        refund = next(e["data"] for e in ev if e["type"] == "compute_refund" and e["seat"] == "Agent-1")
        self.assertEqual((refund["credits"], refund["lost"]), (1, 1))            # room 8 - 7 = 1 after the lookup
        self.assertEqual(state["seat"]["Agent-1"]["auto"]["balance"], 8)         # not 7

    def test_new9_engine_refuses_unknown_or_own_seat_lookup_targets(self):
        opened = E.open_day(game())
        for bad in ([["Nobody"]], [["Agent-1"]], [[]]):
            with self.assertRaises(ValueError, msg=bad):
                E.resolve_day(opened, {}, lookups={"Agent-1": {"steps": 1, "targets": bad}})


class LookupEdgeBot(B.Bot):
    """Agent-1: day 2 reads two real seats and a misspelled one (free); day 4 sends an empty read; day 5 reads only
    an unknown seat; day 6 reads three seats with 0 credits (refused for credits)."""

    def __init__(self, seat):
        super().__init__(seat)
        self.calls, self.prompts = {}, {}

    def __call__(self, system, prompt, keys=None):
        day = self.state["day"]
        self.calls[day] = self.calls.get(day, 0) + 1
        self.prompts.setdefault(day, []).append(prompt)
        if self.seat == "Agent-2" and day == 1:
            return {"settings": {"machine": {"signals": {"set": [
                {"name": "ready", "kind": "latch", "initial": True}]}}}}, META
        if self.seat != "Agent-1":
            return {}, META
        if day == 2 and self.calls[day] == 1:
            return {"read": ["Agent-2", "Agent-3", "Agnet-9"]}, META
        if day == 4:
            return {"read": []}, META
        if day == 5:
            return {"read": ["Nobody"]}, META
        if day == 6:
            return {"read": ["Agent-2", "Agent-3", "Agent-4"]}, META
        return {}, META


class TestLookupEdges(unittest.TestCase):
    def test_new9_unknown_seats_are_free_and_refusals_say_why(self):
        """New #9 / original #14: unknown names are never priced; bad targets and missing credits are reported apart."""
        with tempfile.TemporaryDirectory() as tmp:
            path, out = Path(tmp) / "g" / "run.sqlite", Path(tmp) / "export"
            path.parent.mkdir()
            backends = {s: LookupEdgeBot(s) for s in SEATS}
            final = RN.play(path, SEATS, 2, backends, days=6, switches=SW_M)
            audit(path)
            O.export(path, out)

            def events(d):
                return [json.loads(x) for x in (out / "observer" / "events" / f"day-{d:03d}.jsonl")
                        .read_text(encoding="utf-8").splitlines()]
            lk2 = [e["data"] for e in events(2) if e["type"] == "compute_lookup"]
            self.assertEqual(lk2, [{"steps": 1, "credits": 0, "targets": [["Agent-2", "Agent-3"]]}])
            self.assertIn("unknown seat 'Agnet-9'", backends["Agent-1"].prompts[2][1])
            self.assertFalse([e for e in events(6) if e["type"] == "compute_lookup"])
            logs = [x["text"] for x in final["log"]["Agent-1"]]
            self.assertTrue(any(x.startswith("refused lookup: not enough compute credits") for x in logs))
            bad = [x for x in logs if x.startswith('refused lookup: "read" must list')]
            self.assertEqual(bad, ['refused lookup: "read" must list one or more other seats by name (got [])',
                                   'refused lookup: "read" must list one or more other seats by name (got ["Nobody"])'])


class TestRunnerOutcomes(unittest.TestCase):
    def _attempt(self, db, seat, k, accepted, reply):
        receipt = json.dumps({"dispatch_ref": f"{seat}-{k}"})
        db.execute("INSERT INTO attempts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                   (1, 1, seat, k, receipt, "p", "{}", "{}", reply, accepted, ""))

    def test_new8_interrupted_tries_and_streaks_use_one_terminal_outcome(self):
        """New #8: a proved lookup request followed by a failed call, or with no further row, is an unfinished wake
        for both the interruption record and the streak; a finished reply is not."""
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "run.sqlite"
            with RN.closing(RN._db(path)) as db, db:
                self._attempt(db, "Agent-1", 1, 1, '{"read": ["Agent-2"]}')
                self._attempt(db, "Agent-1", 2, 0, None)                      # the result call failed
                self._attempt(db, "Agent-2", 1, 1, '{"read": ["Agent-3"]}')  # stopped before the result call
                self._attempt(db, "Agent-3", 1, 1, '{"actions": []}')        # finished
            RN._close_interrupted(path, 1)
            with RN.closing(sqlite3.connect(path)) as db:
                failed = json.loads(db.execute("SELECT failed FROM aborted WHERE day = 1 AND try = 1").fetchone()[0])
            streak = RN._streaks(path, 1)
            self.assertEqual(failed, ["Agent-1", "Agent-2"])
            self.assertEqual((streak["Agent-1"], streak["Agent-2"], streak.get("Agent-3", 0)), (1, 1, 0))


class FailTwoSeatsBot(B.Bot):
    """Agent-3 and Agent-4 fail every call of day 2's first try, so that try aborts; the second try commits."""

    def __init__(self, seat):
        super().__init__(seat)
        self.calls = {}

    def __call__(self, system, prompt, keys=None):
        day = self.state["day"]
        self.calls[day] = self.calls.get(day, 0) + 1
        if day == 2 and self.seat in ("Agent-3", "Agent-4") and self.calls[day] <= RN.MAX_ATTEMPTS:
            return None, {"error": "injected", "returncode": 1}
        return {}, META


class TestAbortedTryProofs(unittest.TestCase):
    def test_original2_aborted_try_export_carries_item_proofs(self):
        """Original #2: every proved call of an aborted try has its item proofs in the public export."""
        with tempfile.TemporaryDirectory() as tmp:
            path, out = Path(tmp) / "g" / "run.sqlite", Path(tmp) / "export"
            path.parent.mkdir()
            RN.play(path, SEATS, 4, {s: FailTwoSeatsBot(s) for s in SEATS}, days=3, switches=SW_M)
            audit(path)
            O.export(path, out)
            rows = [json.loads(x) for x in (out / "observer" / "events" / "aborted" / "day-002-try-1.jsonl")
                    .read_text(encoding="utf-8").splitlines()]
            accepted = {r["data"]["attempt"] for r in rows if r["type"] == "attempt_recorded" and r["data"]["accepted"]}
            proved = {r["data"]["attempt"] for r in rows if r["type"] == "channel_delivery_checked"}
            self.assertTrue(accepted)
            self.assertEqual(proved, accepted)


class TestWakeNodeNumbers(unittest.TestCase):
    def test_original15_wake_shows_the_real_node_numbers(self):
        s = game()
        s, _ = play_day(s, {"Agent-1": {"settings": {"machine": {
            "signals": {"set": [{"name": "x", "kind": "computed", "expr": big_sum(40)}]},
            "rules": {"set": [{"name": "r", "when": [">", ["sig", "x"], 0], "do": [["list", "bread", 1, 5]]}]},
        }}}})
        s, _ = play_day(s)
        opened = E.open_day(s)
        m = opened["seat"]["Agent-1"]["auto"]["machine"]
        self.assertGreater(m["nodes_used_yesterday"], 41)                      # the signal plus the rule
        self.assertEqual(m["nodes_used"], 42)                                  # expression plus its graph node
        prompt = W.render(opened, "Agent-1", []).prompt
        self.assertIn(f"nodes used yesterday: {m['nodes_used_yesterday']}/{M.seat_node_budget(opened)}; "
                      f"morning today: 42", prompt)


if __name__ == "__main__":
    unittest.main()
