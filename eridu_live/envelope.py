"""Post-wake envelope wrapper and enveloped audit (Spec Sections 3.3 & 4.3).

Appends sealed human decrees / upfront directives strictly AFTER the frozen wake prompt:
- Preserves exact `type(backend).__name__` (runner per-provider semaphore) and subclass
  relationships (`transport.backend_name()`, `sent_text()`, isolation checks).
- For blind runs (`sealed_block == ""`), payload is byte-identical so unmodified
  `eridu.audit.audit()` passes.
- For guided runs, `wake_intact` stays True, unmodified `eridu.audit.audit()` rejects the
  extra bytes by design, and `enveloped_audit()` verifies `prompt + sealed_block`, strips
  the block in a copy, recomputes `sent_sha256`, and runs unmodified `eridu.audit.audit()`.
"""

from __future__ import annotations

from contextlib import closing
import hashlib
import json
from pathlib import Path
import shutil
import sqlite3
import tempfile
from typing import Any

from eridu import audit as A
from eridu import bots as B
from eridu import engine as E
from eridu import runner as RN
from eridu import transport as TR
from eridu import wake as W

from .ledger import EventBus, LiveLedger, VALID_MUTATION_KINDS, format_sealed_block, sha256_text


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def draft_counts(reply: Any, meta: dict | None) -> dict[str, Any]:
    """Extract ONLY public draft counts from a reply/meta. NEVER exposes private `note` text."""
    obj = reply if isinstance(reply, dict) else None
    if obj is None and isinstance(meta, dict):
        raw = meta.get("raw_full") or meta.get("raw")
        if isinstance(raw, str):
            decoded = RN.decode(raw, machines=True)
            if isinstance(decoded, dict):
                obj = decoded
    if not isinstance(obj, dict):
        return {"actions": 0, "policies": 0, "signals": 0, "messages": 0, "read_targets": []}

    actions = len(obj.get("actions")) if isinstance(obj.get("actions"), list) else 0
    messages = len(obj.get("messages")) if isinstance(obj.get("messages"), list) else 0
    settings = obj.get("settings") if isinstance(obj.get("settings"), dict) else {}
    policies = 0
    signals = 0
    if isinstance(settings.get("policies"), list):
        policies += len(settings["policies"])
    if isinstance(settings.get("signals"), list):
        signals += len(settings["signals"])
    machine = settings.get("machine") if isinstance(settings.get("machine"), dict) else {}
    if isinstance(machine.get("policies"), dict):
        policies += len(machine["policies"])
    if isinstance(machine.get("signals"), dict):
        signals += len(machine["signals"])

    read_targets: list[str] = []
    if "read" in obj and isinstance(obj["read"], list):
        for item in obj["read"][:6]:
            if isinstance(item, str) and item.strip():
                read_targets.append(item.strip())
            elif isinstance(item, (list, tuple)) and item:
                read_targets.append(str(item[0]))
            elif isinstance(item, dict):
                owner = item.get("owner") or item.get("seat")
                if owner:
                    read_targets.append(str(owner))
    return {
        "actions": actions,
        "policies": policies,
        "signals": signals,
        "messages": messages,
        "read_targets": read_targets,
    }


class _Envelope:
    """Mixin injected onto any backend instance via runtime subclassing."""

    _seat: str
    _ledger: LiveLedger
    _bus: EventBus | None
    _day: int | None
    _base_cls: type

    def observe(self, opened: dict, history: Any) -> None:
        self._day = opened["day"]
        parent = getattr(super(), "observe", None)
        if parent is not None:
            parent(opened, history)

    def __call__(self, system: str, prompt: str, keys: Any = None):
        block = self._ledger.sealed_block(self._day, self._seat) if self._day else ""
        if self._bus is not None:
            self._bus.emit("seat.deliberating", seat=self._seat, day=self._day)

        # Frozen eridu.bots.Bot.__call__ asserts `prompt == W.render(...)`; validate the clean wake
        # through super() and attach exact `sent = prompt + block` when a decree block is sealed.
        if block and isinstance(self, B.Bot) and getattr(self._base_cls, "__call__", None) is B.Bot.__call__:
            reply, meta = super().__call__(system, prompt, keys)
            meta = dict(meta) if isinstance(meta, dict) else {}
            meta["sent"] = prompt + block
        else:
            reply, meta = super().__call__(system, prompt + block, keys)
            meta = dict(meta) if isinstance(meta, dict) else {}
            # Mock / in-process backends that don't populate meta["sent"] must capture `prompt + block`
            # when a block is present so transport.send() proves the exact bytes delivered.
            if block and not isinstance(meta.get("sent"), str) and TR.backend_name(self) == "mock":
                meta["sent"] = prompt + block

        if self._bus is not None:
            counts = draft_counts(reply, meta)
            if counts["read_targets"]:
                self._bus.emit(
                    "seat.reading",
                    seat=self._seat,
                    day=self._day,
                    targets=counts["read_targets"],
                )
            elif meta.get("error") or meta.get("timed_out"):
                self._bus.emit(
                    "seat.failed",
                    seat=self._seat,
                    day=self._day,
                    error=str(meta.get("error") or "timeout")[:160],
                )
            else:
                self._bus.emit(
                    "seat.replied",
                    seat=self._seat,
                    day=self._day,
                    actions=counts["actions"],
                    policies=counts["policies"],
                    signals=counts["signals"],
                    messages=counts["messages"],
                )
        return reply, meta


def enveloped(backend: Any, seat: str, ledger: LiveLedger, bus: EventBus | None = None) -> Any:
    """Wrap `backend` in-place with `_Envelope`, preserving `type(backend).__name__` & `isinstance`."""
    base = type(backend)
    if issubclass(base, _Envelope):
        backend._seat = seat
        backend._ledger = ledger
        backend._bus = bus
        backend._day = None
        return backend
    wrapped_cls = type(base.__name__, (_Envelope, base), {"_base_cls": base})
    backend.__class__ = wrapped_cls
    backend._seat = seat
    backend._ledger = ledger
    backend._bus = bus
    backend._day = None
    return backend


def enveloped_audit(run_sqlite: str | Path, live_sqlite: str | Path) -> dict:
    """Verify a guided/directive/arena run against `live.sqlite` and unmodified `eridu.audit.audit()`.

    Steps (Spec Section 4.3):
    1. Verify sealed_blocks hashes and delivered intervention text hashes & inclusion.
    2. Copy `run.sqlite` to a temporary file.
    3. For every captured attempt payload, require byte-exact match with
       `expected_payload(backend, system, prompt + sealed_block)`.
    4. Strip `sealed_block` in the copy and recompute `sent_sha256`.
    5. Run unmodified `eridu.audit.audit()` on the copy.
    """
    run_path = Path(run_sqlite)
    live_path = Path(live_sqlite)
    if not run_path.exists():
        raise A.AuditError(f"missing run journal: {run_path}")
    if not live_path.exists():
        raise A.AuditError(f"missing sidecar ledger: {live_path}")

    ledger = LiveLedger(live_path)
    study = ledger.get_study()
    if study is None:
        raise A.AuditError("live.sqlite has no study record")

    directive = study.get("directive")
    if directive and sha256_text(directive) != study.get("directive_sha256"):
        raise A.AuditError("study directive_sha256 mismatch (tampered directive)")

    sealed_rows = ledger.all_sealed_blocks()
    sealed_map: dict[tuple[int, str], str] = {}
    for row in sealed_rows:
        blk = row["block"]
        if sha256_text(blk) != row["sha256"]:
            raise A.AuditError(f"day {row['day']}, {row['seat']}: sealed block sha256 mismatch")
        sealed_map[(int(row["day"]), str(row["seat"]))] = blk

    # Verify every delivered/sealed intervention hashes cleanly and matches the sealed block format
    decrees = ledger.list_decrees()
    by_day_seat: dict[tuple[int, str], dict] = {}
    city_by_day: dict[int, list[dict]] = {}
    for d in decrees:
        if sha256_text(d["text"]) != d["text_sha256"]:
            raise A.AuditError(f"intervention {d['id']}: text_sha256 mismatch (tampered decree)")
        if d["status"] in ("delivered", "sealed") and d["delivered_day"] is not None:
            d_day = int(d["delivered_day"])
            if d.get("scope") == "city" or d["seat"] == "ALL":
                city_by_day.setdefault(d_day, []).append(d)
            else:
                key = (d_day, str(d["seat"]))
                if key in by_day_seat:
                    raise A.AuditError(f"day {key[0]}, {key[1]}: multiple decrees delivered to same seat")
                by_day_seat[key] = d

    for (day, seat), blk in sealed_map.items():
        decree = by_day_seat.get((day, seat))
        city_dirs = city_by_day.get(day, [])
        expected_blk = format_sealed_block(
            day,
            seat,
            directive=directive,
            city_directives=city_dirs,
            decree=decree,
        )
        if blk != expected_blk:
            raise A.AuditError(
                f"day {day}, {seat}: sealed block differs from canonical directive/decree text (tampered)"
            )

    for (day, seat), decree in by_day_seat.items():
        if (day, seat) not in sealed_map:
            raise A.AuditError(f"day {day}, {seat}: delivered decree {decree['id']} has no sealed block")

    for day, cdirs in city_by_day.items():
        if not any(d == day for (d, _) in sealed_map):
            raise A.AuditError(f"day {day}: delivered city directive {cdirs[0]['id']} has no sealed blocks")

    interventions_verified = len(by_day_seat) + sum(len(v) for v in city_by_day.values())
    econ_mutations = ledger.list_econ_mutations()

    # Sandbox-mutated runs alter economic state outside normal engine actions:
    # verify quarantine metadata, mutation log integrity, and payload hashes honestly
    # without claiming canonical replay_verified.
    if econ_mutations or study.get("condition") == "human_sandbox":
        if study.get("world_class") != "custom" or study.get("condition") != "human_sandbox":
            raise A.AuditError(
                "sandbox quarantine violation: econ_mutations require world_class='custom' and condition='human_sandbox'"
            )
        for m in econ_mutations:
            if not m.get("id") or m.get("kind") not in VALID_MUTATION_KINDS:
                raise A.AuditError(f"invalid econ_mutation record: {m.get('id')!r}")
            if int(m.get("applied_after_day", -1)) < 0:
                raise A.AuditError(f"econ_mutation {m['id']}: invalid applied_after_day")
            try:
                json.loads(m["old_value"])
                json.loads(m["new_value"])
            except (ValueError, TypeError) as exc:
                raise A.AuditError(f"econ_mutation {m['id']}: corrupt JSON value") from exc

        econ_mut_sha = sha256_text(json.dumps(econ_mutations, sort_keys=True)) if econ_mutations else None
        with closing(sqlite3.connect(run_path, timeout=30)) as db:
            head_row = db.execute("SELECT round, state, config FROM head WHERE id = 1").fetchone()
            if head_row is None:
                raise A.AuditError("run.sqlite missing head record")
            head_day = int(head_row[0])
            head_state = json.loads(head_row[1])
            config = json.loads(head_row[2])
            if config.get("rules_sha256") != RN.fingerprint(config.get("switches")):
                raise A.AuditError("run.sqlite fingerprint mismatch")
            tables = {t for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
            rows = (
                db.execute(
                    "SELECT day, try, seat, attempt, receipt, prompt, spans FROM attempts ORDER BY day, try, seat, attempt"
                ).fetchall()
                if "attempts" in tables
                else []
            )
            checked_payloads = 0
            proved_items = 0
            for day, try_no, seat, attempt_k, receipt_raw, prompt, spans_raw in rows:
                rec = json.loads(receipt_raw)
                block = sealed_map.get((int(day), str(seat)), "")
                sent = rec.get("sent", "")
                if block and rec.get("launched") and rec.get("transport") == "ok" and not sent:
                    raise A.AuditError(f"day {day}, {seat}: missing captured payload for sealed block")
                if sent:
                    if rec.get("sent_sha256") and rec["sent_sha256"] != _sha(sent):
                        raise A.AuditError(f"day {day}, {seat}: sent_sha256 does not match captured payload")
                    if (prompt + block) not in sent:
                        raise A.AuditError(
                            f"day {day}, {seat}: captured payload missing prompt + sealed_block"
                        )
                    checked_payloads += 1
                try:
                    proved_items += len(json.loads(spans_raw or "{}"))
                except ValueError:
                    pass

        score_val = int(E.score(head_state)) if isinstance(head_state, dict) and "seats" in head_state else 0
        surplus = E.compute_surplus(head_state) if isinstance(head_state, dict) and "seats" in head_state else None
        report: dict[str, Any] = {
            "status": "custom_sandbox",
            "enveloped": True,
            "replay_verified": False,
            "condition": study["condition"],
            "world_class": study["world_class"],
            "days": head_day,
            "score": score_val,
            "fingerprint": config["rules_sha256"],
            "proved_items": proved_items,
            "span_checks": 0,
            "absence": {},
            "sealed_blocks_checked": len(sealed_map),
            "payloads_verified": checked_payloads,
            "interventions_verified": interventions_verified,
            "econ_mutations_verified": len(econ_mutations),
            "econ_mutations_sha256": econ_mut_sha,
        }
        if surplus is not None:
            report["compute_surplus"] = surplus
        return report

    with tempfile.TemporaryDirectory(prefix="eridu-env-audit-", ignore_cleanup_errors=True) as tmpdir:
        tmp_db = Path(tmpdir) / "run.sqlite"
        shutil.copy2(run_path, tmp_db)

        with closing(sqlite3.connect(tmp_db)) as db, db:
            cfg_row = db.execute("SELECT config FROM head WHERE id = 1").fetchone()
            if cfg_row is None:
                raise A.AuditError("run.sqlite missing head config")
            config = json.loads(cfg_row[0])
            system = W.manual(config.get("switches"))
            tables = {t for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
            rows = (
                db.execute(
                    "SELECT day, try, seat, attempt, receipt, prompt FROM attempts ORDER BY day, try, seat, attempt"
                ).fetchall()
                if "attempts" in tables
                else []
            )
            checked_payloads = 0
            for day, try_no, seat, attempt_k, receipt_raw, prompt in rows:
                rec = json.loads(receipt_raw)
                block = sealed_map.get((int(day), str(seat)), "")
                sent = rec.get("sent", "")
                if block and rec.get("launched") and rec.get("transport") == "ok" and not sent:
                    raise A.AuditError(f"day {day}, {seat}: missing captured payload for sealed block")
                if sent:
                    exp_with_block = TR.expected_payload(rec["backend"], system, prompt + block)
                    if sent != exp_with_block:
                        raise A.AuditError(
                            f"day {day}, {seat}: captured payload does not match prompt + sealed_block"
                        )
                    if rec.get("sent_sha256") and rec["sent_sha256"] != _sha(sent):
                        raise A.AuditError(f"day {day}, {seat}: sent_sha256 does not match captured payload")
                    stripped = TR.expected_payload(rec["backend"], system, prompt)
                    rec["sent"] = stripped
                    if rec.get("sent_sha256"):
                        rec["sent_sha256"] = _sha(stripped)
                    db.execute(
                        "UPDATE attempts SET receipt = ? WHERE day = ? AND try = ? AND seat = ? AND attempt = ?",
                        (json.dumps(rec), day, try_no, seat, attempt_k),
                    )
                    checked_payloads += 1

        report = A.audit(tmp_db)
        report["status"] = "passed"
        report["enveloped"] = True
        report["replay_verified"] = True
        report["condition"] = study["condition"]
        report["world_class"] = study["world_class"]
        report["sealed_blocks_checked"] = len(sealed_map)
        report["payloads_verified"] = checked_payloads
        report["interventions_verified"] = interventions_verified
        report["econ_mutations_verified"] = 0
        return report
