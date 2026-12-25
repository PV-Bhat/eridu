import json
import sqlite3
from pathlib import Path

RUNS = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs")
for rid in ["opus56-castle-n10-01", "helium-castle-n10-01", "sol-castle-n10-01"]:
    p = RUNS / rid / "run.sqlite"
    con = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
    cur = con.cursor()
    row = cur.execute("SELECT day, seat, accepted, receipt FROM attempts LIMIT 2").fetchall()
    print(f"\n=== {rid} attempts sample ===")
    for d, s, acc, rec in row:
        print(f"  day={d} seat={s} acc={acc} receipt={rec[:280]}")
    # check distinct receipt keys
    keys = set()
    for (rec,) in cur.execute("SELECT receipt FROM attempts LIMIT 50").fetchall():
        if rec:
            try:
                j = json.loads(rec)
                keys.update(j.keys())
            except Exception:
                pass
    print("  receipt keys:", sorted(keys))
    # check wake_resolved vs attempts
    ev = cur.execute("SELECT COUNT(*) FROM events WHERE record LIKE '%\"wake_resolved\"%'").fetchone()[0]
    ev_bud = cur.execute("SELECT COUNT(*) FROM events WHERE record LIKE '%budget%'").fetchone()[0]
    att_ok = cur.execute("SELECT COUNT(*) FROM attempts WHERE accepted=1").fetchone()[0]
    att_all = cur.execute("SELECT COUNT(*) FROM attempts").fetchone()[0]
    print(f"  events wake_resolved={ev}, events budget={ev_bud}, att_ok={att_ok}, att_all={att_all}")
    # sample budget event if any
    if ev_bud:
        for (rec,) in cur.execute("SELECT record FROM events WHERE record LIKE '%budget%' LIMIT 3").fetchall():
            print("  budget sample:", rec[:240])
    # check head.state for policies AST size
    st_raw = cur.execute("SELECT state FROM head WHERE id=1").fetchone()[0]
    st = json.loads(st_raw)
    print("  head.state top keys:", sorted(st.keys()))
    con.close()
