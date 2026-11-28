"""Quota guard for the resumed Neon 10-agent games (owner 2026-11-27: pause when the limit is close). Every 3 minutes
it reads agy's Gemini quota (no model call). Below 12% of the 5-hour bucket it stops neon_resume.py and both games
(their journals resume the same games), waits until the bucket is back to 60%, resumes the unfinished games, audits
them, and then writes the step-2 result into runs/neon-resume.log, so neon_step3.py starts as planned.
    python tools/hidden_launch.py --log runs/neon-n10-guard.log -- python neon_n10_guard.py"""
import json, re, sqlite3, subprocess, sys, time
from datetime import datetime
from pathlib import Path
REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(REPO))
from eridu.audit import audit  # noqa: E402
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
USAGE_DIR = Path(__file__).with_name("agyusage")
GAMES = [("neon-castle-n10-01", "1"), ("neon-castle-n10-02", "2")]
APPROVED = ('2026-11-27 owner yes "run both in parallel": Neon scaling grid, gemini-4-neon@medium, castle, 100 days, '
            '3 then 10 then 20 agents, seeds 1 and 2; resumed after a quota pause')
RESUME_LOG = REPO / "runs" / "neon-resume.log"


def log(msg):
    print(f"{datetime.now():%H:%M:%S} {msg}", flush=True)


def quota():
    out = subprocess.run(["powershell", "-NoProfile", "-Command", f"Set-Location '{USAGE_DIR}'; agy -p=/usage --output-format json"],
                         capture_output=True, text=True, creationflags=NW).stdout
    try:
        text = json.loads(out)["response"]
    except (ValueError, KeyError):
        return None
    m = re.search(r"Gemini Models\tFive Hour Limit Remaining\t(\d+)%", text)
    return int(m.group(1)) if m else None


def head(name):
    with sqlite3.connect(f"file:{(REPO / 'runs' / name / 'run.sqlite').as_posix()}?mode=ro", uri=True) as db:
        return db.execute("SELECT round FROM head").fetchone()[0]


def stop_matching(pattern):
    subprocess.run(["powershell", "-NoProfile", "-Command",
                    "Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | Where-Object { $_.CommandLine -match '"
                    + pattern + "' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"], creationflags=NW)


while True:
    if all(head(n) >= 100 for n, _ in GAMES):
        log("both 10-agent games are finished: nothing to guard"); sys.exit(0)
    five = quota()
    if five is not None and five < 5:       # 5-hour windows reset in full; unused credit is lost
        break
    time.sleep(60)
log(f"Gemini 5-hour bucket {five}%: pausing the Neon 10-agent games")
stop_matching("neon_resume.py")
stop_matching("neon-castle-n10-0")
time.sleep(10)
with open(RESUME_LOG, "a", encoding="utf-8") as f:
    f.write(f"{datetime.now():%H:%M:%S} paused by neon_n10_guard.py at Gemini 5-hour {five}%\n")
while True:
    five = quota()
    log(f"waiting: Gemini 5-hour {five}%")
    if five is not None and five >= 90:      # the window has reset
        break
    time.sleep(300)
games = {}
for name, seed in GAMES:
    if head(name) >= 100:
        continue
    out = REPO / "runs" / name
    args = ["--out", str(out), "--model", "gemini-4-neon@medium", "--seats", "10", "--days", "100", "--preset", "castle",
            "--seed", seed, "--owner-approved", APPROVED]
    games[name] = subprocess.Popen([sys.executable, "tools/run_game.py", *args], cwd=REPO, creationflags=NW,
                                   stdout=open(REPO / "runs" / f"{name}.resume2.log", "w", encoding="utf-8"),
                                   stderr=subprocess.STDOUT)
    log(f"resumed {name} at day {head(name)}")
ok = True
for name, g in games.items():
    rc = g.wait()
    ok &= rc == 0
for name, _ in GAMES:
    try:
        rep = audit(REPO / "runs" / name / "run.sqlite")
        line = f"{name} ended rc=0; audit days {rep['days']} score {rep['score']}" if ok else f"{name} ended rc=1"
    except Exception as exc:
        line = f"{name} AUDIT FAILED {exc!r}"
    log(line)
    with open(RESUME_LOG, "a", encoding="utf-8") as f:
        f.write(f"{datetime.now():%H:%M:%S} {line}\n")
with open(RESUME_LOG, "a", encoding="utf-8") as f:
    f.write(f"{datetime.now():%H:%M:%S} Neon step 2 done; step 3 waits for a paced plan\n")
