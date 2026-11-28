"""Gemini scaling games through agy, paced against the Gemini quota (owner 2026-11-28, after upgrading to the $200
Ultra plan: "I think we should now try the hydrogen one. and any neon ones that are paused").
    python gemini_grid.py hydrogen   -> hydrogen-castle-n3-0{1,2}, then n10-0{1,2}, then n20-0{1,2}; the two seeds of a
                                        size run together; a size starts only after both games of the previous size
                                        passed the audit. (Hydrogen's 5-agent points are hydrogen-castle-01 and -02.)
    python gemini_grid.py neon       -> neon-castle-n20-02 (the last game of the approved Neon grid)
Pacing: one thread reads agy's Gemini quota every 60 s (no model call). Below 5% of the 5-hour window every game of
this launcher is stopped (its journal resumes the same game) and restarts once the window is back to 20%. Below 5%
of the week the launcher stops for the owner.
"""
import json, re, subprocess, sys, threading, time
from datetime import datetime
from pathlib import Path

REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(REPO))
from eridu.audit import audit  # noqa: E402

YES = ('2026-11-28 owner (upgraded to the $200 Ultra plan): "I think we should now try the hydrogen one. and any neon '
       'ones that are paused"')
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
USAGE_DIR = Path(__file__).with_name("agyusage")
QUOTA = {"week": None, "five": None}


def log(msg):
    print(f"{datetime.now():%H:%M:%S} {msg}", flush=True)


def read_quota():
    out = subprocess.run(["powershell", "-NoProfile", "-Command",
                          f"Set-Location '{USAGE_DIR}'; agy -p=/usage --output-format json"],
                         capture_output=True, text=True, creationflags=NW).stdout
    try:
        text = json.loads(out)["response"]
    except (ValueError, KeyError):
        return None, None
    get = lambda label: (re.search(label + r"\t(\d+)%", text) or [None, None])[1]
    week, five = get("Gemini Models\tWeekly Limit Remaining"), get("Gemini Models\tFive Hour Limit Remaining")
    return (int(week) if week else None), (int(five) if five else None)


def poller():
    last = None
    while True:
        week, five = read_quota()
        if week is not None:
            QUOTA.update(week=week, five=five)
        if (week, five) != last:
            log(f"quota: Gemini weekly {week}%, 5-hour {five}%")
            last = (week, five)
        time.sleep(60)


def low():
    return (QUOTA["five"] is not None and QUOTA["five"] < 5) or (QUOTA["week"] is not None and QUOTA["week"] < 5)


def wait_to_play():
    while True:
        week, five = QUOTA["week"], QUOTA["five"]
        if week is not None and week < 5:
            log(f"weekly Gemini quota {week}%: stopping for the owner")
            sys.stdout.flush()
            import os
            os._exit(2)
        if five is not None and five >= 20:
            return
        time.sleep(60)


def play(name, model, seats, seed, results):
    out = REPO / "runs" / name
    if (out / "run.sqlite").exists():
        log(f"{name} already has a journal: not starting it"); results[name] = False; return
    out.mkdir(parents=True, exist_ok=True)
    part = 0
    while True:
        wait_to_play()
        part += 1
        note = f"{YES}: {name}, {model}, {seats} agents, seed {seed}, 100 days, castle" + (
            f"; part {part} after a quota pause" if part > 1 else "")
        game = subprocess.Popen([sys.executable, "tools/run_game.py", "--out", str(out), "--model", model, "--seats",
                                 str(seats), "--days", "100", "--preset", "castle", "--seed", seed,
                                 "--owner-approved", note], cwd=REPO, creationflags=NW,
                                stdout=open(REPO / "runs" / f"{name}.part{part}.log", "w", encoding="utf-8"),
                                stderr=subprocess.STDOUT)
        time.sleep(20)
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
                live.kill(); paused = True
                break
        if paused:
            continue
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
        return


def step(games):
    results, threads = {}, []
    for g in games:
        t = threading.Thread(target=play, args=(*g, results)); t.start(); threads.append(t)
        time.sleep(5)
    for t in threads:
        t.join()
    return all(results.get(g[0]) for g in games)


threading.Thread(target=poller, daemon=True).start()
time.sleep(15)
if sys.argv[1] == "hydrogen":
    for n in (3, 10, 20):
        games = [(f"hydrogen-castle-n{n}-0{s}", "gemini-4-hydrogen@medium", n, str(s)) for s in (1, 2)]
        if not step(games):
            log(f"hydrogen n{n} did not pass: stopping"); sys.exit(1)
    log("hydrogen grid done")
elif sys.argv[1] == "neon":
    ok = step([("neon-castle-n20-02", "gemini-4-neon@medium", 20, "2")])
    log("neon n20-02 done" if ok else "neon n20-02 did not pass")
