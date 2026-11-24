"""Stages 3 and 4 and traders (docs/mechanics-stage3-4.md; reviews in docs/reviews/mechanics-draft1-*)."""

import copy
import tempfile
import unittest
from pathlib import Path

from eridu import automation as A
from eridu import bots as B
from eridu import engine as E
from eridu import rules as R
from eridu import runner as RN
from eridu import traders as T
from eridu.audit import audit

FULL = {"policies": 3, "policy_messages": True, "tags": True, "flags": True, "sleep": True, "compute": True,
        "transfers": True, "routing": True, "bank_bonus": 0, "traders": "waves"}
SEATS = ["Ash", "Birch", "Cedar"]


def game(switches=FULL, seats=SEATS, days=20):
    return E.new_state(seats, 5, days, switches)


def day(state, replies=None, shown=None):
    return E.play_day(state, replies or {}, shown)


def events_of(events, kind):
    return [e for e in events if e["type"] == kind]


class TestSwitches(unittest.TestCase):
    def test_dependencies_and_values_are_checked(self):
        for bad in ({"policy_messages": True, "policies": 3}, {"tags": True}, {"transfers": True},
                    {"routing": True, "compute": True}, {"traders": "maybe"}, {"policies": 4}, {"bank_bonus": 0.5}):
            with self.assertRaises(ValueError, msg=bad):
                E.new_state(SEATS, 1, 5, bad)
        with self.assertRaises(ValueError):
            E.new_state(SEATS, 1, 5, {"nonsense": True})

    def test_all_off_is_the_stage_1_game(self):
        a, _ = day(E.new_state(SEATS, 1, 5))
        b, _ = day(E.new_state(SEATS, 1, 5, {k: v for k, v in A.SWITCHES.items()}))
        self.assertEqual(a, b)


class TestSignals(unittest.TestCase):
    def test_limits_cycles_depth_and_listing_subscription(self):
        s = game()
        too_many = [{"id": f"s{i}", "kind": "coin", "op": ">", "n": 1} for i in range(A.MAX_SIGNALS + 1)]
        cycle = [{"id": "a", "kind": "all", "of": ["b", "c"]}, {"id": "b", "kind": "any", "of": ["a", "c"]},
                 {"id": "c", "kind": "coin", "op": ">", "n": 1}]
        deep = [{"id": "x", "kind": "coin", "op": ">", "n": 1}, {"id": "y", "kind": "coin", "op": "<", "n": 9},
                {"id": "d1", "kind": "all", "of": ["x", "y"]}, {"id": "d2", "kind": "all", "of": ["d1", "x"]},
                {"id": "d3", "kind": "all", "of": ["d2", "y"]}]
        unsubscribed = [{"id": "l", "kind": "listing", "seat": "Birch", "good": "bread", "op": ">", "n": 1}]
        for bad in (too_many, cycle, deep, unsubscribed):
            s2, _ = day(s, {"Ash": {"settings": {"signals": bad}}})
            self.assertEqual(s2["seat"]["Ash"]["auto"]["pending"], {}, bad[0]["id"])

    def test_signals_start_tomorrow_and_a_new_version_never_fakes_a_rise(self):
        s = game()
        sig = [{"id": "rich", "kind": "coin", "op": ">", "n": 0}]
        s, ev = day(s, {"Ash": {"settings": {"signals": sig}}})
        self.assertEqual(events_of(ev, "signal_evaluated"), [])
        s, ev = day(s)
        first = [e for e in events_of(ev, "signal_evaluated") if e["seat"] == "Ash"]
        self.assertEqual([(e["data"]["value"], e["data"]["rose"]) for e in first], [(True, False)])

    def test_edges_are_tracked_every_day_through_sleep(self):
        s = game()
        s, _ = day(s, {"Ash": {"settings": {"signals": [{"id": "low", "kind": "stock", "good": "bread", "op": "<",
                                                          "n": 5}]}, "sleep": {"until": 15}}})
        rises = []
        for _ in range(8):
            s["seat"]["Ash"]["stock"]["bread"] = 2 if s["day"] in (3, 4, 6) else 20
            s, ev = day(s)
            rises += [e["day"] for e in events_of(ev, "signal_evaluated") if e["seat"] == "Ash" and e["data"]["rose"]]
        self.assertEqual(rises, [4, 7])


class TestPolicies(unittest.TestCase):
    def setUp(self):
        self.s = game()
        self.s["seat"]["Ash"]["stock"]["bread"] = 100

    def arm(self, policies, signals=None):
        sig = signals or [{"id": "on", "kind": "coin", "op": ">=", "n": -1000}]
        self.s, _ = day(self.s, {"Ash": {"settings": {"signals": sig, "policies": policies}}})

    def test_policies_use_what_manual_actions_leave(self):
        self.arm([{"id": f"p{i}", "when": "on", "do": {"give": "Birch", "good": "bread", "qty": 1}} for i in range(4)])
        _, ev = day(self.s, {"Ash": {"actions": [["fly"], ["fly"], ["give", "Birch", "bread", 1]]}})
        fired = [e for e in events_of(ev, "policy_fired") if e["seat"] == "Ash"]
        self.assertEqual(len(fired), 1)
        _, ev = day(self.s, {})
        self.assertEqual(len([e for e in events_of(ev, "policy_fired") if e["seat"] == "Ash"]), 4)

    def test_the_daily_outflow_cap_is_40_reference_value(self):
        self.arm([{"id": "a", "when": "on", "do": {"give": "Birch", "good": "bread", "qty": 13}},
                  {"id": "b", "when": "on", "do": {"give": "Birch", "good": "bread", "qty": 1}}])
        _, ev = day(self.s)
        out = [(e["data"]["policy"], e["data"]["outcome"]) for e in events_of(ev, "policy_fired")]
        self.assertEqual(out, [("a", "applied"), ("b", "refused")])

    def test_a_request_is_filled_once_exactly_from_yesterdays_wake(self):
        self.arm([{"id": "f1", "when": "on", "do": {"fill": "request", "good": "bread", "max": 6}},
                  {"id": "f2", "when": "on", "do": {"fill": "request", "good": "bread", "max": 6}}])
        req = {"to": "Ash", "text": "please", "tag": {"kind": "request", "good": "bread", "number": 5}}
        self.s, _ = day(self.s, {"Birch": {"messages": [req, {**req, "tag": {**req["tag"], "number": 9}}]}})
        before = self.s["seat"]["Birch"]["stock"]["bread"]
        self.s, ev = day(self.s, shown={"Ash": {"messages": ["m1", "m2"]}})
        self.assertEqual(self.s["seat"]["Birch"]["stock"]["bread"] - before, 0 + 2)  # not shown before today
        self.s, ev = day(self.s)
        fills = [(e["data"]["policy"], e["data"]["outcome"]) for e in events_of(ev, "policy_fired")]
        self.assertEqual(fills, [("f1", "applied"), ("f2", "refused")])   # 5 once; 9 is over max

    def test_policy_messages_share_the_daily_cap_and_dedup(self):
        self.arm([{"id": f"s{i}", "when": "on", "do": {"send": "Birch", "tag": "request", "good": g, "number": 1}}
                  for i, g in enumerate(["bread", "bread", "cloth", "flax"])])
        _, ev = day(self.s, {"Ash": {"messages": [{"to": "Cedar", "text": "hi"}, {"to": "Cedar", "text": "yo"}]}})
        out = [e["data"]["outcome"] for e in events_of(ev, "policy_fired")]
        self.assertEqual(out, ["applied", "refused", "refused", "refused"])
        sent = [m for m in _["messages"].values() if m.get("source") == "policy"] if False else None


class TestFlags(unittest.TestCase):
    def test_vocabulary_atomic_and_four_at_most(self):
        s = game()
        for bad in ({"raise": ["my secret plan"]}, {"raise": ["busy"], "clear": ["busy"]},
                    {"raise": ["busy", "help", "ready", "need-bread", "have-cloth"]}):
            s2, _ = day(s, {"Ash": {"settings": {"flags": bad}}})
            self.assertEqual(s2["seat"]["Ash"]["auto"]["flag_pending"], {}, bad)
        s, _ = day(s, {"Ash": {"settings": {"flags": {"raise": ["need-bread"]}}}})
        s, ev = day(s)
        self.assertEqual([e["data"]["flag"] for e in events_of(ev, "flag_changed")], ["need-bread"])


class TestSleep(unittest.TestCase):
    def test_sleepers_are_not_called_but_their_policies_run(self):
        s = game()
        s["seat"]["Ash"]["stock"]["bread"] = 100
        s, _ = day(s, {"Ash": {"settings": {"signals": [{"id": "on", "kind": "coin", "op": ">=", "n": -99}],
                                            "policies": [{"id": "g", "when": "on",
                                                          "do": {"give": "Birch", "good": "bread", "qty": 1}}]},
                               "sleep": {"until": 6}}})
        opened = E.open_day(s)
        self.assertNotIn("Ash", opened["today"]["awake"])
        _, ev = E.resolve_day(opened, {})
        self.assertEqual(len(events_of(ev, "policy_fired")), 1)

    def test_wake_policy_by_a_message_sent_after_sleep_began(self):
        s = game()
        s, _ = day(s, {"Ash": {"settings": {"wake_policy": {"signals": [], "from": ["Birch"]}}, "sleep": {"until": 15}},
                       "Birch": {"messages": [{"to": "Ash", "text": "sent before the sleep"}]}})
        s, ev = day(s)
        self.assertEqual([e["data"]["woke"] for e in events_of(ev, "wake_gate")], [False])
        s, _ = day(s, {"Birch": {"messages": [{"to": "Ash", "text": "wake up"}]}})
        opened = E.open_day(s)
        self.assertIn("Ash", opened["today"]["awake"])

    def test_messages_to_a_sleeper_do_not_expire_while_it_sleeps(self):
        s = game()
        s, _ = day(s, {"Ash": {"sleep": {"until": 10}}, "Birch": {"messages": [{"to": "Ash", "text": "hold this"}]}})
        for _ in range(6):
            s, _ = day(s)
        self.assertEqual(s["messages"]["m1"]["delivery"]["Ash"], "queued")


class TestCompute(unittest.TestCase):
    def test_grant_prices_downgrade_and_cap(self):
        s = game()
        s, _ = day(s, {"Ash": {"effort": "high"}})
        opened = E.open_day(s)                                   # balance 0 + 2 - 2 (medium, day 1) + 2 = 2: high costs 4
        self.assertEqual(opened["today"]["effort"]["Ash"], "medium")
        a = opened["seat"]["Ash"]["auto"]
        self.assertLessEqual(a["balance"] + a["bonus"], A.BALANCE_CAP)

    def test_ledger_balances_every_day_and_transfers_use_fresh_grants_only(self):
        s = game(seats=["Ash", "Birch", "Cedar", "Dune", "Elm"])
        s, _ = day(s, {x: {"compute": {"give": {"Ash": 2}}} for x in ["Birch", "Cedar", "Dune", "Elm"]})
        s, ev = day(s)
        received = [e for e in events_of(ev, "compute_changed") if e["seat"] == "Ash"][0]["data"]["received"]
        self.assertLessEqual(received, A.INFLOW_CAP)
        for e in events_of(ev, "compute_changed"):
            t = e["data"]
            self.assertEqual(t["opening"] + t["grant"] + t["received"] + t["bonus"] - t["spent"] - t["sent"] - t["lost"],
                             t["closing"], e["seat"])
        for e in events_of(ev, "compute_changed"):
            if e["seat"] != "Ash":
                self.assertLessEqual(e["data"]["sent"], A.GRANT - A.EFFORT_PRICE["low"])

    def test_compute_never_changes_the_score(self):
        plain, rich = game(), game()
        for d in range(5):
            plain, _ = day(plain, {"Ash": {"effort": "low"}})
            rich, _ = day(rich, {"Ash": {"effort": "high"}, "Birch": {"compute": {"give": {"Ash": 1}}}})
        self.assertEqual(E.score(plain), E.score(rich))

    def test_a_failed_wake_gets_its_credits_back(self):
        s = game()
        opened = E.open_day(s)
        before = opened["seat"]["Ash"]["auto"]["balance"]
        after, ev = E.resolve_day(opened, {}, failed=["Ash"])
        self.assertEqual(after["seat"]["Ash"]["auto"]["balance"] - before, A.EFFORT_PRICE["medium"])


class TestTraders(unittest.TestCase):
    def test_the_schedule_is_independent_of_n_and_quotas_scale(self):
        for n in (3, 20, 50):
            w = T.schedule("9", 20, n, "waves")
            self.assertEqual([(v["open"], v["close"], v["price"]) for v in w.values()],
                             [(v["open"], v["close"], v["price"]) for v in T.schedule("9", 20, 3, "waves").values()])
            self.assertTrue(all(q == T.QUOTA_PER_SEAT * n for v in w.values() for q in v["quota"].values()))
            self.assertTrue(all(v["open"] - v["announce"] == T.NOTICE for v in w.values()))

    def test_a_sale_changes_the_score_by_qty_times_price_minus_reference(self):
        s = game(seats=SEATS)
        v = next(iter(s["traders"].values()))
        good, price = next(iter(v["price"].items()))
        while s["day"] < v["open"] - 1:
            s, _ = day(s)
        s["seat"]["Ash"]["stock"][good] += 10
        base, _ = day(copy.deepcopy(s))
        sold, ev = day(s, {"Ash": {"actions": [["sell", v["id"], good, 4]]}})
        self.assertEqual(E.score(sold) - E.score(base), 4 * (price - R.PRICE[good]))

    def test_flat_matches_waves_per_good(self):
        w, f = T.schedule("4", 20, 6, "waves"), T.schedule("4", 20, 6, "flat")["t0"]
        totals = {}
        for v in w.values():
            for g, q in v["quota"].items():
                totals[g] = totals.get(g, 0) + q
        self.assertEqual(f["quota"], totals)
        self.assertEqual(T.available(f, next(iter(totals)), f["close"]), next(iter(totals.values())))


class TestRunnerWithSleep(unittest.TestCase):
    def test_sleepers_are_not_failures_and_an_all_sleep_day_commits_without_calls(self):
        class Sleepy(B.Idle):
            def decide(self, state):
                return {"sleep": {"until": 5}} if state["day"] == 1 else {}

        names = ["Ash", "Birch", "Cedar"]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "run.sqlite"
            RN.play(path, names, 1, {s: Sleepy(s) for s in names}, days=6, switches={"sleep": True, "policies": 1})
            report = audit(path)
            import sqlite3
            from contextlib import closing
            with closing(sqlite3.connect(path)) as db:
                calls = dict(db.execute("SELECT day, COUNT(*) FROM attempts GROUP BY day").fetchall())
        self.assertEqual(report["days"], 6)
        self.assertNotIn(3, calls)
        self.assertEqual(calls[1], 3)


if __name__ == "__main__":
    unittest.main()
