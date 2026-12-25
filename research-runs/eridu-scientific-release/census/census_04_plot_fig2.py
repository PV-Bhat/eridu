"""Publication-grade Figure 2: Horizon Crossover & Scale-Invariant Growth Retention.

Outputs:
  - research-runs/eridu-scientific-release/figures/fig2.png (300 DPI)
  - research-runs/eridu-scientific-release/figures/fig2.pdf (vector)
"""
from __future__ import annotations

import csv
import math
from collections import defaultdict
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.gridspec as gridspec
import numpy as np

RELEASE_DIR = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release")
CENSUS_DIR = RELEASE_DIR / "census"
FIG_DIR = RELEASE_DIR / "figures"
FIG_DIR.mkdir(parents=True, exist_ok=True)

# Unified scientific palette
COLORS = {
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

SHORT = {
    "Claude Opus 5.6": "Opus 5.6",
    "Claude Opus 5.5": "Opus 5.5",
    "GPT-6.2 Astra": "Astra 6.2",
    "GPT-6.3 Astra": "Astra 6.3",
    "GPT-6.2 Sol": "Sol 6.2",
    "Gemini 4 Neon": "Neon",
    "Gemini Helium": "Helium",
    "Gemini 4 Hydrogen": "Hydrogen",
    "Claude Fable 5.2": "Fable 5.2",
    "StewardCastle Bot": "StewardCastle Bot",
}

BG = "#FAFAFA"
GRID = "#E2E8F0"
INK = "#1E293B"
MUTED = "#64748B"


def setup_rc() -> None:
    plt.rcParams.update({
        "figure.facecolor": BG,
        "axes.facecolor": "#FFFFFF",
        "axes.edgecolor": "#CBD5E1",
        "axes.linewidth": 0.9,
        "axes.labelcolor": INK,
        "axes.titlecolor": INK,
        "xtick.color": INK,
        "ytick.color": INK,
        "font.family": "DejaVu Sans",
        "font.size": 8.8,
        "axes.titlesize": 10.5,
        "axes.titleweight": "bold",
        "legend.frameon": True,
        "legend.facecolor": "#FFFFFF",
        "legend.edgecolor": "#CBD5E1",
        "legend.fontsize": 7.6,
        "pdf.fonttype": 42,
        "ps.fonttype": 42,
    })


def main() -> None:
    setup_rc()

    # Load s_by_day_all_models.csv
    s_series = defaultdict(list)
    with open(CENSUS_DIR / "s_by_day_all_models.csv", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            if int(row["n_agents"]) != 10:
                continue
            d = int(row["day"])
            if d < 10:
                continue
            key = (row["model_family"], row["framing"])
            val = float(row["s_ratio"]) if row["s_ratio"] else float("nan")
            s_series[key].append((d, val, row["seed_cohort"], int(row["n_team_runs"]), int(row["n_solo_runs"])))
    for k in s_series:
        s_series[k].sort()

    # Load H1 D40 rows (standard framing except Fable contrib)
    h1_d40 = {}
    with open(CENSUS_DIR / "wake_token_crossover_h1.csv", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            if int(row["n_agents"]) == 10 and int(row["day"]) == 40:
                h1_d40[(row["model_family"], row["framing"])] = row

    # Load growth retention & runs
    gr_rows = []
    with open(CENSUS_DIR / "growth_retention.csv", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            gr_rows.append(row)

    run_rates = defaultdict(list)
    solo_means = {}
    for row in gr_rows:
        solo_means[(row["model_family"], row["framing"])] = float(row["r_solo_end_50_100"])

    with open(CENSUS_DIR / "growth_retention_runs.csv", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            if int(row["n_agents"]) in (3, 5, 10) and row["r_end_50_100"] != "":
                key = (row["model_family"], row["framing"])
                if key in solo_means and solo_means[key] > 0:
                    run_rates[key].append(float(row["r_end_50_100"]) / solo_means[key])

    # Build figure: 1 row, 3 columns (Panel A curve, H1 D40 strip, Panel B forest + solo wealth)
    fig = plt.figure(figsize=(14.4, 5.9), facecolor=BG)
    gs = gridspec.GridSpec(
        1, 3,
        width_ratios=[1.48, 0.72, 1.40],
        wspace=0.28,
        left=0.055, right=0.975, top=0.835, bottom=0.215,
    )

    axA = fig.add_subplot(gs[0, 0])
    axH1 = fig.add_subplot(gs[0, 1])
    axB = fig.add_subplot(gs[0, 2])

    # ============================================================
    # PANEL A: Horizon Crossover S(N=10, t), Days 10..100
    # ============================================================
    axA.axhline(1.0, color="#334155", linewidth=1.0, linestyle=":", zorder=1, label="Linear parity (S = 1.0)")
    axA.axvspan(40, 60, color="#F1F5F9", zorder=0, alpha=0.85)
    axA.text(50, 2.095, "D40-60", fontsize=6.8, color=MUTED, ha="center", va="top")

    plot_order = [
        ("StewardCastle Bot", "control", "--", 1.8, 0.9, "StewardCastle Bot (s1-2)"),
        ("GPT-6.2 Sol", "standard", "-", 2.2, 0.95, "Sol 6.2 (n=2/10)"),
        ("Gemini Helium", "standard", "-", 2.2, 0.95, "Helium (n=2/4)"),
        ("Gemini 4 Hydrogen", "standard", "-", 2.0, 0.92, "Hydrogen (n=6/10)"),
        ("Gemini 4 Neon", "standard", "-", 2.0, 0.92, "Neon (n=2/10)"),
        ("GPT-6.2 Astra", "standard", "-", 2.1, 0.95, "Astra 6.2 (n=2/10)"),
        ("Claude Opus 5.5", "standard", "-", 2.0, 0.90, "Opus 5.5 (n=2/10)"),
        ("Claude Opus 5.6", "standard", "--", 2.1, 0.95, "Opus 5.6 (s1, n=1/1)"),
    ]

    for mf, fr, ls, lw, alpha, label in plot_order:
        pts = s_series.get((mf, fr), [])
        if not pts:
            continue
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        axA.plot(xs, ys, color=COLORS[mf], linestyle=ls, linewidth=lw, alpha=alpha, label=label, zorder=3 if mf != "StewardCastle Bot" else 2)

    # Annotate key Day-100 endpoints carefully (avoid overlap)
    endpoint_offsets = {
        ("GPT-6.2 Sol", "standard"): (101.2, 0.99, "0.99"),
        ("Gemini 4 Hydrogen", "standard"): (101.2, 0.91, "0.92"),
        ("Gemini Helium", "standard"): (101.2, 0.80, "0.80"),
        ("Gemini 4 Neon", "standard"): (101.2, 0.41, "0.41"),
        ("Claude Opus 5.5", "standard"): (101.2, 0.145, "0.11"),
        ("GPT-6.2 Astra", "standard"): (101.2, 0.082, "0.07"),
        ("Claude Opus 5.6", "standard"): (101.2, 0.020, "0.04"),
    }
    for (mf, fr), (tx, ty, txt) in endpoint_offsets.items():
        axA.text(tx, ty, txt, color=COLORS[mf], fontsize=6.7, fontweight="bold", va="center", ha="left")

    axA.set_xlim(10, 111)
    axA.set_ylim(-0.02, 2.13)
    axA.set_xticks([10, 20, 40, 60, 80, 100])
    axA.set_xlabel("Simulation Day (t)")
    axA.set_ylabel("World-Matched Scaling Parity S(N=10, t)")
    axA.set_title("A. Horizon Crossover (N=10, Standard Framing)", loc="left", pad=8)
    axA.grid(axis="y", color=GRID, linewidth=0.7, zorder=0)
    axA.spines["top"].set_visible(False)
    axA.spines["right"].set_visible(False)
    axA.legend(loc="upper right", ncol=1, borderpad=0.4, labelspacing=0.28, handlelength=1.8, fontsize=6.8)

    # ============================================================
    # MIDDLE STRIP: H1 Check at Day 40 (Raw vs Wake vs Output Tok)
    # ============================================================
    h1_models = [
        ("GPT-6.2 Sol", "standard"),
        ("Gemini Helium", "standard"),
        ("Gemini 4 Hydrogen", "standard"),
        ("Gemini 4 Neon", "standard"),
        ("GPT-6.2 Astra", "standard"),
        ("Claude Opus 5.6", "standard"),
        ("Claude Opus 5.5", "standard"),
    ]
    y_pos = np.arange(len(h1_models))[::-1]
    axH1.axvline(1.0, color="#334155", linewidth=1.0, linestyle=":", zorder=1)

    for yi, key in zip(y_pos, h1_models):
        row = h1_d40[key]
        mf = key[0]
        sr = float(row["s_raw"])
        sw = float(row["s_wake"])
        st_tok = float(row["s_w_out"])
        axH1.plot([min(sr, sw, st_tok), max(sr, sw, st_tok)], [yi, yi], color="#CBD5E1", linewidth=1.5, zorder=2)
        axH1.scatter([sr], [yi], color=COLORS[mf], marker="o", s=46, edgecolor="#FFFFFF", linewidth=0.6, zorder=4, label="Raw S(10,D40)" if yi == y_pos[0] else "")
        axH1.scatter([sw], [yi], color="#FFFFFF", marker="s", s=40, edgecolor=COLORS[mf], linewidth=1.5, zorder=4, label="Wake S_wake" if yi == y_pos[0] else "")
        axH1.scatter([st_tok], [yi], color=COLORS[mf], marker="^", s=44, edgecolor="#FFFFFF", linewidth=0.5, zorder=5, label="Token S_W" if yi == y_pos[0] else "")

    ylabels_h1 = [f"{SHORT[m]}{'*' if m=='Claude Opus 5.6' else ''}" for m, _ in h1_models]
    axH1.set_yticks(y_pos)
    axH1.set_yticklabels(ylabels_h1, fontsize=7.6)
    axH1.set_xlim(0.15, 2.12)
    axH1.set_ylim(-0.7, len(h1_models) - 0.3)
    axH1.set_xticks([0.5, 1.0, 1.5, 2.0])
    axH1.set_xlabel("Parity Ratio at Day 40")
    axH1.set_title("H1: D40 Normalization", loc="left", pad=8)
    axH1.grid(axis="x", color=GRID, linewidth=0.7, zorder=0)
    axH1.spines["top"].set_visible(False)
    axH1.spines["right"].set_visible(False)
    axH1.legend(
        loc="upper center", bbox_to_anchor=(0.48, -0.165),
        ncol=3, fontsize=6.2, borderpad=0.28, columnspacing=0.65, handletextpad=0.25,
        frameon=True,
    )

    # ============================================================
    # PANEL B: Forest Plot of Growth-Rate Retention (r_team / r_solo)
    # ============================================================
    # Standard framing models + Fable contrib & Astra 6.3 contrib explicitly marked
    panel_b_keys = [
        ("Gemini 4 Hydrogen", "standard"),
        ("Gemini Helium", "standard"),
        ("GPT-6.2 Sol", "standard"),
        ("Gemini 4 Neon", "standard"),
        ("Claude Fable 5.2", "contrib"),
        ("GPT-6.2 Astra", "standard"),
        ("Claude Opus 5.5", "standard"),
        ("Claude Opus 5.6", "standard"),
    ]
    gr_map = {(r["model_family"], r["framing"]): r for r in gr_rows}
    # Sort ascending by rho_end
    panel_b_keys = [k for k in panel_b_keys if k in gr_map]
    panel_b_keys.sort(key=lambda k: float(gr_map[k]["rho_end_50_100"]))

    yb = np.arange(len(panel_b_keys))
    axB.axvline(1.0, color="#334155", linewidth=1.0, linestyle=":", zorder=1)

    rng_jit = np.random.default_rng(42)
    ylabels_b = []
    for yi, key in zip(yb, panel_b_keys):
        r = gr_map[key]
        mf, fr = key
        rho = float(r["rho_end_50_100"])
        lo = float(r["rho_end_ci_lo"]) if r["rho_end_ci_lo"] != "" else float("nan")
        hi = float(r["rho_end_ci_hi"]) if r["rho_end_ci_hi"] != "" else float("nan")
        ns = int(r["n_solo_runs"])
        nt = int(r["n_team_runs"])
        solo_w = float(r["mean_solo_d100"])
        if solo_w >= 1e6:
            w_str = f"{solo_w/1e6:.2f}M"
        elif solo_w >= 1e3:
            w_str = f"{solo_w/1e3:.0f}k"
        else:
            w_str = f"{solo_w:.0f}"

        # Raw run dots behind summary
        raw_vals = run_rates.get(key, [])
        if raw_vals:
            jit = rng_jit.uniform(-0.18, 0.18, size=len(raw_vals))
            axB.scatter(raw_vals, yi + jit, color=COLORS[mf], alpha=0.28, s=16, linewidth=0, zorder=2)

        # CI bar
        if math.isfinite(lo) and math.isfinite(hi):
            axB.plot([lo, hi], [yi, yi], color=COLORS[mf], linewidth=2.2, zorder=3)
            axB.plot([lo, lo], [yi - 0.11, yi + 0.11], color=COLORS[mf], linewidth=1.5, zorder=3)
            axB.plot([hi, hi], [yi - 0.11, yi + 0.11], color=COLORS[mf], linewidth=1.5, zorder=3)

        mk = "D" if mf == "Claude Opus 5.6" else "o"
        axB.scatter([rho], [yi], color=COLORS[mf], marker=mk, s=56, edgecolor="#FFFFFF", linewidth=0.8, zorder=4)

        # Right-side text: rho + mean solo wealth (unitless score units, no $)
        tag = f" {rho:.2f}  ({w_str})"
        axB.text(1.22, yi, tag, fontsize=7.0, color=INK, va="center", ha="left", family="DejaVu Sans Mono")

        suffix = " (c)" if fr == "contrib" else ("*" if mf == "Claude Opus 5.6" else "")
        ylabels_b.append(f"{SHORT[mf]}{suffix}  [{ns}/{nt}]")

    axB.text(1.22, len(panel_b_keys) - 0.28, " rho  (solo V100)", fontsize=6.7, color=MUTED, fontweight="bold", ha="left", va="bottom", family="DejaVu Sans Mono")
    axB.set_yticks(yb)
    axB.set_yticklabels(ylabels_b, fontsize=7.5)
    axB.set_xlim(0.32, 1.68)
    axB.set_ylim(-0.65, len(panel_b_keys) - 0.15)
    axB.set_xticks([0.4, 0.6, 0.8, 1.0, 1.2])
    axB.set_xlabel("Growth-Rate Retention  r_team / r_solo  (Days 50-100)")
    axB.set_title("B. Scale-Invariant Growth Retention (N=3,5,10)", loc="left", pad=8)
    axB.grid(axis="x", color=GRID, linewidth=0.7, zorder=0)
    axB.spines["top"].set_visible(False)
    axB.spines["right"].set_visible(False)

    # Highlight Opus 5.5 vs Opus 5.6 wealth-invariance bracket
    fig.suptitle(
        "Figure 2. Horizon Crossover and Scale-Invariant Growth-Rate Retention Across Frontier LLM Families",
        fontsize=12.4, fontweight="bold", color=INK, x=0.055, ha="left", y=0.955,
    )
    fig.text(
        0.055, 0.905,
        "Standard-framing complete 100-day frontier runs (n=262 corpus) vs. StewardCastle deterministic bot.  "
        "*Opus 5.6 is Seed-1 only (n=1 solo, n=3 team in panel B).  (c) = contrib framing.  [n_solo/n_team] shown.",
        fontsize=7.9, color=MUTED, ha="left",
    )
    fig.text(
        0.055, 0.022,
        "Note: Panel A shows world-matched arithmetic-mean S(N=10,t). Middle strip compares raw S(10,D40) against wake-normalized S_wake and output-token-normalized S_W at Day 40 (H1).\n"
        "Panel B shows pooled N in {3,5,10} endpoint growth-rate retention r_50-100 with clustered bootstrap 95% CIs (bootstrapped within seed) and raw run dots; "
        "Opus 5.5 (14k solo) and Opus 5.6 (4.02M solo, 288x higher) show nearly identical retention (0.64 vs. 0.61).",
        fontsize=6.9, color=MUTED, ha="left", va="bottom", linespacing=1.35,
    )

    out_png = FIG_DIR / "fig2.png"
    out_pdf = FIG_DIR / "fig2.pdf"
    fig.savefig(out_png, dpi=300, facecolor=BG)
    fig.savefig(out_pdf, facecolor=BG)
    plt.close(fig)
    print(f"Saved {out_png} and {out_pdf}")


if __name__ == "__main__":
    main()
