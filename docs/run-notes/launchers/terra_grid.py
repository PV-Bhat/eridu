"""Owner-approved 2026-11-27 ("yes" to the Terra scaling grid): gpt-6.1-terra@medium on the castle preset, 100 days,
through the 600 s Codex launcher. Step 1: 5 and 3 agents, seeds 1 and 2; step 2: 10 agents, seeds 1 and 2; step 3: 20
agents, seeds 1 and 2. A step starts only after every game of the previous step ended with rc 0 and its audit passed.
Run headless:  python tools/hidden_launch.py --log runs/terra-grid.log -- python terra_grid.py"""
import subprocess, sys, time
from datetime import datetime
from pathlib import Path
REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(REPO))
from eridu.audit import audit  # noqa: E402
LAUNCHER = str(Path(__file__).with_name("run_with_codex_timeout_e11.py"))
MODEL = "gpt-6.1-terra@medium"
APPROVED = ('2026-11-27 owner yes to the Terra scaling grid: gpt-6.1-terra@medium, castle, 100 days; '
            '5 and 3 agents, then 10, then 20, seeds 1 and 2')
STEPS = [[("terra-castle-01", 5, "1"), ("terra-castle-02", 5, "2"), ("terra-castle-n3-01", 3, "1"), ("terra-castle-n3-02", 3, "2")],
         [("terra-castle-n10-01", 10, "1"), ("terra-castle-n10-02", 10, "2")],
         [("terra-castle-n20-01", 20, "1"), ("terra-castle-n20-02", 20, "2")]]
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def log(msg):
    print(f"{datetime.now():%H:%M:%S} {msg}", flush=True)


for i, step in enumerate(STEPS, 1):
    games, lives = {}, {}
    for name, n, seed in step:
        out = REPO / "runs" / name
        if (out / "run.sqlite").exists():
            log(f"{name} already has a journal: stopping the queue"); sys.exit(1)
        out.mkdir(parents=True, exist_ok=True)
        args = ["--out", str(out), "--model", MODEL, "--seats", str(n), "--days", "100", "--preset", "castle",
                "--seed", seed, "--owner-approved", APPROVED]
        games[name] = subprocess.Popen([sys.executable, LAUNCHER, "600", *args], cwd=REPO, creationflags=NW,
                                       stdout=open(REPO / "runs" / f"{name}.log", "w", encoding="utf-8"),
                                       stderr=subprocess.STDOUT)
        log(f"step {i}: start {name} ({n} agents, seed {seed}) pid {games[name].pid}")
    time.sleep(20)
    for name in games:
        lives[name] = subprocess.Popen([sys.executable, "tools/live_export.py", str(REPO / "runs" / name)], cwd=REPO,
                                       stdout=open(REPO / "runs" / f"{name}.live.log", "w", encoding="utf-8"),
                                       stderr=subprocess.STDOUT, creationflags=NW)
    ok = True
    for name, g in games.items():
        rc = g.wait()
        try:
            rep = audit(REPO / "runs" / name / "run.sqlite")
            log(f"step {i}: {name} ended rc={rc}; audit days {rep['days']} score {rep['score']}")
            ok &= rc == 0 and rep["days"] == 100
        except Exception as exc:                     # an audit failure stops the queue
            log(f"step {i}: {name} ended rc={rc}; AUDIT FAILED {exc!r}"); ok = False
    for p in lives.values():
        try:
            p.wait(timeout=600)
        except subprocess.TimeoutExpired:
            p.kill()
    if not ok:
        log(f"step {i} did not pass: stopping the queue"); sys.exit(1)
log("Terra grid done")
