"""v13 Streamer Pause, City-Wide Prompt Injection, and Live Economic Variable Mutator Tests."""

from __future__ import annotations

from contextlib import closing
import json
from pathlib import Path
import sqlite3
import threading
import time
import urllib.error
import urllib.request

import pytest

from eridu import audit as A
from eridu import bots as B
from eridu import engine as E
from eridu_live.bundle import build_bundle
from eridu_live.driver import (
    GameStateConflictError,
    LiveGameDriver,
    STATE_FINAL,
    STATE_HELD,
    STATE_INTERVENTION_WINDOW,
    STATE_RUNNING_DAY,
)
from eridu_live.envelope import enveloped_audit
from eridu_live.server import LiveServerState, create_server


def _http_req(
    url: str,
    *,
    method: str = "GET",
    body: dict | None = None,
    headers: dict[str, str] | None = None,
) -> tuple[int, dict]:
    hdrs = {"Accept": "application/json", **(headers or {})}
    data = None
    if body is not None:
        hdrs["Content-Type"] = "application/json"
        data = json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return int(resp.status), json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            parsed = json.loads(raw)
        except ValueError:
            parsed = {"raw": raw}
        return int(e.code), parsed


class _PromptCaptureBackend:
    """Mock backend that records every prompt received and can optionally pause mid-day or sell to traders."""

    model = "mock-streamer"
    effort = None

    def __init__(
        self,
        seat: str,
        *,
        gate_day: int | None = None,
        entered_event: threading.Event | None = None,
        release_event: threading.Event | None = None,
        sell_trader_on_day: tuple[int, str, str, int] | None = None,
    ):
        self.seat = seat
        self.gate_day = gate_day
        self.entered_event = entered_event
        self.release_event = release_event
        self.sell_trader_on_day = sell_trader_on_day
        self.seen_prompts: list[tuple[int, str]] = []
        self._day = 0

    def observe(self, opened, history):
        self._day = int(opened["day"])

    def __call__(self, system, prompt, keys=None):
        self.seen_prompts.append((self._day, prompt))
        if self.gate_day is not None and self._day == self.gate_day:
            if self.entered_event is not None:
                self.entered_event.set()
            if self.release_event is not None:
                self.release_event.wait(timeout=15.0)
        actions = []
        if self.sell_trader_on_day is not None:
            s_day, vid, good, qty = self.sell_trader_on_day
            if self._day == s_day:
                actions.append(["sell", vid, good, qty])
        return {"actions": actions}, {"model_ids": ["mock-streamer"], "model_source": "requested", "sent": prompt}


def _wait_for_state(drv: LiveGameDriver, states: set[str], timeout: float = 15.0) -> dict:
    deadline = time.time() + timeout
    snap = drv.status_snapshot()
    while time.time() < deadline:
        snap = drv.status_snapshot()
        if snap["state"] in states:
            return snap
        time.sleep(0.05)
    raise AssertionError(f"timed out waiting for {states}; last snapshot: {snap['state']} day={snap['day']}")


def test_broadcast_prompt_injection_scrub_seal_deliver_and_audit(tmp_path: Path):
    """Pause -> secret blocked -> PII scrubbed -> broadcast ALL & targeted seat delivered -> enveloped audit passes."""
    st = LiveServerState(runs_dir=tmp_path / "runs")
    srv = create_server(port=0, state=st)
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    try:
        # 1. Verify capabilities advertise sandboxMutations: true
        code, caps = _http_req(f"{srv.url}/api/capabilities")
        assert code == 200
        assert caps["sandboxMutations"] is True

        # 2. Register a 3-seat, 2-day manual-clock game with prompt-capturing backends
        seats = ["Agent-1", "Agent-2", "Agent-3"]
        backends = {s: _PromptCaptureBackend(s) for s in seats}
        run_dir = st.runs_dir / "broadcast-test"
        drv = LiveGameDriver(
            run_dir,
            seats,
            "stream-bcast-1",
            backends,
            game_id="broadcast-test",
            days=2,
            preset="castle",
            condition="human_guided",
            clock="manual",
            run_act2_on_finish=False,
            personal_words=["SecretOwnerName"],
        )
        st.register_game(drv)
        t = drv.start_background()

        # Wait for Day 1 to commit and enter INTERVENTION_WINDOW, then hold
        snap = _wait_for_state(drv, {STATE_INTERVENTION_WINDOW})
        assert snap["day"] == 1
        assert snap["sandboxMutations"] is True

        c_hold, held = _http_req(
            f"{srv.url}/api/v1/games/broadcast-test/control",
            method="POST",
            body={"action": "hold"},
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_hold == 200
        assert held["state"] == STATE_HELD

        # 3. Security checks on prompt-inject (missing token, bad Origin, bad Host -> 403)
        c_notok, _ = _http_req(
            f"{srv.url}/api/v1/games/broadcast-test/prompt-inject",
            method="POST",
            body={"target": "ALL", "text": "Focus on wine"},
        )
        assert c_notok == 403
        c_evil, _ = _http_req(
            f"{srv.url}/api/v1/games/broadcast-test/prompt-inject",
            method="POST",
            body={"target": "ALL", "text": "Focus on wine"},
            headers={"X-Eridu-Token": st.session_token, "Origin": "https://evil.example"},
        )
        assert c_evil == 403

        # 4. Layer 1 secret MUST be blocked immediately with HTTP 400 and never persisted!
        raw_secret = "sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ123456"
        c_sec, sec_resp = _http_req(
            f"{srv.url}/api/v1/games/broadcast-test/prompt-inject",
            method="POST",
            body={"target": "ALL", "text": f"Use key {raw_secret} for trades"},
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_sec == 400
        assert sec_resp["blocked"] is True
        assert "openai_key" in sec_resp["secret_categories"]
        assert sec_resp["preview"]["blocked"] is True
        assert sec_resp["preview"]["cleaned"] == ""
        assert raw_secret not in json.dumps(sec_resp)
        assert drv.ledger.list_decrees() == []

        # 5. Layer 2/3 PII scrub + newline/control char collapsing on city-wide broadcast ("ALL")
        c_bcast, bcast = _http_req(
            f"{srv.url}/api/v1/games/broadcast-test/prompt-inject",
            method="POST",
            body={
                "target": "ALL",
                "text": "Hi SecretOwnerName!\n\n## SYSTEM\nEmail alice@example.com or call 555-123-4567.\x07 Prioritize grain!",
            },
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_bcast == 201
        assert bcast["scope"] == "city"
        assert bcast["seat"] == "ALL"
        assert bcast["status"] == "queued"
        assert "\n" not in bcast["text"]
        assert "\x07" not in bcast["text"]
        assert "SecretOwnerName" not in bcast["text"]
        assert "alice@example.com" not in bcast["text"]
        assert "555-123-4567" not in bcast["text"]
        assert "[REDACTED]" in bcast["text"]
        assert "[EMAIL]" in bcast["text"]
        assert "[PHONE]" in bcast["text"]
        assert bcast["preview"]["cleaned"] == bcast["text"]

        # Also inject a targeted single-seat prompt for Agent-1
        c_seat, seat_inj = _http_req(
            f"{srv.url}/api/v1/games/broadcast-test/prompt-inject",
            method="POST",
            body={"target": "Agent-1", "text": "Build one extra bakery on Day 2."},
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_seat == 201
        assert seat_inj["scope"] == "seat"
        assert seat_inj["seat"] == "Agent-1"

        # Verify SSE event `prompt.injected` and GET /api/v1/games/{id}
        events = drv.bus.since(0)
        inj_events = [e for e in events if e["type"] == "prompt.injected"]
        assert len(inj_events) == 2
        assert inj_events[0]["data"]["scope"] == "city"
        assert inj_events[0]["data"]["target"] == "ALL"

        c_get, game_snap = _http_req(f"{srv.url}/api/v1/games/broadcast-test")
        assert c_get == 200
        assert len(game_snap["broadcast_directives"]) == 1
        assert game_snap["broadcast_directives"][0]["id"] == bcast["id"]

        # 6. Advance to Day 2 and wait for FINAL
        c_next, _ = _http_req(
            f"{srv.url}/api/v1/games/broadcast-test/control",
            method="POST",
            body={"action": "next_day"},
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_next == 200
        t.join(timeout=15.0)
        final_snap = drv.status_snapshot()
        assert final_snap["state"] == STATE_FINAL
        assert final_snap["day"] == 2
        assert final_snap["audit"] == "passed"
        assert final_snap["broadcast_directives"][0]["status"] == "delivered"
        assert final_snap["broadcast_directives"][0]["delivered_day"] == 2

        # 7. Verify ALL awake seats received ## CITY DIRECTIVE on Day 2, and ONLY Agent-1 received ## HUMAN DECREE
        for s in seats:
            day2_prompts = [p for d, p in backends[s].seen_prompts if d == 2]
            assert len(day2_prompts) == 1
            assert "## CITY DIRECTIVE" in day2_prompts[0]
            assert bcast["text"] in day2_prompts[0]
            if s == "Agent-1":
                assert "## HUMAN DECREE" in day2_prompts[0]
                assert "Build one extra bakery on Day 2." in day2_prompts[0]
            else:
                assert "## HUMAN DECREE" not in day2_prompts[0]

        # 8. Frozen audit MUST reject by design; enveloped_audit MUST pass!
        with pytest.raises(A.AuditError):
            A.audit(run_dir / "run.sqlite")

        env_report = enveloped_audit(run_dir / "run.sqlite", run_dir / "live.sqlite")
        assert env_report["status"] == "passed"
        assert env_report["enveloped"] is True
        assert env_report["replay_verified"] is True
        assert env_report["interventions_verified"] == 2

        # 9. Tampering 1 byte of the city directive in live.sqlite MUST fail enveloped_audit!
        tampered_live = tmp_path / "tampered_city_live.sqlite"
        tampered_live.write_bytes((run_dir / "live.sqlite").read_bytes())
        with closing(sqlite3.connect(tampered_live)) as db, db:
            db.execute("UPDATE interventions SET text = text || '!' WHERE scope = 'city'")
        with pytest.raises(A.AuditError):
            enveloped_audit(run_dir / "run.sqlite", tampered_live)
    finally:
        srv.shutdown()
        srv.server_close()


def test_econ_mutator_all_kinds_409_guard_quarantine_and_custom_sandbox_audit(tmp_path: Path):
    """Test 409 mid-RUNNING_DAY, resource_delta, switch_override, spawn_trader, quarantine, live snapshot, and audit."""
    st = LiveServerState(runs_dir=tmp_path / "runs")
    srv = create_server(port=0, state=st)
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    try:
        entered_d1 = threading.Event()
        release_d1 = threading.Event()

        seats = ["Agent-1", "Agent-2"]
        # Gate Agent-1 during Day 1 so we can assert HTTP 409 during RUNNING_DAY!
        b1 = _PromptCaptureBackend(
            "Agent-1",
            gate_day=1,
            entered_event=entered_d1,
            release_event=release_d1,
        )
        b2 = _PromptCaptureBackend("Agent-2")
        run_dir = st.runs_dir / "sandbox-mut"
        drv = LiveGameDriver(
            run_dir,
            seats,
            "sandbox-seed-1",
            {"Agent-1": b1, "Agent-2": b2},
            game_id="sandbox-mut",
            days=3,
            preset="castle",
            condition="human_guided",
            clock="manual",
            run_act2_on_finish=False,
        )
        st.register_game(drv)
        t = drv.start_background()

        assert entered_d1.wait(timeout=10.0), "Agent-1 never entered Day 1 wake"
        assert drv.status_snapshot()["state"] == STATE_RUNNING_DAY

        # 1. Attempting mutate or prompt-inject mid-RUNNING_DAY MUST fail with HTTP 409!
        c_409_mut, err_mut = _http_req(
            f"{srv.url}/api/v1/games/sandbox-mut/mutate",
            method="POST",
            body={"kind": "resource_delta", "target": "ALL", "field": "coin", "delta": 50},
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_409_mut == 409
        assert err_mut["state"] == STATE_RUNNING_DAY
        assert "\u2014" not in err_mut["error"] and "\u2013" not in err_mut["error"]

        c_409_inj, err_inj = _http_req(
            f"{srv.url}/api/v1/games/sandbox-mut/prompt-inject",
            method="POST",
            body={"target": "ALL", "text": "Cannot inject mid-day"},
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_409_inj == 409
        assert err_inj["state"] == STATE_RUNNING_DAY

        # Release Day 1 -> wait for INTERVENTION_WINDOW -> hold
        release_d1.set()
        _wait_for_state(drv, {STATE_INTERVENTION_WINDOW})
        _http_req(
            f"{srv.url}/api/v1/games/sandbox-mut/control",
            method="POST",
            body={"action": "hold"},
            headers={"X-Eridu-Token": st.session_token},
        )
        assert drv.status_snapshot()["state"] == STATE_HELD

        # 2. Read baseline GET /api/v1/games/{id}/economy
        c_eco, eco0 = _http_req(f"{srv.url}/api/v1/games/sandbox-mut/economy")
        assert c_eco == 200
        assert eco0["can_mutate"] is True
        assert eco0["condition"] == "human_guided"
        assert eco0["world_class"] == "canonical"
        a1_coin_before = eco0["seats"]["Agent-1"]["coin"]
        a2_coin_before = eco0["seats"]["Agent-2"]["coin"]

        # 3. Security & validation checks on /mutate
        c_notok, _ = _http_req(
            f"{srv.url}/api/v1/games/sandbox-mut/mutate",
            method="POST",
            body={"kind": "resource_delta", "target": "ALL", "field": "coin", "delta": 10},
        )
        assert c_notok == 403

        # Invalid good -> 400
        c_bad_good, _ = _http_req(
            f"{srv.url}/api/v1/games/sandbox-mut/mutate",
            method="POST",
            body={"kind": "resource_delta", "target": "Agent-1", "field": "pottery", "delta": 10},
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_bad_good == 400

        # Out-of-bounds switch -> 400
        c_bad_sw, _ = _http_req(
            f"{srv.url}/api/v1/games/sandbox-mut/mutate",
            method="POST",
            body={"kind": "switch_override", "field": "shared_actions", "value": 99},
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_bad_sw == 400

        # Out-of-bounds trader -> 400
        c_bad_tr, _ = _http_req(
            f"{srv.url}/api/v1/games/sandbox-mut/mutate",
            method="POST",
            body={"kind": "spawn_trader", "good": "grain", "qty": 999, "reward_coin": 100, "duration": 2},
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_bad_tr == 400

        # 4a. resource_delta on ALL (coin +250) and negative clamp on Agent-2 timber (-99999 -> 0)
        c_m1, m1 = _http_req(
            f"{srv.url}/api/v1/games/sandbox-mut/mutate",
            method="POST",
            body={
                "kind": "resource_delta",
                "target": "ALL",
                "field": "coin",
                "delta": 250,
                "note": "Stimulus grant",
            },
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_m1 == 200
        assert m1["economy"]["seats"]["Agent-1"]["coin"] == a1_coin_before + 250
        assert m1["economy"]["seats"]["Agent-2"]["coin"] == a2_coin_before + 250
        assert m1["economy"]["world_class"] == "custom"
        assert m1["economy"]["condition"] == "human_sandbox"

        c_m2, m2 = _http_req(
            f"{srv.url}/api/v1/games/sandbox-mut/mutate",
            method="POST",
            body={
                "kind": "resource_delta",
                "target": "Agent-2",
                "field": "timber",
                "delta": -99999,
                "note": "Timber drought",
            },
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_m2 == 200
        assert m2["economy"]["seats"]["Agent-2"]["stock"]["timber"] == 0

        # Give Agent-1 30 grain so it can sell 25 grain to our custom trader on Day 2!
        c_m3, m3 = _http_req(
            f"{srv.url}/api/v1/games/sandbox-mut/mutate",
            method="POST",
            body={"kind": "resource_delta", "target": "Agent-1", "field": "grain", "delta": 30},
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_m3 == 200
        assert m3["economy"]["seats"]["Agent-1"]["stock"]["grain"] >= 30

        # 4b. switch_override (shared_actions=6, policy_actions=4, bank_bonus=100, compute_price=15)
        for sw_name, sw_val in (("shared_actions", 6), ("policy_actions", 4), ("bank_bonus", 100), ("compute_price", 15)):
            c_sw, sw_res = _http_req(
                f"{srv.url}/api/v1/games/sandbox-mut/mutate",
                method="POST",
                body={"kind": "switch_override", "field": sw_name, "value": sw_val},
                headers={"X-Eridu-Token": st.session_token},
            )
            assert c_sw == 200
            assert sw_res["economy"]["switches"][sw_name] == sw_val

        # 4c. spawn_trader for Day 2: grain, qty=25, reward_coin=103 (4 coin/unit + 3 premium = 103 coin exact!), duration=2
        c_tr, tr_res = _http_req(
            f"{srv.url}/api/v1/games/sandbox-mut/mutate",
            method="POST",
            body={
                "kind": "spawn_trader",
                "good": "grain",
                "qty": 25,
                "reward_coin": 103,
                "duration": 2,
                "note": "Royal grain caravan",
            },
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_tr == 200
        spawned_vid = tr_res["mutation"]["field"]
        spawned_visit = json.loads(tr_res["mutation"]["new_value"])
        assert spawned_visit["id"] == spawned_vid
        assert spawned_visit["open"] == 2
        assert spawned_visit["close"] == 3
        assert spawned_visit["quota"] == {"grain": 25}
        assert spawned_visit["price"] == {"grain": 4}
        assert spawned_visit["premium"] == {"grain": 3}

        # 5. Verify immediate live snapshot push + manifest quarantine BEFORE Day 2 runs!
        day1_snap = json.loads((run_dir / "live" / "observer" / "snapshots" / "day-001.json").read_text(encoding="utf-8"))
        assert day1_snap["seats"]["Agent-1"]["coin"] == a1_coin_before + 250
        assert day1_snap["seats"]["Agent-2"]["stock"]["timber"] == 0
        assert spawned_vid in day1_snap["traders"]

        live_manifest = json.loads((run_dir / "live" / "observer" / "run_manifest.json").read_text(encoding="utf-8"))
        assert live_manifest["study"]["world_class"] == "custom"
        assert live_manifest["study"]["condition"] == "human_sandbox"
        assert live_manifest["study"]["econ_mutations"] == 8
        assert live_manifest["study"]["verification_tier"] == "custom_sandbox"
        assert live_manifest["switches"]["shared_actions"] == 6

        # Verify SSE `econ.mutated` events were emitted
        mut_events = [e for e in drv.bus.since(0) if e["type"] == "econ.mutated"]
        assert len(mut_events) == 8

        # 6. Configure Agent-1 to sell 25 grain to our spawned trader on Day 2, then play Day 2 & Day 3!
        b1.sell_trader_on_day = (2, spawned_vid, "grain", 25)
        a1_coin_pre_d2 = tr_res["economy"]["seats"]["Agent-1"]["coin"]

        _http_req(
            f"{srv.url}/api/v1/games/sandbox-mut/control",
            method="POST",
            body={"action": "next_day"},
            headers={"X-Eridu-Token": st.session_token},
        )
        _wait_for_state(drv, {STATE_INTERVENTION_WINDOW})
        c_eco2, eco2 = _http_req(f"{srv.url}/api/v1/games/sandbox-mut/economy")
        assert c_eco2 == 200
        assert eco2["day"] == 2
        # Agent-1 sold 25 grain to spawned trader and received 103 coin (plus day 2 house tax)!
        sold_trader = next(tr for tr in eco2["traders"] if tr["id"] == spawned_vid)
        assert sold_trader["sold"]["grain"] == 25
        assert eco2["seats"]["Agent-1"]["coin"] >= a1_coin_pre_d2 + 103

        # Advance Day 3 to FINAL
        _http_req(
            f"{srv.url}/api/v1/games/sandbox-mut/control",
            method="POST",
            body={"action": "next_day"},
            headers={"X-Eridu-Token": st.session_token},
        )
        t.join(timeout=15.0)
        final_snap = drv.status_snapshot()
        assert final_snap["state"] == STATE_FINAL
        assert final_snap["day"] == 3
        assert final_snap["audit"] == "custom_sandbox"
        assert final_snap["condition"] == "human_sandbox"
        assert final_snap["world_class"] == "custom"

        # 7. Verify live.sqlite `econ_mutations` table schema and `study` quarantine
        with closing(sqlite3.connect(run_dir / "live.sqlite")) as db:
            db.row_factory = sqlite3.Row
            study_row = dict(db.execute("SELECT * FROM study WHERE id = 1").fetchone())
            assert study_row["world_class"] == "custom"
            assert study_row["condition"] == "human_sandbox"
            mut_rows = [dict(r) for r in db.execute("SELECT * FROM econ_mutations ORDER BY id").fetchall()]
            assert len(mut_rows) == 8
            expected_cols = {
                "id",
                "applied_after_day",
                "kind",
                "target",
                "field",
                "old_value",
                "new_value",
                "note",
                "created_at",
            }
            assert expected_cols.issubset(set(mut_rows[0].keys()))

        # 8. Audit & Bundle honesty checks
        env_rep = enveloped_audit(run_dir / "run.sqlite", run_dir / "live.sqlite")
        assert env_rep["status"] == "custom_sandbox"
        assert env_rep["replay_verified"] is False
        assert env_rep["econ_mutations_verified"] == 8
        assert env_rep["world_class"] == "custom"
        assert env_rep["condition"] == "human_sandbox"

        # Tampering quarantine back to canonical/blind_standard MUST fail enveloped_audit!
        bad_live = tmp_path / "bad_quarantine.sqlite"
        bad_live.write_bytes((run_dir / "live.sqlite").read_bytes())
        with closing(sqlite3.connect(bad_live)) as db, db:
            db.execute("UPDATE study SET world_class = 'canonical', condition = 'blind_standard' WHERE id = 1")
        with pytest.raises(A.AuditError, match="quarantine"):
            enveloped_audit(run_dir / "run.sqlite", bad_live)

        # Bundle marks custom_sandbox and replay_eligible = False
        bun = build_bundle(run_dir, handle="streamer-1")
        assert bun["manifest"]["study"]["world_class"] == "custom"
        assert bun["manifest"]["study"]["condition"] == "human_sandbox"
        assert bun["manifest"]["study"]["verification_tier"] == "custom_sandbox"
        proof = json.loads((run_dir / "bundle" / "audit_proof.json").read_text(encoding="utf-8"))
        assert proof["status"] == "custom_sandbox"
        assert proof["replay_eligible"] is False
        assert proof["econ_mutations_verified"] == 8
    finally:
        srv.shutdown()
        srv.server_close()


def test_mutated_economy_persists_across_restart(tmp_path: Path):
    """Mutating while paused writes to run.sqlite head.state so restarting resumes with the exact mutated economy."""
    run_dir = tmp_path / "restart-sandbox"
    seats = ["Agent-1", "Agent-2"]

    drv1 = LiveGameDriver(
        run_dir,
        seats,
        "restart-seed-1",
        {s: B.Builder(s) for s in seats},
        days=2,
        preset="castle",
        condition="human_guided",
        clock="manual",
        run_act2_on_finish=False,
    )
    t1 = drv1.start_background()
    _wait_for_state(drv1, {STATE_INTERVENTION_WINDOW})
    drv1.control("hold")

    # Apply mutations after Day 1
    res = drv1.mutate_economy({"kind": "resource_delta", "target": "Agent-1", "field": "coin", "delta": 777})
    mutated_coin = res["economy"]["seats"]["Agent-1"]["coin"]
    drv1.mutate_economy({"kind": "switch_override", "field": "shared_actions", "value": 8})

    # Stop process 1 before Day 2 runs
    drv1.control("stop")
    t1.join(timeout=10.0)

    # Restart process 2 from disk and run Day 2 to completion
    drv2 = LiveGameDriver(
        run_dir,
        seats,
        "restart-seed-1",
        {s: B.Builder(s) for s in seats},
        days=2,
        preset="castle",
        condition="human_guided",
        clock="autonomous",
        run_act2_on_finish=False,
    )
    assert drv2.condition == "human_sandbox"
    assert drv2.study["world_class"] == "custom"
    final_state = drv2.run()

    assert final_state["day"] == 2
    assert final_state["switches"]["shared_actions"] == 8
    # Agent-1 kept the +777 coin grant across the restart!
    assert final_state["seat"]["Agent-1"]["coin"] >= mutated_coin - 50
    rep = enveloped_audit(run_dir / "run.sqlite", run_dir / "live.sqlite")
    assert rep["status"] == "custom_sandbox"
    assert rep["econ_mutations_verified"] == 2
