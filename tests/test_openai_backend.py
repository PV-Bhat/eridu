"""E12 part 1: OpenAI-compatible HTTP backend (`OpenAIHTTP`, `openai_preflight`, transport & runner audit).

Uses a local fake HTTP server (`http.server` on 127.0.0.1:0 in a background thread); no external network is used.
"""
import hashlib
import json
import socket
import sqlite3
import threading
from contextlib import closing
from dataclasses import asdict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from eridu import llm
from eridu import observer as O
from eridu import runner as RN
from eridu.audit import audit
from eridu.llm import JSON_ONLY, NO_TOOLS, OAI_CONTEXT_LIMIT, OpenAIHTTP, openai_preflight
from eridu.transport import Wake, backend_name, expected_payload, send, sent_text, wake_position
from eridu.transport import preflight as transport_preflight

SYSTEM = "Rules: trade well."
WAKE = Wake("Ash", 3, "Round 3.\nMessage #1 from Birch: héllo\n", {1: (10, 20)})


class _ThreadingServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class FakeOpenAIServer:
    """Local OpenAI-compatible server on 127.0.0.1:0 that records every request and replies as configured."""

    def __init__(self):
        self.lock = threading.Lock()
        self.requests = []
        self.models = ["thinkingmachines/Inkling-2-Mini"]
        self.status = 200
        self.error_body = None
        self.delay_event = None
        self.response_model = None
        self.content = '{"actions": []}'
        self.reasoning_content = None
        self.reasoning = None
        self.tool_calls = None
        self.served_by = None
        self.usage = {
            "prompt_tokens": 25,
            "completion_tokens": 12,
            "prompt_tokens_details": {"cached_tokens": 10},
            "completion_tokens_details": {"reasoning_tokens": 4},
        }
        owner = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, fmt, *args):
                pass

            def _send_bytes(self, status, raw, content_type):
                try:
                    self.send_response(status)
                    self.send_header("Content-Type", content_type)
                    self.send_header("Content-Length", str(len(raw)))
                    self.send_header("Connection", "close")
                    self.end_headers()
                    self.wfile.write(raw)
                except OSError:
                    pass

            def _send_json(self, status, obj):
                self._send_bytes(status, json.dumps(obj).encode("utf-8"), "application/json")

            def _send_text(self, status, text):
                self._send_bytes(status, text.encode("utf-8"), "text/plain; charset=utf-8")

            def do_GET(self):
                with owner.lock:
                    owner.requests.append({
                        "method": "GET",
                        "path": self.path,
                        "headers": {k.lower(): v for k, v in self.headers.items()},
                        "body": None,
                    })
                    models = list(owner.models)
                if self.path == "/v1/models":
                    self._send_json(200, {"object": "list", "data": [{"id": m, "object": "model"} for m in models]})
                else:
                    self._send_text(404, "not found")

            def do_POST(self):
                length = int(self.headers.get("Content-Length", "0"))
                raw = self.rfile.read(length)
                body = json.loads(raw.decode("utf-8")) if raw else None
                with owner.lock:
                    owner.requests.append({
                        "method": "POST",
                        "path": self.path,
                        "headers": {k.lower(): v for k, v in self.headers.items()},
                        "body": body,
                    })
                    delay_event = owner.delay_event
                    status = owner.status
                    error_body = owner.error_body
                    resp_model = owner.response_model or (body.get("model") if isinstance(body, dict) else None)
                    content = owner.content
                    reasoning_content = owner.reasoning_content
                    reasoning = owner.reasoning
                    tool_calls = owner.tool_calls
                    usage = owner.usage
                    served_by = owner.served_by
                if delay_event is not None:
                    delay_event.wait(timeout=5.0)
                if status != 200:
                    if isinstance(error_body, dict):
                        self._send_json(status, error_body)
                    else:
                        self._send_text(status, error_body if error_body is not None else f"error {status}")
                    return
                message = {"role": "assistant", "content": content}
                if reasoning_content is not None:
                    message["reasoning_content"] = reasoning_content
                if reasoning is not None:
                    message["reasoning"] = reasoning
                if tool_calls is not None:
                    message["tool_calls"] = tool_calls
                resp = {
                    "id": "chatcmpl-test",
                    "object": "chat.completion",
                    "model": resp_model,
                    "choices": [{"index": 0, "message": message, "finish_reason": "stop"}],
                }
                if usage is not None:
                    resp["usage"] = usage
                if served_by is not None:
                    resp["provider"] = served_by
                self._send_json(200, resp)

        self.server = _ThreadingServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}/v1"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5.0)


@pytest.fixture
def oai_server(monkeypatch):
    srv = FakeOpenAIServer()
    monkeypatch.setenv("ERIDU_OAI_BASE_URL", srv.base_url)
    monkeypatch.delenv("ERIDU_OAI_API_KEY", raising=False)
    monkeypatch.delenv("ERIDU_OAI_MAX_TOKENS", raising=False)
    monkeypatch.delenv("ERIDU_OAI_EFFORT_MODE", raising=False)
    monkeypatch.delenv("ERIDU_OAI_PROVIDER", raising=False)
    try:
        yield srv
    finally:
        if srv.delay_event is not None:
            srv.delay_event.set()
        srv.close()


def test_make_backend_provider_of_at_effort_and_mode_validation(monkeypatch):
    monkeypatch.delenv("ERIDU_OAI_BASE_URL", raising=False)
    monkeypatch.delenv("ERIDU_OAI_API_KEY", raising=False)
    monkeypatch.delenv("ERIDU_OAI_MAX_TOKENS", raising=False)
    monkeypatch.delenv("ERIDU_OAI_EFFORT_MODE", raising=False)

    assert llm.provider_of("oai:x") == "openai"
    assert llm.provider_of("oai:x@low") == "openai"
    assert llm.provider_of("oai:gpt-oss-120b") == "openai"

    b = llm.make_backend("oai:x@low")
    assert isinstance(b, OpenAIHTTP)
    assert b.model == "oai:x"
    assert b.model_id == "x"
    assert b.effort == "low"
    assert b.timeout == 600
    assert b.max_tokens == 32768
    assert b.effort_mode == "reasoning_effort"
    assert b.base_url == "http://127.0.0.1:8000/v1"
    assert backend_name(b) == "openai"

    b_high = b.at_effort("high")
    assert b_high is not b
    assert b_high.effort == "high"
    assert b_high.model == "oai:x" and b_high.model_id == "x"
    assert b.effort == "low"

    monkeypatch.setenv("ERIDU_OAI_EFFORT_MODE", "invalid_mode")
    with pytest.raises(ValueError):
        OpenAIHTTP("x")


def test_exact_request_body_and_effort_modes(oai_server, monkeypatch):
    expected_text = f"{NO_TOOLS}\n\n# GAME RULES\n{SYSTEM}\n\n# THIS WAKE\n{WAKE.prompt}{JSON_ONLY}"

    # Default: no effort -> no reasoning_effort field, default max_tokens 32768, no tools
    b = OpenAIHTTP("thinkingmachines/Inkling-2-Mini")
    reply, _ = b(SYSTEM, WAKE.prompt)
    assert reply == {"actions": []}
    req = oai_server.requests[-1]
    assert req["path"] == "/v1/chat/completions"
    assert "authorization" not in req["headers"]
    assert req["body"] == {
        "model": "thinkingmachines/Inkling-2-Mini",
        "messages": [{"role": "user", "content": expected_text}],
        "max_tokens": 32768,
    }
    assert "tools" not in req["body"]
    assert "tool_choice" not in req["body"]
    assert "reasoning_effort" not in req["body"]

    # Custom max_tokens + effort in reasoning_effort mode
    monkeypatch.setenv("ERIDU_OAI_MAX_TOKENS", "4096")
    b_med = OpenAIHTTP("thinkingmachines/Inkling-2-Mini", effort="medium")
    b_med(SYSTEM, WAKE.prompt)
    assert oai_server.requests[-1]["body"] == {
        "model": "thinkingmachines/Inkling-2-Mini",
        "messages": [{"role": "user", "content": expected_text}],
        "max_tokens": 4096,
        "reasoning_effort": "medium",
    }

    # at_effort updates reasoning_effort on the copy only
    b_high = b_med.at_effort("high")
    b_high(SYSTEM, WAKE.prompt)
    assert oai_server.requests[-1]["body"]["reasoning_effort"] == "high"
    assert b_med.effort == "medium"

    # ERIDU_OAI_EFFORT_MODE="none": no reasoning_effort sent, receipt still reports self.effort
    monkeypatch.setenv("ERIDU_OAI_EFFORT_MODE", "none")
    b_none = OpenAIHTTP("thinkingmachines/Inkling-2-Mini", effort="medium")
    b_none.keep_raw = True
    receipt, text = send(b_none, SYSTEM, WAKE)
    assert oai_server.requests[-1]["body"] == {
        "model": "thinkingmachines/Inkling-2-Mini",
        "messages": [{"role": "user", "content": expected_text}],
        "max_tokens": 4096,
    }
    assert "reasoning_effort" not in oai_server.requests[-1]["body"]
    assert receipt.transport == "ok" and receipt.effort == "medium" and text == '{"actions": []}'


def test_reply_usage_mapping_model_ids_and_reasoning_excluded(oai_server):
    oai_server.response_model = "thinkingmachines/Inkling-2-Mini-v2"
    oai_server.content = '{"actions": [["build", "house"]]}'
    oai_server.reasoning_content = 'private thinking {"actions": [["demolish", "b1"]]}'
    oai_server.reasoning = "alt reasoning text"
    oai_server.usage = {
        "prompt_tokens": 120,
        "completion_tokens": 45,
        "prompt_tokens_details": {"cached_tokens": 80},
        "completion_tokens_details": {"reasoning_tokens": 30},
    }

    b = OpenAIHTTP("thinkingmachines/Inkling-2-Mini")
    b.keep_raw = True
    reply, meta = b(SYSTEM, WAKE.prompt)
    assert reply == {"actions": [["build", "house"]]}
    assert meta["returncode"] == 0
    assert meta["raw_full"] == '{"actions": [["build", "house"]]}'
    assert "private thinking" not in meta["raw_full"]
    assert "alt reasoning" not in meta["raw_full"]
    assert meta["model_requested"] == "oai:thinkingmachines/Inkling-2-Mini"
    assert meta["model_ids"] == ["thinkingmachines/Inkling-2-Mini-v2"]
    assert meta["model_id"] == "thinkingmachines/Inkling-2-Mini-v2"
    assert meta["model_source"] == "cli"
    assert meta["usage"] == {
        "input_tokens": 120,
        "output_tokens": 45,
        "cached_input_tokens": 80,
        "reasoning_tokens": 30,
    }
    assert meta["sent"] == sent_text(b, SYSTEM, WAKE.prompt)

    # Missing optional usage subfields are simply absent
    oai_server.usage = {"prompt_tokens": 50, "completion_tokens": 10}
    _, meta2 = b(SYSTEM, WAKE.prompt)
    assert meta2["usage"] == {"input_tokens": 50, "output_tokens": 10}
    assert "cached_input_tokens" not in meta2["usage"]
    assert "reasoning_tokens" not in meta2["usage"]

    # Default keep_raw=False keeps raw_full out
    b_default = OpenAIHTTP("thinkingmachines/Inkling-2-Mini")
    _, meta3 = b_default(SYSTEM, WAKE.prompt)
    assert "raw_full" not in meta3


def test_transport_send_ok_and_wake_intact(oai_server):
    oai_server.response_model = "thinkingmachines/Inkling-2-Mini"
    b = OpenAIHTTP("thinkingmachines/Inkling-2-Mini", effort="medium")

    # Without keep_raw=True, transport blocks before calling the server
    blocked, text0 = send(b, SYSTEM, WAKE)
    assert blocked.transport == "failed" and "keep_raw" in blocked.error and text0 is None
    assert len(oai_server.requests) == 0

    b.keep_raw = True
    receipt, text = send(b, SYSTEM, WAKE)
    expected = sent_text(b, SYSTEM, WAKE.prompt)
    assert expected == expected_payload("openai", SYSTEM, WAKE.prompt)
    assert receipt.transport == "ok"
    assert receipt.wake_intact is True
    assert receipt.wake_offset == expected.encode("utf-8").index(WAKE.prompt.encode("utf-8"))
    assert receipt.sent == expected
    assert receipt.sent_sha256 == hashlib.sha256(expected.encode("utf-8")).hexdigest()
    assert receipt.backend == "openai"
    assert receipt.model_requested == "oai:thinkingmachines/Inkling-2-Mini"
    assert receipt.model_ids == ("thinkingmachines/Inkling-2-Mini",)
    assert receipt.model_source == "cli"
    assert receipt.effort == "medium"
    assert receipt.returncode == 0
    assert receipt.usage == {
        "input_tokens": 25,
        "output_tokens": 12,
        "cached_input_tokens": 10,
        "reasoning_tokens": 4,
    }
    assert text == '{"actions": []}'

    assert wake_position(b, SYSTEM, WAKE.prompt, expected.replace("héllo", "hello")) == (None, False)
    assert wake_position(b, SYSTEM, WAKE.prompt, "x" + expected) == (receipt.wake_offset + 1, False)


def test_http_429_503_and_internal_retries(oai_server):
    oai_server.status = 429
    oai_server.error_body = "rate limit exceeded"

    b = OpenAIHTTP("thinkingmachines/Inkling-2-Mini")
    b.keep_raw = True
    b.internal_retries = False
    receipt, text = send(b, SYSTEM, WAKE)
    assert receipt.transport == "failed"
    assert receipt.returncode == 429
    assert "429" in receipt.error
    assert RN._RATE_LIMITED.search(receipt.error)
    assert text is None
    assert len(oai_server.requests) == 1

    # With internal_retries=True, 429 retries RATE_LIMIT_WAITS times
    b.internal_retries = True
    b.sleep = lambda s: None
    reply, meta = b(SYSTEM, WAKE.prompt)
    assert reply is None and meta["returncode"] == 429
    assert meta["retries"] == len(b.RATE_LIMIT_WAITS)
    assert len(oai_server.requests) == 2 + len(b.RATE_LIMIT_WAITS)

    # HTTP 503 overload error
    oai_server.status = 503
    oai_server.error_body = "overloaded: no capacity"
    b.internal_retries = False
    receipt503, text503 = send(b, SYSTEM, WAKE)
    assert receipt503.transport == "failed"
    assert receipt503.returncode == 503
    assert "503" in receipt503.error
    assert RN._RATE_LIMITED.search(receipt503.error)
    assert text503 is None


def test_slow_server_timeout(oai_server):
    oai_server.delay_event = threading.Event()
    b = OpenAIHTTP("thinkingmachines/Inkling-2-Mini", timeout=0.2)
    b.keep_raw = True
    b.internal_retries = False
    try:
        receipt, text = send(b, SYSTEM, WAKE)
    finally:
        oai_server.delay_event.set()
    assert receipt.transport == "timeout"
    assert receipt.returncode is None
    assert "timed out" in receipt.error
    assert text is None


def test_tool_calls_is_tool_use_violation(oai_server):
    oai_server.tool_calls = [
        {"id": "call_1", "type": "function", "function": {"name": "read_file", "arguments": '{"path": "live.json"}'}}
    ]
    oai_server.content = '{"actions": []}'
    b = OpenAIHTTP("thinkingmachines/Inkling-2-Mini")
    b.keep_raw = True

    reply, meta = b(SYSTEM, WAKE.prompt)
    assert reply is None
    assert meta["tool_events"] == ["read_file"]          # names only (Sol E12 #1): arguments could echo a key

    receipt, text = send(b, SYSTEM, WAKE)
    assert receipt.transport == "tool_use"
    assert "read_file" in receipt.error
    assert text is None


def test_empty_or_reasoning_only_content_fails(oai_server):
    oai_server.content = None
    oai_server.reasoning_content = "ran out of tokens while thinking"
    b = OpenAIHTTP("thinkingmachines/Inkling-2-Mini")
    b.keep_raw = True

    reply, meta = b(SYSTEM, WAKE.prompt)
    assert reply is None and "raw_full" not in meta
    receipt, text = send(b, SYSTEM, WAKE)
    assert receipt.transport == "failed" and "empty reply" in receipt.error and text is None


def test_connection_refused_is_failed(monkeypatch):
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()

    monkeypatch.setenv("ERIDU_OAI_BASE_URL", f"http://127.0.0.1:{port}/v1")
    monkeypatch.delenv("ERIDU_OAI_API_KEY", raising=False)
    monkeypatch.delenv("ERIDU_OAI_EFFORT_MODE", raising=False)

    b = OpenAIHTTP("thinkingmachines/Inkling-2-Mini", timeout=20)   # Windows takes about 2 s to refuse a closed port
    b.keep_raw = True
    b.internal_retries = False
    receipt, text = send(b, SYSTEM, WAKE)
    assert receipt.transport == "failed"
    assert receipt.returncode is None
    assert receipt.error != ""
    assert text is None


def test_api_key_header_sent_and_never_in_receipt_or_error(oai_server, monkeypatch):
    secret = "sk-eridu-secret-token-xyz987"
    monkeypatch.setenv("ERIDU_OAI_API_KEY", secret)

    b = OpenAIHTTP("thinkingmachines/Inkling-2-Mini")
    b.keep_raw = True
    b.internal_retries = False

    receipt, text = send(b, SYSTEM, WAKE)
    assert receipt.transport == "ok" and text == '{"actions": []}'
    assert oai_server.requests[-1]["headers"].get("authorization") == f"Bearer {secret}"
    assert secret not in json.dumps(asdict(receipt))

    # Even if an error body echoes the key, it must never reach receipt or meta
    oai_server.status = 401
    oai_server.error_body = f"unauthorized token: {secret}"
    receipt_err, text_err = send(b, SYSTEM, WAKE)
    assert receipt_err.transport == "failed" and receipt_err.returncode == 401 and text_err is None
    assert secret not in receipt_err.error
    assert secret not in json.dumps(asdict(receipt_err))

    _, meta_err = b(SYSTEM, WAKE.prompt)
    assert secret not in json.dumps(meta_err)

    # Preflight error also never leaks the key
    ids, err = openai_preflight("oai:thinkingmachines/Inkling-2-Mini")
    assert ids == [] and err and secret not in err


def test_openai_preflight_pass_and_failures(oai_server, tmp_path, capsys):
    oai_server.models = ["thinkingmachines/Inkling-2-Mini"]
    oai_server.response_model = "thinkingmachines/Inkling-2-Mini"
    oai_server.content = "OK"
    oai_server.usage = {"prompt_tokens": 18, "completion_tokens": 1}

    ids, err = openai_preflight("oai:thinkingmachines/Inkling-2-Mini")
    assert ids == ["thinkingmachines/Inkling-2-Mini"] and err is None
    get_req = [r for r in oai_server.requests if r["method"] == "GET"][-1]
    post_req = [r for r in oai_server.requests if r["method"] == "POST"][-1]
    assert get_req["path"] == "/v1/models"
    assert post_req["body"]["messages"] == [{"role": "user", "content": "Reply with the single word OK."}]
    assert "tools" not in post_req["body"]

    # Wired into llm.preflight and transport.preflight
    resolved = llm.preflight(["oai:thinkingmachines/Inkling-2-Mini"], runs_dir=tmp_path)
    assert resolved == {"oai:thinkingmachines/Inkling-2-Mini": ["thinkingmachines/Inkling-2-Mini"]}
    out = capsys.readouterr().out
    assert (f"pre-flight: oai:thinkingmachines/Inkling-2-Mini -> thinkingmachines/Inkling-2-Mini "
            f"(openai: {oai_server.base_url}, no tools)") in out
    assert transport_preflight(OpenAIHTTP("thinkingmachines/Inkling-2-Mini")) is None

    # Fails on a missing model
    oai_server.models = ["other/model"]
    ids, err = openai_preflight("oai:thinkingmachines/Inkling-2-Mini")
    assert ids == [] and err and "not listed" in err

    # Fails on a tool call
    oai_server.models = ["thinkingmachines/Inkling-2-Mini"]
    oai_server.tool_calls = [{"id": "call_1", "type": "function", "function": {"name": "bash", "arguments": "{}"}}]
    ids, err = openai_preflight("oai:thinkingmachines/Inkling-2-Mini")
    assert ids == [] and err and "tool" in err.lower()

    # Fails on a 500-token tiny prompt (above OAI_CONTEXT_LIMIT = 400)
    oai_server.tool_calls = None
    oai_server.usage = {"prompt_tokens": 500, "completion_tokens": 1}
    ids, err = openai_preflight("oai:thinkingmachines/Inkling-2-Mini")
    assert ids == [] and err and "500" in err and str(OAI_CONTEXT_LIMIT) in err


def test_short_game_with_openai_http_seats_audits_and_exports(oai_server, tmp_path):
    oai_server.models = ["thinkingmachines/Inkling-2-Mini"]
    oai_server.response_model = "thinkingmachines/Inkling-2-Mini"
    oai_server.content = "{}"
    oai_server.usage = {
        "prompt_tokens": 300,
        "completion_tokens": 2,
        "prompt_tokens_details": {"cached_tokens": 200},
        "completion_tokens_details": {"reasoning_tokens": 1},
    }

    seats = ["Agent-1", "Agent-2", "Agent-3"]
    backends = RN.real_backends({s: "oai:thinkingmachines/Inkling-2-Mini@medium" for s in seats})

    def probe(backend):
        receipt, _ = send(backend, 'Reply with the JSON object {"actions": []} and nothing else.',
                          Wake("probe", 0, "This is a connection check before the game.", {}))
        assert receipt.transport == "ok" and receipt.wake_intact
        return RN.identity(asdict(receipt))

    db_path = tmp_path / "run.sqlite"
    final = RN.play(db_path, seats, "1", backends, days=3, workers=3, probe=probe)
    assert final["day"] == 3

    report = audit(db_path)
    assert report["days"] == 3
    assert report["proved_items"] > 0

    with closing(sqlite3.connect(db_path)) as db:
        rows = db.execute("SELECT receipt, accepted, pin_status FROM attempts").fetchall()
    assert len(rows) == 3 * 3
    for raw_rec, accepted, status in rows:
        rec = json.loads(raw_rec)
        assert accepted == 1
        assert status == "verified"
        assert rec["backend"] == "openai"
        assert rec["model_requested"] == "oai:thinkingmachines/Inkling-2-Mini"
        assert rec["model_ids"] == ["thinkingmachines/Inkling-2-Mini"]
        assert rec["effort"] == "medium"

    exported = O.export(db_path, tmp_path / "export")
    assert exported["days"] == 3


# ---- Sol's E12 review fixes (Claude, 2026-11-28)

def _parse_only(body, keep_raw=True):
    b = OpenAIHTTP("thinkingmachines/Inkling-2-Mini")
    b.keep_raw = keep_raw
    return b.parse(json.dumps(body) if not isinstance(body, str) else body)


def test_inline_reasoning_is_never_read_as_the_reply():
    body = {"model": "thinkingmachines/Inkling-2-Mini", "choices": [{"message": {
        "content": '<think>{"actions": [["build", "house"]]}</think>{}'}}]}
    reply, meta = _parse_only(body)
    assert reply is None and "reasoning parser" in meta["error"]


def test_a_response_without_a_model_name_fails():
    reply, meta = _parse_only({"choices": [{"message": {"content": "{}"}}]})
    assert reply is None and "named no model" in meta["error"]


def test_usage_accepts_only_nonnegative_integers():
    body = '{"model": "m", "usage": {"prompt_tokens": 1e999, "completion_tokens": -3}, "choices": [{"message": {"content": "{}"}}]}'
    reply, meta = _parse_only(body)
    assert "usage" not in meta


def test_deeply_nested_json_does_not_raise():
    reply, meta = _parse_only("[" * 100000 + "]" * 100000)
    assert reply is None and meta.get("error")


def test_tool_events_keep_names_only():
    body = {"model": "m", "choices": [{"message": {"content": "", "tool_calls": [
        {"type": "function", "function": {"name": "run", "arguments": "{\"secret\": \"sk-abc\"}"}}]}}]}
    reply, meta = _parse_only(body)
    assert reply is None and meta["tool_events"] == ["run"] and "sk-abc" not in json.dumps(meta)


def test_a_plain_503_is_retried_by_the_runner():
    from eridu import runner as RN
    assert RN._RATE_LIMITED.search("HTTP 503: Service Unavailable")
    assert RN._RATE_LIMITED.search("HTTP 503")


def test_openrouter_provider_pin_cost_and_preflight(oai_server, monkeypatch):
    """(2026-11-28) ERIDU_OAI_PROVIDER pins OpenRouter to one host, asks for its cost report, and the pre-flight
    refuses a call another host served. usage.cost reaches the receipt as cost_usd."""
    monkeypatch.setenv("ERIDU_OAI_PROVIDER", "deepinfra")
    oai_server.usage = {"prompt_tokens": 30, "completion_tokens": 5, "cost": 0.0000123}
    b = OpenAIHTTP("thinkingmachines/Inkling-2-Mini", effort="medium")
    b.keep_raw = True
    receipt, text = send(b, SYSTEM, WAKE)
    body = oai_server.requests[-1]["body"]
    assert body["provider"] == {"order": ["deepinfra"], "allow_fallbacks": False}
    assert body["usage"] == {"include": True}
    assert body["messages"][0]["content"] == expected_payload("openai", SYSTEM, WAKE.prompt)
    assert receipt.transport == "ok" and receipt.wake_intact and receipt.cost_usd == pytest.approx(0.0000123)

    for bad in (float("inf"), -1.0, True, "0.1"):          # a cost that is not a finite non-negative number is dropped
        oai_server.usage = {"prompt_tokens": 30, "completion_tokens": 5, "cost": bad}
        receipt, _ = send(b, SYSTEM, WAKE)
        assert receipt.cost_usd is None

    oai_server.usage = {"prompt_tokens": 20, "completion_tokens": 2}
    oai_server.content = "OK"
    oai_server.served_by = "DeepInfra"
    ids, err = openai_preflight("oai:thinkingmachines/Inkling-2-Mini@medium")
    assert err is None and ids == ["thinkingmachines/Inkling-2-Mini"]
    assert oai_server.requests[-1]["body"]["provider"] == {"order": ["deepinfra"], "allow_fallbacks": False}
    oai_server.served_by = "PrimeIntellect"
    ids, err = openai_preflight("oai:thinkingmachines/Inkling-2-Mini@medium")
    assert ids == [] and "not the pinned provider" in err
    oai_server.served_by = None
    ids, err = openai_preflight("oai:thinkingmachines/Inkling-2-Mini@medium")
    assert ids == [] and "not the pinned provider" in err

    monkeypatch.delenv("ERIDU_OAI_PROVIDER")             # no pin (local vLLM): the body carries no routing fields
    OpenAIHTTP("thinkingmachines/Inkling-2-Mini")(SYSTEM, WAKE.prompt)
    assert "provider" not in oai_server.requests[-1]["body"] and "usage" not in oai_server.requests[-1]["body"]
