"""Regression tests for Sol's review of stage 1 slices 2 to 4 (docs/reviews/stage1-slices2-4-sol-6.2-high.md).
Each test is one confirmed defect's reproduction."""

import json
import sqlite3
import tempfile
import threading
import unittest
from contextlib import closing
from pathlib import Path
from unittest import mock

from eridu import bots as B
from eridu import engine as E
from eridu import observer as O
from eridu import runner as RN
from eridu import wake as W
from eridu.audit import AuditError, audit
from eridu.llm import ClaudeCLI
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


class Dropper(B.Chatty):
    """An in-process adapter that reports a payload without one message's text: a lying transport."""

    def __call__(self, system, prompt, keys=None):
        reply, meta = super().__call__(system, prompt, keys)
        cut = prompt.split("from ")[0] if "\nfrom " in prompt else prompt
        return reply, {**meta, "sent": cut}


class TestPayloadProof(Base):
    def test_a_payload_that_lost_its_messages_is_not_proved(self):
        names = seats(3)
        backends = cast(names, (B.Chatty,))
        backends["S01"] = Dropper("S01")
        with self.assertRaises(RN.RunStopped):
            RN.play(self.path, names, 1, backends, days=4, rate_limit_wait=0)
        rows = self.sql("SELECT day, accepted FROM attempts WHERE seat = 'S01' ORDER BY day, try, attempt")
        self.assertTrue(any(day >= 2 and not ok for day, ok in rows))

    def test_the_audit_checks_the_stored_payload_itself(self):
        names = seats(3)
        RN.play(self.path, names, 1, cast(names, (B.Chatty,)), days=2)
        receipt = json.loads(self.sql("SELECT receipt FROM attempts WHERE day = 2 AND seat = 'S01'")[0][0])
        for change in ({"sent": receipt["sent"].replace("from", "frum")}, {"launched": False},
                       {"seat": "S02"}, {"round": 1}, {"sent": ""}):
            bad = {**receipt, **change}
            self.sql("UPDATE attempts SET receipt = ? WHERE day = 2 AND seat = 'S01'", json.dumps(bad))
            with self.assertRaises(AuditError, msg=change):
                audit(self.path)
        self.sql("UPDATE attempts SET receipt = ? WHERE day = 2 AND seat = 'S01'", json.dumps(receipt))
        audit(self.path)


class TestAuditSemantics(Base):
    def play_with(self, render, days=3):
        names = seats(3)
        with mock.patch.object(RN.W, "render", render):
            RN.play(self.path, names, 2, cast(names, (B.Chatty, B.Builder)), days=days)
            return names

    def test_a_renderer_that_leaks_a_note_is_caught(self):
        real = W.render

        class Secret(B.Builder):
            def decide(self, state):
                return {**super().decide(state), "note": f"PRIVATE NOTE of {self.seat} on day {state['day']}"}

        def leaky(state, seat, history=()):
            w = real(state, seat, history)
            other = next(s for s in state["seats"] if s != seat)
            note = state["seat"][other]["note"]
            if note:
                w.prompt += f"Context: {note}\n"
            return w

        with mock.patch.object(RN.W, "render", leaky):
            RN.play(self.path, seats(3), 2, cast(seats(3), (Secret,)), days=3)
            with self.assertRaisesRegex(AuditError, "may not see"):
                audit(self.path)

    def test_a_renderer_that_shows_an_unsubscribed_post_is_caught(self):
        real = W.render

        def nosy(state, seat, history=()):
            w = real(state, seat, history)
            other = next((s for s in state["seats"] if s != seat and state["seat"][s]["post"]["version"]), None)
            if other and other not in state["seat"][seat]["subscribe"]:
                post = state["seat"][other]["post"]
                start = len(w.prompt.encode("utf-8")) + len(f"[{other} v{post['version']}] ".encode("utf-8"))
                w.prompt += f"[{other} v{post['version']}] {post['text']}\n"
                w.spans[f"post:{other}:{post['version']}"] = (start, start + len(post["text"].encode("utf-8")))
                w.shown["posts"].append([other, post["version"]])
            return w

        names = seats(3)
        RN.play(self.path, names, 2, cast(names, (B.Builder,)), days=1)
        with mock.patch.object(RN.W, "render", nosy):
            path2 = self.dir / "two.sqlite"
            RN.play(path2, names, 2, cast(names, (B.Builder,)), days=3)
            with self.assertRaisesRegex(AuditError, "without a subscription"):
                audit(path2)

    def test_a_shown_message_without_a_span_and_a_fake_listing_span_are_caught(self):
        real = W.render

        def no_span(state, seat, history=()):
            w = real(state, seat, history)
            for key in [k for k in w.spans if k.startswith("message:")]:
                del w.spans[key]
            return w

        with mock.patch.object(RN.W, "render", no_span):
            RN.play(self.path, seats(3), 2, cast(seats(3), (B.Chatty,)), days=3)
            with self.assertRaisesRegex(AuditError, "has no span"):
                audit(self.path)

        def fake_listing(state, seat, history=()):
            w = real(state, seat, history)
            w.spans["listing:S00:bread"] = (0, 1)
            return w

        path2 = self.dir / "two.sqlite"
        with mock.patch.object(RN.W, "render", fake_listing):
            RN.play(path2, seats(3), 2, cast(seats(3), (B.Builder,)), days=2)
            with self.assertRaises(AuditError):
                audit(path2)

    def test_a_message_inside_a_longer_authorized_one_is_not_a_leak(self):
        class Pilot(B.Idle):
            def decide(self, state):
                if self.seat == "S00" and state["day"] == 1:
                    return {"messages": [{"to": "S01", "text": "pilot plan"},
                                         {"to": "S02", "text": "pilot plan extended"}]}
                return {}

        names = seats(3)
        RN.play(self.path, names, 1, {s: Pilot(s) for s in names}, days=3)
        report = audit(self.path)
        self.assertEqual(report["absence"]["messages"]["leaks"], 0)


class TestCrashesAndStops(Base):
    def test_a_crash_mid_dispatch_keeps_the_calls_that_happened(self):
        names = seats(3)

        class Boom(B.Idle):
            def __call__(self, system, prompt, keys=None):
                raise KeyboardInterrupt("the runner dies during this call")

        backends = cast(names)
        backends["S02"] = Boom("S02")
        with self.assertRaises(KeyboardInterrupt):
            RN.play(self.path, names, 1, backends, days=2)
        done = self.sql("SELECT seat FROM attempts WHERE day = 1")
        self.assertTrue(done, "calls that returned before the crash are recorded")
        RN.play(self.path, names, 1, cast(names), days=2)
        self.assertIn((1, 1), self.sql("SELECT day, try FROM aborted"))
        self.assertEqual(self.sql("SELECT reason FROM aborted WHERE day = 1 AND try = 1")[0][0][:11], "interrupted")
        audit(self.path)

    def test_three_interrupted_tries_are_recorded_and_stop_the_run(self):
        names = seats(3)
        with mock.patch.object(RN.E, "resolve_day", side_effect=KeyboardInterrupt("crash")):
            for _ in range(3):
                with self.assertRaises(KeyboardInterrupt):
                    RN.play(self.path, names, 1, cast(names), days=2)
        with self.assertRaises(RN.RunStopped):
            RN.play(self.path, names, 1, cast(names), days=2, probe=lambda _: self.fail("probed after final try"))
        self.assertEqual(len(self.sql("SELECT * FROM aborted WHERE day = 1")), 3)

    def test_a_streak_stop_survives_a_restart(self):
        names = seats(4)
        backends = cast(names)
        backends["S00"] = B.Flaky("S00", {(1, "*"), (2, "*"), (3, "*")})
        with self.assertRaises(RN.RunStopped):
            RN.play(self.path, names, 1, backends, days=5)
        with self.assertRaises(RN.RunStopped):
            RN.play(self.path, names, 1, cast(names), days=5)
        self.assertEqual(audit(self.path)["days"], 2)

    def test_real_backends_need_a_probe_and_days_must_be_whole(self):
        names = seats(2)
        backends = {s: ClaudeCLI("x") for s in names}
        with self.assertRaises(ValueError):
            RN.play(self.path, names, 1, backends, days=2)
        with self.assertRaises(ValueError):
            RN.play(self.path, names, 1, cast(names), days=True)


class TestDecode(unittest.TestCase):
    def test_deep_nesting_and_non_object_replies_are_unparseable(self):
        self.assertEqual(RN.decode("[" * 1500 + "]" * 1500), "unparseable")
        self.assertEqual(RN.decode('{"actions": ' + "[" * 1500 + "]" * 1500 + "}"), "unparseable")
        self.assertEqual(RN.decode('[{"actions": [["build", "house"]]}]'), "unparseable")
        self.assertEqual(RN.decode('Sure. {"actions": []} Done.'), {"actions": []})
        self.assertEqual(RN.decode("{}"), {})


class TestFingerprintAndExport(Base):
    def test_a_journal_from_other_rules_fails_audit_and_export(self):
        names = seats(3)
        RN.play(self.path, names, 1, cast(names), days=2)
        config = json.loads(self.sql("SELECT config FROM head")[0][0])
        config["rules_sha256"] = "retired-rules"
        self.sql("UPDATE head SET config = ?", json.dumps(config))
        with self.assertRaisesRegex(AuditError, "fingerprint"):
            audit(self.path)
        with self.assertRaises(AuditError):
            O.export(self.path, self.dir / "out")

    def test_tampered_public_proof_events_fail_the_audit(self):
        names = seats(3)
        RN.play(self.path, names, 1, cast(names, (B.Chatty,)), days=3)
        seq, record = next((q, r) for q, r in self.sql("SELECT seq, record FROM events")
                           if '"channel_delivery_checked"' in r)
        data = json.loads(record)
        data["outcome"]["data"]["data"]["start"] = -100
        self.sql("UPDATE events SET record = ? WHERE seq = ?", json.dumps(data), seq)
        with self.assertRaisesRegex(AuditError, "proof and attempt events"):
            audit(self.path)

    def test_a_snapshot_with_wrong_holdings_fails_even_if_its_ledger_agrees(self):
        names = seats(3)
        RN.play(self.path, names, 1, cast(names), days=2)
        real = O.snapshot

        def padded(state):
            snap = real(state)
            seat = next(iter(snap["seats"].values()))
            seat["stock"]["bread"] += 100
            seat["ledger"]["coin"] += 1
            seat["ledger"]["debt"] += 1
            return snap

        with mock.patch.object(O, "snapshot", padded):
            with self.assertRaises(O.ExportError):
                O.export(self.path, self.dir / "out")

    def test_failed_seats_reach_the_daily_summary_and_phase_states_end_at_the_snapshot(self):
        names = seats(3)
        backends = cast(names)
        backends["S02"] = B.Flaky("S02", {(2, "*")})
        RN.play(self.path, names, 1, backends, days=3)
        O.export(self.path, self.dir / "out")
        days = json.loads((self.dir / "out/observer/aggregates/daily_summary.json").read_text())["days"]
        self.assertEqual(days[1]["failed_seats"], ["S02"])
        snap = json.loads((self.dir / "out/observer/snapshots/day-002.json").read_text())
        self.assertEqual(set(snap["phases"]), set(E.PHASES))
        self.assertEqual(snap["phases"]["close"]["S00"]["stock"], snap["seats"]["S00"]["stock"])

    def test_a_stopped_day_zero_journal_exports(self):
        names = seats(3)
        backends = cast(names)
        for s in ("S00", "S01"):
            backends[s] = B.Flaky(s, {(1, "*")})
        with self.assertRaises(RN.RunStopped):
            RN.play(self.path, names, 1, backends, days=3)
        O.export(self.path, self.dir / "out")
        manifest = json.loads((self.dir / "out/observer/run_manifest.json").read_text())
        self.assertEqual((manifest["status"], manifest["committed_days"]), ("stopped", 0))

    def test_reusing_an_output_folder_leaves_no_stale_days(self):
        names = seats(3)
        RN.play(self.path, names, 1, cast(names), days=3)
        out = self.dir / "out"
        O.export(self.path, out)
        short = self.dir / "short" / "run.sqlite"
        short.parent.mkdir()
        RN.play(short, names, 1, cast(names), days=1)
        O.export(short, out)
        self.assertEqual(sorted(p.name for p in (out / "observer" / "events").glob("day-*.jsonl")), ["day-001.jsonl"])

    def test_no_commit_can_land_during_an_export(self):
        names = seats(3)
        RN.play(self.path, names, 1, cast(names), days=2)
        entered, release = threading.Event(), threading.Event()
        real = O._write_export

        def slow(*args):
            entered.set()
            release.wait(5)
            return real(*args)

        result = {}

        def writer():
            entered.wait(5)
            try:
                with closing(sqlite3.connect(self.path, timeout=0.2)) as db, db:
                    db.execute("UPDATE head SET round = round WHERE id = 1")
                result["wrote"] = True
            except sqlite3.OperationalError:
                result["wrote"] = False
            release.set()

        t = threading.Thread(target=writer)
        t.start()
        with mock.patch.object(O, "_write_export", slow):
            O.export(self.path, self.dir / "out")
        t.join()
        self.assertFalse(result["wrote"])


class TestSurvivors(Base):
    def test_every_proved_item_has_a_public_proof_event(self):
        names = seats(3)
        RN.play(self.path, names, 1, cast(names, (B.Chatty, B.Builder)), days=3)
        report = audit(self.path)
        proofs = sum('"channel_delivery_checked"' in r for (r,) in self.sql("SELECT record FROM events"))
        self.assertEqual(proofs, report["proved_items"])
        self.assertGreater(proofs, 0)

    def test_dispatch_references_must_be_unique(self):
        names = seats(3)
        RN.play(self.path, names, 1, cast(names), days=2)
        receipt = json.loads(self.sql("SELECT receipt FROM attempts WHERE day = 1 AND seat = 'S00'")[0][0])
        other = json.loads(self.sql("SELECT receipt FROM attempts WHERE day = 1 AND seat = 'S01'")[0][0])
        other["dispatch_ref"] = receipt["dispatch_ref"]
        self.sql("UPDATE attempts SET receipt = ? WHERE day = 1 AND seat = 'S01'", json.dumps(other))
        with self.assertRaisesRegex(AuditError, "dispatch reference"):
            audit(self.path)

    def test_a_failure_on_a_later_try_counts_toward_the_streak(self):
        names = seats(4)
        backends = cast(names)
        backends["S00"] = B.Flaky("S00", {(1, 1), (1, 2)})                 # day 1 try 1: S00 and S01 fail
        backends["S01"] = B.Flaky("S01", {(1, 1), (1, 2)})
        backends["S02"] = B.Flaky("S02", {(1, 2), (1, 3), (2, "*"), (3, "*")})    # S02 fails day 1 try 2 only
        with self.assertRaisesRegex(RN.RunStopped, "S02 would fail 3 days in a row"):
            RN.play(self.path, names, 1, backends, days=5)


class TestWakeSurvivors(unittest.TestCase):
    def test_broadcasts_follow_todays_seat_order_and_every_subscription_shows(self):
        s = E.new_state(seats(6), 1)
        s, _ = E.play_day(s, {x: {"messages": [{"to": "all", "text": f"cast from {x}"}], "post": f"post of {x}"}
                              for x in s["seats"]} | {"S00": {"settings": {"subscribe": ["S01", "S02", "S03", "S04"]},
                                                              "post": "post of S00"}})
        opened = E.open_day(s)
        w = W.render(opened, "S00")
        order = opened["today"]["order"]
        casts = [opened["messages"][m]["from"] for m in w.shown["messages"] if opened["messages"][m]["broadcast"]]
        self.assertEqual(casts, [x for x in order if x != "S00"][:len(casts)])
        self.assertEqual(sorted(a for a, _ in w.shown["posts"]), ["S00", "S01", "S02", "S03", "S04"])

    def test_a_dm_sender_appears_in_the_roster(self):
        s = E.new_state(seats(12), 1)
        s, events = E.play_day(s, {"S09": {"messages": [{"to": "S00", "text": "hello there"}]}})
        w = W.render(E.open_day(s), "S00", events)
        roster = w.prompt.split("## Seats\n")[1].split("\n## ")[0]
        self.assertTrue(roster.startswith("S09:"))

    def test_equal_snapshots_render_equal_bytes(self):
        s = E.new_state(seats(3), 1)
        for x in s["seats"]:
            s["seat"][x]["stock"].update(cloth=20, furniture=20)
        s, events = E.play_day(s, {"S00": {"actions": [["deliver", "o1", "furniture", 1], ["deliver", "o1", "cloth", 1],
                                                       ["deliver", "o1", "bread", 1]]}})
        opened = E.open_day(s)
        again = json.loads(json.dumps(opened, sort_keys=True))
        self.assertEqual(W.render(opened, "S00", events).prompt, W.render(again, "S00", events).prompt)


class TestEngineSurvivors(unittest.TestCase):
    def test_orders_expire_in_id_order(self):
        s = E.new_state(seats(6), 1)
        for x in s["seats"]:
            s["seat"][x]["stock"].update(cloth=20, furniture=20)
        s, _ = E.play_day(s, {"S00": {"actions": [["deliver", "o2", "bread", 1], ["deliver", "o1", "bread", 1]]}})
        for _ in range(5):
            s, events = E.play_day(s, {})
        expired = [e["data"]["order"] for e in events if e["type"] == "commission_closed"]
        self.assertEqual(expired, ["o1", "o2"])


if __name__ == "__main__":
    unittest.main()
