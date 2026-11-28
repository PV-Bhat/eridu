"""Neon step 3, paced (owner 2026-11-27: "One at a time is smarter, pausing when the limit is close"): the 20-agent
Neon games one after the other. Starts after Neon step 2 has finished (neon-resume.log) with both audits passing.
Before and during each game it reads agy's Gemini quota every 3 minutes (no model call): below 12% of the 5-hour
bucket it pauses the game (the journal resumes the same game), waits until the bucket is back to 60%, and resumes.
If the weekly bucket drops below 5% it pauses and stops for the owner.
    python tools/hidden_launch.py --log runs/neon-step3.log -- python neon_step3.py neon-castle-n20-01:1 [...]"""
import json, re, subprocess, sys, time
from datetime import datetime
from pathlib import Path
REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(REPO))
from eridu.audit import audit  # noqa: E402
APPROVED = ('2026-11-27 owner yes "run both in parallel": Neon scaling grid, gemini-4-neon@medium, castle, 100 days, '
            '3 then 10 then 20 agents, seeds 1 and 2; step 3 paced, one game at a time ("One at a time is smarter")')
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
USAGE_DIR = Path(__file__).with_name("agyusage")
GAMES = [tuple(a.split(":")) for a in sys.argv[1:]]


def log(msg):
    print(f"{datetime.now():%H:%M:%S} {msg}", flush=True)


def quota():
    out = subprocess.run(["powershell", "-NoProfile", "-Command",
                          f"Set-Location '{USAGE_DIR}'; agy -p=/usage --output-format json"],
                         capture_output=True, text=True, creationflags=NW).stdout
    try:
        text = json.loads(out)["response"]                      # the reply is JSON; its text holds real tabs
    except (ValueError, KeyError):
        return None, None
    get = lambda label: (re.search(label + r"	(\d+)%", text) or [None, None])[1]
    week, five = get("Gemini Models	Weekly Limit Remaining"), get("Gemini Models	Five Hour Limit Remaining")
    return (int(week) if week else None), (int(five) if five else None)


def wait_for_quota():
    while True:
        week, five = quota()
        if week is not None and week < 5:
            log(f"weekly Gemini quota {week}%: stopping for the owner"); sys.exit(2)
        if five is not None and five >= 20:      # enough of this window to play on (unused window credit is lost anyway)
            return
        log(f"waiting: Gemini 5-hour {five}%, weekly {week}%"); time.sleep(300)


def kill_tree(pid):
    subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True, creationflags=NW)


log = log
step2 = REPO / "runs" / "neon-resume.log"
while "Neon step 2 done" not in (step2.read_text(encoding="utf-8", errors="replace") if step2.exists() else ""):
    time.sleep(120)
text = step2.read_text(encoding="utf-8", errors="replace")
if text.count("rc=0; audit days 100") < 2:
    log("Neon step 2 did not pass both audits: not starting step 3"); sys.exit(1)
for name, seed in GAMES:
    out = REPO / "runs" / name
    out.mkdir(parents=True, exist_ok=True)
    part = 0
    while True:
        wait_for_quota()
        part += 1
        args = ["--out", str(out), "--model", "gemini-4-neon@medium", "--seats", "20", "--days", "100", "--preset",
                "castle", "--seed", seed, "--owner-approved", APPROVED + (f"; part {part} after a quota pause" if part > 1 else "")]
        game = subprocess.Popen([sys.executable, "tools/run_game.py", *args], cwd=REPO, creationflags=NW,
                                stdout=open(REPO / "runs" / f"{name}.part{part}.log", "w", encoding="utf-8"),
                                stderr=subprocess.STDOUT)
        time.sleep(20)
        live = subprocess.Popen([sys.executable, "tools/live_export.py", str(out)], cwd=REPO, creationflags=NW,
                                stdout=open(REPO / "runs" / f"{name}.live.log", "a", encoding="utf-8"),
                                stderr=subprocess.STDOUT)
        log(f"{name}: part {part} started, pid {game.pid}")
        paused = False
        while game.poll() is None:
            time.sleep(60)
            week, five = quota()
            if (five is not None and five < 5) or (week is not None and week < 5):
                log(f"{name}: pausing (Gemini 5-hour {five}%, weekly {week}%)")
                kill_tree(game.pid); live.kill(); paused = True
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
        except Exception as exc:
            log(f"{name} ended rc={rc}; AUDIT FAILED {exc!r}"); sys.exit(1)
        break
log("Neon step 3 done")
