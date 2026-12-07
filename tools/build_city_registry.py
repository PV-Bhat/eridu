#!/usr/bin/env python3
"""Build the static OpenEridu community city registry with byte-for-byte hash parity.

Re-verifies every bundle in `submissions/*/` using `tools/verify_submission.py`,
copies ALL verified static files **byte-for-byte** (NEVER mutating `blueprints.json`,
so `verify_submission.py` passes identically on `viewer/public/cities/<slug>/` too!),
and writes `viewer/public/cities/registry.json`.

Usage:
  python tools/build_city_registry.py
  python tools/build_city_registry.py --submissions-dir submissions --out-dir viewer/public/cities
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import shutil
import sys
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
if str(REPO_ROOT / "tools") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "tools"))

from verify_submission import ALLOWED_EXTENSIONS, verify_submission  # noqa: E402


def _read_json(path: Path) -> Any:
    if not path.is_file():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def _summarize_afterlife(mo_path: Path) -> dict[str, Any]:
    raw = _read_json(mo_path)
    if not isinstance(raw, dict) or not isinstance(raw.get("series"), dict):
        return {}
    entries = sorted(
        ((int(k), float(v)) for k, v in raw["series"].items() if str(k).isdigit()),
        key=lambda pair: pair[0],
    )
    if len(entries) < 2:
        return {}
    start_day, start_score = entries[0]
    last_day, last_score = entries[-1]
    target_day = int(raw.get("to", max(400, last_day)))
    pre_idx = max(0, len(entries) - (2 if last_day == target_day else 1))
    pre_day = entries[pre_idx][0]
    span = max(1, pre_day - start_day)
    win = max(1, min(30, int(span * 0.25)))
    by_day = dict(entries)
    early_gain = (by_day[start_day + win] - start_score) / win if (start_day + win) in by_day else 0.0
    late_gain = (by_day[pre_day] - by_day[pre_day - win]) / win if (pre_day - win) in by_day else 0.0

    flat = 0
    first_stall: int | None = None
    for i in range(1, len(entries)):
        prev_v = entries[i - 1][1]
        cur_v = entries[i][1]
        flat = flat + 1 if (prev_v > 0 and cur_v < prev_v * 1.001) else 0
        if flat >= 10 and first_stall is None:
            first_stall = entries[i][0]
    stall_verified = last_day < target_day and first_stall == last_day

    accel: float | None = None
    if last_day < target_day:
        regime = "stalled" if stall_verified else "incomplete"
    elif early_gain <= 0:
        regime = "undefined"
    elif late_gain <= 0:
        accel = round(late_gain / early_gain, 3)
        regime = "reversal"
    else:
        accel = round(late_gain / early_gain, 3)
        regime = "accelerating" if accel > 1.5 else "linear" if accel >= 0.9 else "decelerating"

    return {
        "afterlifeLastDay": last_day,
        "afterlifeTargetDay": target_day,
        "afterlifeLastScore": round(last_score),
        "afterlifeAccel": accel,
        "afterlifeRegime": regime,
        "afterlifeStalled": stall_verified,
        "afterlifeStallVerified": stall_verified,
    }


def _copy_verified_bundle_exact(src_dir: Path, dst_dir: Path) -> None:
    """Copy every verified file byte-for-byte (preserves exact SHA-256 checksums & bundleSha256!)."""
    if dst_dir.exists():
        shutil.rmtree(dst_dir)
    dst_dir.mkdir(parents=True, exist_ok=True)

    for item in sorted(src_dir.rglob("*")):
        if item.is_symlink() or item.is_dir():
            continue
        rel = item.relative_to(src_dir)
        if any(p.startswith(".") for p in rel.parts):
            continue
        if item.suffix.lower() not in ALLOWED_EXTENSIONS:
            continue
        out_path = dst_dir / rel
        out_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(item, out_path)


def build_registry(submissions_dir: Path, out_dir: Path) -> dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    cities: list[dict[str, Any]] = []
    published_slugs: set[str] = set()

    if submissions_dir.is_dir():
        bundle_dirs = sorted(p for p in submissions_dir.iterdir() if p.is_dir() and not p.name.startswith("."))
    else:
        bundle_dirs = []

    for bdir in bundle_dirs:
        report = verify_submission(bdir)
        if not report.valid:
            msg = "\n  - ".join(report.errors)
            raise RuntimeError(f"Submission {bdir.name!r} failed independent verification:\n  - {msg}")
        if report.verified_status.startswith("verified_") and not report.replay_verified:
            raise RuntimeError(
                f"Submission {bdir.name!r} claimed {report.verified_status} without replay_verified=True (refusing to publish)"
            )

        slug = report.slug
        published_slugs.add(slug)
        _copy_verified_bundle_exact(bdir, out_dir / slug)

        sub = _read_json(bdir / "submission.json") or {}
        theme = _read_json(bdir / "city_theme.json")
        manifest = (
            _read_json(bdir / "cache" / "export" / "manifest.json")
            or _read_json(bdir / "cache" / "export" / "observer" / "run_manifest.json")
            or {}
        )
        summary = _read_json(bdir / "cache" / "export" / "summary.json") or {}
        model_id = None
        models = manifest.get("models")
        if isinstance(models, dict):
            for m in models.values():
                if isinstance(m, dict) and isinstance(m.get("requested"), str) and m["requested"].strip():
                    model_id = m["requested"].strip()
                    break

        run_mode = sub.get("mode") or summary.get("mode") or ("llm" if model_id and "reference" not in model_id.lower() else "reference")

        # Always derive adoptionRate strictly from verified landmark/adoption records (never blindly from submission.json!)
        adoption_rate = report.adoption_rate

        afterlife_path = bdir / "cache" / "machine_only.json"
        has_afterlife = afterlife_path.is_file()
        manifest_rel = (
            "cache/export/manifest.json"
            if (bdir / "cache" / "export" / "manifest.json").is_file()
            else "cache/export/observer/run_manifest.json"
        )
        summary_rel = (
            "cache/export/summary.json"
            if (bdir / "cache" / "export" / "summary.json").is_file()
            else "cache/export/observer/aggregates/daily_summary.json"
        )
        has_city_theme = (bdir / "city_theme.json").is_file()

        entry: dict[str, Any] = {
            "slug": slug,
            "title": sub.get("title") or slug,
            "tagline": sub.get("tagline"),
            "author": sub.get("author") or "Community",
            "engineVersion": sub.get("engineVersion") or "openeridu-1.0.0",
            "verifiedStatus": report.verified_status,
            "customMods": report.custom_mods,
            "modSpecs": sub.get("modSpecs") or manifest.get("modSpecs"),
            "runMode": run_mode,
            "bundleSha256": report.bundle_sha256,
            "highestTier": report.highest_tier,
            "uniqueBlueprints": report.blueprint_count,
            "totalTowers": report.total_towers,
            "adoptionRate": adoption_rate,
            "scoreHeightCapMeters": sub.get("scoreHeightCapMeters") or manifest.get("scoreHeightCapMeters"),
            "cityThemeName": theme.get("name") if isinstance(theme, dict) else None,
            "cityTheme": theme if isinstance(theme, dict) else None,
            "hasCityTheme": has_city_theme,
            "hasAfterlife": has_afterlife,
            "manifestPath": manifest_rel,
            "summaryPath": summary_rel,
            "agents": report.agents,
            "days": report.days,
            "score": report.score,
            "seed": str(manifest.get("seed")) if manifest.get("seed") is not None else None,
            "model": model_id or sub.get("model"),
            "sourceRepoUrl": sub.get("sourceRepoUrl"),
            "submittedAt": sub.get("submittedAt"),
            **_summarize_afterlife(afterlife_path),
        }
        cities.append({k: v for k, v in entry.items() if v is not None})

    # Clean up any stale city folders removed from submissions/
    for child in list(out_dir.iterdir()):
        if child.is_dir() and child.name not in published_slugs:
            shutil.rmtree(child)

    registry = {
        "version": 1,
        "count": len(cities),
        "cities": cities,
    }
    reg_path = out_dir / "registry.json"
    reg_path.write_text(json.dumps(registry, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return registry


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Verify submissions/ and build viewer/public/cities/registry.json.")
    ap.add_argument("--submissions-dir", default=str(REPO_ROOT / "submissions"))
    ap.add_argument("--out-dir", default=str(REPO_ROOT / "viewer" / "public" / "cities"))
    args = ap.parse_args(argv)

    registry = build_registry(Path(args.submissions_dir), Path(args.out_dir))
    print(f"Built OpenEridu city registry: {registry['count']} verified city bundle(s) -> {Path(args.out_dir) / 'registry.json'}")
    for c in registry["cities"]:
        print(
            f"  - {c['slug']} ({c['verifiedStatus']}, mode={c.get('runMode', 'reference')}) | "
            f"Tier {c.get('highestTier', 1)}, {c.get('uniqueBlueprints', 0)} designs / {c.get('totalTowers', 0)} towers, "
            f"{c.get('agents', 0)} agents, {c.get('days', 0)}d"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
