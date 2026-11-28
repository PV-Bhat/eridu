"""Gemini quota consumption log (owner 2026-11-28: "monitor consumption rates relative to my ultra 100 plan").
Every 120 s: agy /usage (no model call) plus the committed day of every Gemini game in runs/, appended to
runs/gemini-quota.csv. `python gemini_quota_log.py report` prints the rates.

Units: the account is on the $200 Ultra plan (20x Pro); the owner's yardstick is the $100 Ultra plan (5x Pro). So
1% of the $200 weekly quota = 4% of a $100-plan week ("old-week %"). The 5-hour window scales the same way.
"""
import csv, json, re, sqlite3, subprocess, sys, time
from contextlib import closing
from datetime import datetime
from pathlib import Path

REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
CSV = REPO / "runs" / "gemini-quota.csv"
USAGE_DIR = Path(__file__).with_name("agyusage")
GAMES = ["hydrogen-castle-n3-01", "hydrogen-castle-n3-02", "hydrogen-castle-n10-01", "hydrogen-castle-n10-02",
         "hydrogen-castle-n20-01", "hydrogen-castle-n20-02", "neon-castle-n20-02"]
SEATS = {g: int(re.search(r"-n(\d+)-", g).group(1)) for g in GAMES}
OLD_PER_NEW = 4.0
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def quota():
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


def day(game):
    db = REPO / "runs" / game / "run.sqlite"
    if not db.exists():
        return 0
    try:
        with closing(sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True, timeout=5)) as c:
            return int(c.execute("SELECT round FROM head").fetchone()[0])
    except Exception:
        return None


def log_loop():
    new = not CSV.exists()
    while True:
        week, five, five_reset = quota()
        days = {g: day(g) for g in GAMES}
        with open(CSV, "a", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            if new:
                w.writerow(["time", "weekly_pct_left", "five_hour_pct_left", "five_hour_reset", *GAMES]); new = False
            w.writerow([datetime.now().isoformat(timespec="seconds"), week, five, five_reset,
                        *[days[g] for g in GAMES]])
        time.sleep(120)


def report(since=""):
    """Rates from the first reading at or after `since` (ISO time). Readings whose 5-hour reset time differs from the
    last reading's come from another account (each account's window has its own reset time) and are left out."""
    rows = [r for r in csv.DictReader(open(CSV, encoding="utf-8")) if r["weekly_pct_left"] not in ("", "None")]
    if since:          # an explicit start time: the caller has already excluded other accounts
        rows = [r for r in rows if r["time"] >= since]
    else:              # no start time: keep only readings from the current 5-hour window's account
        rows = [r for r in rows if r["five_hour_reset"] == rows[-1]["five_hour_reset"]]
    if len(rows) < 2:
        print("not enough readings yet"); return
    a, b = rows[0], rows[-1]
    agent_days = lambda r: sum(SEATS[g] * int(r[g] or 0) for g in GAMES)
    used_w = int(a["weekly_pct_left"]) - int(b["weekly_pct_left"])
    ad = agent_days(b) - agent_days(a)
    hours = (datetime.fromisoformat(b["time"]) - datetime.fromisoformat(a["time"])).total_seconds() / 3600
    print(f"{a['time']} -> {b['time']} ({hours:.2f} h): weekly {a['weekly_pct_left']}% -> {b['weekly_pct_left']}% left "
          f"(used {used_w}% of the $200 week = {used_w * OLD_PER_NEW:.0f}% of a $100-plan week); "
          f"5-hour now {b['five_hour_pct_left']}% left (resets {b['five_hour_reset']})")
    print(f"agent-days played: {ad}; game days now: " + ", ".join(f"{g} {b[g]}" for g in GAMES if b[g] not in ("0", "")))
    if ad and used_w:
        per100 = used_w / ad * 100
        print(f"rate: {per100:.2f}% of the $200 week per 100 agent-days = {per100 * OLD_PER_NEW:.1f}% of a $100-plan week "
              f"per 100 agent-days; per hour {used_w / hours:.2f}% ($200) = {used_w / hours * OLD_PER_NEW:.1f}% ($100)")
        left = sum(SEATS[g] * (100 - int(b[g] or 0)) for g in GAMES)
        print(f"remaining agent-days in the queue: {left}; projected need {left * per100 / 100:.0f}% of the $200 week "
              f"(= {left * per100 / 100 * OLD_PER_NEW:.0f}% of a $100-plan week); weekly left {b['weekly_pct_left']}%")
    else:
        print("no whole percent used yet: the meter moves in 1% steps (= 4% of a $100-plan week)")


if __name__ == "__main__":
    report(*sys.argv[2:3]) if sys.argv[1:2] == ["report"] else log_loop()
