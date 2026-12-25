"""Generate two crisp 300-DPI catch-up visuals summarizing Directed Evolution (Gen 0 -> 1 -> 2)
and the newly completed Gemini 4 Neon & Hydrogen N=1..20 `contrib` curves.
"""

from __future__ import annotations

import json
import shutil
import sqlite3
import sys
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

BG = "#FAF8F5"
CARD = "#FFFFFF"
INK = "#191815"
MUTED = "#666259"
LIGHT_TEXT = "#8C877D"
GRID = "#E8E4DC"
BORDER = "#D5D0C5"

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
    "font.size": 10.2,
    "axes.titlesize": 11.8,
    "axes.titleweight": "bold",
    "axes.labelsize": 10.0,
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


def fmt_k(x, _pos=None):
    if x >= 1_000_000:
        v = x / 1_000_000
        return f"{v:.1f}M"
    if x >= 1_000:
        return f"{int(round(x / 1_000))}k"
    return str(int(x))


def make_chart_07_evolution(scratch: Path, out_path: Path):
    g0 = json.loads((scratch / "genomics_nh_n10.json").read_text(encoding="utf-8"))[0]
    g1 = json.loads((scratch / "genomics_gen1_neon_n10.json").read_text(encoding="utf-8"))[0]
    g2 = json.loads((scratch / "genomics_gen2_neon_n10.json").read_text(encoding="utf-8"))[0]

    fig = plt.figure(figsize=(14.4, 6.4), dpi=300)
    gs = fig.add_gridspec(2, 3, left=0.06, right=0.965, top=0.77, bottom=0.12, wspace=0.28, hspace=0.45, width_ratios=[0.78, 0.78, 1.55])

    fig.text(0.06, 0.945, "07  |  DIRECTED EVOLUTION CATCH-UP (GEN 0 → GEN 1 → GEN 2)", fontsize=8.8, fontweight="bold", color="#0F766E")
    fig.text(0.06, 0.892, "Microscope-Guided Playbooks Cut LLM Cost in Half & Unlocked Code Sharing — Exposing One Last Balance Knob", fontsize=13.8, fontweight="bold", color=INK)
    fig.text(0.06, 0.840, "Gemini 4 Neon (10-agent teams): Gen-1 cured hoarding & broke the 0% code-reuse barrier (under-scaled); Gen-2 made code sharing a top growth driver (over-built Guild Halls)", fontsize=9.6, color=MUTED)

    gens = ["Gen 0\n(Raw)", "Gen 1\n(v1)", "Gen 2\n(v2)"]
    cols = ["#64748B", "#0284C7", "#059669"]
    bx = np.arange(3)

    # 4 mini KPI bar charts on the left 2x2
    kpis = [
        (gs[0, 0], "Total LLM Wakes (Lower = Cheaper)", [280, 149, 133], ["280", "149\n(-47%)", "133\n(-53%)"], 345),
        (gs[0, 1], "Peer Code Policies Imported", [0, 44, 22], ["0\n(0%)", "44\n(1st ever!)", "22\n(Top Exon!)"], 56),
        (gs[1, 0], "Guild Halls Built by Day 100", [37, 11, 75], ["37", "11\n(capped)", "75\n(6.8×)"], 94),
        (gs[1, 1], "Day-400 Autonomous Wealth", [7.77, 2.63, 4.66], ["7.77M", "2.63M", "4.66M\n(+77%)"], 9.5),
    ]
    for spec, title, vals, lbls, ymax in kpis:
        ax = fig.add_subplot(spec)
        ax.bar(bx, vals, width=0.56, color=cols, zorder=3)
        for i, (v, lb) in enumerate(zip(vals, lbls)):
            ax.text(i, v + ymax * 0.03, lb, ha="center", va="bottom", fontsize=8.3, fontweight="bold", color=cols[i] if i > 0 else INK)
        clean_ax(ax)
        ax.set_ylim(0, ymax)
        ax.set_xticks(bx)
        ax.set_xticklabels(gens, fontsize=8.5, color=INK)
        ax.set_title(title, loc="left", fontsize=10.2, pad=8)
        if ymax < 15:
            ax.yaxis.set_major_formatter(mticker.FuncFormatter(lambda y, _: f"{y:.0f}M"))

    # Right tall panel: Overlaid Projected-Wealth Heartbeats (Days 0..100)
    ax_hb = fig.add_subplot(gs[:, 2])
    for rep, lbl, col, ls, lw in [
        (g0, "Gen 0 (Raw, 280 wakes → 486k)", "#64748B", "--", 2.1),
        (g1, "Gen 1 (v1 Playbook, 149 wakes → 233k)", "#0284C7", "-", 2.5),
        (g2, "Gen 2 (v2 Playbook, 133 wakes → 144k / 4.66M D400)", "#059669", "-", 2.7),
    ]:
        hb = rep["heartbeat"]
        ax_hb.plot([h["day"] for h in hb], [h["score"] for h in hb], color=col, linestyle=ls, linewidth=lw, label=lbl, zorder=4)

    # Crisp callouts showing the exact oscillation (under-cap vs over-build)
    ax_hb.annotate(
        "Day 29: Gen-2 surges early\n(Library publish + import = +46k!)",
        xy=(29, g2["heartbeat"][29]["score"]), xytext=(4, 240_000),
        fontsize=8.4, fontweight="bold", color="#059669",
        arrowprops=dict(arrowstyle="->", color="#059669", lw=1.2, connectionstyle="arc3,rad=-0.12"),
    )
    ax_hb.annotate(
        "Day 30–51 dip: 2 peers wiped local\npolicies & over-built 210 Guild Halls",
        xy=(48, g2["heartbeat"][48]["score"]), xytext=(22, 18_000),
        fontsize=8.2, fontweight="bold", color="#DC2626",
        arrowprops=dict(arrowstyle="->", color="#DC2626", lw=1.1, connectionstyle="arc3,rad=0.14"),
    )
    ax_hb.annotate(
        "Gen-1 flatlines Days 56–100\n(shared 1-GH cap trapped 92k coin)",
        xy=(80, g1["heartbeat"][80]["score"]), xytext=(18, 355_000),
        fontsize=8.4, fontweight="bold", color="#0284C7",
        arrowprops=dict(arrowstyle="->", color="#0284C7", lw=1.1, connectionstyle="arc3,rad=0.14"),
    )

    clean_ax(ax_hb)
    ax_hb.set_xlim(0, 101)
    ax_hb.set_ylim(0, 560_000)
    ax_hb.yaxis.set_major_formatter(mticker.FuncFormatter(fmt_k))
    ax_hb.set_xlabel("Game Day")
    ax_hb.set_ylabel("Projected Day-100 City Wealth")
    ax_hb.set_title("Projected Wealth Over Time: Gen 0 vs. Gen 1 vs. Gen 2", loc="left", pad=10)
    ax_hb.legend(loc="upper left", frameon=True, facecolor=CARD, edgecolor=GRID, fontsize=8.3)

    fig.text(
        0.06, 0.025,
        "Insight: Gen-1 under-scaled (1-GH cap) and Gen-2 over-corrected (210 GH before houses), while cutting LLM wakes >50% and proving shared code can drive top growth.",
        fontsize=8.4, color=LIGHT_TEXT,
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=300, facecolor=BG)
    plt.close(fig)


def make_chart_08_complete_gemini(out_path: Path):
    sizes = [1, 2, 3, 5, 10, 20]
    xmap = {n: i for i, n in enumerate(sizes)}

    def _collect(prefix: str):
        by_n_spa = {n: [] for n in sizes}
        by_n_wk = {n: [] for n in sizes}
        for p in sorted((ROOT / "runs").glob(f"{prefix}*")):
            db = p / "run.sqlite"
            if not db.exists():
                continue
            con = sqlite3.connect(f"file:{db.resolve().as_posix()}?mode=ro", uri=True)
            row = con.execute("SELECT round, state FROM head WHERE id = 1").fetchone()
            if not row or row[0] < 100:
                con.close()
                continue
            st = json.loads(row[1])
            n = len(st["seats"])
            if n in by_n_spa:
                by_n_spa[n].append(E.score(st) / n)
                wk = con.execute("SELECT COUNT(*) FROM attempts WHERE accepted = 1").fetchone()[0]
                by_n_wk[n].append(wk)
            con.close()
        return (
            {n: sum(v) / len(v) for n, v in by_n_spa.items() if v},
            {n: sum(v) / len(v) for n, v in by_n_wk.items() if v},
        )

    neon_spa, neon_wk = _collect("neon-contrib-")
    hydro_spa, hydro_wk = _collect("hydrogen-contrib-")

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13.6, 5.9), dpi=300)
    fig.subplots_adjust(left=0.075, right=0.955, top=0.77, bottom=0.14, wspace=0.25)

    fig.text(0.075, 0.945, "08  |  BACKGROUND GEMINI GRID UPDATE (24 / 40 RUNS COMPLETE)", fontsize=8.8, fontweight="bold", color="#0F766E")
    fig.text(0.075, 0.892, "Both 20-Agent Runs Finished: Neon Holds Flat, Hydrogen Drops Back Below Solo at 888 Wakes", fontsize=14.0, fontweight="bold", color=INK)
    fig.text(0.075, 0.840, "Latest completed Cooperative-Prompt curves (all finished seeds) — comparing per-agent wealth and total LLM wake cost across team size", fontsize=9.8, color=MUTED)

    # Panel A: Per-Agent Wealth N=1..20
    xs_n = [xmap[n] for n in sizes if n in neon_spa]
    ys_n = [neon_spa[n] for n in sizes if n in neon_spa]
    xs_h = [xmap[n] for n in sizes if n in hydro_spa]
    ys_h = [hydro_spa[n] for n in sizes if n in hydro_spa]

    ax1.plot(xs_n, ys_n, marker="s", markersize=7.0, linewidth=2.8, color="#0F766E", label="Gemini 4 Neon (8 solos, full N=1..20)", zorder=4)
    ax1.plot(xs_h, ys_h, marker="D", markersize=6.8, linewidth=2.6, color="#2563EB", label="Gemini 4 Hydrogen (full N=1..20)", zorder=4)

    ax1.text(xs_n[-1] + 0.14, ys_n[-1], f"{fmt_k(ys_n[-1])}/ag\n(912k total)", fontsize=8.8, fontweight="bold", color="#0F766E", va="center")
    ax1.text(xs_h[-1] + 0.14, ys_h[-1], f"{fmt_k(ys_h[-1])}/ag\n(304k total)", fontsize=8.8, fontweight="bold", color="#2563EB", va="center")
    ax1.text(0.14, ys_n[0] * 0.96, f"{fmt_k(ys_n[0])} solo mean\n(peak 319k!)", fontsize=8.4, fontweight="bold", color="#0F766E", va="top")

    clean_ax(ax1)
    ax1.set_xlim(-0.25, 5.95)
    ax1.set_ylim(0, 215_000)
    ax1.set_xticks(range(len(sizes)))
    ax1.set_xticklabels([f"N={n}" for n in sizes], fontsize=9.5, color=INK)
    ax1.yaxis.set_major_formatter(mticker.FuncFormatter(fmt_k))
    ax1.set_ylabel("Mean Day-100 Wealth per Agent")
    ax1.set_xlabel("Team Size (Number of Agents)")
    ax1.set_title("A. Per-Agent Wealth (N = 1 to N = 20)", loc="left", pad=10)
    ax1.legend(loc="upper right", frameon=True, facecolor=CARD, edgecolor=GRID, fontsize=8.5)

    # Panel B: Total LLM Wakes Burned per Game (with Gen-2 N=10 benchmark star!)
    wk_n = [neon_wk[n] for n in sizes if n in neon_wk]
    wk_h = [hydro_wk[n] for n in sizes if n in hydro_wk]
    ax2.plot(xs_h, wk_h, marker="D", markersize=6.8, linewidth=2.6, color="#2563EB", label="Hydrogen (Gen-0, 0 imports)", zorder=4)
    ax2.plot(xs_n, wk_n, marker="s", markersize=7.0, linewidth=2.8, color="#0F766E", label="Neon (Gen-0, 0 imports)", zorder=4)
    # Single clean marker for Gen-2 Neon N=10!
    ax2.plot([xmap[10]], [139], marker="*", markersize=14, color="#059669", linestyle="none", label="Neon Gen-2 Playbook (N=10: 139 wakes!)", zorder=6)

    ax2.text(xs_h[-1] + 0.14, wk_h[-1], f"{int(round(wk_h[-1]))}\nwakes!", fontsize=8.8, fontweight="bold", color="#2563EB", va="center")
    ax2.text(xs_n[-1] + 0.14, wk_n[-1], f"{int(round(wk_n[-1]))}\nwakes", fontsize=8.8, fontweight="bold", color="#0F766E", va="center")
    ax2.annotate(
        "Gen-2 Playbook (N=10)\nOnly 139 wakes (-51%!)\n22 peer code imports",
        xy=(xmap[10], 139), xytext=(2.1, 610),
        fontsize=8.6, fontweight="bold", color="#059669",
        arrowprops=dict(arrowstyle="->", color="#059669", lw=1.3, connectionstyle="arc3,rad=0.16"),
    )

    clean_ax(ax2)
    ax2.set_xlim(-0.25, 5.85)
    ax2.set_ylim(0, 980)
    ax2.set_xticks(range(len(sizes)))
    ax2.set_xticklabels([f"N={n}" for n in sizes], fontsize=9.5, color=INK)
    ax2.set_ylabel("Total LLM Wakes Burned per 100-Day Game")
    ax2.set_xlabel("Team Size (Number of Agents)")
    ax2.set_title("B. Compute Cost Explosion vs. Playbook Wake Discipline", loc="left", pad=10)
    ax2.legend(loc="upper left", frameon=True, facecolor=CARD, edgecolor=GRID, fontsize=8.4)

    fig.text(
        0.075, 0.025,
        "Live status: 24/40 Gemini contrib runs finished (all Seed-1 curves N=1..20 complete for both Neon & Hydrogen; Seed-2 N=5 & N=10 currently running).",
        fontsize=8.4, color=LIGHT_TEXT,
    )
    fig.savefig(out_path, dpi=300, facecolor=BG)
    plt.close(fig)


def main():
    scratch = Path(r"C:\Users\astro\.gemini\antigravity\brain\7cb0994e-a0c6-4bb0-bbe5-525d48f915b2\scratch")
    art = Path(r"C:\Users\astro\.gemini\antigravity\brain\7cb0994e-a0c6-4bb0-bbe5-525d48f915b2")
    out_dir = ROOT / "docs" / "figures" / "deck"
    out_dir.mkdir(parents=True, exist_ok=True)

    f7 = out_dir / "07_directed_evolution_gen0_1_2.png"
    f8 = out_dir / "08_neon_vs_hydrogen_complete_n1_to_n20.png"
    make_chart_07_evolution(scratch, f7)
    make_chart_08_complete_gemini(f8)
    for f in (f7, f8):
        shutil.copy2(f, art / f.name)
    print(f"Generated catch-up visuals -> {f7.name}, {f8.name}")


if __name__ == "__main__":
    main()
