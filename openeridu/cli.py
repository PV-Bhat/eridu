"""OpenEridu Command-Line Interface (`python -m openeridu.cli run ...`)."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import sys

from .blueprint import validate_blueprint
from .renderer import preview_building
from .sim import SimulationConfig, export_submission_bundle, run_open_eridu_simulation
from .theme import THEME_PRESETS, validate_city_theme


def _cmd_run(args: argparse.Namespace) -> int:
    custom_theme = None
    if args.theme_file:
        custom_theme = json.loads(Path(args.theme_file).read_text(encoding="utf-8"))
        tres = validate_city_theme(custom_theme)
        if not tres.valid:
            print(f"ERROR: invalid theme file: {'; '.join(tres.errors)}", file=sys.stderr)
            return 2

    resolved_api_key = args.api_key
    if args.mode == "llm" and not resolved_api_key:
        provider_env = {
            "openai": "OPENAI_API_KEY",
            "openai_compat": "OPENAI_API_KEY",
            "anthropic": "ANTHROPIC_API_KEY",
            "gemini": "GEMINI_API_KEY",
        }.get(args.provider, "OPENAI_API_KEY")
        resolved_api_key = os.environ.get("OPEN_ERIDU_API_KEY") or os.environ.get(provider_env) or ""
        if not resolved_api_key:
            print(
                f"ERROR: --mode llm requires an API key. Pass --api-key or set OPEN_ERIDU_API_KEY / {provider_env}.",
                file=sys.stderr,
            )
            return 2

    cfg = SimulationConfig(
        slug=args.slug,
        title=args.title or args.slug,
        tagline=args.tagline,
        author=args.author,
        agents=args.agents,
        days=args.days,
        seed=args.seed,
        mode=args.mode,
        theme_id=args.theme,
        custom_theme=custom_theme,
        custom_mods=list(args.custom_mod or []),
        afterlife_days=args.afterlife_days,
        llm_provider=args.provider,
        llm_model=args.model,
        llm_api_key=resolved_api_key,
        llm_base_url=args.base_url,
    )
    out_dir = Path(args.out) if args.out else Path("submissions") / cfg.slug
    result = run_open_eridu_simulation(cfg)
    submission = export_submission_bundle(result, out_dir)
    total_bytes = sum(p.stat().st_size for p in out_dir.rglob("*") if p.is_file())
    print(
        json.dumps(
            {
                "slug": submission["slug"],
                "outDir": str(out_dir),
                "verifiedStatus": submission["verifiedStatus"],
                "agents": submission["agents"],
                "days": submission["days"],
                "finalScore": submission["finalScore"],
                "highestTier": submission["highestTier"],
                "uniqueBlueprints": submission["uniqueBlueprints"],
                "totalTowers": submission["totalTowers"],
                "bundleBytes": total_bytes,
                "bundleMB": round(total_bytes / (1024 * 1024), 3),
                "bundleSha256": submission["bundleSha256"],
            },
            indent=2,
        )
    )
    return 0


def _cmd_validate_blueprint(args: argparse.Namespace) -> int:
    spec = json.loads(Path(args.file).read_text(encoding="utf-8"))
    city_score = float(args.city_score) if args.city_score is not None else None
    res = validate_blueprint(spec, city_score=city_score)
    print(json.dumps(res.to_dict(), indent=2))
    return 0 if res.valid else 1


def _cmd_preview(args: argparse.Namespace) -> int:
    src = Path(args.file)
    raw = src.read_text(encoding="utf-8")
    spec_or_code: object
    if src.suffix.lower() == ".json":
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            # Support community blueprints.json list files directly (select by --id or first entry!)
            chosen = None
            for item in parsed:
                sp = item.get("spec") if isinstance(item, dict) and isinstance(item.get("spec"), dict) else item
                if not isinstance(sp, dict):
                    continue
                if not args.id or sp.get("id") == args.id:
                    chosen = sp
                    break
            if chosen is None:
                print(f"ERROR: blueprint id '{args.id}' not found in {src}", file=sys.stderr)
                return 2
            spec_or_code = chosen
        elif isinstance(parsed, dict) and isinstance(parsed.get("spec"), dict):
            spec_or_code = parsed["spec"]
        else:
            spec_or_code = parsed
    else:
        spec_or_code = raw
    out_path = Path(args.out) if args.out else src.with_suffix(".preview.png")
    info = preview_building(spec_or_code, out_path, title=args.title or None)  # type: ignore[arg-type]
    print(json.dumps(info, indent=2))
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="openeridu", description="OpenEridu Civilization & Skyscraper CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    p_run = sub.add_parser("run", help="Run an OpenEridu civilization simulation and export a PR submission bundle.")
    p_run.add_argument("--slug", required=True, help="URL-safe city slug (e.g. openeridu-ziggurat-metro-01)")
    p_run.add_argument("--title", default="", help="Human-readable city title")
    p_run.add_argument("--tagline", default="Agent-designed Cyber-Sumer metropolis built with OpenEridu")
    p_run.add_argument("--author", default="OpenEridu Reference Swarm")
    p_run.add_argument("--agents", type=int, default=12)
    p_run.add_argument("--days", type=int, default=200)
    p_run.add_argument("--seed", type=int, default=1)
    p_run.add_argument("--mode", choices=["reference", "llm"], default="reference")
    p_run.add_argument("--provider", choices=["openai", "anthropic", "gemini", "openai_compat"], default="openai")
    p_run.add_argument("--model", default="gpt-4o", help="Model ID for --mode llm")
    p_run.add_argument("--api-key", default="", help="API key for --mode llm")
    p_run.add_argument("--base-url", default="", help="Optional custom OpenAI-compatible base URL")
    p_run.add_argument("--theme", choices=sorted(THEME_PRESETS.keys()), default="golden_hour")
    p_run.add_argument("--theme-file", default="", help="Optional path to custom city_theme.json")
    p_run.add_argument("--custom-mod", action="append", default=[], help="Declare custom mod identifier (repeatable)")
    p_run.add_argument("--afterlife-days", type=int, default=200)
    p_run.add_argument("--out", default="", help="Output directory (defaults to submissions/<slug>)")
    p_run.set_defaults(func=_cmd_run)

    p_val = sub.add_parser("validate-blueprint", help="Validate a modular_v1 or ArchCode BlueprintSpec JSON file.")
    p_val.add_argument("file", help="Path to blueprint JSON file")
    p_val.add_argument("--city-score", type=float, default=None, help="Optional city score for score-gated height check")
    p_val.set_defaults(func=_cmd_validate_blueprint)

    p_prev = sub.add_parser("preview", help="Self-render a 1024x1024 4-view PNG architectural sheet (CPU-only).")
    p_prev.add_argument("file", help="Path to a BlueprintSpec JSON file, blueprints.json list, or ArchCode source file")
    p_prev.add_argument("--id", default="", help="Optional blueprint id when previewing a blueprints.json list")
    p_prev.add_argument("--out", default="", help="Output PNG path")
    p_prev.add_argument("--title", default="", help="Optional title banner override")
    p_prev.set_defaults(func=_cmd_preview)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
