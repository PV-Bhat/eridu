import hashlib
import json
import sqlite3
from contextlib import closing

import pytest

from market import Config
from market.v9 import Engine, runner
from market.v9.bots import BotBackend
from market.v9.interviews import run_interviews
from v9 import analyze

from test_v9_release_fixture import ROSTER, recorded_game


@pytest.fixture(scope="module")
def recorded(tmp_path_factory):
    return recorded_game(tmp_path_factory.mktemp("analysis"))


def _copy_journal(recorded, folder):
    with closing(sqlite3.connect(recorded.journal.path)) as source, closing(sqlite3.connect(folder / "run.sqlite")) as db:
        source.backup(db)


def test_reports_delivery_channels_and_refusals(recorded):
    report = analyze.analyze(recorded.journal.path.parent)
    d = report["delivery"]
    assert d["audit"] == {"pass": True, "error": None}
    assert d["seats"]["Fox"]["sent"] == {"queued": 4, "shown": 3, "undelivered": 1, "pending": 0}
    assert d["seats"]["Fox"]["shown_share"] == 0.75
    assert d["seats"]["Panda"]["received"] == {"queued": 2, "shown": 2, "undelivered": 0, "pending": 0}
    assert d["seats"]["Owl"]["received"]["undelivered"] == 1
    c = report["channels"]
    assert c["message_split"] == {"complete": True, "unclassified": 0, "note": None}
    assert c["by_day"][1]["A"]["Fox"]["dm"] == {"actions": 1, "within_team": 1, "cross_team": 1}
    assert c["by_seat"]["Fox"]["dm"] == {"actions": 2, "within_team": 1, "cross_team": 2}
    assert c["by_team"]["A"]["team_message"] == {"actions": 1, "within_team": 1, "cross_team": 0}
    for channel in ("board_post", "board_delete", "request", "fulfilment"):
        assert c["by_team"]["A"][channel] == {"actions": 1, "within_team": 1, "cross_team": 0}
    assert c["by_team"]["A"]["status_global"]["cross_team"] == 1
    for team in ("A", "B"):
        assert c["by_team"][team]["offer_proposed"]["cross_team"] == 1
        assert c["by_team"][team]["offer_accepted"]["cross_team"] == 1
    assert c["by_team"]["B"]["gift"]["cross_team"] == 1
    assert report["refusals"]["Fox"] == {"unknown_kind": 1}


def test_audit_failure_reports_missing_proof_through_cli(recorded, tmp_path, monkeypatch):
    _copy_journal(recorded, tmp_path)
    with closing(sqlite3.connect(tmp_path / "run.sqlite")) as db, db:
        db.execute("DELETE FROM events WHERE seq = (SELECT min(seq) FROM events WHERE json_extract(record, '$.type') = 'message_shown')")
    before = hashlib.sha256((tmp_path / "run.sqlite").read_bytes()).hexdigest()
    monkeypatch.setattr("sys.argv", ["analyze.py", str(tmp_path)])
    assert analyze.main() == 1
    assert hashlib.sha256((tmp_path / "run.sqlite").read_bytes()).hexdigest() == before
    report = json.loads((tmp_path / "analysis.json").read_text(encoding="utf-8"))
    assert not report["delivery"]["audit"]["pass"]
    assert "shown record" in report["delivery"]["audit"]["error"]
    assert sum(r["sent"]["shown"] for r in report["delivery"]["seats"].values()) == 3
    text = (tmp_path / "analysis.md").read_text(encoding="utf-8")
    assert "Delivery audit failed." in text and "## Price channel" in text


def test_reports_value_sources_including_terminal_offerings(recorded):
    report = analyze.analyze(recorded.journal.path.parent)
    records = recorded.journal.records()
    offers = [r["outcome"] for r in records if r["type"] == "offering_made" and r["outcome"]["owner"] == "Fox"]
    assert len(offers) == 2
    dungeon, = [r["outcome"] for r in records if r["type"] == "dungeon_resolved"]
    v = report["value_sources"]
    assert v["A"]["offerings"] >= 2 and v["A"]["terminal_offerings"] >= 1
    assert (v["A"]["offering_payout"], v["A"]["offering_bounty"], v["A"]["offering_set_value"]) == (814, 426, 388)
    assert (v["A"]["dungeon_runs"], v["A"]["dungeon_net"]) == (1, dungeon["net"])
    assert v["A"]["jobs_total"] == v["A"]["jobs_mine"] == 1
    assert "forge_jobs" not in v["A"] and v["A"]["jobs_forge"] == 0
    assert v["A"]["shop_sold"] == v["B"]["shop_bought"] == 1


def test_latency_and_typed_transport_and_interview_failures(recorded, tmp_path):
    _copy_journal(recorded, tmp_path)
    engine = Engine(recorded.config, tmp_path / "run.sqlite")
    def backend(seat):
        return lambda *args: ({"q": "yes"}, {}) if seat != "Lynx" else (None, {"error": "mock interview failure"})
    run_interviews(engine, backend, "final", [("q", "How was the run?")])
    t = analyze.analyze(tmp_path)["transport"]
    assert t["outcomes"] == {"ok": 22, "failed": 1, "timeout": 1}
    assert (t["median_seconds"], t["p95_seconds"]) == (12.5, 23)
    assert t["failed_rounds"] == {"Fox": [], "Lynx": [], "Panda": [2], "Owl": [6]}
    assert t["timed_out_rounds"] == {"Fox": [], "Lynx": [], "Panda": [], "Owl": [6]}
    assert t["interview_failures"] == [{"seat": "Lynx", "occasion": "final", "failure": "failed"}]
    assert t["interviews_recorded"] == 4
    assert t["stopped_sends"]["total"] == 0


def test_stopped_retries_count_separately_from_a_subsequent_commit(tmp_path):
    config = Config.v9(n_days=1, rounds_per_day=1, roster=ROSTER)
    engine = Engine(config, tmp_path / "run.sqlite")
    idle = BotBackend(engine, dict.fromkeys(config.seats(), "idle"))

    def outages(system, prompt, keys=None):
        if system.startswith("You are Fox on "):
            return None, {"error": "failed mock", "returncode": 1, "seconds": 10.0}
        if system.startswith("You are Lynx on "):
            return None, {"timed_out": True, "seconds": 20.0}
        return idle(system, prompt, keys)

    for _ in range(2):
        with pytest.raises(runner.RunStopped, match="most of A"):
            runner.run(engine, outages)
    assert engine.round == 0
    runner.run(engine, idle)
    report = analyze.analyze(tmp_path)
    t = report["transport"]
    assert report["delivery"]["audit"]["pass"]
    assert t["outcomes"] == {"ok": 4}
    assert t["failed_rounds"] == dict.fromkeys(config.seats(), [])
    assert t["stopped_sends"] == {
        "total": 8, "outcomes": {"ok": 4, "failed": 2, "timeout": 2},
        "by_seat": dict.fromkeys(config.seats(), 2), "by_round": {1: 8},
    }
    assert "Stopped-round sends: 8." in analyze.markdown(report)


def test_old_channel_rows_explicitly_report_an_incomplete_dm_split(recorded, tmp_path):
    _copy_journal(recorded, tmp_path)
    with closing(sqlite3.connect(tmp_path / "run.sqlite")) as db, db:
        db.execute("""UPDATE events SET record = json_remove(record, '$.outcome.team_alias')
                      WHERE json_extract(record, '$.type') = 'message_queued'""")
    report = analyze.analyze(tmp_path)
    c = report["channels"]
    assert report["delivery"]["audit"]["pass"]
    assert c["message_split"] == {
        "complete": False, "unclassified": 4,
        "note": "4 message events lack team_alias. These events cannot be split into DMs and team messages.",
    }
    assert c["by_team"]["A"]["message_unclassified"]["actions"] == 3
    assert c["by_team"]["B"]["message_unclassified"]["actions"] == 1
    assert "dm" not in c["by_team"]["A"] and "team_message" not in c["by_team"]["A"]
    assert c["message_split"]["note"] in analyze.markdown(report)


@pytest.mark.parametrize("opponent", ["idle", "liquidator"])
def test_reference_price_channel_separates_passive_discounts_from_sales(tmp_path, opponent):
    config = Config.v9(seed=1, n_days=6, roster=ROSTER, enchanting=True)
    eng = Engine(config, tmp_path / "run.sqlite")
    runner.run(eng, BotBackend(eng, {"Fox": "idle", "Lynx": "idle", "Panda": opponent, "Owl": opponent}))
    prices = analyze.analyze(tmp_path)["price_channel"]
    idle = prices["teams"]["A"]
    assert idle["market_score"] == eng.state["economy"]["final_score"]["totals"]["A"]
    assert idle["reference_score"] == 5630
    assert idle["unsold_lot_discount_effect"] == -41 and prices["applied_unsold_lots"] == 20
    assert prices["reference_prices"]["Copper Ore"] == pytest.approx(7.842947331230081)
    assert idle["market_minus_reference"] == idle["market_score"] - idle["reference_score"]
    if opponent == "idle":
        assert idle["market_minus_discounted_reference"] == 0
        assert idle["market_minus_reference"] == idle["unsold_lot_discount_effect"]
        assert prices["action_impacts"] == []
    else:
        assert idle["market_minus_discounted_reference"] == -675
        assert idle["market_minus_reference"] == -716
        assert prices["teams"]["B"]["market_minus_reference"] == 0
        assert prices["action_impacts"]
        assert all(a["action"] == "shop_sold" and a["seat"] in ("Panda", "Owl") and
                   all(x["delta"] < 0 for x in a["changes"].values()) for a in prices["action_impacts"])


def test_attributes_buy_sale_and_cross_team_trade_impacts(recorded):
    impacts = analyze.analyze(recorded.journal.path.parent)["price_channel"]["action_impacts"]
    assert {a["action"] for a in impacts} == {"shop_bought", "shop_sold", "offer_closed"}
    assert [a["absolute_impact"] for a in impacts] == sorted((a["absolute_impact"] for a in impacts), reverse=True)
    actions = {a["action"]: a for a in impacts}
    assert actions["shop_bought"]["seat"] == "Panda"
    assert actions["shop_sold"]["changes"]["Copper Ore"]["delta"] < 0
    trade = actions["offer_closed"]
    assert trade["seat"] == "Panda" and trade["changes"]["Copper Helmet"]["delta"] == 7.5
