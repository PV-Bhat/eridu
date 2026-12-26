"""Server Security, Observer Data Guard, Seat Isolation, MCP Arena E2E, Auto-Idle Race,
BYOK ProviderHTTP Formatting, Resumable SSE, and Full 100-Day + Act II E2E Tests.
"""

from __future__ import annotations

import json
from pathlib import Path
import threading
import time
import urllib.error
import urllib.request

import pytest

from eridu import llm as L
from eridu import transport as TR

from eridu_live.backends import ProviderHTTP
from eridu_live.data_guard import allowed_file
from eridu_live.driver import STATE_FINAL
from eridu_live.envelope import enveloped_audit
from eridu_live.mcp import EriduMCPClient, handle_rpc_message
from eridu_live.seats import SeatBackend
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


def test_data_guard_observer_only(tmp_path: Path):
    runs = tmp_path / "runs"
    obs = runs / "r1" / "live" / "observer" / "run_manifest.json"
    priv = runs / "r1" / "export" / "private" / "notes" / "day-001.json"
    db = runs / "r1" / "run.sqlite"
    live_db = runs / "r1" / "live.sqlite"
    outside = tmp_path / "secret.txt"
    for p in (obs, priv, db, live_db, outside):
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text("{}", encoding="utf-8")

    assert allowed_file([runs], obs, False) == obs.resolve()
    assert allowed_file([runs], priv, False) is None
    assert allowed_file([runs], priv, True) == priv.resolve()
    assert allowed_file([runs], db, True) is None
    assert allowed_file([runs], live_db, True) is None
    assert allowed_file([runs], outside, True) is None
    assert allowed_file([runs], runs / "r1" / "live" / "observer" / ".." / ".." / "run.sqlite", True) is None


def test_server_security_csrf_origin_and_host_headers(tmp_path: Path):
    st = LiveServerState(runs_dir=tmp_path / "runs")
    srv = create_server(port=0, state=st)
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    try:
        # Missing write token -> 403
        code, _ = _http_req(f"{srv.url}/api/v1/games", method="POST", body={"demo": True, "days": 2})
        assert code == 403

        # Wrong write token -> 403
        code, _ = _http_req(
            f"{srv.url}/api/v1/games",
            method="POST",
            body={"demo": True, "days": 2},
            headers={"X-Eridu-Token": "wrong-token"},
        )
        assert code == 403

        # Evil Origin -> 403
        code, _ = _http_req(
            f"{srv.url}/api/capabilities",
            headers={"Origin": "https://evil.example"},
        )
        assert code == 403

        # Evil Host (DNS rebinding) -> 403
        code, _ = _http_req(
            f"{srv.url}/api/capabilities",
            headers={"Host": "evil.example:8765"},
        )
        assert code == 403

        # Valid loopback + valid token -> works
        code, caps = _http_req(f"{srv.url}/api/capabilities")
        assert code == 200
        assert caps["localRunner"] is True
        assert caps["sessionToken"] == st.session_token
    finally:
        srv.shutdown()
        srv.server_close()


def test_seat_isolation_mcp_arena_e2e_and_author_kind(tmp_path: Path):
    st = LiveServerState(runs_dir=tmp_path / "runs")
    srv = create_server(port=0, state=st)
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    try:
        # Create a 2-seat, 3-day Arena game
        code, game = _http_req(
            f"{srv.url}/api/v1/games",
            method="POST",
            body={
                "arena": True,
                "seats": 2,
                "days": 3,
                "seed": "arena-e2e",
                "clock": "autonomous",
                "afterlife_to": 15,
                "run_act2": True,
            },
            headers={"X-Eridu-Token": st.session_token},
        )
        assert code == 201
        gid = game["game_id"]

        # Connect via MCP shim JSON-RPC
        mcp = EriduMCPClient(srv.url, session_token=st.session_token)
        list_resp = handle_rpc_message(mcp, {"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        tool_names = {t["name"] for t in list_resp["result"]["tools"]}
        assert tool_names == {"join_seat", "await_wake", "submit_turn", "get_city_status", "send_human_decree"}

        j1 = mcp.call_tool("join_seat", {"game_id": gid, "seat": "Agent-1", "agent_label": "agent-alpha"})
        j2 = mcp.call_tool("join_seat", {"game_id": gid, "seat": "Agent-2", "agent_label": "agent-beta"})
        tok1, tok2 = j1["seat_token"], j2["seat_token"]
        assert j1["seat"] == "Agent-1" and j2["seat"] == "Agent-2"
        assert len(j1["manual"]) > 100

        # Seat isolation: Agent-1 token CANNOT read or submit for Agent-2!
        c_forbid, _ = _http_req(
            f"{srv.url}/api/v1/seats/await_wake",
            method="POST",
            body={"seat": "Agent-2", "wait_s": 0.1},
            headers={"Authorization": f"Bearer {tok1}"},
        )
        assert c_forbid == 403
        c_unauth, _ = _http_req(
            f"{srv.url}/api/v1/seats/await_wake",
            method="POST",
            body={"wait_s": 0.1},
            headers={"Authorization": "Bearer st_invalid_token"},
        )
        assert c_unauth == 401

        # Decree via MCP -> ALWAYS tagged author_kind="agent_relay"
        d_relay = mcp.call_tool(
            "send_human_decree",
            {"game_id": gid, "seat": "Agent-1", "text": "Focus on bread and timber."},
        )
        assert d_relay["author_kind"] == "agent_relay"

        # Adversarial relay attempt claiming human_ui in body -> STILL forced to agent_relay!
        c_adv, d_adv = _http_req(
            f"{srv.url}/api/v1/games/{gid}/decrees/relay",
            method="POST",
            body={"seat": "Agent-2", "text": "Build a kiln soon.", "author_kind": "human_ui"},
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_adv == 201
        assert d_adv["author_kind"] == "agent_relay"

        # Play both seats through all 3 days via MCP loop
        def _agent_loop(tok: str) -> int:
            turns = 0
            for _ in range(30):
                w = mcp.call_tool("await_wake", {"seat_token": tok, "wait_s": 2.0})
                if w.get("status") == "game_over":
                    break
                if w.get("status") == "wake":
                    # Test unparseable rejection once on first wake without losing wake
                    if turns == 0:
                        bad = mcp.call_tool("submit_turn", {"seat_token": tok, "wake_id": w["wake_id"], "reply": "not json"})
                        assert bad["status"] == "unparseable"
                    res = mcp.call_tool(
                        "submit_turn",
                        {"seat_token": tok, "wake_id": w["wake_id"], "reply": {"actions": [["build", "woodlot"]]}},
                    )
                    assert res["status"] == "accepted"
                    turns += 1
            return turns

        t1 = threading.Thread(target=_agent_loop, args=(tok1,))
        t2 = threading.Thread(target=_agent_loop, args=(tok2,))
        t1.start()
        t2.start()
        t1.join(timeout=20.0)
        t2.join(timeout=20.0)

        # Wait for Act I audit + Act II finale
        deadline = time.time() + 15.0
        snap = {}
        while time.time() < deadline:
            _, snap = _http_req(f"{srv.url}/api/v1/games/{gid}")
            if snap.get("state") == STATE_FINAL:
                break
            time.sleep(0.1)

        assert snap["state"] == STATE_FINAL
        assert snap["day"] == 3
        assert snap["audit"] == "passed"
        assert snap["legacy"] is not None and snap["legacy"]["day"] >= 10
        assert all(d["author_kind"] == "agent_relay" for d in snap["decrees"])

        # Enveloped audit passes cleanly
        env_rep = enveloped_audit(tmp_path / "runs" / gid / "run.sqlite", tmp_path / "runs" / gid / "live.sqlite")
        assert env_rep["enveloped"] is True

        # Revoked token after game over -> 401
        c_rev, _ = _http_req(
            f"{srv.url}/api/v1/seats/await_wake",
            method="POST",
            body={"wait_s": 0.1},
            headers={"Authorization": f"Bearer {tok1}"},
        )
        assert c_rev == 401
    finally:
        srv.shutdown()
        srv.server_close()


def test_auto_idle_timeout_race_with_late_submit(tmp_path: Path):
    from eridu_live.ledger import LiveLedger

    ledger = LiveLedger(tmp_path / "race.sqlite")
    ledger.init_study(condition="agent_arena", clock="autonomous")
    seat_b = SeatBackend("Agent-1", turn_timeout_s=0.15, ledger=ledger)
    seat_b.observe({"day": 1}, [])

    result_box: list = []

    def _call():
        result_box.append(seat_b("sys", "wake prompt"))

    t = threading.Thread(target=_call)
    t.start()

    wake = seat_b.await_wake(wait_s=2.0)
    assert wake["status"] == "wake"
    wid = wake["wake_id"]

    # Wait past auto_idle timeout
    t.join(timeout=5.0)
    assert len(result_box) == 1
    assert result_box[0][0] == {}  # valid empty no-change reply
    assert len(ledger.auto_idles()) == 1

    # Late submit_turn MUST return stale_wake cleanly
    late = seat_b.submit_turn(wid, {"actions": [["build", "farm"]]})
    assert late["status"] == "stale_wake"


def test_byok_provider_http_specs_and_transport_compatibility():
    # OpenAI uses max_completion_tokens + reasoning_effort
    oai = ProviderHTTP("openai", "gpt-5.2", api_key="sk-test-123", effort="low")
    assert isinstance(oai, L.OpenAIHTTP)
    assert TR.backend_name(oai) == "openai"
    body = oai.request_body("hello")
    assert "max_completion_tokens" in body and "max_tokens" not in body
    assert body["reasoning_effort"] == "low"

    # Gemini OpenAI-compat uses max_tokens
    gem = ProviderHTTP("gemini", "gemini-2.5-pro", api_key="AIza-test", effort="medium")
    assert TR.backend_name(gem) == "openai"
    gbody = gem.request_body("hello")
    assert "max_tokens" in gbody and gbody["reasoning_effort"] == "medium"

    # OpenRouter adds usage.include
    orr = ProviderHTTP("openrouter", "anthropic/claude-opus-4", api_key="sk-or-test")
    obody = orr.request_body("hello")
    assert obody["usage"] == {"include": True}

    # Ollama disables effort
    oll = ProviderHTTP("ollama", "llama3.3", effort="high")
    lbody = oll.request_body("hello")
    assert "reasoning_effort" not in lbody

    # Anthropic native flag preserved while remaining OpenAIHTTP subclass
    ant = ProviderHTTP("anthropic", "claude-opus-5-5", api_key="sk-ant-test")
    assert isinstance(ant, L.OpenAIHTTP)
    assert TR.backend_name(ant) == "openai"
    assert ant.native_anthropic is True


def test_full_100_day_bot_game_act2_finale_sse_and_bundle(tmp_path: Path):
    """Full 100-day Act I -> Day 400 Act II game + resumable SSE + bundle verification."""
    st = LiveServerState(runs_dir=tmp_path / "runs")
    srv = create_server(port=0, state=st)
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    try:
        code, game = _http_req(
            f"{srv.url}/api/v1/games",
            method="POST",
            body={
                "demo": True,
                "model": "bot:steward",
                "seats": 3,
                "days": 100,
                "seed": "s0-2026",
                "preset": "castle",
                "guided": True,
                "clock": "autonomous",
                "afterlife_to": 400,
                "run_act2": True,
            },
            headers={"X-Eridu-Token": st.session_token},
        )
        assert code == 201
        gid = game["game_id"]

        deadline = time.time() + 180.0
        snap = {}
        while time.time() < deadline:
            _, snap = _http_req(f"{srv.url}/api/v1/games/{gid}")
            if snap.get("state") == STATE_FINAL:
                break
            time.sleep(0.2)

        assert snap["state"] == STATE_FINAL
        assert snap["day"] == 100
        assert snap["audit"] == "passed"
        assert snap["reign"]["day"] == 100 and snap["reign"]["score"] > 0
        assert snap["legacy"]["day"] > 100 and snap["legacy"]["score"] >= snap["reign"]["score"]

        # Check all 4 Run.open() files exist in live/observer and export/observer
        obs = tmp_path / "runs" / gid / "live" / "observer"
        assert (obs / "run_manifest.json").is_file()
        assert (obs / "aggregates" / "daily_summary.json").is_file()
        assert (obs / "aggregates" / "delivery_audit.json").is_file()
        assert (obs / "aggregates" / "compute_summary.json").is_file()
        manifest = json.loads((obs / "run_manifest.json").read_text(encoding="utf-8"))
        assert manifest["study"]["condition"] == "human_guided"
        assert manifest["committed_days"] == 100

        # Check /runs.json, /data/, /cache/events/, and /afterlife/
        c_runs, runs = _http_req(f"{srv.url}/runs.json")
        assert c_runs == 200 and any(r["name"] == gid for r in runs)
        c_man, _ = _http_req(f"{srv.url}/data/runs/{gid}/live/observer/run_manifest.json")
        assert c_man == 200
        c_ev, ev_doc = _http_req(f"{srv.url}/cache/events/runs/{gid}/live/day-001.json")
        assert c_ev == 200 and isinstance(ev_doc.get("events"), list)
        c_aft, aft_doc = _http_req(f"{srv.url}/afterlife/{gid}.json")
        assert c_aft == 200 and "series" in aft_doc

        # Resumable feed check via ledger
        drv = st.games[gid]
        all_ev = drv.bus.since(0)
        assert any(e["type"] == "day.committed" for e in all_ev)
        assert any(e["type"] == "act2.day" for e in all_ev)
        assert any(e["type"] == "game.final" for e in all_ev)
        mid_seq = all_ev[len(all_ev) // 2]["seq"]
        resumed = drv.bus.since(mid_seq)
        assert all(e["seq"] > mid_seq for e in resumed)

        # Bundle preview + build via HTTP
        c_prev, prev = _http_req(
            f"{srv.url}/api/v1/games/{gid}/bundle",
            method="POST",
            body={"preview_only": True},
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_prev == 200 and "diff_items" in prev
        c_bun, bun = _http_req(
            f"{srv.url}/api/v1/games/{gid}/bundle",
            method="POST",
            body={"preview_only": False, "handle": "season0-player"},
            headers={"X-Eridu-Token": st.session_token},
        )
        assert c_bun == 200 and bun["manifest"]["handle"] == "season0-player"
    finally:
        srv.shutdown()
        srv.server_close()
