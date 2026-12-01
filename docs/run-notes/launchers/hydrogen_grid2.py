"""Two more Gemini 4 Hydrogen grids: seeds 3, 4, 5 and 6 at 3, 5, 10 and 20 agents (16 games), castle, 100 days,
gemini-4-hydrogen@medium (owner 2026-11-28 23:2x: "Yes, two grids, start the small games now").
Order, two games at a time (memory): n3 seeds 3+4, n3 seeds 5+6, n5 seeds 3+4, n5 seeds 5+6 (start now, beside the
Astra queue); then n10 seeds 3+4, n10 seeds 5+6, n20 seeds 3+4, n20 seeds 5+6, each only after astra-castle-n20-01
has finished and at least 5 GB of memory is free.
Pacing as gemini_grid.py: agy /usage every 60 s (no model call); below 5% of the 5-hour window every game of this
launcher stops (its journal resumes the same game) and restarts at 20%; below 5% of the week it stops for the owner.
Quota and every game's day go to runs/gemini-quota-2.csv every 120 s.
"""
import csv, json, os, re, sqlite3, subprocess, sys, threading, time
from contextlib import closing
from datetime import datetime
from pathlib import Path

REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(REPO))
from eridu.audit import audit  # noqa: E402

YES = '2026-11-28 owner: "Yes, two grids, start the small games now" (Hydrogen seeds 3-6 at 3, 5, 10, 20 agents)'
MODEL = "gemini-4-hydrogen@medium"
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
USAGE_DIR = Path(__file__).with_name("agyusage")
CSV = REPO / "runs" / "gemini-quota-2.csv"
QUOTA = {"week": None, "five": None, "reset": None}
STEPS = [[(n, s) for s in pair] for n in (3, 5, 10, 20) for pair in ((3, 4), (5, 6))]
BIG = (10, 20)
GAMES = [f"hydrogen-castle-n{n}-0{s}" for step in STEPS for n, s in step]


def log(msg):
    print(f"{datetime.now():%H:%M:%S} {msg}", flush=True)


def read_quota():
    out = subprocess.run(["powershell", "-NoProfile", "-Command",
                          f"Set-Location '{USAGE_DIR}'; agy -p=/usage --output-format json"],
                         capture_output=True, text=True, creationflags=NW).stdout
    try:
        text = json.loads(out)["response"]
    except (ValueError, KeyError):
        return None, None, None
    m = lambda label: re.search(label + r"\t(\d+)%\t(\S+)", text)
    w, f = m("Gemini Models\tWeekly Limit Remaining"), m("Gemini Models\tFive Hour Limit Remaining")
    return (int(w.group(1)) if w else None), (int(f.group(1)) if f else None), (f.group(2) if f else "")


def day(name):
    db = REPO / "runs" / name / "run.sqlite"
    if not db.exists():
        return 0
    try:
        with closing(sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True, timeout=5)) as c:
            return int(c.execute("SELECT round FROM head").fetchone()[0])
    except Exception:
        return None


def poller():
    new, last, i = not CSV.exists(), None, 0
    while True:
        week, five, reset = read_quota()
        if week is not None:
            QUOTA.update(week=week, five=five, reset=reset)
        if (week, five) != last:
            log(f"quota: Gemini weekly {week}%, 5-hour {five}% (5-hour reset {reset})"); last = (week, five)
        if i % 2 == 0:
            with open(CSV, "a", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                if new:
                    w.writerow(["time", "weekly_pct_left", "five_hour_pct_left", "five_hour_reset", *GAMES]); new = False
                w.writerow([datetime.now().isoformat(timespec="seconds"), week, five, reset, *[day(g) for g in GAMES]])
        i += 1
        time.sleep(60)


def low():
    return (QUOTA["five"] is not None and QUOTA["five"] < 5) or (QUOTA["week"] is not None and QUOTA["week"] < 5)


def wait_to_play():
    while True:
        if QUOTA["week"] is not None and QUOTA["week"] < 5:
            log(f"weekly Gemini quota {QUOTA['week']}%: stopping for the owner"); os._exit(2)
        if QUOTA["five"] is not None and QUOTA["five"] >= 20:
            return
        time.sleep(60)


def free_gb():
    out = subprocess.run(["powershell", "-NoProfile", "-Command",
                          "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory"], capture_output=True, text=True,
                         creationflags=NW).stdout.strip()
    try:
        return int(out) / 1024 / 1024
    except ValueError:
        return 0.0


def wait_for_big():
    while day("astra-castle-n20-01") != 100 or free_gb() < 2.5:
        time.sleep(300)


def play(name, seats, seed, results):
    out = REPO / "runs" / name
    if day(name) == 100:
        log(f"{name}: already finished"); results[name] = True; return
    out.mkdir(parents=True, exist_ok=True)
    part = 0
    while True:
        wait_to_play()
        part += 1
        note = f"{YES}: {name}, {MODEL}, {seats} agents, seed {seed}, 100 days, castle" + (
            f"; part {part} after a quota pause" if part > 1 else "")
        game = subprocess.Popen([sys.executable, "tools/run_game.py", "--out", str(out), "--model", MODEL, "--seats",
                                 str(seats), "--days", "100", "--preset", "castle", "--seed", str(seed),
                                 "--owner-approved", note], cwd=REPO, creationflags=NW,
                                stdout=open(REPO / "runs" / f"{name}.part{part}.log", "w", encoding="utf-8"),
                                stderr=subprocess.STDOUT)
        time.sleep(20)
        # live export is opt-in: it copies and re-exports the whole database every few seconds (1.1 GB for 20 agents).
        # To watch a game live, create runs/<name>.watch before it starts.
        live = None
        if (REPO / "runs" / f"{name}.watch").exists():
            live = subprocess.Popen([sys.executable, "tools/live_export.py", str(out)], cwd=REPO, creationflags=NW,
                                    stdout=open(REPO / "runs" / f"{name}.live.log", "a", encoding="utf-8"),
                                    stderr=subprocess.STDOUT)
        log(f"{name}: part {part} started, pid {game.pid}")
        paused = False
        while game.poll() is None:
            time.sleep(30)
            if low():
                log(f"{name}: pausing (Gemini 5-hour {QUOTA['five']}%, weekly {QUOTA['week']}%)")
                subprocess.run(["taskkill", "/PID", str(game.pid), "/T", "/F"], capture_output=True, creationflags=NW)
                if live: live.kill()
                paused = True
                break
        if paused:
            continue
        rc = game.returncode
        if live:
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
        return


threading.Thread(target=poller, daemon=True).start()
time.sleep(20)
for step in STEPS:
    if step[0][0] in BIG:
        log(f"n{step[0][0]}: waiting for astra-castle-n20-01 to finish and 2.5 GB of free memory")
        wait_for_big()
    results, threads = {}, []
    for n, s in step:
        t = threading.Thread(target=play, args=(f"hydrogen-castle-n{n}-0{s}", n, s, results))
        t.start(); threads.append(t); time.sleep(5)
    for t in threads:
        t.join()
    if not all(results.values()):
        log("a game did not pass: stopping"); sys.exit(1)
log("hydrogen grids 3-6 done")
