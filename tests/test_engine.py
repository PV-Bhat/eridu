"""The stage 1 engine against docs/economy-spec.md (section 11)."""

import copy
import random
import unittest
from collections import Counter

from eridu import engine as E
from eridu import rules as R

SEATS = ["Ash", "Birch", "Cedar"]


def fresh(seats=SEATS, seed=7, days=R.DAYS):
    return E.new_state(seats, seed, days)


def idle(state):
    return {s: None for s in state["seats"]}


def turn(state, seat, reply):
    """Apply one reply to the opening snapshot of the next day, alone. Returns (state after the turn, Day)."""
    opened = E.open_day(state)
    opened.pop("today")
    d = E.Day(opened)
    E.apply_reply(d, seat, reply, 0)
    return opened, d


def holdings(state):
    """{seat: {good: stock}}, {seat: {good: escrow}}, {seat: coin - debt}"""
    stock = {s: dict(state["seat"][s]["stock"]) for s in state["seats"]}
    escrow = {s: E.escrow_of(state, s) for s in state["seats"]}
    money = {s: state["seat"][s]["coin"] - state["seat"][s]["debt"] for s in state["seats"]}
    return stock, escrow, money


def fuzz_reply(rng, state, seat):
    others = [s for s in state["seats"] if s != seat]
    goods = list(R.TRADABLE)
    mine = [b for b in state["buildings"].values() if b["owner"] == seat]
    acts = []
    for _ in range(rng.randint(0, 6)):
        pick = rng.random()
        if pick < 0.2:
            acts.append(["build", rng.choice(R.TYPES)])
        elif pick < 0.35 and mine:
            acts.append(["upgrade", rng.choice(mine)["id"]])
        elif pick < 0.4 and mine:
            acts.append(["demolish", rng.choice(mine)["id"]])
        elif pick < 0.55:
            acts.append(["give", rng.choice(others), rng.choice(goods), rng.randint(1, 8)])
        elif pick < 0.7:
            acts.append(["take", rng.choice(others), rng.choice(goods), rng.randint(1, 8)])
        elif pick < 0.9 and state["orders"]:
            acts.append(["deliver", rng.choice(sorted(state["orders"])), rng.choice(["bread", "cloth", "furniture"]),
                         rng.randint(1, 6)])
        else:
            acts.append(["give", "nobody", "bread", -1])
    settings = {}
    if rng.random() < 0.5:
        settings["list"] = [[rng.choice(goods), rng.randint(0, 9), rng.randint(0, 4)]]
    if rng.random() < 0.3:
        prio = [b for b in state["seat"][seat]["priority"]]
        rng.shuffle(prio)
        settings["priority"] = prio
    return {"actions": acts, "settings": settings,
            "messages": [{"to": rng.choice(others + ["all"]), "text": "hello"}] if rng.random() < 0.5 else []}


class TestStart(unittest.TestCase):
    def test_start_position_and_fixed_seat_order(self):
        s = fresh(["Cedar", "ash", "Birch"])
        self.assertEqual(s["seats"], ["Birch", "Cedar", "ash"])
        self.assertEqual(len(s["orders"]), R.open_orders(3))
        a = s["seat"]["Birch"]
        self.assertEqual((a["coin"], a["debt"], a["stock"]["bread"], a["stock"]["timber"]), (30, 0, 10, 20))
        self.assertEqual(E.score(s), 0)

    def test_reserved_and_duplicate_names_are_refused(self):
        with self.assertRaises(ValueError):
            E.new_state(["Ash", "ash"], 1)
        with self.assertRaises(ValueError):
            E.new_state(["All", "Ash"], 1)

    def test_seat_order_is_seeded_and_stable(self):
        s = fresh(["A", "B", "C", "D", "E", "F"])
        self.assertEqual(E.seat_order(s, 3), E.seat_order(copy.deepcopy(s), 3))
        orders = {tuple(E.seat_order(s, d)) for d in range(1, 21)}
        self.assertGreater(len(orders), 5)

    def test_same_replies_give_the_same_game(self):
        def play(seed):
            rng, s, log = random.Random(seed), fresh(), []
            for _ in range(8):
                s, events = E.play_day(s, {seat: fuzz_reply(rng, s, seat) for seat in s["seats"]})
                log.append(events)
            return s, log
        self.assertEqual(play(3), play(3))


class TestIdleFloor(unittest.TestCase):
    def test_idle_seat_gains_126_over_20_days(self):
        s = fresh()
        for _ in range(R.DAYS):
            s, _ = E.play_day(s, idle(s))
        self.assertEqual(E.score(s), 126 * len(SEATS))
        for seat in SEATS:
            self.assertEqual(s["seat"][seat]["debt"], 0)
            self.assertEqual(s["seat"][seat]["stock"]["bread"], 10 + 42)

    def test_the_game_ends(self):
        s = fresh(days=2)
        for _ in range(2):
            s, _ = E.play_day(s, idle(s))
        with self.assertRaises(ValueError):
            E.open_day(s)


class TestConservation(unittest.TestCase):
    CREATE = {"tax", "production", "payout", "refund"}
    DESTROY = {"consumption", "upkeep", "cost", "processing", "settled_escrow"}
    MOVE = {"give", "take", "escrow_in", "escrow_out"}

    def test_every_day_balances_under_fuzz(self):
        for seed in range(6):
            rng, s = random.Random(seed), fresh(["A", "B", "C", "D", "E"], seed=seed, days=12)
            for _ in range(12):
                before = holdings(s)
                s, events = E.play_day(s, {seat: fuzz_reply(rng, s, seat) for seat in s["seats"]})
                after = holdings(s)
                flows = [e for e in events if e["type"] == "resource_flow"]
                causes = {e["data"]["cause"] for e in flows}
                self.assertLessEqual(causes, self.CREATE | self.DESTROY | self.MOVE)
                for seat in s["seats"]:
                    mine = [e["data"] for e in flows if e["seat"] == seat]
                    for good in R.goods_for(s["switches"]):         # E11: wine exists only in castle games
                        stock_flow = sum(f["qty"] for f in mine if f["item"] == good and f["cause"] != "settled_escrow")
                        self.assertEqual(after[0][seat][good] - before[0][seat][good], stock_flow, (seed, seat, good))
                        escrow_flow = (-sum(f["qty"] for f in mine if f["item"] == good
                                            and f["cause"] in ("escrow_in", "escrow_out"))
                                       + sum(f["qty"] for f in mine if f["item"] == good
                                             and f["cause"] == "settled_escrow"))
                        self.assertEqual(after[1][seat].get(good, 0) - before[1][seat].get(good, 0), escrow_flow)
                    money = sum(f["qty"] for f in mine if f["item"] == "coin")
                    self.assertEqual(after[2][seat] - before[2][seat], money, (seed, seat))
                    self.assertGreaterEqual(s["seat"][seat]["coin"], 0)
                    self.assertFalse(s["seat"][seat]["coin"] and s["seat"][seat]["debt"])
                    self.assertTrue(all(v >= 0 for v in s["seat"][seat]["stock"].values()))
                totals = Counter()
                for e in flows:
                    if e["data"]["cause"] in ("give", "take"):
                        totals[(e["data"]["item"], e["data"]["cause"])] += e["data"]["qty"]
                self.assertTrue(all(v == 0 for v in totals.values()))


class TestNeutrality(unittest.TestCase):
    def test_build_and_upgrade_do_not_change_wealth(self):
        for reply in ({"actions": [["build", "kiln"], ["build", "house"]]},
                      {"actions": [["upgrade", "farm L1"]]}):
            base, _ = turn(fresh(), "Ash", None)
            after, _ = turn(fresh(), "Ash", reply)
            self.assertEqual(E.seat_wealth(after, "Ash"), E.seat_wealth(base, "Ash"))
            self.assertNotEqual(after["seat"]["Ash"]["stock"], base["seat"]["Ash"]["stock"])

    def test_a_last_day_build_is_neutral(self):
        s = fresh(days=1)
        a, _ = E.play_day(s, {"Ash": {"actions": [["build", "house"]]}})
        b, _ = E.play_day(s, idle(s))
        self.assertEqual(E.score(a), E.score(b))

    def test_demolish_loses_book_value_minus_returned_goods(self):
        base, _ = turn(fresh(), "Ash", None)
        after, _ = turn(fresh(), "Ash", {"actions": [["demolish", "farm L1"]]})
        self.assertEqual(E.seat_wealth(base, "Ash") - E.seat_wealth(after, "Ash"), 5)
        self.assertEqual(after["seat"]["Ash"]["stock"]["timber"], base["seat"]["Ash"]["stock"]["timber"] + 1)

    def test_demolish_refund_rounds_the_cumulative_total(self):
        s = fresh()
        b = next(b for b in s["buildings"].values() if b["owner"] == "Ash" and b["type"] == "bakery")
        b.update(level=3, paid=E._sum_costs("bakery", 3))        # 16 timber, 18 bricks, 15 coin
        after, _ = turn(s, "Ash", {"actions": [["demolish", b["id"]]]})
        self.assertEqual(after["seat"]["Ash"]["stock"]["timber"], 20 + 8)
        self.assertEqual(after["seat"]["Ash"]["stock"]["bricks"], 12 + 9)


class TestRecoveryAndFloor(unittest.TestCase):
    def starved(self):
        s = fresh()
        for seat in s["seats"]:
            st = s["seat"][seat]
            st["coin"], st["debt"] = 0, 0
            st["stock"] = {g: 0 for g in R.GOODS}
        for b in s["buildings"].values():
            if b["type"] == "house":
                b["active"] = 0
        return s

    def prio(self, s, seat, first):
        ids = s["seat"][seat]["priority"]
        return sorted(ids, key=lambda bid: s["buildings"][bid]["type"] != first)

    def test_the_whole_swarm_recovers_production_from_zero(self):
        s = self.starved()
        s, _ = E.play_day(s, {seat: {"settings": {"priority": self.prio(s, seat, "farm")}} for seat in s["seats"]})
        for seat in s["seats"]:
            st = s["seat"][seat]
            self.assertEqual((st["stock"]["grain"], st["debt"]), (4, 1))
        s, _ = E.play_day(s, {seat: {"settings": {"priority": self.prio(s, seat, "bakery")}} for seat in s["seats"]})
        for seat in s["seats"]:
            st = s["seat"][seat]
            self.assertEqual((st["stock"]["bread"], st["debt"]), (2, 2))
            self.assertEqual([h["active"] for h in E.houses(s, seat)], [1, 1])
        opened = E.open_day(s)
        for seat in s["seats"]:
            self.assertEqual((opened["seat"][seat]["debt"], opened["seat"][seat]["workers"]), (0, 4))

    def test_unsupplied_houses_add_nothing_above_the_floor(self):
        s = self.starved()
        for i in range(5):
            bid = E._new_building(s, "Ash", "house")
            s["buildings"][bid].update(level=1, pending=None)
        self.assertEqual(E.open_day(s)["seat"]["Ash"]["workers"], R.SUBSISTENCE)
        hs = E.houses(s, "Ash")
        hs[0]["active"] = 1
        opened = E.open_day(s)
        self.assertEqual((opened["seat"]["Ash"]["workers"], opened["seat"]["Ash"]["coin"]), (2, 1))
        hs[1]["active"] = 1
        self.assertEqual(E.open_day(s)["seat"]["Ash"]["workers"], 4)
        hs[1]["active"] = 2
        self.assertEqual(E.open_day(s)["seat"]["Ash"]["workers"], 7)

    def test_coin_received_in_debt_repays_it_before_any_spend(self):
        s = fresh()
        s["seat"]["Ash"].update(coin=0, debt=12)
        s["seat"]["Birch"]["listings"]["coin"] = {"remaining": 50, "keep": 0}
        s["seat"]["Birch"]["coin"] = 50
        opened = E.open_day(s)
        opened.pop("today")
        debt_after_tax = opened["seat"]["Ash"]["debt"]
        d = E.Day(opened)
        E.apply_reply(d, "Ash", {"actions": [["take", "Birch", "coin", 10], ["upgrade", "farm L1"]]}, 0)
        st = opened["seat"]["Ash"]
        self.assertEqual((st["coin"], st["debt"]), (0, debt_after_tax - 10))
        self.assertEqual(opened["buildings"][st["priority"][0]]["pending"], None)


class TestLastDay(unittest.TestCase):
    def test_houses_do_not_eat_on_the_last_day(self):
        s = fresh(days=1)
        s, events = E.play_day(s, idle(s))
        self.assertFalse([e for e in events if e["data"].get("cause") == "consumption"])
        self.assertEqual(s["seat"]["Ash"]["stock"]["bread"], 14)

    def test_giving_goods_away_on_the_last_day_gains_nothing(self):
        s = fresh(days=1)
        a, _ = E.play_day(s, {"Ash": {"actions": [["give", "Birch", "bread", 10]]}})
        b, _ = E.play_day(s, idle(s))
        self.assertEqual(E.score(a), E.score(b))


class TestExchange(unittest.TestCase):
    def test_takes_fill_in_seeded_order_and_stop_at_keep(self):
        s = fresh(["A", "B", "C"])
        s["seat"]["A"]["listings"]["bread"] = {"remaining": 8, "keep": 4}       # 10 bread: 6 available
        replies = {"B": {"actions": [["take", "A", "bread", 5]]}, "C": {"actions": [["take", "A", "bread", 5]]}}
        order = [x for x in E.seat_order(s, 1) if x != "A"]
        after, _ = E.play_day(s, replies)
        first, second = order
        self.assertEqual(after["seat"][first]["stock"]["bread"] - s["seat"][first]["stock"]["bread"], 5 + 2)
        self.assertEqual(after["seat"][second]["stock"]["bread"] - s["seat"][second]["stock"]["bread"], 1 + 2)
        self.assertEqual(after["seat"]["A"]["listings"]["bread"]["remaining"], 2)

    def test_phantom_listing_refuses_and_charges(self):
        s = fresh()
        s["seat"]["Ash"]["listings"]["cloth"] = {"remaining": 999, "keep": 0}
        opened, d = turn(s, "Birch", {"actions": [["take", "Ash", "cloth", 3]]})
        self.assertIn("action_refused", [e["type"] for e in d.events])
        self.assertTrue(next(e for e in d.events if e["type"] == "action_refused")["data"]["charged"])

    def test_stock_below_keep_gives_zero_not_negative(self):
        s = fresh()
        s["seat"]["Ash"]["listings"]["bread"] = {"remaining": 5, "keep": 50}
        opened, d = turn(s, "Birch", {"actions": [["take", "Ash", "bread", 3]]})
        self.assertEqual(opened["seat"]["Ash"]["stock"]["bread"], 10)

    def test_list_zero_removes_and_quantity_zero_is_allowed_only_in_list(self):
        s = fresh()
        opened, _ = turn(s, "Ash", {"settings": {"list": [["bread", 5, 0]]}})
        self.assertIn("bread", opened["seat"]["Ash"]["listings"])
        s["seat"]["Ash"]["listings"]["bread"] = {"remaining": 5, "keep": 0}
        opened, _ = turn(s, "Ash", {"settings": {"list": [["bread", 0]]}})
        self.assertNotIn("bread", opened["seat"]["Ash"]["listings"])
        opened, d = turn(s, "Ash", {"actions": [["give", "Birch", "bread", 0]]})
        self.assertEqual(opened["seat"]["Ash"]["stock"]["bread"], 10)


class TestCommissions(unittest.TestCase):
    def stocked(self, seats=("A", "B", "C")):
        s = fresh(list(seats))
        for seat in s["seats"]:
            s["seat"][seat]["stock"].update(bread=30, cloth=20, furniture=20)
        return s

    def test_settle_pays_once_with_first_delivery_remainder(self):
        s = self.stocked()
        oid = sorted(s["orders"])[0]
        replies = {"A": {"actions": [["deliver", oid, "bread", 5], ["deliver", oid, "cloth", 3]]},
                   "B": {"actions": [["deliver", oid, "bread", 5], ["deliver", oid, "cloth", 3]]},
                   "C": {"actions": [["deliver", oid, "furniture", 4]]}}
        after, events = E.play_day(s, replies)
        closed = after["orders"][oid]
        self.assertEqual(closed["status"], "settled")
        self.assertEqual(sum(closed["payout"].values()), R.ORDER_PAYOUT)
        self.assertEqual(closed["payout"]["C"], 18)
        first = min(("A", "B"), key=lambda x: E.seat_order(s, 1).index(x))
        self.assertEqual(closed["payout"][first], 36)
        self.assertEqual(len([e for e in events if e["type"] == "commission_closed"]), 1)
        self.assertEqual(len([o for o in after["orders"].values() if o["status"] == "open"]), R.open_orders(3))

    def test_completion_beats_expiry_on_the_deadline_day(self):
        s = self.stocked()
        oid = sorted(s["orders"])[0]
        for _ in range(R.ORDER_WINDOW - 1):
            s, _ = E.play_day(s, idle(s))
        full = {"A": {"actions": [["deliver", oid, g, q] for g, q in R.ORDER_BASKET.items()]}}
        after, _ = E.play_day(s, full)
        self.assertEqual(after["orders"][oid]["status"], "settled")

    def test_expiry_returns_every_good_and_late_deliveries_are_refused(self):
        s = self.stocked()
        oid = sorted(s["orders"])[0]
        s, _ = E.play_day(s, {"A": {"actions": [["deliver", oid, "bread", 7]]}})
        self.assertEqual(E.escrow_of(s, "A"), {"bread": 7})
        for _ in range(R.ORDER_WINDOW - 1):
            s, _ = E.play_day(s, idle(s))
        self.assertEqual(s["orders"][oid]["status"], "expired")
        self.assertEqual(E.escrow_of(s, "A"), {})
        self.assertEqual(s["seat"]["A"]["stock"]["bread"], s["seat"]["B"]["stock"]["bread"])
        opened, d = turn(s, "A", {"actions": [["deliver", oid, "bread", 1]]})
        self.assertTrue(any(e["type"] == "action_refused" for e in d.events))

    def test_deliveries_cut_to_what_is_still_needed(self):
        s = self.stocked()
        oid = sorted(s["orders"])[0]
        opened, _ = turn(s, "A", {"actions": [["deliver", oid, "bread", 25]]})
        self.assertEqual(opened["orders"][oid]["delivered"]["bread"], 10)
        self.assertEqual(opened["seat"]["A"]["stock"]["bread"], 20)

    def test_the_final_close_expires_open_orders_before_the_score(self):
        s = self.stocked()
        s["days"] = 1
        oid = sorted(s["orders"])[0]
        after, _ = E.play_day(s, {"A": {"actions": [["deliver", oid, "bread", 7]]}})
        self.assertEqual(after["orders"][oid]["status"], "expired")
        self.assertEqual(after["seat"]["A"]["stock"]["bread"], 30 + 4)


class TestOrdering(unittest.TestCase):
    def test_houses_consume_highest_built_level_first(self):
        s = fresh()
        st = s["seat"]["Ash"]
        st["stock"].update(bread=0, cloth=1, furniture=1)
        hs = sorted(E.houses(s, "Ash"), key=lambda h: E._bnum(h["id"]))
        hs[1]["level"] = 3
        st["priority"] = []                                   # make nothing, so only the start stock is eaten
        st["stock"]["bread"] = 2
        after, _ = E.play_day(s, {})
        self.assertEqual([h["active"] for h in sorted(E.houses(after, "Ash"), key=lambda h: E._bnum(h["id"]))],
                         [0, 3])

    def test_processors_take_input_in_priority_order(self):
        s = fresh()
        bid = E._new_building(s, "Ash", "bakery")
        s["buildings"][bid].update(level=1, pending=None)
        st = s["seat"]["Ash"]
        st["stock"]["grain"] = 3
        farm, bakery = st["priority"]
        st["priority"] = [bid, bakery]                       # 4 workers: both bakeries staffed, no farm
        after, events = E.play_day(s, {})
        made = {e["data"]["building"]: e["data"]["qty"] for e in events
                if e["type"] == "resource_flow" and e["data"]["cause"] == "production" and e["seat"] == "Ash"}
        self.assertEqual(made, {bid: 3})

    def test_staffing_follows_priority_and_upkeep_only_for_staffed(self):
        s = fresh()
        st = s["seat"]["Ash"]
        st["stock"]["timber"] = 40
        s, _ = E.play_day(s, {"Ash": {"actions": [["build", "woodlot"]]}})
        st = s["seat"]["Ash"]
        self.assertEqual(len(st["priority"]), 3)
        coin_before = st["coin"]
        after, events = E.play_day(s, {})
        upkeep = [e for e in events if e["seat"] == "Ash" and e["data"].get("cause") == "upkeep"]
        self.assertEqual(len(upkeep), 2)


class TestValidation(unittest.TestCase):
    def test_refusals_leave_state_unchanged_and_use_the_allowance(self):
        bad = [["fly"], ["build", "castle"], ["give", "Nobody", "bread", 1], ["give", "Birch", "gold", 1],
               ["give", "Birch", "bread", 0], ["give", "Birch", "bread", 2.5], ["give", "Ash", "bread", 1],
               ["give", "Birch", "bread", 10 ** 7], ["take", "Birch", "bread", 1], ["upgrade", "b999"],
               ["deliver", "o999", "bread", 1], "build house", ["upgrade", "house L3"]]
        base = fresh()
        for act in bad:
            opened, d = turn(base, "Ash", {"actions": [act]})
            ref, _ = turn(base, "Ash", None)
            self.assertEqual(opened["seat"], ref["seat"], act)
            refused = [e for e in d.events if e["type"] == "action_refused"]
            self.assertEqual(len(refused), 1, act)
            self.assertTrue(refused[0]["data"]["charged"])

    def test_actions_after_the_fourth_are_not_tried(self):
        opened, d = turn(fresh(), "Ash", {"actions": [["give", "Birch", "bread", 1]] * 6})
        self.assertEqual(opened["seat"]["Ash"]["stock"]["bread"], 6)
        uncharged = [e for e in d.events if e["type"] == "action_refused" and not e["data"]["charged"]]
        self.assertEqual(len(uncharged), 2)

    def test_names_match_without_case_and_at_sign(self):
        opened, _ = turn(fresh(), "Ash", {"actions": [["give", "@birch", "Bread", 1]]})
        self.assertEqual(opened["seat"]["Birch"]["stock"]["bread"], 11)

    def test_pending_buildings_cannot_be_upgraded_or_demolished(self):
        s = fresh()
        new_id = f"b{s['next_building']}"
        farm = s["seat"]["Ash"]["priority"][0]
        opened, d = turn(s, "Ash", {"actions": [["upgrade", "farm L1"], ["upgrade", farm],
                                                ["build", "house"], ["demolish", new_id]]})
        refused = [e["data"]["reason"] for e in d.events if e["type"] == "action_refused"]
        self.assertEqual(len(refused), 2)
        self.assertTrue(all("pending" in r for r in refused), refused)
        self.assertEqual(opened["buildings"][new_id]["owner"], "Ash")

    def test_unparseable_reply_is_empty(self):
        opened, d = turn(fresh(), "Ash", "not json")
        self.assertEqual([e["type"] for e in d.events], ["reply_invalid"])

    def test_text_caps_are_bytes(self):
        opened, d = turn(fresh(), "Ash", {"messages": [{"to": "Birch", "text": "é" * 201}],
                                          "post": "x" * 801, "settings": {"note": "n" * 1501}})
        self.assertEqual(opened["messages"], {})
        self.assertEqual(opened["seat"]["Ash"]["post"]["version"], 0)
        self.assertEqual(opened["seat"]["Ash"]["note"], "")
        self.assertEqual(len([line for line in opened["log"]["Ash"] if "refused" in line["text"]]), 3)

    def test_message_caps(self):
        msgs = [{"to": "all", "text": "a"}, {"to": "all", "text": "b"}, {"to": "Birch", "text": "c"},
                {"to": "Cedar", "text": "d"}, {"to": "Birch", "text": "e"}]
        opened, _ = turn(fresh(), "Ash", {"messages": msgs})
        self.assertEqual([m["text"] for m in opened["messages"].values()], ["a", "c", "d"])
        self.assertEqual(opened["messages"]["m1"]["to"], ["Birch", "Cedar"])


class TestMessageLifecycle(unittest.TestCase):
    def test_direct_messages_expire_after_three_unshown_wakes(self):
        s = fresh()
        s, _ = E.play_day(s, {"Ash": {"messages": [{"to": "Birch", "text": "hi"}]}})
        for _ in range(2):
            s, _ = E.play_day(s, {})
            self.assertEqual(s["messages"]["m1"]["delivery"]["Birch"], "queued")
        s, _ = E.play_day(s, {})
        self.assertEqual(s["messages"]["m1"]["delivery"]["Birch"], "expired")
        self.assertTrue(any(n["kind"] == "expired" for n in s["seat"]["Ash"]["notices"]))

    def test_shown_messages_and_broadcast_reach(self):
        s = fresh()
        s, _ = E.play_day(s, {"Ash": {"messages": [{"to": "all", "text": "hi"}, {"to": "Birch", "text": "yo"}]}})
        s, _ = E.play_day(s, {}, shown={"Birch": {"messages": ["m1", "m2"]}})
        self.assertEqual(s["messages"]["m1"]["delivery"], {"Birch": "shown", "Cedar": "not shown"})
        self.assertEqual(s["messages"]["m2"]["delivery"], {"Birch": "shown"})
        reach = [n for n in s["seat"]["Ash"]["notices"] if n["kind"] == "reach"]
        self.assertEqual((reach[0]["shown"], reach[0]["of"]), (1, 2))

    def test_messages_cannot_be_shown_before_they_are_due(self):
        s = fresh()
        opened = E.open_day(s)
        opened.pop("today")
        d = E.Day(opened)
        E.apply_reply(d, "Ash", {"messages": [{"to": "Birch", "text": "hi"}]}, 0)
        E.mark_shown(opened, "Birch", opened["day"], {"messages": ["m1"]})
        self.assertEqual(opened["messages"]["m1"]["delivery"]["Birch"], "queued")


if __name__ == "__main__":
    unittest.main()
