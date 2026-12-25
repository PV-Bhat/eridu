import csv, json, sqlite3
from pathlib import Path
from eridu import automation as A

RUNS = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs")
OUT = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\census")

def ast_nodes(expr):
    if isinstance(expr, dict):
        return 1 + sum(ast_nodes(v) for v in expr.values())
    if isinstance(expr, list):
        return sum(ast_nodes(x) for x in expr)
    return 1

# Print automation limits if present
limits = {k: getattr(A, k) for k in dir(A) if k.isupper() and isinstance(getattr(A, k), (int, float))}
print("automation constants:", limits)

# Audit all Helium (26) + Opus 5.6 (5) + Astra 6.3 (2) runs directly from head.state['seat'][s]['auto']
rows = list(csv.DictReader(open(OUT / "mechanical_controls.csv", encoding="utf-8")))
updated = []
max_pol_nodes_all = 0
max_pol_run = ""
max_pol_count = 0
max_pol_count_run = ""

for r in rows:
    db = RUNS / r["run_id"] / "run.sqlite"
    n_pol = 0
    n_sig = 0
    mx_nodes = 0
    mx_depth = 0
    if db.exists():
        con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
        row = con.execute("SELECT state FROM head WHERE id=1").fetchone()
        con.close()
        if row and row[0]:
            st = json.loads(row[0])
            for _seat, sd in (st.get("seat") or {}).items():
                auto = (sd or {}).get("auto") or {}
                mach = auto.get("machine") or {}
                pols = list((auto.get("policies") or {}).values()) if isinstance(auto.get("policies"), dict) else list(auto.get("policies") or [])
                sigs = list((auto.get("signals") or {}).values()) if isinstance(auto.get("signals"), dict) else list(auto.get("signals") or [])
                mpols = list((mach.get("policies") or {}).values()) if isinstance(mach.get("policies"), dict) else list(mach.get("policies") or [])
                msigs = list((mach.get("signals") or {}).values()) if isinstance(mach.get("signals"), dict) else list(mach.get("signals") or [])
                pols = pols + mpols
                sigs = sigs + msigs
                n_pol += len(pols)
                n_sig += len(sigs)
                for p in pols:
                    if isinstance(p, dict):
                        nd = ast_nodes(p.get("when", p))
                        if nd > mx_nodes:
                            mx_nodes = nd
                for sg in sigs:
                    if isinstance(sg, dict):
                        nd = ast_nodes(sg.get("expr", sg))
                        if nd > mx_nodes:
                            mx_nodes = nd
    r["n_policies_end"] = n_pol
    r["n_signals_end"] = n_sig
    r["max_ast_nodes_end"] = mx_nodes
    updated.append(r)
    if r["model_family"] in ("Gemini Helium", "Claude Opus 5.6"):
        if mx_nodes > max_pol_nodes_all:
            max_pol_nodes_all = mx_nodes
            max_pol_run = r["run_id"]
        if n_pol > max_pol_count:
            max_pol_count = n_pol
            max_pol_count_run = r["run_id"]

with open(OUT / "mechanical_controls.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(updated[0].keys()))
    w.writeheader()
    w.writerows(updated)

he_op = [r for r in updated if r["model_family"] in ("Gemini Helium", "Claude Opus 5.6")]
print(f"Updated {len(updated)} rows in mechanical_controls.csv")
print(f"Helium+Opus5.6 (n={len(he_op)}): max AST nodes = {max_pol_nodes_all} ({max_pol_run}), max total policies = {max_pol_count} ({max_pol_count_run})")
print(f"  Opus 5.6 runs:")
for r in he_op:
    if r["model_family"] == "Claude Opus 5.6":
        print(f"    {r['run_id']:24s} N={r['n_agents']:>2s} pol={r['n_policies_end']:3d} sig={r['n_signals_end']:3d} max_nodes={r['max_ast_nodes_end']:3d} budget_hits={r['budget_hit_events']}")
