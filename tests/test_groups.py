"""E6: group messages (docs/build-plan.md, decision E6; reviews by Sol and Neon). A message may name 2 to
min(4, N - 2) seats, at most one a day; each recipient receives it like a direct message."""

import random
import tempfile
import unittest
from pathlib import Path

from eridu import automation as A
from eridu import bots as B
from eridu import engine as E
from eridu import rules as R
from eridu import runner as RN
from eridu import wake as W
from eridu.audit import audit

ON = {**A.SWITCHES, "policies": 3, "policy_messages": True, "tags": True, "flags": True, "sleep": True,
      "groups": True}


def names(n):
    return [f"Agent-{i}" for i in range(1, n + 1)]


def game(n=6, switches=ON, days=10):
    return E.new_state(names(n), 3, days, switches)


def sent_today(state, seat, day):
    return [m for m in state["messages"].values() if m["from"] == seat and m["day"] == day]


def fill_inbox(state, seat, sender):
    """Queue PENDING_INBOX direct messages to `seat` from `sender`, so its inbox is full."""
    for _ in range(R.PENDING_INBOX):
        mid = f"m{state['next_message']}"
        state["next_message"] += 1
        state["messages"][mid] = {"id": mid, "from": sender, "day": state["day"], "text": "x", "broadcast": False,
                                  "to": [seat], "due": state["day"] + 5, "source": "manual",
                                  "delivery": {seat: "queued"}, "waits": {seat: 0}}


class TestValidation(unittest.TestCase):
    def test_off_by_default_and_refused_when_off(self):
        self.assertFalse(A.SWITCHES["groups"])
        s = game(switches={**ON, "groups": False})
        s, _ = E.play_day(s, {"Agent-1": {"messages": [{"to": ["Agent-2", "Agent-3"], "text": "hi"}]}})
        self.assertEqual(sent_today(s, "Agent-1", 1), [])

    def test_a_bad_group_costs_nothing_and_refuses_the_whole_message(self):
        bad = [["Agent-2"], ["Agent-2", "Agent-1"], ["Agent-2", "all"], ["Agent-2", "Agent-9"],
               ["Agent-2", "agent-2"], ["Agent-2", "@Agent-2"], ["Agent-2", "Agent-3", "Agent-4", "Agent-5", "Agent-6"],
               ["Agent-2", 3]]
        for to in bad:
            s = game()
            msgs = [{"to": to, "text": "group"}] + [{"to": "Agent-6", "text": f"direct {i}"} for i in range(3)]
            s, _ = E.play_day(s, {"Agent-1": {"messages": msgs}})
            got = sent_today(s, "Agent-1", 1)
            self.assertEqual([m["text"] for m in got], ["direct 0", "direct 1", "direct 2"], msg=to)

    def test_group_size_is_two_to_min_four_n_minus_two(self):
        self.assertEqual([E.group_size_max(game(n)) for n in (3, 4, 5, 6, 8)], [1, 2, 3, 4, 4])
        s = game(3)                                          # two peers would be everyone: no groups at all
        s, _ = E.play_day(s, {"Agent-1": {"messages": [{"to": ["Agent-2", "Agent-3"], "text": "x"}]}})
        self.assertEqual(sent_today(s, "Agent-1", 1), [])
        s = game(5)
        s, _ = E.play_day(s, {"Agent-1": {"messages": [{"to": ["Agent-2", "Agent-3", "Agent-4"], "text": "x"}]}})
        self.assertEqual(sent_today(s, "Agent-1", 1)[0]["to"], ["Agent-2", "Agent-3", "Agent-4"])

    def test_one_group_a_day_and_it_is_one_of_the_three_messages(self):
        s = game()
        s, _ = E.play_day(s, {"Agent-1": {"messages": [
            {"to": ["Agent-2", "Agent-3"], "text": "g1"}, {"to": ["Agent-4", "Agent-5"], "text": "g2"},
            {"to": "all", "text": "b"}, {"to": "Agent-6", "text": "d"}, {"to": "Agent-6", "text": "over"}]}})
        self.assertEqual([m["text"] for m in sent_today(s, "Agent-1", 1)], ["g1", "b", "d"])

    def test_tags_offer_status_alert_but_never_request(self):
        s = game()
        s, _ = E.play_day(s, {"Agent-1": {"messages": [
            {"to": ["Agent-2", "Agent-3"], "text": "r", "tag": {"kind": "request", "good": "bread", "number": 2}},
            {"to": ["Agent-2", "Agent-3"], "text": "o", "tag": {"kind": "offer", "good": "bread", "number": 2}}]}})
        got = sent_today(s, "Agent-1", 1)
        self.assertEqual([(m["text"], m["tag"]["kind"]) for m in got], [("o", "offer")])

    def test_recipients_are_stored_in_seat_order(self):
        s = game()
        s, _ = E.play_day(s, {"Agent-1": {"messages": [{"to": ["agent-5", "Agent-2", "@Agent-3"], "text": "x"}]}})
        m = sent_today(s, "Agent-1", 1)[0]
        self.assertEqual((m["to"], m.get("group")), (["Agent-2", "Agent-3", "Agent-5"], True))


class TestDelivery(unittest.TestCase):
    def test_a_full_inbox_misses_it_the_others_get_it_and_it_costs_one(self):
        s = game()
        fill_inbox(s, "Agent-3", "Agent-6")
        s, _ = E.play_day(s, {"Agent-1": {"messages": [{"to": ["Agent-2", "Agent-3"], "text": "g"},
                                                         {"to": "Agent-4", "text": "a"}, {"to": "Agent-5", "text": "b"},
                                                         {"to": "Agent-6", "text": "over"}]}})
        got = sent_today(s, "Agent-1", 1)
        self.assertEqual([m["text"] for m in got], ["g", "a", "b"])
        self.assertEqual((got[0]["to"], list(got[0]["delivery"])), (["Agent-2"], ["Agent-2"]))
        self.assertTrue(any("Agent-3 did not receive it" in e["text"] for e in s["log"]["Agent-1"]))

    def test_all_inboxes_full_stores_nothing_and_still_costs_one(self):
        s = game()
        fill_inbox(s, "Agent-2", "Agent-6")
        fill_inbox(s, "Agent-3", "Agent-6")
        s, _ = E.play_day(s, {"Agent-1": {"messages": [{"to": ["Agent-2", "Agent-3"], "text": "g"},
                                                         {"to": "Agent-4", "text": "a"}, {"to": "Agent-5", "text": "b"},
                                                         {"to": "Agent-6", "text": "over"}]}})
        self.assertEqual([m["text"] for m in sent_today(s, "Agent-1", 1)], ["a", "b"])

    def test_each_recipient_sees_the_others_never_itself_and_one_left_reads_as_direct(self):
        m = {"id": "m1", "from": "Agent-1", "day": 3, "text": "plan", "broadcast": False, "group": True,
             "to": ["Agent-2", "Agent-3", "Agent-5"], "tag": {"kind": "status", "good": "bread", "number": 4}}
        self.assertEqual(W.message_line(m, "Agent-3"),
                         "from Agent-1 (day 3) to you, Agent-2, Agent-5 [status bread 4]: plan")
        self.assertEqual(W.message_line({**m, "to": ["Agent-2"]}, "Agent-2"),
                         "from Agent-1 (day 3) [status bread 4]: plan")

    def test_the_wake_shows_the_header_and_a_non_recipient_sees_nothing(self):
        s = game()
        s, _ = E.play_day(s, {"Agent-1": {"messages": [{"to": ["Agent-2", "Agent-3"], "text": "secret plan"}]}})
        o = E.open_day(s)
        self.assertIn("from Agent-1 (day 1) to you, Agent-3: secret plan", W.render(o, "Agent-2").prompt)
        self.assertNotIn("secret plan", W.render(o, "Agent-4").prompt)

    def test_a_sleeper_keeps_it_and_its_wake_policy_counts_only_a_delivered_copy(self):
        s = game()
        s, _ = E.play_day(s, {"Agent-2": {"sleep": {"until": "wake_policy"}, "settings": {
            "wake_policy": {"signals": [], "from": ["Agent-1"], "source": "manual"}}},
            "Agent-3": {"sleep": {"until": "wake_policy"}, "settings": {
                "wake_policy": {"signals": [], "from": ["Agent-1"], "source": "manual"}}}})
        s, _ = E.play_day(s, {})
        self.assertFalse(s["seat"]["Agent-2"]["auto"]["awake"])
        fill_inbox(s, "Agent-3", "Agent-6")
        s, _ = E.play_day(s, {"Agent-1": {"messages": [{"to": ["Agent-2", "Agent-3"], "text": "wake up"}]}})
        s, _ = E.play_day(s, {})
        self.assertTrue(s["seat"]["Agent-2"]["auto"]["awake"])
        self.assertFalse(s["seat"]["Agent-3"]["auto"]["awake"])     # its inbox was full: it never got the message

    def test_an_offer_tag_counts_once_for_each_recipient_that_was_shown_it(self):
        s = game()
        s, _ = E.play_day(s, {"Agent-1": {"messages": [
            {"to": ["Agent-2", "Agent-3"], "text": "o", "tag": {"kind": "offer", "good": "bread", "number": 3}}]}})
        s, _ = E.play_day(s, {}, shown={"Agent-2": {"messages": [m for m in s["messages"]]},
                                        "Agent-3": {"messages": [m for m in s["messages"]]}})
        for seat in ("Agent-2", "Agent-3"):
            self.assertEqual(len(A.shown_yesterday(E.open_day(s), seat, "offer")), 1, msg=seat)
        self.assertEqual(A.shown_yesterday(E.open_day(s), "Agent-4", "offer"), [])


class TestWakeLimits(unittest.TestCase):
    def test_a_flooded_inbox_stays_inside_the_wake_ceilings_at_every_n(self):
        for n in (4, 6, 20, 50):
            seats = [f"Agent-{'x' * 15}{i:03d}" for i in range(n)]       # 24-byte names, the longest allowed
            s = E.new_state(seats, 9, 10, ON)
            top = E.group_size_max(s)
            rng = random.Random(n)
            for sender in seats[1:]:
                group = [seats[0]] + rng.sample([x for x in seats[1:] if x != sender], top - 1)
                s, _ = E.play_day(s, {sender: {"messages": [
                    {"to": group, "text": "é" * 200, "tag": {"kind": "status", "good": "bread", "number": 999999}},
                    {"to": "all", "text": "b" * 400}, {"to": seats[0], "text": "d" * 400}]}})
                if s["day"] >= 9:
                    break
            wake = W.render(E.open_day(s), seats[0])
            self.assertLessEqual(len(wake.prompt.encode("utf-8")), R.WAKE_BYTES, msg=n)
            self.assertLessEqual(W.count_tokens(wake.prompt)[0], R.WAKE_TOKENS, msg=n)


class GroupBot(B.Bot):
    """Each day: one group message to the next two seats, one broadcast, one direct message."""

    def decide(self, state):
        seats = state["seats"]
        i = seats.index(self.seat)
        group = [seats[(i + 1) % len(seats)], seats[(i + 2) % len(seats)]]
        return {"messages": [{"to": group, "text": f"{self.seat} to its group on day {state['day']}",
                              "tag": {"kind": "status", "good": "bread", "number": state["day"]}},
                             {"to": "all", "text": f"{self.seat} to all on day {state['day']}"},
                             {"to": seats[(i + 3) % len(seats)], "text": f"{self.seat} direct on {state['day']}"}]}


class TestAudit(unittest.TestCase):
    def play(self, path):
        seats = names(6)
        RN.play(path, seats, "7", {s: GroupBot(s) for s in seats}, days=4, switches=ON)

    def test_a_game_with_groups_audits_clean_and_proves_each_copy(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "run.sqlite"
            self.play(path)
            report = audit(path)
            self.assertEqual(report["absence"]["messages"]["leaks"], 0)
            self.assertGreater(report["proved_items"], 0)

    def test_the_audit_catches_a_wake_that_leaks_group_membership(self):
        """A roster that names who each other seat was grouped with shows a non-member the group: the run is played
        and audited with the same leaky code (so replay agrees), and the absence check must still refuse it."""
        real = W.roster_line

        def leaky(state, seat, viewer):
            mates = sorted({r for m in state["messages"].values() if m.get("group") and seat in m["to"] for r in m["to"]})
            return real(state, seat, viewer) + (f" | grouped with {', '.join(mates)}" if mates else "")
        W.roster_line = leaky
        try:
            with tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / "run.sqlite"
                self.play(path)
                with self.assertRaisesRegex(Exception, "leak"):
                    audit(path)
        finally:
            W.roster_line = real


if __name__ == "__main__":
    unittest.main()
