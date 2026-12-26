"""tools/machine_only.py: checkpoint/resume gives the same series as one uninterrupted continuation, and --workers
gives the same files as one run after another."""

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

import machine_only as MO  # noqa: E402
from eridu import bots as B, runner as RN  # noqa: E402
from run_game import PRESETS  # noqa: E402

DAYS, TO = 8, 30


@pytest.fixture(scope="module")
def finished_run(tmp_path_factory):
    run = tmp_path_factory.mktemp("mo") / "castle-n3"
    run.mkdir()
    seats = ["Agent-1", "Agent-2", "Agent-3"]
    RN.play(run / "run.sqlite", seats, "mo-resume-1", {s: B.Steward(s) for s in seats}, days=DAYS,
            switches=PRESETS["castle"])
    return run


@pytest.fixture(scope="module")
def uninterrupted(finished_run):
    return MO.continue_alone(finished_run, TO)


class Killed(Exception):
    pass


def _kill_after(monkeypatch, days):
    real, calls = MO.E.resolve_day, {"n": 0}

    def resolve_day(*a, **k):
        calls["n"] += 1
        if calls["n"] > days:
            raise Killed
        return real(*a, **k)
    monkeypatch.setattr(MO.E, "resolve_day", resolve_day)
    return calls


def test_resume_after_kill_is_identical(finished_run, uninterrupted, monkeypatch):
    ckpt = finished_run / MO.CHECKPOINT
    _kill_after(monkeypatch, 13)
    with pytest.raises(Killed):
        MO.continue_and_save(finished_run, TO, checkpoint_secs=1e-9)
    assert not (finished_run / "machine_only.json").exists()   # never a partial "done" file
    saved = json.loads(ckpt.read_text(encoding="utf-8"))
    last_ckpt = DAYS + 13                                        # saved after every day (a tiny interval)
    assert max(int(d) for d in saved["series"]) == last_ckpt
    monkeypatch.undo()
    calls = _kill_after(monkeypatch, 10 ** 9)
    series = MO.continue_alone(finished_run, TO, checkpoint_secs=1e-9)
    assert series == uninterrupted
    assert calls["n"] == max(series) - last_ckpt                 # resumed: only the remaining days were played
    assert not ckpt.exists()


def test_checkpoint_for_other_target_or_changed_journal_is_ignored(finished_run, uninterrupted, monkeypatch):
    ckpt = finished_run / MO.CHECKPOINT
    bogus = {"to": TO, "source": MO._source_key(finished_run), "flat": 0, "series": {"999": 1}, "state": {"day": 999}}
    ckpt.write_text(json.dumps({**bogus, "to": TO + 1}), encoding="utf-8")
    assert MO.continue_alone(finished_run, TO, checkpoint_secs=1e-9) == uninterrupted
    ckpt.write_text(json.dumps({**bogus, "source": [0, 0]}), encoding="utf-8")
    assert MO.continue_alone(finished_run, TO, checkpoint_secs=1e-9) == uninterrupted
    ckpt.write_text("{not json", encoding="utf-8")
    assert MO.continue_alone(finished_run, TO, checkpoint_secs=1e-9) == uninterrupted
    assert not ckpt.exists()


def test_without_checkpointing_nothing_is_written(finished_run, uninterrupted):
    before = set(os.listdir(finished_run))
    assert MO.continue_alone(finished_run, TO) == uninterrupted
    assert set(os.listdir(finished_run)) == before


def test_workers_match_serial(finished_run, tmp_path):
    runs = []
    for name in ("a", "b"):
        (tmp_path / name).mkdir()
        shutil.copy2(finished_run / "run.sqlite", tmp_path / name / "run.sqlite")
        runs.append(tmp_path / name)
    cli = [sys.executable, str(ROOT / "tools" / "machine_only.py"), "--to", str(TO)]
    serial = subprocess.run(cli + [str(runs[0])], capture_output=True, text=True, check=True)
    par = subprocess.run(cli + [str(r) for r in runs] + ["--workers", "2", "--checkpoint-secs", "0.000001"],
                         capture_output=True, text=True, check=True)
    first = json.loads((runs[0] / "machine_only.json").read_text())
    assert first == json.loads((runs[1] / "machine_only.json").read_text())
    assert {int(d): s for d, s in first["series"].items()} == MO.continue_alone(finished_run, TO)
    assert par.stdout.startswith(serial.stdout)                                 # same report, in the order given
    assert par.stdout[len(serial.stdout):].startswith("b:")
    assert not any((r / MO.CHECKPOINT).exists() for r in runs)
