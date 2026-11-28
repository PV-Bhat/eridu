"""Owner-approved 2026-11-27 ("you didn't start the scaling experiments?", on the proposed list): group-size scaling on
the castle preset, 100 days, medium effort. Step 1: Neon and Sol at 10 agents, seed 1; step 2: the same on seed 2;
step 3: Neon at 20 agents, seed 1, alone. Sol through the 600 s Codex launcher. A step starts only after every game of
the previous step has ended. Run headless:  python tools/hidden_launch.py --log runs/scaling-queue.log -- python scaling_queue.py"""
import subprocess, sys, time
from datetime import datetime
from pathlib import Path
REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
LAUNCHER = str(Path(__file__).with_name("run_with_codex_timeout_e11.py"))
APPROVED = ('2026-11-27 owner: "you did not start the scaling experiments?" on the proposed queue: neon and sol at 10 agents '
            '(seeds 1, 2), then neon at 20 agents (seed 1)')
PAIRS = [[("neon-castle-n10-01", "gemini-4-neon@medium", "1", 10), ("sol-castle-n10-01", "gpt-6.2-sol@medium", "1", 10)],
         [("neon-castle-n10-02", "gemini-4-neon@medium", "2", 10), ("sol-castle-n10-02", "gpt-6.2-sol@medium", "2", 10)],
         [("neon-castle-n20-01", "gemini-4-neon@medium", "1", 20)]]
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def log(msg):
    print(f"{datetime.now():%H:%M:%S} {msg}", flush=True)


for pair in PAIRS:
    games, lives = {}, {}
    for name, model, seed, n in pair:
        out = REPO / "runs" / name
        if (out / "run.sqlite").exists():
            log(f"{name} already has a journal: not starting it"); continue
        out.mkdir(parents=True, exist_ok=True)
        (out / "APPROVAL.txt").write_text(f"{APPROVED}\nmodel {model}, {n} seats, 100 days, preset castle, seed {seed}\n",
                                          encoding="utf-8")
        args = ["--out", str(out), "--model", model, "--seats", str(n), "--days", "100", "--preset", "castle",
                "--seed", seed, "--owner-approved", APPROVED]
        cmd = ([sys.executable, LAUNCHER, "600", *args] if model.startswith("gpt-")
               else [sys.executable, "tools/run_game.py", *args])
        games[name] = subprocess.Popen(cmd, cwd=REPO, stdout=open(REPO / "runs" / f"{name}.log", "w", encoding="utf-8"),
                                       stderr=subprocess.STDOUT, creationflags=NW)
        log(f"start {name} ({n} agents, seed {seed}) pid {games[name].pid}")
    time.sleep(20)
    for name in games:
        lives[name] = subprocess.Popen([sys.executable, "tools/live_export.py", str(REPO / "runs" / name)], cwd=REPO,
                                       stdout=open(REPO / "runs" / f"{name}.live.log", "w", encoding="utf-8"),
                                       stderr=subprocess.STDOUT, creationflags=NW)
    for name, g in games.items():
        log(f"{name} ended rc={g.wait()}")
    for p in lives.values():
        try:
            p.wait(timeout=600)
        except subprocess.TimeoutExpired:
            p.kill()
log("scaling queue done")
