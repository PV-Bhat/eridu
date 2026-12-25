"""Six publication-grade 200-DPI figures for ERiDU v11.2 (Okabe-Ito colorblind-safe palette).

Every number plotted is drawn directly from `eridu-v11.2-results.json`.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any, Mapping

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import matplotlib.ticker as mticker  # noqa: E402
import numpy as np  # noqa: E402

from . import (
    ALL_MODELS,
    FIGURES_DIR,
    MODEL_COLORS,
    MODEL_LABELS,
    MULTI_SIZES,
    PRIMARY_MODELS,
)

BG = "#FAF9F5"
INK = "#1B1E23"
MUTED = "#5A606B"
GRID = "#E4E2D8"


def _apply_style() -> None:
    plt.rcParams.update({
        "font.family": ["Segoe UI", "DejaVu Sans", "Arial"],
        "font.size": 9.5,
        "axes.facecolor": BG,
        "figure.facecolor": BG,
        "axes.edgecolor": "#C7C5B8",
        "axes.labelcolor": INK,
        "xtick.color": MUTED,
        "ytick.color": MUTED,
        "text.color": INK,
        "grid.color": GRID,
        "grid.linewidth": 0.8,
    })


def _clean_axes(ax) -> None:
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.grid(axis="y", zorder=0)


def _compact(v: float) -> str:
    av = abs(v)
    if av >= 1e9:
        return f"{v / 1e9:.1f}B"
    if av >= 1e6:
        return f"{v / 1e6:.1f}M"
    if av >= 1e3:
        return f"{v / 1e3:.0f}k"
    return f"{v:.0f}"


def fig1_synergy_and_shortfall(results: Mapping[str, Any], out_dir: Path) -> Path:
    """Fig 1: 4-Way World-Matched Scaling Ratios (24 two-world cells + separate Astra N=20 singleton) & 5xSolo Pairs."""
    pa = results["pillar_a"]
    fig, axes = plt.subplots(1, 3, figsize=(15.2, 5.2), dpi=200)
    fig.patch.set_facecolor(BG)

    cells_2w = pa["two_world_matched_cells"]
    singletons = pa["singleton_matched_rows"]

    # Panel A: Primary Two-World Matched Raw Arithmetic Ratio (+ solo-conditional intervals & hollow Astra N=20)
    ax = axes[0]
    _clean_axes(ax)
    ax.axhline(1.0, color="#111827", ls="--", lw=1.2, zorder=2, label="Solo Parity (1.0x)")
    for m in PRIMARY_MODELS:
        col = MODEL_COLORS[m]
        mine = sorted([c for c in cells_2w if c["model"] == m], key=lambda x: x["n"])
        plot_xs: list[float] = []
        plot_ys: list[float] = []
        valid_xs: list[float] = []
        valid_ys: list[float] = []
        valid_los: list[float | None] = []
        valid_his: list[float | None] = []
        for c in mine:
            rm = c["raw_matched_primary"]
            rv = rm.get("ratio")
            if isinstance(rv, (int, float)) and not isinstance(rv, bool) and math.isfinite(float(rv)) and float(rv) > 0.0:
                plot_xs.append(c["n"])
                plot_ys.append(float(rv))
                valid_xs.append(c["n"])
                valid_ys.append(float(rv))
                valid_los.append(rm.get("ci_low"))
                valid_his.append(rm.get("ci_high"))
            else:
                plot_xs.append(c["n"])
                plot_ys.append(float("nan"))
        if valid_xs:
            ax.plot(plot_xs, plot_ys, color=col, lw=2.0, marker="o", ms=5.5, label=MODEL_LABELS[m], zorder=4)
            for x, y, lo, hi in zip(valid_xs, valid_ys, valid_los, valid_his):
                if (
                    isinstance(lo, (int, float)) and not isinstance(lo, bool) and math.isfinite(float(lo)) and float(lo) > 0.0
                    and isinstance(hi, (int, float)) and not isinstance(hi, bool) and math.isfinite(float(hi)) and float(hi) > 0.0
                ):
                    ax.plot([x, x], [float(lo), float(hi)], color=col, lw=1.1, alpha=0.45, zorder=3)
        # Separate Astra N=20 singleton plotted with hollow marker + dashed connector + seed-1 conditional 95% interval (Sol R35 P1-3)
        sing = [c for c in singletons if c["model"] == m]
        for s_c in sing:
            rm_s = s_c["raw_matched_primary"]
            sx, sy = s_c["n"], rm_s.get("ratio")
            if isinstance(sy, (int, float)) and not isinstance(sy, bool) and math.isfinite(float(sy)) and float(sy) > 0.0:
                prev_planned_n = (
                    MULTI_SIZES[MULTI_SIZES.index(sx) - 1]
                    if (sx in MULTI_SIZES and MULTI_SIZES.index(sx) > 0)
                    else None
                )
                if (
                    plot_xs
                    and math.isfinite(plot_ys[-1])
                    and (prev_planned_n is None or plot_xs[-1] == prev_planned_n)
                ):
                    ax.plot([plot_xs[-1], sx], [plot_ys[-1], float(sy)], color=col, lw=1.3, ls=":", zorder=3)
                slo, shi = rm_s.get("ci_low"), rm_s.get("ci_high")
                if (
                    isinstance(slo, (int, float)) and not isinstance(slo, bool) and math.isfinite(float(slo)) and float(slo) > 0.0
                    and isinstance(shi, (int, float)) and not isinstance(shi, bool) and math.isfinite(float(shi)) and float(shi) > 0.0
                ):
                    ax.plot([sx, sx], [float(slo), float(shi)], color=col, lw=1.1, alpha=0.45, ls="--", zorder=3)
                ax.scatter([sx], [float(sy)], facecolors=BG, edgecolors=col, s=55, lw=1.8, zorder=5)
                ax.annotate("n=1 (s1)", (sx, float(sy)), xytext=(-14, 7), textcoords="offset points", fontsize=7.5, color=col)
    ax.set_xscale("log")
    ax.set_xticks(MULTI_SIZES)
    ax.set_xticklabels([str(k) for k in MULTI_SIZES])
    ax.xaxis.set_minor_formatter(mticker.NullFormatter())
    ax.set_yscale("log")
    ax.set_ylim(0.03, 1.55)
    ax.set_title("A. Primary Matched Raw Ratio (Seeds {1,2})", loc="left", weight="bold", fontsize=10.5)
    ax.set_xlabel("Swarm Size N (log scale)")
    ax.set_ylabel("Shared(N)/N  /  Solo(1)  [log scale]")

    # Panel B: Four-View Sensitivity Comparison at N = 5 (Matched Seeds {1,2})
    ax = axes[1]
    _clean_axes(ax)
    ax.axhline(1.0, color="#111827", ls="--", lw=1.2, zorder=2)
    n5_cells = [c for c in cells_2w if c["n"] == 5]
    x_pos = np.arange(len(n5_cells))
    w = 0.19
    views = [
        ("Raw Primary", lambda c: c["raw_matched_primary"]["ratio"], "#0072B2"),
        ("Bot-Ref (Steward)", lambda c: c["bot_referenced_steward_castle"]["ratio_pooled_two_seed"], "#E69F00"),
        ("Ex-Order (Direct)", lambda c: c["ex_order_scenarios"]["uncompounded"]["ratio"], "#009E73"),
        ("Ex-Great-House", lambda c: c["ex_great_house_scenario"]["ratio"], "#CC79A7"),
    ]
    for idx, (vlabel, fn, vcol) in enumerate(views):
        raw_vals = [fn(c) for c in n5_cells]
        valid_xs: list[float] = []
        valid_ys: list[float] = []
        missing_xs: list[float] = []
        for pos_i, rv in enumerate(raw_vals):
            bar_x = float(x_pos[pos_i] + (idx - 1.5) * w)
            if isinstance(rv, (int, float)) and not isinstance(rv, bool) and math.isfinite(float(rv)):
                valid_xs.append(bar_x)
                valid_ys.append(float(rv))
            else:
                missing_xs.append(bar_x)
        if valid_xs:
            ax.bar(valid_xs, valid_ys, width=w, color=vcol, alpha=0.88, label=vlabel, zorder=3)
        for mx in missing_xs:
            ax.text(mx, 0.03, "N/A", ha="center", va="bottom", rotation=90, fontsize=6.5, color="#6B7280", zorder=4)
    ax.set_xticks(x_pos)
    ax.set_xticklabels([MODEL_LABELS[c["model"]].replace(" ", "\n") for c in n5_cells], fontsize=8)
    ax.set_ylim(0, 1.18)
    ax.set_title("B. Four-View Sensitivity at N = 5", loc="left", weight="bold", fontsize=10.5)
    ax.set_ylabel("Matched-Seed Ratio vs. Solo")
    ax.legend(frameon=False, fontsize=7.5, loc="upper left")

    # Panel C: Exact Realized 5 x Solo vs Shared(N=5) (10 World-Matched Pairs; independently filters unavailable ratios for incomplete diagnostic runs, Sol R35 P0-3)
    ax = axes[2]
    _clean_axes(ax)
    ax.axvline(1.0, color="#111827", ls="--", lw=1.2, zorder=2)
    pairs = pa["paired_5x_solo_vs_shared_n5"]
    y_pos = np.arange(len(pairs))
    raw_rs = [p["raw_ratio"] for p in pairs]
    bot_rs = [p["bot_pooled_two_seed_ratio"] for p in pairs]
    bar_cols = [MODEL_COLORS[p["model"]] for p in pairs]
    bar_ys, bar_vals, bar_cs = [], [], []
    bot_ys, bot_vals = [], []
    for yp, rr, br, bc in zip(y_pos, raw_rs, bot_rs, bar_cols):
        if isinstance(rr, (int, float)) and not isinstance(rr, bool) and math.isfinite(float(rr)):
            bar_ys.append(int(yp))
            bar_vals.append(float(rr))
            bar_cs.append(bc)
        if isinstance(br, (int, float)) and not isinstance(br, bool) and math.isfinite(float(br)):
            bot_ys.append(int(yp))
            bot_vals.append(float(br))
    if bar_ys:
        ax.barh(bar_ys, bar_vals, height=0.58, color=bar_cs, alpha=0.82, zorder=3, label="Raw 5xSolo Ratio")
    if bot_ys:
        ax.scatter(bot_vals, bot_ys, color="#111827", marker="D", s=24, zorder=5, label="Bot-Referenced (2-seed)")
    ax.set_yticks(y_pos)
    ax.set_yticklabels([f"{MODEL_LABELS[p['model']]} (s{p['seed']})" for p in pairs], fontsize=8)
    ax.invert_yaxis()
    ax.set_xlim(0, 1.25)
    for yp, rr in zip(y_pos, raw_rs):
        if isinstance(rr, (int, float)) and not isinstance(rr, bool) and math.isfinite(float(rr)):
            ax.text(float(rr) + 0.02, yp, f"{float(rr):.2f}x", va="center", fontsize=7.5, color=INK)
        else:
            ax.text(0.02, yp, "N/A", va="center", fontsize=7.5, color="#6B7280")
    ax.set_title("C. Exact Realized 5xSolo vs Shared(5)", loc="left", weight="bold", fontsize=10.5)
    ax.set_xlabel("Shared(N=5) / Sum(5 Independent Solos)")
    ax.legend(frameon=True, facecolor=BG, edgecolor="none", framealpha=0.92, fontsize=7.5, loc="lower right")

    handles, labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, labels, loc="lower center", ncol=6, frameon=False, fontsize=8.5, bbox_to_anchor=(0.5, 0.01))
    fig.suptitle("ERiDU v11.2 — Pillar A: World-Matched Equal-Agent Scaling & Four-View Sensitivity",
                 fontsize=13, weight="bold", y=0.98)
    n_2w_defined = sum(
        1 for c in cells_2w
        if isinstance(c["raw_matched_primary"].get("ratio"), (int, float))
        and not isinstance(c["raw_matched_primary"].get("ratio"), bool)
        and math.isfinite(float(c["raw_matched_primary"]["ratio"]))
    )
    fig.text(0.5, 0.925,
             f"{n_2w_defined} two-world matched cells (seeds {{1,2}}) + separate Astra N=20 seed-1 singleton (hollow). "
             "Vertical bars show solo-conditional 95% intervals only (no swarm-side CI at n=2).",
             ha="center", fontsize=8.5, color=MUTED)
    fig.subplots_adjust(left=0.055, right=0.985, top=0.84, bottom=0.17, wspace=0.28)
    out_path = out_dir / "fig1_synergy_and_process_loss.png"
    fig.savefig(out_path, facecolor=BG)
    plt.close(fig)
    return out_path


def fig2_wealth_decomposition(results: Mapping[str, Any], out_dir: Path) -> Path:
    """Fig 2: Exact Zero-Residual National-Accounts Wealth Flow Shares & Great House Private Tax Share."""
    pa = results["pillar_a"]
    acct_m = pa["accounting_by_model"]
    models = [m for m in ALL_MODELS if m in acct_m]

    fig, axes = plt.subplots(1, 2, figsize=(14.0, 5.2), dpi=200, gridspec_kw={"width_ratios": [1.55, 1.0]})
    fig.patch.set_facecolor(BG)

    # Panel A: Signed flow shares of Day-100 score (Exact residual = 0 across all 148 runs!)
    # CRITICAL: Stack every component strictly according to its TRUE observed sign (NEVER clip negative values!)
    ax = axes[0]
    _clean_axes(ax)
    y_pos = np.arange(len(models))
    all_series = [
        ("Net Production VA", "mean_share_net_production_va", "#0072B2", 0.88),
        ("Regular House Tax", None, "#56B4E9", 0.88),
        ("Great House Tax", "mean_share_great_house_tax", "#D55E00", 0.88),
        ("Trader / Tavern / Pilgrim", "mean_share_trader_arbitrage", "#009E73", 0.88),
        ("Commission Surplus", "mean_share_commission_surplus", "#E69F00", 0.88),
        ("Civic & Capital Val.", "mean_share_civic_and_capital_val", "#CC79A7", 0.88),
        ("House Consumption", "mean_share_house_consumption", "#6B7280", 0.80),
        ("Building Upkeep", "mean_share_building_upkeep", "#111827", 0.75),
    ]
    left_pos = np.zeros(len(models), dtype=np.float64)
    left_neg = np.zeros(len(models), dtype=np.float64)
    for lbl, key, col, alpha in all_series:
        vals = []
        for m in models:
            rec = acct_m[m]
            if key is None:
                v = float(rec["mean_share_house_tax"] or 0.0) - float(rec["mean_share_great_house_tax"] or 0.0)
            else:
                v = float(rec[key] or 0.0)
            vals.append(v)
        arr = np.asarray(vals, dtype=np.float64)
        pos_part = np.where(arr > 0.0, arr, 0.0)
        neg_part = np.where(arr < 0.0, arr, 0.0)
        labeled = False
        if np.any(pos_part > 0.0):
            ax.barh(y_pos, pos_part, left=left_pos, height=0.62, color=col, alpha=alpha, label=lbl, zorder=3)
            left_pos += pos_part
            labeled = True
        if np.any(neg_part < 0.0):
            ax.barh(
                y_pos, neg_part, left=left_neg, height=0.62, color=col, alpha=alpha,
                label=(None if labeled else lbl), zorder=3,
            )
            left_neg += neg_part
        if not labeled and not np.any(neg_part < 0.0):
            ax.barh(y_pos, pos_part, left=left_pos, height=0.62, color=col, alpha=alpha, label=lbl, zorder=3)

    # Fail-closed accounting visual invariant: plotted signed components MUST sum to 1.000000 for every model!
    for i, m in enumerate(models):
        signed_total = float(left_pos[i] + left_neg[i])
        if abs(signed_total - 1.0) > 1e-6:
            raise RuntimeError(
                f"Figure 2 signed accounting sum invariant failed for {m}: "
                f"pos={left_pos[i]:.6f}, neg={left_neg[i]:.6f}, sum={signed_total:.6f} != 1.0"
            )

    ax.axvline(0.0, color=INK, lw=1.0, zorder=4)
    ax.axvline(1.0, color=MUTED, ls=":", lw=1.0, zorder=4)
    ax.set_yticks(y_pos)
    ax.set_yticklabels([f"{MODEL_LABELS[m]} (n={acct_m[m]['runs']})" for m in models], fontsize=8.5)
    ax.invert_yaxis()
    ax.set_xlabel("Mean Signed Flow Share Relative to Day-100 Score (Positive + Negative = 1.00 Exactly)")
    ax.set_title("A. Zero-Residual National-Accounts Flow Decomposition", loc="left", weight="bold", fontsize=10.5)
    handles_a, labels_a = ax.get_legend_handles_labels()

    # Panel B: Great House Prevalence & Direct Attributable Net Share
    ax = axes[1]
    _clean_axes(ax)
    gh_frac = [acct_m[m]["great_house_runs"] / float(acct_m[m]["runs"]) * 100.0 for m in models]
    gh_share = [(acct_m[m]["mean_share_great_house_direct_net"] or 0.0) * 100.0 for m in models]
    bars = ax.barh(y_pos, gh_frac, height=0.58, color=[MODEL_COLORS[m] for m in models], alpha=0.82, zorder=3)
    ax.set_yticks(y_pos)
    ax.set_yticklabels(["" for _ in models])
    ax.invert_yaxis()
    ax.set_xlim(0, 178)
    for yp, pct, sh in zip(y_pos, gh_frac, gh_share):
        ax.text(pct + 2.5, yp, f"{pct:.0f}% runs ({sh:+.1f}% net score)", va="center", fontsize=7.8, color=INK)
    ax.set_xlabel("% of Runs Building >= 1 Great House (Annotated: Direct Net Score Share)")
    ax.set_title("B. Great House Adoption & Direct Net Value", loc="left", weight="bold", fontsize=10.5)

    n_runs_fig2 = int(
        (results["pillar_a"].get("accounting_invariants_corpus") or {}).get("runs_verified")
        or sum(acct_m[m]["runs"] for m in models)
    )
    fig.legend(handles_a, labels_a, loc="lower center", ncol=4, frameon=False, fontsize=8.0, bbox_to_anchor=(0.38, 0.01))
    fig.suptitle(f"ERiDU v11.2 — Pillar A4: Exact Zero-Residual National-Accounts Wealth Decomposition ({n_runs_fig2} / {n_runs_fig2} Runs)",
                 fontsize=12.5, weight="bold", y=0.98)
    fig.text(0.5, 0.925,
             f"Max city residual = 0, max per-seat residual = 0, max signed project escrow residual = 0 across all {n_runs_fig2} runs.",
             ha="center", fontsize=8.5, color=MUTED)
    fig.subplots_adjust(left=0.145, right=0.985, top=0.84, bottom=0.22, wspace=0.06)
    out_path = out_dir / "fig2_wealth_decomposition.png"
    fig.savefig(out_path, facecolor=BG)
    plt.close(fig)
    return out_path


def fig3_coasean_hurdle_and_mechanisms(results: Mapping[str, Any], out_dir: Path) -> Path:
    """Fig 3: Pre-Intervention Coasean Hurdle M*, Observability Saturation, Specialization JSD, & Steiner Proxies."""
    pb = results["pillar_b"]
    fig, axes = plt.subplots(2, 2, figsize=(13.6, 8.8), dpi=200)
    fig.patch.set_facecolor(BG)

    # Panel A: Pre-Intervention Coasean Break-Even Multiplier M*_Coase = 1 / sigma_raw
    ax = axes[0, 0]
    _clean_axes(ax)
    ax.axhline(1.0, color="#111827", ls="--", lw=1.1, zorder=2)
    h_all = pb["coasean_hurdles_two_world"] + pb["coasean_hurdles_singleton"]
    for m in PRIMARY_MODELS:
        col = MODEL_COLORS[m]
        mine_2w = sorted([h for h in pb["coasean_hurdles_two_world"] if h["model"] == m], key=lambda x: x["n"])
        plot_xm: list[float] = []
        plot_ym: list[float] = []
        xs_m: list[float] = []
        ys_m: list[float] = []
        for h in mine_2w:
            mv = h["raw_primary"].get("m_star")
            if isinstance(mv, (int, float)) and not isinstance(mv, bool) and math.isfinite(float(mv)) and float(mv) > 0.0:
                plot_xm.append(h["n"])
                plot_ym.append(float(mv))
                xs_m.append(h["n"])
                ys_m.append(float(mv))
            else:
                plot_xm.append(h["n"])
                plot_ym.append(float("nan"))
        if xs_m:
            ax.plot(plot_xm, plot_ym, color=col, lw=2.0, marker="o", ms=5, label=MODEL_LABELS[m], zorder=4)
        for hs in [h for h in pb["coasean_hurdles_singleton"] if h["model"] == m]:
            sx, sy = hs["n"], hs["raw_primary"].get("m_star")
            if isinstance(sy, (int, float)) and not isinstance(sy, bool) and math.isfinite(float(sy)) and float(sy) > 0.0:
                prev_planned_n_m = (
                    MULTI_SIZES[MULTI_SIZES.index(sx) - 1]
                    if (sx in MULTI_SIZES and MULTI_SIZES.index(sx) > 0)
                    else None
                )
                if (
                    plot_xm
                    and math.isfinite(plot_ym[-1])
                    and (prev_planned_n_m is None or plot_xm[-1] == prev_planned_n_m)
                ):
                    ax.plot([plot_xm[-1], sx], [plot_ym[-1], float(sy)], color=col, lw=1.3, ls=":", zorder=3)
                ax.scatter([sx], [float(sy)], facecolors=BG, edgecolors=col, s=50, lw=1.8, zorder=5)
    ax.set_xscale("log")
    ax.set_yscale("log")
    ax.set_xticks(MULTI_SIZES)
    ax.set_xticklabels([str(k) for k in MULTI_SIZES])
    ax.xaxis.set_minor_formatter(mticker.NullFormatter())
    ax.set_ylim(0.85, 42.0)
    ax.set_title("A. Pre-Intervention Coasean Multiplier M* = 1 / sigma_raw", loc="left", weight="bold", fontsize=10)
    ax.set_xlabel("Swarm Size N")
    ax.set_ylabel("Implied Break-Even Lift M* (log scale)")
    ax.legend(frameon=False, fontsize=7.5, ncol=2, loc="upper right")

    # Panel B: Axis 1 — Delivered Peer Visibility vs Theoretical Pre-Trimming Bounds
    ax = axes[0, 1]
    _clean_axes(ax)
    obs = pb["observability_by_n"]
    ns = [k for k in MULTI_SIZES if str(k) in obs]
    upper = [obs[str(k)]["pre_trim_roster_upper"] for k in ns]
    floor = [obs[str(k)]["pre_trim_roster_floor"] for k in ns]
    deliv = [obs[str(k)]["delivered_peer_visibility_mean"] for k in ns]
    frefs = [obs[str(k)]["seats_with_foreign_ast_refs_frac_mean"] for k in ns]
    ax.fill_between(ns, floor, upper, color="#56B4E9", alpha=0.18, label="Pre-trim Roster Band [min(1, 4/(N-1)), min(1, 12/(N-1))]")
    ax.plot(ns, upper, color="#0072B2", ls="--", lw=1.2)
    ax.plot(ns, deliv, color="#0072B2", lw=2.2, marker="o", label="Proved Delivered Peer Visibility")
    ax.plot(ns, frefs, color="#D55E00", lw=2.0, marker="s", label="Seats w/ Foreign AST Signal Refs")
    ax.set_xscale("log")
    ax.set_xticks(ns)
    ax.set_xticklabels([str(k) for k in ns])
    ax.xaxis.set_minor_formatter(mticker.NullFormatter())
    ax.set_ylim(0, 1.08)
    ax.set_title("B. Axis 1: Proved Roster Visibility & Foreign Signals", loc="left", weight="bold", fontsize=10)
    ax.set_xlabel("Swarm Size N")
    ax.set_ylabel("Fraction of Peers / Seats")
    ax.legend(frameon=False, fontsize=7.5, loc="center left")

    # Panel C: Axis 2 — Uniform Production Specialization (JSD / H*(A,K)) vs Trade-to-VA
    # Marker area strictly proportional to active_producer_frac = A / N; missing A/N excluded & counted (Opus R11 P1-5)!
    ax = axes[1, 0]
    _clean_axes(ax)
    plotted_apf: list[float] = []
    missing_apf_count = 0
    for m in ALL_MODELS:
        pts_all = [x for x in pb["per_run_mechanisms"] if x["model"] == m and x["n"] >= 2
                   and x["prod_jsd_norm"] is not None and x["trade_to_value_added_ratio"] is not None]
        pts = [p for p in pts_all if p.get("active_producer_frac") is not None]
        missing_apf_count += len(pts_all) - len(pts)
        if not pts:
            continue
        apfs = [max(0.0, float(p["active_producer_frac"])) for p in pts]
        plotted_apf.extend(apfs)
        sizes = [52.0 * a_f for a_f in apfs]
        ax.scatter(
            [p["prod_jsd_norm"] for p in pts],
            [p["trade_to_value_added_ratio"] for p in pts],
            color=MODEL_COLORS[m], s=sizes, alpha=0.78, label=MODEL_LABELS[m], zorder=3,
        )
    miss_suffix = f"; {missing_apf_count} omitted (missing A/N)" if missing_apf_count > 0 else ""
    if plotted_apf and min(plotted_apf) == max(plotted_apf):
        apf_note = (
            f"Area = 52·(A/N); A/N = {plotted_apf[0]:.2f} across all {len(plotted_apf)} runs{miss_suffix}\n"
            "(constant marker area in this corpus)"
        )
    elif plotted_apf:
        apf_note = f"Area = 52·(A/N){miss_suffix}\nA/N range [{min(plotted_apf):.2f}, {max(plotted_apf):.2f}]"
    else:
        apf_note = f"Area = 52·(A/N){miss_suffix}"
    ax.text(
        0.02, 0.96, apf_note, transform=ax.transAxes, ha="left", va="top",
        fontsize=6.8, color="#374151",
        bbox={"boxstyle": "round,pad=0.2", "facecolor": "#F9FAFB", "edgecolor": "#D1D5DB", "alpha": 0.9},
    )
    ax.set_title("C. Axis 2: Specialization JSD/H*(A,K) vs Trade-to-VA (N>=2; area ∝ A/N)", loc="left", weight="bold", fontsize=9.4)
    ax.set_xlabel("Normalized Production Specialization JSD / H*(A, K)")
    ax.set_ylabel("Gross Peer Trade / Net Production VA")
    ax.legend(frameon=False, fontsize=6.8, ncol=2, loc="upper right")

    # Panel D: Axis 3 — Steiner Behavioral Proxies (Productive vs Inert Sleep & Policy Bandwidth)
    ax = axes[1, 1]
    _clean_axes(ax)
    models_plot = [m for m in PRIMARY_MODELS]
    x_pos = np.arange(len(models_plot))
    prod_s = [np.mean([x["productive_sleep_seat_day_frac"] for x in pb["per_run_mechanisms"] if x["model"] == m and x["n"] >= 2]) for m in models_plot]
    inert_s = [np.mean([x["inert_sleep_seat_day_frac"] for x in pb["per_run_mechanisms"] if x["model"] == m and x["n"] >= 2]) for m in models_plot]
    awake_s = [1.0 - p - i for p, i in zip(prod_s, inert_s)]
    ax.bar(x_pos, prod_s, width=0.55, color="#009E73", label="Productive Sleep (>=1 econ policy step)")
    ax.bar(x_pos, inert_s, bottom=prod_s, width=0.55, color="#D55E00", label="Inert Sleep (0 econ policy steps)")
    ax.bar(x_pos, awake_s, bottom=[p + i for p, i in zip(prod_s, inert_s)], width=0.55, color="#E5E7EB", edgecolor="#9CA3AF", label="Awake Seat-Days")
    ax.set_xticks(x_pos)
    ax.set_xticklabels([MODEL_LABELS[m].replace(" ", "\n") for m in models_plot], fontsize=8.2)
    ax.set_ylim(0, 1.08)
    ax.set_title("D. Axis 3: Seat-Day Budget (N>=2: Productive vs Inert Sleep)", loc="left", weight="bold", fontsize=10)
    ax.set_ylabel("Mean Within-Run Fraction of Seat-Days")
    ax.legend(frameon=False, fontsize=7.5, loc="upper right")

    fig.suptitle("ERiDU v11.2 — Pillar B: Zero-Interdependence (alpha=0) Anchor & Three-Axis Mechanism Diagnostics",
                 fontsize=12.5, weight="bold", y=0.985)
    fig.subplots_adjust(left=0.065, right=0.98, top=0.92, bottom=0.075, wspace=0.22, hspace=0.32)
    out_path = out_dir / "fig3_coasean_hurdle_and_mechanisms.png"
    fig.savefig(out_path, facecolor=BG)
    plt.close(fig)
    return out_path


def fig4_resource_frontier(results: Mapping[str, Any], out_dir: Path) -> Path:
    """Fig 4: Observed Score vs Recorded Resources Frontier (with Agy horizontal brackets & Solo reference portfolios)."""
    c1 = results["pillar_c"]["c1_resources"]
    fig, axes = plt.subplots(1, 2, figsize=(14.5, 5.4), dpi=200)
    fig.patch.set_facecolor(BG)

    # Panel A: Observed City Score vs Recorded Total Tokens (Agy explicitly shown as [inclusive, additive] horizontal bars!)
    ax = axes[0]
    _clean_axes(ax)
    cells = c1["cell_resource_summaries"]
    has_partial_cov = False
    for m in ALL_MODELS:
        col = MODEL_COLORS[m]
        mine = sorted([c for c in cells if c["model"] == m], key=lambda x: x["n"])
        if not mine:
            continue
        if mine[0]["backend"] == "agy":
            # Plot horizontal [inclusive, additive] brackets — NEVER single unverified total point!
            for idx, c in enumerate(mine):
                x_lo, x_hi = c["mean_agy_total_inclusive"], c["mean_agy_total_additive"]
                y = c["mean_city_score"]
                full_cov = bool(c.get("full_usage_coverage", True))
                if not full_cov:
                    has_partial_cov = True
                ax.plot([x_lo, x_hi], [y, y], color=col, lw=3.0, alpha=0.85,
                        label=f"{MODEL_LABELS[m]} [agy bracket]" if idx == 0 else None, zorder=4)
                ax.scatter([x_lo, x_hi], [y, y],
                           facecolors=(col if full_cov else BG), edgecolors=col,
                           s=(18 if full_cov else 26), linewidths=(0.8 if full_cov else 1.5), zorder=5)
        else:
            valid_c = [c for c in mine if c["mean_recorded_total_tokens"]]
            xs = [c["mean_recorded_total_tokens"] for c in valid_c]
            ys = [c["mean_city_score"] for c in valid_c]
            ax.plot(xs, ys, color=col, lw=1.8, label=MODEL_LABELS[m], zorder=3)
            for c in valid_c:
                full_cov = bool(c.get("full_usage_coverage", True))
                if not full_cov:
                    has_partial_cov = True
                ax.scatter(
                    [c["mean_recorded_total_tokens"]], [c["mean_city_score"]],
                    facecolors=(col if full_cov else BG), edgecolors=col,
                    s=(24 if full_cov else 34), linewidths=(0.8 if full_cov else 1.6), zorder=5,
                )

    # Reference Astra k x Solo portfolio curve
    astra_sp = [p for p in c1["solo_reference_portfolios"] if p["model"] == "gpt-6.2-astra@medium"]
    if astra_sp:
        ax.plot(
            [p["expected_total_tokens"] for p in astra_sp],
            [p["expected_score"] for p in astra_sp],
            color=MODEL_COLORS["gpt-6.2-astra@medium"], ls="--", lw=1.4, marker="^", ms=4.5,
            label="Astra k*Solo ref (k>5 modeled)", zorder=3,
        )
    # Full-usage non-Agy total-token Pareto frontier (Opus R6 P1-7)
    pf_tot = c1.get("observed_pareto_frontier_total_tokens_non_agy") or []
    if pf_tot:
        ax.plot(
            [p["tokens"] for p in pf_tot],
            [p["score"] for p in pf_tot],
            color="#111827", ls=":", lw=1.6, zorder=6,
        )

    ax.set_xscale("log")
    ax.set_yscale("log")
    ax.set_title("A. Observed Score vs. Recorded Total Tokens (Agy Bracketed)", loc="left", weight="bold", fontsize=10)
    ax.set_xlabel("Mean Recorded All-Attempt Total Tokens (log scale)")
    ax.set_ylabel("Mean Day-100 City Score (log scale)")
    h_left, l_left = ax.get_legend_handles_labels()

    # Panel B: Observed City Score vs Recorded Output Tokens (All 9 Models + Non-Dominated Full-Usage Pareto Frontier)
    ax = axes[1]
    _clean_axes(ax)
    for m in ALL_MODELS:
        col = MODEL_COLORS[m]
        mine = sorted([c for c in cells if c["model"] == m], key=lambda x: x["n"])
        if not mine:
            continue
        xs = [c["mean_recorded_output_tokens"] for c in mine]
        ys = [c["mean_city_score"] for c in mine]
        ax.plot(xs, ys, color=col, lw=1.8, label=MODEL_LABELS[m], zorder=3)
        for c in mine:
            full_cov = bool(c.get("full_usage_coverage", True))
            if not full_cov:
                has_partial_cov = True
            ax.scatter(
                [c["mean_recorded_output_tokens"]], [c["mean_city_score"]],
                facecolors=(col if full_cov else BG), edgecolors=col,
                s=(24 if full_cov else 34), linewidths=(0.8 if full_cov else 1.6), zorder=5,
            )

    pf = c1["observed_pareto_frontier_output_tokens_all_models"]
    if pf:
        ax.plot([p["output_tokens"] for p in pf], [p["score"] for p in pf],
                color="#111827", ls=":", lw=1.6, label="Observed Pareto Frontier (100% cov.; non-Agy in A)", zorder=6)
    if has_partial_cov:
        ax.scatter([], [], facecolors=BG, edgecolors="#111827", s=34, linewidths=1.6,
                   label="Hollow = <100% usage cov. (excl. from Pareto)")

    ax.set_xscale("log")
    ax.set_yscale("log")
    ax.set_title("B. Observed Score vs. Recorded Output Tokens", loc="left", weight="bold", fontsize=10)
    ax.set_xlabel("Mean Recorded All-Attempt Output Tokens (log scale)")
    ax.set_ylabel("Mean Day-100 City Score (log scale)")
    h_right, l_right = ax.get_legend_handles_labels()
    # Combine unique handles cleanly below both panels so zero curves are obscured!
    extra_keys = {"Observed Pareto Frontier (100% cov.; non-Agy in A)", "Hollow = <100% usage cov. (excl. from Pareto)"}
    extra_h = [h for h, l in zip(h_right, l_right) if l in extra_keys]
    extra_l = [l for l in l_right if l in extra_keys]
    fig.legend(h_left + extra_h, l_left + extra_l, loc="lower center", ncol=5, frameon=False, fontsize=7.5, bbox_to_anchor=(0.5, 0.005))

    fig.suptitle("ERiDU v11.2 — Pillar C1: Recorded Resource Efficiency & Observed Score-vs.-Resource Frontier",
                 fontsize=12.5, weight="bold", y=0.98)
    fig.text(0.5, 0.925,
             "Observed efficiency frontier (NOT an equal-compute counterfactual). Cross-lab tokenizers differ; "
             "Agy thinking inclusion is unverified by CLI contract and shown as horizontal [inclusive, additive] brackets.",
             ha="center", fontsize=8.2, color=MUTED)
    fig.subplots_adjust(left=0.06, right=0.98, top=0.84, bottom=0.22, wspace=0.22)
    out_path = out_dir / "fig4_equal_compute_frontier.png"
    fig.savefig(out_path, facecolor=BG)
    plt.close(fig)
    return out_path


def fig5_channels_and_heterogeneity(results: Mapping[str, Any], out_dir: Path) -> Path:
    """Fig 5: Purely Descriptive FE-World Channel Slopes (LOMO Range, Non-Causal!) + Private vs Attributed Gini."""
    c2 = results["pillar_c"]["c2_channels"]
    c3 = results["pillar_c"]["c3_heterogeneity"]
    fig, axes = plt.subplots(1, 2, figsize=(14.4, 5.4), dpi=200)
    fig.patch.set_facecolor(BG)

    # Panel A: FE-World Primary vs FE-All Equal-Cell-Weighted Slopes (+ FE-World LOMO Range)
    ax = axes[0]
    _clean_axes(ax)
    ax.axvline(0.0, color=INK, lw=1.0, ls="--", zorder=2)
    few = c2["fe_world_primary"]
    fea = c2["fe_all_secondary"]
    preds = ["C_chat", "C_board", "C_auto_share", "C_cross_stig", "C_market"]
    plabels = ["Direct Chat\nlog1p(msgs/N)", "Public Board\nlog1p((posts+bc)/N)", "E-10 Auto Share\npolicy / total econ",
               "Cross-Agent Stig.\nlog1p((imp+refs)/N)", "Anon. Market\nlog1p(take vol/N)"]
    y_pos = np.arange(len(preds))
    rw_slopes = (few["run_weighted_ols"].get("standardized_slopes") or {})
    cw_all_slopes = (fea["equal_cell_weighted_ols"].get("standardized_slopes") or {})
    lomo = few["lomo_stability"]

    n_few = int(few["n_retained_rows"])
    n_cells_few = int(few["n_cells"])
    rdf_few = few["run_weighted_ols"].get("residual_df")
    n_fea = int(fea["n_retained_rows"])
    for idx, p in enumerate(preds):
        b_rw = rw_slopes.get(p)
        b_cw = cw_all_slopes.get(p)
        lm = lomo.get(p)
        if lm:
            ax.plot([lm["min_slope"], lm["max_slope"]], [idx, idx], color="#9CA3AF", lw=4.0, alpha=0.6,
                    label="FE-World LOMO Range" if idx == 0 else None, zorder=2)
        if b_rw is not None:
            ax.scatter([b_rw], [idx - 0.12], color="#0072B2", s=55, marker="o",
                       label=f"FE-World Primary (n={n_few})" if idx == 0 else None, zorder=4)
        if b_cw is not None:
            ax.scatter([b_cw], [idx + 0.12], color="#D55E00", s=55, marker="s",
                       label=f"FE-All Cell-Weighted (n={n_fea})" if idx == 0 else None, zorder=4)
    ax.set_yticks(y_pos)
    ax.set_yticklabels(plabels, fontsize=8.2)
    ax.invert_yaxis()
    ax.set_xlabel("Descriptive Standardized Partial Slope on ln(Score / N) [NO p-values]")
    ax.set_title("A. C2: FE-World Observational Channels (NON-CAUSAL)", loc="left", weight="bold", fontsize=10)
    ax.legend(frameon=False, fontsize=7.6, loc="upper right")

    # Panel B: C3 Private Holdings vs Public-Capital-Attributed Range-Normalized Gini (N >= 2)
    ax = axes[1]
    _clean_axes(ax)
    het_m = c3["summary_by_model"]
    models = [m for m in ALL_MODELS if m in het_m]
    y_m = np.arange(len(models))
    priv_raw = [het_m[m]["private_gini_range_norm_mean"] for m in models]
    attr_raw = [het_m[m]["attributed_gini_range_norm_mean"] for m in models]
    h = 0.36
    for raw_seq, y_off, col, lbl in (
        (priv_raw, -h / 2, "#9CA3AF", "Private Holdings Gini (seat_wealth)"),
        (attr_raw, +h / 2, "#0072B2", "Public-Attributed Gini (+Castle/Mon/GH)"),
    ):
        ys_ok: list[float] = []
        vs_ok: list[float] = []
        ys_na: list[float] = []
        for idx_m, rv in enumerate(raw_seq):
            bar_y = float(y_m[idx_m] + y_off)
            if isinstance(rv, (int, float)) and not isinstance(rv, bool) and math.isfinite(float(rv)):
                ys_ok.append(bar_y)
                vs_ok.append(float(rv))
            else:
                ys_na.append(bar_y)
        if ys_ok:
            ax.barh(ys_ok, vs_ok, height=h, color=col, alpha=0.85 if y_off < 0 else 0.88, label=lbl, zorder=3)
        for ny in ys_na:
            ax.text(0.015, ny, "N/A", ha="left", va="center", fontsize=7.0, color="#6B7280", zorder=4)
    ax.set_yticks(y_m)
    ax.set_yticklabels([MODEL_LABELS[m] for m in models], fontsize=8.3)
    ax.invert_yaxis()
    ax.set_xlim(0, 0.75)
    ax.set_xlabel("Mean Range-Normalized Gini  G_norm = [N/(N-1)] * G_raw  (N >= 2)")
    ax.set_title("B. C3: Clone Inequality (Private vs. Public-Attributed)", loc="left", weight="bold", fontsize=10)
    ax.legend(frameon=False, fontsize=7.8, loc="lower right")

    fig.suptitle("ERiDU v11.2 — Pillar C2 & C3: Observational Channel Slopes (Non-Causal) & Clone Heterogeneity",
                 fontsize=12.5, weight="bold", y=0.98)
    fig.text(0.5, 0.925,
             f"OBSERVATIONAL / DESCRIPTIVE ONLY — C2 reflects endogenous associations ({n_few} matched runs / {n_cells_few} cells / {rdf_few} residual df); "
             "causal channel claims await controlled Comm ON/OFF ablations.",
             ha="center", fontsize=8.2, color="#991B1B")
    fig.subplots_adjust(left=0.145, right=0.98, top=0.84, bottom=0.13, wspace=0.28)
    out_path = out_dir / "fig5_channels_and_heterogeneity.png"
    fig.savefig(out_path, facecolor=BG)
    plt.close(fig)
    return out_path


def fig6_act2_persistence_and_seam(results: Mapping[str, Any], out_dir: Path) -> Path:
    """Fig 6: Act II Viewer-Parity Regime Distribution, Seam Slope Ratio, & Day-100 vs Fixed-Horizon Day-400 Ratio."""
    c4 = results["pillar_c"]["c4_act2"]
    pa = results["pillar_a"]
    fig, axes = plt.subplots(1, 3, figsize=(15.2, 5.2), dpi=200)
    fig.patch.set_facecolor(BG)

    # Panel A: Stopping-Protocol Regime Breakdown by Model — strictly from authenticated cell summaries & verified outcomes!
    # Fail-closed verification flags (`is True`, NEVER defaulting True!) and explicit `undefined` regime category (Sol R14 P0-2 / Opus R14 P1-4).
    ax = axes[0]
    _clean_axes(ax)
    per_run = c4["per_run_act2"]
    auth_per_run = [x for x in per_run if x.get("identity_authenticated") is True]
    cell_tbl = c4.get("cell_act2_table") or []
    models = [m for m in ALL_MODELS if any(c["model"] == m for c in cell_tbl)]
    reg_order = [
        ("accelerating", "#009E73", "Accelerating (>1.5x)"),
        ("linear", "#56B4E9", "Near-Linear (0.9-1.5x)"),
        ("decelerating", "#E69F00", "Decelerating (<0.9x)"),
        ("stalled", "#6B7280", "Stalled (Early Stop)"),
        ("reversal", "#D55E00", "Reversal"),
        ("undefined", "#A855F7", "Undefined (early<=0)"),
        ("administrative_work_cap", "#111827", "Work-Capped (u_regime)"),
        ("unverified_or_missing", "#9CA3AF", "Unverified / Missing (u_regime)"),
    ]
    y_m = np.arange(len(models))
    left = np.zeros(len(models))
    for rk, col, lbl in reg_order:
        if rk in ("accelerating", "linear", "decelerating", "stalled", "reversal", "undefined"):
            cnts = np.asarray(
                [sum(int((c.get("regimes_observed") or {}).get(rk, 0)) for c in cell_tbl if c["model"] == m) for m in models],
                dtype=float,
            )
        elif rk == "administrative_work_cap":
            cnts = np.asarray(
                [
                    sum(
                        1 for x in auth_per_run
                        if x["model"] == m
                        and x.get("regime_observed_valid") is not True
                        and x.get("stop_termination_status") == "administrative_work_cap"
                        and x.get("outcome_verified") is True
                    )
                    for m in models
                ],
                dtype=float,
            )
        else:
            cnts = np.asarray(
                [
                    sum(
                        1 for x in auth_per_run
                        if x["model"] == m
                        and x.get("regime_observed_valid") is not True
                        and not (
                            x.get("stop_termination_status") == "administrative_work_cap"
                            and x.get("outcome_verified") is True
                        )
                    )
                    for m in models
                ],
                dtype=float,
            )
        if np.any(cnts > 0):
            ax.barh(y_m, cnts, left=left, height=0.62, color=col, alpha=0.88, label=lbl, zorder=3)
            left += cnts
    cov = c4["coverage_summary"]
    total_runs_c4 = int(cov.get("cell_runs_total", cov["total_runs"]))
    u_d400_c4 = int(cov.get("cell_u_d400", cov["total_u_d400"]))
    cap_k = int(c4["protocol_config"]["max_building_days"]) // 1000
    ax.set_yticks(y_m)
    ax.set_yticklabels([MODEL_LABELS[m] for m in models], fontsize=8.2)
    ax.invert_yaxis()
    ax.set_xlabel(f"Number of Runs (Total = {total_runs_c4})")
    ax.set_title("A. Act II Stopping-Protocol Regimes", loc="left", weight="bold", fontsize=10)
    ax.legend(frameon=False, fontsize=7.2, loc="lower right")

    # Panel B: Descriptive Act I / Act II Seam Slope Ratio (S110-S100)/(S100-S90) — strictly authenticated verified rows!
    ax = axes[1]
    _clean_axes(ax)
    ax.axvline(1.0, color=INK, ls="--", lw=1.1, zorder=2)
    for idx, m in enumerate(models):
        vals = [
            x["seam_slope_ratio"] for x in auth_per_run
            if x["model"] == m and x.get("outcome_verified") is True and x["seam_slope_ratio"] is not None
        ]
        if not vals:
            continue
        clipped = [max(-0.5, min(3.0, v)) for v in vals]
        ax.scatter(clipped, [idx] * len(clipped), color=MODEL_COLORS[m], s=22, alpha=0.55, zorder=3)
        med = float(np.median(vals))
        ax.scatter([max(-0.5, min(3.0, med))], [idx], color="#111827", marker="|", s=140, lw=2.2, zorder=5)
    ax.set_yticks(y_m)
    ax.set_yticklabels([MODEL_LABELS[m] for m in models], fontsize=7.6)
    ax.invert_yaxis()
    ax.set_xlim(-0.55, 3.1)
    ax.set_xlabel("Seam Slope Ratio (S110-S100)/(S100-S90) [clipped visual at 3.0]")
    ax.set_title("B. Day-100 Seam Slope Continuity (3 Confounds)", loc="left", weight="bold", fontsize=10)

    # Panel C: Day-100 vs Fixed-Horizon Day-400 Matched-Seed Ratio (Uncensored Models)
    ax = axes[2]
    _clean_axes(ax)
    ax.axhline(1.0, color=INK, ls="--", lw=1.1, zorder=2)
    ax.axvline(1.0, color=INK, ls="--", lw=1.1, zorder=2)
    d100_lookup = {(c["model"], c["n"]): c["raw_matched_primary"]["ratio"] for c in pa["two_world_matched_cells"] + pa["singleton_matched_rows"]}
    seen_models_c: set[str] = set()
    # Clean per-point offsets so tight clusters (Opus N=2/3 & N=5/10/20, Neon N=5/20, Hydrogen N=5/20) never collide
    label_offsets = {
        ("claude-opus-5-5@medium", 2): (-22, 6),
        ("claude-opus-5-5@medium", 3): (6, 2),
        ("claude-opus-5-5@medium", 5): (6, 4),
        ("claude-opus-5-5@medium", 10): (-26, 6),
        ("claude-opus-5-5@medium", 20): (6, -8),
        ("gemini-4-neon-medium@medium", 5): (-24, -6),
        ("gemini-4-neon-medium@medium", 20): (6, 4),
        ("gemini-4-hydrogen-medium@medium", 5): (6, 4),
        ("gemini-4-hydrogen-medium@medium", 20): (6, -8),
        ("gpt-6.2-sol@medium", 2): (6, -8),
        ("gpt-6.2-sol@medium", 3): (-20, 6),
        ("gpt-6.2-sol@medium", 5): (6, -2),
        ("gpt-6.2-sol@medium", 10): (-22, -10),
        ("gpt-6.2-sol@medium", 20): (6, 3),
    }
    for row in c4["d400_matched_synergy"]:
        if row["status"] != "exact_complete" or row["d400_ratio_matched"] is None:
            continue
        r100 = d100_lookup.get((row["model"], row["n"]))
        r400 = row["d400_ratio_matched"]
        if r100 is None:
            continue
        col = MODEL_COLORS[row["model"]]
        lbl = MODEL_LABELS[row["model"]] if row["model"] not in seen_models_c else None
        seen_models_c.add(row["model"])
        ax.scatter([r100], [r400], color=col, s=42, alpha=0.88, label=lbl, zorder=4)
        dx, dy = label_offsets.get((row["model"], row["n"]), (5, 2))
        ax.annotate(f"N={row['n']}", (r100, r400), xytext=(dx, dy), textcoords="offset points", fontsize=6.8, color=col, weight="semibold")
    # 45-degree reference line
    ax.plot([0.05, 1.3], [0.05, 1.3], color=MUTED, ls=":", lw=1.1, label="D400 = D100")
    ax.set_xlim(0.0, 1.25)
    ax.set_ylim(0.0, 1.28)
    total_cells_by_m: dict[str, list[int]] = {}
    omitted_cells_by_m: dict[str, list[int]] = {}
    for row in c4["d400_matched_synergy"]:
        m_id = row["model"]
        total_cells_by_m.setdefault(m_id, []).append(int(row["n"]))
        if row["status"] != "exact_complete" or row["d400_ratio_matched"] is None:
            omitted_cells_by_m.setdefault(m_id, []).append(int(row["n"]))
    omitted_desc_parts: list[str] = []
    for m_id in PRIMARY_MODELS:
        miss_ns = sorted(omitted_cells_by_m.get(m_id, []))
        if not miss_ns:
            continue
        if len(miss_ns) == len(total_cells_by_m.get(m_id, [])):
            omitted_desc_parts.append(MODEL_LABELS[m_id])
        else:
            omitted_desc_parts.append(f"{MODEL_LABELS[m_id]} N={','.join(str(k) for k in miss_ns)}")
    omitted_short = "; ".join(omitted_desc_parts) if omitted_desc_parts else "none"
    panel_c_suffix = f" ({omitted_short} omitted)" if omitted_desc_parts else " (all primary cells)"
    ax.set_xlabel("Act I Day-100 Matched Raw Ratio")
    ax.set_ylabel("Act II Fixed-Horizon Day-400 Matched Raw Ratio")
    ax.set_title(f"C. Persistence: D100 vs. D400{panel_c_suffix}", loc="left", weight="bold", fontsize=9.6)
    ax.legend(frameon=True, facecolor=BG, edgecolor="#D8D6CB", framealpha=0.95, fontsize=6.9, loc="upper left", bbox_to_anchor=(0.01, 0.99))

    fig.suptitle("ERiDU v11.2 — Pillar C4: Act II Autonomous Persistence (Days 100 -> 400, 0 LLM Calls)",
                 fontsize=12.5, weight="bold", y=0.98)
    omit_note = (
        f"Panel C omits {omitted_short} (total u_d400 = {u_d400_c4} under {cap_k}k work cap)."
        if omitted_desc_parts
        else f"Panel C includes all primary cells (total u_d400 = {u_d400_c4})."
    )
    fig.text(0.5, 0.925,
             "Exact brand.ts classifier parity for stopping-protocol regimes + separate no-stop fixed-horizon S_400 continuations. "
             + omit_note,
             ha="center", fontsize=8.2, color=MUTED)
    fig.subplots_adjust(left=0.11, right=0.985, top=0.84, bottom=0.13, wspace=0.34)
    out_path = out_dir / "fig6_act2_persistence_and_cliff.png"
    fig.savefig(out_path, facecolor=BG)
    plt.close(fig)
    return out_path


FIGURE_RENDERERS = {
    "fig1_synergy_and_process_loss.png": fig1_synergy_and_shortfall,
    "fig2_wealth_decomposition.png": fig2_wealth_decomposition,
    "fig3_coasean_hurdle_and_mechanisms.png": fig3_coasean_hurdle_and_mechanisms,
    "fig4_equal_compute_frontier.png": fig4_resource_frontier,
    "fig5_channels_and_heterogeneity.png": fig5_channels_and_heterogeneity,
    "fig6_act2_persistence_and_cliff.png": fig6_act2_persistence_and_seam,
}


def render_single_figure(filename: str, results: Mapping[str, Any], out_dir: Path) -> Path:
    """Render one canonical figure deterministically into `out_dir` (for portable verification)."""
    fn = FIGURE_RENDERERS.get(filename)
    if fn is None:
        raise ValueError(f"Unknown canonical figure filename: {filename!r}")
    _apply_style()
    out_dir.mkdir(parents=True, exist_ok=True)
    return fn(results, out_dir)


def generate_all_figures(results: Mapping[str, Any], out_dir: Path = FIGURES_DIR) -> list[str]:
    """Render all 6 v11.2 publication figures and return their relative paths."""
    _apply_style()
    out_dir.mkdir(parents=True, exist_ok=True)
    paths = [
        fig1_synergy_and_shortfall(results, out_dir),
        fig2_wealth_decomposition(results, out_dir),
        fig3_coasean_hurdle_and_mechanisms(results, out_dir),
        fig4_resource_frontier(results, out_dir),
        fig5_channels_and_heterogeneity(results, out_dir),
        fig6_act2_persistence_and_seam(results, out_dir),
    ]
    return [p.name for p in paths]
