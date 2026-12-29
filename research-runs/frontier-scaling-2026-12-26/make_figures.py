"""Step 3 of the frontier scaling audit: figures 11 and 12, drawn only from docs/analysis/frontier_scaling_2026_12_26.json

    python make_figures.py [directory for the JPEG copies]
"""

import json
import statistics as st
import sys
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt                                          # noqa: E402
from matplotlib.lines import Line2D                                      # noqa: E402
from matplotlib.ticker import FixedLocator, FuncFormatter, NullLocator   # noqa: E402
from PIL import Image                                                    # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
FIGS = ROOT / "docs" / "figures"
AUDIT = json.loads((ROOT / "docs" / "analysis" / "frontier_scaling_2026_12_26.json").read_text("utf-8"))
INK, INK2, MUTED, GRID, AXIS, SURFACE = "#0b0b0b", "#52514e", "#898781", "#e6e5e0", "#c3c2b7", "#fcfcfb"
# Validated categorical order (dataviz palette). A model keeps its color in both figures.
STYLE = {"GPT-6.3 Astra": ("#2a78d6", "o"), "GPT-6.2 Sol": ("#eb6834", "s"), "Gemini 4 Neon": ("#1baf7a", "^"),
         "Claude Opus 5.6": ("#eda100", "D"), "Gemini 4 Hydrogen": ("#e87ba4", "v"), "Gemini 4 Helium": ("#008300", "P")}
plt.rcParams.update({
    "font.family": "sans-serif", "font.sans-serif": ["Segoe UI", "Arial", "DejaVu Sans"], "font.size": 10,
    "axes.unicode_minus": False, "figure.facecolor": SURFACE, "axes.facecolor": SURFACE, "axes.edgecolor": AXIS,
    "axes.labelcolor": INK2, "xtick.color": INK2, "ytick.color": INK2, "text.color": INK, "axes.linewidth": 0.8})


def clean(ax, grid="y"):
    ax.spines[["top", "right"]].set_visible(False)
    ax.tick_params(length=0)
    ax.set_axisbelow(True)
    if grid:
        ax.grid(True, axis=grid, color=GRID, linewidth=0.8)


def heading(ax, title, sub):
    ax.text(0, 1.085, title, transform=ax.transAxes, fontsize=12.5, fontweight="semibold", va="bottom")
    ax.text(0, 1.03, sub, transform=ax.transAxes, fontsize=9.5, color=INK2, va="bottom")


def compact(v):
    return f"{v / 1e6:.2f}M" if v >= 1e6 else f"{v / 1e3:.0f}K" if v >= 1e4 else f"{v:,.0f}"


def save(fig, name, jpeg_dir):
    for t in fig.findobj(matplotlib.text.Text):
        assert "—" not in t.get_text() and "–" not in t.get_text(), t.get_text()
    png = FIGS / f"{name}.png"
    fig.savefig(png, dpi=300)
    plt.close(fig)
    if jpeg_dir:
        out = Path(jpeg_dir) / f"{name}.jpg"
        with Image.open(png) as im:
            im = im.convert("RGB")
            im.thumbnail((2400, 2400), Image.LANCZOS)
            for quality in range(92, 50, -4):
                im.save(out, "JPEG", quality=quality, optimize=True)
                if out.stat().st_size < 390_000:
                    break
        print(out, out.stat().st_size)
    print(png, png.stat().st_size)


# ================================================================ figure 11
def scaling_panel(ax):
    ax.axhline(1, color=INK2, linewidth=1)
    ax.text(1, 1.05, "Solo parity", fontsize=8.5, color=INK2, va="bottom")
    ends = {}
    for name, (color, marker) in STYLE.items():
        pts = [(int(k[1:]), v["matched_parity"]) for k, v in AUDIT["standard_curves"][name].items()]
        x, y = [p[0] for p in pts], [p[1]["parity_S"] for p in pts]
        top = 2 if name == "GPT-6.3 Astra" else 0                       # the hollow Astra point stays visible at N = 10
        ax.plot(x, y, color=color, linewidth=2, solid_joinstyle="round", zorder=3 + top)
        for n, p in pts[1:]:
            single = p["team_runs"] == 1
            ax.plot(n, p["parity_S"], marker, markersize=8, color=color, zorder=4 + top, markeredgewidth=1.8,
                    markerfacecolor=SURFACE if single else color, markeredgecolor=color if single else SURFACE)
        ends[name] = (x[-1], y[-1])
    ax.plot(1, 1, "o", markersize=8, color=INK2, markeredgecolor=SURFACE, markeredgewidth=1.8, zorder=8)
    ax.set(xscale="log", yscale="log", xlim=(0.93, 21.8), ylim=(0.033, 1.75), xlabel="Agents in the team (N)",
           ylabel="Parity S: team score / (N x solo score)")
    ax.xaxis.set(major_locator=FixedLocator([1, 2, 3, 5, 10, 20]), minor_locator=NullLocator(),
                 major_formatter=FuncFormatter(lambda v, _: f"{v:.0f}"))
    ax.yaxis.set(major_locator=FixedLocator([0.05, 0.1, 0.2, 0.5, 1]), minor_locator=NullLocator(),
                 major_formatter=FuncFormatter(lambda v, _: f"{v:g}"))
    clean(ax)
    x, y = ends["GPT-6.3 Astra"]
    total = AUDIT["astra63"]["n10_superlinearity_evidence"]["total_over_solo"]
    ax.annotate(f"GPT-6.3 Astra, N = 10\nS = {y:.2f} ({total:.2f}x one solo)", (x, y), xytext=(4.05, 1.34), fontsize=9,
                ha="center", va="center", arrowprops={"arrowstyle": "-", "color": MUTED, "linewidth": 0.8, "shrinkB": 6})
    for name, place in {"GPT-6.2 Sol": 0.99, "Gemini 4 Helium": 0.83, "Gemini 4 Hydrogen": 0.695, "Gemini 4 Neon": None,
                        "Claude Opus 5.6": None}.items():
        x, y = ends[name]
        ax.annotate(f"{name.replace('Gemini 4 ', '').replace('Claude ', '').replace('GPT-6.2 ', '')}  {y:.2f}", (x, y),
                    xytext=(23.6, place or y), fontsize=9, va="center", annotation_clip=False,
                    arrowprops={"arrowstyle": "-", "color": MUTED, "linewidth": 0.7, "shrinkA": 1, "shrinkB": 6})
    keys = [Line2D([], [], color=c, marker=m, linewidth=2, markersize=7, markeredgecolor=SURFACE, label=n)
            for n, (c, m) in STYLE.items()]
    keys.append(Line2D([], [], color=INK2, marker="o", linewidth=0, markersize=7, markerfacecolor=SURFACE,
                       markeredgewidth=1.6, label="Hollow: one team run"))
    ax.legend(handles=keys, loc="lower left", bbox_to_anchor=(0.0, 0.0), ncol=1, frameon=False, fontsize=8.8,
              labelcolor=INK2, handlelength=1.8, labelspacing=0.45)
    heading(ax, "Team size against solo parity, Day 100", "Standard prompt, matched seeds. Above 1 is superlinear.")


def anatomy_panel(ax):
    m = AUDIT["mechanism_n10"]
    a = AUDIT["astra63"]["runs"]["n10-01"]
    o = AUDIT["opus56"]["runs"]["n10-02"]
    assert (a["run_id"], o["run_id"]) == (m["astra"], m["opus"])
    num, pct = compact, lambda v: f"{100 * v:.1f}%"
    groups = [
        ("Outcome", [("Score, Day 50", "d50", num), ("Score, Day 100", "score", num),
                     ("Growth per day, Days 50 to 100", "growth_rate_per_day_50_to_end", pct)]),
        ("Construction", [("Guild halls built", "guild_halls_placed", num), ("Buildings placed", "buildings_placed", num),
                          ("Output spent on public works", "public_works_share_of_output", pct)]),
        ("Programs and effort", [("Active policies", "active_policies", num), ("Agent wakes", "committed_wakes", num)]),
        ("Coordination", [("Messages per day", "messages_per_day", lambda v: f"{v:.1f}"),
                          ("Trade links used, of 90", "directed_trade_links_used", num),
                          ("Peer trade, share of output", "peer_trade_share_of_output", pct),
                          ("Output specialization, 0 to 1", "specialization_nmi_output", lambda v: f"{v:.3f}"),
                          ("Wealth Gini", "wealth_gini_size_corrected", lambda v: f"{v:.2f}")])]
    blue, yellow = STYLE["GPT-6.3 Astra"][0], STYLE["Claude Opus 5.6"][0]
    y, ticks = 0.0, []
    x_a, x_o, x_r = 1.10, 1.25, 1.385
    trans = ax.get_yaxis_transform()
    for title, rows in groups:
        ax.text(-0.02, y, title, transform=trans, fontsize=9, color=MUTED, ha="right", va="center", fontweight="semibold")
        y += 1
        for label, key, fmt in rows:
            va = a["score_at_day"]["50"] if key == "d50" else a[key]
            vo = o["score_at_day"]["50"] if key == "d50" else o[key]
            ratio = va / vo
            color = blue if ratio > 1 else yellow
            ax.plot([1, ratio], [y, y], color=color, linewidth=2, solid_capstyle="butt", zorder=3)
            ax.plot(ratio, y, "o", markersize=8.5, color=color, markeredgecolor=SURFACE, markeredgewidth=1.6, zorder=4)
            ax.text(x_a, y, fmt(va), transform=trans, fontsize=9, ha="right", va="center")
            ax.text(x_o, y, fmt(vo), transform=trans, fontsize=9, ha="right", va="center")
            shown = f"{ratio:.0f}x" if ratio >= 20 else f"{ratio:.1f}x" if ratio >= 1.05 else f"{ratio:.2f}x"
            ax.text(x_r, y, shown, transform=trans, fontsize=9, ha="right", va="center", color=INK2)
            ticks.append((y, label))
            y += 1
        y += 0.25
    for x, text in ((x_a, "Astra"), (x_o, "Opus"), (x_r, "Ratio")):
        ax.text(x, -0.05, text, transform=trans, fontsize=9, ha="right", va="center", fontweight="semibold", color=INK2)
    ax.axvline(1, color=INK2, linewidth=1, zorder=2)
    ax.set(xscale="log", xlim=(0.07, 220), ylim=(y - 0.5, -0.7), xlabel="Ratio, Astra / Opus (log scale)")
    ax.xaxis.set(major_locator=FixedLocator([0.1, 1, 10, 100]), minor_locator=NullLocator(),
                 major_formatter=FuncFormatter(lambda v, _: f"{v:g}x"))
    ax.set_yticks([t[0] for t in ticks], [t[1] for t in ticks], fontsize=9.3, color=INK)
    clean(ax, "x")
    ax.spines["left"].set_visible(False)
    ax.legend(handles=[Line2D([], [], color=blue, marker="o", linewidth=2, markersize=7, label="Higher in GPT-6.3 Astra (seed 1)"),
                       Line2D([], [], color=yellow, marker="o", linewidth=2, markersize=7, label="Higher in Claude Opus 5.6 (seed 2)")],
              loc="upper left", bbox_to_anchor=(-0.62, -0.115), ncol=2, frameon=False, fontsize=8.8, labelcolor=INK2,
              handlelength=1.6, columnspacing=1.6)
    title = f"Two ten-agent cities: {compact(a['score'])} against {compact(o['score'])}"
    ax.text(-0.60, 1.085, title, transform=ax.transAxes, fontsize=12.5, fontweight="semibold", va="bottom")
    ax.text(-0.60, 1.03, "One run each. The gap tracks construction, not trade or specialization.",
            transform=ax.transAxes, fontsize=9.5, color=INK2, va="bottom")


def figure_11(jpeg_dir):
    fig = plt.figure(figsize=(14.6, 6.5))
    left = fig.add_axes([0.052, 0.155, 0.355, 0.69])
    right = fig.add_axes([0.655, 0.155, 0.235, 0.69])
    scaling_panel(left)
    anatomy_panel(right)
    fig.text(0.052, 0.018, "Every Astra point is one team run over the same single solo run.\n"
             f"With the collaborative prompt, the same comparison at N = 10 gives S = {AUDIT['astra63']['n10_superlinearity_evidence']['contrib_framing_check']['parity_S']:.2f}.",
             fontsize=8.8, color=INK2)
    save(fig, "fig11_frontier_scaling_breakthrough", jpeg_dir)


# ================================================================ figure 12
def figure_12(jpeg_dir):
    fig, axes = plt.subplots(1, 3, figsize=(12.4, 5.3), sharey=True)
    fig.subplots_adjust(left=0.068, right=0.985, top=0.80, bottom=0.17, wspace=0.07)
    for ax, name in zip(axes, ("Gemini 4 Neon", "Gemini 4 Helium", "Claude Opus 5.6")):
        color, _ = STYLE[name]
        cells = AUDIT["replication"][f"{name} (standard)"]["cells"]
        means = []
        for i, n in enumerate((5, 10, 20)):
            c = cells[f"N{n}"]
            scores = sorted(d["score"] for d in c["runs_detail"])
            assert abs(st.fmean(scores) - c["mean"]) < 1
            lo, hi = (c["mean"] - c["sd"], c["mean"] + c["sd"]) if c["runs"] > 2 else (c["min"], c["max"])
            ax.fill_between([i - 0.27, i + 0.27], lo, hi, color=color, alpha=0.16, linewidth=0, zorder=1)
            ax.plot([i - 0.27, i + 0.27], [c["mean"]] * 2, color=color, linewidth=2, zorder=2)
            k = len(scores)
            for j, s in enumerate(scores):
                ax.plot(i + (j - (k - 1) / 2) * 0.075, s, "o", markersize=8.5, color=color, markeredgecolor=SURFACE,
                        markeredgewidth=1.6, zorder=4)
            ax.text(i, max(hi, scores[-1]) * 1.13, f"CV {100 * c['cv']:.0f}%", ha="center", va="bottom", fontsize=9.5)
            means.append(c["mean"])
        ax.plot(range(3), means, color=color, linewidth=1, alpha=0.55, zorder=1.5)
        ax.set_xticks(range(3), [f"N = {n}\n{cells[f'N{n}']['runs']} runs" for n in (5, 10, 20)])
        ax.set(yscale="log", ylim=(5e4, 1.15e7), xlim=(-0.5, 2.5))
        ax.yaxis.set(major_locator=FixedLocator([1e5, 1e6, 1e7]), minor_locator=NullLocator(),
                     major_formatter=FuncFormatter(lambda v, _: "100K" if v == 1e5 else f"{v / 1e6:.0f}M"))
        clean(ax)
        ax.set_title(name, loc="left", fontsize=11, fontweight="semibold", color=INK, pad=8)
    axes[0].set_ylabel("Day-100 score (log scale)")
    fig.text(0.068, 0.935, "Day-100 scores across repeated runs", fontsize=13, fontweight="semibold")
    fig.text(0.068, 0.890, "Standard prompt. Each dot is one run and each line is the mean. Bands show one standard deviation, "
             "or the range where there are two runs.", fontsize=9.5, color=INK2)
    ratio = AUDIT["replication"]["same_world_repeats_neon_n5"]
    fig.text(0.068, 0.030, f"Neon played seeds 3 and 4 twice at N = 5. The two scores for one seed differ by {ratio['seed_3_ratio']:.2f}x "
             f"and {ratio['seed_4_ratio']:.2f}x, so the spread is not only a matter of the world seed.", fontsize=8.8, color=INK2)
    save(fig, "fig12_gemini_replication_stability", jpeg_dir)


if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else None
    figure_11(target)
    figure_12(target)
