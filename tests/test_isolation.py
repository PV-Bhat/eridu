"""(ai-only-22) No seat may see the operator's personal context: Claude calls run from an empty directory with
--setting-sources local (no CLAUDE.md, no memory), the pre-flight call refuses a CLI that still adds context, and Codex
calls use a dedicated CODEX_HOME with its own login and no AGENTS.md."""
import json
import os
import subprocess

import pytest

from eridu import llm


class _Done:
    def __init__(self, out=b""):
        self.stdout, self.stderr, self.returncode = out, b"", 0


def _capture(monkeypatch):
    seen = {}

    def fake_run(cmd, **kw):
        seen.update(cmd=cmd, **kw)
        cwd = kw.get("cwd")
        if cwd:
            seen["cwd_was_empty"] = os.path.isdir(cwd) and not os.listdir(cwd)
        return _Done()
    monkeypatch.setattr(subprocess, "run", fake_run)
    monkeypatch.setattr(llm, "run_cli", fake_run)       # Codex calls go through run_cli
    return seen


def test_a_claude_seat_runs_isolated_from_the_operators_claude_md_and_memory(monkeypatch):
    seen = _capture(monkeypatch)
    llm.ClaudeCLI("opus")("system", "prompt")
    assert "--setting-sources" in seen["cmd"] and seen["cmd"][seen["cmd"].index("--setting-sources") + 1] == "local"
    cwd = seen["cwd"]
    assert cwd and seen["cwd_was_empty"] and os.path.abspath(cwd) != os.path.abspath(os.getcwd())
    assert not os.path.exists(cwd)


def test_the_preflight_call_is_isolated_too(monkeypatch):
    seen = _capture(monkeypatch)
    llm.claude_preflight("opus")
    assert "--setting-sources" in seen["cmd"] and seen["cwd"] and seen["cwd_was_empty"]
    assert not os.path.exists(seen["cwd"])


def _result(tokens):
    return "\n".join([json.dumps({"type": "system", "subtype": "init", "model": "claude-opus-5-5"}),
                      json.dumps({"type": "result", "is_error": False, "result": "OK",
                                  "usage": {"input_tokens": 3, "cache_creation_input_tokens": tokens}})])


def test_the_preflight_refuses_a_cli_that_still_adds_personal_context():
    ids, err = llm.preflight_result("opus", _result(1700))
    assert not ids and "1703 input tokens" in err and "Refusing" in err
    ids, err = llm.preflight_result("opus", _result(880))
    assert ids and err is None


def test_codex_calls_use_the_isolated_home(monkeypatch, tmp_path):
    monkeypatch.setattr(llm, "CODEX_HOME_ISOLATED", str(tmp_path))
    seen = _capture(monkeypatch)
    try:
        llm.CodexCLI("gpt-6.1-sol")("system", "prompt")
    except Exception:
        pass
    assert seen["env"]["CODEX_HOME"] == str(tmp_path)


def test_the_codex_home_must_have_a_login_and_no_agents_md(tmp_path):
    assert "no login" in llm.codex_home_problem(str(tmp_path))
    (tmp_path / "auth.json").write_text("{}")
    assert llm.codex_home_problem(str(tmp_path)) is None
    (tmp_path / "AGENTS.md").write_text("# personal rules")
    assert "AGENTS.md" in llm.codex_home_problem(str(tmp_path))


def test_the_runner_refuses_gpt_seats_without_a_clean_codex_home(monkeypatch, tmp_path):
    with pytest.raises(SystemExit, match="no login"):
        llm.preflight(["gpt-6.1-sol"], runs_dir=str(tmp_path), call=lambda m: ([m], None),
                          codex_check=lambda: "the runner's isolated Codex home has no login")
    assert llm.preflight(["gpt-6.1-sol", "opus"], runs_dir=str(tmp_path), call=lambda m: ([m], None),
                             codex_check=lambda: None) == {"opus": ["opus"]}


def test_preflight_accepts_a_model_newer_than_the_cli_only_when_it_answered():
    """(Fable 5.2) The CLI's unrecognized_model notice is fine when the requested model itself answered."""
    import json as _j
    from eridu.llm import preflight_result
    init = _j.dumps({"type": "system", "subtype": "init", "model": "claude-fable-5-2"})
    ok = _j.dumps({"type": "result", "is_error": False, "result": "OK", "usage": {"input_tokens": 2},
                   "modelUsage": {"claude-fable-5-2": {"outputTokens": 4}}})
    notice = '[claude-code:unrecognized_model] {"model":"claude-fable-5-2"}'
    assert preflight_result("claude-fable-5-2", init + "\n" + ok, notice) == (["claude-fable-5-2"], None)
    swapped = _j.dumps({"type": "result", "is_error": False, "result": "OK", "usage": {"input_tokens": 2},
                        "modelUsage": {"claude-opus-5-5": {"outputTokens": 4}}})
    ids, err = preflight_result("claude-fable-5-2", _j.dumps({"type": "system", "subtype": "init", "model": "claude-opus-5-5"})
                                + "\n" + swapped, notice)
    assert not ids and "does not recognize" in err
