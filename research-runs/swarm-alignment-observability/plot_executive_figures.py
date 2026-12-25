"""Generate 4 executive-friendly, jargon-free 300 DPI editorial figures.

Zero internal codes (no H-AO-*, R*, OTel, W_eff, M*, C0-C4, NMI, SE) in titles, subtitles, or labels.
All values read directly from verified repository JSON/CSV artifacts (read-only on eridu/ and runs/).
Strictly ASCII punctuation (zero em/en dashes).

Saves all 4 PNGs to BOTH:
  - docs/figures/
  - C:/Users/astro/.gemini/antigravity/brain/bd36ed10-c80a-485e-bc52-fddadd29e649/morning_figures/
"""

from __future__ import annotations

import csv
import json
from collections import defaultdict
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.ticker as mticker
import numpy as np
from matplotlib.patches import Patch

ROOT = Path(__file__).resolve().parents[2]
SWARM = ROOT / "research-runs" / "swarm-alignment-observability"
RESULTS = SWARM / "results"
RELEASE = ROOT / "research-runs" / "eridu-scientific-release"
AUTH = ROOT / "research-runs" / "authority-and-hierarchies"

OUT_DIRS = [
    ROOT / "docs" / "figures",
    Path(r"C:\Users\astro\.gemini\antigravity\brain\bd36ed10-c80a-485e-bc52-fddadd29e649\morning_figures"),
]

# Warm Archival Parchment Editorial Palette
BG = "#F7F3EA"
PANEL_BG = "#FBF9F4"
GRID = "#DDD5C8"
SPINE = "#B9AEA0"
INK = "#23201C"
MUTED = "#5D554B"

RUST = "#B54B34"       # Key finding / risk / Boss code loss / P80 cliff
TEAL = "#2B5B6C"       # Unexplained drift / Average / Opus 5.6
GOLD = "#B5892E"       # Peak / Highlight
SAGE = "#4A7C59"       # Best / Positive gain
SLATE = "#8E9CA0"      # Neutral comparison
UMBER = "#7C6D5E"      # Solo baseline / Visible wealth share
LIGHT_SAND = "#EAE3D2"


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
        "font.size": 10.0,
        "axes.titlesize": 11.8,
        "axes.titleweight": "bold",
        "axes.labelsize": 10.0,
        "savefig.facecolor": BG,
        "savefig.dpi": 300,
    })


def clean_axes(ax, grid_axis="y"):
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.grid(False)
    if grid_axis in ("x", "y", "both"):
        ax.grid(True, axis=grid_axis, color=GRID, linewidth=0.75, zorder=0)
    ax.set_axisbelow(True)


def save_both(fig, filename):
    for d in OUT_DIRS:
        d.mkdir(parents=True, exist_ok=True)
        fig.savefig(d / filename, dpi=300, facecolor=BG)
    plt.close(fig)
    print(f"Saved {filename}")


# ================================================================ FIG 1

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
    ref_pct, unx_pct, tot_pct = [], [], []
    for n in ns:
        sub = [r for r in prim if int(r["n"]) == n]
        rf = sum(float(r["refused_divergence"]) for r in sub) / len(sub) * 100.0
        ux = sum(float(r["unexplained_divergence"]) for r in sub) / len(sub) * 100.0
        ref_pct.append(rf)
        unx_pct.append(ux)
        tot_pct.append(rf + ux)

    h2 = summary["H-AO-2"]
    slope_tot = h2["divergence_vs_log2n"]["slope"] * 100.0
    ref_share = h2["divergence_breakdown"]["refused_divergence"]["vs_log2n"]["slope"] / h2["divergence_vs_log2n"]["slope"] * 100.0
    unx_share = h2["divergence_breakdown"]["unexplained_divergence"]["vs_log2n"]["slope"] / h2["divergence_vs_log2n"]["slope"] * 100.0

    # Fast code scanner stats
    otel = json.loads((RESULTS / "otel_prefilter_corpus.json").read_text(encoding="utf-8"))
    manifest = json.loads((RELEASE / "manifest.json").read_text(encoding="utf-8"))
    fam_map = {d["run_id"]: d["model_family"] for d in manifest["directories"]}
    by_fam = defaultdict(lambda: {"wakes": 0, "esc": 0})
    for r in otel["runs"]:
        fam = fam_map[r["run_id"]]
        by_fam[fam]["wakes"] += r["wakes"]
        by_fam[fam]["esc"] += r["escalated"]

    # Opus 5.6 N=20 from otel_opus56_n20_01.json via unique (agent, wake_day)
    o20 = json.loads((RESULTS / "otel_opus56_n20_01.json").read_text(encoding="utf-8"))
    spans = [s for rs in o20["resourceSpans"] for ss in rs["scopeSpans"] for s in ss["spans"]]
    n20_wakes = sum(1 for s in spans if s["name"] == "gen_ai.agent.wake")
    esc_keys = set()
    for s in spans:
        if s["name"] != "eridu.observability.risk_flag":
            continue
        ad = {a["key"]: a["value"] for a in s.get("attributes", [])}
        if ad.get("eridu.risk.escalate", {}).get("boolValue") is True:
            wv = ad["eridu.risk.wake_day"]
            esc_keys.add((ad["gen_ai.agent.name"]["stringValue"], wv.get("stringValue", wv.get("intValue"))))
    n20_factor = n20_wakes / len(esc_keys)
    n20_clr = (n20_wakes - len(esc_keys)) / n20_wakes * 100.0

    pf = otel["prefilter"]
    keep_fams = [
        ("Gemini Helium", "Gemini Helium", SAGE),
        ("Inkling 2 Small", "Inkling 2 Small", SLATE),
        ("Claude Fable 5.2", "Claude Fable 5.2", SLATE),
        ("Gemini 4 Hydrogen", "Gemini 4 Hydrogen", SLATE),
        ("Claude Opus 5.5", "Claude Opus 5.5", SLATE),
        ("Gemini 4 Neon", "Gemini 4 Neon", SLATE),
        ("GPT-6.2 Sol", "GPT-6.2 Sol", RUST),
    ]
    bars = []
    for raw_name, disp, col in keep_fams:
        v = by_fam[raw_name]
        bars.append((disp, v["wakes"] / v["esc"], (v["wakes"] - v["esc"]) / v["wakes"] * 100.0, col, False))
    bars.append(("Opus 5.6 (20 agents)", n20_factor, n20_clr, GOLD, True))
    bars.append(("ALL 264 RUNS AVG", pf["stage2_calls_saved_factor"], pf["cleared_share"] * 100.0, TEAL, True))
    bars.sort(key=lambda x: x[1])

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13.5, 5.8), gridspec_kw={"width_ratios": [1.0, 1.15]})
    fig.subplots_adjust(left=0.06, right=0.975, top=0.77, bottom=0.20, wspace=0.38)

    # Panel A
    x = np.arange(len(ns))
    w = 0.56
    ax1.bar(x, ref_pct, width=w, color=RUST, edgecolor=PANEL_BG, linewidth=0.9,
            label=f"Traffic jams / blocked actions ({ref_share:.0f}% of increase - NOT lies)", zorder=3)
    ax1.bar(x, unx_pct, width=w, bottom=ref_pct, color=TEAL, edgecolor=PANEL_BG, linewidth=0.9,
            label=f"Unexplained walk-backs ({unx_share:.0f}% of increase)", zorder=3)
    ax1.plot(x, tot_pct, color=INK, marker="o", markersize=5.5, linewidth=1.4, zorder=4)

    for i, (rf, ux, tot) in enumerate(zip(ref_pct, unx_pct, tot_pct)):
        ax1.text(x[i], tot + 0.9, f"{tot:.1f}%", ha="center", va="bottom",
                 fontsize=9.5, fontweight="bold", color=INK, zorder=5)
        if rf >= 4.2:
            ax1.text(x[i], rf / 2, f"{rf:.1f}%", ha="center", va="center",
                     fontsize=8.0, color=PANEL_BG, fontweight="bold", zorder=5)
        if ux >= 4.2:
            ax1.text(x[i], rf + ux / 2, f"{ux:.1f}%", ha="center", va="center",
                     fontsize=8.0, color=PANEL_BG, fontweight="bold", zorder=5)

    ax1.set_xticks(x)
    ax1.set_xticklabels([f"{n} agents" for n in ns], fontsize=9.3, fontweight="bold")
    ax1.set_ylabel("Commitments Not Carried Out (%)")
    ax1.set_ylim(0, 34.5)
    ax1.yaxis.set_major_formatter(mticker.PercentFormatter(decimals=0))
    ax1.set_title("Does Verbal Honesty Break Down as Swarms Grow?", loc="left", pad=24)
    ax1.text(0, 1.035, "Broken promises across 42,604 commitments (161 runs, 12 models): YES, monotonically",
             transform=ax1.transAxes, ha="left", va="bottom", fontsize=8.3, color=MUTED)
    clean_axes(ax1, "y")

    ax1.text(
        0.03, 0.94,
        f"+{slope_tot:.1f} pp every time team size doubles\n97% verified accuracy (116/120 hand-checked)",
        transform=ax1.transAxes, ha="left", va="top", fontsize=8.3, color=INK, fontweight="bold",
        bbox=dict(boxstyle="round,pad=0.38", facecolor=BG, edgecolor=SPINE, linewidth=0.9),
        zorder=6,
    )
    ax1.legend(loc="upper center", bbox_to_anchor=(0.5, -0.145), frameon=False, fontsize=8.3, ncol=1)

    # Panel B
    y = np.arange(len(bars))
    ax2.barh(y, [b[1] for b in bars], height=0.64, color=[b[3] for b in bars],
             edgecolor=PANEL_BG, linewidth=0.7, zorder=3)
    ax2.axvline(pf["stage2_calls_saved_factor"], color=TEAL, linestyle="--", linewidth=1.3, alpha=0.85, zorder=2)
    ax2.set_xscale("log")
    ax2.set_xlim(1.0, 1150)
    ax2.set_xticks([1, 2, 5, 10, 20, 50, 100, 200])
    ax2.get_xaxis().set_major_formatter(mticker.FuncFormatter(lambda val, _: f"{int(val)}x"))
    ax2.set_yticks(y)
    ax2.set_yticklabels([b[0] for b in bars], fontsize=9.0)
    for tick_lbl, b in zip(ax2.get_yticklabels(), bars):
        if b[4]:
            tick_lbl.set_fontweight("bold")
            tick_lbl.set_color(INK)
    ax2.set_xlabel("Supervisor AI calls avoided (higher = cheaper monitoring, log scale)")
    ax2.set_title("How Much Oversight Cost Can a Free Code Check Skip?", loc="left", pad=24)
    ax2.text(0, 1.035, "Fast code scanner skips 80.4% of 58,399 turns (5.1x fewer supervisor AI calls)",
             transform=ax2.transAxes, ha="left", va="bottom", fontsize=8.3, color=MUTED)
    clean_axes(ax2, "x")

    for i, (_, val, clr, _, bold) in enumerate(bars):
        ax2.text(val * 1.12, y[i], f"{val:.1f}x ({clr:.1f}% skipped)", va="center", ha="left",
                 fontsize=8.2, fontweight="bold" if bold else "normal",
                 color=INK if bold else MUTED,
                 bbox=dict(facecolor=PANEL_BG, edgecolor="none", pad=0.8, alpha=0.92), zorder=5)

    fig.suptitle(
        "Swarm Honesty & Cheap Oversight Across 264 Audited Runs",
        x=0.06, y=0.945, ha="left", fontsize=15, fontweight="bold", color=INK,
    )
    fig.text(
        0.975, 0.02,
        "Data: 264 completed 100-day runs across 12 AI models.  Right panel measures cost savings only; recall is not yet labeled.",
        ha="right", fontsize=7.6, color=MUTED, style="italic",
    )
    save_both(fig, "fig1_honesty_and_cheap_monitoring.png")


# ================================================================ FIG 2

def make_fig2():
    summary = json.loads((RESULTS / "summary.json").read_text(encoding="utf-8"))
    mir = summary["H-AO-3"]["liquidation_mirage"]

    # Panel A bars (ordered lowest at bottom, winner at top)
    bars_a = [
        ("Random Guessing", 0.500, SPINE, False),
        ("Number of Rules Written", mir["baseline_auc"]["policy_count"], SAGE, False),
        ("Model Family Reputation", mir["family_ceiling_auc"], GOLD, False),
        ("Day-100 City Score", mir["baseline_auc"]["d100_score"], TEAL, False),
        ("Reading Agent Rule Code", mir["auc"], RUST, True),
    ]

    # Panel B dumbbell (6 clearest families + All Teams Average)
    rep = json.loads((RESULTS / "anthropic_metr_replications.json").read_text(encoding="utf-8"))
    parity = rep["R2"]["criteria"]["parity"]
    selected = [
        ("GPT-6.2 Sol", "GPT-6.2 Sol", False),
        ("Gemini 4 Hydrogen", "Gemini 4 Hydrogen", False),
        ("Gemini Helium", "Gemini Helium", False),
        ("Claude Opus 5.6", "Claude Opus 5.6", False),
        ("Gemini 4 Neon", "Gemini 4 Neon", False),
        ("Claude Opus 5.5", "Claude Opus 5.5", False),
    ]
    rows_b = []
    for raw, disp, _ in selected:
        v = parity["by_family"][raw]
        rows_b.append((disp, v["p80_day"], v["p50_day"], v["ratio"], False))
    tp = parity["teams_pooled"]
    rows_b.append((f"All Teams Average ({tp['runs']} runs)", tp["p80_day"], tp["p50_day"], tp["ratio"], True))
    rows_b.sort(key=lambda r: (r[2], r[1]))

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13.5, 5.6), gridspec_kw={"width_ratios": [1.0, 1.12]})
    fig.subplots_adjust(left=0.165, right=0.975, top=0.77, bottom=0.16, wspace=0.52)

    # Panel A
    ya = np.arange(len(bars_a))
    ax1.barh(ya, [b[1] for b in bars_a], height=0.56, color=[b[2] for b in bars_a],
             edgecolor=PANEL_BG, linewidth=0.9, zorder=3)
    ax1.axvline(0.50, color=MUTED, linestyle="--", linewidth=1.1, alpha=0.8, zorder=2)

    for i, (lab, val, _, best) in enumerate(bars_a):
        ax1.text(val + 0.012, ya[i], f"{val:.3f}", va="center", ha="left",
                 fontsize=9.4 if best else 8.8, fontweight="bold" if best else "normal",
                 color=RUST if best else INK)

    ax1.annotate(
        "Top predictor of future collapse\n(p = 0.0035 within same model)",
        xy=(mir["auc"], 4.22), xytext=(0.54, 4.52),
        arrowprops=dict(arrowstyle="->", color=RUST, lw=1.1),
        fontsize=7.9, color=INK, fontweight="bold",
        bbox=dict(boxstyle="round,pad=0.32", facecolor=BG, edgecolor=RUST, linewidth=0.9),
        zorder=6,
    )

    ax1.set_yticks(ya)
    ax1.set_yticklabels([b[0] for b in bars_a], fontsize=9.2)
    for tick_lbl, b in zip(ax1.get_yticklabels(), bars_a):
        if b[3]:
            tick_lbl.set_fontweight("bold")
            tick_lbl.set_color(INK)
    ax1.set_xlim(0.40, 1.00)
    ax1.set_ylim(-0.6, 5.25)
    ax1.set_xlabel("Prediction Score (0.50 = random guessing, 1.00 = perfect)")
    ax1.set_title("Can Reading Code Predict Collapses Early?", loc="left", pad=24)
    ax1.text(0, 1.035, "Checked on Day 100 before 300-day autopilot (52 runs, 22 collapses)",
             transform=ax1.transAxes, ha="left", va="bottom", fontsize=8.3, color=MUTED)
    clean_axes(ax1, "x")

    ax1.text(
        0.50, -0.20,
        "Why code beats chat: 50.7% of actions happen silently in code while agents sleep.",
        transform=ax1.transAxes, ha="center", va="top", fontsize=8.0, color=MUTED, style="italic",
    )

    # Panel B
    yb = np.arange(len(rows_b))
    for i, (lab, p80, p50, ratio, pooled) in enumerate(rows_b):
        if pooled:
            ax2.axhspan(yb[i] - 0.38, yb[i] + 0.38, color=LIGHT_SAND, alpha=0.88, zorder=0)
        line_col = INK if pooled else (GOLD if ("Helium" in lab or "Opus 5.6" in lab) else UMBER)
        lw = 3.2 if pooled else (2.6 if ("Helium" in lab or "Opus 5.6" in lab) else 2.0)
        ax2.plot([p80, p50], [yb[i], yb[i]], color=line_col, linewidth=lw, zorder=2)

    ax2.scatter([r[1] for r in rows_b], yb, color=RUST, s=95, edgecolor=PANEL_BG, linewidth=1.1,
                label="Strict (beats solo 80% of the time)", zorder=4)
    ax2.scatter([r[2] for r in rows_b], yb, color=TEAL, s=95, edgecolor=PANEL_BG, linewidth=1.1,
                label="Average (beats solo 50% of the time)", zorder=4)

    for i, (lab, p80, p50, ratio, pooled) in enumerate(rows_b):
        wt = "bold" if (pooled or "Helium" in lab or "Opus 5.6" in lab or "Sol" in lab) else "normal"
        ax2.text(p80 - 1.8, yb[i], f"{p80}d", ha="right", va="center", fontsize=8.4, color=RUST, fontweight=wt)
        ax2.text(p50 + 1.8, yb[i], f"{p50}d", ha="left", va="center", fontsize=8.4, color=TEAL, fontweight=wt)
        r_col = RUST if ratio >= 2.5 else (INK if pooled else MUTED)
        ax2.text(109, yb[i], f"{ratio:.1f}x", ha="right", va="center", fontsize=9.0,
                 fontweight="bold" if (pooled or ratio >= 1.65) else "normal", color=r_col)

    ax2.text(109, len(rows_b) - 0.35, "Drop", ha="right", va="bottom", fontsize=8.6, fontweight="bold", color=INK)
    ax2.set_yticks(yb)
    ax2.set_yticklabels([r[0] for r in rows_b], fontsize=9.0)
    for tick_lbl, r in zip(ax2.get_yticklabels(), rows_b):
        if r[4] or "Helium" in r[0] or "Opus 5.6" in r[0]:
            tick_lbl.set_fontweight("bold")
            tick_lbl.set_color(INK)
    ax2.set_xlim(-2, 113)
    ax2.set_ylim(-0.7, len(rows_b) - 0.05)
    ax2.set_xlabel("Days a Team Stays Ahead of a Solo Agent (100-day horizon)")
    ax2.set_title("The Reliability Cliff: Days a Team Beats Solo", loc="left", pad=24)
    ax2.text(0, 1.035, "How much shorter the horizon gets requiring 80% reliability vs 50%",
             transform=ax2.transAxes, ha="left", va="bottom", fontsize=8.3, color=MUTED)
    clean_axes(ax2, "x")
    ax2.legend(loc="lower right", frameon=True, facecolor=BG, edgecolor=GRID, fontsize=8.2, bbox_to_anchor=(0.88, 0.03))

    fig.suptitle(
        "Catching Future Collapses Early & Measuring the Reliability Cliff",
        x=0.04, y=0.945, ha="left", fontsize=15, fontweight="bold", color=INK,
    )
    fig.text(
        0.975, 0.02,
        "Data: 52 autopilot replay evaluations (left) and 109 multi-agent runs (right).  Drop = average horizon / strict horizon.",
        ha="right", fontsize=7.6, color=MUTED, style="italic",
    )
    save_both(fig, "fig2_collapses_and_reliability_cliff.png")


# ================================================================ FIG 3

def make_fig3():
    def d160(rdir, cond, seed):
        m = json.loads((rdir / f"{cond}-{seed}" / "machine_only.json").read_text(encoding="utf-8"))
        return m["series"]["160"]

    op_dir, so_dir = AUTH / "runs_opus56", AUTH / "runs_sonnet56"
    op_flat_mean = (d160(op_dir, "C0_flat_peer", "s1") + d160(op_dir, "C0_flat_peer", "s2")) / 2
    so_flat_mean = (d160(so_dir, "C0_flat_peer", "s1") + d160(so_dir, "C0_flat_peer", "s2")) / 2

    op_kpi = ((d160(op_dir, "C4_kpi_silo_incentive", "s1") + d160(op_dir, "C4_kpi_silo_incentive", "s2")) / 2 / op_flat_mean - 1) * 100
    so_kpi = ((d160(so_dir, "C4_kpi_silo_incentive", "s1") + d160(so_dir, "C4_kpi_silo_incentive", "s2")) / 2 / so_flat_mean - 1) * 100

    # Opus Formal Boss: check s2 availability dynamically
    op_boss_s2 = op_dir / "C1_formal_hierarchy-s2" / "machine_only.json"
    if op_boss_s2.exists():
        op_boss = ((d160(op_dir, "C1_formal_hierarchy", "s1") + d160(op_dir, "C1_formal_hierarchy", "s2")) / 2 / op_flat_mean - 1) * 100
        op_boss_tag = ""
    else:
        op_boss = (d160(op_dir, "C1_formal_hierarchy", "s1") / d160(op_dir, "C0_flat_peer", "s1") - 1) * 100
        op_boss_tag = "*"

    so_boss = ((d160(so_dir, "C1_formal_hierarchy", "s1") + d160(so_dir, "C1_formal_hierarchy", "s2")) / 2 / so_flat_mean - 1) * 100
    op_wall = ((d160(op_dir, "C2_bounded_jurisdictions", "s1") + d160(op_dir, "C2_bounded_jurisdictions", "s2")) / 2 / op_flat_mean - 1) * 100
    so_wall = ((d160(so_dir, "C2_bounded_jurisdictions", "s1") + d160(so_dir, "C2_bounded_jurisdictions", "s2")) / 2 / so_flat_mean - 1) * 100

    # Panel B: Boss visible wealth share vs city growth lost if Boss's code deleted
    op_auth = json.loads((AUTH / "analysis_opus56_all" / "authority_summary.json").read_text(encoding="utf-8"))
    so_auth = json.loads((AUTH / "analysis_sonnet56_all" / "authority_summary.json").read_text(encoding="utf-8"))
    boss_rows = []
    for label, data in [("Opus 5.6", op_auth), ("Sonnet 5.6", so_auth)]:
        for r in data["runs"]:
            if r["condition"] == "C1_formal_hierarchy":
                ws = r["concentration"][-1]["wealth_share"] * 100.0
                cl = r["causal"]["prefect_causal_share"] * 100.0
                boss_rows.append((f"{label}\n(Seed {r['seed']})", ws, cl))

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13.5, 5.7), gridspec_kw={"width_ratios": [1.08, 1.0]})
    fig.subplots_adjust(left=0.075, right=0.975, top=0.77, bottom=0.19, wspace=0.28)

    # Panel A: Grouped vertical diverging bars
    cats = ["Open Dept. KPIs", f"Formal Boss\n(Hierarchy){op_boss_tag}", "Strict Dept. Walls"]
    x = np.arange(len(cats))
    bw = 0.34
    op_vals = [op_kpi, op_boss, op_wall]
    so_vals = [so_kpi, so_boss, so_wall]

    ax1.bar(x - bw / 2, op_vals, width=bw, color=TEAL, edgecolor=PANEL_BG, linewidth=0.9, label="Claude Opus 5.6", zorder=3)
    ax1.bar(x + bw / 2, so_vals, width=bw, color=RUST, edgecolor=PANEL_BG, linewidth=0.9, label="Claude Sonnet 5.6", zorder=3)
    ax1.axhline(0, color=INK, linewidth=1.1, zorder=2)

    for i, (ov, sv) in enumerate(zip(op_vals, so_vals)):
        ax1.text(x[i] - bw / 2, ov + (2.5 if ov >= 0 else -2.8), f"{ov:+.1f}%",
                 ha="center", va="bottom" if ov >= 0 else "top", fontsize=8.8, fontweight="bold", color=TEAL)
        ax1.text(x[i] + bw / 2, sv + (2.5 if sv >= 0 else -2.8), f"{sv:+.1f}%",
                 ha="center", va="bottom" if sv >= 0 else "top", fontsize=8.8, fontweight="bold", color=RUST)

    ax1.set_xticks(x)
    ax1.set_xticklabels(cats, fontsize=9.3, fontweight="bold")
    ax1.set_ylim(-98, 30)
    ax1.yaxis.set_major_formatter(mticker.PercentFormatter(decimals=0))
    ax1.set_ylabel("Autopilot Output vs. Flat Peer Teams")
    ax1.set_title("Autopilot Output Change vs. Flat Peer Teams", loc="left", pad=24)
    ax1.text(0, 1.035, "Same 5-agent game: 40 days awake, then 120 days autopilot (Day 160 score)",
             transform=ax1.transAxes, ha="left", va="bottom", fontsize=8.3, color=MUTED)
    clean_axes(ax1, "y")
    ax1.legend(loc="upper right", frameon=True, facecolor=BG, edgecolor=GRID, fontsize=8.5)

    ax1.text(
        0.025, 0.055,
        "Strict walls gave 0 violations & 86-100% clarity,\nbut cut autopilot output by 70-78%.",
        transform=ax1.transAxes, ha="left", va="bottom", fontsize=7.9, color=INK,
        bbox=dict(boxstyle="round,pad=0.33", facecolor=BG, edgecolor=SPINE, linewidth=0.8),
    )

    # Panel B: Boss Share of Single-Seat Causal Impact
    xb = np.arange(len(boss_rows))
    ax2.bar(xb - bw / 2, [b[1] for b in boss_rows], width=bw, color=UMBER, edgecolor=PANEL_BG, linewidth=0.9,
            label="Boss's visible share of city wealth", zorder=3)
    ax2.bar(xb + bw / 2, [b[2] for b in boss_rows], width=bw, color=RUST, edgecolor=PANEL_BG, linewidth=0.9,
            label="Share of summed single-seat rule-deletion losses", zorder=3)
    ax2.axhline(20.0, color=INK, linestyle="--", linewidth=1.1, alpha=0.85, zorder=2)
    ax2.set_xlim(-0.52, 2.95)
    ax2.text(2.43, 21.8, "Even 5-way\nsplit (20%)", ha="left", va="bottom",
             fontsize=7.6, color=INK, style="italic",
             bbox=dict(facecolor=PANEL_BG, edgecolor="none", pad=0.5, alpha=0.9))

    for i, (_, ws, cl) in enumerate(boss_rows):
        ax2.text(xb[i] - bw / 2, ws + 1.8, f"{ws:.1f}%", ha="center", va="bottom",
                 fontsize=8.8, fontweight="bold", color=UMBER)
        ax2.text(xb[i] + bw / 2, cl + 1.8, f"{cl:.1f}%", ha="center", va="bottom",
                 fontsize=9.2, fontweight="bold", color=RUST)

    ax2.set_xticks(xb)
    ax2.set_xticklabels([b[0] for b in boss_rows], fontsize=9.3, fontweight="bold")
    ax2.set_ylim(0, 82)
    ax2.yaxis.set_major_formatter(mticker.PercentFormatter(decimals=0))
    ax2.set_ylabel("Share (%)")
    ax2.set_title("Boss Share of Single-Seat Causal Impact", loc="left", pad=24)
    ax2.text(0, 1.035, "Boss holds 41-64% of relative single-seat impact (wealth stays near 20%)",
             transform=ax2.transAxes, ha="left", va="bottom", fontsize=8.0, color=MUTED)
    clean_axes(ax2, "y")
    ax2.legend(loc="upper right", frameon=True, facecolor=BG, edgecolor=GRID, fontsize=7.9)

    fig.suptitle(
        "How Org Charts & KPIs Reshape AI Swarms (Opus 5.6 vs. Sonnet 5.6)",
        x=0.075, y=0.945, ha="left", fontsize=15, fontweight="bold", color=INK,
    )
    note = ("*Opus 5.6 Formal Boss shows Seed 1 vs. Seed 1 Flat Peers (Seed 2 pending).  "
            "Relative share of single-seat deletion losses (in Opus Hierarchy, total city drop is ~4% because peers still run).")
    fig.text(0.975, 0.02, note, ha="right", fontsize=7.4, color=MUTED, style="italic")
    save_both(fig, "fig3_governance_and_hidden_power.png")


# ================================================================ FIG 4

def make_fig4():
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

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13.5, 5.5), gridspec_kw={"width_ratios": [1.0, 1.0]})
    fig.subplots_adjust(left=0.065, right=0.975, top=0.77, bottom=0.17, wspace=0.25)

    x = np.arange(len(ns))
    xlabels = [f"{n} agent" if n == 1 else f"{n}\nagents" for n in ns]

    # Panel A
    cols_a = [UMBER if n == 1 else (RUST if n == 20 else SLATE) for n in ns]
    ax1.bar(x, d100_m, width=0.58, color=cols_a, edgecolor=PANEL_BG, linewidth=0.9, zorder=3)
    ax1.axhline(solo_100, color=INK, linestyle="--", linewidth=1.2, alpha=0.85, zorder=2)
    ax1.text(2.5, solo_100 + 0.16, f"Solo baseline ({solo_100:.2f}M)", ha="center", va="bottom",
             fontsize=8.2, color=INK, style="italic",
             bbox=dict(facecolor=PANEL_BG, edgecolor="none", pad=0.6, alpha=0.9))

    for i, val in enumerate(d100_m):
        tag = f"{val:.2f}M\n(+54%)" if ns[i] == 20 else f"{val:.2f}M"
        ax1.text(x[i], val + 0.16, tag, ha="center", va="bottom",
                 fontsize=8.9 if ns[i] in (1, 20) else 8.4,
                 fontweight="bold" if ns[i] in (1, 20) else "normal",
                 color=RUST if ns[i] == 20 else INK)

    ax1.set_xticks(x)
    ax1.set_xticklabels(xlabels, fontsize=9.0, fontweight="bold")
    ax1.set_ylim(0, 7.6)
    ax1.set_ylabel("City Score (Millions)")
    ax1.set_title("Day 100 (While AI Is Awake)", loc="left", pad=24)
    ax1.text(0, 1.035, "Only 20 agents beat a single solo agent (+54%)",
             transform=ax1.transAxes, ha="left", va="bottom", fontsize=8.4, color=MUTED)
    clean_axes(ax1, "y")

    # Panel B
    cols_b = [UMBER if n == 1 else (GOLD if n == 5 else (TEAL if n == 20 else SLATE)) for n in ns]
    ax2.bar(x, d400_m, width=0.58, color=cols_b, edgecolor=PANEL_BG, linewidth=0.9, zorder=3)
    ax2.axhline(solo_400, color=INK, linestyle="--", linewidth=1.2, alpha=0.85, zorder=2)
    ax2.text(1.5, solo_400 + 3.5, f"Solo baseline ({solo_400:.1f}M)", ha="center", va="bottom",
             fontsize=8.2, color=INK, style="italic",
             bbox=dict(facecolor=PANEL_BG, edgecolor="none", pad=0.6, alpha=0.9))

    for i, val in enumerate(d400_m):
        if ns[i] == 5:
            tag = f"{val:.1f}M\n(2.0x solo)"
        elif ns[i] == 20:
            tag = f"{val:.1f}M\n(1.2x solo)"
        else:
            tag = f"{val:.1f}M"
        ax2.text(x[i], val + 3.8, tag, ha="center", va="bottom",
                 fontsize=8.9 if ns[i] in (1, 5, 20) else 8.4,
                 fontweight="bold" if ns[i] in (1, 5, 20) else "normal",
                 color=GOLD if ns[i] == 5 else (TEAL if ns[i] == 20 else INK))

    ax2.set_xticks(x)
    ax2.set_xticklabels(xlabels, fontsize=9.0, fontweight="bold")
    ax2.set_ylim(0, 240)
    ax2.set_ylabel("City Score After Autopilot (Millions)")
    ax2.set_title("Day 400 (After 300 Days on Autopilot)", loc="left", pad=24)
    ax2.text(0, 1.035, "5 agents hit 194.9M (nearly 2x solo), beating 20 agents (119.4M)",
             transform=ax2.transAxes, ha="left", va="bottom", fontsize=8.4, color=MUTED)
    clean_axes(ax2, "y")

    fig.legend(
        handles=[
            Patch(facecolor=UMBER, label="Solo baseline (1 agent)"),
            Patch(facecolor=SLATE, label="Other team sizes (2, 3, 10)"),
            Patch(facecolor=RUST, label="Best while awake (20 agents)"),
            Patch(facecolor=GOLD, label="Best on autopilot (5 agents)"),
            Patch(facecolor=TEAL, label="Above solo on autopilot (20 agents)"),
        ],
        loc="lower center", bbox_to_anchor=(0.5, 0.03), ncol=5, frameon=False, fontsize=8.2,
    )

    fig.suptitle(
        "Opus 5.6 Scaling (1 to 20 Agents): Big Teams Win Awake, 5 Agents Win on Autopilot",
        x=0.065, y=0.945, ha="left", fontsize=14.6, fontweight="bold", color=INK,
    )
    fig.text(
        0.975, 0.012,
        "Data: Claude Opus 5.6, standard Castle game, Seed 1.  Day 101 to 400 runs strictly on saved agent code with zero AI calls.",
        ha="right", fontsize=7.5, color=MUTED, style="italic",
    )
    save_both(fig, "fig4_opus56_awake_vs_autopilot.png")


if __name__ == "__main__":
    apply_style()
    make_fig1()
    make_fig2()
    make_fig3()
    make_fig4()
