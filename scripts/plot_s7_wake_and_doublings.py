"""
Open Eridu Sprint 7 Bonus Publication Figures:
  1. docs/figures/fig_s7_wake_collapse_curves.png
     Continuous smoothed daily % of swarm awake (Days 1 to 100) across 5 contrasting
     models computed directly from real runs/*/run.sqlite committed wakes, highlighting
     voluntary sleep collapse and the Day 100 "Minds go quiet" cliff.
  2. docs/figures/fig_s7_act2_compounding_doublings.png
     Exact Act II compounding doubling staircases (Days 100 to 400, 2x to 128x)
     comparing Episode 1 (astra-castle-n20-02 vs n20-01), Episode 2 (astra-castle-n3-02
     vs n3-01), and Episode 3 (neon-solo-01-b reversal vs sol-solo-01-b).

Usage:
  python scripts/plot_s7_wake_and_doublings.py
"""

from __future__ import annotations

import json
import os
import sqlite3
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
import matplotlib.gridspec as gridspec
import matplotlib.ticker as mticker
from matplotlib.lines import Line2D
import numpy as np

# ---------------------------------------------------------------------------
# Paths (resolved portably relative to this script, with env var overrides)
# ---------------------------------------------------------------------------
REPO_E11 = Path(os.environ.get("ERIDU_E11_ROOT") or Path(__file__).resolve().parents[1])
REPO_ERIDU = Path(os.environ.get("ERIDU_VIEWER_ROOT") or (REPO_E11.parent / "Eridu"))
CORPUS_PATH = REPO_ERIDU / "viewer" / "public" / "corpus" / "eridu-all-runs-corpus.json"
RUNS_DIR = REPO_E11 / "runs"
FIGURES_DIR = REPO_E11 / "docs" / "figures"

# ---------------------------------------------------------------------------
# Archival Parchment & Dawn Palette (no retired coral accent)
# ---------------------------------------------------------------------------
PARCHMENT_BG = "#faf6ee"
IVORY_PANEL = "#fffdf8"
INK = "#1e1914"
INK_MUTED = "#5c544b"
HAIRLINE = "#d4cbbd"
GRID_LINE = "#e6dfd2"

DAWN_ORANGE = "#f08a45"
DAWN_INK = "#b4541c"
LAPIS = "#24476e"
LAPIS_SOFT = "#557ca3"
KILN_VERMILION = "#994226"
OCHRE = "#c2882b"
SAGE = "#4a7352"
PLUM = "#6b557c"


def apply_archival_style() -> None:
    plt.rcParams.update({
        "figure.facecolor": PARCHMENT_BG,
        "axes.facecolor": IVORY_PANEL,
        "axes.edgecolor": HAIRLINE,
        "axes.linewidth": 0.9,
        "axes.labelcolor": INK,
        "axes.titlecolor": INK,
        "xtick.color": INK_MUTED,
        "ytick.color": INK_MUTED,
        "text.color": INK,
        "font.family": "DejaVu Sans",
        "font.size": 9.4,
        "axes.titlesize": 11.0,
        "axes.titleweight": "bold",
        "axes.labelsize": 9.4,
        "xtick.labelsize": 8.5,
        "ytick.labelsize": 8.5,
        "legend.fontsize": 8.2,
        "legend.frameon": True,
        "legend.facecolor": IVORY_PANEL,
        "legend.edgecolor": HAIRLINE,
        "savefig.facecolor": PARCHMENT_BG,
        "savefig.dpi": 240,
    })


def clean_axes(ax: plt.Axes, grid_axis: str = "both") -> None:
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color(HAIRLINE)
    ax.spines["bottom"].set_color(HAIRLINE)
    if grid_axis in ("x", "y", "both"):
        ax.grid(True, axis=grid_axis, color=GRID_LINE, linewidth=0.7, linestyle="-", zorder=0)
        ax.set_axisbelow(True)


def smooth_centered(arr: np.ndarray, window: int = 7) -> np.ndarray:
    """Edge-preserving centered moving average over Days 1..100."""
    n = len(arr)
    half = window // 2
    out = np.zeros(n, dtype=float)
    for i in range(n):
        lo = max(0, i - half)
        hi = min(n, i + half + 1)
        out[i] = float(np.mean(arr[lo:hi]))
    return out


# ---------------------------------------------------------------------------
# Data Extraction from run.sqlite (Committed Daily Wakes)
# ---------------------------------------------------------------------------
def extract_daily_awake_pct(run_name: str, n_seats: int) -> np.ndarray | None:
    sq = RUNS_DIR / run_name / "run.sqlite"
    if not sq.is_file():
        return None
    con = sqlite3.connect(f"file:{sq}?mode=ro", uri=True)
    try:
        cur = con.cursor()
        # Use the latest (committed) try per day from tries, counting distinct accepted seats
        rows = cur.execute(
            """
            SELECT a.day, COUNT(DISTINCT a.seat)
            FROM attempts a
            JOIN (SELECT day, MAX(try) AS max_try FROM tries GROUP BY day) t
              ON a.day = t.day AND a.try = t.max_try
            WHERE a.accepted = 1 AND a.day BETWEEN 1 AND 100
            GROUP BY a.day
            """
        ).fetchall()
    finally:
        con.close()

    daily = np.zeros(100, dtype=float)
    for d, cnt in rows:
        if 1 <= d <= 100:
            daily[d - 1] = min(100.0, (cnt / max(1, n_seats)) * 100.0)
    return daily


def collect_wake_curves(corpus: dict[str, Any]) -> dict[str, dict[str, Any]]:
    target_models = [
        ("GPT-6.2 Astra", DAWN_ORANGE, "-", 2.6),
        ("GPT-6.3 Astra", DAWN_INK, "--", 2.4),
        ("Gemini 4 Neon", LAPIS, "-", 2.4),
        ("Claude Opus 5.5", SAGE, "-", 2.4),
        ("GPT-6.2 Sol", PLUM, "-", 2.6),
    ]

    runs_by_model: dict[str, list[tuple[str, int]]] = {m: [] for m, _, _, _ in target_models}
    for r in corpus["runs"]:
        m = r["model"]
        if m in runs_by_model:
            runs_by_model[m].append((r["name"], int(r["n"])))

    # Add the 2 completed GPT-6.3 Astra contrib runs present under Eridu-e11/runs/
    for a63_name, a63_n in [("astra63-contrib-n10-01", 10), ("astra63-contrib-solo-01-a", 1)]:
        if (RUNS_DIR / a63_name / "run.sqlite").is_file():
            runs_by_model["GPT-6.3 Astra"].append((a63_name, a63_n))

    out: dict[str, dict[str, Any]] = {}
    for m, col, ls, lw in target_models:
        mat = []
        for rname, n_seats in runs_by_model[m]:
            vec = extract_daily_awake_pct(rname, n_seats)
            if vec is not None:
                mat.append(vec)
        arr = np.vstack(mat)
        raw_mean = np.mean(arr, axis=0)
        raw_sem = np.std(arr, axis=0, ddof=1) / np.sqrt(len(mat)) if len(mat) > 1 else np.zeros(100)
        sm = smooth_centered(raw_mean, window=7)
        sm_sem = smooth_centered(raw_sem, window=7)
        early = float(np.mean(arr[:, :10]))
        mid = float(np.mean(arr[:, 10:50]))
        late = float(np.mean(arr[:, 50:100]))
        overall = float(np.mean(arr))
        zero_wake_days = float(np.mean(np.sum(arr == 0.0, axis=1)))
        out[m] = {
            "color": col,
            "ls": ls,
            "lw": lw,
            "n_runs": len(mat),
            "raw_mean": raw_mean,
            "smooth": sm,
            "smooth_sem": sm_sem,
            "early_d1_10": early,
            "mid_d11_50": mid,
            "late_d51_100": late,
            "overall": overall,
            "mean_zero_wake_days": zero_wake_days,
            "note": "contrib only" if m == "GPT-6.3 Astra" else "corpus",
        }
    return out


# ---------------------------------------------------------------------------
# Bonus Figure 1: Wake Collapse Curves
# ---------------------------------------------------------------------------
def plot_wake_collapse_curves(wakes: dict[str, dict[str, Any]], out_path: Path) -> None:
    apply_archival_style()
    fig = plt.figure(figsize=(15.4, 8.8))
    gs = gridspec.GridSpec(
        1, 2, figure=fig,
        width_ratios=[1.85, 1.0],
        left=0.062, right=0.972, top=0.775, bottom=0.105,
        wspace=0.28,
    )

    fig.text(
        0.062, 0.946,
        "Voluntary sleep collapse: how five models amortize intelligence across 100 days",
        fontsize=15.0, fontweight="bold", color=INK,
    )
    fig.text(
        0.062, 0.912,
        "Daily share of swarm awake (%) from run.sqlite committed wakes (7-day centered moving average) leading into the Day 100 shutoff cliff",
        fontsize=9.6, color=INK_MUTED,
    )

    # --- Panel A: Continuous Day 1..100 Curves + Day 100 Act II Cliff ---
    ax_a = fig.add_subplot(gs[0, 0])
    clean_axes(ax_a, "both")
    ax_a.set_title("A. Daily swarm wake trajectory across Act I and the Day 100 shutoff", loc="left", pad=46)

    # Voluntary sleep collapse zone (< 25% awake, Days 25 to 100)
    sleep_zone = mpatches.Rectangle(
        (25, 0), 75, 25,
        facecolor=LAPIS, alpha=0.065, edgecolor=LAPIS_SOFT, linewidth=0.8, linestyle=":", zorder=1,
    )
    ax_a.add_patch(sleep_zone)
    ax_a.text(
        62.5, 4.0,
        "Voluntary sleep collapse zone (< 25% of swarm awake)",
        ha="center", va="bottom", fontsize=8.0, color=LAPIS, fontweight="bold",
        bbox=dict(boxstyle="round,pad=0.22", facecolor=IVORY_PANEL, edgecolor=LAPIS_SOFT, lw=0.6, alpha=0.92),
        zorder=7,
    )

    # Act II post-shutoff shaded strip (Days 100 to 114)
    act2_strip = mpatches.Rectangle(
        (100, 0), 14, 105,
        facecolor=KILN_VERMILION, alpha=0.075, edgecolor="none", zorder=1,
    )
    ax_a.add_patch(act2_strip)
    ax_a.axvline(100, color=KILN_VERMILION, linestyle="--", linewidth=1.6, zorder=4)
    ax_a.text(
        107.0, 56.0,
        "Act II\nMinds go quiet\n0% awake\n(Days 101-400)",
        ha="center", va="center", fontsize=8.1, fontweight="bold", color=KILN_VERMILION,
        bbox=dict(boxstyle="round,pad=0.30", facecolor=IVORY_PANEL, edgecolor=KILN_VERMILION, lw=0.8),
        zorder=8,
    )

    days = np.arange(1, 101)
    # Plot curves + subtle +/- 1 SEM bands for multi-run models
    for m, d in wakes.items():
        col, ls, lw = d["color"], d["ls"], d["lw"]
        sm = d["smooth"]
        if d["n_runs"] >= 10:
            lo = np.clip(sm - d["smooth_sem"], 0, 100)
            hi = np.clip(sm + d["smooth_sem"], 0, 100)
            ax_a.fill_between(days, lo, hi, color=col, alpha=0.10, zorder=2)
        tag = f"{m} (n = {d['n_runs']}, contrib)" if m == "GPT-6.3 Astra" else f"{m} (n = {d['n_runs']})"
        ax_a.plot(days, sm, color=col, linestyle=ls, linewidth=lw, label=f"{tag} | avg {d['overall']:.1f}%", zorder=5)
        # Drop straight to 0 at Day 100 -> 101 cliff
        ax_a.plot([100, 100.5, 114], [sm[-1], 0.0, 0.0], color=col, linestyle=":", linewidth=1.2, alpha=0.55, zorder=3)
        ax_a.scatter([100], [sm[-1]], color=col, s=28, edgecolors=IVORY_PANEL, linewidths=0.7, zorder=6)

    ax_a.annotate(
        "Days 1-10 bootstrap:\nagents wake heavily to author rules",
        xy=(2.5, 91.0), xytext=(12, 95.0),
        fontsize=7.9, color=INK, fontweight="bold", va="center",
        arrowprops=dict(arrowstyle="->", color=INK_MUTED, lw=0.9),
        zorder=8,
    )
    ax_a.annotate(
        "Days 95-100 endgame push",
        xy=(98.5, 49.5), xytext=(72.0, 58.0),
        fontsize=7.7, color=DAWN_INK, fontweight="bold", ha="center",
        arrowprops=dict(arrowstyle="->", color=DAWN_INK, lw=0.9, connectionstyle="arc3,rad=-0.12"),
        zorder=8,
    )

    ax_a.set_xlim(0.5, 114.5)
    ax_a.set_ylim(-2, 106)
    ax_a.set_xticks([1, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100])
    ax_a.set_yticks([0, 25, 50, 75, 100])
    ax_a.get_yaxis().set_major_formatter(mticker.FuncFormatter(lambda v, _: f"{int(v)}%"))
    ax_a.set_xlabel("Simulation day (Act I live wakes, Days 1 to 100; zero wakes after Day 100)")
    ax_a.set_ylabel("Share of swarm awake (%)")
    ax_a.legend(
        loc="lower left", bbox_to_anchor=(0.0, 1.015),
        ncol=3, frameon=True, framealpha=0.95, fontsize=7.6, columnspacing=1.0, handlelength=1.8,
    )

    # --- Panel B: Early (Days 1-10) vs Late (Days 51-100) Wake Amortization Dumbbell ---
    ax_b = fig.add_subplot(gs[0, 1])
    clean_axes(ax_b, "x")
    ax_b.set_title("B. Early vs late Act I wake rate", loc="left", pad=46)

    order_b = sorted(wakes.keys(), key=lambda m: wakes[m]["late_d51_100"])
    ys_b = np.arange(len(order_b))[::-1]

    for y_pos, m in zip(ys_b, order_b):
        d = wakes[m]
        col = d["color"]
        e_val = d["early_d1_10"]
        l_val = d["late_d51_100"]
        ax_b.hlines(y_pos, min(e_val, l_val), max(e_val, l_val), color=col, lw=2.8, alpha=0.75, zorder=3)
        ax_b.scatter([e_val], [y_pos], color=IVORY_PANEL, edgecolors=col, linewidths=1.8, s=66, zorder=5)
        ax_b.scatter([l_val], [y_pos], color=col, edgecolors=INK, linewidths=0.8, s=74, zorder=6)
        ax_b.text(
            max(e_val, l_val) + 2.8, y_pos,
            f"{e_val:.0f}% -> {l_val:.0f}%",
            va="center", ha="left", fontsize=8.2, fontweight="bold", color=col if col != DAWN_ORANGE else DAWN_INK,
        )
        ax_b.text(
            (e_val + l_val) / 2.0, y_pos - 0.28,
            f"100d avg: {d['overall']:.1f}%",
            va="top", ha="center", fontsize=7.5, color=INK_MUTED,
        )

    ax_b.axvline(25, color=LAPIS_SOFT, linestyle=":", linewidth=1.0, zorder=2)
    ax_b.set_yticks(ys_b)
    ax_b.set_yticklabels(
        [f"{m}\n(n={wakes[m]['n_runs']}, contrib)" if m == "GPT-6.3 Astra" else f"{m}\n(n={wakes[m]['n_runs']})" for m in order_b],
        fontsize=8.3,
    )
    ax_b.set_xlim(0, 128)
    ax_b.set_ylim(-1.18, len(order_b) - 0.25)
    ax_b.set_xticks([0, 25, 50, 75, 100])
    ax_b.get_xaxis().set_major_formatter(mticker.FuncFormatter(lambda v, _: f"{int(v)}%"))
    ax_b.set_xlabel("Share of swarm awake (%)")

    leg_b = [
        Line2D([0], [0], marker="o", color="none", markerfacecolor=IVORY_PANEL, markeredgecolor=INK, markeredgewidth=1.5, markersize=6.5, label="Days 1-10 (bootstrap)"),
        Line2D([0], [0], marker="o", color="none", markerfacecolor=INK_MUTED, markeredgecolor=INK, markersize=6.5, label="Days 51-100 (amortized)"),
    ]
    ax_b.legend(handles=leg_b, loc="lower right", frameon=True, framealpha=0.95, fontsize=7.6)

    fig.text(
        0.062, 0.020,
        "Source: Committed accepted wakes extracted directly from runs/*/run.sqlite (attempts joined to final committed tries per day). Shaded ribbons show +/- 1 SEM across runs (n >= 10). GPT-6.3 Astra reflects the 2 completed contrib runs in runs/.",
        fontsize=7.7, color=INK_MUTED,
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=240)
    plt.close(fig)
    print(f"Saved {out_path}", flush=True)


# ---------------------------------------------------------------------------
# Bonus Figure 2: Act II Compounding Doubling Staircases (Episodes 1, 2, 3)
# ---------------------------------------------------------------------------
def get_doubling_steps(series: list[list[int]], base_score: int) -> tuple[list[int], list[float], list[tuple[int, int]]]:
    """Return exact staircase (xs, ys) and list of (power_of_2, hit_day) milestones."""
    hits: list[tuple[int, int]] = []
    for k in range(1, 9):
        mult = 2 ** k
        thresh = base_score * mult
        hit_d = next((d for d, sc in series if sc >= thresh), None)
        if hit_d is not None:
            hits.append((mult, hit_d))
    last_day = series[-1][0]
    step_x = [100]
    step_y = [1.0]
    for mult, d in hits:
        step_x.append(d)
        step_y.append(step_y[-1])
        step_x.append(d)
        step_y.append(float(mult))
    step_x.append(last_day)
    step_y.append(step_y[-1])
    return step_x, step_y, hits


def plot_act2_doublings(corpus: dict[str, Any], out_path: Path) -> None:
    apply_archival_style()
    by_name = {r["name"]: r for r in corpus["runs"]}

    fig = plt.figure(figsize=(16.0, 8.6))
    gs = gridspec.GridSpec(
        1, 3, figure=fig,
        left=0.058, right=0.978, top=0.835, bottom=0.125,
        wspace=0.16,
    )

    fig.text(
        0.058, 0.938,
        "Three hundred days of consequence: Act II doubling staircases across Episodes 1 to 3",
        fontsize=15.0, fontweight="bold", color=INK,
    )
    fig.text(
        0.058, 0.902,
        "Exact zero-intelligence wealth multiples (Score / Day-100 Score, base-2 log scale) and power-of-two doubling rungs (2x to 128x) from eridu-all-runs-corpus.json",
        fontsize=9.6, color=INK_MUTED,
    )

    panels_spec = [
        (
            "Episode 1: The Minds Went Quiet\n(20 agents, GPT-6.2 Astra)",
            "astra-castle-n20-02", DAWN_ORANGE, "Seed 2 (accelerating, 77.1x | 851.7M)",
            "astra-castle-n20-01", LAPIS, "Seed 1 (near-linear, 37.7x | 519.5M)",
            "ep1",
        ),
        (
            "Episode 2: Peak Autonomous Surge\n(3 agents, GPT-6.2 Astra)",
            "astra-castle-n3-02", DAWN_ORANGE, "Seed 2 (record 189.3x | 224.1M)",
            "astra-castle-n3-01", LAPIS, "Seed 1 (accelerating, 35.6x | 6.5M)",
            "ep2",
        ),
        (
            "Episode 3: When the Machine Stops\n(Solo, Seed 1, Sol vs Neon)",
            "sol-solo-01-b", DAWN_ORANGE, "GPT-6.2 Sol (116.5x | 11.9M)",
            "neon-solo-01-b", KILN_VERMILION, "Gemini 4 Neon (1.73x | reversal D129-139)",
            "ep3",
        ),
    ]

    rungs = [1, 2, 4, 8, 16, 32, 64, 128]
    summary_log: list[str] = []

    for idx, (title, r_a, col_a, lbl_a, r_b, col_b, lbl_b, ep_key) in enumerate(panels_spec):
        ax = fig.add_subplot(gs[0, idx])
        clean_axes(ax, "x")
        ax.set_title(title, loc="left", pad=10, fontsize=10.6)

        # Draw crisp horizontal power-of-two doubling rungs
        for rg in rungs:
            ax.axhline(rg, color=GRID_LINE, linewidth=0.9 if rg > 1 else 1.1, linestyle="-" if rg == 1 else "--", zorder=1)

        # Secondary run (B)
        rb = by_name[r_b]
        sb0 = rb["afterlife"]["d100Score"]
        ser_b = rb["afterlife"]["series"]
        xb = [d for d, _ in ser_b]
        yb = [sc / sb0 for _, sc in ser_b]
        stx_b, sty_b, hits_b = get_doubling_steps(ser_b, sb0)

        ax.plot(stx_b, sty_b, color=col_b, lw=1.1, linestyle=":", alpha=0.65, zorder=2)
        ax.plot(xb, yb, color=col_b, lw=2.2, linestyle="--" if ep_key != "ep3" else "-", label=lbl_b, zorder=4)
        for mult, d in hits_b:
            ax.scatter([d], [mult], color=IVORY_PANEL, edgecolors=col_b, linewidths=1.3, s=28, zorder=5)
        ax.scatter([xb[-1]], [yb[-1]], color=col_b, s=36, zorder=6, edgecolors=IVORY_PANEL, lw=0.7)

        # Primary run (A)
        ra = by_name[r_a]
        sa0 = ra["afterlife"]["d100Score"]
        ser_a = ra["afterlife"]["series"]
        xa = [d for d, _ in ser_a]
        ya = [sc / sa0 for _, sc in ser_a]
        stx_a, sty_a, hits_a = get_doubling_steps(ser_a, sa0)

        ax.plot(stx_a, sty_a, color=col_a, lw=1.4, linestyle="-", alpha=0.45, zorder=3)
        ax.plot(xa, ya, color=col_a, lw=2.6, label=lbl_a, zorder=5)
        for mult, d in hits_a:
            ax.scatter([d], [mult], color=col_a, edgecolors=INK, linewidths=0.8, s=42, zorder=7)
            # Label each doubling day cleanly to the left-above the step corner
            ax.annotate(
                f"D{d}",
                xy=(d, mult),
                xytext=(-6, 7),
                textcoords="offset points",
                fontsize=7.6, fontweight="bold", color=DAWN_INK, ha="right", va="bottom",
                zorder=8,
            )
        ax.scatter([xa[-1]], [ya[-1]], color=DAWN_INK, s=44, zorder=8, edgecolors=IVORY_PANEL, lw=0.8)

        summary_log.append(
            f"{ep_key}: {r_a} ({ya[-1]:.2f}x, {len(hits_a)} doublings {hits_a}) vs {r_b} ({yb[-1]:.2f}x, {len(hits_b)} doublings {hits_b})"
        )

        # Panel-specific crisp grounded annotations
        if ep_key == "ep1":
            # Raw-wealth overtake on Day 167 (113.97M vs 113.69M)
            y167 = next(sc for d, sc in ser_a if d == 167) / sa0
            ax.axvline(167, color=INK_MUTED, linestyle=":", lw=1.0, zorder=2)
            ax.annotate(
                "Day 167 raw-wealth overtake\n114.0M vs 113.7M\n(Seed 2 trailed 20% at Day 100)",
                xy=(167, y167),
                xytext=(195, 2.3),
                fontsize=7.7, fontweight="bold", color=DAWN_INK,
                bbox=dict(boxstyle="round,pad=0.30", facecolor=IVORY_PANEL, edgecolor=DAWN_ORANGE, lw=0.8),
                arrowprops=dict(arrowstyle="->", color=DAWN_INK, lw=0.95, connectionstyle="arc3,rad=-0.15"),
                zorder=9,
            )
            ax.text(394, 77.1 * 1.16, "6 doublings\n77.1x", ha="right", va="bottom", fontsize=8.0, fontweight="bold", color=DAWN_INK)
            ax.text(394, 37.7 * 0.78, "5 doublings\n37.7x", ha="right", va="top", fontsize=7.9, fontweight="bold", color=LAPIS)

        elif ep_key == "ep2":
            ax.axvline(151, color=INK_MUTED, linestyle=":", lw=1.0, zorder=2)
            ax.annotate(
                "Day 151 divergence:\nSeed 2 reaches 16x on the exact\nday Seed 1 hits its first 2x",
                xy=(151, 2.0),
                xytext=(182, 1.35),
                fontsize=7.7, fontweight="bold", color=INK,
                bbox=dict(boxstyle="round,pad=0.30", facecolor=IVORY_PANEL, edgecolor=HAIRLINE, lw=0.8),
                arrowprops=dict(arrowstyle="->", color=LAPIS, lw=0.95, connectionstyle="arc3,rad=0.12"),
                zorder=9,
            )
            ax.text(394, 189.3 * 1.12, "7 doublings (record)\n189.3x", ha="right", va="bottom", fontsize=8.0, fontweight="bold", color=DAWN_INK)
            ax.text(396, 35.6 * 0.56, "5 doublings\n35.6x", ha="right", va="top", fontsize=7.9, fontweight="bold", color=LAPIS)

        elif ep_key == "ep3":
            # Day 117 overtake + Day 129 peak -> Day 139 reversal
            peak_d, peak_s = max(ser_b, key=lambda p: p[1])
            end_d, end_s = ser_b[-1]
            ax.scatter([peak_d], [peak_s / sb0], color=KILN_VERMILION, marker="v", s=46, zorder=8, edgecolors=INK, lw=0.6)
            ax.axvline(117, color=INK_MUTED, linestyle=":", lw=1.0, zorder=2)
            ax.annotate(
                "Day 117 raw-wealth overtake\n(Sol 215.9k vs Neon 215.6k;\nNeon led +39% at Day 100)",
                xy=(117, next(sc for d, sc in ser_a if d == 117) / sa0),
                xytext=(194, 6.0),
                fontsize=7.6, fontweight="bold", color=DAWN_INK,
                bbox=dict(boxstyle="round,pad=0.28", facecolor=IVORY_PANEL, edgecolor=DAWN_ORANGE, lw=0.8),
                arrowprops=dict(arrowstyle="->", color=DAWN_INK, lw=0.95, connectionstyle="arc3,rad=0.16"),
                zorder=9,
            )
            ax.annotate(
                f"Only reversal in 199 runs:\nPeaks D{peak_d} (256.8k, 1.80x)\nthen falls 10 days to D{end_d}\n(246.8k, 1.73x, -3.9% off peak)\n0 doublings",
                xy=(end_d, end_s / sb0),
                xytext=(182, 1.15),
                fontsize=7.6, fontweight="bold", color=KILN_VERMILION,
                bbox=dict(boxstyle="round,pad=0.30", facecolor=IVORY_PANEL, edgecolor=KILN_VERMILION, lw=0.8),
                arrowprops=dict(arrowstyle="->", color=KILN_VERMILION, lw=1.0, connectionstyle="arc3,rad=-0.10"),
                zorder=9,
            )
            ax.text(394, 116.5 * 1.14, "6 doublings\n116.5x", ha="right", va="bottom", fontsize=8.0, fontweight="bold", color=DAWN_INK)

        ax.set_yscale("log", base=2)
        ax.set_xlim(96, 412)
        ax.set_ylim(0.85, 340)
        ax.set_xticks([100, 150, 200, 250, 300, 350, 400])
        ax.set_yticks(rungs)
        ax.yaxis.set_major_formatter(mticker.FuncFormatter(lambda v, _: f"{int(v)}x"))
        if idx == 0:
            ax.set_ylabel("Wealth multiple vs Day 100 (base-2 log scale)")
        else:
            ax.tick_params(axis="y", labelleft=False)
        ax.set_xlabel("Simulation day (Act II: zero LLM wakes)")
        ax.legend(loc="upper left", frameon=True, framealpha=0.95, fontsize=7.6)

    fig.text(
        0.058, 0.022,
        "Source: Exact daily Act II series from viewer/public/corpus/eridu-all-runs-corpus.json (Days 100 to 400, zero LLM wakes). Dotted/solid step lines trace exact power-of-two doubling milestones (D = first day reaching 2^k times Day-100 wealth).",
        fontsize=7.7, color=INK_MUTED,
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=240)
    plt.close(fig)
    print(f"Saved {out_path}", flush=True)
    for line in summary_log:
        print(" ", line)


def main() -> None:
    with open(CORPUS_PATH, encoding="utf-8") as f:
        corpus = json.load(f)

    print("[1/2] Extracting daily committed wakes from runs/*/run.sqlite...", flush=True)
    wakes = collect_wake_curves(corpus)
    for m, d in wakes.items():
        print(
            f"  {m:16s} (n={d['n_runs']:2d}, {d['note']:12s}): "
            f"early(D1-10)={d['early_d1_10']:5.1f}% | mid(D11-50)={d['mid_d11_50']:5.1f}% | "
            f"late(D51-100)={d['late_d51_100']:5.1f}% | overall={d['overall']:5.1f}% | "
            f"zero_wake_days={d['mean_zero_wake_days']:4.1f}"
        )
    plot_wake_collapse_curves(wakes, FIGURES_DIR / "fig_s7_wake_collapse_curves.png")

    print("[2/2] Rendering Act II doubling staircases for Episodes 1, 2, 3...", flush=True)
    plot_act2_doublings(corpus, FIGURES_DIR / "fig_s7_act2_compounding_doublings.png")


if __name__ == "__main__":
    main()
