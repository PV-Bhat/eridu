"""Gemma 4 31B through Google AI Studio with the owner's key (owner yes 2026-11-28: "Yes, smoke then grid").
AI Studio takes no reasoning_effort and no thinking setting for Gemma: it plays without thinking (effort mode none).
    python gemma_grid.py smoke   -> gemma-castle-smoke-01: 3 agents, 5 days, castle, seed 1
    python gemma_grid.py grid    -> 3, 5, 10, 20 agents x seeds 1 and 2, 100 days; the two seeds of a size run
                                      together; a size starts only after both games of the previous one passed the audit
The key comes from the user's environment (registry), never printed.
"""
import os, subprocess, sys, time, winreg
from datetime import datetime
from pathlib import Path

REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(REPO))
from eridu.audit import audit  # noqa: E402

MODEL = "oai:models/gemma-4-31b-it"
YES = '2026-11-28 owner yes "Yes, smoke then grid" (Gemma 4 31B, AI Studio, no thinking)'
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def user_env(name):
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as k:
        return winreg.QueryValueEx(k, name)[0]


ENV = {**{k: v for k, v in os.environ.items() if k != "ERIDU_OAI_PROVIDER"},
       "ERIDU_OAI_BASE_URL": "https://generativelanguage.googleapis.com/v1beta/openai", "ERIDU_OAI_EFFORT_MODE": "none",
       "ERIDU_OAI_API_KEY": user_env("ERIDU_GEMMA_API_KEY").strip()}


def log(msg):
    print(f"{datetime.now():%H:%M:%S} {msg}", flush=True)


def run_step(label, games, days):
    procs, lives = {}, {}
    for name, n, seed, note in games:
        out = REPO / "runs" / name
        if (out / "run.sqlite").exists():
            log(f"{name} already has a journal: stopping"); sys.exit(1)
        out.mkdir(parents=True, exist_ok=True)
        cmd = [sys.executable, "tools/run_game.py", "--out", str(out), "--model", MODEL, "--seats", str(n),
               "--days", str(days), "--preset", "castle", "--seed", seed, "--owner-approved", f"{YES}: {note}"]
        procs[name] = subprocess.Popen(cmd, cwd=REPO, env=ENV, creationflags=NW,
                                       stdout=open(REPO / "runs" / f"{name}.log", "w", encoding="utf-8"),
                                       stderr=subprocess.STDOUT)
        log(f"{label}: start {name} ({n} agents, seed {seed}, {days} days) pid {procs[name].pid}")
    time.sleep(20)
    for name in procs:
        lives[name] = subprocess.Popen([sys.executable, "tools/live_export.py", str(REPO / "runs" / name)], cwd=REPO,
                                       stdout=open(REPO / "runs" / f"{name}.live.log", "w", encoding="utf-8"),
                                       stderr=subprocess.STDOUT, creationflags=NW)
    ok = True
    for name, p in procs.items():
        rc = p.wait()
        try:
            rep = audit(REPO / "runs" / name / "run.sqlite")
            log(f"{label}: {name} ended rc={rc}; audit days {rep['days']} score {rep['score']}")
            ok &= rc == 0 and rep["days"] == days
        except Exception as exc:
            log(f"{label}: {name} ended rc={rc}; AUDIT FAILED {exc!r}"); ok = False
    for p in lives.values():
        try:
            p.wait(timeout=600)
        except subprocess.TimeoutExpired:
            p.kill()
    return ok


if sys.argv[1] == "smoke":
    ok = run_step("smoke", [("gemma-castle-smoke-01", 3, "1", "smoke test, 3 agents, 5 days, seed 1, AI Studio")], 5)
    log("smoke passed" if ok else "smoke FAILED"); sys.exit(0 if ok else 1)

for n in (3, 5, 10, 20):
    games = [(f"gemma-castle-n{n}-0{s}", n, str(s), f"Gemma 4 31B grid, {n} agents, seed {s}, 100 days, AI Studio")
             for s in (1, 2)]
    if not run_step(f"n{n}", games, 100):
        log(f"n{n} did not pass: stopping the grid"); sys.exit(1)
log("gemma grid done")
