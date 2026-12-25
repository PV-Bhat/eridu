import json, sqlite3
from pathlib import Path
from eridu import rules as R

for k in dir(R):
    if "AST" in k.upper() or "BUDGET" in k.upper() or "NODE" in k.upper() or "POLICY" in k.upper():
        v = getattr(R, k)
        if isinstance(v, (int, float, str)):
            print(f"rules.{k} = {v}")

def count_dict_nodes(obj):
    if isinstance(obj, dict):
        return 1 + sum(count_dict_nodes(v) for v in obj.values())
    if isinstance(obj, list):
        return sum(count_dict_nodes(x) for x in obj)
    return 0

p = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs\opus56-castle-n10-01\run.sqlite")
con = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
st = json.loads(con.execute("SELECT state FROM head WHERE id=1").fetchone()[0])
con.close()
a1 = st["seat"]["Agent-1"]
print("seat keys:", sorted(a1.keys()))
pols = a1.get("policies", [])
print("n_policies Agent-1:", len(pols))
if pols:
    print("sample policy type:", type(pols), "keys:", sorted(pols.keys()) if isinstance(pols, dict) else "list")
    if isinstance(pols, dict):
        first_k = next(iter(pols))
        print("sample policy:", first_k, str(pols[first_k])[:220])
    elif isinstance(pols, list):
        print("sample policy:", str(pols[0])[:220])
