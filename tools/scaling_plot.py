"""Group-size scaling: score per agent, city score and score per 1,000 tokens against the number of agents.

    python tools/scaling_plot.py runs/terra-castle-* --out docs/run-notes/terra-scaling.png

A line through the median of each group size, one colour per model (the same
colours as tools/score_curves.py). Tokens are the model's total input (including Claude's cache creation and
cache-read input tokens, which Anthropic excludes from `input_tokens`) plus output tokens from the journal's receipts.
"""

import argparse
import json
import math
import sqlite3
import statistics
import textwrap
import sys
from contextlib import closing
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.ticker import FixedLocator, FuncFormatter, LogLocator, NullFormatter  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
import score_curves as SC  # noqa: E402


def game(run):
    run = Path(run)
    with closing(sqlite3.connect(f"file:{(run / 'run.sqlite').resolve().as_posix()}?mode=ro", uri=True)) as db:
        n = len(json.loads(db.execute("SELECT config FROM head WHERE id = 1").fetchone()[0])["seats"])
        tokens = 0
        for (receipt,) in db.execute("SELECT receipt FROM attempts"):
            rec = json.loads(receipt)
            usage = rec.get("usage") or {}
            in_tok = int(usage.get("input_tokens") or 0)
            if rec.get("backend") == "claude":
                in_tok += int(usage.get("cache_read_input_tokens") or 0) + int(usage.get("cache_creation_input_tokens") or 0)
            tokens += in_tok + int(usage.get("output_tokens") or 0)
    day = max(int(f.stem[4:]) for f in (run / "export" / "observer" / "snapshots").glob("day-*.json"))
    score = json.load(open(run / "export" / "observer" / "snapshots" / f"day-{day:03d}.json", encoding="utf8"))["score"]
    return {"model": SC.model_key(run), "n": n, "score": score, "per_agent": score / n,
            "per_ktok": score * 1000 / tokens if tokens else None}


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("runs", nargs="+", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--title", default="Does a bigger swarm make more per agent?")
    ap.add_argument("--subtitle", default="Eridu castle preset, day 100. The line joins the "
                                          "median of each group size.")
    args = ap.parse_args()
    games = [game(r) for r in args.runs]
    plt.rcParams.update({"font.family": ["Segoe UI", "Arial", "DejaVu Sans"], "font.size": 10.5,
                         "axes.edgecolor": SC.GRID, "xtick.color": SC.MUTED, "ytick.color": SC.MUTED})
    panels = [("per_agent", "Score per agent", True), ("score", "City score", True),
              ("per_ktok", "Score per 1,000 tokens", True)]
    fig, axes = plt.subplots(1, 3, figsize=(13.5, 4.9), dpi=200)
    fig.patch.set_facecolor(SC.SURFACE)
    sizes = sorted({g["n"] for g in games})
    for ax, (key, label, log) in zip(axes, panels):
        ax.set_facecolor(SC.SURFACE)
        placed = {}   # group size -> label values already drawn on the right; a close one goes on the left
        for model in sorted({g["model"] for g in games}, key=lambda m: SC.MODEL_ORDER.index(m)
                            if m in SC.MODEL_ORDER else 99):
            colour = SC.COLOURS[SC.MODEL_SLOT[model]] if model in SC.MODEL_SLOT else SC.MUTED
            mine = [g for g in games if g["model"] == model and g[key] is not None]
            ns = sorted({g["n"] for g in mine})
            med = [statistics.median(g[key] for g in mine if g["n"] == n) for n in ns]
            dashed = model in SC.DASHED
            ax.plot(ns, med, color=colour, lw=2, zorder=3, label=SC.NAMES.get(model, model),
                    linestyle=(0, (4, 2.5)) if dashed else "-", marker="o" if len(ns) == 1 else None,
                    markerfacecolor=SC.SURFACE if dashed else colour)
            for n, m in zip(ns, med):
                left = any(abs(math.log(m / v)) < math.log(1.6) for v in placed.get(n, []))
                if not left:
                    placed.setdefault(n, []).append(m)
                ax.annotate(SC.compact(m) if m >= 100 else f"{m:.1f}", xy=(n, m), xytext=(-6 if left else 6, 0),
                            textcoords="offset points", va="center", ha="right" if left else "left", fontsize=8.5,
                            color=SC.INK_2, zorder=4,   # a surface-coloured box so no line strikes through a label
                            bbox=dict(boxstyle="square,pad=0.12", fc=SC.SURFACE, ec="none"))
        ax.set_xscale("log")
        ax.xaxis.set_major_locator(FixedLocator(sizes))
        ax.xaxis.set_minor_formatter(NullFormatter())
        ax.xaxis.set_major_formatter(FuncFormatter(lambda v, _: f"{v:g}"))
        ax.set_xlim(min(sizes) / 1.25, max(sizes) * 1.35)
        if log:
            ax.set_yscale("log")
            ax.yaxis.set_major_locator(LogLocator(base=10, subs=(1.0, 2.0, 5.0)))   # ticks inside one decade too
            ax.yaxis.set_major_formatter(FuncFormatter(lambda v, pos: SC.compact(v, pos) if v >= 1 else f"{v:g}"))
            ax.yaxis.set_minor_formatter(NullFormatter())
        else:
            ax.set_ylim(bottom=0)
        ax.grid(axis="y", which="major", color=SC.GRID, lw=0.9, zorder=0)
        for side in ("top", "right", "left"):
            ax.spines[side].set_visible(False)
        ax.spines["bottom"].set_color("#c3c2b7")
        ax.tick_params(axis="both", which="both", length=0, pad=5)
        ax.set_title(label, loc="left", fontsize=12, weight="bold", color=SC.INK, pad=10)
        ax.set_xlabel("Agents in the swarm", color=SC.INK_2, labelpad=6)
    fig.text(0.045, 0.965, args.title, ha="left", va="top", fontsize=16, weight="bold", color=SC.INK)
    fig.text(0.045, 0.905, textwrap.fill(args.subtitle, 190), ha="left", va="top", fontsize=10.5, color=SC.INK_2)
    handles, labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, labels, loc="lower left", bbox_to_anchor=(0.045, 0.045), ncol=len(labels), frameon=False,
               fontsize=9.5, labelcolor=SC.INK_2, handlelength=2.2, columnspacing=1.6)   # one row under the panels
    fig.text(0.045, 0.015, "A fixed bot strategy earns the same per agent at every size (10,745 / 10,795 / 10,817 at "
             "5 / 10 / 20 agents), so a change per agent is coordination, not the rules.", ha="left", va="bottom",
             fontsize=8.5, color=SC.MUTED)
    fig.subplots_adjust(left=0.06, right=0.985, top=0.75, bottom=0.22, wspace=0.22)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(args.out, facecolor=SC.SURFACE)
    print("wrote", args.out)


if __name__ == "__main__":
    main()
