"""Owner-approved queue (2026-11-25, "Yes, run both"): wait for astra-guild-01 to end, then opus-guild-01, then
sol-guild-02. Each game runs with its live export; the next game starts only after the previous one exits.
Run it headless:  python tools/hidden_launch.py --log runs/chain-1125.log -- python chain_runs.py <astra pid>"""
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

REPO = Path(r"C:\Users\astro\Desktop\Eridu-e10")
APPROVED = "2026-11-25 owner yes \"Yes, run both\": opus-guild-01 (seed 1) after astra-guild-01, then sol-guild-02 (seed 2)"
RUNS = [("opus-guild-01", "claude-opus-5-5@medium", "1"), ("sol-guild-02", "gpt-6.2-sol@medium", "2")]


def log(msg):
    print(f"{datetime.now():%H:%M:%S} {msg}", flush=True)


def alive(pid):
    out = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True).stdout
    return str(pid) in out


wait_pid = int(sys.argv[1])
log(f"waiting for pid {wait_pid} (astra-guild-01)")
while alive(wait_pid):
    time.sleep(30)
for name, model, seed in RUNS:
    out = REPO / "runs" / name
    if (out / "run.sqlite").exists():
        log(f"{name} already has a journal: stopping the queue")
        break
    out.mkdir(parents=True, exist_ok=True)
    (out / "APPROVAL.txt").write_text(f"{APPROVED}\nmodel {model}, 5 seats, 100 days, preset guild_halls, seed {seed}\n",
                                      encoding="utf-8")
    log(f"start {name}")
    with open(REPO / "runs" / f"{name}.log", "w", encoding="utf-8") as f:
        game = subprocess.Popen([sys.executable, "tools/run_game.py", "--out", str(out), "--model", model, "--seats", "5",
                                 "--days", "100", "--preset", "guild_halls", "--seed", seed, "--owner-approved", APPROVED],
                                cwd=REPO, stdout=f, stderr=subprocess.STDOUT)
    log(f"{name} game pid {game.pid}")
    time.sleep(20)
    with open(REPO / "runs" / f"{name}.live.log", "w", encoding="utf-8") as f:
        live = subprocess.Popen([sys.executable, "tools/live_export.py", str(out)], cwd=REPO, stdout=f,
                                stderr=subprocess.STDOUT)
    rc = game.wait()
    log(f"{name} ended rc={rc}")
    try:
        live.wait(timeout=600)
    except subprocess.TimeoutExpired:
        live.kill()
    if rc != 0:
        log("a game failed: stopping the queue")
        break
log("queue done")
