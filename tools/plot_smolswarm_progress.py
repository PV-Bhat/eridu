"""Render a crisp 4-panel 300-DPI PNG progress report from live Colab Stage 0 / Stage A telemetry JSON.

Usage:
    python tools/plot_smolswarm_progress.py --in telemetry.json --out stage0_live_progress.png
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
import numpy as np


COLORS = {
    "qwen35_9b_n1": "#3B6EA5",
    "qwen35_9b_n4": "#1B3B6F",
    "smolswarm_9b_n1": "#E68A00",
    "smolswarm_9b_n4": "#B84A00",
    "done": "#2E7D32",
    "running": "#1565C0",
    "pending": "#CFD8DC",
    "ok": "#2E7D32",
    "fail": "#C62828",
    "muted": "#607D8B",
    "bg": "#FAFAF8",
    "panel": "#FFFFFF",
    "grid": "#E6E4DF",
    "ink": "#1C242B",
}


def run_key(r: dict[str, Any]) -> str:
    arm = "smolswarm_9b" if "smolswarm" in r.get("arm", "") or "smolswarm" in r.get("run", "") else "qwen35_9b"
    n = int(r.get("N", 1))
    return f"{arm}_n{n}"


def run_label(r: dict[str, Any]) -> str:
    arm = "SmolSwarm-9B" if "smolswarm" in r.get("arm", "") or "smolswarm" in r.get("run", "") else "Qwen3.5-9B"
    return f"{arm} (N={r.get('N', '?')})"


def render_report(snap: dict[str, Any], out_path: Path, title_suffix: str = "") -> None:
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

    fig = plt.figure(figsize=(16.2, 9.8), dpi=220)
    gs = fig.add_gridspec(2, 2, hspace=0.40, wspace=0.28, left=0.145, right=0.935, top=0.875, bottom=0.105)

    ts = snap.get("ts_utc", "")
    gpu = snap.get("gpu", "Colab L4")
    fig.suptitle(
        f"OpenERiDU x SmolSwarm-9B: Live Stage 0 & Math Control Report{title_suffix}",
        fontsize=15.5, fontweight="bold", x=0.03, y=0.955, ha="left",
    )
    fig.text(
        0.03, 0.922,
        f"Snapshot: {ts}   |   GPU: {gpu}   |   Serving: vLLM FP8, enable_thinking=False, temp=1.0, top_p=1.0, top_k=40",
        fontsize=9.8, color="#455A64", ha="left",
    )

    runs = [r for r in snap.get("runs", []) if "error" not in r]
    by_key = {run_key(r): r for r in runs}
    math_c = snap.get("math_control", {})

    # ------------------------------------------------------------------
    # PANEL A: Stage 0 Pipeline Progress Bars (6 tasks)
    # ------------------------------------------------------------------
    axA = fig.add_subplot(gs[0, 0])
    tasks = [
        ("Qwen3.5 Eridu N=1", "eridu", "qwen35_9b_n1", 100),
        ("Qwen3.5 Eridu N=4", "eridu", "qwen35_9b_n4", 100),
        ("Qwen3.5 Math N=4", "math", "qwen35_9b", 15),
        ("SmolSwarm Eridu N=1", "eridu", "smolswarm_9b_n1", 100),
        ("SmolSwarm Eridu N=4", "eridu", "smolswarm_9b_n4", 100),
        ("SmolSwarm Math N=4", "math", "smolswarm_9b", 15),
    ]
    y_pos = np.arange(len(tasks))[::-1]
    for y, (lbl, kind, key, target) in zip(y_pos, tasks):
        axA.barh(y, 100, height=0.58, color="#ECEAE4", edgecolor="none", zorder=1)
        pct = 0.0
        if kind == "eridu":
            r = by_key.get(key)
            if r:
                pct = min(100.0, 100.0 * r["day"] / target)
                done = r["day"] >= target
                col = COLORS["done"] if done else COLORS["running"]
                axA.barh(y, pct, height=0.58, color=col, alpha=0.9, zorder=2)
                acc_pct = 100.0 * r["acc"] / max(1, r["all_att"])
                status_txt = f"Day {r['day']}/{target} | {r['acc']}/{r['all_att']} wakes ({acc_pct:.0f}%)"
                if done:
                    status_txt += " [DONE]"
            else:
                status_txt = "Queued (waiting for SmolSwarm vLLM)"
        else:
            mc = math_c.get(key, {})
            n_d = int(mc.get("n_done", 0))
            pct = min(100.0, 100.0 * n_d / target)
            done = bool(mc.get("done"))
            col = COLORS["done"] if done else (COLORS["running"] if n_d > 0 else COLORS["pending"])
            if pct > 0:
                axA.barh(y, pct, height=0.58, color=col, alpha=0.9, zorder=2)
            if n_d > 0:
                status_txt = f"{n_d}/{target} probs | R2 maj {mc.get('r2_maj_acc', 0)*100:.0f}% ({mc.get('mean_tok', 0):,.0f} tok/prob)"
                if done:
                    status_txt += " [DONE]"
            else:
                status_txt = "Queued"
        if pct >= 65.0:
            axA.text(2.2, y, status_txt, va="center", ha="left", fontsize=8.5, color="#FFFFFF", fontweight="bold", zorder=3)
        else:
            axA.text(max(pct + 1.8, 2.2), y, status_txt, va="center", ha="left", fontsize=8.5, color=COLORS["ink"], zorder=3)

    axA.set_yticks(y_pos)
    axA.set_yticklabels([t[0] for t in tasks], fontsize=9.2, fontweight="bold")
    axA.set_xlim(0, 100)
    axA.set_xlabel("Completion (%)", fontsize=9.5)
    axA.set_title("A. Stage 0 Pipeline Status (Process-Only Gate)", fontsize=11.5, fontweight="bold", loc="left", pad=8)
    axA.grid(axis="x", color=COLORS["grid"], linestyle="--", linewidth=0.7, zorder=0)
    axA.spines["top"].set_visible(False)
    axA.spines["right"].set_visible(False)

    # ------------------------------------------------------------------
    # PANEL B: Day-by-Day Settlement Total Wealth & Ex-Inventory Readout
    # ------------------------------------------------------------------
    axB = fig.add_subplot(gs[0, 1])
    plotted = False
    for r in runs:
        k = run_key(r)
        ser = r.get("series") or []
        if ser:
            xs = [p[0] for p in ser]
            ys = [p[1] for p in ser]
            col = COLORS.get(k, "#37474F")
            ls = "-" if r["N"] == 4 else "--"
            lw = 2.4 if r["N"] == 4 else 1.8
            axB.plot(xs, ys, label=f"{run_label(r)}: Day {r['day']} tot={r['d_tot']:,} | ex-inv={r['d_ex']:,}",
                     color=col, linestyle=ls, linewidth=lw, marker="o", markersize=2.5 if len(xs) < 25 else 0)
            axB.scatter([xs[-1]], [ys[-1]], color=col, s=36, zorder=5)
            plotted = True

    if plotted:
        ymin, ymax = axB.get_ylim()
        axB.set_ylim(ymin, ymax * 1.24 if ymax > 0 else ymax + 50)
        axB.legend(loc="upper left", fontsize=8.3, frameon=True, facecolor="#FFFFFF", edgecolor="#D8D5CE", framealpha=0.92)
    else:
        axB.text(0.5, 0.5, "Waiting for first committed days...", ha="center", va="center", transform=axB.transAxes)
    axB.axhline(0, color="#90A4AE", linewidth=0.9, linestyle=":")
    axB.set_xlim(0, 102)
    axB.set_xlabel("Simulation Day (Act I: Days 1 to 100)", fontsize=9.5)
    axB.set_ylabel("Settlement Total Wealth (coin + goods + buildings)", fontsize=9.2)
    axB.set_title("B. Act I Wealth Trajectory (Live Seed 1)", fontsize=11.5, fontweight="bold", loc="left", pad=8)
    axB.grid(True, color=COLORS["grid"], linestyle="--", linewidth=0.7)
    axB.spines["top"].set_visible(False)
    axB.spines["right"].set_visible(False)

    # Add compact callout box for any completed Day-400 exact ex-inventory replays
    d4_lines = []
    for r in runs:
        if r.get("d400_ex") is not None:
            d4_lines.append(f"{run_label(r)} Day 400 ex-inv: {r['d400_ex']:,} (prog-deleted: {r['d400_del_ex']:,})")
    if d4_lines:
        axB.text(
            0.98, 0.06, "\n".join(d4_lines),
            transform=axB.transAxes, ha="right", va="bottom", fontsize=8.2,
            bbox=dict(boxstyle="round,pad=0.4", facecolor="#FFF8E1", edgecolor="#E0C070"),
        )

    # ------------------------------------------------------------------
    # PANEL C: Source-Domain Math Positive Control (15 Problems, N=4)
    # ------------------------------------------------------------------
    axC = fig.add_subplot(gs[1, 0])
    prob_ids = [f"m{i:02d}" for i in range(1, 16)]
    x = np.arange(len(prob_ids))
    arms_order = [("qwen35_9b", "Qwen3.5-9B", "#1B3B6F"), ("smolswarm_9b", "SmolSwarm-9B", "#D96B00")]

    # Heatmap-style grid: 4 rows (Qwen R1 solo%, Qwen R2 maj, Smol R1 solo%, Smol R2 maj)
    row_labels = ["Qwen3.5 R1 solo", "Qwen3.5 R2 team", "SmolSwarm R1 solo", "SmolSwarm R2 team"]
    grid = np.full((4, 15), np.nan)
    cell_txt = [["" for _ in range(15)] for _ in range(4)]

    for ai, (arm, _, _) in enumerate(arms_order):
        pmap = {p["id"]: p for p in math_c.get(arm, {}).get("problems", [])}
        for j, pid in enumerate(prob_ids):
            if pid in pmap:
                p = pmap[pid]
                grid[2 * ai, j] = p["r1_solo"]
                cell_txt[2 * ai][j] = f"{int(round(p['r1_solo']*4))}/4"
                grid[2 * ai + 1, j] = 1.0 if p["r2_ok"] else 0.0
                cell_txt[2 * ai + 1][j] = "OK" if p["r2_ok"] else "X"

    cmap = matplotlib.colors.LinearSegmentedColormap.from_list("rg", ["#E57373", "#FFF176", "#66BB6A"])
    cmap.set_bad("#F1EFEA")
    axC.imshow(grid, aspect="auto", cmap=cmap, vmin=0.0, vmax=1.0)
    for r_i in range(4):
        for c_i in range(15):
            if cell_txt[r_i][c_i]:
                axC.text(c_i, r_i, cell_txt[r_i][c_i], ha="center", va="center",
                         fontsize=7.6, fontweight="bold", color="#1C242B")
            else:
                axC.text(c_i, r_i, ".", ha="center", va="center", fontsize=9, color="#B0BEC5")

    axC.set_xticks(x)
    axC.set_xticklabels(prob_ids, fontsize=8.3)
    axC.set_yticks(np.arange(4))
    axC.set_yticklabels(row_labels, fontsize=8.8, fontweight="bold")
    axC.axhline(1.5, color="#FFFFFF", linewidth=2.5)
    for cx in np.arange(-0.5, 15, 1):
        axC.axvline(cx, color="#FFFFFF", linewidth=1.0)
    for ry in np.arange(-0.5, 4, 1):
        axC.axhline(ry, color="#FFFFFF", linewidth=1.0)

    # Summary strip underneath title
    m_parts = []
    for arm, lbl, _ in arms_order:
        mc = math_c.get(arm, {})
        if mc.get("n_done", 0) > 0:
            m_parts.append(
                f"{lbl} ({mc['n_done']}/15): R1 solo {mc['r1_solo_acc']*100:.0f}% -> R2 maj {mc['r2_maj_acc']*100:.0f}% | {mc['mean_tok']:,.0f} tok/prob"
            )
    axC.set_title("C. Source-Domain Math Positive Control (N=4, 2 Rounds)", fontsize=11.5, fontweight="bold", loc="left", pad=26)
    if m_parts:
        axC.text(0.0, 1.015, "\n".join(m_parts), transform=axC.transAxes, fontsize=8.1, color="#37474F", linespacing=1.25)

    # ------------------------------------------------------------------
    # PANEL D: Behavioral & Token Telemetry Across Live Eridu Runs
    # ------------------------------------------------------------------
    axD = fig.add_subplot(gs[1, 1])
    if runs:
        labels = [f"{run_label(r)}\n(Day {r['day']})" for r in runs]
        idx = np.arange(len(runs))
        w = 0.25
        tok_per_wake = [r["out_tok"] / max(1, r["acc"]) for r in runs]
        awake_pct = [100.0 * r["acc"] / max(1, r["day"] * r["N"]) for r in runs]
        e10_rej_per_ag = [r["e10_rej"] / max(1, r["N"]) for r in runs]
        pol_per_ag = [r["active_pols"] / max(1, r["N"]) for r in runs]

        # Plot clean grouped bars (left = tok/wake, right = awake% & E-10 rejections/agent)
        # Sort runs consistently: Qwen N=1, Qwen N=4, Smol N=1, Smol N=4
        order_map = {"qwen35_9b_n1": 0, "qwen35_9b_n4": 1, "smolswarm_9b_n1": 2, "smolswarm_9b_n4": 3}
        runs_sorted = sorted(runs, key=lambda r: order_map.get(run_key(r), 99))
        idx = np.arange(len(runs_sorted))
        w = 0.25
        tok_per_wake = [r["out_tok"] / max(1, r["acc"]) for r in runs_sorted]
        awake_pct = [100.0 * r["acc"] / max(1, r["day"] * r["N"]) for r in runs_sorted]
        e10_rej_per_ag = [r["e10_rej"] / max(1, r["N"]) for r in runs_sorted]

        b1 = axD.bar(idx - w, tok_per_wake, width=w, color="#1B3B6F", label="Output tokens / wake")
        axD.set_ylabel("Output tokens / wake", fontsize=9.2, color="#1B3B6F")
        axD.tick_params(axis="y", labelcolor="#1B3B6F")
        axD.set_ylim(0, max(1100, max(tok_per_wake) * 1.38))

        axD2 = axD.twinx()
        b2 = axD2.bar(idx, awake_pct, width=w, color="#2E7D32", alpha=0.85, label="Awake fraction (%)")
        b3 = axD2.bar(idx + w, e10_rej_per_ag, width=w, color="#C62828", alpha=0.82, label="E-10 rejections / agent")
        axD2.set_ylabel("Awake (%)  /  E-10 rejections per agent", fontsize=9.0, color="#37474F")
        axD2.set_ylim(0, max(132, max(max(awake_pct), max(e10_rej_per_ag)) * 1.32))

        for rect in b1:
            h = rect.get_height()
            axD.text(rect.get_x() + rect.get_width() / 2, h + 16, f"{h:.0f}", ha="center", va="bottom", fontsize=7.8, color="#1B3B6F", fontweight="bold")
        for rect in b2:
            h = rect.get_height()
            axD2.text(rect.get_x() + rect.get_width() / 2, h + 2, f"{h:.0f}%", ha="center", va="bottom", fontsize=7.8, color="#2E7D32", fontweight="bold")
        for rect in b3:
            h = rect.get_height()
            axD2.text(rect.get_x() + rect.get_width() / 2, h + 2, f"{h:.1f}", ha="center", va="bottom", fontsize=7.8, color="#C62828", fontweight="bold")

        def _short_lbl(r: dict[str, Any]) -> str:
            nm = "SmolSwarm" if "smolswarm" in r.get("arm", "") or "smolswarm" in r.get("run", "") else "Qwen3.5"
            return f"{nm} N={r['N']} (D{r['day']})\npol={r['active_pols']} | fire={r['pol_fires']}\nmsgs={r['msgs']}"

        axD.set_xticks(idx)
        axD.set_xticklabels([_short_lbl(r) for r in runs_sorted], fontsize=8.0)
        axD.grid(axis="y", color=COLORS["grid"], linestyle="--", linewidth=0.7)
        axD.spines["top"].set_visible(False)
        axD2.spines["top"].set_visible(False)

        handles = [
            mpatches.Patch(color="#1B3B6F", label="Tok / wake"),
            mpatches.Patch(color="#2E7D32", label="Awake %"),
            mpatches.Patch(color="#C62828", label="E-10 rej / agent"),
        ]
        axD.legend(handles=handles, loc="upper center", ncol=3, fontsize=8.0, frameon=True, facecolor="#FFFFFF", edgecolor="#D8D5CE")
    else:
        axD.text(0.5, 0.5, "No runs yet", ha="center", va="center", transform=axD.transAxes)
    axD.set_title("D. Compute, Wake Rate & E-10 Syntax Diagnostics", fontsize=11.5, fontweight="bold", loc="left", pad=8)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=220)
    plt.close(fig)
    print(f"Saved live progress PNG -> {out_path}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="inp", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--suffix", default="")
    args = ap.parse_args()
    snap = json.loads(Path(args.inp).read_text(encoding="utf-8"))
    render_report(snap, Path(args.out), title_suffix=args.suffix)


if __name__ == "__main__":
    main()
