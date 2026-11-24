"""E7 (thrift): structures that make value with less thought (docs/build-plan.md, decision E7; reviews by Sol and
Neon). A compute price in the score, a default wake on direct and group messages at low effort, a cooldown on wakes by
policy messages, a free check-in after ten days asleep, and compute as a policy action."""

import pytest
import json
import tempfile
import unittest
from pathlib import Path

from eridu import automation as A
from eridu import bots as B
from eridu import engine as E
from eridu import observer as O
from eridu import rules as R
from eridu import runner as RN
from eridu import wake as W
from eridu.audit import audit

FULL = {**A.SWITCHES, "policies": 3, "policy_messages": True, "tags": True, "flags": True, "sleep": True,
        "compute": True, "transfers": True, "routing": True, "traders": "waves"}
THRIFT = {**FULL, "thrift": True, "compute_price": 1}
SEATS = [f"Agent-{i}" for i in range(1, 7)]


def game(switches=THRIFT, days=20):
    return E.new_state(SEATS, 4, days, switches)


def day(state, replies=None, shown=None, failed=()):
    opened = E.open_day(state)
    for seat, items in (shown or {}).items():
        E.mark_shown(opened, seat, opened["day"], items)
    return E.resolve_day(opened, replies or {}, failed=failed)


def gate(events, seat):
    return next((e["data"] for e in events if e["type"] == "wake_gate" and e["seat"] == seat), None)


def ledger(events, seat):
    return next(e["data"] for e in events if e["type"] == "compute_changed" and e["seat"] == seat)


def asleep(state, seat="Agent-2", wake_policy="keep"):
    """Put `seat` to sleep "until wake_policy" from tomorrow (optionally with a new wake policy) and play until it sleeps."""
    reply = {"sleep": {"until": "wake_policy"}}
    if wake_policy != "keep":
        reply["settings"] = {"wake_policy": wake_policy}
    state, _ = day(state, {seat: reply})
    state, _ = day(state)
    assert not state["seat"][seat]["auto"]["awake"]
    return state


class TestSwitches(unittest.TestCase):
    def test_thrift_needs_compute_sleep_transfers_and_policy_actions_and_the_price_needs_thrift(self):
        for bad in ({**FULL, "thrift": True, "compute": False, "transfers": False, "routing": False},
                    {**FULL, "thrift": True, "sleep": False, "routing": False},
                    {**FULL, "thrift": True, "policies": 2, "policy_messages": False},
                    {**FULL, "compute_price": 1}, {**THRIFT, "compute_price": 5}, {**THRIFT, "compute_price": True},
                    {**THRIFT, "thrift": 1}):
            with self.assertRaises(ValueError, msg=bad):
                E.new_state(SEATS, 1, 5, bad)

    def test_off_by_default_and_the_default_wake_policy_only_under_thrift(self):
        self.assertFalse(A.SWITCHES["thrift"])
        self.assertIsNone(game(FULL)["seat"]["Agent-1"]["auto"]["wake_policy"])
        self.assertEqual(game()["seat"]["Agent-1"]["auto"]["wake_policy"], A.DEFAULT_WAKE_POLICY)


class TestMessageWake(unittest.TestCase):
    def test_a_direct_message_wakes_a_sleeper_at_low_effort_for_that_wake_only(self):
        s = asleep(game())
        self.assertEqual(s["seat"]["Agent-2"]["auto"]["effort"], "medium")
        s, _ = day(s, {"Agent-1": {"messages": [{"to": "Agent-2", "text": "wake"}]}})
        s, ev = day(s)
        self.assertTrue(gate(ev, "Agent-2")["woke"])
        self.assertEqual(gate(ev, "Agent-2")["cause"], "wake_policy:message:Agent-1")
        self.assertEqual((ledger(ev, "Agent-2")["effort"], ledger(ev, "Agent-2")["spent"]), ("low", 1))
        self.assertEqual(s["seat"]["Agent-2"]["auto"]["effort"], "medium")        # its own choice is unchanged

    def test_a_broadcast_never_wakes_and_a_message_from_before_the_sleep_does_not_either(self):
        s = game()
        s, _ = day(s, {"Agent-1": {"messages": [{"to": "Agent-2", "text": "before"}]},
                       "Agent-2": {"sleep": {"until": "wake_policy"}}})
        s, ev = day(s)
        self.assertFalse(gate(ev, "Agent-2")["woke"])
        s, _ = day(s, {"Agent-1": {"messages": [{"to": "all", "text": "everyone"}]}})
        s, ev = day(s)
        self.assertFalse(gate(ev, "Agent-2")["woke"])

    def test_a_group_message_wakes_each_sleeping_recipient(self):
        s = asleep(game({**THRIFT, "groups": True}))
        s, _ = day(s, {"Agent-1": {"messages": [{"to": ["Agent-2", "Agent-3"], "text": "meet"}]}})
        s, ev = day(s)
        self.assertTrue(gate(ev, "Agent-2")["woke"])

    def test_the_wake_policy_can_be_narrowed_or_switched_off(self):
        s = asleep(game(), wake_policy={"signals": [], "from": ["Agent-3"], "source": "any"})
        s, _ = day(s, {"Agent-1": {"messages": [{"to": "Agent-2", "text": "not you"}]}})
        s, ev = day(s)
        self.assertFalse(gate(ev, "Agent-2")["woke"])
        s = asleep(game(), wake_policy=None)
        s, _ = day(s, {"Agent-1": {"messages": [{"to": "Agent-2", "text": "wake"}]}})
        s, ev = day(s)
        self.assertFalse(gate(ev, "Agent-2")["woke"])

    def test_any_and_effort_are_thrift_only_settings(self):
        s = game(FULL)
        s, ev = day(s, {"Agent-2": {"settings": {"wake_policy": {"signals": [], "from": "any", "source": "any"}}}})
        self.assertIsNone(s["seat"]["Agent-2"]["auto"]["wake_policy"])
        s = game()
        s, _ = day(s, {"Agent-2": {"settings": {"wake_policy": {"signals": [], "from": "any", "source": "any",
                                                              "effort": "high"}}}})
        s, _ = day(s)                                        # a setting starts the next day
        self.assertEqual(s["seat"]["Agent-2"]["auto"]["wake_policy"]["effort"], "high")

    def test_the_message_that_woke_a_seat_comes_first_in_its_inbox(self):
        s = asleep(game())
        for i in range(R.PENDING_INBOX - 1):                 # older waiting messages from before the sleep
            mid = f"m{s['next_message']}"
            s["next_message"] += 1
            s["messages"][mid] = {"id": mid, "from": "Agent-3", "day": 1, "text": "x" * 390, "broadcast": False,
                                  "to": ["Agent-2"], "due": 2, "source": "manual", "delivery": {"Agent-2": "queued"},
                                  "waits": {"Agent-2": 0}}
        s, _ = day(s, {"Agent-1": {"messages": [{"to": "Agent-2", "text": "the trigger"}]}})
        o = E.open_day(s)
        trigger = o["seat"]["Agent-2"]["auto"]["trigger"]
        self.assertIsNotNone(trigger)
        w = W.render(o, "Agent-2")
        self.assertEqual(w.shown["messages"][0], trigger)
        self.assertIn("the trigger", w.prompt)

    def test_policy_message_wakes_have_a_cooldown_and_manual_ones_do_not(self):
        s = game()
        sig = [{"id": "on", "kind": "coin", "op": ">=", "n": 0}]
        s, _ = day(s, {"Agent-1": {"settings": {"signals": sig, "policies": [
            {"id": "ping", "when": "on", "do": {"send": "Agent-2", "tag": "status", "good": "bread", "number": 1}}]}}})
        s = asleep(s)
        woke = []
        for _ in range(6):
            s, ev = day(s, {"Agent-2": {"sleep": {"until": "wake_policy"}}})
            woke.append(gate(ev, "Agent-2")["woke"] if gate(ev, "Agent-2") else None)
        rows = [w for w in woke if w is not None]
        self.assertTrue(any(rows))
        for i, w in enumerate(woke):                         # after a policy wake, the next 2 days stay asleep
            if w:
                self.assertFalse(any(woke[i + 1:i + 1 + A.POLICY_WAKE_COOLDOWN] or [False]), msg=woke)


class TestCheckin(unittest.TestCase):
    def test_ten_days_asleep_gives_one_free_low_effort_wake(self):
        s = asleep(game(days=20), wake_policy=None)
        since = s["seat"]["Agent-2"]["auto"]["sleep"]["since"]
        balance = None
        while s["day"] < since + A.CHECKIN_DAYS:
            s, ev = day(s)
            if s["day"] == since + A.CHECKIN_DAYS - 1:
                balance = s["seat"]["Agent-2"]["auto"]["balance"]
            if s["day"] < since + A.CHECKIN_DAYS:
                self.assertFalse(gate(ev, "Agent-2")["woke"], msg=s["day"])
        self.assertEqual(gate(ev, "Agent-2")["cause"], "checkin")
        row = ledger(ev, "Agent-2")
        self.assertEqual((row["effort"], row["spent"]), ("low", 0))
        self.assertEqual(s["seat"]["Agent-2"]["auto"]["balance"] + s["seat"]["Agent-2"]["auto"]["bonus"],
                         min(A.BALANCE_CAP, balance + A.GRANT))

    def test_no_checkin_without_thrift(self):
        s = asleep(game(FULL, days=20), wake_policy="keep")
        for _ in range(12):
            s, ev = day(s)
            self.assertNotEqual((gate(ev, "Agent-2") or {}).get("cause"), "checkin")


class TestComputePolicy(unittest.TestCase):
    def arm(self, s, policies):
        sig = [{"id": "on", "kind": "coin", "op": ">=", "n": 0}]
        s, _ = day(s, {"Agent-1": {"settings": {"signals": sig, "policies": policies}}})
        return s

    def test_it_queues_a_transfer_from_tomorrows_grant_and_uses_no_action(self):
        s = self.arm(game(), [{"id": "fund", "when": "on", "do": {"compute": "Agent-3", "credits": 1}}])
        s, ev = day(s)
        fired = [e["data"] for e in ev if e["type"] == "policy_fired" and e["seat"] == "Agent-1"]
        self.assertEqual([(f["do"], f["outcome"], f["allowance_left"]) for f in fired], [("compute", "applied", 4)])
        s, ev = day(s)
        moves = [e["data"] for e in ev if e["type"] == "compute_transfer" and e["seat"] == "Agent-1"]
        self.assertEqual(moves[0]["to"], "Agent-3")
        self.assertEqual(moves[0]["moved"], 1)

    def test_one_compute_firing_a_day_never_to_itself_and_never_without_thrift(self):
        s = self.arm(game(), [{"id": "a", "when": "on", "do": {"compute": "Agent-3", "credits": 1}},
                              {"id": "b", "when": "on", "do": {"compute": "Agent-4", "credits": 1}}])
        s, ev = day(s)
        out = [e["data"]["outcome"] for e in ev if e["type"] == "policy_fired" and e["seat"] == "Agent-1"]
        self.assertEqual(out, ["applied", "refused"])
        for bad, sw in (({"compute": "Agent-1", "credits": 1}, THRIFT), ({"compute": "Agent-3", "credits": 1}, FULL),
                        ({"compute": "Agent-3", "credits": A.GRANT + 1}, THRIFT)):
            s = self.arm(game(sw), [{"id": "x", "when": "on", "do": bad}])
            self.assertEqual(s["seat"]["Agent-1"]["auto"]["policies"], [], msg=bad)


class TestScore(unittest.TestCase):
    def test_the_score_subtracts_the_price_of_credits_charged_and_a_failed_wake_is_not_charged(self):
        s = game()
        s, ev = day(s, failed=["Agent-3"])
        spent = sum(ledger(ev, x)["spent"] for x in SEATS if x != "Agent-3")
        self.assertEqual(s["compute_charged"], spent)
        self.assertEqual(E.score(s), E.wealth(s) - s["start_wealth"] - spent)
        free = game({**THRIFT, "compute_price": 0})
        free, _ = day(free)
        self.assertEqual(E.score(free), E.wealth(free) - free["start_wealth"])
        off = game(FULL)
        off, _ = day(off)
        self.assertEqual(E.score(off), E.wealth(off) - off["start_wealth"])

    def test_the_wake_shows_the_parts_of_the_score_and_the_manual_states_the_price(self):
        s = game()
        s, _ = day(s)
        o = E.open_day(s)                                    # the open charges today's wakes before the wake is shown
        p = W.render(o, "Agent-1").prompt
        self.assertIn(f"minus {E.compute_cost(o)} for {o['compute_charged']} credits of thinking", p)
        m = W.manual(THRIFT)
        self.assertIn("minus 1 for every credit of thinking", m)
        self.assertIn('"compute": seat, "credits": n', m)
        self.assertIn("free low-effort wake", m)
        self.assertNotIn("Credits never count", m)
        self.assertIn("Credits never count", W.manual(FULL))


class ThriftBot(B.Bot):
    """Agent-1 funds Agent-3 by policy and pings Agent-2; Agent-2 sleeps through messages (so it reaches the free
    check-in); the rest talk and sometimes sleep."""

    def decide(self, state):
        d, me = state["day"], self.seat
        if me == "Agent-1" and d == 1:
            sig = [{"id": "on", "kind": "coin", "op": ">=", "n": 0}]
            return {"settings": {"signals": sig, "policies": [
                {"id": "fund", "when": "on", "do": {"compute": "Agent-3", "credits": 1}},
                {"id": "ping", "when": "on", "trigger": "level",
                 "do": {"send": "Agent-4", "tag": "status", "good": "bread", "number": d}}]}}
        if me == "Agent-2":
            return {"sleep": {"until": "wake_policy"}, "settings": {"wake_policy": None}}
        if me == "Agent-4":
            return {"sleep": {"until": "wake_policy"}, "effort": "low"}
        return {"messages": [{"to": "Agent-4", "text": f"{me} on {d}"}], "effort": "medium" if d % 2 else "low"}


class TestThriftGame(unittest.TestCase):
    @pytest.mark.slow
    def test_a_thrift_game_audits_and_exports_with_its_score_rebuilt_from_public_events(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "run.sqlite"
            RN.play(path, SEATS, "5", {s: ThriftBot(s) for s in SEATS}, days=14, switches=THRIFT)
            report = audit(path)
            self.assertEqual(report["absence"]["messages"]["leaks"], 0)
            O.export(path, Path(tmp) / "export")
            obs = Path(tmp) / "export" / "observer"
            events = [json.loads(line) for f in sorted((obs / "events").glob("day-*.jsonl")) for line in f.open()]
            causes = {e["data"]["cause"] for e in events if e["type"] == "wake_gate"}
            self.assertIn("checkin", causes)
            self.assertTrue(any(c.startswith("wake_policy:message:") for c in causes))
            self.assertTrue(any(e["type"] == "policy_fired" and e["data"]["do"] == "compute" for e in events))
            failed = {(e["day"], e["seat"]) for e in events
                      if e["type"] == "wake_resolved" and e["data"]["status"] == "failed"}
            charged = sum(e["data"]["spent"] for e in events
                          if e["type"] == "compute_changed" and (e["day"], e["seat"]) not in failed)
            last = json.loads(sorted((obs / "snapshots").glob("day-*.json"))[-1].read_text())
            first = json.loads((obs / "snapshots" / "day-000.json").read_text())
            self.assertEqual(last["score"], last["wealth"] - first["wealth"] - charged)


class TestWakeLimits(unittest.TestCase):
    def test_saturated_thrift_wakes_stay_inside_the_ceilings(self):
        for n in (3, 6, 12, 20, 50):
            seats = [f"Agent-{'x' * 15}{i:03d}" for i in range(n)]
            s = E.new_state(seats, 9, 10, {**THRIFT, "groups": n >= 4})
            sig = [{"id": f"s{k}", "kind": "coin", "op": ">=", "n": 999} for k in range(A.MAX_SIGNALS)]
            pol = [{"id": f"p{k}", "when": f"s{k}", "do": {"compute": seats[1], "credits": 1}} for k in range(A.MAX_POLICIES)]
            replies = {x: {"settings": {"signals": sig, "policies": pol if x != seats[1] else []},
                           "messages": [{"to": seats[0], "text": "d" * 400}, {"to": "all", "text": "b" * 400}],
                           "post": "p" * 800} for x in seats}
            for _ in range(4):
                s, _ = E.play_day(s, replies)
            wake = W.render(E.open_day(s), seats[0])
            total = W.manual(s["switches"]) + wake.prompt
            self.assertLessEqual(len(total.encode("utf-8")), R.WAKE_BYTES, msg=n)
            self.assertLessEqual(W.count_tokens(total)[0], R.WAKE_TOKENS, msg=n)


if __name__ == "__main__":
    unittest.main()
