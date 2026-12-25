"""Generate publication-grade Figure 3 (Mechanism & Causal Credit) and Figure 4 (The Deadline Constant & 3-Way IVA)."""

from __future__ import annotations

import csv
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.ticker as mticker
import numpy as np

CW = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\clockwork")
FIG = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\figures")
FIG.mkdir(parents=True, exist_ok=True)

PALETTE = {
    "Claude Opus 5.6": "#7C3AED",
    "Claude Opus 5.5": "#C084FC",
    "GPT-6.2 Astra": "#0F766E",
    "GPT-6.3 Astra": "#0D9488",
    "GPT-6.2 Sol": "#2563EB",
    "Gemini 4 Neon": "#D97706",
    "Gemini Helium": "#DC2626",
    "Gemini 4 Hydrogen": "#059669",
    "Claude Fable 5.2": "#DB2777",
    "StewardCastle": "#475569",
}

BG = "#FAFAFA"
INK = "#1E293B"
MUTED = "#64748B"
GRID = "#E2E8F0"

plt.rcParams.update({
    "font.family": "sans-serif",
    "font.sans-serif": ["DejaVu Sans", "Arial", "Helvetica"],
    "axes.facecolor": BG,
    "figure.facecolor": BG,
    "axes.edgecolor": "#CBD5E1",
    "axes.linewidth": 0.9,
    "xtick.color": INK,
    "ytick.color": INK,
    "text.color": INK,
    "axes.titlesize": 11.5,
    "axes.titleweight": "bold",
    "axes.labelsize": 9.8,
    "xtick.labelsize": 8.6,
    "ytick.labelsize": 8.6,
    "legend.fontsize": 8.0,
    "legend.frameon": True,
    "legend.facecolor": "#FFFFFF",
    "legend.edgecolor": "#CBD5E1",
})


def load_csv(path: Path) -> list[dict]:
    with path.open("r", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def style_ax(ax):
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.grid(True, color=GRID, linewidth=0.7, alpha=0.85, zorder=0)
    ax.set_axisbelow(True)


def make_fig3():
    fig = plt.figure(figsize=(15.5, 5.4), facecolor=BG)
    gs = fig.add_gridspec(1, 3, width_ratios=[1.05, 1.12, 1.02], wspace=0.52, left=0.055, right=0.975, top=0.80, bottom=0.145)

    # --- Panel A: Guild Halls per agent trajectories (Days 1-100, solo vs team) ---
    ax_a = fig.add_subplot(gs[0, 0])
    style_ax(ax_a)
    gh_rows = load_csv(CW / "guild_hall_trajectories_d1_100.csv")
    by_run = {}
    for r in gh_rows:
        by_run.setdefault(r["run_id"], []).append(r)

    featured = [
        ("opus56-castle-solo-01-a", "Opus 5.6 Solo (4,606/ag)", "Claude Opus 5.6", "-", 2.3),
        ("opus56-castle-n5-01", "Opus 5.6 N=5 (118/ag)", "Claude Opus 5.6", "--", 1.8),
        ("opus56-castle-n10-01", "Opus 5.6 N=10 (8.8/ag)", "Claude Opus 5.6", ":", 1.8),
        ("astra-solo-01-c", "Astra 6.2 Solo (2,021/ag)", "GPT-6.2 Astra", "-", 2.1),
        ("astra-castle-n10-01", "Astra 6.2 N=10 (15.8/ag)", "GPT-6.2 Astra", "--", 1.7),
        ("sol-solo-01-b", "Sol Solo (11.0/ag)", "GPT-6.2 Sol", "-", 1.9),
        ("sol-castle-n10-01", "Sol N=10 (1.3/ag)", "GPT-6.2 Sol", "--", 1.5),
        ("helium-castle-solo-01-a", "Helium Solo (1.0/ag)", "Gemini Helium", "-", 1.7),
        ("helium-castle-n10-01", "Helium N=10 (0.9/ag)", "Gemini Helium", "--", 1.4),
    ]
    for rid, lbl, mf, ls, lw in featured:
        rs = sorted(by_run[rid], key=lambda x: int(x["day"]))
        xs = [int(x["day"]) for x in rs]
        ys = [max(0.0, float(x["guild_halls_per_agent"])) + 0.1 for x in rs]
        ax_a.plot(xs, ys, label=lbl, color=PALETTE[mf], linestyle=ls, linewidth=lw, alpha=0.92, zorder=3)

    ax_a.set_yscale("log")
    ax_a.set_xlim(1, 100)
    ax_a.set_ylim(0.1, 12000)
    ax_a.set_xlabel("Act I Day")
    ax_a.set_ylabel("Cumulative Guild Halls per Agent (log scale)")
    ax_a.set_title("A. Guild-Hall Capacity Gap (Days 1-100)", pad=10, loc="left")
    ax_a.legend(loc="upper left", fontsize=7.0, ncol=1, handlelength=2.1, borderpad=0.35, labelspacing=0.28)
    ax_a.yaxis.set_major_formatter(mticker.FuncFormatter(lambda v, _: f"{int(v):,}" if v >= 1 else "0"))

    # --- Panel B: Opus 5.6 N=5 Exact 2^5=32 Shapley + 2x2 GH x Horizon Factorial ---
    ax_b = fig.add_subplot(gs[0, 1])
    style_ax(ax_b)
    shap_rows = load_csv(CW / "opus56_n5_shapley.csv")
    fact = json.loads((CW / "opus56_n5_factorial.json").read_text(encoding="utf-8"))
    arms = fact["arms"]

    # Combined clean horizontal bar comparison: Top 5 = 2x2 Factorial, Bottom 5 = Exact Shapley (in M)
    labels = [
        "Intact (GH + shipped D400)",
        "days_left = 0 (true horizon)",
        "No extra GH actions",
        "Both (no GH + dl=0)",
        "Full program deletion",
        "Shapley: Agent-4",
        "Shapley: Agent-2",
        "Shapley: Agent-3",
        "Shapley: Agent-5",
        "Shapley: Agent-1",
    ]
    vals_m = [
        arms["intact"]["score_total"] / 1e6,
        arms["true_horizon_dl0"]["score_total"] / 1e6,
        arms["no_extra_guild_hall"]["score_total"] / 1e6,
        arms["both_no_gh_and_dl0"]["score_total"] / 1e6,
        arms["full_deletion"]["score_total"] / 1e6,
    ]
    shap_by_seat = {r["seat"]: float(r["shapley_total"]) / 1e6 for r in shap_rows}
    vals_m += [
        shap_by_seat["Agent-4"],
        shap_by_seat["Agent-2"],
        shap_by_seat["Agent-3"],
        shap_by_seat["Agent-5"],
        shap_by_seat["Agent-1"],
    ]
    colors = [
        "#7C3AED", "#D97706", "#2563EB", "#64748B", "#94A3B8",
        "#6D28D9", "#8B5CF6", "#A78BFA", "#C4B5FD", "#DC2626",
    ]
    y_pos = np.array([9.6, 8.6, 7.6, 6.6, 5.6, 4.0, 3.0, 2.0, 1.0, 0.0])
    bars = ax_b.barh(y_pos, vals_m, height=0.68, color=colors, edgecolor="#FFFFFF", linewidth=0.6, zorder=3)
    ax_b.axhline(4.8, color="#94A3B8", linestyle="--", linewidth=0.9, zorder=2)
    ax_b.axvline(0, color=INK, linewidth=0.8, zorder=2)
    ax_b.set_yticks(y_pos)
    ax_b.set_yticklabels(labels, fontsize=7.9)
    ax_b.set_xlim(-12, 242)
    ax_b.set_xlabel("Day-400 Score / Exact Shapley Credit (Millions)")
    ax_b.set_title("B. Opus 5.6 N=5: 2x2 Factorial & 2^5 Shapley", pad=10, loc="left")

    for b, v in zip(bars, vals_m):
        if v >= 0:
            ax_b.text(v + 3.0, b.get_y() + b.get_height() / 2, f"{v:.1f}M", va="center", ha="left", fontsize=7.5, color=INK)
        else:
            ax_b.text(3.5, b.get_y() + b.get_height() / 2, f"{v:.1f}M", va="center", ha="left", fontsize=7.5, color="#DC2626", fontweight="bold")

    # Interaction annotation pill
    ax_b.text(
        0.97, 0.62,
        "2x2 Interaction\nGH x Horizon =\n+137.0M",
        transform=ax_b.transAxes,
        ha="right", va="center",
        fontsize=7.6, fontweight="bold", color="#5B21B6",
        bbox=dict(boxstyle="round,pad=0.35", facecolor="#F3E8FF", edgecolor="#7C3AED", linewidth=0.8),
    )
    ax_b.text(
        0.97, 0.30,
        "Agents 2+4 =\n98.6% of exact\nShapley value",
        transform=ax_b.transAxes,
        ha="right", va="center",
        fontsize=7.4, color=INK,
        bbox=dict(boxstyle="round,pad=0.32", facecolor="#FFFFFF", edgecolor="#CBD5E1", linewidth=0.8),
    )

    # --- Panel C: Causal Guild-Hall Rule Transplant vs Placebo (H5 FALSIFIED) ---
    ax_c = fig.add_subplot(gs[0, 2])
    style_ax(ax_c)
    tr_rows = load_csv(CW / "transplant_matrix.csv")
    targets = [
        ("helium-castle-n5-01", "Helium N=5"),
        ("hydrogen-castle-01", "Hydrogen N=5"),
        ("neon-castle-01", "Neon N=5"),
        ("opus-castle-01", "Opus 5.5 N=5"),
        ("sol-castle-01", "Sol N=5"),
    ]
    tr_map = {(r["run_id"], r["treatment"]): float(r["mult_vs_baseline"]) for r in tr_rows}
    treatments = [
        ("placebo_noop", "Placebo (0 drift)", "#94A3B8"),
        ("guild_hall_build_only", "GH build only", "#0F766E"),
        ("guild_hall_plus_house", "GH + House", "#2563EB"),
        ("dynamic_expand_loop", "Dynamic loop", "#D97706"),
    ]
    x = np.arange(len(targets))
    w = 0.19
    for idx, (tkey, tlbl, tcol) in enumerate(treatments):
        ys = [tr_map[(rid, tkey)] for rid, _ in targets]
        offset = (idx - 1.5) * w
        ax_c.bar(x + offset, ys, width=w, color=tcol, edgecolor="#FFFFFF", linewidth=0.5, label=tlbl, zorder=3)

    ax_c.axhline(1.0, color=INK, linestyle="--", linewidth=0.9, zorder=2)
    ax_c.axhline(1.1, color="#DC2626", linestyle=":", linewidth=0.9, zorder=2, label="H5 gate (1.10x)")
    ax_c.set_xticks(x)
    ax_c.set_xticklabels([lbl for _, lbl in targets], rotation=18, ha="right", fontsize=8.1)
    ax_c.set_ylim(0.35, 1.66)
    ax_c.set_ylabel("Day-400 Score Ratio vs. Untouched Baseline")
    ax_c.set_title("C. Causal Rule Transplant (n=25)", pad=10, loc="left")
    ax_c.legend(loc="upper left", fontsize=7.0, ncol=1, borderpad=0.35, labelspacing=0.25)
    ax_c.text(
        0.97, 0.96, "H5: FALSIFIED\n(GH-only: 0/5 >= 1.1x)",
        transform=ax_c.transAxes, ha="right", va="top",
        fontsize=7.1, fontweight="bold", color="#991B1B",
        bbox=dict(boxstyle="round,pad=0.28", facecolor="#FEE2E2", edgecolor="#DC2626", linewidth=0.8),
    )

    fig.suptitle(
        "Figure 3. Mechanism & Causal Credit: Guild-Hall Capacity, Exact 2^5 Shapley Values, and Rule Transplants",
        fontsize=13.2, fontweight="bold", y=0.94, color=INK,
    )
    fig.text(
        0.5, 0.885,
        "Read-only SQLite trajectories & deterministic FastEngine replays (0 LLM calls). Panel B: n=32 coalitions + 5 factorial arms on opus56-castle-n5-01; Panel C: 5x5 matrix (policy_order[0]).",
        ha="center", fontsize=8.8, color=MUTED,
    )

    png_path = FIG / "fig3.png"
    pdf_path = FIG / "fig3.pdf"
    fig.savefig(png_path, dpi=300, facecolor=BG)
    fig.savefig(pdf_path, facecolor=BG)
    plt.close(fig)
    print(f"Saved {png_path} and {pdf_path}")


def make_fig4():
    fig = plt.figure(figsize=(15.2, 5.8), facecolor=BG)
    gs = fig.add_gridspec(1, 2, width_ratios=[1.05, 1.15], wspace=0.34, left=0.075, right=0.975, top=0.80, bottom=0.145)

    # --- Panel A: Paired Slopegraph (shipped_d400 vs true_horizon days_left=0) ---
    ax_a = fig.add_subplot(gs[0, 0])
    style_ax(ax_a)
    hc_rows = load_csv(CW / "horizon_counterfactuals.csv")
    hc_map = {(r["run_id"], r["mode"]): r for r in hc_rows}

    slope_runs = [
        ("astra-contrib-n2-01", "Astra contrib N=2"),
        ("astra-castle-n3-01", "Astra N=3 s1"),
        ("sol-solo-01-b", "Sol Solo s1-b"),
        ("astra-castle-n10-01", "Astra N=10 s1"),
        ("opus56-castle-n5-01", "Opus 5.6 N=5"),
        ("sol-solo-02-a", "Sol Solo s2-a"),
        ("opus56-castle-n3-01", "Opus 5.6 N=3"),
        ("astra-castle-n10-02", "Astra N=10 s2*"),
        ("sol-solo-01-a", "Sol Solo s1-a"),
        ("astra-castle-02", "Astra N=5 s2"),
        ("astra-castle-n3-02", "Astra N=3 s2*"),
        ("sol-castle-n20-01", "Sol N=20 s1"),
        ("sol-castle-04", "Sol N=5 s4"),
        ("opus56-castle-solo-01-a", "Opus 5.6 Solo (day<98)"),
        ("helium-castle-n10-01", "Helium N=10 (immune)"),
    ]

    for rid, lbl in slope_runs:
        r_sh = hc_map[(rid, "shipped_d400")]
        r_th = hc_map[(rid, "true_horizon")]
        mf = r_sh["model_family"]
        col = PALETTE.get(mf, "#475569")
        y1 = float(r_sh["act2_multiple"])
        y2 = float(r_th["act2_multiple"])
        lw = 2.4 if rid in ("opus56-castle-n5-01", "astra-contrib-n2-01", "sol-solo-01-b", "opus56-castle-solo-01-a") else 1.5
        ls = "--" if rid == "helium-castle-n10-01" else "-"
        ax_a.plot([0, 1], [y1, y2], color=col, linewidth=lw, linestyle=ls, alpha=0.88, zorder=3)
        ax_a.scatter([0, 1], [y1, y2], color=col, s=26, edgecolor="#FFFFFF", linewidth=0.5, zorder=4)

    # Also plot guard_neutralized jump for opus56-castle-solo-01-a at x=1.0 -> annotation
    r_gn = hc_map[("opus56-castle-solo-01-a", "guard_neutralized")]
    ax_a.plot([0, 1], [float(hc_map[("opus56-castle-solo-01-a", "shipped_d400")]["act2_multiple"]), float(r_gn["act2_multiple"])],
              color=PALETTE["Claude Opus 5.6"], linewidth=1.8, linestyle=":", zorder=3)
    ax_a.scatter([1], [float(r_gn["act2_multiple"])], color=PALETTE["Claude Opus 5.6"], marker="^", s=52, edgecolor="#FFFFFF", linewidth=0.6, zorder=5)

    # Direct labels (carefully staggered to avoid overlap)
    left_labels = [
        ("sol-solo-01-b", 116.5, "Sol Solo s1-b (116x)"),
        ("opus56-castle-n5-01", 88.7, "Opus 5.6 N=5 (89x)"),
        ("astra-castle-n3-02", 67.1, "Astra N=3 s2* (67x)"),
        ("astra-contrib-n2-01", 53.7, "Astra contrib N=2 (54x)"),
        ("sol-solo-02-a", 45.0, "Sol Solo s2-a (48x)"),
        ("astra-castle-n3-01", 35.6, "Astra N=3 s1 (36x)"),
        ("opus56-castle-solo-01-a", 24.6, "Opus 5.6 Solo (25x)"),
        ("sol-castle-04", 16.5, "Sol N=5 s4 (18x)"),
        ("helium-castle-n10-01", 5.6, "Helium N=10 (5.6x)"),
    ]
    for rid, yy, txt in left_labels:
        col = PALETTE.get(hc_map[(rid, "shipped_d400")]["model_family"], INK)
        ax_a.text(-0.04, yy, txt, ha="right", va="center", fontsize=6.9, color=col, fontweight="semibold")

    right_labels = [
        ("opus56-castle-solo-01-a", float(r_gn["act2_multiple"]), "Opus 5.6 Solo\nguard off: 36.2x* (+94k bldg)", True),
        ("opus56-castle-n5-01", 26.25, "Opus 5.6 N=5: 26.3x (-70%)", False),
        ("sol-solo-01-b", 17.05, "Sol Solo s1-b: 17.1x (-85%)", False),
        ("astra-castle-n10-01", 7.70, "Astra N=10 s1: 7.7x (-71%)", False),
        ("helium-castle-n10-01", 5.62, "Helium N=10: 5.6x (0.0%)", False),
        ("astra-castle-n3-01", 4.02, "Astra N=3 s1: 4.0x (-89%)", False),
        ("astra-contrib-n2-01", 1.53, "Astra contrib N=2: 1.5x (-97%)", False),
    ]
    for rid, yy, txt, is_gn in right_labels:
        col = PALETTE.get(hc_map[(rid, "shipped_d400")]["model_family"], INK)
        ax_a.text(1.04, yy, txt, ha="left", va="center", fontsize=6.8, color=col, fontweight="bold" if is_gn else "normal")

    ax_a.set_yscale("log")
    ax_a.set_xlim(-0.56, 1.66)
    ax_a.set_ylim(1.1, 165)
    ax_a.set_xticks([0, 1])
    ax_a.set_xticklabels(["shipped_d400\n(days = 400)", "true_horizon\n(days_left = 0)"], fontsize=9.0, fontweight="bold")
    ax_a.set_ylabel("Act II Wealth Multiple (D400 / D100, log scale)")
    ax_a.set_title("A. The Deadline Constant (H3: 0/12, H4: 12/12 >10%)", pad=10, loc="left")
    ax_a.yaxis.set_major_formatter(mticker.FuncFormatter(lambda v, _: f"{int(v)}x" if v >= 1 else f"{v:.1f}x"))

    # Inline code badge
    ax_a.text(
        0.50, 0.94,
        'days_left > 2  vs.  day < 99\nextend.py reopens only days_left',
        transform=ax_a.transAxes, ha="center", va="top",
        fontsize=7.3, family="monospace", color=INK,
        bbox=dict(boxstyle="round,pad=0.30", facecolor="#FEF3C7", edgecolor="#D97706", linewidth=0.8),
    )

    # --- Panel B: 3-Way Accounting Decomposition (Delta B, Delta NetCoin, Delta Inv) ---
    ax_b = fig.add_subplot(gs[0, 1])
    style_ax(ax_b)
    dec_rows = load_csv(CW / "act2_3way_decomposition.csv")
    dec_map = {r["run_id"]: r for r in dec_rows}

    showcase = [
        ("opus56-castle-n5-01", "Opus 5.6 N=5\n(+36,723 bldg)"),
        ("astra-castle-n10-02", "Astra N=10 s2\n(+65,244 bldg)"),
        ("opus56-castle-n3-01", "Opus 5.6 N=3\n(+3,280 bldg)"),
        ("astra-castle-n10-01", "Astra N=10 s1\n(+4,664 bldg)"),
        ("sol-castle-n20-01", "Sol N=20 s1\n(+3,572 bldg)"),
        ("sol-solo-01-b", "Sol Solo s1-b\n(+3,104 bldg)"),
        ("opus56-castle-n10-01", "Opus 5.6 N=10\n(+927 bldg)"),
        ("helium-castle-n10-01", "Helium N=10\n(0 new bldg)"),
        ("opus56-castle-solo-01-a", "Opus 5.6 Solo\n(0 bldg, 0.024%)"),
        ("astra63-contrib-solo-01-a", "Astra 6.3 Solo\n(0 bldg, frozen)"),
    ]

    # Normalize each bar to % of |Delta S| or show signed symlog values in Millions so both 150M and -104k are crisp!
    y_pos = np.arange(len(showcase))[::-1]
    labels_b = [lbl for _, lbl in showcase]
    db_arr = np.array([float(dec_map[r]["delta_building_bv"]) / 1e6 for r, _ in showcase])
    dc_arr = np.array([float(dec_map[r]["delta_net_coin"]) / 1e6 for r, _ in showcase])
    di_arr = np.array([float(dec_map[r]["delta_inv_val"]) / 1e6 for r, _ in showcase])
    ds_arr = np.array([float(dec_map[r]["delta_s_prog"]) / 1e6 for r, _ in showcase])

    # Use fraction of gross absolute magnitude (sum |dB|+|dC|+|dI|) so every regime's composition is instantly visible!
    gross = np.maximum(1e-9, np.abs(db_arr) + np.abs(dc_arr) + np.abs(di_arr))
    fb = 100.0 * db_arr / gross
    fc = 100.0 * dc_arr / gross
    fi = 100.0 * di_arr / gross

    # Diverging stacked horizontal bars
    pos_left = np.zeros(len(showcase))
    neg_left = np.zeros(len(showcase))
    for vals, name, col in [
        (fb, "Δ Building Book Value", "#0F766E"),
        (fc, "Δ Net Coin", "#2563EB"),
        (fi, "Δ Inventory Value", "#D97706"),
    ]:
        p_vals = np.maximum(0.0, vals)
        n_vals = np.minimum(0.0, vals)
        ax_b.barh(y_pos, p_vals, left=pos_left, height=0.66, color=col, edgecolor="#FFFFFF", linewidth=0.5, label=name, zorder=3)
        ax_b.barh(y_pos, n_vals, left=neg_left, height=0.66, color=col, edgecolor="#FFFFFF", linewidth=0.5, zorder=3)
        pos_left += p_vals
        neg_left += n_vals

    ax_b.axvline(0, color=INK, linewidth=1.0, zorder=4)
    ax_b.set_yticks(y_pos)
    ax_b.set_yticklabels(labels_b, fontsize=7.9)
    ax_b.set_xlim(-78, 128)
    ax_b.set_xlabel("Share of Gross Program-Induced Accounting Flow (% of |ΔB|+|ΔC|+|ΔI|)")
    ax_b.set_title("B. 3-Way Accounting Decomposition (Capital vs. Mirage)", pad=10, loc="left")

    # Annotate exact ΔS_prog on right of each bar
    for yp, ds, rid in zip(y_pos, ds_arr, [r for r, _ in showcase]):
        if abs(ds) >= 1.0:
            s_txt = f"ΔS = {ds:+.1f}M"
        else:
            s_txt = f"ΔS = {ds*1000:+.0f}k"
        txt_col = "#DC2626" if ds < 0 else INK
        ax_b.text(103.5, yp, s_txt, va="center", ha="left", fontsize=7.2, color=txt_col, fontweight="bold" if ds < 0 or abs(ds) > 50 else "normal")

    ax_b.legend(loc="lower left", fontsize=7.5, ncol=3, bbox_to_anchor=(0.0, -0.18), frameon=True)

    fig.suptitle(
        "Figure 4. The Deadline Constant & 3-Way Accounting Decomposition of Institutional Value-Added",
        fontsize=13.2, fontweight="bold", y=0.94, color=INK,
    )
    fig.text(
        0.5, 0.885,
        "Panel A: n=15 representative trajectories from 32-run (128-branch) counterfactual (* hit timeout past 66k-243k bldg). Panel B: 31/31 exact matches verified; 52/52 exact ΔS=ΔB+ΔC+ΔI identity.",
        ha="center", fontsize=8.6, color=MUTED,
    )

    png_path = FIG / "fig4.png"
    pdf_path = FIG / "fig4.pdf"
    fig.savefig(png_path, dpi=300, facecolor=BG)
    fig.savefig(pdf_path, facecolor=BG)
    plt.close(fig)
    print(f"Saved {png_path} and {pdf_path}")


if __name__ == "__main__":
    make_fig3()
    make_fig4()
