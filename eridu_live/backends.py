"""Subscription, bot, and direct BYOK HTTP backends for Project ERiDU v13 (Spec Section 3.5).

- Subscriptions reuse `ClaudeCLI`, `CodexCLI`, `AgyCLI`, `GrokCLI` with their frozen isolation.
- Direct API keys subclass `eridu.llm.OpenAIHTTP` so `transport.backend_name()` returns `"openai"`
  and `expected_payload("openai", ...)` stays 100% compatible with the frozen audit.
- Keys come ONLY from environment variables or `~/.eridu/keys.json`. The browser NEVER sees a key.
"""

from __future__ import annotations

from dataclasses import asdict
import json
import os
from pathlib import Path
import time
import urllib.error
import urllib.request
from typing import Any

from eridu import bots as B
from eridu import llm as L
from eridu import runner as RN
from eridu import transport as TR

KEYS_FILE = Path.home() / ".eridu" / "keys.json"

PROVIDER_CONFIGS: dict[str, dict[str, Any]] = {
    "openai": {
        "base_url": "https://api.openai.com/v1",
        "env_vars": ("OPENAI_API_KEY",),
        "key_name": "openai",
        "max_tokens_field": "max_completion_tokens",
        "effort_mode": "reasoning_effort",
    },
    "anthropic": {
        "base_url": "https://api.anthropic.com/v1",
        "env_vars": ("ANTHROPIC_API_KEY",),
        "key_name": "anthropic",
        "native_anthropic": True,
        "effort_mode": "none",
    },
    "gemini": {
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
        "env_vars": ("GEMINI_API_KEY", "GOOGLE_API_KEY"),
        "key_name": "gemini",
        "max_tokens_field": "max_tokens",
        "effort_mode": "reasoning_effort",
    },
    "openrouter": {
        "base_url": "https://openrouter.ai/api/v1",
        "env_vars": ("OPENROUTER_API_KEY",),
        "key_name": "openrouter",
        "max_tokens_field": "max_tokens",
        "effort_mode": "reasoning_effort",
    },
    "ollama": {
        "base_url": "http://127.0.0.1:11434/v1",
        "env_vars": ("OLLAMA_API_KEY",),
        "key_name": "ollama",
        "max_tokens_field": "max_tokens",
        "effort_mode": "none",
        "key_optional": True,
    },
    "oai": {
        "base_url": None,  # falls back to ERIDU_OAI_BASE_URL
        "env_vars": ("ERIDU_OAI_API_KEY",),
        "key_name": "oai",
        "max_tokens_field": "max_tokens",
        "effort_mode": None,
        "key_optional": True,
    },
}

PROBE_SYSTEM = 'Reply with the JSON object {"actions": []} and nothing else.'


def load_keys_file(path: Path | None = None) -> dict[str, str]:
    """Read `~/.eridu/keys.json` if present. Never raises on missing file."""
    p = path or KEYS_FILE
    if not p.exists():
        return {}
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return {str(k).lower(): str(v).strip() for k, v in data.items() if isinstance(v, str) and v.strip()}
    except (OSError, ValueError):
        pass
    return {}


def resolve_api_key(provider: str, *, keys_path: Path | None = None) -> str:
    """Resolve an API key from environment variables first, then `~/.eridu/keys.json`."""
    cfg = PROVIDER_CONFIGS.get(provider, {})
    for env_var in cfg.get("env_vars", ()):
        val = (os.environ.get(env_var) or "").strip()
        if val:
            return val
    file_keys = load_keys_file(keys_path)
    return file_keys.get(cfg.get("key_name", provider), "")


def available_key_providers(*, keys_path: Path | None = None) -> dict[str, bool]:
    """Boolean presence map only - NEVER returns secret values."""
    return {
        name: bool(resolve_api_key(name, keys_path=keys_path))
        for name in ("openai", "anthropic", "gemini", "openrouter", "oai")
    }


def estimate_max_wakes(seats_count: int, days: int) -> dict[str, int]:
    """Return cost/wake ceiling disclosure before paid runs (Spec Section 3.5)."""
    nominal = int(seats_count) * int(days)
    worst_with_retries = nominal * RN.MAX_ATTEMPTS
    return {
        "seats": int(seats_count),
        "days": int(days),
        "nominal_max_wakes": nominal,
        "worst_case_attempts": worst_with_retries,
    }


class ProviderHTTP(L.OpenAIHTTP):
    """Per-provider subclass of frozen `eridu.llm.OpenAIHTTP`.

    Supports `max_completion_tokens` (OpenAI reasoning models), native Anthropic `/v1/messages`,
    Gemini OpenAI-compat, OpenRouter, and Ollama while keeping `isinstance(..., OpenAIHTTP)` True
    so `transport.backend_name()` and `expected_payload("openai", ...)` remain 100% canonical.
    """

    def __init__(
        self,
        provider: str,
        model_id: str,
        *,
        timeout: int = 600,
        effort: str | None = None,
        base_url: str | None = None,
        api_key: str | None = None,
        max_tokens: int | None = None,
        effort_mode: str | None = None,
        max_tokens_field: str | None = None,
    ):
        cfg = PROVIDER_CONFIGS.get(provider, PROVIDER_CONFIGS["oai"])
        resolved_base = base_url or cfg.get("base_url") or L._oai_base_url()
        resolved_key = api_key if api_key is not None else resolve_api_key(provider)
        resolved_effort_mode = effort_mode if effort_mode is not None else cfg.get("effort_mode")
        super().__init__(
            model_id,
            timeout=timeout,
            effort=effort,
            base_url=resolved_base,
            api_key=resolved_key,
            max_tokens=max_tokens,
            effort_mode=resolved_effort_mode,
        )
        self.byok_provider = provider
        self.model = f"{provider}:{model_id}" if provider != "oai" else f"oai:{model_id}"
        self.max_tokens_field = max_tokens_field or cfg.get("max_tokens_field") or "max_tokens"
        self.native_anthropic = bool(cfg.get("native_anthropic", False))
        # OpenRouter routing only applies when actually targeting openrouter
        if provider != "openrouter":
            self.provider = []

    def request_body(self, text: str) -> dict[str, Any]:
        body: dict[str, Any] = {
            "model": self.model_id,
            "messages": [{"role": "user", "content": text}],
            self.max_tokens_field: self.max_tokens,
        }
        if self.effort and self.effort_mode == "reasoning_effort":
            body["reasoning_effort"] = self.effort
        if self.byok_provider == "openrouter":
            body["usage"] = {"include": True}
            if self.provider:
                body["provider"] = {"order": self.provider, "allow_fallbacks": False}
        return body

    def _call_once(self, text: str, keys=None):
        if not self.native_anthropic:
            return super()._call_once(text, keys)
        return self._call_anthropic_once(text, keys)

    def _call_anthropic_once(self, text: str, keys=None):
        t0 = time.time()
        url = f"{self.base_url}/messages"
        payload: dict[str, Any] = {
            "model": self.model_id,
            "max_tokens": min(self.max_tokens, 8192),
            "messages": [{"role": "user", "content": text}],
        }
        headers = {
            "Accept": "application/json",
            "Content-Type": "application/json",
            "anthropic-version": "2023-06-01",
        }
        if self._api_key:
            headers["x-api-key"] = self._api_key
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(url, data=data, headers=headers, method="POST")
        try:
            with L._OAI_OPENER.open(req, timeout=self.timeout) as resp:
                status = getattr(resp, "status", None) or resp.getcode() or 200
                raw_body = resp.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            seconds = round(time.time() - t0, 1)
            return None, {
                "seconds": seconds,
                "returncode": int(e.code),
                "retries": 0,
                **L.model_meta(self.model),
                "error": f"HTTP {int(e.code)}",
                "sent": text,
            }
        except TimeoutError:
            seconds = round(time.time() - t0, 1)
            return None, {
                "seconds": seconds,
                "returncode": None,
                "retries": 0,
                **L.model_meta(self.model),
                "timed_out": True,
                "error": f"anthropic request timed out after {self.timeout} s",
                "sent": text,
            }
        except Exception as e:
            seconds = round(time.time() - t0, 1)
            detail = L._redact_secret(str(e), self._api_key)
            return None, {
                "seconds": seconds,
                "returncode": None,
                "retries": 0,
                **L.model_meta(self.model),
                "error": f"anthropic request failed: {detail[:300]}",
                "sent": text,
            }

        seconds = round(time.time() - t0, 1)
        rc = 0 if status == 200 else int(status)
        meta: dict[str, Any] = {"seconds": seconds, "returncode": rc, "retries": 0, "sent": text}
        try:
            env = json.loads(raw_body)
        except ValueError:
            meta.update(L.model_meta(self.model))
            return None, {**meta, "error": "anthropic response was not JSON"}
        resp_model = env.get("model") if isinstance(env, dict) else None
        found = [resp_model] if isinstance(resp_model, str) and resp_model else []
        meta.update(L.model_meta(self.model, found=found))
        if not found:
            return None, {**meta, "error": "anthropic response named no model"}
        u = env.get("usage") if isinstance(env.get("usage"), dict) else {}
        if u:
            meta["usage"] = {
                k: v
                for k, v in (
                    ("input_tokens", u.get("input_tokens")),
                    ("output_tokens", u.get("output_tokens")),
                    ("cache_read_input_tokens", u.get("cache_read_input_tokens")),
                    ("cache_creation_input_tokens", u.get("cache_creation_input_tokens")),
                )
                if isinstance(v, int) and not isinstance(v, bool)
            }
        blocks = env.get("content") if isinstance(env.get("content"), list) else []
        tool_uses = [b.get("name", "tool") for b in blocks if isinstance(b, dict) and b.get("type") == "tool_use"]
        if tool_uses:
            meta["tool_events"] = tool_uses
            return None, meta
        content = "".join(
            b.get("text", "") for b in blocks if isinstance(b, dict) and b.get("type") == "text"
        ).strip()
        if not content:
            return None, {**meta, "error": "anthropic: empty reply"}
        if self.keep_raw and rc == 0:
            meta["raw_full"] = L.scrub(content)
        reply, parsed_meta = L._parse(content, meta, keys)
        parsed_meta["sent"] = text
        return reply, parsed_meta


def make_bot_backend(kind: str, seat: str, preset: str = "castle") -> B.Bot:
    k = kind.lower().strip()
    if k == "builder":
        return B.Builder(seat)
    if k == "idle":
        return B.Idle(seat)
    if preset == "castle":
        return B.StewardCastle(seat)
    if preset == "machines":
        return B.StewardMachine(seat)
    return B.Steward(seat)


def make_live_backend(spec: str, seat: str, *, preset: str = "castle", effort: str | None = None) -> Any:
    """Resolve a seat backend spec (`bot:steward`, `openai:gpt-5`, `anthropic:...`, `gemini:...`,
    `openrouter:...`, `ollama:...`, `oai:...`, or subscription model name)."""
    raw = (spec or "").strip()
    if raw.startswith("bot:") or raw in ("bot", "steward", "builder", "idle"):
        kind = raw.split(":", 1)[1] if ":" in raw else ("steward" if raw == "bot" else raw)
        return make_bot_backend(kind, seat, preset=preset)

    base, own_effort = L.split_effort(raw)
    eff = own_effort or effort
    if ":" in base:
        prefix, model_id = base.split(":", 1)
        p = prefix.lower().strip()
        if p in PROVIDER_CONFIGS:
            key = resolve_api_key(p)
            if not key and not PROVIDER_CONFIGS[p].get("key_optional"):
                env_hint = " or ".join(PROVIDER_CONFIGS[p]["env_vars"])
                raise ValueError(f"missing API key for provider {p!r}; set {env_hint} or add {p!r} to {KEYS_FILE}")
            backend = ProviderHTTP(p, model_id, effort=eff, api_key=key)
            backend.keep_raw = True
            backend.internal_retries = False
            return backend

    backend = L.make_backend(raw, effort=eff)
    backend.keep_raw = True
    backend.internal_retries = False
    return backend


def preflight_provider_http(backend: ProviderHTTP, timeout: int = 60) -> tuple[list[str], str | None]:
    """Per-provider preflight for mixed BYOK setups (does not depend on one global env var)."""
    if not backend._api_key and not PROVIDER_CONFIGS.get(backend.byok_provider, {}).get("key_optional"):
        return [], f"{backend.model}: missing API key for {backend.byok_provider}"
    reply, meta = backend._call_once(
        f"{L.NO_TOOLS}\n\n# GAME RULES\n{PROBE_SYSTEM}\n\n# THIS WAKE\nConnection check.{L.JSON_ONLY}"
    )
    if meta.get("error"):
        return [], f"{backend.model}: preflight failed ({meta['error']})"
    if meta.get("tool_events"):
        return [], f"{backend.model}: preflight call attempted tool use"
    ids = meta.get("model_ids") or []
    if not ids:
        return [], f"{backend.model}: provider echoed no model name"
    usage = meta.get("usage") or {}
    in_tok = usage.get("input_tokens")
    if isinstance(in_tok, int) and in_tok > L.OAI_CONTEXT_LIMIT * 2:
        return [], f"{backend.model}: unexpected hidden prompt context ({in_tok} tokens)"
    return list(ids), None


def preflight_backend(backend: Any) -> str | None:
    """Run provider preflight for a single live backend. Returns readable error or None."""
    if TR.backend_name(backend) == "mock":
        return None
    if isinstance(backend, ProviderHTTP):
        _, err = preflight_provider_http(backend)
        return err
    return TR.preflight(backend)


def probe_backend(backend: Any) -> tuple[tuple[str, ...], str]:
    """Pin a backend's resolved model ID through `eridu.transport.send`."""
    if TR.backend_name(backend) == "mock":
        return ("bot",), "requested"
    receipt, _ = TR.send(backend, PROBE_SYSTEM, TR.Wake("probe", 0, "Connection check before the game.", {}))
    if not (receipt.transport == "ok" and receipt.wake_intact):
        raise RuntimeError(f"probe failed for {getattr(backend, 'model', 'backend')}: {receipt.transport} {receipt.error}")
    return RN.identity(asdict(receipt))
