"""Claude castle games before the weekly Claude reset (2026-12-01 07:00 UTC), paced over two 5-hour windows.

Owner 2026-11-30 ~23:00 local: "Opus grid + some Fable", i.e. the Opus grid (3, 10, 20 agents, seeds 1-2; 5 agents
seeds 1-2 exist) and Fable at 3 agents (seeds 1-2), 5 agents (seed 2) and 10 agents (seed 1). castle, 100 days,
medium effort, headless (start this with tools/hidden_launch.py).

    python claude_grid.py 1      window 1, now: steps run one after another, the games of a step in parallel
    python claude_grid.py 2      window 2: waits for the 5-hour reset at 02:50 UTC, then its steps
    python claude_grid.py 2 --now   phase 2 at once (phase 1 used 34% of the 5-hour window, 5% of the week)
    python claude_grid.py 3 --now; then 4   wave 3 (owner 2026-12-01 ~00:10: "Yes, add wave 3 if it fits before the reset"):
        Sebastian Loeschcke's isolated cities with Opus (5 one-agent cities on seed 1, 5 on seed 2, to compare with
        opus-castle-01/02, one 5-agent city each), then fable-castle-n10-02 and fable-castle-n20-01.

With one seat a failed wake cannot abort a day (the runner aborts at 2 failed seats), so a usage limit would let a
solo game run on without its agent: check every solo game's failed wakes before using it.

The launcher cannot read Claude usage. The operator checks it between phases (this script exits after each phase).
A usage limit fails every seat; the runner then aborts the day (never commits it) and stops after 3 tries, so a
game stopped by a limit is intact and resumes from its journal. Any game that does not reach day 100 stops the
launcher. No game starts after 05:30 UTC, and any game still running at 06:55 UTC is stopped, so nothing spends
the next week (the owner keeps it for work).
"""
import subprocess, sys, threading, time
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(REPO))
from eridu.audit import audit  # noqa: E402

YES = '2026-11-30 owner: "Opus grid + some Fable"'
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
OPUS, FABLE = "claude-opus-5-5@medium", "claude-fable-5-2@medium"
# (name, model, seats, seed); at most about 12 model calls at once (a game calls min(seats, 6) seats at a time)
PHASES = {
    "1": [[("opus-castle-n20-01", OPUS, 20, 1), ("opus-castle-n3-01", OPUS, 3, 1), ("opus-castle-n3-02", OPUS, 3, 2)],
          [("opus-castle-n10-01", OPUS, 10, 1), ("opus-castle-n10-02", OPUS, 10, 2)],
          [("fable-castle-n3-01", FABLE, 3, 1), ("fable-castle-n3-02", FABLE, 3, 2)]],
    "2": [[("opus-castle-n20-02", OPUS, 20, 2), ("fable-castle-02", FABLE, 5, 2)],
          [("fable-castle-n10-01", FABLE, 10, 1)]],
    # phase 2 used 48% of the 5-hour window (Fable ~2.7% of a window and ~0.5% of the week per agent-game, Opus
    # ~0.4% and ~0.05%), so wave 3 is split: the solo Opus cities now (3 --now), the Fable games after the reset (4)
    "3": [[(f"opus-solo-01-{c}", OPUS, 1, 1) for c in "abcde"], [(f"opus-solo-02-{c}", OPUS, 1, 2) for c in "abcde"]],
    "4": [[("fable-castle-n10-02", FABLE, 10, 2), ("fable-castle-n20-01", FABLE, 20, 1)]],
}
WINDOW2 = datetime(2026, 12, 1, 2, 50, tzinfo=timezone.utc)
LAST_START = datetime(2026, 12, 1, 5, 30, tzinfo=timezone.utc)
HARD_STOP = datetime(2026, 12, 1, 6, 55, tzinfo=timezone.utc)


def now():
    return datetime.now(timezone.utc)


def log(msg):
    print(f"{datetime.now():%H:%M:%S} {msg}", flush=True)


def play(name, model, seats, seed, results):
    out = REPO / "runs" / name
    out.mkdir(parents=True, exist_ok=True)
    part = 1 + len(list((REPO / "runs").glob(f"{name}.part*.log")))
    note = f"{YES}: {name}, {model}, {seats} agents, seed {seed}, 100 days, castle" + (
        f"; part {part}" if part > 1 else "")
    game = subprocess.Popen([sys.executable, "tools/run_game.py", "--out", str(out), "--model", model, "--seats",
                             str(seats), "--days", "100", "--preset", "castle", "--seed", str(seed),
                             "--owner-approved", note], cwd=REPO, creationflags=NW,
                            stdout=open(REPO / "runs" / f"{name}.part{part}.log", "w", encoding="utf-8"),
                            stderr=subprocess.STDOUT)
    log(f"{name}: part {part} started ({model}, {seats} agents, seed {seed}), pid {game.pid}")
    while game.poll() is None:
        time.sleep(30)
        if now() >= HARD_STOP:
            subprocess.run(["taskkill", "/PID", str(game.pid), "/T", "/F"], capture_output=True, creationflags=NW)
            log(f"{name}: stopped at the hard stop (resumes from its journal)")
            results[name] = False
            return
    try:
        rep = audit(out / "run.sqlite")
        log(f"{name} ended rc={game.returncode}; audit days {rep['days']} score {rep['score']}")
        results[name] = game.returncode == 0 and rep["days"] == 100
    except Exception as exc:
        log(f"{name} ended rc={game.returncode}; AUDIT FAILED {exc!r}")
        results[name] = False


phase = sys.argv[1]
if phase in ("3", "4"):
    YES = '2026-12-01 owner: "Yes, add wave 3 if it fits before the reset"'
if phase in ("2", "3", "4") and now() < WINDOW2 and "--now" not in sys.argv:   # --now: phase 1 left room in this window
    log(f"waiting for the 5-hour reset ({WINDOW2:%H:%M} UTC)")
    while now() < WINDOW2:
        time.sleep(60)
for step in PHASES[phase]:
    if now() >= LAST_START:
        log("past the last start time: stopping"); sys.exit(3)
    results, threads = {}, []
    for game in step:
        t = threading.Thread(target=play, args=(*game, results))
        t.start(); threads.append(t); time.sleep(10)
    for t in threads:
        t.join()
    if not all(results.values()):
        log(f"a game did not reach day 100: stopping ({results})"); sys.exit(1)
log(f"phase {phase} done")
