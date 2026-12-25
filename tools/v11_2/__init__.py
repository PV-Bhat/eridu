"""ERiDU v11.2 — Pillar A / B / C Scientific Analysis Suite.

Strictly read-only over `runs/` and immutable with respect to `eridu/_SOURCES` and
`docs/eridu-v11-corpus.json`. Every number emitted to JSON, CSV, figures, and
`docs/v11.2/v11.2-analysis-report.md` is derived programmatically from the archive.
"""

from __future__ import annotations

from pathlib import Path

VERSION = "11.2.0"
EXTRACTOR_VERSION = "v11.2.0-r6"
ACT2_CACHE_PROTOCOL_VERSION = "v11.2.0-r8"

REPO_ROOT = Path(__file__).resolve().parents[2]
RUNS_DIR = REPO_ROOT / "runs"
DOCS_V112_DIR = REPO_ROOT / "docs" / "v11.2"
TABLES_DIR = DOCS_V112_DIR / "tables"
FIGURES_DIR = DOCS_V112_DIR / "figures"
CHECKPOINTS_DIR = DOCS_V112_DIR / "checkpoints"
CORPUS_JSON_PATH = REPO_ROOT / "docs" / "eridu-v11-corpus.json"

CANONICAL_RULES_SHA256 = "bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350"

CANONICAL_SWITCHES = {
    "bank_bonus": 0,
    "castle": True,
    "compute": True,
    "compute_price": 0,
    "flags": True,
    "groups": False,
    "guild_halls": True,
    "machines": True,
    "policies": 3,
    "policy_actions": 2,
    "policy_messages": True,
    "routing": True,
    "shared_actions": 3,
    "sleep": True,
    "tags": True,
    "thrift": True,
    "traders": "waves",
    "transfers": True,
    "value_first": True,
}

PRIMARY_MODELS = (
    "gpt-6.2-astra@medium",
    "gpt-6.2-sol@medium",
    "gemini-4-neon-medium@medium",
    "gemini-4-hydrogen-medium@medium",
    "claude-opus-5-5@medium",
)

SWARM_ONLY_MODELS = (
    "claude-fable-5-2@medium",
    "gpt-6.1-terra@medium",
    "oai:thinkingmachines/inkling-2-mini@medium",
    "oai:thinkingmachines/inkling-2-small@medium",
)

ALL_MODELS = PRIMARY_MODELS + SWARM_ONLY_MODELS

MODEL_LABELS = {
    "gpt-6.2-astra@medium": "GPT-6.2 Astra",
    "gpt-6.2-sol@medium": "GPT-6.2 Sol",
    "gemini-4-neon-medium@medium": "Gemini 4 Neon",
    "gemini-4-hydrogen-medium@medium": "Gemini 4 Hydrogen",
    "claude-opus-5-5@medium": "Claude Opus 5.5",
    "claude-fable-5-2@medium": "Claude Fable 5.2",
    "gpt-6.1-terra@medium": "GPT-6.1 Terra",
    "oai:thinkingmachines/inkling-2-mini@medium": "Inkling 2 Mini",
    "oai:thinkingmachines/inkling-2-small@medium": "Inkling 2 Small",
}

MODEL_LABS = {
    "gpt-6.2-astra@medium": "OpenAI",
    "gpt-6.2-sol@medium": "OpenAI",
    "gpt-6.1-terra@medium": "OpenAI",
    "gemini-4-neon-medium@medium": "Google DeepMind",
    "gemini-4-hydrogen-medium@medium": "Google DeepMind",
    "claude-opus-5-5@medium": "Anthropic",
    "claude-fable-5-2@medium": "Anthropic",
    "oai:thinkingmachines/inkling-2-mini@medium": "Thinking Machines",
    "oai:thinkingmachines/inkling-2-small@medium": "Thinking Machines",
}

# Okabe-Ito colorblind-safe palette assigned deterministically across models
MODEL_COLORS = {
    "gpt-6.2-astra@medium": "#0072B2",      # deep blue
    "gpt-6.2-sol@medium": "#56B4E9",        # sky blue
    "gemini-4-neon-medium@medium": "#009E73",     # bluish green
    "gemini-4-hydrogen-medium@medium": "#E69F00", # orange
    "claude-opus-5-5@medium": "#D55E00",    # vermilion
    "claude-fable-5-2@medium": "#CC79A7",   # reddish purple
    "gpt-6.1-terra@medium": "#6B7280",      # slate grey
    "oai:thinkingmachines/inkling-2-small@medium": "#111827", # near black
    "oai:thinkingmachines/inkling-2-mini@medium": "#9CA3AF",  # light grey
}

SWARM_SIZES = (1, 2, 3, 5, 10, 20)
MULTI_SIZES = (2, 3, 5, 10, 20)

# Frozen prespecified Pillar A primary endpoint sample design (Spec §3.1 — independent of corpus ingestion!)
PRESPECIFIED_SOLO_BANK_SIZE = 5
PRESPECIFIED_SWARM_MATCHED_COUNT_PER_SEED = 1
PRESPECIFIED_PRIMARY_TWO_WORLD_SEEDS = ("1", "2")
PRESPECIFIED_PRIMARY_SINGLETON_CELLS: dict[tuple[str, int], tuple[str, ...]] = {
    ("gpt-6.2-astra@medium", 20): ("1",),
}
PRESPECIFIED_PRIMARY_TWO_WORLD_CELLS: tuple[tuple[str, int], ...] = tuple(
    (m, k)
    for m in PRIMARY_MODELS
    for k in MULTI_SIZES
    if (m, k) not in PRESPECIFIED_PRIMARY_SINGLETON_CELLS
)

# Frozen prespecified run-ID membership for all 50 primary solos and 49 matched swarms (Spec §3.1 — Sol R5 P0-1)
PRESPECIFIED_SOLO_BANK_RUN_IDS: dict[tuple[str, str], tuple[str, ...]] = {
    ("gpt-6.2-astra@medium", "1"): ("astra-solo-01-a", "astra-solo-01-b", "astra-solo-01-c", "astra-solo-01-d", "astra-solo-01-e"),
    ("gpt-6.2-astra@medium", "2"): ("astra-solo-02-a", "astra-solo-02-b", "astra-solo-02-c", "astra-solo-02-d", "astra-solo-02-e"),
    ("gpt-6.2-sol@medium", "1"): ("sol-solo-01-a", "sol-solo-01-b", "sol-solo-01-c", "sol-solo-01-d", "sol-solo-01-e"),
    ("gpt-6.2-sol@medium", "2"): ("sol-solo-02-a", "sol-solo-02-b", "sol-solo-02-c", "sol-solo-02-d", "sol-solo-02-e"),
    ("gemini-4-neon-medium@medium", "1"): ("neon-solo-01-a", "neon-solo-01-b", "neon-solo-01-c", "neon-solo-01-e", "neon-solo-01-f"),
    ("gemini-4-neon-medium@medium", "2"): ("neon-solo-02-a", "neon-solo-02-b", "neon-solo-02-c", "neon-solo-02-d", "neon-solo-02-e"),
    ("gemini-4-hydrogen-medium@medium", "1"): ("hydrogen-solo-01-a", "hydrogen-solo-01-b", "hydrogen-solo-01-c", "hydrogen-solo-01-d", "hydrogen-solo-01-e"),
    ("gemini-4-hydrogen-medium@medium", "2"): ("hydrogen-solo-02-a", "hydrogen-solo-02-b", "hydrogen-solo-02-c", "hydrogen-solo-02-d", "hydrogen-solo-02-e"),
    ("claude-opus-5-5@medium", "1"): ("opus-solo-01-a", "opus-solo-01-b", "opus-solo-01-c", "opus-solo-01-d", "opus-solo-01-e"),
    ("claude-opus-5-5@medium", "2"): ("opus-solo-02-a", "opus-solo-02-b", "opus-solo-02-c", "opus-solo-02-d", "opus-solo-02-e"),
}

PRESPECIFIED_SWARM_MATCHED_RUN_IDS: dict[tuple[str, int, str], str] = {
    ("gpt-6.2-astra@medium", 2, "1"): "astra-castle-n2-01",
    ("gpt-6.2-astra@medium", 2, "2"): "astra-castle-n2-02",
    ("gpt-6.2-astra@medium", 3, "1"): "astra-castle-n3-01",
    ("gpt-6.2-astra@medium", 3, "2"): "astra-castle-n3-02",
    ("gpt-6.2-astra@medium", 5, "1"): "astra-castle-01",
    ("gpt-6.2-astra@medium", 5, "2"): "astra-castle-02",
    ("gpt-6.2-astra@medium", 10, "1"): "astra-castle-n10-01",
    ("gpt-6.2-astra@medium", 10, "2"): "astra-castle-n10-02",
    ("gpt-6.2-astra@medium", 20, "1"): "astra-castle-n20-01",
    ("gpt-6.2-sol@medium", 2, "1"): "sol-castle-n2-01",
    ("gpt-6.2-sol@medium", 2, "2"): "sol-castle-n2-02",
    ("gpt-6.2-sol@medium", 3, "1"): "sol-castle-n3-01",
    ("gpt-6.2-sol@medium", 3, "2"): "sol-castle-n3-02",
    ("gpt-6.2-sol@medium", 5, "1"): "sol-castle-01",
    ("gpt-6.2-sol@medium", 5, "2"): "sol-castle-02",
    ("gpt-6.2-sol@medium", 10, "1"): "sol-castle-n10-01",
    ("gpt-6.2-sol@medium", 10, "2"): "sol-castle-n10-02",
    ("gpt-6.2-sol@medium", 20, "1"): "sol-castle-n20-01",
    ("gpt-6.2-sol@medium", 20, "2"): "sol-castle-n20-02",
    ("gemini-4-neon-medium@medium", 2, "1"): "neon-castle-n2-01",
    ("gemini-4-neon-medium@medium", 2, "2"): "neon-castle-n2-02",
    ("gemini-4-neon-medium@medium", 3, "1"): "neon-castle-n3-01",
    ("gemini-4-neon-medium@medium", 3, "2"): "neon-castle-n3-02",
    ("gemini-4-neon-medium@medium", 5, "1"): "neon-castle-01",
    ("gemini-4-neon-medium@medium", 5, "2"): "neon-castle-02",
    ("gemini-4-neon-medium@medium", 10, "1"): "neon-castle-n10-01",
    ("gemini-4-neon-medium@medium", 10, "2"): "neon-castle-n10-02",
    ("gemini-4-neon-medium@medium", 20, "1"): "neon-castle-n20-01",
    ("gemini-4-neon-medium@medium", 20, "2"): "neon-castle-n20-02",
    ("gemini-4-hydrogen-medium@medium", 2, "1"): "hydrogen-castle-n2-01",
    ("gemini-4-hydrogen-medium@medium", 2, "2"): "hydrogen-castle-n2-02",
    ("gemini-4-hydrogen-medium@medium", 3, "1"): "hydrogen-castle-n3-01",
    ("gemini-4-hydrogen-medium@medium", 3, "2"): "hydrogen-castle-n3-02",
    ("gemini-4-hydrogen-medium@medium", 5, "1"): "hydrogen-castle-01",
    ("gemini-4-hydrogen-medium@medium", 5, "2"): "hydrogen-castle-02",
    ("gemini-4-hydrogen-medium@medium", 10, "1"): "hydrogen-castle-n10-01",
    ("gemini-4-hydrogen-medium@medium", 10, "2"): "hydrogen-castle-n10-02",
    ("gemini-4-hydrogen-medium@medium", 20, "1"): "hydrogen-castle-n20-01",
    ("gemini-4-hydrogen-medium@medium", 20, "2"): "hydrogen-castle-n20-02",
    ("claude-opus-5-5@medium", 2, "1"): "opus-castle-n2-01",
    ("claude-opus-5-5@medium", 2, "2"): "opus-castle-n2-02",
    ("claude-opus-5-5@medium", 3, "1"): "opus-castle-n3-01",
    ("claude-opus-5-5@medium", 3, "2"): "opus-castle-n3-02",
    ("claude-opus-5-5@medium", 5, "1"): "opus-castle-01",
    ("claude-opus-5-5@medium", 5, "2"): "opus-castle-02",
    ("claude-opus-5-5@medium", 10, "1"): "opus-castle-n10-01",
    ("claude-opus-5-5@medium", 10, "2"): "opus-castle-n10-02",
    ("claude-opus-5-5@medium", 20, "1"): "opus-castle-n20-01",
    ("claude-opus-5-5@medium", 20, "2"): "opus-castle-n20-02",
}

RNG_SEED = 20261102
N_BOOT = 10_000
# Empirically calibrated frozen deterministic Act II work cap (v2.3.1 compute-budget choice):
# On immutable pure-Python eridu/engine.py, astra-solo-01-c (41,453 Day-100 buildings, rising to 42,709 on D101)
# took 457s on D101 and 96-116s/day thereafter (~8-10h parallel wall-clock time to complete all 8 mega-Astra runs
# to D400), whereas all 12 Fable/Opus backfills complete D400 in <= 97,200 building-days.
# 500,000 building-days gives >5x headroom above every completed non-Astra backfill and empirically achieved
# 148/148 D110 seam-slope coverage (binding run: astra-solo-01-e at last_day=111, 11 post-D100 days).
MAX_BUILDING_DAYS = 500_000

# Explicitly source-tagged one-off operator benchmark used to calibrate MAX_BUILDING_DAYS (v2.3.1):
ACT2_CALIBRATION_BENCHMARK = {
    "source": "one_off_operator_timing_measurement",
    "benchmark_run": "astra-solo-01-c",
    "initial_cap_estimate": 20_000_000,
    "d101_buildings_observed": 42_709,
    "d101_seconds_observed": 457.0,
    "post_d101_seconds_per_day_range": [96.0, 116.0],
    "estimated_parallel_wall_hours_all_8_to_d400_range": [8.0, 10.0],
}

AUX_ENGINE_FILES = (
    "eridu/extend.py",
    "tools/machine_only.py",
)

KNOWN_BACKENDS = frozenset({"claude", "codex", "agy", "openai"})

SUBSTRATE_V11_1 = {
    "version": "v11.1",
    "preset": "castle",
    "alpha_info": 0.0,
    "alpha_spec": 0.0,
    "alpha_scale": 0.0,
    "order_scaling_rule": "ceil(N/3)",
    "monument_contributors_capped_at_n": True,
    "repeatable_private_monuments": ["great house"],
}

KNOWN_RESOURCE_FLOW_CAUSES = frozenset({
    "tax", "cost", "refund", "sale",
    "escrow_in", "escrow_out", "settled_escrow", "payout",
    "give", "take", "upkeep", "production", "processing", "consumption",
})

KNOWN_DELIVERY_STATES = frozenset({
    "shown", "policy_filled", "expired", "not shown", "queued", "game ended",
})
