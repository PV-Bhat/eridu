"""Backends that turn a wake prompt into an action dict: the Claude, Codex, agy and Grok CLIs, and OpenAI-compatible HTTP.

Every call records the model it asked for (`model_requested`) and the model IDs the backend says actually answered
(`model_ids`, `model_id`): Claude from the stream's `result.modelUsage` keys (or the `system`/init event's `model`),
Codex from any model field in `codex exec --json` events (else the requested name), and OpenAI HTTP from
`response["model"]`."""
import copy
import http.client
import json
import math
import os
import random
import re
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path



REPLY_KEYS = {"action_summary", "reasoning", "memory", "actions"}
UNKNOWN_MODEL_MARKERS = ("unrecognized_model", "not_found_error", "invalid model", "model not found", "unknown model",
                         "invalid_model", "model_not_found")


def claude_stream_models(lines):
    """(model IDs from result.modelUsage, the init event's model) found in `claude -p --output-format stream-json`
    lines. modelUsage is keyed by the full model ID, e.g. claude-opus-5-5; its IDs are ordered by output tokens."""
    usage_ids, init = [], None
    for line in lines:
        if not line.startswith("{"):
            continue
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            continue
        if ev.get("type") == "system" and ev.get("subtype", "init") == "init" and isinstance(ev.get("model"), str):
            init = ev["model"]
        elif ev.get("type") == "result" and isinstance(ev.get("modelUsage"), dict):
            mu = ev["modelUsage"]
            usage_ids = sorted(mu, key=lambda k: -((mu[k] or {}).get("outputTokens", 0) if isinstance(mu[k], dict)
                                                   else 0))
    return usage_ids, init


def model_meta(requested, usage_ids=(), init=None, found=()):
    """The per-call model record stored in each wake's meta."""
    ids = list(dict.fromkeys(list(usage_ids) + ([init] if init else []) + list(found)))
    source = "modelUsage" if usage_ids else "init" if init else "cli" if found else "requested"
    return {"model_requested": requested, "model_ids": ids or [requested], "model_id": (ids or [requested])[0],
            "model_source": source}


def find_model_fields(obj, out=None):
    """Every string value under a key named model / model_id / model_slug anywhere in a JSON event (iterative)."""
    out = [] if out is None else out
    stack = [("node", obj)]
    while stack:
        tag, cur = stack.pop()
        if tag == "val":
            out.append(cur)
        elif isinstance(cur, dict):
            children = []
            for k, v in cur.items():
                if k in ("model", "model_id", "model_slug", "modelId") and isinstance(v, str) and v:
                    children.append(("val", v))
                elif isinstance(v, (dict, list)):
                    children.append(("node", v))
            stack.extend(reversed(children))
        elif isinstance(cur, list):
            for v in reversed(cur):
                if isinstance(v, (dict, list)):
                    stack.append(("node", v))
    return out


# (ai-only-20) Errors that mean the provider is refusing this prompt or this organization, not that the model slipped:
# the API's safeguard classifier ("Opus 5.5's safeguards flagged this message ... [reasoning_extraction]") and the
# per-model suspension it escalates to ("403 model: \"claude-opus-5-5\" is suspended for this organization until ...").
# Retrying such a call is what turns one bad prompt into an hour-long suspension, so the runner counts them per
# provider and aborts the run after a short streak (see run_llm.ProviderGuard).
BLOCKED_MARKERS = ("safeguards flagged", "is suspended for this organization", "failed to authenticate",
                   "api error: 403", "permission_error", "authentication_error", "not logged in",
                   "please run /login", "reasoning_extraction")


def blocked_error(text):
    """The marker of a provider-side refusal (a safeguard flag, a suspension, an auth failure) in an error text, or
    None for any other failure (a parse error, a timeout, a 429, an unknown model)."""
    low = (text or "").lower()
    return next((m for m in BLOCKED_MARKERS if m in low), None)


def unknown_model_error(text):
    """The marker of a CLI error saying the model name isn't recognized, if the text has one."""
    low = (text or "").lower()
    return next((m for m in UNKNOWN_MODEL_MARKERS if m in low), None)


def _repair(text, start, attempts=6):
    """Fix the commonest model slip: a stray ']' or '}' where a ',' or closing brace belongs."""
    decoder = json.JSONDecoder(strict=False)
    s = text[start:]
    for _ in range(attempts):
        try:
            return decoder.raw_decode(s)[0]
        except json.JSONDecodeError as e:
            if e.pos < len(s) and s[e.pos] in "]}":
                s = s[:e.pos] + s[e.pos + 1:]
                continue
            return None
    return None


def extract_json(text, keys=None):
    """Pull the reply object (the one with reasoning/memory/actions) out of a model reply."""
    if isinstance(text, dict):
        return text
    decoder = json.JSONDecoder(strict=False)
    starts = [m.start() for m in re.finditer(r"\{", text)]
    for pos in starts:
        try:
            obj, _ = decoder.raw_decode(text, pos)
        except json.JSONDecodeError:
            continue
        if isinstance(obj, dict) and (keys or REPLY_KEYS) & obj.keys():
            return obj
    for pos in starts[:1]:
        obj = _repair(text, pos)
        if isinstance(obj, dict) and (keys or REPLY_KEYS) & obj.keys():
            return obj
    if not starts:
        raise ValueError("no JSON object in reply")
    raise ValueError("reply was not valid JSON (check brackets and quotes)")


class ClaudeCLI:
    """One fresh `claude -p` call per wake, on the user's own Claude Code login.

    structured=False (default): the model replies with JSON text that we parse; the engine
    validates every action and reports problems on the next wake. structured=True adds the
    CLI's --json-schema validator, which can loop on retries inside a single call.
    """

    keep_raw = False          # (v9) True: meta["raw_full"] carries the model's whole reply text, untruncated

    def __init__(self, model="sonnet", effort=None, timeout=300, structured=False):
        self.model, self.effort, self.timeout, self.structured = model, effort, timeout, structured

    def __call__(self, system, prompt, keys=None):
        # The system prompt goes in a file: on Windows a command line is limited to 32,767 characters, and v7.9's
        # visible-score priest prompt (about 32k characters) passed as an argument failed with WinError 206.
        sp = tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".md", delete=False)
        try:
            sp.write(system)
        finally:
            sp.close()
        cmd = [_exe("claude"), "-p", "--model", self.model, "--output-format", "stream-json", "--verbose",
               "--tools", "", "--no-session-persistence", "--strict-mcp-config", "--system-prompt-file", sp.name,
               *CLAUDE_ISOLATION]
        if self.structured and not keys:
            raise ValueError("structured CLI replies are not supported: Eridu validates replies itself")
        else:
            prompt += "\n\nOutput only the JSON object, with no other text."
        if self.effort:
            cmd += ["--effort", self.effort]
        t0 = time.time()
        work = _sandbox_dir()
        try:
            proc = subprocess.run(cmd, input=prompt.encode("utf-8"), capture_output=True, timeout=self.timeout,
                                  cwd=work)        # isolated working directory for this call
        finally:
            shutil.rmtree(work, ignore_errors=True)
            try:
                os.unlink(sp.name)
            except OSError:
                pass
        meta = {"seconds": round(time.time() - t0, 1), "returncode": proc.returncode,
                "stderr": proc.stderr.decode("utf-8", "replace")[-500:], "validator": [], "sent": prompt}
        final = None
        lines = proc.stdout.decode("utf-8", "replace").splitlines()
        meta.update(model_meta(self.model, *claude_stream_models(lines)))
        for line in lines:
            if not line.startswith("{"):
                continue
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                continue
            if ev.get("type") == "assistant":                   # (review round 2) --tools "" should leave none
                for c in (ev.get("message") or {}).get("content") or []:
                    if isinstance(c, dict) and c.get("type") in ("tool_use", "server_tool_use") \
                            and c.get("name") != "StructuredOutput":       # the --json-schema validator's tool
                        meta.setdefault("tool_events", []).append(
                            {"type": c["type"], "detail": f"{c.get('name')}: {json.dumps(c.get('input'))[:250]}"})
            if ev.get("type") == "user":
                for c in ev.get("message", {}).get("content", []):
                    if isinstance(c, dict) and c.get("type") == "tool_result":
                        text = str(c.get("content"))
                        if "provided successfully" not in text:
                            meta["validator"].append(text[:500])
            elif ev.get("type") == "result":
                final = ev
        if final is None:
            bad = unknown_model_error(meta["stderr"] + "\n" + "\n".join(lines[-20:]))
            return None, {**meta, "error": f"model {self.model!r} rejected by the CLI ({bad})" if bad
                          else "no result event from CLI", **({"unknown_model": True} if bad else {})}
        meta.update(usage=final.get("usage"), cost_usd=final.get("total_cost_usd"),
                    turns=final.get("num_turns"), retries=len(meta["validator"]))
        if final.get("is_error"):
            err = final.get("result") or final.get("terminal_reason") or "unknown CLI error"
            bad = unknown_model_error(str(err) + meta["stderr"])
            return None, {**meta, "error": err, **({"unknown_model": True} if bad else {})}
        payload = final.get("structured_output") or final.get("result", "")
        if self.keep_raw:
            meta["raw_full"] = scrub(payload) if isinstance(payload, str) else json.dumps(payload)
        try:
            return extract_json(payload, keys), {**meta, "raw": payload if isinstance(payload, str) else None}
        except (ValueError, json.JSONDecodeError, RecursionError) as e:
            field = "decode_error" if self.keep_raw else "error"
            return None, {**meta, field: f"unparseable reply: {e}", "raw": str(payload)[-2000:]}


JSON_ONLY = "\n\nOutput only the JSON object, with no other text."
NO_TOOLS = ("You are playing a game through this single reply. Do not run commands, read files or use "
            "any tools; just reply with the JSON object.")

# (review round 2) Tool isolation for the game-wake CLIs. A seat that could run a shell or read files could open
# runs/<run>/*.jsonl or live.json (other traders' prompts, hidden prices), so asking nicely (NO_TOOLS) is not enough.
# Codex CLI 0.157.1: --ignore-user-config drops ~/.codex/config.toml (the user's plugins, MCP servers, apps, memories;
# auth still comes from CODEX_HOME), --ignore-rules drops execpolicy .rules files, and every tool-bearing feature is
# switched off (`--disable X` = `-c features.X=false`; names from `codex features list`). What cannot be switched off
# by config (e.g. apply_patch, whose type comes from the model catalogue) is covered by `-s read-only` and detection.
CODEX_DISABLE = ("shell_tool", "unified_exec", "shell_snapshot", "view_image", "code_mode", "code_mode_host",
                 "standalone_web_search", "tool_search", "tool_suggest",
                 "memories", "hooks", "multi_agent", "multi_agent_v2", "apps", "plugins", "remote_plugin",
                 "image_generation", "browser_use", "browser_use_external", "in_app_browser", "computer_use",
                 "request_permissions_tool", "goals", "skill_search", "skill_mcp_dependency_install", "sleep_tool")
CODEX_CONFIG = ('web_search="disabled"',              # the native web_search tool (features.web_search_* are deprecated)
                "project_doc_max_bytes=0",            # no AGENTS.md from the working directory's parents
                'shell_environment_policy.inherit="none"')   # if a shell survives, it gets no environment (API keys)


def codex_isolation():
    """The `codex exec` flags that switch off its tools (see CODEX_DISABLE)."""
    flags = ["--ignore-user-config", "--ignore-rules"]
    for f in CODEX_DISABLE:
        flags += ["--disable", f]
    for c in CODEX_CONFIG:
        flags += ["-c", c]
    return flags


# Grok CLI: every built-in tool is removed from the toolset (--disallowed-tools; both the display and the internal
# IDs the docs use), deny rules block whatever might remain (deny always wins, also in dontAsk mode, whose "read-only"
# tools and shell commands otherwise run without asking), no subagents, no web search, no memory, and one model turn:
# a tool result can never reach the reply. Grok's OS sandbox is Linux/macOS only, so it is not relied on.
GROK_DISALLOWED = ("run_terminal_cmd", "bash", "read_file", "grep", "grep_search", "list_dir", "search_replace",
                   "web_search", "web_fetch", "todo_write", "task", "kill_task", "get_task_output", "memory_search",
                   "memory_get", "search_tool", "use_tool", "lsp", "Agent")
GROK_DENY = ("Bash", "Read", "Grep", "Edit", "Write", "WebFetch", "MCPTool")

# codex exec --json item types that are the model talking, not acting; any other item is a tool event
CODEX_QUIET_ITEMS = {"agent_message", "assistant_message", "reasoning", "error"}


def codex_tool_events(lines):
    """(review round 2) Every tool, command, file or web event in `codex exec --json` output: item.* events whose
    item type isn't a message or reasoning (command_execution, file_change, mcp_tool_call, web_search, ...), and
    older-style exec/patch/tool events. Each is {type, detail}; one per item id."""
    out, seen = [], set()
    for line in lines:
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(ev, dict):
            continue
        item = ev.get("item")
        if isinstance(item, dict) and item.get("type") and item["type"] not in CODEX_QUIET_ITEMS:
            key = item.get("id") or json.dumps(item, sort_keys=True, default=str)[:200]
            if key in seen:
                continue
            seen.add(key)
            detail = next((item[k] for k in ("command", "query", "tool", "server", "path", "changes", "items")
                           if item.get(k)), None)
            out.append({"type": item["type"], "detail": str(detail)[:300] if detail is not None else None})
            continue
        msg = ev.get("msg") if isinstance(ev.get("msg"), dict) else {}
        typ = str(msg.get("type") or ev.get("type") or "")
        if re.search(r"exec_command|patch_apply|mcp_tool_call|web_search|tool_call|function_call", typ):
            body = msg or ev
            key = body.get("call_id") or typ + str(body.get("command"))
            if key in seen:                        # begin / output deltas / end of one call: one event
                continue
            seen.add(key)
            out.append({"type": typ, "detail": str(body.get("command") or body.get("call_id") or "")[:300] or None})
    return out


_CODEX_ROUTER_ERR = re.compile(r"codex_core::tools::router:.*\berror=(.*)$")
_BLOCKED_TOOL = re.compile(r"code[ -]?mode|disabled|unavailable|not available|no such tool|unknown tool", re.I)


def codex_tool_attempts(lines):
    """(Codex CLI 0.159) Tool calls the model tried that the isolation flags blocked (the call failed closed, so no tool
    ran): the tool router's stderr errors (`ERROR codex_core::tools::router: error=code-mode host is disabled`) and
    `error` items that name a disabled tool or Code Mode ("Code Mode is unavailable..."). They are recorded as meta
    `tool_attempts`, never as tool events: the wake is still applied. One attempt shows up as a router line and an error
    item, so each kind is kept once per distinct message."""
    out, seen = [], set()
    for line in lines:
        s = line.strip()
        m = _CODEX_ROUTER_ERR.search(s)
        if m and not s.startswith("{"):
            detail = m.group(1).strip()[:300]
            if ("router", detail) not in seen:
                seen.add(("router", detail))
                out.append({"type": "router_error", "detail": detail})
            continue
        if not s.startswith("{"):
            continue
        try:
            ev = json.loads(s)
        except json.JSONDecodeError:
            continue
        item = ev.get("item") if isinstance(ev, dict) else None
        if isinstance(item, dict) and item.get("type") == "error":
            text = str(item.get("message") or item.get("text") or item.get("error") or "")
            if _BLOCKED_TOOL.search(text) and ("item", text[:300]) not in seen:
                seen.add(("item", text[:300]))
                out.append({"type": "error_item", "detail": text[:300]})
    return out


def tool_attempt_count(attempts):
    """Blocked attempts in one call: the router errors, or the error items if the router logged none."""
    router = sum(1 for x in attempts if x["type"] == "router_error")
    return router or sum(1 for x in attempts if x["type"] == "error_item")


def grok_tool_events(env):
    """(review round 2) Signs in a `grok -p --output-format json` envelope that the model used a tool: more than
    one model turn (a tool result needs a second one), a stop at the turn limit, a tool-use stop, or web searches."""
    out = []
    if not isinstance(env, dict):
        return out
    turns = env.get("num_turns")
    if isinstance(turns, int) and turns > 1:
        out.append({"type": "turns", "detail": f"num_turns={turns}"})
    stop = str(env.get("stopReason") or env.get("stop_reason") or "")
    if stop in ("max_turn_requests", "max_turns", "tool_use", "error_max_turns"):
        out.append({"type": "stop", "detail": stop})
    for k in ("tool_calls", "toolCalls", "tools_used"):
        if env.get(k):
            out.append({"type": k, "detail": str(env[k])[:300]})
    searches = ((env.get("usage") or {}).get("server_tool_use") or {}).get("web_search_requests") \
        if isinstance(env.get("usage"), dict) else None
    if searches:
        out.append({"type": "web_search", "detail": f"web_search_requests={searches}"})
    return out


def _exe(name):
    return shutil.which(name) or name


# (ai-only-22) No seat may see the operator's personal context. Left alone, `claude -p` adds the user's global CLAUDE.md
# (setting source "user") and the auto-memory index of the project its working directory maps to, and `codex exec` adds
# $CODEX_HOME/AGENTS.md (--ignore-user-config skips only config.toml). Runs 21 and 22 were contaminated this way. So:
# - Claude calls run from an empty directory with --setting-sources local: no user or project settings, no CLAUDE.md,
#   no memory. Measured on a minimal call: 1,732 input tokens before, 880 after (Claude Code's own environment section).
#   The pre-flight call fails if a minimal call still carries more than CLAUDE_CONTEXT_LIMIT input tokens.
# - Codex calls use a dedicated CODEX_HOME (ARMOR_CODEX_HOME, default ~/.armor-exchange/codex-home) with its own login and
#   no AGENTS.md; the runner refuses to start a Codex seat otherwise (codex_home_problem).
CLAUDE_ISOLATION = ("--setting-sources", "local")
CLAUDE_CONTEXT_LIMIT = 1000
# shortcut: the isolated Codex and Grok homes stay under ~/.armor-exchange, where their logins already live;
# move them with a setup script before sharing Eridu.
CODEX_HOME_ISOLATED = os.environ.get("ARMOR_CODEX_HOME") or os.path.join(os.path.expanduser("~"), ".armor-exchange",
                                                                          "codex-home")


def codex_env():
    """The environment for a `codex exec` call: the runner's own CODEX_HOME, never the operator's."""
    return {**os.environ, "CODEX_HOME": CODEX_HOME_ISOLATED}


def codex_home_problem(home=None):
    """Why the isolated Codex home can't be used (None when it can): it must have a login and no AGENTS.md."""
    home = home or CODEX_HOME_ISOLATED
    if os.path.exists(os.path.join(home, "AGENTS.md")):
        return (f"{home} holds an AGENTS.md: its instructions would reach every GPT seat. Remove it (the runner's "
                f"Codex home must stay empty of personal instructions).")
    if not os.path.exists(os.path.join(home, "auth.json")):
        return (f"the runner's isolated Codex home {home} has no login. Log in there once (the operator does this): "
                f'CODEX_HOME="{home}" codex login')
    return None


def _sandbox_dir():
    """(review round 2) A fresh, empty working directory for one CLI call, so a CLI agent has nothing to explore and
    never sees another seat's files (the old shared directory also held every Codex call's -o reply file)."""
    return tempfile.mkdtemp(prefix="eridu-")


_SURROGATE = re.compile("[\ud800-\udfff]")


def scrub(obj):
    """(review round 3) Iteratively replace lone UTF-16 surrogates (a lone surrogate escape in a model reply, which
    json.loads accepts) with U+FFFD in every string of a reply, so no UTF-8 write downstream (stream, chronicle,
    prayers, transcripts) can raise UnicodeEncodeError. Paired surrogates are already combined into one character by
    json.loads."""
    if isinstance(obj, str):
        return _SURROGATE.sub("\ufffd", obj)
    if isinstance(obj, dict):
        root = {}
        stack = [(root, obj)]
    elif isinstance(obj, (list, tuple)):
        root = [None] * len(obj)
        stack = [(root, obj)]
    else:
        return obj
    while stack:
        dst, src = stack.pop()
        if isinstance(src, dict):
            for k, v in src.items():
                sk = _SURROGATE.sub("\ufffd", k) if isinstance(k, str) else k
                if isinstance(v, str):
                    dst[sk] = _SURROGATE.sub("\ufffd", v)
                elif isinstance(v, dict):
                    child = {}
                    dst[sk] = child
                    stack.append((child, v))
                elif isinstance(v, (list, tuple)):
                    child = [None] * len(v)
                    dst[sk] = child
                    stack.append((child, v))
                else:
                    dst[sk] = v
        else:
            for i, v in enumerate(src):
                if isinstance(v, str):
                    dst[i] = _SURROGATE.sub("\ufffd", v)
                elif isinstance(v, dict):
                    child = {}
                    dst[i] = child
                    stack.append((child, v))
                elif isinstance(v, (list, tuple)):
                    child = [None] * len(v)
                    dst[i] = child
                    stack.append((child, v))
                else:
                    dst[i] = v
    return root


def _parse(text, meta, keys=None):
    text = scrub(text) if isinstance(text, str) else text
    try:
        return scrub(extract_json(text, keys)), {**meta, "raw": text[-4000:]}
    except (ValueError, json.JSONDecodeError, RecursionError) as e:
        field = "decode_error" if "raw_full" in meta else "error"
        return None, {**meta, field: f"unparseable reply: {e}", "raw": text[-2000:]}


class CodexCLI:
    """One fresh `codex exec` call per wake (any gpt-* model: GPT-6 Sol, Luna, Astra, GPT-5.6 Sol), on the user's own Codex login."""

    # (2026-11-18) Codex calls occasionally hang (four times in runs 55-59, all GPT-6.2 on CLI 0.169.0), while the
    # slowest of ~3,000 successful GPT calls in runs 44-59 took 86 s. A hung call is cut and retried once with a fresh
    # call. (2026-11-24) E10 wakes are longer: in sol-machines-02 an agent with a large program needed 109-130 s on
    # successful wakes and lost two wakes in a row at 150 s, so the cut is 300 s (about twice the slowest measured).
    TIMEOUT_RETRIES = 1
    keep_raw = False          # (v9) True: meta["raw_full"] carries the model's whole reply text, untruncated

    def __init__(self, model="gpt-6-sol", timeout=300, effort=None):
        self.model, self.timeout, self.effort = model, timeout, effort

    def command(self, work, out_file):
        """The `codex exec` command line: read-only sandbox, an empty working directory, and (review round 2) every
        tool switched off (codex_isolation)."""
        cmd = [_exe("codex"), "exec", "--skip-git-repo-check", "--ephemeral", "-s", "read-only", "-C", work,
               *codex_isolation(), "-m", self.model, "-o", str(out_file), "--json"]
        if self.effort:
            cmd += ["-c", f"model_reasoning_effort={self.effort}"]
        return cmd + ["-"]

    # (ai-only-17) Codex gives up on an HTTP 429 after its own quick retries; this waits longer, with jitter, and calls
    # again (a fresh call each time), so a rate-limited seat loses no wake unless the limit outlasts every wait
    RATE_LIMIT_WAITS = (30, 60, 120, 240)
    sleep = staticmethod(time.sleep)

    internal_retries = True   # Eridu's runner sets False: it makes every provider call a recorded attempt itself

    def __call__(self, system, prompt, keys=None):
        waited, t0, timeouts = [], time.time(), []
        waits = self.RATE_LIMIT_WAITS if self.internal_retries else ()
        retries = self.TIMEOUT_RETRIES if self.internal_retries else 0
        for wait in (*waits, None):
            reply, meta = self._call_once(system, prompt, keys)
            while meta.get("timed_out") and len(timeouts) < retries:
                timeouts.append(meta["seconds"])
                reply, meta = self._call_once(system, prompt, keys)
            if timeouts:
                meta["timeout_retries"] = timeouts
            if reply is not None or wait is None or not rate_limited(meta.get("raw", "")):
                break
            wait = round(wait * (1 + 0.25 * random.random()), 1)    # jitter, so the GPT seats don't retry together
            waited.append(wait)
            self.sleep(wait)
        if waited:
            meta.update(retries=len(waited), rate_limit_waits=waited, seconds=round(time.time() - t0, 1))
        return reply, meta

    def _call_once(self, system, prompt, keys=None):
        work = _sandbox_dir()
        outdir = tempfile.mkdtemp(prefix="eridu-out-")       # the reply file lives outside the cwd
        out_file = Path(outdir) / f"codex-{os.getpid()}-{time.time_ns()}.txt"
        full = f"{NO_TOOLS}\n\n# GAME RULES\n{system}\n\n# THIS WAKE\n{prompt}{JSON_ONLY}"
        t0 = time.time()
        try:
            try:
                proc = run_cli(self.command(work, out_file), input=full.encode("utf-8"), timeout=self.timeout,
                               env=codex_env())
            except subprocess.TimeoutExpired:
                return None, {"seconds": round(time.time() - t0, 1), "returncode": None, "retries": 0,
                              "timed_out": True, "error": f"codex call timed out after {self.timeout} s",
                              "sent": full}
            log = proc.stdout.decode("utf-8", "replace") + proc.stderr.decode("utf-8", "replace")
            try:
                text = out_file.read_text(encoding="utf-8")
            except OSError:
                text = None
        finally:
            shutil.rmtree(work, ignore_errors=True)
            shutil.rmtree(outdir, ignore_errors=True)
        reply, meta = self.parse(log, text, proc.returncode, round(time.time() - t0, 1), keys)
        return reply, {**meta, "sent": full}

    def parse(self, log, text, returncode=0, seconds=0.0, keys=None):
        """A finished call's console output (`--json` events) and -o file text (None if missing) -> (reply, meta).
        (review round 2) Tool, command and file events are recorded as meta `tool_events` (the runner flags the wake
        and counts `totals.tool_violations`)."""
        meta = {"seconds": seconds, "returncode": returncode, "retries": 0}
        lines = log.splitlines()
        found, usage, last_msg = codex_events(lines)
        meta.update(model_meta(self.model, found=found))
        tools = codex_tool_events(lines)
        if tools:
            meta["tool_events"] = tools
        raw_text = text if text is not None else last_msg
        if self.keep_raw and returncode == 0 and raw_text and raw_text.strip():
            meta["raw_full"] = scrub(raw_text)
        attempts = codex_tool_attempts(lines)         # (0.159) blocked attempts: recorded, not violations
        if attempts:
            meta["tool_attempts"] = attempts
        m = re.search(r"tokens used\s*[:\n]\s*([\d,]+)", log)
        if usage:
            meta["usage"] = usage
        elif m:
            meta["usage"] = {"total_tokens": int(m.group(1).replace(",", ""))}
        if text is None:
            # the -o file occasionally isn't written; the final message is also in the console output
            reply, m2 = _parse(last_msg or log, meta, keys)
            if reply is not None or "raw_full" in meta:
                return reply, {**m2, "note": "reply taken from console output (-o file missing)"}
            return None, {**meta, "error": "codex produced no reply", "raw": log[-1500:]}
        return _parse(text, meta, keys)


def run_cli(cmd, input=None, timeout=None, env=None):
    """`subprocess.run(cmd, input=..., capture_output=True, timeout=...)`, except that a timeout kills the whole process
    tree (on Windows `taskkill /T`) before raising TimeoutExpired. (2026-11-18) codex.CMD starts node, which starts
    codex.exe: subprocess.run killed only the shell, then waited 35-75 s for the children to release the pipes."""
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
    try:
        out, err = proc.communicate(input, timeout=timeout)
    except subprocess.TimeoutExpired:
        try:
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True, timeout=30)
            proc.kill()
        except OSError:
            pass
        try:
            proc.communicate(timeout=30)
        except (OSError, ValueError, subprocess.TimeoutExpired):
            pass
        raise
    return subprocess.CompletedProcess(cmd, proc.returncode, out, err)


def rate_limited(log):
    """(ai-only-17) Whether a failed Codex call's output shows an HTTP 429 (rate limit)."""
    return bool(re.search(r"status:? 429|\b429 Too Many Requests\b|rate.?limit", log, re.I))


def codex_events(lines):
    """(model names, token usage, the last agent message) from `codex exec --json` JSONL events. Codex may name no
    model at all; then the caller records the requested one."""
    found, usage, last = [], None, None
    for line in lines:
        line = line.strip()
        if not line.startswith("{"):
            m = re.match(r"^model:\s*(\S+)", line)       # the human-readable banner, if one is printed
            if m:
                found.append(m.group(1))
            continue
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            continue
        found += find_model_fields(ev)
        if isinstance(ev.get("usage"), dict):
            u = ev["usage"]
            usage = {"input_tokens": u.get("input_tokens", 0), "cache_read_input_tokens": u.get("cached_input_tokens", 0),
                     "output_tokens": u.get("output_tokens", 0)}
        item = ev.get("item") or {}
        if isinstance(item, dict) and item.get("type") in ("agent_message", "assistant_message") and item.get("text"):
            last = item["text"]
    return list(dict.fromkeys(found)), usage, last


# (2026-11-14) Grok isolation. By default the Grok CLI loads ~/.claude/CLAUDE.md as a global instruction, every
# ~/.claude skill, ~/.grok rules, memory, plugins and MCP servers (`grok inspect` listed the operator's CLAUDE.md and
# skills). Each call therefore gets: a throwaway HOME/USERPROFILE (no ~/.claude or ~/.cursor to find), the runner's
# own GROK_HOME holding only a copy of the login, every Claude/Cursor compatibility scan off, memory off, no
# auto-update. grok_preflight checks the result with `grok inspect` and a minimal call before any game.
GROK_HOME_ISOLATED = os.path.join(os.path.expanduser("~"), ".armor-exchange", "grok-home")
_COMPAT_CELLS = ("skills", "rules", "agents", "mcps", "hooks", "sessions")
GROK_COMPAT_OFF = {"compat": {"claude": dict.fromkeys(_COMPAT_CELLS, False),
                              "cursor": dict.fromkeys(_COMPAT_CELLS, False), "codex": {"sessions": False}}}
_GROK_BUSY = re.compile(r"\b429\b|rate.?limit|too many requests|quota|usage limit|capacity", re.I)
GROK_CONTEXT_LIMIT = 9600     # a minimal isolated call carried 9,115-9,122 input tokens (Grok CLI 1.0.77, grok-4.7)


def grok_env(home, grok_home=None):
    """The environment for one grok call: a throwaway home, the runner's own GROK_HOME, compatibility scans off."""
    return {**os.environ, "HOME": home, "USERPROFILE": home, "GROK_HOME": grok_home or GROK_HOME_ISOLATED,
            "GROK_MEMORY": "0", "GROK_DISABLE_AUTOUPDATER": "1", "GROK_TELEMETRY_ENABLED": "0",
            "GROK_CONFIG": json.dumps(GROK_COMPAT_OFF)}


def grok_home_problem(home=None):
    """Why the isolated Grok home can't be used (None when it can): it needs the login and nothing else personal."""
    home = home or GROK_HOME_ISOLATED
    if not os.path.exists(os.path.join(home, "auth.json")):
        return (f"the runner's isolated Grok home {home} has no login. Copy it once (the operator does this): "
                f'mkdir -p "{home}" && cp ~/.grok/auth.json "{home}/"')
    # Grok writes its own defaults here (bundled agents, the official marketplace entry); what must never appear is
    # anything that carries instructions or memory. Plugins and MCP servers are checked by grok_inspect_problem.
    extra = [n for n in ("AGENTS.md", "GROK.md", "CLAUDE.md") if os.path.exists(os.path.join(home, n))]
    extra += [n for n in ("rules", "skills", "memory-v2", "memory")
              if os.path.isdir(os.path.join(home, n)) and os.listdir(os.path.join(home, n))]
    if extra:
        return f"the isolated Grok home {home} holds {', '.join(extra)}: remove them (instructions or memory)."
    return None


def grok_inspect_problem(timeout=120, grok_home=None):
    """(None or a reason) What `grok inspect` finds under the isolated environment: any instruction file, skill, hook,
    plugin or MCP server is personal context reaching a seat."""
    work, home = _sandbox_dir(), tempfile.mkdtemp(prefix="eridu-grok-home-")
    try:
        p = subprocess.run([_exe("grok"), "inspect", "--json"], capture_output=True, timeout=timeout, cwd=work,
                           stdin=subprocess.DEVNULL, env=grok_env(home, grok_home), creationflags=NO_WINDOW)
        found = json.loads(p.stdout.decode("utf-8", "replace"))
    except (OSError, subprocess.TimeoutExpired, ValueError) as e:
        return f"`grok inspect` failed under the isolated environment: {e}"
    finally:
        shutil.rmtree(work, ignore_errors=True)
        shutil.rmtree(home, ignore_errors=True)
    # Grok's own bundled skills (shipped with the CLI, unpacked into GROK_HOME) are its default agent, like agy's
    # built-in prompt; any other skill (user, ~/.claude, a plugin) is personal context.
    found["skills"] = [s for s in found.get("skills") or [] if (s.get("source") or {}).get("type") != "bundled"]
    leaks = {k: len(found.get(k) or []) for k in ("projectInstructions", "skills", "hooks", "plugins", "mcpServers")}
    leaks = {k: n for k, n in leaks.items() if n}
    if leaks:
        return f"Grok would load personal context under the isolated environment ({leaks}). Refusing to run."
    return None


class GrokCLI:
    """One fresh `grok -p` call per wake (Grok 4.7), on the user's own grok.com login, isolated (grok_env)."""

    keep_raw = False          # (v9) True: meta["raw_full"] carries the model's whole reply text, untruncated

    def __init__(self, model="grok-4.7", timeout=900, effort=None):
        # (2026-11-14) 900 s: a full-size wake at medium effort took 260 s; late-game wakes in ai-only-37 reached 600 s
        self.model, self.timeout, self.effort = model, timeout, effort

    def command(self, system, prompt, work):
        """The `grok` command line; (review round 2) with every tool removed and denied (GROK_DISALLOWED).
        (2026-11-14, ai-only-35) The rulebook and the wake go in a prompt file in the call's own work directory:
        on the command line they exceeded Windows' 32,767-character limit (WinError 206) and every Grok wake failed.
        Only the short no-tools notice stays on the command line, as the system prompt, as agy does."""
        path = os.path.join(work, "prompt.txt")
        with open(path, "w", encoding="utf-8", newline="") as f:     # no CRLF translation: spans stay byte-exact
            f.write(f"# GAME RULES\n{system}\n\n# THIS WAKE\n{prompt}{JSON_ONLY}")
        cmd = [_exe("grok"), "--prompt-file", path, "-m", self.model, "--output-format", "json",
               "--disable-web-search", "--max-turns", "1", "--cwd", work,
               "--permission-mode", "dontAsk", "--no-subagents", "--no-plan", "--no-auto-update",
               "--disallowed-tools", ",".join(GROK_DISALLOWED)]
        if self.effort:
            cmd += ["--reasoning-effort", self.effort]
        for rule in GROK_DENY:
            cmd += ["--deny", rule]
        return cmd + ["--system-prompt-override", NO_TOOLS]

    RATE_LIMIT_WAITS = (30, 60, 120, 240)               # (2026-11-14) as AgyCLI: wait out a rate limit, then retry
    sleep = staticmethod(time.sleep)

    def _once(self, system, prompt, keys=None):
        work, home = _sandbox_dir(), tempfile.mkdtemp(prefix="eridu-grok-home-")
        t0 = time.time()
        try:
            cmd = self.command(system, prompt, work)
            with open(cmd[cmd.index("--prompt-file") + 1], encoding="utf-8", newline="") as f:
                sent = f.read()                                  # the exact file the CLI will read
            proc = subprocess.run(cmd, capture_output=True, timeout=self.timeout,
                                  stdin=subprocess.DEVNULL, env=grok_env(home), creationflags=NO_WINDOW)
        finally:
            shutil.rmtree(work, ignore_errors=True)
            shutil.rmtree(home, ignore_errors=True)
        err = proc.stderr.decode("utf-8", "replace")
        reply, meta = self.parse(proc.stdout.decode("utf-8", "replace"), err, proc.returncode,
                                 round(time.time() - t0, 1), keys)
        return reply, {**meta, "sent": sent}, err

    internal_retries = True   # Eridu's runner sets False

    def __call__(self, system, prompt, keys=None):
        waited, t0 = [], time.time()
        for wait in (*(self.RATE_LIMIT_WAITS if self.internal_retries else ()), None):
            reply, meta, err = self._once(system, prompt, keys)
            if reply is not None or wait is None or not _GROK_BUSY.search(str(meta.get("error", "")) + str(meta.get("raw", "")) + err):
                break
            wait = round(wait * (1 + 0.25 * random.random()), 1)
            waited.append(wait)
            self.sleep(wait)
        if waited:
            meta.update(retries=len(waited), rate_limit_waits=waited, seconds=round(time.time() - t0, 1))
        return reply, meta

    def parse(self, raw, err="", returncode=0, seconds=0.0, keys=None):
        meta = {"seconds": seconds, "returncode": returncode, "retries": 0}
        try:
            env = json.loads(raw)
        except json.JSONDecodeError:
            return None, {**meta, "error": "grok output was not JSON", "raw": (raw + err)[-1500:]}
        if not isinstance(env, dict):
            return None, {**meta, "error": "grok output was not a JSON object", "raw": raw[-1500:]}
        if env.get("usage"):
            meta["usage"] = env["usage"]
        meta.update(model_meta(self.model, usage_ids=list(env.get("modelUsage") or {}),   # e.g. grok-4.7-build
                               found=find_model_fields({k: v for k, v in env.items() if k != "text"})))
        if env.get("total_cost_usd") is not None:      # (2026-11-14) Grok has no usage probe; its cost is the burn gauge
            meta["cost_usd"] = env["total_cost_usd"]
        if self.keep_raw and env.get("text"):
            meta["raw_full"] = scrub(env["text"])
        tools = grok_tool_events(env)                  # (review round 2) detection, in case a tool survives
        if tools:
            meta["tool_events"] = tools
        return _parse(env.get("text") or "", meta, keys)


# (Gemini, 2026-11-13) Google's Antigravity CLI (`agy`, 1.5.8) runs the Gemini seats. Left alone it is a full agent:
# in print mode it listed its directory, read a file outside it and ran a shell command without asking. Measured fixes:
# - AGY_SETTINGS (passed with --settings, never saved): every tool is denied. A denied tool ends the call with no reply
#   (`denied_actions` in the result), so a seat that reaches for a tool loses that wake and nothing leaks. Checked on
#   run_command, read_file inside and outside the workspace, and web search.
# - A fresh home per call (USERPROFILE/HOME point at an empty temp directory, removed afterwards): no GEMINI.md, rules,
#   memories, knowledge items or earlier conversations, and no wake can see another wake's conversation. Auth does not
#   live in the home directory, so a fresh one still logs in.
# - What remains is agy's own agent prompt (about 10,000 tokens: identity, artifact and subagent guidance, the built-in
#   skills list, the OS and the empty working directory's path). agy_preflight fails above AGY_CONTEXT_LIMIT.
# - The prompt goes in on stdin as one stream-json user event (Windows caps a command line at 32k characters), and the
#   call runs with no console window (agy's helpers otherwise pop one up per call).
# (agy 1.5.11, 2026-11-19) "*" alone no longer denies read_file: a Gemini seat read a file outside its workspace (a test
# file, then the operator's CLAUDE.md). Naming each tool denies it. AGY_TOOLS is the 14 tools Gemini 4 Neon listed, plus
# the file and search tools named in the agy binary. A denied tool now returns an error to the model and the call goes
# on, instead of ending with no reply.
AGY_TOOLS = ("read_file", "write_file", "edit_file", "run_command", "manage_task", "define_subagent", "invoke_subagent",
             "manage_subagents", "send_message", "schedule", "swarm", "run_workflow", "search_web", "ask_question",
             "view_file", "list_dir", "find_by_name", "grep_search", "codebase_search", "read_url_content",
             "skill_search", "manage_inbox", "browser_subagent", "browser_action")
# (agy 1.5.16, 2026-11-25, owner: "raise the Hydrogen limit") a minimal Hydrogen call carries 11,367 to 11,433 input
# tokens (agy's own sections, built-in skills and temp paths; Hydrogen listed no operator file), Neon 10,660 to 10,710.
# The limit keeps the first limit's headroom of about 1,000 tokens over the largest measured prompt.
AGY_SETTINGS = {"toolPermission": "strict",
                "permissions": {"deny": ["*", *AGY_TOOLS, *(f"{t}(*)" for t in AGY_TOOLS)]},
                "allowNonWorkspaceAccess": False, "enableTerminalSandbox": True}
AGY_CONTEXT_LIMIT = 12500
AGY_EFFORTS = ("low", "medium", "high", "xhigh", "max")
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
# (2026-11-19, run 63) also Google's 503 "UNAVAILABLE ... No capacity available for model": three Neon wakes were lost
# to it on day 14 with no retry
_AGY_BUSY = re.compile(r"\b429\b|\b503\b|RESOURCE_EXHAUSTED|CAPACITY_EXHAUSTED|UNAVAILABLE|no capacity|rate.?limit|quota",
                       re.I)


def agy_model(model, effort=None):
    """agy picks effort through the model name (gemini-4-hydrogen-medium): add --effort's level when it's missing."""
    if re.search(r"-(%s)$" % "|".join(AGY_EFFORTS), model):
        return model
    return f"{model}-{effort or 'medium'}"


def agy_env(home):
    """The environment for one agy call: a throwaway home, no auto-update mid-run."""
    return {**os.environ, "USERPROFILE": home, "HOME": home, "AGY_CLI_DISABLE_AUTO_UPDATE": "1"}


def agy_command(model, timeout=300):
    return [_exe("agy"), "--input-format", "stream-json", "--output-format", "stream-json", "--model", model,
            "--settings", json.dumps(AGY_SETTINGS), "--print-timeout", f"{max(30, timeout - 15)}s", "-p="]


def agy_stdin(text):
    return (json.dumps({"event": "user", "message": {"role": "user", "content": text}}) + "\n").encode("utf-8")


def agy_run(model, text, timeout=300):
    """One isolated agy call: (stdout, stderr, returncode, seconds)."""
    work, home = _sandbox_dir(), tempfile.mkdtemp(prefix="eridu-agy-home-")
    t0 = time.time()
    try:
        proc = subprocess.run(agy_command(model, timeout), input=agy_stdin(text), capture_output=True, timeout=timeout,
                              cwd=work, env=agy_env(home), creationflags=NO_WINDOW)
        out, err, rc = proc.stdout.decode("utf-8", "replace"), proc.stderr.decode("utf-8", "replace"), proc.returncode
    finally:
        shutil.rmtree(work, ignore_errors=True)
        shutil.rmtree(home, ignore_errors=True)
    return out, err, rc, round(time.time() - t0, 1)


def agy_events(out):
    """(init, result, tool steps) from agy's stream-json output."""
    init, result, tools = {}, None, []
    for line in out.splitlines():
        try:
            ev = json.loads(line) if line.startswith("{") else None
        except json.JSONDecodeError:
            continue
        if not isinstance(ev, dict):
            continue
        if ev.get("event") == "init":
            init = ev.get("init") or {}
        elif ev.get("event") == "result":
            result = ev.get("result") or {}
        elif ev.get("event") == "step_update":
            su = ev.get("step_update") or {}
            # (agy 1.5.11) invoke_subagent reports as step_type "subagent", not "tool": count it, so a wake that
            # starts a subagent is not applied (search_web and subagents still run; the deny rules keep files out)
            if su.get("step_type") in ("tool", "subagent") and su.get("state") in ("DONE", "ERROR"):
                info = su.get("tool_info") or {}
                tools.append({"tool": su.get("tool_name"), "state": su.get("state"),
                              "params": json.dumps(info.get("parameters"))[:200],
                              "error": ((info.get("error") or {}).get("message") or "")[:200]})
    return init, result, tools


class AgyCLI:
    """One fresh `agy` call per wake (Gemini 4 Hydrogen, Argon, 3.8 Flash), on the user's own Antigravity login."""

    RATE_LIMIT_WAITS = (30, 60, 120, 240)
    sleep = staticmethod(time.sleep)
    keep_raw = False          # (v9) True: meta["raw_full"] carries the model's whole reply text, untruncated

    def __init__(self, model="gemini-4-hydrogen", timeout=300, effort=None):
        self.model, self.timeout = agy_model(model, effort), timeout
        self.base, _, self.effort = self.model.rpartition("-")      # agy's effort is the model name's suffix

    def at_effort(self, effort):
        """A copy that runs at another effort: agy takes effort only through the model name."""
        import copy
        twin = copy.copy(self)
        twin.model, twin.effort = f"{self.base}-{effort}", effort   # never two suffixes
        return twin

    internal_retries = True   # Eridu's runner sets False

    def __call__(self, system, prompt, keys=None):
        waited, t0 = [], time.time()
        text = f"{NO_TOOLS}\n\n# GAME RULES\n{system}\n\n# THIS WAKE\n{prompt}{JSON_ONLY}"
        for wait in (*(self.RATE_LIMIT_WAITS if self.internal_retries else ()), None):
            out, err, rc, seconds = agy_run(self.model, text, self.timeout)
            reply, meta = self.parse(out, err, rc, seconds, keys)
            meta["sent"] = text                                  # the content of the one stream-json user event
            if reply is not None or wait is None or not _AGY_BUSY.search(meta.get("error", "") + err):
                break
            wait = round(wait * (1 + 0.25 * random.random()), 1)
            waited.append(wait)
            self.sleep(wait)
        if waited:
            meta.update(retries=len(waited), rate_limit_waits=waited, seconds=round(time.time() - t0, 1))
        return reply, meta

    def parse(self, out, err="", returncode=0, seconds=0.0, keys=None):
        """agy's stream-json -> (reply, meta). A tool that ran is a violation (`tool_events`: the runner won't apply
        the wake); a tool that was denied is an attempt (`tool_attempts`), and the call then has no reply."""
        meta = {"seconds": seconds, "returncode": returncode, "retries": 0}
        init, result, tools = agy_events(out)
        meta.update(model_meta(self.model, found=[init["model"]] if init.get("model") else []))
        ran = [t for t in tools if t["state"] == "DONE"]
        denied = [t for t in tools if t["state"] == "ERROR"]
        if ran:
            meta["tool_events"] = [f"{t['tool']} {t['params']}" for t in ran]
        if denied:
            meta["tool_attempts"] = [{"type": "error_item", "tool": t["tool"], "detail": t["error"]} for t in denied]
        if result is None:
            return None, {**meta, "error": f"agy produced no result (exit {returncode})", "raw": (out + err)[-1500:]}
        u = result.get("usage") or {}
        meta["usage"] = {"input_tokens": u.get("input_tokens", 0), "cache_read_input_tokens": u.get("cache_read_tokens", 0),
                         "output_tokens": u.get("output_tokens", 0), "thinking_tokens": u.get("thinking_tokens", 0)}
        if result.get("denied_actions"):
            meta["denied_actions"] = result["denied_actions"]
        text = result.get("response") or ""
        if result.get("status") != "SUCCESS" or not text.strip():
            why = result.get("error") or ("a tool was denied, so agy gave no reply" if result.get("denied_actions")
                                          else "empty reply")
            return None, {**meta, "error": f"agy: {why}", "raw": (text + err)[-1500:]}
        if self.keep_raw and returncode == 0:
            meta["raw_full"] = scrub(text)
        return _parse(text, meta, keys)


def agy_preflight(model, timeout=120):
    """One tiny agy call: (resolved model IDs, None) or ([], a readable error). Fails when the hidden context is larger
    than AGY_CONTEXT_LIMIT (something new is being injected) or the model doesn't resolve."""
    try:
        out, err, rc, _ = agy_run(model, "Reply with the single word OK.", timeout)
    except (OSError, subprocess.TimeoutExpired) as e:
        return [], f"the agy CLI could not be run for model {model!r}: {e}"
    init, result, tools = agy_events(out)
    if result is None or result.get("status") != "SUCCESS":
        why = (result or {}).get("error") or err.strip()[-300:] or f"exit {rc}"
        return [], f"model {model!r} failed the agy pre-flight call: {why}"
    tokens = int((result.get("usage") or {}).get("input_tokens") or 0)
    if tokens > AGY_CONTEXT_LIMIT:
        return [], (f"model {model!r}: a minimal agy call carried {tokens} input tokens (more than {AGY_CONTEXT_LIMIT}): "
                    f"agy is adding context beyond its own agent prompt. Refusing to run.")
    if tools:
        return [], f"model {model!r}: the agy pre-flight call used a tool ({tools[0]['tool']}). Refusing to run."
    return [init.get("model") or model], None


def grok_preflight(model, effort=None, timeout=180):
    """(2026-11-14) `grok inspect` under the isolated environment, then one tiny isolated call: (resolved model IDs,
    None) or ([], a readable error). Fails on any personal context, on a hidden context above GROK_CONTEXT_LIMIT
    (something new is being injected), on a tool event, or when the model doesn't answer."""
    problem = grok_home_problem() or grok_inspect_problem()
    if problem:
        return [], problem
    g = GrokCLI(model, timeout=timeout, effort=effort)
    work, home = _sandbox_dir(), tempfile.mkdtemp(prefix="eridu-grok-home-")
    try:
        p = subprocess.run(g.command("Reply with the single word OK.", "Reply now.", work), capture_output=True,
                           timeout=timeout, stdin=subprocess.DEVNULL, env=grok_env(home), creationflags=NO_WINDOW)
        env = json.loads(p.stdout.decode("utf-8", "replace"))
    except (OSError, subprocess.TimeoutExpired, ValueError) as e:
        return [], f"model {model!r} failed the grok pre-flight call: {e}"
    finally:
        shutil.rmtree(work, ignore_errors=True)
        shutil.rmtree(home, ignore_errors=True)
    if not isinstance(env, dict) or not (env.get("text") or "").strip():
        return [], f"model {model!r} failed the grok pre-flight call: {str(env)[:300]}"
    if grok_tool_events(env):
        return [], f"model {model!r}: the grok pre-flight call used a tool. Refusing to run."
    tokens = int((env.get("usage") or {}).get("input_tokens") or 0)
    if tokens > GROK_CONTEXT_LIMIT:
        return [], (f"model {model!r}: a minimal grok call carried {tokens} input tokens (more than "
                    f"{GROK_CONTEXT_LIMIT}): Grok is adding context beyond its own agent prompt. Refusing to run.")
    return list(env.get("modelUsage") or {}) or [model], None


OAI_DEFAULT_BASE_URL = "http://127.0.0.1:8000/v1"
OAI_DEFAULT_MAX_TOKENS = 32768
OAI_CONTEXT_LIMIT = 400
OAI_EFFORT_MODES = ("reasoning_effort", "none")
_OAI_BUSY = re.compile(r"\b429\b|\b503\b|rate.?limit|too many requests|overload|capacity|unavailable", re.I)


def _oai_base_url():
    return (os.environ.get("ERIDU_OAI_BASE_URL") or OAI_DEFAULT_BASE_URL).strip().rstrip("/")


def _oai_api_key():
    return (os.environ.get("ERIDU_OAI_API_KEY") or "").strip()


def _oai_max_tokens():
    raw = (os.environ.get("ERIDU_OAI_MAX_TOKENS") or "").strip()
    val = int(raw) if raw else OAI_DEFAULT_MAX_TOKENS
    if val <= 0:
        raise ValueError(f"ERIDU_OAI_MAX_TOKENS must be positive, got {val!r}")
    return val


def _oai_effort_mode():
    mode = (os.environ.get("ERIDU_OAI_EFFORT_MODE") or "reasoning_effort").strip()
    if mode not in OAI_EFFORT_MODES:
        raise ValueError(f"unknown ERIDU_OAI_EFFORT_MODE {mode!r} (expected one of {OAI_EFFORT_MODES})")
    return mode


def _oai_provider():
    """(2026-11-28) OpenRouter only: ERIDU_OAI_PROVIDER=deepinfra pins every call to that provider (no fallback), so
    one game never mixes hosts. Empty: no pin (a local vLLM server)."""
    return [p.strip() for p in (os.environ.get("ERIDU_OAI_PROVIDER") or "").split(",") if p.strip()]


def _oai_routing(body, provider):
    """Add OpenRouter's provider pin and its per-call cost report to a request body."""
    if provider:
        body["provider"] = {"order": provider, "allow_fallbacks": False}
        body["usage"] = {"include": True}
    return body


def _oai_cost(raw):
    """OpenRouter's usage.cost (USD), or None."""
    cost = raw.get("cost") if isinstance(raw, dict) else None
    ok = isinstance(cost, (int, float)) and not isinstance(cost, bool) and math.isfinite(cost) and cost >= 0
    return float(cost) if ok else None


def _redact_secret(text, secret):
    if secret and text:
        return text.replace(secret, "[REDACTED]")
    return text


def _oai_usage(raw):
    if not isinstance(raw, dict):
        return None
    out = {}
    is_num = lambda v: isinstance(v, int) and not isinstance(v, bool) and v >= 0   # (Sol E12 #8) never inf or negative
    if is_num(raw.get("prompt_tokens")):
        out["input_tokens"] = raw["prompt_tokens"]
    if is_num(raw.get("completion_tokens")):
        out["output_tokens"] = raw["completion_tokens"]
    pdet = raw.get("prompt_tokens_details")
    if isinstance(pdet, dict) and is_num(pdet.get("cached_tokens")):
        out["cached_input_tokens"] = pdet["cached_tokens"]
    cdet = raw.get("completion_tokens_details")
    if isinstance(cdet, dict) and is_num(cdet.get("reasoning_tokens")):
        out["reasoning_tokens"] = cdet["reasoning_tokens"]
    return out or None


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """(Sol E12 #2) Never follow a redirect: it could forward the key or turn the POST into a bodiless GET."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_OAI_OPENER = urllib.request.build_opener(_NoRedirect)


def _oai_http(url, *, payload=None, api_key="", timeout=600):
    """Send one GET or JSON POST request via urllib.request.

    Returns (status_code, body_text, error_text, timed_out). Never leaks `api_key`.
    """
    headers = {"Accept": "application/json"}
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    req = urllib.request.Request(url, data=data, headers=headers, method="POST" if data is not None else "GET")
    try:
        with _OAI_OPENER.open(req, timeout=timeout) as resp:
            status = getattr(resp, "status", None) or resp.getcode() or 200
            try:
                body = resp.read().decode("utf-8")              # (Sol E12 #7) strict: a bad byte is a failed call
            except UnicodeDecodeError:
                return int(status), "", "openai response was not valid UTF-8", False
            return int(status), body, None, False
    except urllib.error.HTTPError as e:
        status = int(e.code)
        try:
            err_body = e.read().decode("utf-8", "replace")
        except Exception:
            err_body = ""
        finally:
            try:
                e.close()
            except Exception:
                pass
        detail = _redact_secret((err_body.strip() or str(e.reason or "")).strip(), api_key)
        if api_key:                                     # (Sol E12 #1) a body may echo the key in another encoding
            detail = ""
        msg = f"HTTP {status}: {detail[:400]}" if detail else f"HTTP {status}"
        return status, _redact_secret(err_body, api_key), msg, False
    except (TimeoutError, socket.timeout):
        return None, "", f"openai request timed out after {timeout} s", True
    except urllib.error.URLError as e:
        if isinstance(e.reason, (TimeoutError, socket.timeout)):
            return None, "", f"openai request timed out after {timeout} s", True
        detail = _redact_secret(str(e.reason), api_key)
        return None, "", f"openai request failed: {detail[:400]}", False
    except (OSError, http.client.HTTPException) as e:
        detail = _redact_secret(str(e), api_key)
        return None, "", f"openai request failed: {detail[:400]}", False


_INLINE_REASONING = re.compile(r"</?think>|<\|channel\|?>|<channel\|>", re.I)


class OpenAIHTTP:
    """One plain HTTP POST /chat/completions call per wake against an OpenAI-compatible server (e.g. vLLM), no tools."""

    RATE_LIMIT_WAITS = (30, 60, 120, 240)
    sleep = staticmethod(time.sleep)
    keep_raw = False          # (v9) True: meta["raw_full"] carries the model's whole reply text, untruncated
    internal_retries = True   # Eridu's runner sets False: it makes every provider call a recorded attempt itself

    def __init__(self, model, timeout=600, effort=None, base_url=None, api_key=None, max_tokens=None,
                 effort_mode=None):
        model_id = model[4:] if (model or "").startswith("oai:") else (model or "")
        if not model_id:
            raise ValueError("OpenAIHTTP requires a model id")
        self.model_id = model_id
        self.model = f"oai:{model_id}"
        self.timeout = timeout
        self.effort = effort or None
        self.base_url = base_url.strip().rstrip("/") if base_url is not None else _oai_base_url()
        self._api_key = api_key.strip() if api_key is not None else _oai_api_key()
        if max_tokens is None:
            self.max_tokens = _oai_max_tokens()
        else:
            self.max_tokens = int(max_tokens)
            if self.max_tokens <= 0:
                raise ValueError(f"max_tokens must be positive, got {self.max_tokens!r}")
        if effort_mode is None:
            self.effort_mode = _oai_effort_mode()
        else:
            if effort_mode not in OAI_EFFORT_MODES:
                raise ValueError(f"unknown effort_mode {effort_mode!r} (expected one of {OAI_EFFORT_MODES})")
            self.effort_mode = effort_mode
        self.provider = _oai_provider()

    def at_effort(self, effort):
        """A copy that runs at another effort."""
        twin = copy.copy(self)
        twin.effort = effort or None
        return twin

    def request_body(self, text):
        """The exact JSON object posted to {base}/chat/completions: one user message, no tools, no system message."""
        body = {"model": self.model_id, "messages": [{"role": "user", "content": text}],
                "max_tokens": self.max_tokens}
        if self.effort and self.effort_mode == "reasoning_effort":
            body["reasoning_effort"] = self.effort
        return _oai_routing(body, self.provider)

    def _call_once(self, text, keys=None):
        t0 = time.time()
        status, body, err, timed_out = _oai_http(f"{self.base_url}/chat/completions",
                                                 payload=self.request_body(text), api_key=self._api_key,
                                                 timeout=self.timeout)
        seconds = round(time.time() - t0, 1)
        if timed_out:
            return None, {"seconds": seconds, "returncode": None, "retries": 0, **model_meta(self.model),
                          "timed_out": True, "error": err, "sent": text}
        if err is not None:
            meta = {"seconds": seconds, "returncode": status, "retries": 0, **model_meta(self.model),
                    "error": err, "sent": text}
            if body:
                meta["raw"] = body[-1500:]
            return None, meta
        reply, meta = self.parse(body, status=status, seconds=seconds, keys=keys)
        meta["sent"] = text
        return reply, meta

    def __call__(self, system, prompt, keys=None):
        waited, t0 = [], time.time()
        text = f"{NO_TOOLS}\n\n# GAME RULES\n{system}\n\n# THIS WAKE\n{prompt}{JSON_ONLY}"
        for wait in (*(self.RATE_LIMIT_WAITS if self.internal_retries else ()), None):
            reply, meta = self._call_once(text, keys)
            if reply is not None or wait is None or not _OAI_BUSY.search(meta.get("error", "")):
                break
            wait = round(wait * (1 + 0.25 * random.random()), 1)
            waited.append(wait)
            self.sleep(wait)
        if waited:
            meta.update(retries=len(waited), rate_limit_waits=waited, seconds=round(time.time() - t0, 1))
        return reply, meta

    def parse(self, raw_body, status=200, seconds=0.0, keys=None):
        """Parse a chat-completions JSON response -> (reply, meta)."""
        rc = 0 if status == 200 else status
        meta = {"seconds": seconds, "returncode": rc, "retries": 0}
        try:
            resp = json.loads(raw_body)
        except (ValueError, TypeError, RecursionError):
            meta.update(model_meta(self.model))
            return None, {**meta, "error": "openai response was not JSON",
                          "raw": _redact_secret(str(raw_body), self._api_key)[-1500:]}
        if not isinstance(resp, dict):
            meta.update(model_meta(self.model))
            return None, {**meta, "error": "openai response was not a JSON object",
                          "raw": _redact_secret(str(raw_body), self._api_key)[-1500:]}
        resp_model = resp.get("model")
        found = [resp_model] if isinstance(resp_model, str) and resp_model else []
        meta.update(model_meta(self.model, found=found))
        if not found:                                   # (Sol E12 #6) the pin needs the served model's name
            return None, {**meta, "error": "openai response named no model"}
        usage = _oai_usage(resp.get("usage"))
        if usage:
            meta["usage"] = usage
        cost = _oai_cost(resp.get("usage"))
        if cost is not None:
            meta["cost_usd"] = cost
        choices = resp.get("choices")
        if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
            return None, {**meta, "error": "openai response had no choices",
                          "raw": _redact_secret(raw_body, self._api_key)[-1500:]}
        msg = choices[0].get("message")
        if not isinstance(msg, dict):
            return None, {**meta, "error": "openai response had no message",
                          "raw": _redact_secret(raw_body, self._api_key)[-1500:]}
        tool_calls = msg.get("tool_calls")
        if tool_calls:                                  # (Sol E12 #1) names only: arguments could echo anything
            calls = tool_calls if isinstance(tool_calls, list) else [tool_calls]
            names = [str(((c or {}).get("function") or {}).get("name") or (c or {}).get("type") or "tool")
                     if isinstance(c, dict) else "tool" for c in calls]
            meta["tool_events"] = scrub([n[:64] for n in names])
            return None, meta
        content = msg.get("content")
        if not isinstance(content, str) or not content.strip():
            return None, {**meta, "error": "openai: empty reply", "raw": ""}
        if _INLINE_REASONING.search(content):           # (Sol E12 #4) reasoning must never be read as the reply
            return None, {**meta, "error": "openai: reasoning markers in the reply (the server needs its model's "
                                           "reasoning parser)", "raw": ""}
        if self.keep_raw and rc == 0:
            meta["raw_full"] = scrub(content)
        return _parse(content, meta, keys)


def openai_preflight(model_name, timeout=120):
    """Check GET {base}/models lists the model, then run one tiny chat completion: ([response model], None) or
    ([], a readable error). Fails on a missing model, on tool_calls, or on prompt_tokens > OAI_CONTEXT_LIMIT."""
    base_name, _ = split_effort(model_name)
    model_id = base_name[4:] if base_name.startswith("oai:") else base_name
    if not model_id:
        return [], f"invalid openai model name {model_name!r}"
    base, api_key = _oai_base_url(), _oai_api_key()
    status, body, err, _ = _oai_http(f"{base}/models", api_key=api_key, timeout=timeout)
    if err is not None or status != 200:
        return [], f"model {model_name!r} failed the openai /models check: {err or f'HTTP {status}'}"
    try:
        listing = json.loads(body)
    except ValueError:
        return [], f"model {model_name!r}: {base}/models did not return JSON"
    data = listing.get("data") if isinstance(listing, dict) else None
    if not isinstance(data, list):
        return [], f"model {model_name!r}: {base}/models response had no model list"
    listed = [item.get("id") for item in data if isinstance(item, dict) and isinstance(item.get("id"), str)]
    if model_id not in listed:
        return [], (f"model {model_name!r} ({model_id!r}) is not listed by {base}/models "
                    f"(available: {', '.join(listed[:10]) or 'none'})")
    try:
        max_tokens = min(_oai_max_tokens(), 1024)
    except ValueError as e:
        return [], f"model {model_name!r} failed the openai pre-flight check: {e}"
    provider = _oai_provider()
    payload = _oai_routing({"model": model_id, "messages": [{"role": "user", "content": "Reply with the single word OK."}],
                            "max_tokens": max_tokens}, provider)
    status, body, err, _ = _oai_http(f"{base}/chat/completions", payload=payload, api_key=api_key, timeout=timeout)
    if err is not None or status != 200:
        return [], f"model {model_name!r} failed the openai pre-flight call: {err or f'HTTP {status}'}"
    try:
        resp = json.loads(body)
    except ValueError:
        return [], f"model {model_name!r} failed the openai pre-flight call: response was not JSON"
    if not isinstance(resp, dict):
        return [], f"model {model_name!r} failed the openai pre-flight call: response was not a JSON object"
    choices = resp.get("choices")
    msg = choices[0].get("message") if isinstance(choices, list) and choices and isinstance(choices[0], dict) else None
    if not isinstance(msg, dict):
        return [], f"model {model_name!r} failed the openai pre-flight call: response had no message"
    if msg.get("tool_calls"):
        return [], f"model {model_name!r}: the openai pre-flight call used a tool. Refusing to run."
    content = msg.get("content")
    if not isinstance(content, str) or not content.strip():
        return [], f"model {model_name!r} failed the openai pre-flight call: empty reply"
    usage = resp.get("usage") if isinstance(resp.get("usage"), dict) else {}
    tokens = usage.get("prompt_tokens")
    if not isinstance(tokens, int) or isinstance(tokens, bool) or tokens <= 0:     # (Sol E12 #3) no count proves nothing
        return [], f"model {model_name!r} failed the openai pre-flight call: the server reported no prompt token count"
    if tokens > OAI_CONTEXT_LIMIT:
        return [], (f"model {model_name!r}: a minimal openai call carried {tokens} prompt tokens (more than "
                    f"{OAI_CONTEXT_LIMIT}): the server is adding hidden context beyond its chat template. Refusing to run.")
    served = resp.get("provider")
    norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())
    if provider and not (isinstance(served, str) and norm(served) in {norm(p) for p in provider}):
        return [], (f"model {model_name!r}: the pre-flight call was served by {served!r}, not the pinned "
                    f"provider {', '.join(provider)}. Refusing to run.")
    resp_model = resp.get("model")
    resolved = resp_model if isinstance(resp_model, str) and resp_model else model_id
    return [resolved], None


def split_effort(model):
    """(2026-11-13) 'claude-fable-5-2@low' -> ('claude-fable-5-2', 'low'): a seat's own effort, overriding --effort, so
    two teams can play at different efforts. A plain name -> (name, None)."""
    base, _, eff = (model or "").partition("@")
    return base, (eff or None)


def make_backend(model, effort=None, structured=False):
    """Pick the backend from the model name: oai:* -> OpenAIHTTP, gpt-* -> Codex, grok-* -> Grok, gemini-* -> agy,
    anything else -> Claude. A '@<effort>' suffix sets that seat's effort (see split_effort)."""
    model, own = split_effort(model)
    effort = own or effort
    if model.startswith("oai:"):
        return OpenAIHTTP(model[4:], effort=effort)
    if model.startswith("gpt"):
        return CodexCLI(model, effort=effort)
    if model.startswith("grok"):
        return GrokCLI(model, effort=effort)
    if model.startswith("gemini"):
        return AgyCLI(model, effort=effort)
    return ClaudeCLI(model, effort, structured=structured)


def provider_of(model):
    return ("openai" if (model or "").startswith("oai:") else "codex" if model.startswith("gpt")
            else "grok" if model.startswith("grok") else "agy" if model.startswith("gemini") else "claude")


def claude_preflight(model, timeout=120):
    """One tiny `claude -p` call: returns (resolved model IDs, None) or ([], a readable error). The runner calls it
    once per distinct Claude model before a game, so an unrecognized model fails fast instead of on every wake."""
    cmd = [_exe("claude"), "-p", "--model", model, "--output-format", "stream-json", "--verbose", "--tools", "",
           "--no-session-persistence", "--strict-mcp-config", "--system-prompt", "Reply with the single word OK.",
           *CLAUDE_ISOLATION]
    try:
        with tempfile.TemporaryDirectory(prefix="eridu-") as work:
            proc = subprocess.run(cmd, input=b"OK?", capture_output=True, timeout=timeout, cwd=work)
    except (OSError, subprocess.TimeoutExpired) as e:
        return [], f"the claude CLI could not be run for model {model!r}: {e}"
    return preflight_result(model, proc.stdout.decode("utf-8", "replace"), proc.stderr.decode("utf-8", "replace"))


def preflight_result(model, out, err=""):
    """Read a pre-flight call's stream: (resolved IDs, None) or ([], a readable error)."""
    lines = out.splitlines()
    ids, init = claude_stream_models(lines)
    final = None
    for line in lines:
        try:
            ev = json.loads(line) if line.startswith("{") else None
        except json.JSONDecodeError:
            ev = None
        if isinstance(ev, dict) and ev.get("type") == "result":
            final = ev
    bad = unknown_model_error(err + "\n" + "\n".join(lines[-20:]))
    # (Fable 5.2, 2026-11-13) A model newer than the CLI's own list answers normally, but the CLI prints an
    # `unrecognized_model` notice. Accept it only when the call succeeded and the requested model is the one that
    # answered (modelUsage and the init event both name it): a CLI that swapped in another model still fails.
    if bad and final and not final.get("is_error") and model in ids and init in (None, model):
        bad = None
    u = (final or {}).get("usage") or {}
    tokens = sum(int(u.get(k) or 0) for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"))
    if final and not final.get("is_error") and tokens > CLAUDE_CONTEXT_LIMIT:      # (ai-only-22) personal context leaked in
        return [], (f"model {model!r}: a minimal call carried {tokens} input tokens (more than {CLAUDE_CONTEXT_LIMIT}), "
                    f"so the CLI is still adding context of its own (CLAUDE.md, memory or settings). Refusing to run.")
    if bad or (final and final.get("is_error")) or (not ids and not init):
        why = (final or {}).get("result") or err.strip()[-300:] or "no result event"
        hint = (" The installed Claude Code CLI does not recognize this model name: use an alias it knows (opus, "
                "sonnet) or a full model ID it accepts (e.g. claude-opus-5-5), or update the CLI." if bad else "")
        return [], f"model {model!r} failed the pre-flight call: {str(why)[:300]}{hint}"
    return list(dict.fromkeys(ids + ([init] if init else []))), None


# The pre-flight checks, moved here from Agent-Market's run_llm.py.
def previous_model_ids(runs_dir="runs"):
    """{requested name: resolved IDs} from the most recent earlier run that recorded them (config.json 'models')."""
    out = {}
    for cfg in sorted(Path(runs_dir).glob("*/config.json"), key=lambda p: p.stat().st_mtime, reverse=True):
        try:
            rec = json.loads(cfg.read_text(encoding="utf-8")).get("models") or {}
        except (OSError, json.JSONDecodeError):
            continue
        for seat, by_req in rec.items():
            for req, ids in (by_req or {}).items():
                out.setdefault(req, (ids, cfg.parent.name))
    return out


def preflight(models, runs_dir="runs", call=claude_preflight, codex_check=None, agy_call=agy_preflight, effort=None,
              grok_call=grok_preflight, openai_call=openai_preflight):
    """(v7.1) One tiny call per distinct Claude model: fail fast on a name the CLI rejects, print what each resolves
    to, and warn when an alias now resolves to something other than the last recorded run's ID."""
    resolved, errors = {}, []
    before = previous_model_ids(runs_dir)
    if any(provider_of(m) == "codex" for m in models):      # (ai-only-22) no personal AGENTS.md may reach a GPT seat
        problem = (codex_check or codex_home_problem)()
        if problem:
            errors.append(problem)
        else:
            print(f"pre-flight: Codex seats use the isolated home {CODEX_HOME_ISOLATED} (no AGENTS.md)", flush=True)
    for m in dict.fromkeys(models):
        base, own = split_effort(m)                         # a '@<effort>' suffix is the seat's own effort
        if provider_of(m) == "openai":
            ids, err = openai_call(base)
            if err:
                errors.append(err)
            else:
                resolved[m] = ids
                print(f"pre-flight: {m} -> {', '.join(ids)} (openai: {_oai_base_url()}, no tools)", flush=True)
            continue
        if provider_of(m) == "agy":                         # (Gemini) isolation and the hidden-context size, per model
            ids, err = agy_call(agy_model(base, own or effort))
            if err:
                errors.append(err)
            else:
                resolved[m] = ids
                print(f"pre-flight: {m} -> {', '.join(ids)} (agy: fresh home per call, every tool denied)", flush=True)
            continue
        if provider_of(m) == "grok":                        # (2026-11-14) isolation (`grok inspect`) and hidden context
            ids, err = grok_call(base, own or effort)
            if err:
                errors.append(err)
            else:
                resolved[m] = ids
                print(f"pre-flight: {m} -> {', '.join(ids)} (grok: isolated GROK_HOME, fresh home per call, compat "
                      f"scans off, every tool removed)", flush=True)
            continue
        if provider_of(m) != "claude":
            continue
        ids, err = call(base)
        if err:
            errors.append(err)
            continue
        resolved[m] = ids
        note = ""
        if m in before and set(before[m][0]) != set(ids):
            note = (f"  WARNING: {m!r} resolved to {', '.join(before[m][0])} in {before[m][1]}; it now resolves to "
                    f"{', '.join(ids)}. Aliases move between CLI versions: pass an explicit ID to pin the model.")
        print(f"pre-flight: {m} -> {', '.join(ids)}" + note, flush=True)
    if errors:
        raise SystemExit("pre-flight failed:\n- " + "\n- ".join(errors))
    return resolved
