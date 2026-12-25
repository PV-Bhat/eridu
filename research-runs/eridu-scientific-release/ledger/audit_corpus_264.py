import csv
import json
import sqlite3
import sys
from collections import Counter
from pathlib import Path

import numpy as np

REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
sys.path.insert(0, str(REPO))
from eridu import engine, rules as R

MANIFEST = REPO / "research-runs" / "eridu-scientific-release" / "manifest.json"
OUT_DIR = REPO / "research-runs" / "eridu-scientific-release" / "ledger"

manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
complete_runs = [
    d for d in manifest["directories"]
    if d["category"] in ("complete_100d_frontier", "complete_100d_special")
]
print(f"Loaded {len(complete_runs)} complete 100-day runs from manifest.json")

# Track system_sha256 across all runs to flag special/guided/non-standard prompts
sha_counts = Counter()
run_shas = {}

master_rows = []
resource_rows = []
mismatch_count = 0

for idx, entry in enumerate(complete_runs, 1):
    rid = entry["run_id"]
    rdir = Path(entry["path"])
    db = rdir / "run.sqlite"
    obs_m_path = rdir / "export" / "observer" / "run_manifest.json"
    ds_path = rdir / "export" / "observer" / "aggregates" / "daily_summary.json"

    # SQLite read-only
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    cur = con.cursor()
    cfg_s, st_s, head_round = cur.execute("SELECT config, state, round FROM head WHERE id=1").fetchone()
    cfg = json.loads(cfg_s)
    st = json.loads(st_s)
    sw = cfg.get("switches") or {}
    seats = cfg.get("seats") or st.get("seats") or []
    n_agents = len(seats)
    seed = cfg.get("seed")
    days_cfg = cfg.get("days")
    rules_sha = cfg.get("rules_sha256")

    # Compute exact Day-100 wealth components from head.state (for Day 100 runs)
    st_day = int(st.get("day", head_round))
    score_st = engine.score(st) if st_day == 100 else None
    wealth_st = engine.wealth(st) if st_day == 100 else None
    debt_st = sum(int(st["seat"][s].get("debt", 0)) for s in seats)
    inv_st = sum(
        sum(int(q) * R.PRICE[g] for g, q in st["seat"][s].get("stock", {}).items())
        + sum(int(q) * R.PRICE[g] for g, q in st["seat"][s].get("escrow", {}).items())
        for s in seats
    )
    ex_inv_st = (score_st - inv_st) if score_st is not None else None
    bldgs = st.get("buildings") or {}
    bldg_vals = bldgs.values() if isinstance(bldgs, dict) else bldgs
    bldg_count_st = len(bldgs)
    gh_count_st = sum(1 for b in bldg_vals if isinstance(b, dict) and b.get("type") == "guild hall")

    # Aborted tries set
    aborted_rows = cur.execute("SELECT day, try FROM aborted").fetchall()
    aborted_set = set((int(r[0]), int(r[1])) for r in aborted_rows)
    n_aborted = len(aborted_rows)

    # Attempts: distinguish total, accepted, accepted-on-non-aborted-try (committed wakes)
    att_rows = cur.execute("SELECT day, try, seat, accepted, receipt FROM attempts").fetchall()
    n_att_total = len(att_rows)
    n_att_accepted = 0
    n_committed_wakes = 0
    committed_wake_keys = set()

    backends = Counter()
    transports = Counter()
    shas = Counter()
    model_ids_seen = Counter()
    missing_usage = 0
    in_uncached = 0
    in_cached = 0
    cache_create = 0
    out_tok = 0
    reason_tok = 0
    cost_usd = 0.0
    has_cost = False
    agy_has_thinking = False

    for day, tr, seat, acc, rec_s in att_rows:
        is_acc = (acc == 1)
        is_aborted = ((int(day), int(tr)) in aborted_set)
        if is_acc:
            n_att_accepted += 1
        rec = json.loads(rec_s) if rec_s else {}
        s_sha = rec.get("system_sha256")
        if s_sha:
            shas[s_sha] += 1
        if is_acc and not is_aborted:
            key = (int(day), seat)
            if key not in committed_wake_keys:
                committed_wake_keys.add(key)
                n_committed_wakes += 1
            else:
                # Duplicate accepted wake on same (day, seat)? Count separately just in case
                pass
            be = rec.get("backend") or "unknown"
            trp = rec.get("transport") or "unknown"
            backends[be] += 1
            transports[trp] += 1
            for mid in (rec.get("model_ids") or []):
                model_ids_seen[mid] += 1
            if rec.get("cost_usd") is not None:
                cost_usd += float(rec["cost_usd"])
                has_cost = True
            u = rec.get("usage")
            if not u or not isinstance(u, dict):
                missing_usage += 1
            else:
                inp = int(u.get("input_tokens") or 0)
                c_read = int(u.get("cache_read_input_tokens") or u.get("cached_tokens") or 0)
                c_create = int(u.get("cache_creation_input_tokens") or 0)
                outp = int(u.get("output_tokens") or 0)
                reas = int(u.get("thinking_tokens") or u.get("reasoning_tokens") or 0)
                if be == "agy" and reas > 0:
                    agy_has_thinking = True
                # Backend-specific uncached vs cached decomposition
                # Note: OpenAI/codex input_tokens sometimes includes cached_tokens; check safely
                if be in ("codex", "openai") and c_read > 0 and inp >= c_read:
                    in_uncached += (inp - c_read)
                    in_cached += c_read
                else:
                    in_uncached += inp
                    in_cached += c_read
                cache_create += c_create
                out_tok += outp
                reason_tok += reas

    con.close()

    primary_sha = shas.most_common(1)[0][0] if shas else ""
    sha_counts[primary_sha] += 1
    run_shas[rid] = primary_sha
    primary_be = backends.most_common(1)[0][0] if backends else "unknown"
    primary_trp = transports.most_common(1)[0][0] if transports else "unknown"

    # Observer run_manifest.json
    obs_score = None
    obs_days = None
    obs_status = None
    if obs_m_path.exists():
        om = json.loads(obs_m_path.read_text(encoding="utf-8"))
        obs_score = om.get("score")
        obs_days = om.get("committed_days")
        obs_status = om.get("status")

    # Observer daily_summary.json
    ds_score = None
    ds_refusals_sum = None
    ds_ex_inv = None
    ds_debt = None
    if ds_path.exists():
        ds = json.loads(ds_path.read_text(encoding="utf-8"))
        days_list = ds.get("days", []) if isinstance(ds, dict) else ds
        if days_list:
            d100 = next((x for x in days_list if x.get("day") == 100), days_list[-1])
            ds_score = d100.get("score")
            comps = d100.get("components") or {}
            ds_debt = comps.get("debt")
            if ds_score is not None and "stock" in comps:
                ds_ex_inv = int(ds_score) - int(comps["stock"]) - int(comps.get("escrow", 0))
            ds_refusals_sum = sum(int(x.get("refusals", 0)) for x in days_list if int(x.get("day", 0)) <= 100)

    # Reconcile score across manifest, sqlite head, obs_manifest, daily_summary
    scores_seen = {
        k: v for k, v in {
            "manifest": entry.get("d100_score"),
            "sqlite_head": score_st,
            "obs_manifest": obs_score,
            "daily_summary": ds_score,
        }.items() if v is not None
    }
    score_exact_match = (len(set(scores_seen.values())) <= 1)
    if not score_exact_match:
        mismatch_count += 1

    canonical_score = ds_score if ds_score is not None else (obs_score if obs_score is not None else score_st)
    canonical_ex_inv = ds_ex_inv if ds_ex_inv is not None else ex_inv_st
    canonical_debt = ds_debt if ds_debt is not None else debt_st

    # Effective generated work W_eff bounds
    # For agy, thinking_tokens may be separate from or included in output_tokens:
    # W_low = max(output_tokens, thinking_tokens) [inclusive hypothesis]
    # W_high = output_tokens + thinking_tokens [additive hypothesis]
    if primary_be == "agy" and reason_tok > 0:
        w_eff_low = max(out_tok, reason_tok)
        w_eff_high = out_tok + reason_tok
        w_eff_mid = w_eff_high  # conservative additive default documented explicitly
    elif primary_be in ("claude",):
        w_eff_low = out_tok
        w_eff_high = out_tok + reason_tok
        w_eff_mid = out_tok + reason_tok
    else:
        w_eff_low = out_tok
        w_eff_high = out_tok + reason_tok
        w_eff_mid = max(out_tok, reason_tok) if (primary_be in ("codex", "openai") and reason_tok <= out_tok) else out_tok + reason_tok

    agent_days = 100 * n_agents
    wake_util_pct = (100.0 * n_committed_wakes / agent_days) if agent_days > 0 else None
    score_per_wake = (canonical_score / n_committed_wakes) if (canonical_score is not None and n_committed_wakes > 0) else None
    score_per_1k_w_low = (canonical_score / (w_eff_low / 1000.0)) if (canonical_score is not None and w_eff_low > 0) else None
    score_per_1k_w_high = (canonical_score / (w_eff_high / 1000.0)) if (canonical_score is not None and w_eff_high > 0) else None

    master_rows.append({
        "run_id": rid,
        "category": entry["category"],
        "model_requested": entry["model_requested"],
        "model_family": entry["model_family"],
        "framing": entry["framing"],
        "n_agents": n_agents,
        "seed": seed,
        "days_config": days_cfg,
        "head_day": st_day,
        "obs_committed_days": obs_days,
        "obs_status": obs_status,
        "rules_sha256": rules_sha,
        "system_sha256": primary_sha,
        "switch_shared_actions": sw.get("shared_actions"),
        "switch_policy_actions": sw.get("policy_actions"),
        "switch_policies": sw.get("policies"),
        "switch_castle": sw.get("castle"),
        "in_v11_2": entry["in_v11_2"],
        "in_viewer_199": entry["in_viewer_199"],
        "score_manifest": entry.get("d100_score"),
        "score_sqlite_head": score_st,
        "score_obs_manifest": obs_score,
        "score_daily_summary": ds_score,
        "score_exact_match": score_exact_match,
        "d100_score": canonical_score,
        "d100_ex_inv": canonical_ex_inv,
        "d100_buildings": bldg_count_st if st_day == 100 else entry.get("d100_buildings"),
        "d100_guild_halls": gh_count_st if st_day == 100 else None,
        "d100_debt": canonical_debt,
        "attempts_total": n_att_total,
        "attempts_accepted": n_att_accepted,
        "aborted_tries": n_aborted,
        "committed_wakes": n_committed_wakes,
        "wake_discrepancy_acc_minus_comm": n_att_accepted - n_committed_wakes,
        "wake_util_pct": round(wake_util_pct, 3) if wake_util_pct is not None else None,
        "daily_summary_refusals_sum": ds_refusals_sum,
    })

    resource_rows.append({
        "run_id": rid,
        "model_family": entry["model_family"],
        "model_requested": entry["model_requested"],
        "framing": entry["framing"],
        "n_agents": n_agents,
        "seed": seed,
        "backend": primary_be,
        "transport": primary_trp,
        "committed_wakes": n_committed_wakes,
        "missing_usage_wakes": missing_usage,
        "input_uncached": in_uncached,
        "input_cached": in_cached,
        "cache_creation_tokens": cache_create,
        "output_tokens": out_tok,
        "reasoning_tokens": reason_tok,
        "agy_thinking_present": agy_has_thinking,
        "W_eff_low": w_eff_low,
        "W_eff_high": w_eff_high,
        "cost_usd": round(cost_usd, 4) if has_cost else None,
        "d100_score": canonical_score,
        "score_per_wake": round(score_per_wake, 2) if score_per_wake is not None else None,
        "score_per_1k_W_low": round(score_per_1k_w_low, 2) if score_per_1k_w_low is not None else None,
        "score_per_1k_W_high": round(score_per_1k_w_high, 2) if score_per_1k_w_high is not None else None,
        "wake_util_pct": round(wake_util_pct, 3) if wake_util_pct is not None else None,
    })

# Flag special/non-standard system_sha256 runs
print("\n=== system_sha256 Distribution (flags special/guided framings) ===")
for sha, cnt in sha_counts.most_common():
    examples = [r for r, s in run_shas.items() if s == sha][:6]
    print(f"  {sha[:16]}... : {cnt:3d} runs | examples: {examples}")

# Write CSVs
master_csv = OUT_DIR / "master_corpus_264.csv"
with master_csv.open("w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(master_rows[0].keys()))
    w.writeheader()
    w.writerows(master_rows)

res_csv = OUT_DIR / "resource_ledger.csv"
with res_csv.open("w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(resource_rows[0].keys()))
    w.writeheader()
    w.writerows(resource_rows)

print(f"\nScore mismatches across sources: {mismatch_count}")
print("Wake discrepancies (accepted_attempts - committed_wakes > 0):")
for r in master_rows:
    if r["wake_discrepancy_acc_minus_comm"] != 0:
        print(f"  {r['run_id']}: accepted={r['attempts_accepted']}, committed={r['committed_wakes']}, aborted={r['aborted_tries']}, diff={r['wake_discrepancy_acc_minus_comm']}")

print("\nKey N=10 Wake Utilization Check:")
for fam in ("Gemini Helium", "GPT-6.2 Sol", "Claude Opus 5.6", "Claude Opus 5.5", "GPT-6.3 Astra", "GPT-6.2 Astra", "Gemini 4 Neon", "Gemini 4 Hydrogen"):
    sub = [r for r in resource_rows if r["model_family"] == fam and r["n_agents"] == 10]
    if sub:
        med_u = np.median([r["wake_util_pct"] for r in sub])
        mean_u = np.mean([r["wake_util_pct"] for r in sub])
        med_sw = np.median([r["score_per_wake"] for r in sub if r["score_per_wake"] is not None])
        print(f"  {fam:18s} (n={len(sub):2d}): mean wake={mean_u:5.1f}%, med wake={med_u:5.1f}%, med Score/Wake={med_sw:,.1f}")

print("Switches check:")
print("  shared_actions:", Counter(r["switch_shared_actions"] for r in master_rows))
print("  policy_actions:", Counter(r["switch_policy_actions"] for r in master_rows))
print("Saved:", master_csv, "and", res_csv)
