"""Single-process Claude CLI `/usage` poller writing `runs/opus56_holiday_quota_state.json` atomically.
Eliminates per-day `/usage` stalls in `run_authority_exp.py` and `run_policy_only_with_claude_guard.py`.
Runs cleanly until stopped or weekly usage >= 90%.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools import run_opus56_castle as C56  # noqa: E402
from tools.run_opus_prompt_exp import query_claude_usage as query_claude_pty  # noqa: E402

STATE_PATH = ROOT / "runs" / "opus56_holiday_quota_state.json"


def atomic_write(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
    tmp.replace(path)


def poll_once() -> dict | None:
    try:
        info = query_claude_pty(timeout=60)
        if info and info.get("week_all_pct") is not None:
            info.setdefault("hard_stop", False)
            info.setdefault("hard_stop_reason", "")
            atomic_write(STATE_PATH, info)
            print(
                f"{time.strftime('%H:%M:%S')} [claude-poller] session={info.get('session_pct')}% "
                f"week_all={info.get('week_all_pct')}% resets={info.get('session_resets_raw')}",
                flush=True,
            )
            return info
    except Exception as exc:
        print(f"{time.strftime('%H:%M:%S')} [claude-poller] warn: {exc}", flush=True)
    return None


def main() -> None:
    C56.install_quiet_windows_subprocess()
    while True:
        info = poll_once()
        if info and float(info.get("week_all_pct", 0)) >= 100.0:
            print("[claude-poller] week_all >= 100%; exiting.", flush=True)
            return
        time.sleep(300.0)


if __name__ == "__main__":
    main()
