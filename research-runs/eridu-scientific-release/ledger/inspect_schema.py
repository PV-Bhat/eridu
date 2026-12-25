import json
import sqlite3
from pathlib import Path

RUNS = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs")

for sample in ["opus56-castle-solo-01-a", "helium-castle-n10-01", "sol-castle-n10-01", "astra63-contrib-n10-01", "neon-gen2-n10-s101", "sol-policyonly-n5-01"]:
    db = RUNS / sample / "run.sqlite"
    print(f"=== {sample} (exists={db.exists()}) ===")
    if not db.exists():
        continue
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    cur = con.cursor()
    cfg_s, st_s = cur.execute("SELECT config, state FROM head WHERE id=1").fetchone()
    cfg = json.loads(cfg_s)
    print("  head.config keys:", list(cfg.keys()))
    print("  switches:", cfg.get("switches"))
    print("  framing/mode:", {k: cfg.get(k) for k in ("framing", "guide", "guidance", "policy_only", "notes", "system_prompt_variant", "models", "n_agents", "days", "seed") if k in cfg})
    st = json.loads(st_s)
    print("  head.state keys:", list(st.keys())[:25])
    for k in ("day", "score", "scores", "wealth"):
        if k in st:
            print(f"    state[{k}]: {str(st[k])[:150]}")
    # Sample accepted attempts
    att_cnt = cur.execute("SELECT COUNT(*), SUM(CASE WHEN accepted=1 THEN 1 ELSE 0 END) FROM attempts").fetchone()
    print(f"  attempts total={att_cnt[0]}, accepted={att_cnt[1]}")
    rec_s = cur.execute("SELECT receipt FROM attempts WHERE accepted=1 AND receipt IS NOT NULL LIMIT 1").fetchone()
    if rec_s:
        rec = json.loads(rec_s[0])
        print("  receipt keys:", list(rec.keys()))
        print("  backend:", rec.get("backend"), "transport:", rec.get("transport"), "usage:", rec.get("usage"))
    # Event kinds (via json_extract)
    ekinds = cur.execute("SELECT json_extract(record, '$.kind'), COUNT(*) FROM events WHERE round <= 100 GROUP BY 1 ORDER BY 2 DESC LIMIT 12").fetchall()
    if not ekinds or ekinds[0][0] is None:
        r0 = cur.execute("SELECT record FROM events LIMIT 1").fetchone()[0]
        print("  sample event record:", r0[:250])
        ekinds = cur.execute("SELECT json_extract(record, '$.type'), COUNT(*) FROM events WHERE round <= 100 GROUP BY 1 ORDER BY 2 DESC LIMIT 12").fetchall()
    print("  event types/kinds:", ekinds)
    con.close()

    rm = RUNS / sample / "export" / "observer" / "run_manifest.json"
    ds = RUNS / sample / "export" / "observer" / "daily_summary.json"
    print(f"  observer run_manifest={rm.exists()}, daily_summary={ds.exists()}")
    if rm.exists():
        m = json.loads(rm.read_text(encoding="utf-8"))
        print("  manifest keys:", list(m.keys()))
    if ds.exists():
        d = json.loads(ds.read_text(encoding="utf-8"))
        if isinstance(d, dict):
            print("  daily_summary keys:", list(d.keys())[:15])
        elif isinstance(d, list) and d:
            print("  daily_summary list len:", len(d), "last:", str(d[-1])[:250])

# Stage B sample
sb = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs\stage_b_policyonly\verified_runs")
files = sorted(p.name for p in sb.glob("*.json"))
print(f"\n=== Stage B verified_runs ({len(files)}) ===")
sample_sb = json.loads((sb / "smol-qwen35_9b-policyonly-n4-311.json").read_text(encoding="utf-8"))
print("Sample stage B keys:", list(sample_sb.keys()))
for k, v in sample_sb.items():
    if isinstance(v, (dict, list)):
        print(f"  {k}: {type(v).__name__} len={len(v)} sample={str(v)[:200]}")
    else:
        print(f"  {k}: {v}")
