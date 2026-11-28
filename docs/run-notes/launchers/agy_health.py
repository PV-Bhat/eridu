"""Health of the running agy games: per game, day, attempts, non-ok attempts (with error), retried days, aborted
tries, agy versions seen in receipts if any, and the input tokens of each game's recent wakes (a jump would mean new
hidden context). Read-only."""
import json, sqlite3, sys
from collections import Counter
from contextlib import closing
from pathlib import Path
REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
for g in sys.argv[1:]:
    db = REPO / "runs" / g / "run.sqlite"
    if not db.exists():
        continue
    with closing(sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True, timeout=5)) as c:
        day = c.execute("SELECT round FROM head").fetchone()[0]
        rows = [(d, t, s, a, json.loads(r)) for d, t, s, a, r in c.execute("SELECT day, try, seat, attempt, receipt FROM attempts ORDER BY rowid")]
        aborted = c.execute("SELECT day, try, reason FROM aborted").fetchall()
        stopped = c.execute("SELECT day, reason FROM stopped").fetchall()
    bad = [(d, t, s, a, r["transport"], r["error"][:90]) for d, t, s, a, r in rows if r["transport"] != "ok"]
    recent = [r for *_, r in rows[-12:]]
    print(f"{g}: day {day}, attempts {len(rows)}, non-ok {len(bad)}, aborted tries {aborted}, stopped {stopped}")
    for b in bad[-6:]:
        print("   ", b)
    print("    last 12 wakes: transports", dict(Counter(r["transport"] for r in recent)),
          "| input tokens", [ (r.get("usage") or {}).get("input_tokens") for r in recent ])
