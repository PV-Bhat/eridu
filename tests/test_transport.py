"""Slice 5: dispatch receipts and provider isolation. Fake subprocesses only; no provider is called."""
import hashlib
import json
import os
import subprocess
from pathlib import Path

import pytest

from eridu import llm
from eridu.llm import AgyCLI, ClaudeCLI, CodexCLI, GrokCLI
from eridu.transport import Wake
from eridu.transport import preflight, send, sent_text, wake_position

SYSTEM = "Rules: trade well."
WAKE = Wake("Ash", 3, "Round 3.\nMessage #1 from Birch: héllo\n", {1: (10, 20)})
REPLY = '{"actions": []}'


def sha(data):
    return hashlib.sha256(data if isinstance(data, bytes) else data.encode("utf-8")).hexdigest()


def lines(*events):
    return ("\n".join(json.dumps(e) for e in events) + "\n").encode("utf-8")


def claude_out(result=REPLY, content=(), tokens=10):
    return lines({"type": "system", "subtype": "init", "model": "claude-x"},
                 {"type": "assistant", "message": {"content": list(content)}},
                 {"type": "result", "result": result, "is_error": False, "modelUsage": {"claude-x": {"outputTokens": 3}},
                  "usage": {"input_tokens": tokens}})


def agy_out(steps=(), tokens=100, response=REPLY):
    return lines({"event": "init", "init": {"model": "gemini-x"}}, *steps,
                 {"event": "result", "result": {"status": "SUCCESS", "response": response,
                                                "usage": {"input_tokens": tokens}}})


def grok_out(**extra):
    return json.dumps({"text": REPLY, "modelUsage": {"grok-x": {}}, "num_turns": 1, "usage": {"input_tokens": 50},
                       **extra}).encode("utf-8")


@pytest.fixture
def proc(monkeypatch, tmp_path):
    """A fake subprocess layer. `seen["stdin"]` holds the exact bytes a call received (the prompt file for Grok)."""
    seen = {"stdout": b"", "stderr": b"", "rc": 0, "calls": 0, "reply": REPLY}
    codex_home = tmp_path / "codex-home"
    codex_home.mkdir()
    (codex_home / "auth.json").write_text("{}")
    grok_home = tmp_path / "grok-home"
    grok_home.mkdir()
    (grok_home / "auth.json").write_text("{}")
    monkeypatch.setattr(llm, "CODEX_HOME_ISOLATED", str(codex_home))
    monkeypatch.setattr(llm, "GROK_HOME_ISOLATED", str(grok_home))
    monkeypatch.chdir(tmp_path)                        # llm.preflight reads earlier runs from ./runs

    def run(cmd, **kw):
        seen["calls"] += 1
        if "raise" in seen:
            raise seen["raise"]
        seen["stdin"] = kw.get("input")
        if "--prompt-file" in cmd:
            seen["stdin"] = Path(cmd[cmd.index("--prompt-file") + 1]).read_bytes()
        out = seen["stdout"](cmd) if callable(seen["stdout"]) else seen["stdout"]
        return subprocess.CompletedProcess(cmd, seen["rc"], out, seen["stderr"])

    class Popen:
        def __init__(self, cmd, **kw):
            self.cmd, self.returncode, self.pid = cmd, seen["rc"], 1

        def communicate(self, input=None, timeout=None):
            seen["calls"] += 1
            seen["stdin"] = input
            if seen["reply"] is not None:
                Path(self.cmd[self.cmd.index("-o") + 1]).write_text(seen["reply"], encoding="utf-8")
            return seen["stdout"], seen["stderr"]

    monkeypatch.setattr(llm.subprocess, "run", run)
    monkeypatch.setattr(llm.subprocess, "Popen", Popen)
    seen["codex_home"] = codex_home
    return seen


# ------------------------------------------------------------------ the exact sent text, pinned per backend class
def raw(backend):
    backend.keep_raw = True
    return backend


def wake_bytes_at(data, receipt, wake=WAKE.prompt):
    return data[receipt.wake_offset:receipt.wake_offset + len(wake.encode("utf-8"))]


def test_claude_sends_the_wake_plus_its_suffix(proc):
    proc["stdout"] = claude_out()
    receipt, text = send(raw(ClaudeCLI("claude-x")), SYSTEM, WAKE)
    sent = proc["stdin"]
    assert sent != WAKE.prompt.encode("utf-8")
    assert receipt.sent_sha256 == sha(sent)
    assert receipt.wake_sha256 == sha(WAKE.prompt) and receipt.system_sha256 == sha(SYSTEM)
    assert receipt.sent_sha256 != receipt.wake_sha256
    assert receipt.wake_offset == 0 and receipt.wake_intact and wake_bytes_at(sent, receipt) == WAKE.prompt.encode()
    assert receipt.transport == "ok" and receipt.returncode == 0 and receipt.error == ""
    assert (receipt.backend, receipt.seat, receipt.round, receipt.model_requested) == ("claude", "Ash", 3, "claude-x")
    assert receipt.model_ids == ("claude-x",)
    assert text == REPLY


def test_v9_blocks_claude_structured_output_before_the_legacy_schema_is_sent(proc):
    proc["stdout"] = claude_out()
    receipt, text = send(raw(ClaudeCLI("claude-x", structured=True)), SYSTEM, WAKE)
    assert receipt.transport == "failed" and "Eridu reply schema" in receipt.error
    assert proc["calls"] == 0 and text is None


def test_codex_sends_rules_then_the_wake_intact(proc):
    proc["stdout"] = lines({"item": {"type": "agent_message", "text": REPLY}})
    receipt, text = send(raw(CodexCLI("gpt-x")), SYSTEM, WAKE)
    assert receipt.sent_sha256 == sha(proc["stdin"]) != receipt.wake_sha256
    assert receipt.wake_offset > 0 and receipt.wake_intact
    assert wake_bytes_at(proc["stdin"], receipt) == WAKE.prompt.encode("utf-8")
    assert receipt.transport == "ok" and text == REPLY


def test_agy_sends_one_stream_json_event_holding_the_text(proc):
    proc["stdout"] = agy_out()
    receipt, _ = send(raw(AgyCLI("gemini-x")), SYSTEM, WAKE)
    sent = json.loads(proc["stdin"])["message"]["content"].encode("utf-8")
    assert receipt.sent_sha256 == sha(sent) and receipt.wake_intact and receipt.wake_offset > 0
    assert wake_bytes_at(sent, receipt) == WAKE.prompt.encode("utf-8")
    assert receipt.transport == "ok" and receipt.model_ids == ("gemini-x",)


def test_grok_sends_its_prompt_file_byte_exact(proc):
    proc["stdout"] = grok_out()
    receipt, _ = send(raw(GrokCLI("grok-x")), SYSTEM, WAKE)
    assert b"\r\n" not in proc["stdin"]                # no newline translation, so spans stay byte-exact
    assert receipt.sent_sha256 == sha(proc["stdin"]) and receipt.wake_intact and receipt.wake_offset > 0
    assert wake_bytes_at(proc["stdin"], receipt) == WAKE.prompt.encode("utf-8")
    assert receipt.transport == "ok" and receipt.model_ids == ("grok-x",)


def test_a_mock_sends_the_wake_itself():
    receipt, text = send(lambda s, p, k=None: ({"actions": []}, {"seconds": 0.0}), SYSTEM, WAKE)
    assert receipt.backend == "mock" and receipt.sent_sha256 == receipt.wake_sha256
    assert (receipt.wake_offset, receipt.wake_intact) == (0, True) and receipt.transport == "ok" and text == REPLY


@pytest.mark.parametrize("backend", [ClaudeCLI("claude-x"), CodexCLI("gpt-x"), AgyCLI("gemini-x"), GrokCLI("grok-x")])
def test_a_tampered_moved_or_missing_wake_is_not_intact(backend):
    good = sent_text(backend, SYSTEM, WAKE.prompt)
    offset, intact = wake_position(backend, SYSTEM, WAKE.prompt, good)
    assert intact and offset == good.encode("utf-8").index(WAKE.prompt.encode("utf-8")[:6])
    native = WAKE.prompt
    tampered = good.replace("héllo", "hello")
    assert wake_position(backend, SYSTEM, WAKE.prompt, tampered) == (None, False)
    assert wake_position(backend, SYSTEM, WAKE.prompt, good.replace(native, "")) == (None, False)
    moved = "x" + good                                 # the wake is present, one byte off its place
    assert wake_position(backend, SYSTEM, WAKE.prompt, moved) == (offset + 1, False)


@pytest.mark.parametrize("backend", [ClaudeCLI("claude-x"), CodexCLI("gpt-x"), AgyCLI("gemini-x"), GrokCLI("grok-x")])
def test_a_default_call_keeps_legacy_meta(proc, backend):
    proc["stdout"] = {ClaudeCLI: claude_out(), CodexCLI: lines({"item": {"type": "agent_message", "text": REPLY}}),
                      AgyCLI: agy_out(), GrokCLI: grok_out()}[type(backend)]
    reply, meta = backend(SYSTEM, WAKE.prompt)
    assert reply == {"actions": []} and "raw_full" not in meta


def test_a_backend_without_keep_raw_is_not_called(proc):
    receipt, text = send(ClaudeCLI("claude-x"), SYSTEM, WAKE)
    assert receipt.transport == "failed" and "keep_raw" in receipt.error and proc["calls"] == 0 and text is None


@pytest.mark.parametrize("backend", [ClaudeCLI("claude-x"), CodexCLI("gpt-x"), AgyCLI("gemini-x"), GrokCLI("grok-x")])
def test_an_unknown_only_reply_reaches_send_in_full(proc, backend):
    long = json.dumps({"mystery": "z" * 6000})
    proc["reply"] = long
    proc["stdout"] = {ClaudeCLI: claude_out(result=long), CodexCLI: b"",
                      AgyCLI: agy_out(response=long), GrokCLI: grok_out(text=long)}[type(backend)]
    receipt, text = send(raw(backend), SYSTEM, WAKE)
    assert receipt.transport == "ok" and text == long


# ------------------------------------------------------------------ transport outcomes
def test_a_nonzero_exit_is_a_failed_send_even_with_a_reply(proc):
    proc["stdout"], proc["rc"] = claude_out(), 1
    receipt, text = send(raw(ClaudeCLI("claude-x")), SYSTEM, WAKE)
    assert receipt.transport == "failed" and receipt.returncode == 1 and text is None


def test_tool_use_is_never_ok(proc):
    proc["stdout"] = claude_out(content=[{"type": "tool_use", "name": "Read", "input": {"path": "live.json"}}])
    receipt, text = send(raw(ClaudeCLI("claude-x")), SYSTEM, WAKE)
    assert receipt.transport == "tool_use" and "live.json" in receipt.error and text is None


@pytest.mark.parametrize("backend,stdout", [
    (CodexCLI("gpt-x"), lines({"item": {"id": "1", "type": "command_execution", "command": "cat live.json"}},
                              {"item": {"type": "agent_message", "text": REPLY}})),
    (AgyCLI("gemini-x"), agy_out(steps=[{"event": "step_update", "step_update": {
        "step_type": "tool", "state": "DONE", "tool_name": "read_file", "tool_info": {}}}])),
    (GrokCLI("grok-x"), grok_out(num_turns=2)),
])
def test_tool_use_is_caught_for_every_cli(proc, backend, stdout):
    proc["stdout"] = stdout
    receipt, text = send(raw(backend), SYSTEM, WAKE)
    assert receipt.transport == "tool_use" and text is None


def test_a_timeout_or_launch_failure_returns_a_receipt(proc):
    proc["raise"] = subprocess.TimeoutExpired("claude", 300)
    receipt, text = send(raw(ClaudeCLI("claude-x")), SYSTEM, WAKE)
    assert receipt.transport == "timeout" and receipt.returncode is None and text is None
    proc["raise"] = OSError("claude not found")
    receipt, _ = send(raw(ClaudeCLI("claude-x")), SYSTEM, WAKE)
    assert receipt.transport == "failed" and "claude not found" in receipt.error
    receipt, _ = send(lambda s, p, k=None: (None, {"timed_out": True, "returncode": None, "error": "slow"}), SYSTEM, WAKE)
    assert receipt.transport == "timeout"


def test_an_unparseable_reply_still_proves_the_send(proc):
    proc["stdout"] = claude_out(result="I will not use JSON.")
    receipt, text = send(raw(ClaudeCLI("claude-x")), SYSTEM, WAKE)
    assert receipt.transport == "ok" and receipt.wake_intact and text == "I will not use JSON."


def test_an_empty_reply_is_failed(proc):
    proc["stdout"] = agy_out(response="")
    receipt, text = send(raw(AgyCLI("gemini-x")), SYSTEM, WAKE)
    assert receipt.transport == "failed" and "empty reply" in receipt.error and text is None


@pytest.mark.parametrize("status,response,reason", [
    ("ERROR", "partial", "aborted"),
    ("SUCCESS", "   ", "empty reply"),
])
def test_agy_error_or_blank_result_does_not_supply_raw_reply(proc, status, response, reason):
    result = {"status": status, "response": response}
    if status == "ERROR":
        result["error"] = "aborted"
    proc["stdout"] = lines({"event": "result", "result": result})
    backend = raw(AgyCLI("gemini-x"))
    reply, meta = backend(SYSTEM, WAKE.prompt)
    receipt, text = send(backend, SYSTEM, WAKE)
    assert reply is None and "raw_full" not in meta
    assert receipt.transport == "failed" and reason in receipt.error and text is None


def test_codex_blank_console_reply_does_not_supply_raw_reply(proc):
    proc["reply"] = None
    proc["stdout"] = lines({"item": {"type": "agent_message", "text": "   "}})
    backend = raw(CodexCLI("gpt-x"))
    reply, meta = backend(SYSTEM, WAKE.prompt)
    receipt, text = send(backend, SYSTEM, WAKE)
    assert reply is None and "raw_full" not in meta
    assert receipt.transport == "failed" and "no reply" in receipt.error and text is None


def test_codex_malformed_but_nonempty_console_reply_still_proves_send(proc):
    proc["reply"] = None
    proc["stdout"] = lines({"item": {"type": "agent_message", "text": "Unparseable reply"}})
    receipt, text = send(raw(CodexCLI("gpt-x")), SYSTEM, WAKE)
    assert receipt.transport == "ok" and receipt.wake_intact and text == "Unparseable reply"


def test_error_metadata_overrides_nonempty_text_and_zero_exit():
    def backend(system, prompt, keys=None):
        return None, {"raw_full": "partial", "returncode": 0, "error": "aborted"}

    receipt, text = send(backend, SYSTEM, WAKE)
    assert receipt.transport == "failed" and receipt.error == "aborted" and text is None


def test_a_failed_isolation_check_blocks_the_send(proc):
    (proc["codex_home"] / "AGENTS.md").write_text("be nice")
    receipt, text = send(raw(CodexCLI("gpt-x")), SYSTEM, WAKE)
    assert receipt.transport == "isolation_failed" and "AGENTS.md" in receipt.error
    assert proc["calls"] == 0 and text is None


def test_each_send_has_its_own_reference():
    mock = lambda s, p, k=None: ({"actions": []}, {})
    assert send(mock, SYSTEM, WAKE)[0].dispatch_ref != send(mock, SYSTEM, WAKE)[0].dispatch_ref


# ------------------------------------------------------------------ preflight reuses run_llm.preflight
def test_claude_preflight_passes_and_refuses_a_grown_context(proc):
    proc["stdout"] = claude_out(result="OK", tokens=500)
    assert preflight(ClaudeCLI("claude-x")) is None
    proc["stdout"] = claude_out(result="OK", tokens=5000)
    assert "5000 input tokens" in preflight(ClaudeCLI("claude-x"))


def test_codex_preflight_checks_its_home(proc):
    assert preflight(CodexCLI("gpt-x")) is None
    (proc["codex_home"] / "AGENTS.md").write_text("be nice")
    assert "AGENTS.md" in preflight(CodexCLI("gpt-x"))
    assert proc["calls"] == 0


def test_agy_preflight_passes_and_refuses_a_tool(proc):
    proc["stdout"] = agy_out(response="OK")
    assert preflight(AgyCLI("gemini-x")) is None
    proc["stdout"] = agy_out(response="OK", steps=[{"event": "step_update", "step_update": {
        "step_type": "tool", "state": "DONE", "tool_name": "read_file", "tool_info": {}}}])
    assert "used a tool" in preflight(AgyCLI("gemini-x"))


def test_grok_preflight_passes_and_refuses_personal_context(proc):
    inspect = {"skills": [], "mcpServers": []}
    proc["stdout"] = lambda cmd: json.dumps(inspect).encode() if "inspect" in cmd else grok_out()
    assert preflight(GrokCLI("grok-x")) is None
    inspect["mcpServers"] = [{"name": "personal"}]
    assert "personal context" in preflight(GrokCLI("grok-x"))


def test_a_mock_needs_no_preflight():
    assert preflight(lambda s, p, k=None: (None, {})) is None


# ------------------------------------------------------------------ the proof is the captured payload (Sol, stage 1)
def test_a_cli_backend_that_reports_no_payload_proves_nothing(proc, monkeypatch):
    proc["stdout"] = claude_out()
    backend = raw(ClaudeCLI("claude-x"))
    real = ClaudeCLI.__call__

    def no_payload(self, system, prompt, keys=None):
        reply, meta = real(self, system, prompt, keys)
        meta.pop("sent")
        return reply, meta

    monkeypatch.setattr(ClaudeCLI, "__call__", no_payload)
    receipt, text = send(backend, SYSTEM, WAKE)
    assert receipt.transport == "ok" and not receipt.wake_intact and receipt.sent_sha256 == ""


def test_a_payload_that_lost_part_of_the_wake_is_not_intact(proc, monkeypatch):
    proc["stdout"] = claude_out()
    backend = raw(ClaudeCLI("claude-x"))
    real = ClaudeCLI.__call__

    def dropped(self, system, prompt, keys=None):
        reply, meta = real(self, system, prompt.replace("héllo", ""), keys)
        return reply, meta

    monkeypatch.setattr(ClaudeCLI, "__call__", dropped)
    receipt, _ = send(backend, SYSTEM, WAKE)
    assert not receipt.wake_intact


def test_usage_keeps_only_numeric_token_counts():
    def backend(system, prompt, keys=None):
        return {"actions": []}, {"usage": {"input_tokens": 5, "leak": prompt, "output_tokens": "x"}}

    receipt, _ = send(backend, SYSTEM, WAKE)
    assert receipt.usage == {"input_tokens": 5}


def test_timeout_retry_lists_are_counted():
    def backend(system, prompt, keys=None):
        return {"actions": []}, {"timeout_retries": [150.0], "retries": 2}

    receipt, _ = send(backend, SYSTEM, WAKE)
    assert receipt.backend_retries == 3


@pytest.mark.parametrize("backend", [CodexCLI("gpt-x"), AgyCLI("gemini-x"), GrokCLI("grok-x")])
def test_internal_retries_can_be_switched_off(proc, backend):
    proc["stdout"] = proc["stderr"] = b"HTTP 429 Too Many Requests: rate limit exceeded, usage limit reached"
    proc["rc"], proc["reply"] = 1, None
    backend.sleep = lambda s: None
    backend(SYSTEM, WAKE.prompt)
    assert proc["calls"] > 1                           # the legacy behaviour retries a rate limit
    proc["calls"] = 0
    backend.internal_retries = False
    backend(SYSTEM, WAKE.prompt)
    assert proc["calls"] == 1
