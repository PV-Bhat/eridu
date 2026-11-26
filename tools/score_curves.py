"""Score over time on a log scale: each game's real play, then its programs alone (the owner's plot, 2026-11-26).

    python tools/score_curves.py runs/astra-castle-01 runs/sol-castle-01 ... --out docs/run-notes/x.png

Solid: the game as played (the export's daily snapshots). Dashed: the same city after the last day with no agent
changes (tools/machine_only.py; read from <run>/machine_only.json, or computed when it is missing). Dots mark the
first day each decade milestone (1k, 10k, ...) is reached. Needs matplotlib.
"""

import argparse
import json
import math
import sys
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.ticker import FuncFormatter, LogLocator, NullFormatter  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
import machine_only as MO  # noqa: E402

# Categorical slots 1 to 4 of the validated reference palette (dataviz skill), in fixed order.
COLOURS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100"]
INK, INK_2, MUTED, GRID, SURFACE, BAND = "#0b0b0b", "#52514e", "#898781", "#e6e5e0", "#fcfcfb", "#f1f0ec"
NAMES = {"astra": "GPT-6.2 Astra", "sol": "GPT-6.2 Sol", "neon": "Gemini 4 Neon", "opus": "Claude Opus 5.5",
         "hydrogen": "Gemini 4 Hydrogen", "fable": "Claude Fable 5.2"}
FLOOR = 100                      # the y axis starts here: early days below it are not drawn


def played(run):
    snaps = Path(run) / "export" / "observer" / "snapshots"
    return {int(f.stem[4:]): json.load(open(f, encoding="utf8"))["score"] for f in sorted(snaps.glob("day-*.json"))}


def alone(run, to_days):
    cache = Path(run) / "machine_only.json"
    if cache.exists():
        saved = json.loads(cache.read_text())
        if saved["to"] == to_days:
            return {int(d): s for d, s in saved["series"].items()}
    series = MO.continue_alone(run, to_days)
    cache.write_text(json.dumps({"to": to_days, "series": series}))
    return series


def label(run):
    key = Path(run).name.split("-")[0]
    return NAMES.get(key, key)


def compact(v, _=None):
    for div, suffix in ((1e9, "B"), (1e6, "M"), (1e3, "k")):
        if v >= div:
            x = v / div
            return f"{x:.0f}{suffix}" if x >= 10 or x == int(x) else f"{x:.1f}{suffix}"
    return f"{v:.0f}"


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("runs", nargs="+", type=Path)
    ap.add_argument("--to", type=int, default=400)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--title", default="Score over time, log scale")
    ap.add_argument("--subtitle", default="Eridu castle preset, seed 1. Agents play days 1 to 100, then their programs "
                                          "run the city alone.")
    args = ap.parse_args()

    plt.rcParams.update({"font.family": ["Segoe UI", "Arial", "DejaVu Sans"], "font.size": 10.5,
                         "axes.edgecolor": GRID, "xtick.color": MUTED, "ytick.color": MUTED})
    fig, ax = plt.subplots(figsize=(10, 6.2), dpi=200)
    fig.patch.set_facecolor(SURFACE)
    ax.set_facecolor(SURFACE)
    last_played = 0
    ends = []
    for i, run in enumerate(args.runs):
        colour = COLOURS[i % len(COLOURS)]
        real, later = played(run), alone(run, args.to)
        last_played = max(last_played, max(real))
        days = [d for d in sorted(real) if real[d] >= FLOOR]
        ax.plot(days, [real[d] for d in days], color=colour, lw=2.2, solid_capstyle="round", zorder=3)
        tail = sorted(later)
        ax.plot(tail, [later[d] for d in tail], color=colour, lw=1.8, ls=(0, (4, 3)), zorder=2)
        for m, d in MO.first_days(real).items():
            if m >= 1000 and math.log10(m).is_integer():
                ax.scatter([d], [real[d]], s=34, color=colour, edgecolor=SURFACE, linewidth=1.6, zorder=4)
        ends.append((later[tail[-1]], tail[-1], colour, label(run)))

    ax.axvspan(last_played, args.to, color=BAND, zorder=0, lw=0)
    ax.axvline(last_played, color=MUTED, lw=1, zorder=1)
    ax.set_yscale("log")
    ax.set_ylim(FLOOR, 10 ** math.ceil(math.log10(max(e[0] for e in ends)) + 0.15))
    ax.set_xlim(0, args.to)
    ax.yaxis.set_major_locator(LogLocator(base=10))
    ax.yaxis.set_minor_formatter(NullFormatter())
    ax.yaxis.set_major_formatter(FuncFormatter(compact))
    ax.grid(axis="y", which="major", color=GRID, lw=0.9, zorder=0)
    ax.grid(axis="x", visible=False)
    for side in ("top", "right", "left"):
        ax.spines[side].set_visible(False)
    ax.spines["bottom"].set_color("#c3c2b7")
    ax.tick_params(axis="both", which="both", length=0, pad=6)
    ax.set_xlabel("Game day", color=INK_2, labelpad=8)
    ax.set_ylabel("Score (wealth gained)", color=INK_2, labelpad=8)

    top = ax.get_ylim()[1]
    ax.text(last_played / 2, top / 1.6, "Agents play", ha="center", va="top", color=INK_2, fontsize=10, weight="bold")
    ax.text((last_played + args.to) / 2, top / 1.6, "Programs only (agents removed)", ha="center", va="top",
            color=INK_2, fontsize=10, weight="bold")

    # Direct labels at the line ends, nudged apart in log space; the text is ink, the dot carries the colour.
    ends.sort(key=lambda e: e[0])
    placed = []
    for value, day, colour, name in ends:
        y = math.log10(value)
        while placed and y - placed[-1] < 0.16:
            y += 0.04
        placed.append(y)
        ax.scatter([day], [value], s=30, color=colour, edgecolor=SURFACE, linewidth=1.4, zorder=5, clip_on=False)
        ax.annotate(f"{name}  {compact(value)}", xy=(day, value), xytext=(day + args.to * 0.015, 10 ** y),
                    va="center", ha="left", color=INK, fontsize=10, annotation_clip=False)

    fig.text(0.06, 0.955, args.title, ha="left", va="top", fontsize=16, weight="bold", color=INK)
    fig.text(0.06, 0.905, args.subtitle, ha="left", va="top", fontsize=10.5, color=INK_2)
    handles = [plt.Line2D([], [], color=COLOURS[i % len(COLOURS)], lw=2.2, label=label(r))
               for i, r in enumerate(args.runs)]
    handles += [plt.Line2D([], [], color=MUTED, lw=2.2, label="Played"),
                plt.Line2D([], [], color=MUTED, lw=1.8, ls=(0, (4, 3)), label="Programs only"),
                plt.Line2D([], [], color=MUTED, marker="o", lw=0, markersize=6, label="First 1k, 10k, 100k")]
    fig.legend(handles=handles, loc="upper left", bbox_to_anchor=(0.055, 0.875), ncol=len(handles), frameon=False,
               fontsize=9.5, labelcolor=INK_2, handlelength=1.8, columnspacing=1.4)
    fig.text(0.06, 0.015, "One game per model (5 agents, medium effort). Programs only: the engine continues the city "
             "with every agent making no change; no model calls.", ha="left", va="bottom", fontsize=8.5, color=MUTED)
    fig.subplots_adjust(left=0.085, right=0.83, top=0.79, bottom=0.14)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(args.out, facecolor=SURFACE)
    print("wrote", args.out)


if __name__ == "__main__":
    main()
