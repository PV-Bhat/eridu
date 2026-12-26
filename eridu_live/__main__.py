"""CLI entrypoint for Project ERiDU v12.9.0 (`python -m eridu_live` / `eridu`).

Commands (Spec Section 3.1):
  eridu play --demo [--seats 5] [--days 100] [--clock brisk]
  eridu play --seats 5 --model claude-opus-5-5@low
  eridu play --seat 1=gpt-6.2-sol@low --seat 2=oai:my-model
  eridu play --arena --seats 5
  eridu doctor [--json]
  eridu mcp --server http://127.0.0.1:8765 [--token TOKEN]
"""

from __future__ import annotations

import argparse
from pathlib import Path
import signal
import sys
import threading
import webbrowser

from . import PRESETS, SEASON_ZERO_SEED, __version__
from .backends import estimate_max_wakes
from .doctor import doctor_json, format_doctor_text, run_doctor
from .ledger import VALID_CLOCKS
from .mcp import serve_stdio
from .server import LiveServerState, create_server


def _parse_seat_overrides(items: list[str] | None) -> dict[str, str]:
    out: dict[str, str] = {}
    for raw in items or ():
        if "=" not in raw:
            raise ValueError(f"invalid --seat value {raw!r}; expected SEAT=MODEL (e.g. 1=gpt-6.2-sol@low)")
        k, v = raw.split("=", 1)
        out[k.strip()] = v.strip()
    return out


def _cmd_doctor(args: argparse.Namespace) -> int:
    if args.json:
        print(doctor_json())
    else:
        print(format_doctor_text(run_doctor()))
    return 0


def _cmd_mcp(args: argparse.Namespace) -> int:
    serve_stdio(args.server, session_token=args.token or "")
    return 0


def _cmd_play(args: argparse.Namespace) -> int:
    seat_overrides = _parse_seat_overrides(args.seat)
    mode = "arena" if args.arena else ("demo" if args.demo or (not args.model and not seat_overrides) else "swarm")
    guided = not args.blind
    clock = args.clock or ("autonomous" if (args.blind or args.directive) else "brisk")

    ceiling = estimate_max_wakes(args.seats, args.days)
    state = LiveServerState(
        runs_dir=Path(args.runs_dir) if args.runs_dir else None,
        allow_private=bool(args.private),
        include_archive=True,
    )
    server = create_server(port=args.port, state=state, verbose=bool(args.verbose))
    url = server.url

    snap = state.create_game(
        {
            "mode": mode,
            "arena": args.arena,
            "demo": mode == "demo",
            "seats": args.seats,
            "days": args.days,
            "seed": args.seed,
            "preset": args.preset,
            "model": args.model or "",
            "seat_models": seat_overrides,
            "guided": guided,
            "blind": args.blind,
            "directive": args.directive,
            "clock": clock,
            "afterlife_to": 0 if args.no_afterlife else args.afterlife_to,
            "run_act2": not args.no_afterlife,
            "game_id": args.game_id,
            "skip_preflight": bool(args.skip_preflight),
            "turn_timeout_s": args.turn_timeout,
        },
        auto_start=True,
    )

    game_id = snap["game_id"]
    play_url = f"{url}/?screen=play&game={game_id}&run={snap['run_base']}"
    print(f"Project ERiDU v{__version__} Live Server running at {url}", flush=True)
    print(f"Open Play view:  {play_url}", flush=True)
    print(
        f"Game {game_id}: mode={mode}, condition={snap['condition']}, seats={args.seats}, "
        f"days={args.days}, seed={args.seed}, clock={clock}",
        flush=True,
    )
    print(
        f"Wake ceiling: up to {ceiling['nominal_max_wakes']} wakes "
        f"(worst case {ceiling['worst_case_attempts']} with retries, plus lookups)",
        flush=True,
    )
    if args.arena:
        print(
            f"Arena MCP shim: py -3.12 -m eridu_live mcp --server {url} --token {state.session_token}",
            flush=True,
        )
    if args.dev:
        print(
            f"Dev mode: start Vite (`cd viewer && ERIDU_LIVE_PORT={server.server_address[1]} npm run dev`) "
            "which proxies /api/v1 to this server.",
            flush=True,
        )
    elif args.open_browser:
        threading.Timer(0.4, lambda: webbrowser.open(play_url)).start()

    stop_event = threading.Event()

    def _on_signal(_signum, _frame):
        stop_event.set()
        threading.Thread(target=server.shutdown, daemon=True).start()

    try:
        signal.signal(signal.SIGINT, _on_signal)
        signal.signal(signal.SIGTERM, _on_signal)
    except ValueError:
        pass

    try:
        server.serve_forever(poll_interval=0.25)
    finally:
        server.server_close()
    return 0


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="eridu", description=f"Project ERiDU v{__version__} Live Instrument & MCP Arena")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_doc = sub.add_parser("doctor", help="Check Python, tiktoken, castle fingerprint, CLI logins, and BYOK keys")
    p_doc.add_argument("--json", action="store_true", help="Output machine-readable JSON")
    p_doc.set_defaults(func=_cmd_doctor)

    p_mcp = sub.add_parser("mcp", help="Run the stdio MCP shim over a running eridu_live HTTP server")
    p_mcp.add_argument("--server", required=True, help="Local server URL, e.g. http://127.0.0.1:8765")
    p_mcp.add_argument("--token", default="", help="Optional session token for join_seat / send_human_decree")
    p_mcp.set_defaults(func=_cmd_mcp)

    p_play = sub.add_parser("play", help="Start a live ERiDU city and local web server")
    p_play.add_argument("--demo", action="store_true", help="Zero-key bot demo")
    p_play.add_argument("--arena", action="store_true", help="External agent arena mode (MCP seats)")
    p_play.add_argument("--seats", type=int, default=5, help="Number of governor seats (default: 5)")
    p_play.add_argument("--days", type=int, default=100, help="Act I length in days (default: 100)")
    p_play.add_argument("--seed", default=SEASON_ZERO_SEED, help=f"World seed (default: {SEASON_ZERO_SEED})")
    p_play.add_argument("--preset", choices=sorted(PRESETS), default="castle", help="Rule preset (default: castle)")
    p_play.add_argument("--model", default="", help="Default model for all seats (e.g. claude-opus-5-5@low)")
    p_play.add_argument("--seat", action="append", help="Per-seat override, e.g. --seat 1=gpt-6.2-sol@low")
    p_play.add_argument("--blind", action="store_true", help="Blind standard condition (no decrees)")
    p_play.add_argument("--directive", default=None, help="Fixed upfront directive before Day 1")
    p_play.add_argument("--clock", choices=VALID_CLOCKS, default=None, help="Intervention window clock preset")
    p_play.add_argument("--afterlife-to", type=int, default=400, help="Act II target day (default: 400)")
    p_play.add_argument("--no-afterlife", action="store_true", help="Skip Act II continuation")
    p_play.add_argument("--turn-timeout", type=float, default=300.0, help="Arena turn auto_idle timeout in seconds")
    p_play.add_argument("--port", type=int, default=8765, help="Local HTTP port (default: 8765)")
    p_play.add_argument("--game-id", default="", help="Optional custom game/run ID")
    p_play.add_argument("--runs-dir", default="", help="Override runs/ directory")
    p_play.add_argument("--dev", action="store_true", help="Run API server alongside `vite dev` proxy")
    p_play.add_argument("--private", action="store_true", help="Allow private/ files under /data/")
    p_play.add_argument("--open", dest="open_browser", action="store_true", help="Open browser automatically")
    p_play.add_argument("--skip-preflight", action="store_true", help="Skip live provider preflight probe")
    p_play.add_argument("--verbose", action="store_true", help="Log HTTP requests")
    p_play.set_defaults(func=_cmd_play)

    return ap


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
