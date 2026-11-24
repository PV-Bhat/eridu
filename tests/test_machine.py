"""E10 M2: tests for the typed prefix-list JSON policy language (eridu/machine.py)."""

import sys
import unittest

from eridu import automation as A
from eridu import engine as E
from eridu import machine as M
from eridu import rules as R
from eridu import traders as T

SEATS = [f"Agent-{i}" for i in range(1, 6)]
SW = {**A.SWITCHES, "policies": 3, "policy_messages": True, "tags": True, "flags": True, "sleep": True,
      "compute": True, "transfers": True, "routing": True, "traders": "waves", "thrift": True, "value_first": True}


def make_opened(switches=SW, days=20, seed=1):
    s = E.new_state(SEATS, seed, days=days, switches=switches)
    return E.open_day(s)


def run(expr, state, seat="Agent-1", **ctx_kw):
    M.validate_expr(expr, state.get("switches"))
    ctx = M.EvalContext(state, seat, **ctx_kw)
    return M.evaluate(expr, ctx), ctx


class TestValidation(unittest.TestCase):
    def test_valid_literals_and_expressions(self):
        for expr in (0, -42, True, False, "bread", None,
                     ["+", 1, 2, 3], ["-", 5], ["-", 5, 2],
                     ["and", True, ["not", False]],
                     ["if", [">", ["stock", "bread"], 5], 10, 0],
                     ["first_seat", ["flag", ["this_seat"], "need-cloth"]]):
            self.assertGreaterEqual(M.validate_expr(expr), 1)

    def test_rejects_bad_types_ops_arities_and_literals(self):
        bad = [
            1.5,
            {"op": "+"},
            [],
            [123],
            ["unknown_op", 1],
            ["+", 1],
            ["not", True, False],
            ["if", True, 1],
            ["day", 1],
            ["this_seat"],                              # outside seat loop
            ["stock", "unobtanium"],
            ["flag", "Agent-1", "not-a-flag"],
            ["inbox", "bogus_tag", "bread"],
            ["count", "skyscraper"],
            M.INT_BOUND + 1,
            -M.INT_BOUND - 1,
        ]
        for expr in bad:
            with self.assertRaises(M.InvalidExpr, msg=expr):
                M.validate_expr(expr)

    def test_deep_nesting_validates_and_evaluates_iteratively_without_recursion_error(self):
        # Deeper than Python's recursion limit!
        depth = sys.getrecursionlimit() + 300
        expr = 1
        for _ in range(depth):
            expr = ["not", expr] if False else ["+", expr, 1]
        # 3 nodes per level -> exceeds default budget, pass larger budget to prove iterative safety
        total = M.validate_expr(expr, max_nodes=depth * 4)
        self.assertEqual(total, depth * 2 + 1)
        state = make_opened()
        val, ctx = M.evaluate(expr, M.EvalContext(state, "Agent-1", budget=depth * 4)), None
        self.assertEqual(val, depth + 1)

    def test_signal_references_extract_literal_owners_and_this_seat(self):
        expr = ["and", ["sig", "ready"], ["prev", "Agent-2/s1"], ["rose", "Agent-3", "alert"],
                ["count_seats", ["sig_exists", ["this_seat"], "ready"]]]
        refs = M.signal_references(expr, "Agent-1")
        self.assertEqual(refs, [["Agent-1", "ready"], ["Agent-2", "s1"], ["Agent-3", "alert"], [None, "ready"]])


class TestArithmeticAndLogic(unittest.TestCase):
    def setUp(self):
        self.state = make_opened()

    def test_arithmetic_ops_and_bounds(self):
        self.assertEqual(run(["+", 2, 3, 4], self.state)[0], 9)
        self.assertEqual(run(["-", 10, 3], self.state)[0], 7)
        self.assertEqual(run(["-", 5], self.state)[0], -5)
        self.assertEqual(run(["*", 2, 3, 4], self.state)[0], 24)
        self.assertEqual(run(["//", 7, 2], self.state)[0], 3)
        self.assertEqual(run(["%", 7, 2], self.state)[0], 1)
        self.assertEqual(run(["min", 5, 2, 9], self.state)[0], 2)
        self.assertEqual(run(["max", 5, 2, 9], self.state)[0], 9)
        self.assertEqual(run(["abs", -8], self.state)[0], 8)
        self.assertEqual(run(["clamp", 15, 0, 10], self.state)[0], 10)
        self.assertEqual(run(["clamp", -3, 0, 10], self.state)[0], 0)

    def test_division_by_zero_and_overflow_raise_eval_error(self):
        for expr in (["//", 1, 0], ["%", 1, 0], ["*", M.INT_BOUND, 2], ["+", M.INT_BOUND, 1],
                     ["clamp", 5, 10, 2]):
            with self.assertRaises(M.EvalError, msg=expr):
                run(expr, self.state)

    def test_strict_equality_and_short_circuiting(self):
        self.assertFalse(run(["==", True, 1], self.state)[0])
        self.assertTrue(run(["!=", True, 1], self.state)[0])
        self.assertTrue(run(["==", None, None], self.state)[0])
        # short-circuit avoids division by zero!
        self.assertFalse(run(["and", False, ["==", ["//", 1, 0], 0]], self.state)[0])
        self.assertTrue(run(["or", True, ["==", ["//", 1, 0], 0]], self.state)[0])
        self.assertEqual(run(["if", True, 42, ["//", 1, 0]], self.state)[0], 42)
        self.assertEqual(run(["default", 7, ["//", 1, 0]], self.state)[0], 7)
        self.assertEqual(run(["default", None, 9], self.state)[0], 9)

    def test_budget_enforcement(self):
        expr = ["+", 1, ["+", 2, ["+", 3, 4]]]
        with self.assertRaises(M.BudgetExceeded):
            run(expr, self.state, budget=4)

    def test_missing_signal_uses_kleene_three_valued_logic(self):
        def reader(owner, name, mode, ctx):
            if mode == "exists":
                return name == "ok"
            if name == "ok":
                return True
            return M.MISSING

        self.assertTrue(run(["sig_exists", "ok"], self.state, read_signal=reader)[0])
        self.assertFalse(run(["sig_exists", "gone"], self.state, read_signal=reader)[0])
        self.assertFalse(run(["exists", ["sig", "gone"]], self.state, read_signal=reader)[0])
        self.assertIs(run(["not", ["sig", "gone"]], self.state, read_signal=reader)[0], M.MISSING)
        self.assertIs(run(["and", True, ["sig", "gone"]], self.state, read_signal=reader)[0], M.MISSING)
        self.assertFalse(run(["and", False, ["sig", "gone"]], self.state, read_signal=reader)[0])
        self.assertTrue(run(["or", True, ["sig", "gone"]], self.state, read_signal=reader)[0])
        self.assertIs(run(["or", False, ["sig", "gone"]], self.state, read_signal=reader)[0], M.MISSING)
        self.assertEqual(run(["default", ["sig", "gone"], False], self.state, read_signal=reader)[0], False)
        self.assertFalse(run(["rose", "gone"], self.state, read_signal=reader)[0])


class TestStateReadsAndSelectors(unittest.TestCase):
    def setUp(self):
        self.state = make_opened()

    def test_own_state_and_settlement_reads(self):
        self.assertEqual(run(["day"], self.state)[0], 1)
        self.assertEqual(run(["days"], self.state)[0], 20)
        self.assertEqual(run(["days_left"], self.state)[0], 19)
        self.assertEqual(run(["me"], self.state, seat="Agent-3")[0], "Agent-3")
        self.assertEqual(run(["seat_count"], self.state)[0], 5)
        self.assertEqual(run(["stock", "bread"], self.state)[0], R.START_STOCK["bread"])
        self.assertEqual(run(["coin"], self.state)[0], R.START_COIN + 2)     # day 1 open pays 2 tax from two L1 houses
        self.assertEqual(run(["workers"], self.state)[0], 4)
        self.assertEqual(run(["building_slots"], self.state)[0], 4)          # farm L1 (2) + bakery L1 (2)
        self.assertEqual(run(["free_workers"], self.state)[0], 0)
        self.assertEqual(run(["house_need", "bread"], self.state)[0], 2)
        self.assertEqual(run(["count", "house"], self.state)[0], 2)
        self.assertEqual(run(["count", "house", 1], self.state)[0], 2)
        self.assertEqual(run(["count", "house", 2], self.state)[0], 0)
        self.assertEqual(run(["pending", "house"], self.state)[0], 0)
        self.assertTrue(run(["can_afford", "house"], self.state)[0])
        self.assertFalse(run(["can_afford", "house"], self.state, reserves={"timber": 19})[0])
        self.assertEqual(run(["settlement", "bread"], self.state)[0], 5 * R.START_STOCK["bread"])
        self.assertEqual(run(["shortage"], self.state)[0], 0)

    def test_orders_listings_traders_and_premium_pricing(self):
        # Day 1 has open deliverable orders opened on day 0
        oid = run(["first_order", "bread"], self.state)[0]
        self.assertEqual(oid, "o1")
        self.assertEqual(run(["order_needs", oid, "bread"], self.state)[0], R.ORDER_BASKET["bread"])
        self.assertEqual(run(["order_deadline", oid], self.state)[0], R.ORDER_WINDOW)

        # Listings
        self.state["seat"]["Agent-2"]["listings"]["bread"] = {"remaining": 8, "keep": 4}  # avail min(8, 10-4)=6
        self.state["seat"]["Agent-3"]["listings"]["bread"] = {"remaining": 9, "keep": 1}  # avail min(9, 10-1)=9
        self.assertEqual(run(["listing", "Agent-2", "bread"], self.state)[0], 6)
        self.assertEqual(run(["best_listing", "bread"], self.state)[0], "Agent-3")
        self.assertEqual(run(["listing_avail", "bread"], self.state)[0], 15)

        # Flat trader with premium units: effective price includes +1 while sold < premium
        flat_state = make_opened({**SW, "traders": "flat"})
        v = flat_state["traders"]["t0"]
        flat_state["day"] = v["close"]
        good = next(g for g, p in v["premium"].items() if p > 0) if any(v["premium"].values()) else next(iter(v["price"]))
        v["premium"][good] = 2
        v["sold"][good] = 1
        self.assertEqual(run(["best_trader", good], flat_state)[0], "t0")
        self.assertEqual(run(["trader_price", good], flat_state)[0], v["price"][good] + 1)
        v["sold"][good] = 2
        self.assertEqual(run(["trader_price", good], flat_state)[0], v["price"][good])

    def test_messages_requests_and_owner_example_condition(self):
        # Owner's example: "if a trader is here and Agent-4 has asked for cloth"
        s = self.state
        # Open first trader visit manually on current day
        v = next(iter(s["traders"].values()))
        s["day"] = v["open"]
        s["messages"]["m1"] = {
            "id": "m1", "from": "Agent-4", "day": s["day"] - 1, "text": "need cloth",
            "broadcast": False, "to": ["Agent-1"], "due": s["day"], "source": "manual",
            "delivery": {"Agent-1": "queued"}, "waits": {"Agent-1": 0},
            "tag": {"kind": "request", "good": "cloth", "number": 6},
        }
        owner_cond = ["and", ["trader_open"], ["has_request", "Agent-4", "cloth"]]
        self.assertTrue(run(owner_cond, s, seat="Agent-1")[0])
        self.assertEqual(run(["request_qty", "Agent-4", "cloth"], s, seat="Agent-1")[0], 6)
        self.assertEqual(run(["request_from", "cloth"], s, seat="Agent-1")[0], "Agent-4")
        self.assertEqual(run(["inbox", "request", "cloth"], s, seat="Agent-1")[0], 1)
        # Once filled, no longer counts as unfilled request
        s["messages"]["m1"]["filled"] = True
        self.assertFalse(run(owner_cond, s, seat="Agent-1")[0])
        self.assertEqual(run(["request_qty", "Agent-4", "cloth"], s, seat="Agent-1")[0], 0)

    def test_seat_selectors_and_flags(self):
        s = self.state
        s["seat"]["Agent-2"]["auto"]["flags"]["need-bread"] = {"raised": True, "version": 1}
        s["seat"]["Agent-4"]["auto"]["flags"]["need-bread"] = {"raised": True, "version": 1}
        self.assertEqual(run(["first_seat", ["flag", ["this_seat"], "need-bread"]], s)[0], "Agent-2")
        self.assertEqual(run(["count_seats", ["flag", ["this_seat"], "need-bread"]], s)[0], 2)
        self.assertEqual(run(["first_seat", ["and", ["!=", ["this_seat"], "Agent-2"],
                                             ["flag", ["this_seat"], "need-bread"]]], s)[0], "Agent-4")
        self.assertIsNone(run(["first_seat", ["flag", ["this_seat"], "help"]], s)[0])


if __name__ == "__main__":
    unittest.main()
