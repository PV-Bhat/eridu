import copy, json, sqlite3, sys, traceback
from contextlib import closing
from pathlib import Path
ROOT = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(ROOT))
from eridu import extend as X
from tools.fast_sim import FastEngine

sq = ROOT / "runs" / "opus56-castle-n10-01" / "run.sqlite"
with closing(sqlite3.connect(f"file:{sq.as_posix()}?mode=ro", uri=True)) as db:
    st = json.loads(db.execute("SELECT state FROM head WHERE id = 1").fetchone()[0])

rule_obj = st["seat"]["Agent-9"]["auto"]["machine"]["policies"]["p31"]
print("rule_obj:", json.dumps(rule_obj)[:300])
for seat in st["seats"]:
    if seat == "Agent-9": continue
    mach = st["seat"][seat]["auto"]["machine"]
    rc = copy.deepcopy(rule_obj)
    rc["id"] = "graft_Agent9_p31"
    rc["on"] = True
    rc.pop("disabled", None)
    mach["policies"]["graft_Agent9_p31"] = rc
    mach["policy_order"].append("graft_Agent9_p31")
st.pop("machine_plan", None)
X.apply(st, {"to_days": 400, "at_day": st["day"], "traders": X.extra_traders(st, 1, 400)})
try:
    eng = FastEngine(st, collect_events=False)
    opened = eng.open_day()
    eng.resolve_day({s: {} for s in opened["today"]["awake"]})
    print("SUCCESS day 101!")
except Exception:
    traceback.print_exc()
