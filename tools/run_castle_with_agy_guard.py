"""Run canonical `tools/run_game.py` (`castle` preset, untouched `rules_sha256`) for `agy` Gemini models
with custom timeout and committed-day-boundary `agy usage` quota guard.

Zero edits under `eridu/`. Strictly in-process hooks matching `tools/run_contrib_with_agy_guard.py`.
"""

from __future__ import annotations

import argparse
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools import run_game as rg  # noqa: E402
from tools.run_contrib_with_agy_guard import (  # noqa: E402
    install_agy_day_boundary_guard,
    install_agy_timeout,
)
from tools.run_opus_prompt_exp import DeadlineReached, EXIT_DEADLINE  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser(description="Canonical run_game.py wrapper with agy timeout & quota guard.")
    ap.add_argument("--agy-timeout", type=int, default=480)
    ap.add_argument("--min-quota-pct", type=float, default=5.0)
    ap.add_argument("--agy-quota-state", default="")
    ap.add_argument("--deadline", default="")
    ap.add_argument("rest", nargs=argparse.REMAINDER)
    args = ap.parse_args()

    forwarded = list(args.rest)
    if forwarded and forwarded[0] == "--":
        forwarded = forwarded[1:]

    from tools.fast_live_patch import install_fast_live_patch

    install_fast_live_patch(use_wal=True)
    deadline_dt = datetime.fromisoformat(args.deadline) if args.deadline else None
    install_agy_timeout(args.agy_timeout)
    install_agy_day_boundary_guard(
        min_quota_pct=args.min_quota_pct,
        quota_state_path=Path(args.agy_quota_state) if args.agy_quota_state else None,
        deadline_dt=deadline_dt,
    )

    sys.argv = [str(ROOT / "tools" / "run_game.py"), *forwarded]
    try:
        rg.main()
    except DeadlineReached as exc:
        print(f"PAUSED CLEANLY AT DEADLINE: {exc}", flush=True)
        sys.exit(EXIT_DEADLINE)


if __name__ == "__main__":
    main()
