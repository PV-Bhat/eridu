"""The `/usage` quota probe runs in one fixed folder and saves no session, so polling leaves nothing behind."""

import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tools import run_opus_prompt_exp as X

USAGE = ("Current session: 12% used · resets 4:10pm (Europe/Copenhagen)\n"
         "Current week (all models): 40% used · resets Dec 8, 8am (Europe/Copenhagen)\n")


def ok(*_a, **_k):
    return subprocess.CompletedProcess([], 0, stdout=json.dumps({"result": USAGE}), stderr="")


class TestProbe(unittest.TestCase):
    def test_every_probe_runs_in_the_same_folder_and_saves_no_session(self):
        with mock.patch.object(X.subprocess, "run", side_effect=ok) as run:
            a = X.query_claude_usage()
            X.query_claude_usage()
        self.assertEqual((a["session_pct"], a["week_all_pct"]), (12, 40))
        (args1, kw1), (args2, kw2) = run.call_args_list
        self.assertEqual(kw1["cwd"], kw2["cwd"])
        self.assertEqual(Path(kw1["cwd"]).name, "eridu-usage-probe")
        self.assertTrue(Path(kw1["cwd"]).is_dir())
        self.assertIn("--no-session-persistence", args1[0])
        self.assertIs(kw1["stdin"], subprocess.DEVNULL)      # never waits on an inherited console or pipe

    def test_a_failed_probe_still_raises(self):
        bad = subprocess.CompletedProcess([], 1, stdout="", stderr="boom")
        with mock.patch.object(X.subprocess, "run", return_value=bad):
            with self.assertRaises(RuntimeError):
                X.query_claude_usage()


class TestCleanup(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.projects = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def project(self, name, files=("s.jsonl",), memory=True):
        d = self.projects / name
        d.mkdir()
        for f in files:
            (d / f).parent.mkdir(parents=True, exist_ok=True)
            (d / f).write_bytes(b"{}\n")
        if memory:
            (d / "memory").mkdir(exist_ok=True)
        return d

    def test_only_leaked_probe_folders_are_listed_and_only_apply_deletes(self):
        leaked = [self.project("C--Users-a-AppData-Local-Temp-eridu-usage-s9c4uk88"),
                  self.project("C--Users-a-AppData-Local-Temp-eridu-usage---4knf8g", files=())]
        kept = [self.project("C--Users-a-AppData-Local-Temp-eridu-usage-probe"),          # the fixed probe folder
                self.project("C--Users-a-Desktop-Eridu"),                                   # a real project
                self.project("C--Users-a-AppData-Local-Temp-eridu-usage-zzzzzzzz",          # holds a memory note
                             files=("s.jsonl", "memory/MEMORY.md"))]
        found, size = X.cleanup_usage_project_dirs(projects=self.projects)
        self.assertEqual(found, sorted(leaked))
        self.assertEqual(size, 3)
        self.assertTrue(all(d.exists() for d in leaked + kept))       # dry run by default
        X.cleanup_usage_project_dirs(apply=True, projects=self.projects)
        self.assertFalse(any(d.exists() for d in leaked))
        self.assertTrue(all(d.exists() for d in kept))

    def test_a_missing_projects_folder_is_empty(self):
        self.assertEqual(X.cleanup_usage_project_dirs(projects=self.projects / "nope"), ([], 0))


if __name__ == "__main__":
    unittest.main()
