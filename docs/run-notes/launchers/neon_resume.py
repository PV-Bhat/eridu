"""Resume the paused Neon 10-agent games after Gemini's 5-hour quota resets (paused 2026-11-27 20:3x at 27% left;
reset 21:13 UTC = 22:13 local). Waits until 22:16 local and until agy's 5-hour bucket shows at least 60%, then
resumes both journals (same approved games), with live exports, and audits them. Step 3 (20 agents) is NOT started
here: it needs pacing against the 5-hour quota first.
    python tools/hidden_launch.py --log runs/neon-resume.log -- python neon_resume.py"""
import json, re, subprocess, sys, time
from datetime import datetime
from pathlib import Path
REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(REPO))
from eridu.audit import audit  # noqa: E402
APPROVED = ('2026-11-27 owner yes "run both in parallel": Neon scaling grid, gemini-4-neon@medium, castle, 100 days, '
            '3 then 10 then 20 agents, seeds 1 and 2')
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
USAGE_DIR = Path(__file__).with_name("agyusage")


def log(msg):
    print(f"{datetime.now():%H:%M:%S} {msg}", flush=True)


def five_hour_left():
    out = subprocess.run(["powershell", "-NoProfile", "-Command", f"Set-Location '{USAGE_DIR}'; agy -p=/usage --output-format json"],
                         capture_output=True, text=True, creationflags=NW).stdout
    try:
        text = json.loads(out)["response"]                      # the reply is JSON; its text holds real tabs
    except (ValueError, KeyError):
        return None
    m = re.search(r"Five Hour Limit Remaining	(\d+)%", text)
    return int(m.group(1)) if m else None


while datetime.now().strftime("%H:%M") < "22:16":
    time.sleep(60)
while True:
    left = five_hour_left()
    log(f"Gemini 5-hour bucket: {left}% left")
    if left is not None and left >= 60:
        break
    time.sleep(300)
games, lives = {}, {}
for name, seed in (("neon-castle-n10-01", "1"), ("neon-castle-n10-02", "2")):
    out = REPO / "runs" / name
    args = ["--out", str(out), "--model", "gemini-4-neon@medium", "--seats", "10", "--days", "100", "--preset", "castle",
            "--seed", seed, "--owner-approved", APPROVED + "; resumed after the Gemini 5-hour quota reset"]
    games[name] = subprocess.Popen([sys.executable, "tools/run_game.py", *args], cwd=REPO, creationflags=NW,
                                   stdout=open(REPO / "runs" / f"{name}.resume.log", "w", encoding="utf-8"),
                                   stderr=subprocess.STDOUT)
    log(f"resumed {name} pid {games[name].pid}")
time.sleep(20)
for name in games:
    lives[name] = subprocess.Popen([sys.executable, "tools/live_export.py", str(REPO / "runs" / name)], cwd=REPO,
                                   stdout=open(REPO / "runs" / f"{name}.live2.log", "w", encoding="utf-8"),
                                   stderr=subprocess.STDOUT, creationflags=NW)
for name, g in games.items():
    rc = g.wait()
    try:
        rep = audit(REPO / "runs" / name / "run.sqlite")
        log(f"{name} ended rc={rc}; audit days {rep['days']} score {rep['score']}")
    except Exception as exc:
        log(f"{name} ended rc={rc}; AUDIT FAILED {exc!r}")
for p in lives.values():
    try:
        p.wait(timeout=600)
    except subprocess.TimeoutExpired:
        p.kill()
log("Neon step 2 done; step 3 waits for a paced plan")
