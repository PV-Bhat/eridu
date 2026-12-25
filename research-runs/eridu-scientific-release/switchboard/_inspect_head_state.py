import json, sqlite3
from pathlib import Path
from contextlib import closing

sq = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs\opus56-castle-n5-01\run.sqlite")
with closing(sqlite3.connect(f"file:{sq.as_posix()}?mode=ro", uri=True)) as db:
    _, sj = db.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
st = json.loads(sj)
s1 = st["seat"]["Agent-1"]
print("seat['Agent-1'] keys:", sorted(s1.keys()))
for k in ("policies", "signals", "auto", "machine", "pending", "reserve", "plan", "flags"):
    if k in s1:
        v = s1[k]
        print(f"  {k}: {type(v).__name__} len={len(v) if hasattr(v,'__len__') else None} sample={str(v)[:200]}")
print("machine_plan:", str(st.get("machine_plan"))[:200])
