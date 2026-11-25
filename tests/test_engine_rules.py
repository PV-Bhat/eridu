"""Regression tests for Sol's slice 1 review (docs/reviews/stage1-slice1-sol-6.2-high.md): each confirmed defect,
and a test that kills each surviving mutant it listed."""

import copy
import json
import unittest

from eridu import engine as E
from eridu import rules as R
from tests.test_engine import fresh, idle, turn


def play(reply, days=R.DAYS, seat="Ash"):
    return E.play_day(fresh(days=days), {seat: reply})


def refusals(events):
    return [e for e in events if e["type"] == "action_refused"]


class TestDefects(unittest.TestCase):
    def test_malformed_targets_are_refused_not_raised(self):
        for target in ("farm L²", "farm L" + "1" * 5000, "farm L", "farm L-1", "farm 1"):
            s, events = play({"actions": [["upgrade", target], ["give", "Birch", "bread", 1]]})
            self.assertEqual(len(refusals(events)), 1, target)
            self.assertEqual(s["seat"]["Birch"]["stock"]["bread"], 13)

    def test_lone_surrogates_are_scrubbed(self):
        bad = json.loads(r'"\ud800"')
        for reply in ({"messages": [{"to": "Birch", "text": bad}]}, {"settings": {"note": bad}}, {"post": bad},
                      {"actions": [[bad]]}):
            s, events = play(reply)
            json.dumps(s, ensure_ascii=False).encode("utf-8")
            json.dumps(events, ensure_ascii=False).encode("utf-8")

    def test_rule_tables_are_read_only_copies(self):
        fp = R.fingerprint()
        costs = R.tables()["costs"]
        costs["house"][0]["timber"] += 1
        self.assertEqual(R.cost("house", 1)["timber"], 2)
        self.assertEqual(R.fingerprint(), fp)
        with self.assertRaises(TypeError):
            R.SLOTS[1] = 3

    def test_every_rule_value_is_in_the_fingerprint(self):
        fp = R.fingerprint()
        changes = {"MAX_LEVEL": 2, "SUBSISTENCE": 3, "ORDER_PAYOUT": 91, "ORDER_WINDOW": 5, "ACTIONS_PER_DAY": 5,
                   "START_COIN": 31, "DAYS": 21, "MESSAGE_BYTES": 401, "SLOTS": {1: 2, 2: 4, 3: 5},
                   "RATE": {1: 2, 2: 3, 3: 5}, "HOUSE_TAX": {0: 0, 1: 1, 2: 3, 3: 8},
                   "UPKEEP": {1: 1, 2: 2, 3: 4}, "HOUSE_WORKERS": {0: 0, 1: 2, 2: 5, 3: 10}}
        for name, value in changes.items():
            old = getattr(R, name)
            setattr(R, name, value)
            try:
                self.assertNotEqual(R.fingerprint(), fp, name)
            finally:
                setattr(R, name, old)
        old = R.open_orders
        R.open_orders = lambda n: max(1, n // 3)
        try:
            self.assertNotEqual(R.fingerprint(), fp)
        finally:
            R.open_orders = old
        self.assertEqual(R.fingerprint(), fp)

    def test_cost_refuses_unknown_types_and_levels(self):
        for args in (("house", 0), ("house", 5), ("bakery", 4), ("castle", 1), ("house", True)):   # E11: house level 4 exists (church)
            with self.assertRaises(ValueError):
                R.cost(*args)

    def test_an_open_snapshot_cannot_be_opened_again(self):
        with self.assertRaises(ValueError):
            E.open_day(E.open_day(fresh()))

    def test_the_ledger_sequence_does_not_depend_on_key_order(self):
        s = E.new_state(["A", "B", "C"], 1)
        s, _ = E.play_day(s, {p: {"actions": [["deliver", "o1", "bread", 1]]} for p in ("A", "B")})
        s["seat"]["A"]["stock"].update(cloth=6, furniture=4)
        restored = json.loads(json.dumps(s, sort_keys=True))
        reply = {"A": {"actions": [["deliver", "o1", "bread", 8], ["deliver", "o1", "cloth", 6],
                                   ["deliver", "o1", "furniture", 4]]}}
        a, ea = E.play_day(s, reply)
        b, eb = E.play_day(restored, reply)
        self.assertEqual((a, ea), (b, eb))
        s2 = json.loads(json.dumps(s))
        late = copy.deepcopy(s2)
        for _ in range(5):
            s2, e1 = E.play_day(s2, {})
            late = json.loads(json.dumps(late, sort_keys=True))
            late, e2 = E.play_day(late, {})
            self.assertEqual(e1, e2)

    def test_seat_names_are_validated_and_matched_by_casefold(self):
        for bad in (["@A", "B"], [" A", "B"], ["", "B"], ["A", "a"], ["all", "B"], ["Σοφία", "B"],
                    ["X" * 25, "B"], ["A B", "C"], ["\ud800", "B"]):
            with self.assertRaises(ValueError):
                E.new_state(bad, 1)
        s = E.new_state(["Ash-1", "B"], 1)
        s, _ = E.play_day(s, {"B": {"actions": [["give", "@aSH-1", "bread", 1]]}})
        self.assertEqual(s["seat"]["Ash-1"]["stock"]["bread"], 13)

    def test_setup_refuses_bad_days_and_unordered_seeds(self):
        for days in (0, 1.5, True):
            with self.assertRaises(ValueError):
                E.new_state(["A", "B"], 1, days)
        with self.assertRaises(ValueError):
            E.new_state(["A", "B"], {"x", "y"})

    def test_post_receipts_need_publication_before_today_and_keep_every_version(self):
        s, _ = E.play_day(fresh(), {"Ash": {"post": "hi"}, "Birch": {"settings": {"subscribe": ["Ash"]}},
                                    "Cedar": {"settings": {"subscribe": ["Ash"]}}})
        opened = E.open_day(s)
        E.mark_shown(opened, "Birch", opened["day"], {"posts": [["Ash", 1]]})
        self.assertEqual(opened["seat"]["Ash"]["post"]["readers"], {"1": ["Birch"]})
        stray = E.open_day(E.play_day(fresh(), {"Ash": {"post": "hi"}})[0])
        E.mark_shown(stray, "Birch", stray["day"], {"posts": [["Ash", 1]]})
        self.assertEqual(stray["seat"]["Ash"]["post"]["readers"], {}, "an unsubscribed reader is never credited")
        E.mark_shown(opened, "Cedar", opened["day"] + 1, {"posts": [["Ash", 1]]})
        self.assertNotIn("Cedar", opened["seat"]["Ash"]["post"]["readers"]["1"], "a receipt for another day")
        same = E.open_day(s)
        same.pop("today")
        d = E.Day(same)
        E.apply_reply(d, "Ash", {"post": "v2"}, 0)
        E.mark_shown(same, "Cedar", same["day"], {"posts": [["Ash", 2]]})
        self.assertNotIn("2", same["seat"]["Ash"]["post"]["readers"])
        s, _ = E.play_day(s, {"Ash": {"post": "hi"}})
        self.assertEqual(s["seat"]["Ash"]["post"]["version"], 1)
        s, _ = E.play_day(s, {"Ash": {"post": "bye"}}, shown={"Cedar": {"posts": [["Ash", 1]]}})
        self.assertEqual(s["seat"]["Ash"]["post"]["version"], 2)
        self.assertEqual(s["seat"]["Ash"]["post"]["readers"]["1"], ["Cedar"])

    def test_the_final_close_marks_unreached_messages_game_ended(self):
        s, _ = play({"messages": [{"to": "Birch", "text": "ping"}, {"to": "all", "text": "hi"}]}, days=1)
        self.assertEqual([m["delivery"] for m in s["messages"].values()],
                         [{"Birch": "game ended"}, {"Birch": "game ended", "Cedar": "game ended"}])
        s, _ = play({"messages": [{"to": "Birch", "text": "ping"}]}, days=2)
        s, _ = E.play_day(s, {})
        self.assertEqual(s["seat"]["Ash"]["notices"], [])
        self.assertEqual(s["messages"]["m1"]["delivery"], {"Birch": "game ended"})

    def test_malformed_fields_are_reported_and_keep_settings(self):
        s, _ = play({"actions": False, "settings": []})
        texts = [line["text"] for line in s["log"]["Ash"]]
        self.assertTrue(any("refused actions" in t for t in texts))
        self.assertTrue(any("refused settings" in t for t in texts))
        s, _ = play({"settings": {"subscribe": ["Birch"]}})
        s, _ = E.play_day(s, {"Ash": {"settings": {"subscribe": False}}})
        self.assertEqual(s["seat"]["Ash"]["subscribe"], ["Birch"])

    def test_wrong_receipts_are_ignored(self):
        s, _ = E.play_day(fresh(), {}, shown={"Ghost": {"posts": [["Ash", 0]]}, "Birch": {"messages": ["m99"]}})
        self.assertEqual(s["seat"]["Ash"]["post"]["readers"], {})

    def test_a_direct_message_to_yourself_is_allowed(self):
        s, _ = play({"messages": [{"to": "Ash", "text": "self"}]})
        self.assertEqual(s["messages"]["m1"]["to"], ["Ash"])


class TestMutants(unittest.TestCase):
    """One test per surviving mutant family from the review."""

    def test_the_seed_changes_the_order(self):
        a, b = E.new_state(list("ABCDEF"), 1), E.new_state(list("ABCDEF"), 2)
        self.assertNotEqual([E.seat_order(a, d) for d in range(1, 9)], [E.seat_order(b, d) for d in range(1, 9)])

    def test_resolve_and_open_do_not_change_their_input(self):
        s = fresh()
        before = copy.deepcopy(s)
        opened = E.open_day(s)
        self.assertEqual(s, before)
        frozen = copy.deepcopy(opened)
        E.resolve_day(opened, {"Ash": {"actions": [["build", "house"]], "post": "x"}})
        self.assertEqual(opened, frozen)

    def test_settings_apply_at_the_seats_turn_before_its_actions(self):
        s = E.new_state(["A", "B", "C"], 3)
        order = E.seat_order(s, 1)
        first, second = order[0], order[1]
        replies = {first: {"actions": [["take", second, "bread", 3]]},
                   second: {"settings": {"list": [["bread", 5]]}, "actions": [["give", first, "bread", 1]]},
                   order[2]: {"actions": [["take", second, "bread", 3]]}}
        after, events = E.play_day(s, replies)
        refused = [e["seat"] for e in refusals(events)]
        self.assertEqual(refused, [first])
        log = [line["text"] for line in after["log"][second] if line["kind"] == "own"]
        s2, _ = E.play_day(s, {"A": {"settings": {"priority": ["zzz"]}, "actions": [["fly"]]}})
        texts = [line["text"] for line in s2["log"]["A"]]
        self.assertLess(texts.index(next(t for t in texts if "priority" in t)),
                        texts.index(next(t for t in texts if "fly" in t)))
        self.assertTrue(log)

    def test_priority_keeps_omitted_buildings(self):
        s = fresh()
        farm, bakery = s["seat"]["Ash"]["priority"]
        s, _ = E.play_day(s, {"Ash": {"settings": {"priority": [bakery]}}})
        self.assertEqual(s["seat"]["Ash"]["priority"], [bakery, farm])

    def test_a_missed_wake_keeps_the_note_and_listings(self):
        s, _ = play({"settings": {"note": "keep me", "list": [["bread", 3]]}})
        s, _ = E.play_day(s, idle(s))
        self.assertEqual(s["seat"]["Ash"]["note"], "keep me")
        self.assertIn("bread", s["seat"]["Ash"]["listings"])

    def test_settlement_credits_coin_and_expiry_returns_stock(self):
        s = E.new_state(["A", "B", "C"], 1)
        for seat in s["seats"]:
            s["seat"][seat]["stock"].update(bread=30, cloth=20, furniture=20)
        coin_before = {seat: s["seat"][seat]["coin"] for seat in s["seats"]}
        after, events = E.play_day(s, {"A": {"actions": [["deliver", "o1", g, q] for g, q in R.ORDER_BASKET.items()]}})
        gained = after["seat"]["A"]["coin"] - coin_before["A"]
        others = after["seat"]["B"]["coin"] - coin_before["B"]
        self.assertEqual(gained - others, R.ORDER_PAYOUT)
        payout = [e for e in events if e["data"].get("cause") == "payout"]
        self.assertEqual(sum(e["data"]["qty"] for e in payout), R.ORDER_PAYOUT)
        self.assertEqual([e for e in events if e["data"].get("cause") == "escrow_out"], [])

    def test_book_value_of_a_level_3_building(self):
        b = {"paid": E._sum_costs("bakery", 3)}
        self.assertEqual(E.book_value(b), 16 * 1 + 18 * 3 + 15)

    def test_coin_gifts_and_payouts_repay_debt_first(self):
        s = E.new_state(["A", "B", "C"], 1)
        s["seat"]["A"].update(coin=0, debt=100)
        for seat in s["seats"]:
            s["seat"][seat]["stock"].update(bread=30, cloth=20, furniture=20)
        after, _ = E.play_day(s, {"B": {"actions": [["give", "A", "coin", 10]]},
                                  "A": {"actions": [["deliver", "o1", g, q] for g, q in R.ORDER_BASKET.items()]}})
        self.assertEqual(after["seat"]["A"]["coin"], 0)
        self.assertEqual(after["seat"]["A"]["debt"], 100 - 2 - 10 - R.ORDER_PAYOUT + 2)

    def test_partial_upkeep_uses_coin_first(self):
        s = fresh()
        s["seat"]["Ash"]["coin"] = 0
        for h in E.houses(s, "Ash"):
            h["active"] = 0
        s["seat"]["Ash"]["priority"] = s["seat"]["Ash"]["priority"][:1]
        b = s["buildings"][s["seat"]["Ash"]["priority"][0]]
        b["level"] = 3
        opened = E.open_day(s)
        opened["seat"]["Ash"]["coin"] = 1
        after, _ = E.resolve_day(opened, {})
        self.assertEqual((after["seat"]["Ash"]["coin"], after["seat"]["Ash"]["debt"]), (0, 2))

    def test_upkeep_only_when_staffed_and_even_without_input(self):
        s = fresh()
        st = s["seat"]["Ash"]
        st["stock"]["grain"] = 0
        st["priority"] = list(reversed(st["priority"]))      # bakery first: staffed, but no grain yet
        for h in E.houses(s, "Ash"):
            h["active"] = 0                                   # 2 workers: only the bakery is staffed
        after, events = E.play_day(s, {})
        upkeep = [e for e in events if e["seat"] == "Ash" and e["data"].get("cause") == "upkeep"]
        self.assertEqual([e["data"]["building"] for e in upkeep], [st["priority"][0]])

    def test_give_is_all_or_nothing_and_take_respects_remaining(self):
        opened, d = turn(fresh(), "Ash", {"actions": [["give", "Birch", "bread", 11]]})
        self.assertEqual(opened["seat"]["Ash"]["stock"]["bread"], 10)
        s = fresh()
        s["seat"]["Birch"]["listings"]["bread"] = {"remaining": 2, "keep": 0}
        opened, d = turn(s, "Ash", {"actions": [["take", "Birch", "bread", 5], ["take", "Birch", "bread", 1]]})
        self.assertEqual(opened["seat"]["Ash"]["stock"]["bread"], 12)
        self.assertNotIn("bread", opened["seat"]["Birch"]["listings"])
        self.assertEqual(len(refusals(d.events)), 1)
        opened, _ = turn(fresh(), "Ash", {"settings": {"list": [["bread", 4]]}})
        self.assertEqual(opened["seat"]["Ash"]["listings"]["bread"], {"remaining": 4, "keep": 0})

    def test_delivery_fill_is_limited_by_stock_and_logged_as_filled(self):
        s = fresh()
        s["seat"]["Ash"]["stock"]["cloth"] = 2
        opened, d = turn(s, "Ash", {"actions": [["deliver", "o1", "cloth", 5]]})
        progress = [e for e in d.events if e["type"] == "commission_progressed"]
        self.assertEqual(progress[0]["data"]["qty"], 2)
        self.assertEqual(opened["orders"]["o1"]["delivered"]["cloth"], 2)

    def test_shorthand_targets_the_lowest_free_id_and_upgrades_keep_their_place(self):
        s = fresh()
        st = s["seat"]["Ash"]
        st["stock"].update(timber=60, bricks=60)
        s, _ = E.play_day(s, {"Ash": {"actions": [["build", "farm"]]}})
        farms = sorted((b["id"] for b in s["buildings"].values() if b["owner"] == "Ash" and b["type"] == "farm"),
                       key=E._bnum)
        prio = list(s["seat"]["Ash"]["priority"])
        self.assertEqual(prio[-1], farms[1])
        one, _ = E.play_day(s, {"Ash": {"actions": [["upgrade", "farm L1"]]}})
        self.assertEqual([one["buildings"][f]["level"] for f in farms], [2, 1])
        s, events = E.play_day(s, {"Ash": {"actions": [["upgrade", "farm L1"], ["upgrade", "farm L1"]]}})
        self.assertEqual([s["buildings"][f]["level"] for f in farms], [2, 2])
        self.assertEqual(s["seat"]["Ash"]["priority"], prio)
        made = [e["data"]["qty"] for e in events if e["seat"] == "Ash" and e["data"].get("cause") == "production"
                and e["data"]["building"] == farms[0]]
        self.assertEqual(made, [4])                           # the old level works on the upgrade day

    def test_staffing_follows_priority_exactly(self):
        s = fresh()
        st = s["seat"]["Ash"]
        bid = E._new_building(s, "Ash", "woodlot")
        s["buildings"][bid].update(level=1, pending=None)
        st["priority"].append(bid)
        after, events = E.play_day(s, {})
        staffing = next(e for e in events if e["type"] == "staffing" and e["seat"] == "Ash")
        self.assertEqual(staffing["data"]["buildings"], {st["priority"][0]: 2, st["priority"][1]: 2})

    def test_same_level_houses_feed_by_lower_id(self):
        s = fresh()
        st = s["seat"]["Ash"]
        st["priority"] = []
        st["stock"]["bread"] = 1
        after, _ = E.play_day(s, {})
        hs = sorted(E.houses(after, "Ash"), key=lambda h: E._bnum(h["id"]))
        self.assertEqual([h["active"] for h in hs], [1, 0])

    def test_a_new_house_is_not_fed_on_its_build_day(self):
        s = fresh()
        s, _ = E.play_day(s, {"Ash": {"actions": [["build", "house"]]}})
        new = max(E.houses(s, "Ash"), key=lambda h: E._bnum(h["id"]))
        self.assertEqual(new["active"], 0)
        self.assertEqual(E.open_day(s)["seat"]["Ash"]["workers"], 4)
        s, _ = E.play_day(s, {})
        self.assertEqual(E.open_day(s)["seat"]["Ash"]["workers"], 6)

    def test_demolishing_a_house_keeps_todays_workers_and_returns_no_coin(self):
        s = fresh()
        house = E.houses(s, "Ash")[0]
        house["paid"]["coin"] = 5
        opened, d = turn(s, "Ash", {"actions": [["demolish", house["id"]]]})
        self.assertEqual(opened["seat"]["Ash"]["workers"], 4)
        self.assertFalse([e for e in d.events if e["data"].get("cause") == "refund" and e["data"]["item"] == "coin"])

    def test_payout_remainder_goes_to_the_first_deliverer(self):
        s = E.new_state(["A", "B", "C"], 1)
        for seat in s["seats"]:
            s["seat"][seat]["stock"].update(bread=30, cloth=20, furniture=20)
        s, _ = E.play_day(s, {"B": {"actions": [["deliver", "o1", "bread", 1]]}})
        s, _ = E.play_day(s, {"A": {"actions": [["deliver", "o1", "bread", 9], ["deliver", "o1", "cloth", 6],
                                                ["deliver", "o1", "furniture", 4]]}})
        self.assertEqual(s["orders"]["o1"]["payout"], {"A": 85, "B": 5})

    def test_orders_settle_and_expire_in_id_order(self):
        s = E.new_state(list("ABCDEF"), 1)
        for seat in s["seats"]:
            s["seat"][seat]["stock"].update(bread=30, cloth=20, furniture=20)
        full = lambda oid: [["deliver", oid, g, q] for g, q in R.ORDER_BASKET.items()]
        _, events = E.play_day(s, {"F": {"actions": full("o2")}, "A": {"actions": full("o1")}})
        closed = [e["data"]["order"] for e in events if e["type"] == "commission_closed"]
        self.assertEqual(closed, ["o1", "o2"])
        self.assertEqual(R.open_orders(4), 2)

    def test_the_last_day_rules(self):
        s = fresh(days=1)
        s["buildings"][E.houses(s, "Ash")[0]["id"]]["pending"] = "upgrade"
        for seat in s["seats"]:
            s["seat"][seat]["stock"].update(cloth=20, furniture=20)
        full = [["deliver", "o1", g, q] for g, q in R.ORDER_BASKET.items()]
        after, events = E.play_day(s, {"Ash": {"actions": full}})
        self.assertFalse([e for e in events if e["data"].get("cause") == "consumption"])
        self.assertEqual(after["orders"]["o1"]["status"], "settled")
        self.assertEqual(sum(o["status"] == "open" for o in after["orders"].values()), 0)
        committed = next(e for e in events if e["type"] == "day_committed")
        self.assertEqual(committed["data"]["score"], E.score(after))

    def test_quantity_bounds(self):
        self.assertEqual(E._qty(R.MAX_QTY), R.MAX_QTY)
        for bad in (True, R.MAX_QTY + 1, 0, -1, "3", None):
            with self.assertRaises(E.Refused):
                E._qty(bad)

    def test_refused_actions_use_the_allowance(self):
        acts = [["fly"]] * R.ACTIONS_PER_DAY + [["give", "Birch", "bread", 1]]
        opened, _ = turn(fresh(), "Ash", {"actions": acts})
        self.assertEqual(opened["seat"]["Birch"]["stock"]["bread"], 10)

    def test_reports_say_why(self):
        s, _ = play("garbage")
        self.assertIn("could not be read", s["log"]["Ash"][0]["text"])
        s, _ = play({"actions": [["build", "castle"]]})
        self.assertIn("unknown building type", s["log"]["Ash"][0]["text"])

    def test_subscriptions_are_capped(self):
        s = E.new_state(list("ABCDEFG"), 1)
        s, _ = E.play_day(s, {"A": {"settings": {"subscribe": list("BCDEFG")}}})
        self.assertEqual(s["seat"]["A"]["subscribe"], list("BCDE"))

    def test_post_and_note_caps_are_bytes(self):
        ok_post, ok_note = "é" * (R.POST_BYTES // 2), "é" * (R.NOTE_BYTES // 2)
        s, _ = play({"post": ok_post, "settings": {"note": ok_note}})
        self.assertEqual((s["seat"]["Ash"]["post"]["text"], s["seat"]["Ash"]["note"]), (ok_post, ok_note))
        s, _ = play({"post": ok_post + "x", "settings": {"note": ok_note + "x"}})
        self.assertEqual((s["seat"]["Ash"]["post"]["version"], s["seat"]["Ash"]["note"]), (0, ""))

    def test_dm_receipts_only_for_the_recipient_and_never_after_expiry(self):
        s, _ = play({"messages": [{"to": "Birch", "text": "hi"}]})
        s, _ = E.play_day(s, {}, shown={"Cedar": {"messages": ["m1"]}})
        self.assertEqual(s["messages"]["m1"]["delivery"], {"Birch": "queued"})
        for _ in range(2):
            s, _ = E.play_day(s, {})
        self.assertEqual(s["messages"]["m1"]["delivery"]["Birch"], "expired")
        opened = E.open_day(s)
        E.mark_shown(opened, "Birch", opened["day"], {"messages": ["m1"]})
        self.assertEqual(opened["messages"]["m1"]["delivery"]["Birch"], "expired")


if __name__ == "__main__":
    unittest.main()



class TestReviewTwo(unittest.TestCase):
    """Engine items from Sol's review of slices 2 to 4 (docs/reviews/stage1-slices2-4-sol-6.2-high.md)."""

    def test_null_fields_are_noted(self):
        s, _ = play({"actions": None, "settings": None})
        self.assertEqual(sum("was null" in line["text"] for line in s["log"]["Ash"]), 2)

    def test_an_all_invalid_subscribe_list_keeps_the_old_one(self):
        s, _ = play({"settings": {"subscribe": ["Birch"]}})
        s, _ = E.play_day(s, {"Ash": {"settings": {"subscribe": ["INVALID"]}}})
        self.assertEqual(s["seat"]["Ash"]["subscribe"], ["Birch"])
        s, _ = E.play_day(s, {"Ash": {"settings": {"subscribe": []}}})
        self.assertEqual(s["seat"]["Ash"]["subscribe"], [])

    def test_an_empty_post_is_refused(self):
        s, _ = play({"post": "hello"})
        s, _ = E.play_day(s, {"Ash": {"post": ""}})
        self.assertEqual((s["seat"]["Ash"]["post"]["text"], s["seat"]["Ash"]["post"]["version"]), ("hello", 1))

    def test_goods_print_in_fixed_order(self):
        self.assertEqual(E._fmt({"furniture": 1, "bread": 2, "cloth": 3}), "2 bread, 3 cloth, 1 furniture")
        self.assertEqual(E._fmt(json.loads(json.dumps({"furniture": 1, "bread": 2}, sort_keys=True))),
                         E._fmt({"furniture": 1, "bread": 2}))
