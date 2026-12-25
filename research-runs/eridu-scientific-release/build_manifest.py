import csv
import json
import sqlite3
from collections import Counter
from pathlib import Path

ROOT = Path(r"C:\Users\astro\Desktop\Eridu-e11")
RUNS_DIR = ROOT / "runs"
OUT_DIR = ROOT / "research-runs" / "eridu-scientific-release"
V112_MASTER = ROOT / "docs" / "v11.2" / "tables" / "runs_master.csv"
V112_BACKFILL = ROOT / "docs" / "v11.2" / "act2_backfill_cache.json"
VIEWER_CORPUS = Path(r"C:\Users\astro\Desktop\Eridu\viewer\public\corpus\eridu-all-runs-corpus.json")


def load_v112_runs():
    runs = {}
    if V112_MASTER.exists():
        with open(V112_MASTER, "r", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                rid = row.get("run_name") or row.get("run_id")
                if rid:
                    runs[rid] = row
    return runs


def load_viewer_runs():
    runs = {}
    if VIEWER_CORPUS.exists():
        data = json.loads(VIEWER_CORPUS.read_text(encoding="utf-8"))
        items = data.get("runs", data) if isinstance(data, dict) else data
        if isinstance(items, list):
            for item in items:
                rid = item.get("run_id") or item.get("id") or item.get("name")
                if rid:
                    runs[rid] = item
        elif isinstance(items, dict):
            runs = items
    return runs


def load_backfill():
    if V112_BACKFILL.exists():
        return json.loads(V112_BACKFILL.read_text(encoding="utf-8"))
    return {}


def infer_framing(run_id: str, om: dict | None, meta: dict | None) -> str:
    # Check switches / meta / run_id
    if meta:
        for k in ("prompt_framing", "framing", "objective", "contrib"):
            if k in meta and meta[k]:
                val = str(meta[k]).lower()
                if "contrib" in val:
                    return "contrib"
                if "policyonly" in val or "policy_only" in val:
                    return "policyonly"
                if "guided" in val or "library" in val:
                    return "guided"
        cfg_str = meta.get("config", "")
        if cfg_str:
            try:
                cfg = json.loads(cfg_str)
                pf = str(cfg.get("prompt_framing") or cfg.get("framing") or cfg.get("objective") or "").lower()
                if "contrib" in pf:
                    return "contrib"
                if "policy" in pf:
                    return "policyonly"
            except Exception:
                pass
    lid = run_id.lower()
    if "policyonly" in lid:
        return "policyonly"
    if "guided" in lid or "reuse" in lid:
        return "guided"
    if "contrib" in lid:
        return "contrib"
    if "gen2" in lid:
        return "special_gen2"
    if "smoke" in lid:
        return "smoke"
    return "standard"


def inspect_sqlite(db_path: Path):
    info = {"meta": {}, "max_snapshot_day": None, "max_outcome_day": None, "d100_score": None}
    try:
        conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
        cur = conn.cursor()
        tables = {r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
        if "meta" in tables:
            info["meta"] = dict(cur.execute("SELECT k, v FROM meta").fetchall())
        if "snapshots" in tables:
            row = cur.execute("SELECT MAX(day) FROM snapshots").fetchone()
            if row and row[0] is not None:
                info["max_snapshot_day"] = int(row[0])
        if "days" in tables:
            row = cur.execute("SELECT MAX(day) FROM days").fetchone()
            if row and row[0] is not None:
                info["max_snapshot_day"] = max(info["max_snapshot_day"] or 0, int(row[0]))
        if "outcomes" in tables:
            row = cur.execute("SELECT MAX(day) FROM outcomes").fetchone()
            if row and row[0] is not None:
                info["max_outcome_day"] = int(row[0])
        conn.close()
    except Exception as e:
        info["sqlite_error"] = str(e)
    return info


def main():
    v112_runs = load_v112_runs()
    viewer_runs = load_viewer_runs()
    backfill = load_backfill()

    entries = []
    dirs = sorted([d for d in RUNS_DIR.iterdir() if d.is_dir()], key=lambda p: p.name)

    for d in dirs:
        name = d.name
        db_path = d / "run.sqlite"
        obs_manifest_path = d / "export" / "observer" / "run_manifest.json"
        daily_summary_path = d / "export" / "observer" / "daily_summary.json"
        machine_only_path = d / "machine_only.json"
        act2_exact_path = d / "act2_exact_d400.json"

        rec = {
            "run_id": name,
            "path": str(d),
            "has_sqlite": db_path.exists(),
            "has_observer_manifest": obs_manifest_path.exists(),
            "has_daily_summary": daily_summary_path.exists(),
            "has_machine_only": machine_only_path.exists(),
            "has_act2_exact_d400": act2_exact_path.exists(),
            "in_v11_2": name in v112_runs,
            "in_viewer_199": name in viewer_runs,
            "in_backfill_cache": name in backfill,
            "model_requested": None,
            "model_family": None,
            "framing": None,
            "n_agents": None,
            "seed": None,
            "days_config": None,
            "committed_days": None,
            "manifest_status": None,
            "d100_score": None,
            "d100_ex_inv": None,
            "d100_buildings": None,
            "d400_intact": None,
            "d400_deleted": None,
            "d400_source": None,
            "category": None,
            "notes": [],
        }

        om = None
        if obs_manifest_path.exists():
            try:
                om = json.loads(obs_manifest_path.read_text(encoding="utf-8"))
                rec["committed_days"] = om.get("committed_days")
                rec["days_config"] = om.get("days")
                rec["manifest_status"] = om.get("status")
                rec["n_agents"] = om.get("n")
                if om.get("seed") is not None:
                    try:
                        rec["seed"] = int(om["seed"])
                    except Exception:
                        rec["seed"] = om["seed"]
                if om.get("score") is not None and rec["committed_days"] == 100:
                    rec["d100_score"] = om.get("score")
                models_map = om.get("models")
                if isinstance(models_map, dict) and models_map:
                    reqs = sorted({v.get("requested") for v in models_map.values() if isinstance(v, dict) and v.get("requested")})
                    if len(reqs) == 1:
                        rec["model_requested"] = reqs[0]
                    elif len(reqs) > 1:
                        rec["model_requested"] = "+".join(reqs)
            except Exception as e:
                rec["notes"].append(f"obs_manifest_err:{e}")

        if daily_summary_path.exists():
            try:
                ds = json.loads(daily_summary_path.read_text(encoding="utf-8"))
                rows = ds if isinstance(ds, list) else ds.get("days", [])
                if rows:
                    last_day = rows[-1].get("day")
                    if rec["committed_days"] is None and last_day is not None:
                        rec["committed_days"] = int(last_day)
                    for r in rows:
                        if r.get("day") == 100:
                            if rec["d100_score"] is None:
                                rec["d100_score"] = r.get("score") if r.get("score") is not None else r.get("total_wealth")
                            rec["d100_ex_inv"] = r.get("ex_inv") if r.get("ex_inv") is not None else r.get("score_ex_inventory")
                            rec["d100_buildings"] = r.get("buildings") if r.get("buildings") is not None else r.get("building_count")
                            break
            except Exception as e:
                rec["notes"].append(f"daily_summary_err:{e}")

        sq_meta = {}
        if db_path.exists():
            sq = inspect_sqlite(db_path)
            sq_meta = sq.get("meta", {})
            if rec["committed_days"] is None:
                rec["committed_days"] = sq.get("max_snapshot_day") or sq.get("max_outcome_day")
            if rec["days_config"] is None and "days" in sq_meta:
                try:
                    rec["days_config"] = int(sq_meta["days"])
                except Exception:
                    pass
            if rec["n_agents"] is None and "agents" in sq_meta:
                try:
                    rec["n_agents"] = int(sq_meta["agents"])
                except Exception:
                    pass

        if act2_exact_path.exists():
            try:
                a2 = json.loads(act2_exact_path.read_text(encoding="utf-8"))
                if rec["d100_score"] is None and a2.get("d100_total") is not None:
                    rec["d100_score"] = a2["d100_total"]
                if rec["d100_ex_inv"] is None and a2.get("d100_ex_inv") is not None:
                    rec["d100_ex_inv"] = a2["d100_ex_inv"]
                if isinstance(a2.get("intact"), dict):
                    rec["d400_intact"] = a2["intact"].get("score_total")
                if isinstance(a2.get("program_deleted"), dict):
                    rec["d400_deleted"] = a2["program_deleted"].get("score_total")
                if rec["d400_intact"] is not None:
                    rec["d400_source"] = "act2_exact_d400.json"
            except Exception as e:
                rec["notes"].append(f"act2_exact_err:{e}")

        if machine_only_path.exists():
            try:
                mo = json.loads(machine_only_path.read_text(encoding="utf-8"))
                if rec["d400_intact"] is None:
                    if isinstance(mo.get("final"), dict):
                        rec["d400_intact"] = mo["final"].get("score")
                    elif mo.get("final_score") is not None:
                        rec["d400_intact"] = mo["final_score"]
                    elif mo.get("d400_score") is not None:
                        rec["d400_intact"] = mo["d400_score"]
                    if rec["d400_intact"] is not None:
                        rec["d400_source"] = "machine_only.json"
            except Exception as e:
                rec["notes"].append(f"machine_only_err:{e}")

        if rec["d400_intact"] is None and name in backfill:
            bf = backfill[name]
            if isinstance(bf, dict):
                rec["d400_intact"] = bf.get("d400_score") or bf.get("final_score") or bf.get("score")
                if rec["d400_intact"] is not None:
                    rec["d400_source"] = "act2_backfill_cache.json"

        if name in v112_runs:
            vr = v112_runs[name]
            rec["model_requested"] = rec["model_requested"] or vr.get("model")
            if rec["n_agents"] is None and vr.get("n"):
                rec["n_agents"] = int(vr["n"])
            if rec["seed"] is None and vr.get("seed"):
                rec["seed"] = int(vr["seed"])
            if rec["d100_score"] is None and vr.get("score"):
                rec["d100_score"] = int(float(vr["score"]))
            if rec["d100_buildings"] is None and vr.get("n_buildings_d100"):
                rec["d100_buildings"] = int(float(vr["n_buildings_d100"]))

        if name in viewer_runs:
            vr = viewer_runs[name]
            rec["model_family"] = vr.get("model")
            if rec["d100_score"] is None and vr.get("score") is not None:
                rec["d100_score"] = vr["score"]

        # Map model_family cleanly from model_requested or run_id
        mr = (rec["model_requested"] or "").lower()
        if not rec["model_family"]:
            if "opus-5-6" in mr or name.startswith("opus56-"):
                rec["model_family"] = "Claude Opus 5.6"
            elif "opus-5-5" in mr or name.startswith("opus-"):
                rec["model_family"] = "Claude Opus 5.5"
            elif "fable" in mr or name.startswith("fable-"):
                rec["model_family"] = "Claude Fable 5.2"
            elif "astra-6.3" in mr or "6.3-astra" in mr or name.startswith("astra63-"):
                rec["model_family"] = "GPT-6.3 Astra"
            elif "astra" in mr or name.startswith("astra-"):
                rec["model_family"] = "GPT-6.2 Astra"
            elif "sol" in mr or name.startswith("sol-"):
                rec["model_family"] = "GPT-6.2 Sol"
            elif "terra" in mr or name.startswith("terra-"):
                rec["model_family"] = "GPT-6.1 Terra"
            elif "helium" in mr or name.startswith("helium-"):
                rec["model_family"] = "Gemini Helium"
            elif "hydrogen" in mr or name.startswith("hydrogen-"):
                rec["model_family"] = "Gemini 4 Hydrogen"
            elif "neon" in mr or name.startswith("neon-"):
                rec["model_family"] = "Gemini 4 Neon"
            elif "inklingsmall" in name or "small" in mr:
                rec["model_family"] = "Inkling 2 Small"
            elif "inkling" in mr or name.startswith("inkling"):
                rec["model_family"] = "Inkling 2 Mini"

        rec["framing"] = infer_framing(name, om, sq_meta)

        # Classify directory
        if not rec["has_sqlite"]:
            rec["category"] = "non_run_directory"
            if name == "stage_b_policyonly":
                rec["notes"].append("contains_40_stage_b_bf16_runs")
        else:
            cd = rec["committed_days"] or 0
            dc = rec["days_config"]
            if cd >= 100 or rec["manifest_status"] == "complete" and (dc is None or dc >= 100):
                if rec["framing"] in ("policyonly", "guided", "special_gen2"):
                    rec["category"] = "complete_100d_special"
                else:
                    rec["category"] = "complete_100d_frontier"
            elif dc is not None and dc < 100 and (cd >= dc or rec["manifest_status"] == "complete"):
                rec["category"] = "complete_short_smoke"
            else:
                rec["category"] = "incomplete_or_paused"

        entries.append(rec)

    # Check Stage B verified_runs JSONs
    stage_b_dir = RUNS_DIR / "stage_b_policyonly" / "verified_runs"
    stage_b_runs = sorted([p.name for p in stage_b_dir.glob("*.json")]) if stage_b_dir.exists() else []

    cats = Counter(e["category"] for e in entries)
    models_req = Counter(e["model_requested"] for e in entries if e["category"] in ("complete_100d_frontier", "complete_100d_special"))
    models_fam = Counter(e["model_family"] for e in entries if e["category"] in ("complete_100d_frontier", "complete_100d_special"))
    framings = Counter(e["framing"] for e in entries if e["category"] in ("complete_100d_frontier", "complete_100d_special"))

    summary = {
        "total_top_level_dirs": len(entries),
        "total_top_level_sqlite": sum(1 for e in entries if e["has_sqlite"]),
        "category_counts": dict(cats),
        "complete_100d_total": cats["complete_100d_frontier"] + cats["complete_100d_special"],
        "in_v11_2_count": sum(1 for e in entries if e["in_v11_2"]),
        "in_viewer_199_count": sum(1 for e in entries if e["in_viewer_199"]),
        "has_machine_only_count": sum(1 for e in entries if e["has_machine_only"]),
        "has_act2_exact_d400_count": sum(1 for e in entries if e["has_act2_exact_d400"]),
        "recoverable_d400_intact_count": sum(1 for e in entries if e["d400_intact"] is not None),
        "stage_b_verified_runs_count": len(stage_b_runs),
        "models_requested_in_complete_100d": dict(models_req),
        "models_family_in_complete_100d": dict(models_fam),
        "framings_in_complete_100d": dict(framings),
    }

    manifest = {
        "schema_version": "eridu-scientific-release-manifest-v1.1",
        "generated_by": "Neon Coordinator (Phase 0)",
        "runs_root": str(RUNS_DIR),
        "summary": summary,
        "stage_b_verified_runs": stage_b_runs,
        "directories": entries,
    }

    out_path = OUT_DIR / "manifest.json"
    out_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))
    print("\nNon-frontier / special / incomplete / smoke / non-run directories:")
    for e in entries:
        if e["category"] != "complete_100d_frontier":
            print(f"  [{e['category']}] {e['run_id']} | committed={e['committed_days']} cfg={e['days_config']} status={e['manifest_status']} model={e['model_family']} framing={e['framing']}")


if __name__ == "__main__":
    main()
