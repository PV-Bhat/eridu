#!/usr/bin/env python3
"""Zero-rubber-stamp independent PR verifier for OpenEridu community city submissions.

Validates:
  1. Strict path safety (no symlinks, path traversal, dotfiles, leading `./` or `/`,
     executables, or ANY unlisted extra file not declared in `submission.json["files"]`).
  2. Exact per-file SHA-256 verification AND mandatory canonical `bundleSha256` match.
  3. Honest 3-tier evidence verification:
       - `verified_vanilla`: `mode == "reference"`, `customMods == []`,
         `rules_sha256 == CANONICAL_RULES_SHA256`, AND full independent deterministic replay.
       - `verified_custom_mod`: `mode == "reference"`, non-empty `customMods`,
         `rules_sha256 == compute_rules_sha256(customMods)` (HARD ERROR on mismatch),
         AND full independent deterministic replay.
       - `self_reported`: REQUIRED for `mode == "llm"` (HARD ERROR if an LLM bundle claims
         `verified_vanilla` or `verified_custom_mod`). Audits every static/structural/hash/
         score-height/ledger/snapshot/policy invariant without replaying live LLM sampling.
  4. `city_theme.json` strict `#rrggbb` hex & mood enum sanitization.
  5. Independent blueprint verification (`modular_v1` 5-key canonical hash + `archcode_v1`):
       - Enforces `totalHeightMeters <= max_height_for_score(city_score)` on EVERY blueprint.
       - For ANY `archCode` blueprint, executes `compile_archcode_isolated(..., timeout_sec=5.0)`
         FIRST in an isolated subprocess and passes `compiled_result` into `validate_blueprint`
         so untrusted `archCode` NEVER runs in-process! Asserts exact `canonical_primitives_hash`.
       - Enforces strict bundle-relative `previews/<safe>.png` paths.
  6. Complete compute-conservation & cultural-adoption ledger audit across `ledger.json` &
     `summary.json` requiring ALL 6 conservation fields (`initialComputeTotal`,
     `computeStipendTotal`, `computeBurned`, `computeRemaining`, `licenseDebits`, `licenseCredits`).
  7. Exhaustive contiguous `1..days` snapshot validation, policy transfer `qty`/`requestedQty`/
     `clamped` & `eventKind` separation checks, `machine_only.json` integrity, and FULL
     5-dimension deterministic replay (final totals, full daily score series `1..days`,
     certified blueprint IDs + canonical hashes, complete Act II score series, and ledger totals).

Usage:
  python tools/verify_submission.py submissions/openeridu-ziggurat-metro-01
  python tools/verify_submission.py --all [--json]
"""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass, field
import hashlib
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from openeridu.archcode import (  # noqa: E402
    ArchCodeCompileResult,
    canonical_primitives_hash as _arch_canonical_primitives_hash,
    compile_archcode_isolated,
)
from openeridu.blueprint import (  # noqa: E402
    TIER_COMPUTE_COSTS,
    canonical_blueprint_hash,
    validate_blueprint,
)
from openeridu import economy as _economy_mod  # noqa: E402
from openeridu.economy import (  # noqa: E402
    CANONICAL_RULES_SHA256,
    compute_rules_sha256,
)
from openeridu.modules import (  # noqa: E402
    canonical_modular_spec_hash,
    max_height_for_score,
)

try:
    from openeridu import theme as _theme_mod  # type: ignore  # noqa: E402
except Exception:
    _theme_mod = None

try:
    from openeridu import sim as _sim_mod  # type: ignore  # noqa: E402
except Exception:
    _sim_mod = None

ALLOWED_EXTENSIONS: frozenset[str] = frozenset(
    {".json", ".jsonl", ".png", ".jpg", ".jpeg", ".webp", ".md", ".txt"}
)
FORBIDDEN_EXTENSIONS: frozenset[str] = frozenset(
    {
        ".py",
        ".pyc",
        ".js",
        ".mjs",
        ".cjs",
        ".ts",
        ".tsx",
        ".jsx",
        ".sh",
        ".bash",
        ".bat",
        ".cmd",
        ".ps1",
        ".exe",
        ".dll",
        ".so",
        ".dylib",
        ".wasm",
        ".html",
        ".htm",
        ".svg",
    }
)
MAX_FILE_BYTES = 2_600_000  # 2.6 MB per single file
MAX_BUNDLE_BYTES = 8_500_000  # 8.5 MB hard bundle cap
MAX_FILE_COUNT = 650

# Crash-safety budgets matching OpenEridu ArchCode specification
ARCH_MAX_CODE_BYTES = 32_768
ARCH_MAX_OPS = 50_000
ARCH_MAX_PRIMITIVES = 6_000
ARCH_MAX_TRIANGLES_EST = 60_000
ARCH_MAX_XZ_METERS = 40.0
ARCH_MAX_Y_METERS = 320.0
ARCH_TIMEOUT_SEC = 5.0

SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{1,79}$")
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
PREVIEW_REL_RE = re.compile(r"^previews/[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}\.png$")

THEME_ALLOWED_KEYS: frozenset[str] = frozenset(
    {
        "id",
        "name",
        "skyTopHex",
        "skyHorizonHex",
        "fogHex",
        "sunHex",
        "ambientHex",
        "accentHex",
        "waterHex",
        "mood",
    }
)
THEME_HEX_KEYS: frozenset[str] = frozenset(
    {"skyTopHex", "skyHorizonHex", "fogHex", "sunHex", "ambientHex", "accentHex", "waterHex"}
)
THEME_MOODS: frozenset[str] = frozenset({"golden_hour", "kiln_twilight", "lapis_dawn", "desert_noon"})
VALID_PRIMITIVE_KINDS: frozenset[str] = frozenset(
    {
        "box",
        "cylinder",
        "cone",
        "prism",
        "sphere",
        "dome",
        "torus",
        "arch",
        "extrude_polygon",
        "loft",
        "tube_path",
    }
)
VALID_VERIFIED_STATUSES: frozenset[str] = frozenset(
    {"verified_vanilla", "verified_custom_mod", "self_reported"}
)
VALID_EVENT_KINDS: frozenset[str] = frozenset(
    {"policy_transfer", "license_payment", "harbor_sale", "production", "consumption", "build"}
)
REQUIRED_LEDGER_FIELDS: tuple[str, ...] = (
    "initialComputeTotal",
    "computeStipendTotal",
    "computeBurned",
    "computeRemaining",
    "licenseDebits",
    "licenseCredits",
)


@dataclass
class VerificationReport:
    slug: str
    bundle_dir: str
    valid: bool
    verified_status: str = "unverified"
    custom_mods: list[str] = field(default_factory=list)
    mode: str = "reference"
    author: str = ""
    title: str = ""
    engine_version: str = ""
    file_count: int = 0
    total_bytes: int = 0
    bundle_sha256: str = ""
    blueprint_count: int = 0
    total_towers: int = 0
    adoption_rate: float = 0.0
    highest_tier: int = 1
    days: int = 0
    agents: int = 0
    score: int = 0
    replay_verified: bool = False
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _is_finite(val: Any) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(float(val))


def _safe_int(val: Any) -> int | None:
    if isinstance(val, bool):
        return None
    if isinstance(val, int):
        return val
    if isinstance(val, float) and math.isfinite(val) and val.is_integer():
        return int(val)
    if isinstance(val, str) and val.strip().lstrip("-").isdigit():
        try:
            return int(val.strip())
        except ValueError:
            return None
    return None


def _is_clean_rel_posix_path(rel: Any) -> bool:
    """Reject empty paths, backslashes, leading `/` or `./`, `..`, empty segments, or dotfiles."""
    if not isinstance(rel, str) or not rel:
        return False
    if "\\" in rel or rel.startswith("/") or rel.startswith("./") or rel.endswith("/"):
        return False
    parts = rel.split("/")
    for part in parts:
        if not part or part in (".", "..") or part.startswith("."):
            return False
    return True


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def compute_bundle_sha256(file_hashes: dict[str, str]) -> str:
    """Deterministic digest over all sorted relative files except `submission.json` itself."""
    lines = [
        f"{rel}|{digest}"
        for rel, digest in sorted(file_hashes.items())
        if rel != "submission.json"
    ]
    return hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest()


def canonical_primitives_hash(primitives: list[dict[str, Any]]) -> str:
    """Exact canonical SHA-256 over compiled ArchPrimitiveOp[] IR (delegates to openeridu.archcode)."""
    return _arch_canonical_primitives_hash(primitives)


def _load_json(path: Path, errors: list[str], label: str) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        errors.append(f"Invalid JSON in {label}: {exc}")
        return None


def _validate_theme_dict(theme: Any, errors: list[str]) -> None:
    if not isinstance(theme, dict):
        errors.append("city_theme.json must be a JSON object")
        return
    if _theme_mod is not None:
        fn = getattr(_theme_mod, "validate_theme", None) or getattr(_theme_mod, "validate_city_theme", None)
        if callable(fn):
            try:
                res = fn(theme)
                if isinstance(res, tuple) and len(res) >= 2 and isinstance(res[0], bool):
                    if not res[0]:
                        errs = res[1] if isinstance(res[1], list) else [str(res[1])]
                        errors.extend(f"city_theme.json: {e}" for e in errs)
                elif hasattr(res, "valid") and not res.valid:
                    errs = getattr(res, "errors", ["invalid theme"])
                    errors.extend(f"city_theme.json: {e}" for e in errs)
            except Exception as exc:
                errors.append(f"city_theme.json validator failed: {exc}")
    unknown = set(theme.keys()) - THEME_ALLOWED_KEYS
    if unknown:
        errors.append(f"city_theme.json contains non-whitelisted keys: {sorted(unknown)}")
    for req in ("id", "name"):
        v = theme.get(req)
        if not isinstance(v, str) or not v.strip() or len(v) > 80:
            errors.append(f"city_theme.json.{req} must be a non-empty string (<= 80 chars)")
    for k in THEME_HEX_KEYS:
        if k in theme and theme[k] is not None:
            v = theme[k]
            if not isinstance(v, str) or not HEX_RE.match(v):
                errors.append(f"city_theme.json.{k} must be a valid #rrggbb hex color (got {v!r})")
    if "mood" in theme and theme["mood"] is not None:
        if theme["mood"] not in THEME_MOODS:
            errors.append(f"city_theme.json.mood must be one of {sorted(THEME_MOODS)} (got {theme['mood']!r})")


def _validate_primitives_ir(primitives: Any, label: str, errors: list[str]) -> None:
    if not isinstance(primitives, list):
        errors.append(f"{label}: primitives must be a list")
        return
    if len(primitives) > ARCH_MAX_PRIMITIVES:
        errors.append(f"{label}: primitives count {len(primitives)} exceeds budget {ARCH_MAX_PRIMITIVES}")
        return
    est_tris = 0
    for idx, op in enumerate(primitives):
        if not isinstance(op, dict):
            errors.append(f"{label}: primitive[{idx}] must be an object")
            return
        kind = op.get("kind")
        if kind not in VALID_PRIMITIVE_KINDS:
            errors.append(f"{label}: primitive[{idx}] unsupported kind {kind!r}")
            return
        pos = op.get("pos")
        if not isinstance(pos, list) or len(pos) != 3 or not all(_is_finite(c) for c in pos):
            errors.append(f"{label}: primitive[{idx}] invalid pos {pos!r}")
            return
        px, py, pz = float(pos[0]), float(pos[1]), float(pos[2])
        if abs(px) > ARCH_MAX_XZ_METERS or abs(pz) > ARCH_MAX_XZ_METERS or py < 0.0 or py > ARCH_MAX_Y_METERS:
            errors.append(
                f"{label}: primitive[{idx}] pos ({px:.2f}, {py:.2f}, {pz:.2f}) outside spatial bounds "
                f"(|x|,|z|<={ARCH_MAX_XZ_METERS}m, 0.0<=y<={ARCH_MAX_Y_METERS}m)"
            )
            return
        for num_field in ("w", "d", "h", "rBot", "rTop", "r", "tube"):
            if num_field in op and op[num_field] is not None:
                if not _is_finite(op[num_field]) or float(op[num_field]) < 0 or float(op[num_field]) > ARCH_MAX_Y_METERS:
                    errors.append(f"{label}: primitive[{idx}].{num_field} out of safe bounds")
                    return
        mat = op.get("material")
        if not isinstance(mat, dict):
            errors.append(f"{label}: primitive[{idx}] missing material object")
            return
        col = mat.get("color")
        if not isinstance(col, str) or not HEX_RE.match(col):
            errors.append(f"{label}: primitive[{idx}].material.color must be #rrggbb (got {col!r})")
            return
        if "emissive" in mat and mat["emissive"] is not None:
            if not isinstance(mat["emissive"], str) or not HEX_RE.match(mat["emissive"]):
                errors.append(f"{label}: primitive[{idx}].material.emissive must be #rrggbb")
                return
        if "opacity" in mat and mat["opacity"] is not None:
            if not _is_finite(mat["opacity"]) or not (0.05 <= float(mat["opacity"]) <= 1.0):
                errors.append(f"{label}: primitive[{idx}].material.opacity out of [0.05, 1.0]")
                return
        sides = int(op.get("sides", 12)) if _is_finite(op.get("sides")) else 12
        if kind == "box":
            est_tris += 12
        elif kind in ("cylinder", "cone", "prism"):
            est_tris += max(12, min(64, sides) * 4)
        elif kind in ("sphere", "dome", "torus"):
            est_tris += 96
        else:
            est_tris += 48
    if est_tris > ARCH_MAX_TRIANGLES_EST:
        errors.append(f"{label}: estimated triangles {est_tris} exceeds budget {ARCH_MAX_TRIANGLES_EST}")


def _compile_archcode_in_subprocess(code: str, timeout_sec: float = ARCH_TIMEOUT_SEC) -> ArchCodeCompileResult:
    """Always run untrusted ArchCode in an isolated subprocess with hard timeout (NEVER in-process)."""
    if callable(compile_archcode_isolated):
        return compile_archcode_isolated(code, timeout_sec=timeout_sec)

    empty_bounds = {"width": 0.0, "depth": 0.0, "height": 0.0}
    env = dict(os.environ)
    prev_pp = env.get("PYTHONPATH", "")
    env["PYTHONPATH"] = f"{REPO_ROOT}{os.pathsep}{prev_pp}" if prev_pp else str(REPO_ROOT)
    try:
        proc = subprocess.run(
            [sys.executable, "-m", "openeridu.archcode_worker"],
            input=json.dumps({"code": code}),
            capture_output=True,
            text=True,
            timeout=timeout_sec,
            cwd=str(REPO_ROOT),
            env=env,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=ARCH_MAX_OPS,
            triangles_est=0,
            capped=True,
            constituent_models=[],
            bounds=empty_bounds,
            errors=[f"ArchCode execution exceeded {timeout_sec:.1f}s timeout"],
        )
    except Exception as exc:
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=0,
            triangles_est=0,
            capped=False,
            constituent_models=[],
            bounds=empty_bounds,
            errors=[f"ArchCode worker execution failed: {exc}"],
        )
    if proc.returncode != 0 or not proc.stdout.strip():
        err_txt = (proc.stderr or proc.stdout or f"worker exit {proc.returncode}").strip()
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=0,
            triangles_est=0,
            capped=False,
            constituent_models=[],
            bounds=empty_bounds,
            errors=[f"ArchCode worker rejected program: {err_txt[:240]}"],
        )
    try:
        payload = json.loads(proc.stdout)
    except Exception as exc:
        return ArchCodeCompileResult(
            valid=False,
            primitives=[],
            ops_used=0,
            triangles_est=0,
            capped=False,
            constituent_models=[],
            bounds=empty_bounds,
            errors=[f"ArchCode worker returned invalid JSON: {exc}"],
        )
    return ArchCodeCompileResult(
        valid=bool(payload.get("valid", False)),
        primitives=list(payload.get("primitives") or []),
        ops_used=int(payload.get("opsUsed", payload.get("ops_used", 0)) or 0),
        triangles_est=int(payload.get("trianglesEst", payload.get("triangles_est", 0)) or 0),
        capped=bool(payload.get("capped", False)),
        constituent_models=list(payload.get("constituentModels") or []),
        bounds=dict(payload.get("bounds") or empty_bounds),
        errors=list(payload.get("errors") or []),
        warnings=list(payload.get("warnings") or []),
    )


def _verify_archcode_isolated(spec: dict[str, Any], label: str, errors: list[str]) -> ArchCodeCompileResult | None:
    """Compile any `archCode` in an isolated subprocess BEFORE `validate_blueprint` ever sees `spec`."""
    code = spec.get("archCode")
    compiled_res: ArchCodeCompileResult | None = None
    if code is not None:
        if not isinstance(code, str) or not code.strip():
            errors.append(f"{label}: archCode must be a non-empty string when present")
            return ArchCodeCompileResult(
                valid=False,
                primitives=[],
                ops_used=0,
                triangles_est=0,
                capped=False,
                constituent_models=[],
                bounds={"width": 0.0, "depth": 0.0, "height": 0.0},
                errors=["archCode must be a non-empty string"],
            )
        code_bytes = len(code.encode("utf-8"))
        if code_bytes > ARCH_MAX_CODE_BYTES:
            err_msg = f"archCode size {code_bytes} bytes exceeds {ARCH_MAX_CODE_BYTES} byte limit"
            errors.append(f"{label}: {err_msg}")
            return ArchCodeCompileResult(
                valid=False,
                primitives=[],
                ops_used=0,
                triangles_est=0,
                capped=True,
                constituent_models=[],
                bounds={"width": 0.0, "depth": 0.0, "height": 0.0},
                errors=[err_msg],
            )
        compiled_res = _compile_archcode_in_subprocess(code, timeout_sec=ARCH_TIMEOUT_SEC)
        if not compiled_res.valid or compiled_res.errors:
            errors.extend(f"{label}: archCode: {e}" for e in (compiled_res.errors or ["isolated compilation failed"]))
        else:
            if compiled_res.ops_used > ARCH_MAX_OPS:
                errors.append(f"{label}: archCode ops {compiled_res.ops_used} exceeds budget {ARCH_MAX_OPS}")
            _validate_primitives_ir(compiled_res.primitives, f"{label} (recompiled archCode)", errors)
            embedded = spec.get("primitives")
            if embedded is not None:
                if not isinstance(embedded, list):
                    errors.append(f"{label}: embedded primitives must be a list")
                else:
                    emb_hash = canonical_primitives_hash(embedded)
                    rec_hash = canonical_primitives_hash(compiled_res.primitives)
                    if emb_hash != rec_hash:
                        errors.append(
                            f"{label}: embedded primitives canonical hash ({emb_hash[:12]}) does not match "
                            f"independent archCode recompilation ({rec_hash[:12]})"
                        )
    if "primitives" in spec and spec["primitives"] is not None:
        _validate_primitives_ir(spec["primitives"], f"{label} (embedded primitives)", errors)
    return compiled_res


def _verify_machine_only(path: Path, base_day: int, errors: list[str]) -> dict[str, Any] | None:
    raw = _load_json(path, errors, "cache/machine_only.json")
    if not isinstance(raw, dict):
        return None
    series = raw.get("series")
    if not isinstance(series, dict) or len(series) < 2:
        errors.append("cache/machine_only.json: series must be an object with >= 2 day entries")
        return raw
    to_day = _safe_int(raw.get("to", 400))
    if to_day is None or to_day <= base_day:
        errors.append(f"cache/machine_only.json: invalid target day to={raw.get('to')!r}")
        return raw
    parsed: list[tuple[int, float]] = []
    for k, v in series.items():
        if not isinstance(k, str) or not k.isdigit():
            errors.append(f"cache/machine_only.json: non-integer day key {k!r}")
            return raw
        if not _is_finite(v) or float(v) < 0:
            errors.append(f"cache/machine_only.json: non-finite or negative score at day {k}")
            return raw
        parsed.append((int(k), float(v)))
    parsed.sort(key=lambda pair: pair[0])
    for i in range(1, len(parsed)):
        if parsed[i][0] != parsed[i - 1][0] + 1:
            errors.append(
                f"cache/machine_only.json: non-contiguous days between {parsed[i - 1][0]} and {parsed[i][0]}"
            )
            return raw
    if parsed[-1][0] > to_day:
        errors.append(f"cache/machine_only.json: lastDay {parsed[-1][0]} exceeds declared to={to_day}")
    return raw


def _verify_compute_ledger(
    ledger_doc: dict[str, Any],
    summary_doc: dict[str, Any],
    seats: list[str],
    verified_bp_tiers: dict[str, int],
    total_bp_compute: int,
    final_snapshot_compute_sum: float | None,
    errors: list[str],
    *,
    has_ledger_file: bool = False,
) -> None:
    """Strictly verify ALL 6 required conservation fields, zero-sum adoption/licensing, and real burn."""
    seat_set = set(seats)
    use_ledger = has_ledger_file or bool(ledger_doc)
    source = ledger_doc if use_ledger else summary_doc
    src_name = "cache/export/ledger.json" if use_ledger else "cache/export/summary.json"

    if has_ledger_file and not isinstance(ledger_doc, dict):
        errors.append("cache/export/ledger.json: present ledger file must be a JSON object")
        return

    # Require ALL 6 conservation fields unconditionally (never skip when omitted!)
    for req_field in REQUIRED_LEDGER_FIELDS:
        val = source.get(req_field)
        if not _is_finite(val) or float(val) < 0:
            errors.append(f"{src_name}: missing or invalid required conservation field {req_field!r} (got {val!r})")
        if use_ledger and summary_doc and req_field in summary_doc:
            sval = summary_doc.get(req_field)
            if not _is_finite(sval) or abs(float(sval) - float(val or 0.0)) > 1e-3:
                errors.append(
                    f"Ledger parity mismatch on {req_field}: ledger.json={val!r} != summary.json={sval!r}"
                )

    # SOL R8 P2-1: when cache/export/ledger.json is present on disk, NEVER silently fall back to summary.json!
    ledger_events = ledger_doc.get("events") if use_ledger else summary_doc.get("ledgerEvents")
    if ledger_events is None:
        errors.append(f"{src_name}: missing required ledger events array for compute conservation audit")
        return
    if not isinstance(ledger_events, list):
        errors.append(f"{src_name}: ledger events must be a list")
        return
    if use_ledger and isinstance(summary_doc, dict) and "ledgerEvents" in summary_doc:
        sum_ev = summary_doc.get("ledgerEvents")
        if not isinstance(sum_ev, list):
            errors.append("cache/export/summary.json: ledgerEvents must be a list")
        elif any(not isinstance(item, dict) for item in sum_ev):
            errors.append("cache/export/summary.json: ledgerEvents contains non-object entry")
        elif _canonical_ledger_events(ledger_events) != _canonical_ledger_events(sum_ev):
            errors.append(
                f"Ledger event parity mismatch: cache/export/ledger.json ({len(ledger_events)} events) "
                f"!= cache/export/summary.json.ledgerEvents ({len(sum_ev)} events)"
            )

    ledger_burned = 0.0
    ledger_license_compute = 0.0
    for idx, ev in enumerate(ledger_events):
        if not isinstance(ev, dict):
            errors.append(f"{src_name}.events[{idx}] must be an object")
            continue
        kind = ev.get("kind")
        if kind == "blueprint_submitted":
            bp_id = str(ev.get("blueprintId") or "")
            author = str(ev.get("originatorSeatId") or ev.get("authorSeat") or "")
            tier = _safe_int(ev.get("tier"))
            burned = ev.get("computeBurned")
            if bp_id not in verified_bp_tiers:
                errors.append(f"ledgerEvents[{idx}]: unknown blueprintId {bp_id!r}")
            if author not in seat_set:
                errors.append(f"ledgerEvents[{idx}]: unknown originatorSeatId/authorSeat {author!r}")
            if tier is None or not _is_finite(burned):
                errors.append(f"ledgerEvents[{idx}]: invalid tier or computeBurned")
                continue
            expected_min = TIER_COMPUTE_COSTS.get(tier, 0)
            if float(burned) < expected_min or float(burned) < 0:
                errors.append(
                    f"ledgerEvents[{idx}]: computeBurned={burned} below tier-{tier} minimum ({expected_min})"
                )
            ledger_burned += float(burned)
        elif kind == "blueprint_licensed":
            bp_id = str(ev.get("blueprintId") or "")
            buyer = str(ev.get("adopterSeat") or ev.get("buyerSeat") or "")
            author = str(ev.get("originatorSeatId") or ev.get("authorSeat") or "")
            fee_coin = ev.get("feeCoin", 0)
            fee_compute = ev.get("feeCompute", 0.0)
            if bp_id not in verified_bp_tiers:
                errors.append(f"ledgerEvents[{idx}]: adoption/license references unknown blueprintId {bp_id!r}")
            if buyer not in seat_set or author not in seat_set:
                errors.append(f"ledgerEvents[{idx}]: adoption/license references unknown seat ({buyer!r} -> {author!r})")
            if buyer == author:
                errors.append(f"ledgerEvents[{idx}]: self-adoption/self-licensing is forbidden ({buyer!r})")
            if not _is_finite(fee_coin) or float(fee_coin) < 0:
                errors.append(f"ledgerEvents[{idx}]: negative or invalid feeCoin {fee_coin!r}")
            if not _is_finite(fee_compute) or float(fee_compute) < 0:
                errors.append(f"ledgerEvents[{idx}]: negative or invalid feeCompute {fee_compute!r}")
            else:
                ledger_license_compute += float(fee_compute)
            if "buyerDeltaCompute" in ev and "authorDeltaCompute" in ev:
                bd = ev["buyerDeltaCompute"]
                ad = ev["authorDeltaCompute"]
                if not (_is_finite(bd) and _is_finite(ad)) or abs(float(bd) + float(ad)) > 1e-6:
                    errors.append(f"ledgerEvents[{idx}]: non-zero-sum peer compute transfer ({bd} + {ad} != 0)")
        elif kind == "peer_funding":
            donor = str(ev.get("donorSeat") or ev.get("fromSeat") or "")
            recipient = str(ev.get("recipientSeat") or ev.get("toSeat") or "")
            amt = ev.get("amount", ev.get("computeTransferred"))
            bp_id = str(ev.get("blueprintId") or "")
            if donor not in seat_set or recipient not in seat_set:
                errors.append(f"ledgerEvents[{idx}]: peer_funding references unknown seat ({donor!r} -> {recipient!r})")
            if donor == recipient:
                errors.append(f"ledgerEvents[{idx}]: self peer_funding is forbidden ({donor!r})")
            if not _is_finite(amt) or float(amt) <= 0:
                errors.append(f"ledgerEvents[{idx}]: peer_funding must have positive finite amount (got {amt!r})")
            if not bp_id or bp_id not in verified_bp_tiers:
                errors.append(
                    f"ledgerEvents[{idx}]: peer_funding missing or uncertified blueprintId ({bp_id!r})"
                )
            dd = ev.get("donorDelta", ev.get("donorDeltaCompute"))
            rd = ev.get("recipientDelta", ev.get("recipientDeltaCompute"))
            if not (_is_finite(dd) and _is_finite(rd)):
                errors.append(
                    f"ledgerEvents[{idx}]: peer_funding missing required donorDelta/recipientDelta fields"
                )
            elif _is_finite(amt):
                if abs(float(dd) + float(amt)) > 1e-6 or abs(float(rd) - float(amt)) > 1e-6:
                    errors.append(
                        f"ledgerEvents[{idx}]: peer_funding deltas ({dd}, {rd}) do not match +/-amount ({amt})"
                    )
        else:
            errors.append(f"{src_name}.events[{idx}]: disallowed/unknown ledger event kind {kind!r}")

    if all(_is_finite(source.get(f)) for f in REQUIRED_LEDGER_FIELDS):
        init_total = float(source["initialComputeTotal"])
        stipend_total = float(source["computeStipendTotal"])
        declared_burned = float(source["computeBurned"])
        declared_remaining = float(source["computeRemaining"])
        lic_debits = float(source["licenseDebits"])
        lic_credits = float(source["licenseCredits"])

        if abs(declared_burned - ledger_burned) > 1e-3:
            errors.append(
                f"Compute burn mismatch: computeBurned={declared_burned} != sum(ledgerEvents)={ledger_burned:.4f}"
            )
        if declared_burned + 1e-6 < float(total_bp_compute):
            errors.append(
                f"Compute burn under-reported: {declared_burned} < total blueprint computeSpent {total_bp_compute}"
            )
        if abs(lic_debits - lic_credits) > 1e-4:
            errors.append(
                f"Zero-sum licensing violation: licenseDebits={lic_debits} != licenseCredits={lic_credits}"
            )
        if abs(lic_debits - ledger_license_compute) > 1e-3:
            errors.append(
                f"License debit mismatch: licenseDebits={lic_debits} != sum(feeCompute)={ledger_license_compute:.4f}"
            )
        expected_rem = init_total + stipend_total - declared_burned
        if abs(expected_rem - declared_remaining) > 0.25:
            errors.append(
                f"Compute conservation violation: initial({init_total}) + stipends({stipend_total}) "
                f"- burned({declared_burned}) = {expected_rem:.4f} != remaining({declared_remaining})"
            )
        if final_snapshot_compute_sum is not None and abs(declared_remaining - final_snapshot_compute_sum) > 0.25:
            errors.append(
                f"Compute remaining mismatch: computeRemaining={declared_remaining} "
                f"!= final snapshot seat balance sum ({final_snapshot_compute_sum:.4f})"
            )


def _verify_policy_transfer_parity(
    events_dir: Path,
    snapshots_by_day: dict[int, dict[str, Any]],
    errors: list[str],
) -> None:
    """Verify policy-phase resource_flow events match real policy_fired causes, clamped qty, and eventKind separation."""
    if not events_dir.is_dir():
        return
    for ev_file in sorted(events_dir.glob("day-*.jsonl")):
        m = re.match(r"^day-(\d+)\.jsonl$", ev_file.name)
        if not m:
            continue
        day_num = int(m.group(1))
        try:
            raw_lines = ev_file.read_text(encoding="utf-8").splitlines()
        except Exception as exc:
            errors.append(f"{ev_file.name}: failed to read: {exc}")
            return
        evs: list[dict[str, Any]] = []
        for ln_no, line in enumerate(raw_lines, 1):
            t = line.strip()
            if not t:
                continue
            try:
                obj = json.loads(t)
            except Exception as exc:
                errors.append(f"{ev_file.name}:{ln_no}: invalid JSON: {exc}")
                return
            if isinstance(obj, dict):
                evs.append(obj)
        fired_by_eid: dict[str, dict[str, Any]] = {}
        for e in evs:
            if e.get("type") in ("policy_fired", "policy_evaluated") and isinstance(e.get("eid"), str):
                fired_by_eid[e["eid"]] = e
        snap = snapshots_by_day.get(day_num)
        snap_seats = snap.get("seats") if isinstance(snap, dict) and isinstance(snap.get("seats"), dict) else {}
        for e in evs:
            if e.get("type") != "resource_flow":
                continue
            d = e.get("data") if isinstance(e.get("data"), dict) else {}
            ev_kind = d.get("eventKind")
            if ev_kind is not None and ev_kind not in VALID_EVENT_KINDS:
                errors.append(f"{ev_file.name}: unknown resource_flow eventKind {ev_kind!r}")
                return
            if e.get("phase") != "policies":
                if ev_kind == "policy_transfer":
                    errors.append(f"{ev_file.name}: policy_transfer emitted outside policies phase ({e.get('phase')!r})")
                    return
                continue
            # Clean eventKind separation inside policies phase:
            # - `license_payment`: peer style adoption/licensing fee (must NOT masquerade as a policy_fired transfer!)
            # - `policy_transfer`: compiled policy execution (must have valid cause_eid, clamped qty, and policy parity!)
            if ev_kind == "license_payment":
                if e.get("cause_eid") is not None:
                    errors.append(f"{ev_file.name}: license_payment must not carry a policy_fired cause_eid")
                    return
                qty = d.get("qty")
                if not _is_finite(qty) or float(qty) <= 0:
                    errors.append(f"{ev_file.name}: license_payment must have positive finite qty (got {qty!r})")
                    return
                if d.get("from") and d.get("to") and d.get("from") == d.get("to"):
                    errors.append(f"{ev_file.name}: self-payment license_payment forbidden ({d.get('from')!r})")
                    return
                continue
            if ev_kind != "policy_transfer":
                errors.append(
                    f"{ev_file.name}: policy-phase resource_flow must declare eventKind='policy_transfer' (got {ev_kind!r})"
                )
                return
            qty = d.get("qty")
            if not _is_finite(qty) or float(qty) == 0:
                errors.append(f"{ev_file.name}: policy transfer missing non-zero finite qty (got {qty!r})")
                return
            req_qty = d.get("requestedQty")
            if not _is_finite(req_qty) or float(req_qty) < 0:
                errors.append(
                    f"{ev_file.name}: policy_transfer missing required finite requestedQty >= 0 (got {req_qty!r})"
                )
                return
            clamped_val = d.get("clamped")
            if not isinstance(clamped_val, bool):
                errors.append(
                    f"{ev_file.name}: policy_transfer missing required boolean clamped field (got {clamped_val!r})"
                )
                return
            if abs(float(qty)) > float(req_qty) + 1e-6:
                errors.append(
                    f"{ev_file.name}: emitted qty ({qty}) exceeds requestedQty ({req_qty})"
                )
                return
            expected_clamped = abs(float(qty)) < float(req_qty) - 1e-6
            if clamped_val != expected_clamped:
                errors.append(
                    f"{ev_file.name}: clamped={clamped_val} inconsistent with qty={qty}, requestedQty={req_qty}"
                )
                return

            cause_eid = e.get("cause_eid")
            if not isinstance(cause_eid, str) or cause_eid not in fired_by_eid:
                errors.append(
                    f"{ev_file.name}: policy_transfer cause_eid {cause_eid!r} missing or has no matching policy_fired event"
                )
                return
            pf = fired_by_eid[cause_eid]
            pf_seat = pf.get("seat")
            pf_data = pf.get("data") if isinstance(pf.get("data"), dict) else {}
            pf_pid = pf_data.get("policy")
            if isinstance(pf_seat, str) and isinstance(pf_pid, str) and pf_seat in snap_seats:
                seat_auto = snap_seats[pf_seat].get("auto") or {}
                mach = seat_auto.get("machine") or {}
                pols = mach.get("policies") or {}
                pol_def = pols.get(pf_pid) if isinstance(pols, dict) else None
                if isinstance(pol_def, dict) and isinstance(pol_def.get("do"), list) and len(pol_def["do"]) == 1:
                    step0 = pol_def["do"][0]
                    if isinstance(step0, dict) and step0.get("op") == "give" and d.get("cause") == "give":
                        exp_good = step0.get("good")
                        exp_to = step0.get("to")
                        logged_good = d.get("good") if "good" in d else d.get("item")
                        logged_to = d.get("to") if "to" in d else d.get("counterpart")
                        if isinstance(exp_good, str) and logged_good != exp_good:
                            errors.append(
                                f"{ev_file.name}: policy {pf_pid} specifies good {exp_good!r}, transfer logged {logged_good!r}"
                            )
                            return
                        if isinstance(exp_to, str) and logged_to != exp_to:
                            errors.append(
                                f"{ev_file.name}: policy {pf_pid} specifies target {exp_to!r}, transfer logged {logged_to!r}"
                            )
                            return


def _extract_bp_identity(rec: dict[str, Any]) -> tuple[str, str]:
    spec = rec.get("spec") if isinstance(rec.get("spec"), dict) else {}
    bp_id = str(spec.get("id") or "")
    mod_stack = spec.get("modularStack")
    if isinstance(mod_stack, dict):
        return bp_id, canonical_modular_spec_hash(mod_stack)
    if isinstance(spec.get("primitives"), list):
        return bp_id, canonical_primitives_hash(spec["primitives"])
    return bp_id, str(rec.get("blueprintHash") or canonical_blueprint_hash(spec))


def _extract_landmark_records(towers: Any) -> list[tuple[int, str, str, int, bool, str]]:
    """Extract canonical sorted landmark tuples (builtDay, seatId, blueprintId, tier, adopted, originatorSeatId)."""
    records: list[tuple[int, str, str, int, bool, str]] = []
    if not isinstance(towers, list):
        return records
    for t in towers:
        if not isinstance(t, dict):
            continue
        built_day = _safe_int(t.get("builtDay")) or 0
        seat_id = str(t.get("ownerSeat") or t.get("seatId") or "")
        bp_id = str(t.get("blueprintId") or "")
        tier = _safe_int(t.get("tier")) or 0
        adopted = bool(t.get("adopted", False))
        originator = str(t.get("originatorSeatId") or t.get("authorSeat") or "")
        records.append((built_day, seat_id, bp_id, tier, adopted, originator))
    records.sort()
    return records


def _canonical_json_norm(obj: Any) -> Any:
    """Normalize floats to 4 decimals (and -0.0 -> 0.0) for deterministic event-by-event replay comparison."""
    if isinstance(obj, bool) or obj is None or isinstance(obj, (str, int)):
        return obj
    if isinstance(obj, float):
        r = round(obj, 4)
        return 0.0 if r == 0.0 else r
    if isinstance(obj, list):
        return [_canonical_json_norm(v) for v in obj]
    if isinstance(obj, dict):
        return {str(k): _canonical_json_norm(v) for k, v in sorted(obj.items())}
    return obj


def _canonical_ledger_events(events: Any) -> list[Any]:
    if not isinstance(events, list):
        return []
    out: list[Any] = []
    for ev in events:
        if isinstance(ev, dict):
            out.append(_canonical_json_norm(ev))
        else:
            out.append({"__non_object__": repr(ev)})
    return out


def _extract_blueprint_attributions(
    bp_records: Any,
) -> list[tuple[str, str, int, tuple[str, ...], int, tuple[str, ...], int, float, float]]:
    """Extract canonical sorted attribution tuples (including designedDay) from blueprints.json for replay parity."""
    out: list[tuple[str, str, int, tuple[str, ...], int, tuple[str, ...], int, float, float]] = []
    if not isinstance(bp_records, list):
        return out
    for rec in bp_records:
        if not isinstance(rec, dict) or not isinstance(rec.get("spec"), dict):
            continue
        spec = rec["spec"]
        bp_id = str(spec.get("id") or "")
        originator = str(rec.get("originatorSeatId") or rec.get("authorSeat") or "")
        raw_designed_day = rec.get("designedDay")
        if isinstance(raw_designed_day, int) and not isinstance(raw_designed_day, bool):
            designed_day = raw_designed_day
        else:
            designed_day = -1
        adopted_raw = rec.get("adoptedBySeats")
        adopted_by = tuple(sorted(str(s) for s in adopted_raw)) if isinstance(adopted_raw, list) else ()
        adoption_cnt = _safe_int(rec.get("adoptionCount"))
        if adoption_cnt is None:
            adoption_cnt = len(adopted_by)
        lic_raw = rec.get("licensees")
        licensees = tuple(sorted(str(s) for s in lic_raw)) if isinstance(lic_raw, list) else ()
        tier = _safe_int(spec.get("tier")) or 0
        height = round(float(rec.get("totalHeightMeters") or 0.0), 1)
        spent = round(float(rec.get("computeSpent") or 0.0), 2)
        out.append((bp_id, originator, designed_day, adopted_by, adoption_cnt, licensees, tier, height, spent))
    out.sort()
    return out


def verify_submission(bundle_dir: Path, *, skip_replay: bool = False) -> VerificationReport:
    bundle_dir = bundle_dir.resolve()
    slug = bundle_dir.name
    report = VerificationReport(slug=slug, bundle_dir=str(bundle_dir), valid=False)
    errors = report.errors
    warnings = report.warnings

    if not bundle_dir.is_dir():
        errors.append(f"Submission directory not found: {bundle_dir}")
        return report
    if not SLUG_RE.match(slug):
        errors.append(f"Invalid submission slug {slug!r} (must match {SLUG_RE.pattern})")

    # 1. Path safety, file budgets & SHA-256 inventory
    file_hashes: dict[str, str] = {}
    total_bytes = 0
    for entry in sorted(bundle_dir.rglob("*")):
        if entry.is_symlink():
            errors.append(f"Symlink forbidden in submission bundle: {entry.relative_to(bundle_dir).as_posix()}")
            continue
        rel = entry.relative_to(bundle_dir)
        parts = rel.parts
        if any(p in ("..", ".") or p.startswith(".") for p in parts):
            errors.append(f"Unsafe or hidden path forbidden: {rel.as_posix()}")
            continue
        if entry.is_dir():
            continue
        rel_posix = rel.as_posix()
        ext = entry.suffix.lower()
        if ext in FORBIDDEN_EXTENSIONS or ext not in ALLOWED_EXTENSIONS:
            errors.append(f"Forbidden file type {ext!r}: {rel_posix}")
            continue
        size = entry.stat().st_size
        if size > MAX_FILE_BYTES:
            errors.append(f"File {rel_posix} ({size:,} bytes) exceeds per-file limit ({MAX_FILE_BYTES:,} bytes)")
        total_bytes += size
        file_hashes[rel_posix] = _sha256_file(entry)

    report.file_count = len(file_hashes)
    report.total_bytes = total_bytes
    if report.file_count > MAX_FILE_COUNT:
        errors.append(f"Bundle has {report.file_count} files (exceeds limit {MAX_FILE_COUNT})")
    if total_bytes > MAX_BUNDLE_BYTES:
        errors.append(f"Bundle size {total_bytes:,} bytes exceeds limit ({MAX_BUNDLE_BYTES:,} bytes)")
    elif total_bytes > 3_500_000:
        warnings.append(f"Bundle size is {total_bytes / 1_000_000:.2f} MB (recommended < 3.0 MB for lightweight PRs)")

    computed_bundle_sha = compute_bundle_sha256(file_hashes)
    report.bundle_sha256 = computed_bundle_sha

    # 2. submission.json schema, exact file-set parity, per-file SHA-256 & mandatory bundleSha256
    sub_path = bundle_dir / "submission.json"
    if not sub_path.is_file():
        errors.append("Missing required submission.json")
        return report
    sub = _load_json(sub_path, errors, "submission.json")
    if not isinstance(sub, dict):
        return report

    if sub.get("slug") != slug:
        errors.append(f"submission.json.slug ({sub.get('slug')!r}) must match directory name {slug!r}")
    for req in ("title", "author", "engineVersion"):
        if not isinstance(sub.get(req), str) or not str(sub.get(req)).strip():
            errors.append(f"submission.json.{req} must be a non-empty string")
    report.title = str(sub.get("title") or "")
    report.author = str(sub.get("author") or "")
    report.engine_version = str(sub.get("engineVersion") or "")

    custom_mods = sub.get("customMods") or []
    if not isinstance(custom_mods, list) or not all(isinstance(m, str) and m.strip() for m in custom_mods):
        errors.append("submission.json.customMods must be an array of non-empty strings")
        custom_mods = []
    report.custom_mods = list(custom_mods)

    declared_checksums = sub.get("files") if "files" in sub else sub.get("checksums")
    if not isinstance(declared_checksums, dict) or len(declared_checksums) == 0:
        errors.append("submission.json must include a non-empty 'files' SHA-256 checksum map")
    else:
        declared_set: set[str] = set()
        for raw_key, expected_hash in declared_checksums.items():
            if not _is_clean_rel_posix_path(raw_key):
                errors.append(f"submission.json.files contains unsafe or non-canonical path key: {raw_key!r}")
                continue
            if raw_key == "submission.json":
                continue
            declared_set.add(raw_key)
            if not isinstance(expected_hash, str) or not SHA256_RE.match(expected_hash):
                errors.append(f"submission.json.files[{raw_key!r}] must be a 64-char lowercase hex SHA-256")
                continue
            if raw_key not in file_hashes:
                errors.append(f"Checksum listed missing file: {raw_key}")
            elif file_hashes[raw_key] != expected_hash:
                errors.append(
                    f"SHA-256 mismatch for {raw_key}: declared {expected_hash}, actual {file_hashes[raw_key]}"
                )
        disk_non_sub = {k for k in file_hashes if k != "submission.json"}
        unlisted = sorted(disk_non_sub - declared_set)
        for extra in unlisted:
            errors.append(f"Unlisted extra file not declared in submission.json.files: {extra}")

    declared_bundle_sha = sub.get("bundleSha256")
    if not isinstance(declared_bundle_sha, str) or not SHA256_RE.match(declared_bundle_sha):
        errors.append("submission.json.bundleSha256 must be a valid 64-char lowercase hex SHA-256")
    elif declared_bundle_sha != computed_bundle_sha:
        errors.append(
            f"submission.json.bundleSha256 mismatch: declared {declared_bundle_sha}, computed {computed_bundle_sha}"
        )

    # 3. city_theme.json sanitization
    theme_doc: dict[str, Any] | None = None
    theme_path = bundle_dir / "city_theme.json"
    if theme_path.is_file():
        loaded_theme = _load_json(theme_path, errors, "city_theme.json")
        if loaded_theme is not None:
            _validate_theme_dict(loaded_theme, errors)
            if isinstance(loaded_theme, dict):
                theme_doc = loaded_theme

    # 4. Load manifest, summary & ledger FIRST so city_score & evidence tier govern blueprint checks
    manifest_path = bundle_dir / "cache" / "export" / "manifest.json"
    if not manifest_path.is_file():
        manifest_path = bundle_dir / "cache" / "export" / "observer" / "run_manifest.json"
    if not manifest_path.is_file():
        errors.append("Missing cache/export/manifest.json (or observer/run_manifest.json)")
        return report
    manifest = _load_json(manifest_path, errors, manifest_path.relative_to(bundle_dir).as_posix())
    if not isinstance(manifest, dict):
        return report

    summary_path = bundle_dir / "cache" / "export" / "summary.json"
    if not summary_path.is_file():
        summary_path = bundle_dir / "cache" / "export" / "observer" / "aggregates" / "daily_summary.json"
    summary_doc: dict[str, Any] = {}
    summary_rows: list[Any] = []
    if not summary_path.is_file():
        errors.append("Missing cache/export/summary.json (or observer/aggregates/daily_summary.json)")
    else:
        loaded_sum = _load_json(summary_path, errors, summary_path.relative_to(bundle_dir).as_posix())
        if isinstance(loaded_sum, dict):
            summary_doc = loaded_sum
            summary_rows = loaded_sum.get("days", []) if isinstance(loaded_sum.get("days"), list) else []
        elif isinstance(loaded_sum, list):
            summary_rows = loaded_sum
        if not summary_rows:
            errors.append("summary.json must contain a non-empty list of daily summary rows")

    ledger_path = bundle_dir / "cache" / "export" / "ledger.json"
    has_ledger_file = ledger_path.is_file()
    ledger_doc: dict[str, Any] = {}
    if has_ledger_file:
        loaded_led = _load_json(ledger_path, errors, "cache/export/ledger.json")
        if isinstance(loaded_led, dict):
            ledger_doc = loaded_led
        elif loaded_led is not None:
            errors.append("cache/export/ledger.json must be a JSON object")

    mode_val = str(sub.get("mode") or summary_doc.get("mode") or "reference").strip()
    if mode_val not in ("reference", "llm"):
        errors.append(f"submission.json.mode must be 'reference' or 'llm' (got {mode_val!r})")
    report.mode = mode_val

    # Strict 3-tier evidence badge enforcement (verified_vanilla | verified_custom_mod | self_reported)
    rules_sha = sub.get("rulesSha256") or manifest.get("rules_sha256")
    manifest_rules_sha = manifest.get("rules_sha256")
    if isinstance(sub.get("rulesSha256"), str) and isinstance(manifest_rules_sha, str) and sub["rulesSha256"] != manifest_rules_sha:
        errors.append(
            f"rulesSha256 mismatch between submission.json ({sub['rulesSha256']}) and manifest.json ({manifest_rules_sha})"
        )
    def _safe_expected_rules_sha() -> str | None:
        try:
            return compute_rules_sha256(custom_mods)
        except ValueError as exc:
            errors.append(f"Unknown custom mod ID rejected: {exc}")
            return None

    vstatus = sub.get("verifiedStatus")
    if vstatus not in VALID_VERIFIED_STATUSES:
        errors.append(
            f"submission.json.verifiedStatus must be one of {sorted(VALID_VERIFIED_STATUSES)} (got {vstatus!r})"
        )
    elif mode_val == "llm":
        if vstatus != "self_reported":
            errors.append(
                f"Forged verification badge on LLM run: mode='llm' MUST use verifiedStatus='self_reported' (got {vstatus!r})"
            )
        expected_rules = _safe_expected_rules_sha()
        if expected_rules is not None and (not isinstance(rules_sha, str) or rules_sha != expected_rules):
            errors.append(
                f"LLM run rules_sha256 mismatch: got {rules_sha!r}, expected {expected_rules}"
            )
    elif vstatus == "verified_vanilla":
        if custom_mods:
            errors.append("Forged verified_vanilla claim: submission.json declares non-empty customMods")
        if not isinstance(rules_sha, str) or rules_sha != CANONICAL_RULES_SHA256:
            errors.append(
                f"Forged verified_vanilla claim: rules_sha256 ({rules_sha!r}) != CANONICAL_RULES_SHA256 ({CANONICAL_RULES_SHA256})"
            )
    elif vstatus == "verified_custom_mod":
        if not custom_mods:
            errors.append("verified_custom_mod submission must declare at least one entry in customMods")
        expected_mod_sha = _safe_expected_rules_sha()
        if not isinstance(rules_sha, str) or rules_sha == CANONICAL_RULES_SHA256:
            errors.append("verified_custom_mod submission cannot have vanilla CANONICAL_RULES_SHA256")
        elif expected_mod_sha is not None and rules_sha != expected_mod_sha:
            errors.append(
                f"Custom-mod rulesSha256 mismatch: declared {rules_sha!r} != compute_rules_sha256(customMods) ({expected_mod_sha})"
            )
    elif vstatus == "self_reported":
        expected_rules = _safe_expected_rules_sha()
        if expected_rules is not None and (not isinstance(rules_sha, str) or rules_sha != expected_rules):
            errors.append(
                f"self_reported rules_sha256 mismatch: got {rules_sha!r}, expected {expected_rules}"
            )
    report.verified_status = vstatus if vstatus in VALID_VERIFIED_STATUSES else "unverified"

    # Verify declarative modSpecs against CUSTOM_MOD_REGISTRY (strict unknown-mod rejection + required modSpecs!)
    custom_mod_registry = getattr(_economy_mod, "CUSTOM_MOD_REGISTRY", None)
    resolve_mods_fn = getattr(_economy_mod, "resolve_custom_mod_specs", None)
    if custom_mods:
        unknown_mods = (
            [m for m in custom_mods if m not in custom_mod_registry]
            if isinstance(custom_mod_registry, dict)
            else []
        )
        if unknown_mods:
            errors.append(
                f"Unknown custom mod ID(s) not in CUSTOM_MOD_REGISTRY: {', '.join(repr(m) for m in unknown_mods)}"
            )
    if callable(resolve_mods_fn):
        expected_mod_specs = None
        try:
            expected_mod_specs = resolve_mods_fn(custom_mods, strict=True)
        except TypeError:
            expected_mod_specs = resolve_mods_fn(custom_mods)
        except ValueError as exc:
            errors.append(f"Unknown custom mod ID rejected: {exc}")
        if expected_mod_specs is not None:
            for src_name, src_doc in (("submission.json", sub), ("manifest.json", manifest)):
                if custom_mods and not isinstance(src_doc.get("modSpecs"), dict):
                    errors.append(
                        f"{src_name}: missing required modSpecs object for non-empty customMods"
                    )
                elif "modSpecs" in src_doc and src_doc["modSpecs"] != expected_mod_specs:
                    errors.append(
                        f"{src_name}.modSpecs mismatch against resolve_custom_mod_specs(customMods)"
                    )

    seats = manifest.get("seats")
    if not isinstance(seats, list) or not seats or not all(isinstance(s, str) for s in seats):
        errors.append("manifest.seats must be a non-empty list of seat IDs")
        seats = []
    days_count = _safe_int(manifest.get("committed_days")) or _safe_int(manifest.get("days"))
    if days_count is None or days_count < 1:
        errors.append(
            f"manifest committed_days/days must be an integer >= 1 (got {manifest.get('committed_days')!r} / {manifest.get('days')!r})"
        )
        return report
    report.agents = len(seats)
    report.days = days_count
    if not _is_finite(manifest.get("score")) or float(manifest["score"]) < 0:
        errors.append(f"manifest.score must be a non-negative finite number (got {manifest.get('score')!r})")
        return report
    report.score = int(round(float(manifest["score"])))
    city_height_cap = max_height_for_score(report.score)

    sub_final_score = _safe_int(sub.get("finalScore"))
    if sub_final_score is not None and abs(sub_final_score - report.score) > 1:
        errors.append(
            f"submission.json.finalScore ({sub_final_score}) diverges from manifest.score ({report.score})"
        )
    sub_agents = _safe_int(sub.get("agents"))
    if sub_agents is not None and sub_agents != report.agents:
        errors.append(f"submission.json.agents ({sub_agents}) != manifest seats ({report.agents})")
    sub_days = _safe_int(sub.get("days"))
    if sub_days is not None and sub_days != report.days:
        errors.append(f"submission.json.days ({sub_days}) != manifest days ({report.days})")

    # 5. blueprints.json independent structural, score-height ceiling, hash, isolated ArchCode & preview verification
    bp_path = bundle_dir / "blueprints.json"
    if not bp_path.is_file():
        errors.append("Missing required blueprints.json")
        return report
    bp_raw = _load_json(bp_path, errors, "blueprints.json")
    bp_list: list[Any] = (
        bp_raw
        if isinstance(bp_raw, list)
        else bp_raw.get("blueprints", [])
        if isinstance(bp_raw, dict) and isinstance(bp_raw.get("blueprints"), list)
        else []
    )
    if not isinstance(bp_raw, (list, dict)):
        errors.append("blueprints.json must be a JSON array or { blueprints: [...] }")
        return report

    verified_bp_tiers: dict[str, int] = {}
    bundle_bp_identities: list[tuple[str, str]] = []
    highest_tier = 1
    total_bp_compute = 0
    for idx, rec in enumerate(bp_list):
        if not isinstance(rec, dict) or not isinstance(rec.get("spec"), dict):
            errors.append(f"blueprints.json[{idx}] must be a BlueprintRecord with a 'spec' object")
            continue
        spec = rec["spec"]
        bp_id = str(spec.get("id") or f"index-{idx}")
        label = f"blueprint {bp_id!r}"

        # CRITICAL: Always run isolated subprocess compilation FIRST before validate_blueprint sees spec!
        compiled_arch = _verify_archcode_isolated(spec, label, errors)
        vres = validate_blueprint(spec, compiled_result=compiled_arch, city_score=float(report.score))
        if not vres.valid:
            errors.extend(f"{label}: {e}" for e in vres.errors)

        # Enforce strict score-gated height ceiling on BOTH declared and independently validated height!
        if vres.total_height_meters > city_height_cap + 0.05:
            errors.append(
                f"{label}: validated height {vres.total_height_meters:.1f}m exceeds score-gated ceiling "
                f"{city_height_cap:.1f}m for city score {report.score:,}"
            )
        rec_height = rec.get("totalHeightMeters")
        if _is_finite(rec_height):
            if float(rec_height) > city_height_cap + 0.05:
                errors.append(
                    f"{label}: declared totalHeightMeters {float(rec_height):.1f}m exceeds score-gated ceiling "
                    f"{city_height_cap:.1f}m for city score {report.score:,}"
                )
            if vres.valid and abs(float(rec_height) - vres.total_height_meters) > 0.25:
                errors.append(
                    f"{label}: declared totalHeightMeters {float(rec_height):.1f}m diverges from "
                    f"validated height {vres.total_height_meters:.1f}m"
                )

        tier = _safe_int(spec.get("tier")) or 1
        highest_tier = max(highest_tier, tier)
        # SOL R8 P1-3: Require strict JSON integer designedDay (matching JS numeric cutoff — never coerce strings!)
        if "designedDay" in rec:
            raw_dd = rec.get("designedDay")
            if not isinstance(raw_dd, int) or isinstance(raw_dd, bool) or raw_dd < 1 or raw_dd > days_count:
                errors.append(
                    f"{label}: designedDay must be a JSON integer in [1, {days_count}] (got {raw_dd!r})"
                )
        elif report.verified_status.startswith("verified_"):
            errors.append(f"{label}: missing required integer designedDay on {report.verified_status} submission")
        req_compute = TIER_COMPUTE_COSTS.get(tier, vres.compute_cost)
        spent = rec.get("computeSpent")
        if not _is_finite(spent) or float(spent) < req_compute:
            errors.append(f"{label}: computeSpent={spent!r} is below required tier-{tier} cost ({req_compute})")
        else:
            total_bp_compute += int(round(float(spent)))

        # Canonical hash verification (modular_v1 5-key hash or declarative/archcode hash)
        rec_hash = rec.get("blueprintHash")
        mod_stack = spec.get("modularStack")
        if isinstance(mod_stack, dict):
            expected_mod_hash = canonical_modular_spec_hash(mod_stack)
            if rec.get("canonicalModularHash") is not None and rec.get("canonicalModularHash") != expected_mod_hash:
                errors.append(
                    f"{label}: canonicalModularHash mismatch (declared {rec.get('canonicalModularHash')}, expected {expected_mod_hash})"
                )
            if not isinstance(rec_hash, str) or not rec_hash:
                errors.append(f"{label}: missing blueprintHash")
            elif rec_hash != expected_mod_hash and rec_hash != canonical_blueprint_hash(spec):
                errors.append(f"{label}: blueprintHash mismatch (declared {rec_hash}, expected {expected_mod_hash})")
            bundle_bp_identities.append((bp_id, expected_mod_hash))
        else:
            expected_hash = vres.blueprint_hash or canonical_blueprint_hash(spec)
            if not isinstance(rec_hash, str) or not rec_hash:
                errors.append(f"{label}: missing blueprintHash")
            elif rec_hash != expected_hash and rec_hash != canonical_blueprint_hash(spec):
                errors.append(f"{label}: blueprintHash mismatch (declared {rec_hash}, expected {expected_hash})")
            if compiled_arch is not None and compiled_arch.valid:
                bundle_bp_identities.append((bp_id, canonical_primitives_hash(compiled_arch.primitives)))
            else:
                bundle_bp_identities.append((bp_id, expected_hash))

        if vres.valid and _is_finite(rec.get("craftScore")) and abs(int(rec["craftScore"]) - vres.craft_score) > 1:
            errors.append(
                f"{label}: craftScore {rec['craftScore']} diverges from independent validator ({vres.craft_score})"
            )

        # Strict bundle-relative previewImageUrl enforcement (NO external/absolute/`..` URLs!)
        preview_url = spec.get("previewImageUrl")
        if preview_url is not None:
            if not isinstance(preview_url, str) or not PREVIEW_REL_RE.match(preview_url):
                errors.append(
                    f"{label}: previewImageUrl must be a safe bundle-relative 'previews/<name>.png' path (got {preview_url!r})"
                )
            elif preview_url not in file_hashes:
                errors.append(f"{label}: previewImageUrl points to missing bundle file {preview_url!r}")

        if bp_id in verified_bp_tiers:
            errors.append(f"Duplicate blueprint id in blueprints.json: {bp_id!r}")
        verified_bp_tiers[bp_id] = tier

    report.blueprint_count = len(verified_bp_tiers)
    report.highest_tier = highest_tier
    sub_bps = _safe_int(sub.get("uniqueBlueprints"))
    if sub_bps is not None and sub_bps != report.blueprint_count:
        errors.append(
            f"submission.json.uniqueBlueprints ({sub_bps}) != verified blueprints.json count ({report.blueprint_count})"
        )

    # 6. Exhaustive contiguous snapshot validation (1..days)
    days_dir = bundle_dir / "cache" / "export" / "observer" / "snapshots"
    if not days_dir.is_dir():
        days_dir = bundle_dir / "cache" / "export" / "observer" / "days"
    if not days_dir.is_dir():
        errors.append("Missing cache/export/observer/snapshots/ (or days/) directory")
        return report

    day_files = sorted(days_dir.glob("day-*.json"))
    if not day_files:
        errors.append("No day-XXX.json snapshot files found in observer snapshots directory")
        return report

    snapshots_by_day: dict[int, dict[str, Any]] = {}
    final_snapshot_compute_sum: float | None = None
    final_tower_count = 0
    for df in day_files:
        snap = _load_json(df, errors, df.relative_to(bundle_dir).as_posix())
        if not isinstance(snap, dict):
            continue
        s_day = _safe_int(snap.get("day"))
        if s_day is None or s_day < 1:
            errors.append(f"{df.name}: invalid day {snap.get('day')!r}")
            continue
        snapshots_by_day[s_day] = snap
        if not _is_finite(snap.get("score")) or float(snap["score"]) < 0:
            errors.append(f"{df.name}: invalid or negative score {snap.get('score')!r}")
        seat_map = snap.get("seats")
        if not isinstance(seat_map, dict) or len(seat_map) != len(seats):
            errors.append(
                f"{df.name}: seats count mismatch ({len(seat_map) if isinstance(seat_map, dict) else 0} vs {len(seats)})"
            )
            continue
        total_bal = 0.0
        has_bal = False
        for s_id, s_data in seat_map.items():
            if not isinstance(s_data, dict):
                continue
            auto = s_data.get("auto")
            if isinstance(auto, dict) and _is_finite(auto.get("balance")):
                has_bal = True
                bal = float(auto["balance"])
                if bal < -1e-6:
                    errors.append(f"{df.name}: negative compute balance ({bal}) for {s_id}")
                total_bal += bal
        if has_bal and s_day == days_count:
            final_snapshot_compute_sum = total_bal

        towers = snap.get("towers")
        if isinstance(towers, list):
            if s_day == days_count:
                final_tower_count = len(towers)
            for t in towers:
                if not isinstance(t, dict):
                    errors.append(f"{df.name}: malformed tower placement entry")
                    continue
                t_bp = t.get("blueprintId")
                if verified_bp_tiers and t_bp not in verified_bp_tiers:
                    errors.append(f"{df.name}: tower references unverified blueprintId {t_bp!r}")
                t_tier = _safe_int(t.get("tier"))
                if t_tier is not None:
                    report.highest_tier = max(report.highest_tier, t_tier)

    missing_days = [d for d in range(1, days_count + 1) if d not in snapshots_by_day]
    if missing_days:
        preview_missing = ", ".join(str(d) for d in missing_days[:8])
        suffix = f" (+{len(missing_days) - 8} more)" if len(missing_days) > 8 else ""
        errors.append(f"Missing required day snapshot(s): {preview_missing}{suffix}")
    elif days_count in snapshots_by_day:
        final_snap_score = _safe_int(snapshots_by_day[days_count].get("score"))
        if final_snap_score is not None and abs(final_snap_score - report.score) > 1:
            errors.append(
                f"day-{days_count:03d}.json score ({final_snap_score}) diverges from manifest.score ({report.score})"
            )

    # Verify summary.json daily score series matches snapshot scores day-for-day!
    for row in summary_rows:
        if isinstance(row, dict):
            r_day = _safe_int(row.get("day"))
            r_score = _safe_int(row.get("score"))
            if r_day is not None and r_day in snapshots_by_day and r_score is not None:
                s_score = _safe_int(snapshots_by_day[r_day].get("score"))
                if s_score is not None and abs(r_score - s_score) > 1:
                    errors.append(
                        f"summary.json day {r_day} score ({r_score}) diverges from day-{r_day:03d}.json ({s_score})"
                    )
                    break

    report.total_towers = _safe_int(summary_doc.get("totalTowers")) or final_tower_count
    sub_towers = _safe_int(sub.get("totalTowers"))
    if sub_towers is not None and sub_towers != report.total_towers:
        errors.append(f"submission.json.totalTowers ({sub_towers}) != verified totalTowers ({report.total_towers})")
    sub_tier = _safe_int(sub.get("highestTier"))
    if sub_tier is not None and sub_tier != report.highest_tier:
        errors.append(f"submission.json.highestTier ({sub_tier}) != verified highestTier ({report.highest_tier})")

    # Derive adoptionRate strictly from verified landmark/adoption records & audit declared values!
    final_towers_list = (
        snapshots_by_day[days_count].get("towers")
        if days_count in snapshots_by_day and isinstance(snapshots_by_day[days_count].get("towers"), list)
        else []
    )
    if final_towers_list:
        adopted_cnt = sum(1 for t in final_towers_list if isinstance(t, dict) and bool(t.get("adopted")))
        derived_adoption_rate = round(adopted_cnt / len(final_towers_list), 4)
    else:
        derived_adoption_rate = 0.0
    report.adoption_rate = derived_adoption_rate
    for src_lbl, src_obj in (
        ("submission.json", sub),
        ("summary.json", summary_doc),
        ("ledger.json", ledger_doc),
    ):
        if isinstance(src_obj, dict) and src_obj.get("adoptionRate") is not None:
            decl_ar = src_obj.get("adoptionRate")
            if not _is_finite(decl_ar) or abs(float(decl_ar) - derived_adoption_rate) > 0.005:
                errors.append(
                    f"{src_lbl}.adoptionRate ({decl_ar!r}) diverges from verified landmark adoption rate ({derived_adoption_rate})"
                )

    # 7. Complete compute-conservation & zero-sum adoption/licensing ledger audit
    _verify_compute_ledger(
        ledger_doc,
        summary_doc,
        seats,
        verified_bp_tiers,
        total_bp_compute,
        final_snapshot_compute_sum,
        errors,
        has_ledger_file=has_ledger_file,
    )

    # 8. Event-log policy<->transfer parity, clamped qty, and eventKind separation
    _verify_policy_transfer_parity(
        bundle_dir / "cache" / "export" / "observer" / "events",
        snapshots_by_day,
        errors,
    )

    # 9. Act II machine_only.json validation
    mo_path = bundle_dir / "cache" / "machine_only.json"
    mo_doc: dict[str, Any] | None = None
    mo_afterlife_days = 200
    if mo_path.is_file():
        mo_doc = _verify_machine_only(mo_path, days_count, errors)
        if isinstance(mo_doc, dict):
            mo_to = _safe_int(mo_doc.get("to"))
            if mo_to is not None and mo_to > days_count:
                mo_afterlife_days = mo_to - days_count

    # 10. FAIL-CLOSED 5-Dimension Independent Deterministic Replay for BOTH verified_vanilla AND verified_custom_mod!
    needs_replay = report.verified_status in ("verified_vanilla", "verified_custom_mod") and report.mode == "reference"
    if needs_replay:
        if skip_replay:
            errors.append(
                f"Fail-closed replay enforcement: cannot grant {report.verified_status} when replay is skipped"
            )
        elif _sim_mod is None or not callable(getattr(_sim_mod, "run_open_eridu_simulation", None)):
            errors.append(
                f"Fail-closed replay enforcement: deterministic replay simulator unavailable for {report.verified_status}"
            )
        elif len(errors) == 0:
            seed_int = _safe_int(manifest.get("seed"))
            if seed_int is None:
                errors.append(f"Deterministic replay requires integer manifest.seed (got {manifest.get('seed')!r})")
            else:
                try:
                    cfg = _sim_mod.SimulationConfig(
                        slug=slug,
                        title=report.title,
                        tagline=str(sub.get("tagline") or ""),
                        author=report.author,
                        agents=report.agents,
                        days=report.days,
                        seed=seed_int,
                        mode="reference",
                        custom_theme=theme_doc,
                        custom_mods=list(custom_mods),
                        afterlife_days=mo_afterlife_days,
                    )
                    replay = _sim_mod.run_open_eridu_simulation(cfg)

                    # (a) Final scalar totals
                    rep_score = int(round(float(replay["manifest"]["score"])))
                    rep_tier = int(replay["highest_tier"])
                    rep_bps = len(replay["blueprints"])
                    rep_towers = len(replay["towers"])
                    if rep_score != report.score:
                        errors.append(
                            f"Independent replay score mismatch: bundle={report.score}, replay={rep_score}"
                        )
                    if rep_tier != report.highest_tier:
                        errors.append(
                            f"Independent replay highestTier mismatch: bundle={report.highest_tier}, replay={rep_tier}"
                        )
                    if rep_bps != report.blueprint_count:
                        errors.append(
                            f"Independent replay uniqueBlueprints mismatch: bundle={report.blueprint_count}, replay={rep_bps}"
                        )
                    if rep_towers != report.total_towers:
                        errors.append(
                            f"Independent replay totalTowers mismatch: bundle={report.total_towers}, replay={rep_towers}"
                        )

                    # (b) Full per-day Act I score series (1..days) — catches ANY mid-run trajectory tampering!
                    rep_snaps = replay.get("snapshots") or {}
                    for d in range(1, days_count + 1):
                        b_s = _safe_int((snapshots_by_day.get(d) or {}).get("score"))
                        r_s = _safe_int((rep_snaps.get(d) or {}).get("score"))
                        if b_s != r_s:
                            errors.append(
                                f"Independent replay daily score trajectory mismatch at day {d}: bundle={b_s}, replay={r_s}"
                            )
                            break

                    # (c) Every certified blueprint's ID & canonical hash + full blueprints.json attribution parity
                    rep_bp_ids = sorted(_extract_bp_identity(rec) for rec in (replay.get("blueprints") or []))
                    if sorted(bundle_bp_identities) != rep_bp_ids:
                        errors.append(
                            f"Independent replay certified blueprint set/hash mismatch: "
                            f"bundle={len(bundle_bp_identities)} vs replay={len(rep_bp_ids)}"
                        )
                    bundle_bp_attrs = _extract_blueprint_attributions(bp_list)
                    rep_bp_attrs = _extract_blueprint_attributions(replay.get("blueprints"))
                    if bundle_bp_attrs != rep_bp_attrs:
                        diff_bp = f"bundle={len(bundle_bp_attrs)} vs replay={len(rep_bp_attrs)}"
                        for idx_b in range(min(len(bundle_bp_attrs), len(rep_bp_attrs))):
                            if bundle_bp_attrs[idx_b] != rep_bp_attrs[idx_b]:
                                diff_bp = (
                                    f"first diff at {bundle_bp_attrs[idx_b][0]!r}: "
                                    f"bundle={bundle_bp_attrs[idx_b]} vs replay={rep_bp_attrs[idx_b]}"
                                )
                                break
                        errors.append(
                            f"Independent replay blueprints.json attribution mismatch ({diff_bp})"
                        )

                    # (c2) Full daily (1..days) landmark provenance & final-day adoption/originator parity
                    for d in range(1, days_count + 1):
                        b_day_lm = _extract_landmark_records((snapshots_by_day.get(d) or {}).get("towers"))
                        r_day_lm = _extract_landmark_records((rep_snaps.get(d) or {}).get("towers"))
                        if b_day_lm != r_day_lm:
                            diff_day = f"bundle={len(b_day_lm)} vs replay={len(r_day_lm)}"
                            for idx_dl in range(min(len(b_day_lm), len(r_day_lm))):
                                if b_day_lm[idx_dl] != r_day_lm[idx_dl]:
                                    diff_day = (
                                        f"first diff at index {idx_dl}: bundle={b_day_lm[idx_dl]} "
                                        f"vs replay={r_day_lm[idx_dl]}"
                                    )
                                    break
                            errors.append(
                                f"Independent replay daily landmark provenance mismatch at day {d} ({diff_day})"
                            )
                            break
                    bundle_landmarks = _extract_landmark_records(final_towers_list)
                    rep_landmarks = _extract_landmark_records(replay.get("towers"))
                    if bundle_landmarks != rep_landmarks:
                        diff_detail = f"bundle={len(bundle_landmarks)} vs replay={len(rep_landmarks)}"
                        for idx_l in range(min(len(bundle_landmarks), len(rep_landmarks))):
                            if bundle_landmarks[idx_l] != rep_landmarks[idx_l]:
                                diff_detail = (
                                    f"first diff at index {idx_l}: bundle={bundle_landmarks[idx_l]} "
                                    f"vs replay={rep_landmarks[idx_l]}"
                                )
                                break
                        errors.append(
                            f"Independent replay landmark adoption/originator record mismatch ({diff_detail})"
                        )
                    rep_adoption_rate = (
                        round(sum(1 for r in rep_landmarks if r[4]) / len(rep_landmarks), 4)
                        if rep_landmarks
                        else 0.0
                    )
                    if abs(report.adoption_rate - rep_adoption_rate) > 1e-4:
                        errors.append(
                            f"Independent replay derived adoptionRate mismatch: "
                            f"bundle={report.adoption_rate}, replay={rep_adoption_rate}"
                        )

                    # (d) Mandatory Act II machine_only.json score series replay
                    rep_mo = replay.get("machine_only")
                    if isinstance(rep_mo, dict) and isinstance(rep_mo.get("series"), dict) and len(rep_mo["series"]) >= 2:
                        if not mo_path.is_file() or not isinstance(mo_doc, dict) or not isinstance(mo_doc.get("series"), dict):
                            errors.append(
                                "Mandatory Act II replay violation: missing required cache/machine_only.json expected by deterministic replay"
                            )
                        else:
                            rep_mo_series = rep_mo["series"]
                            b_mo_series = mo_doc["series"]
                            if set(b_mo_series.keys()) != set(rep_mo_series.keys()):
                                errors.append(
                                    f"Independent replay Act II series day-keys mismatch: "
                                    f"bundle={len(b_mo_series)} days vs replay={len(rep_mo_series)} days"
                                )
                            else:
                                for dk in sorted(rep_mo_series.keys(), key=lambda x: int(x)):
                                    if int(round(float(b_mo_series[dk]))) != int(round(float(rep_mo_series[dk]))):
                                        errors.append(
                                            f"Independent replay Act II score mismatch at day {dk}: "
                                            f"bundle={b_mo_series[dk]}, replay={rep_mo_series[dk]}"
                                        )
                                        break

                    # (e) Ledger conservation totals AND exact event-by-event ledger_events replay parity
                    rep_ledger = replay.get("ledger") or {}
                    bundle_ledger_src = ledger_doc if ledger_doc else summary_doc
                    for lf in REQUIRED_LEDGER_FIELDS:
                        if lf in rep_ledger and _is_finite(bundle_ledger_src.get(lf)):
                            if abs(float(bundle_ledger_src[lf]) - float(rep_ledger[lf])) > 0.05:
                                errors.append(
                                    f"Independent replay ledger mismatch on {lf}: "
                                    f"bundle={bundle_ledger_src[lf]}, replay={rep_ledger[lf]}"
                                )
                    b_raw_events = (
                        ledger_doc.get("events")
                        if isinstance(ledger_doc, dict) and "events" in ledger_doc
                        else summary_doc.get("ledgerEvents")
                    )
                    r_raw_events = (
                        rep_ledger.get("events")
                        if isinstance(rep_ledger, dict) and "events" in rep_ledger
                        else replay.get("ledger_events")
                    )
                    b_norm_events = _canonical_ledger_events(b_raw_events)
                    r_norm_events = _canonical_ledger_events(r_raw_events)
                    if b_norm_events != r_norm_events:
                        ev_diff = f"bundle={len(b_norm_events)} events vs replay={len(r_norm_events)} events"
                        for idx_e in range(min(len(b_norm_events), len(r_norm_events))):
                            if b_norm_events[idx_e] != r_norm_events[idx_e]:
                                ev_diff = (
                                    f"first diff at event[{idx_e}]: bundle={b_norm_events[idx_e]} "
                                    f"vs replay={r_norm_events[idx_e]}"
                                )
                                break
                        errors.append(
                            f"Independent replay ledger_events mismatch ({ev_diff})"
                        )

                    if len(errors) == 0:
                        report.replay_verified = True
                except Exception as exc:
                    errors.append(f"Independent replay failed: {exc}")

    # Hard fail-closed invariant: NEVER return valid=True with replay_verified=False for verified_* tiers!
    if needs_replay and not report.replay_verified and len(errors) == 0:
        errors.append(f"Fail-closed replay enforcement: {report.verified_status} requires replay_verified=True")

    report.valid = len(errors) == 0
    return report


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Independently verify OpenEridu community city submission bundle(s).")
    ap.add_argument("paths", nargs="*", help="Submission directory path(s) (e.g. submissions/my-city)")
    ap.add_argument("--all", action="store_true", help="Verify every submission under submissions/")
    ap.add_argument("--json", action="store_true", dest="as_json", help="Emit JSON verification report")
    ap.add_argument("--skip-replay", action="store_true", help="Skip deterministic reference replay (debug only)")
    args = ap.parse_args(argv)

    raw_targets: list[Path] = []
    if args.all:
        sub_root = REPO_ROOT / "submissions"
        if sub_root.is_dir():
            raw_targets.extend(sorted(p for p in sub_root.iterdir() if p.is_dir() and not p.name.startswith(".")))
    for p in args.paths:
        raw_targets.append(Path(p))

    # Deduplicate resolved paths so `--all` + explicit duplicate path never double-verifies the same dir
    seen_paths: set[Path] = set()
    targets: list[Path] = []
    for t in raw_targets:
        rt = t.resolve()
        if rt not in seen_paths:
            seen_paths.add(rt)
            targets.append(t)

    if not targets:
        if args.as_json:
            print(json.dumps({"valid": True, "reports": []}, indent=2))
        else:
            print("No submissions found to verify.")
        return 0

    reports = [verify_submission(t, skip_replay=args.skip_replay) for t in targets]
    all_ok = all(r.valid for r in reports)

    if args.as_json:
        print(json.dumps({"valid": all_ok, "reports": [r.to_dict() for r in reports]}, indent=2))
    else:
        for r in reports:
            badge = "PASS" if r.valid else "FAIL"
            mod_note = f" [mods: {', '.join(r.custom_mods)}]" if r.custom_mods else ""
            rep_note = " | replay=VERIFIED" if r.replay_verified else ""
            print(
                f"[{badge}] {r.slug} - {r.verified_status}{mod_note}{rep_note} | "
                f"by {r.author} | {r.agents} agents, {r.days}d, score {r.score:,} | "
                f"{r.blueprint_count} designs / {r.total_towers} towers (Tier {r.highest_tier}) | "
                f"{r.file_count} files ({r.total_bytes / 1024:.1f} KB) | sha={r.bundle_sha256[:12]}"
            )
            for w in r.warnings:
                print(f"  WARN: {w}")
            for e in r.errors:
                print(f"  ERROR: {e}")

    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
