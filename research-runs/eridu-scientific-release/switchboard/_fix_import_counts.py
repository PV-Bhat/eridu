import csv, json, sqlite3
from pathlib import Path

CSV_P = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\switchboard\reuse_exposure_audit.csv")
RUNS_DIR = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs")

rows = list(csv.DictReader(open(CSV_P, encoding="utf-8")))
for r in rows:
    rid = r["run_id"]
    sq = RUNS_DIR / rid / "run.sqlite"
    con = sqlite3.connect(f"file:{sq.as_posix()}?mode=ro", uri=True)
    f_imp = 0
    s_imp = 0
    for (rec_str,) in con.execute("SELECT record FROM events WHERE record LIKE '%library_imported%'"):
        rec = json.loads(rec_str)
        if rec.get("type") != "library_imported":
            continue
        seat = rec.get("seat")
        d1 = (rec.get("outcome") or {}).get("data") or {}
        d2 = d1.get("data") if isinstance(d1.get("data"), dict) else d1
        entry = d2.get("entry") or ""
        author = d2.get("author") or (entry.split("/")[0] if "/" in entry else None)
        if author and seat and author != seat:
            f_imp += 1
        else:
            s_imp += 1
    insp = con.execute("SELECT count(*) FROM events WHERE record LIKE '%library_inspected%'").fetchone()[0]
    con.close()
    r["foreign_imports"] = f_imp
    r["self_imports"] = s_imp
    r["inspect_events"] = insp
    print(f"  {rid:26s} guided={r['is_guided']} pub={r['published_entries']:>2} exp={r['exposed_wakes']:>4} insp={insp:>2} f_imp={f_imp:>2} s_imp={s_imp:>2}")

with open(CSV_P, "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)

ung = [r for r in rows if int(r["is_guided"]) == 0]
print(f"\nVERIFIED UNGUIDED TOTAL: runs={len(ung)}, published={sum(int(r['published_entries']) for r in ung)}, "
      f"exposed_wakes={sum(int(r['exposed_wakes']) for r in ung)}, "
      f"foreign_imports={sum(int(r['foreign_imports']) for r in ung)}, "
      f"self_imports={sum(int(r['self_imports']) for r in ung)}")
