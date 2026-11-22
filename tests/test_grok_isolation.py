"""(2026-11-14) Grok seats: isolated from the operator's context (the CLI loads ~/.claude/CLAUDE.md, skills, rules,
memory, plugins and MCP servers by default), per-seat effort, a rate-limit retry, and a pre-flight that refuses to run
when `grok inspect` finds personal context or the hidden context grows."""
import json
import subprocess

import pytest

import eridu.llm as llm
from eridu.llm import GROK_COMPAT_OFF, GrokCLI, grok_env, grok_home_problem, make_backend


def test_env_isolates_home_grok_home_and_compat(tmp_path):
    env = grok_env(str(tmp_path / "h"), grok_home=str(tmp_path / "g"))
    assert env["HOME"] == env["USERPROFILE"] == str(tmp_path / "h")
    assert env["GROK_HOME"] == str(tmp_path / "g") and env["GROK_MEMORY"] == "0"
    compat = json.loads(env["GROK_CONFIG"])["compat"]
    assert not any(compat["claude"].values()) and not any(compat["cursor"].values())
    assert compat == GROK_COMPAT_OFF["compat"]


def test_effort_flag_and_tools_removed(tmp_path):
    cmd = GrokCLI("grok-4.7", effort="low").command("SYS", "PROMPT", str(tmp_path))
    assert cmd[cmd.index("--reasoning-effort") + 1] == "low"
    assert "--no-subagents" in cmd and "--disable-web-search" in cmd and cmd[cmd.index("--max-turns") + 1] == "1"
    assert "--reasoning-effort" not in GrokCLI("grok-4.7").command("S", "P", str(tmp_path))
    assert make_backend("grok-4.7@medium").effort == "medium" and make_backend("grok-4.7", effort="low").effort == "low"


def test_home_problem_needs_login_and_nothing_personal(tmp_path):
    assert "no login" in grok_home_problem(str(tmp_path))
    (tmp_path / "auth.json").write_text("{}")
    assert grok_home_problem(str(tmp_path)) is None
    (tmp_path / "rules").mkdir()
    (tmp_path / "config.toml").write_text("[marketplace]")       # Grok's own defaults are fine
    assert grok_home_problem(str(tmp_path)) is None
    (tmp_path / "rules" / "mine.md").write_text("personal rule")
    assert "rules" in grok_home_problem(str(tmp_path))


def _completed(out, err="", rc=0):
    return subprocess.CompletedProcess([], rc, out.encode(), err.encode())


def test_inspect_problem_flags_personal_context(monkeypatch):
    leaky = {"projectInstructions": [{"path": "C:/Users/x/.claude/CLAUDE.md"}], "skills": [], "hooks": [],
             "plugins": [], "mcpServers": []}
    monkeypatch.setattr(llm.subprocess, "run", lambda *a, **k: _completed(json.dumps(leaky)))
    assert "projectInstructions" in llm.grok_inspect_problem()
    clean = {k: [] for k in leaky}
    clean["skills"] = [{"name": "pdf", "source": {"type": "bundled"}}]          # Grok's own skills are allowed
    monkeypatch.setattr(llm.subprocess, "run", lambda *a, **k: _completed(json.dumps(clean)))
    assert llm.grok_inspect_problem() is None
    clean["skills"].append({"name": "dtu-hpc", "source": {"type": "user", "path": "~/.claude/skills/dtu-hpc"}})
    monkeypatch.setattr(llm.subprocess, "run", lambda *a, **k: _completed(json.dumps(clean)))
    assert "skills" in llm.grok_inspect_problem()


def test_call_uses_isolated_env_and_retries_rate_limits(monkeypatch):
    seen = []
    ok = json.dumps({"text": '{"action_summary": "x", "memory": "m", "actions": []}',
                     "usage": {"input_tokens": 9100}, "modelUsage": {"grok-4.7-build": {}}, "total_cost_usd": 0.02})

    def fake_run(cmd, **kw):
        seen.append(kw["env"])
        if len(seen) == 1:
            return _completed("", "Error: 429 Too Many Requests", 1)
        return _completed(ok)
    monkeypatch.setattr(llm.subprocess, "run", fake_run)
    g = GrokCLI("grok-4.7", effort="medium")
    g.sleep = lambda s: None
    reply, meta = g("SYS", "PROMPT", keys=None)
    assert reply is not None and meta["retries"] == 1
    assert meta["model_id"] == "grok-4.7-build" and meta["cost_usd"] == 0.02
    assert all(e["GROK_HOME"] == llm.GROK_HOME_ISOLATED and e["HOME"] != llm.os.path.expanduser("~") for e in seen)


def test_preflight_refuses_a_grown_hidden_context(monkeypatch):
    monkeypatch.setattr(llm, "grok_home_problem", lambda: None)
    monkeypatch.setattr(llm, "grok_inspect_problem", lambda: None)
    big = json.dumps({"text": '{"ok": true}', "usage": {"input_tokens": llm.GROK_CONTEXT_LIMIT + 500}})
    monkeypatch.setattr(llm.subprocess, "run", lambda *a, **k: _completed(big))
    ids, err = llm.grok_preflight("grok-4.7", "medium")
    assert ids == [] and "input tokens" in err
    small = json.dumps({"text": '{"ok": true}', "usage": {"input_tokens": 9100}, "modelUsage": {"grok-4.7-build": {}}})
    monkeypatch.setattr(llm.subprocess, "run", lambda *a, **k: _completed(small))
    assert llm.grok_preflight("grok-4.7", "medium") == (["grok-4.7-build"], None)


def test_a_long_prompt_goes_in_a_file_not_on_the_command_line(tmp_path):
    """(ai-only-35) The rulebook and wake on the command line exceeded Windows' 32,767-character limit."""
    system, prompt = "R" * 60000, "W" * 30000
    cmd = GrokCLI("grok-4.7").command(system, prompt, str(tmp_path))
    assert sum(len(c) + 1 for c in cmd) < 8000
    path = cmd[cmd.index("--prompt-file") + 1]
    text = open(path, encoding="utf-8").read()
    assert system in text and prompt in text and text.index("# GAME RULES") < text.index("# THIS WAKE")
    assert "-p" not in cmd and cmd[cmd.index("--system-prompt-override") + 1] == llm.NO_TOOLS
