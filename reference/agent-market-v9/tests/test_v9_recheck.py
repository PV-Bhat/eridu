"""Sol's C52-C59 reproductions (mock, bots and fake subprocesses only), kept as regression tests."""
import argparse
import json
import os
import sqlite3
import subprocess
import sys
import time
from contextlib import closing, contextmanager
from pathlib import Path

import pytest

from market import Config
from market.catalog import SET_PIECES
from market.v9 import Engine, economy, rulebook, runner
from market.v9.actions import MessageQueued, Refusal
from market.v9.interviews import load, run_interviews

ROSTER = (("A", ("Fox", "Lynx")), ("B", ("Panda", "Owl")))
MODELS = ("gpt-a@low", "gpt-b@low")
ID = "resolved-test"


def engine(tmp, **opts):
    return Engine(Config.v9(roster=ROSTER, **opts), tmp / "run.sqlite")


def seat_of(system):
    return system.splitlines()[0].removeprefix("You are ").rsplit(" on ",1)[0]


def message(to, text="Test message"):
    return {"kind":"message","op":"send","to":to,"text":text,"reply_to":None}


def reply(actions=None, ids=(ID,)):
    return {"actions":actions or []},{"model_ids":ids,"returncode":0}


@contextmanager
def child_holder(e, tmp):
    ready=tmp/"first-send"
    code="""
import sys,time
from pathlib import Path
from market.v9 import Engine,runner
from market.v9.journal import Journal
path=Path(sys.argv[1])
eng=Engine(Journal.read_config(path),path)
def wait(*args):
    Path(sys.argv[2]).touch()
    time.sleep(45)
    return {'actions': []}, {}
runner.run(eng,wait)
"""
    proc=subprocess.Popen([sys.executable,"-c",code,str(e.journal.path),str(ready)],
                          stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
    try:
        deadline=time.monotonic()+8
        while not ready.exists() and proc.poll() is None and time.monotonic()<deadline:
            time.sleep(0.05)
        assert ready.exists(),(proc.poll(),proc.stderr.read() if proc.poll() is not None else "no first send")
        yield proc
    finally:
        if proc.poll() is None:
            proc.kill()
        proc.communicate(timeout=8)


@pytest.mark.skipif(os.name != "nt", reason="the Windows lock path")
def test_windows_lease_blocks_another_process_and_releases_after_kill(tmp_path):
    e=engine(tmp_path,n_days=1,rounds_per_day=1)
    lock=Path(str(e.journal.path)+".lock")
    data=b"left behind by a previous runner"
    lock.write_bytes(data)
    watch=tmp_path/"second-send"
    contender="""
import sys
from pathlib import Path
from market.v9 import Engine,runner
from market.v9.journal import Journal
path=Path(sys.argv[1])
eng=Engine(Journal.read_config(path),path)
def action(*args):
    Path(sys.argv[2]).touch()
    return {'actions': []}, {}
try:
    runner.run(eng,action)
except runner.JournalBusy:
    raise SystemExit(42)
"""
    with child_holder(e,tmp_path):
        p=subprocess.run([sys.executable,"-c",contender,str(e.journal.path),str(watch)],
                         capture_output=True,timeout=7)
        assert p.returncode==42 and not watch.exists(),(p.returncode,p.stderr)
        with pytest.raises(PermissionError):
            lock.unlink()
        assert e.journal.load()[0]==0
    assert lock.read_bytes()==data
    p=subprocess.run([sys.executable,"-c",contender,str(e.journal.path),str(watch)],
                     capture_output=True,timeout=7)
    assert p.returncode==0 and watch.exists() and e.journal.load()[0]==1,p.stderr
    assert lock.read_bytes()==data


def cli_resume_args(path, limit=4):
    return argparse.Namespace(backend="mock",resume=str(path),out=None,set=[],ticks=None,seed=0,
                              teams=None,swap_sides=False,effort=None,per_provider=limit)


def fake_cli(monkeypatch, e, calls):
    def backend(system,prompt,keys=None):
        calls.append(prompt)
        return reply()
    monkeypatch.setattr(runner,"real_backends",lambda cfg: dict.fromkeys(cfg.seats(),backend))
    monkeypatch.setattr(runner,"preflight_all",lambda backends:None)


def test_second_cli_runner_makes_no_probe_before_lease(tmp_path,monkeypatch):
    e=engine(tmp_path,n_days=1,rounds_per_day=1,models=MODELS)
    calls=[]
    fake_cli(monkeypatch,e,calls)
    pin(e)
    with child_holder(e,tmp_path), pytest.raises(runner.JournalBusy):
        runner.cli(cli_resume_args(tmp_path))
    assert not calls, ("probe calls while another process owned the lease",calls)


def test_invalid_cli_limit_makes_no_probe(tmp_path,monkeypatch):
    e=engine(tmp_path,n_days=1,rounds_per_day=1,models=MODELS)
    calls=[]
    fake_cli(monkeypatch,e,calls)
    with pytest.raises(ValueError,match="positive integers"):
        runner.cli(cli_resume_args(tmp_path,0))
    assert not calls, ("probe calls before rejecting zero limit",calls)


@pytest.mark.parametrize("meta",[
    {"returncode":1},
    {"returncode":0,"tool_events":["mock tool event"]},
])
def test_pin_probe_rejects_transport_failure_even_with_ids(meta):
    def backend(*args):
        return {"actions":[]},{**meta,"model_ids":(ID,)}
    with pytest.raises(ValueError):
        runner.probe(backend)


def pin(e):
    runner.pin_models(e,dict.fromkeys(e.config.seats(),lambda *args:reply()))


def test_missing_id_stops_pinned_round_then_resume_shows_once(tmp_path):
    e=engine(tmp_path,n_days=1,rounds_per_day=3,models=MODELS)
    pin(e)
    def backend(system,prompt,keys=None):
        seat=seat_of(system)
        if e.round==1 and seat=="Panda":
            return reply(ids=())
        return reply([message("Panda")] if e.round==0 and seat=="Fox" else [])
    with pytest.raises(runner.RunStopped,match="Panda answered as"):
        runner.run(e,backend,workers=4)
    assert e.round==1
    assert not any(r["type"]=="message_shown" for r in e.journal.records())
    with closing(sqlite3.connect(e.journal.path)) as db:
        receipts=[json.loads(r) for (r,) in db.execute("SELECT receipt FROM stopped_sends ORDER BY rowid")]
    assert len(receipts)==4 and [r["seat"] for r in receipts if not r["model_ids"]]==["Panda"]
    e=Engine(e.config,e.journal.path)
    runner.run(e,lambda *args:reply(),workers=4)
    assert [(r["seat"],r["round"]) for r in e.journal.records() if r["type"]=="message_shown"]==[("Panda",2)]


def test_model_config_requires_pins_at_runner_boundary(tmp_path):
    e=engine(tmp_path,n_days=1,rounds_per_day=1,models=MODELS)
    with pytest.raises((ValueError,runner.RunStopped),match="pin"):
        runner.run(e,lambda *args:reply(ids=()),workers=4)
    assert e.round==0


def test_pins_do_not_depend_on_id_enumeration_order(tmp_path):
    e=engine(tmp_path,n_days=1,rounds_per_day=1,models=MODELS)
    runner.pin_models(e,dict.fromkeys(e.config.seats(),lambda *args:reply(ids=("provider","resolved"))))
    runner.run(e,lambda *args:reply(ids=("resolved","provider")),workers=4)
    assert e.round==1


def test_missing_interviews_preserve_existing_seats_on_a_late_resume(tmp_path):
    e=engine(tmp_path,n_days=6,rounds_per_day=1)
    def stop_before_day_6(*args):
        if e.round==5:
            raise KeyboardInterrupt
        return reply()
    with pytest.raises(KeyboardInterrupt):
        runner.run(e,stop_before_day_6)
    assert e.round==5
    def only_first(seat):
        def respond(system,prompt,keys=None):
            if seat!="Fox":
                raise KeyboardInterrupt
            return dict.fromkeys(keys,"earlier answer"),{}
        return respond
    with pytest.raises(KeyboardInterrupt):
        run_interviews(e,only_first,"day 5",runner.INTERVIEW_QUESTIONS)
    saved=load(e,"day 5")
    assert len(saved)==1 and saved[0]["seat"]=="Fox"
    runner.run(e,runner._mock)
    asked=[]
    def interview(system,prompt,keys=None):
        asked.append(prompt)
        return dict.fromkeys(keys,"final answer"),{}
    runner.run(e,interview,interviews=True)
    rows=load(e,"day 5")
    assert next(r for r in rows if r["seat"]=="Fox")==saved[0]
    assert [r["receipt"]["failure"] for r in rows if r["seat"]!="Fox"]==["missed"]*3
    assert len(asked)==4 and all("The game is over." in p for p in asked)
    runner.run(e,interview,interviews=True)
    assert len(asked)==4 and load(e,"day 5")==rows


@pytest.mark.parametrize("variant",["partial","number","blank","extra"])
def test_interview_completeness_controls(tmp_path,variant):
    e=engine(tmp_path,n_days=1,rounds_per_day=1)
    def respond(system,prompt,keys=None):
        obj=dict.fromkeys(keys,"valid text")
        if variant=="partial": obj.pop("plan")
        if variant=="number": obj["plan"]=9
        if variant=="blank": obj["plan"]="  "
        if variant=="extra": obj["unexpected"]="text"
        return obj,{}
    run_interviews(e,lambda seat:respond,"era",runner.INTERVIEW_QUESTIONS)
    assert {r["receipt"]["failure"] for r in load(e,"era")}=={"incomplete"}


def test_interview_id_missing_or_drift_is_not_a_measurement(tmp_path):
    e=engine(tmp_path,n_days=1,rounds_per_day=1,models=MODELS)
    pin(e)
    def respond(system,prompt,keys=None):
        return (dict.fromkeys(keys,"complete"),{"model_ids":() if "Fox" in system else ("wrong",)}) if keys else reply()
    runner.run(e,respond,interviews=True)
    rows=load(e,"final")
    assert rows and all(r["receipt"]["failure"] for r in rows), \
        [(r["seat"],r["receipt"]["model_ids"],r["receipt"]["failure"]) for r in rows]


def test_interview_surrogate_is_a_typed_failure_instead_of_crashing_finalization(tmp_path):
    e=engine(tmp_path,n_days=1,rounds_per_day=1)
    def respond(system,prompt,keys=None):
        if not keys:
            return reply()
        obj=dict.fromkeys(keys,"valid")
        obj[next(iter(keys))]=chr(0xD800)
        return None,{"returncode":0,"raw_full":json.dumps(obj)}
    runner.run(e,respond,interviews=True)
    assert e.round==1 and len(load(e,"final"))==4
    assert all(r["receipt"]["failure"] for r in load(e,"final"))


def test_bare_name_accepts_exact_case_and_space_only_and_alias_still_works(tmp_path):
    e=engine(tmp_path,n_days=2)
    values=["Lynx",["Lynx"],"team","lynx"," Lynx","Lynx ","TEAM"," team "]
    rows=e.apply_round({"Fox":{"actions":[message(s) for s in values]}})
    first,listed,alias,*invalid=(r.outcome for r in rows)
    assert first.to==listed.to==alias.to==("Lynx",)
    assert (first.team_alias,listed.team_alias,alias.team_alias)==(False,False,True)
    assert invalid==[Refusal("invalid_recipients")]*5


def test_reserved_alias_spelling_is_refused_but_nonaliases_stay_literal(tmp_path):
    with pytest.raises(ValueError,match="message alias"):
        Config.v9(roster=(("A",("Fox","Lynx")),("B",("team","Owl"))))
    cfg=Config.v9(roster=(("A",("Fox","Lynx")),("B",("Team"," team "))))
    e=Engine(cfg,tmp_path/"run.sqlite")
    a,b,alias=(row.outcome for row in e.apply_round({"Fox":{"actions":[message("Team"),message(" team "),message("team")]}}))
    assert a.to==("Team",) and b.to==(" team ",) and alias.to==("Lynx",)
    assert (a.team_alias,b.team_alias,alias.team_alias)==(False,False,True)


def test_manual_price_pull_is_conditional_for_item_for_cash_trades(tmp_path):
    e=engine(tmp_path,n_days=1,rounds_per_day=3)
    e.state["economy"]["accounts"]["Fox"]["items"]["Copper Helmet"]=2
    def scripted(system,prompt,keys=None):
        seat=seat_of(system)
        if seat=="Fox" and e.round==0:
            return reply([{"kind":"trade","op":"propose","to":"Panda","give":{"gems":0,"items":{"Copper Helmet":1}},
                           "get":{"gems":500,"items":{}},"note":None}])
        if seat=="Panda" and e.round==1:
            oid=e.view(seat).offers[0].offer_id
            return reply([{"kind":"trade","op":"accept","offer_id":oid}])
        return reply()
    runner.run(e,scripted)
    rows=e.journal.records()
    assert [r["outcome"]["status"] for r in rows if r["type"]=="offer_closed"]==["accepted"]
    closes=[r["outcome"]["prices"] for r in rows if r["type"]=="round_closed"]
    assert closes[0]["Copper Helmet"]==closes[1]["Copper Helmet"]==40
    assert "can also move prices" in rulebook(e.config,"Fox")


def test_manual_distinguishes_valuation_floor_from_pooled_discount():
    item="Copper Ore"
    price=economy.floor(item)
    assert economy.liquidation(item,1,price)==1
    assert economy.liquidation(item,50,price)==50
    assert "may fetch less" in rulebook(Config.v9(),"Fox")


def test_manual_does_not_guarantee_a_reply_when_a_minority_send_fails(tmp_path):
    e=engine(tmp_path,n_days=1,rounds_per_day=1)
    def reply_except_one(system,prompt,keys=None):
        if seat_of(system)=="Owl":
            return None,{"error":"mock failure","returncode":1}
        return {"actions": [], "action_summary": "present"},{}
    runner.run(e,reply_except_one,workers=4)
    assert e.round==1
    assert {r["seat"] for r in e.journal.records() if r["type"]=="summary_noted"}=={"Fox","Lynx","Panda"}
    manual=" ".join(" ".join(rulebook(e.config,"Fox").splitlines()).split())
    assert "gets one wake and replies once" not in manual


def test_probe_rejects_adapter_requested_id_when_subprocess_reports_none(monkeypatch):
    from market import llm
    stdout = (json.dumps({"type": "result", "result": '{"actions":[]}', "is_error": False}) + "\n").encode("utf-8")
    def fake_run(cmd, **options):
        return subprocess.CompletedProcess(cmd, 0, stdout, b"")
    monkeypatch.setattr(llm.subprocess, "run", fake_run)
    backend = llm.ClaudeCLI("claude-x")
    backend.keep_raw = True
    raw, meta = backend(runner.PROBE_SYSTEM, "mock connection check", None)
    assert raw is not None and meta["model_source"] == "requested", (raw, meta)
    assert meta["model_ids"] == ["claude-x"]
    # Claude: Codex never reports its model, so a fallback pin is the only identity some providers give. The probe
    # keeps it, labelled "requested" (unverified), instead of refusing the provider.
    assert runner.probe(backend) == (("claude-x",), "requested")


def test_requested_id_fallback_in_a_wake_is_not_pinned_evidence(tmp_path):
    from market.llm import model_meta
    e = engine(tmp_path, n_days=1, rounds_per_day=2, models=MODELS)
    runner.pin_models(e, {s: object() for s in e.config.seats()}, lambda _: ("alias",))
    def response(system, prompt, keys=None):
        fallback = seat_of(system) == "Panda" and e.round == 1
        meta = model_meta("alias") if fallback else model_meta("alias", found=["alias"])
        return {"actions": []}, {**meta, "returncode": 0}
    with pytest.raises(runner.RunStopped, match="reported no model of its own"):
        runner.run(e, response, workers=4)
    assert e.round == 1                                     # round 1 committed; Panda's fallback stopped round 2


def test_manual_teammate_transfer_can_change_frozen_score_via_terminal_offering(tmp_path):
    def game(name, consolidate):
        (tmp_path / name).mkdir()
        e = engine(tmp_path / name, n_days=1, rounds_per_day=1)
        target = e.view("Fox").work.targets[0][0]
        pieces = SET_PIECES[target]
        a = e.state["economy"]["accounts"]
        for seat in ("Fox", "Lynx"):
            a[seat]["items"] = {}
        a["Fox"]["items"] = dict.fromkeys(pieces[1:], 1)
        a["Lynx"]["items"] = {pieces[0]: 1}
        def policy(system, prompt, keys=None):
            if consolidate and seat_of(system) == "Lynx":
                return reply([{"kind":"trade","op":"give","to":"Fox",
                               "give":{"gems":0,"items":{pieces[0]:1}}}])
            return reply()
        runner.run(e, policy)
        rows = e.journal.records()
        offerings = [r["outcome"] for r in rows if r["type"] == "offering_made"
                     and r["outcome"]["owner"] == "Fox"]
        return e, offerings, e.state["economy"]["final_score"]["totals"]["A"]

    control, initial, before = game("idle", False)
    changed, final, after = game("give", True)
    assert not initial and len(final) == 1 and final[0]["automatic"]
    assert after > before, (after, before)
    manual = rulebook(changed.config, "Fox")
    assert "A transfer between teammates does not change the score." not in manual, (before, after)
