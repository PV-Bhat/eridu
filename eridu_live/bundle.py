"""Layer 4 & Layer 5 Submission Bundle Builder & Redaction Diff Preview (Spec Sections 4.4-4.5).

Produces:
  - `submission_manifest.json` (config, study object, handle, consent flags, file SHA-256 hashes)
  - `replies.jsonl.gz` (accepted replies and lookups per seat and day, allowlisted receipt fields only)
  - `interventions.json` (scrubbed decrees and sealed-block hashes)
  - `audit_proof.json` (fingerprint, per-day state hashes, Reign & Legacy scores, audit result)

And provides `build_redaction_preview(run_dir)` for the mandatory side-by-side human review dialog.
"""

from __future__ import annotations

from contextlib import closing
import gzip
import hashlib
import json
from pathlib import Path
import sqlite3
from typing import Any, Iterable

from eridu import audit as A
from eridu import runner as RN

from .envelope import enveloped_audit
from .ledger import LiveLedger, sha256_text, utc_now_iso
from .scrub import scrub_agent_text

# Allowlist of receipt fields safe to bundle (Spec Section 4.5: NEVER include error strings/local paths!)
RECEIPT_ALLOWLIST = (
    "dispatch_ref",
    "seat",
    "round",
    "backend",
    "model_requested",
    "model_ids",
    "model_source",
    "effort",
    "transport",
    "wake_intact",
    "seconds",
    "usage",
    "cost_usd",
    "backend_retries",
)

PRIVACY_NOTICE = "Checked for personal details. Read it before you publish."


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _allowlisted_receipt(rec: dict) -> dict:
    return {k: rec.get(k) for k in RECEIPT_ALLOWLIST if k in rec}


def _scan_run_texts(
    run_dir: Path,
    *,
    personal_words: Iterable[str] | None = None,
    use_default_personal_words: bool = True,
) -> dict[str, Any]:
    """Read accepted replies, public posts/messages, and decrees, running Layer 4 scan."""
    db_path = run_dir / "run.sqlite"
    live_path = run_dir / "live.sqlite"
    if not db_path.exists():
        raise FileNotFoundError(f"missing run.sqlite in {run_dir}")

    with closing(sqlite3.connect(db_path, timeout=30)) as db:
        head_day, head_state_raw, cfg_raw = db.execute("SELECT round, state, config FROM head WHERE id = 1").fetchone()
        config = json.loads(cfg_raw)
        tables = {t for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        attempt_rows = (
            db.execute(
                "SELECT day, try, seat, attempt, receipt, reply, accepted, pin_status "
                "FROM attempts WHERE accepted = 1 ORDER BY day, try, seat, attempt"
            ).fetchall()
            if "attempts" in tables
            else []
        )

    ledger = LiveLedger(live_path) if live_path.exists() else None
    decrees = ledger.list_decrees() if ledger is not None else []
    sealed_blocks = ledger.all_sealed_blocks() if ledger is not None else []
    econ_mutations = ledger.list_econ_mutations() if ledger is not None else []

    diff_items: list[dict[str, Any]] = []
    replies_out: list[dict[str, Any]] = []
    agent_text_changed = False
    secrets_found_in_agent_text = False

    for day, try_no, seat, attempt_k, receipt_raw, reply_raw, accepted, pin_status in attempt_rows:
        rec = json.loads(receipt_raw)
        reply_text = reply_raw or ""
        scanned = scrub_agent_text(
            reply_text,
            personal_words=personal_words,
            use_default_personal_words=use_default_personal_words,
        )
        if scanned.changed:
            agent_text_changed = True
            if scanned.had_secrets:
                secrets_found_in_agent_text = True
            diff_items.append(
                {
                    "kind": "agent_reply",
                    "day": int(day),
                    "seat": str(seat),
                    "attempt": int(attempt_k),
                    "original": "[HIDDEN_SECRET_IN_ORIGINAL]" if scanned.had_secrets else reply_text,
                    "redacted": scanned.cleaned,
                    "had_secrets": scanned.had_secrets,
                    "redactions": list(scanned.redactions),
                }
            )
        replies_out.append(
            {
                "day": int(day),
                "try": int(try_no),
                "seat": str(seat),
                "attempt": int(attempt_k),
                "pin_status": pin_status,
                "reply_original": reply_text,
                "reply_scrubbed": scanned.cleaned,
                "changed": scanned.changed,
                "receipt": _allowlisted_receipt(rec),
            }
        )

    for d in decrees:
        diff_items.append(
            {
                "kind": "decree",
                "id": d["id"],
                "day": d["delivered_day"] or (d["written_after_day"] + 1),
                "seat": d["seat"],
                "status": d["status"],
                "author_kind": d["author_kind"],
                "original": d["text"],  # raw text was never written to disk!
                "redacted": d["text"],
                "had_secrets": False,
                "redactions": d.get("redactions") or [],
            }
        )

    return {
        "head_day": int(head_day),
        "config": config,
        "replies": replies_out,
        "decrees": decrees,
        "sealed_blocks": sealed_blocks,
        "econ_mutations": econ_mutations,
        "diff_items": diff_items,
        "agent_text_changed": agent_text_changed,
        "secrets_found_in_agent_text": secrets_found_in_agent_text,
    }


def _preview_from_scan(rdir: Path, scan: dict[str, Any]) -> dict[str, Any]:
    replay_impact = (
        "Redacting agent text prevents exact server replay verification; this submission will stay self_reported."
        if scan["agent_text_changed"]
        else "No agent reply changes needed; this run remains eligible for replay_verified."
    )
    return {
        "run_id": rdir.name,
        "notice": PRIVACY_NOTICE,
        "agent_text_changed": scan["agent_text_changed"],
        "secrets_found_in_agent_text": scan["secrets_found_in_agent_text"],
        "replay_impact": replay_impact,
        "expected_verification_tier": "self_reported" if scan["agent_text_changed"] else "replay_verified",
        "diff_items": scan["diff_items"],
        "counts": {
            "total_replies": len(scan["replies"]),
            "redacted_replies": sum(1 for r in scan["replies"] if r["changed"]),
            "decrees": len(scan["decrees"]),
        },
    }


def build_redaction_preview(
    run_dir: str | Path,
    *,
    personal_words: Iterable[str] | None = None,
    use_default_personal_words: bool = True,
) -> dict[str, Any]:
    """Layer 5: Build the side-by-side redaction diff preview JSON for human review."""
    rdir = Path(run_dir)
    scan = _scan_run_texts(
        rdir,
        personal_words=personal_words,
        use_default_personal_words=use_default_personal_words,
    )
    return _preview_from_scan(rdir, scan)


def _per_day_state_hashes(run_dir: Path, head_day: int) -> dict[str, str]:
    """Hash each exported snapshot (or head state) for `audit_proof.json`."""
    hashes: dict[str, str] = {}
    for sub in ("export/observer/snapshots", "live/observer/snapshots"):
        snap_dir = run_dir / sub
        if snap_dir.exists():
            for d in range(0, head_day + 1):
                p = snap_dir / f"day-{d:03d}.json"
                if p.exists():
                    hashes[str(d)] = _sha256_bytes(p.read_bytes())
            if hashes:
                return hashes
    return hashes


def build_bundle(
    run_dir: str | Path,
    out_dir: str | Path | None = None,
    *,
    handle: str = "anonymous",
    publish_transcripts: bool = False,
    apply_agent_redactions: bool = True,
    personal_words: Iterable[str] | None = None,
    use_default_personal_words: bool = True,
    verified_audit_report: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build the four submission bundle files (Spec Section 4.5)."""
    rdir = Path(run_dir)
    bdir = Path(out_dir) if out_dir is not None else (rdir / "bundle")
    bdir.mkdir(parents=True, exist_ok=True)

    scan = _scan_run_texts(
        rdir,
        personal_words=personal_words,
        use_default_personal_words=use_default_personal_words,
    )
    db_path = rdir / "run.sqlite"
    live_path = rdir / "live.sqlite"
    ledger = LiveLedger(live_path) if live_path.exists() else None
    study_row = ledger.get_study() if ledger is not None else None
    condition = study_row["condition"] if study_row else "blind_standard"

    if verified_audit_report is not None:
        audit_report = verified_audit_report
        audit_kind = "frozen" if not audit_report.get("enveloped", False) else "enveloped"
    elif condition == "blind_standard":
        audit_report = A.audit(db_path)
        audit_kind = "frozen"
    else:
        audit_report = enveloped_audit(db_path, live_path)
        audit_kind = "enveloped"

    # Read Act II score if present
    legacy_info = None
    act2_engine_id = None
    mo_path = rdir / "machine_only.json"
    if mo_path.exists():
        try:
            mo = json.loads(mo_path.read_text(encoding="utf-8"))
            series = mo.get("series") or {}
            if series:
                last_day = max(int(k) for k in series)
                legacy_info = {"day": last_day, "score": int(series[str(last_day)])}
                act2_engine_id = mo.get("engine_id")
        except Exception:
            pass

    agent_redacted = bool(apply_agent_redactions and scan["agent_text_changed"])
    is_sandbox = condition == "human_sandbox" or audit_report.get("status") == "custom_sandbox"
    verification_tier = "custom_sandbox" if is_sandbox else "self_reported"  # local bundle before server replay (Spec 4.6)

    # 1. replies.jsonl.gz
    reply_lines: list[bytes] = []
    for row in scan["replies"]:
        chosen_reply = row["reply_scrubbed"] if apply_agent_redactions else row["reply_original"]
        # Always redact secrets in exported replies even if apply_agent_redactions is False!
        if scan["secrets_found_in_agent_text"]:
            chosen_reply = row["reply_scrubbed"]
        entry = {
            "day": row["day"],
            "try": row["try"],
            "seat": row["seat"],
            "attempt": row["attempt"],
            "pin_status": row["pin_status"],
            "reply": chosen_reply,
            "receipt": row["receipt"],
        }
        reply_lines.append((json.dumps(entry, ensure_ascii=False, sort_keys=True) + "\n").encode("utf-8"))
    replies_gz_bytes = gzip.compress(b"".join(reply_lines), mtime=0)
    (bdir / "replies.jsonl.gz").write_bytes(replies_gz_bytes)

    # 2. interventions.json (scrubbed decrees + sealed-block hashes only)
    interventions_doc = {
        "condition": condition,
        "directive_sha256": study_row["directive_sha256"] if study_row else None,
        "decrees": [
            {
                "id": d["id"],
                "seat": d["seat"],
                "scope": d.get("scope", "seat"),
                "written_after_day": d["written_after_day"],
                "delivered_day": d["delivered_day"],
                "text": d["text"],
                "text_sha256": d["text_sha256"],
                "author_kind": d["author_kind"],
                "status": d["status"],
                "compose_seconds": d["compose_seconds"],
                "redactions": d["redactions"],
            }
            for d in scan["decrees"]
        ],
        "sealed_blocks": [
            {"day": int(b["day"]), "seat": str(b["seat"]), "sha256": str(b["sha256"])}
            for b in scan["sealed_blocks"]
        ],
        "econ_mutations": scan["econ_mutations"],
    }
    interventions_bytes = json.dumps(interventions_doc, ensure_ascii=False, indent=2, sort_keys=True).encode("utf-8")
    (bdir / "interventions.json").write_bytes(interventions_bytes)

    # 3. audit_proof.json
    audit_proof_doc = {
        "fingerprint": audit_report["fingerprint"],
        "audit_kind": audit_kind,
        "status": str(audit_report.get("status") or "passed"),
        "days": int(audit_report["days"]),
        "reign": {"day": int(audit_report["days"]), "score": int(audit_report["score"])},
        "legacy": legacy_info,
        "proved_items": int(audit_report["proved_items"]),
        "span_checks": int(audit_report["span_checks"]),
        "day_state_hashes": _per_day_state_hashes(rdir, int(audit_report["days"])),
        "agent_text_redacted": agent_redacted,
        "replay_eligible": (not agent_redacted) and (not is_sandbox),
        "econ_mutations_verified": int(audit_report.get("econ_mutations_verified", 0)),
        "econ_mutations_sha256": audit_report.get("econ_mutations_sha256"),
    }
    audit_proof_bytes = json.dumps(audit_proof_doc, ensure_ascii=False, indent=2, sort_keys=True).encode("utf-8")
    (bdir / "audit_proof.json").write_bytes(audit_proof_bytes)

    # 4. submission_manifest.json
    file_hashes = {
        "replies.jsonl.gz": _sha256_bytes(replies_gz_bytes),
        "interventions.json": _sha256_bytes(interventions_bytes),
        "audit_proof.json": _sha256_bytes(audit_proof_bytes),
    }
    study_block = (
        ledger.study_manifest_block(
            act1_engine_id="python-v11.1",
            act2_engine_id=act2_engine_id,
            verification_tier=verification_tier,
        )
        if ledger is not None
        else {"condition": condition, "world_class": "canonical", "verification_tier": verification_tier}
    )
    manifest_doc = {
        "schema": "eridu-submission-v13",
        "created_at": utc_now_iso(),
        "run_id": rdir.name,
        "handle": str(handle or "anonymous")[:64],
        "notice": PRIVACY_NOTICE,
        "consent": {
            "publish_transcripts": bool(publish_transcripts),
            "reviewed_redaction_preview": True,
        },
        "config": {
            "seats": scan["config"]["seats"],
            "seed": scan["config"]["seed"],
            "days": scan["config"]["days"],
            "claimed_models": scan["config"]["models"],
            "switches": scan["config"].get("switches", {}),
            "rules_sha256": scan["config"].get("rules_sha256"),
        },
        "study": study_block,
        "reign": audit_proof_doc["reign"],
        "legacy": legacy_info,
        "files": file_hashes,
        "bundle_sha256": sha256_text(json.dumps(file_hashes, sort_keys=True)),
    }
    manifest_bytes = json.dumps(manifest_doc, ensure_ascii=False, indent=2, sort_keys=True).encode("utf-8")
    (bdir / "submission_manifest.json").write_bytes(manifest_bytes)

    return {
        "bundle_dir": str(bdir),
        "manifest": manifest_doc,
        "preview": _preview_from_scan(rdir, scan),
    }
