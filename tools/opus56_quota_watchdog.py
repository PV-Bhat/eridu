"""Shared Claude quota watchdog for parallel Opus 5.6 holiday burn streams.
Polls `query_claude_usage()` every 45s and writes `runs/opus56_holiday_quota_state.json`.
Sets `hard_stop: true` immediately if `week_all_pct >= 93%` (strictly under 95% ceiling).
"""
import json, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from tools.run_opus_prompt_exp import query_claude_usage
from tools.run_opus56_castle import append_quota_csv

STATE = ROOT / "runs" / "opus56_holiday_quota_state.json"
CSV = ROOT / "runs" / "opus56_holiday_quota_log.csv"
STOP_WEEK = 93.0
HARD_CEILING = 95.0
BASELINE = 25.0

while True:
    try:
        info = query_claude_usage(timeout=90)
        w = info.get("week_all_pct")
        s = info.get("session_pct")
        stop = (w is not None and float(w) >= STOP_WEEK)
        payload = {**info, "hard_stop": stop, "hard_stop_reason": f"week_all={w}% >= {STOP_WEEK}%" if stop else ""}
        tmp = STATE.with_suffix(".tmp")
        tmp.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        tmp.replace(STATE)
        append_quota_csv(
            CSV, info=info, baseline_week_pct=BASELINE,
            hard_week_ceiling_pct=HARD_CEILING, stop_week_pct=STOP_WEEK,
            status="WEEK_CAP_STOP" if stop else "OK",
            active_runs="parallel-holiday-burn", note="watchdog-45s",
        )
        print(f"{time.strftime('%H:%M:%S')} [watchdog] week={w}% session={s}% hard_stop={stop}", flush=True)
        if stop:
            break
    except Exception as exc:
        print(f"{time.strftime('%H:%M:%S')} [watchdog] warn: {exc}", flush=True)
    time.sleep(45)
