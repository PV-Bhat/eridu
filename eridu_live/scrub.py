"""Privacy & redaction pipeline for Project ERiDU v13 (Layers 1 to 4).

Layer 1: Secrets (API keys, tokens, JWTs, PEM private keys, .env secrets, high-entropy blobs).
         BLOCKS sending before a decree ever leaves the composer or reaches a prompt.
Layer 2: Patterns (emails, phone numbers with '+' or separators, URLs, Windows/POSIX paths,
         @handles, IPv4/IPv6, SSN, card numbers). Preserves plain game numbers, coordinates,
         day numbers, and Eridu identifiers.
Layer 3: Personal word list (OS username, hostname, git name/email, plus user-added words).
         Case-insensitive whole-word / boundary matching. Kept strictly local.
Layer 4: Agent text scan for submission bundling and side-by-side redaction diff preview.

Never echoes raw secret values in error messages or redaction reports.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import getpass
import math
import re
import socket
import subprocess
from typing import Iterable

# Control characters, ANSI escapes, BiDi override chars, lone UTF-16 surrogates.
_ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")
_CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_BIDI_RE = re.compile(r"[\u202a-\u202e\u2066-\u2069]")
_SURROGATE_RE = re.compile(r"[\ud800-\udfff]")
_NEWLINE_RE = re.compile(r"[\r\n]+")

# Layer 1: Secret patterns (category, compiled regex)
_SECRET_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("pem_private_key", re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----")),
    ("anthropic_key", re.compile(r"\bsk-ant-[A-Za-z0-9_-]{16,}")),
    ("openai_key", re.compile(r"\bsk-(?:proj|svcacct)-[A-Za-z0-9_-]{16,}")),
    ("openai_key", re.compile(r"\bsk-[A-Za-z0-9]{20,}")),
    ("google_api_key", re.compile(r"\bAIza[0-9A-Za-z_-]{30,}")),
    ("github_token", re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}")),
    ("github_token", re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}")),
    ("aws_access_key", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("slack_token", re.compile(r"\bxox[bpoas]-[0-9A-Za-z-]{16,}")),
    ("jwt", re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{3,}")),
    ("bearer_token", re.compile(r"\bBearer\s+[A-Za-z0-9._~+/-]{16,}={0,2}", re.I)),
    (
        "dotenv_secret",
        re.compile(
            r"\b[A-Z][A-Z0-9_]{1,40}(?:API_KEY|SECRET_KEY|SECRET|PASSWORD|PASSWD|TOKEN|PRIVATE_KEY)\s*=\s*['\"]?[^\s'\"]{6,}['\"]?"
        ),
    ),
)

_HIGH_ENTROPY_HEX_RE = re.compile(r"(?<![A-Za-z0-9])[0-9a-fA-F]{40,}(?![A-Za-z0-9])")
_HIGH_ENTROPY_B64_RE = re.compile(r"(?<![A-Za-z0-9+/=])[A-Za-z0-9+/]{32,}={1,2}(?![A-Za-z0-9+/=])")

# Layer 2: PII patterns (order matters: URL & email before paths and handles!)
_URL_RE = re.compile(r"\b(?:https?|file)://[^\s<>'\"`]+", re.I)
_EMAIL_RE = re.compile(r"(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?![A-Za-z0-9._%+-])")
_WIN_PATH_RE = re.compile(
    r"(?:[A-Za-z]:\\(?:[^\s<>'\"`|,;()]+\\)*[^\s<>'\"`|,;()]+|\\\\[A-Za-z0-9._-]+\\[^\s<>'\"`|,;()]+)"
)
_POSIX_PATH_RE = re.compile(
    r"(?<![A-Za-z0-9._-])/(?:Users|home|etc|var|opt|root|tmp|private)/[^\s<>'\"`|,;()]+"
)
_IPV6_RE = re.compile(r"(?<![0-9A-Fa-f:])(?:[0-9A-Fa-f]{1,4}:){7}[0-9A-Fa-f]{1,4}(?![0-9A-Fa-f:])")
_IPV4_RE = re.compile(
    r"(?<![0-9.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![0-9.])"
)
_SSN_RE = re.compile(r"(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)")
_CARD_RE = re.compile(r"(?<!\d)(?:\d{4}[-\s]){3}\d{4}(?!\d)")
# Phone requires '+' prefix OR separators/parens so plain game integers (1000, 123456, 9876543210) NEVER match.
_PHONE_RE = re.compile(
    r"(?<!\d)(?:"
    r"\+\d{1,3}[\s.-]?(?:\(\d{1,4}\)|\d{1,4})(?:[\s.-]?\d{2,4}){2,4}"
    r"|\(\d{3}\)\s*\d{3}[-\s.]\d{4}"
    r"|\d{3}[-\s.]\d{3}[-\s.]\d{4}"
    r")(?!\d)"
)
_HANDLE_RE = re.compile(r"(?<![A-Za-z0-9._%+-])@[A-Za-z][A-Za-z0-9_]{1,31}\b")


def _shannon_entropy(s: str) -> float:
    if not s:
        return 0.0
    counts: dict[str, int] = {}
    for ch in s:
        counts[ch] = counts.get(ch, 0) + 1
    n = len(s)
    return -sum((c / n) * math.log2(c / n) for c in counts.values())


def sanitize_decree_chars(text: str) -> str:
    """Collapse newlines and strip control/ANSI/BiDi/surrogate chars so decrees cannot forge headings."""
    if not isinstance(text, str):
        return ""
    s = _ANSI_RE.sub("", text)
    s = _SURROGATE_RE.sub("\ufffd", s)
    s = _BIDI_RE.sub("", s)
    s = _CTRL_RE.sub("", s)
    s = _NEWLINE_RE.sub(" ", s)
    return re.sub(r"[ \t]{2,}", " ", s).strip()


def detect_secrets(text: str) -> list[str]:
    """Return deduplicated secret category names found in `text`. Never returns raw secret text."""
    if not text:
        return []
    found: list[str] = []
    seen: set[str] = set()

    def add(cat: str) -> None:
        if cat not in seen:
            seen.add(cat)
            found.append(cat)

    for cat, pat in _SECRET_PATTERNS:
        if pat.search(text):
            add(cat)
    for m in _HIGH_ENTROPY_HEX_RE.finditer(text):
        tok = m.group(0)
        if _shannon_entropy(tok) >= 3.2:
            add("high_entropy_hex")
            break
    for m in _HIGH_ENTROPY_B64_RE.finditer(text):
        tok = m.group(0)
        if _shannon_entropy(tok) >= 4.0 and re.search(r"[A-Z]", tok) and re.search(r"[a-z]", tok) and re.search(r"\d", tok):
            add("high_entropy_b64")
            break
    return found


def redact_secrets(text: str) -> tuple[str, list[str]]:
    """Replace secret spans with [SECRET] (used only in Layer 4 agent-text scanning)."""
    cats = detect_secrets(text)
    if not cats:
        return text, []
    out = text
    for _, pat in _SECRET_PATTERNS:
        out = pat.sub("[SECRET]", out)

    def _sub_hex(m: re.Match[str]) -> str:
        return "[SECRET]" if _shannon_entropy(m.group(0)) >= 3.2 else m.group(0)

    def _sub_b64(m: re.Match[str]) -> str:
        tok = m.group(0)
        if _shannon_entropy(tok) >= 4.0 and re.search(r"[A-Z]", tok) and re.search(r"[a-z]", tok) and re.search(r"\d", tok):
            return "[SECRET]"
        return tok

    out = _HIGH_ENTROPY_HEX_RE.sub(_sub_hex, out)
    out = _HIGH_ENTROPY_B64_RE.sub(_sub_b64, out)
    return out, cats


_CACHED_LOCAL_WORDS: tuple[str, ...] | None = None


def default_personal_words() -> tuple[str, ...]:
    """Gather local-only personal identifiers (OS user, hostname, git name/email). Never exported."""
    global _CACHED_LOCAL_WORDS
    if _CACHED_LOCAL_WORDS is not None:
        return _CACHED_LOCAL_WORDS
    words: list[str] = []
    try:
        user = getpass.getuser().strip()
        if len(user) >= 3 and user.lower() not in {"user", "admin", "root", "owner", "runner"}:
            words.append(user)
    except Exception:
        pass
    try:
        host = socket.gethostname().strip()
        if len(host) >= 4 and host.lower() not in {"localhost", "desktop", "laptop"}:
            words.append(host)
    except Exception:
        pass
    for key in ("user.name", "user.email"):
        try:
            proc = subprocess.run(
                ["git", "config", "--get", key],
                capture_output=True,
                text=True,
                timeout=2,
            )
            val = proc.stdout.strip()
            if val:
                words.append(val)
                if key == "user.name":
                    for part in val.split():
                        if len(part) >= 3:
                            words.append(part)
        except Exception:
            pass
    # Deduplicate longest-first so multi-word names match before individual tokens
    dedup = sorted({w for w in words if len(w) >= 3}, key=lambda s: (-len(s), s.lower()))
    _CACHED_LOCAL_WORDS = tuple(dedup)
    return _CACHED_LOCAL_WORDS


def _strip_trailing_punct(token: str) -> tuple[str, str]:
    """Split trailing sentence punctuation off URLs/paths so punctuation survives."""
    trail = ""
    while token and token[-1] in ".,;:!?)":
        trail = token[-1] + trail
        token = token[:-1]
    return token, trail


def scrub_patterns(text: str) -> tuple[str, list[dict]]:
    """Layer 2: Replace PII patterns with placeholders while preserving game numbers."""
    redactions: list[dict] = []
    out = text

    def _apply(pat: re.Pattern[str], label: str, tag: str, keep_punct: bool = False) -> None:
        nonlocal out
        count = 0

        def repl(m: re.Match[str]) -> str:
            nonlocal count
            count += 1
            if keep_punct:
                _, trail = _strip_trailing_punct(m.group(0))
                return tag + trail
            return tag

        out = pat.sub(repl, out)
        if count:
            redactions.append({"layer": 2, "kind": label, "replacement": tag, "count": count})

    _apply(_URL_RE, "url", "[URL]", keep_punct=True)
    _apply(_EMAIL_RE, "email", "[EMAIL]")
    _apply(_WIN_PATH_RE, "path", "[PATH]", keep_punct=True)
    _apply(_POSIX_PATH_RE, "path", "[PATH]", keep_punct=True)
    _apply(_IPV6_RE, "ip", "[IP]")
    _apply(_IPV4_RE, "ip", "[IP]")
    _apply(_CARD_RE, "card", "[CARD]")
    _apply(_SSN_RE, "ssn", "[SSN]")
    _apply(_PHONE_RE, "phone", "[PHONE]")
    _apply(_HANDLE_RE, "handle", "[HANDLE]")
    return out, redactions


def scrub_personal_words(text: str, words: Iterable[str]) -> tuple[str, list[dict]]:
    """Layer 3: Case-insensitive whole-word / boundary matching for local personal words."""
    clean_words = sorted({w.strip() for w in words if isinstance(w, str) and len(w.strip()) >= 2},
                         key=lambda s: (-len(s), s.lower()))
    if not clean_words:
        return text, []
    out = text
    total = 0
    for word in clean_words:
        pat = re.compile(r"(?<![A-Za-z0-9_])" + re.escape(word) + r"(?![A-Za-z0-9_])", re.I)
        out, n = pat.subn("[REDACTED]", out)
        total += n
    redactions = [{"layer": 3, "kind": "personal_word", "replacement": "[REDACTED]", "count": total}] if total else []
    return out, redactions


class SecretBlockedError(ValueError):
    """Raised when Layer 1 detects a secret. Error message contains categories only, never raw secrets."""

    def __init__(self, categories: list[str]):
        self.categories = list(categories)
        super().__init__(f"blocked:{','.join(self.categories)}")


@dataclass(frozen=True)
class ScrubResult:
    blocked: bool
    secret_categories: tuple[str, ...]
    cleaned: str
    redactions: tuple[dict, ...] = field(default_factory=tuple)
    byte_length: int = 0
    over_limit: bool = False

    def to_dict(self) -> dict:
        return {
            "blocked": self.blocked,
            "secret_categories": list(self.secret_categories),
            "cleaned": "" if self.blocked else self.cleaned,
            "redactions": list(self.redactions),
            "byte_length": self.byte_length,
            "over_limit": self.over_limit,
            "notice": "Checked for personal details. Read it before you publish.",
        }


def scrub_decree(
    text: str,
    *,
    personal_words: Iterable[str] | None = None,
    use_default_personal_words: bool = True,
    max_bytes: int = 400,
) -> ScrubResult:
    """Run Layers 1, 2, and 3 on a decree draft.

    Layer 1 detects secrets on the raw input BEFORE sanitization/redaction and blocks sending.
    """
    raw = text if isinstance(text, str) else ""
    cats = detect_secrets(raw)
    if cats:
        return ScrubResult(
            blocked=True,
            secret_categories=tuple(cats),
            cleaned="",
            redactions=tuple({"layer": 1, "kind": c, "replacement": "[BLOCKED]", "count": 1} for c in cats),
            byte_length=0,
            over_limit=False,
        )
    sanitized = sanitize_decree_chars(raw)
    after_l2, r2 = scrub_patterns(sanitized)
    words: list[str] = []
    if use_default_personal_words:
        words.extend(default_personal_words())
    if personal_words is not None:
        words.extend(personal_words)
    after_l3, r3 = scrub_personal_words(after_l2, words)
    # Re-check secrets after collapsing just in case
    cats2 = detect_secrets(after_l3)
    if cats2:
        return ScrubResult(
            blocked=True,
            secret_categories=tuple(cats2),
            cleaned="",
            redactions=tuple({"layer": 1, "kind": c, "replacement": "[BLOCKED]", "count": 1} for c in cats2),
            byte_length=0,
            over_limit=False,
        )
    b_len = len(after_l3.encode("utf-8"))
    return ScrubResult(
        blocked=False,
        secret_categories=(),
        cleaned=after_l3,
        redactions=tuple(r2 + r3),
        byte_length=b_len,
        over_limit=b_len > max_bytes,
    )


@dataclass(frozen=True)
class AgentScrubResult:
    cleaned: str
    changed: bool
    had_secrets: bool
    secret_categories: tuple[str, ...]
    redactions: tuple[dict, ...]


def scrub_agent_text(
    text: str,
    *,
    personal_words: Iterable[str] | None = None,
    use_default_personal_words: bool = True,
) -> AgentScrubResult:
    """Layer 4: Scan agent posts, messages, notes, and replies during bundling (never crashes)."""
    if not isinstance(text, str) or not text:
        return AgentScrubResult(cleaned=text or "", changed=False, had_secrets=False, secret_categories=(), redactions=())
    after_l1, secret_cats = redact_secrets(text)
    r1 = [{"layer": 1, "kind": c, "replacement": "[SECRET]", "count": 1} for c in secret_cats]
    after_l2, r2 = scrub_patterns(after_l1)
    words: list[str] = []
    if use_default_personal_words:
        words.extend(default_personal_words())
    if personal_words is not None:
        words.extend(personal_words)
    after_l3, r3 = scrub_personal_words(after_l2, words)
    return AgentScrubResult(
        cleaned=after_l3,
        changed=after_l3 != text,
        had_secrets=bool(secret_cats),
        secret_categories=tuple(secret_cats),
        redactions=tuple(r1 + r2 + r3),
    )
