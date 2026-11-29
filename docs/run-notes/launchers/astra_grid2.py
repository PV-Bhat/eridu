"""GPT-6.2 Astra queue, version 2 (owner 2026-11-28 21:0x: "keep the run going and exhaust codex and pause when
finished. I will use my next reset for my own use").
Replaces astra_grid.py, which would have refused astra-castle-n20-01 on its cost projection. This version:
  - adopts the game already running (astra-castle-n10-01) by its process id and guards it;
  - then runs astra-castle-n3-01, then astra-castle-n20-01, then seed 2 (n10-02, n20-02, n3-02), one at a time;
  - starts or resumes a game whenever Codex has at least 5% of the week left; below 2% it stops the running game (its
    journal resumes the same game later) and exits. Resume after the weekly reset with:
        python astra_grid2.py            (a game with a journal but not 100 days is resumed, not skipped)
Codex quota and every Astra game's day are appended to runs/codex-quota.csv every 120 s, as before.
Coordination (owner): a Neon swarm edits viewer/ only; this launcher never touches viewer/ or git.
"""
import csv, os, sqlite3, subprocess, sys, threading, time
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
YES = ('2026-11-28 owner: "Yes, start Astra"; "i suggest doing 1 seed grid first ... then seed 2 after"; "keep the run '
       'going and exhaust codex and pause when finished. I will use my next reset for my own use"')
QUEUE = [("astra-castle-n10-01", 10, "1"), ("astra-castle-n3-01", 3, "1"), ("astra-castle-n20-01", 20, "1"),
         ("astra-castle-n10-02", 10, "2"), ("astra-castle-n20-02", 20, "2"), ("astra-castle-n3-02", 3, "2")]
CSV_COLS = ["astra-castle-n10-01", "astra-castle-n20-01", "astra-castle-n3-01", "astra-castle-n10-02",
            "astra-castle-n20-02", "astra-castle-n3-02"]          # the column order astra_grid.py wrote
CSV = REPO / "runs" / "codex-quota.csv"
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
START_AT, STOP_AT = 5.0, 2.0
STATE = {"left": None, "reset": None}
ADOPT_PID = int(sys.argv[1]) if len(sys.argv) > 1 else None      # the running game process, if any
ADOPTED = []
# Owner 2026-11-29 09:1x: "I suggest we pause 20 day until we're close to my reset a week from now, and use what's
# left. I want to retain some usage for my work"
HOLD = {"astra-castle-n20-02"}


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
    while True:
        left, reset = read_quota()
        if left is not None:
            STATE.update(left=left, reset=reset)
        with open(CSV, "a", newline="", encoding="utf-8") as f:
            csv.writer(f).writerow([datetime.now().isoformat(timespec="seconds"), left, reset,
                                    *[day(g) for g in CSV_COLS]])
        time.sleep(120)


def alive(pid):
    out = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True,
                         creationflags=NW).stdout
    return str(pid) in out


def stop_tree(pid):
    subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True, creationflags=NW)


def guard(pid, name):
    """Wait for the game process; stop it below STOP_AT. Returns False if it was stopped for quota."""
    while alive(pid):
        time.sleep(30)
        if STATE["left"] is not None and STATE["left"] < STOP_AT:
            log(f"{name}: Codex weekly quota {STATE['left']}%: pausing (journal resumes after the reset)")
            stop_tree(pid)
            return False
    return True


def finish(name):
    try:
        rep = audit(REPO / "runs" / name / "run.sqlite")
        log(f"{name} ended; audit days {rep['days']} score {rep['score']}")
        return rep["days"] == 100
    except Exception as exc:
        log(f"{name}: AUDIT FAILED {exc!r}")
        return False


def play(name, seats, seed, part):
    out = REPO / "runs" / name
    out.mkdir(parents=True, exist_ok=True)
    note = f"{YES}: {name}, {MODEL}, {seats} agents, seed {seed}, 100 days, castle, 600 s timeout" + (
        f"; resumed (part {part})" if part > 1 else "")
    game = subprocess.Popen([sys.executable, WRAP, "600", "--out", str(out), "--model", MODEL, "--seats", str(seats),
                             "--days", "100", "--preset", "castle", "--seed", seed, "--owner-approved", note],
                            cwd=REPO, creationflags=NW,
                            stdout=open(REPO / "runs" / f"{name}.part{part}.log" if part > 1 else REPO / "runs" / f"{name}.log",
                                        "a", encoding="utf-8"), stderr=subprocess.STDOUT)
    time.sleep(20)
    # live export is opt-in: it copies and re-exports the whole database every few seconds (1.1 GB for 20 agents).
    # To watch a game live, create runs/<name>.watch before it starts.
    live = None
    if (REPO / "runs" / f"{name}.watch").exists():
        live = subprocess.Popen([sys.executable, "tools/live_export.py", str(out)], cwd=REPO, creationflags=NW,
                                stdout=open(REPO / "runs" / f"{name}.live.log", "a", encoding="utf-8"), stderr=subprocess.STDOUT)
    log(f"{name}: {'resumed' if part > 1 else 'started'} ({seats} agents, seed {seed}), pid {game.pid}")
    ok = guard(game.pid, name)
    if not ok:
        if live:
            live.kill()
        return None
    if live:
        try:
            live.wait(timeout=600)
        except subprocess.TimeoutExpired:
            live.kill()
    return game.returncode


threading.Thread(target=poller, daemon=True).start()
time.sleep(30)
log(f"Codex weekly quota: {STATE['left']}% left (resets {STATE['reset']}); start at >= {START_AT}%, pause below {STOP_AT}%")
for name, seats, seed in QUEUE:
    d = day(name)
    if d == 100:
        log(f"{name}: already finished (day 100)"); continue
    if name in HOLD:
        log(f"{name}: held for the owner (run near the Codex reset with what is left)"); continue
    if ADOPT_PID and not ADOPTED and alive(ADOPT_PID):      # the first unfinished game is the running one
        ADOPTED.append(name)
        log(f"{name}: adopting the running game, pid {ADOPT_PID}")
        if not guard(ADOPT_PID, name):
            sys.exit(2)
        time.sleep(30)
        if not finish(name):
            log(f"{name} did not reach day 100: stopping the queue"); sys.exit(1)
        continue
    if STATE["left"] is not None and STATE["left"] < START_AT:
        log(f"Codex weekly quota {STATE['left']}%: not starting {name}; resume after the reset"); sys.exit(2)
    parts = len(list((REPO / "runs").glob(f"{name}.part*.log"))) + (1 if (REPO / "runs" / f"{name}.log").exists() else 0)
    rc = play(name, seats, seed, parts + 1 if d else 1)
    if rc is None:
        sys.exit(2)
    if not finish(name):
        log(f"{name} ended rc={rc} below day 100: stopping the queue"); sys.exit(1)
log("astra queue done")
