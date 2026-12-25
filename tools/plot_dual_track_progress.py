"""Render a crisp 4-panel dual-track 300-DPI PNG interval report covering BOTH:
  - Track 1 (Colab Blackwell 102 GB): Stage A BF16 SmolSwarm-9B vs Qwen3.5-9B (24 games, seeds 311..314)
  - Track 2 (Local agy): Gemini Helium (gemini-helium@medium) castle + contrib scaling grid (5% weekly floor)

Usage:
    python tools/plot_dual_track_progress.py --stage-a stage_a.json --out fig_dual_HHMM.png
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu import engine as E, rules as R  # noqa: E402


COLORS = {
    "qwen": "#1B3B6F",
    "smol": "#D96B00",
    "castle": "#2E7D32",
    "contrib": "#6A1B9A",
    "running": "#1565C0",
    "done": "#2E7D32",
    "pending": "#ECEAE4",
    "bg": "#FAFAF8",
    "panel": "#FFFFFF",
    "grid": "#E6E4DF",
    "ink": "#1C242B",
}


def inv_val(st: dict[str, Any]) -> int:
    tot = 0
    for s in st.get("seats", ()):
        seat = st["seat"][s]
        for g, q in (seat.get("stock") or {}).items():
            tot += int(q) * int(R.PRICE[g])
        for g, q in E.escrow_of(st, s).items():
            tot += int(q) * int(R.PRICE[g])
    return tot


def scan_local_helium() -> dict[str, Any]:
    runs_dir = ROOT / "runs"
    status_path = runs_dir / "helium_grid_status.json"
    status = json.loads(status_path.read_text(encoding="utf-8")) if status_path.exists() else {}

    rows = []
    for db in sorted(runs_dir.glob("helium-*/run.sqlite")):
        rd = db.parent
        try:
            con = sqlite3.connect(f"file:{db.resolve().as_posix()}?mode=ro", uri=True)
            head = json.loads(con.execute("SELECT state FROM head WHERE id = 1").fetchone()[0])
            atts = con.execute("SELECT receipt, accepted FROM attempts").fetchall()
            con.close()
            n = len(head.get("seats", []))
            day = int(head.get("day", 0))
            d_tot = int(E.score(head))
            d_ex = d_tot - inv_val(head)
            acc = sum(int(a) for _, a in atts)
            out_tok = sum(int((json.loads(r).get("usage") or {}).get("output_tokens") or 0) for r, _ in atts)
            a2f = rd / "act2_exact_d400.json"
            a2 = json.loads(a2f.read_text(encoding="utf-8")) if a2f.exists() else None
            framing = "contrib" if "-contrib-" in rd.name else "castle"
            rows.append({
                "run": rd.name,
                "framing": framing,
                "N": n,
                "seed": str(head.get("seed", "")),
                "day": day,
                "d_tot": d_tot,
                "d_ex": d_ex,
                "d400_ex": a2["intact"]["score_ex_inv"] if a2 else None,
                "acc": acc,
                "all_att": len(atts),
                "out_tok": out_tok,
            })
        except Exception:
            pass
    return {"status": status, "runs": rows}


def render_dual_report(stage_a: dict[str, Any], helium: dict[str, Any], out_path: Path, ts_label: str) -> None:
    plt.rcParams.update({
        "font.family": "DejaVu Sans",
        "axes.edgecolor": "#C7C3BA",
        "axes.linewidth": 0.9,
        "axes.facecolor": COLORS["panel"],
        "figure.facecolor": COLORS["bg"],
        "text.color": COLORS["ink"],
        "axes.labelcolor": COLORS["ink"],
        "xtick.color": "#37474F",
        "ytick.color": "#37474F",
    })

    fig = plt.figure(figsize=(16.6, 10.0), dpi=220)
    gs = fig.add_gridspec(2, 2, hspace=0.38, wspace=0.28, left=0.115, right=0.955, top=0.87, bottom=0.095)

    gpu = stage_a.get("gpu", "Colab Blackwell G4")
    h_st = helium.get("status", {})
    w_left = h_st.get("gemini_weekly_pct_left")
    h5_left = h_st.get("gemini_5h_pct_left")
    quota_str = f"Gemini Weekly: {w_left:.0f}% left (5% floor) | 5h: {h5_left:.0f}%" if w_left is not None else "Gemini Quota: polling"

    fig.suptitle(
        f"OpenERiDU Dual-Track Live Progress ({ts_label})",
        fontsize=15.5, fontweight="bold", x=0.03, y=0.955, ha="left",
    )
    fig.text(
        0.03, 0.920,
        f"Track 1 (Colab): {gpu} [Stage A Exact BF16, 65k ctx]    |    Track 2 (Local): gemini-helium@medium ({quota_str})",
        fontsize=9.6, color="#455A64", ha="left",
    )

    # ------------------------------------------------------------------
    # PANEL A: Track 1 Stage A 24-Game Completion Grid (6 rows x 4 seeds)
    # ------------------------------------------------------------------
    axA = fig.add_subplot(gs[0, 0])
    seeds = ["311", "312", "313", "314"]
    rows_spec = [
        ("Qwen3.5 N=1 (a)", "qwen35_9b", "solo", "a"),
        ("Qwen3.5 N=1 (b)", "qwen35_9b", "solo", "b"),
        ("Qwen3.5 N=4", "qwen35_9b", "castle", "a"),
        ("SmolSwarm N=1 (a)", "smolswarm_9b", "solo", "a"),
        ("SmolSwarm N=1 (b)", "smolswarm_9b", "solo", "b"),
        ("SmolSwarm N=4", "smolswarm_9b", "castle", "a"),
    ]
    sa_runs = {r["run"]: r for r in stage_a.get("runs", []) if "error" not in r}
    grid = np.zeros((6, 4))
    cell_txt = [["" for _ in range(4)] for _ in range(6)]
    done_cnt = 0
    for ri, (_, arm, kind, rep) in enumerate(rows_spec):
        for ci, sd in enumerate(seeds):
            rname = f"smol-{arm}-solo-{sd}-{rep}" if kind == "solo" else f"smol-{arm}-castle-n4-{sd}"
            r = sa_runs.get(rname)
            if r:
                d = int(r["day"])
                grid[ri, ci] = d / 100.0
                if d >= 100:
                    done_cnt += 1
                    cell_txt[ri][ci] = f"D100\ntot={r['d_tot']:,}"
                else:
                    cell_txt[ri][ci] = f"D{d}/100\n{r['d_tot']:,}"
            else:
                grid[ri, ci] = np.nan
                cell_txt[ri][ci] = "queued"

    cmap = matplotlib.colors.LinearSegmentedColormap.from_list("prog", ["#BBDEFB", "#42A5F5", "#2E7D32"])
    cmap.set_bad("#F1EFEA")
    axA.imshow(grid, aspect="auto", cmap=cmap, vmin=0.0, vmax=1.0)
    for ri in range(6):
        for ci in range(4):
            val = grid[ri, ci]
            txt_col = "#FFFFFF" if (not np.isnan(val) and val >= 0.65) else "#37474F"
            axA.text(ci, ri, cell_txt[ri][ci], ha="center", va="center", fontsize=8.0,
                     fontweight="bold" if not np.isnan(val) else "normal", color=txt_col)
    axA.set_xticks(np.arange(4))
    axA.set_xticklabels([f"Seed {s}" for s in seeds], fontsize=9.0, fontweight="bold")
    axA.set_yticks(np.arange(6))
    axA.set_yticklabels([r[0] for r in rows_spec], fontsize=8.6, fontweight="bold")
    axA.axhline(2.5, color="#FFFFFF", linewidth=2.6)
    for cx in np.arange(-0.5, 4, 1):
        axA.axvline(cx, color="#FFFFFF", linewidth=1.2)
    for ry in np.arange(-0.5, 6, 1):
        axA.axhline(ry, color="#FFFFFF", linewidth=1.2)
    axA.set_title(f"A. Track 1: Stage A BF16 Grid ({done_cnt}/24 Complete)", fontsize=11.3, fontweight="bold", loc="left", pad=8)

    # ------------------------------------------------------------------
    # PANEL B: Track 2 Gemini Helium Live Run Progress (castle vs contrib)
    # ------------------------------------------------------------------
    axB = fig.add_subplot(gs[0, 1])
    h_runs = helium.get("runs", [])
    if h_runs:
        # Show up to 10 active/completed Helium runs sorted by queue order
        h_show = h_runs[:10]
        y_pos = np.arange(len(h_show))[::-1]
        for y, r in zip(y_pos, h_show):
            axB.barh(y, 100, height=0.60, color="#ECEAE4", zorder=1)
            pct = min(100.0, float(r["day"]))
            col = COLORS["done"] if r["day"] >= 100 else (COLORS["castle"] if r["framing"] == "castle" else COLORS["contrib"])
            axB.barh(y, pct, height=0.60, color=col, alpha=0.88, zorder=2)
            lbl_txt = f"D{r['day']}/100 | tot={r['d_tot']:,} | ex={r['d_ex']:,} | {r['acc']} wk"
            if pct >= 62:
                axB.text(2.0, y, lbl_txt, va="center", ha="left", fontsize=8.0, color="#FFFFFF", fontweight="bold", zorder=3)
            else:
                axB.text(max(pct + 1.8, 2.0), y, lbl_txt, va="center", ha="left", fontsize=8.0, color=COLORS["ink"], zorder=3)
        axB.set_yticks(y_pos)
        axB.set_yticklabels([r["run"].replace("helium-", "") for r in h_show], fontsize=8.4, fontweight="bold")
        axB.set_xlim(0, 100)
        axB.set_xlabel("Simulation Day (%)", fontsize=9.2)
        axB.grid(axis="x", color=COLORS["grid"], linestyle="--", linewidth=0.7, zorder=0)
    else:
        axB.text(0.5, 0.5, "Gemini Helium starting Day 1...", ha="center", va="center", transform=axB.transAxes, fontsize=10)
    axB.spines["top"].set_visible(False)
    axB.spines["right"].set_visible(False)
    h_done = len(h_st.get("completed_runs") or [])
    axB.set_title(f"B. Track 2: Gemini Helium Progress ({h_done}/26 Complete)", fontsize=11.3, fontweight="bold", loc="left", pad=8)

    # ------------------------------------------------------------------
    # PANEL C: Track 1 Stage A Live Metrics (Tokens/Wake & Total Wealth)
    # ------------------------------------------------------------------
    axC = fig.add_subplot(gs[1, 0])
    sa_list = [r for r in stage_a.get("runs", []) if "error" not in r and r["day"] > 0]
    if sa_list:
        groups = [
            ("Qwen3.5\nN=1", [r for r in sa_list if r["arm"] == "qwen35_9b" and r["N"] == 1], COLORS["qwen"]),
            ("Qwen3.5\nN=4", [r for r in sa_list if r["arm"] == "qwen35_9b" and r["N"] == 4], "#3B6EA5"),
            ("SmolSwarm\nN=1", [r for r in sa_list if r["arm"] == "smolswarm_9b" and r["N"] == 1], "#E68A00"),
            ("SmolSwarm\nN=4", [r for r in sa_list if r["arm"] == "smolswarm_9b" and r["N"] == 4], COLORS["smol"]),
        ]
        groups = [g for g in groups if g[1]]
        gx = np.arange(len(groups))
        w = 0.34
        mean_tot = [np.mean([r["d_tot"] for r in g[1]]) for g in groups]
        mean_tpw = [np.mean([r["out_tok"] / max(1, r["acc"]) for r in g[1]]) for g in groups]

        b1 = axC.bar(gx - w / 2, mean_tot, width=w, color=[g[2] for g in groups], label="Mean Total Wealth")
        axC.set_ylabel("Mean Settlement Total Wealth", fontsize=9.2, color=COLORS["ink"])
        axC.set_ylim(0, max(500, max(mean_tot) * 1.32))
        axC2 = axC.twinx()
        b2 = axC2.bar(gx + w / 2, mean_tpw, width=w, color="#607D8B", alpha=0.75, label="Output Tokens / Wake")
        axC2.set_ylabel("Output Tokens / Wake", fontsize=9.0, color="#455A64")
        axC2.set_ylim(0, max(900, max(mean_tpw) * 1.32))

        for rect in b1:
            h = rect.get_height()
            axC.text(rect.get_x() + rect.get_width() / 2, h + max(10, h * 0.02), f"{h:,.0f}", ha="center", va="bottom", fontsize=8.0, fontweight="bold")
        for rect in b2:
            h = rect.get_height()
            axC2.text(rect.get_x() + rect.get_width() / 2, h + 15, f"{h:.0f}", ha="center", va="bottom", fontsize=8.0, color="#455A64", fontweight="bold")

        axC.set_xticks(gx)
        axC.set_xticklabels([f"{g[0]}\n(n={len(g[1])}, D{int(np.mean([r['day'] for r in g[1]]))})" for g in groups], fontsize=8.4)
        axC.grid(axis="y", color=COLORS["grid"], linestyle="--", linewidth=0.7)
        axC.spines["top"].set_visible(False)
        axC2.spines["top"].set_visible(False)
    else:
        tail = "\n".join((stage_a.get("log_tail") or ["vLLM BF16 starting on Blackwell G4..."])[-6:])
        axC.text(0.04, 0.5, f"Stage A BF16 initializing on Blackwell G4:\n\n{tail}", ha="left", va="center",
                 transform=axC.transAxes, fontsize=8.0, family="monospace", color="#37474F")
    axC.set_title("C. Track 1: Stage A BF16 Live Wealth & Conciseness", fontsize=11.3, fontweight="bold", loc="left", pad=8)

    # ------------------------------------------------------------------
    # PANEL D: Track 2 Gemini Quota Gauge + Helium Castle vs Contrib
    # ------------------------------------------------------------------
    axD = fig.add_subplot(gs[1, 1])
    # Top half: quota bars, bottom half inside axes: clean Helium scoreboard (zero overlap with x-axis!)
    q_labels = ["Gemini Weekly\nRemaining", "Gemini 5-Hour\nRemaining"]
    q_vals = [float(w_left) if w_left is not None else 0.0, float(h5_left) if h5_left is not None else 0.0]
    qy = np.array([2.15, 1.45])
    axD.barh(qy, [100, 100], height=0.42, color="#ECEAE4", zorder=1)
    q_cols = ["#2E7D32" if v > 15 else ("#F57C00" if v > 5 else "#C62828") for v in q_vals]
    axD.barh(qy, q_vals, height=0.42, color=q_cols, alpha=0.9, zorder=2)
    axD.axvline(5.0, color="#C62828", linestyle="--", linewidth=1.6, zorder=4)
    axD.text(6.5, 2.52, "Hard 5% auto-pause floor", color="#C62828", fontsize=8.2, fontweight="bold")
    for y, v in zip(qy, q_vals):
        axD.text(max(v + 2.0, 8.0) if v < 55 else 3.0, y, f"{v:.0f}% remaining",
                 va="center", ha="left", fontsize=9.0, fontweight="bold",
                 color="#FFFFFF" if v >= 55 else COLORS["ink"], zorder=5)

    h_lines = []
    for r in h_runs[:6]:
        h_lines.append(
            f"{r['run'].replace('helium-', ''):<17} D{r['day']:>3} | tot={r['d_tot']:>9,} | ex={r['d_ex']:>9,} | wk={r['acc']:>3}"
        )
    if not h_lines:
        h_lines = ["Waiting for first committed Helium days..."]
    axD.text(
        0.02, 0.04, "\n".join(h_lines),
        transform=axD.transAxes, ha="left", va="bottom", fontsize=7.6, family="monospace",
        bbox=dict(boxstyle="round,pad=0.35", facecolor="#FAFAF8", edgecolor="#D8D5CE"),
        zorder=6,
    )
    axD.set_yticks(qy)
    axD.set_yticklabels(q_labels, fontsize=8.8, fontweight="bold")
    axD.set_xlim(0, 100)
    axD.set_ylim(-0.25, 2.75)
    axD.set_xlabel("Quota Remaining (%)", fontsize=9.0)
    axD.grid(axis="x", color=COLORS["grid"], linestyle="--", linewidth=0.7, zorder=0)
    axD.spines["top"].set_visible(False)
    axD.spines["right"].set_visible(False)
    axD.set_title("D. Track 2: Gemini Quota Guard & Helium Scoreboard", fontsize=11.3, fontweight="bold", loc="left", pad=8)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=220)
    plt.close(fig)
    print(f"Saved dual-track PNG -> {out_path}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--stage-a", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--ts-label", default="")
    args = ap.parse_args()
    sa = json.loads(Path(args.stage_a).read_text(encoding="utf-8"))
    he = scan_local_helium()
    render_dual_report(sa, he, Path(args.out), ts_label=args.ts_label or sa.get("ts_utc", ""))


if __name__ == "__main__":
    main()
