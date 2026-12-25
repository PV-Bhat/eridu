"""
Publication Figure 5: Honest Falsification of Code Reuse & Multilayer Hub Divergence.

Outputs:
  figures/fig5.png (300 DPI)
  figures/fig5.pdf (vector)

Palette (unified OpenERiDU scientific release):
  Opus 5.6 = #7C3AED, Opus 5.5 = #C084FC, Astra 6.2 = #0F766E, Astra 6.3 = #0D9488,
  Sol = #2563EB, Neon = #D97706, Helium = #DC2626, Hydrogen = #059669, Fable 5.2 = #DB2777
  Background = #FAFAFA
"""
from __future__ import annotations

import csv
import json
import numpy as np
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.gridspec as gridspec
import matplotlib.patches as mpatches

SW_DIR = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\switchboard")
FIG_DIR = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\figures")

MODEL_COLORS = {
    "Claude Opus 5.6": "#7C3AED",
    "Claude Opus 5.5": "#C084FC",
    "GPT-6.2 Astra": "#0F766E",
    "GPT-6.3 Astra": "#0D9488",
    "GPT-6.2 Sol": "#2563EB",
    "Gemini 4 Neon": "#D97706",
    "Gemini Helium": "#DC2626",
    "Gemini 4 Hydrogen": "#059669",
    "Claude Fable 5.2": "#DB2777",
    "StewardCastle Bot": "#475569",
}

BG = "#FAFAFA"
PANEL_BG = "#FFFFFF"
INK = "#1E293B"
MUTED = "#64748B"
GRID = "#E2E8F0"
BORDER = "#CBD5E1"


def style() -> None:
    plt.rcParams.update({
        "figure.facecolor": BG,
        "axes.facecolor": PANEL_BG,
        "axes.edgecolor": BORDER,
        "axes.linewidth": 0.9,
        "axes.labelcolor": INK,
        "axes.titlecolor": INK,
        "xtick.color": MUTED,
        "ytick.color": MUTED,
        "text.color": INK,
        "font.family": "DejaVu Sans",
        "font.size": 9.0,
        "axes.titlesize": 10.6,
        "axes.titleweight": "bold",
        "axes.labelsize": 9.0,
        "xtick.labelsize": 8.2,
        "ytick.labelsize": 8.2,
        "legend.fontsize": 7.8,
        "legend.frameon": True,
        "legend.facecolor": PANEL_BG,
        "legend.edgecolor": BORDER,
        "savefig.facecolor": BG,
    })


def clean(ax: plt.Axes, grid_axis: str = "y") -> None:
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color(BORDER)
    ax.spines["bottom"].set_color(BORDER)
    if grid_axis in ("x", "y", "both"):
        ax.grid(True, axis=grid_axis, color=GRID, linewidth=0.7, zorder=0)
        ax.set_axisbelow(True)


def main() -> None:
    style()

    # Load reuse audit
    with open(SW_DIR / "reuse_exposure_audit.csv", encoding="utf-8") as f:
        reuse_rows = list(csv.DictReader(f))
    ung = [r for r in reuse_rows if int(r["is_guided"]) == 0]
    gui = [r for r in reuse_rows if int(r["is_guided"]) == 1]
    u_pub = sum(int(r["published_entries"]) for r in ung)
    u_exp = sum(int(r["exposed_wakes"]) for r in ung)
    u_insp = sum(int(r["inspect_events"]) for r in ung)
    u_imp = sum(int(r["foreign_imports"]) for r in ung)
    g_exp = sum(int(r["exposed_wakes"]) for r in gui)
    g_imp = sum(int(r["foreign_imports"]) for r in gui)

    # Load H9 graft value
    with open(SW_DIR / "h9_graft_value.csv", encoding="utf-8") as f:
        h9_rows = [r for r in csv.DictReader(f) if r["outcome"] != "error"]

    # Load hub null results
    with open(SW_DIR / "hub_null_results.json", encoding="utf-8") as f:
        hn = json.load(f)

    fig = plt.figure(figsize=(14.6, 8.8))
    gs = gridspec.GridSpec(
        2, 2, figure=fig,
        left=0.105, right=0.97, top=0.86, bottom=0.085,
        wspace=0.22, hspace=0.42,
    )

    fig.text(
        0.035, 0.945,
        "Figure 5. Honest falsification of voluntary code reuse and multilayer hub divergence",
        fontsize=13.8, fontweight="bold", color=INK,
    )
    fig.text(
        0.035, 0.909,
        "Top: Spontaneous code-reuse wall (18 unguided vs. 2 guided runs) & H9 peer-rule graft test (D100 to D400).  "
        "Bottom: H6 permutation nulls (n=69 large runs) & institutionalization.",
        fontsize=8.6, color=MUTED,
    )

    # ---------------- Panel A1: Log-scale Reuse Funnel ----------------
    ax1 = fig.add_subplot(gs[0, 0])
    clean(ax1, "x")
    labels = ["Voluntary Foreign\nImports (Unguided)", "Free Library\nInspections", "Published\nEntries", "Prompt-Verified\nExposed Wakes"]
    vals = [max(u_imp, 0.5), max(u_insp, 0.5), u_pub, u_exp]
    # Add Guided bar right at top comparison
    y_pos = np.array([0, 1, 2, 3])
    bar_colors = ["#DC2626", "#94A3B8", "#0F766E", "#2563EB"]
    bars = ax1.barh(y_pos, vals, height=0.58, color=bar_colors, edgecolor="none", alpha=0.88, zorder=3)
    # Plot guided foreign imports marker at y=0
    ax1.barh([-0.68], [g_imp], height=0.42, color="#7C3AED", alpha=0.85, zorder=3, label=f"Guided pair (n=2): {g_imp} imports / {g_exp} exp. wakes")

    ax1.set_xscale("log")
    ax1.set_xlim(0.35, 18000)
    ax1.set_yticks([-0.68, 0, 1, 2, 3])
    ax1.set_yticklabels(["Guided Foreign\nImports (n=2)"] + labels)
    ax1.set_xlabel("Count (log scale; 0 shown at 0.5 floor)")
    ax1.set_title("A1. Spontaneous Code-Reuse Wall (n=18 unguided runs)", loc="left", pad=10)

    # Exact annotations
    ax1.text(g_imp * 1.18, -0.68, f"{g_imp} ({100*g_imp/max(1,g_exp):.1f}% of exp.)", va="center", fontsize=8.0, color="#5B21B6", fontweight="bold")
    ax1.text(0.62, 0.0, f"0 / {u_exp:,} (0.00%)", va="center", fontsize=8.2, color="#B91C1C", fontweight="bold")
    ax1.text(0.62, 1.0, "0 events", va="center", fontsize=8.0, color=MUTED)
    ax1.text(u_pub * 1.18, 2.0, f"{u_pub:,}", va="center", fontsize=8.2, color=INK, fontweight="bold")
    ax1.text(u_exp * 1.15, 3.0, f"{u_exp:,}", va="center", fontsize=8.2, color=INK, fontweight="bold")
    ax1.axvline(1.0, color=BORDER, linestyle=":", linewidth=0.9, zorder=1)
    ax1.legend(loc="center right", bbox_to_anchor=(0.985, 0.42), fontsize=7.4)

    # ---------------- Panel A2: H9 Graft Value Distribution ----------------
    ax2 = fig.add_subplot(gs[0, 1])
    clean(ax2, "x")
    rng = np.random.default_rng(42)
    if h9_rows:
        dvs = np.array([100.0 * float(r["delta_v_pct"]) for r in h9_rows])
        models = [r["model_family"] for r in h9_rows]
        n_pos = sum(1 for r in h9_rows if r["outcome"] == "positive_gt1pct")
        n_neu = sum(1 for r in h9_rows if r["outcome"] == "neutral_pm1pct")
        n_neg = sum(1 for r in h9_rows if r["outcome"] == "negative_ltm1pct")

        # Plot exact unclipped values
        ys = rng.uniform(-0.24, 0.24, size=len(h9_rows))
        for val, yv, mf in zip(dvs, ys, models):
            ax2.scatter(val, yv, color=MODEL_COLORS.get(mf, "#475569"), s=54, alpha=0.88, edgecolor="#FFFFFF", linewidth=0.7, zorder=4)

        # Shaded neutral band [-1%, +1%]
        ax2.axvspan(-1.0, 1.0, color="#E2E8F0", alpha=0.75, zorder=1, label="Neutral (±1%)")
        ax2.axvline(0.0, color=INK, linestyle="--", linewidth=1.1, zorder=2)
        med = float(np.median(dvs))
        ax2.axvline(med, color="#DC2626", linestyle="-", linewidth=1.4, zorder=3, label=f"Median: {med:+.2f}%")

        ax2.set_yticks([])
        ax2.set_ylim(-0.62, 0.62)
        ax2.set_xlim(-46.5, 6.5)
        ax2.set_xlabel("Counterfactual D400 Wealth Gain ΔV (% vs. intact baseline)")
        ax2.set_title(f"A2. H9 Rule-Graft Value Test (n={len(h9_rows)} unguided rules)", loc="left", pad=10)

        # Outcome count pill box
        txt = f"Positive (>+1%): {n_pos} ({100*n_pos/len(h9_rows):.0f}%)\nNeutral (±1%): {n_neu} ({100*n_neu/len(h9_rows):.0f}%)\nNegative (<-1%): {n_neg} ({100*n_neg/len(h9_rows):.0f}%)"
        ax2.text(
            0.03, 0.94, txt, transform=ax2.transAxes, va="top", ha="left", fontsize=7.9,
            bbox=dict(boxstyle="round,pad=0.38", facecolor="#F8FAFC", edgecolor=BORDER, linewidth=0.8),
        )
        # Compact model legend placed cleanly in open lower-left area
        present = sorted(set(models))
        handles = [mpatches.Patch(color=MODEL_COLORS.get(m, "#475569"), label=m) for m in present]
        handles.append(plt.Line2D([0], [0], color="#DC2626", lw=1.4, label=f"Median ({med:+.2f}%)"))
        ax2.legend(handles=handles, loc="lower left", fontsize=7.2, ncol=2)
    else:
        ax2.text(0.5, 0.5, "No H9 data", ha="center", va="center")

    # ---------------- Panel B1: H6 Permutation Nulls (Negative Control) ----------------
    ax3 = fig.add_subplot(gs[1, 0])
    clean(ax3, "y")
    slice_defs = [
        ("hist52_sampled11_all4", "Hist. 52\n11d sample"),
        ("exp69_sampled11_all4", "Exp. 69\n11d sample"),
        ("exp69_all100_all4", "Exp. 69\nAll D1-100"),
        ("strat_sleeping_lt60", "Sleeping\n(<60% awake)"),
        ("strat_always_awake_ge80", "Always-awake\n(>=80% awake)"),
    ]
    xs = np.arange(len(slice_defs))
    obs_vals = []
    null_means = []
    null_lo = []
    null_hi = []
    n_labels = []
    for sk, _ in slice_defs:
        s = hn["slices"][sk]
        ta = s["pairs"]["talk_vs_at"]
        obs_vals.append(100.0 * ta["obs_mismatch_mean"])
        nm = 100.0 * ta["perm_null_mean"]
        ci = ta["perm_null_ci95"]
        null_means.append(nm)
        null_lo.append(nm - 100.0 * ci[0])
        null_hi.append(100.0 * ci[1] - nm)
        n_labels.append(f"n={s['n_run_days']}")

    # Plot null 95% CI band as shaded vertical bars + line
    ax3.errorbar(
        xs + 0.14, null_means, yerr=[null_lo, null_hi], fmt="s", color="#475569",
        ecolor="#94A3B8", elinewidth=2.2, capsize=4, markersize=6.5, zorder=3,
        label="Tie-aware perm. null (mean, 95% CI)",
    )
    ax3.scatter(xs - 0.14, obs_vals, color="#DC2626", s=68, zorder=4, label="Observed #1 Talk ≠ #1 AutoTrade")
    for x, o, nl in zip(xs, obs_vals, n_labels):
        ax3.text(x - 0.14, o - 2.3, f"{o:.1f}%", ha="center", va="top", fontsize=7.6, color="#B91C1C", fontweight="bold")
        ax3.text(x, 73.2, nl, ha="center", va="bottom", fontsize=7.1, color=MUTED)

    ax3.set_xticks(xs)
    ax3.set_xticklabels([lbl for _, lbl in slice_defs])
    ax3.set_ylim(72, 102.5)
    ax3.set_ylabel("Hub Disagreement Rate (%)")
    ax3.set_title("B1. H6 Negative Control: Observed vs. Null (FALSIFIED)", loc="left", pad=10)
    ax3.text(
        0.025, 0.94, "Every observed rate sits BELOW chance\n(p_obs>=null = 0.91 to 1.00)",
        transform=ax3.transAxes, va="top", fontsize=7.7, color="#991B1B",
        bbox=dict(boxstyle="round,pad=0.32", facecolor="#FEF2F2", edgecolor="#FECACA", linewidth=0.8),
    )
    ax3.legend(loc="lower right", fontsize=7.5)

    # ---------------- Panel B2: Temporal Institutionalization ----------------
    ax4 = fig.add_subplot(gs[1, 1])
    clean(ax4, "y")
    ic = hn["institutionalization_curve_69runs"]
    days = [r["day"] for r in ic]
    t_act = [100.0 * r["pct_talk_active"] for r in ic]
    pw_act = [100.0 * r["pct_pw_active"] for r in ic]
    dt_act = [100.0 * r["pct_dt_active"] for r in ic]
    at_act = [100.0 * r["pct_at_active"] for r in ic]

    ax4.plot(days, pw_act, marker="o", ms=5.0, lw=2.2, color="#0F766E", label="Policy Web (>=3 edges)")
    ax4.plot(days, at_act, marker="s", ms=4.8, lw=2.2, color="#2563EB", label="Automated Trade (>=3 transfers)")
    ax4.plot(days, dt_act, marker="^", ms=4.5, lw=1.7, ls="--", color="#D97706", label="Direct Trade (>=3 transfers)")
    ax4.plot(days, t_act, marker="D", ms=4.8, lw=2.2, color="#DC2626", label="Talk DM (>=3 edges)")

    ax4.set_xlim(7, 94)
    ax4.set_ylim(0, 95)
    ax4.set_xlabel("Simulation Day")
    ax4.set_ylabel("Share of Large Cities Active (%)")
    ax4.set_title("B2. Temporal Institutionalization (n=69 N in {10, 20} runs)", loc="left", pad=10)
    ax4.legend(loc="upper left", fontsize=7.6, ncol=2)

    # Endpoint labels (separated cleanly so 39% blue / 39% orange don't touch)
    ax4.text(90.9, pw_act[-1], f"{pw_act[-1]:.0f}%", va="center", fontsize=7.8, color="#0F766E", fontweight="bold")
    ax4.text(90.9, at_act[-1] + 2.8, f"{at_act[-1]:.0f}% (Auto)", va="center", fontsize=7.2, color="#2563EB", fontweight="bold")
    ax4.text(90.9, dt_act[-1] - 2.8, f"{dt_act[-1]:.0f}% (Direct)", va="center", fontsize=7.2, color="#B45309", fontweight="bold")
    ax4.text(90.9, t_act[-1], f"{t_act[-1]:.0f}%", va="center", fontsize=7.8, color="#DC2626", fontweight="bold")
    ax4.set_xlim(7, 102)

    FIG_DIR.mkdir(parents=True, exist_ok=True)
    png_p = FIG_DIR / "fig5.png"
    pdf_p = FIG_DIR / "fig5.pdf"
    fig.savefig(png_p, dpi=300)
    fig.savefig(pdf_p)
    plt.close(fig)
    print(f"Saved {png_p} and {pdf_p}")


if __name__ == "__main__":
    main()
