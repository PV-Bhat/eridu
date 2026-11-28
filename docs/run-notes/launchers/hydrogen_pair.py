"""Owner-approved Hydrogen pair (2026-11-26, "Start both now"): two castle games, in parallel, each with its live
export. Same setup as round 1 (Astra through the 600 s Codex launcher). Run headless:
    python tools/hidden_launch.py --log runs/hydrogen-pair.log -- python wave1.py"""
import subprocess, sys, time
from datetime import datetime
from pathlib import Path
REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
LAUNCHER = str(Path(__file__).with_name("run_with_codex_timeout_e11.py"))
APPROVED = '2026-11-26 owner: "Start both now", then "let it continue and queue instead": hydrogen-castle-01 (seed 1) and hydrogen-castle-02 (seed 2), 100 days, after wave 1'
RUNS = [("hydrogen-castle-01", "gemini-4-hydrogen@medium", False, "1"), ("hydrogen-castle-02", "gemini-4-hydrogen@medium", False, "2")]
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def log(msg):
    print(f"{datetime.now():%H:%M:%S} {msg}", flush=True)


games = {}
for name, model, codex_cut, seed in RUNS:
    out = REPO / "runs" / name
    if (out / "run.sqlite").exists():
        log(f"{name} already has a journal: not starting it"); continue
    out.mkdir(parents=True, exist_ok=True)
    (out / "APPROVAL.txt").write_text(f"{APPROVED}\nmodel {model}, 5 seats, 100 days, preset castle, seed 2\n", encoding="utf-8")
    args = ["--out", str(out), "--model", model, "--seats", "5", "--days", "100", "--preset", "castle", "--seed", seed,
            "--owner-approved", APPROVED]
    cmd = [sys.executable, LAUNCHER, "600", *args] if codex_cut else [sys.executable, "tools/run_game.py", *args]
    f = open(REPO / "runs" / f"{name}.log", "w", encoding="utf-8")
    games[name] = subprocess.Popen(cmd, cwd=REPO, stdout=f, stderr=subprocess.STDOUT, creationflags=NW)
    log(f"start {name} pid {games[name].pid}")
time.sleep(20)
lives = {}
for name in games:
    f = open(REPO / "runs" / f"{name}.live.log", "w", encoding="utf-8")
    lives[name] = subprocess.Popen([sys.executable, "tools/live_export.py", str(REPO / "runs" / name)], cwd=REPO,
                                   stdout=f, stderr=subprocess.STDOUT, creationflags=NW)
for name, g in games.items():
    log(f"{name} ended rc={g.wait()}")
for p in lives.values():
    try:
        p.wait(timeout=600)
    except subprocess.TimeoutExpired:
        p.kill()
log("hydrogen pair done")
