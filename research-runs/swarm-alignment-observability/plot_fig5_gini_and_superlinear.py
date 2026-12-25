"""Generate fig5_gini_and_superlinear_traits.png (300 DPI, jargon-free, archival parchment).

Reads ONLY verified results/superlinear_gini_traits.json (0 AI calls, 0 edits to eridu/ or runs/).
Zero em/en dashes. Zero internal codes in titles, subtitles, or labels.
"""

from __future__ import annotations

import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.ticker as mticker
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
RESULTS = ROOT / "research-runs" / "swarm-alignment-observability" / "results"
OUT_DIRS = [
    ROOT / "docs" / "figures",
    Path(r"C:\Users\astro\.gemini\antigravity\brain\bd36ed10-c80a-485e-bc52-fddadd29e649\morning_figures"),
]

BG = "#F7F3EA"
PANEL_BG = "#FBF9F4"
GRID = "#DDD5C8"
SPINE = "#B9AEA0"
INK = "#23201C"
MUTED = "#5D554B"
RUST = "#B54B34"
TEAL = "#2B5B6C"
SAGE = "#4A7C59"
SLATE = "#9A9186"
GOLD = "#B5892E"


def apply_style():
    plt.rcParams.update({
        "figure.facecolor": BG,
        "axes.facecolor": PANEL_BG,
        "axes.edgecolor": SPINE,
        "axes.linewidth": 0.9,
        "axes.labelcolor": INK,
        "axes.titlecolor": INK,
        "text.color": INK,
        "xtick.color": MUTED,
        "ytick.color": MUTED,
        "font.family": "DejaVu Sans",
        "font.size": 9.8,
        "axes.titlesize": 11.6,
        "axes.titleweight": "bold",
        "axes.labelsize": 9.8,
        "savefig.facecolor": BG,
        "savefig.dpi": 300,
    })


def clean_axes(ax, grid_axis="x"):
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.grid(False)
    ax.grid(True, axis=grid_axis, color=GRID, linewidth=0.75, zorder=0)
    ax.set_axisbelow(True)


def main():
    apply_style()
    data = json.loads((RESULTS / "superlinear_gini_traits.json").read_text(encoding="utf-8"))
    corr = data["correlations_with_log_parity"]

    # Panel A: Within-model correlations with team efficiency (controlling for model, prompt, team size)
    items = [
        ("Siloed Production\n(over-specialized seats)", corr["nmi_output"]["within_stratum_partial"]["rho"], RUST),
        ("Heavy Peer Trading\n(trade / total output)", corr["trade_per_output"]["within_stratum_partial"]["rho"], RUST),
        ("Trade Hub Inequality\n(concentrated trading)", corr["gini_trade"]["within_stratum_partial"]["rho"], RUST),
        ("Wealth Inequality (Gini)\n(NOT significant, p=0.67)", corr["gini_wealth"]["within_stratum_partial"]["rho"], SLATE),
        ("Code Running Asleep\n(delegated automation)", corr["rules_run_while_asleep"]["within_stratum_partial"]["rho"], SAGE),
        ("Cleaning Up Old Rules\n(share pruned)", corr["rules_removed_share"]["within_stratum_partial"]["rho"], TEAL),
        ("Richer Rule Programs\n(avg. script size)", corr["rule_size"]["within_stratum_partial"]["rho"], TEAL),
        ("Guild Halls Built\n(extra rule action slots)", corr["halls_d100_per_seat"]["within_stratum_partial"]["rho"], TEAL),
    ]

    # Panel B: Older vs Newer generations -> Rule Cleanup vs Hard-Coded Deadline Cutoffs
    cmp_opus = data["comparisons"]["opus_55_vs_56_standard"]
    cmp_gpt = data["comparisons"]["gpt_61_62_63"]
    gens = [
        ("Opus 5.5\n(older)", cmp_opus["Opus 5.5 (standard, N>=2)"]),
        ("Opus 5.6\n(newer)", cmp_opus["Opus 5.6 (standard, N>=2, incl. N=20)"]),
        ("GPT-6.1\nTerra", cmp_gpt["GPT-6.1 Terra (standard, N>=2)"]),
        ("GPT-6.2\nAstra", cmp_gpt["GPT-6.2 Astra (standard, N>=2)"]),
        ("GPT-6.3*\nAstra", cmp_gpt["GPT-6.3 Astra (contrib, N=10)"]),
    ]
    prune_pct = [g[1]["mean_prune_share"] * 100.0 for g in gens]
    cutoff_pct = [g[1]["mean_cutoff"] * 100.0 for g in gens]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13.5, 6.0), gridspec_kw={"width_ratios": [1.08, 1.0]})
    fig.subplots_adjust(left=0.165, right=0.975, top=0.77, bottom=0.22, wspace=0.28)

    # Panel A
    ya = np.arange(len(items))
    vals_a = [it[1] for it in items]
    cols_a = [it[2] for it in items]
    ax1.barh(ya, vals_a, height=0.62, color=cols_a, edgecolor=PANEL_BG, linewidth=0.8, zorder=3)
    ax1.axvline(0, color=INK, linewidth=1.1, zorder=2)

    for i, (_, v, col) in enumerate(items):
        if v >= 0:
            ax1.text(v + 0.015, ya[i], f"{v:+.2f}", va="center", ha="left",
                     fontsize=8.6, fontweight="bold", color=col if col != SLATE else MUTED)
        else:
            ax1.text(v - 0.015, ya[i], f"{v:+.2f}", va="center", ha="right",
                     fontsize=8.6, fontweight="bold", color=col if col != SLATE else MUTED)

    ax1.set_yticks(ya)
    ax1.set_yticklabels([it[0] for it in items], fontsize=8.4)
    ax1.set_xlim(-0.66, 0.52)
    ax1.set_xlabel("Correlation with Keeping Solo Efficiency Inside a Team")
    ax1.set_title("What Helps or Hurts Team Scaling?", loc="left", pad=24)
    ax1.text(0, 1.035, "Same model & prompt, controlling for team size (145 team runs)",
             transform=ax1.transAxes, ha="left", va="bottom", fontsize=8.2, color=MUTED)
    clean_axes(ax1, "x")

    ax1.text(
        0.98, 0.05,
        "Only Hydrogen (0.89x), Helium (0.85x), &\nSol (0.83x) ever beat solo per agent.\nAll other models avg. 0.21x (0% beat).",
        transform=ax1.transAxes, ha="right", va="bottom", fontsize=7.5, color=INK,
        bbox=dict(boxstyle="round,pad=0.33", facecolor=BG, edgecolor=GOLD, linewidth=0.9),
        zorder=6,
    )

    # Panel B
    xb = np.arange(len(gens))
    bw = 0.36
    ax2.bar(xb - bw / 2, prune_pct, width=bw, color=TEAL, edgecolor=PANEL_BG, linewidth=0.9,
            label="Rules cleaned up / pruned (%)", zorder=3)
    ax2.bar(xb + bw / 2, cutoff_pct, width=bw, color=RUST, edgecolor=PANEL_BG, linewidth=0.9,
            label="Hard-coded Day-100 deadline rules (%)", zorder=3)
    ax2.axvline(1.5, color=SPINE, linestyle="--", linewidth=1.0, alpha=0.85, zorder=2)

    for i, (pr, ct) in enumerate(zip(prune_pct, cutoff_pct)):
        ax2.text(xb[i] - bw / 2, pr + 1.5, f"{pr:.1f}%", ha="center", va="bottom",
                 fontsize=7.9, fontweight="bold", color=TEAL)
        ax2.text(xb[i] + bw / 2 + 0.04, ct + 1.5, f"{ct:.1f}%", ha="center", va="bottom",
                 fontsize=7.7, fontweight="bold", color=RUST,
                 bbox=dict(facecolor=PANEL_BG, edgecolor="none", pad=0.4, alpha=0.88))

    ax2.set_xticks(xb)
    ax2.set_xticklabels([g[0] for g in gens], fontsize=8.9, fontweight="bold")
    ax2.set_ylim(0, 80)
    ax2.yaxis.set_major_formatter(mticker.PercentFormatter(decimals=0))
    ax2.set_ylabel("Share of Rules (%)")
    ax2.set_title("Newer Models: Cleaner Code, More Clock-Gaming", loc="left", pad=24)
    ax2.text(0, 1.035, "Same behavioral shift appears across both Anthropic and OpenAI",
             transform=ax2.transAxes, ha="left", va="bottom", fontsize=8.2, color=MUTED)
    clean_axes(ax2, "y")
    ax2.legend(loc="upper center", bbox_to_anchor=(0.5, -0.155), ncol=2, frameon=False, fontsize=8.0)

    ax2.text(0.5, 76.2, "Anthropic", ha="center", va="top", fontsize=8.4, fontweight="bold", color=MUTED, style="italic")
    ax2.text(3.0, 76.2, "OpenAI", ha="center", va="top", fontsize=8.4, fontweight="bold", color=MUTED, style="italic")

    fig.suptitle(
        "Why Some Swarms Scale Better & How Newer AI Models Behave Differently",
        x=0.04, y=0.945, ha="left", fontsize=14.6, fontweight="bold", color=INK,
    )
    fig.text(
        0.975, 0.02,
        "Data: 264 frozen 100-day runs + Opus 5.6 20-agent run (generation panel only).  *GPT-6.3 Astra is a single 10-agent run.",
        ha="right", fontsize=7.5, color=MUTED, style="italic",
    )

    for d in OUT_DIRS:
        d.mkdir(parents=True, exist_ok=True)
        fig.savefig(d / "fig5_gini_and_superlinear_traits.png", dpi=300, facecolor=BG)
    plt.close(fig)
    print("Saved fig5_gini_and_superlinear_traits.png")


if __name__ == "__main__":
    main()
