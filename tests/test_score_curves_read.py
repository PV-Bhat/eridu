"""tools/score_curves.py reads the day scores from the export's daily summary and the seed and seats from its
manifest, with the same results as the snapshots and the journal."""

import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

import pytest

pytest.importorskip("matplotlib")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
import score_curves as SC  # noqa: E402


def _export(run, scores, summary_days=None, summary=True):
    obs = run / "export" / "observer"
    (obs / "snapshots").mkdir(parents=True)
    for day, score in scores.items():
        (obs / "snapshots" / f"day-{day:03d}.json").write_text(json.dumps({"day": day, "score": score,
                                                                            "city": "x" * 100}), encoding="utf-8")
    if summary:
        (obs / "aggregates").mkdir()
        days = sorted(scores) if summary_days is None else summary_days
        rows = [{"day": d, "score": scores.get(d, -1), "wealth": 0} for d in days if d != 0]
        (obs / "aggregates" / "daily_summary.json").write_text(json.dumps({"days": rows}), encoding="utf-8")
    return run


def _slow_played(run):
    snaps = Path(run) / "export" / "observer" / "snapshots"
    out = {}
    for f in sorted(snaps.glob("day-*.json")):
        with open(f, encoding="utf8") as fh:
            out[int(f.stem[4:])] = json.load(fh)["score"]
    return out


SCORES = {0: 0, 1: 12, 2: 340, 3: 5000}


def test_summary_and_day_zero_match_the_snapshots(tmp_path, monkeypatch):
    run = _export(tmp_path / "r", SCORES)
    calls = []
    orig = SC._snapshot_score
    monkeypatch.setattr(SC, "_snapshot_score", lambda p: calls.append(Path(p).name) or orig(p))
    assert SC.played(run) == _slow_played(run) == SCORES
    assert calls == ["day-000.json"]                     # only the day the summary lacks


def test_no_summary_reads_every_snapshot(tmp_path):
    run = _export(tmp_path / "r", SCORES, summary=False)
    assert SC.played(run) == SCORES


def test_summary_with_days_the_snapshots_lack_is_not_trusted(tmp_path):
    run = _export(tmp_path / "r", SCORES, summary_days=[1, 2, 3, 4])
    assert SC.played(run) == SCORES


def test_summary_missing_a_day_reads_that_snapshot(tmp_path):
    run = _export(tmp_path / "r", SCORES, summary_days=[1, 3])
    assert SC.played(run) == SCORES


def test_broken_summary_falls_back(tmp_path):
    run = _export(tmp_path / "r", SCORES)
    (run / "export" / "observer" / "aggregates" / "daily_summary.json").write_text("{not json", encoding="utf-8")
    assert SC.played(run) == SCORES


def _journal(run, seed, seats):
    with closing(sqlite3.connect(run / "run.sqlite")) as db:
        db.execute("CREATE TABLE head (id INTEGER PRIMARY KEY, config TEXT)")
        db.execute("INSERT INTO head VALUES (1, ?)", (json.dumps({"seed": seed, "seats": seats}),))
        db.commit()


def test_seed_and_seats_from_manifest_without_opening_the_journal(tmp_path, monkeypatch):
    SC._seed_and_seats.cache_clear()
    run = _export(tmp_path / "r", SCORES)
    (run / "export" / "observer" / "run_manifest.json").write_text(
        json.dumps({"seed": "7", "seats": ["Agent-1", "Agent-2", "Agent-3"]}), encoding="utf-8")
    monkeypatch.setattr(SC, "config_of", lambda r: pytest.fail("opened the journal"))
    assert (SC.seed_of(run), SC.seats_of(run)) == ("7", 3)


def test_seed_and_seats_fall_back_to_the_journal_once(tmp_path, monkeypatch):
    SC._seed_and_seats.cache_clear()
    run = tmp_path / "r"
    run.mkdir()
    _journal(run, "4", ["A", "B"])
    calls = []
    orig = SC.config_of
    monkeypatch.setattr(SC, "config_of", lambda r: calls.append(r) or orig(r))
    assert (SC.seed_of(run), SC.seats_of(run), SC.seed_of(str(run))) == ("4", 2, "4")
    assert len(calls) == 1
