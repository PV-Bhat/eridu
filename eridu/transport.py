"""Send one wake through a backend and return a dispatch receipt.

The receipt proves what was sent: the sha256 of the exact text the backend sent, and whether the wake sits intact at
its byte offset in that text (so the message spans hold). `send` never raises for a transport failure. The runner calls
`mark_shown` only when `transport == "ok"` and `wake_intact` (the dispatch receipt contract, reference/agent-market-v9/docs/BOARD.md).
Real CLI backends must have `keep_raw = True`, so `send` can return the model's whole reply text.
"""

import hashlib
import json
import re
import subprocess
import time
import uuid
from dataclasses import dataclass

from . import llm
from .llm import JSON_ONLY, NO_TOOLS, AgyCLI, ClaudeCLI, CodexCLI, GrokCLI, OpenAIHTTP


@dataclass(frozen=True)
class Wake:
    """One prompt for one seat in one round, with the byte span of each message body it shows."""
    seat: str
    round: int
    prompt: str
    spans: dict


@dataclass(frozen=True)
class DispatchReceipt:
    dispatch_ref: str           # uuid4 hex, unique per send attempt
    seat: str
    round: int
    backend: str                # "claude" | "codex" | "agy" | "grok" | "openai" | "mock"
    model_requested: str
    model_ids: tuple[str, ...]  # resolved model ids reported by the backend
    system_sha256: str
    wake_sha256: str            # sha256 of wake.prompt (what the spans refer to)
    sent_sha256: str            # sha256 of the exact text the backend sent (the wake plus any backend suffix)
    wake_offset: int | None     # byte offset of the (transformed) wake in the exact sent bytes; None if absent
    wake_intact: bool           # the sent bytes at wake_offset equal transform(wake.prompt) for that backend
    transport: str              # "ok" | "failed" | "timeout" | "tool_use" | "isolation_failed"
    returncode: int | None
    seconds: float
    error: str                  # last 500 characters, or ""
    model_source: str = ""      # where model_ids came from: the provider's own report, or "requested" (a fallback)
    effort: str = ""            # the effort the backend was asked for ("" when it has none)
    usage: dict | None = None   # the provider's token usage, as reported (reasoning tokens included where reported)
    cost_usd: float | None = None
    backend_retries: int = 0    # rate-limit or timeout retries inside this one attempt
    launched: bool = True       # False when a local check blocked the send: nothing reached the provider
    sent: str = ""              # private: the exact payload the backend captured; never exported


def _sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def backend_name(backend):
    for cls, name in ((ClaudeCLI, "claude"), (CodexCLI, "codex"), (AgyCLI, "agy"), (GrokCLI, "grok"),
                      (OpenAIHTTP, "openai")):
        if isinstance(backend, cls):
            return name
    return "mock"


def sent_text(backend, system, prompt, keys=None):
    """The exact text each backend sends for this call. tests/test_transport.py pins each one against the
    bytes a fake subprocess receives."""
    if isinstance(backend, ClaudeCLI):                  # stdin
        return prompt if backend.structured and not keys else prompt + JSON_ONLY
    if isinstance(backend, (CodexCLI, AgyCLI, OpenAIHTTP)):  # stdin (agy: stream-json user event; openai: user message)
        return f"{NO_TOOLS}\n\n# GAME RULES\n{system}\n\n# THIS WAKE\n{prompt}{JSON_ONLY}"
    if isinstance(backend, GrokCLI):                    # the prompt file
        return f"# GAME RULES\n{system}\n\n# THIS WAKE\n{prompt}{JSON_ONLY}"
    return prompt


def expected_payload(name, system, prompt):
    """The exact payload a backend of this name must send for this wake (Claude's structured mode is refused by the
    precheck, so it never sends). The audit compares every captured payload with it: an extra or missing byte fails."""
    if name == "claude":
        return prompt + JSON_ONLY
    if name in ("codex", "agy", "openai"):
        return f"{NO_TOOLS}\n\n# GAME RULES\n{system}\n\n# THIS WAKE\n{prompt}{JSON_ONLY}"
    if name == "grok":
        return f"# GAME RULES\n{system}\n\n# THIS WAKE\n{prompt}{JSON_ONLY}"
    return prompt


_MARK = "<<eridu-wake-mark>>"


def wake_position(backend, system, prompt, sent, keys=None):
    """(wake_offset, wake_intact): the wake must sit at the byte offset where this backend puts it."""
    head = sent_text(backend, system, _MARK, keys).split(_MARK)[0]
    wake = prompt.encode("utf-8")
    data, offset = sent.encode("utf-8"), len(head.encode("utf-8"))
    if data[offset:offset + len(wake)] == wake:
        return offset, True
    found = data.find(wake)
    return (None if found < 0 else found), False


def _precheck(backend, name):
    """The cheap local checks run before every send. The full model probes are in `preflight`."""
    if name == "claude" and backend.structured:
        return "failed", "structured replies require the Eridu reply schema"
    if name != "mock" and not getattr(backend, "keep_raw", False):
        return "failed", "the backend needs keep_raw = True, or its reply text is parsed and truncated"
    if name == "codex":
        return "isolation_failed", llm.codex_home_problem()
    if name == "grok":
        return "isolation_failed", llm.grok_home_problem()
    return None, None


def preflight(backend):
    """Run the provider's existing pre-game isolation checks (llm.preflight): a reason, or None."""
    if backend_name(backend) == "mock":
        return None
    try:
        llm.preflight([backend.model], effort=getattr(backend, "effort", None))
    except SystemExit as e:
        return str(e)
    return None


USAGE_KEYS = ("input_tokens", "output_tokens", "reasoning_tokens", "reasoning_output_tokens", "thinking_tokens", "total_tokens",
              "cache_read_input_tokens", "cache_creation_input_tokens", "cached_input_tokens")


def _usage(raw):
    """Only known numeric token counts: provider usage objects can carry anything, and this field is public."""
    if not isinstance(raw, dict):
        return None
    out = {k: raw[k] for k in USAGE_KEYS if isinstance(raw.get(k), (int, float)) and not isinstance(raw.get(k), bool)}
    return out or None


_IDENT = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:@/+-]{0,63}")


def _ident(value):
    """A provider's model name or identity source, as a short identifier, or "". These fields are public, so free
    text from a provider (or a misbehaving adapter) never passes through them."""
    return value if isinstance(value, str) and _IDENT.fullmatch(value) else ""


def _ids(raw):
    ids = [_ident(v) for v in (raw or ())][:4] if isinstance(raw, (list, tuple)) else []
    return tuple(i for i in ids if i)


def _count(value):
    if isinstance(value, (list, tuple)):
        return len(value)
    return int(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else 0


def send(backend, system: str, wake: Wake, keys=None) -> tuple[DispatchReceipt, str | None]:
    """Call the backend once, unchanged. Return (receipt, raw reply text or None). The text is returned only when
    the transport is "ok"."""
    name = backend_name(backend)
    t0 = time.time()
    blocked, problem = _precheck(backend, name)
    reply, meta = None, {}
    if not problem:
        try:
            reply, meta = backend(system, wake.prompt, keys)
        except subprocess.TimeoutExpired as e:
            meta = {"timed_out": True, "error": f"timed out: {e}"}
        except Exception as e:                          # a failed launch or a backend bug is a failed send
            meta = {"error": f"{type(e).__name__}: {e}"}
    meta = meta if isinstance(meta, dict) else {}
    rc = meta.get("returncode", 0 if name == "mock" and "error" not in meta else None)
    text = meta.get("raw_full")
    if text is None and name == "mock" and reply is not None:
        text = json.dumps(reply, ensure_ascii=False)
    if problem:
        transport, error = blocked, problem
    elif meta.get("timed_out"):
        transport, error = "timeout", meta.get("error", "")
    elif meta.get("tool_events"):
        transport, error = "tool_use", json.dumps(meta["tool_events"], default=str)
    elif rc == 0 and not meta.get("error") and isinstance(text, str) and text.strip():
        transport, error = "ok", ""
    else:
        transport, error = "failed", meta.get("error") or meta.get("stderr") or f"exit {rc}"
    # The proof is about the payload the backend captured at its process boundary, never a reconstruction. An
    # in-process callable (a bot or a mock) receives the prompt object itself. A CLI backend that reports no payload
    # proves nothing.
    sent = meta.get("sent") if isinstance(meta.get("sent"), str) else (wake.prompt if name == "mock" else None)
    if problem or sent is None:
        sent, sent_sha, offset, intact = "", "", None, False
    else:
        sent_sha = _sha(sent)
        offset, intact = wake_position(backend, system, wake.prompt, sent, keys)
    cost = meta.get("cost_usd")
    receipt = DispatchReceipt(
        dispatch_ref=uuid.uuid4().hex, seat=wake.seat, round=wake.round, backend=name,
        model_requested=_ident(meta.get("model_requested") or getattr(backend, "model", name)) or "unknown",
        model_ids=_ids(meta.get("model_ids")), system_sha256=_sha(system), wake_sha256=_sha(wake.prompt),
        sent_sha256=sent_sha, wake_offset=offset, wake_intact=intact, transport=transport, returncode=rc,
        seconds=float(meta.get("seconds", round(time.time() - t0, 1))), error=str(error)[-500:],
        model_source=_ident(meta.get("model_source")), effort=str(getattr(backend, "effort", None) or ""),
        usage=_usage(meta.get("usage")),
        cost_usd=float(cost) if isinstance(cost, (int, float)) and not isinstance(cost, bool) else None,
        backend_retries=_count(meta.get("retries")) + _count(meta.get("timeout_retries")),
        launched=not problem, sent=sent)
    return receipt, text if transport == "ok" else None
