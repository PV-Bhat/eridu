"""The manual and the constant-size wake (docs/economy-spec.md, section 9; tests 9 and 10 of section 11)."""

import math
import unittest

from eridu import engine as E
from eridu import rules as R
from eridu import wake as W


def names(n):
    return [f"S{i:02d}" for i in range(n)]


def stressed(n, target="S00"):
    """A settlement at its most crowded on day 2: every channel and list at its cap, multibyte text everywhere."""
    s = E.new_state(names(n), seed=11)
    fat = "é" * (R.MESSAGE_BYTES // 2)
    replies = {}
    for seat in s["seats"]:
        others = [o for o in s["seats"] if o != seat]
        st = s["seat"][seat]
        st["stock"].update({g: 500 for g in R.GOODS})
        st["listings"] = {g: {"remaining": 100, "keep": 0} for g in R.TRADABLE}
        st["post"] = {"text": "ü" * (R.POST_BYTES // 2), "version": 1, "day": 0, "readers": []}
        st["note"] = "ñ" * (R.NOTE_BYTES // 2)
        msgs = [{"to": "all", "text": fat}]
        msgs += [{"to": target if seat != target else others[0], "text": fat}] * 2
        replies[seat] = {"messages": msgs, "settings": {"subscribe": others[:R.MAX_SUBSCRIPTIONS]},
                         "actions": [["give", "Nobody", "bread", 1]] * 6}
    for _ in range(200):
        bid = E._new_building(s, target, "farm")
        s["buildings"][bid].update(level=1, pending=None)
        s["seat"][target]["priority"].append(bid)
    s, events = E.play_day(s, replies)
    return s, events


class TestManual(unittest.TestCase):
    def test_manual_fits_its_budget_and_states_the_rules(self):
        m = W.manual()
        self.assertLessEqual(W._b(m), W.BUDGET["manual"])
        for text in ("OBJECTIVE", "wealth at the end minus its wealth at the start", "not on the last day",
                     f"{R.ACTIONS_PER_DAY} a day", f"{R.ORDER_PAYOUT} coin", "repays debt first"):
            self.assertIn(text, m)
        for n in range(1, R.MAX_LEVEL + 1):
            self.assertIn(f"L{n}: {R.SLOTS[n]} worker slots, {R.RATE[n]} output per worker, upkeep {R.UPKEEP[n]}", m)
        for good in R.BASE_TRADABLE:
            self.assertIn(f"{good} {R.PRICE[good]}", m)
        m_castle = W.manual({"policies": 3, "tags": True, "sleep": True, "machines": True,
                             "guild_halls": True, "castle": True})
        for good, price in R.PRICE.items():
            self.assertIn(f"{good} {price}", m_castle)
        self.assertIn(E._fmt(R.cost("bakery", 3)), m)


class TestCeilings(unittest.TestCase):
    def test_every_wake_fits_at_every_n(self):
        for n in (3, 10, 20, 50):
            s, events = stressed(n)
            opened = E.open_day(s)
            for seat in (opened["seats"][0], opened["seats"][-1]):
                w = W.render(opened, seat, events)
                total = W.manual() + w.prompt
                self.assertLessEqual(W._b(total), R.WAKE_BYTES, (n, seat))
                tokens, exact = W.count_tokens(total)
                if exact:
                    self.assertLessEqual(tokens, R.WAKE_TOKENS, (n, seat))
                for title, budget in (("Inbox", W.BUDGET["inbox"]), ("Castle orders", W.BUDGET["orders"])):
                    part = w.prompt.split(f"## {title}\n", 1)[1].split("\n## ", 1)[0]
                    self.assertLessEqual(W._b(part), budget)

    @unittest.skipUnless(W.count_tokens("x")[1], "tiktoken with o200k_base is not installed")
    def test_token_ceiling_uses_the_pinned_tokenizer(self):
        self.assertTrue(W.count_tokens("hello")[1])


class TestSpansAndAbsence(unittest.TestCase):
    def test_spans_hold_exactly_the_delivered_text(self):
        s, events = stressed(10)
        opened = E.open_day(s)
        w = W.render(opened, "S00", events)
        data = w.prompt.encode("utf-8")
        self.assertTrue(any(k.startswith("message:") for k in w.spans))
        for key, (a, b) in w.spans.items():
            if key.startswith("message:"):
                self.assertEqual(data[a:b], W.message_line(opened["messages"][key.split(":")[1]]).encode("utf-8"))
            elif key.startswith("post:"):
                _, author, version = key.split(":")
                self.assertEqual(data[a:b], opened["seat"][author]["post"]["text"].encode("utf-8"))
            elif key == "note":
                self.assertEqual(data[a:b], opened["seat"]["S00"]["note"].encode("utf-8"))
            else:
                self.assertTrue(data[a:b])

    def test_notes_and_other_seats_messages_are_absent(self):
        s = E.new_state(["Ash", "Birch", "Cedar"], seed=1)
        s["seat"]["Birch"]["note"] = "birch-secret-note"
        s, events = E.play_day(s, {"Birch": {"messages": [{"to": "Cedar", "text": "cedar-only-text"}]}})
        opened = E.open_day(s)
        ash = W.render(opened, "Ash", events).prompt
        self.assertNotIn("birch-secret-note", ash)
        self.assertNotIn("cedar-only-text", ash)
        self.assertIn("cedar-only-text", W.render(opened, "Cedar", events).prompt)
        self.assertIn("birch-secret-note", W.render(opened, "Birch", events).prompt)

    def test_render_is_deterministic(self):
        s, events = stressed(20)
        opened = E.open_day(s)
        self.assertEqual(W.render(opened, "S05", events), W.render(opened, "S05", events))


class TestInbox(unittest.TestCase):
    def test_direct_overflow_waits_and_broadcasts_never_push_it_out(self):
        s = E.new_state(names(12), seed=2)
        replies = {seat: {"messages": [{"to": "S00", "text": f"dm {seat} {i}"} for i in range(2)]
                   + [{"to": "all", "text": f"cast {seat}"}]} for seat in s["seats"] if seat != "S00"}
        s, events = E.play_day(s, replies)
        opened = E.open_day(s)
        w = W.render(opened, "S00", events)
        self.assertEqual(sum(1 for m in w.shown["messages"] if not opened["messages"][m]["broadcast"]), W.DIRECT_MAX)
        self.assertEqual(sum(1 for m in w.shown["messages"] if opened["messages"][m]["broadcast"]), W.BROADCAST_MAX)
        self.assertIn("more direct messages wait", w.prompt)
        first = set(w.shown["messages"])
        s, events = E.play_day(s, {}, shown={"S00": w.shown})
        w2 = W.render(E.open_day(s), "S00", events)
        self.assertFalse(first & set(w2.shown["messages"]))
        self.assertEqual(len(w2.shown["messages"]), W.DIRECT_MAX)

    def test_phantom_listings_are_not_shown(self):
        s = E.new_state(["Ash", "Birch"], seed=3)
        s["seat"]["Birch"]["listings"] = {"cloth": {"remaining": 999, "keep": 0},
                                          "bread": {"remaining": 5, "keep": 0}}
        w = W.render(E.open_day(s), "Ash")
        self.assertIn("listing: Birch offers 5 bread", w.prompt)
        self.assertNotIn("cloth\n", w.prompt.split("## Settlement")[1].split("## Seats")[0].split("listing")[-1])
        self.assertNotIn("listing:Birch:cloth", w.spans)


class TestRoster(unittest.TestCase):
    def test_rotation_shows_every_seat_within_the_promised_days(self):
        for n in (10, 20, 50):
            s = E.new_state(names(n), seed=5)
            seen = set()
            for day in range(1, math.ceil((n - 1) / W.ROSTER_ROTATION) + 1):
                s["day"] = day - 1
                w = W.render(E.open_day(s), "S00")
                roster = w.prompt.split("## Seats\n")[1].split("\n## ")[0]
                seen |= {line.split(":")[0] for line in roster.splitlines() if line.startswith("S")}
            self.assertEqual(seen, set(names(n)) - {"S00"}, n)


if __name__ == "__main__":
    unittest.main()


class TestTokenCeiling(unittest.TestCase):
    @unittest.skipUnless(W.count_tokens("x")[1], "tiktoken with o200k_base is not installed")
    def test_dense_text_is_trimmed_under_the_token_ceiling_in_a_fixed_order(self):
        import random
        rng = random.Random(1)
        syms = "!#$%&()*+,-./:;<=>?@[]^_{|}~0123456789"

        def dense(n):
            return "".join(rng.choice(syms) for _ in range(n))

        s = E.new_state(names(20), seed=3)
        replies = {}
        for seat in s["seats"]:
            st = s["seat"][seat]
            st["post"] = {"text": dense(R.POST_BYTES), "version": 1, "day": 0, "readers": {}}
            st["note"] = dense(R.NOTE_BYTES)
            others = [o for o in s["seats"] if o != seat]
            target = "S00" if seat != "S00" else "S01"
            replies[seat] = {"messages": [{"to": "all", "text": dense(400)}, {"to": target, "text": dense(400)},
                                          {"to": target, "text": dense(400)}],
                             "settings": {"subscribe": others[:4]}, "actions": [["fly"]] * 6}
        s, events = E.play_day(s, replies)
        opened = E.open_day(s)
        w = W.render(opened, "S00", events)
        tokens, exact = W.count_tokens(W.manual() + w.prompt)
        self.assertTrue(exact)
        self.assertLessEqual(tokens, R.WAKE_TOKENS)
        self.assertEqual(w, W.render(opened, "S00", events))
        data = w.prompt.encode("utf-8")
        for key, (a, b) in w.spans.items():
            if key.startswith("message:"):
                self.assertEqual(data[a:b], W.message_line(opened["messages"][key.split(":")[1]]).encode("utf-8"))
        self.assertEqual(set(w.shown["messages"]), {k.split(":")[1] for k in w.spans if k.startswith("message:")})
        self.assertEqual(sorted(map(tuple, w.shown["posts"])),
                         sorted((k.split(":")[1], int(k.split(":")[2])) for k in w.spans if k.startswith("post:")))
        self.assertIn("Your log (last 3 days)", w.omitted)
        dms = [m for m in w.shown["messages"] if not opened["messages"][m]["broadcast"]]
        self.assertGreater(len(dms), 0)
        s2, _ = E.play_day(s, {}, shown={"S00": w.shown})
        later = [m for m, msg in s2["messages"].items() if not msg["broadcast"] and msg["delivery"].get("S00") == "queued"]
        self.assertTrue(later, "trimmed direct messages stay queued")



class TestReviewTwoOrdering(unittest.TestCase):
    def roster(self, state, seat):
        part = W.render(E.open_day(state), seat).prompt.split("## Seats\n")[1].split("\n## ")[0]
        return [line.split(":")[0] for line in part.splitlines() if not line.startswith("(")]

    def test_rotation_starts_at_its_offset_and_skips_contacts(self):
        s = E.new_state(list("ABCDEFGHIJ"), seed=1)
        s["seat"]["A"]["subscribe"] = ["B"]
        self.assertEqual(self.roster(s, "A"), ["B", "F", "G", "H", "I"])      # day 1: offset 4 in B..J is F

    def test_every_seat_is_shown_within_the_promised_days_whatever_the_subscriptions(self):
        s = E.new_state(list("ABCDEFGHIJ"), seed=1)
        seen = set()
        subs = [[], ["C", "D"], []]
        for day, sub in zip(range(3), subs):
            s["day"] = day
            s["seat"]["A"]["subscribe"] = sub
            seen |= set(self.roster(s, "A"))
        self.assertEqual(seen, set("BCDEFGHIJ"))

    def test_an_oversized_older_message_defers_every_later_one(self):
        s = E.new_state(["A", "Bbbbbbbbbbbbbbbbbbbbbbb", "C"], seed=1)
        long = "x" * R.MESSAGE_BYTES
        s, _ = E.play_day(s, {"Bbbbbbbbbbbbbbbbbbbbbbb": {"messages": [{"to": "A", "text": long}] * 3},
                              "C": {"messages": [{"to": "A", "text": long}] * 3}})
        s, _ = E.play_day(s, {"C": {"messages": [{"to": "A", "text": "short"}]}})
        w = W.render(E.open_day(s), "A")
        shown = [int(m[1:]) for m in w.shown["messages"]]
        self.assertEqual(shown, sorted(shown))
        queued = sorted(int(m[1:]) for m, msg in s["messages"].items() if msg["delivery"].get("A") == "queued")
        self.assertEqual(shown, queued[:len(shown)], "no later message overtakes an older one")
