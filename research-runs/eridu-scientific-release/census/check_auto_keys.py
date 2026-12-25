import json, sqlite3
from pathlib import Path

p = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs\opus56-castle-n10-01\run.sqlite")
con = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
st = json.loads(con.execute("SELECT state FROM head WHERE id=1").fetchone()[0])
con.close()
a1 = st["seat"]["Agent-1"]["auto"]
print("auto keys:", sorted(a1.keys()))
for k, v in a1.items():
    if isinstance(v, (dict, list)):
        print(f"  {k}: {type(v).__name__} len={len(v)} sample={str(v)[:140]}")
    else:
        print(f"  {k}: {v}")
