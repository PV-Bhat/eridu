"""The quota monitor polls `/usage` by headroom, tells runners how long its reading stays good, and writes its state
file safely while runners read it."""

import json
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from tools import opus_grid_overnight as G
from tools import run_opus_prompt_exp as X


def usage(session, week=0):
    return {"session_pct": session, "week_all_pct": week}


class TestPollInterval(unittest.TestCase):
    def test_bands_at_the_default_95_percent_threshold(self):
        for used, want in [(0, 180), (74, 180), (75, 90), (84, 90), (85, 60), (94, 60), (99, 60)]:
            self.assertEqual(G.poll_interval(usage(used), 95.0), want, used)

    def test_the_weekly_window_counts_too(self):
        self.assertEqual(G.poll_interval(usage(10, 88), 95.0), 60)

    def test_bands_follow_a_lower_threshold(self):
        self.assertEqual(G.poll_interval(usage(59), 80.0), 180)
        self.assertEqual(G.poll_interval(usage(65), 80.0), 90)
        self.assertEqual(G.poll_interval(usage(75), 80.0), 60)

    def test_no_reading_polls_every_minute(self):
        self.assertEqual(G.poll_interval(None, 95.0), 60)
        self.assertEqual(G.poll_interval(usage(None, None), 95.0), 180)   # both windows reported as 0% used

    def test_a_paused_monitor_waits_for_the_reset(self):
        m = G.ClaudeQuotaMonitor(Path("unused"), 0.95, threading.Event())
        self.assertEqual(m.next_wait({"paused": True, "resume_after_ts": time.time() + 3600}), G.PAUSED_POLL_SEC)
        self.assertEqual(m.next_wait({"paused": True, "resume_after_ts": None}), G.ACTIVE_POLL_SEC)
        self.assertEqual(m.next_wait(usage(20)), G.FAR_POLL_SEC)


class TestFreshness(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "opus_quota_state.json"

    def tearDown(self):
        self.tmp.cleanup()

    def test_poll_once_writes_how_long_the_reading_stays_good(self):
        m = G.ClaudeQuotaMonitor(self.path, 0.95, threading.Event())
        with mock.patch.object(G, "query_claude_usage", return_value={**usage(30, 50), "checked_ts": time.time()}):
            m.poll_once()
        state = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(state["fresh_for_sec"], G.FAR_POLL_SEC + G.STATE_FRESH_MARGIN_SEC)

    def test_a_runner_trusts_a_reading_for_as_long_as_the_monitor_says(self):
        old = time.time() - 250                       # older than the runners' 180 s default
        self.path.write_text(json.dumps({"checked_ts": old, "fresh_for_sec": 300}), encoding="utf-8")
        self.assertIsNotNone(X._read_quota_state(self.path, max_age_sec=180.0))
        self.path.write_text(json.dumps({"checked_ts": old}), encoding="utf-8")       # a state from an old monitor
        self.assertIsNone(X._read_quota_state(self.path, max_age_sec=180.0))
        self.path.write_text(json.dumps({"checked_ts": time.time() - 400, "fresh_for_sec": 300}), encoding="utf-8")
        self.assertIsNone(X._read_quota_state(self.path, max_age_sec=180.0))


class TestAtomicWrite(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.path = self.dir / "opus_quota_state.json"

    def tearDown(self):
        self.tmp.cleanup()

    def files(self):
        return sorted(p.name for p in self.dir.iterdir())

    def test_a_locked_target_is_retried(self):
        real = G.os.replace
        calls = []

        def flaky(src, dst):
            calls.append(1)
            if len(calls) < 3:
                raise PermissionError(5, "Access is denied")
            return real(src, dst)

        with mock.patch.object(G.os, "replace", side_effect=flaky), mock.patch.object(G.time, "sleep"):
            G._atomic_write_json(self.path, {"a": 1})
        self.assertEqual(json.loads(self.path.read_text(encoding="utf-8")), {"a": 1})
        self.assertEqual(len(calls), 3)
        self.assertEqual(self.files(), [self.path.name])

    def test_a_target_locked_for_good_raises_and_leaves_no_temp_file(self):
        with mock.patch.object(G.os, "replace", side_effect=PermissionError(5, "Access is denied")), \
                mock.patch.object(G.time, "sleep"):
            with self.assertRaises(PermissionError):
                G._atomic_write_json(self.path, {"a": 1})
        self.assertEqual(self.files(), [])

    def test_two_threads_of_one_process_never_share_a_temp_file(self):
        errors = []

        def write(k):
            for i in range(100):
                try:
                    G._atomic_write_json(self.path, {"k": k, "i": i})
                except Exception as e:      # noqa: BLE001
                    errors.append(e)

        threads = [threading.Thread(target=write, args=(k,)) for k in range(2)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(errors, [])
        self.assertEqual(self.files(), [self.path.name])
        self.assertEqual(json.loads(self.path.read_text(encoding="utf-8"))["i"], 99)


if __name__ == "__main__":
    unittest.main()
