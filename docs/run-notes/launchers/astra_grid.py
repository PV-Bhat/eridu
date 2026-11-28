"""GPT-6.2 Astra scaling games through Codex (owner 2026-11-28, after a Codex reset credit: "You are cleared to
proceed with the Astra runs in C:\\Users\\astro\\Desktop\\Eridu-e11 now").
Order, one game at a time: seed 1 first (astra-castle-n10-01, the measuring game, then n20-01, then n3-01), then seed
2 (n10-02, n20-02, n3-02). Astra's 5-agent points are astra-castle-01 and -02. Castle preset, 100 days, gpt-6.2-astra@medium, the
600 s Codex timeout (launchers/run_with_codex_timeout_e11.py; never less for Astra).
Quota: every 120 s the Codex weekly quota (app-server account/rateLimits/read, no model call) and every Astra game's
day go to runs/codex-quota.csv. Below 3% of the week the running game is stopped (its journal resumes the same game)
and the launcher exits for the owner. Before each game the launcher projects its cost from the quota the finished
Astra games used per agent-day (x1.25) and does not start a game that would not fit with 5% to spare.
Coordination (owner): a Neon swarm edits viewer/ only; this launcher never touches viewer/ or git.
"""
import csv, json, sqlite3, subprocess, sys, threading, time
from contextlib import closing
from datetime import datetime
from pathlib import Path

REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(REPO))
sys.path.insert(0, r"C:\Users\astro\Desktop\Agent-Market\.claude\worktrees\arkenos-cli-control-4c4bca")
from eridu.audit import audit  # noqa: E402
import quota_poll  # noqa: E402

HERE = Path(__file__).resolve().parent
WRAP = str(HERE / "run_with_codex_timeout_e11.py")
MODEL = "gpt-6.2-astra@medium"
YES = ('2026-11-28 owner: "Yes, start Astra", then "i suggest doing 1 seed grid first, because we are unsure how much '
       'usage we need, then seed 2 after" (Codex reset credit used)')
# Seed 1 at every size first (10 measures the cost, then 20, then 3), then seed 2 in the same order.
QUEUE = [[("astra-castle-n10-01", 10, "1")], [("astra-castle-n20-01", 20, "1")], [("astra-castle-n3-01", 3, "1")],
         [("astra-castle-n10-02", 10, "2")], [("astra-castle-n20-02", 20, "2")], [("astra-castle-n3-02", 3, "2")]]
GAMES = [g for step in QUEUE for g in step]
CSV = REPO / "runs" / "codex-quota.csv"
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
STATE = {"left": None, "reset": None}


def log(msg):
    print(f"{datetime.now():%H:%M:%S} {msg}", flush=True)


def day(name):
    db = REPO / "runs" / name / "run.sqlite"
    if not db.exists():
        return 0
    try:
        with closing(sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True, timeout=5)) as c:
            return int(c.execute("SELECT round FROM head").fetchone()[0])
    except Exception:
        return None


def read_quota():
    try:
        b = [x for x in quota_poll.codex_usage(60)["buckets"] if x["window"] == "weekly"][0]
        return round(b["remaining"] * 100, 1), b["resets"]
    except Exception:
        return None, None


def poller():
    new = not CSV.exists()
    while True:
        left, reset = read_quota()
        if left is not None:
            STATE.update(left=left, reset=reset)
        with open(CSV, "a", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            if new:
                w.writerow(["time", "codex_weekly_pct_left", "codex_weekly_reset", *[g[0] for g in GAMES]]); new = False
            w.writerow([datetime.now().isoformat(timespec="seconds"), left, reset, *[day(g[0]) for g in GAMES]])
        time.sleep(120)


def rate_per_agent_day():
    """% of the week per agent-day, from the first CSV reading to the last, over the Astra games played."""
    rows = [r for r in csv.DictReader(open(CSV, encoding="utf-8")) if r["codex_weekly_pct_left"] not in ("", "None")]
    if len(rows) < 2:
        return None
    a, b = rows[0], rows[-1]
    seats = {g[0]: g[1] for g in GAMES}
    ad = sum(seats[g] * (int(b[g] or 0) - int(a[g] or 0)) for g in seats)
    used = float(a["codex_weekly_pct_left"]) - float(b["codex_weekly_pct_left"])
    return used / ad if ad >= 200 and used > 0 else None


def play(name, seats, seed, results):
    out = REPO / "runs" / name
    if (out / "run.sqlite").exists():
        log(f"{name} already has a journal: not starting it"); results[name] = False; return
    out.mkdir(parents=True, exist_ok=True)
    game = subprocess.Popen([sys.executable, WRAP, "600", "--out", str(out), "--model", MODEL, "--seats", str(seats),
                             "--days", "100", "--preset", "castle", "--seed", seed, "--owner-approved",
                             f"{YES}: {name}, {MODEL}, {seats} agents, seed {seed}, 100 days, castle, 600 s timeout"],
                            cwd=REPO, creationflags=NW, stdout=open(REPO / "runs" / f"{name}.log", "w", encoding="utf-8"),
                            stderr=subprocess.STDOUT)
    time.sleep(20)
    live = subprocess.Popen([sys.executable, "tools/live_export.py", str(out)], cwd=REPO, creationflags=NW,
                            stdout=open(REPO / "runs" / f"{name}.live.log", "a", encoding="utf-8"), stderr=subprocess.STDOUT)
    log(f"{name}: started ({seats} agents, seed {seed}), pid {game.pid}")
    while game.poll() is None:
        time.sleep(30)
        if STATE["left"] is not None and STATE["left"] < 3:
            log(f"{name}: Codex weekly quota {STATE['left']}%: stopping the game for the owner (journal resumes)")
            subprocess.run(["taskkill", "/PID", str(game.pid), "/T", "/F"], capture_output=True, creationflags=NW)
            live.kill(); results[name] = False
            import os
            os._exit(2)
    rc = game.returncode
    try:
        live.wait(timeout=600)
    except subprocess.TimeoutExpired:
        live.kill()
    try:
        rep = audit(out / "run.sqlite")
        log(f"{name} ended rc={rc}; audit days {rep['days']} score {rep['score']}")
        results[name] = rc == 0 and rep["days"] == 100
    except Exception as exc:
        log(f"{name} ended rc={rc}; AUDIT FAILED {exc!r}"); results[name] = False


threading.Thread(target=poller, daemon=True).start()
time.sleep(30)
log(f"Codex weekly quota at start: {STATE['left']}% left (resets {STATE['reset']})")
for step in QUEUE:
    rate = rate_per_agent_day()
    if rate is not None:
        need = 1.25 * rate * sum(seats * 100 for _, seats, _ in step)
        log(f"next: {', '.join(g[0] for g in step)}; measured {rate * 100:.3f}% of the week per 100 agent-days; "
            f"needs ~{need:.1f}%, {STATE['left']}% left")
        if STATE["left"] is not None and need > STATE["left"] - 5:
            log("not enough Codex quota for the next game: stopping the queue before it starts"); sys.exit(3)
    results, threads = {}, []
    for g in step:
        t = threading.Thread(target=play, args=(*g, results)); t.start(); threads.append(t); time.sleep(5)
    for t in threads:
        t.join()
    if not all(results.get(g[0]) for g in step):
        log("a game did not pass: stopping the queue"); sys.exit(1)
log("astra queue done")
