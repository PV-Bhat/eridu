"""Complete statistical analysis of superlinear scaling, Gini inequality, and model traits.

Reads ONLY the verified prebuilt panel results/superlinear_run_panel.csv (265 runs, 0 LLM calls, 0 edits to eridu/ or runs/).
Writes results/superlinear_gini_traits.json and prints summary tables.
"""

from __future__ import annotations

import csv
import json
import math
import random
import statistics as st
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RESULTS = ROOT / "research-runs" / "swarm-alignment-observability" / "results"
PANEL = RESULTS / "superlinear_run_panel.csv"
OUT = RESULTS / "superlinear_gini_traits.json"

SEED = 20261225
REPS = 2000
TEXT_COLS = {"run_id", "category", "family", "framing", "seed"}


def load_panel():
    rows = []
    with PANEL.open(encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            out = {}
            for k, v in r.items():
                if k in TEXT_COLS:
                    out[k] = v
                elif k in ("n", "score"):
                    out[k] = int(v)
                else:
                    out[k] = float(v) if v != "" else None
            rows.append(out)
    return rows


def mean(vals):
    v = [x for x in vals if x is not None]
    return st.fmean(v) if v else None


def ranks(v):
    order = sorted(range(len(v)), key=v.__getitem__)
    out, i = [0.0] * len(v), 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and v[order[j + 1]] == v[order[i]]:
            j += 1
        for k in range(i, j + 1):
            out[order[k]] = (i + j) / 2 + 1
        i = j + 1
    return out


def pearson(x, y):
    mx, my = st.fmean(x), st.fmean(y)
    sxx = sum((a - mx) ** 2 for a in x)
    syy = sum((b - my) ** 2 for b in y)
    if sxx <= 0 or syy <= 0:
        return 0.0
    return sum((a - mx) * (b - my) for a, b in zip(x, y)) / math.sqrt(sxx * syy)


def spearman(x, y):
    return pearson(ranks(x), ranks(y))


def partial_spearman_perm(x, y, z, strata, reps=REPS, seed=SEED):
    """Within-stratum Spearman(x, y) controlling for covariate z (linear residual on demeaned z)."""
    groups = defaultdict(list)
    for i, g in enumerate(strata):
        groups[g].append(i)
    idx_list = [g for g in groups.values() if len(g) >= 2]
    keep = [i for g in idx_list for i in g]
    if len(keep) < 10:
        return {"n": len(keep), "rho": None, "p": None}
    xs = [x[i] for i in keep]
    ys = [y[i] for i in keep]
    zs = [z[i] for i in keep]
    gs = [strata[i] for i in keep]
    gmap = defaultdict(list)
    for i, g in enumerate(gs):
        gmap[g].append(i)
    gidx = list(gmap.values())

    def resid(vals):
        dz = [0.0] * len(vals)
        dv = [0.0] * len(vals)
        for rows in gidx:
            mz = st.fmean(zs[i] for i in rows)
            mv = st.fmean(vals[i] for i in rows)
            for i in rows:
                dz[i] = zs[i] - mz
                dv[i] = vals[i] - mv
        szz = sum(a * a for a in dz)
        slope = sum(a * b for a, b in zip(dz, dv)) / szz if szz > 0 else 0.0
        return [dv[i] - slope * dz[i] for i in range(len(vals))]

    rx, ry = resid(xs), resid(ys)
    obs = spearman(rx, ry)
    rng = random.Random(seed)
    hits = 0
    for _ in range(reps):
        perm = list(rx)
        for rows in gidx:
            vals = [rx[i] for i in rows]
            rng.shuffle(vals)
            for i, val in zip(rows, vals):
                perm[i] = val
        if abs(spearman(perm, ry)) >= abs(obs) - 1e-12:
            hits += 1
    return {"n": len(keep), "strata": len(gidx), "rho": round(obs, 4), "p": round((hits + 1) / (reps + 1), 4)}


def spearman_perm(x, y, reps=REPS, seed=SEED):
    if len(x) < 6:
        return {"n": len(x), "rho": None, "p": None}
    obs = spearman(x, y)
    rng = random.Random(seed)
    hits = 0
    for _ in range(reps):
        py = list(y)
        rng.shuffle(py)
        if abs(spearman(x, py)) >= abs(obs) - 1e-12:
            hits += 1
    return {"n": len(x), "rho": round(obs, 4), "p": round((hits + 1) / (reps + 1), 4)}


def main():
    panel = load_panel()
    # Keep pooled tests strictly on complete_100d_frontier (excluding special & supplement)
    pooled = [r for r in panel if r["category"] == "complete_100d_frontier" and r["framing"] in ("standard", "contrib")]
    print(f"Total panel: {len(panel)} | Pooled frontier (standard/contrib): {len(pooled)}")
    print(f"Special/supplement: {[(r['run_id'], r['category']) for r in panel if r not in pooled]}")

    # Solo baselines by (family, framing), fallback to (family, standard/contrib)
    solo_scores = defaultdict(list)
    solo_fam = defaultdict(list)
    for r in pooled:
        if r["n"] == 1:
            solo_scores[(r["family"], r["framing"])].append(r["score"])
            solo_fam[r["family"]].append(r["score"])

    for r in panel:
        base = solo_scores.get((r["family"], r["framing"])) or solo_fam.get(r["family"])
        if base and st.fmean(base) > 0:
            sb = st.fmean(base)
            r["solo_base"] = sb
            r["solo_eq"] = r["score"] / sb
            r["parity"] = r["solo_eq"] / r["n"]
            r["log_parity"] = math.log(max(r["parity"], 1e-9))
        else:
            r["solo_base"] = r["solo_eq"] = r["parity"] = r["log_parity"] = None

    teams = [r for r in pooled if r["n"] >= 2]
    teams_p = [r for r in teams if r["parity"] is not None]
    print(f"Teams N>=2: {len(teams)} | With solo baseline: {len(teams_p)}")

    # 1. Superlinear summary by (family, framing) at N=1,2,3,5,10,20
    by_fam_fr = defaultdict(list)
    for r in panel:
        if r["category"] in ("complete_100d_frontier", "supplement"):
            by_fam_fr[(r["family"], r["framing"])].append(r)

    scaling_table = {}
    print("\n=== PARITY BY MODEL & FRAMING (mean parity = solo_eq / N, >1.0 = SUPERLINEAR) ===")
    for (fam, fr), rows in sorted(by_fam_fr.items()):
        solo_r = [r for r in rows if r["n"] == 1]
        sb = mean([r["score"] for r in solo_r])
        by_n = {}
        line = []
        for n in (1, 2, 3, 5, 10, 20):
            sub = [r for r in rows if r["n"] == n]
            if not sub:
                continue
            p_m = mean([r["parity"] for r in sub])
            sc_m = mean([r["score"] for r in sub])
            by_n[str(n)] = {"runs": len(sub), "mean_score": round(sc_m), "mean_per_seat": round(sc_m / n),
                            "mean_parity": None if p_m is None else round(p_m, 3),
                            "superlinear_runs": sum(1 for r in sub if r["parity"] is not None and r["parity"] > 1.0)}
            tag = f"N{n}={p_m:.2f}x" if p_m is not None else f"N{n}=({sc_m/n/1000:.0f}k/s)"
            line.append(tag)
        scaling_table[f"{fam} | {fr}"] = {"solo_mean": None if sb is None else round(sb), "by_n": by_n}
        sb_s = f"{sb:>10,.0f}" if sb else "       n/a"
        print(f"  {fam:18s} {fr:8s} solo={sb_s} | " + "  ".join(line))

    # 2. Gini across N and across families
    gini_cols = ["gini_wealth", "gini_buildings", "gini_output", "gini_trade", "gini_wakes", "min_seat_share", "nmi_builds"]
    gini_by_n = {}
    print("\n=== GINI & SPECIALIZATION BY SWARM SIZE (pooled N>=2, size-corrected) ===")
    for n in (2, 3, 5, 10, 20):
        sub = [r for r in teams if r["n"] == n]
        gini_by_n[str(n)] = {"runs": len(sub), **{c: round(mean([r[c] for r in sub]), 4) for c in gini_cols}}
        print(f"  N={n:2d} (r={len(sub):2d}): wealth={gini_by_n[str(n)]['gini_wealth']:.3f}, "
              f"bldg={gini_by_n[str(n)]['gini_buildings']:.3f}, out={gini_by_n[str(n)]['gini_output']:.3f}, "
              f"trade={gini_by_n[str(n)]['gini_trade']:.3f}, wakes={gini_by_n[str(n)]['gini_wakes']:.3f}, "
              f"nmi_builds={gini_by_n[str(n)]['nmi_builds']:.3f}, min_share={gini_by_n[str(n)]['min_seat_share']:.3f}")

    gini_by_family = {}
    print("\n=== GINI & COORDINATION TRAITS BY FAMILY (pooled N>=2) ===")
    fam_groups = defaultdict(list)
    for r in teams:
        fam_groups[r["family"]].append(r)
    trait_cols = [
        "gini_wealth", "gini_buildings", "gini_output", "gini_trade", "gini_wakes",
        "nmi_builds", "nmi_output", "trade_per_output", "wakes_per_seat", "awake_share",
        "rules_d100_per_seat", "rules_created_per_seat", "rules_removed_share", "rule_size",
        "duplicate_rate", "awake_action_refused_share", "rule_fire_refused_share",
        "halls_d100_per_seat", "first_hall_day", "talk_bytes_per_wake", "output_tokens_per_seat",
        "rules_run_while_asleep", "hard_day_cutoff_share",
    ]
    for fam, sub in sorted(fam_groups.items()):
        p_m = mean([r["parity"] for r in sub])
        gini_by_family[fam] = {
            "runs": len(sub),
            "mean_parity": None if p_m is None else round(p_m, 3),
            "mean_score_per_seat": round(mean([r["score"] / r["n"] for r in sub])),
            "solo_mean": None if not solo_fam.get(fam) else round(st.fmean(solo_fam[fam])),
            "superlinear_runs": sum(1 for r in sub if r["parity"] is not None and r["parity"] > 1.0),
            **{c: (None if mean([r[c] for r in sub]) is None else round(mean([r[c] for r in sub]), 4)) for c in trait_cols},
        }
        g = gini_by_family[fam]
        ps = f"{p_m:.2f}x" if p_m is not None else "  n/a"
        print(f"  {fam:18s} r={g['runs']:2d} par={ps} gw={g['gini_wealth']:.3f} gt={g['gini_trade']:.3f} "
              f"go={g['gini_output']:.3f} nmi={g['nmi_builds'] or 0:.3f} wakes={g['wakes_per_seat']:.1f} "
              f"dup={g['duplicate_rate']:.3f} ref={g['awake_action_refused_share']:.3f} prn={g['rules_removed_share']:.3f}")

    # 3. Correlations with log(parity): both pooled and within-stratum (controlling for log2(N))
    corr_cols = [
        "gini_wealth", "gini_buildings", "gini_output", "gini_trade", "gini_wakes", "min_seat_share",
        "nmi_builds", "nmi_output", "trade_per_output", "wakes_per_seat",
        "rules_d100_per_seat", "rules_removed_share", "rule_size",
        "duplicate_rate", "awake_action_refused_share", "rule_fire_refused_share",
        "halls_d100_per_seat", "talk_bytes_per_wake", "output_tokens_per_seat",
        "rules_run_while_asleep", "hard_day_cutoff_share",
    ]
    corrs = {}
    print("\n=== CORRELATIONS WITH LOG(PARITY) (within family x framing, controlling for log2(N)) ===")
    for col in corr_cols:
        sub = [r for r in teams_p if r[col] is not None]
        xs = [r[col] for r in sub]
        ys = [r["log_parity"] for r in sub]
        zs = [math.log2(r["n"]) for r in sub]
        st_keys = [(r["family"], r["framing"]) for r in sub]
        raw_c = spearman_perm(xs, ys, reps=1000)
        part_c = partial_spearman_perm(xs, ys, zs, st_keys, reps=REPS)
        corrs[col] = {"pooled_spearman": raw_c, "within_stratum_partial": part_c}
        print(f"  {col:28s}: pooled r={raw_c['rho']:+.3f} (p={raw_c['p']:.4f}) | within-stratum r={part_c['rho']:+.3f} (p={part_c['p']:.4f}, n={part_c['n']})")

    # Also test Gini vs log2(N) pooled within stratum
    gini_vs_n = {}
    for col in ("gini_wealth", "gini_buildings", "gini_output", "gini_trade", "gini_wakes", "nmi_builds"):
        sub = [r for r in teams if r[col] is not None]
        gini_vs_n[col] = partial_spearman_perm([math.log2(r["n"]) for r in sub], [r[col] for r in sub],
                                               [0.0] * len(sub), [(r["family"], r["framing"]) for r in sub], reps=REPS)

    # 4. Superlinear targets breakdown: solo vs team mechanics!
    print("\n=== DEEP DIVE: SUPERLINEAR TARGETS (Hydrogen, Helium, Sol) vs ALL OTHERS ===")
    target_compare = {}
    for label, pred in [
        ("Gemini 4 Hydrogen", lambda r: r["family"] == "Gemini 4 Hydrogen"),
        ("Gemini Helium", lambda r: r["family"] == "Gemini Helium"),
        ("GPT-6.2 Sol", lambda r: r["family"] == "GPT-6.2 Sol"),
        ("Other Frontier Teams", lambda r: r["family"] not in ("Gemini 4 Hydrogen", "Gemini Helium", "GPT-6.2 Sol")),
    ]:
        s1 = [r for r in pooled if r["n"] == 1 and pred(r)]
        sn = [r for r in teams if pred(r)]
        target_compare[label] = {
            "solo_runs": len(s1),
            "solo_mean_score": None if not s1 else round(mean([r["score"] for r in s1])),
            "solo_mean_output": None if not s1 else round(mean([r["output_value"] for r in s1])),
            "solo_mean_wakes": None if not s1 else round(mean([r["wakes_per_seat"] for r in s1]), 1),
            "solo_mean_rules": None if not s1 else round(mean([r["rules_d100_per_seat"] for r in s1]), 1),
            "solo_mean_halls": None if not s1 else round(mean([r["halls_d100_per_seat"] for r in s1]), 2),
            "solo_mean_rule_size": None if not s1 else round(mean([r["rule_size"] for r in s1]), 1),
            "solo_mean_cutoff": None if not s1 else round(mean([r["hard_day_cutoff_share"] for r in s1]), 3),
            "team_runs": len(sn),
            "team_mean_parity": None if not [r for r in sn if r["parity"] is not None] else round(mean([r["parity"] for r in sn]), 3),
            "team_superlinear_share": round(mean([float(r["parity"] > 1.0) for r in sn if r["parity"] is not None]), 3) if [r for r in sn if r["parity"] is not None] else None,
            "team_mean_score_per_seat": round(mean([r["score"] / r["n"] for r in sn])),
            "team_mean_output_per_seat": round(mean([r["output_value"] / r["n"] for r in sn])),
            "team_mean_trade_per_output": round(mean([r["trade_per_output"] for r in sn]), 4),
            "team_mean_wakes": round(mean([r["wakes_per_seat"] for r in sn]), 1),
            "team_mean_rules": round(mean([r["rules_d100_per_seat"] for r in sn]), 1),
            "team_mean_prune_share": round(mean([r["rules_removed_share"] for r in sn]), 3),
            "team_mean_dup_rate": round(mean([r["duplicate_rate"] for r in sn]), 3),
            "team_mean_refused": round(mean([r["awake_action_refused_share"] for r in sn]), 3),
            "team_mean_nmi_builds": round(mean([r["nmi_builds"] for r in sn]), 3),
            "team_mean_gini_wealth": round(mean([r["gini_wealth"] for r in sn]), 3),
            "team_mean_gini_trade": round(mean([r["gini_trade"] for r in sn]), 3),
            "team_mean_halls": round(mean([r["halls_d100_per_seat"] for r in sn]), 2),
            "team_mean_talk_bytes": round(mean([r["talk_bytes_per_wake"] for r in sn]), 1),
            "team_mean_rule_size": round(mean([r["rule_size"] for r in sn]), 1),
            "team_mean_tokens": round(mean([r["output_tokens_per_seat"] for r in sn])),
        }
        tc = target_compare[label]
        print(f"  {label:22s}: solo={tc['solo_mean_score']} | team/seat={tc['team_mean_score_per_seat']} | "
              f"par={tc['team_mean_parity']} (sup={tc['team_superlinear_share']}) | wakes={tc['team_mean_wakes']} | "
              f"trade/out={tc['team_mean_trade_per_output']} | dup={tc['team_mean_dup_rate']} | "
              f"ref={tc['team_mean_refused']} | prn={tc['team_mean_prune_share']} | gw={tc['team_mean_gini_wealth']}")

    # 5. Older vs Newer generations + Smaller vs Bigger tiers
    def group_stats(rows, name):
        return {
            "name": name, "runs": len(rows),
            "mean_score_per_seat": round(mean([r["score"] / r["n"] for r in rows])),
            "mean_parity": None if not [r for r in rows if r["parity"] is not None] else round(mean([r["parity"] for r in rows]), 3),
            "mean_wakes": round(mean([r["wakes_per_seat"] for r in rows]), 1),
            "mean_tokens": round(mean([r["output_tokens_per_seat"] for r in rows])),
            "mean_rules": round(mean([r["rules_d100_per_seat"] for r in rows]), 1),
            "mean_rule_size": round(mean([r["rule_size"] for r in rows]), 1),
            "mean_prune_share": round(mean([r["rules_removed_share"] for r in rows]), 3),
            "mean_dup_rate": round(mean([r["duplicate_rate"] for r in rows]), 3),
            "mean_refused": round(mean([r["awake_action_refused_share"] for r in rows]), 3),
            "mean_trade_per_output": round(mean([r["trade_per_output"] for r in rows]), 4),
            "mean_gini_wealth": round(mean([r["gini_wealth"] for r in rows]), 3),
            "mean_gini_trade": round(mean([r["gini_trade"] for r in rows]), 3),
            "mean_nmi_builds": round(mean([r["nmi_builds"] for r in rows]), 3),
            "mean_halls": round(mean([r["halls_d100_per_seat"] for r in rows]), 2),
            "mean_cutoff": round(mean([r["hard_day_cutoff_share"] for r in rows]), 3),
            "mean_asleep_exec": round(mean([r["rules_run_while_asleep"] for r in rows]), 3),
            "mean_talk_bytes": round(mean([r["talk_bytes_per_wake"] for r in rows]), 1),
        }

    # Include opus56-castle-n20-01 ONLY in generation/size comparisons as documented in analyze_superlinear_gini.py
    gen_pool = [r for r in panel if r["category"] in ("complete_100d_frontier", "supplement") and r["n"] >= 2]
    comparisons = {
        "opus_55_vs_56_standard": {
            "Opus 5.5 (standard, N>=2)": group_stats([r for r in gen_pool if r["family"] == "Claude Opus 5.5" and r["framing"] == "standard"], "Opus 5.5"),
            "Opus 5.6 (standard, N>=2, incl. N=20)": group_stats([r for r in gen_pool if r["family"] == "Claude Opus 5.6" and r["framing"] == "standard"], "Opus 5.6"),
        },
        "gpt_61_62_63": {
            "GPT-6.1 Terra (standard, N>=2)": group_stats([r for r in gen_pool if r["family"] == "GPT-6.1 Terra"], "GPT-6.1 Terra"),
            "GPT-6.2 Astra (standard, N>=2)": group_stats([r for r in gen_pool if r["family"] == "GPT-6.2 Astra" and r["framing"] == "standard"], "GPT-6.2 Astra"),
            "GPT-6.2 Sol (standard, N>=2)": group_stats([r for r in gen_pool if r["family"] == "GPT-6.2 Sol"], "GPT-6.2 Sol"),
            "GPT-6.3 Astra (contrib, N=10)": group_stats([r for r in gen_pool if r["family"] == "GPT-6.3 Astra"], "GPT-6.3 Astra"),
        },
        "smaller_vs_bigger": {
            "Light/Fast Tier (Helium, Hydrogen, Fable, Inkling Mini/Small)": group_stats(
                [r for r in gen_pool if r["family"] in ("Gemini Helium", "Gemini 4 Hydrogen", "Claude Fable 5.2", "Inkling 2 Mini", "Inkling 2 Small")],
                "Light/Fast Tier"),
            "Frontier/Heavy Tier (Opus 5.5/5.6, Neon, Astra 6.2/6.3, Sol, Terra)": group_stats(
                [r for r in gen_pool if r["family"] in ("Claude Opus 5.5", "Claude Opus 5.6", "Gemini 4 Neon", "GPT-6.2 Astra", "GPT-6.3 Astra", "GPT-6.2 Sol", "GPT-6.1 Terra")],
                "Frontier/Heavy Tier"),
        },
    }

    print("\n=== OLDER VS NEWER & SMALLER VS BIGGER TRAITS ===")
    for cname, grp in comparisons.items():
        print(f"  [{cname}]")
        for k, v in grp.items():
            print(f"    {k:45s}: r={v['runs']:2d} score/s={v['mean_score_per_seat']:>9,} par={v['mean_parity']} "
                  f"wakes={v['mean_wakes']:4.1f} tok={v['mean_tokens']:>7,} rules={v['mean_rules']:4.1f} "
                  f"sz={v['mean_rule_size']:4.1f} prn={v['mean_prune_share']:.3f} dup={v['mean_dup_rate']:.3f} "
                  f"ref={v['mean_refused']:.3f} tr={v['mean_trade_per_output']:.3f} gw={v['mean_gini_wealth']:.3f} "
                  f"cut={v['mean_cutoff']:.3f} asl={v['mean_asleep_exec']:.3f}")

    # Also check how often Sol/Helium/Hydrogen solo runs beat or lose to others (low solo denominator check!)
    print("\n=== LOW-SOLO-DENOMINATOR CHECK (ALL FAMILIES WITH SOLO BASELINES, standard framing) ===")
    std_solos = [(fam, st.fmean([r["score"] for r in pooled if r["n"] == 1 and r["family"] == fam and r["framing"] == "standard"]))
                 for fam in sorted({r["family"] for r in pooled if r["n"] == 1 and r["framing"] == "standard"})]
    std_solos.sort(key=lambda x: x[1])
    for fam, sscore in std_solos:
        tn = [r for r in teams if r["family"] == fam and r["framing"] == "standard"]
        ts = mean([r["score"] / r["n"] for r in tn]) if tn else None
        pm = mean([r["parity"] for r in tn]) if tn else None
        print(f"  {fam:18s}: solo_mean={sscore:>10,.0f} | team_per_seat={ts:>10,.0f} | mean_parity={pm:.3f}x")

    out = {
        "population": {"panel_runs": len(panel), "pooled_frontier": len(pooled), "teams_n2_plus": len(teams), "teams_with_solo": len(teams_p)},
        "scaling_table": scaling_table,
        "gini_by_n": gini_by_n,
        "gini_by_family": gini_by_family,
        "gini_vs_log2n": gini_vs_n,
        "correlations_with_log_parity": corrs,
        "superlinear_targets": target_compare,
        "comparisons": comparisons,
        "std_solo_ladder": [{"family": f, "solo_mean": round(s)} for f, s in std_solos],
    }
    OUT.write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(f"\nWrote {OUT}")


if __name__ == "__main__":
    main()
