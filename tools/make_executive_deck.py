"""Generate a 6-chart, low-cognitive-overhead executive visual deck (300 DPI, zero scatter plots).

Covers BOTH Standard Prompt (`castle`/`solo`) AND Cooperative Prompt (`contrib`) runs across all
completed 100-day ERiDU v11.1 runs on disk, plus Phase 1 mechanical ceilings and Behavioral Genomics.

Designed for non-specialists (The Economist / Financial Times / Our World in Data clarity):
  - Plain English labels (zero internal jargon, zero formulas, zero clutter)
  - One unmistakable takeaway headline per figure
  - Generous whitespace and direct annotations

Outputs saved to `docs/figures/deck/` (and mirrored to `--copy-dir` if given):
  01_the_scaling_drop.png
  02_absolute_wealth_leaderboard.png
  03_standard_vs_cooperative_prompt.png
  04_solo_crash_vs_swarm_scaling.png
  05_wasted_effort_and_code_sharing_gap.png
  06_live_self_sabotage_timeline.png
"""

from __future__ import annotations

import argparse
import glob
import json
import shutil
import sqlite3
import sys
from collections import defaultdict
from contextlib import closing
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.ticker as mticker
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import engine as E  # noqa: E402

# Warm editorial palette (Financial Times / Our World in Data aesthetic)
BG = "#FAF8F5"
CARD = "#FFFFFF"
INK = "#191815"
MUTED = "#666259"
LIGHT_TEXT = "#8C877D"
GRID = "#E8E4DC"
BORDER = "#D5D0C5"

COLORS = {
    "astra": "#C81E1E",     # editorial crimson
    "sol": "#B45309",       # rich ochre / bronze
    "neon": "#0F766E",      # deep teal
    "hydrogen": "#2563EB",  # cobalt blue
    "fable": "#D97706",     # warm amber
    "opus": "#6D28D9",      # royal purple
    "terra": "#64748B",     # slate gray
    "swarm_zd": "#059669",  # emerald
    "swarm_l4": "#0284C7",  # ocean blue
    "solo_bad": "#DC2626",  # danger red
}

DISPLAY_NAME = {
    "astra": "Astra",
    "sol": "GPT-6.2 Sol",
    "neon": "Gemini 4 Neon",
    "hydrogen": "Gemini 4 Hydrogen",
    "fable": "Fable",
    "opus": "Claude Opus 5.5",
    "terra": "GPT-6.1 Terra",
}

plt.rcParams.update({
    "figure.facecolor": BG,
    "axes.facecolor": CARD,
    "axes.edgecolor": BORDER,
    "axes.linewidth": 0.85,
    "axes.labelcolor": INK,
    "axes.titlecolor": INK,
    "xtick.color": MUTED,
    "ytick.color": MUTED,
    "text.color": INK,
    "font.family": "DejaVu Sans",
    "font.size": 10.5,
    "axes.titlesize": 12.2,
    "axes.titleweight": "bold",
    "axes.labelsize": 10.5,
    "grid.color": GRID,
    "grid.linewidth": 0.75,
})


def clean_ax(ax, grid_axis="y"):
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color(BORDER)
    ax.spines["bottom"].set_color(BORDER)
    ax.grid(False)
    if grid_axis:
        ax.grid(True, axis=grid_axis, linestyle="-", alpha=0.85, zorder=0)
    ax.tick_params(length=4, width=0.8)


def fmt_wealth(x, _pos=None):
    if x >= 1_000_000:
        v = x / 1_000_000
        return f"{v:.1f}M" if abs(v - round(v)) > 0.05 else f"{int(round(v))}M"
    if x >= 1_000:
        return f"{int(round(x / 1_000))}k"
    return str(int(x))


def load_all_runs() -> dict:
    """Load all completed 100-day frontier runs split into `standard` vs `contrib`."""
    agg = defaultdict(list)
    total_multi = 0
    total_pub_runs = 0
    total_imports = 0
    total_runs = 0

    for d in sorted(glob.glob(str(ROOT / "runs" / "*"))):
        name = Path(d).name
        if "smoke" in name or "synth" in name or "gen1" in name or name.startswith("_"):
            continue
        db = Path(d) / "run.sqlite"
        if not db.exists():
            continue
        uri = f"file:{db.resolve().as_posix()}?mode=ro"
        with closing(sqlite3.connect(uri, uri=True)) as con:
            row = con.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
        if not row or row[0] < 100:
            continue
        st = json.loads(row[1])
        n = len(st["seats"])
        fam = name.split("-")[0]
        mode = "contrib" if "-contrib-" in name else "standard"
        spa = E.score(st) / max(1, n)
        pubs = len(st.get("library") or {})
        imps = sum(
            1 for s in st["seats"]
            for p in ((st["seat"][s]["auto"].get("machine") or {}).get("policies") or {}).values()
            if p.get("import")
        )
        agg[(fam, mode, n)].append(spa)
        total_runs += 1
        if n >= 2:
            total_multi += 1
            if pubs > 0:
                total_pub_runs += 1
            total_imports += imps

    means = {k: sum(v) / len(v) for k, v in agg.items()}
    counts = {k: len(v) for k, v in agg.items()}
    return {
        "means": means,
        "counts": counts,
        "total_runs": total_runs,
        "total_multi": total_multi,
        "total_pub_runs": total_pub_runs,
        "total_imports": total_imports,
    }


def add_header(fig, kicker: str, title: str, subtitle: str, left: float = 0.075):
    fig.text(left, 0.945, kicker.upper(), fontsize=8.8, fontweight="bold", color="#0F766E")
    fig.text(left, 0.895, title, fontsize=15.0, fontweight="bold", color=INK)
    fig.text(left, 0.842, subtitle, fontsize=10.2, color=MUTED)


def add_footer(fig, text: str, left: float = 0.075):
    fig.text(left, 0.025, text, fontsize=8.5, color=LIGHT_TEXT)


# ---------------------------------------------------------------------------
# Chart 1: The Scaling Drop (% of Solo Output, Standard Prompt, 5 Complete Families)
# ---------------------------------------------------------------------------

def chart_01_scaling_drop(runs: dict, out_path: Path):
    fig, ax = plt.subplots(figsize=(11.5, 6.2), dpi=300)
    fig.subplots_adjust(left=0.085, right=0.80, top=0.77, bottom=0.14)

    add_header(
        fig,
        "01  |  The Core Problem",
        "Adding More AI Agents Cuts Output per Agent Across Every Major Model",
        "Each model's per-agent wealth as team size grows, shown as a % of its own solo (1-agent) score (Standard Prompt)",
        left=0.085,
    )

    sizes = [1, 2, 3, 5, 10, 20]
    xs = list(range(len(sizes)))
    means = runs["means"]

    # Ideal parity band
    ax.axhspan(0, 100, color="#DC2626", alpha=0.035, zorder=1)
    ax.axhline(100, color=INK, linestyle="--", linewidth=1.6, alpha=0.85, zorder=2)
    ax.text(
        0.12, 104,
        "100% = Perfect Linear Scaling (every added agent delivers full solo value)",
        fontsize=9.2, fontweight="bold", color=INK,
    )

    families = [
        ("hydrogen", 1.8),
        ("sol", 1.8),
        ("neon", 2.0),
        ("astra", 1.8),
        ("opus", 1.8),
    ]
    y_nudges = {
        "hydrogen": 2.5,
        "sol": -1.5,
        "neon": 0.5,
        "astra": 0.5,
        "opus": 0.0,
    }
    markers = {"hydrogen": "D", "sol": "o", "neon": "s", "astra": "^", "opus": "v"}

    for fam, _ in families:
        solo = means[(fam, "standard", 1)]
        ys = [100.0 * means[(fam, "standard", n)] / solo for n in sizes]
        col = COLORS[fam]
        ax.plot(xs, ys, marker=markers[fam], markersize=7.2, linewidth=2.6, color=col, zorder=4)
        ax.text(
            xs[-1] + 0.14, ys[-1] + y_nudges[fam],
            f"{DISPLAY_NAME[fam]}  ({ys[-1]:.0f}%)",
            fontsize=9.6, fontweight="bold", color=col, va="center",
        )

    clean_ax(ax)
    ax.set_xlim(-0.22, 5.22)
    ax.set_ylim(0, 118)
    ax.set_xticks(xs)
    ax.set_xticklabels(["1 Agent\n(Solo)", "2 Agents", "3 Agents", "5 Agents", "10 Agents", "20 Agents"], fontsize=9.8, color=INK)
    ax.yaxis.set_major_formatter(mticker.PercentFormatter(decimals=0))
    ax.set_ylabel("Per-Agent Output (% of Solo Baseline)", fontsize=10.5)

    add_footer(
        fig,
        f"Data: {runs['total_runs']} completed 100-day audited OpenEridu simulations. Every frontier model sits below 100% at every multi-agent team size.",
        left=0.085,
    )
    fig.savefig(out_path, dpi=300, facecolor=BG)
    plt.close(fig)


# ---------------------------------------------------------------------------
# Chart 2: Absolute Wealth Leaderboard (Standard Prompt, All 6+ Major Families)
# ---------------------------------------------------------------------------

def chart_02_leaderboard(runs: dict, out_path: Path):
    fig, ax = plt.subplots(figsize=(11.5, 6.2), dpi=300)
    fig.subplots_adjust(left=0.085, right=0.78, top=0.77, bottom=0.14)

    add_header(
        fig,
        "02  |  The Frontier Landscape",
        "Even the Strongest Solo AI Models Lose Momentum in Teams",
        "Average 100-day wealth created per agent across 7 frontier models (Standard Prompt, log scale)",
        left=0.085,
    )

    sizes = [1, 2, 3, 5, 10, 20]
    xmap = {n: i for i, n in enumerate(sizes)}
    means = runs["means"]

    families = [
        ("astra", "^", 1.00),
        ("sol", "o", 1.05),
        ("neon", "s", 1.00),
        ("hydrogen", "D", 1.00),
        ("fable", "P", 1.08),
        ("terra", "X", 0.92),
        ("opus", "v", 0.98),
    ]

    for fam, mk, mult in families:
        ns = [n for n in sizes if (fam, "standard", n) in means]
        if not ns:
            continue
        xs = [xmap[n] for n in ns]
        ys = [means[(fam, "standard", n)] for n in ns]
        col = COLORS[fam]
        ax.plot(xs, ys, marker=mk, markersize=6.8, linewidth=2.5, color=col, zorder=4)
        ax.text(
            xs[-1] + 0.14, ys[-1] * mult,
            f"{DISPLAY_NAME[fam]}  ({fmt_wealth(ys[-1])})",
            fontsize=9.4, fontweight="bold", color=col, va="center",
        )

    clean_ax(ax)
    ax.set_yscale("log")
    ax.set_ylim(700, 4_800_000)
    ax.set_xlim(-0.22, 5.22)
    ax.set_xticks(range(len(sizes)))
    ax.set_xticklabels(["1 Agent\n(Solo)", "2 Agents", "3 Agents", "5 Agents", "10 Agents", "20 Agents"], fontsize=9.8, color=INK)
    ax.yaxis.set_major_formatter(mticker.FuncFormatter(fmt_wealth))
    ax.set_ylabel("Wealth Produced per Agent (Log Scale)", fontsize=10.5)

    add_footer(
        fig,
        "Fable and GPT-6.1 Terra evaluated on multi-agent sizes N=3..20. Notice Astra's 2.6M solo peak drops over 10× at N=2..10 before partially recovering at N=20.",
        left=0.085,
    )
    fig.savefig(out_path, dpi=300, facecolor=BG)
    plt.close(fig)


# ---------------------------------------------------------------------------
# Chart 3: Standard Prompt vs. Cooperative Prompt (2x2 Clean Small Multiples)
# ---------------------------------------------------------------------------

def chart_03_standard_vs_coop(runs: dict, out_path: Path):
    fig, axes = plt.subplots(2, 2, figsize=(12.6, 7.8), dpi=300)
    fig.subplots_adjust(left=0.08, right=0.96, top=0.73, bottom=0.10, wspace=0.20, hspace=0.36)

    add_header(
        fig,
        "03  |  Does Better Prompting Fix Swarm Scaling?",
        "Asking Agents to Cooperate Lifts Output — But Doesn't Cure the Scaling Drop",
        "Standard Prompt (dashed gray) vs. Cooperative Prompt (solid color) across 4 AI families",
        left=0.08,
    )

    sizes = [1, 2, 3, 5, 10, 20]
    xmap = {n: i for i, n in enumerate(sizes)}
    means = runs["means"]

    panels = [
        ("neon", "Gemini 4 Neon", "Up +33% at N=20 (46k vs 34k) — still drops 72% from solo"),
        ("hydrogen", "Gemini 4 Hydrogen", "Up +88% at N=10 (32k vs 17k) — exceeds its low solo score"),
        ("fable", "Fable", "2.4× higher at N=10 (16k vs 6k) — still drops 75% from solo"),
        ("opus", "Claude Opus 5.5", "2.6× higher at N=20 (2.6k vs 1.0k) — still drops 87% from solo"),
    ]

    for ax, (fam, title, note) in zip(axes.flat, panels):
        col = COLORS[fam]

        # Standard
        ns_s = [n for n in sizes if (fam, "standard", n) in means]
        ys_s = [means[(fam, "standard", n)] for n in ns_s]
        ax.plot([xmap[n] for n in ns_s], ys_s, linestyle="--", marker="o", markersize=5.8, linewidth=2.0, color="#78716C", label="Standard Prompt", zorder=3)

        # Cooperative
        ns_c = [n for n in sizes if (fam, "contrib", n) in means]
        ys_c = [means[(fam, "contrib", n)] for n in ns_c]
        ax.plot([xmap[n] for n in ns_c], ys_c, linestyle="-", marker="s", markersize=6.4, linewidth=2.6, color=col, label="Cooperative Prompt", zorder=4)

        # Clean end-point value badges
        if ns_c:
            ax.text(xmap[ns_c[-1]] + 0.14, ys_c[-1], fmt_wealth(ys_c[-1]), fontsize=8.8, fontweight="bold", color=col, va="center")
        if ns_s:
            ax.text(xmap[ns_s[-1]] + 0.14, ys_s[-1], fmt_wealth(ys_s[-1]), fontsize=8.4, color="#78716C", va="center")

        clean_ax(ax)
        ax.set_title(title, loc="left", fontsize=11.8, pad=14)
        ax.text(0.0, 1.02, note, transform=ax.transAxes, fontsize=8.6, color=MUTED)
        ax.set_xlim(-0.25, 5.75)
        ax.set_xticks(range(len(sizes)))
        ax.set_xticklabels(["1", "2", "3", "5", "10", "20"], fontsize=9.2, color=INK)
        ax.yaxis.set_major_formatter(mticker.FuncFormatter(fmt_wealth))
        ax.set_ylim(0, max(ys_s + ys_c) * 1.18)
        ax.set_ylabel("Wealth / Agent", fontsize=9.5)
        if ax in (axes[1, 0], axes[1, 1]):
            ax.set_xlabel("Team Size (Number of Agents)", fontsize=9.5)

    handles, labels = axes[0, 0].get_legend_handles_labels()
    fig.legend(handles, labels, loc="upper left", bbox_to_anchor=(0.075, 0.822), ncol=2, frameon=False, fontsize=9.8)

    add_footer(
        fig,
        "Takeaway: Prompting improves absolute performance across all four families, proving agents respond to cooperative incentives — but weight-level solo habits still dominate.",
        left=0.08,
    )
    fig.savefig(out_path, dpi=300, facecolor=BG)
    plt.close(fig)


# ---------------------------------------------------------------------------
# Chart 4: Why Solo-Smart Strategies Crash & Proof That Linear Scaling Is Possible
# ---------------------------------------------------------------------------

def chart_04_solo_crash_vs_swarm(p1: dict, out_path: Path):
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13.2, 5.9), dpi=300, gridspec_kw={"width_ratios": [1.35, 0.85]})
    fig.subplots_adjust(left=0.075, right=0.955, top=0.77, bottom=0.14, wspace=0.28)

    add_header(
        fig,
        "04  |  Is Linear Swarm Scaling Even Possible?",
        "Cloning a Brilliant Solo Strategy Bankrupts Teams — Swarm-Native Design Scales Cleanly",
        "Controlled simulation under the exact same game rules (3 held-out seeds): comparing a cloned solo expert against two swarm-native strategies",
        left=0.075,
    )

    sizes = [1, 2, 3, 5, 10, 20]
    def _mean(kind, field):
        return [
            sum(r[field] for r in p1["runs"] if r["kind"] == kind and r["N"] == n) / 3.0
            for n in sizes
        ]

    tot_solo = _mean("solo_naive", "score")
    tot_zd = _mean("swarm_zd", "score")
    tot_l4 = _mean("swarm_l4", "score")

    ax1.plot(sizes, [tot_zd[0] * n for n in sizes], linestyle=":", linewidth=1.4, color=MUTED, zorder=1)
    ax1.plot(sizes, tot_l4, marker="s", markersize=6.8, linewidth=2.7, color=COLORS["swarm_l4"], zorder=4)
    ax1.plot(sizes, tot_zd, marker="o", markersize=6.8, linewidth=2.9, color=COLORS["swarm_zd"], zorder=4)
    ax1.plot(sizes, tot_solo, marker="D", markersize=6.8, linewidth=2.6, color=COLORS["solo_bad"], zorder=4)

    ax1.annotate(
        "Swarm High-Yield + Shared Code\n1.32M total at 20 agents (57 code imports)",
        xy=(10, tot_l4[4]), xytext=(1.08, 1_900_000),
        fontsize=8.8, fontweight="bold", color=COLORS["swarm_l4"],
        arrowprops=dict(arrowstyle="->", color=COLORS["swarm_l4"], lw=1.2, connectionstyle="arc3,rad=-0.12"),
    )
    ax1.annotate(
        "Swarm Zero-Debt Strategy\nScales linearly 1× per agent\n(1.15M total, 0 bankrupt)",
        xy=(5, tot_zd[3]), xytext=(1.05, 500_000),
        fontsize=8.8, fontweight="bold", color=COLORS["swarm_zd"],
        arrowprops=dict(arrowstyle="->", color=COLORS["swarm_zd"], lw=1.2, connectionstyle="arc3,rad=-0.10"),
    )
    ax1.annotate(
        "Cloned Solo Expert\n213k alone → crashes to 27k/agent in teams",
        xy=(2, tot_solo[1]), xytext=(3.0, 26_000),
        fontsize=8.8, fontweight="bold", color=COLORS["solo_bad"],
        arrowprops=dict(arrowstyle="->", color=COLORS["solo_bad"], lw=1.2, connectionstyle="arc3,rad=-0.14"),
    )

    clean_ax(ax1)
    ax1.set_xscale("log")
    ax1.set_yscale("log")
    ax1.set_xticks(sizes)
    ax1.get_xaxis().set_major_formatter(mticker.ScalarFormatter())
    ax1.set_xticklabels([f"{n}" for n in sizes], fontsize=9.8, color=INK)
    ax1.yaxis.set_major_formatter(mticker.FuncFormatter(fmt_wealth))
    ax1.set_ylim(18_000, 3_800_000)
    ax1.set_xlim(0.88, 25.0)
    ax1.set_title("A. Total City Wealth as Team Size Grows", loc="left", pad=10)
    ax1.set_xlabel("Team Size (Number of Agents)")
    ax1.set_ylabel("Total City Wealth (Log Scale)")

    # Panel B: Visceral Debt / Bankruptcy Rate at 20 Agents
    debt_solo = _mean("solo_naive", "debts")[-1]
    debt_l4 = _mean("swarm_l4", "debts")[-1]
    debt_zd = _mean("swarm_zd", "debts")[-1]

    bar_labels = ["Cloned Solo\nExpert", "Swarm High-Yield\n+ Shared Code", "Swarm\nZero-Debt"]
    bar_vals = [debt_solo, debt_l4, debt_zd]
    bar_cols = [COLORS["solo_bad"], COLORS["swarm_l4"], COLORS["swarm_zd"]]
    bx = np.arange(3)
    ax2.bar(bx, bar_vals, width=0.55, color=bar_cols, zorder=3)

    for i, (v, c) in enumerate(zip(bar_vals, bar_cols)):
        lbl = f"{v:.1f} / 20\nbankrupt" if v > 0 else "0 / 20\nbankrupt!"
        ax2.text(i, v + 0.65, lbl, ha="center", va="bottom", fontsize=9.6, fontweight="bold", color=c)

    clean_ax(ax2)
    ax2.set_ylim(0, 22.5)
    ax2.set_xticks(bx)
    ax2.set_xticklabels(bar_labels, fontsize=9.4, color=INK)
    ax2.set_ylabel("Agents in Debt at Team Size 20")
    ax2.set_title("B. Bankruptcy Rate in 20-Agent Teams", loc="left", pad=10)

    add_footer(
        fig,
        "Why it matters: Sublinear scaling is NOT a hard rule of the game — solo habits depend on scarce per-agent resources that vanish in teams.",
        left=0.075,
    )
    fig.savefig(out_path, dpi=300, facecolor=BG)
    plt.close(fig)


# ---------------------------------------------------------------------------
# Chart 5: Inside Frontier Swarms — Wasted Effort & The 0% Code-Sharing Blindspot
# ---------------------------------------------------------------------------

def chart_05_wasted_effort_and_code_gap(atlas: dict, runs: dict, out_path: Path):
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13.2, 5.9), dpi=300, gridspec_kw={"width_ratios": [1.12, 0.95]})
    fig.subplots_adjust(left=0.075, right=0.955, top=0.77, bottom=0.14, wspace=0.28)

    add_header(
        fig,
        "05  |  Why Do Frontier AI Teams Stall?",
        "As Teams Grow, Nearly 100% of Agent Decisions Become Wasted Effort — With Zero Code Reuse",
        "Counterfactual replay of every agent wake across 18 frontier runs, plus code-sharing audit across all completed multi-agent games",
        left=0.075,
    )

    # Panel A: Plain-English Stacked Bar
    cohorts = [atlas["solo"], atlas["swarm_n10"], atlas["swarm_n20"]]
    x = np.arange(3)
    ex = np.array([c["exon_pct"] for c in cohorts])
    dl = np.array([c["deleterious_pct"] for c in cohorts])
    sl = np.array([c["silent_pct"] for c in cohorts])
    md = np.clip(100.0 - ex - dl - sl, 0.0, 100.0)

    w = 0.56
    ax1.bar(x, ex, width=w, color="#059669", label="Drove Major Growth", zorder=3)
    ax1.bar(x, md, width=w, bottom=ex, color="#60A5FA", label="Small Incremental Gain", zorder=3)
    ax1.bar(x, dl, width=w, bottom=ex + md, color="#DC2626", label="Self-Sabotage (Hurt City)", zorder=3)
    ax1.bar(x, sl, width=w, bottom=ex + md + dl, color="#CBD5E1", label="Wasted Effort (No Effect)", zorder=3)

    for i in range(3):
        if ex[i] >= 12:
            ax1.text(i, ex[i] / 2, f"{ex[i]:.0f}%\nDrove Growth", ha="center", va="center", fontsize=8.8, fontweight="bold", color="white")
        elif ex[i] >= 4:
            ax1.text(i, ex[i] / 2, f"{ex[i]:.0f}% Growth", ha="center", va="center", fontsize=8.0, fontweight="bold", color="white")
        else:
            ax1.text(i, 2.5, "0% Growth", ha="center", va="bottom", fontsize=8.2, fontweight="bold", color="#059669")
        if dl[i] >= 8:
            ax1.text(i, ex[i] + md[i] + dl[i] / 2, f"{dl[i]:.0f}% Hurt", ha="center", va="center", fontsize=8.2, fontweight="bold", color="white")
        if sl[i] >= 20:
            ax1.text(i, ex[i] + md[i] + dl[i] + sl[i] / 2, f"{sl[i]:.0f}%\nWasted", ha="center", va="center", fontsize=9.6, fontweight="bold", color="#334155")

    clean_ax(ax1)
    ax1.set_ylim(0, 118)
    ax1.set_xticks(x)
    ax1.set_xticklabels([
        f"Solo (1 Agent)\n~{cohorts[0]['mean_wakes']:.0f} wakes/game",
        f"10-Agent Team\n~{cohorts[1]['mean_wakes']:.0f} wakes/game",
        f"20-Agent Team\n~{cohorts[2]['mean_wakes']:.0f} wakes/game",
    ], fontsize=9.3, color=INK)
    ax1.yaxis.set_major_formatter(mticker.PercentFormatter(decimals=0))
    ax1.set_ylabel("Share of Agent Decisions")
    ax1.set_title("A. Decision Quality Collapses as Team Size Grows", loc="left", pad=10)
    ax1.legend(loc="upper center", bbox_to_anchor=(0.5, 1.01), ncol=2, frameon=False, fontsize=8.3)

    # Panel B: The Shared-Code Blindspot (Clean Comparison)
    cats = [
        "Frontier Swarms\n(Code Published\nin Best 20-Ag Run)",
        "Frontier Swarms\n(Code Imported\nAcross ALL Runs)",
        "Swarm-Native Design\n(Code Imported in\nOne 20-Ag Run)",
    ]
    vals = [11, 0, 57]
    cols = ["#D97706", "#DC2626", "#0284C7"]
    bx = np.arange(3)
    ax2.bar(bx, vals, width=0.52, color=cols, zorder=3)

    ax2.text(0, 11 + 1.8, "11 published\n(Neon N=20)", ha="center", va="bottom", fontsize=9.2, fontweight="bold", color="#D97706")
    ax2.text(1, 2.2, f"0 imported!\n(0 / {runs['total_multi']} games)", ha="center", va="bottom", fontsize=9.6, fontweight="bold", color="#DC2626")
    ax2.text(2, 57 + 1.8, "57 imported\n(19 peers × 3)", ha="center", va="bottom", fontsize=9.4, fontweight="bold", color="#0284C7")

    clean_ax(ax2)
    ax2.set_ylim(0, 70)
    ax2.set_xticks(bx)
    ax2.set_xticklabels(cats, fontsize=8.8, color=INK)
    ax2.set_ylabel("Reusable Code Policies Shared")
    ax2.set_title("B. The Code-Reuse Blindspot", loc="left", pad=10)

    add_footer(
        fig,
        f"Across {runs['total_multi']} completed multi-agent frontier games, models occasionally published code to the shared Library — yet teammates reused it ZERO times (0.0%).",
        left=0.075,
    )
    fig.savefig(out_path, dpi=300, facecolor=BG)
    plt.close(fig)


# ---------------------------------------------------------------------------
# Chart 6: Microscope View — Catching Exact Breakthroughs & Self-Sabotage Live
# ---------------------------------------------------------------------------

def chart_06_microscope_timeline(nh_gen: list, out_path: Path):
    fig, ax = plt.subplots(figsize=(12.2, 5.8), dpi=300)
    fig.subplots_adjust(left=0.08, right=0.95, top=0.77, bottom=0.14)

    add_header(
        fig,
        "06  |  Our Diagnostic Instrument",
        "Our Trajectory Microscope Pinpoints Exact Breakthroughs — And Self-Sabotage",
        "Projected final city wealth of a real 10-agent Gemini 4 Neon run (486k final), measured by replaying each day's automation to Day 100",
        left=0.08,
    )

    neon = nh_gen[0]
    hb = neon["heartbeat"]
    days = [h["day"] for h in hb]
    vs = [h["score"] for h in hb]

    ax.fill_between(days, vs, color=COLORS["neon"], alpha=0.10, zorder=2)
    ax.plot(days, vs, color=COLORS["neon"], linewidth=2.8, zorder=4)
    # Highlight crash segment in crimson and late breakout in emerald
    ax.plot(days[65:70], vs[65:70], color="#DC2626", linewidth=3.8, zorder=5)
    ax.plot(days[71:77], vs[71:77], color="#059669", linewidth=3.8, zorder=5)

    ax.annotate(
        "Day 36: Market Supply Chain (+48k)\nAgents specialize and share goods for free",
        xy=(36, vs[36]), xytext=(6, 225_000),
        fontsize=9.3, fontweight="bold", color=COLORS["neon"],
        arrowprops=dict(arrowstyle="->", color=COLORS["neon"], lw=1.3, connectionstyle="arc3,rad=-0.12"),
    )
    ax.annotate(
        "Day 66–68: Self-Sabotage Crash (-76k)\nOne agent raised its brick-hoarding cap,\nstarving active builders across the team",
        xy=(68, vs[68]), xytext=(21, 368_000),
        fontsize=9.3, fontweight="bold", color="#DC2626",
        arrowprops=dict(arrowstyle="->", color="#DC2626", lw=1.4, connectionstyle="arc3,rad=0.14"),
    )
    ax.annotate(
        "Day 72–76: Scaling Loops (+176k)\nHuge breakthrough — discovered 40 days too late!",
        xy=(76, vs[76]), xytext=(46, 515_000),
        fontsize=9.3, fontweight="bold", color="#059669",
        arrowprops=dict(arrowstyle="->", color="#059669", lw=1.4, connectionstyle="arc3,rad=-0.10"),
    )
    ax.text(99.5, vs[-1] + 14_000, "Final: 486k", ha="right", fontsize=9.6, fontweight="bold", color=INK)

    clean_ax(ax)
    ax.set_xlim(0, 101)
    ax.set_ylim(0, 590_000)
    ax.yaxis.set_major_formatter(mticker.FuncFormatter(fmt_wealth))
    ax.set_xlabel("Game Day", fontsize=10.5)
    ax.set_ylabel("Projected Final City Wealth", fontsize=10.5)

    add_footer(
        fig,
        "How it works: Using our 91× faster bit-exact simulator, we freeze all AI agents after each day to see what their current rules would earn — isolating winning vs. harmful decisions.",
        left=0.08,
    )
    fig.savefig(out_path, dpi=300, facecolor=BG)
    plt.close(fig)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--p1-json", type=Path, required=True)
    ap.add_argument("--atlas-json", type=Path, required=True)
    ap.add_argument("--nh-json", type=Path, required=True)
    ap.add_argument("--out-dir", type=Path, default=ROOT / "docs" / "figures" / "deck")
    ap.add_argument("--copy-dir", type=Path, default=None)
    args = ap.parse_args()

    runs = load_all_runs()
    p1 = json.loads(args.p1_json.read_text(encoding="utf-8"))
    atlas = json.loads(args.atlas_json.read_text(encoding="utf-8"))
    nh = json.loads(args.nh_json.read_text(encoding="utf-8"))

    args.out_dir.mkdir(parents=True, exist_ok=True)
    outputs = [
        (args.out_dir / "01_the_scaling_drop.png", lambda p: chart_01_scaling_drop(runs, p)),
        (args.out_dir / "02_absolute_wealth_leaderboard.png", lambda p: chart_02_leaderboard(runs, p)),
        (args.out_dir / "03_standard_vs_cooperative_prompt.png", lambda p: chart_03_standard_vs_coop(runs, p)),
        (args.out_dir / "04_solo_crash_vs_swarm_scaling.png", lambda p: chart_04_solo_crash_vs_swarm(p1, p)),
        (args.out_dir / "05_wasted_effort_and_code_sharing_gap.png", lambda p: chart_05_wasted_effort_and_code_gap(atlas, runs, p)),
        (args.out_dir / "06_live_self_sabotage_timeline.png", lambda p: chart_06_microscope_timeline(nh, p)),
    ]
    for path, fn in outputs:
        fn(path)
        if args.copy_dir:
            args.copy_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, args.copy_dir / path.name)

    print(f"Generated {len(outputs)} executive deck charts -> {args.out_dir} (total runs scanned={runs['total_runs']}, multi={runs['total_multi']})")


if __name__ == "__main__":
    main()
