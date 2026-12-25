import json, sqlite3, collections
from pathlib import Path

for rid in ("neon-gen2-n10-s101", "astra63-contrib-n10-01", "opus56-castle-n10-01"):
    sq = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs") / rid / "run.sqlite"
    con = sqlite3.connect(f"file:{sq.as_posix()}?mode=ro", uri=True)
    cnt = collections.Counter()
    samples = {}
    for (rec_str,) in con.execute("SELECT record FROM events WHERE record LIKE '%import%' OR record LIKE '%library%'"):
        r = json.loads(rec_str)
        et = r.get("type")
        cnt[et] += 1
        if et not in samples:
            samples[et] = r
    print(f"=== {rid} ===")
    print("  event types:", cnt)
    for k, v in samples.items():
        if "import" in str(v).lower() or "lib" in str(k).lower():
            print(f"    sample [{k}]: {str(v)[:240]}")
    # Also check replies for import/inspect
    r_imp = con.execute("SELECT count(*) FROM attempts WHERE accepted=1 AND (reply LIKE '%import%' OR reply LIKE '%inspect%')").fetchone()[0]
    print(f"  accepted replies mentioning import/inspect: {r_imp}")
    con.close()
