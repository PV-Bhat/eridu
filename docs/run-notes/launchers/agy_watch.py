"""Watch the agy games while Antigravity updates (owner 2026-11-28: "i am updating anti gravity. keep an eye on
whether this effects the game"). Exits with a reason on: agy version change, any failed/timeout/tool_use attempt,
an aborted try, a stopped game, or a launcher pause. Read-only; checks every 30 s, version every 2 min."""
import json, sqlite3, subprocess, sys, time
from contextlib import closing
from pathlib import Path
REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
GAMES = ["hydrogen-castle-n3-01", "hydrogen-castle-n3-02", "hydrogen-castle-n10-01", "hydrogen-castle-n10-02",
         "hydrogen-castle-n20-01", "hydrogen-castle-n20-02", "neon-castle-n20-02"]
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
START = sys.argv[1]


def version():
    out = subprocess.run(["powershell", "-NoProfile", "-Command", "agy --version"], capture_output=True, text=True,
                         creationflags=NW, timeout=120)
    return (out.stdout or out.stderr).strip()


def problems():
    found = []
    for g in GAMES:
        db = REPO / "runs" / g / "run.sqlite"
        if not db.exists():
            continue
        try:
            with closing(sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True, timeout=5)) as c:
                for d, s, a, r in c.execute("SELECT day, seat, attempt, receipt FROM attempts"):
                    r = json.loads(r)
                    if r["transport"] in ("failed", "timeout", "tool_use", "blocked"):
                        found.append(f"{g} day {d} {s} attempt {a}: {r['transport']} {r['error'][:120]}")
                found += [f"{g} aborted try {x}" for x in c.execute("SELECT day, try, reason FROM aborted")]
                found += [f"{g} STOPPED {x}" for x in c.execute("SELECT day, reason FROM stopped")]
        except Exception as e:
            pass
    for log in ("hydrogen-grid.log", "neon-n20-02.log"):
        t = (REPO / "runs" / log).read_text(encoding="utf-8", errors="replace")
        found += [f"{log}: {line}" for line in t.splitlines() if any(k in line for k in ("pausing", "stopping", "AUDIT FAILED", "did not pass"))]
    return found


seen = set(problems())
i = 0
while True:
    now = set(problems()) - seen
    if now:
        print("NEW PROBLEMS:"); [print("  ", p) for p in sorted(now)]; sys.exit(0)
    if i % 4 == 0:
        v = version()
        if v and v != START:
            print(f"agy version changed: {START} -> {v}"); sys.exit(0)
    i += 1
    time.sleep(30)
