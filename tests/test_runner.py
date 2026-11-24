"""The stage 1 runner and the delivery audit (build plan C2, C3.1, C4)."""

import pytest
import json
import sqlite3
import tempfile
import time
import unittest
from contextlib import closing
from pathlib import Path
from unittest import mock

from eridu import bots as B
from eridu import engine as E
from eridu import runner as RN
from eridu.audit import AuditError, audit
from eridu.llm import ClaudeCLI
from eridu.transport import Wake, send


def seats(n):
    return [f"S{i:02d}" for i in range(n)]


def cast(names, kinds=(B.Builder, B.Chatty, B.Idle)):
    return {s: kinds[i % len(kinds)](s) for i, s in enumerate(names)}


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "run.sqlite"

    def tearDown(self):
        self.tmp.cleanup()

    def rows(self, sql, *args):
        with closing(sqlite3.connect(self.path)) as db:
            return db.execute(sql, args).fetchall()


class TestPlay(Base):
    def test_a_bot_game_commits_every_day_and_passes_the_audit(self):
        names = seats(5)
        final = RN.play(self.path, names, 3, cast(names), days=6, workers=3)
        self.assertEqual(final["day"], 6)
        report = audit(self.path)
        self.assertEqual(report["days"], 6)
        self.assertGreater(report["proved_items"], 0)
        self.assertEqual(self.rows("SELECT COUNT(*) FROM attempts")[0][0], 5 * 6)
        self.assertEqual(self.rows("SELECT COUNT(*) FROM attempts WHERE accepted = 1")[0][0], 5 * 6)

    def test_the_game_equals_a_direct_engine_game(self):
        names = seats(4)
        final = RN.play(self.path, names, 9, {s: B.Idle(s) for s in names}, days=5)
        s = E.new_state(names, 9, 5)
        for _ in range(5):
            s, _ = E.play_day(s, {n: {} for n in names})
        self.assertEqual(final, s)

    def test_attempt_telemetry_is_public_and_text_is_private(self):
        names = seats(3)
        RN.play(self.path, names, 1, cast(names), days=2)
        records = [json.loads(r) for (r,) in self.rows("SELECT record FROM events")]
        attempts = [r["outcome"]["data"] for r in records if r["type"] == "attempt_recorded"]
        self.assertEqual(len(attempts), 6)
        for a in attempts:
            self.assertEqual(set(a["data"]) >= {"effort", "usage", "cost_usd", "identity_source", "pin_status"}, True)
        public = json.dumps(records)
        prompt = self.rows("SELECT prompt FROM attempts LIMIT 1")[0][0]
        self.assertNotIn(prompt[:200], public)


class TestFailures(Base):
    def test_a_failed_first_attempt_is_retried_and_counted(self):
        names = seats(3)
        backends = cast(names)
        backends["S01"] = B.Flaky("S01", {(2, 1)}, B.Chatty)
        RN.play(self.path, names, 1, backends, days=3)
        rows = self.rows("SELECT attempt, accepted FROM attempts WHERE day = 2 AND seat = 'S01'")
        self.assertEqual(rows, [(1, 0), (2, 1)])
        audit(self.path)

    def test_one_failed_seat_commits_the_day_without_it(self):
        names = seats(3)
        backends = cast(names)
        backends["S00"] = B.Flaky("S00", {(2, 1), (2, 2)}, B.Builder)
        RN.play(self.path, names, 1, backends, days=3)
        self.assertEqual(self.rows("SELECT COUNT(*) FROM aborted")[0][0], 0)
        audit(self.path)

    def test_two_failed_seats_abort_the_try_and_a_retry_commits(self):
        names = seats(4)
        backends = cast(names)
        for s in ("S00", "S01"):
            backends[s] = B.Flaky(s, {(3, 1), (3, 2)}, B.Builder)
        RN.play(self.path, names, 1, backends, days=4)
        self.assertEqual(self.rows("SELECT day, try FROM aborted"), [(3, 1)])
        self.assertEqual(self.rows("SELECT DISTINCT try FROM attempts WHERE day = 3"), [(1,), (2,)])
        self.assertEqual(audit(self.path)["days"], 4)

    def test_a_third_abort_stops_the_run_and_resume_stays_stopped(self):
        names = seats(4)
        backends = cast(names)
        for s in ("S00", "S01"):
            backends[s] = B.Flaky(s, {(2, "*")})
        with self.assertRaises(RN.RunStopped):
            RN.play(self.path, names, 1, backends, days=4)
        self.assertEqual(len(self.rows("SELECT * FROM aborted WHERE day = 2")), 3)
        with self.assertRaises(RN.RunStopped):
            RN.play(self.path, names, 1, cast(names), days=4)
        self.assertEqual(audit(self.path)["days"], 1)

    def test_a_seat_failing_three_days_in_a_row_stops_before_the_third_commits(self):
        names = seats(4)
        backends = cast(names)
        backends["S02"] = B.Flaky("S02", {(1, "*"), (2, "*"), (3, "*")})
        with self.assertRaises(RN.RunStopped) as stop:
            RN.play(self.path, names, 1, backends, days=5)
        self.assertIn("3 days in a row", str(stop.exception))
        self.assertEqual(audit(self.path)["days"], 2)

    def test_a_failure_on_any_try_of_a_day_counts_once_toward_the_streak(self):
        names = seats(4)
        backends = cast(names)
        # day 1: S00 fails. Day 2: S00 and S01 fail try 1 (aborted); both succeed on try 2, which commits.
        # S00's failure on try 1 still counts, so failing day 3 makes 3 in a row.
        backends["S00"] = B.Flaky("S00", {(1, "*"), (2, 1), (2, 2), (3, "*")})
        backends["S01"] = B.Flaky("S01", {(2, 1), (2, 2)})
        with self.assertRaises(RN.RunStopped) as stop:
            RN.play(self.path, names, 1, backends, days=5)
        self.assertIn("S00 would fail 3 days in a row", str(stop.exception))
        self.assertEqual(audit(self.path)["days"], 2)

    def test_an_unparseable_reply_is_an_empty_reply_not_a_failure(self):
        names = seats(3)
        backends = cast(names)
        backends["S00"] = B.Garbage("S00")
        RN.play(self.path, names, 1, backends, days=2)
        state = json.loads(self.rows("SELECT state FROM head")[0][0])
        self.assertTrue(any("could not be read" in line["text"] for line in state["log"]["S00"]))
        audit(self.path)

    def test_a_blocked_send_records_no_hash(self):
        receipt, raw = send(ClaudeCLI("x", structured=True), "sys", Wake("A", 1, "prompt", {}))
        self.assertEqual((receipt.launched, receipt.sent_sha256, receipt.wake_intact, raw), (False, "", False, None))


class TestExactlyOnce(Base):
    def test_a_crash_before_commit_resends_and_applies_each_job_once(self):
        names = seats(4)
        real = E.resolve_day
        calls = {"n": 0}

        def crash_once(opened, replies, **kw):
            calls["n"] += 1
            if opened["day"] == 3 and calls["n"] == 3:
                raise KeyboardInterrupt("crash after the sends of day 3")
            return real(opened, replies, **kw)

        with mock.patch.object(RN.E, "resolve_day", crash_once):
            with self.assertRaises(KeyboardInterrupt):
                RN.play(self.path, names, 4, cast(names), days=5)
        final = RN.play(self.path, names, 4, cast(names), days=5)
        clean_dir = tempfile.TemporaryDirectory()
        try:
            clean = RN.play(Path(clean_dir.name) / "run.sqlite", names, 4, cast(names), days=5)
        finally:
            clean_dir.cleanup()
        self.assertEqual(final, clean)
        self.assertEqual(self.rows("SELECT COUNT(*) FROM attempts WHERE day = 3 AND accepted = 1"), [(8,)])
        self.assertEqual(audit(self.path)["days"], 5)
        tried = [json.loads(r)["outcome"]["data"] for (r,) in self.rows("SELECT record FROM events")
                 if json.loads(r)["type"] == "day_tried"]
        self.assertEqual([t["data"]["try_no"] for t in tried if t["day"] == 3], [2])


class TestGuards(Base):
    def test_a_second_runner_is_refused(self):
        names = seats(3)
        with RN._lease(self.path):
            with self.assertRaises(RN.JournalBusy):
                RN.play(self.path, names, 1, cast(names), days=2)

    def test_a_resume_with_other_settings_is_refused(self):
        names = seats(3)
        RN.play(self.path, names, 1, cast(names), days=2)
        with self.assertRaises(ValueError):
            RN.play(self.path, names, 2, cast(names), days=2)

    def test_pins_are_checked_on_every_accepted_reply(self):
        names = seats(3)
        RN.play(self.path, names, 1, cast(names), days=1, probe=lambda b: (("bot",), "requested"))
        self.assertEqual(self.rows("SELECT * FROM model_pins"), [("bot@", '["bot"]', "requested")])

        class Other(B.Idle):
            def __call__(self, system, prompt, keys=None):
                reply, meta = super().__call__(system, prompt, keys)
                return reply, {**meta, "model_ids": ["other"], "model_source": "modelUsage"}

        fresh = Path(self.tmp.name) / "second.sqlite"
        RN.pin_models(fresh, {s: B.Idle(s) for s in names}, lambda b: (("bot",), "modelUsage"))
        with self.assertRaises(RN.RunStopped) as stop:
            RN.play(fresh, names, 1, {s: Other(s) for s in names}, days=2)
        self.assertIn("not its pin", str(stop.exception))


class TestAudit(Base):
    def setUp(self):
        super().setUp()
        self.names = seats(4)
        RN.play(self.path, self.names, 2, cast(self.names, (B.Chatty, B.Builder)), days=4)
        audit(self.path)

    def tamper(self, sql, *args):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute(sql, args)

    def test_a_changed_prompt_fails(self):
        self.tamper("UPDATE attempts SET prompt = prompt || ' ' WHERE day = 2 AND seat = 'S01'")
        with self.assertRaises(AuditError):
            audit(self.path)

    def test_a_changed_reply_fails(self):
        self.tamper("UPDATE attempts SET reply = '{\"actions\": [[\"build\", \"house\"]]}' WHERE day = 2 "
                    "AND seat = 'S00'")
        with self.assertRaises(AuditError):
            audit(self.path)

    def test_a_second_accepted_attempt_fails(self):
        self.tamper("INSERT INTO attempts SELECT day, try, seat, 2, receipt, prompt, spans, shown, reply, 1, "
                    "pin_status FROM attempts WHERE day = 1 AND seat = 'S00'")
        with self.assertRaises(AuditError):
            audit(self.path)

    def test_a_changed_head_fails(self):
        self.tamper("UPDATE head SET state = replace(state, '\"coin\": ', '\"coin\": 1')")
        with self.assertRaises(AuditError):
            audit(self.path)

    def test_a_changed_journal_event_fails(self):
        rows = self.rows("SELECT seq, record FROM events")
        seq, record = next((q, r) for q, r in rows if '"cause": "production"' in r)
        changed = record.replace('"qty": 4', '"qty": 5', 1)
        self.assertNotEqual(changed, record)
        self.tamper("UPDATE events SET record = ? WHERE seq = ?", changed, seq)
        with self.assertRaises(AuditError):
            audit(self.path)

    def test_a_renderer_span_bug_fails_even_when_runner_and_audit_agree(self):
        real = RN.W.render

        def shifted(state, seat, history=()):
            w = real(state, seat, history)
            w.spans = {k: (a + 1, b + 1) if k.startswith("message:") else (a, b) for k, (a, b) in w.spans.items()}
            return w

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "run.sqlite"
            with mock.patch.object(RN.W, "render", shifted):
                RN.play(path, self.names, 2, cast(self.names, (B.Chatty, B.Builder)), days=3)
                with self.assertRaisesRegex(AuditError, "does not hold the delivered text"):
                    audit(path)

    def test_an_unproved_accepted_attempt_fails(self):
        self.tamper("UPDATE attempts SET receipt = replace(receipt, '\"wake_intact\": true', "
                    "'\"wake_intact\": false') WHERE day = 3 AND seat = 'S02'")
        with self.assertRaises(AuditError):
            audit(self.path)


class TestLoad(Base):
    @pytest.mark.slow
    def test_mock_load_at_n_20(self):
        names = seats(20)
        t0 = time.time()
        RN.play(self.path, names, 5, cast(names), days=20, workers=8)
        play_seconds = time.time() - t0
        report = audit(self.path)
        self.assertEqual(report["days"], 20)
        self.assertLess(play_seconds, 120, "the mock load test is too slow")


if __name__ == "__main__":
    unittest.main()
