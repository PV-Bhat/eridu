"""(ai-only-17) A Codex call that fails on HTTP 429 is retried after 30, 60, 120 and 240 seconds (plus up to 25% jitter);
any other failure, and a reply, return at once. In ai-only-17, 116 GPT wakes were lost to 429s with no retry."""
import json
import sys
import time

import pytest

from eridu import llm

REPLY = '{"reasoning": "r", "memory": "m", "actions": []}'
LIMITED = "\n".join(json.dumps(e) for e in (
    {"type": "thread.started", "thread_id": "t1"}, {"type": "turn.started"},
    {"type": "error", "message": "exceeded retry limit, last status: 429 Too Many Requests"},
    {"type": "turn.failed", "error": {"message": "exceeded retry limit, last status: 429 Too Many Requests"}}))
OTHER = json.dumps({"type": "turn.failed", "error": {"message": "stream disconnected before completion"}})


class FakeProc:
    def __init__(self, out, code=0):
        self.stdout, self.stderr, self.returncode = out.encode(), b"", code


def _codex(monkeypatch, outcomes):
    """A CodexCLI whose calls play `outcomes` in order ("ok", "429" or "other"); returns it and the calls/sleeps."""
    calls, sleeps = [], []

    def fake_run(cmd, **kw):
        kind = outcomes[min(len(calls), len(outcomes) - 1)]
        calls.append(kind)
        if kind == "ok":
            with open(cmd[cmd.index("-o") + 1], "w", encoding="utf-8") as f:
                f.write(REPLY)
            return FakeProc("")
        return FakeProc(LIMITED if kind == "429" else OTHER, code=1)
    monkeypatch.setattr(llm, "run_cli", fake_run)
    c = llm.CodexCLI("gpt-6.1-sol")
    c.sleep = sleeps.append
    return c, calls, sleeps


def test_a_rate_limited_call_waits_and_retries_until_it_gets_a_reply(monkeypatch):
    c, calls, sleeps = _codex(monkeypatch, ["429", "429", "ok"])
    reply, meta = c("sys", "prompt")
    assert reply == json.loads(REPLY) and calls == ["429", "429", "ok"]
    assert meta["retries"] == 2 and meta["rate_limit_waits"] == sleeps
    assert 30 <= sleeps[0] <= 37.5 and 60 <= sleeps[1] <= 75


def test_it_gives_up_after_four_waits(monkeypatch):
    c, calls, sleeps = _codex(monkeypatch, ["429"])
    reply, meta = c("sys", "prompt")
    assert reply is None and meta["error"] == "codex produced no reply" and len(calls) == 5
    assert [round(s / b, 2) <= 1.25 and s >= b for s, b in zip(sleeps, (30, 60, 120, 240))] == [True] * 4
    assert meta["retries"] == 4


def test_other_failures_and_replies_are_not_retried(monkeypatch):
    c, calls, sleeps = _codex(monkeypatch, ["other"])
    reply, meta = c("sys", "prompt")
    assert reply is None and calls == ["other"] and not sleeps and meta["retries"] == 0
    c, calls, sleeps = _codex(monkeypatch, ["ok"])
    reply, meta = c("sys", "prompt")
    assert reply is not None and calls == ["ok"] and not sleeps and "rate_limit_waits" not in meta


def test_the_rate_limit_check_matches_codex_429_output_only():
    assert llm.rate_limited(LIMITED) and llm.rate_limited("HTTP 429 Too Many Requests")
    assert not llm.rate_limited(OTHER) and not llm.rate_limited("tokens used: 4290")


# (2026-11-18) A hung Codex call is cut at a timeout (150 s, 300 s from 2026-11-24) and retried once with a fresh call; before, the call ran on to
# 335-374 s and the wake was lost (runs 55, 57, 59).

def _timing_out(monkeypatch, outcomes):
    calls = []

    def fake_run(cmd, **kw):
        kind = outcomes[min(len(calls), len(outcomes) - 1)]
        calls.append(kind)
        if kind == "hang":
            raise llm.subprocess.TimeoutExpired(cmd, kw.get("timeout"))
        with open(cmd[cmd.index("-o") + 1], "w", encoding="utf-8") as f:
            f.write(REPLY)
        return FakeProc("")
    monkeypatch.setattr(llm, "run_cli", fake_run)
    return llm.CodexCLI("gpt-6.2-sol"), calls


def test_the_codex_timeout_is_300_seconds():
    assert llm.CodexCLI("gpt-6.2-astra").timeout == 300     # raised from 150 s on 2026-11-24 (see CodexCLI)


def test_a_hung_call_is_retried_once_and_the_wake_is_kept(monkeypatch):
    c, calls = _timing_out(monkeypatch, ["hang", "ok"])
    reply, meta = c("sys", "prompt")
    assert reply == json.loads(REPLY) and calls == ["hang", "ok"]
    assert len(meta["timeout_retries"]) == 1 and "error" not in meta


def test_two_hangs_in_a_row_lose_the_wake_without_raising(monkeypatch):
    c, calls = _timing_out(monkeypatch, ["hang", "hang", "ok"])
    reply, meta = c("sys", "prompt")
    assert reply is None and calls == ["hang", "hang"]
    assert meta["timed_out"] and "timed out after 300 s" in meta["error"]


def _assert_prompt_timeout(code):
    t0 = time.monotonic()
    with pytest.raises(llm.subprocess.TimeoutExpired):
        llm.run_cli([sys.executable, "-c", code], input=b"", timeout=2)
    assert time.monotonic() - t0 < 20


def test_run_cli_times_out_direct_child():
    _assert_prompt_timeout("import time; time.sleep(60)")


@pytest.mark.skipif(sys.platform != "win32", reason="Frozen v11 only kills the process tree via Windows taskkill /T")
def test_run_cli_kills_the_whole_tree_on_a_timeout():
    """A child that inherits the pipes (like codex.CMD -> node) must not hold the call open after the timeout."""
    _assert_prompt_timeout("import subprocess, sys, time; "
                           "subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)']); time.sleep(60)")
