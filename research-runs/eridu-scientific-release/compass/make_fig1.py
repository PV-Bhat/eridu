from pathlib import Path
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch

OUT_DIR = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\figures")
OUT_DIR.mkdir(parents=True, exist_ok=True)
OUT_PNG = OUT_DIR / "fig1.png"
OUT_PDF = OUT_DIR / "fig1.pdf"

# Unified warm-archival / clean scientific publication palette
BG = "#FAFAFA"
CARD_WHITE = "#FFFFFF"
BORDER_DARK = "#1E293B"
TEXT_MAIN = "#0F172A"
TEXT_MUTED = "#475569"

TEAL = "#0F766E"
TEAL_LIGHT = "#F0FDFA"
VIOLET = "#7C3AED"
VIOLET_LIGHT = "#F5F3FF"
BLUE = "#2563EB"
BLUE_LIGHT = "#EFF6FF"
AMBER = "#D97706"
AMBER_LIGHT = "#FFFBEB"
CRIMSON = "#DC2626"
CRIMSON_LIGHT = "#FEF2F2"
EMERALD = "#059669"
EMERALD_LIGHT = "#ECFDF5"
SLATE = "#475569"
SLATE_LIGHT = "#F1F5F9"

fig, ax = plt.subplots(figsize=(14.5, 7.6), dpi=300)
fig.patch.set_facecolor(BG)
ax.set_facecolor(BG)
ax.set_xlim(0, 100)
ax.set_ylim(0, 56)
ax.axis("off")

def box(x, y, w, h, fc=CARD_WHITE, ec=BORDER_DARK, lw=1.2, r=0.8, ls="-", zorder=2):
    p = FancyBboxPatch(
        (x, y), w, h,
        boxstyle=f"round,pad=0.2,rounding_size={r}",
        facecolor=fc, edgecolor=ec, linewidth=lw, linestyle=ls, zorder=zorder
    )
    ax.add_patch(p)
    return p

def arrow(x1, y1, x2, y2, color=SLATE, lw=1.4, style="-|>,head_length=0.55,head_width=0.32", rad=0.0, ls="-", zorder=4):
    a = FancyArrowPatch(
        (x1, y1), (x2, y2),
        connectionstyle=f"arc3,rad={rad}",
        arrowstyle=style,
        color=color, linewidth=lw, linestyle=ls, zorder=zorder,
        mutation_scale=12
    )
    ax.add_patch(a)
    return a

# Title Banner
ax.text(
    2.2, 53.3,
    "OpenERiDU Architecture & Counterfactual Experimental Protocol",
    fontsize=15.5, fontweight="bold", color=TEXT_MAIN, family="sans-serif", va="center"
)
ax.text(
    2.2, 50.8,
    "Two-act deterministic pipeline separating active LLM inference (Act I) from zero-LLM institutional afterlife & exact credit assignment (Act II)",
    fontsize=9.3, color=TEXT_MUTED, family="sans-serif", va="center"
)

# Subtle divider rule under title
ax.plot([2.2, 97.8], [49.4, 49.4], color="#CBD5E1", lw=1.0, zorder=1)

# =============================================================================
# ACT I CONTAINER (LEFT)
# =============================================================================
box(2.0, 6.2, 41.0, 41.4, fc=TEAL_LIGHT, ec=TEAL, lw=1.6, r=1.2, zorder=1)
ax.text(3.6, 45.7, "ACT I  |  DAYS 1-100  (ACTIVE LLM INFERENCE)",
        fontsize=10.2, fontweight="bold", color=TEAL, va="center")
ax.text(3.6, 43.7, "Multi-agent closed economy  |  264 frontier + 40 Stage B runs",
        fontsize=8.0, color=TEXT_MUTED, va="center")

# Box 1A: Multi-Agent City
box(3.8, 33.4, 17.8, 8.6, fc=CARD_WHITE, ec=TEAL, lw=1.2, r=0.7)
ax.text(12.7, 40.3, "Multi-Agent City", fontsize=9.1, fontweight="bold", color=TEXT_MAIN, ha="center", va="center")
ax.text(12.7, 38.4, "N in {1, 2, 3, 5, 10, 20}", fontsize=8.1, color=TEAL, fontweight="bold", ha="center", va="center")
ax.text(12.7, 36.2, "12 frontier model variants\n4 labs + Stage B (9B pairs)", fontsize=7.6, color=TEXT_MUTED, ha="center", va="center")

# Box 1B: Bounded Wake & Voluntary Sleep
box(23.4, 33.4, 17.8, 8.6, fc=CARD_WHITE, ec=AMBER, lw=1.2, r=0.7)
ax.text(32.3, 40.3, "Wake vs. Voluntary Sleep", fontsize=8.9, fontweight="bold", color=TEXT_MAIN, ha="center", va="center")
ax.text(32.3, 38.2, "Bounded visibility window", fontsize=7.7, color=AMBER, fontweight="bold", ha="center", va="center")
ax.text(32.3, 35.9, "Labor (active wake actions)\nvs. Capital (compile E-10 rules)", fontsize=7.6, color=TEXT_MUTED, ha="center", va="center")

arrow(21.8, 37.7, 23.2, 37.7, color=TEAL, lw=1.3)

# Box 1C: Action Surface & Guild Halls
box(3.8, 22.8, 37.4, 8.4, fc=CARD_WHITE, ec=BLUE, lw=1.2, r=0.7)
ax.text(22.5, 29.5, "Daily Action Surface & Capital Infrastructure",
        fontsize=9.1, fontweight="bold", color=TEXT_MAIN, ha="center", va="center")

# 3 small sub-pills inside 1C
pills_1c = [
    (5.2, 24.0, 10.8, 4.0, BLUE_LIGHT, BLUE, "3 Shared Actions\nGather / Build / Trade"),
    (17.1, 24.0, 10.8, 4.0, VIOLET_LIGHT, VIOLET, "2 Policy Actions\nWrite / Patch E-10"),
    (29.0, 24.0, 10.8, 4.0, EMERALD_LIGHT, EMERALD, "Guild Halls\nCompounding Anchor"),
]
for px, py, pw, ph, pfc, pec, ptxt in pills_1c:
    box(px, py, pw, ph, fc=pfc, ec=pec, lw=0.95, r=0.5, zorder=3)
    ax.text(px + pw/2, py + ph/2, ptxt, fontsize=7.3, fontweight="bold",
            color=TEXT_MAIN, ha="center", va="center", zorder=4)

arrow(12.7, 33.2, 12.7, 31.4, color=SLATE, lw=1.2)
arrow(32.3, 33.2, 32.3, 31.4, color=SLATE, lw=1.2)

# Box 1D: Shared E-10 Code Library
box(3.8, 14.9, 37.4, 6.2, fc=CRIMSON_LIGHT, ec=CRIMSON, lw=1.2, r=0.7)
ax.text(22.5, 19.3, "Shared E-10 Code Library (AST-Budgeted)",
        fontsize=8.9, fontweight="bold", color=CRIMSON, ha="center", va="center")
ax.text(22.5, 17.0, "Sandboxed executable policy DSL  |  0% voluntary foreign imports in standard exposed wakes",
        fontsize=7.6, color=TEXT_MAIN, ha="center", va="center")

arrow(22.5, 22.6, 22.5, 21.3, color=CRIMSON, lw=1.2)

# Box 1E: 4 Observable Layers
box(3.8, 7.6, 37.4, 5.7, fc=CARD_WHITE, ec=SLATE, lw=1.1, r=0.7)
ax.text(22.5, 11.9, "4 Observable Interaction Layers (Tamper-Evident SQLite Journal)",
        fontsize=8.4, fontweight="bold", color=TEXT_MAIN, ha="center", va="center")

layers = [
    (5.0, "Talk", SLATE_LIGHT, SLATE),
    (14.1, "Policy Web", VIOLET_LIGHT, VIOLET),
    (23.2, "Direct Trade", AMBER_LIGHT, AMBER),
    (32.3, "Auto Trade", EMERALD_LIGHT, EMERALD),
]
for lx, ltxt, lfc, lec in layers:
    box(lx, 8.4, 7.9, 2.3, fc=lfc, ec=lec, lw=0.9, r=0.4, zorder=3)
    ax.text(lx + 3.95, 9.55, ltxt, fontsize=7.5, fontweight="bold", color=TEXT_MAIN, ha="center", va="center", zorder=4)

arrow(22.5, 14.7, 22.5, 13.5, color=SLATE, lw=1.1)

# =============================================================================
# DAY-100 SNAPSHOT CLONE BRIDGE (CENTER)
# =============================================================================
box(44.8, 17.8, 9.4, 18.2, fc="#1E293B", ec="#0F172A", lw=1.5, r=1.0, zorder=3)
ax.text(49.5, 33.1, "DAY-100\nSTATE\nCLONE", fontsize=9.2, fontweight="bold",
        color="#FFFFFF", ha="center", va="center", zorder=4)
ax.plot([46.2, 52.8], [29.4, 29.4], color="#64748B", lw=0.9, zorder=4)
ax.text(49.5, 25.0, "Exact SQLite\nFreeze\n\nBuildings\nWorkers\nCoin / Debt\nStock / Escrow\nE-10 Programs",
        fontsize=7.0, color="#E2E8F0", ha="center", va="center", zorder=4, linespacing=1.28)
ax.text(49.5, 19.3, "mode=ro", fontsize=7.1, color="#38BDF8", fontweight="bold", ha="center", va="center", zorder=4, family="monospace")

# Arrow Act I -> Clone
arrow(43.2, 26.9, 44.6, 26.9, color=BORDER_DARK, lw=2.0)

# =============================================================================
# ACT II CONTAINER (RIGHT)
# =============================================================================
box(56.0, 6.2, 42.0, 41.4, fc=VIOLET_LIGHT, ec=VIOLET, lw=1.6, r=1.2, zorder=1)
ax.text(57.6, 45.7, "ACT II  |  DAYS 101-400  (ZERO-LLM COUNTERFACTUAL FORK)",
        fontsize=10.0, fontweight="bold", color=VIOLET, va="center")
ax.text(57.6, 43.7, "CPU-only fast_sim deterministic replay  |  0 inference tokens  |  Exact causal forks",
        fontsize=8.0, color=TEXT_MUTED, va="center")

# 4 Counterfactual Branch Cards
branches = [
    (58.0, 36.2, 38.0, 5.6, CARD_WHITE, EMERALD, "(1) Intact Shipped  [shipped_d400]",
     "Standard extend (days=400); preserves all E-10 rules and reopens days_left guards"),
    (58.0, 29.6, 38.0, 5.6, CARD_WHITE, BLUE, "(2) True Horizon  [true_horizon]",
     "Holds days_left = 0 after Day 100, preserving the horizon communicated to agents"),
    (58.0, 23.0, 38.0, 5.6, CARD_WHITE, AMBER, "(3) Guard-Neutralized  [guard_neutralized]",
     "Replaces static day < 98/99/100 stop-guards with true; probes latent capacity"),
    (58.0, 16.4, 38.0, 5.6, CRIMSON_LIGHT, CRIMSON, "(4) Zero-Policy Deleted  [program_deleted]",
     "Deletes all E-10 policies, signals & plans; keeps identical physical buildings/coin/stock"),
]

for bx, by, bw, bh, bfc, bec, btitle, bsub in branches:
    box(bx, by, bw, bh, fc=bfc, ec=bec, lw=1.25, r=0.7, zorder=3)
    ax.text(bx + 1.4, by + 3.8, btitle, fontsize=8.5, fontweight="bold", color=TEXT_MAIN, va="center", zorder=4)
    ax.text(bx + 1.4, by + 1.6, bsub, fontsize=7.25, color=TEXT_MUTED, va="center", zorder=4)
    # Branching arrow from Clone right edge (54.4, 26.9)
    arrow(54.4, 26.9, bx - 0.2, by + bh/2, color=bec, lw=1.45, rad=0.0)

# Bottom Act II: Exact Causal Metrics & Attribution Strip
box(58.0, 7.6, 38.0, 7.2, fc=CARD_WHITE, ec=VIOLET, lw=1.3, r=0.7, zorder=3)
ax.text(77.0, 13.3, "Exact Counterfactual Endpoints & Structural Credit Assignment",
        fontsize=8.6, fontweight="bold", color=VIOLET, ha="center", va="center", zorder=4)

metrics = [
    (59.2, 8.4, 11.4, 3.8, EMERALD_LIGHT, EMERALD, "Unified IVA\nS_intact - S_del\n(+ Buildings / Ex-Inv)"),
    (71.3, 8.4, 11.4, 3.8, BLUE_LIGHT, BLUE, "1-Rule Transplant\n& 2^N Seat Shapley\n(phi_i, epistasis I_ij)"),
    (83.4, 8.4, 11.4, 3.8, AMBER_LIGHT, AMBER, "3-Way Split\nBuilding + NetCoin\n+ Inventory (no liq.)"),
]
for mx, my, mw, mh, mfc, mec, mtxt in metrics:
    box(mx, my, mw, mh, fc=mfc, ec=mec, lw=0.95, r=0.5, zorder=4)
    ax.text(mx + mw/2, my + mh/2, mtxt, fontsize=6.9, fontweight="bold",
            color=TEXT_MAIN, ha="center", va="center", zorder=5, linespacing=1.18)

arrow(77.0, 16.2, 77.0, 15.0, color=VIOLET, lw=1.4)

# =============================================================================
# FOOTER REFERENCE CONTROLS BAR
# =============================================================================
box(2.0, 1.0, 96.0, 3.8, fc=SLATE_LIGHT, ec="#CBD5E1", lw=1.0, r=0.6, zorder=1)
ax.text(
    50.0, 3.55,
    "Mandatory Controls:   [1] Passive Empty-Reply Floor (AV_N = V_agent - V_passive; D100: 606 for N=1, 2,424 for N=4)   |   "
    "[2] StewardCastle Deterministic Bot",
    fontsize=7.3, color=TEXT_MAIN, ha="center", va="center", fontweight="bold"
)
ax.text(
    50.0, 2.05,
    "[3] Zero-Residual Accounting Audit (max residual < 1e-6)   |   "
    "[4] Strict Cohort Isolation: v11.2-frozen (n=148), viewer-199 (n=199), expanded-264 (n=264), Stage B (n=40)",
    fontsize=7.15, color=TEXT_MUTED, ha="center", va="center", fontweight="normal"
)

plt.subplots_adjust(left=0.01, right=0.99, top=0.99, bottom=0.01)
fig.savefig(OUT_PNG, dpi=300, facecolor=BG)
fig.savefig(OUT_PDF, facecolor=BG)
plt.close(fig)
print(f"Saved {OUT_PNG} and {OUT_PDF}")
