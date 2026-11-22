"""(v9 slice 2) Seat views: every channel reaches exactly its audience, delivery is proved from the sent prompt, and
the sender learns the truth. These tests are the presence contract (spec rules 1.1-1.5): each one performs the sender
action and reads the receiver's actual prompt."""
from dataclasses import fields, replace

import pytest

from market import Config
from market.v9 import Engine, GameOver, Wake, economy
from market.v9.actions import MessageQueued, Refusal
from market.v9.views import AccountView, LedgerRow, MarketView, MessageRow, OfferRow, OutboxRow, PostRow, RENDERERS, SeatView, render

A, B = ("Fox", "Lynx", "Otter"), ("Koala", "Panda", "Tiger")


def _engine(tmp_path, **kw):
    return Engine(Config.v9(roster=(("Team A", A), ("Team B", B)), **kw), tmp_path / "run.sqlite")


def _send(to, text, reply_to=None):
    return {"kind": "message", "op": "send", "to": to, "text": text, "reply_to": reply_to}


def _shown_round(e, seats):
    """Give every seat its wake, as a runner whose sends all succeed would."""
    wakes = {s: e.wake(s) for s in seats}
    for w in wakes.values():
        e.mark_shown(w, f"send-{w.seat}-{w.round}")
    return wakes


# ---------------------------------------------------------------------------------------------- messages
def test_a_direct_message_reaches_its_recipients_next_wake_and_nobody_else(tmp_path):
    e = _engine(tmp_path)
    body = "marker-dm: I can forge Iron for you, send 2 Meteorite"
    ev, = e.apply_round({"Fox": {"actions": [_send(["Koala", "Lynx"], body)]}})
    assert isinstance(ev.outcome, MessageQueued)
    mid = ev.outcome.msg_id
    wakes = _shown_round(e, A + B)
    assert body in wakes["Koala"].prompt and body in wakes["Lynx"].prompt
    assert all(body not in wakes[s].prompt for s in ("Otter", "Panda", "Tiger", "Fox"))
    assert e.delivery(mid) == {"Koala": {"state": "queued"}, "Lynx": {"state": "queued"}}   # staged until the commit
    e.apply_round({})
    assert e.delivery(mid) == {"Koala": {"state": "shown", "round": 2}, "Lynx": {"state": "shown", "round": 2}}
    assert f"#{mid} to Koala, Lynx: Koala shown in round 2; Lynx shown in round 2" in e.wake("Fox").prompt
    assert body not in e.wake("Koala").prompt                     # shown once, then gone from the inbox


def test_the_team_alias_reaches_every_teammate_and_no_rival(tmp_path):
    e = _engine(tmp_path)
    body = "marker-team: plan for day 2"
    e.apply_round({"Otter": {"actions": [_send("team", body)]}})
    wakes = _shown_round(e, A + B)
    assert body in wakes["Fox"].prompt and body in wakes["Lynx"].prompt
    assert all(body not in wakes[s].prompt for s in B + ("Otter",))


def test_a_failed_send_keeps_the_message_queued_and_it_is_shown_at_the_next_wake(tmp_path):
    e = _engine(tmp_path)
    queued, = e.apply_round({"Fox": {"actions": [_send(["Panda"], "marker-retry")]}})
    mid = queued.outcome.msg_id
    lost = e.wake("Panda")                                       # rendered, but the backend call failed: no mark
    assert "marker-retry" in lost.prompt
    e.apply_round({})
    assert e.delivery(mid) == {"Panda": {"state": "queued"}}
    again = e.wake("Panda")
    assert "marker-retry" in again.prompt
    e.mark_shown(again, "send-panda-3")
    e.apply_round({})
    assert e.delivery(mid)["Panda"] == {"state": "shown", "round": 3}


def test_a_span_that_does_not_hold_the_body_is_rejected_and_nothing_is_marked(tmp_path):
    e = _engine(tmp_path)
    queued, = e.apply_round({"Fox": {"actions": [_send(["Lynx", "Otter"], "marker-span")]}})
    mid = queued.outcome.msg_id
    w = e.wake("Lynx")
    tampered = replace(w, prompt=w.prompt.replace("marker-span", "marker-SPAN"))
    with pytest.raises(ValueError):
        e.mark_shown(tampered, "send-1")
    fake = f"- #{mid} from Fox to Lynx, Otter (round 1): marker-span"
    at = fake.index("marker-span")
    forged = Wake("Otter", w.round, fake, {mid: (at, at + len("marker-span"))})   # a valid span, but not issued
    with pytest.raises(ValueError):                      # a prompt this engine never issued
        e.mark_shown(forged, "send-2")
    with pytest.raises(ValueError):                      # the issued prompt with its spans dropped (C30)
        e.mark_shown(replace(w, spans={}), "send-3")
    e.apply_round({})
    assert e.delivery(mid) == {"Lynx": {"state": "queued"}, "Otter": {"state": "queued"}}


def test_a_full_inbox_refuses_the_whole_send_and_queues_nothing(tmp_path):
    e = _engine(tmp_path, inbox_cap=2)
    e.apply_round({"Fox": {"actions": [_send(["Koala"], "one"), _send(["Koala"], "two")]}})
    ev, = e.apply_round({"Lynx": {"actions": [_send(["Panda", "Koala"], "full-inbox-marker")]}})
    assert ev.outcome == Refusal("recipient_inbox_full")
    assert len(e.state["messages"]) == 2 and "full-inbox-marker" not in e.wake("Panda").prompt


@pytest.mark.parametrize("kind, code", [
    ("message", "invalid_message_text"),
    ("board", "invalid_post_text"),
    ("status", "invalid_status_text"),
    ("trade", "invalid_offer_note"),
    ("memory", "invalid_memory"),
    ("action_summary", "invalid_action_summary"),
])
def test_non_utf8_text_is_refused_before_it_can_reach_a_wake(tmp_path, kind, code):
    bad = "invalid-utf8-marker\ud800"
    actions = {
        "message": _send(["Lynx"], bad),
        "board": {"kind": "board", "op": "post", "type": "note", "text": bad},
        "status": {"kind": "status", "op": "set", "scope": "team", "text": bad},
        "trade": {"kind": "trade", "op": "propose", "to": "Lynx", "note": bad,
                  "give": {"gems": 1, "items": {}}, "get": {"gems": 0, "items": {}}},
    }
    reply = {"actions": [actions[kind]]} if kind in actions else {"actions": [], kind: bad}
    e = _engine(tmp_path)
    refused, = e.apply_round({"Fox": reply})
    assert refused.outcome == Refusal(code)
    resumed = _engine(tmp_path)
    for seat in e.config.seats():
        assert "invalid-utf8-marker" not in resumed.wake(seat).prompt


def test_the_last_round_refuses_new_messages_and_ends_unseen_ones_as_undelivered(tmp_path):
    e = _engine(tmp_path, n_days=1)                       # rounds 1-3
    e.apply_round({"Fox": {"actions": [_send(["Lynx"], "early")]}})
    e.apply_round({})                                     # round 2: Lynx's wake failed, so it was never marked
    last, closed = e.apply_round({"Fox": {"actions": [_send(["Otter"], "too late")]}})
    assert last.outcome == Refusal("no_later_wake")
    assert closed.outcome.event_type == "message_undelivered" and closed.seat == "Lynx"
    assert e.delivery(1) == {"Lynx": {"state": "undelivered", "reason": "the game ended before it was shown"}}


@pytest.mark.parametrize("to, code", [
    (["Fox"], "invalid_recipients"),                      # yourself
    (["Nobody"], "invalid_recipients"),
    (["Lynx", "Lynx"], "invalid_recipients"),
    (["Lynx", "team"], "invalid_recipients"),             # the alias is not a name
    (["Lynx", "Otter", "Koala", "Panda"], "invalid_recipients"),
    ([], "invalid_recipients"),
    ("everyone", "invalid_recipients"),
    ("Fox", "invalid_recipients"),                        # a bare name is still checked: yourself
    ("Nobody", "invalid_recipients"),
])
def test_bad_recipient_lists_are_refused_before_any_write(tmp_path, to, code):
    e = _engine(tmp_path)
    ev, = e.apply_round({"Fox": {"actions": [_send(to, "x")]}})
    assert ev.outcome == Refusal(code)
    assert e.state["messages"] == {} and e.state["next_msg"] == {}


def test_a_bare_name_is_a_one_name_list(tmp_path):
    """Models write "to": "Lynx" (GPT-6.1 Terra test 2 had 14 such refusals). It must reach Lynx and nobody else."""
    e = _engine(tmp_path)
    ev, = e.apply_round({"Fox": {"actions": [_send("Lynx", "bare-name-marker")]}})
    assert ev.outcome.to == ("Lynx",) and ev.outcome.team_alias is False
    wakes = _shown_round(e, A + B)
    assert "bare-name-marker" in wakes["Lynx"].prompt
    assert all("bare-name-marker" not in wakes[s].prompt for s in A + B if s != "Lynx")


# ---------------------------------------------------------------------------------------------- board and statuses
def test_board_posts_reach_the_team_only_and_have_a_cap_and_an_owner(tmp_path):
    e = _engine(tmp_path, board_max_live=2)
    post = lambda t: {"kind": "board", "op": "post", "type": "need", "text": t}   # noqa: E731
    evs = e.apply_round({"Fox": {"actions": [post("marker-p1"), post("marker-p2"), post("marker-p3")]}})
    assert [type(x.outcome).__name__ for x in evs] == ["BoardPosted", "BoardPosted", "Refusal"]
    wakes = _shown_round(e, A + B)
    assert "marker-p1" in wakes["Lynx"].prompt and "(need): marker-p2" in wakes["Otter"].prompt
    assert all("marker-p" not in wakes[s].prompt for s in B)
    ev, = e.apply_round({"Lynx": {"actions": [{"kind": "board", "op": "delete", "post_id": 1}]}})
    assert ev.outcome == Refusal("not_your_post")
    e.apply_round({"Fox": {"actions": [{"kind": "board", "op": "delete", "post_id": 1}]}})
    assert "marker-p1" not in e.wake("Lynx").prompt and "marker-p2" in e.wake("Lynx").prompt


def test_a_team_status_reaches_teammates_and_a_global_status_reaches_rivals(tmp_path):
    e = _engine(tmp_path)
    st = lambda scope, t: {"kind": "status", "op": "set", "scope": scope, "text": t}   # noqa: E731
    e.apply_round({"Fox": {"actions": [st("team", "marker-ts"), st("global", "marker-gs")]}})
    assert "Fox: marker-ts" in e.wake("Lynx").prompt
    assert "marker-ts" not in e.wake("Koala").prompt
    assert "Fox: marker-gs" in e.wake("Koala").prompt


def test_memory_is_shown_back_to_its_owner_only(tmp_path):
    e = _engine(tmp_path)
    evs = e.apply_round({"Fox": {"memory": "marker-mem", "action_summary": "why", "actions": []}})
    assert [type(x.outcome).__name__ for x in evs] == ["MemorySet", "SummaryNoted"]
    assert "marker-mem" in e.wake("Fox").prompt and "marker-mem" not in e.wake("Lynx").prompt


# ---------------------------------------------------------------------------------------------- arms
@pytest.mark.parametrize("arm, refused", [
    ("no-dm", {"message"}),
    ("silent", {"message", "board", "status"}),
])
def test_an_arm_switches_channels_off_in_the_rules_the_engine_and_the_view(tmp_path, arm, refused):
    from market.v9 import reply_schema, rulebook
    e = _engine(tmp_path, arm=arm)
    acts = [_send("team", "x"), {"kind": "board", "op": "post", "type": "note", "text": "x"},
            {"kind": "status", "op": "set", "scope": "team", "text": "x"}]
    evs = e.apply_round({"Fox": {"actions": acts}})
    got = {a["kind"] for a, ev in zip(acts, evs) if ev.outcome == Refusal("channel_disabled")}
    assert got == refused
    kinds = {v["properties"]["kind"]["const"] for v in reply_schema(e.config)["properties"]["actions"]["items"]["oneOf"]}
    assert not kinds & refused
    text = rulebook(e.config, "Fox")
    assert all(f"[{k}." not in text for k in refused)
    assert "Messages to you: not in this game." in e.wake("Lynx").prompt


# ---------------------------------------------------------------------------------------------- the renderer
def test_every_view_field_has_a_renderer_and_a_filled_field_reaches_the_prompt():
    assert set(RENDERERS) == {f.name for f in fields(SeatView)}
    v = SeatView(("SEAT1", "TEAM1", 4, 2, 60, "PART1"), (("TEAM1", ("SEAT1", "ROSTER1")),), "MEMORY1",
                 (("ROSTER1", "TSTATUS1"),), (("ROSTER1", "GSTATUS1"),), (PostRow(9, "ROSTER1", "need", "POST1"),),
                 (MessageRow(7, "ROSTER1", ("SEAT1",), "INBOX1", None, 3),),
                 (OutboxRow(5, ("ROSTER1",), (("ROSTER1", "OUTSTATE1"),)),),
                 AccountView(89, 22, (("ACCOUNT1", 2),), (), (), ()),
                 MarketView(((8, "MARKET1", 2, 10),), ()),
                 (LedgerRow("ROSTER1", 107, (("LEDGER1", 2),)),),
                 (OfferRow(8, "ROSTER1", "SEAT1", "OFFER1", "OFFER2", None, 7),))
    text, spans = render(v)
    for marker in ("SEAT1", "TEAM1", "PART1", "ROSTER1", "MEMORY1", "TSTATUS1", "GSTATUS1", "POST1", "INBOX1",
                   "OUTSTATE1", "ACCOUNT1", "MARKET1", "LEDGER1", "OFFER1", "OFFER2"):
        assert marker in text, marker
    start, end = spans[7]
    assert text.encode("utf-8")[start:end] == b"INBOX1"


def test_the_engine_state_survives_a_reload(tmp_path):
    e = _engine(tmp_path)
    e.apply_round({"Fox": {"actions": [_send(["Koala"], "marker-reload"),
                                       {"kind": "board", "op": "post", "type": "plan", "text": "marker-plan"}]}})
    again = _engine(tmp_path)
    assert "marker-reload" in again.wake("Koala").prompt and "marker-plan" in again.wake("Lynx").prompt


# ---------------------------------------------------------------------------------------------- challenges C25-C29
def test_delivery_is_in_the_event_log_and_its_payload_stays_out_of_observer_files(tmp_path):
    import json
    from market.v9.projectors import publish
    e = _engine(tmp_path, n_days=1)
    e.apply_round({"Fox": {"actions": [_send(["Lynx", "Otter"], "marker-log")]}})
    w = e.wake("Lynx")
    e.mark_shown(w, "send-lynx-2")
    e.apply_round({})
    e.apply_round({})                                     # the last round: Otter never saw it
    kinds = [(r["type"], r["seat"]) for r in e.journal.records()]
    assert ("message_shown", "Lynx") in kinds and ("message_undelivered", "Otter") in kinds
    shown = next(r for r in e.journal.records() if r["type"] == "message_shown")
    assert shown["outcome"]["dispatch_ref"] == "send-lynx-2" and len(shown["outcome"]["prompt_sha256"]) == 64
    publish(e.journal)
    for name in ("stream.jsonl", "live.json", "summary.json"):
        data = (tmp_path / name).read_text(encoding="utf-8")
        assert "marker-log" in data
        assert "send-lynx-2" not in data and shown["outcome"]["prompt_sha256"] not in data
    rows = [json.loads(x) for x in (tmp_path / "stream.jsonl").read_text(encoding="utf-8").splitlines()]
    for kind in ("message_shown", "message_undelivered"):
        row, = [r for r in rows if r["type"] == kind]
        assert "outcome" not in row
        for name in ("live.json", "summary.json"):
            assert json.loads((tmp_path / name).read_bytes())["events"][kind] == [row]


def test_a_reply_must_point_to_a_message_the_sender_sent_earlier_or_was_shown(tmp_path):
    e = _engine(tmp_path)
    batch = e.apply_round({"Fox": {"actions": [_send(["Lynx"], "private")]},
                                 "Lynx": {"actions": [_send(["Panda"], "x", reply_to=1)]}})   # same round: unseen
    assert next(ev.outcome for ev in batch if ev.seat == "Lynx") == Refusal("invalid_reply_to")
    future = economy.party_id({}, e.config.seats(), "Otter", ("Fox",))
    new, own_same_round = e.apply_round({
        "Otter": {"actions": [_send(["Fox"], "new"), _send(["Fox"], "re", reply_to=future)]}})
    assert new.outcome.msg_id == future and own_same_round.outcome == Refusal("invalid_reply_to")
    e.wake("Lynx")                                  # rendered, never sent: #1 is still queued for Lynx
    queued, = e.apply_round({"Lynx": {"actions": [_send(["Fox"], "x", reply_to=1)]}})
    assert queued.outcome == Refusal("invalid_reply_to")
    e.mark_shown(e.wake("Lynx"), "send-lynx-3")
    shown_ev, *replies = e.apply_round({
        "Koala": {"actions": [_send(["Panda"], "x", reply_to=1)]},
        "Lynx": {"actions": [_send(["Fox"], "ok", reply_to=1)]},
        "Fox": {"actions": [_send(["Lynx"], "and", reply_to=1)]}})
    assert shown_ev.outcome.event_type == "message_shown"
    by_seat = {ev.seat: ev for ev in replies}
    stranger, own, author = (by_seat[n] for n in ("Koala", "Lynx", "Fox"))
    assert stranger.outcome == Refusal("invalid_reply_to")
    assert isinstance(own.outcome, MessageQueued) and own.outcome.reply_to == 1
    assert isinstance(author.outcome, MessageQueued)
    gone, = e.apply_round({"Fox": {"actions": [_send(["Lynx"], "x", reply_to=99)]}})
    assert gone.outcome == Refusal("invalid_reply_to")


def test_nothing_happens_after_the_last_round(tmp_path):
    e = _engine(tmp_path, n_days=1)
    for _ in range(3):
        e.apply_round({})
    for call in (lambda: e.wake("Fox"), lambda: e.apply_round({"Fox": {"actions": []}})):
        with pytest.raises(GameOver):
            call()
    assert e.round == 3 and e.status("Fox", "team") == ""


@pytest.mark.parametrize("bad", [{"rounds_per_day": 2.5}, {"n_days": True}, {"inbox_cap": 0}, {"board_max_live": "3"}])
def test_day_round_and_limit_counts_must_be_positive_integers(bad):
    with pytest.raises(ValueError):
        Config.v9(**bad)


def test_a_state_of_another_format_is_refused_with_a_reason(tmp_path):
    import sqlite3
    from contextlib import closing
    e = _engine(tmp_path)
    with closing(sqlite3.connect(tmp_path / "run.sqlite")) as db, db:
        db.execute("""UPDATE head SET state = '{"format": 99}' WHERE id = 1""")
    with pytest.raises(ValueError, match="format 99"):
        _engine(tmp_path)


def test_a_reply_never_shows_a_parent_id_its_reader_was_not_party_to(tmp_path):
    """C68: message IDs encode sender and audience, so an unseen parent ID leaks a private conversation."""
    e = _engine(tmp_path)
    e.apply_round({"Fox": {"actions": [_send(["Lynx"], "private to Lynx")]}})
    _shown_round(e, A + B)
    e.apply_round({"Fox": {"actions": [_send(["Lynx", "Koala"], "reply to both", reply_to=1)]}})
    wakes = _shown_round(e, A + B)
    assert ", reply to #1)" in wakes["Lynx"].prompt                 # Lynx saw #1
    assert "reply to both" in wakes["Koala"].prompt and "reply to #1" not in wakes["Koala"].prompt
