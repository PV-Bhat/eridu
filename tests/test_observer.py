"""The observer export: the data contract, privacy and reconciliation (docs/viewer-design.md, sections D and G)."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from eridu import bots as B
from eridu import observer as O
from eridu import runner as RN
from eridu import wake as W
from tests.test_runner import cast, seats


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.path, self.out = root / "game" / "run.sqlite", root / "export"
        self.path.parent.mkdir()

    def tearDown(self):
        self.tmp.cleanup()

    def files(self, sub):
        return sorted(p.relative_to(self.out / sub).as_posix() for p in (self.out / sub).rglob("*") if p.is_file())

    def read(self, rel):
        return json.loads((self.out / "observer" / rel).read_text(encoding="utf-8"))


class TestContract(Base):
    def test_a_complete_game_exports_every_layer(self):
        names = seats(4)
        RN.play(self.path, names, 3, cast(names), days=4)
        report = O.export(self.path, self.out)
        files = self.files("observer")
        for day in range(0, 5):
            self.assertIn(f"snapshots/day-{day:03d}.json", files)
        for day in range(1, 5):
            self.assertIn(f"events/day-{day:03d}.jsonl", files)
        for name in ("run_manifest.json", "aggregates/daily_summary.json", "aggregates/delivery_audit.json",
                     "aggregates/compute_summary.json"):
            self.assertIn(name, files)
        manifest = self.read("run_manifest.json")
        self.assertEqual((manifest["status"], manifest["committed_days"], manifest["n"]), ("complete", 4, 4))
        self.assertEqual(manifest["fingerprint"], RN.fingerprint())
        self.assertEqual(manifest["phases"][0], "open")
        self.assertEqual(set(manifest["models"]["S00"]), {"requested", "pin_status"})
        self.assertEqual(report["score"], self.read("aggregates/daily_summary.json")["days"][-1]["score"])
        snap = self.read("snapshots/day-002.json")
        self.assertIn("production", snap["phases"])
        audit = self.read("aggregates/delivery_audit.json")
        self.assertTrue(all(audit[ch]["complete"] for ch in ("messages", "broadcasts", "notes")))
        self.assertGreater(audit["messages"]["absence_checks_run"], 0)

    def test_aborted_tries_and_stops_are_exported(self):
        names = seats(4)
        backends = cast(names)
        for s in ("S00", "S01"):
            backends[s] = B.Flaky(s, {(2, "*")})
        with self.assertRaises(RN.RunStopped):
            RN.play(self.path, names, 1, backends, days=4)
        O.export(self.path, self.out)
        files = self.files("observer")
        self.assertEqual([f for f in files if f.startswith("events/aborted/")],
                         [f"events/aborted/day-002-try-{k}.jsonl" for k in (1, 2, 3)])
        rows = [json.loads(line) for line in
                (self.out / "observer" / "events/aborted/day-002-try-1.jsonl").read_text().splitlines()]
        self.assertTrue(any(r["type"] == "day_aborted" and r["data"]["rolled_back"] for r in rows))
        self.assertTrue(all("prompt" not in r["data"] for r in rows))
        manifest = self.read("run_manifest.json")
        self.assertEqual((manifest["status"], manifest["committed_days"]), ("stopped", 1))
        self.assertIn("seats failed", manifest["stop_reason"])
        self.assertNotIn("snapshots/day-002.json", files)


class TestPrivacy(Base):
    def test_no_prompt_reply_or_note_text_reaches_the_observer(self):
        class Secret(B.Builder):
            def decide(self, state):
                return {**super().decide(state), "note": f"SECRET-NOTE-{self.seat}-{state['day']}"}

        names = seats(4)
        RN.play(self.path, names, 2, cast(names, (Secret, B.Chatty)), days=3)
        O.export(self.path, self.out)
        public = "".join(p.read_text(encoding="utf-8") for p in (self.out / "observer").rglob("*") if p.is_file())
        self.assertNotIn("# ERIDU: THE MANUAL", public)
        self.assertNotIn("## Your log", public)
        self.assertNotIn("SECRET-NOTE", public)
        private = self.files("private")
        self.assertTrue(any(f.startswith("attempts/") for f in private))
        self.assertTrue(any(f.startswith("notes/") for f in private))
        attempt = json.loads((self.out / "private" / next(f for f in private if f.startswith("attempts/")))
                             .read_text(encoding="utf-8").splitlines()[0])
        self.assertIn("# ERIDU: THE MANUAL", W.manual())
        self.assertIn("## Time", attempt["prompt"])
        self.assertGreater(len(attempt["reply"]), 20)
        self.assertNotIn(attempt["reply"], public)

    def test_an_event_type_off_the_allowlist_fails_the_export(self):
        names = seats(3)
        RN.play(self.path, names, 2, cast(names), days=2)
        with mock.patch.object(O, "PUBLIC_EVENTS", O.PUBLIC_EVENTS - {"staffing"}):
            with self.assertRaises(O.ExportError):
                O.export(self.path, self.out)


class TestReconciliation(Base):
    def test_a_snapshot_that_disagrees_with_the_engine_fails(self):
        names = seats(3)
        RN.play(self.path, names, 2, cast(names), days=2)
        real = O.ledger

        def off_by_one(state, seat):
            parts = real(state, seat)
            return {**parts, "stock": parts["stock"] + 1}

        with mock.patch.object(O, "ledger", off_by_one):
            with self.assertRaises(O.ExportError):
                O.export(self.path, self.out)

    def test_an_aggregate_that_disagrees_with_the_engine_fails(self):
        names = seats(3)
        RN.play(self.path, names, 2, cast(names), days=2)
        real = O.analyze

        def skewed(snapshots, events):
            days = real(snapshots, events)
            days[-1]["components"]["coin"] += 1
            return days

        with mock.patch.object(O, "analyze", skewed):
            with self.assertRaises(O.ExportError):
                O.export(self.path, self.out)

    def test_a_tampered_journal_cannot_be_exported(self):
        names = seats(3)
        RN.play(self.path, names, 2, cast(names), days=2)
        import sqlite3
        from contextlib import closing
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("UPDATE attempts SET reply = '{\"actions\": [[\"build\", \"house\"]]}' WHERE day = 1")
        with self.assertRaises(AssertionError):
            O.export(self.path, self.out)
        self.assertFalse((self.out / "observer").exists())


if __name__ == "__main__":
    unittest.main()


class TestContractSchema(Base):
    def test_the_allowlist_and_the_schema_name_the_same_types(self):
        from eridu import contract
        self.assertEqual(set(contract.schema()["types"]), O.PUBLIC_EVENTS)

    def test_every_exported_event_conforms_and_breaks_are_caught(self):
        from eridu import contract
        names = seats(4)
        backends = cast(names, (B.Builder, B.Chatty, B.Garbage))
        backends["S03"] = B.Flaky("S03", {(2, 1), (5, 1), (5, 2)}, B.Builder)
        backends["S02"] = B.Flaky("S02", {(5, 1), (5, 2)}, B.Garbage)
        RN.play(self.path, names, 2, backends, days=8)
        O.export(self.path, self.out)
        self.assertTrue(list((self.out / "observer" / "events" / "aborted").glob("*.jsonl")))
        seen = set()
        for p in (self.out / "observer" / "events").rglob("*.jsonl"):
            for line in p.read_text(encoding="utf-8").splitlines():
                event = json.loads(line)
                self.assertEqual(contract.validate(event), [], event)
                seen.add(event["type"])
        self.assertGreater(len(seen), 15)
        good = {"day": 1, "phase": "close", "type": "day_committed", "seat": None, "provenance": "engine",
                "data": {"wealth": 1, "score": 0}, "seq": 1, "try": 1, "phase_order": 6}
        self.assertEqual(contract.validate(good), [])
        for broken in ({**good, "type": "day_vanished"}, {**good, "data": {"wealth": 1}},
                       {**good, "data": {"wealth": 1, "score": 0, "extra": 1}}, {**good, "phase": "dusk"},
                       {**good, "data": {"wealth": True, "score": 0}}):
            self.assertTrue(contract.validate(broken), broken)


class TestGeneratedTypes(unittest.TestCase):
    def test_the_viewer_types_match_the_schema(self):
        import subprocess
        import sys
        root = Path(__file__).resolve().parent.parent
        r = subprocess.run([sys.executable, str(root / "tools" / "schema_types.py"), "--check"])
        self.assertEqual(r.returncode, 0, "run python tools/schema_types.py")
