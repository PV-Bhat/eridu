import json
import sqlite3
from contextlib import closing

import pytest

from market import Config
from market.v9 import Engine, StaleWriter, dispatch, reply_schema, rulebook
from market.v9.actions import Intent, Refusal, Source, StatusIntent, StatusSet


def status(text="Gather ore", scope="team"):
    return {"kind": "status", "op": "set", "scope": scope, "text": text}


def test_status_set_rule_example_uses_roster_and_reaches_engine(tmp_path):
    config = Config.v9(roster=(("Copper", ("Ivy", "Fern")), ("Iron", ("Moss",))))
    text = rulebook(config, "Fern")
    assert "You are Fern on Copper." in text
    assert "Copper (2 seats): Ivy, Fern" in text
    assert "Iron (1 seat): Moss" in text
    assert "[status.set]" in text

    every = [json.loads(line) for line in text.splitlines() if line.startswith("{")]
    assert all(isinstance(decision, Intent) for _, decision in dispatch(config, {"actions": every}))
    examples = [x for x in every if x["kind"] == "status"]
    assert examples == [status("<text>")]
    schema = reply_schema(config)["properties"]["actions"]["items"]["oneOf"]
    assert schema[0]["properties"]["op"] == {"const": "set"}
    assert set(schema[0]["required"]) == examples[0].keys()
    assert schema[0]["additionalProperties"] is False

    resolved, = dispatch(config, {"actions": examples})
    assert resolved[0] == Source("actions", 0)
    assert isinstance(resolved[1], Intent)
    assert resolved[1].payload == StatusIntent("team", "<text>")

    engine = Engine(config, tmp_path / "run.sqlite")
    event, = engine.apply_round({"Fern": {"actions": examples}})
    assert event.outcome == StatusSet("team", "<text>", ("Ivy", "Fern"))
    assert engine.status("Fern", "team") == "<text>"
    assert engine.status("Ivy", "team") == engine.status("Moss", "team") == ""


@pytest.mark.parametrize(("reply", "source", "code"), [
    ({"status": "overwrite"}, Source("status"), "unknown_reply_field"),
    ({"actions": [{**status(), "op": "delete"}]}, Source("actions", 0), "unknown_operation"),
    ({"actions": [{"kind": "status", "scope": "team", "text": "overwrite"}]},
     Source("actions", 0), "missing_operation"),
    ({"actions": [{**status(), "kind": "unrecognized"}]}, Source("actions", 0), "unknown_kind"),
    ({"actions": [{**status(), "seat": "Lynx"}]}, Source("actions", 0), "invalid_action_fields"),
    ({"actions": [status(scope="global")]}, Source("actions", 0), "invalid_scope"),
    ({"actions": [status(text="x" * 121)]}, Source("actions", 0), "invalid_status_text"),
    ({"actions": [status(text="two\nlines")]}, Source("actions", 0), "invalid_status_text"),
    ({"actions": [status(text=42)]}, Source("actions", 0), "invalid_status_text"),
    ({"actions": [None]}, Source("actions", 0), "invalid_action"),
    ({"actions": {}}, Source("actions"), "invalid_actions"),
    (None, Source("reply"), "invalid_reply"),
])
def test_refusal_keeps_status_state(tmp_path, reply, source, code):
    config = Config.v9(global_status=False)
    path = tmp_path / "run.sqlite"
    engine = Engine(config, path)
    engine.apply_round({"Fox": {"actions": [status("Keep this")]}})
    assert engine.status("Fox", "team") == "Keep this"

    event, = engine.apply_round({"Fox": reply})
    assert (event.source, event.outcome) == (source, Refusal(code))
    assert engine.status("Fox", "team") == "Keep this"
    assert engine.status("Fox", "global") == ""
    assert Engine(config, path).status("Fox", "team") == "Keep this"
    assert engine.journal.records()[-2]["outcome"] == {"code": code}


def test_mixed_reply_keeps_one_result_per_input_and_applies_in_order(tmp_path):
    config = Config.v9()
    engine = Engine(config, tmp_path / "run.sqlite")
    events = engine.apply_round({"Fox": {"status": "bad key", "actions": [
        status("first"), None, status("public", "global"), status(""),
    ]}})
    assert [event.source for event in events] == [
        Source("status"), Source("actions", 0), Source("actions", 1),
        Source("actions", 2), Source("actions", 3),
    ]
    assert [type(event.outcome) for event in events] == [Refusal, StatusSet, Refusal, StatusSet, StatusSet]
    assert events[3].outcome.audience == tuple(seat for _, seats in config.roster for seat in seats)
    assert engine.status("Fox", "team") == ""
    assert engine.status("Fox", "global") == "public"

    rows = engine.journal.records()
    assert [(row["seq"], row["round"], row["day"], row["part"], row["ordinal"]) for row in rows] == [
        (index + 1, 1, 1, "morning", index) for index in range(7)
    ]


def test_stale_writer_cannot_commit_after_an_empty_round(tmp_path):
    config = Config.v9()
    path = tmp_path / "run.sqlite"
    current = Engine(config, path)
    stale = Engine(config, path)
    assert current.apply_round({"Fox": {"actions": []}}) == ()
    assert current.round == 1
    assert [r["type"] for r in current.journal.records()] == ["market_opened", "round_closed"]

    with pytest.raises(StaleWriter):
        stale.apply_round({"Fox": {"actions": [status("stale")]}})
    assert stale.round == 0
    assert stale.status("Fox", "team") == ""

    resumed = Engine(config, path)
    assert resumed.round == 1
    resumed.apply_round({"Fox": {"actions": [status("current")]}})
    row, = (r for r in resumed.journal.records() if r["type"] == "status_set")
    assert (row["seq"], row["round"], row["part"]) == (3, 2, "afternoon")
    assert Engine(config, path).status("Fox", "team") == "current"


def test_round_commit_rolls_back_head_and_partial_events(tmp_path):
    config = Config.v9()
    path = tmp_path / "run.sqlite"
    engine = Engine(config, path)
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("""
            CREATE TRIGGER fail_round BEFORE INSERT ON events
            WHEN NEW.ordinal = 1
            BEGIN
                SELECT RAISE(ABORT, 'second event failed');
            END
        """)

    replies = {"Fox": {"actions": [status("first"), status("second")]}}
    with pytest.raises(sqlite3.IntegrityError, match="second event failed"):
        engine.apply_round(replies)
    assert engine.round == 0
    assert engine.status("Fox", "team") == ""
    resumed = Engine(config, path)
    assert resumed.round == 0
    assert resumed.status("Fox", "team") == ""
    assert resumed.journal.records() == ()

    with closing(sqlite3.connect(path)) as db, db:
        db.execute("DROP TRIGGER fail_round")
    resumed.apply_round(replies)
    assert [row["seq"] for row in resumed.journal.records()] == [1, 2, 3, 4]
    assert Engine(config, path).status("Fox", "team") == "second"
