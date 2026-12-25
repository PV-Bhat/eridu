import sqlite3, json
from pathlib import Path

for rid in ("astra-castle-n10-01", "opus56-castle-n10-01", "neon-gen2-n10-s101"):
    p = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs") / rid / "run.sqlite"
    con = sqlite3.connect(f"file:{p.as_posix()}?mode=ro", uri=True)
    for tbl in ("events", "attempts"):
        cols = [r[1] for r in con.execute(f"PRAGMA table_info({tbl})").fetchall()]
        print(f"{rid} {tbl}: {cols}")
    row = con.execute("SELECT * FROM events LIMIT 1").fetchone()
    print(f"  events sample: {str(row)[:200]}")
    row_a = con.execute("SELECT * FROM attempts LIMIT 1").fetchone()
    print(f"  attempts sample: {str(row_a)[:200]}")
    # Check day-100 snapshot library field
    snap = p.parent / "export" / "observer" / "snapshots" / "day-100.json"
    if snap.is_file():
        s = json.load(open(snap, encoding="utf-8"))
        lib = s.get("library")
        print(f"  snap library: {type(lib).__name__} len={len(lib) if hasattr(lib, '__len__') else None}")
        if isinstance(lib, dict) and lib:
            k0 = next(iter(lib))
            print(f"    sample lib entry [{k0}]: {str(lib[k0])[:240]}")
        elif isinstance(lib, list) and lib:
            print(f"    sample lib entry [0]: {str(lib[0])[:240]}")
    con.close()
