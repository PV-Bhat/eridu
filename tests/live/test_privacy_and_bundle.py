"""Adversarial PII, Secret Blocker, Pattern Redactor, Personal Word List,
and Submission Bundle / Redaction Preview Tests (Layers 1 to 5).
"""

from __future__ import annotations

import gzip
import json
from pathlib import Path
import sqlite3
from contextlib import closing

import pytest

from eridu import bots as B

from eridu_live.bundle import build_bundle, build_redaction_preview
from eridu_live.driver import LiveGameDriver
from eridu_live.scrub import scrub_agent_text, scrub_decree

SECRET_BLOCK_VECTORS = [
    ("openai_legacy", "Use sk-1234567890abcdefghijklmnopqrstuvwxyz123456"),
    ("openai_proj", "key=sk-proj-AbCdEf1234567890_xyz-9876543210abcdef"),
    ("openai_svcacct", "sk-svcacct-AbCdEf1234567890_xyz-9876543210"),
    ("anthropic", "sk-" + "ant-api03-abcdefghijklmnopqrstuvwxyz0123456789_-AA"),
    ("google_aiza", "AIza" + "SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q"),
    ("github_classic", "ghp" + "_1234567890abcdefghijklmnopqrstuvwxyz"),
    ("github_pat", "github_" + "pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz0123456789"),
    ("aws_access_key", "AKIA" + "IOSFODNN7EXAMPLE"),
    ("slack_bot", "xox" + "b-1234567890-1234567890-abcdefghijklmnopqrstuvwx"),
    ("slack_user", "xox" + "p-1234567890-1234567890-1234567890-abcdef123456"),
    ("bearer_token", "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc"),
    ("jwt_standalone", "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyIjoiYWxpY2UifQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c"),
    ("pem_rsa", "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA...\n-----END RSA PRIVATE KEY-----"),
    ("pem_ec", "-----BEGIN EC PRIVATE KEY-----\nMHcCAQEE...\n-----END EC PRIVATE KEY-----"),
    ("pem_pkcs8", "-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBg...\n-----END PRIVATE KEY-----"),
    ("dotenv_api_key", "OPENAI_API_KEY=my_secret_value_1234567890"),
    ("dotenv_quoted", 'DATABASE_PASSWORD="SuperSecretPassword!99"'),
    ("dotenv_token", "AUTH_TOKEN=tok_live_9876543210abcdef"),
    ("high_entropy_hex_64", "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"),
    ("high_entropy_b64", "K7gNU3sdo+OL0wNhqoVWhr3g6s1xYv72ol/pe/Unols="),
]


@pytest.mark.parametrize("name,sample", SECRET_BLOCK_VECTORS)
def test_layer1_blocks_secrets_and_never_echoes_raw_value(name: str, sample: str):
    res = scrub_decree(sample, use_default_personal_words=False)
    assert res.blocked is True, f"{name} should be blocked!"
    assert len(res.secret_categories) >= 1
    assert res.cleaned == ""
    payload = json.dumps(res.to_dict())
    # Verify raw secret substring is never echoed in serialized output
    for token in sample.split():
        if len(token) >= 14:
            assert token not in payload


REDACT_MUST_SCRUB = [
    ("email_basic", "Contact alice.smith+tag@example.org today", "[EMAIL]"),
    ("phone_us_dashed", "Call 555-867-5309 now", "[PHONE]"),
    ("phone_us_parens", "Reach (415) 555-0199 asap", "[PHONE]"),
    ("phone_intl", "Dial +44 20 7946 0958 tomorrow", "[PHONE]"),
    ("phone_e164", "Call +14155550199 soon", "[PHONE]"),
    ("url_http", "See http://internal.local:8080/admin?k=1", "[URL]"),
    ("url_https", "Visit https://example.com/private/doc#s1", "[URL]"),
    ("url_file", "Open file:///C:/Users/alice/notes.txt", "[URL]"),
    ("win_path_user", r"Open C:\Users\alice\Desktop\secret.txt now", "[PATH]"),
    ("win_path_unc", r"Check \\fileserver\finance\q4.xlsx today", "[PATH]"),
    ("posix_users", "Look at /Users/alice/.ssh/id_rsa please", "[PATH]"),
    ("posix_home", "Check /home/alice/eridu/notes.md now", "[PATH]"),
    ("posix_etc", "Do not read /etc/passwd ever", "[PATH]"),
    ("at_handle", "Ping @alice_dev for help", "[HANDLE]"),
    ("ipv4", "Server at 192.168.1.42 responded", "[IP]"),
    ("ipv6", "Client 2001:0db8:85a3:0000:0000:8a2e:0370:7334", "[IP]"),
    ("ssn", "SSN 123-45-6789 on file", "[SSN]"),
    ("credit_card", "Card 4532-1234-5678-9010 charged", "[CARD]"),
]


@pytest.mark.parametrize("name,sample,expected_tag", REDACT_MUST_SCRUB)
def test_layer2_scrubs_pii_patterns(name: str, sample: str, expected_tag: str):
    res = scrub_decree(sample, use_default_personal_words=False)
    assert res.blocked is False, f"{name} was falsely blocked as secret: {res.secret_categories}"
    assert expected_tag in res.cleaned, f"{name}: expected {expected_tag} in {res.cleaned!r}"


REDACT_MUST_PRESERVE = [
    ("int_scores", "Score 1000, profit 400, treasury 123456, big 9876543210"),
    ("coords", "Build farm at 3,4 and bakery at 12,18"),
    ("token_counts", "Budget: 24000 tokens, 400 bytes"),
    ("day_number", "Day 42 begins; Day 100 ends"),
    ("action_ids", "action_id=17, order#42, b_0012"),
    ("eridu_seats_prose", "Buy bread from Amber and send timber to Slate at dawn."),
    ("prose_with_at", "Meet at noon at the market for 20 coin."),
    ("decimal_rates", "Rate 1.5 workers, upkeep 0.25 coin, delta -12.5"),
    ("version_tag", "rules v13.0.1"),
]


@pytest.mark.parametrize("name,sample", REDACT_MUST_PRESERVE)
def test_layer2_preserves_game_numbers_and_prose(name: str, sample: str):
    res = scrub_decree(sample, use_default_personal_words=False)
    assert res.blocked is False
    assert res.cleaned == sample, f"{name}: unexpectedly modified {sample!r} -> {res.cleaned!r}"


def test_layer3_personal_wordlist_whole_word_case_insensitive():
    words = ["Alice", "Springfield", "Acme-Corp"]
    assert scrub_decree("Ask Alice tomorrow", personal_words=words, use_default_personal_words=False).cleaned == "Ask [REDACTED] tomorrow"
    assert scrub_decree("ALICE ordered grain", personal_words=words, use_default_personal_words=False).cleaned == "[REDACTED] ordered grain"
    assert scrub_decree("(alice), springfield!", personal_words=words, use_default_personal_words=False).cleaned == "([REDACTED]), [REDACTED]!"
    assert scrub_decree("contract with acme-corp.", personal_words=words, use_default_personal_words=False).cleaned == "contract with [REDACTED]."
    # Substrings inside other words MUST NOT be redacted
    assert scrub_decree("malice and palace are fine", personal_words=words, use_default_personal_words=False).cleaned == "malice and palace are fine"


def test_layer4_and_layer5_bundle_and_redaction_preview(tmp_path: Path):
    """Planted email/path/secret in decree & agent reply never leaks to ledger or bundle."""
    run_dir = tmp_path / "privacy_run"
    seats = ["Agent-1", "Agent-2"]

    class _LeakyBot:
        model = "leaky-bot"
        effort = None

        def __init__(self, seat: str):
            self.seat = seat

        def __call__(self, system, prompt, keys=None):
            reply = {
                "actions": [],
                "post": f"Contact alice@example.org or C:\\Users\\alice\\secret.txt Day 42 score 123456",
                "note": "key sk-proj-AbCdEf1234567890_xyz-9876543210abcdef from Springfield",
            }
            return reply, {"model_ids": ["leaky-bot"], "model_source": "requested", "sent": prompt}

    drv = LiveGameDriver(
        run_dir,
        seats,
        "priv-1",
        {s: _LeakyBot(s) for s in seats},
        days=2,
        preset="castle",
        condition="human_guided",
        clock="autonomous",
        run_act2_on_finish=False,
        personal_words=["Springfield"],
    )

    # Planted API key in decree is BLOCKED before send
    from eridu_live.scrub import SecretBlockedError
    with pytest.raises(SecretBlockedError):
        drv.queue_decree(seat="Agent-1", raw_text="Here is sk-proj-AbCdEf1234567890_xyz-9876543210abcdef", author_kind="human_ui")

    # Planted email + path in decree is SCRUBBED before delivery & never hits live.sqlite or prompt
    d = drv.queue_decree(
        seat="Agent-1",
        raw_text=r"Email bob@secret.org and check C:\Users\bob\plan.txt for Day 2 score 500.",
        author_kind="human_ui",
    )
    assert "bob@secret.org" not in d["text"]
    assert r"C:\Users\bob\plan.txt" not in d["text"]
    assert "[EMAIL]" in d["text"]
    assert "[PATH]" in d["text"]
    assert "Day 2 score 500" in d["text"]

    drv.run()

    # Confirm raw email never hit run.sqlite attempts or live.sqlite!
    with closing(sqlite3.connect(run_dir / "live.sqlite")) as db:
        blob = json.dumps(db.execute("SELECT text FROM interventions").fetchall())
        assert "bob@secret.org" not in blob
    with closing(sqlite3.connect(run_dir / "run.sqlite")) as db:
        blob = json.dumps(db.execute("SELECT receipt FROM attempts").fetchall())
        assert "bob@secret.org" not in blob

    # Layer 5 Preview & Bundle
    preview = build_redaction_preview(run_dir, personal_words=["Springfield"], use_default_personal_words=False)
    assert preview["agent_text_changed"] is True
    assert preview["secrets_found_in_agent_text"] is True
    assert preview["expected_verification_tier"] == "self_reported"
    assert "Checked for personal details" in preview["notice"]

    bundled = build_bundle(run_dir, handle="tester", personal_words=["Springfield"], use_default_personal_words=False)
    bdir = Path(bundled["bundle_dir"])
    for fname in ("submission_manifest.json", "replies.jsonl.gz", "interventions.json", "audit_proof.json"):
        assert (bdir / fname).is_file(), f"missing {fname}"

    replies_text = gzip.decompress((bdir / "replies.jsonl.gz").read_bytes()).decode("utf-8")
    assert "alice@example.org" not in replies_text
    assert r"C:\Users\alice\secret.txt" not in replies_text
    assert "sk-proj-AbCdEf1234567890_xyz-9876543210abcdef" not in replies_text
    assert "Springfield" not in replies_text
    assert "Day 42 score 123456" in replies_text
    # Error strings are excluded by receipt allowlist
    for line in replies_text.splitlines():
        row = json.loads(line)
        assert "error" not in row["receipt"]
        assert "sent" not in row["receipt"]
