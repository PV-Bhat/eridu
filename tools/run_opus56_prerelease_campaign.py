"""Sequential pre-release scientific campaign on Claude Opus 5.6 (`claude-opus-5-6@medium`).
Zero edits under `eridu/`, zero Codex usage, strict day-boundary Claude quota guard (85-88% 5h taper, 90% weekly stop).

Phase 1 (C3 delivery-channel confound resolution, N=5, 40 days + Act II d160):
  - C3_user_game_rules-s1  (exact AgyCLI/CodexCLI user-message # GAME RULES mirror)
  - C3_user_game_rules-s2
  - C3_user_game_rules-s3
  - C3_user_charter_only-s1 (single-variable isolation: base manual in system, charter in user)

Phase 2 (Policy-Only / E-10 Machine Comms cross-lab replication on Opus 5.6, 100 days + Act II d400):
  - opus56-policyonly-solo-01 (N=1, seed 1)
  - opus56-policyonly-n5-01   (N=5, seed 1)
  - opus56-policyonly-n10-01  (N=10, seed 1)
"""

from __future__ import annotations

import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

AUTH_SCRIPT = ROOT / "research-runs" / "authority-and-hierarchies" / "run_authority_exp.py"
AUTH_OUT = ROOT / "research-runs" / "authority-and-hierarchies" / "runs_opus56_channel_swap"
PO_SCRIPT = ROOT / "tools" / "run_policy_only_with_claude_guard.py"

C3_JOBS = [
    ("C3_user_game_rules-s1", "user_game_rules", "1"),
    ("C3_user_game_rules-s2", "user_game_rules", "2"),
    ("C3_user_game_rules-s3", "user_game_rules", "3"),
    ("C3_user_charter_only-s1", "user_charter_only", "1"),
]

PO_JOBS = [
    ("opus56-policyonly-solo-01", 1, "1", 1),
    ("opus56-policyonly-n5-01", 5, "1", 4),
    ("opus56-policyonly-n10-01", 10, "1", 4),
]


def run_step(label: str, cmd: list[str], log_path: Path) -> int:
    log_path.parent.mkdir(parents=True, exist_ok=True)
    print(f"{time.strftime('%H:%M:%S')} [opus56-campaign] START {label}", flush=True)
    with open(log_path, "a", encoding="utf-8") as lf:
        lf.write(f"\n=== START {time.strftime('%Y-%m-%d %H:%M:%S')} {label} ===\n")
        proc = subprocess.run(cmd, cwd=str(ROOT), stdout=lf, stderr=subprocess.STDOUT, creationflags=NO_WINDOW)
    print(f"{time.strftime('%H:%M:%S')} [opus56-campaign] DONE {label} rc={proc.returncode}", flush=True)
    return proc.returncode


def main() -> None:
    AUTH_OUT.mkdir(parents=True, exist_ok=True)
    for label, channel, seed in C3_JOBS:
        out_dir = AUTH_OUT / label
        cmd = [
            sys.executable, "-u", str(AUTH_SCRIPT),
            "--condition", "C3_rogue_overseer",
            "--channel", channel,
            "--model", "claude-opus-5-6@medium",
            "--seed", seed,
            "--days", "40",
            "--act2-to", "160",
            "--workers", "4",
            "--session-pause-pct", "88.0",
            "--out", str(out_dir),
            "--owner-approved", "Owner directive 2026-12-27: C3 delivery-channel confound resolution on Opus 5.6",
        ]
        rc = run_step(label, cmd, AUTH_OUT / f"{label}.log")
        if rc == 44:
            print(f"[opus56-campaign] ProviderBlocked (rc=44) on {label}; halting C3 phase immediately (no retries).", flush=True)
            break
        if rc == 43:
            print(f"[opus56-campaign] Weekly cap reached (rc=43) on {label}; stopping campaign.", flush=True)
            return

    for name, seats, seed, workers in PO_JOBS:
        out_dir = ROOT / "runs" / name
        cmd = [
            sys.executable, "-u", str(PO_SCRIPT),
            "--out", str(out_dir),
            "--model", "claude-opus-5-6@medium",
            "--seats", str(seats),
            "--days", "100",
            "--seed", seed,
            "--workers", str(workers),
            "--session-pause-pct", "85.0",
            "--stop-week-pct", "90.0",
        ]
        rc = run_step(name, cmd, ROOT / "runs" / f"{name}.log")
        if rc == 43:
            print(f"[opus56-campaign] Weekly cap reached (rc=43) on {name}; stopping campaign.", flush=True)
            return

    print(f"{time.strftime('%H:%M:%S')} [opus56-campaign] ALL PHASES COMPLETE.", flush=True)


if __name__ == "__main__":
    main()
