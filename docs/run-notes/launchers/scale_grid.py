"""A group-size grid for one model on the castle preset, 100 days, seeds 1 and 2: step 1 = 3 agents, step 2 = 10,
step 3 = 20. A step starts only after every game of the previous step ended with rc 0 and its audit passed.
GPT models go through the 600 s Codex launcher.
    python tools/hidden_launch.py --log runs/<prefix>-grid.log -- python scale_grid.py <prefix> <model@effort> "<approval>"
"""
import subprocess, sys, time
from datetime import datetime
from pathlib import Path
REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(REPO))
from eridu.audit import audit  # noqa: E402
LAUNCHER = str(Path(__file__).with_name("run_with_codex_timeout_e11.py"))
PREFIX, MODEL, APPROVED = sys.argv[1], sys.argv[2], sys.argv[3]
STEPS = [[(f"{PREFIX}-castle-n{n}-0{s}", n, str(s)) for s in (1, 2)] for n in (3, 10, 20)]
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
        cmd = ([sys.executable, LAUNCHER, "600", *args] if MODEL.startswith("gpt-")
               else [sys.executable, "tools/run_game.py", *args])
        games[name] = subprocess.Popen(cmd, cwd=REPO, creationflags=NW,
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
        except Exception as exc:
            log(f"step {i}: {name} ended rc={rc}; AUDIT FAILED {exc!r}"); ok = False
    for p in lives.values():
        try:
            p.wait(timeout=600)
        except subprocess.TimeoutExpired:
            p.kill()
    if not ok:
        log(f"step {i} did not pass: stopping the queue"); sys.exit(1)
log(f"{PREFIX} grid done")
