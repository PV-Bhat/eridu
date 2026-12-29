"""Score over time on a log scale: each game's real play, then its programs alone (the owner's plot, 2026-11-26).

    python tools/score_curves.py runs/astra-castle-01 runs/sol-castle-01 ... --out docs/run-notes/x.png

Solid: the game as played (the export's daily snapshots). Dashed: the same city after the last day with no agent
changes (tools/machine_only.py; read from <run>/machine_only.json, or computed when it is missing). Dots mark the
first day each decade milestone (1k, 10k, ...) is reached. Needs matplotlib.
"""

import argparse
import functools
import json
import math
import sys
import textwrap
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.ticker import FixedLocator, FuncFormatter, LogLocator, NullFormatter  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
import machine_only_fast as MO  # noqa: E402

# Categorical slots 1 to 6 of the validated reference palette (dataviz skill), in fixed order. With --by-model each
# model keeps its own slot in every chart.
COLOURS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"]
MODEL_ORDER = ["astra", "sol", "neon", "terra", "hydrogen", "fable", "opus", "inklingsmall", "inkling"]  # panel order
MODEL_SLOT = {"astra": 0, "sol": 1, "neon": 2, "opus": 3, "hydrogen": 4, "fable": 5, "terra": 6,   # colour follows the model
              "inkling": 7, "inklingsmall": 7}
DASHED = {"inkling"}   # the palette has 8 slots: the two Inkling models share red; Mini is dashed with hollow dots
INK, INK_2, MUTED, GRID, SURFACE, BAND = "#0b0b0b", "#52514e", "#898781", "#e6e5e0", "#fcfcfb", "#f1f0ec"
NAMES = {"astra": "GPT-6.2 Astra", "sol": "GPT-6.2 Sol", "neon": "Gemini 4 Neon", "opus": "Claude Opus 5.5",
         "hydrogen": "Gemini 4 Hydrogen", "fable": "Claude Fable 5.2", "terra": "GPT-6.1 Terra",
         "luna": "GPT-6 Luna", "inkling": "Inkling 2 Mini", "inklingsmall": "Inkling 2 Small"}
FLOOR = 100                      # the y axis starts here: early days below it are not drawn
POWER = None                     # --power p: y axis as value**p (between log and linear), ticks at powers of 10


def _snapshot_score(path):
    with open(path, encoding="utf8") as fh:
        return json.load(fh)["score"]


def played(run):
    """{day: score} as played. The export's aggregates/daily_summary.json holds every day's score in one small file;
    it has no day 0, so that one snapshot is read too. If the days do not match the snapshots exactly, every
    snapshot is read instead (each is the whole city: 17 MB on day 100 of a 20-agent game)."""
    obs = Path(run) / "export" / "observer"
    snaps = {int(f.stem[4:]): f for f in sorted((obs / "snapshots").glob("day-*.json"))}
    try:
        doc = json.loads((obs / "aggregates" / "daily_summary.json").read_text(encoding="utf8"))
        fast = {int(row["day"]): row["score"] for row in (doc["days"] if isinstance(doc, dict) else doc)}
    except (OSError, ValueError, KeyError, TypeError):
        fast = None
    if fast is not None and set(fast) <= set(snaps):
        for day in set(snaps) - set(fast):
            fast[day] = _snapshot_score(snaps[day])
        return dict(sorted(fast.items()))
    return {day: _snapshot_score(f) for day, f in sorted(snaps.items())}


def alone(run, to_days):
    cache = Path(run) / "machine_only.json"
    if cache.exists():
        saved = json.loads(cache.read_text())
        if saved["to"] == to_days:
            return {int(d): s for d, s in saved["series"].items()}
    series = MO.continue_alone(run, to_days)
    cache.write_text(json.dumps({"to": to_days, "series": series}))
    return series


def model_key(run):
    return Path(run).name.split("-")[0]


def label(run):
    return NAMES.get(model_key(run), model_key(run))


def config_of(run):
    with MO.closing(MO.sqlite3.connect(f"file:{(Path(run) / 'run.sqlite').resolve().as_posix()}?mode=ro", uri=True)) as db:
        return json.loads(db.execute("SELECT config FROM head WHERE id = 1").fetchone()[0])


@functools.lru_cache(maxsize=None)
def _seed_and_seats(run):
    """(seed, seat count): from the export's run_manifest.json (a few KB), else from the journal's config."""
    try:
        m = json.loads((Path(run) / "export" / "observer" / "run_manifest.json").read_text(encoding="utf8"))
        if isinstance(m.get("seed"), str) and isinstance(m.get("seats"), list):
            return m["seed"], len(m["seats"])
    except (OSError, ValueError, AttributeError):
        pass
    config = config_of(run)
    return config["seed"], len(config["seats"])


def seed_of(run):
    return _seed_and_seats(Path(run).resolve())[0]


def seats_of(run):
    return _seed_and_seats(Path(run).resolve())[1]


def style(ax, to_days, last_played, top):
    ax.set_facecolor(SURFACE)
    ax.axvspan(last_played, to_days, color=BAND, zorder=0, lw=0)
    ax.axvline(last_played, color=MUTED, lw=1, zorder=1)
    if POWER:
        ax.set_yscale("function", functions=(lambda v: abs(v) ** POWER, lambda v: abs(v) ** (1 / POWER)))
        ticks = [0]
        for v in sorted((10 ** k for k in range(1, 12) if 10 ** k <= top * 1.001), reverse=True):
            if (v / top) ** POWER >= 0.09 and (not ticks[1:] or (ticks[-1] / top) ** POWER - (v / top) ** POWER >= 0.09):
                                                                       # no label overlaps another or the 0
                ticks.append(v)
        ax.yaxis.set_major_locator(FixedLocator(sorted(ticks)))
    else:
        ax.set_yscale("log")
        ax.yaxis.set_major_locator(LogLocator(base=10))
    ax.set_ylim(0 if POWER else FLOOR, top)
    ax.set_xlim(0, to_days)
    ax.yaxis.set_minor_formatter(NullFormatter())
    ax.yaxis.set_major_formatter(FuncFormatter(compact))
    ax.grid(axis="y", which="major", color=GRID, lw=0.9, zorder=0)
    ax.grid(axis="x", visible=False)
    for side in ("top", "right", "left"):
        ax.spines[side].set_visible(False)
    ax.spines["bottom"].set_color("#c3c2b7")
    ax.tick_params(axis="both", which="both", length=0, pad=5)


SIZE_COLOURS = {3: "#86b6ef", 5: "#3987e5", 10: "#1c5cab", 20: "#0d366b"}   # blue ramp steps 250, 400, 550, 700


def combined(ax, runs, data, sizes):
    """--combine-sizes: every group size of one model in one panel, coloured by size; the note gives each size's
    day-100 scores (one per seed)."""
    notes = []
    for n in sorted({sizes[r] for r in runs}):
        colour = SIZE_COLOURS.get(n, MUTED)
        mine = sorted((r for r in runs if sizes[r] == n), key=lambda r: data[r][2])
        for run in mine:
            real, later, _ = data[run]
            days = [d for d in sorted(real) if real[d] >= FLOOR]
            ax.plot(days, [real[d] for d in days], color=colour, lw=1.8, solid_capstyle="round", zorder=3)
            tail = sorted(later)
            ax.plot(tail, [later[d] for d in tail], color=colour, lw=1.4, ls=(0, (4, 3)), zorder=2)
        notes.append(f"{n} agents: " + " / ".join(compact(data[r][0][max(data[r][0])]) for r in mine) + " on day 100")
    ax.text(0, 1.02, chr(10).join(notes), transform=ax.transAxes, ha="left", va="bottom", fontsize=8, color=INK_2)


def by_model(args):
    """Small multiples: one panel per model, one line per seed; the panel note gives each seed's milestone days."""
    sizes = {run: seats_of(run) for run in args.runs}
    split = set() if args.combine_sizes else {          # a model played at several sizes gets one panel per size,
        m for m in map(model_key, args.runs)             # unless --combine-sizes puts every size in the model's panel
        if len({sizes[r] for r in args.runs if model_key(r) == m}) > 1}
    groups = {}
    for run in args.runs:
        m = model_key(run)
        groups.setdefault((m, sizes[run] if m in split else None), []).append(run)
    keys = sorted(groups, key=lambda k: (MODEL_ORDER.index(k[0]) if k[0] in MODEL_ORDER else 99, k[1] or 0))

    def scaled(series, n):                                       # --per-agent: the score divided by the group size
        return {d: s / n for d, s in series.items()} if args.per_agent else series
    data = {run: (scaled(played(run), sizes[run]), scaled(alone(run, args.to), sizes[run]), seed_of(run))
            for run in args.runs}
    last_played = max(max(r) for r, _, _ in data.values())
    top = 10 ** math.ceil(math.log10(max(max(a.values()) for _, a, _ in data.values())) + 0.15)
    cols = args.cols
    rows = math.ceil(len(keys) / cols)
    note_lines = (lambda runs: len({sizes[r] for r in runs})) if args.combine_sizes else len
    most = max(note_lines(v) for v in groups.values())     # note lines above the busiest panel
    fig, axes = plt.subplots(rows, cols, figsize=(4.5 * cols, (4.1 + 0.16 * most) * rows + 1.6), dpi=200, sharey=not POWER,
                             squeeze=False)
    fig.patch.set_facecolor(SURFACE)
    for ax in axes.flat[len(keys):]:
        ax.set_visible(False)
    for ax, key in zip(axes.flat, keys):
        colour = COLOURS[MODEL_SLOT[key[0]]] if key[0] in MODEL_SLOT else MUTED
        style(ax, args.to, last_played, nice_top(groups[key], data) if POWER else top)   # --power: own scale per model
        notes = []
        highest = max(groups[key], key=lambda r: data[r][1][max(data[r][1])])
        lowest = min(groups[key], key=lambda r: data[r][1][max(data[r][1])])
        if args.combine_sizes:
            combined(ax, groups[key], data, sizes)
            ax.set_title(NAMES.get(key[0], key[0]), loc="left", fontsize=12, weight="bold", color=INK, pad=10 + 11 * most)
            continue
        for run in sorted(groups[key], key=lambda r: data[r][2]):
            real, later, seed = data[run]
            days = [d for d in sorted(real) if real[d] >= FLOOR]
            ax.plot(days, [real[d] for d in days], color=colour, lw=2, solid_capstyle="round", zorder=3)
            tail = sorted(later)
            ax.plot(tail, [later[d] for d in tail], color=colour, lw=1.6, ls=(0, (4, 3)), zorder=2)
            hit = MO.first_days(real)
            for m, d in hit.items():
                if m >= 1000 and math.log10(m).is_integer():
                    ax.scatter([d], [real[d]], s=26, color=colour, edgecolor=SURFACE, linewidth=1.4, zorder=4)
            above = run == highest                         # the top line's label above it, the others below theirs
            if run in (highest, lowest):                    # middle lines stay unlabelled: the note above names them
                ax.annotate(f"seed {seed}", xy=(tail[-1], later[tail[-1]]), xytext=(-4, 6 if above else -6),
                            textcoords="offset points", ha="right", va="bottom" if above else "top", color=INK_2,
                            fontsize=8.5)
            marks = ", ".join(f"{compact(m)} day {hit[m]}" for m in (1000, 10000, 100000) if m in hit) or "under 1k"
            notes.append(f"seed {seed}: {compact(real[max(real)])} on day {max(real)} · {marks}")
        ax.set_title(NAMES.get(key[0], key[0]) + (f" · {key[1]} agents" if key[1] else ""), loc="left", fontsize=12, weight="bold", color=INK, pad=10 + 11 * most)
        ax.text(0, 1.02, "\n".join(notes), transform=ax.transAxes, ha="left", va="bottom", fontsize=8, color=INK_2)
    for ax in axes[:, 0]:
        ax.set_ylabel("Score per agent" if args.per_agent else "Score (wealth gained)", color=INK_2, labelpad=6)
    for ax in axes[-1, :]:
        ax.set_xlabel("Game day", color=INK_2, labelpad=6)
    H = fig.get_size_inches()[1]
    y_title = 1 - 0.35 / H if rows > 1 else 0.975                   # header placed in inches on a tall grid
    fig.text(0.045, y_title, args.title, ha="left", va="top", fontsize=16, weight="bold", color=INK)
    fig.text(0.045, 1 - 0.8 / H if rows > 1 else 0.905, args.subtitle, ha="left", va="top", fontsize=10.5, color=INK_2)
    handles = [plt.Line2D([], [], color=MUTED, lw=2, label="Played (agents)"),
               plt.Line2D([], [], color=MUTED, lw=1.6, ls=(0, (4, 3)), label="Programs only (agents removed)"),
               plt.Line2D([], [], color=MUTED, marker="o", lw=0, markersize=5.5, label="First 1k, 10k, 100k")]
    if args.combine_sizes:                          # group size is ordered: one blue ramp, light (3) to dark (20)
        handles = handles[:2] + [plt.Line2D([], [], color=c, lw=2.4, label=f"{n} agents") for n, c in SIZE_COLOURS.items()
                                 if n in set(sizes.values())]
    spot = dict(loc="upper left", bbox_to_anchor=(0.04, 1 - 1.15 / H)) if args.combine_sizes and rows > 1 else         dict(loc="upper right", bbox_to_anchor=(0.985, y_title))        # the longer legend gets its own row
    fig.legend(handles=handles, **spot, ncol=len(handles), frameon=False, fontsize=9.5, labelcolor=INK_2,
               handlelength=1.8, columnspacing=1.4)
    fig.text(0.045, 0.012, textwrap.fill(args.note, 215), ha="left", va="bottom", fontsize=8.5, color=MUTED)
    height = fig.get_size_inches()[1]               # margins in inches, so a tall grid keeps a tight header
    fig.subplots_adjust(left=0.06, right=0.985, top=1 - (1.3 + 0.4 * args.combine_sizes + (10 + 11 * most) / 72 + 0.2) / height if rows > 1 else 0.7,
                        bottom=1.35 / height if rows > 1 else 0.14, hspace=0.5 + 0.08 * most, wspace=0.2 if POWER else 0.08)
    return fig


def nice_top(runs, data):
    """The panel's top: its highest value plus 15%, rounded up to 1, 2 or 5 times a power of 10."""
    peak = max(max(max(real.values()), max(later.values(), default=0)) for real, later, _ in (data[r] for r in runs)) * 1.15
    k = 10 ** math.floor(math.log10(peak))
    return next(m * k for m in (1, 2, 5, 10) if m * k >= peak)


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
    ap.add_argument("--power", type=float, help="y axis as value**p (0 < p < 1, closer to linear than log)")
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--title", default="Score over time, log scale")
    ap.add_argument("--subtitle", default="Eridu castle preset, seed 1. Agents play days 1 to 100, then their programs "
                                          "run the city alone.")
    ap.add_argument("--note", default="5 agents, medium effort. Programs only: the engine continues the city with every "
                                      "agent making no change; no model calls.")
    ap.add_argument("--by-model", action="store_true", help="one panel per model, one line per seed")
    ap.add_argument("--per-agent", action="store_true", help="with --by-model: divide every score by the group size")
    ap.add_argument("--cols", type=int, default=3, help="with --by-model: panels per row")
    ap.add_argument("--combine-sizes", action="store_true", help="with --by-model: one panel per model, a colour per size")
    args = ap.parse_args()
    global POWER
    POWER = args.power

    plt.rcParams.update({"font.family": ["Segoe UI", "Arial", "DejaVu Sans"], "font.size": 10.5,
                         "axes.edgecolor": GRID, "xtick.color": MUTED, "ytick.color": MUTED})
    if args.by_model:
        fig = by_model(args)
        args.out.parent.mkdir(parents=True, exist_ok=True)
        fig.savefig(args.out, facecolor=SURFACE)
        print("wrote", args.out)
        return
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
