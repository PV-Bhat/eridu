import json
import sqlite3
from pathlib import Path

RUNS = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs")

for sample in ["opus56-castle-solo-01-a", "helium-castle-n10-01", "sol-castle-n10-01", "astra63-contrib-n10-01", "neon-gen2-n10-s101", "sol-policyonly-n5-01"]:
    db = RUNS / sample / "run.sqlite"
    print(f"=== {sample} ===")
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    cur = con.cursor()
    cfg_s, st_s = cur.execute("SELECT config, state FROM head WHERE id=1").fetchone()
    cfg = json.loads(cfg_s)
    print("  config keys:", list(cfg.keys()))
    print("  switches:", cfg.get("switches"))
    print("  n_agents/days/seed/framing:", cfg.get("n_agents"), cfg.get("days"), cfg.get("seed"), cfg.get("framing"), cfg.get("mode"))
    st = json.loads(st_s)
    print("  state keys:", list(st.keys())[:20])
    att_cnt = cur.execute("SELECT COUNT(*), SUM(CASE WHEN accepted=1 THEN 1 ELSE 0 END) FROM attempts").fetchone()
    ab_cnt = cur.execute("SELECT COUNT(*) FROM aborted").fetchone()[0]
    print(f"  attempts={att_cnt[0]}, accepted={att_cnt[1]}, aborted={ab_cnt}")
    rec_s = cur.execute("SELECT receipt FROM attempts WHERE accepted=1 AND receipt IS NOT NULL LIMIT 1").fetchone()
    if rec_s:
        rec = json.loads(rec_s[0])
        print("  receipt keys:", list(rec.keys()))
        print("  backend:", rec.get("backend"), "transport:", rec.get("transport"), "usage:", rec.get("usage"))
    # Sample first 5 events
    ev0 = cur.execute("SELECT seq, round, ordinal, record FROM events LIMIT 3").fetchall()
    print("  sample event:", [(r[0], r[1], r[2], r[3][:160]) for r in ev0])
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
            if "days" in d and d["days"]:
                print("  daily_summary days[-1] keys:", list(d["days"][-1].keys()))
        elif isinstance(d, list) and d:
            print("  daily_summary list len:", len(d), "last:", d[-1])

# Stage B sample
sb = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs\stage_b_policyonly\verified_runs")
sample_sb = json.loads((sb / "smol-qwen35_9b-policyonly-n4-311.json").read_text(encoding="utf-8"))
print(f"\n=== Stage B sample ===")
print("keys:", list(sample_sb.keys()))
for k, v in sample_sb.items():
    if isinstance(v, (dict, list)):
        print(f"  {k}: {type(v).__name__} len={len(v)} sample={str(v)[:180]}")
    else:
        print(f"  {k}: {v}")
