"""tools/live_swap.py: live exports are renamed into place, not copied, and give the same files as before."""

import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from eridu import observer as O
from eridu import runner as RN
from tests.test_runner import cast, seats
from tools import live_export as LE
from tools import live_swap as LS


def tree(root):
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in sorted(Path(root).rglob("*")) if p.is_file()}


class TestSwap(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.src = self.root / "stage" / "observer"
        (self.src / "snapshots").mkdir(parents=True)
        (self.src / "snapshots" / "day-001.json").write_text('{"score": 1}')
        (self.src / "run_manifest.json").write_text("{}")
        self.out = self.root / "run" / "live"
        self.out.parent.mkdir()

    def tearDown(self):
        self.tmp.cleanup()

    def leftovers(self):
        return sorted(p.name for p in self.out.parent.iterdir() if p.name != "live")

    def test_move_renames_the_export_into_place(self):
        want = tree(self.src)
        LS.swap(self.src, self.out, move=True)
        self.assertEqual(tree(self.out / "observer"), want)
        self.assertFalse(self.src.exists())          # consumed by the rename, nothing was copied
        self.assertEqual(self.leftovers(), [])

    def test_copy_keeps_the_source(self):
        want = tree(self.src)
        LS.swap(self.src, self.out)
        self.assertEqual(tree(self.out / "observer"), want)
        self.assertEqual(tree(self.src), want)

    def test_a_failed_rename_falls_back_to_copying(self):
        want = tree(self.src)
        real = os.rename

        def cross_device(src, dst):          # only the export's own rename fails, as across volumes
            if Path(dst).name == "observer":
                raise OSError(18, "cross-device link")
            return real(src, dst)

        with mock.patch.object(LS.os, "rename", side_effect=cross_device):
            LS.swap(self.src, self.out, move=True)
        self.assertEqual(tree(self.src), want)       # copied, so the source is still there
        self.assertEqual(tree(self.out / "observer"), want)
        self.assertEqual(self.leftovers(), [])

    def test_an_existing_live_folder_is_replaced_whole(self):
        (self.out / "observer" / "snapshots").mkdir(parents=True)
        (self.out / "observer" / "snapshots" / "day-999.json").write_text("stale")
        want = tree(self.src)
        LS.swap(self.src, self.out, move=True)
        self.assertEqual(tree(self.out / "observer"), want)
        self.assertEqual(self.leftovers(), [])


class TestExportLive(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.run = self.root / "game"
        self.run.mkdir()
        names = seats(3)
        RN.play(self.run / "run.sqlite", names, 3, cast(names), days=3)

    def tearDown(self):
        self.tmp.cleanup()

    def test_committed_day(self):
        self.assertEqual(LS.committed_day(self.run / "run.sqlite"), 3)
        self.assertEqual(LS.committed_day(self.root / "missing.sqlite"), 0)

    def test_the_live_export_matches_a_direct_export_and_leaves_no_scratch(self):
        report = LS.export_live(self.run / "run.sqlite", self.run.name, self.run / "live")
        direct = self.root / "direct"
        want = O.export(self.run / "run.sqlite", direct)
        self.assertEqual(report["days"], want["days"])
        self.assertEqual(report["score"], want["score"])
        self.assertEqual(tree(self.run / "live" / "observer"), tree(direct / "observer"))
        self.assertEqual(sorted(p.name for p in self.run.iterdir()), ["live", "run.sqlite", "run.sqlite.lock"])
        manifest = json.loads((self.run / "live" / "observer" / "run_manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["committed_days"], 3)

    def test_the_export_is_renamed_not_copied(self):
        with mock.patch.object(LS.shutil, "copytree", side_effect=AssertionError("copied")):
            LS.export_live(self.run / "run.sqlite", self.run.name, self.run / "live")
        self.assertTrue((self.run / "live" / "observer" / "run_manifest.json").exists())

    def test_a_scratch_folder_is_removed_when_the_export_fails(self):
        with mock.patch.object(LS.O, "export", side_effect=RuntimeError("audit failed")):
            with self.assertRaises(RuntimeError):
                LS.export_live(self.run / "run.sqlite", self.run.name, self.run / "live")
        self.assertEqual(sorted(p.name for p in self.run.iterdir()), ["run.sqlite", "run.sqlite.lock"])


class TestLiveExportLoop(unittest.TestCase):
    def test_ticks_whose_day_has_not_moved_export_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            run = Path(tmp) / "game"
            run.mkdir()
            (run / "run.sqlite").touch()
            days = iter([1, 1, 1, 2, 2])           # committed day seen at each tick
            ticks = []

            def sleep(_):
                ticks.append(1)
                if len(ticks) == 5:                 # then the run's own final export appears
                    (run / "export" / "observer").mkdir(parents=True)
                    (run / "export" / "observer" / "run_manifest.json").write_text("{}")

            with mock.patch.object(LE, "committed_day", side_effect=lambda _db: next(days)),                     mock.patch.object(LE, "export_live") as export, mock.patch.object(LE, "swap") as swap,                     mock.patch.object(LE.time, "sleep", side_effect=sleep),                     mock.patch.object(LE.sys, "argv", ["live_export.py", str(run), "1"]):
                LE.main()
        self.assertEqual(export.call_count, 2)     # day 1 and day 2, not five full exports
        swap.assert_called_once()                   # the final export copied to live


if __name__ == "__main__":
    unittest.main()
