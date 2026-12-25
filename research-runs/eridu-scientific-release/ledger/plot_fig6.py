import csv
import json
from collections import defaultdict
from pathlib import Path

import matplotlib as mpl
import matplotlib.gridspec as gridspec
import matplotlib.pyplot as plt
import numpy as np

REPO = Path(r"C:\Users\astro\Desktop\Eridu-e11")
LEDGER = REPO / "research-runs" / "eridu-scientific-release" / "ledger"
FIG_DIR = REPO / "research-runs" / "eridu-scientific-release" / "figures"
FIG_DIR.mkdir(parents=True, exist_ok=True)

# Unified publication palette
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
    "GPT-6.1 Terra": "#64748B",
    "Inkling 2 Small": "#94A3B8",
    "Inkling 2 Mini": "#CBD5E1",
}
BG = "#FAFAFA"
GRID = "#E2E8F0"
INK = "#0F172A"
MUTED = "#475569"
QWEN_COLOR = "#64748B"
SMOL_COLOR = "#2563EB"
PASSIVE_COLOR = "#DC2626"

mpl.rcParams.update({
    "font.family": "sans-serif",
    "font.sans-serif": ["DejaVu Sans", "Arial", "Helvetica"],
    "axes.edgecolor": "#CBD5E1",
    "axes.linewidth": 0.9,
    "axes.facecolor": "#FFFFFF",
    "figure.facecolor": BG,
    "savefig.facecolor": BG,
    "text.color": INK,
    "axes.labelcolor": INK,
    "xtick.color": MUTED,
    "ytick.color": MUTED,
    "pdf.fonttype": 42,
    "ps.fonttype": 42,
})

# Load Stage B data
with (LEDGER / "stage_b_audit.csv").open("r", encoding="utf-8") as f:
    sb_rows = list(csv.DictReader(f))
sb_summary = json.loads((LEDGER / "stage_b_summary.json").read_text(encoding="utf-8"))

# Load frontier resource ledger
with (LEDGER / "resource_ledger.csv").open("r", encoding="utf-8") as f:
    res_rows = list(csv.DictReader(f))

fig = plt.figure(figsize=(17.2, 6.1))
gs = gridspec.GridSpec(1, 3, width_ratios=[1.22, 1.02, 1.26], wspace=0.28, left=0.048, right=0.982, top=0.77, bottom=0.15)

# Panel A: two sub-axes side by side for paired slopegraph (N=4, seeds 311..320)
gs_a = gridspec.GridSpecFromSubplotSpec(1, 2, subplot_spec=gs[0], wspace=0.38)
ax_a1 = fig.add_subplot(gs_a[0])
ax_a2 = fig.add_subplot(gs_a[1])

seeds = list(range(311, 321))
q4 = {int(r["seed"]): r for r in sb_rows if r["arm"] == "qwen35_9b" and int(r["N"]) == 4}
s4 = {int(r["seed"]): r for r in sb_rows if r["arm"] == "smolswarm_9b" and int(r["N"]) == 4}

# A1: Score / 1k Output Tokens
qy1 = np.array([float(q4[sd]["E_total_per_1k_out"]) for sd in seeds])
sy1 = np.array([float(s4[sd]["E_total_per_1k_out"]) for sd in seeds])
for qv, sv in zip(qy1, sy1):
    ax_a1.plot([0, 1], [qv, sv], color=SMOL_COLOR, alpha=0.45, lw=1.35, zorder=2)
ax_a1.scatter(np.zeros_like(qy1), qy1, color=QWEN_COLOR, s=28, zorder=3, edgecolor="white", linewidth=0.5)
ax_a1.scatter(np.ones_like(sy1), sy1, color=SMOL_COLOR, s=28, zorder=3, edgecolor="white", linewidth=0.5)
ax_a1.plot([0, 1], [qy1.mean(), sy1.mean()], color=INK, lw=2.3, zorder=4)
ax_a1.scatter([0, 1], [qy1.mean(), sy1.mean()], color=[QWEN_COLOR, SMOL_COLOR], s=58, zorder=5, edgecolor=INK, linewidth=1.0)
ax_a1.text(0.0, qy1.mean() - 1.5, f"{qy1.mean():.2f}", ha="center", va="top", fontsize=8.0, fontweight="bold", color=INK)
ax_a1.text(1.0, sy1.mean() + 1.0, f"{sy1.mean():.2f}", ha="center", va="bottom", fontsize=8.0, fontweight="bold", color=INK)
ax_a1.set_xticks([0, 1])
ax_a1.set_xticklabels(["Qwen3.5\n9B", "SmolSwarm\n9B"], fontsize=8.5)
ax_a1.set_xlim(-0.28, 1.28)
ax_a1.set_ylim(0, 22.5)
ax_a1.set_ylabel("D100 Score / 1k Out Tokens", fontsize=9.0, fontweight="bold")
ax_a1.set_title("Efficiency: 1.686x\n(10/10 wins, p=0.00195)", fontsize=8.7, fontweight="bold", color=SMOL_COLOR, pad=6)
ax_a1.grid(axis="y", color=GRID, lw=0.7, zorder=0)
ax_a1.spines["top"].set_visible(False)
ax_a1.spines["right"].set_visible(False)

# A2: Day-100 Total Score vs Passive Empty-Reply Baseline (2,424)
qy2 = np.array([float(q4[sd]["d100_total"]) for sd in seeds])
sy2 = np.array([float(s4[sd]["d100_total"]) for sd in seeds])
for qv, sv in zip(qy2, sy2):
    col = "#94A3B8"
    ax_a2.plot([0, 1], [qv, sv], color=col, alpha=0.55, lw=1.25, zorder=2)
ax_a2.scatter(np.zeros_like(qy2), qy2, color=QWEN_COLOR, s=28, zorder=3, edgecolor="white", linewidth=0.5)
ax_a2.scatter(np.ones_like(sy2), sy2, color=SMOL_COLOR, s=28, zorder=3, edgecolor="white", linewidth=0.5)
ax_a2.plot([0, 1], [qy2.mean(), sy2.mean()], color=INK, lw=2.3, zorder=4)
ax_a2.scatter([0, 1], [qy2.mean(), sy2.mean()], color=[QWEN_COLOR, SMOL_COLOR], s=58, zorder=5, edgecolor=INK, linewidth=1.0)
ax_a2.axhline(2424, color=PASSIVE_COLOR, ls="--", lw=1.8, zorder=3)
ax_a2.text(0.5, 2490, "Passive empty-reply: 2,424", ha="center", va="bottom", fontsize=7.1, fontweight="bold", color=PASSIVE_COLOR)
ax_a2.text(0.0, qy2.mean() - 180, f"{qy2.mean():,.0f}", ha="center", va="top", fontsize=7.7, fontweight="bold", color=INK)
ax_a2.text(1.0, sy2.mean() - 130, f"{sy2.mean():,.0f}", ha="center", va="top", fontsize=7.7, fontweight="bold", color=INK, bbox=dict(boxstyle="square,pad=0.08", fc="white", ec="none", alpha=0.8))
ax_a2.set_xticks([0, 1])
ax_a2.set_xticklabels(["Qwen3.5\n9B", "SmolSwarm\n9B"], fontsize=8.5)
ax_a2.set_xlim(-0.28, 1.28)
ax_a2.set_ylim(450, 2950)
ax_a2.set_ylabel("D100 Total Score (N=4)", fontsize=9.0, fontweight="bold")
ax_a2.set_title("Total Score: p=0.275\n(18/20 N=4 < passive)", fontsize=8.7, fontweight="bold", color=PASSIVE_COLOR, pad=6)
ax_a2.grid(axis="y", color=GRID, lw=0.7, zorder=0)
ax_a2.spines["top"].set_visible(False)
ax_a2.spines["right"].set_visible(False)

# Shared Panel A label
fig.text(0.048, 0.875, "A. Stage B Paired-Seed Slopegraph (N=4, seeds 311-320, n=10 pairs)", fontsize=10.0, fontweight="bold", color=INK)

# Panel B: Legacy X_100 vs Corrected Delta K_100 (all 40 Stage B runs)
ax_b = fig.add_subplot(gs[1])
rng = np.random.default_rng(42)

groups = [
    ("Legacy X_100\nN=1 (n=20)", [float(r["d100_ex_inv_legacy_X"]) for r in sb_rows if int(r["N"]) == 1], "#DC2626"),
    ("Corrected ΔK_100\nN=1 (n=20)", [float(r["d100_delta_k_corrected"]) for r in sb_rows if int(r["N"]) == 1], "#059669"),
    ("Legacy X_100\nN=4 (n=20)", [float(r["d100_ex_inv_legacy_X"]) for r in sb_rows if int(r["N"]) == 4], "#DC2626"),
    ("Corrected ΔK_100\nN=4 (n=20)", [float(r["d100_delta_k_corrected"]) for r in sb_rows if int(r["N"]) == 4], "#059669"),
]
ax_b.axhline(0, color=INK, ls="--", lw=1.2, alpha=0.8, zorder=1)
for i, (lbl, vals, col) in enumerate(groups):
    arr = np.array(vals)
    jitter = rng.uniform(-0.19, 0.19, size=len(arr))
    ax_b.scatter(np.full_like(arr, i) + jitter, arr, color=col, alpha=0.52, s=26, edgecolor="white", linewidth=0.4, zorder=3)
    bp = ax_b.boxplot(arr, positions=[i], widths=0.42, showfliers=False, patch_artist=True,
                      medianprops=dict(color=INK, lw=1.8),
                      boxprops=dict(facecolor=col, alpha=0.16, edgecolor=col, lw=1.1),
                      whiskerprops=dict(color=col, lw=1.0),
                      capprops=dict(color=col, lw=1.0), zorder=2)
    neg_cnt = int(np.sum(arr < 0))
    ax_b.text(i, arr.max() + 26, f"{neg_cnt}/20\nneg", ha="center", va="bottom", fontsize=7.3, fontweight="bold", color=col)

ax_b.annotate("I₀ = 86 / seat\n(+86 at N=1,\n+344 at N=4)", xy=(2.5, -240), xytext=(0.45, -355),
              fontsize=7.3, color=MUTED, bbox=dict(boxstyle="round,pad=0.3", fc="#FFFFFF", ec="#CBD5E1", lw=0.8))
ax_b.text(1.45, 495, "Overall negative: 38/40 -> 8/40\nN=4 ΔK/1kOut: +0.225 (p=0.439)\nPassive failure unchanged: 36/40",
          ha="center", va="top", fontsize=7.4, color=INK,
          bbox=dict(boxstyle="round,pad=0.32", fc="#F1F5F9", ec="#CBD5E1", lw=0.8))
ax_b.set_xticks(range(4))
ax_b.set_xticklabels([g[0] for g in groups], fontsize=7.6)
ax_b.set_ylim(-415, 525)
ax_b.set_ylabel("Non-Inventory Wealth Change at D100", fontsize=9.0, fontweight="bold")
ax_b.grid(axis="y", color=GRID, lw=0.7, zorder=0)
ax_b.spines["top"].set_visible(False)
ax_b.spines["right"].set_visible(False)
fig.text(0.398, 0.875, "B. Starting-Inventory Bias Fix (X_t vs ΔK_t)", fontsize=10.2, fontweight="bold", color=INK)

# Panel C: Frontier Effective Work (W_eff) Pareto Frontier (log-log, n=264)
ax_c = fig.add_subplot(gs[2])
by_fam = defaultdict(list)
for r in res_rows:
    sc = float(r["d100_score"]) if r["d100_score"] not in ("", "None") else None
    wh = float(r["W_eff_high"]) if r["W_eff_high"] not in ("", "None") else None
    if sc and sc > 0 and wh and wh > 0:
        by_fam[r["model_family"]].append((wh / 1000.0, sc))

# Plot raw points first (behind medians)
medians = []
for fam, pts in sorted(by_fam.items(), key=lambda kv: -len(kv[1])):
    xs = np.array([p[0] for p in pts])
    ys = np.array([p[1] for p in pts])
    col = MODEL_COLORS.get(fam, "#64748B")
    ax_c.scatter(xs, ys, color=col, alpha=0.22, s=16, lw=0, zorder=2)
    mx, my = float(np.median(xs)), float(np.median(ys))
    medians.append((fam, mx, my, len(pts), col))

# Compute upper-left Pareto frontier over model medians
sorted_m = sorted(medians, key=lambda t: t[1])
pareto = []
best_y = -1.0
for t in sorted_m:
    if t[2] > best_y:
        pareto.append(t)
        best_y = t[2]
if len(pareto) >= 2:
    ax_c.plot([p[1] for p in pareto], [p[2] for p in pareto], ls="--", lw=1.4, color=INK, alpha=0.65, zorder=3, label="_nolegend_")

# Plot median markers and legend labels
short_names = {
    "Gemini 4 Hydrogen": "Hydrogen",
    "Claude Opus 5.5": "Opus 5.5",
    "Gemini 4 Neon": "Neon",
    "Gemini Helium": "Helium",
    "GPT-6.2 Sol": "Sol 6.2",
    "GPT-6.2 Astra": "Astra 6.2",
    "Claude Fable 5.2": "Fable 5.2",
    "GPT-6.1 Terra": "Terra 6.1",
    "Inkling 2 Mini": "Inkling Mini",
    "Inkling 2 Small": "Inkling Small",
    "Claude Opus 5.6": "Opus 5.6",
    "GPT-6.3 Astra": "Astra 6.3",
}
for fam, mx, my, n_cnt, col in sorted(medians, key=lambda t: -t[2]):
    ax_c.scatter([mx], [my], color=col, s=82, edgecolor=INK, lw=0.9, zorder=5,
                 label=f"{short_names.get(fam, fam)} (n={n_cnt})")

# Selective non-overlapping annotations for key regime exemplars
annots = {
    "GPT-6.3 Astra": (-12, 6, "right", "bottom", "Astra 6.3\n(contrib, n=2)"),
    "Claude Opus 5.6": (10, 12, "left", "bottom", "Opus 5.6\n(capital)"),
    "GPT-6.2 Astra": (-12, 8, "right", "bottom", "Astra 6.2"),
    "GPT-6.2 Sol": (-24, 16, "right", "bottom", "Sol (24.9%\nawake N=10)"),
    "Gemini Helium": (14, -4, "left", "center", "Helium (98.4%\nawake N=10;\nlabor mode)"),
}
for fam, mx, my, n_cnt, col in medians:
    if fam in annots:
        dx, dy, ha, va, txt = annots[fam]
        ax_c.annotate(txt, xy=(mx, my), xytext=(dx, dy), textcoords="offset points",
                      ha=ha, va=va, fontsize=6.9, fontweight="bold", color=col,
                      arrowprops=dict(arrowstyle="-", color=col, lw=0.85, alpha=0.8), zorder=6)

ax_c.set_xscale("log")
ax_c.set_yscale("log")
ax_c.set_xlim(12, 22000)
ax_c.set_ylim(1000, 9e7)
ax_c.set_xlabel("Effective Generated Work, W_eff (1k tokens, additive bound)", fontsize=9.0, fontweight="bold")
ax_c.set_ylabel("Day-100 Score (log scale)", fontsize=9.0, fontweight="bold")
ax_c.grid(True, which="major", color=GRID, lw=0.7, zorder=0)
ax_c.spines["top"].set_visible(False)
ax_c.spines["right"].set_visible(False)
ax_c.legend(loc="lower right", fontsize=6.6, frameon=True, facecolor="#FFFFFF", edgecolor="#CBD5E1", ncol=2, borderpad=0.35, labelspacing=0.25, columnspacing=0.6)
fig.text(0.692, 0.875, "C. Frontier Effective Work Pareto (n=264 complete runs)", fontsize=10.2, fontweight="bold", color=INK)

fig.suptitle("Figure 6. Passive-Baseline Failure, Starting-Inventory Correction, and Frontier Effective-Work Efficiency",
             fontsize=12.8, fontweight="bold", y=0.955, color=INK)
fig.text(0.5, 0.032,
         "Sources: Stage B exact BF16 paired cohort (n=40 runs, seeds 311-320) verified against deterministic empty-reply passive baselines (606 / 2,424 D100; 2,412 / 9,648 D400).\n"
         "Expanded frontier corpus (n=264 complete 100-day runs; conservative additive W_eff = output + reasoning tokens for agy). Raw run points plotted behind summaries.",
         ha="center", va="center", fontsize=7.6, color=MUTED, style="italic", linespacing=1.35)

png_path = FIG_DIR / "fig6.png"
pdf_path = FIG_DIR / "fig6.pdf"
fig.savefig(png_path, dpi=300)
fig.savefig(pdf_path)
plt.close(fig)
print("Saved:", png_path, "and", pdf_path)
