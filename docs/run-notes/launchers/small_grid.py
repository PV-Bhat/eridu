"""Inkling 2 Small through OpenRouter, pinned to DeepInfra (owner 2026-11-28: "stick to inkling 2 small. do that in
parallel").
Spend guard: every 60 s it reads the key's remaining limit; below $1 it stops every game of this launcher (the
journals resume later) instead of letting wakes fail.
    python small_grid.py smoke   -> inklingsmall-castle-smoke-01: 3 agents, 5 days, castle, seed 1
    python small_grid.py grid    -> 3, 5, 10, 20 agents x seeds 1 and 2, 100 days; the two seeds of a size run
                                      together; a size starts only after both games of the previous one passed the audit
The key comes from the user's environment (registry), never printed.
"""
import json, os, subprocess, sys, threading, time, urllib.request, winreg
from datetime import datetime
from pathlib import Path

REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(REPO))
from eridu.audit import audit  # noqa: E402

MODEL = "oai:thinkingmachines/inkling-2-small@medium"
YES = '2026-11-28 owner "stick to inkling 2 small. do that in parallel"'
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def user_env(name):
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as k:
        return winreg.QueryValueEx(k, name)[0]


ENV = {**os.environ, "ERIDU_OAI_BASE_URL": "https://openrouter.ai/api/v1", "ERIDU_OAI_PROVIDER": "deepinfra",
       "ERIDU_OAI_API_KEY": user_env("ERIDU_OAI_API_KEY").strip().strip("<>")}   # the owner pasted it in <>


def remaining():
    req = urllib.request.Request("https://openrouter.ai/api/v1/key",
                                 headers={"Authorization": f"Bearer {ENV['ERIDU_OAI_API_KEY']}"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)["data"].get("limit_remaining")


LIVE = {}
FLOOR = 1.0


def guard():
    while True:
        try:
            left = remaining()
        except Exception:
            left = None
        if left is not None and left < FLOOR:
            log(f"SPEND GUARD: ${left:.2f} left on the key: stopping every game (journals resume later)")
            for p in list(LIVE.values()):
                subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
            os._exit(2)
        time.sleep(60)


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
        LIVE[name] = procs[name]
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


log(f"key has ${remaining():.2f} left")
threading.Thread(target=guard, daemon=True).start()
if sys.argv[1] == "smoke":
    ok = run_step("smoke", [("inklingsmall-castle-smoke-01", 3, "1", "smoke test, 3 agents, 5 days, seed 1, DeepInfra")], 5)
    log("smoke passed" if ok else "smoke FAILED"); sys.exit(0 if ok else 1)

def spent_so_far():
    """(cost USD, agent-days) of every finished Small grid game, from its receipts."""
    import sqlite3
    from contextlib import closing
    cost = agent_days = 0.0
    for db in (REPO / "runs").glob("inklingsmall-castle-n*/run.sqlite"):
        with closing(sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)) as c:
            seats = len(json.loads(c.execute("SELECT config FROM head WHERE id = 1").fetchone()[0])["seats"])
            day = c.execute("SELECT round FROM head").fetchone()[0]
            cost += sum(json.loads(r).get("cost_usd") or 0 for (r,) in c.execute("SELECT receipt FROM attempts"))
        agent_days += seats * day
    return cost, agent_days


for n in (3, 5, 10, 20):
    cost, agent_days = spent_so_far()
    if agent_days:
        need = 1.2 * cost / agent_days * n * 2 * 100
        left = remaining()
        log(f"n{n}: finished games cost ${cost:.2f} over {agent_days:.0f} agent-days; this step needs ~${need:.2f}, "
            f"key has ${left:.2f}")
        if need > left - FLOOR:
            log(f"n{n}: not enough credit for this step: stopping the grid before it starts"); sys.exit(3)
    games = [(f"inklingsmall-castle-n{n}-0{s}", n, str(s), f"Inkling 2 Small grid, {n} agents, seed {s}, 100 days, DeepInfra")
             for s in (1, 2)]
    if not run_step(f"n{n}", games, 100):
        log(f"n{n} did not pass: stopping the grid"); sys.exit(1)
log("inkling small grid done")
