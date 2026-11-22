"""(Gemini) The agy backend: isolation flags, stream-json parsing, tool handling, retries and the pre-flight check.
No test calls the real CLI."""
import json
import subprocess

import pytest

from eridu import llm
from eridu.llm import AGY_CONTEXT_LIMIT, AgyCLI, agy_command, agy_env, agy_model, agy_stdin, make_backend, provider_of


def stream(*events):
    return "\n".join(json.dumps(e) for e in events)


INIT = {"event": "init", "init": {"model": "gemini-4-hydrogen-medium", "tools": ["read_file", "run_command"]}}


def result(response="", status="SUCCESS", tokens=10050, **extra):
    return {"event": "result", "result": {"status": status, "response": response, "num_turns": 1,
                                          "usage": {"input_tokens": tokens, "output_tokens": 40, "thinking_tokens": 20,
                                                    "cache_read_tokens": 0}, **extra}}


def tool_step(name, state, error=None):
    info = {"name": name, "parameters": {"Path": "C:/x"}}
    if error:
        info["error"] = {"type": "TOOL_ERROR", "message": error}
    return {"event": "step_update", "step_update": {"step_type": "tool", "state": state, "tool_name": name,
                                                    "tool_info": info}}


REPLY = {"action_summary": "mine copper", "memory": "day 1", "actions": [{"kind": "status", "op": "set", "text": "hi"}]}


def test_model_names_and_routing():
    assert agy_model("gemini-4-hydrogen", "medium") == "gemini-4-hydrogen-medium"
    assert agy_model("gemini-4-hydrogen") == "gemini-4-hydrogen-medium"
    assert agy_model("gemini-4-hydrogen-low", "high") == "gemini-4-hydrogen-low"
    assert provider_of("gemini-4-hydrogen") == "agy" and provider_of("gpt-6.1-sol") == "codex"
    be = make_backend("gemini-4-hydrogen", "medium")
    assert isinstance(be, AgyCLI) and be.model == "gemini-4-hydrogen-medium"


def test_command_denies_every_tool_and_reads_stdin():
    cmd = agy_command("gemini-4-hydrogen-medium")
    settings = json.loads(cmd[cmd.index("--settings") + 1])
    deny = settings["permissions"]["deny"]
    assert settings["toolPermission"] == "strict" and deny[0] == "*"
    # (agy 1.5.11) "*" alone let read_file run: every file, shell and agent tool must be denied by name too
    for tool in ("read_file", "write_file", "edit_file", "run_command", "view_file", "list_dir", "invoke_subagent"):
        assert tool in deny and f"{tool}(*)" in deny
    assert settings["allowNonWorkspaceAccess"] is False
    assert "--dangerously-skip-permissions" not in cmd
    assert cmd[-1] == "-p=" and cmd[cmd.index("--input-format") + 1] == "stream-json"
    msg = json.loads(agy_stdin("hello"))
    assert msg == {"event": "user", "message": {"role": "user", "content": "hello"}}


def test_a_subagent_step_counts_as_a_tool_that_ran():
    sub = {"event": "step_update", "step_update": {"step_type": "subagent", "state": "DONE", "tool_name": "invoke_subagent",
                                                   "tool_info": None}}
    reply, meta = AgyCLI().parse(stream(INIT, sub, result(json.dumps(REPLY))))
    assert meta["tool_events"] and meta["tool_events"][0].startswith("invoke_subagent")


def test_env_uses_a_throwaway_home():
    env = agy_env("C:/tmp/home")
    assert env["USERPROFILE"] == env["HOME"] == "C:/tmp/home" and env["AGY_CLI_DISABLE_AUTO_UPDATE"] == "1"


def test_each_call_gets_a_fresh_home_and_no_window(monkeypatch):
    seen = []

    def fake_run(cmd, **kw):
        seen.append(kw)
        return subprocess.CompletedProcess(cmd, 0, stream(INIT, result(json.dumps(REPLY))).encode(), b"")
    monkeypatch.setattr(llm.subprocess, "run", fake_run)
    be = AgyCLI("gemini-4-hydrogen", effort="medium")
    for _ in range(2):
        reply, meta = be("RULES", "WAKE")
        assert reply["actions"][0]["kind"] == "status"
    homes = [kw["env"]["USERPROFILE"] for kw in seen]
    assert homes[0] != homes[1] and all("eridu-agy-home-" in h for h in homes)
    assert all(kw["cwd"] != kw["env"]["USERPROFILE"] for kw in seen)
    assert all(kw["creationflags"] == llm.NO_WINDOW for kw in seen)
    sent = json.loads(seen[0]["input"])["message"]["content"]
    assert sent.startswith(llm.NO_TOOLS) and "# GAME RULES\nRULES" in sent and sent.endswith(llm.JSON_ONLY)


def test_parse_a_normal_reply():
    reply, meta = AgyCLI().parse(stream(INIT, result("```json\n" + json.dumps(REPLY) + "\n```")))
    assert reply == REPLY and meta["usage"]["input_tokens"] == 10050 and not meta.get("tool_attempts")
    assert "gemini-4-hydrogen-medium" in json.dumps(meta)


def test_a_denied_tool_is_an_attempt_and_loses_the_wake():
    out = stream(INIT, tool_step("read_file", "ACTIVE"), tool_step("read_file", "ERROR", "user denied permission"),
                 result("", denied_actions=[{"action": "read_file"}]))
    reply, meta = AgyCLI().parse(out)
    assert reply is None and "tool was denied" in meta["error"]
    assert len(meta["tool_attempts"]) == 1 and not meta.get("tool_events")


def test_a_tool_that_ran_is_a_violation():
    out = stream(INIT, tool_step("read_file", "DONE"), result(json.dumps(REPLY)))
    reply, meta = AgyCLI().parse(out)
    assert meta["tool_events"] and meta["tool_events"][0].startswith("read_file")


def test_errors_and_missing_result():
    assert AgyCLI().parse(stream(INIT, result("", status="ERROR", error="boom")))[1]["error"] == "agy: boom"
    assert "no result" in AgyCLI().parse("not json at all", "stderr text", 1)[1]["error"]
    assert "unparseable" in AgyCLI().parse(stream(INIT, result("no json here")))[1]["error"]


def test_rate_limits_are_retried(monkeypatch):
    calls = []

    def fake_run(model, text, timeout=300):
        calls.append(1)
        if len(calls) < 3:
            return stream(INIT, result("", status="ERROR", error="429 RESOURCE_EXHAUSTED")), "", 1, 1.0
        return stream(INIT, result(json.dumps(REPLY))), "", 0, 1.0
    monkeypatch.setattr(llm, "agy_run", fake_run)
    be = AgyCLI()
    be.sleep = lambda s: None
    reply, meta = be("R", "W")
    assert reply == REPLY and meta["retries"] == 2 and len(calls) == 3


def test_a_no_capacity_503_is_retried(monkeypatch):
    """(run 63) Google's 503 for a busy new model was not retried, and the wake was lost."""
    calls = []
    busy = ("API error (attempt 1): UNAVAILABLE (code 503): No capacity available for model gemini-4-neon-medium "
            "on the server")

    def fake_run(model, text, timeout=300):
        calls.append(1)
        if len(calls) < 2:
            return stream(INIT, result("", status="ERROR", error=busy)), "", 1, 1.0
        return stream(INIT, result(json.dumps(REPLY))), "", 0, 1.0
    monkeypatch.setattr(llm, "agy_run", fake_run)
    be = AgyCLI()
    be.sleep = lambda s: None
    reply, meta = be("R", "W")
    assert reply == REPLY and meta["retries"] == 1 and len(calls) == 2


def test_preflight_checks_context_size_and_tools(monkeypatch):
    monkeypatch.setattr(llm, "agy_run", lambda m, t, timeout=120: (stream(INIT, result("OK")), "", 0, 1.0))
    assert llm.agy_preflight("gemini-4-hydrogen-medium") == (["gemini-4-hydrogen-medium"], None)
    monkeypatch.setattr(llm, "agy_run", lambda m, t, timeout=120: (stream(INIT, result("OK", tokens=AGY_CONTEXT_LIMIT + 1)),
                                                                   "", 0, 1.0))
    ids, err = llm.agy_preflight("gemini-4-hydrogen-medium")
    assert not ids and "input tokens" in err
    monkeypatch.setattr(llm, "agy_run", lambda m, t, timeout=120: (stream(INIT, tool_step("list_dir", "ERROR", "denied"),
                                                                          result("OK")), "", 0, 1.0))
    assert "used a tool" in llm.agy_preflight("gemini-4-hydrogen-medium")[1]


def test_runner_preflight_routes_gemini_to_agy(tmp_path):
    seen = []

    def agy_call(m):
        seen.append(m)
        return [m], None
    out = llm.preflight(["gemini-4-hydrogen"], runs_dir=str(tmp_path), call=lambda m: (_ for _ in ()).throw(AssertionError),
                            agy_call=agy_call, effort="medium")
    assert seen == ["gemini-4-hydrogen-medium"] and out == {"gemini-4-hydrogen": ["gemini-4-hydrogen-medium"]}


def test_a_seat_can_carry_its_own_effort():
    """(2026-11-13) 'model@effort' overrides --effort for that seat only; labels and pre-flight see the base model."""
    from eridu.llm import ClaudeCLI, CodexCLI, split_effort
    assert split_effort("claude-fable-5-2@low") == ("claude-fable-5-2", "low") and split_effort("gpt-6.1-sol") == ("gpt-6.1-sol", None)
    fable, sol = make_backend("claude-fable-5-2@low", "medium"), make_backend("gpt-6.1-sol", "medium")
    assert isinstance(fable, ClaudeCLI) and fable.model == "claude-fable-5-2" and fable.effort == "low"
    assert isinstance(sol, CodexCLI) and sol.effort == "medium"
    assert make_backend("gemini-4-hydrogen@low", "medium").model == "gemini-4-hydrogen-low"
    seen = []
    llm.preflight(["claude-fable-5-2@low"], runs_dir="runs/__none__", call=lambda m: (seen.append(m) or ([m], None)))
    assert seen == ["claude-fable-5-2"]
