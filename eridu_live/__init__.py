"""Project ERiDU v12.9.0 Live Instrument, MCP Arena, and Local Server.

Lives strictly outside `eridu/` so the frozen v11.1 benchmark core remains byte-identical.
"""

from __future__ import annotations

__version__ = "12.9.0"

# Canonical switch presets matching tools/run_game.py (never mutating eridu/).
PRESETS: dict[str, dict] = {
    "stage1": {},
    "full": {
        "policies": 3,
        "policy_messages": True,
        "tags": True,
        "flags": True,
        "sleep": True,
        "compute": True,
        "transfers": True,
        "routing": True,
        "bank_bonus": 0,
        "traders": "waves",
    },
}
PRESETS["groups"] = {**PRESETS["full"], "groups": True}
PRESETS["thrift"] = {**PRESETS["full"], "thrift": True, "compute_price": 1}
PRESETS["thrift0"] = {**PRESETS["full"], "thrift": True, "compute_price": 0}
PRESETS["machines"] = {
    **PRESETS["full"],
    "thrift": True,
    "value_first": True,
    "machines": True,
    "shared_actions": 3,
    "policy_actions": 2,
}
PRESETS["guild_halls"] = {**PRESETS["machines"], "guild_halls": True}
PRESETS["castle"] = {**PRESETS["guild_halls"], "castle": True}
PRESETS["machines_awake"] = {**PRESETS["machines"], "sleep": False, "routing": False}

SEASON_ZERO_SEED = "s0-2026"
RESERVED_SEEDS = frozenset({"1", "2", "3", "4", "5", "6", "7", "101", "102", "103"})
