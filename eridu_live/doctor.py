"""Environment and provider readiness diagnostics (`python -m eridu_live doctor --json`)."""

from __future__ import annotations

import json
from pathlib import Path
import shutil
import sys
from typing import Any

from eridu import llm as L
from eridu import runner as RN

from . import PRESETS, __version__
from .backends import KEYS_FILE, available_key_providers

CANONICAL_CASTLE_FINGERPRINT = "bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350"
REPO_ROOT = Path(__file__).resolve().parent.parent


def _check_tiktoken() -> dict[str, Any]:
    try:
        import tiktoken

        ver = getattr(tiktoken, "__version__", "unknown")
        ok = ver == "0.14.0"
        return {
            "ok": ok,
            "version": ver,
            "fix": None if ok else "pip install tiktoken==0.14.0",
        }
    except ImportError:
        return {"ok": False, "version": None, "fix": "pip install tiktoken==0.14.0"}


def _check_orjson() -> dict[str, Any]:
    try:
        import orjson  # noqa: F401

        return {"installed": True}
    except ImportError:
        return {"installed": False, "fix": "Optional fast JSON export: pip install orjson"}


def _check_subscriptions() -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}

    claude_exe = shutil.which("claude")
    out["claude"] = {
        "installed": bool(claude_exe),
        "ready": bool(claude_exe),
        "fix": None if claude_exe else "Install Claude Code CLI and run `claude login`",
    }

    codex_exe = shutil.which("codex")
    codex_prob = L.codex_home_problem()
    out["codex"] = {
        "installed": bool(codex_exe),
        "ready": bool(codex_exe) and codex_prob is None,
        "issue": codex_prob,
        "fix": (
            "Install Codex CLI"
            if not codex_exe
            else f'CODEX_HOME="{L.CODEX_HOME_ISOLATED}" codex login'
            if codex_prob
            else None
        ),
    }

    agy_exe = shutil.which("agy")
    out["agy"] = {
        "installed": bool(agy_exe),
        "ready": bool(agy_exe),
        "fix": None if agy_exe else "Install Antigravity CLI (`agy`) and sign in",
    }

    grok_exe = shutil.which("grok")
    grok_prob = L.grok_home_problem()
    out["grok"] = {
        "installed": bool(grok_exe),
        "ready": bool(grok_exe) and grok_prob is None,
        "issue": grok_prob,
        "fix": (
            "Install Grok CLI"
            if not grok_exe
            else f'Copy ~/.grok/auth.json into "{L.GROK_HOME_ISOLATED}"'
            if grok_prob
            else None
        ),
    }
    return out


def run_doctor() -> dict[str, Any]:
    tik = _check_tiktoken()
    castle_fp = RN.fingerprint(PRESETS["castle"])
    fp_ok = castle_fp == CANONICAL_CASTLE_FINGERPRINT
    subs = _check_subscriptions()
    keys = available_key_providers()
    viewer_dist = REPO_ROOT / "viewer" / "dist" / "index.html"

    act2_ok = False
    try:
        from tools.engines import act2_api  # noqa: F401

        act2_ok = True
    except Exception:
        act2_ok = False

    issues: list[str] = []
    if not tik["ok"]:
        issues.append(f"tiktoken mismatch ({tik['version']}): run `{tik['fix']}`")
    if not fp_ok:
        issues.append(
            f"castle fingerprint mismatch ({castle_fp[:12]} != {CANONICAL_CASTLE_FINGERPRINT[:12]}): "
            "check python version and tiktoken==0.14.0"
        )
    if not viewer_dist.exists():
        issues.append("viewer/dist not built: run `cd viewer && npm run build` (or launch with `--dev`)")

    return {
        "ok": tik["ok"] and fp_ok and act2_ok,
        "python": sys.version.split()[0],
        "tiktoken": tik,
        "castle_fingerprint": castle_fp,
        "castle_fingerprint_canonical": fp_ok,
        "orjson": _check_orjson(),
        "viewer_dist_built": viewer_dist.exists(),
        "act2_engine_ready": act2_ok,
        "subscriptions": subs,
        "api_keys_configured": keys,
        "keys_file": str(KEYS_FILE),
        "demo_ready": tik["ok"] and fp_ok,
        "issues": issues,
    }


def format_doctor_text(report: dict[str, Any]) -> str:
    lines = [
        f"Project ERiDU v{__version__} Doctor: {'READY' if report['ok'] else 'NEEDS ATTENTION'}",
        f"  Python:            {report['python']}",
        f"  tiktoken:          {report['tiktoken']['version']} ({'ok' if report['tiktoken']['ok'] else 'MISMATCH'})",
        f"  Castle fingerprint:{' '}{report['castle_fingerprint'][:16]}... ({'canonical' if report['castle_fingerprint_canonical'] else 'MISMATCH'})",
        f"  Viewer dist:       {'built' if report['viewer_dist_built'] else 'missing (build or use --dev)'}",
        f"  Act II engine:     {'ready' if report['act2_engine_ready'] else 'missing'}",
        "  Subscriptions:",
    ]
    for name, info in report["subscriptions"].items():
        status = "ready" if info["ready"] else ("not installed" if not info["installed"] else "needs setup")
        fix = f" -> {info['fix']}" if info.get("fix") else ""
        lines.append(f"    - {name}: {status}{fix}")
    configured_keys = [k for k, v in report["api_keys_configured"].items() if v]
    lines.append(f"  BYOK API keys:     {', '.join(configured_keys) if configured_keys else 'none configured'}")
    if report["issues"]:
        lines.append("  Fixes:")
        for iss in report["issues"]:
            lines.append(f"    * {iss}")
    return "\n".join(lines)


def doctor_json() -> str:
    return json.dumps(run_doctor(), indent=2, sort_keys=True)
