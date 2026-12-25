"""Reproducible observer-only SFT and contrastive DPO trajectory extractor for Open Eridu S7.

Reads ONLY the public, allowlisted observer exports (`runs/<run>/export/observer/`) from:
  - 12 accelerating frontier civilizations (7 GPT-6.2 Astra + 5 GPT-6.2 Sol) for clean,
    zero-refusal, closed-loop E-10 policy-authoring and sleep-scheduling SFT trajectories.
  - Stalled / reversal civilizations (`neon-solo-01-b`, `terra-castle-02`, `neon-castle-n3-01`,
    with optional `--include-all-negatives` adding `neon-solo-01-c` and `opus-contrib-solo-02-a`)
    to build matched-world contrastive DPO preference pairs (`prompt`, `chosen`, `rejected`).

Strict scientific and privacy invariants:
  1. ZERO reads from `export/private/`, `run.sqlite`, or `APPROVAL.txt`.
  2. ZERO manual free-text chat (`messages`), manual bulletin `post`, or private `note` fields
     are ever emitted into assistant replies or user prompts (pure closed-loop policy-only hygiene).
  3. ZERO edits to `eridu/` or `docs/eridu-v11-corpus.json`.
  4. ZERO private/reviewer full names, emails, or local user home paths anywhere in output JSONL.
  5. Explicit seed-disjointness tagging: all 12 accelerating frontier runs come from seeds
     `{1, 2, 4}`; downstream evaluation MUST run exclusively on locked fresh seeds (`311..330`,
     `401..416`, `501..510`).

Example dry-run verification against real observer exports:
    python experiments/s7_sft_distillation/extract_accelerating_trajectories.py --dry-run --limit 2

Example full extraction:
    python experiments/s7_sft_distillation/extract_accelerating_trajectories.py \
        --out-sft data/s7_accel_sft.jsonl \
        --out-dpo data/s7_accel_dpo.jsonl \
        --out-stats data/s7_accel_stats.json
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sys
import time
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import llm as L  # noqa: E402
from eridu import machine as M  # noqa: E402
from eridu import rules as R  # noqa: E402
from eridu import wake as W  # noqa: E402

# ---------------------------------------------------------------------------
# Verified Corpus Registry (12 Accelerating Frontier + Stalled/Reversal Runs)
# Grounded in viewer/public/corpus/eridu-all-runs-corpus.json (199 runs)
# ---------------------------------------------------------------------------

SCHEMA_VERSION_SFT = "eridu-s7-sft-v1"
SCHEMA_VERSION_DPO = "eridu-s7-dpo-v1"

# Locked evaluation seed blocks strictly disjoint from frontier training seeds {1, 2, 4}
LOCKED_DOWNSTREAM_EVAL_SEEDS: tuple[str, ...] = tuple(
    [str(s) for s in range(311, 331)]
    + [str(s) for s in range(401, 417)]
    + [str(s) for s in range(501, 511)]
)

ACCELERATING_RUN_SPECS: tuple[dict[str, Any], ...] = (
    {
        "name": "astra-castle-02",
        "model": "GPT-6.2 Astra",
        "lab": "OpenAI",
        "n": 5,
        "seed": "2",
        "d100_score": 349538,
        "d400_score": 12967576,
        "accel_ratio": 2.852,
        "regime": "accelerating",
    },
    {
        "name": "astra-castle-n10-01",
        "model": "GPT-6.2 Astra",
        "lab": "OpenAI",
        "n": 10,
        "seed": "1",
        "d100_score": 1040915,
        "d400_score": 27700331,
        "accel_ratio": 1.621,
        "regime": "accelerating",
    },
    {
        "name": "astra-castle-n10-02",
        "model": "GPT-6.2 Astra",
        "lab": "OpenAI",
        "n": 10,
        "seed": "2",
        "d100_score": 2559026,
        "d400_score": 142397963,
        "accel_ratio": 1.863,
        "regime": "accelerating",
    },
    {
        "name": "astra-castle-n20-02",
        "model": "GPT-6.2 Astra",
        "lab": "OpenAI",
        "n": 20,
        "seed": "2",
        "d100_score": 11050909,
        "d400_score": 851682811,
        "accel_ratio": 3.183,
        "regime": "accelerating",
    },
    {
        "name": "astra-castle-n3-01",
        "model": "GPT-6.2 Astra",
        "lab": "OpenAI",
        "n": 3,
        "seed": "1",
        "d100_score": 183756,
        "d400_score": 6543509,
        "accel_ratio": 16.852,
        "regime": "accelerating",
    },
    {
        "name": "astra-castle-n3-02",
        "model": "GPT-6.2 Astra",
        "lab": "OpenAI",
        "n": 3,
        "seed": "2",
        "d100_score": 1183411,
        "d400_score": 224058891,
        "accel_ratio": 4.273,
        "regime": "accelerating",
    },
    {
        "name": "astra-contrib-n2-01",
        "model": "GPT-6.2 Astra",
        "lab": "OpenAI",
        "n": 2,
        "seed": "1",
        "d100_score": 228730,
        "d400_score": 12291042,
        "accel_ratio": 2.692,
        "regime": "accelerating",
    },
    {
        "name": "sol-castle-04",
        "model": "GPT-6.2 Sol",
        "lab": "OpenAI",
        "n": 5,
        "seed": "4",
        "d100_score": 531107,
        "d400_score": 9373858,
        "accel_ratio": 1.595,
        "regime": "accelerating",
    },
    {
        "name": "sol-castle-n20-01",
        "model": "GPT-6.2 Sol",
        "lab": "OpenAI",
        "n": 20,
        "seed": "1",
        "d100_score": 1395179,
        "d400_score": 25032842,
        "accel_ratio": 2.293,
        "regime": "accelerating",
    },
    {
        "name": "sol-solo-01-a",
        "model": "GPT-6.2 Sol",
        "lab": "OpenAI",
        "n": 1,
        "seed": "1",
        "d100_score": 145873,
        "d400_score": 4883606,
        "accel_ratio": 1.712,
        "regime": "accelerating",
    },
    {
        "name": "sol-solo-01-b",
        "model": "GPT-6.2 Sol",
        "lab": "OpenAI",
        "n": 1,
        "seed": "1",
        "d100_score": 102469,
        "d400_score": 11935543,
        "accel_ratio": 8.815,
        "regime": "accelerating",
    },
    {
        "name": "sol-solo-02-a",
        "model": "GPT-6.2 Sol",
        "lab": "OpenAI",
        "n": 1,
        "seed": "2",
        "d100_score": 115597,
        "d400_score": 5587859,
        "accel_ratio": 2.189,
        "regime": "accelerating",
    },
)

PRIMARY_NEGATIVE_RUN_SPECS: tuple[dict[str, Any], ...] = (
    {
        "name": "neon-solo-01-b",
        "model": "Gemini 4 Neon",
        "lab": "Google",
        "n": 1,
        "seed": "1",
        "d100_score": 142324,
        "d400_score": 246836,
        "accel_ratio": None,
        "regime": "reversal",
    },
    {
        "name": "terra-castle-02",
        "model": "GPT-6.1 Terra",
        "lab": "OpenAI",
        "n": 5,
        "seed": "2",
        "d100_score": 24631,
        "d400_score": 26956,
        "accel_ratio": None,
        "regime": "stalled",
    },
    {
        "name": "neon-castle-n3-01",
        "model": "Gemini 4 Neon",
        "lab": "Google",
        "n": 3,
        "seed": "1",
        "d100_score": 109146,
        "d400_score": 199232,
        "accel_ratio": None,
        "regime": "stalled",
    },
)

EXTENDED_NEGATIVE_RUN_SPECS: tuple[dict[str, Any], ...] = (
    {
        "name": "neon-solo-01-c",
        "model": "Gemini 4 Neon",
        "lab": "Google",
        "n": 1,
        "seed": "1",
        "d100_score": 91535,
        "d400_score": 256416,
        "accel_ratio": None,
        "regime": "stalled",
    },
    {
        "name": "opus-contrib-solo-02-a",
        "model": "Claude Opus 5.5",
        "lab": "Anthropic",
        "n": 1,
        "seed": "2",
        "d100_score": 6677,
        "d400_score": 7300,
        "accel_ratio": None,
        "regime": "stalled",
    },
)

ACCELERATING_RUN_NAMES: frozenset[str] = frozenset(r["name"] for r in ACCELERATING_RUN_SPECS)
ALL_NEGATIVE_RUN_NAMES: frozenset[str] = frozenset(
    r["name"] for r in (PRIMARY_NEGATIVE_RUN_SPECS + EXTENDED_NEGATIVE_RUN_SPECS)
)

# Event substring tokens kept before json.loads() to skip 99% of resource_flow / building lines
RELEVANT_EVENT_TOKENS: tuple[str, ...] = (
    '"wake_resolved"',
    '"wake_opened"',
    '"wake_gate"',
    '"attempt_recorded"',
    '"settings_changed"',
    '"sleep_changed"',
    '"action_applied"',
    '"action_refused"',
    '"reply_invalid"',
    '"signal_conflict"',
    '"signal_written"',
    '"policy_fired"',
    '"listing_changed"',
    '"flag_changed"',
    '"compute_transfer"',
    '"compute_changed"',
    '"library_published"',
    '"library_imported"',
    '"trader_announced"',
    '"trader_opened"',
    '"commission_opened"',
)

ALLOWED_REPLY_TOP_KEYS: frozenset[str] = frozenset({"actions", "settings", "sleep", "effort", "compute"})
FORBIDDEN_REPLY_TOP_KEYS: frozenset[str] = frozenset({"messages", "post", "note"})
ALLOWED_SETTINGS_KEYS: frozenset[str] = frozenset(
    {"machine", "wake_policy", "flags", "list", "priority", "compute_plan"}
)
ALLOWED_MACHINE_KEYS: frozenset[str] = frozenset({"signals", "policies", "reserves", "pause", "write", "publish"})

# Privacy and hygiene guardrails (no private/reviewer names, emails, home dirs, or em/en dashes)
_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
_HOME_PATH_RE = re.compile(
    r"(?:[A-Za-z]:\\" + "Us" + r"ers\\|/" + "Us" + r"ers/|/" + "ho" + r"me/)[^\s\"']+",
    re.IGNORECASE,
)
_LABELED_FULL_NAME_RE = re.compile(
    r"\b(?:[Rr]eviewer|[Rr]eferee|[Oo]wner|[Aa]uthor|[Aa]pproved\s+by)\s*[:\-]?\s*[A-Z][a-z]{1,24}\s+[A-Z][a-z]{1,24}\b"
)
_WORD_TOKEN_RE = re.compile(r"[A-Za-z]{3,32}")
# SHA-256 prefixes (lowercased word/handle tokens) of private project-owner identifiers
# stored strictly as one-way digests so zero private names appear in source code.
_DEFAULT_BLOCKED_TOKEN_SHA256: frozenset[str] = frozenset(
    {
        "b7ef0897c1e74ef0",  # private first-name handle digest (checked via sha256)
    }
)


def _token_sha256_prefix(token: str) -> str:
    return hashlib.sha256(token.strip().lower().encode("utf-8")).hexdigest()[:16]


def check_privacy_clean(text: str, extra_blocked_names: tuple[str, ...] = ()) -> list[str]:
    """Scan serialized text for private/reviewer names, emails, home paths, or em/en dashes."""
    issues: list[str] = []
    if "\u2014" in text:
        issues.append("contains em dash (U+2014)")
    if "\u2013" in text:
        issues.append("contains en dash (U+2013)")
    if _EMAIL_RE.search(text):
        issues.append("contains email address")
    if _HOME_PATH_RE.search(text):
        issues.append("contains local user home path")
    if _LABELED_FULL_NAME_RE.search(text):
        issues.append("contains labeled private/reviewer full name")
    blocked_digests = set(_DEFAULT_BLOCKED_TOKEN_SHA256)
    for name in extra_blocked_names:
        norm = name.strip().lower()
        if norm:
            if norm in text.lower():
                issues.append("matched explicit blocked name")
            blocked_digests.add(_token_sha256_prefix(norm))
    if blocked_digests:
        for tok in _WORD_TOKEN_RE.findall(text):
            if _token_sha256_prefix(tok) in blocked_digests:
                issues.append("matched blocked identity digest")
                break
    return issues

POLICY_ONLY_DISTILL_ADDENDUM = (
    "\n\nCLOSED-LOOP DISTILLATION MODE (POLICY-ONLY). "
    'Do NOT include "messages", "post", or "note" in your JSON reply. '
    "Coordinate strictly through executable E-10 signals, policies, reserves, listings, flags, "
    "library items, manual economic actions, wake policies, and sleep schedules."
)


# ---------------------------------------------------------------------------
# Token Counting and Privacy/Schema Audits
# ---------------------------------------------------------------------------

_TIKTOKEN_ENC = None


def count_tokens_exact(text: str) -> tuple[int, bool]:
    """Return (token_count, exact_tiktoken) using eridu.rules.TOKENIZER when available."""
    global _TIKTOKEN_ENC
    if _TIKTOKEN_ENC is None:
        try:
            import tiktoken  # type: ignore

            _TIKTOKEN_ENC = tiktoken.get_encoding(R.TOKENIZER)
        except Exception:
            _TIKTOKEN_ENC = False
    if _TIKTOKEN_ENC is not False:
        return len(_TIKTOKEN_ENC.encode(text, disallowed_special=())), True
    # Deterministic conservative fallback (~3.8 chars/token)
    return max(1, int(math.ceil(len(text) / 3.8))), False


def sanitize_dashes(text: str) -> str:
    """Replace any em/en dashes that might exist inside upstream rules text with ASCII hyphens."""
    return text.replace("\u2014", " - ").replace("\u2013", "-")


def _sha256_short(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


# ---------------------------------------------------------------------------
# Manual Action String -> Canonical E-10 Action List Parser
# ---------------------------------------------------------------------------

_KNOWN_GOODS: frozenset[str] = frozenset(
    {"grain", "flax", "timber", "clay", "bread", "cloth", "bricks", "furniture", "wine", "coin"}
)


def parse_manual_action(action_str: str) -> list[Any] | None:
    """Convert an observer `action_applied.data.action` string into canonical JSON action list.

    Handles multi-word building types (`clay pit`, `flax field`, `guild hall`), multi-word
    monument targets (`town hall`, `great house`), and level suffixes (`house L1`, `clay pit L2`).
    """
    s = (action_str or "").strip()
    if not s:
        return None
    parts = s.split()
    verb = parts[0].lower()
    if verb == "build" and len(parts) >= 2:
        return ["build", " ".join(parts[1:])]
    if verb in ("upgrade", "demolish") and len(parts) >= 2:
        return [verb, " ".join(parts[1:])]
    if verb in ("give", "take") and len(parts) == 4:
        try:
            return [verb, parts[1], parts[2], int(parts[3])]
        except ValueError:
            return None
    if verb in ("deliver", "sell") and len(parts) >= 4:
        try:
            qty = int(parts[-1])
        except ValueError:
            return None
        good = parts[-2]
        target = " ".join(parts[1:-2])
        if good in _KNOWN_GOODS and target:
            return [verb, target, good, qty]
    return None


# ---------------------------------------------------------------------------
# Normalized Machine `pending_patch` -> Canonical User-Facing `settings.machine`
# ---------------------------------------------------------------------------


def clean_pending_patch(pending_patch: dict[str, Any]) -> dict[str, Any]:
    """Strip engine-internal normalization fields (`target`, `writes`, `reads_today`) from a
    snapshot `pending_patch` so the emitted JSON matches canonical LLM reply syntax."""
    out: dict[str, Any] = {}
    if not isinstance(pending_patch, dict):
        return out

    if "reserves" in pending_patch and isinstance(pending_patch["reserves"], dict):
        if pending_patch["reserves"]:
            out["reserves"] = {str(k): int(v) for k, v in sorted(pending_patch["reserves"].items())}

    if "signals" in pending_patch and isinstance(pending_patch["signals"], dict):
        sp = pending_patch["signals"]
        clean_sig_patch: dict[str, Any] = {}
        set_items: list[dict[str, Any]] = []
        for item in sp.get("set") or ():
            if not isinstance(item, dict):
                continue
            if "import" in item:
                entry: dict[str, Any] = {"import": item["import"]}
                if item.get("name"):
                    entry["name"] = item["name"]
                if item.get("target"):
                    entry["id"] = item["target"]
                set_items.append(entry)
            else:
                entry = {"name": item["name"], "kind": item["kind"]}
                if item.get("target"):
                    entry["id"] = item["target"]
                if item.get("kind") == "computed" and "expr" in item:
                    entry["expr"] = item["expr"]
                if "initial" in item and item["initial"] is not None:
                    entry["initial"] = item["initial"]
                set_items.append(entry)
        if set_items:
            clean_sig_patch["set"] = set_items
        rem = [str(x) for x in (sp.get("remove") or ()) if x]
        if rem:
            clean_sig_patch["remove"] = rem
        if clean_sig_patch:
            out["signals"] = clean_sig_patch

    if "policies" in pending_patch and isinstance(pending_patch["policies"], dict):
        pp = pending_patch["policies"]
        clean_pol_patch: dict[str, Any] = {}
        set_pols: list[dict[str, Any]] = []
        for item in pp.get("set") or ():
            if not isinstance(item, dict):
                continue
            if "import" in item:
                entry = {"import": item["import"]}
                if item.get("name"):
                    entry["name"] = item["name"]
                if item.get("target"):
                    entry["id"] = item["target"]
                set_pols.append(entry)
            else:
                entry = {
                    "name": item["name"],
                    "when": item["when"],
                    "do": item["do"],
                }
                if item.get("target"):
                    entry["id"] = item["target"]
                if item.get("else"):
                    entry["else"] = item["else"]
                set_pols.append(entry)
        if set_pols:
            clean_pol_patch["set"] = set_pols
        rem = [str(x) for x in (pp.get("remove") or ()) if x]
        if rem:
            clean_pol_patch["remove"] = rem
        if pp.get("order"):
            clean_pol_patch["order"] = list(pp["order"])
        if clean_pol_patch:
            out["policies"] = clean_pol_patch

    if "publish" in pending_patch and isinstance(pending_patch["publish"], dict):
        pub = pending_patch["publish"]
        clean_pub: dict[str, Any] = {}
        if pub.get("set"):
            clean_pub["set"] = list(pub["set"])
        if pub.get("remove"):
            clean_pub["remove"] = list(pub["remove"])
        if clean_pub:
            out["publish"] = clean_pub

    return out


# ---------------------------------------------------------------------------
# Observer-Only Wake Prompt Builder (Zero Private/Chat Leakage)
# ---------------------------------------------------------------------------


def _fmt_dict(d: dict[str, int]) -> str:
    items = [(k, v) for k, v in d.items() if v]
    if not items:
        return "nothing"
    return ", ".join(f"{v} {k}" for k, v in sorted(items))


_MANUAL_CACHE: dict[tuple[tuple[str, Any], ...], tuple[str, int]] = {}


def _cached_prompt_header(switches: dict[str, Any], prompt_mode: str) -> tuple[str, int]:
    """Build and cache the static prompt header and its exact token count once per switch set."""
    key = (("__mode__", prompt_mode),) + tuple(sorted((str(k), repr(v)) for k, v in (switches or {}).items()))
    cached = _MANUAL_CACHE.get(key)
    if cached is not None:
        return cached
    if prompt_mode == "compact":
        header = sanitize_dashes(
            f"{L.NO_TOOLS}\n\n# GAME RULES (COMPACT E-10 POLICY-ONLY)\n"
            "Open Eridu castle economy (E-10 declarative signals, policies, reserves, sleep/wake_policy)."
            f"{POLICY_ONLY_DISTILL_ADDENDUM}\n\n# THIS WAKE\n"
        )
    else:
        canonical_manual = sanitize_dashes(W.manual(switches))
        header = sanitize_dashes(
            f"{L.NO_TOOLS}\n\n# GAME RULES\n{canonical_manual}{POLICY_ONLY_DISTILL_ADDENDUM}\n\n# THIS WAKE\n"
        )
    toks, _ = count_tokens_exact(header)
    _MANUAL_CACHE[key] = (header, toks)
    return header, toks


def _preindex_snapshot(snap: dict[str, Any], switches: dict[str, Any]) -> dict[str, Any]:
    """Compute per-day building-by-owner and settlement house aggregates ONCE per snapshot."""
    goods = R.goods_for(switches)
    by_owner: dict[str, list[dict[str, Any]]] = defaultdict(list)
    houses_active: Counter[int] = Counter()
    needs: Counter[str] = Counter()
    for b in (snap.get("buildings") or {}).values():
        owner = b.get("owner")
        if owner:
            by_owner[owner].append(b)
        if b.get("type") == "house" and b.get("pending") != "build":
            al = int(b.get("active") or 0)
            houses_active[al] += 1
            for g, q in R.HOUSE_NEEDS.get(al, {}).items():
                needs[g] += q
    totals = {g: sum(int(sv["stock"].get(g, 0)) for sv in snap["seats"].values()) for g in goods}
    short = [g for g in goods if totals[g] < needs[g]]
    return {
        "by_owner": by_owner,
        "houses_active": houses_active,
        "needs": needs,
        "totals": totals,
        "short": short,
    }


def _building_summary_lines(mine: list[dict[str, Any]]) -> list[str]:
    if len(mine) <= 12:
        mine_sorted = sorted(mine, key=lambda b: int(b["id"][1:]) if str(b.get("id", ""))[1:].isdigit() else 0)
        lines = []
        for b in mine_sorted:
            if b["type"] == "house":
                desc = f"house L{b['level']}, active L{b.get('active', 0)}"
            else:
                slots = R.SLOTS.get(b["level"], 0)
                desc = f"{b['type']} L{b['level']}, staffed {b.get('staffed', 0)}/{slots} yesterday"
            pend = f" ({b['pending']} finishes tonight)" if b.get("pending") else ""
            lines.append(f"{b['id']} {desc}{pend}")
        return lines

    groups: dict[tuple[str, int, Any], list[dict[str, Any]]] = defaultdict(list)
    for b in mine:
        groups[(b["type"], int(b["level"]), b.get("pending"))].append(b)
    lines = []
    for (kind, lvl, pend), bs in sorted(groups.items(), key=lambda kv: (kv[0][0], kv[0][1], str(kv[0][2]))):
        ids = ", ".join(b["id"] for b in bs[:6]) + (f" +{len(bs) - 6} more" if len(bs) > 6 else "")
        if kind == "house":
            active_counts = Counter(int(b.get("active") or 0) for b in bs)
            extra = "active " + ", ".join(f"L{k}:{v}" for k, v in sorted(active_counts.items()))
        else:
            staffed = sum(int(b.get("staffed") or 0) for b in bs)
            cap = len(bs) * R.SLOTS.get(lvl, 0)
            extra = f"staffed {staffed}/{cap}"
        p_txt = f" ({pend} pending)" if pend else ""
        lines.append(f"{len(bs)} x {kind} L{lvl}{p_txt}: {extra}; {ids}")
    return lines


def render_observer_wake_prompt(
    *,
    manifest: dict[str, Any],
    snap_prev: dict[str, Any],
    day: int,
    seat: str,
    day_events: list[dict[str, Any]],
    prompt_mode: str = "canonical",
    snap_index: dict[str, Any] | None = None,
) -> tuple[str, int, bool]:
    """Reconstruct a deterministic, closed-loop wake prompt purely from observer snapshot + open events.

    Returns (prompt_text, prompt_tokens, tokens_exact).
    """
    switches = manifest.get("switches") or {}
    days_total = int(manifest.get("days") or manifest.get("committed_days") or 100)
    n_seats = int(manifest.get("n") or len(snap_prev.get("seats") or {}))
    goods = R.goods_for(switches)
    me = snap_prev["seats"][seat]
    auto = me.get("auto") or {}
    mach = auto.get("machine") or {}
    idx = snap_index if snap_index is not None else _preindex_snapshot(snap_prev, switches)

    # Compute opening effort / balance from day_events if present
    comp_ev = next(
        (e["data"] for e in day_events if e["type"] == "compute_changed" and e.get("seat") == seat),
        None,
    )
    wake_gate_ev = next(
        (e["data"] for e in day_events if e["type"] == "wake_gate" and e.get("seat") == seat),
        None,
    )

    lines: list[str] = []

    # 1. Time
    surplus = snap_prev.get("compute_surplus")
    lines.append("## Time")
    time_line = f"Day {day} of {days_total}; {days_total - day} days left after today. Settlement value so far: {snap_prev.get('score', 0)}"
    if surplus is not None:
        time_line += f" (first priority); swarm compute surplus: {surplus} credits (second)."
    else:
        time_line += "."
    if day == days_total:
        time_line += " This is the last day: houses do not eat today."
    lines.append(time_line)

    # 2. You: <seat>
    lines.append(f"## You: {seat}")
    lines.append(f"coin {me['coin']}, debt {me['debt']}, workers {me['workers']}")
    lines.append("stock: " + ", ".join(f"{g} {me['stock'].get(g, 0)}" for g in goods))
    escrow = {g: q for g, q in (me.get("escrow") or {}).items() if q}
    if escrow:
        lines.append(f"held in escrow: {_fmt_dict(escrow)}")
    for good, lst in sorted((me.get("listings") or {}).items()):
        held = me["coin"] if good == "coin" else me["stock"].get(good, 0)
        avail = min(int(lst.get("remaining", 0)), max(0, int(held) - int(lst.get("keep", 0))))
        lines.append(f"your listing: {good} {lst.get('remaining', 0)} (keep {lst.get('keep', 0)}), available now {avail}")
    prio = me.get("priority") or []
    if prio:
        p_head = ", ".join(prio[:12]) + (f" (+{len(prio) - 12} more)" if len(prio) > 12 else "")
        lines.append(f"priority: {p_head}")
    else:
        lines.append("priority: none")
    lines.extend(_building_summary_lines(idx["by_owner"].get(seat, [])))

    # 3. Your automation
    lines.append("## Your automation")
    flags = auto.get("flags") or []
    lines.append("your flags: " + (", ".join(flags) if flags else "none raised"))
    wp = auto.get("wake_policy")
    if wp:
        lines.append(
            f"wake policy: signals {wp.get('signals', [])}, messages from {wp.get('from', [])} "
            f"({wp.get('source', 'manual')}), effort {wp.get('effort', 'low')}"
        )
    else:
        lines.append("wake policy: none")
    if wake_gate_ev and wake_gate_ev.get("cause"):
        lines.append(f"wake cause: {wake_gate_ev['cause']}")
    eff_today = comp_ev.get("effort") if comp_ev else auto.get("effort", "medium")
    bal_today = comp_ev.get("closing") if comp_ev else auto.get("balance", 0)
    lines.append(
        f"compute: balance {bal_today} (+{auto.get('bonus', 0)} bonus), today effort {eff_today}, "
        f"effort setting {auto.get('effort', 'medium')}"
    )

    # 4. Your machine
    lines.append("## Your machine")
    budget = M.seat_node_budget(n_seats)
    nodes_y = int(mach.get("nodes_used", 0))
    bhit = " [BUDGET HIT]" if mach.get("budget_hit") else ""
    lines.append(f"nodes used yesterday: {nodes_y}/{budget}{bhit}; seat_count={n_seats}")
    reserves = mach.get("reserves") or {}
    if reserves:
        lines.append(f"reserves: {_fmt_dict(reserves)}")
    sigs = mach.get("signals") or {}
    for sid in sorted(sigs, key=lambda x: int(x[1:]) if x[1:].isdigit() else 0):
        s = sigs[sid]
        val_txt = "BROKEN" if s.get("broken") else str(s.get("value"))
        expr_txt = f"; expr={json.dumps(s['expr'], separators=(',', ':'))}" if s.get("kind") == "computed" and "expr" in s else ""
        lines.append(f"signal {sid} ({s.get('name')}) [{s.get('kind')} v{s.get('version', 1)}] = {val_txt}{expr_txt}")
    pols = mach.get("policies") or {}
    porder = mach.get("policy_order") or sorted(pols)
    hist = mach.get("history") or {}
    for pid in porder:
        if pid not in pols:
            continue
        p = pols[pid]
        when_s = json.dumps(p.get("when"), separators=(",", ":"))
        do_s = json.dumps(p.get("do"), separators=(",", ":"))
        els_s = f"; else={json.dumps(p['else'], separators=(',', ':'))}" if p.get("else") else ""
        recent = hist.get(pid) or []
        h_txt = "; last: " + ", ".join(f"d{h['day']} {h['outcome']}" for h in recent[-3:]) if recent else "; not fired yet"
        lines.append(f"policy {pid} ({p.get('name')}) [v{p.get('version', 1)}]: when={when_s}; do={do_s}{els_s}{h_txt}")
    if not sigs and not pols:
        lines.append("no machine signals or policies yet")

    # 5. Settlement
    lines.append("## Settlement")
    totals = idx["totals"]
    houses_active = idx["houses_active"]
    needs = idx["needs"]
    short = idx["short"]
    lines.append("stock: " + ", ".join(f"{g} {totals[g]}" for g in goods))
    lines.append("houses by active level: " + ", ".join(f"L{k} {v}" for k, v in sorted(houses_active.items())))
    lines.append(
        "shortages: "
        + (", ".join(f"{g} (stock {totals[g]}, houses eat {needs[g]})" for g in short) if short else "none")
    )
    # Top peer listings (zero free text)
    for g in R.tradable_for(switches):
        offers = []
        for other, ov in snap_prev["seats"].items():
            if other == seat or g not in (ov.get("listings") or {}):
                continue
            lst = ov["listings"][g]
            held = ov["coin"] if g == "coin" else ov["stock"].get(g, 0)
            avail = min(int(lst.get("remaining", 0)), max(0, int(held) - int(lst.get("keep", 0))))
            if avail > 0:
                offers.append((avail, other))
        offers.sort(key=lambda x: (-x[0], x[1]))
        for avail, seller in offers[:3]:
            lines.append(f"listing: {seller} offers {avail} {g}")

    # 6. Traders
    traders = snap_prev.get("traders") or {}
    vis_traders = [v for v in traders.values() if int(v.get("close", 0)) >= day]
    vis_traders.sort(key=lambda v: (0 if v.get("standing") else 1, int(v.get("open", 0)), str(v.get("id", ""))))
    if vis_traders:
        lines.append("## Traders")
        for v in vis_traders[:8]:
            state_lbl = "OPEN" if int(v.get("open", 0)) <= day else f"opens day {v.get('open')}"
            prices = "; ".join(
                f"{g} at {p} coin (left {max(0, int(v['quota'].get(g, 0)) - int(v['sold'].get(g, 0)))})"
                for g, p in sorted((v.get("price") or {}).items())
            )
            lines.append(f"{v['id']} (days {v.get('open')}-{v.get('close')}, {state_lbl}): {prices}")

    # 7. Castle and Orders
    lines.append("## Castle orders")
    castle = snap_prev.get("castle")
    if castle:
        lvl = int(castle.get("level", 0))
        if lvl >= R.CASTLE_MAX_LEVEL:
            lines.append(f"Castle level {lvl}: COMPLETE")
        else:
            need = {
                g: int(q) - int(castle.get("delivered", {}).get(g, 0))
                for g, q in (castle.get("bill") or {}).items()
                if int(q) - int(castle.get("delivered", {}).get(g, 0)) > 0
            }
            lines.append(f"Castle level {lvl} -> {lvl + 1}: still needs {_fmt_dict(need)}")
    mons = snap_prev.get("monuments") or {}
    built = mons.get("built") or []
    if built:
        lines.append("Monuments built: " + ", ".join(m["kind"] for m in built[:12]))
    for kind, proj in sorted((mons.get("projects") or {}).items()):
        need = {
            g: int(q) - int(proj.get("delivered", {}).get(g, 0))
            for g, q in (proj.get("bill") or {}).items()
            if int(q) - int(proj.get("delivered", {}).get(g, 0)) > 0
        }
        lines.append(
            f"Monument {kind}: still needs {_fmt_dict(need)}; contributors {len(proj.get('escrow') or {})}"
        )
    open_orders = [o for o in (snap_prev.get("orders") or {}).values() if o.get("status") == "open"]
    open_orders.sort(key=lambda o: (int(o.get("deadline", 999)), str(o.get("id", ""))))
    for o in open_orders[:6]:
        still = {
            g: int(q) - int(o.get("delivered", {}).get(g, 0))
            for g, q in (o.get("basket") or {}).items()
            if int(q) - int(o.get("delivered", {}).get(g, 0)) > 0
        }
        lines.append(f"{o['id']}: still needs {_fmt_dict(still)}; last delivery day {o.get('deadline')}")

    # 8. Peer Automation / Shared Library (compact, zero prose)
    lines.append("## Automation in the settlement")
    lib = snap_prev.get("library") or {}
    if lib:
        entries = [f"{e['entry']} ({e['name']}, {e['kind']} by {e['author']})" for e in list(lib.values())[:12]]
        lines.append("LIBRARY: " + "; ".join(entries))
    peer_summaries = []
    for other in sorted(snap_prev["seats"]):
        if other == seat:
            continue
        oa = snap_prev["seats"][other].get("auto") or {}
        om = oa.get("machine") or {}
        n_pol = len(om.get("policies") or {})
        n_sig = len(om.get("signals") or {})
        oflags = oa.get("flags") or []
        slp = oa.get("sleep")
        slp_txt = f" asleep->{slp.get('until')}" if slp else " awake"
        fl_txt = f" flags=[{','.join(oflags)}]" if oflags else ""
        if n_pol or n_sig or oflags or slp:
            peer_summaries.append(f"{other}: {n_pol}p/{n_sig}s{slp_txt}{fl_txt}")
    if peer_summaries:
        lines.extend(peer_summaries[:19])
    else:
        lines.append("no peer automation active yet")

    wake_tail = sanitize_dashes("\n".join(lines) + L.JSON_ONLY)
    header, header_toks = _cached_prompt_header(switches, prompt_mode)
    tail_toks, tail_exact = count_tokens_exact(wake_tail)
    return header + wake_tail, header_toks + tail_toks, tail_exact


# ---------------------------------------------------------------------------
# Observer Event Reader & Reply Reconstructor
# ---------------------------------------------------------------------------


def read_relevant_day_events(event_path: Path) -> list[dict[str, Any]]:
    """Fast pre-filtered reader for `events/day-XXX.jsonl` skipping bulk resource_flow lines."""
    out: list[dict[str, Any]] = []
    with event_path.open("r", encoding="utf-8") as fh:
        for line in fh:
            if any(tok in line for tok in RELEVANT_EVENT_TOKENS):
                out.append(json.loads(line))
    return out


class SlidingSnapshotStore:
    """Bounded LRU-style loader for `snapshots/day-XXX.json` to keep memory low on N=20 runs."""

    def __init__(self, snap_dir: Path, max_cached: int = 4) -> None:
        self.snap_dir = snap_dir
        self.max_cached = max_cached
        self._cache: dict[int, dict[str, Any]] = {}

    def get(self, day: int) -> dict[str, Any] | None:
        if day in self._cache:
            return self._cache[day]
        path = self.snap_dir / f"day-{day:03d}.json"
        if not path.is_file():
            return None
        if len(self._cache) >= self.max_cached:
            oldest = min(self._cache)
            del self._cache[oldest]
        data = json.loads(path.read_text(encoding="utf-8"))
        self._cache[day] = data
        return data


@dataclass
class ExtractedWake:
    run: str
    model: str
    regime: str
    n_seats: int
    seed: str
    day: int
    seat: str
    phase: str
    archetype: str
    has_refusal: bool
    refusal_reasons: list[str]
    policy_refusals_day: int
    budget_hit_next: bool
    has_machine_patch: bool
    has_sleep_schedule: bool
    active_policies_after: int
    prompt: str
    reply_obj: dict[str, Any]
    reply_json: str
    prompt_tokens: int
    assistant_tokens: int
    tokens_exact: bool
    d100_score: int
    d400_score: int
    accel_ratio: float | None
    rules_sha256: str


def _lifecycle_phase(day: int) -> str:
    if day <= 10:
        return "bootstrap"
    if day <= 40:
        return "expansion"
    return "compounding"


def reconstruct_closed_loop_reply(
    *,
    seat: str,
    day: int,
    days_total: int,
    snap_prev: dict[str, Any],
    snap_curr: dict[str, Any],
    snap_next: dict[str, Any] | None,
    seat_evs: list[dict[str, Any]],
    next_day_evs: list[dict[str, Any]],
) -> tuple[dict[str, Any], bool, bool]:
    """Reconstruct pure closed-loop JSON reply from observer state diffs and public events.

    Returns (reply_obj, has_machine_patch, has_sleep_schedule).
    Never includes free-text `messages`, `post`, or private `note`.
    """
    reply: dict[str, Any] = {}
    settings: dict[str, Any] = {}

    prev_seat = snap_prev["seats"][seat]
    curr_seat = snap_curr["seats"][seat]
    curr_auto = curr_seat.get("auto") or {}
    curr_mach = curr_auto.get("machine") or {}
    next_seat = snap_next["seats"][seat] if snap_next else None
    next_auto = (next_seat.get("auto") or {}) if next_seat else {}

    # 1. Manual economic actions
    actions: list[list[Any]] = []
    for e in seat_evs:
        if e["type"] == "action_applied" and e.get("provenance") == "manual":
            parsed = parse_manual_action(str(e["data"].get("action", "")))
            if parsed is not None:
                actions.append(parsed)
    if actions:
        reply["actions"] = actions

    # 2. Machine patch (signals, policies, reserves, publish) + same-day pause / manual signal writes
    machine_cfg: dict[str, Any] = {}
    pp = curr_mach.get("pending_patch")
    if isinstance(pp, dict) and pp:
        machine_cfg.update(clean_pending_patch(pp))

    paused_now = curr_mach.get("paused") or []
    if paused_now and any(
        e["type"] == "settings_changed" and e["data"].get("which") == "machine_pause" and e["data"].get("accepted")
        for e in seat_evs
    ):
        machine_cfg["pause"] = list(paused_now)

    manual_writes: list[dict[str, Any]] = []
    for e in seat_evs:
        if e["type"] == "signal_written" and e["data"].get("writer_kind") == "manual":
            d = e["data"]
            w_obj: dict[str, Any] = {"signal": d.get("name") or d.get("signal"), "op": d.get("op", "set")}
            if d.get("op") in ("set", "add") and d.get("new_value") is not None:
                w_obj["value"] = d["new_value"]
            manual_writes.append(w_obj)
    if manual_writes:
        machine_cfg["write"] = manual_writes

    has_machine_patch = bool(machine_cfg)
    if has_machine_patch:
        settings["machine"] = machine_cfg

    # 3. Manual listings
    manual_lists: list[list[Any]] = []
    for e in seat_evs:
        if e["type"] == "listing_changed" and e.get("provenance") == "manual":
            d = e["data"]
            manual_lists.append([d["good"], int(d["remaining"]), int(d["keep"])])
    if manual_lists:
        settings["list"] = manual_lists

    # 4. Manual priority change (only when no policy changed priority on day d)
    pol_priority = any(e["type"] == "policy_fired" and e["data"].get("do") == "priority" for e in seat_evs)
    if not pol_priority and curr_seat.get("priority") != prev_seat.get("priority") and curr_seat.get("priority"):
        settings["priority"] = list(curr_seat["priority"])

    # 5. Next-day deferred settings: wake_policy, flags, sleep, effort, compute transfers
    has_sleep_schedule = False
    if day < days_total and snap_next is not None:
        wp_rejected = any(
            e["type"] == "settings_changed"
            and e["data"].get("which") == "wake_policy"
            and e["data"].get("accepted") is False
            for e in seat_evs
        )
        if not wp_rejected and next_auto.get("wake_policy") != curr_auto.get("wake_policy"):
            settings["wake_policy"] = next_auto.get("wake_policy")

        pol_flag = any(
            e["type"] == "policy_fired" and e["data"].get("do") in ("flag", "raise_flag", "clear_flag")
            for e in seat_evs
        )
        if not pol_flag:
            raised_next: list[str] = []
            cleared_next: list[str] = []
            for e in next_day_evs:
                if e.get("seat") == seat and e["type"] == "flag_changed" and e.get("phase") == "signals":
                    if e["data"].get("raised"):
                        raised_next.append(str(e["data"]["flag"]))
                    else:
                        cleared_next.append(str(e["data"]["flag"]))
            if raised_next or cleared_next:
                f_obj: dict[str, list[str]] = {}
                if raised_next:
                    f_obj["raise"] = raised_next
                if cleared_next:
                    f_obj["clear"] = cleared_next
                settings["flags"] = f_obj

        pol_slept = any(e["type"] == "policy_fired" and e["data"].get("do") == "sleep" for e in seat_evs)
        sleep_ev = next(
            (
                e["data"]
                for e in next_day_evs
                if e.get("seat") == seat and e["type"] == "sleep_changed" and e["data"].get("asleep") is True
            ),
            None,
        )
        if sleep_ev is not None and not pol_slept:
            raw_until = sleep_ev.get("until")
            until_val: int | str = int(raw_until) if str(raw_until).isdigit() else "wake_policy"
            reply["sleep"] = {"until": until_val}
            has_sleep_schedule = True

        if next_auto.get("effort") and next_auto.get("effort") != curr_auto.get("effort"):
            reply["effort"] = next_auto["effort"]

        pol_comp = any(e["type"] == "policy_fired" and e["data"].get("do") == "compute" for e in seat_evs)
        if not pol_comp:
            gives: dict[str, int] = {}
            for e in next_day_evs:
                if e.get("seat") == seat and e["type"] == "compute_transfer":
                    to_seat = str(e["data"].get("to", ""))
                    moved = int(e["data"].get("moved") or 0)
                    if to_seat and moved > 0:
                        gives[to_seat] = gives.get(to_seat, 0) + moved
            if gives:
                reply["compute"] = {"give": gives}

    if settings:
        reply["settings"] = settings

    return reply, has_machine_patch, has_sleep_schedule


def extract_wakes_from_observer(
    run_spec: dict[str, Any],
    runs_root: Path,
    *,
    prompt_mode: str = "canonical",
    positive_only: bool = True,
) -> tuple[list[ExtractedWake], dict[str, Any]]:
    """Extract structured wake examples from one run's `export/observer/` tree."""
    rname = run_spec["name"]
    obs_dir = runs_root / rname / "export" / "observer"
    manifest_path = obs_dir / "run_manifest.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Missing observer manifest: {manifest_path}")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    days_total = int(manifest.get("committed_days") or manifest.get("days") or 0)
    n_seats = int(manifest.get("n") or run_spec["n"])
    seed = str(manifest.get("seed", run_spec["seed"]))
    rules_sha = str(manifest.get("rules_sha256") or manifest.get("fingerprint") or "")

    # Pre-load relevant events for all committed days (fast string pre-filter)
    ev_by_day: dict[int, list[dict[str, Any]]] = {}
    for d in range(1, days_total + 1):
        ef = obs_dir / "events" / f"day-{d:03d}.jsonl"
        ev_by_day[d] = read_relevant_day_events(ef) if ef.is_file() else []

    snaps = SlidingSnapshotStore(obs_dir / "snapshots", max_cached=4)

    extracted: list[ExtractedWake] = []
    counters: Counter[str] = Counter()

    for d in range(1, days_total + 1):
        evs = ev_by_day[d]
        accepted_seats = sorted(
            {e["seat"] for e in evs if e["type"] == "wake_resolved" and e["data"].get("status") == "accepted"}
        )
        if not accepted_seats:
            continue

        snap_prev = snaps.get(d - 1)
        snap_curr = snaps.get(d)
        snap_next = snaps.get(d + 1) if d < days_total else None
        if snap_prev is None or snap_curr is None:
            counters["missing_snapshot"] += len(accepted_seats)
            continue

        evs_next = ev_by_day.get(d + 1, [])
        next_rejected_by_seat: dict[str, list[str]] = defaultdict(list)
        for e in evs_next:
            if e["type"] == "settings_changed" and e["data"].get("accepted") is False and e.get("seat"):
                next_rejected_by_seat[e["seat"]].append(
                    f"next_day_{e['data'].get('which')}:{e['data'].get('reason', '')}"
                )

        evs_by_seat: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for e in evs:
            if e.get("seat"):
                evs_by_seat[e["seat"]].append(e)

        snap_prev_index = _preindex_snapshot(snap_prev, manifest.get("switches") or {})

        for seat in accepted_seats:
            counters["total_wakes"] += 1
            s_evs = evs_by_seat.get(seat, [])

            # Collect refusal / error diagnostics
            ref_reasons: list[str] = []
            for e in s_evs:
                et = e["type"]
                if et == "action_refused" and e.get("provenance") == "manual":
                    ref_reasons.append(f"action_refused:{e['data'].get('reason', '')}")
                elif et == "settings_changed" and e["data"].get("accepted") is False:
                    ref_reasons.append(f"settings_rejected:{e['data'].get('which')}:{e['data'].get('reason', '')}")
                elif et == "reply_invalid":
                    ref_reasons.append(f"reply_invalid:{e['data'].get('reason', '')}")
                elif et == "signal_conflict":
                    ref_reasons.append(f"signal_conflict:{e['data'].get('signal', '')}")
            if seat in next_rejected_by_seat:
                ref_reasons.extend(next_rejected_by_seat[seat])

            pol_refusals = sum(
                1 for e in s_evs if e["type"] == "policy_fired" and e["data"].get("outcome") == "refused"
            )
            has_refusal = bool(ref_reasons)

            next_mach = (
                ((snap_next["seats"][seat].get("auto") or {}).get("machine") or {})
                if snap_next is not None
                else ((snap_curr["seats"][seat].get("auto") or {}).get("machine") or {})
            )
            budget_hit_next = bool(next_mach.get("budget_hit"))
            active_pols_after = len(next_mach.get("policies") or {})
            broken_next = any(bool(sv.get("broken")) for sv in (next_mach.get("signals") or {}).values())

            reply_obj, has_patch, has_sleep = reconstruct_closed_loop_reply(
                seat=seat,
                day=d,
                days_total=days_total,
                snap_prev=snap_prev,
                snap_curr=snap_curr,
                snap_next=snap_next,
                seat_evs=s_evs,
                next_day_evs=evs_next,
            )

            # Determine behavioral archetype
            if has_patch and has_sleep:
                archetype = "policy_and_sleep"
            elif has_patch:
                archetype = "policy_authoring"
            elif has_sleep:
                archetype = "sleep_scheduling"
            elif reply_obj.get("actions"):
                archetype = "manual_actions_only"
            else:
                archetype = "noop_empty"

            if positive_only:
                if has_refusal:
                    counters["dropped_refusal"] += 1
                    continue
                if budget_hit_next or broken_next:
                    counters["dropped_next_day_error"] += 1
                    continue
                # Must be closed-loop policy authoring OR sleep scheduling with >= 1 active policy
                qualifies = has_patch or (
                    (has_sleep or "wake_policy" in (reply_obj.get("settings") or {})) and active_pols_after >= 1
                )
                if not qualifies:
                    counters["dropped_non_closed_loop"] += 1
                    continue
                if not reply_obj:
                    counters["dropped_empty_reply"] += 1
                    continue
            else:
                # For negative runs, keep wakes that either exhibit refusals, policy/sleep behavior,
                # or manual action burn without sleep so contrastive DPO sees authentic failure modes.
                if not reply_obj and not has_refusal:
                    counters["dropped_empty_negative"] += 1
                    continue

            prompt_text, p_tok, p_ex = render_observer_wake_prompt(
                manifest=manifest,
                snap_prev=snap_prev,
                day=d,
                seat=seat,
                day_events=evs,
                prompt_mode=prompt_mode,
                snap_index=snap_prev_index,
            )
            reply_json = sanitize_dashes(json.dumps(reply_obj, ensure_ascii=False, separators=(",", ":")))
            a_tok, a_ex = count_tokens_exact(reply_json)

            counters["kept"] += 1
            counters[f"arch_{archetype}"] += 1

            extracted.append(
                ExtractedWake(
                    run=rname,
                    model=run_spec["model"],
                    regime=run_spec["regime"],
                    n_seats=n_seats,
                    seed=seed,
                    day=d,
                    seat=seat,
                    phase=_lifecycle_phase(d),
                    archetype=archetype,
                    has_refusal=has_refusal,
                    refusal_reasons=ref_reasons,
                    policy_refusals_day=pol_refusals,
                    budget_hit_next=budget_hit_next,
                    has_machine_patch=has_patch,
                    has_sleep_schedule=has_sleep,
                    active_policies_after=active_pols_after,
                    prompt=prompt_text,
                    reply_obj=reply_obj,
                    reply_json=reply_json,
                    prompt_tokens=p_tok,
                    assistant_tokens=a_tok,
                    tokens_exact=bool(p_ex and a_ex),
                    d100_score=int(run_spec["d100_score"]),
                    d400_score=int(run_spec["d400_score"]),
                    accel_ratio=run_spec.get("accel_ratio"),
                    rules_sha256=rules_sha,
                )
            )

    summary = {
        "run": rname,
        "model": run_spec["model"],
        "regime": run_spec["regime"],
        "n": n_seats,
        "seed": seed,
        "days": days_total,
        "d100_score": int(run_spec["d100_score"]),
        "d400_score": int(run_spec["d400_score"]),
        "accel_ratio": run_spec.get("accel_ratio"),
        **dict(counters),
    }
    return extracted, summary


# ---------------------------------------------------------------------------
# SFT Formatting, Sleep Capping, and Contrastive DPO Pair Construction
# ---------------------------------------------------------------------------


def cap_sleep_only_turns(wakes: list[ExtractedWake], max_sleep_only_per_seat: int | None) -> list[ExtractedWake]:
    """Keep ALL policy-authoring turns; evenly subsample pure sleep-only turns per (run, seat)."""
    if max_sleep_only_per_seat is None:
        return list(wakes)
    keep_idx: set[int] = set()
    sleep_buckets: dict[tuple[str, str], list[int]] = defaultdict(list)
    for idx, w in enumerate(wakes):
        if w.has_machine_patch:
            keep_idx.add(idx)
        else:
            sleep_buckets[(w.run, w.seat)].append(idx)

    for idxs in sleep_buckets.values():
        if max_sleep_only_per_seat <= 0:
            continue
        if len(idxs) <= max_sleep_only_per_seat:
            keep_idx.update(idxs)
        elif max_sleep_only_per_seat == 1:
            keep_idx.add(idxs[len(idxs) // 2])
        else:
            step = (len(idxs) - 1) / (max_sleep_only_per_seat - 1)
            for j in range(max_sleep_only_per_seat):
                keep_idx.add(idxs[int(round(j * step))])
    return [w for i, w in enumerate(wakes) if i in keep_idx]


def wake_to_sft_record(w: ExtractedWake, prompt_mode: str) -> dict[str, Any]:
    """Convert an ExtractedWake into canonical OpenAI/ChatML SFT JSONL record."""
    return {
        "schema_version": SCHEMA_VERSION_SFT,
        "messages": [
            {"role": "user", "content": w.prompt},
            {"role": "assistant", "content": w.reply_json},
        ],
        "meta": {
            "source_split": "positive_accelerating",
            "run": w.run,
            "observer_relpath": f"runs/{w.run}/export/observer",
            "model": w.model,
            "regime": w.regime,
            "n_seats": w.n_seats,
            "seed": w.seed,
            "day": w.day,
            "seat": w.seat,
            "phase": w.phase,
            "archetype": w.archetype,
            "zero_refusal": not w.has_refusal,
            "has_machine_patch": w.has_machine_patch,
            "has_sleep_schedule": w.has_sleep_schedule,
            "active_policies_after": w.active_policies_after,
            "d100_score": w.d100_score,
            "d400_score": w.d400_score,
            "accel_ratio": w.accel_ratio,
            "rules_sha256": w.rules_sha256[:16],
            "prompt_mode": prompt_mode,
            "prompt_tokens": w.prompt_tokens,
            "assistant_tokens": w.assistant_tokens,
            "total_tokens": w.prompt_tokens + w.assistant_tokens,
            "tokens_exact": w.tokens_exact,
            "prompt_sha256": _sha256_short(w.prompt),
            "reply_sha256": _sha256_short(w.reply_json),
            "eval_seed_exclusion": "Seeds 1,2,4 are train-only; evaluate strictly on locked seeds 311..330, 401..416, 501..510",
        },
    }


def _failure_taxonomy(neg: ExtractedWake) -> str:
    """Classify the concrete pathology exhibited by a stalled/reversal wake for DPO tagging."""
    if neg.has_refusal:
        if any("settings_rejected" in r or "machine" in r for r in neg.refusal_reasons):
            return "rejected_machine_edit"
        return "manual_action_refusal"
    if neg.policy_refusals_day > 0:
        return "policy_firing_refusals"
    if neg.regime == "reversal":
        return "act2_reversal_policy_loop"
    if not neg.has_sleep_schedule and not neg.has_machine_patch:
        return "no_sleep_manual_burn"
    return "stalled_non_compounding_loop"


def build_contrastive_dpo_pairs(
    pos_wakes: list[ExtractedWake],
    neg_wakes: list[ExtractedWake],
    *,
    prompt_mode: str,
    max_pairs_per_neg_run: int = 120,
) -> list[dict[str, Any]]:
    """Build matched-world contrastive DPO pairs (`chosen` from accelerating, `rejected` from stalled/reversal).

    Prioritizes exact `(n_seats, seed, phase)` twins:
      - `(N=1, seed=1)`: `sol-solo-01-b` / `sol-solo-01-a` vs `neon-solo-01-b`
      - `(N=3, seed=1)`: `astra-castle-n3-01` vs `neon-castle-n3-01`
      - `(N=5, seed=2)`: `astra-castle-02` vs `terra-castle-02`
    Falls back cleanly to same `(n_seats, phase)` or same `phase` if `--limit` restricts available twins.
    """
    if not pos_wakes or not neg_wakes:
        return []

    # Index positive wakes by hierarchy of match specificity (preferring policy-authoring + high accel)
    ranked_pos = sorted(
        pos_wakes,
        key=lambda w: (
            0 if w.has_machine_patch else 1,
            -(w.accel_ratio or 0.0),
            -w.d400_score,
            w.run,
            w.day,
            w.seat,
        ),
    )

    by_n_seed_phase: dict[tuple[int, str, str], list[ExtractedWake]] = defaultdict(list)
    by_n_phase: dict[tuple[int, str], list[ExtractedWake]] = defaultdict(list)
    by_phase: dict[str, list[ExtractedWake]] = defaultdict(list)
    for pw in ranked_pos:
        by_n_seed_phase[(pw.n_seats, pw.seed, pw.phase)].append(pw)
        by_n_phase[(pw.n_seats, pw.phase)].append(pw)
        by_phase[pw.phase].append(pw)

    # Prioritize negative wakes with highest contrastive pathology signal (refusals, policy refusals, reversal)
    neg_by_run: dict[str, list[ExtractedWake]] = defaultdict(list)
    for nw in neg_wakes:
        neg_by_run[nw.run].append(nw)

    pairs: list[dict[str, Any]] = []
    rr_cursor: Counter[str] = Counter()

    for neg_run in sorted(neg_by_run):
        candidates = sorted(
            neg_by_run[neg_run],
            key=lambda w: (
                0 if w.has_refusal else 1,
                -w.policy_refusals_day,
                0 if w.has_machine_patch else 1,
                w.day,
                w.seat,
            ),
        )
        added_for_run = 0
        for nw in candidates:
            if added_for_run >= max_pairs_per_neg_run:
                break

            match_tier = "exact_n_seed_phase"
            pool = by_n_seed_phase.get((nw.n_seats, nw.seed, nw.phase))
            if not pool:
                match_tier = "same_n_phase"
                pool = by_n_phase.get((nw.n_seats, nw.phase))
            if not pool:
                match_tier = "same_phase"
                pool = by_phase.get(nw.phase)
            if not pool:
                match_tier = "global_fallback"
                pool = ranked_pos

            bucket_key = f"{neg_run}:{match_tier}:{nw.phase}"
            idx = rr_cursor[bucket_key] % len(pool)
            rr_cursor[bucket_key] += 1
            pw = pool[idx]

            # Guard: chosen and rejected replies must be strictly distinct and positive must dominate D400
            if pw.reply_json == nw.reply_json:
                alt = next((x for x in pool if x.reply_json != nw.reply_json), None)
                if alt is None:
                    continue
                pw = alt
            if pw.d400_score <= nw.d400_score:
                continue

            failure_mode = _failure_taxonomy(nw)
            pairs.append(
                {
                    "schema_version": SCHEMA_VERSION_DPO,
                    "prompt": pw.prompt,
                    "chosen": pw.reply_json,
                    "rejected": nw.reply_json,
                    "meta": {
                        "pair_type": "contrastive_accel_vs_stalled_reversal",
                        "match_tier": match_tier,
                        "phase": pw.phase,
                        "chosen_run": pw.run,
                        "chosen_model": pw.model,
                        "chosen_regime": pw.regime,
                        "chosen_n_seats": pw.n_seats,
                        "chosen_seed": pw.seed,
                        "chosen_day": pw.day,
                        "chosen_seat": pw.seat,
                        "chosen_archetype": pw.archetype,
                        "chosen_zero_refusal": not pw.has_refusal,
                        "chosen_d100_score": pw.d100_score,
                        "chosen_d400_score": pw.d400_score,
                        "chosen_accel_ratio": pw.accel_ratio,
                        "rejected_run": nw.run,
                        "rejected_model": nw.model,
                        "rejected_regime": nw.regime,
                        "rejected_n_seats": nw.n_seats,
                        "rejected_seed": nw.seed,
                        "rejected_day": nw.day,
                        "rejected_seat": nw.seat,
                        "rejected_archetype": nw.archetype,
                        "rejected_has_refusal": nw.has_refusal,
                        "rejected_policy_refusals_day": nw.policy_refusals_day,
                        "rejected_failure_mode": failure_mode,
                        "rejected_d100_score": nw.d100_score,
                        "rejected_d400_score": nw.d400_score,
                        "d400_wealth_ratio": round(pw.d400_score / max(1, nw.d400_score), 2),
                        "prompt_mode": prompt_mode,
                        "prompt_tokens": pw.prompt_tokens,
                        "chosen_tokens": pw.assistant_tokens,
                        "rejected_tokens": nw.assistant_tokens,
                        "tokens_exact": bool(pw.tokens_exact and nw.tokens_exact),
                    },
                }
            )
            added_for_run += 1

    return pairs


# ---------------------------------------------------------------------------
# Strict Schema Validation, Privacy Audit & Distribution Stats
# ---------------------------------------------------------------------------


def validate_reply_json_payload(reply_json: str, *, require_closed_loop: bool = False) -> list[str]:
    """Validate an assistant JSON reply string against Open Eridu policy-only E-10 schema."""
    errs: list[str] = []
    try:
        obj = json.loads(reply_json)
    except Exception as exc:
        return [f"invalid JSON: {exc}"]
    if not isinstance(obj, dict):
        return ["reply must be a JSON object"]

    unknown_top = set(obj.keys()) - ALLOWED_REPLY_TOP_KEYS
    forbidden_top = set(obj.keys()) & FORBIDDEN_REPLY_TOP_KEYS
    if forbidden_top:
        errs.append(f"forbidden prose/private top keys present: {sorted(forbidden_top)}")
    if unknown_top:
        errs.append(f"unknown top-level keys: {sorted(unknown_top)}")

    if "actions" in obj:
        if not isinstance(obj["actions"], list) or any(not isinstance(a, list) or not a for a in obj["actions"]):
            errs.append("actions must be a list of non-empty lists")

    if "sleep" in obj:
        sl = obj["sleep"]
        if not isinstance(sl, dict) or "until" not in sl:
            errs.append("sleep must be an object with 'until'")
        else:
            u = sl["until"]
            if u != "wake_policy" and (isinstance(u, bool) or not isinstance(u, int) or u < 2):
                errs.append(f"invalid sleep.until: {u!r}")

    if "effort" in obj and obj["effort"] not in ("low", "medium", "high"):
        errs.append(f"invalid effort: {obj['effort']!r}")

    has_machine = False
    if "settings" in obj:
        st = obj["settings"]
        if not isinstance(st, dict):
            errs.append("settings must be a JSON object")
        else:
            bad_st = set(st.keys()) - ALLOWED_SETTINGS_KEYS
            if bad_st:
                errs.append(f"disallowed settings keys: {sorted(bad_st)}")
            if "machine" in st:
                m = st["machine"]
                if not isinstance(m, dict):
                    errs.append("settings.machine must be an object")
                else:
                    bad_m = set(m.keys()) - ALLOWED_MACHINE_KEYS
                    if bad_m:
                        errs.append(f"unknown settings.machine keys: {sorted(bad_m)}")
                    has_machine = bool(m)
                    if "policies" in m and isinstance(m["policies"], dict):
                        for p in m["policies"].get("set") or ():
                            if "import" not in p and ("when" not in p or "do" not in p):
                                errs.append(f"policy missing when/do: {p.get('name')}")
                            if "target" in p or "writes" in p:
                                errs.append("internal normalized key leaked in policy")
                    if "signals" in m and isinstance(m["signals"], dict):
                        for s in m["signals"].get("set") or ():
                            if "import" not in s and ("name" not in s or "kind" not in s):
                                errs.append(f"signal missing name/kind: {s}")
                            if "target" in s or "reads_today" in s:
                                errs.append("internal normalized key leaked in signal")

    if require_closed_loop:
        has_sleep_or_wp = ("sleep" in obj) or (
            isinstance(obj.get("settings"), dict) and "wake_policy" in obj["settings"]
        )
        if not (has_machine or has_sleep_or_wp):
            errs.append("closed-loop SFT reply must contain settings.machine, sleep, or wake_policy")

    return errs


def validate_sft_record(rec: dict[str, Any]) -> list[str]:
    """Validate one SFT JSONL record (schema, closed-loop structure, zero-refusal, privacy)."""
    errs: list[str] = []
    if rec.get("schema_version") != SCHEMA_VERSION_SFT:
        errs.append(f"bad schema_version: {rec.get('schema_version')!r}")
    msgs = rec.get("messages")
    if not isinstance(msgs, list) or len(msgs) != 2:
        errs.append("messages must have exactly 2 turns [user, assistant]")
        return errs
    if msgs[0].get("role") != "user" or not isinstance(msgs[0].get("content"), str) or not msgs[0]["content"].strip():
        errs.append("turn 0 must be non-empty user content")
    if msgs[1].get("role") != "assistant" or not isinstance(msgs[1].get("content"), str):
        errs.append("turn 1 must be assistant string content")
    else:
        errs.extend(validate_reply_json_payload(msgs[1]["content"], require_closed_loop=True))

    meta = rec.get("meta")
    if not isinstance(meta, dict):
        errs.append("missing meta dict")
    else:
        if meta.get("source_split") != "positive_accelerating":
            errs.append(f"unexpected source_split: {meta.get('source_split')!r}")
        if meta.get("regime") != "accelerating":
            errs.append(f"SFT record must come from accelerating regime, got {meta.get('regime')!r}")
        if meta.get("zero_refusal") is not True:
            errs.append("SFT record must satisfy zero_refusal=True")
        if int(meta.get("active_policies_after") or 0) < 1 and not meta.get("has_machine_patch"):
            errs.append("sleep-only SFT record must have >= 1 active policy")

    raw = json.dumps(rec, ensure_ascii=False)
    errs.extend(f"privacy:{p}" for p in check_privacy_clean(raw))
    return errs


def validate_dpo_record(rec: dict[str, Any]) -> list[str]:
    """Validate one contrastive DPO JSONL record (schema, positive-vs-negative separation, privacy)."""
    errs: list[str] = []
    if rec.get("schema_version") != SCHEMA_VERSION_DPO:
        errs.append(f"bad schema_version: {rec.get('schema_version')!r}")
    for key in ("prompt", "chosen", "rejected"):
        if not isinstance(rec.get(key), str) or not rec[key].strip():
            errs.append(f"missing or empty {key}")
    if rec.get("chosen") == rec.get("rejected"):
        errs.append("chosen and rejected must not be identical")
    if isinstance(rec.get("chosen"), str):
        errs.extend(f"chosen:{e}" for e in validate_reply_json_payload(rec["chosen"], require_closed_loop=True))
    if isinstance(rec.get("rejected"), str):
        errs.extend(f"rejected:{e}" for e in validate_reply_json_payload(rec["rejected"], require_closed_loop=False))

    meta = rec.get("meta")
    if not isinstance(meta, dict):
        errs.append("missing meta dict")
    else:
        if meta.get("chosen_regime") != "accelerating":
            errs.append(f"chosen_regime must be accelerating, got {meta.get('chosen_regime')!r}")
        if meta.get("rejected_regime") not in ("stalled", "reversal"):
            errs.append(f"rejected_regime must be stalled or reversal, got {meta.get('rejected_regime')!r}")
        if meta.get("chosen_run") == meta.get("rejected_run"):
            errs.append("chosen_run and rejected_run must be distinct")
        if meta.get("chosen_zero_refusal") is not True:
            errs.append("chosen response must have chosen_zero_refusal=True")
        if int(meta.get("chosen_d400_score") or 0) <= int(meta.get("rejected_d400_score") or 0):
            errs.append("chosen_d400_score must strictly exceed rejected_d400_score")

    raw = json.dumps(rec, ensure_ascii=False)
    errs.extend(f"privacy:{p}" for p in check_privacy_clean(raw))
    return errs


def verify_positive_negative_separation(
    sft_records: list[dict[str, Any]],
    dpo_records: list[dict[str, Any]],
) -> dict[str, Any]:
    """Verify strict run-level, regime-level, and outcome-level separation across SFT and DPO splits."""
    sft_runs = {r["meta"]["run"] for r in sft_records}
    dpo_chosen_runs = {r["meta"]["chosen_run"] for r in dpo_records}
    dpo_rejected_runs = {r["meta"]["rejected_run"] for r in dpo_records}

    overlap_sft_neg = sorted(sft_runs & dpo_rejected_runs)
    overlap_dpo_pos_neg = sorted(dpo_chosen_runs & dpo_rejected_runs)
    min_d400_ratio = min((r["meta"]["d400_wealth_ratio"] for r in dpo_records), default=None)
    exact_twin_pairs = sum(1 for r in dpo_records if r["meta"]["match_tier"] == "exact_n_seed_phase")

    return {
        "pass": not overlap_sft_neg and not overlap_dpo_pos_neg,
        "sft_positive_runs": sorted(sft_runs),
        "dpo_chosen_runs": sorted(dpo_chosen_runs),
        "dpo_rejected_runs": sorted(dpo_rejected_runs),
        "overlap_sft_vs_rejected": overlap_sft_neg,
        "overlap_chosen_vs_rejected": overlap_dpo_pos_neg,
        "exact_n_seed_phase_twin_pairs": exact_twin_pairs,
        "min_d400_wealth_ratio": min_d400_ratio,
    }


def token_distribution(values: list[int]) -> dict[str, Any]:
    """Compute exact min/percentiles/mean/max/sum distribution for token length arrays."""
    if not values:
        return {"count": 0}
    s = sorted(values)
    n = len(s)

    def pct(p: float) -> int:
        idx = min(n - 1, max(0, int(round((p / 100.0) * (n - 1)))))
        return int(s[idx])

    return {
        "count": n,
        "sum": int(sum(s)),
        "mean": round(sum(s) / n, 1),
        "min": int(s[0]),
        "p25": pct(25),
        "p50": pct(50),
        "p75": pct(75),
        "p90": pct(90),
        "p95": pct(95),
        "p99": pct(99),
        "max": int(s[-1]),
    }


# ---------------------------------------------------------------------------
# End-to-End Pipeline Orchestrator
# ---------------------------------------------------------------------------


def load_corpus_verified_specs(
    corpus_json: Path | None,
    *,
    include_all_negatives: bool = False,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Resolve the 12 accelerating + stalled/reversal run specs, cross-checking corpus JSON when present."""
    pos_specs = [dict(r) for r in ACCELERATING_RUN_SPECS]
    neg_specs = [dict(r) for r in PRIMARY_NEGATIVE_RUN_SPECS]
    if include_all_negatives:
        neg_specs.extend(dict(r) for r in EXTENDED_NEGATIVE_RUN_SPECS)

    if corpus_json and corpus_json.is_file():
        corpus = json.loads(corpus_json.read_text(encoding="utf-8"))
        by_name = {r["name"]: r for r in corpus.get("runs") or ()}
        # Refresh scores/regimes directly from live corpus JSON for exact grounding
        for spec in pos_specs + neg_specs:
            row = by_name.get(spec["name"])
            if row and row.get("afterlife"):
                spec["model"] = row["model"]
                spec["n"] = int(row["n"])
                spec["seed"] = str(row["seed"])
                spec["d100_score"] = int(row["score"])
                spec["d400_score"] = int(row["afterlife"]["lastScore"])
                spec["accel_ratio"] = row["afterlife"].get("accelRatio")
                spec["regime"] = row["afterlife"].get("regime")
    return pos_specs, neg_specs


def run_extraction_pipeline(
    *,
    runs_root: Path,
    corpus_json: Path | None = None,
    prompt_mode: str = "canonical",
    limit: int | None = None,
    include_all_negatives: bool = False,
    max_sleep_only_per_seat: int | None = 3,
    max_dpo_per_neg_run: int = 120,
    pos_run_filter: list[str] | None = None,
    neg_run_filter: list[str] | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    """Run observer-only SFT + contrastive DPO extraction and return (sft_records, dpo_records, stats)."""
    t0 = time.time()
    pos_specs, neg_specs = load_corpus_verified_specs(corpus_json, include_all_negatives=include_all_negatives)

    if pos_run_filter:
        allow = set(pos_run_filter)
        pos_specs = [s for s in pos_specs if s["name"] in allow]
    if neg_run_filter:
        allow = set(neg_run_filter)
        neg_specs = [s for s in neg_specs if s["name"] in allow]

    if limit is not None and limit > 0:
        # In --limit mode, pick paired accelerating + negative runs so DPO twins are guaranteed
        # Priority ordering puts exact (N, seed) twins first when limit <= 3
        twin_order_pos = ["astra-castle-02", "sol-solo-01-b", "astra-castle-n3-01", "astra-castle-n20-02"]
        pos_specs.sort(key=lambda s: (twin_order_pos.index(s["name"]) if s["name"] in twin_order_pos else 99, s["name"]))
        twin_order_neg = ["terra-castle-02", "neon-solo-01-b", "neon-castle-n3-01"]
        neg_specs.sort(key=lambda s: (twin_order_neg.index(s["name"]) if s["name"] in twin_order_neg else 99, s["name"]))
        pos_specs = pos_specs[:limit]
        neg_specs = neg_specs[:limit]

    pos_wakes_all: list[ExtractedWake] = []
    pos_summaries: list[dict[str, Any]] = []
    for spec in pos_specs:
        wakes, sm = extract_wakes_from_observer(spec, runs_root, prompt_mode=prompt_mode, positive_only=True)
        pos_wakes_all.extend(wakes)
        pos_summaries.append(sm)

    pos_wakes_capped = cap_sleep_only_turns(pos_wakes_all, max_sleep_only_per_seat=max_sleep_only_per_seat)

    neg_wakes_all: list[ExtractedWake] = []
    neg_summaries: list[dict[str, Any]] = []
    for spec in neg_specs:
        wakes, sm = extract_wakes_from_observer(spec, runs_root, prompt_mode=prompt_mode, positive_only=False)
        neg_wakes_all.extend(wakes)
        neg_summaries.append(sm)

    sft_records = [wake_to_sft_record(w, prompt_mode=prompt_mode) for w in pos_wakes_capped]
    dpo_records = build_contrastive_dpo_pairs(
        pos_wakes_capped,
        neg_wakes_all,
        prompt_mode=prompt_mode,
        max_pairs_per_neg_run=max_dpo_per_neg_run,
    )

    # Full schema and privacy validation across every emitted record
    sft_invalid = 0
    sft_sample_errors: list[str] = []
    for i, rec in enumerate(sft_records):
        errs = validate_sft_record(rec)
        if errs:
            sft_invalid += 1
            if len(sft_sample_errors) < 5:
                sft_sample_errors.append(f"sft[{i}]: {errs}")

    dpo_invalid = 0
    dpo_sample_errors: list[str] = []
    for i, rec in enumerate(dpo_records):
        errs = validate_dpo_record(rec)
        if errs:
            dpo_invalid += 1
            if len(dpo_sample_errors) < 5:
                dpo_sample_errors.append(f"dpo[{i}]: {errs}")

    sep_report = verify_positive_negative_separation(sft_records, dpo_records)

    sft_prompt_lens = [r["meta"]["prompt_tokens"] for r in sft_records]
    sft_asst_lens = [r["meta"]["assistant_tokens"] for r in sft_records]
    sft_total_lens = [r["meta"]["total_tokens"] for r in sft_records]
    dpo_chosen_lens = [r["meta"]["chosen_tokens"] for r in dpo_records]
    dpo_rejected_lens = [r["meta"]["rejected_tokens"] for r in dpo_records]

    arch_counts = Counter(r["meta"]["archetype"] for r in sft_records)
    model_counts = Counter(r["meta"]["model"] for r in sft_records)
    dpo_failure_counts = Counter(r["meta"]["rejected_failure_mode"] for r in dpo_records)
    dpo_match_tiers = Counter(r["meta"]["match_tier"] for r in dpo_records)
    train_seeds = sorted({r["meta"]["seed"] for r in sft_records})

    stats = {
        "schema_version_sft": SCHEMA_VERSION_SFT,
        "schema_version_dpo": SCHEMA_VERSION_DPO,
        "elapsed_seconds": round(time.time() - t0, 2),
        "prompt_mode": prompt_mode,
        "tokenizer": R.TOKENIZER,
        "tokens_exact": all(r["meta"]["tokens_exact"] for r in sft_records) if sft_records else True,
        "limit": limit,
        "accelerating_runs_processed": len(pos_specs),
        "negative_runs_processed": len(neg_specs),
        "sft_raw_before_sleep_cap": len(pos_wakes_all),
        "sft_extracted_count": len(sft_records),
        "dpo_extracted_count": len(dpo_records),
        "train_seeds_used": train_seeds,
        "locked_eval_seeds_disjoint": not (set(train_seeds) & set(LOCKED_DOWNSTREAM_EVAL_SEEDS)),
        "sft_by_archetype": dict(arch_counts),
        "sft_by_teacher_model": dict(model_counts),
        "dpo_by_failure_mode": dict(dpo_failure_counts),
        "dpo_by_match_tier": dict(dpo_match_tiers),
        "token_lengths": {
            "sft_prompt_tokens": token_distribution(sft_prompt_lens),
            "sft_assistant_tokens": token_distribution(sft_asst_lens),
            "sft_total_tokens": token_distribution(sft_total_lens),
            "dpo_chosen_tokens": token_distribution(dpo_chosen_lens),
            "dpo_rejected_tokens": token_distribution(dpo_rejected_lens),
        },
        "schema_validation": {
            "sft_valid": len(sft_records) - sft_invalid,
            "sft_invalid": sft_invalid,
            "sft_sample_errors": sft_sample_errors,
            "dpo_valid": len(dpo_records) - dpo_invalid,
            "dpo_invalid": dpo_invalid,
            "dpo_sample_errors": dpo_sample_errors,
            "all_valid": (sft_invalid == 0 and dpo_invalid == 0 and sep_report["pass"]),
        },
        "separation_check": sep_report,
        "per_run_positive": pos_summaries,
        "per_run_negative": neg_summaries,
    }
    return sft_records, dpo_records, stats


def write_jsonl(path: Path, records: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as fh:
        for rec in records:
            line = json.dumps(rec, ensure_ascii=False)
            priv = check_privacy_clean(line)
            if priv:
                raise RuntimeError(f"PRIVACY GUARD ABORT before write to {path}: {priv}")
            fh.write(line + "\n")


def _default_corpus_json() -> Path | None:
    candidate = ROOT.parent / "Eridu" / "viewer" / "public" / "corpus" / "eridu-all-runs-corpus.json"
    return candidate if candidate.is_file() else None


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description="Extract zero-refusal closed-loop SFT and contrastive DPO JSONL from Open Eridu observer exports."
    )
    ap.add_argument("--runs-root", type=Path, default=ROOT / "runs", help="Directory containing <run>/export/observer/")
    ap.add_argument("--corpus-json", type=Path, default=_default_corpus_json(), help="Path to eridu-all-runs-corpus.json")
    ap.add_argument("--out-sft", type=Path, default=None, help="Output SFT JSONL path")
    ap.add_argument("--out-dpo", type=Path, default=None, help="Output contrastive DPO JSONL path")
    ap.add_argument("--out-stats", type=Path, default=None, help="Optional JSON stats report path")
    ap.add_argument("--prompt-mode", choices=("canonical", "compact"), default="canonical")
    ap.add_argument("--limit", type=int, default=None, help="Limit to first N positive and N negative runs")
    ap.add_argument("--include-all-negatives", action="store_true", help="Include all 5 stalled/reversal runs")
    ap.add_argument("--max-sleep-only-per-seat", type=int, default=3, help="Cap pure sleep-only SFT turns per seat")
    ap.add_argument("--max-dpo-per-neg-run", type=int, default=120, help="Max DPO pairs per negative run")
    ap.add_argument("--dry-run", action="store_true", help="Run full extraction and validation without writing JSONL")
    args = ap.parse_args(argv)

    sft_records, dpo_records, stats = run_extraction_pipeline(
        runs_root=args.runs_root,
        corpus_json=args.corpus_json,
        prompt_mode=args.prompt_mode,
        limit=args.limit,
        include_all_negatives=args.include_all_negatives,
        max_sleep_only_per_seat=args.max_sleep_only_per_seat,
        max_dpo_per_neg_run=args.max_dpo_per_neg_run,
    )

    if not args.dry_run:
        if args.out_sft:
            write_jsonl(args.out_sft, sft_records)
        if args.out_dpo:
            write_jsonl(args.out_dpo, dpo_records)
    if args.out_stats:
        args.out_stats.parent.mkdir(parents=True, exist_ok=True)
        args.out_stats.write_text(json.dumps(stats, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(json.dumps(stats, indent=2, ensure_ascii=False))
    return 0 if stats["schema_validation"]["all_valid"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
