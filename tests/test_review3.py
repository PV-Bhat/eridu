"""Regression tests for Sol's third stage 1 review (docs/reviews/stage1-review3-sol-6.2-high.md)."""

import json
import random
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest import mock

from eridu import bots as B
from eridu import engine as E
from eridu import llm
from eridu import observer as O
from eridu import rules as R
from eridu import runner as RN
from eridu import wake as W
from eridu.audit import AuditError, audit
from eridu.transport import Wake, send
from tests.test_runner import cast, seats


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.path = self.dir / "game" / "run.sqlite"
        self.path.parent.mkdir()

    def tearDown(self):
        self.tmp.cleanup()

    def sql(self, query, *args):
        with closing(sqlite3.connect(self.path)) as db, db:
            return db.execute(query, args).fetchall()


class TestProviderMetadata(Base):
    def test_model_ids_cannot_carry_text_into_public_files(self):
        def leaky(system, prompt, keys=None):
            return {}, {"model_ids": [prompt, "ok-model"], "model_source": "free text here!", "model_requested": prompt}

        receipt, _ = send(leaky, "sys", Wake("A", 1, "a private wake\nwith lines", {}))
        self.assertEqual(receipt.model_ids, ("ok-model",))
        self.assertEqual((receipt.model_source, receipt.model_requested), ("", "unknown"))


class TestCrashes(Base):
    def test_a_crash_before_the_stop_is_written_still_stops_on_resume(self):
        names = seats(4)
        backends = cast(names)
        backends["S00"] = B.Flaky("S00", {(1, "*"), (2, "*"), (3, "*")})
        with mock.patch.object(RN, "_stop", side_effect=KeyboardInterrupt("crash before the stop is written")):
            with self.assertRaises(KeyboardInterrupt):
                RN.play(self.path, names, 1, backends, days=5)
        self.assertEqual(self.sql("SELECT * FROM stopped"), [])
        with self.assertRaisesRegex(RN.RunStopped, "S00 would fail 3 days in a row"):
            RN.play(self.path, names, 1, cast(names), days=5)
        self.assertEqual(len(self.sql("SELECT * FROM stopped")), 1)

    def test_a_stop_and_its_abort_are_written_together(self):
        names = seats(4)
        backends = cast(names)
        backends["S00"] = B.Flaky("S00", {(1, "*"), (2, "*"), (3, "*")})
        with self.assertRaises(RN.RunStopped):
            RN.play(self.path, names, 1, backends, days=5)
        self.assertEqual(self.sql("SELECT day FROM stopped"), [(3,)])
        self.assertIn((3, 1), self.sql("SELECT day, try FROM aborted"))

    def test_calls_cut_off_mid_flight_are_recorded_and_count_as_tries(self):
        names = seats(3)

        class Boom(B.Idle):
            calls = 0

            def __call__(self, system, prompt, keys=None):
                Boom.calls += 1
                raise KeyboardInterrupt("the runner dies during every call")

        for _ in range(3):
            with self.assertRaises(KeyboardInterrupt):
                RN.play(self.path, names, 1, {s: Boom(s) for s in names}, days=2)
        rows = self.sql("SELECT receipt FROM attempts")
        self.assertEqual(len(rows), Boom.calls)
        self.assertTrue(all(json.loads(r)["transport"] == "interrupted" for (r,) in rows))
        with self.assertRaises(RN.RunStopped):
            RN.play(self.path, names, 1, cast(names), days=2)
        self.assertEqual(len(self.sql("SELECT * FROM aborted WHERE day = 1")), 3)

    def test_play_turns_off_retries_inside_backends(self):
        class Retrying(B.Idle):
            internal_retries = True

        names = seats(3)
        backends = {s: Retrying(s) for s in names}
        RN.play(self.path, names, 1, backends, days=1)
        self.assertTrue(all(b.internal_retries is False for b in backends.values()))


class TestPayloadAndSpans(Base):
    def test_extra_bytes_after_an_intact_wake_fail_the_audit(self):
        class Padded(B.Idle):
            def __call__(self, system, prompt, keys=None):
                reply, meta = super().__call__(system, prompt, keys)
                return reply, {**meta, "sent": prompt + "\nContext: something private"}

        names = seats(3)
        backends = cast(names)
        backends["S01"] = Padded("S01")
        RN.play(self.path, names, 1, backends, days=2)
        with self.assertRaisesRegex(AuditError, "more or less"):
            audit(self.path)

    def test_a_short_leak_in_any_wording_is_caught(self):
        real = W.render

        class Tiny(B.Builder):
            def decide(self, state):
                return {**super().decide(state), "note": "abcd"}

        def leaky(state, seat, history=()):
            w = real(state, seat, history)
            other = next(s for s in state["seats"] if s != seat)
            if state["seat"][other]["note"]:
                w.prompt += f"Context: {state['seat'][other]['note']}\n"
            return w

        with mock.patch.object(RN.W, "render", leaky):
            RN.play(self.path, seats(3), 2, cast(seats(3), (Tiny,)), days=3)
            with self.assertRaisesRegex(AuditError, "may not see"):
                audit(self.path)

    def test_a_message_that_looks_like_a_heading_is_not_a_false_leak(self):
        class Heading(B.Idle):
            def decide(self, state):
                if self.seat == "S00" and state["day"] == 1:
                    return {"messages": [{"to": "S01", "text": "## Inbox"}, {"to": "S02", "text": "## Posts"}]}
                return {}

        names = seats(3)
        RN.play(self.path, names, 1, {s: Heading(s) for s in names}, days=3)
        audit(self.path)

    def test_a_fake_refusal_span_fails(self):
        real = W.render

        def fake(state, seat, history=()):
            w = real(state, seat, history)
            w.spans["log:1:0"] = (0, 1)
            return w

        with mock.patch.object(RN.W, "render", fake):
            RN.play(self.path, seats(3), 2, cast(seats(3), (B.Builder,)), days=2)
            with self.assertRaisesRegex(AuditError, "log lines"):
                audit(self.path)

    def test_events_beyond_the_committed_head_fail(self):
        names = seats(3)
        RN.play(self.path, names, 1, cast(names), days=2)
        seq, record = self.sql("SELECT seq, record FROM events ORDER BY seq DESC LIMIT 1")[0]
        late = json.loads(record)
        late["day"] = late["round"] = 3
        self.sql("INSERT INTO events (round, ordinal, record) VALUES (3, 0, ?)", json.dumps(late))
        with self.assertRaisesRegex(AuditError, "outside its committed days"):
            audit(self.path)


class TestTokensAndText(unittest.TestCase):
    def test_special_token_text_is_counted_not_refused(self):
        self.assertTrue(W.count_tokens("<|endoftext|> and <|fim_prefix|>")[1])
        s = E.new_state(seats(3), 1)
        s, _ = E.play_day(s, {"S00": {"post": "<|endoftext|>"}})
        W.render(E.open_day(s), "S00")

    def test_the_seats_own_post_is_trimmed_last(self):
        rng = random.Random(1)
        dense = lambda n: "".join(rng.choice("!#$%&()*+,-./:;<=>?@[]^_{|}~0123456789") for _ in range(n))
        s = E.new_state(seats(50), seed=3)
        replies = {}
        for seat in s["seats"]:
            st = s["seat"][seat]
            st["post"] = {"text": dense(R.POST_BYTES), "version": 1, "day": 0, "readers": {}}
            st["note"] = dense(R.NOTE_BYTES)
            st["listings"] = {g: {"remaining": 100, "keep": 0} for g in R.TRADABLE}
            st["stock"].update({g: 500 for g in R.GOODS})
            others = [o for o in s["seats"] if o != seat]
            target = "S00" if seat != "S00" else "S01"
            replies[seat] = {"messages": [{"to": "all", "text": dense(400)}, {"to": target, "text": dense(400)},
                                          {"to": target, "text": dense(400)}],
                             "settings": {"subscribe": others[:4]}, "actions": [["fly", dense(110)]] * 4}
        for _ in range(200):
            bid = E._new_building(s, "S00", "farm")
            s["buildings"][bid].update(level=1, pending=None)
        s, events = E.play_day(s, replies)
        opened = E.open_day(s)
        w = W.render(opened, "S00", events)
        casts = sum(1 for m in w.shown["messages"] if opened["messages"][m]["broadcast"])
        self.assertLess(casts, W.BROADCAST_MAX, "trimming must reach the broadcasts for this test to mean anything")
        self.assertIn(["S00", 1], w.shown["posts"], "the seat's own post outlasts subscribed posts and broadcasts")
        self.assertLessEqual(W.count_tokens(W.manual() + w.prompt)[0], R.WAKE_TOKENS)

    def test_the_compact_order_line_does_not_depend_on_key_order(self):
        s = E.new_state(seats(20), 1)
        opened = E.open_day(s)
        again = json.loads(json.dumps(opened))
        for o in again["orders"].values():
            o["basket"] = dict(reversed(list(o["basket"].items())))
        self.assertEqual(W.render(opened, "S00").prompt, W.render(again, "S00").prompt)


class TestReplies(unittest.TestCase):
    def test_two_reply_objects_are_unparseable(self):
        self.assertEqual(RN.decode('{"actions": [["build", "house"]]}{"post": "x"}'), "unparseable")
        self.assertEqual(RN.decode('Plan: {"actions": []} then {"post": "x"}'), "unparseable")

    def test_deep_nesting_in_a_cli_reply_is_unparseable_not_a_crash(self):
        # The decoder's recursion ceiling depends on the Python build and
        # native stack. 3.12.16 on Linux can decode the original 3000 levels.
        for depth in (3000, 100_000):
            text = '{"actions": ' + "[" * depth + "]" * depth + "}"
            reply, out = llm._parse(text, {})
            try:
                json.JSONDecoder(strict=False).raw_decode(text)
            except RecursionError:
                self.assertIsNone(reply)
                self.assertIn("unparseable", out.get("error", ""))
                return
            self.assertIsInstance(reply["actions"], list)
        self.fail("The test did not exercise a decoder recursion error")

    def test_null_fields_are_refusals(self):
        s, _ = E.play_day(E.new_state(seats(3), 1), {"S00": {"actions": None, "settings": None}})
        self.assertEqual(sum(line["text"].startswith("refused") for line in s["log"]["S00"]), 2)


class TestInboxCap(unittest.TestCase):
    def test_a_full_inbox_refuses_new_direct_messages(self):
        s = E.new_state(seats(10), 1)
        for _ in range(3):
            s, _ = E.play_day(s, {x: {"messages": [{"to": "S00", "text": f"hello from {x}"}] * 3}
                                  for x in s["seats"] if x != "S00"})
        waiting = sum(1 for m in s["messages"].values() if m["delivery"].get("S00") == "queued")
        self.assertLessEqual(waiting, R.PENDING_INBOX)
        refused = [line for x in s["seats"] for line in s["log"][x] if "waiting messages" in line["text"]]
        self.assertTrue(refused)


class TestExportReconciliation(Base):
    def test_compensating_aggregate_errors_and_wrong_phase_states_fail(self):
        names = seats(3)
        RN.play(self.path, names, 1, cast(names), days=2)
        real_analyze, real_phases = O.analyze, O.phase_states

        def shifted(snapshots, events):
            days = real_analyze(snapshots, events)
            days[0]["components"]["coin"] += 10
            days[0]["components"]["debt"] += 10
            return days

        with mock.patch.object(O, "analyze", shifted):
            with self.assertRaises(O.ExportError):
                O.export(self.path, self.dir / "out")

        def padded(previous, events):
            out = real_phases(previous, events)
            out["open"]["S00"]["stock"]["bread"] += 999
            return out

        with mock.patch.object(O, "phase_states", padded):
            with self.assertRaises(O.ExportError):
                O.export(self.path, self.dir / "out")

    def test_exported_events_carry_seq_try_and_phase_order(self):
        names = seats(3)
        RN.play(self.path, names, 1, cast(names), days=2)
        O.export(self.path, self.dir / "out")
        rows = [json.loads(line) for line in
                (self.dir / "out/observer/events/day-002.jsonl").read_text(encoding="utf-8").splitlines()]
        seqs = [r["seq"] for r in rows]
        self.assertEqual(seqs, sorted(seqs))
        self.assertTrue(all(r["try"] == 1 and r["phase_order"] == E.PHASES.index(r["phase"]) for r in rows))


if __name__ == "__main__":
    unittest.main()


class TestBroadcastFairness(unittest.TestCase):
    def test_every_broadcast_reaches_some_seats_when_everyone_broadcasts(self):
        s = E.new_state(seats(6), 1)
        s, _ = E.play_day(s, {x: {"messages": [{"to": "all", "text": f"news from {x}"}]} for x in s["seats"]})
        opened = E.open_day(s)
        shown = {x: W.render(opened, x).shown["messages"] for x in opened["seats"]}
        for mid, m in opened["messages"].items():
            reach = sum(mid in ids for ids in shown.values())
            self.assertGreaterEqual(reach, 3, f"{m['from']}'s broadcast reached only {reach} seats")
