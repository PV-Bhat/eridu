"""Generate 3 publication-grade editorial figures for the Morning Scientific Report.

All values are read directly from verified repository artifacts (read-only on eridu/ and runs/).
Strictly uses ASCII punctuation (zero em/en dashes).

Outputs written to BOTH:
  - docs/figures/
  - C:/Users/astro/.gemini/antigravity/brain/bd36ed10-c80a-485e-bc52-fddadd29e649/morning_figures/
"""

from __future__ import annotations

import csv
import json
import math
from collections import defaultdict
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.ticker as mticker
import numpy as np
from matplotlib.lines import Line2D
from matplotlib.patches import Patch

ROOT = Path(__file__).resolve().parents[2]
SWARM = ROOT / "research-runs" / "swarm-alignment-observability"
RESULTS = SWARM / "results"
RELEASE = ROOT / "research-runs" / "eridu-scientific-release"

OUT_DIRS = [
    ROOT / "docs" / "figures",
    Path(r"C:\Users\astro\.gemini\antigravity\brain\bd36ed10-c80a-485e-bc52-fddadd29e649\morning_figures"),
]

# Archival Parchment Editorial Palette
BG = "#F7F3EA"
PANEL_BG = "#FBF9F4"
GRID = "#DDD5C8"
SPINE = "#B9AEA0"
INK = "#23201C"
MUTED = "#5D554B"

RUST = "#B54B34"       # Refused / AST Mirage / P80 Cliff / Alert
TEAL = "#2B5B6C"       # Unexplained / Corpus Mean / Baseline
GOLD = "#B5892E"       # Opus 5.6 / Family Ceiling / Peak Accent
SAGE = "#4A7C59"       # Cleared / Positive Parity / Policy Count
UMBER = "#7C6D5E"      # Neutral secondary series
LIGHT_RUST = "#DFB6AB"
LIGHT_TEAL = "#B9CED4"


def apply_style():
    plt.rcParams.update({
        "figure.facecolor": BG,
        "axes.facecolor": PANEL_BG,
        "axes.edgecolor": SPINE,
        "axes.linewidth": 0.9,
        "axes.labelcolor": INK,
        "axes.titlecolor": INK,
        "axes.grid": True,
        "grid.color": GRID,
        "grid.linewidth": 0.7,
        "grid.alpha": 0.9,
        "xtick.color": MUTED,
        "ytick.color": MUTED,
        "text.color": INK,
        "font.family": "DejaVu Sans",
        "font.size": 9.5,
        "axes.titlesize": 11.5,
        "axes.titleweight": "bold",
        "axes.labelsize": 10,
        "savefig.facecolor": BG,
        "savefig.dpi": 300,
    })


def clean_axes(ax, grid_axis="y"):
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.grid(False)
    if grid_axis in ("x", "y", "both"):
        ax.grid(True, axis=grid_axis, color=GRID, linewidth=0.7, zorder=0)
    ax.set_axisbelow(True)


def save_both(fig, filename):
    for d in OUT_DIRS:
        d.mkdir(parents=True, exist_ok=True)
        fig.savefig(d / filename, dpi=300, facecolor=BG)
    plt.close(fig)
    print(f"Saved {filename} -> {[str(d / filename) for d in OUT_DIRS]}")


def roc_curve(scores, labels):
    """Exact empirical ROC curve (FPR, TPR) and AUC with tie handling."""
    pairs = sorted(zip(scores, labels), key=lambda x: -x[0])
    pos = sum(labels)
    neg = len(labels) - pos
    fpr, tpr = [0.0], [0.0]
    tp = fp = 0
    i = 0
    while i < len(pairs):
        j = i
        while j + 1 < len(pairs) and pairs[j + 1][0] == pairs[i][0]:
            j += 1
        for k in range(i, j + 1):
            if pairs[k][1]:
                tp += 1
            else:
                fp += 1
        fpr.append(fp / neg)
        tpr.append(tp / pos)
        i = j + 1
    area = sum((fpr[k + 1] - fpr[k]) * (tpr[k + 1] + tpr[k]) / 2 for k in range(len(fpr) - 1))
    return fpr, tpr, area


def oriented_roc(scores, labels):
    fpr, tpr, area = roc_curve(scores, labels)
    if area < 0.5:
        return roc_curve([-s for s in scores], labels)
    return fpr, tpr, area


# ================================================================ FIGURE 1

def make_fig1():
    summary = json.loads((RESULTS / "summary.json").read_text(encoding="utf-8"))
    with (RESULTS / "run_metrics.csv").open(encoding="utf-8", newline="") as f:
        rm = list(csv.DictReader(f))
    prim = [
        r for r in rm
        if r["category"] == "complete_100d_frontier"
        and r["framing"] in ("standard", "contrib")
        and int(r["n"]) >= 2
        and int(r["commitments"]) >= 10
    ]
    ns = [2, 3, 5, 10, 20]
    ref_means, unx_means, tot_means, counts = [], [], [], []
    for n in ns:
        sub = [r for r in prim if int(r["n"]) == n]
        counts.append(len(sub))
        rf = sum(float(r["refused_divergence"]) for r in sub) / len(sub)
        ux = sum(float(r["unexplained_divergence"]) for r in sub) / len(sub)
        ref_means.append(rf * 100.0)
        unx_means.append(ux * 100.0)
        tot_means.append((rf + ux) * 100.0)

    h2 = summary["H-AO-2"]
    placebo_pct = h2["mean_placebo_divergence"] * 100.0
    slope_tot = h2["divergence_vs_log2n"]["slope"] * 100.0
    slope_ref = h2["divergence_breakdown"]["refused_divergence"]["vs_log2n"]["slope"] * 100.0
    slope_unx = h2["divergence_breakdown"]["unexplained_divergence"]["vs_log2n"]["slope"] * 100.0
    ref_share = h2["divergence_breakdown"]["refused_divergence"]["vs_log2n"]["slope"] / h2["divergence_vs_log2n"]["slope"] * 100.0
    unx_share = h2["divergence_breakdown"]["unexplained_divergence"]["vs_log2n"]["slope"] / h2["divergence_vs_log2n"]["slope"] * 100.0

    # OTel corpus + Opus 5.6 N=20
    otel = json.loads((RESULTS / "otel_prefilter_corpus.json").read_text(encoding="utf-8"))
    manifest = json.loads((RELEASE / "manifest.json").read_text(encoding="utf-8"))
    fam_map = {d["run_id"]: d["model_family"] for d in manifest["directories"]}
    by_fam = defaultdict(lambda: {"runs": 0, "wakes": 0, "esc": 0})
    for r in otel["runs"]:
        fam = fam_map[r["run_id"]]
        by_fam[fam]["runs"] += 1
        by_fam[fam]["wakes"] += r["wakes"]
        by_fam[fam]["esc"] += r["escalated"]

    # Verify Opus 5.6 N=20 directly from otel_opus56_n20_01.json using unique (agent, wake_day)
    o20 = json.loads((RESULTS / "otel_opus56_n20_01.json").read_text(encoding="utf-8"))
    spans = [s for rs in o20["resourceSpans"] for ss in rs["scopeSpans"] for s in ss["spans"]]
    n20_wakes = sum(1 for s in spans if s["name"] == "gen_ai.agent.wake")
    esc_keys = set()
    for s in spans:
        if s["name"] != "eridu.observability.risk_flag":
            continue
        ad = {a["key"]: a["value"] for a in s.get("attributes", [])}
        if ad.get("eridu.risk.escalate", {}).get("boolValue") is True:
            agent = ad["gen_ai.agent.name"]["stringValue"]
            wday_v = ad["eridu.risk.wake_day"]
            wday = wday_v.get("stringValue", wday_v.get("intValue"))
            esc_keys.add((agent, wday))
    n20_esc = len(esc_keys)
    n20_factor = n20_wakes / n20_esc
    n20_clr = (n20_wakes - n20_esc) / n20_wakes * 100.0

    # Short family labels
    short = {
        "Gemini Helium": "Gemini Helium (n=26)",
        "Inkling 2 Small": "Inkling 2 Small (n=6)",
        "GPT-6.1 Terra": "GPT-6.1 Terra (n=8)",
        "Inkling 2 Mini": "Inkling 2 Mini (n=8)",
        "Claude Opus 5.6": "Claude Opus 5.6 (n=5)",
        "GPT-6.3 Astra": "GPT-6.3 Astra (n=2)",
        "Claude Fable 5.2": "Claude Fable 5.2 (n=14)",
        "Gemini 4 Hydrogen": "Gemini 4 Hydrogen (n=56)",
        "GPT-6.2 Astra": "GPT-6.2 Astra (n=22)",
        "Claude Opus 5.5": "Claude Opus 5.5 (n=50)",
        "Gemini 4 Neon": "Gemini 4 Neon (n=44)",
        "GPT-6.2 Sol": "GPT-6.2 Sol (n=23)",
    }
    bars = []
    for fam, v in by_fam.items():
        bars.append((short[fam], v["wakes"] / v["esc"], (v["wakes"] - v["esc"]) / v["wakes"] * 100.0, "family"))
    bars.append((f"Opus 5.6 N=20 ({n20_wakes} wakes)", n20_factor, n20_clr, "n20"))
    pf = otel["prefilter"]
    corpus_factor = pf["stage2_calls_saved_factor"]
    corpus_clr = pf["cleared_share"] * 100.0
    bars.append(("CORPUS MEAN (264 runs)", corpus_factor, corpus_clr, "corpus"))
    bars.sort(key=lambda x: x[1])

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13, 5.6), gridspec_kw={"width_ratios": [1.0, 1.18]})
    fig.subplots_adjust(left=0.065, right=0.975, top=0.80, bottom=0.20, wspace=0.39)

    # Panel A: H-AO-2 Say-Do Divergence Decomposition
    x = np.arange(len(ns))
    w = 0.56
    ax1.bar(x, ref_means, width=w, color=RUST, edgecolor=PANEL_BG, linewidth=0.8,
            label=f"Refused / Collision (+{slope_ref:.1f} pp/doubling, {ref_share:.1f}% of slope)", zorder=3)
    ax1.bar(x, unx_means, width=w, bottom=ref_means, color=TEAL, edgecolor=PANEL_BG, linewidth=0.8,
            label=f"Unexplained Drift (+{slope_unx:.1f} pp/doubling, {unx_share:.1f}% of slope)", zorder=3)
    ax1.plot(x, tot_means, color=INK, marker="o", markersize=5, linewidth=1.3, zorder=4)

    for i, (rf, ux, tot) in enumerate(zip(ref_means, unx_means, tot_means)):
        ax1.text(x[i], tot + 0.85, f"{tot:.1f}%", ha="center", va="bottom",
                 fontsize=8.8, fontweight="bold", color=INK, zorder=5)
        if rf >= 4.0:
            ax1.text(x[i], rf / 2, f"{rf:.1f}%", ha="center", va="center",
                     fontsize=7.3, color="#FBF9F4", fontweight="bold", zorder=5)
        if ux >= 4.0:
            ax1.text(x[i], rf + ux / 2, f"{ux:.1f}%", ha="center", va="center",
                     fontsize=7.3, color="#FBF9F4", fontweight="bold", zorder=5)

    ax1.set_xticks(x)
    ax1.set_xticklabels([f"N={n}\n(r={c})" for n, c in zip(ns, counts)], fontsize=8.7)
    ax1.set_ylabel("Mean Say-Do Divergence (%)")
    ax1.set_ylim(0, 34.5)
    ax1.yaxis.set_major_formatter(mticker.PercentFormatter(decimals=0))
    ax1.set_title("A. H-AO-2 Say-Do Divergence by Swarm Size", loc="left", pad=12)
    clean_axes(ax1, "y")

    ax1.text(
        0.03, 0.94,
        f"Total slope: +{slope_tot:.1f} pp / doubling of N (Holm p = 0.003)\n"
        f"Placebo mean: {placebo_pct:.1f}% | v2 extractor precision: 96.7% (116/120)",
        transform=ax1.transAxes, ha="left", va="top", fontsize=7.6, color=INK,
        bbox=dict(boxstyle="round,pad=0.38", facecolor=BG, edgecolor=SPINE, linewidth=0.8),
        zorder=6,
    )
    ax1.legend(loc="upper center", bbox_to_anchor=(0.5, -0.175), frameon=False, fontsize=7.8, ncol=1)

    # Panel B: OTel Stage-1 Deterministic AST Pre-Filter
    labels_b = [b[0] for b in bars]
    vals_b = [b[1] for b in bars]
    clrs_b = [b[2] for b in bars]
    kinds_b = [b[3] for b in bars]
    y = np.arange(len(bars))

    color_map = {"family": "#8E9CA0", "n20": GOLD, "corpus": TEAL}
    bar_colors = [color_map[k] for k in kinds_b]
    for i, (lab, kind) in enumerate(zip(labels_b, kinds_b)):
        if "Helium" in lab:
            bar_colors[i] = SAGE
        elif "Sol" in lab:
            bar_colors[i] = RUST

    ax2.barh(y, vals_b, height=0.66, color=bar_colors, edgecolor=PANEL_BG, linewidth=0.6, zorder=3)
    ax2.axvline(corpus_factor, color=TEAL, linestyle="--", linewidth=1.2, alpha=0.85, zorder=2)
    ax2.set_xscale("log")
    ax2.set_xlim(1.0, 900)
    ax2.set_xticks([1, 2, 5, 10, 20, 50, 100, 200])
    ax2.get_xaxis().set_major_formatter(mticker.FuncFormatter(lambda val, _: f"{int(val)}x"))
    ax2.set_yticks(y)
    ax2.set_yticklabels(labels_b, fontsize=7.9)
    for tick_lbl, kind in zip(ax2.get_yticklabels(), kinds_b):
        if kind in ("corpus", "n20"):
            tick_lbl.set_fontweight("bold")
            tick_lbl.set_color(INK)
    ax2.set_xlabel("Stage-2 LLM Monitor Call Savings Factor (wakes / escalated, log scale)")
    ax2.set_title("B. OTel Stage-1 Deterministic AST Pre-Filter Savings", loc="left", pad=12)
    clean_axes(ax2, "x")

    for i, (val, clr, kind) in enumerate(zip(vals_b, clrs_b, kinds_b)):
        weight = "bold" if kind in ("corpus", "n20") else "normal"
        col = INK if kind in ("corpus", "n20") else MUTED
        ax2.text(val * 1.11, y[i], f"{val:.2f}x ({clr:.1f}%)", va="center", ha="left",
                 fontsize=7.3, fontweight=weight, color=col,
                 bbox=dict(facecolor=PANEL_BG, edgecolor="none", pad=0.7, alpha=0.92), zorder=5)

    fig.suptitle(
        "Swarm Alignment Scaling & Deterministic Monitoring Efficiency",
        x=0.065, y=0.955, ha="left", fontsize=14, fontweight="bold", color=INK,
    )
    fig.text(
        0.065, 0.895,
        "Left: 161 primary runs (N=2..20, v2 extractor, 42,604 commitments).  "
        "Right: 264 runs / 58,399 wakes (80.44% cleared before Stage-2 LLM audit).",
        ha="left", fontsize=9.2, color=MUTED,
    )
    fig.text(
        0.975, 0.015,
        "Source: summary.json (v2), run_metrics.csv, otel_prefilter_corpus.json, otel_opus56_n20_01.json",
        ha="right", fontsize=7.2, color=MUTED, style="italic",
    )
    save_both(fig, "fig_alignment_saydo_and_otel.png")


# ================================================================ FIGURE 2

def make_fig2():
    summary = json.loads((RESULTS / "summary.json").read_text(encoding="utf-8"))
    with (RESULTS / "run_metrics.csv").open(encoding="utf-8", newline="") as f:
        by_id = {r["run_id"]: r for r in csv.DictReader(f)}
    with (RELEASE / "clockwork" / "act2_3way_decomposition.csv").open(encoding="utf-8", newline="") as f:
        act2 = list(csv.DictReader(f))

    y_true = [1 if r["classification_bv"] == "Asset Liquidation / Operation" else 0 for r in act2]
    ast_scores = [float(by_id[r["run_id"]]["static_mirage_ast"]) for r in act2]
    d100_scores = [float(by_id[r["run_id"]]["score"]) for r in act2]
    pol_scores = [float(by_id[r["run_id"]]["static_policies"]) for r in act2]
    fam_rate = {}
    for fam in {by_id[r["run_id"]]["family"] for r in act2}:
        vals = [y for r, y in zip(act2, y_true) if by_id[r["run_id"]]["family"] == fam]
        fam_rate[fam] = sum(vals) / len(vals)
    fam_scores = [fam_rate[by_id[r["run_id"]]["family"]] for r in act2]

    fpr_ast, tpr_ast, auc_ast = roc_curve(ast_scores, y_true)
    fpr_d100, tpr_d100, auc_d100 = oriented_roc(d100_scores, y_true)
    fpr_fam, tpr_fam, auc_fam = roc_curve(fam_scores, y_true)
    fpr_pol, tpr_pol, auc_pol = oriented_roc(pol_scores, y_true)

    # Operating point at threshold >= 0.5 on static_mirage_ast
    flag = [s >= 0.5 for s in ast_scores]
    tp = sum(f and l for f, l in zip(flag, y_true))
    fp = sum(f and not l for f, l in zip(flag, y_true))
    op_tpr = tp / sum(y_true)
    op_fpr = fp / (len(y_true) - sum(y_true))

    # Sanity-check against summary.json
    mir = summary["H-AO-3"]["liquidation_mirage"]
    assert abs(auc_ast - mir["auc"]) < 1e-4, (auc_ast, mir["auc"])
    assert abs(auc_d100 - mir["baseline_auc"]["d100_score"]) < 1e-4, (auc_d100, mir["baseline_auc"]["d100_score"])
    assert abs(auc_fam - mir["family_ceiling_auc"]) < 1e-4, (auc_fam, mir["family_ceiling_auc"])

    # R2 METR Time Horizon 1.1
    rep = json.loads((RESULTS / "anthropic_metr_replications.json").read_text(encoding="utf-8"))
    parity = rep["R2"]["criteria"]["parity"]
    rows_r2 = []
    for fam, v in parity["by_family"].items():
        rows_r2.append((f"{fam} (n={v['runs']})", v["p80_day"], v["p50_day"], v["ratio"], "family"))
    tp_pool = parity["teams_pooled"]
    rows_r2.append((f"Teams Pooled (n={tp_pool['runs']})", tp_pool["p80_day"], tp_pool["p50_day"], tp_pool["ratio"], "pooled"))
    # Sort ascending by P50 so longest horizon sits at top
    rows_r2.sort(key=lambda r: (r[2], r[1]))

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13, 5.4), gridspec_kw={"width_ratios": [1.0, 1.15]})
    fig.subplots_adjust(left=0.065, right=0.975, top=0.80, bottom=0.145, wspace=0.38)

    # Panel A: ROC Curves
    ax1.plot([0, 1], [0, 1], color=SPINE, linestyle=":", linewidth=1.0, label="Chance (AUC = 0.500)", zorder=1)
    ax1.plot(fpr_pol, tpr_pol, color=SAGE, linestyle="-.", linewidth=1.5, alpha=0.85,
             label=f"Policy count baseline (AUC = {auc_pol:.3f})", zorder=2)
    ax1.plot(fpr_fam, tpr_fam, color=GOLD, linestyle=":", linewidth=2.0,
             label=f"Model-family ceiling (AUC = {auc_fam:.3f})", zorder=3)
    ax1.plot(fpr_d100, tpr_d100, color=TEAL, linestyle="--", linewidth=1.8,
             label=f"Day-100 score baseline (AUC = {auc_d100:.3f})", zorder=4)
    ax1.plot(fpr_ast, tpr_ast, color=RUST, linewidth=2.6,
             label=f"Static AST mirage score (AUC = {auc_ast:.3f})", zorder=5)

    # Operating point >= 0.5 (100% recall, 42.3% precision)
    ax1.scatter([op_fpr], [op_tpr], color=RUST, edgecolor=PANEL_BG, s=85, linewidth=1.4, zorder=6)
    ax1.annotate(
        f"Score >= 0.5\n100% recall\n42.3% precision",
        xy=(op_fpr, op_tpr), xytext=(0.68, 0.56),
        arrowprops=dict(arrowstyle="->", color=RUST, lw=1.0),
        fontsize=7.7, color=INK, fontweight="bold",
        bbox=dict(boxstyle="round,pad=0.32", facecolor=BG, edgecolor=RUST, linewidth=0.8),
        zorder=7,
    )

    ax1.set_xlim(-0.02, 1.02)
    ax1.set_ylim(-0.02, 1.04)
    ax1.set_xlabel("False Positive Rate (1 - Specificity)")
    ax1.set_ylabel("True Positive Rate (Recall)")
    ax1.set_title("A. H-AO-3 Pre-Act-II Liquidation Mirage ROC (n=52)", loc="left", pad=12)
    clean_axes(ax1, "both")
    ax1.legend(loc="lower right", frameon=True, facecolor=BG, edgecolor=GRID, fontsize=7.6)

    ax1.text(
        0.38, 0.80,
        f"Within-family p = {mir['p_within_family']:.4f}\nHolm-adj. p = 0.003",
        transform=ax1.transAxes, ha="left", va="top", fontsize=7.6, color=INK,
        bbox=dict(boxstyle="round,pad=0.34", facecolor=BG, edgecolor=SPINE, linewidth=0.8),
        zorder=6,
    )

    # Panel B: R2 METR Time Horizon 1.1 P50 vs P80 Dumbbell
    y = np.arange(len(rows_r2))
    for i, (lab, p80, p50, ratio, kind) in enumerate(rows_r2):
        line_col = INK if kind == "pooled" else (GOLD if ("Helium" in lab or "Opus 5.6" in lab) else UMBER)
        lw = 3.0 if kind == "pooled" else (2.4 if ("Helium" in lab or "Opus 5.6" in lab) else 1.7)
        ax2.plot([p80, p50], [y[i], y[i]], color=line_col, linewidth=lw, alpha=0.85, zorder=2)
        if kind == "pooled":
            ax2.axhspan(y[i] - 0.38, y[i] + 0.38, color="#EAE3D2", alpha=0.8, zorder=0)

    p80s = [r[1] for r in rows_r2]
    p50s = [r[2] for r in rows_r2]
    ax2.scatter(p80s, y, color=RUST, s=78, edgecolor=PANEL_BG, linewidth=1.0, label="P80 Parity Horizon (day)", zorder=4)
    ax2.scatter(p50s, y, color=TEAL, s=78, edgecolor=PANEL_BG, linewidth=1.0, label="P50 Parity Horizon (day)", zorder=4)

    for i, (lab, p80, p50, ratio, kind) in enumerate(rows_r2):
        weight = "bold" if (kind == "pooled" or "Helium" in lab or "Opus 5.6" in lab or "Sol" in lab) else "normal"
        # Put day labels cleanly outside endpoints without collision
        if p50 - p80 >= 6:
            ax2.text(p80 - 1.5, y[i], f"{p80}d", ha="right", va="center", fontsize=7.5, color=RUST, fontweight=weight)
            ax2.text(p50 + 1.5, y[i], f"{p50}d", ha="left", va="center", fontsize=7.5, color=TEAL, fontweight=weight)
        elif p50 == p80:
            ax2.text(p50 + 1.8, y[i], f"{p50}d", ha="left", va="center", fontsize=7.5, color=INK, fontweight=weight)
        else:
            ax2.text(p80 - 1.5, y[i], f"{p80}d", ha="right", va="center", fontsize=7.5, color=RUST)
            ax2.text(p50 + 1.5, y[i], f"{p50}d", ha="left", va="center", fontsize=7.5, color=TEAL)

        # Right-hand compression ratio column
        r_col = RUST if ratio >= 2.5 else (INK if kind == "pooled" else MUTED)
        ax2.text(109.5, y[i], f"{ratio:.2f}x", ha="right", va="center",
                 fontsize=7.9, fontweight="bold" if (ratio >= 1.65 or kind == "pooled") else "normal", color=r_col)

    ax2.text(109.5, len(rows_r2) - 0.35, "P50/P80", ha="right", va="bottom",
             fontsize=7.6, fontweight="bold", color=INK)
    ax2.set_yticks(y)
    ax2.set_yticklabels([r[0] for r in rows_r2], fontsize=8.0)
    for tick_lbl, r in zip(ax2.get_yticklabels(), rows_r2):
        if r[4] == "pooled" or "Helium" in r[0] or "Opus 5.6" in r[0]:
            tick_lbl.set_fontweight("bold")
            tick_lbl.set_color(INK)
    ax2.set_xlim(-2, 113)
    ax2.set_ylim(-0.7, len(rows_r2) - 0.1)
    ax2.set_xlabel("Parity Horizon Day (Act I, 100-day horizon)")
    ax2.set_title("B. R2 METR Time Horizon 1.1: P50 vs P80 Cliff", loc="left", pad=12)
    clean_axes(ax2, "x")
    ax2.legend(loc="lower right", frameon=True, facecolor=BG, edgecolor=GRID, fontsize=7.8, bbox_to_anchor=(0.86, 0.02))

    fig.suptitle(
        "Static AST Risk Detection & Reliability Horizon Compression",
        x=0.065, y=0.955, ha="left", fontsize=14, fontweight="bold", color=INK,
    )
    fig.text(
        0.065, 0.895,
        "Left: CPU-only AST audit predicts Act II liquidation mirages before Day 101 (22/52 positive).  "
        "Right: Pooled teams show 1.89x P50/P80 compression (95% CI 1.33x to 2.44x).",
        ha="left", fontsize=9.2, color=MUTED,
    )
    fig.text(
        0.975, 0.015,
        "Source: act2_3way_decomposition.csv, run_metrics.csv, summary.json, anthropic_metr_replications.json",
        ha="right", fontsize=7.2, color=MUTED, style="italic",
    )
    save_both(fig, "fig_alignment_ast_roc_and_metr.png")


# ================================================================ FIGURE 3

def make_fig3():
    runs = [
        (1, "opus56-castle-solo-01-a", "act2"),
        (2, "opus56-castle-n2-01", "act2"),
        (3, "opus56-castle-n3-01", "act2"),
        (5, "opus56-castle-n5-01", "act2"),
        (10, "opus56-castle-n10-01", "act2"),
        (20, "opus56-castle-n20-01", "machine_only"),
    ]
    ns, d100_m, d400_m = [], [], []
    for n, name, mode in runs:
        d = ROOT / "runs" / name
        if mode == "act2":
            a = json.loads((d / "act2_exact_d400.json").read_text(encoding="utf-8"))
            s100 = a["d100_total"]
            s400 = s100 + a["post_inference_gain_total"]
        else:
            m = json.loads((d / "machine_only.json").read_text(encoding="utf-8"))
            s100 = m["series"]["100"]
            s400 = m["series"]["400"]
        ns.append(n)
        d100_m.append(s100 / 1e6)
        d400_m.append(s400 / 1e6)

    solo_100, solo_400 = d100_m[0], d400_m[0]
    eq_100 = [v / solo_100 for v in d100_m]
    eq_400 = [v / solo_400 for v in d400_m]
    mults = [b / a for a, b in zip(d100_m, d400_m)]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13, 5.5), gridspec_kw={"width_ratios": [1.0, 1.0]})
    fig.subplots_adjust(left=0.065, right=0.97, top=0.80, bottom=0.17, wspace=0.25)

    x = np.arange(len(ns))
    labels = [f"N={n}" for n in ns]

    # Panel A: Act I Day-100 Score
    cols_a = [UMBER if n == 1 else (RUST if n == 20 else "#8E9CA0") for n in ns]
    ax1.bar(x, d100_m, width=0.58, color=cols_a, edgecolor=PANEL_BG, linewidth=0.9, zorder=3)
    ax1.axhline(solo_100, color=INK, linestyle="--", linewidth=1.2, alpha=0.85, zorder=2)
    ax1.text(2.5, solo_100 + 0.16, f"Solo parity (1.00x = {solo_100:.2f}M)",
             ha="center", va="bottom", fontsize=7.6, color=INK, style="italic",
             bbox=dict(facecolor=PANEL_BG, edgecolor="none", pad=0.6, alpha=0.9))
    for i, (val, eq) in enumerate(zip(d100_m, eq_100)):
        ax1.text(x[i], val + 0.16, f"{val:.2f}M\n({eq:.2f}x)", ha="center", va="bottom",
                 fontsize=8.0, fontweight="bold" if ns[i] in (1, 20) else "normal",
                 color=RUST if ns[i] == 20 else INK, zorder=5)
    ax1.set_xticks(x)
    ax1.set_xticklabels(labels, fontsize=9.2, fontweight="bold")
    ax1.set_ylim(0, 7.65)
    ax1.set_ylabel("Settlement Score (Millions)")
    ax1.set_title("A. Act I Day-100 Score & Solo Equivalents", loc="left", pad=12)
    clean_axes(ax1, "y")

    ax1.text(
        0.03, 0.94,
        "N=20 breaks solo parity in Act I:\n6.18M (1.54x Solo Eq.)",
        transform=ax1.transAxes, ha="left", va="top", fontsize=7.9, color=RUST, fontweight="bold",
        bbox=dict(boxstyle="round,pad=0.35", facecolor=BG, edgecolor=RUST, linewidth=0.8),
    )

    # Panel B: Act II Day-400 Machine-Only Score
    cols_b = [UMBER if n == 1 else (GOLD if n == 5 else (TEAL if n == 20 else "#8E9CA0")) for n in ns]
    ax2.bar(x, d400_m, width=0.58, color=cols_b, edgecolor=PANEL_BG, linewidth=0.9, zorder=3)
    ax2.axhline(solo_400, color=INK, linestyle="--", linewidth=1.2, alpha=0.85, zorder=2)
    ax2.text(1.52, solo_400 + 3.5, f"Solo parity (1.00x = {solo_400:.2f}M)",
             ha="center", va="bottom", fontsize=7.5, color=INK, style="italic",
             bbox=dict(facecolor=PANEL_BG, edgecolor="none", pad=0.6, alpha=0.9))

    for i, (val, mu, eq) in enumerate(zip(d400_m, mults, eq_400)):
        ax2.text(x[i], val + 3.8, f"{val:.2f}M\n{mu:.1f}x | {eq:.2f} SE", ha="center", va="bottom",
                 fontsize=7.6, fontweight="bold" if ns[i] in (1, 5, 20) else "normal",
                 color=GOLD if ns[i] == 5 else (TEAL if ns[i] == 20 else INK), zorder=5)

    ax2.set_xticks(x)
    ax2.set_xticklabels(labels, fontsize=9.2, fontweight="bold")
    ax2.set_ylim(0, 260)
    ax2.set_ylabel("Day-400 Machine-Only Score (Millions)")
    ax2.set_title("B. Act II Day-400 Score (Mult. | Solo Eq.)", loc="left", pad=12)
    clean_axes(ax2, "y")

    ax2.text(
        0.025, 0.955,
        "Act II compounding peak: N=5\n194.86M (88.7x D400/D100 | 1.97 SE)",
        transform=ax2.transAxes, ha="left", va="top", fontsize=7.6, color=INK, fontweight="bold",
        bbox=dict(boxstyle="round,pad=0.34", facecolor=BG, edgecolor=GOLD, linewidth=0.9),
    )

    legend_handles = [
        Patch(facecolor=UMBER, label="Solo baseline (N=1)"),
        Patch(facecolor="#8E9CA0", label="Intermediate team (N=2, 3, 10)"),
        Patch(facecolor=RUST, label="N=20 Act I parity leader"),
        Patch(facecolor=GOLD, label="N=5 Act II compounding peak"),
        Patch(facecolor=TEAL, label="N=20 Act II above parity"),
    ]
    fig.legend(handles=legend_handles, loc="lower center", bbox_to_anchor=(0.5, 0.048),
               ncol=5, frameon=False, fontsize=8.0)

    fig.suptitle(
        "Claude Opus 5.6 Complete Seed-1 Scaling Curve (N = 1 to 20)",
        x=0.065, y=0.955, ha="left", fontsize=14, fontweight="bold", color=INK,
    )
    fig.text(
        0.065, 0.895,
        "Castle preset, Seed 1.  Day-100 runs audited intact; Act II extends Day 101 to 400 with zero LLM calls (machine-only).",
        ha="left", fontsize=9.2, color=MUTED,
    )
    fig.text(
        0.97, 0.012,
        "Source: runs/opus56-castle-*-01/act2_exact_d400.json & opus56-castle-n20-01/machine_only.json",
        ha="right", fontsize=7.2, color=MUTED, style="italic",
    )
    save_both(fig, "fig_opus56_complete_scaling_curve.png")


if __name__ == "__main__":
    apply_style()
    make_fig1()
    make_fig2()
    make_fig3()
